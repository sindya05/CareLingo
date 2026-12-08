/**
 * CareLingo backend hardening test suite (no credentials required).
 *
 * Layers:
 *  1. Pure logic — date/time parsing, duration clamping (via function re.exports).
 *  2. Mocked Firestore — exercises booking transactions, permission consumption,
 *     approvals and revocations with an in-memory document store that emulates
 *     Firestore transaction serialisation (a tx that throws rolls back ALL its writes).
 *
 * Run: node server/scripts/testHardeningV2.js
 * Exit code 0 = all pass. Live Firebase/ILMU integration tests remain separate.
 */
process.env.FIREBASE_SERVICE_ACCOUNT_PATH = '';

  // Install the in-memory Firestore stub BEFORE any tools module loads.
  const admin = require('firebase-admin');
  require('./firestoreStub')(admin);

let passed = 0, failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.error(`  ✗ ${name}${detail ? ' — ' + detail : ''}`); }
}

// ---------------------------------------------------------------- pure logic
console.log('\n— Fix 3: strict calendar validation —');
const tools = require('../services/appointmentTools');
check('feb 30 rejected', tools.parseDateToISO('february 30') === null);
check('feb 31 rejected', tools.parseDateToISO('february 31') === null);
check('apr 31 rejected', tools.parseDateToISO('april 31st') === null);
check('feb 29 2027 (non-leap) rejected', tools.parseDateToISO('february 29 2027') === null);
check('2026-02-30 rejected', tools.parseDateToISO('2026-02-30') === null);
const leap = tools.parseDateToISO('2028-02-29');
check('2028-02-29 (leap) accepted', leap && leap.iso === '2028-02-29');
const leapWord = tools.parseDateToISO('february 29 2028');
check('word "february 29 2028" (leap) accepted', leapWord && leapWord.iso === '2028-02-29');
check('december 16 valid', tools.parseDateToISO('december 16')?.iso === '2026-12-16');
check('31 december valid', tools.parseDateToISO('31 december')?.iso === '2026-12-31');
check('tomorrow valid', /^\d{4}-\d{2}-\d{2}$/.test(tools.parseDateToISO('tomorrow')?.iso || ''));
check('multilingual 今天 (today)', tools.parseDateToISO('今天')?.iso === tools.parseDateToISO('today')?.iso);
check('ms esok (tomorrow)', tools.parseDateToISO('esok')?.iso === tools.parseDateToISO('tomorrow')?.iso);
check('tamil நாளை (tomorrow)', tools.parseDateToISO('நாளை')?.iso === tools.parseDateToISO('tomorrow')?.iso);

