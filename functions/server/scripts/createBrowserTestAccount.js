require('dotenv').config();
require('../firebaseAdmin').initAdmin();
const { getAuth, getFirestore } = require('../firebaseAdmin');
(async () => {
  const a = getAuth(), adb = getFirestore();
  const stamp = Date.now().toString(36);
  const u = await a.createUser({ email: `br_${stamp}@example.com`, password: 'TestPass123!', displayName: 'Browser Test' });
  await adb.collection('users').doc(u.uid).set({ name: 'Browser Test', role: 'patient' });
  console.log('browser test account: br_' + stamp + '@example.com');
  process.exit(0);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
