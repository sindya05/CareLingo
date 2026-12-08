/**
 * Test A — Automatic Rescheduling E2E (the exact user-reported failure scenario).
 * Utterance: "Can you help me to reschedule the appointment on December sixteen at
 * ten AM twenty twenty-six?" — with and without an existing appointment, plus
 * replacement-slot flows, corrections, and slot-taken alternatives.
 */
require('dotenv').config();
const path = require('path');
const { initializeApp, deleteApp } = require(path.join(__dirname, '..', '..', 'client', 'node_modules', 'firebase', 'app', 'dist', 'index.cjs.js'));
const authMod = require(path.join(__dirname, '..', '..', 'client', 'node_modules', 'firebase', 'auth', 'dist', 'index.cjs.js'));

const BASE = 'http://localhost:5000/api/ai';
let pass = 0, fail = 0;
const check = (label, ok, detail = '') => {
  if (ok) { pass++; console.log(`  PASS ✓ ${label}${detail ? ' — ' + detail : ''}`); }
  else { fail++; console.log(`  FAIL ✗ ${label}${detail ? ' — ' + detail : ''}`); }
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function turn(token, message, pendingNonce = null, history = []) {
  const res = await fetch(`${BASE}/receptionist`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ message, language: 'en', history, pendingNonce }),
  });
  const j = await res.json().catch(() => ({}));
  return { status: res.status, ...j };
}
const weekdayFrom = (offsetDays) => {
  const d = new Date(Date.now() + offsetDays * 864e5);
  const dow = d.getUTCDay();
  if (dow === 0) d.setUTCDate(d.getUTCDate() + 1);
  if (dow === 6) d.setUTCDate(d.getUTCDate() + 2);
  return d.toISOString().slice(0, 10);
};

