require('dotenv').config();
const { initAdmin, getAuth, getFirestore } = require('../firebaseAdmin');

/** Create a stable manual-test patient + caregiver pair (kept for the user's manual testing). */
(async () => {
  initAdmin();
  const aauth = getAuth();
  const db = getFirestore();
  const out = {};
  const ensure = async (email, pass, name, role) => {
    try {
      const u = await aauth.getUserByEmail(email);
      return u;
    } catch {
      const u = await aauth.createUser({ email, password: pass, displayName: name });
      await db.collection('users').doc(u.uid).set({ name, email, role });
      return u;
    }
  };
  out.patient = await ensure('fam.patient@test.carelingo', 'TestPass123!', 'Aunty Mei Ling', 'patient');
  out.caregiver = await ensure('fam.caregiver@test.carelingo', 'TestPass123!', 'Sarah (Daughter)', 'caregiver');
  console.log('patient uid:', out.patient.uid);
  console.log('caregiver uid:', out.caregiver.uid);
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