console.log('\n— Fix 3: booking refuses impossible dates —');
(async () => {
  const bad = await tools.bookAppointment({ uid: 'u1', date: 'february 30', time: '10:00' });
  check('bookAppointment(feb 30) → invalid_date_time', bad.ok === false && bad.error === 'invalid_date_time');
  const past = await tools.bookAppointment({ uid: 'u1', date: '2020-01-01', time: '10:00' });
  check('bookAppointment(explicit past year) → year_unclear (never silently changed)', past.ok === false && past.error === 'year_unclear');

  // -------------------------------------------------- mocked Firestore layer
  console.log('\n— mocked Firestore: booking integrity & permissions —');
  // Reuse the stub's live document store (installed at the top of this file)
  const store = require('firebase-admin/firestore').getFirestore().__store;

  const fb = require('../services/familyBridgeTools');

  // Seed doctors with overlapping schedules (same time slots) — per-doctor model
  store.set('doctors/docA', { id: 'docA', name: 'Dr A', department: 'General', clinicId: 'demo-clinic-kl', workingDays: ['mon', 'tue', 'wed', 'thu', 'fri'], active: true });
  store.set('doctors/docB', { id: 'docB', name: 'Dr B', department: 'Cardiology', clinicId: 'demo-clinic-kl', workingDays: ['mon', 'tue', 'wed', 'thu', 'fri'], active: true });

  // Find next Monday's ISO date (doctors work mon–fri)
  const d = new Date();
  const delta = ((1 - d.getDay() + 7) % 7) || 7;
  d.setDate(d.getDate() + delta);
  const pad = (n) => String(n).padStart(2, '0');
  const monday = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  console.log('\n— Fix 10: per-doctor availability —');
  const av = await tools.checkAppointmentAvailability({ date: monday, time: '10:00' });
  check('10:00 available when no bookings', av.available === true);
  check('both doctors offered', (av.doctors || []).length === 2);

  const bA = await tools.bookAppointment({ uid: 'p1', date: monday, time: '10:00', doctorId: 'docA' });
  check('Dr A booked at 10:00', bA.ok === true, JSON.stringify(bA));
  const bB = await tools.bookAppointment({ uid: 'p2', date: monday, time: '10:00', doctorId: 'docB' });
  check('Dr B can ALSO book 10:00 (per-doctor model)', bB.ok === true, JSON.stringify(bB));
  const clash = await tools.bookAppointment({ uid: 'p3', date: monday, time: '10:00', doctorId: 'docA' });
  check('same-doctor double-booking rejected', clash.ok === false && clash.error === 'slot_taken');
  // p1 books docB at 09:00 (free), then attempts docA also at 09:00 — only the
  // patient-overlap rule can reject it (different doctor, same patient, same time)
  const first09 = await tools.bookAppointment({ uid: 'p1', date: monday, time: '09:00', doctorId: 'docB' });
  check('p1 books docB 09:00 (free slot, different doctor)', first09.ok === true, JSON.stringify(first09.error || ''));
  const dupSamePatient = await tools.bookAppointment({ uid: 'p1', date: monday, time: '09:00', doctorId: 'docA' });
  check('patient-level overlap rejected (Fix 4)', dupSamePatient.ok === false && dupSamePatient.error === 'duplicate_appointment', JSON.stringify(dupSamePatient));
  // p2's docB/10:00 slot: p1 attempting docB at the SAME time is a doctor clash → slot_taken
  const doctorClash = await tools.bookAppointment({ uid: 'p1', date: monday, time: '10:00', doctorId: 'docB' });
  check('same doctor+time clash (different patients) → slot_taken', doctorClash.ok === false && doctorClash.error === 'slot_taken');

  // Availability must agree with booking rules
  const avAfter = await tools.checkAppointmentAvailability({ date: monday, time: '10:00', doctorId: 'docA' });
  check('availability agrees: docA 10:00 unavailable', avAfter.available === false);
  const avAfterB = await tools.checkAppointmentAvailability({ date: monday, time: '10:00', doctorId: 'docB' });
  check('availability agrees: docB 10:00 unavailable after booking', avAfterB.available === false);

  console.log('\n— Fix 2: reschedule races —');
  const apptId = bA.appointment.id;
  const apptRef = () => store.get(`appointments/${apptId}`);
  // concurrent cancel then reschedule (cancel first in serialised queue)
  const cancelP = tools.cancelAppointment({ uid: 'p1', appointmentId: apptId });
  const reschedP = tools.rescheduleAppointment({ uid: 'p1', appointmentId: apptId, date: monday, time: '11:00' });
  const [cRes, rRes] = await Promise.all([cancelP, reschedP]);
  const oneFailed = (cRes.ok === true && rRes.ok === false && rRes.error === 'not_confirmable')
    || (rRes.ok === true && cRes.ok === false && cRes.error === 'not_confirmable');
  check('cancel + concurrent reschedule: exactly one wins, no resurrection', oneFailed, JSON.stringify({ cRes, rRes }));
  if (cRes.ok === true) check('appointment stayed cancelled', apptRef().status === 'cancelled');
  if (rRes.ok === true) check('reschedule kept confirmed + history', apptRef().status === 'confirmed' && (apptRef().history || []).length === 1);

  // forbidden reschedule (different owner)
  const otherDoc = await tools.bookAppointment({ uid: 'p2', date: monday, time: '15:00', doctorId: 'docA' });
  const stolen = await tools.rescheduleAppointment({ uid: 'p9', appointmentId: otherDoc.appointment.id, date: monday, time: '16:00' });
  check('reschedule of another patient → forbidden', stolen.ok === false && stolen.error === 'forbidden');

  console.log('\n— Fix 9: atomic single-use permission —');
  // Build request + active permission + active link
  store.set('assistanceRequests/req1', { patientUid: 'p10', recipients: ['cg1'], status: 'pending', type: 'book_appointment' });
  store.set('assistanceRequests/req1/temporaryPermissions/cg1_book_appointment', { caregiverUid: 'cg1', operation: 'book_appointment', status: 'active', expiresAt: new Date(Date.now() + 3600 * 1000) });
  store.set(`familyLinks/cg1_p10`, { caregiverUid: 'cg1', patientUid: 'p10', status: 'active', permissions: {} });

  const book1 = fb.bookWithTemporaryPermission({ caregiverUid: 'cg1', requestId: 'req1', date: monday, time: '14:00', patientName: 'Aunty Mei' });
  const book2 = fb.bookWithTemporaryPermission({ caregiverUid: 'cg1', requestId: 'req1', date: monday, time: '16:30', patientName: 'Aunty Mei' });
  const [r1, r2] = await Promise.all([book1, book2]);
  const wins = [r1, r2].filter((r) => r.ok === true);
  const loses = [r1, r2].filter((r) => r.ok === false);
  check('exactly one concurrent single-use booking succeeds', wins.length === 1, JSON.stringify({ r1: r1.ok, r2: r2.ok }));
  check('loser gets permission_inactive', loses.length === 1 && loses[0].error === 'permission_inactive', JSON.stringify(loses[0]));
  check('winner booking recorded', wins[0].appointment && wins[0].viaTemporaryPermission === true);
  check('permission consumed after success', store.get('assistanceRequests/req1/temporaryPermissions/cg1_book_appointment').status === 'used');

  // Failed booking must NOT consume a valid permission
  store.set('assistanceRequests/req2', { patientUid: 'p10', recipients: ['cg1'], status: 'pending' });
  store.set('assistanceRequests/req2/temporaryPermissions/cg1_book_appointment', { caregiverUid: 'cg1', operation: 'book_appointment', status: 'active', expiresAt: new Date(Date.now() + 3600 * 1000) });
  const failedBooking = await fb.bookWithTemporaryPermission({ caregiverUid: 'cg1', requestId: 'req2', date: 'february 30', time: '10:00' });
  check('failed booking surfaces invalid_date_time', failedBooking.ok === false && failedBooking.error === 'invalid_date_time');
  check('permission preserved after failed booking', store.get('assistanceRequests/req2/temporaryPermissions/cg1_book_appointment').status === 'active');

  // Expired permission fails closed
  store.set('assistanceRequests/req3', { patientUid: 'p10', recipients: ['cg1'], status: 'pending' });
  store.set('assistanceRequests/req3/temporaryPermissions/cg1_book_appointment', { caregiverUid: 'cg1', operation: 'book_appointment', status: 'active', expiresAt: new Date(Date.now() - 1000) });
  const expired = await fb.bookWithTemporaryPermission({ caregiverUid: 'cg1', requestId: 'req3', date: monday, time: '14:00' });
  check('expired permission rejected', expired.ok === false && ['permission_expired', 'permission_denied'].includes(expired.error), JSON.stringify(expired));
  check('expired permission marked', store.get('assistanceRequests/req3/temporaryPermissions/cg1_book_appointment').status === 'expired');

  // Missing expiresAt (corrupted record) fails closed — never permanent
  store.set('assistanceRequests/req4', { patientUid: 'p10', recipients: ['cg1'], status: 'pending' });
  store.set('assistanceRequests/req4/temporaryPermissions/cg1_book_appointment', { caregiverUid: 'cg1', operation: 'book_appointment', status: 'active' });
  const corrupted = await fb.checkTemporaryPermission({ caregiverUid: 'cg1', requestId: 'req4', operation: 'book_appointment' });
  check('corrupted (no expiresAt) permission fails closed', corrupted.ok === false && corrupted.error === 'permission_expired', JSON.stringify(corrupted));

  console.log('\n— Fix 1: duration validation —');
  const mk = async (h) => {
    store.set('assistanceRequests/reqd', { patientUid: 'p10', recipients: ['cg1'], status: 'pending' });
    const r = await fb.grantTemporaryPermission({ uid: 'p10', requestId: 'reqd', caregiverUid: 'cg1', operation: 'view_appointments', durationHours: h });
    return r;
  };
  const r24 = await mk(24);
  check('24h grant OK', r24.ok === true);
  const r72 = await mk(72);
  check('72h grant OK (max)', r72.ok === true);
  const r73 = await mk(73);
  check('73h rejected (over max)', r73.ok === false && r73.error === 'duration_exceeds_max');
  const rNaN = await mk('abc');
  check('malformed duration rejected', rNaN.ok === false && rNaN.error === 'invalid_duration');
  const rNeg = await mk(-5);
  check('negative duration rejected', rNeg.ok === false && rNeg.error === 'invalid_duration');
  const rDefault = await mk(undefined);
  check('missing duration defaults to 24h', rDefault.ok === true);

  console.log('\n— Fix 6: concurrent approval race —');
  store.set('assistanceRequests/req5', { patientUid: 'p10', recipients: ['cg1'], status: 'pending' });
  store.set('familyLinks/cg1_p10', { caregiverUid: 'cg1', patientUid: 'p10', status: 'active' });
  // create one pending permissionRequest (simulating caregiver ask)
  store.set('assistanceRequests/req5/permissionRequests/pr1', { caregiverUid: 'cg1', operation: 'view_appointments', status: 'pending' });
  const [a1, a2] = await Promise.all([
    fb.respondPermissionRequest({ uid: 'p10', requestId: 'req5', permRequestId: 'pr1', approve: true }),
    fb.respondPermissionRequest({ uid: 'p10', requestId: 'req5', permRequestId: 'pr1', approve: true }),
  ]);
  const approvalsWon = [a1, a2].filter((r) => r.ok === true);
  check('only one concurrent approval succeeds', approvalsWon.length === 1, JSON.stringify({ a1: a1.ok, a2: a2.ok, e1: a1.error, e2: a2.error }));
  check('permission created exactly once', store.get('assistanceRequests/req5/temporaryPermissions/cg1_view_appointments') !== undefined);

  const [d1, d2] = await Promise.all([
    fb.respondPermissionRequest({ uid: 'p10', requestId: 'req5', permRequestId: 'pr1', approve: false }),
    fb.respondPermissionRequest({ uid: 'p10', requestId: 'req5', permRequestId: 'pr1', approve: false }),
  ]);
  check('post-decision responses rejected (already_responded)', d1.ok === false && d2.ok === false && d1.error === 'already_responded' && d2.error === 'already_responded');

  console.log('\n— Fix 7: permission update on revoked link —');
  store.set('familyLinks/cg9_p11', { caregiverUid: 'cg9', patientUid: 'p11', status: 'revoked' });
  const revokedUpdate = await fb.updateFamilyPermissions({ uid: 'p11', linkId: 'cg9_p11', permissions: { view_appointments: true } });
  check('permission update on revoked link rejected', revokedUpdate.ok === false && revokedUpdate.error === 'no_active_link', JSON.stringify(revokedUpdate));
  const foreignUpdate = await fb.updateFamilyPermissions({ uid: 'p12', linkId: 'cg9_p11', permissions: { view_appointments: true } });
  check('permission update by non-owner rejected', foreignUpdate.ok === false && foreignUpdate.error === 'forbidden');

  console.log('\n— Fix 5: legacy reply migration authorisation —');
  store.set('assistanceRequests/req6', { patientUid: 'p20', recipients: ['cg20'], response: 'Old reply text', respondedAt: null });
  const outsider = await fb.migrateLegacyReply({ uid: 'intruder', requestId: 'req6' });
  check('unauthorised migration rejected', outsider.ok === false && outsider.error === 'forbidden');
  const noUid = await fb.migrateLegacyReply({ requestId: 'req6' });
  check('unauthenticated migration rejected', noUid.ok === false && noUid.error === 'forbidden');
  const patient = await fb.migrateLegacyReply({ uid: 'p20', requestId: 'req6' });
  check('participant migration succeeds once', patient.ok === true && patient.migrated === true);
  const patient2 = await fb.migrateLegacyReply({ uid: 'p20', requestId: 'req6' });
  check('repeat migration is a no-op (no duplicates)', patient2.ok === true && patient2.migrated === false);

  // ------------------------------------------------------------- summary
  console.log(`\n==================\n${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => { console.error('SUITE ERROR:', e); process.exit(1); });
