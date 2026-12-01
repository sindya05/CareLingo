// Repair test accounts whose Firestore profiles are missing (pre-rules-fix orphans)
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const { initAdmin, getFirestore } = require('../firebaseAdmin');
const { getAuth } = require('firebase-admin/auth');

(async () => {
  if (!initAdmin()) process.exit(1);
  const db = getFirestore();
  const list = await getAuth().listUsers();
  let repaired = 0;
  for (const u of list.users) {
    const ref = db.doc('users/' + u.uid);
    const ud = await ref.get();
    if (!ud.exists) {
      // Repair demo/test accounts only (emails we control) — never real users' data
      const isTest = /@example\.com$/.test(u.email);
      const role = isTest ? 'patient' : null;
      if (!role) { console.log(u.email, '| MISSING profile — NOT auto-repaired (not a test account)'); continue; }
      await ref.set({ name: 'Test Patient', email: u.email, role, createdAt: new Date() }, { merge: true });
      await db.doc('patients/' + u.uid).set({ userId: u.uid, name: 'Test Patient', preferredLanguage: 'en' }, { merge: true });
      console.log(u.email, '| repaired as', role);
      repaired++;
    }
  }
  console.log('repaired:', repaired);
  process.exit(0);
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
