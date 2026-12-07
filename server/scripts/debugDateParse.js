// Live API probe of the T6 utterance with the same account the suite uses.
require('dotenv').config({ path: 'client/.env' });
require('dotenv').config();
(async () => {
  const { initializeApp } = require('../../client/node_modules/firebase/app/dist/index.cjs.js');
  const authMod = require('../../client/node_modules/firebase/auth/dist/index.cjs.js');
  const app = initializeApp({ apiKey: process.env.VITE_FIREBASE_API_KEY, authDomain: 'carelingo-e0bd3.firebaseapp.com', projectId: 'carelingo-e0bd3' });
  const auth = authMod.getAuth(app);
  await authMod.signInWithEmailAndPassword(auth, 'testpatient03@example.com', 'TestPass123');
  const token = await authMod.getIdToken(auth.currentUser);
  const res = await fetch('http://localhost:5000/api/ai/receptionist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ message: 'book an appointment on December 24 2026 at 6 AM', language: 'en', history: [] }),
  });
  const j = await res.json();
  console.log('reply:', (j.reply || '').slice(0, 160));
  console.log('action:', j.action?.action, '| available:', j.action?.booking?.available, '| timeNotOffered:', j.action?.booking?.timeNotOffered);
  process.exit(0);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
