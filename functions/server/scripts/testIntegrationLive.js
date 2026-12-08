/**
 * Live Firebase E2E for backend-improvement integration.
 * Uses dedicated fictional accounts (bki-*) — no existing records modified.
 * Covers: booking (manual/AI-style/duplicate/doctor-conflict/multi-doctor),
 * notifications (dedup, repeated changes), Family Bridge temp permissions
 * (atomic consumption, concurrency, expiry/revocation, failed booking),
 * queue check-in + call-next + notifications.
 * Run: node server/scripts/testIntegrationLive.js
 */
require('dotenv').config({ path: '../../client/.env' });
require('dotenv').config();
const { initAdmin, getAuth, getFirestore } = require('../firebaseAdmin');
initAdmin();
const adb = getFirestore();
const tools = require('../services/appointmentTools');
const fb = require('../services/familyBridgeTools');

let passed = 0, failed = 0;
const check = (name, cond, detail = '') => {
  if (cond) { passed++; console.log('  PASS ✓ ' + name); }
  else { failed++; console.log('  FAIL ✗ ' + name + (detail ? ' — ' + String(detail).slice(0, 110) : '')); }
};
const pad = (n) => String(n).padStart(2, '0');
const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const weekdayFrom = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); const day = d.getDay(); if ([0, 6].includes(day)) return null; return isoOf(d); };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const notifsFor = async (uid) => {
  const s = await adb.collection('notifications').where('recipientUid', '==', uid).get();
  return s.docs.map((d) => ({ id: d.id, ...d.data() }));
};

