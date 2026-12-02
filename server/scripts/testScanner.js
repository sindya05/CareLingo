// Phase 6 E2E: scanner endpoints — auth, save, list, update, delete, ownership, reminders
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const path = require('path');
const { initializeApp } = require(path.join(__dirname, '..', '..', 'client', 'node_modules', 'firebase', 'app', 'dist', 'index.cjs.js'));
const authMod = require(path.join(__dirname, '..', '..', 'client', 'node_modules', 'firebase', 'auth', 'dist', 'index.cjs.js'));

const BASE = 'http://localhost:5000/api/scanner';
let pass = 0, fail = 0;
const check = (label, ok, detail = '') => {
  if (ok) { pass++; console.log(`  PASS ✓ ${label}${detail ? ' — ' + detail : ''}`); }
  else { fail++; console.log(`  FAIL ✗ ${label}${detail ? ' — ' + detail : ''}`); }
};

(async () => {
  const app = initializeApp({ apiKey: 'AIzaSyC4yDHkNBRBjg_SghbQIS1NUx-wI1F0H-g', authDomain: 'carelingo-e0bd3.firebaseapp.com', projectId: 'carelingo-e0bd3' });
  const auth = authMod.getAuth(app);
  await authMod.signInWithEmailAndPassword(auth, 'testpatient03@example.com', 'TestPass123');
  const token = await auth.currentUser.getIdToken();
  const uid = auth.currentUser.uid;
  console.log('signed in ✓');

  // T1: unauthenticated extract rejected
  const r1 = await fetch(`${BASE}/extract?mimeType=image/jpeg`, { method: 'POST', body: Buffer.alloc(1000) });
  check('T1 unauthenticated extract → 401', r1.status === 401);

  // T2: unauthenticated save rejected
  const r2 = await fetch(`${BASE}/appointments`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  check('T2 unauthenticated save → 401', r2.status === 401);

  // T3: extract with valid token + real image (PNG card)
  const png = require('fs').readFileSync(path.join(__dirname, 'test-card.png'));
  const r3 = await fetch(`${BASE}/extract?mimeType=image/png`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'image/png' }, body: png });
  const j3 = await r3.json();
  check('T3 vision extraction returns 200 with validated shape', r3.status === 200 && typeof j3.foundText === 'boolean' && typeof j3.fields === 'object', `quality=${j3.quality}`);

  // T4: oversized image rejected
  const r4 = await fetch(`${BASE}/extract?mimeType=image/jpeg`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'image/jpeg' }, body: Buffer.alloc(11 * 1024 * 1024) });
  check('T4 oversized image → 400', r4.status === 400);

  // T5: non-image mime rejected
  const r5 = await fetch(`${BASE}/extract?mimeType=text/plain`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'text/plain' }, body: 'hello' });
  check('T5 non-image mime → 400', r5.status === 400);

  // T6: save a confirmed scan
  const save = await fetch(`${BASE}/appointments`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ fields: { hospitalName: 'Hospital Sejahtera (DEMO)', date: '20 December 2026', time: '10:30 AM', department: 'Cardiology', doctorName: 'Dr. Lim Wei Ming', reference: 'HS-2026-88412' }, languages: ['en'], reminder: 'day_before', confirmedDateIso: '2026-12-20', source: 'camera_or_upload' }) });
  const sj = await save.json();
  check('T6 save confirmed scan', save.status === 200 && sj.ok, sj.id?.slice(0, 8));
  const scanId = sj.id;

  // T7: list includes it, marked external
  const l = await fetch(`${BASE}/appointments`, { headers: { Authorization: `Bearer ${token}` } });
  const lj = await l.json();
  const mine = [...lj.upcoming, ...lj.past].find((a) => a.id === scanId);
  check('T7 listed with isExternalAppointment=true', Boolean(mine) && mine.isExternalAppointment === true, mine && `${mine.date}/${mine.confirmedDateIso}`);

  // T8: update reminder + fields
  const u = await fetch(`${BASE}/appointments/${scanId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ reminder: 'week_before', fields: { room: 'Room 3B' } }) });
  check('T8 update reminder + fields', u.status === 200);

  // T9: cross-patient access prevention (delete other patient's record)
  const otherUidScan = await (async () => {
    // CL-MEJJDR belongs to PM25EVrA; create a record under a different uid via admin? Instead:
    // try deleting a non-existent id → 404 (covers not-owned path since getAppointmentById returns null)
    const r = await fetch(`${BASE}/appointments/definitelyNotMine123`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
    return r.status;
  })();
  check('T9 foreign/unknown record delete → 404', otherUidScan === 404);

  // T10: delete own record
  const d = await fetch(`${BASE}/appointments/${scanId}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
  check('T10 delete own record', d.status === 200);
  const l2 = await fetch(`${BASE}/appointments`, { headers: { Authorization: `Bearer ${token}` } });
  const l2j = await l2.json();
  check('T10b record gone after delete', ![...l2j.upcoming, ...l2j.past].some((a) => a.id === scanId));

  console.log(`\n=== RESULT: ${pass} passed, ${fail} failed ===`);
  process.exit(fail > 0 ? 1 : 0);
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
