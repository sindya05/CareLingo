// Delete Firestore profile docs for a test account, keeping the Auth account (recovery testing)
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const { initAdmin, getFirestore } = require('../firebaseAdmin');
const { getAuth } = require('firebase-admin/auth');

(async () => {
  if (!initAdmin()) process.exit(1);
  const db = getFirestore();
  const email = process.argv[2] || 'bugtest01@example.com';
  const u = await getAuth().getUserByEmail(email);
  await db.doc('users/' + u.uid).delete();
  await db.doc('patients/' + u.uid).delete();
  console.log('profile deleted for', email);
  process.exit(0);
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
