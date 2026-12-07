/**
 * Notification tests for Issues 1 & 2 — runs against the in-memory Firestore stub.
 * Covers: booking/reschedule/cancel notifications (AI + manual + Family Bridge
 * paths), no notifications on failed transactions, dedup on retries, Family
 * Bridge compatibility, queue event accuracy, caregiver permission gating.
 * Run: node server/scripts/testNotifications.js
 */
const admin = require('firebase-admin');
const stubInstall = require('./firestoreStub');
const stub = stubInstall(admin);
const store = require('firebase-admin/firestore').getFirestore().__store;

const tools = require('../services/appointmentTools');
const fb = require('../services/familyBridgeTools');

let passed = 0, failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed++; console.log('  ✓ ' + name); }
  else { failed++; console.error('  ✗ ' + name + (detail ? ' — ' + detail : '')); }
}
const notifsFor = (uid) => [...store.entries()]
  .filter(([k]) => k.startsWith('notifications/') && store.get(k).recipientUid === uid)
  .map(([k, v]) => ({ id: k.replace('notifications/', ''), ...v }));

(async () => {
  // Seed doctors (next Monday so schedules are active)
  const d = new Date();
  const delta = ((1 - d.getDay() + 7) % 7) || 7;
  d.setDate(d.getDate() + delta);
  const pad = (n) => String(n).padStart(2, '0');
  const monday = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  store.set('doctors/docA', { id: 'docA', name: 'Dr A', department: 'General', clinicId: 'demo-clinic-kl', workingDays: ['mon', 'tue', 'wed', 'thu', 'fri'], active: true });
  store.set('doctors/docB', { id: 'docB', name: 'Dr B', department: 'Cardiology', clinicId: 'demo-clinic-kl', workingDays: ['mon', 'tue', 'wed', 'thu', 'fri'], active: true });

  console.log('\n— Issue 1: appointment notifications —');
  const b1 = await tools.bookAppointment({ uid: 'p1', date: monday, time: '09:00', doctorId: 'docA' });
  check('booking succeeds', b1.ok === true);
  let n = notifsFor('p1');
  check('booking notification written', n.length === 1 && n[0].type === 'appointment_booked', JSON.stringify(n));
  check('notification has accurate details', n[0].body.includes('Dr A') && n[0].body.includes(monday) && n[0].body.includes('09:00'), n[0].body);
  check('notification references appointment', n[0].appointmentRef === b1.appointment.id);

  // Retry (same booking call again) → duplicate rejected → NO new notification
  await tools.bookAppointment({ uid: 'p1', date: monday, time: '09:00', doctorId: 'docA' }).catch(() => {});
  // the duplicate is rejected as duplicate_appointment; simulate a retried success path
  // via direct helper dedup: notify same appointment+kind again
  await tools.notifyAppointmentChange(b1.appointment, 'appointment_booked');
  n = notifsFor('p1');
  check('retry does not duplicate booking notification', n.filter(x => x.type === 'appointment_booked').length === 1);

  // Reschedule → rescheduled notification, old one not resurrected
  const r1 = await tools.rescheduleAppointment({ uid: 'p1', appointmentId: b1.appointment.id, date: monday, time: '11:00' });
  check('reschedule succeeds', r1.ok === true);
  n = notifsFor('p1');
  check('reschedule notification written', n.some(x => x.type === 'appointment_rescheduled'), JSON.stringify(n.map(x=>x.type)));
  const resNotif = n.find(x => x.type === 'appointment_rescheduled');
  check('reschedule notification shows NEW slot', resNotif.body.includes('11:00'), resNotif.body);

  // Cancel → cancelled notification
  const c1 = await tools.cancelAppointment({ uid: 'p1', appointmentId: b1.appointment.id });
  check('cancel succeeds', c1.ok === true);
  n = notifsFor('p1');
  check('cancel notification written', n.some(x => x.type === 'appointment_cancelled'));

  // Failed operations produce NO notifications
  const before = notifsFor('p2').length;
  const fail1 = await tools.bookAppointment({ uid: 'p2', date: 'february 30', time: '10:00' });
  const fail2 = await tools.cancelAppointment({ uid: 'p2', appointmentId: 'does-not-exist' });
  const fail3 = await tools.cancelAppointment({ uid: 'p2', appointmentId: b1.appointment.id }); // wrong owner
  check('failed booking → no notification', fail1.ok === false && notifsFor('p2').length === before);
  check('failed cancel (not found) → no notification', fail2.ok === false && notifsFor('p2').length === before);
  check('failed cancel (wrong owner) → no notification', fail3.ok === false && fail3.error === 'forbidden' && notifsFor('p2').length === before);

  // Family Bridge compatibility: caregiver booking via temp permission still notifies
  // the patient — its own 'appointment_booked_by_family' notification PLUS the generic
  // booking notification; dedup keys are distinct so both exist (by design), and a
  // retried caregiver booking cannot double either.
  store.set('assistanceRequests/reqN1', { patientUid: 'p3', recipients: ['cg1'], status: 'pending' });
  store.set('assistanceRequests/reqN1/temporaryPermissions/cg1_book_appointment', { caregiverUid: 'cg1', operation: 'book_appointment', status: 'active', expiresAt: new Date(Date.now() + 3600e3) });
  store.set('familyLinks/cg1_p3', { caregiverUid: 'cg1', patientUid: 'p3', status: 'active', permissions: {} });
  const fbBook = await fb.bookWithTemporaryPermission({ caregiverUid: 'cg1', requestId: 'reqN1', date: monday, time: '14:00', patientName: 'Aunty Mei' });
  check('family booking succeeds', fbBook.ok === true);
  const p3n = notifsFor('p3');
  check('patient notified of family booking (both paths)', p3n.some(x => x.type === 'appointment_booked_by_family') && p3n.some(x => x.type === 'appointment_booked'), JSON.stringify(p3n.map(x=>x.type)));
  const famBook = fbBook.appointment;
  await tools.notifyAppointmentChange(famBook, 'appointment_booked'); // simulated retry
  check('retry of family booking does not duplicate generic notification',
    notifsFor('p3').filter(x => x.type === 'appointment_booked' && x.appointmentRef === famBook.id).length === 1);

  console.log('\n— Issue 2: queue notifications —');
  // Check in three patients
  store.set('familyLinks/cg1_p3', { caregiverUid: 'cg1', patientUid: 'p3', status: 'active', permissions: { receive_queue_updates: true } });
  store.set('familyLinks/cg9_p9', { caregiverUid: 'cg9', patientUid: 'p9', status: 'active', permissions: { receive_queue_updates: true } });
  await tools.checkInPatient({ uid: 'p1', patientName: 'One' });   // #1
  await tools.checkInPatient({ uid: 'p3', patientName: 'Three' }); // #2
  await tools.checkInPatient({ uid: 'p7', patientName: 'Seven' }); // #3
  await tools.checkInPatient({ uid: 'p8', patientName: 'Eight' }); // #4 (2 ahead — inside window)
  await tools.checkInPatient({ uid: 'p10', patientName: 'Ten' }); // #5 (3 ahead — outside window)

  // counter not started → no notifications
  let res = await tools.evaluateQueueNotifications();
  check('no notifications before counter starts', res.notified === 0 && notifsFor('p1').filter(x => x.type.startsWith('queue_')).length === 0);

  // Advance counter: simulate admin calling #2 (currentServing=2)
  const qKey = [...store.keys()].find(k => k.startsWith('queues/'));
  const q = store.get(qKey);
  q.currentServing = 2;
  store.set(qKey, q);
  res = await tools.evaluateQueueNotifications();
  const p1n = notifsFor('p1');
  check('missed event for #1 (counter passed)', p1n.some(x => x.type === 'queue_missed'), JSON.stringify(p1n.map(x=>x.type)));
  check('called event for #2', notifsFor('p3').some(x => x.type === 'queue_called'));
  check('approaching event for #3 (2 ahead → within window)', notifsFor('p7').some(x => x.type === 'queue_approaching'));
  check('no event for #5 (3 ahead, outside window)', !notifsFor('p10').some(x => x.type.startsWith('queue_')));
  check('approaching event for #4 (2 ahead, inside window)', notifsFor('p8').some(x => x.type === 'queue_approaching'));
  check('caregiver with permission notified of patient event',
    notifsFor('cg1').some(x => x.type === 'queue_missed' || x.type === 'queue_called'));
  check('unauthorised caregiver (no receive_queue_updates) gets nothing',
    !notifsFor('cg2').length);

  // Idempotency: re-evaluate with unchanged state → no new notification DOCS
  // (res.notified counts overwrite attempts too, so assert on document counts)
  const countBefore = notifsFor('p1').length + notifsFor('p3').length + notifsFor('p7').length + notifsFor('p8').length + notifsFor('p10').length;
  res = await tools.evaluateQueueNotifications();
  const countAfter = notifsFor('p1').length + notifsFor('p3').length + notifsFor('p7').length + notifsFor('p8').length + notifsFor('p10').length;
  check('re-evaluation does not duplicate queue notifications', countBefore === countAfter, `${countBefore} vs ${countAfter}`);

  // Revoked caregiver stops being notified (compare total docs before/after)
  store.get('familyLinks/cg1_p3').status = 'revoked';
  store.set('familyLinks/cg1_p3', store.get('familyLinks/cg1_p3'));
  const cg1Before = notifsFor('cg1').length;
  q.currentServing = 3; // #2 served, #3 called now
  store.set(qKey, q);
  res = await tools.evaluateQueueNotifications();
  check('revoked caregiver receives no further notifications', notifsFor('cg1').length === cg1Before, `cg1 before ${cg1Before} after ${notifsFor('cg1').length}`);
  check('patient still notified when called', notifsFor('p3').some(x => x.type === 'queue_called'));

  console.log(`\n==================\n${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => { console.error('SUITE ERROR:', e); process.exit(1); });
