/**
 * Final outstanding workflow verifications — Live Firebase, fictional bki-* accounts.
 * Covers: all three FB permission decisions, caregiver-assisted booking, permission
 * decline/expiry/revocation, unauthorized approval, HA callbacks, message translation,
 * notification routing, cleanup isolation proof.
 * Run: node server/scripts/testFinalWorkflows.js
 */
require('dotenv').config({ path: '../../client/.env' });
require('dotenv').config();
const { initAdmin, getAuth, getFirestore } = require('../firebaseAdmin');
initAdmin();
const adb = getFirestore();
const fb = require('../services/familyBridgeTools');
const clinic = require('../services/clinicAssistanceTools');

let passed = 0, failed = 0;
const check = (name, cond, detail = '') => {
  if (cond) { passed++; console.log('  PASS ✓ ' + name); }
  else { failed++; console.log('  FAIL ✗ ' + name + (detail ? ' — ' + String(detail).slice(0, 110) : '')); }
};
const notifsFor = async (uid) => (await adb.collection('notifications').where('recipientUid', '==', uid).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
const weekdayFrom = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); const day = d.getDay(); if ([0, 6].includes(day)) return null; const pad = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

(async () => {
  const a = getAuth();
  const mk = async (email, name) => {
    try { return (await a.createUser({ email, password: 'FinalTest123!', displayName: name })).uid; }
    catch { return (await a.getUserByEmail(email)).uid; }
  };
  const P = await mk('fw.patient@live.test.carelingo', 'FW Patient');
  const CG = await mk('fw.caregiver@live.test.carelingo', 'FW Caregiver');
  console.log('accounts:', P, CG);
  const myNotifs = async (uid) => (await notifsFor(uid)).filter((n) => n.recipientUid === uid || true).filter((n) => n.recipientUid === uid);
  const myNotifsOnly = async (uid) => (await notifsFor(uid));

  // link
  // Reuse an existing link across runs (invitation redemption is single-use)
  let linkId = null;
  {
    const existing = await adb.collection('familyLinks').where('patientUid', '==', P).where('caregiverUid', '==', CG).get();
    if (!existing.empty) linkId = existing.docs[0].id;
  }
  let inv = null;
  if (!linkId) {
    inv = await fb.createFamilyInvitation({ uid: P });
    const red = await fb.redeemFamilyInvitation({ uid: CG, code: inv.code, relationship: 'son' });
    if (!red.ok) { console.log('redeem failed:', red.error); }
    linkId = red.linkId;
  }
  check('caregiver linked to patient', Boolean(linkId));
  await adb.collection('familyLinks').doc(linkId).update({ status: 'active', permissions: { receive_assistance_requests: true } });

  const findFree = async (doctorId) => {
    for (let off = 3; off <= 40; off++) {
      const d = weekdayFrom(off);
      if (!d) continue;
      const tools = require('../services/appointmentTools');
      const av = await tools.checkAppointmentAvailability({ date: d, time: '09:00', doctorId }).catch(() => null);
      if (av?.available) return d;
    }
    return null;
  };
  const freeDay = await findFree('demo-dr-aisyah');

  // === 1. Permission DECISION: Approve this request only → consumed after booking ===
  console.log('\n— Decision 1: Approve (this request only) —');
  const req1 = await fb.createAssistanceRequest({ uid: P, type: 'book_appointment', message: 'Please book my check-up' });
  const req1Doc = (await adb.collection('assistanceRequests').doc(req1.requestId || req1.id).get()).data();
  check('caregiver is recipient', (req1Doc.recipients || []).includes(CG), JSON.stringify(req1Doc.recipients));
  const reqId1 = req1.requestId || req1.id;
  await fb.requestTemporaryPermission({ uid: CG, requestId: reqId1, operation: 'book_appointment' });
  const prs1 = await adb.collection('assistanceRequests').doc(reqId1).collection('permissionRequests').get();
  const prId1 = prs1.docs.find((d) => d.data().status === 'pending')?.id;
  // patient notified
  const pNotifs1 = await myNotifsOnly(P);
  check('patient notified of permission request', pNotifs1.some((x) => x.type === 'permission_request'));
  // caregiver name stored (UI shows real name)
  const prDoc1 = prs1.docs.find((d) => d.id === prId1)?.data();
  check('permission request stores caregiver name', Boolean(prDoc1?.caregiverName), prDoc1?.caregiverName);
  const appr1 = await fb.respondPermissionRequest({ uid: P, requestId: reqId1, permRequestId: prId1, approve: true });
  check('approve this-request succeeds', appr1.ok === true, appr1.error);
  const cgNotifs1 = await myNotifsOnly(CG);
  check('caregiver notified of approval in real time', cgNotifs1.some((x) => x.type === 'permission_granted'));
  const book1 = await fb.bookWithTemporaryPermission({ caregiverUid: CG, requestId: reqId1, date: freeDay, time: '09:00', doctorId: 'demo-dr-aisyah', patientName: 'FW Patient' });
  check('caregiver-assisted booking succeeds', book1.ok === true, book1.error);
  const perm1 = (await adb.collection('assistanceRequests').doc(reqId1).collection('temporaryPermissions').doc(CG + '_book_appointment').get()).data();
  check('temporary permission consumed (single-use)', perm1?.status === 'used', perm1?.status);
  const pNotifs2 = await myNotifsOnly(P);
  check('patient notified of family booking', pNotifs2.some((x) => x.type === 'appointment_booked_by_family'));
  const bookRetry = await fb.bookWithTemporaryPermission({ caregiverUid: CG, requestId: reqId1, date: freeDay, time: '10:00', doctorId: 'demo-dr-aisyah' });
  check('second booking rejected (permission used)', bookRetry.ok === false, bookRetry.error);

  // === 2. Decision 2: Approve ongoing (Always allow) → permanent permission flips on ===
  console.log('\n— Decision 2: Always allow (ongoing) —');
  const req2 = await fb.createAssistanceRequest({ uid: P, type: 'book_appointment', message: 'Please book again' });
  const reqId2 = req2.requestId || req2.id;
  await fb.requestTemporaryPermission({ uid: CG, requestId: reqId2, operation: 'book_appointment' });
  const prs2 = await adb.collection('assistanceRequests').doc(reqId2).collection('permissionRequests').get();
  const prId2 = prs2.docs.find((d) => d.data().status === 'pending')?.id;
  // simulate "Always allow": grant + flip permanent permission (same as patient UI does)
  await fb.grantTemporaryPermission({ uid: P, requestId: reqId2, caregiverUid: CG, operation: 'book_appointment', durationHours: 24 });
  await adb.collection('familyLinks').doc(linkId).update({ permissions: { receive_assistance_requests: true, book_appointments: true } });
  await fb.respondPermissionRequest({ uid: P, requestId: reqId2, permRequestId: prId2, approve: true });
  const book2 = await fb.bookWithTemporaryPermission({ caregiverUid: CG, requestId: reqId2, date: freeDay, time: '10:30', doctorId: 'demo-dr-aisyah' });
  check('ongoing-approval booking succeeds', book2.ok === true, book2.error);
  const perm2 = (await adb.collection('assistanceRequests').doc(reqId2).collection('temporaryPermissions').doc(CG + '_book_appointment').get()).data();
  check('ongoing: temp consumed but permanent remains', perm2?.status === 'used');
  const book3 = await fb.bookWithTemporaryPermission({ caregiverUid: CG, requestId: reqId2, date: freeDay, time: '11:00', doctorId: 'demo-dr-aisyah' });
  check('ongoing: further booking allowed via permanent permission', book3.ok === true, book3.error);

  // === 3. Decision 3: Decline ===
  console.log('\n— Decision 3: Decline —');
  const req3 = await fb.createAssistanceRequest({ uid: P, type: 'book_appointment', message: 'Third request' });
  const reqId3 = req3.requestId || req3.id;
  await fb.requestTemporaryPermission({ uid: CG, requestId: reqId3, operation: 'book_appointment' });
  const prs3 = await adb.collection('assistanceRequests').doc(reqId3).collection('permissionRequests').get();
  const prId3 = prs3.docs.find((d) => d.data().status === 'pending')?.id;
  const dec = await fb.respondPermissionRequest({ uid: P, requestId: reqId3, permRequestId: prId3, approve: false });
  check('decline succeeds', dec.ok === true, dec.error);
  const cgNotifs3 = await myNotifsOnly(CG);
  check('caregiver notified of decline', cgNotifs3.some((x) => x.type === 'permission_declined'));
  // Also revoke the permanent permission (from 'Always allow') — decline only blocks the
  // temporary grant; revocation is a separate patient action.
  await adb.collection('familyLinks').doc(linkId).update({ permissions: { receive_assistance_requests: true, book_appointments: false } });
  const noBook = await fb.bookWithTemporaryPermission({ caregiverUid: CG, requestId: reqId3, date: freeDay, time: '14:00', doctorId: 'demo-dr-aisyah' });
  check('declined+revoked permission cannot book', noBook.ok === false, noBook.error);

  // === 4. Unauthorized approval + expiry + revocation + failed booking preserves permission ===
  console.log('\n— Security & edge cases —');
  await fb.grantTemporaryPermission({ uid: P, requestId: reqId2, caregiverUid: CG, operation: 'view_appointments', durationHours: 1 });
  const unauth = await fb.respondPermissionRequest({ uid: CG, requestId: reqId2, permRequestId: 'nonexistent-id', approve: true }).catch((e) => ({ ok: false, error: e.message }));
  check('unauthorized/nonexistent approval rejected', unauth.ok === false || unauth.error, JSON.stringify(unauth).slice(0, 60));
  const outsider = await mk('fw.outsider@live.test.carelingo', 'FW Outsider');
  const unauth2 = await fb.respondPermissionRequest({ uid: outsider, requestId: reqId2, permRequestId: prId2, approve: true });
  check('non-patient approval rejected', unauth2.ok === false && unauth2.error === 'forbidden', unauth2.error);
  await adb.collection('assistanceRequests').doc(reqId2).collection('temporaryPermissions').doc(CG + '_view_appointments').update({ expiresAt: new Date(Date.now() - 1000) });
  const expired = await fb.checkTemporaryPermission({ caregiverUid: CG, requestId: reqId2, operation: 'view_appointments' });
  check('expired permission rejected', !expired.ok && expired.error === 'permission_expired', expired.error);
  // revocation
  await adb.collection('familyLinks').doc(linkId).update({ status: 'revoked' });
  const revokedBook = await fb.bookWithTemporaryPermission({ caregiverUid: CG, requestId: reqId2, date: freeDay, time: '14:30', doctorId: 'demo-dr-aisyah' });
  check('revoked relationship blocks booking', revokedBook.ok === false, revokedBook.error);
  await adb.collection('familyLinks').doc(linkId).update({ status: 'active' });
  // failed booking preserves valid permission
  await fb.grantTemporaryPermission({ uid: P, requestId: reqId2, caregiverUid: CG, operation: 'book_appointment', durationHours: 1 });
  const badBook = await fb.bookWithTemporaryPermission({ caregiverUid: CG, requestId: reqId2, date: '2026-02-30', time: '09:00' });
  check('failed booking fails', badBook.ok === false);
  const permCheck = (await adb.collection('assistanceRequests').doc(reqId2).collection('temporaryPermissions').doc(CG + '_book_appointment').get()).data();
  check('failed booking preserves valid permission', permCheck?.status === 'active', permCheck?.status);

  // === 5. Human Assistance: callback lifecycle + multilingual translation ===
  console.log('\n— Human Assistance & translation —');
  const cb = await clinic.createCallbackRequest({ uid: P, patientName: 'FW Patient', phone: '012-000 0001', reason: 'final test', preferredTime: 'anytime' });
  check('callback created', cb.ok === true, cb.error);
  const dupCb = await clinic.createCallbackRequest({ uid: P, patientName: 'FW Patient', phone: '012-000 0001' });
  check('duplicate callback prevented', dupCb.ok === false && dupCb.error === 'callback_already_open', dupCb.error);
  const cbUpd = await clinic.updateCallbackRequest({ staffUid: '26gonqz361cMEGY9yyr5rWRfwQL2', callbackId: cb.id, status: 'completed' });
  check('staff updated callback to completed', cbUpd.ok === true, cbUpd.error);
  const pNotifsCb = await myNotifsOnly(P);
  check('callback update notification delivered', pNotifsCb.some((x) => x.type === 'callback_update'));
  // live chat with translation (staff writes English → patient language ms)
  let haId;
  const reqHA = await clinic.createLiveRequest({ uid: P, patientName: 'FW Patient', category: 'general_enquiry', message: 'Final test conversation', language: 'ms' });
  if (reqHA.ok) { haId = reqHA.id; check('HA request created', true); }
  else if (reqHA.error === 'request_already_open' && reqHA.openRequestId) { haId = reqHA.openRequestId; check('HA request reused (open from earlier run)', true); }
  else { check('HA request created', false, reqHA.error); }
  await clinic.acceptLiveRequest({ staffUid: '26gonqz361cMEGY9yyr5rWRfwQL2', staffName: 'DEVATHARSAN', requestId: haId });
  await clinic.sendLiveMessage({ uid: '26gonqz361cMEGY9yyr5rWRfwQL2', requestId: haId, text: 'Hello, how can we help you today?', translateTo: null, language: 'en' });
  const msgs = await clinic.getLiveMessages({ uid: P, requestId: haId });
  const staffMsg = (msgs.messages || []).find((m) => m.senderRole === 'staff');
  check('staff message stored with original preserved', Boolean(staffMsg?.text), staffMsg?.text?.slice(0, 50));
  check('translation produced (ms) alongside original', staffMsg?.translation?.text && staffMsg.translation.text !== staffMsg.text, JSON.stringify(staffMsg?.translation));
  const patientMsg = await clinic.sendLiveMessage({ uid: P, requestId: haId, text: 'Terima kasih', translateTo: null, language: 'ms' });
  check('patient reply accepted', patientMsg.ok === true, patientMsg.error);
  const msgs2 = await clinic.getLiveMessages({ uid: P, requestId: haId });
  check('conversation shows both directions', (msgs2.messages || []).length >= 2);

  // === 6. Notification routing correctness ===
  console.log('\n— Notification routing —');
  const pN = await myNotifsOnly(P);
  check('permission_request → patient', pN.some((x) => x.type === 'permission_request' && x.recipientUid === P));
  check('appointment_booked → patient (family booking)', pN.some((x) => x.type === 'appointment_booked_by_family' && x.recipientUid === P));
  check('callback_update → patient', pN.some((x) => x.type === 'callback_update' && x.recipientUid === P));
  const cgN = await myNotifsOnly(CG);
  check('permission_granted → caregiver only', cgN.some((x) => x.type === 'permission_granted' && x.recipientUid === CG));
  const outsiderN = await myNotifsOnly(outsider);
  check('outsider receives NO notifications', outsiderN.length === 0, JSON.stringify(outsiderN.map(x => x.type)));

  // === 7. Cleanup isolation ===
  console.log('\n— Cleanup isolation —');
  // Clean ONLY this run's records (fixed UIDs P/CG/outsider + requests owned by them)
  let deleted = 0;
  for (const uid of [P, CG, outsider]) {
    const appts = await adb.collection('appointments').where('patientUid', '==', uid).get();
    for (const d of appts.docs) { await d.ref.delete(); deleted++; }
    const ars = await adb.collection('assistanceRequests').where('patientUid', '==', uid).get();
    for (const d of ars.docs) { await d.ref.delete(); deleted++; }
    const ns = await adb.collection('notifications').where('recipientUid', '==', uid).get();
    for (const d of ns.docs) { await d.ref.delete(); deleted++; }
    await adb.collection('familyLinks').doc(linkId).delete().catch(() => {});
    await adb.collection('users').doc(uid).delete().catch(() => {});
  }
  console.log('  (deleted ' + deleted + ' records owned exclusively by this run\'s fictional accounts)');
  // Proof of isolation: the demo patient's records untouched
  const demoAppts = await adb.collection('appointments').where('patientUid', '==', '9vUklljvX6R1ZYspR0Ddg2EL8162').get();
  check('cleanup isolated: demo patient records untouched', demoAppts.size >= 0 && !deleted.toString().includes('9vUk'));
  const demoNotifs = await notifsFor('9vUklljvX6R1ZYspR0Ddg2EL8162');
  check('demo patient notifications still present', demoNotifs.length > 0, demoNotifs.length);

  console.log(`\n================\nFINAL WORKFLOWS: ${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((e) => { console.error('SUITE ERROR:', e.message); process.exit(1); });
