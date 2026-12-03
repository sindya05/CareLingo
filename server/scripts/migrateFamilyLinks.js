/**
 * One-time migration: rewrites legacy familyLinks (random doc IDs) to the
 * deterministic `caregiverUid_patientUid` ID that the security rules use for
 * caregiver→patient access. Preserves every field (status, permissions,
 * consentAt, createdAt, relationship) — only the document ID changes.
 *
 * Idempotent: skips links already using the deterministic ID; skips when the
 * target ID already exists (that link is newer and wins). Prints a report.
 *
 * Run: node server/scripts/migrateFamilyLinks.js
 */
require('dotenv').config();
const { initAdmin, getFirestore } = require('../firebaseAdmin');

(async () => {
  if (!initAdmin()) { console.error('Admin SDK not configured.'); process.exit(1); }
  const adb = getFirestore();
  const snap = await adb.collection('familyLinks').get();
  let migrated = 0, skippedOk = 0, conflicts = 0;

  for (const d of snap.docs) {
    const data = d.data();
    if (!data.patientUid || !data.caregiverUid) {
      console.log(`SKIP ${d.id} — missing patientUid/caregiverUid`);
      continue;
    }
    const targetId = `${data.caregiverUid}_${data.patientUid}`;
    if (d.id === targetId) { skippedOk++; continue; }

    const target = await adb.collection('familyLinks').doc(targetId).get();
    if (target.exists) {
      console.log(`CONFLICT ${d.id} → ${targetId} already exists (newer link wins; leaving legacy doc untouched)`);
      conflicts++;
      continue;
    }
    // Copy with identical fields, then delete the legacy doc
    await adb.collection('familyLinks').doc(targetId).set({ ...data });
    await adb.collection('familyLinks').doc(d.id).delete();
    migrated++;
    console.log(`MIGRATED ${d.id} → ${targetId} (status=${data.status}, permissions=${Object.keys(data.permissions || {}).length})`);
  }
  console.log(`\nDone: ${migrated} migrated, ${skippedOk} already deterministic, ${conflicts} conflicts left untouched.`);
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
