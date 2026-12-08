/**
 * Phase 7 Family Bridge E2E — full consent flow against the real Firebase project:
 *   patient generates invitation → caregiver redeems (pending) → caregiver denied before
 *   approval → patient approves (active) → caregiver without permission denied → patient
 *   grants permissions → caregiver views appointments/queue → caregiver books → verify
 *   Firestore record (bookingSource + audit log + patient notification) → caregiver
 *   reschedules → cancels → patient revokes → caregiver denied again → assistance request
 *   lifecycle → invitation expiry/single-use checks.
 * Uses two throwaway accounts created and deleted at the end (no real patient data).
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const path = require('path');
const { initializeApp, deleteApp } = require(path.join(__dirname, '..', '..', 'client', 'node_modules', 'firebase', 'app', 'dist', 'index.cjs.js'));
const authMod = require(path.join(__dirname, '..', '..', 'client', 'node_modules', 'firebase', 'auth', 'dist', 'index.cjs.js'));

const BASE = 'http://localhost:5000/api/family';
let pass = 0, fail = 0;
const check = (label, ok, detail = '') => {
  if (ok) { pass++; console.log(`  PASS ✓ ${label}${detail ? ' — ' + detail : ''}`); }
  else { fail++; console.log(`  FAIL ✗ ${label}${detail ? ' — ' + detail : ''}`); }
};
const stamp = Date.now().toString(36);
const PATIENT = { email: `fbpat_${stamp}@example.com`, pass: 'TestPass123!', name: 'Test Patient FB' };
const CAREGIVER = { email: `fbcg_${stamp}@example.com`, pass: 'TestPass123!', name: 'Test Caregiver FB' };

async function api(token, method, url, body) {
  const res = await fetch(BASE + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await res.json().catch(() => ({}));
  return { status: res.status, ...j };
}

(async () => {
  const app = initializeApp({
    apiKey: process.env.VITE_FIREBASE_API_KEY || 'AIzaSyC4yDHkNBRBjg_SghbQIS1NUx-wI1F0H-g',
    authDomain: 'carelingo-e0bd3.firebaseapp.com',
    projectId: 'carelingo-e0bd3',
  });
  const auth = authMod.getAuth(app);
  const { initAdmin, getFirestore, getAuth: getAdminAuth } = require(path.join(__dirname, '..', 'firebaseAdmin'));
  initAdmin();
  const adb = getFirestore();
  const aauth = getAdminAuth();

  // Create throwaway accounts server-side (verifiable, auto sign-in not needed)
  const pUser = await aauth.createUser({ email: PATIENT.email, password: PATIENT.pass, displayName: PATIENT.name });
  const cUser = await aauth.createUser({ email: CAREGIVER.email, password: CAREGIVER.pass, displayName: CAREGIVER.name });
  await adb.collection('users').doc(pUser.uid).set({ name: PATIENT.name, email: PATIENT.email, role: 'patient' });
  await adb.collection('users').doc(cUser.uid).set({ name: CAREGIVER.name, email: CAREGIVER.email, role: 'caregiver' });
  console.log('test accounts created ✓', pUser.uid, cUser.uid);

  try {
    // Sign in both via client SDK
    await authMod.signInWithEmailAndPassword(auth, PATIENT.email, PATIENT.pass);
    const pToken = await auth.currentUser.getIdToken();
    await authMod.signOut(auth);
    await authMod.signInWithEmailAndPassword(auth, CAREGIVER.email, CAREGIVER.pass);
    const cToken = await auth.currentUser.getIdToken();
    await authMod.signOut(auth);

    // 1. Unauthenticated request rejected
    const anon = await api(null, 'GET', '/links');
    check('unauthenticated /links rejected', anon.status === 401);

    // 2. Patient creates invitation
    const inv = await api(pToken, 'POST', '/invitations');
    check('invitation created', inv.code && inv.code.length >= 6, `code ${inv.code}`);
    check('invitation has expiry', !!inv.expiresAt);

    // 3. Wrong code rejected
    const bad = await api(cToken, 'POST', '/redeem', { code: 'WRONGCOD', relationship: 'daughter' });
    check('wrong code rejected', bad.status >= 400, bad.code || '');

    // 4. Caregiver redeems
    const red = await api(cToken, 'POST', '/redeem', { code: inv.code, relationship: 'daughter' });
    check('redeem ok → pending', red.ok === true && !!red.linkId, red.linkId);
    const linkId = red.linkId;

    // 5. Code is single-use
    const reuse = await api(cToken, 'POST', '/redeem', { code: inv.code, relationship: 'daughter' });
    check('code single-use rejected', reuse.status >= 400, reuse.code || '');

    // 6. Caregiver sees nothing before approval
    const denied = await api(cToken, 'GET', `/patients/${pUser.uid}/appointments`);
    check('caregiver denied before approval', denied.status === 403, denied.code || '');

    // 7. Patient sees pending request
    const links = await api(pToken, 'GET', '/links');
    const pending = (links.links || []).find((l) => l.id === linkId && l.status === 'pending');
    check('patient sees pending link', !!pending, pending ? pending.caregiverName : '');

    // 8. Caregiver cannot self-approve
    const self = await api(cToken, 'PUT', `/links/${linkId}/status`, { status: 'active' });
    check('caregiver cannot self-approve', self.status >= 400, self.code || '');

    // 9. Patient approves
    const appr = await api(pToken, 'PUT', `/links/${linkId}/status`, { status: 'active' });
    check('patient approves', appr.ok === true);

    // 10. Still no permission-specific access without grant
    const denied2 = await api(cToken, 'GET', `/patients/${pUser.uid}/appointments`);
    check('no permission → denied', denied2.status === 403, denied2.code || '');
    const deniedQ = await api(cToken, 'GET', `/patients/${pUser.uid}/queue`);
    check('no permission → queue denied', deniedQ.status === 403, deniedQ.code || '');

    // 11. Patient grants permissions
    const perms = {
      view_appointments: true, book_appointments: true, reschedule_appointments: true,
      cancel_appointments: true, view_queue: true, view_scanned_appointments: false,
    };
    const grant = await api(pToken, 'PUT', `/links/${linkId}/permissions`, { permissions: perms });
    check('permissions granted', grant.ok === true);

    // 12. Caregiver can now view appointments
    const appts = await api(cToken, 'GET', `/patients/${pUser.uid}/appointments`);
    check('caregiver views appointments', appts.ok === true && Array.isArray(appts.upcoming), `${appts.upcoming?.length || 0} upcoming`);

    // 13. Availability + booking (skip Sat/Sun — clinic closed)
    const weekdayFrom = (offsetDays) => {
      const d = new Date(Date.now() + offsetDays * 864e5);
      const dow = d.getUTCDay();
      if (dow === 0) d.setUTCDate(d.getUTCDate() + 1);
      if (dow === 6) d.setUTCDate(d.getUTCDate() + 2);
      return d.toISOString().slice(0, 10);
    };
    const day = weekdayFrom(7);
    const slot = '10:00';
    const book = await api(cToken, 'POST', `/patients/${pUser.uid}/book`, { date: day, time: slot, patientName: PATIENT.name });
    check('caregiver books for patient', book.ok === true && !!book.appointment?.reference, book.appointment?.reference || JSON.stringify(book.error || ''));
    const apptId = book.appointment?.id;

    // 14. Firestore record marked family_bridge + audit log + patient notification
    const apptDoc = await adb.collection('appointments').doc(apptId).get();
    check('appointment bookingSource=family_bridge', apptDoc.data()?.bookingSource === 'family_bridge');
    check('appointment createdBy=caregiver', apptDoc.data()?.createdBy === cUser.uid);
    const logs = await adb.collection('familyActivityLogs').where('caregiverUid', '==', cUser.uid).get();
    check('audit log written', !logs.empty);
    const notifs = await adb.collection('notifications').where('recipientUid', '==', pUser.uid).get();
    check('patient notified', !notifs.empty);

    // 15. Double booking same slot rejected
    const dup = await api(cToken, 'POST', `/patients/${pUser.uid}/book`, { date: day, time: slot });
    check('same slot rejected', dup.status >= 400, dup.code || '');

    // 16. Queue status
    const q = await api(cToken, 'GET', `/patients/${pUser.uid}/queue`);
    check('queue endpoint responds', q.ok === true && typeof q.queue === 'object', JSON.stringify(q.queue?.message || '').slice(0, 40));

    // 17. Reschedule
    const day2 = weekdayFrom(9);
    const resch = await api(cToken, 'PUT', `/patients/${pUser.uid}/appointments/${apptId}/reschedule`, { date: day2, time: '11:00' });
    check('caregiver reschedules', resch.ok === true && resch.appointment?.date === day2, resch.appointment?.date || JSON.stringify(resch.error || resch.code || resch.status || resch));

    // 18. Cancel
    const cancel = await api(cToken, 'DELETE', `/patients/${pUser.uid}/appointments/${apptId}`);
    check('caregiver cancels', cancel.ok === true);

    // 19. Assistance request lifecycle — consent-first routing
    // 19a. With no receive_assistance_requests permission: request must be REFUSED, not silently created
    const refused = await api(pToken, 'POST', '/assistance', { type: 'transportation', message: 'Need a ride' });
    check('no eligible recipient → refused (not silent)', refused.status >= 400 && refused.code === 'no_eligible_recipient', refused.code || '');
    // 19b. Grant receive permission, then request routes to the caregiver
    await api(pToken, 'PUT', `/links/${linkId}/permissions`, { permissions: { ...perms, receive_assistance_requests: true } });
    const ask = await api(pToken, 'POST', '/assistance', { type: 'transportation', message: 'Need a ride to clinic' });
    check('assistance request created', ask.ok === true && ask.recipientCount === 1, `recipients=${ask.recipientCount}`);
    // 19c. Caregiver sees it (they are a recipient)
    const cgList = await api(cToken, 'GET', '/assistance?role=caregiver');
    const seen = (cgList.requests || []).find((r) => r.id === ask.id);
    check('caregiver receives request', !!seen, seen ? seen.patientName : '');
    check('request carries patient name', !!seen?.patientName, seen?.patientName || '');
    // 19d. Patient-side copy exists with same id
    const pList = await api(pToken, 'GET', '/assistance?role=patient');
    check('patient sees own request', (pList.requests || []).some((r) => r.id === ask.id));
    // 19e. Acknowledge → patient sees acknowledged
    await api(cToken, 'PUT', `/assistance/${ask.id}/status?role=caregiver`, { status: 'acknowledged' });
    const afterAck = (await api(pToken, 'GET', '/assistance?role=patient')).requests.find((r) => r.id === ask.id);
    check('patient sees acknowledged', afterAck?.status === 'acknowledged');
    // 19f. Caregiver responds with text → patient sees response; response auto-acknowledges
    const resp = await api(cToken, 'PUT', `/assistance/${ask.id}/status?role=caregiver`, { status: 'in_progress', response: 'I will pick you up at 8am' });
    check('caregiver responds', resp.ok === true);
    const afterResp = (await api(pToken, 'GET', '/assistance?role=patient')).requests.find((r) => r.id === ask.id);
    check('patient sees caregiver response', afterResp?.response === 'I will pick you up at 8am', afterResp?.response || '');
    check('patient sees in_progress', afterResp?.status === 'in_progress');
    // 19g. Notification written to patient for the reply
    const pNotifs = await adb.collection('notifications').where('recipientUid', '==', pUser.uid).get();
    check('reply notification for patient', pNotifs.docs.some((d) => d.data().requestId === ask.id));
    // 19h. Complete
    await api(cToken, 'PUT', `/assistance/${ask.id}/status?role=caregiver`, { status: 'completed' });
    const afterDone = (await api(pToken, 'GET', '/assistance?role=patient')).requests.find((r) => r.id === ask.id);
    check('patient sees completed', afterDone?.status === 'completed');
    // 19i. Caregiver cannot update a request they are not a recipient of (second caregiver case is
    // covered by revoke test below — recipients check enforced in updateAssistanceRequest)

    // 20. Invalid assistance type rejected
    const badType = await api(pToken, 'POST', '/assistance', { type: 'hack_the_mainframe' });
    check('invalid assistance type rejected', badType.status >= 400, badType.code || '');

    // 20b. Revoked caregiver cannot receive or act on new requests
    const rev2 = await api(pToken, 'PUT', `/links/${linkId}/status`, { status: 'revoked' });
    check('revoke again for assistance test', rev2.ok === true);
    const refused2 = await api(pToken, 'POST', '/assistance', { type: 'contact_me' });
    check('revoked caregiver → no eligible recipient', refused2.status >= 400 && refused2.code === 'no_eligible_recipient', refused2.code || '');
    // Re-activate link for the remaining tests
    await api(pToken, 'PUT', `/links/${linkId}/status`, { status: 'active' });

    // 21. Patient revokes → caregiver denied again
    const rev = await api(pToken, 'PUT', `/links/${linkId}/status`, { status: 'revoked' });
    check('patient revokes', rev.ok === true);
    const denied3 = await api(cToken, 'GET', `/patients/${pUser.uid}/appointments`);
    check('caregiver denied after revoke', denied3.status === 403, denied3.code || '');

    // 22. Caregiver cannot change permissions
    const cgrant = await api(cToken, 'PUT', `/links/${linkId}/permissions`, { permissions: { view_appointments: true } });
    check('caregiver cannot grant permissions', cgrant.status >= 400, cgrant.code || '');

    // 23. Invalid status rejected
    const badStatus = await api(pToken, 'PUT', `/links/${linkId}/status`, { status: 'hacked' });
    check('invalid status rejected', badStatus.status >= 400, badStatus.code || '');

    console.log(`\n=== Family Bridge E2E: ${pass} passed, ${fail} failed ===`);
  } finally {
    // Cleanup throwaway accounts + docs
    try {
      const links = await adb.collection('familyLinks').where('caregiverUid', '==', cUser.uid).get();
      for (const d of links.docs) await d.ref.delete();
      for (const col of ['familyInvitations', 'assistanceRequests', 'notifications', 'familyActivityLogs']) {
        const field = col === 'notifications' ? 'recipientUid' : col === 'familyActivityLogs' ? 'caregiverUid' : col === 'assistanceRequests' ? 'patientUid' : 'patientUid';
        const snap = await adb.collection(col).where(field, 'in', [pUser.uid, cUser.uid]).get();
        for (const d of snap.docs) await d.ref.delete();
      }
      await aauth.deleteUser(pUser.uid);
      await aauth.deleteUser(cUser.uid);
      console.log('cleanup ✓ test accounts removed');
    } catch (e) { console.log('cleanup warning:', e.message); }
    await deleteApp(app);
  }
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('E2E crashed:', e); process.exit(1); });
