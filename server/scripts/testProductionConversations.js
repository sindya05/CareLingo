// Production conversation verification: A (book+correct+confirm), B (reschedule/cancel), C (task switching)
require('dotenv').config({ path: require('path').resolve(__dirname, '../../client/.env') });
const BASE = 'https://vercel-backend-five-orpin.vercel.app/api/ai/receptionist';
const PAUSE = 26000; // slower pacing — stay under Firestore free-tier per-minute quota // generous pacing — free-tier Firestore quota
(async () => {
  const { initializeApp } = require('../../client/node_modules/firebase/app/dist/index.cjs.js');
  const authMod = require('../../client/node_modules/firebase/auth/dist/index.cjs.js');
  const app = initializeApp({ apiKey: process.env.VITE_FIREBASE_API_KEY, authDomain: 'carelingo-e0bd3.firebaseapp.com', projectId: 'carelingo-e0bd3' });
  const auth = authMod.getAuth(app);
  await authMod.signInWithEmailAndPassword(auth, 'testpatient03@example.com', 'TestPass123');
  const token = await authMod.getIdToken(auth.currentUser);
  let passed = 0, failed = 0;
  const check = (name, cond, detail = '') => {
    if (cond) { passed++; console.log('  PASS ✓ ' + name); }
    else { failed++; console.log('  FAIL ✗ ' + name + (detail ? ' — ' + String(detail).slice(0, 130) : '')); }
  };
  const turn = async (message, history = [], pendingNonce = null) => {
    const res = await fetch(BASE, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, Origin: 'https://carelingo-e0bd3.web.app' },
      body: JSON.stringify({ message, language: 'en', history, pendingNonce }),
    });
    return res.json();
  };
  const pause = () => new Promise((r) => setTimeout(r, PAUSE));
  const history = [];
  const add = (role, text) => history.push({ role, text: String(text).slice(0, 300) });

  console.log('— Conversation A: booking with corrections —');
  await pause();
  let r = await turn('Hello');
  add('user', 'Hello'); add('ai', r.reply || '');
  check('A1 greeting', /hello|help|welcome/i.test(r.reply || ''), r.reply || r.error);
  await pause();
  r = await turn('I want to book an appointment tomorrow morning', history.slice(-6));
  add('user', 'I want to book an appointment tomorrow morning'); add('ai', r.reply || '');
  const opts1 = r.action?.booking?.options || [];
  check('A2 availability offered with options card', r.action?.action === 'confirm_booking' || opts1.length > 0 || /available|free/i.test(r.reply || ''), (r.reply || '') + ' opts:' + opts1.length);
  await pause();
  r = await turn('I want nine thirty AM', history.slice(-6));
  add('user', 'I want nine thirty AM'); add('ai', r.reply || '');
  const nineThirty = r.action?.booking?.time === '09:30';
  check('A3 nine-thirty understood (9:30 not 10:30)', nineThirty || /9\.30|09:30/i.test(r.reply || ''), r.action?.booking?.time + ' | ' + (r.reply || r.error || '').slice(0, 80));
  const nonceA = r.pendingNonce;
  await pause();
  r = await turn('Actually, make it ten thirty', history.slice(-6), nonceA);
  add('user', 'Actually, make it ten thirty'); add('ai', r.reply || '');
  const tenThirty = r.action?.booking?.time === '10:30';
  check('A4 correction to 10:30 applied', tenThirty || /10\.30|10:30/i.test(r.reply || ''), (r.action?.booking?.time || '') + ' | ' + (r.reply || '').slice(0, 80));
  const nonceB = r.pendingNonce;
  // Cancel the pending proposal — do NOT confirm ( Conversation A booking would persist )
  await pause();
  r = await turn('forget it', history.slice(-6), nonceB);
  add('user', 'forget it'); add('ai', r.reply || '');
  check('A5 cancellation respected, nothing booked', /cancel/i.test(r.reply || '') && r.action === null, r.reply || JSON.stringify(r.action));
  await pause();
  r = await turn('Show my appointments', history.slice(-6));
  add('user', 'Show my appointments'); add('ai', r.reply || '');
  check('A6 appointments retrieved', /appointment/i.test(r.reply || ''), (r.reply || r.error || '').slice(0, 90));
  await pause();
  r = await turn('Check my queue', history.slice(-6));
  add('user', 'Check my queue'); add('ai', r.reply || '');
  check('A7 queue status', /queue|number|not open|waiting/i.test(r.reply || ''), (r.reply || r.error || '').slice(0, 90));
  await pause();
  r = await turn('I want to speak to clinic staff', history.slice(-6));
  add('user', 'I want to speak to clinic staff'); add('ai', r.reply || '');
  check('A8 human assistance offered', /staff|assist|help|human/i.test(r.reply || ''), (r.reply || r.error || '').slice(0, 90));

  console.log('— Conversation C: task switching —');
  await pause();
  r = await turn('How do I get to the pharmacy?');
  add('user', 'How do I get to the pharmacy?'); add('ai', r.reply || '');
  check('C1 navigation answer', /pharmacy|turn|walk|floor|lot/i.test(r.reply || ''), (r.reply || r.error || '').slice(0, 90));
  await pause();
  r = await turn('book an appointment on december 21 2026 at 2 PM', history.slice(-4));
  add('user', 'book an appointment on december 21 2026 at 2 PM'); add('ai', r.reply || '');
  check('C2 fresh booking after navigation (no stale context)', r.action?.action === 'confirm_booking' || r.pendingNonce || /available/i.test(r.reply || ''), (r.reply || r.error || '').slice(0, 90));
  const nonceC = r.pendingNonce;
  if (nonceC) {
    await pause();
    r = await turn('yes confirm', history.slice(-4), nonceC);
    add('user', 'yes confirm'); add('ai', r.reply || '');
    const bookedRef = r.action?.appointment?.reference;
    check('C3 booking confirmed', r.action?.action === 'booking_confirmed' && bookedRef, (r.reply || r.error || JSON.stringify(r.action)).slice(0, 100));
    if (bookedRef) {
      console.log('  (booked ' + bookedRef + ' — will cancel in B)');
      global.__bookedRef = bookedRef;
      global.__bookedDate = r.action?.appointment?.date;
      global.__bookedTime = r.action?.appointment?.time;
    }
    await pause();
    r = await turn('reschedule it to 3 PM', history.slice(-6));
    add('user', 'reschedule it to 3 PM'); add('ai', r.reply || '');
    const reschedNonce = r.pendingNonce;
    check('C4 reschedule proposed', r.action?.action === 'confirm_reschedule' || reschedNonce || /3 ?PM|reschedul/i.test(r.reply || ''), (r.reply || JSON.stringify(r.action?.action)).slice(0, 100));
    if (reschedNonce) {
      await pause();
      r = await turn('yes', history.slice(-6), reschedNonce);
      add('user', 'yes'); add('ai', r.reply || '');
      check('C5 reschedule executed', /reschedul|3 ?PM|moved/i.test(r.reply || '') && r.action?.action !== 'error', (r.reply || r.error || JSON.stringify(r.action?.action)).slice(0, 100));
      global.__reschedTime = r.action?.appointment?.time;
      await pause();
      r = await turn('cancel my appointment', history.slice(-6));
      add('user', 'cancel my appointment'); add('ai', r.reply || '');
      const cancelNonce = r.pendingNonce;
      if (cancelNonce) {
        await pause();
        r = await turn('yes, cancel it', history.slice(-6), cancelNonce);
        add('user', 'yes, cancel it'); add('ai', r.reply || '');
      }
      check('C6 cancellation executed', /cancel/i.test(r.reply || '') && r.action?.action !== 'error', (r.reply || r.error || '').slice(0, 100));
    }
  }

  console.log('— Multilingual smoke (one turn each) —');
  await pause();
  r = await turn('Saya nak tempah temu janji esok pagi');
  check('M1 Malay booking intent', /available|esok|besok|pagi|slot|temu/i.test(r.reply || ''), (r.reply || r.error || '').slice(0, 90));
  await pause();
  r = await turn('我想预约明天上午');
  check('M2 Mandarin booking intent', /明天|上午|available|预约|时/i.test(r.reply || ''), (r.reply || r.error || '').slice(0, 90));
  await pause();
  r = await turn('நான் நாளை காலை சந்திப்பு வைக்க விரும்புகிறேன்');
  check('M3 Tamil booking intent', /available|நாளை|காலை|slot/i.test(r.reply || ''), (r.reply || r.error || '').slice(0, 90));

  console.log(`
================
PRODUCTION CONVERSATIONS: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
})().catch((e) => { console.error('SUITE ERR', e.message); process.exit(1); });
