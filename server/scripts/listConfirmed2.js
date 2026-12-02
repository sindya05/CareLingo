require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const { initAdmin, getFirestore } = require('../firebaseAdmin');
initAdmin();
(async () => {
  const snap = await getFirestore().collection('appointments').get();
  snap.docs.forEach((d) => {
    const a = d.data();
    if (a.status === 'confirmed') console.log('CONFIRMED', a.date, a.time, a.reference, a.patientUid?.slice(0, 8));
  });
  process.exit(0);
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
