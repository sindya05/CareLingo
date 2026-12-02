// T5/T6 isolation: invented year + 6 AM availability
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const path = require('path');
const { initializeApp } = require(path.join(__dirname, '..', '..', 'client', 'node_modules', 'firebase', 'app', 'dist', 'index.cjs.js'));
const authMod = require(path.join(__dirname, '..', '..', 'client', 'node_modules', 'firebase', 'auth', 'dist', 'index.cjs.js'));

(async () => {
  const app = initializeApp({
    apiKey: process.env.VITE_FIREBASE_API_KEY || 'AIzaSyC4yDHkNBRBjg_SghbQIS1NUx-wI1F0H-g',
    authDomain: 'carelingo-e0bd3.firebaseapp.com',
    projectId: 'carelingo-e0bd3',
  });
  const auth = authMod.getAuth(app);
  await authMod.signInWithEmailAndPassword(auth, 'testpatient03@example.com', 'TestPass123');
  const token = await auth.currentUser.getIdToken();

  const t5 = await fetch('http://localhost:5000/api/ai/receptionist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ message: 'book an appointment on 2024-01-15 at 10 AM', language: 'en' }),
  });
  const t5j = await t5.json();
  console.log('T5 status:', t5.status, '| needsClarification:', t5j.needsClarification, '| action:', t5j.action?.action, t5j.action?.code || '');
  console.log('T5 reply:', t5j.reply?.slice(0, 120));

  const t6 = await fetch('http://localhost:5000/api/ai/receptionist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ message: 'book an appointment on December 24 2026 at 6 AM', language: 'en' }),
  });
  const t6j = await t6.json();
  console.log('T6 action:', t6j.action?.action, '| available:', t6j.action?.booking?.available, '| alts:', JSON.stringify(t6j.action?.booking?.alternatives)?.slice(0, 80));
  console.log('T6 reply:', t6j.reply?.slice(0, 120));
  process.exit(0);
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
