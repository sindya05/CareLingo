// P0 regression verification: full multi-turn clarification conversations through the LIVE backend.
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

  // Conversation A: date without year that resolves to a PAST date → clarification → yes
  console.log('\n— A: year clarification accepted with "yes" —');
  const history = [];
  const add = (role, text) => { history.push({ role, text: String(text).slice(0, 300) }); };

  await pause(6300);
  let r = await turn('book an appointment on december 1 at 10 AM');
  add('user', 'book an appointment on december 1 at 10 AM');
  console.log('  T1 reply:', (r.reply || '').slice(0, 100));
  const proposedDate = r.action?.booking?.date;
  const isFutureProposal = proposedDate && proposedDate >= new Date().toISOString().slice(0, 10);
  check('A1 valid future proposal or correct past-date explanation', (isFutureProposal && r.action?.action === 'confirm_booking') || /already passed/i.test(r.reply || ''), r.reply || JSON.stringify(r.action?.booking));
  add('ai', r.reply || '');
  const nonce1 = r.pendingNonce;

  await pause(6300);
  r = await turn('yes', null, history.slice(-6));
  add('user', 'yes');
  console.log('  T2 reply:', (r.reply || '').slice(0, 100));
  check('A2 "yes" accepted — no repeated question', !/did you mean/i.test(r.reply || ''), r.reply);
  check('A2 proposal, availability options, or clear explanation returned', (r.action?.action === 'confirm_booking') || /already passed|free .* times|available|morning|afternoon/i.test(r.reply || ''), r.reply || r.action?.action);
  add('ai', r.reply || '');

  // Conversation B: year-only correction ("2026") replaces the proposed year
  console.log('\n— B: year-only correction —');
  await pause(6300);
  r = await turn('book an appointment on december 1 at 2 PM');
  add('user', 'book an appointment on december 1 at 2 PM');
  console.log('  B1 reply:', (r.reply || '').slice(0, 100));
  check('B1 year handled — clarification or valid future proposal', r.needsClarification === true || (r.action?.action === 'confirm_booking'), r.reply);
  add('ai', r.reply || '');

  await pause(6300);
  r = await turn('2026', null, history.slice(-6));
  add('user', '2026');
  console.log('  B2 reply:', (r.reply || '').slice(0, 110));
  console.log('  B2 date:', r.action?.booking?.date, '| needsClar:', r.needsClarification, '| nonce:', Boolean(r.pendingNonce));
  check('B2 "2026" understood — no repeated question, availability offered', !/did you mean/i.test(r.reply || '') && (/already passed|free .* times|available/i.test(r.reply || '')), r.reply);
  check('B2 no repeated year question', !/did you mean/i.test(r.reply || ''), r.reply);

  // Conversation C: full-date correction flows into a normal proposal
  console.log('\n— C: valid future date after clarification continues booking —');
  await pause(6300);
  r = await turn('book an appointment on december 1 at 3 PM');
  add('user', 'book an appointment on december 1 at 3 PM');
  await pause(6300);
  r = await turn('2028', null, history.slice(-6));
  add('user', '2028');
  console.log('  C reply:', (r.reply || '').slice(0, 110));
  check('C future year accepted → proposal staged', r.action?.action === 'confirm_booking' && (r.reply || '').includes('2028'), r.reply);
  check('C nonce issued for explicit confirmation', Boolean(r.pendingNonce));

  console.log(`\n================\nP0 VERIFICATION: ${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
})().catch(e => { console.error('SUITE ERR', e.message); process.exit(1); });
