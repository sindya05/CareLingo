// Audit: find Auth accounts whose Firestore profile is missing (the "stuck registration" signature)
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const { initAdmin, getFirestore } = require('../firebaseAdmin');
const { getAuth } = require('firebase-admin/auth');

(async () => {
  if (!initAdmin()) process.exit(1);
  const db = getFirestore();
  const list = await getAuth().listUsers();
  for (const u of list.users) {
    const ud = await db.doc('users/' + u.uid).get();
    console.log(u.email, '| users doc:', ud.exists ? ud.data().role : 'MISSING');
  }
  process.exit(0);
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