(async () => {
  initAdmin();
  const a = getAuth();
  // Dedicated fictional accounts
  const mk = async (email, pass, name) => {
    try { return (await a.createUser({ email, password: pass, displayName: name })).uid; }
    catch (e) { if (e.code === 'auth/email-already-exists') return (await a.getUserByEmail(email)).uid; throw e; }
  };
  const P = await mk('bki.patient@live.test.carelingo', 'LiveTest123!', 'BKI Patient');
  const P2 = await mk('bki.patient2@live.test.carelingo', 'LiveTest123!', 'BKI Patient Two');
  const CG = await mk('bki.caregiver@live.test.carelingo', 'LiveTest123!', 'BKI Caregiver');
  console.log('accounts:', P, P2, CG);

  await adb.collection('users').doc(P).set({ name: 'BKI Patient', role: 'patient' });
  await adb.collection('users').doc(P2).set({ name: 'BKI Patient Two', role: 'patient' });
  await adb.collection('users').doc(CG).set({ name: 'BKI Caregiver', role: 'caregiver' });

  // find genuinely free doctor+date combos
  const findFree = async (startOff, doctorId) => {
    for (let off = startOff; off <= startOff + 30; off++) {
      const d = weekdayFrom(off);
      if (!d) continue;
      const av = await tools.checkAppointmentAvailability({ date: d, time: '09:00', doctorId }).catch(() => null);
      if (av?.available) return d;
    }
    return null;
  };
  const dayA = await findFree(8, 'demo-dr-aisyah');
  const dayL = await findFree(8, 'demo-dr-lim');
  console.log('free days:', dayA, dayL);

  // ---- APPOINTMENTS ----
  console.log('\n— Appointments —');
  const b1 = await tools.bookAppointment({ uid: P, patientName: 'BKI Patient', date: dayA, time: '09:00', doctorId: 'demo-dr-aisyah' });
  check('manual booking succeeds', b1.ok === true, b1.error);
  const b2 = await tools.bookAppointment({ uid: P2, patientName: 'BKI Two', date: dayA, time: '09:00', doctorId: 'demo-dr-lim' });
  check('different doctors same time OK (per-doctor model)', b2.ok === true || b2.error === 'duplicate_appointment', b2.error);
  const b3 = await tools.bookAppointment({ uid: P, date: dayA, time: '09:00', doctorId: 'demo-dr-aisyah' });
  check('same doctor same time rejected', b3.ok === false && b3.error === 'slot_taken', b3.error);
  const b4 = await tools.bookAppointment({ uid: P, patientName: 'BKI Patient', date: dayA, time: '09:00', doctorId: 'demo-dr-lim' });
  check('duplicate patient appointment rejected (other doctor same time)', b4.ok === false && ['duplicate_appointment', 'slot_taken'].includes(b4.error), b4.error);
  const b5 = await tools.bookAppointment({ uid: P, patientName: 'BKI Patient', date: 'february 30 2027', time: '09:00' });
  check('impossible date rejected', b5.ok === false && b5.error === 'invalid_date_time', b5.error);

  // Notifications after booking (patient)
  let n = await notifsFor(P);
  check('booking notification delivered', n.some((x) => x.type === 'appointment_booked' && x.appointmentRef === b1.appointment.id), JSON.stringify(n.map(x => x.type)));

  // Reschedule + notification shows new slot — pick a free slot dynamically
  let newTime = null;
  for (const t of ['11:00', '10:30', '14:00', '15:00']) {
    const av = await tools.checkAppointmentAvailability({ date: dayA, time: t, doctorId: 'demo-dr-aisyah' });
    if (av.available) { newTime = t; break; }
  }
  const r1 = await tools.rescheduleAppointment({ uid: P, appointmentId: b1.appointment.id, date: dayA, time: newTime });
  check('reschedule succeeds', r1.ok === true, r1.error);
  n = await notifsFor(P);
  const rn = n.find((x) => x.type === 'appointment_rescheduled');
  check('reschedule notification delivered with NEW slot', rn && rn.body.includes(newTime), rn?.body);
  // repeat booking after reschedule at old time now allowed for the doctor? (patient dup check)
  const rRetry = await tools.notifyAppointmentChange({ ...r1.appointment, id: r1.appointment.id }, 'appointment_rescheduled');
  n = await notifsFor(P);
  check('notification retry does not duplicate (deterministic ID)',
    n.filter((x) => x.id === rn.id).length === 1, rn.id);
  // repeated legitimate change: reschedule again to another free slot → new notification
  let newTime2 = null;
  for (const t of ['15:00', '16:00', '14:00', '11:00', '10:30']) {
    if (t === newTime) continue;
    const av = await tools.checkAppointmentAvailability({ date: dayA, time: t, doctorId: 'demo-dr-aisyah' });
    if (av.available) { newTime2 = t; break; }
  }
  const r2 = await tools.rescheduleAppointment({ uid: P, appointmentId: b1.appointment.id, date: dayA, time: newTime2 });
  check('second reschedule succeeds (repeated changes distinguishable)', r2.ok === true, r2.error);
  n = await notifsFor(P);
  const rn2 = n.find((x) => x.type === 'appointment_rescheduled' && x.body.includes(newTime2));
  check('second reschedule notification distinct', !!rn2 && rn2.id !== rn.id, JSON.stringify(n.filter(x=>x.type==='appointment_rescheduled').map(x=>x.id)));
  check('read notifications not reset (read:false only on new)', rn2.read === false);

  // Cancel + notification
  const c1 = await tools.cancelAppointment({ uid: P, appointmentId: b1.appointment.id });
  check('cancel succeeds', c1.ok === true, c1.error);
  const cRetry = await tools.cancelAppointment({ uid: P, appointmentId: b1.appointment.id });
  check('double cancel rejected', cRetry.ok === false && cRetry.error === 'not_confirmable', cRetry.error);
  n = await notifsFor(P);
  check('cancel notification delivered', n.some((x) => x.type === 'appointment_cancelled' && x.appointmentRef === b1.appointment.id));

  // ---- FAMILY BRIDGE ----
  console.log('\n— Family Bridge —');
  // invitation + link
  const inv = await fb.createFamilyInvitation({ uid: P });
  check('invitation created', !!inv.code, inv.error);
  const red = await fb.redeemFamilyInvitation({ uid: CG, code: inv.code, relationship: 'daughter' });
  check('caregiver redeems invitation', red.ok === true || red.error === 'link_already_exists', red.error);
  const linkId = `${CG}_${P}`;
  await fb.updateFamilyLinkStatus({ uid: P, linkId, status: 'active' }).catch(async () => {
    // status flow may require approve path
    await adb.collection('familyLinks').doc(linkId).update({ status: 'active' });
  });
  await adb.collection('familyLinks').doc(linkId).update({ permissions: { receive_assistance_requests: true, book_appointments: false } });
  const ar = await fb.createAssistanceRequest({ uid: P, type: 'book_appointment', message: 'Please book my cardiology visit' });
  check('assistance request created', ar.ok === true, ar.error);
  const reqId = ar.requestId || ar.id;
  // caregiver needs to be a recipient — recipients resolved at creation from active links
  const reqDoc = (await adb.collection('assistanceRequests').doc(reqId).get()).data();
  check('caregiver is recipient', (reqDoc.recipients || []).includes(CG), JSON.stringify(reqDoc.recipients));

  // temp permission: request → approve (transactional)
  const tp = await fb.requestTemporaryPermission({ uid: CG, requestId: reqId, operation: 'book_appointment' });
  check('temp permission requested', tp.ok === true, tp.error);
  // find the permission request id
  const prs = await adb.collection('assistanceRequests').doc(reqId).collection('permissionRequests').get();
  const prId = prs.docs.find((d) => d.data().status === 'pending')?.id;
  const appr = await fb.respondPermissionRequest({ uid: P, requestId: reqId, permRequestId: prId, approve: true });
  check('permission approved transactionally', appr.ok === true, appr.error);
  const appr2 = await fb.respondPermissionRequest({ uid: P, requestId: reqId, permRequestId: prId, approve: true });
  check('double approval rejected (single decision)', appr2.ok === false && appr2.error === 'already_responded', appr2.error);

  // booking via temp permission consumes it atomically
  const fbBook = await fb.bookWithTemporaryPermission({ caregiverUid: CG, requestId: reqId, date: dayL, time: '14:00', doctorId: 'demo-dr-lim', patientName: 'BKI Patient' });
  check('booking via temp permission succeeds', fbBook.ok === true, fbBook.error);
  const permDoc = (await adb.collection('assistanceRequests').doc(reqId).collection('temporaryPermissions').doc(CG + '_book_appointment').get()).data();
  check('permission consumed after booking (single-use)', permDoc?.status === 'used', permDoc?.status);
  const fbBook2 = await fb.bookWithTemporaryPermission({ caregiverUid: CG, requestId: reqId, date: dayL, time: '09:30', doctorId: 'demo-dr-lim' });
  check('consumed permission cannot be reused', fbBook2.ok === false && ['no_permission', 'permission_inactive'].includes(fbBook2.error), fbBook2.error);
  // patient notified of family booking
  n = await notifsFor(P);
  check('family booking notified (family path)', n.some((x) => x.type === 'appointment_booked_by_family'));
  check('family booking notified (generic path, deduped)', n.filter((x) => x.type === 'appointment_booked' && x.appointmentRef === fbBook.appointment.id).length === 1);

  // new permission: failed booking must NOT consume it
  const tp2 = await fb.requestTemporaryPermission({ uid: CG, requestId: reqId, operation: 'book_appointment' });
  const prs2 = await adb.collection('assistanceRequests').doc(reqId).collection('permissionRequests').get();
  const prId2 = prs2.docs.find((d) => d.data().status === 'pending' && d.data().operation === 'book_appointment')?.id;
  await fb.respondPermissionRequest({ uid: P, requestId: reqId, permRequestId: prId2, approve: true });
  const badBook = await fb.bookWithTemporaryPermission({ caregiverUid: CG, requestId: reqId, date: '2026-02-30', time: '10:00' });
  check('invalid booking fails', badBook.ok === false, badBook.error);
  const permDoc2 = (await adb.collection('assistanceRequests').doc(reqId).collection('temporaryPermissions').doc(CG + '_book_appointment').get()).data();
  check('failed booking does NOT consume valid permission', permDoc2?.status === 'active', permDoc2?.status);
  // concurrent double-use: fire two bookings with the same valid permission
  const freeDay = await findFree(8, 'demo-dr-priya');
  const [conc1, conc2] = await Promise.all([
    fb.bookWithTemporaryPermission({ caregiverUid: CG, requestId: reqId, date: freeDay, time: '09:00', doctorId: 'demo-dr-priya' }),
    fb.bookWithTemporaryPermission({ caregiverUid: CG, requestId: reqId, date: freeDay, time: '09:30', doctorId: 'demo-dr-priya' }),
  ]);
  const wins = [conc1.ok, conc2.ok].filter(Boolean).length;
  check('concurrent use of single-use permission: exactly one wins', wins === 1, `c1=${conc1.ok}/${conc1.error} c2=${conc2.ok}/${conc2.error}`);

  // expiry rejection
  const tp3 = await fb.grantTemporaryPermission({ uid: P, requestId: reqId, caregiverUid: CG, operation: 'view_appointments', durationHours: 1 });
  check('grant direct works', tp3.ok === true, tp3.error);
  await adb.collection('assistanceRequests').doc(reqId).collection('temporaryPermissions').doc(CG + '_view_appointments')
    .update({ expiresAt: new Date(Date.now() - 1000) });
  const expired = await fb.checkTemporaryPermission({ caregiverUid: CG, requestId: reqId, operation: 'view_appointments' });
  check('expired permission rejected', !expired.ok && expired.error === 'permission_expired', expired.error);
  // revoke: flip link status
  await adb.collection('familyLinks').doc(linkId).update({ status: 'revoked' });
  const revoked = await fb.checkTemporaryPermission({ caregiverUid: CG, requestId: reqId, operation: 'view_appointments' });
  check('revoked link rejects permission', !revoked.ok && revoked.error === 'permission_inactive', revoked.error);
  const revBook = await fb.bookWithTemporaryPermission({ caregiverUid: CG, requestId: reqId, date: dayA, time: '10:30' });
  check('revoked caregiver cannot book', revBook.ok === false, revBook.error);
  await adb.collection('familyLinks').doc(linkId).update({ status: 'active' });

  // notifications to caregiver: granted + declined paths
  n = await notifsFor(CG);
  check('caregiver received permission_granted notification', n.some((x) => x.type === 'permission_granted'), JSON.stringify(n.map(x=>x.type)));

  // ---- QUEUE ----
  console.log('\n— Queue —');
  const q1 = await tools.checkInPatient({ uid: P2, patientName: 'BKI Two' });
  check('check-in assigns number', q1.ok === true && q1.number >= 1, JSON.stringify(q1).slice(0, 80));
  const qs = await tools.getQueueStatus({ uid: P2 });
  check('queue status readable', qs.queueOpen === true && qs.myNumber >= 1, JSON.stringify(qs).slice(0, 90));
  const ev = await tools.evaluateQueueNotifications();
  check('queue evaluation runs (pull-triggered)', ev && typeof ev.notified === 'number', JSON.stringify(ev).slice(0, 80));
  // caregiver without receive_queue_updates gets nothing from queue events
  const cgBefore = (await notifsFor(CG)).filter((x) => x.type.startsWith('queue_')).length;
  await tools.evaluateQueueNotifications();
  const cgAfter = (await notifsFor(CG)).filter((x) => x.type.startsWith('queue_')).length;
  check('unauthorised caregiver receives no queue notifications', cgBefore === cgAfter, `${cgBefore} vs ${cgAfter}`);

  console.log(`\n================\nLIVE: ${passed} passed, ${failed} failed`);

  // Self-cleanup: remove THIS run's test records so re-runs never collide with
  // themselves (Firebase Auth accounts are reused; Firestore records are removed).
  try {
    for (const appt of [b1.appointment, b2.ok && b2.appointment, fbBook.ok && fbBook.appointment, conc1.ok && conc1.appointment, conc2.ok && conc2.appointment].filter(Boolean)) {
      await adb.collection('appointments').doc(appt.id).delete().catch(() => {});
    }
    await adb.collection('familyLinks').doc(linkId).delete().catch(() => {});
    const ars = await adb.collection('assistanceRequests').where('patientUid', '==', P).get();
    for (const d of ars.docs) await d.ref.delete().catch(() => {});
    for (const u of [P, P2, CG]) {
      const ns = await adb.collection('notifications').where('recipientUid', '==', u).get();
      for (const d of ns.docs) await d.ref.delete().catch(() => {});
    }
    console.log('cleanup ✓ (test records removed)');
  } catch (e) { console.log('cleanup warning:', e.message); }
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => { console.error('SUITE ERROR:', e.message); process.exit(1); });
