// Sequential single-turn debugging with rate-limit awareness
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
  const turn = async (message, pendingNonce = null) => {
    const res = await fetch('http://localhost:5000/api/ai/receptionist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ message, language: 'en', pendingNonce }),
    });
    return { status: res.status, ...(await res.json().catch(() => ({}))) };
  };

  // T3c: fresh proposal flow
  let r = await turn('Book a doctor appointment for December 28 2026 at 9 AM');
  console.log('T3c-1:', r.status, r.action?.action, 'nonce:', !!r.pendingNonce, r.error || '');
  const n = r.pendingNonce;
  await new Promise((res) => setTimeout(res, 6500));
  r = await turn('yes please', n);
  console.log('T3c-2:', r.status, r.action?.action, r.action?.appointment?.reference || r.error || '');
  process.exit(0);
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
