// One-turn HTTP debug with full response dump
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
  const res = await fetch('http://localhost:5000/api/ai/receptionist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ message: 'Book a doctor appointment for December 21 2026 at 10 AM', language: 'en', history: [] }),
  });
  const j = await res.json();
  console.log('status:', res.status);
  console.log('action:', j.action?.action);
  console.log('pendingNonce:', j.pendingNonce);
  console.log('pendingAction:', j.pendingAction);
  console.log('reply:', j.reply?.slice(0, 100));
  process.exit(0);
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
