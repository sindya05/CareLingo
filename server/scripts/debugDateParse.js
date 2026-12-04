require('dotenv').config();
require('../firebaseAdmin').initAdmin();
const adb = require('../firebaseAdmin').getFirestore();
const { getAuth } = require('../firebaseAdmin');
(async () => {
  const a = getAuth();
  const r = await a.listUsers(100);
  const test = r.users.filter(u => u.email && /^(br2_|br2c_|br3_|br3c_)/.test(u.email));
  for (const u of test) {
    const appts = await adb.collection('appointments').where('patientUid', '==', u.uid).get();
    for (const d of appts.docs) await d.ref.delete();
    const reqs = await adb.collection('assistanceRequests').where('patientUid', '==', u.uid).get();
    for (const d of reqs.docs) await d.ref.delete();
    const links1 = await adb.collection('familyLinks').where('patientUid', '==', u.uid).get();
    for (const d of links1.docs) await d.ref.delete();
    const links2 = await adb.collection('familyLinks').where('caregiverUid', '==', u.uid).get();
    for (const d of links2.docs) await d.ref.delete();
    const nots = await adb.collection('notifications').where('recipientUid', '==', u.uid).get();
    for (const d of nots.docs) await d.ref.delete();
    const invs = await adb.collection('familyInvitations').where('patientUid', '==', u.uid).get();
    for (const d of invs.docs) await d.ref.delete();
    await a.deleteUser(u.uid);
  }
  console.log('purged', test.length, 'browser test accounts');
  process.exit(0);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
