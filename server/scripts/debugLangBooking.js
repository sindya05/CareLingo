// Debug Tamil and Chinese booking turns
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const path = require('path');
const { initializeApp } = require(path.join(__dirname, '..', '..', 'client', 'node_modules', 'firebase', 'app', 'dist', 'index.cjs.js'));
const authMod = require(path.join(__dirname, '..', '..', 'client', 'node_modules', 'firebase', 'auth', 'dist', 'index.cjs.js'));

(async () => {
  const app = initializeApp({ apiKey: 'AIzaSyC4yDHkNBRBjg_SghbQIS1NUx-wI1F0H-g', authDomain: 'carelingo-e0bd3.firebaseapp.com', projectId: 'carelingo-e0bd3' });
  const auth = authMod.getAuth(app);
  await authMod.signInWithEmailAndPassword(auth, 'testpatient03@example.com', 'TestPass123');
  const token = await auth.currentUser.getIdToken();
  const turn = async (message, language, pendingNonce = null) => {
    const r = await fetch('http://localhost:5000/api/ai/receptionist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ message, language, pendingNonce }),
    });
    return r.json();
  };
  for (const [lang, msg] of [['ta', 'டிசம்பர் 28 2026 மதியம் 2 மணி முன்பதிவு செய்யவும்'], ['zh', '预约2026年12月28日下午2点']]) {
    const j = await turn(msg, lang);
    console.log(`[${lang}] intent: ${j.intent} | action: ${j.action?.action} | booking date: ${j.action?.booking?.date} | time: ${j.action?.booking?.time}`);
    console.log(`[${lang}] reply: ${j.reply?.slice(0, 100)}`);
    await new Promise((r) => setTimeout(r, 6500));
  }
  process.exit(0);
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
