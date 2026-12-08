// Final P0 verification: all reported problems A–E through the LIVE backend.
require('dotenv').config({ path: '../../client/.env' });
require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });
(async () => {
  const { initializeApp } = require('../../client/node_modules/firebase/app/dist/index.cjs.js');
  const authMod = require('../../client/node_modules/firebase/auth/dist/index.cjs.js');
  const app = initializeApp({ apiKey: process.env.VITE_FIREBASE_API_KEY || 'AIzaSyC4yDHkNBRBjg_SghbQIS1NUx-wI1F0H-g', authDomain: 'carelingo-e0bd3.firebaseapp.com', projectId: 'carelingo-e0bd3' });
  const auth = authMod.getAuth(app);
  await authMod.signInWithEmailAndPassword(auth, 'testpatient03@example.com', 'TestPass123');
  const token = await authMod.getIdToken(auth.currentUser);
  const turn = async (message, pendingNonce = null, history = []) => {
    const res = await fetch('http://localhost:5000/api/ai/receptionist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ message, language: 'en', history, pendingNonce }),
    });
    if (res.status === 429) { await new Promise((r) => setTimeout(r, 6500)); return turn(message, pendingNonce, history); }
    return res.json();
  };
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  let passed = 0, failed = 0;
  const check = (name, cond, detail = '') => {
    if (cond) { passed++; console.log('  PASS ✓ ' + name); }
    else { failed++; console.log('  FAIL ✗ ' + name + (detail ? ' — ' + String(detail).slice(0, 120) : '')); }
  };
  const history = [];
  const add = (role, text) => { history.push({ role, text: String(text).slice(0, 300) }); };

  // A: explicit past date
  console.log('\n— Problem A: explicit past date —');
  await pause(6300);
  let r = await turn('Book December 5 at 10 AM, 2026');
  add('user', 'Book December 5 at 10 AM, 2026');
  console.log('  reply:', (r.reply || '').slice(0, 110));
  check('A past date explained, NOT year question', /already passed/i.test(r.reply || '') && !/did you mean/i.test(r.reply || ''), r.reply);
  check('A no proposal card, no token', r.action?.action !== 'confirm_booking' && !r.pendingNonce);
  add('ai', r.reply || '');

  // C: availability intent after the past-date explanation
  console.log('\n— Problem C: availability intent —');
  await pause(6300);
  r = await turn('What day I can meet doctor?', null, history.slice(-6));
  add('user', 'What day I can meet doctor?');
  console.log('  reply:', (r.reply || '').slice(0, 110));
  check('C availability retrieved (no obsolete clarification)', !/did you mean/i.test(r.reply || '') && ((r.action?.booking?.slotTimes?.length || 0) > 0 || /available/i.test(r.reply || '')), r.reply);
  add('ai', r.reply || '');

  // B/E: morning availability → spoken time selection
  console.log('\n— Problems B/E: morning options → spoken selection —');
  await pause(6300);
  r = await turn('How about tomorrow morning?', null, history.slice(-6));
  add('user', 'How about tomorrow morning?');
  console.log('  reply:', (r.reply || '').slice(0, 110));
  check('E-card: period proposal with selectable times (not unavailable)', r.action?.booking?.available === null && (r.action?.booking?.periodOptions || []).length > 0, JSON.stringify(r.action?.booking));
  const presented = r.action?.booking?.periodOptions || [];
  add('ai', r.reply || '');

  await pause(6300);
  r = await turn('I want nine thirty AM', r.pendingNonce, history.slice(-6));
  add('user', 'I want nine thirty AM');
  console.log('  reply:', (r.reply || '').slice(0, 110));
  check('E spoken "nine thirty AM" → complete proposal 09:30', r.action?.action === 'confirm_booking' && r.action?.booking?.time === '09:30' && r.action?.booking?.available === true, JSON.stringify(r.action?.booking));
  add('ai', r.reply || '');

  await pause(6300);
  r = await turn('yes, please', r.pendingNonce, history.slice(-6));
  add('user', 'yes, please');
  console.log('  reply:', (r.reply || '').slice(0, 110));
  check('E explicit confirmation books with reference', (r.reply || '').toLowerCase().includes('booked') || (r.action?.appointment?.reference), r.reply);
  add('ai', r.reply || '');

  console.log(`\n================\nP0 FINAL: ${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
})().catch(e => { console.error('SUITE ERR', e.message); process.exit(1); });
