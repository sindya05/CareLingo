// Test the TTS endpoint with the exact request the frontend makes — including Vite proxy
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const path = require('path');
const { initializeApp } = require(path.join(__dirname, '..', '..', 'client', 'node_modules', 'firebase', 'app', 'dist', 'index.cjs.js'));
const authMod = require(path.join(__dirname, '..', '..', 'client', 'node_modules', 'firebase', 'auth', 'dist', 'index.cjs.js'));

(async () => {
  const app = initializeApp({ apiKey: 'AIzaSyC4yDHkNBRBjg_SghbQIS1NUx-wI1F0H-g', authDomain: 'carelingo-e0bd3.firebaseapp.com', projectId: 'carelingo-e0bd3' });
  const auth = authMod.getAuth(app);
  await authMod.signInWithEmailAndPassword(auth, 'testpatient03@example.com', 'TestPass123');
  const token = await auth.currentUser.getIdToken();

  // The frontend calls /api/ai/speak through the Vite proxy at port 5173
  const speakUrl = 'http://localhost:5173/api/ai/speak';
  const r = await fetch(speakUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ text: 'Testing through the Vite proxy.', language: 'en', speed: 1.0 }),
  });
  const buf = Buffer.from(await r.arrayBuffer());
  console.log('via Vite proxy (5173):', r.status, r.headers.get('content-type'), buf.length, 'bytes');
  if (r.status !== 200) console.log('body:', buf.toString('utf8').slice(0, 300));
  process.exit(0);
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
