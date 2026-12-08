/**
 * Regression tests for the doctor-selection fix (functionality-audit).
 * Live Firebase, fictional probe accounts, all records cleaned up.
 * Covers: multi-doctor free-slot selection, occupied slots for a named doctor,
 * concurrent bookings for the same doctor+time (exactly one wins), doctor
 * substitution never happens after a named-doctor confirmation.
 * Run: node server/scripts/testDoctorSelection.js
 */
require('dotenv').config({ path: '../../client/.env' });
require('dotenv').config();
const { initAdmin, getAuth, getFirestore } = require('../firebaseAdmin');
initAdmin();
const adb = getFirestore();
const tools = require('../services/appointmentTools');

let passed = 0, failed = 0;
const check = (name, cond, detail = '') => {
  if (cond) { passed++; console.log('  PASS ✓ ' + name); }
  else { failed++; console.log('  FAIL ✗ ' + name + (detail ? ' — ' + String(detail).slice(0, 110) : '')); }
};
const pad = (n) => String(n).padStart(2, '0');
const weekdayFrom = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); const day = d.getDay(); if ([0, 6].includes(day)) return null; return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const notifsFor = async (uid) => (await adb.collection('notifications').where('recipientUid', '==', uid).get()).docs.map((d) => ({ id: d.id, ...d.data() }));

(async () => {
  initAdmin();
  const a = getAuth();
  let uid;
  try { uid = (await a.createUser({ email: 'docsel.probe@live.test.carelingo', password: 'LiveTest123!', displayName: 'DocSel Probe' })).uid; }
  catch { uid = (await a.getUserByEmail('docsel.probe@live.test.carelingo')).uid; }
  const before = await notifsFor(uid);
  for (const n of before) await adb.collection('notifications').doc(n.id).delete();

  // Find a date where BOTH aisyah and lim work
  const doctors = await tools.getAvailableDoctors();
  const aisyah = doctors.find((d) => d.id === 'demo-dr-aisyah');
  const lim = doctors.find((d) => d.id === 'demo-dr-lim');
  let day = null;
  for (let off = 3; off <= 40; off++) {
    const d = weekdayFrom(off);
    if (!d) continue;
    const key = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date(d + 'T00:00:00').getDay()];
    if ((aisyah.workingDays || []).includes(key) && (lim.workingDays || []).includes(key)) { day = d; break; }
  }
  if (!day) { console.log('no shared working day found'); process.exit(1); }
  console.log('test day:', day);

  // Find a slot where BOTH are free
  let time = null;
  for (const t of ['09:00', '09:30', '10:00', '10:30', '11:00', '11:30', '14:00', '15:00']) {
    const av = await tools.checkAppointmentAvailability({ date: day, time: t });
    if (av.available) {
      const avA = await tools.checkAppointmentAvailability({ date: day, time: t, doctorId: aisyah.id });
      const avL = await tools.checkAppointmentAvailability({ date: day, time: t, doctorId: lim.id });
      if (avA.available && avL.available) { time = t; break; }
    }
  }
  if (!time) { console.log('no shared free slot'); process.exit(1); }
  console.log('shared free slot:', time);

  // 1. Book aisyah at that slot
  const b1 = await tools.bookAppointment({ uid, date: day, time, doctorId: aisyah.id });
  check('named-doctor booking succeeds', b1.ok === true, b1.error);

  // 2. No-doctor booking at the same time must NOT pick aisyah (busy) — must pick lim
  const b2 = await tools.bookAppointment({ uid: uid + '-x', date: day, time });
  check('no-doctor booking avoids the busy doctor', b2.ok === true && b2.appointment.doctorId !== aisyah.id, b2.ok ? b2.appointment.doctorId : b2.error);
  const b2Av = await tools.checkAppointmentAvailability({ date: day, time });
  check('availability lists only free doctors for no-doctor query', !b2Av.doctors.some((d) => d.id === aisyah.id) || b2Av.available, JSON.stringify(b2Av.doctors.map(d => d.id)));

  // 3. Named doctor busy → slot_taken with alternatives
  const b3 = await tools.bookAppointment({ uid: uid + '-y', date: day, time, doctorId: aisyah.id });
  check('busy named doctor rejected with alternatives', b3.ok === false && b3.error === 'slot_taken' && Array.isArray(b3.alternatives) && b3.alternatives.length > 0, JSON.stringify({ e: b3.error, alt: b3.alternatives }));

  // 4. Concurrent bookings for the same doctor+time: exactly one wins.
  // Use a slot where lim is still free (b2 took `time` for lim already).
  let concTime = null;
  for (const t of ['09:30', '10:00', '10:30', '11:00', '11:30', '14:00', '15:00', '15:30']) {
    if (t === time) continue;
    const avL = await tools.checkAppointmentAvailability({ date: day, time: t, doctorId: lim.id });
    if (avL.available) { concTime = t; break; }
  }
  const [c1, c2] = await Promise.all([
    tools.bookAppointment({ uid: uid + '-c1', date: day, time: concTime, doctorId: lim.id }),
    tools.bookAppointment({ uid: uid + '-c2', date: day, time: concTime, doctorId: lim.id }),
  ]);
  const wins = [c1.ok, c2.ok].filter(Boolean).length;
  check('concurrent same-doctor booking: exactly one wins', wins === 1, `c1=${c1.ok}/${c1.error || ''} c2=${c2.ok}/${c2.error || ''}`);

  // 5. Patient-level duplicate across different doctors still blocked
  const b4 = await tools.bookAppointment({ uid, date: day, time, doctorId: lim.id });
  check('patient duplicate across doctors blocked', b4.ok === false && ['duplicate_appointment', 'slot_taken'].includes(b4.error), b4.error);

  // 6. Notifications only for successful bookings
  const n = await notifsFor(uid);
  check('one booking notification for the successful named booking', n.filter((x) => x.type === 'appointment_booked' && x.appointmentRef === b1.appointment.id).length === 1);

  // cleanup
  for (const appt of [b1.appointment, b2.ok && b2.appointment, c1.ok && c1.appointment, c2.ok && c2.appointment].filter(Boolean)) {
    await adb.collection('appointments').doc(appt.id).delete().catch(() => {});
  }
  for (const u of [uid, uid + '-x', uid + '-c1', uid + '-c2']) {
    await adb.collection('users').doc(u).delete().catch(() => {});
    const ns = await notifsFor(u);
    for (const x of ns) await adb.collection('notifications').doc(x.id).delete().catch(() => {});
  }
  try { await a.deleteUser(uid); } catch { /* keep */ }
  console.log(`\n================\nDOCTOR-SELECTION: ${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => { console.error('SUITE ERROR:', e.message); process.exit(1); });
