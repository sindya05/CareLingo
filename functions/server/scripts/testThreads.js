require('dotenv').config();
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
    apiKey: process.env.VITE_FIREBASE_API_KEY || require('dotenv').config({ path: 'client/.env' }).parsed.VITE_FIREBASE_API_KEY,
    authDomain: 'carelingo-e0bd3.firebaseapp.com',
    projectId: 'carelingo-e0bd3',
  });
  const auth = authMod.getAuth(app);
  const { initAdmin, getAuth: getAdminAuth, getFirestore } = require(path.join(__dirname, '..', 'firebaseAdmin'));
  initAdmin();
  const aauth = getAdminAuth();
  const adb = getFirestore();

  const pUser = await aauth.createUser({ email: `thr_${stamp}@example.com`, password: 'TestPass123!', displayName: 'Thread Patient' });
  const cUser = await aauth.createUser({ email: `thc_${stamp}@example.com`, password: 'TestPass123!', displayName: 'Thread Carer' });
  await adb.collection('users').doc(pUser.uid).set({ name: 'Thread Patient', role: 'patient' });
  await adb.collection('users').doc(cUser.uid).set({ name: 'Thread Carer', role: 'caregiver' });
  await authMod.signInWithEmailAndPassword(auth, pUser.email, 'TestPass123!');
  const pTok = await auth.currentUser.getIdToken();
  await authMod.signOut(auth);
  await authMod.signInWithEmailAndPassword(auth, cUser.email, 'TestPass123!');
  const cTok = await auth.currentUser.getIdToken();
  await authMod.signOut(auth);

  try {
    // Link (invitation flow abbreviated — direct via backend tools)
    const inv = await api(pTok, 'POST', '/invitations');
    const red = await api(cTok, 'POST', '/redeem', { code: inv.code, relationship: 'son' });
    await api(pTok, 'PUT', `/links/${red.linkId}/status`, { status: 'active' });
    await api(pTok, 'PUT', `/links/${red.linkId}/permissions`, { permissions: { receive_assistance_requests: true } });
    console.log('setup: linked ✓');

    // A. Two-way conversation
    const req = await api(pTok, 'POST', '/assistance', { type: 'transportation', message: 'Need a ride' });
    check('request created', req.ok === true, req.id);
    const m1 = await api(cTok, 'POST', `/assistance/${req.id}/messages`, { text: 'What date and time?', language: 'en' });
    check('caregiver sends message', m1.ok === true, m1.id);
    const p1 = await api(pTok, 'POST', `/assistance/${req.id}/messages`, { text: 'Monday morning please', language: 'en' });
    check('patient replies', p1.ok === true, p1.id);
    const p2 = await api(pTok, 'POST', `/assistance/${req.id}/messages`, { text: 'Second reply', language: 'en' });
    check('multiple messages preserved', p2.ok === true);
    const thread = await api(pTok, 'GET', `/assistance/${req.id}/messages`);
    check('thread has full history', thread.ok && thread.messages.length === 3, `${thread.messages?.length} messages`);
    check('sender names present', thread.messages.every((m) => m.senderName), JSON.stringify(thread.messages[0]?.senderName));
    check('unread count for caregiver', (await api(cTok, 'GET', `/assistance/${req.id}/messages`)).unread === 2);
    const marked = await api(cTok, 'PUT', `/assistance/${req.id}/messages/read`);
    check('mark read works', marked.ok === true, `marked ${marked.marked}`);

    // B. Temporary booking permission
    const grant = await api(pTok, 'POST', `/assistance/${req.id}/permissions`, { caregiverUid: cUser.uid, operation: 'book_appointment' });
    check('temporary grant works', grant.ok === true, grant.expiresAt);
    // Dynamically find a genuinely free slot (other tests/browser sessions book too)
    const tools = require('../services/appointmentTools');
    let day = null;
    for (let off = 20; off <= 45 && !day; off++) {
      const d = new Date(Date.now() + off * 864e5);
      const dow = d.getUTCDay();
      if (dow === 0) d.setUTCDate(d.getUTCDate() + 1);
      if (dow === 6) d.setUTCDate(d.getUTCDate() + 2);
      const cand = d.toISOString().slice(0, 10);
      const probe = await tools.bookAppointment({ uid: 'probe-' + stamp, patientName: 'Probe', date: cand, time: '10:00' }).catch((e) => ({ ok: false, error: e.message }));
      if (probe.ok) {
        await adb.collection('appointments').doc(probe.appointment.id).delete();
        await new Promise((r2) => setTimeout(r2, 700));
        day = cand;
      }
    }
    const book = await api(cTok, 'POST', `/assistance/${req.id}/book`, { date: day, time: '10:00', patientName: 'Thread Patient' });
    check('booking via temporary permission succeeds', book.ok === true, JSON.stringify({ err: book.error, code: book.code, status: book.status }));
    check('booking recorded under patient', book.appointment?.patientUid === pUser.uid);
    check('booking associated with request', book.appointment?.assistanceRequestId === req.id);
    const threadAfter = await api(pTok, 'GET', `/assistance/${req.id}/messages`);
    check('booking details posted to conversation', threadAfter.messages.some((m) => m.text.includes(book.appointment?.reference)), `${threadAfter.messages.length} messages`);

    // Single-use: second booking via same permission must be rejected
    const book2 = await api(cTok, 'POST', `/assistance/${req.id}/book`, { date: day, time: '11:00' });
    check('single-use: reused temp permission rejected', book2.status >= 400, book2.error || book2.code);

    // C. Permission request flow (second request, no grant)
    const req2 = await api(pTok, 'POST', '/assistance', { type: 'book_appointment', message: 'Book for me' });
    const ask = await api(cTok, 'POST', `/assistance/${req2.id}/permissions/request`, { operation: 'book_appointment' });
    check('caregiver can request permission', ask.ok === true);
    const askAgain = await api(cTok, 'POST', `/assistance/${req2.id}/permissions/request`, { operation: 'book_appointment' });
    check('duplicate permission request rejected (anti-spam)', askAgain.status >= 400, askAgain.code);
    // patient approves — find the permission request id
    const prSnap = await adb.collection('assistanceRequests').doc(req2.id).collection('permissionRequests').get();
    const prId = prSnap.docs[0].id;
    const approve = await api(pTok, 'PUT', `/assistance/${req2.id}/permissions/${prId}`, { approve: true });
    check('patient approves permission request', approve.ok === true);
    const book3 = await api(cTok, 'POST', `/assistance/${req2.id}/book`, { date: day, time: '14:00' });
    check('booking succeeds after approval', book3.ok === true, book3.appointment?.reference || JSON.stringify(book3.error));

    // D. Security
    const req3 = await api(pTok, 'POST', '/assistance', { type: 'book_appointment' });
    const declinePr = await api(cTok, 'POST', `/assistance/${req3.id}/permissions/request`, { operation: 'book_appointment' });
    const prSnap2 = await adb.collection('assistanceRequests').doc(req3.id).collection('permissionRequests').get();
    const decline = await api(pTok, 'PUT', `/assistance/${req3.id}/permissions/${prSnap2.docs[0].id}`, { approve: false });
    check('patient can decline', decline.ok === true);
    const book4 = await api(cTok, 'POST', `/assistance/${req3.id}/book`, { date: day, time: '10:00' });
    check('booking blocked after decline', book4.status >= 400, book4.code || book4.error);
    // Revoke link → blocked
    await api(pTok, 'PUT', `/links/${red.linkId}/status`, { status: 'revoked' });
    const book5 = await api(cTok, 'POST', `/assistance/${req2.id}/book`, { date: day, time: '11:00' });
    check('booking blocked after relationship revoked', book5.status >= 400, book5.code || book5.error);
    // Unauthorised caregiver cannot read conversation — create a third account
    const oUser = await aauth.createUser({ email: `tho_${stamp}@example.com`, password: 'TestPass123!', displayName: 'Outsider' });
    await authMod.signInWithEmailAndPassword(auth, oUser.email, 'TestPass123!');
    const oTok = await auth.currentUser.getIdToken();
    const outsider = await api(oTok, 'GET', `/assistance/${req.id}/messages`);
    check('outsider cannot read conversation', outsider.status >= 400, outsider.code || outsider.error);
    await aauth.deleteUser(oUser.uid);
    await authMod.signOut(auth);

    // Expiry: grant with 0 hours → expired immediately
    await api(pTok, 'PUT', `/links/${red.linkId}/status`, { status: 'active' });
    const req4 = await api(pTok, 'POST', '/assistance', { type: 'book_appointment' });
    const expired = await api(pTok, 'POST', `/assistance/${req4.id}/permissions`, { caregiverUid: cUser.uid, operation: 'book_appointment', durationHours: 0 });
    const book6 = await api(cTok, 'POST', `/assistance/${req4.id}/book`, { date: day, time: '10:00' });
    check('expired permission rejected', book6.status >= 400, book6.code || book6.error);

    console.log(`\n=== Threads + temp permissions E2E: ${pass} passed, ${fail} failed ===`);
  } finally {
    try {
      const links = await adb.collection('familyLinks').where('caregiverUid', '==', cUser.uid).get();
      for (const d of links.docs) await d.ref.delete();
      const reqs = await adb.collection('assistanceRequests').where('patientUid', '==', pUser.uid).get();
      for (const d of reqs.docs) await d.ref.delete();
      const invs = await adb.collection('familyInvitations').where('patientUid', '==', pUser.uid).get();
      for (const d of invs.docs) await d.ref.delete();
      const nots = await adb.collection('notifications').where('recipientUid', 'in', [pUser.uid, cUser.uid]).get();
      for (const d of nots.docs) await d.ref.delete();
      const appts = await adb.collection('appointments').where('patientUid', '==', pUser.uid).get();
      for (const d of appts.docs) await d.ref.delete();
      await aauth.deleteUser(pUser.uid);
      await aauth.deleteUser(cUser.uid);
      console.log('cleanup ✓');
    } catch (e) { console.log('cleanup warning:', e.message); }
    await deleteApp(app);
  }
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('crashed:', e.message); process.exit(1); });
