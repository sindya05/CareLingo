require('dotenv').config();
const { initializeApp, deleteApp } = require('../..//client/node_modules/firebase/app/dist/index.cjs.js');
const authMod = require('../../client/node_modules/firebase/auth/dist/index.cjs.js');
const { initAdmin, getAuth, getFirestore } = require('../firebaseAdmin');

/** Multi-caregiver assistance routing test: 3 caregivers, 2 with permission, 1 without. */
(async () => {
  initAdmin();
  const aauth = getAuth();
  const adb = getFirestore();
  const app = initializeApp({
    apiKey: require('dotenv').config({ path: 'client/.env' }).parsed.VITE_FIREBASE_API_KEY,
    authDomain: 'carelingo-e0bd3.firebaseapp.com',
    projectId: 'carelingo-e0bd3',
  });
  const auth = authMod.getAuth(app);
  const stamp = Date.now().toString(36);
  let pass = 0, fail = 0;
  const check = (label, ok, detail = '') => {
    if (ok) { pass++; console.log(`  PASS ✓ ${label}${detail ? ' — ' + detail : ''}`); }
    else { fail++; console.log(`  FAIL ✗ ${label}${detail ? ' — ' + detail : ''}`); }
  };

  const users = {};
  const mk = async (key, name, role) => {
    const u = await aauth.createUser({ email: `${key}_${stamp}@example.com`, password: 'TestPass123!', displayName: name });
    await adb.collection('users').doc(u.uid).set({ name, role });
    users[key] = u;
    return u;
  };
  const sign = async (u) => {
    await authMod.signInWithEmailAndPassword(auth, u.email, 'TestPass123!');
    const t = await auth.currentUser.getIdToken();
    await authMod.signOut(auth);
    return t;
  };
  const H = (t) => ({ Authorization: `Bearer ${t}` });
  const J = { 'Content-Type': 'application/json' };
  const api = (token, method, url, body) => fetch('http://localhost:5000/api/family' + url, {
    method, headers: { ...H(token), ...J }, body: body ? JSON.stringify(body) : undefined,
  }).then(async (r) => ({ status: r.status, ...(await r.json().catch(() => ({}))) }));

  try {
    const p = await mk('p', 'MultiP', 'patient');
    const c1 = await mk('c1', 'Carer One', 'caregiver');
    const c2 = await mk('c2', 'Carer Two', 'caregiver');
    const c3 = await mk('c3', 'Carer NoPerm', 'caregiver');
    const pTok = await sign(p), c1Tok = await sign(c1), c2Tok = await sign(c2), c3Tok = await sign(c3);

    // Link all three (each needs own invitation — codes are single-use)
    const linkOne = async (tok, rel) => {
      const inv = await api(pTok, 'POST', '/invitations');
      const red = await api(tok, 'POST', '/redeem', { code: inv.code, relationship: rel });
      return red.linkId;
    };
    const l1 = await linkOne(c1Tok, 'son');
    const l2 = await linkOne(c2Tok, 'daughter');
    const l3 = await linkOne(c3Tok, 'brother');
    for (const id of [l1, l2, l3]) await api(pTok, 'PUT', `/links/${id}/status`, { status: 'active' });
    await api(pTok, 'PUT', `/links/${l1}/permissions`, { permissions: { receive_assistance_requests: true } });
    await api(pTok, 'PUT', `/links/${l2}/permissions`, { permissions: { receive_assistance_requests: true } });
    // c3: active link, NO receive permission

    // Request routes to exactly the 2 authorised caregivers
    const ask = await api(pTok, 'POST', '/assistance', { type: 'contact_me', message: 'hello both' });
    check('request routes to 2 eligible caregivers', ask.ok === true && ask.recipientCount === 2, `count=${ask.recipientCount}`);

    const c1List = await api(c1Tok, 'GET', '/assistance?role=caregiver');
    const c2List = await api(c2Tok, 'GET', '/assistance?role=caregiver');
    const c3List = await api(c3Tok, 'GET', '/assistance?role=caregiver');
    check('c1 received it', (c1List.requests || []).some((r) => r.id === ask.id));
    check('c2 received it', (c2List.requests || []).some((r) => r.id === ask.id));
    check('c3 (no permission) did NOT receive it', !(c3List.requests || []).some((r) => r.id === ask.id));

    // Both recipients can act; non-recipient cannot
    const a1 = await api(c1Tok, 'PUT', `/assistance/${ask.id}/status?role=caregiver`, { status: 'acknowledged' });
    check('c1 acknowledges', a1.ok === true);
    const a3 = await api(c3Tok, 'PUT', `/assistance/${ask.id}/status?role=caregiver`, { status: 'completed' });
    check('c3 (non-recipient) forbidden', a3.status >= 400 && a3.code === 'forbidden', a3.code || '');

    // c2 responds and completes
    const a2 = await api(c2Tok, 'PUT', `/assistance/${ask.id}/status?role=caregiver`, { response: 'On my way' });
    check('c2 responds', a2.ok === true);
    const done = await api(c2Tok, 'PUT', `/assistance/${ask.id}/status?role=caregiver`, { status: 'completed' });
    check('c2 completes', done.ok === true);
    const pView = await api(pTok, 'GET', '/assistance?role=patient');
    const pr = (pView.requests || []).find((r) => r.id === ask.id);
    check('patient sees response + completed', pr?.response === 'On my way' && pr?.status === 'completed');

    // Notifications delivered to both recipients
    const notifs = await adb.collection('notifications').where('requestId', '==', ask.id).get();
    const cgNotifs = notifs.docs.filter((d) => [c1.uid, c2.uid].includes(d.data().recipientUid));
    check('both recipients notified', cgNotifs.length === 2, `n=${cgNotifs.length}`);

    console.log(`\n=== Multi-caregiver test: ${pass} passed, ${fail} failed ===`);
  } finally {
    try {
      for (const key of Object.keys(users)) {
        const uid = users[key].uid;
        const links = await adb.collection('familyLinks').where('caregiverUid', '==', uid).get();
        for (const d of links.docs) await d.ref.delete();
        const invs = await adb.collection('familyInvitations').where('patientUid', '==', uid).get();
        for (const d of invs.docs) await d.ref.delete();
        const reqs = await adb.collection('assistanceRequests').where('patientUid', '==', uid).get();
        for (const d of reqs.docs) await d.ref.delete();
        const nots = await adb.collection('notifications').where('recipientUid', '==', uid).get();
        for (const d of nots.docs) await d.ref.delete();
        await aauth.deleteUser(uid);
      }
      console.log('cleanup ✓');
    } catch (e) { console.log('cleanup warning:', e.message); }
    await deleteApp(app);
  }
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('crashed:', e.message); process.exit(1); });
