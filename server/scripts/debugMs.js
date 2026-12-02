require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const path = require('path');
const { initializeApp } = require(path.join(__dirname, '..', '..', 'client', 'node_modules', 'firebase', 'app', 'dist', 'index.cjs.js'));
const authMod = require(path.join(__dirname, '..', '..', 'client', 'node_modules', 'firebase', 'auth', 'dist', 'index.cjs.js'));
(async () => {
  const app = initializeApp({ apiKey: 'AIzaSyC4yDHkNBRBjg_SghbQIS1NUx-wI1F0H-g', authDomain: 'carelingo-e0bd3.firebaseapp.com', projectId: 'carelingo-e0bd3' });
  const auth = authMod.getAuth(app);
  await authMod.signInWithEmailAndPassword(auth, 'testpatient03@example.com', 'TestPass123');
  const token = await auth.currentUser.getIdToken();
  const r = await fetch('http://localhost:5000/api/ai/receptionist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ message: 'Tempah temu janji untuk 30 Disember 2026 pukul 9 AM', language: 'ms', history: [] }),
  });
  const j = await r.json();
  console.log(JSON.stringify({ status: r.status, intent: j.intent, action: j.action?.action, bookingDate: j.action?.booking?.date, bookingTime: j.action?.booking?.time, reply: j.reply?.slice(0, 100) }));
  process.exit(0);
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
