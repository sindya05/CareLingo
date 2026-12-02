// Focused T4 debug: proposal → confirm with nonce, dump full JSON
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
    return res.json();
  };
  // Ensure one confirmed appointment
  const b = await turn('Book a doctor appointment for December 28 2026 at 9 AM');
  const bn = b.pendingNonce;
  await new Promise((r) => setTimeout(r, 6500));
  const bc = await turn('yes', bn);
  console.log('booked:', bc.action?.action, bc.action?.appointment?.reference);

  await new Promise((r) => setTimeout(r, 6500));
  const p = await turn('change my appointment to December 29 2026 at 11 AM');
  console.log('proposal:', p.action?.action, '| appt id:', p.action?.appointment?.id?.slice(0, 8), '| newDate:', p.action?.newDate, '| newTime:', p.action?.newTime, '| nonce:', !!p.pendingNonce);

  await new Promise((r) => setTimeout(r, 6500));
  const c = await turn('yes', p.pendingNonce);
  console.log('confirm:', c.action?.action, JSON.stringify(c.action?.appointment || c.action));
  process.exit(0);
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
