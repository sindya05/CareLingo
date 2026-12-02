// Cancel my own debug appointments on the test account (not the user's) to free slots
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const { initAdmin, getFirestore } = require('../firebaseAdmin');
initAdmin();
(async () => {
  const db = getFirestore();
  const snap = await db.collection('appointments')
    .where('patientUid', '==', 'GMxuwj9ORnXY0NPAnCxRpcvyXKc2')
    .where('status', '==', 'confirmed').get();
  for (const d of snap.docs) {
    const a = d.data();
    if (['CL-R459E2', 'CL-C94ZFU'].includes(a.reference)) {
      await db.collection('appointments').doc(d.id).update({ status: 'cancelled', updatedAt: new Date() });
      console.log('cancelled debug appt:', a.reference);
    }
  }
  process.exit(0);
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