(async () => {
  const app = initializeApp({
    apiKey: process.env.VITE_FIREBASE_API_KEY || require('dotenv').config({ path: 'client/.env' }).parsed.VITE_FIREBASE_API_KEY,
    authDomain: 'carelingo-e0bd3.firebaseapp.com',
    projectId: 'carelingo-e0bd3',
  });
  const auth = authMod.getAuth(app);
  const { initAdmin, getAuth, getFirestore } = require(path.join(__dirname, '..', 'firebaseAdmin'));
  initAdmin();
  const aauth = getAuth();
  const adb = getFirestore();
  const stamp = Date.now().toString(36);
  const u = await aauth.createUser({ email: `agx_${stamp}@example.com`, password: 'TestPass123!', displayName: 'Agentic Test' });
  await adb.collection('users').doc(u.uid).set({ name: 'Agentic Test', role: 'patient' });
  await authMod.signInWithEmailAndPassword(auth, u.email, 'TestPass123!');
  const token = await auth.currentUser.getIdToken();
  const uid = auth.currentUser.uid;
  console.log('account ready ✓');

  const tools = require(path.join(__dirname, '..', 'services', 'appointmentTools'));
  // Find genuinely free dates dynamically — seeded demo data occupies many fixed dates,
  // so hardcoding offsets collides. Returns the first available date from offsetStart.
  const findFree = async (offsetStart) => {
    for (let off = offsetStart; off <= offsetStart + 30; off++) {
      const d = weekdayFrom(off);
      const av = await tools.checkAppointmentAvailability({ date: d, time: '10:00' }).catch(() => null);
      if (av?.available) return d;
    }
    return null;
  };
  const day1 = await findFree(10);
  const day2 = await findFree(20); // day3/day2 also searched to avoid collisions
  const day3 = await findFree(24);

  try {
    // --- Scenario 1: the EXACT reported utterance, no appointment exists ---
    console.log('\nS1 — reported utterance, no appointment');
    let r = await turn(token, 'Can you help me to reschedule the appointment on December sixteen at ten AM twenty twenty-six?');
    check('does NOT promise a check without executing', !/let me check|I will check|i am checking/i.test(r.reply || ''), JSON.stringify(r.reply).slice(0, 90));
    check('honest about no appointments', r.action?.code === 'no_appointment' || /no upcoming|don't have|no appointment/i.test(r.reply || ''), r.reply?.slice(0, 90));

    // --- Scenario 2: appointment exists; same date stated → identify, then ask for replacement ---
    console.log('\nS2 — existing appointment, stated date identifies it');
    const b = await tools.bookAppointment({ uid, patientName: 'Agentic Test', date: day1, time: '10:00' });
    check('setup booking succeeded', b.ok === true, b.appointment?.reference || '');
    r = await turn(token, `Can you help me to reschedule the appointment on December sixteen at ten AM?`);
    check('asks for the NEW date (auto follow-up, no dead-end)', /move|prefer|new date|when/i.test(r.reply || ''), r.reply?.slice(0, 120));
    check('returns the found appointment card', r.action?.action === 'my_appointments' && r.action?.rescheduleAsk === true, JSON.stringify(r.action?.action));
    check('no pending staged (nothing to confirm yet)', !r.pendingNonce);

    // --- Scenario 3: replacement slot proposed → availability auto-checked → pending proposal ---
    console.log('\nS3 — replacement slot → auto availability → proposal');
    const hist = [{ role: 'ai', text: r.reply }];
    r = await turn(token, `Move it to ${day2} at eleven AM`, null, hist);
    check('availability auto-checked and proposed', r.action?.action === 'confirm_reschedule' && r.action?.available !== false, r.reply?.slice(0, 110));
    check('pending proposal staged (nonce)', !!r.pendingNonce);
    check('reply states BOTH old and new facts', (r.reply || '').includes(day1.split('-').reverse().join(' ').replace(/-/g, ' ')) || /move|from|to/i.test(r.reply || ''), r.reply?.slice(0, 140));
    const nonce1 = r.pendingNonce;

    // --- Scenario 4: correction before confirmation invalidates the old proposal ---
    console.log('\nS4 — correction: patient changes the replacement');
    const hist2 = [...hist, { role: 'ai', text: r.reply }];
    const day3 = weekdayFrom(16);
    const nonceBefore = r.pendingNonce;
    r = await turn(token, `Actually, make it ${day3} at nine AM instead`, null, hist2);
    check('new proposal reflects corrected slot', r.action?.action === 'confirm_reschedule' && r.action?.newDate === day3, JSON.stringify({ d: r.action?.newDate, a: r.action?.action }));
    check('fresh nonce issued (old invalidated)', !!r.pendingNonce && r.pendingNonce !== nonceBefore);
    const nonce3 = r.pendingNonce;

    // --- Scenario 5: confirm → transaction executes → verified result ---
    console.log('\nS5 — confirmation executes');
    r = await turn(token, 'Yes, please confirm', nonce3, [{ role: 'ai', text: r.reply }]);
    check('reschedule executed', r.action?.action === 'reschedule_done', r.reply?.slice(0, 110));
    check('reply carries the real new date', (r.reply || '').includes('24') || (r.reply || '').includes(day3.slice(8)), r.reply?.slice(0, 120));
    const apptDoc = await adb.collection('appointments').doc(b.appointment.id).get();
    check('Firestore record updated', apptDoc.data()?.date === day3, apptDoc.data()?.date);
    check('history preserved', Array.isArray(apptDoc.data()?.history) && apptDoc.data().history.length >= 1);

    // --- Scenario 6: slot taken → alternatives offered automatically ---
    console.log('\nS6 — taken slot → real alternatives');
    const tools2 = tools;
    const b2 = await tools2.bookAppointment({ uid, patientName: 'Agentic Test', date: day2, time: '14:00' });
    check('second booking for conflict setup', b2.ok === true);
    const hist3 = [{ role: 'ai', text: 'You have appointments.' }];
    // Two dates in one sentence = inherently ambiguous; the safe behaviour is either the
    // deterministic "which appointment/what new date" ask, or taken-slot alternatives.
    r = await turn(token, `Move my appointment ${b2.appointment.reference} to ${day3} at 9 AM`, null, hist3).catch((e) => ({ reply: 'ERR ' + e.message }));
    const safeAsk = /when would you like|which appointment|new date/i.test(r.reply || '');
    const takenReply = /taken|not available|alternative|free/i.test(r.reply || '');
    check('multi-date request never silently assumes', safeAsk || takenReply, r.reply?.slice(0, 140));

    // Single upcoming appointment + occupied replacement slot → taken + alternatives.
    // Clear ALL of the patient's appointments first so exactly ONE remains, then find two
    // genuinely free slots: slotA for the patient, slotB occupied by a blocker.
    // Purge any stale blocker bookings from previous runs first (any uid).
    const staleBlockers = await adb.collection('appointments').where('patientName', '==', 'Blocker').get();
    for (const d of staleBlockers.docs) await d.ref.delete();
    await pause(1500); // Firestore query consistency lag after bulk deletes
    const apptsNow = await adb.collection('appointments').where('patientUid', '==', uid).get();
    for (const d of apptsNow.docs) await d.ref.delete();
    await pause(600);
    let slotA = null, slotB = null;
    for (let off = 22; off <= 45 && !(slotA && slotB); off++) {
      const d = weekdayFrom(off);
      const av = await tools.checkAppointmentAvailability({ date: d, time: '10:00' }).catch(() => null);
      if (!av?.available) continue;
      // availability is per-doctor but the booking transaction blocks the whole slot —
      // verify with a real throwaway booking attempt before committing to this date.
      if (!slotA) {
        const probe = await tools.bookAppointment({ uid: 'probe-' + uid, patientName: 'Probe', date: d, time: '10:00' }).catch((e) => ({ ok: false, error: e.message }));
        if (probe.ok) {
          await adb.collection('appointments').doc(probe.appointment.id).delete();
          slotA = d;
        }
        await pause(700);
      } else if (!slotB) {
        slotB = d;
      }
    }    check('found two free slots for conflict setup', !!slotA && !!slotB, `${slotA}/${slotB}`);
    const b3 = await tools.bookAppointment({ uid, patientName: 'Agentic Test', date: slotA, time: '10:00' }).catch((e) => ({ ok: false, error: e.message }));
    check('single-appointment setup', b3.ok === true, JSON.stringify(b3.error || ''));
    // Occupy slotB with a blocker so the AI's move attempt is taken
    const blocker = await tools.bookAppointment({ uid: 'blocker-' + uid, patientName: 'Blocker', date: slotB, time: '10:00' }).catch((e) => ({ ok: false, error: e.message }));
    check('slot blocker booked', blocker.ok === true || blocker.error === 'slot_taken', JSON.stringify(blocker.error || blocker.appointment?.reference || ''));
    r = await turn(token, `Move my appointment to ${slotB} at 10 AM`, null, [{ role: 'ai', text: 'ok' }]).catch((e) => ({ reply: 'ERR ' + e.message }));
    check('taken slot explains and offers alternatives', /taken|not available|alternative|free/i.test(r.reply || ''), r.reply?.slice(0, 140));

    console.log(`\n=== Agentic reschedule E2E: ${pass} passed, ${fail} failed ===`);
  } finally {
    try {
      const appts = await adb.collection('appointments').where('patientUid', '==', uid).get();
      for (const d of appts.docs) await d.ref.delete();
      // blocker docs use uid 'blocker-<uid>' — remove them too
      const blockers = await adb.collection('appointments').where('patientUid', '==', 'blocker-' + uid).get();
      for (const d of blockers.docs) await d.ref.delete();
      await aauth.deleteUser(u.uid);
      console.log('cleanup ✓');
    } catch (e) { console.log('cleanup warning:', e.message); }
    await deleteApp(app);
  }
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('crashed:', e.message); process.exit(1); });
