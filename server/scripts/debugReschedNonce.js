// Reschedule test with a genuinely FREE slot (Dec 30 11:30 AM, Wednesday)
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const path = require('path');
const { initializeApp } = require(path.join(__dirname, '..', '..', 'client', 'node_modules', 'firebase', 'app', 'dist', 'index.cjs.js'));
const authMod = require(path.join(__dirname, '..', '..', 'client', 'node_modules', 'firebase', 'auth', 'dist', 'index.cjs.js'));

(async () => {
  const app = initializeApp({ apiKey: 'AIzaSyC4yDHkNBRBjg_SghbQIS1NUx-wI1F0H-g', authDomain: 'carelingo-e0bd3.firebaseapp.com', projectId: 'carelingo-e0bd3' });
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

  // Reschedule the Dec 28 appointment (already confirmed) to Dec 30 11:30 AM
  const p = await turn('change my appointment on December 28 to December 30 at 11:30 AM');
  console.log('proposalFULL:', JSON.stringify({ action: p.action?.action, code: p.action?.code, id: p.action?.appointment?.id, newDate: p.action?.newDate, newTime: p.action?.newTime }));

  const c = await turn('yes', p.pendingNonce);
  console.log('confirmFULL:', JSON.stringify({ action: c.action?.action, appt: c.action?.appointment }));
  process.exit(0);
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
