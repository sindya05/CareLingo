// End-to-end test of the protected speech endpoints using a real Firebase ID token.
// Logs in via the client SDK with the test patient account, then calls /api/ai/speak
// and /api/ai/transcribe through the local server (never exposes the API key).
process.env.GOOGLE_APPLICATION_CREDENTIALS = '';
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });

// Use the Firebase client SDK from the client folder (firebase supports auth in node).
// The package is ESM-only with exports maps — use dynamic import via file URLs.
const fbPath = require('path').join(__dirname, '..', '..', 'client', 'node_modules', 'firebase');
const { pathToFileURL } = require('url');
const fbUrl = pathToFileURL(fbPath).href;

const BASE = 'http://localhost:5000/api/ai';

(async () => {
  // Node condition resolves the CJS builds via the package exports map
  const { initializeApp } = await import(pathToFileURL(require('path').join(fbPath, 'app', 'dist', 'index.cjs.js')).href);
  const authMod = await import(pathToFileURL(require('path').join(fbPath, 'auth', 'dist', 'index.cjs.js')).href);
  const getAuth = authMod.getAuth, signInWithEmailAndPassword = authMod.signInWithEmailAndPassword;
  const app = initializeApp({
    apiKey: process.env.VITE_FIREBASE_API_KEY || 'AIzaSyC4yDHkNBRBjg_SghbQIS1NUx-wI1F0H-g',
    authDomain: 'carelingo-e0bd3.firebaseapp.com',
    projectId: 'carelingo-e0bd3',
  });
  const auth = getAuth(app);
  await signInWithEmailAndPassword(auth, 'testpatient03@example.com', 'TestPass123');
  const token = await auth.currentUser.getIdToken();
  console.log('signed in, token obtained');

  // 1. TTS via protected endpoint
  const sp = await fetch(`${BASE}/speak`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ text: 'Selamat pagi! Nombor giliran anda adalah lapan.', language: 'ms', speed: 1.0 }),
  });
  const spBuf = Buffer.from(await sp.arrayBuffer());
  console.log('speak(ms):', sp.status, spBuf.length, 'bytes, wav:', spBuf[0] === 0x52);

  // 2. Speed clamping check: send 0.6 → should still succeed (clamped to 0.8) or reject cleanly
  const sp2 = await fetch(`${BASE}/speak`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ text: 'Testing clamping.', language: 'en', speed: 0.6 }),
  });
  console.log('speak(speed=0.6):', sp2.status, sp2.ok ? '(clamped, audio returned)' : await sp2.text());

  // 3. ASR round-trip through the endpoint using the TTS wav
  const FormData = global.FormData;
  const fd = new FormData();
  fd.append('file', new Blob([spBuf], { type: 'audio/wav' }), 'clip.wav');
  const tr = await fetch(`${BASE}/transcribe?language=ms&mimeType=audio/wav`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: spBuf,
    headers2: {},
  }).catch((e) => ({ error: e.message }));
  console.log('transcribe(ms):', tr.status, JSON.stringify(await tr.json().catch(() => null)));

  // 4. Oversized audio rejection
  const big = Buffer.alloc(16 * 1024 * 1024);
  const tr2 = await fetch(`${BASE}/transcribe?language=en`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'audio/webm' },
    body: big,
  });
  console.log('transcribe(16MB):', tr2.status, JSON.stringify(await tr2.json().catch(() => null)));

  // 5. Tamil TTS via endpoint (quality is unverifiable automatically — flagged for manual check)
  const ta = await fetch(`${BASE}/speak`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ text: 'வணக்கம், நல்லா இருக்கீங்களா?', language: 'ta' }),
  });
  const taBuf = Buffer.from(await ta.arrayBuffer());
  console.log('speak(ta):', ta.status, taBuf.length, 'bytes');

  process.exit(0);
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
