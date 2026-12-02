/**
 * Phase 5 hardening E2E — nonce/expiry/replay protocol + honest matching:
 *  1. Booking proposal → nonce issued
 *  2. Wrong nonce → rejected without executing
 *  3. Correct nonce → booking executed; nonce consumed (replay fails)
 *  4. Reschedule by ORIGINAL date after reschedule (history matching, multi-reschedule)
 *  5. Invented past year → AI asks for clarification, never silently substitutes
 *  6. Unavailable time → real alternatives offered, explicit confirmation of exact slot
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const path = require('path');
const { initializeApp } = require(path.join(__dirname, '..', '..', 'client', 'node_modules', 'firebase', 'app', 'dist', 'index.cjs.js'));
const authMod = require(path.join(__dirname, '..', '..', 'client', 'node_modules', 'firebase', 'auth', 'dist', 'index.cjs.js'));

const BASE = 'http://localhost:5000/api/ai';
let pass = 0, fail = 0;
const check = (label, ok, detail = '') => {
  if (ok) { pass++; console.log(`  PASS ✓ ${label}${detail ? ' — ' + detail : ''}`); }
  else { fail++; console.log(`  FAIL ✗ ${label}${detail ? ' — ' + detail : ''}`); }
};

async function turn(token, message, pendingNonce = null, history = []) {
  let res = await fetch(`${BASE}/receptionist`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ message, language: 'en', history, pendingNonce }),
  });
  // Rate limit (10 req/min/user): wait out the window and retry once
  if (res.status === 429) {
    await new Promise((r) => setTimeout(r, 6500));
    res = await fetch(`${BASE}/receptionist`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ message, language: 'en', history, pendingNonce }),
    });
  }
  const j = await res.json().catch(() => ({}));
  return { status: res.status, ...j };
}

(async () => {
  const app = initializeApp({
    apiKey: process.env.VITE_FIREBASE_API_KEY || 'AIzaSyC4yDHkNBRBjg_SghbQIS1NUx-wI1F0H-g',
    authDomain: 'carelingo-e0bd3.firebaseapp.com',
    projectId: 'carelingo-e0bd3',
  });
  const auth = authMod.getAuth(app);
  await authMod.signInWithEmailAndPassword(auth, 'testpatient03@example.com', 'TestPass123');
  const uid = auth.currentUser.uid;
  const token = await auth.currentUser.getIdToken();
  console.log('signed in ✓');

  const adminPath = path.join(__dirname, '..', 'firebaseAdmin');
  const { initAdmin, getFirestore } = require(adminPath);
  initAdmin();
  const adb = getFirestore();
  const dbGet = async () => (await adb.collection('appointments').where('patientUid', '==', uid).get())
    .docs.map((d) => ({ id: d.id, ...d.data() }));
  // Cleanup
  const olds = await dbGet();
  for (const a of olds) if (a.status === 'confirmed') await adb.collection('appointments').doc(a.id).delete();
  await adb.collection('queues').doc('demo-clinic-kl_' + new Date().toISOString().slice(0, 10)).delete().catch(() => {});

  const history = [];
  const add = (role, text) => { history.push({ role, text: String(text).slice(0, 300) }); };
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  let r;

  // T1: booking proposal issues a nonce
  console.log('\nT1 — booking proposal issues nonce');
  await pause(6300);
  await pause(6300);
  r = await turn(token, 'Book a doctor appointment for December 21 2026 at 10 AM');
  add('user', 'Book a doctor appointment for December 21 2026 at 10 AM'); add('ai', r.reply || '');
  check('proposal returned', r.action?.action === 'confirm_booking');
  check('nonce issued', typeof r.pendingNonce === 'string' && r.pendingNonce.length > 10, r.pendingNonce?.slice(0, 8) + '…');
  check('expiresAt set & future', r.pendingExpiresAt > Date.now());
  const nonce1 = r.pendingNonce;

  // T2: replay/wrong nonce rejected
  console.log('\nT2 — wrong nonce rejected');
  await pause(6300);
  r = await turn(token, 'yes confirm it', 'wrong-nonce-000', history.slice(-4));
  check('wrong nonce → not executed', r.action?.action !== 'booking_confirmed', JSON.stringify({ action: r.action?.action || 'no action', reply: r.reply?.slice(0, 60) }));
  const rows0 = await dbGet();
  check('nothing booked yet', !rows0.some((a) => a.status === 'confirmed'));

  // T3: correct nonce books; replay of same nonce fails
  console.log('\nT3 — correct nonce books; replay fails');
  await pause(6300);
  r = await turn(token, 'yes confirm it', nonce1, history.slice(-4));
  check('booking_confirmed', r.action?.action === 'booking_confirmed', r.action?.appointment?.reference);
  const ref1 = r.action?.appointment?.reference;
  const rows1 = await dbGet();
  const booked1 = rows1.find((a) => a.reference === ref1);
  check('Firestore doc confirmed', booked1 && booked1.status === 'confirmed', booked1 && `${booked1.date} ${booked1.time}`);

  await pause(6300);
  r = await turn(token, 'yes confirm it again', nonce1, history.slice(-4));
  const rows2 = await dbGet();
  check('replay does not double-book (still 1 confirmed)', rows2.filter((a) => a.status === 'confirmed').length === 1);
  check('stale nonce cannot execute old action', r.action?.action !== 'booking_confirmed', r.action?.action);

  // T3c: fresh proposal with correct nonce books normally (different date → no duplicate)
  const n2b = r.pendingNonce;
  await pause(6300);
  r = await turn(token, 'no, book for December 30 2026 at 9 AM instead', null, history.slice(-4));
  const n2c = r.pendingNonce;
  await pause(6300);
  r = await turn(token, 'yes please', n2c, history.slice(-4));
  check('fresh proposal with correct nonce books', r.action?.action === 'booking_confirmed', r.action?.appointment?.reference);

  // T4: reschedule twice, then match by INTERMEDIATE date from history
  console.log('\nT4 — multi-reschedule history matching');
  // Keep only ONE confirmed appointment so "change my appointment" is unambiguous
  const extra = await dbGet();
  for (const a of extra.filter((x) => x.status === 'confirmed').slice(1)) {
    await adb.collection('appointments').doc(a.id).update({ status: 'cancelled', updatedAt: new Date() });
  }
  await pause(6300);
  r = await turn(token, 'change my appointment to December 22 2026 at 11 AM');
  add('user', 'change my appointment to December 22 2026 at 11 AM'); add('ai', r.reply || '');
  const n2 = r.pendingNonce;
  await pause(6300);
  r = await turn(token, 'yes', n2, history.slice(-4));
  check('first reschedule done', r.action?.action === 'reschedule_done', `${r.action?.appointment?.date} ${r.action?.appointment?.time}`);
  const midDate = r.action?.appointment?.date; // 2026-12-22 — an intermediate date after next reschedule

  await pause(6300);
  r = await turn(token, 'change my appointment to December 23 2026 at 2 PM');
  const n3 = r.pendingNonce;
  await pause(6300);
  r = await turn(token, 'yes', n3, history.slice(-4));
  check('second reschedule done', r.action?.action === 'reschedule_done', `${r.action?.appointment?.date} ${r.action?.appointment?.time}`);
  const rows3 = await dbGet();
  const appt3 = rows3.find((a) => a.status === 'confirmed');
  check('history[] contains intermediate dates', (appt3.history || []).length >= 1 && Boolean(appt3.originalDate), `original=${appt3.originalDate}, history=${(appt3.history || []).map((h) => h.date).join('>')}`);

  // T4b: match by the INTERMEDIATE date (Dec 22) — must find the appointment
  await pause(6300);
  r = await turn(token, 'cancel my December 22 appointment');
  check('intermediate date from history matches', r.action?.action === 'confirm_cancel' && r.action?.appointment?.reference === appt3.reference, r.action?.appointment?.reference);
  const nonceCancel = r.pendingNonce;
  // Do NOT confirm — cancel the proposal by clearing state via an unrelated message path:
  // (the proposal stays pending; we'll confirm the Dec-23-based one instead)

  // T5: invented past year → clarification, no substitution
  console.log('\nT5 — invented past year asks for clarification');
  await pause(6300);
  r = await turn(token, 'book an appointment on 2024-01-15 at 10 AM');
  add('user', 'book an appointment on 2024-01-15 at 10 AM');
  check('year_unclear → clarification asked', r.needsClarification === true && r.intent !== undefined, r.reply?.slice(0, 60));
  check('no booking executed', !((await dbGet()).some((a) => a.status === 'confirmed' && a.date === '2024-01-15')));

  // T6: unavailable time → real alternatives, no silent substitution
  console.log('\nT6 — unavailable time offers alternatives');
  // Ask for a time outside the clinic schedule (6 AM; clinic opens 9 AM).
  // The AI must NOT book 6 AM silently — it must offer the clinic's real slots instead.
  await pause(6300);
  r = await turn(token, 'book an appointment on December 24 2026 at 6 AM');
  const booking6 = r.action?.booking || {};
  check('6 AM not silently booked', r.action?.action !== 'booking_confirmed' && (r.reply?.toLowerCase().includes('not available') || r.reply?.includes('Unfortunately')), r.reply?.slice(0, 70));
  check('alternatives are real slots', (booking6.alternatives || []).length > 0 && booking6.alternatives.every((t) => t >= '09:00'), JSON.stringify(booking6.alternatives || []).slice(0, 60));

  process.exit(fail > 0 ? 1 : 0);
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
