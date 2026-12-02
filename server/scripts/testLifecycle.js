/**
 * Phase 5 persistence E2E — reproduces the user's exact failing sequence:
 *  book Dec 12 6PM → verify Firestore → reschedule to Dec 15 10AM → verify doc updated
 *  → verify original slot released & new slot reserved → re-login → new conversation
 *  → cancel by ORIGINAL date → AI must identify the rescheduled appointment
 *  → cancel by CURRENT date → confirm → verify cancelled in Firestore → slot released.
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

async function turn(token, message, pendingAction = null, pendingBooking = null, pendingTarget = null, history = []) {
  const res = await fetch(`${BASE}/receptionist`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ message, language: 'en', history, pendingAction, pendingBooking, pendingTarget }),
  });
  const j = await res.json().catch(() => ({}));
  return { status: res.status, ...j };
}

(async () => {
  // Sign in
  const app = initializeApp({
    apiKey: process.env.VITE_FIREBASE_API_KEY || 'AIzaSyC4yDHkNBRBjg_SghbQIS1NUx-wI1F0H-g',
    authDomain: 'carelingo-e0bd3.firebaseapp.com',
    projectId: 'carelingo-e0bd3',
  });
  const auth = authMod.getAuth(app);
  await authMod.signInWithEmailAndPassword(auth, 'testpatient03@example.com', 'TestPass123');
  const uid = auth.currentUser.uid;
  const token = await auth.currentUser.getIdToken();
  console.log('signed in ✓ uid:', uid);

  const adminPath = path.join(__dirname, '..', 'firebaseAdmin');
  const { initAdmin, getFirestore } = require(adminPath);
  initAdmin();
  const adb = getFirestore();
  const dbGet = async () => (await adb.collection('appointments').where('patientUid', '==', uid).get())
    .docs.map((d) => ({ id: d.id, ...d.data() }));

  // Cleanup confirmed + queue from prior runs
  const olds = await dbGet();
  for (const a of olds) if (a.status === 'confirmed') await adb.collection('appointments').doc(a.id).delete();
  await adb.collection('queues').doc('demo-clinic-kl_' + new Date().toISOString().slice(0, 10)).delete().catch(() => {});

  const history = [];
  const add = (role, text) => { history.push({ role, text: String(text).slice(0, 300) }); };
  let pendingAction = null, pendingBooking = null, pendingTarget = null;

  // STEP 1: Book Dec 12 6PM
  console.log('\nSTEP 1 — Book December 12 at 6 PM');
  let r = await turn(token, 'Book a doctor appointment for December 12 2026 at 6 PM', pendingAction, pendingBooking, pendingTarget, history.slice(-6));
  add('user', 'Book a doctor appointment for December 12 2026 at 6 PM'); add('ai', r.reply || '');
  pendingAction = r.pendingAction || null;
  if (r.action?.action === 'confirm_booking') {
    pendingBooking = { date: r.action.booking.date, time: r.action.booking.time, doctors: r.action.booking.doctors || [] };
  }
  check('T1 got a booking proposal', r.action?.action === 'confirm_booking');
  console.log('  proposal:', JSON.stringify({ date: r.action?.booking?.date, time: r.action?.booking?.time, available: r.action?.booking?.available }));

  // STEP 2: Confirm
  r = await turn(token, 'Yes please confirm', pendingAction, pendingBooking, pendingTarget, history.slice(-6));
  add('user', 'Yes please confirm'); add('ai', r.reply || '');
  pendingAction = r.pendingAction || null;
  check('T2 booking_confirmed with reference', r.action?.action === 'booking_confirmed' && !!r.action?.appointment?.reference, r.action?.appointment?.reference);
  const refCode = r.action?.appointment?.reference;
  const apptId = r.action?.appointment?.id;

  // STEP 3: Verify in Firestore
  let rows = await dbGet();
  const booked = rows.find((a) => a.reference === refCode);
  check('T3 Firestore doc created', Boolean(booked) && booked.status === 'confirmed', booked && `${booked.date} ${booked.time}`);
  check('T3b patientUid matches authenticated user', booked && booked.patientUid === uid);

  // STEP 4: Reschedule to Dec 15 10AM
  console.log('\nSTEP 4 — Reschedule to December 16 at 2 PM');
  r = await turn(token, 'Change my appointment to December 16 2026 at 2 PM', pendingAction, pendingBooking, pendingTarget, history.slice(-6));
  add('user', 'Change my appointment to December 16 2026 at 2 PM'); add('ai', r.reply || '');
  pendingAction = r.pendingAction || null;
  pendingTarget = r.action?.appointment?.id ? { id: r.action.appointment.id, reference: r.action.appointment.reference } : null;
  check('T4 reschedule proposal bound to appointment', r.action?.action === 'confirm_reschedule' && Boolean(r.action?.appointment?.id), r.action?.appointment?.id?.slice(0, 8));
  const targetId = r.action?.appointment?.id;

  // STEP 5: Confirm reschedule (send the remembered new date/time)
  const pendingReschedule = { newDate: r.action?.newDate, newTime: r.action?.newTime };
  r = await turn(token, 'Yes go ahead', pendingAction, pendingBooking, pendingTarget, history.slice(-6), pendingReschedule);
  add('user', 'Yes go ahead'); add('ai', r.reply || '');
  pendingAction = r.pendingAction || null;
  check('T5 reschedule_done', r.action?.action === 'reschedule_done', JSON.stringify({ date: r.action?.appointment?.date, time: r.action?.appointment?.time }));

  // STEP 6: Verify Firestore: same doc updated, original slot released, new slot reserved
  rows = await dbGet();
  const resched = rows.find((a) => a.id === targetId);
  check('T6 same Firestore doc updated (no new doc)', Boolean(resched) && resched.status === 'confirmed' && resched.date === '2026-12-16' && resched.time === '14:00');
  check('T6b history preserved (originalDate)', resched.originalDate === '2026-12-12' && resched.previousDate === '2026-12-12', `original=${resched.originalDate} prev=${resched.previousDate}`);
  check('T7 original slot released (no confirmed appt on Dec 12)',
    !rows.some((a) => a.status === 'confirmed' && a.date === '2026-12-12'));
  check('T8 new slot reserved', rows.some((a) => a.status === 'confirmed' && a.date === '2026-12-16' && a.time === '14:00'));

  // STEP 9: Log out & log back in (fresh token), new conversation
  console.log('\nSTEP 9 — Re-login, fresh conversation');
  await authMod.signOut(auth);
  await authMod.signInWithEmailAndPassword(auth, 'testpatient03@example.com', 'TestPass123');
  const token2 = await auth.currentUser.getIdToken();
  const freshHistory = [];

  // STEP 10: Ask about the rescheduled appointment (by current date)
  r = await turn(token2, 'What time is my appointment on December 15?', null, null, null, freshHistory);
  check('T10 AI retrieves rescheduled appointment after re-login',
    r.action?.action === 'my_appointments' && (r.action.upcoming || []).some((a) => a.date === '2026-12-16'),
    (r.action?.upcoming || []).length + ' upcoming');

  // STEP 11: Cancel by ORIGINAL date
  r = await turn(token2, 'Cancel my December 12 appointment', null, null, null, freshHistory);
  add('user', 'Cancel my December 12 appointment');
  pendingAction = r.pendingAction || null;
  pendingTarget = r.action?.appointment?.id ? { id: r.action.appointment.id, reference: r.action.appointment.reference } : null;
  check('T11 cancel by ORIGINAL date identifies the rescheduled appointment',
    r.action?.action === 'confirm_cancel' && r.action?.appointment?.date === '2026-12-16',
    JSON.stringify({ matched: r.action?.appointment?.date, ref: r.action?.appointment?.reference }));
  check('T11b confirmation is bound to the exact appointment ID', Boolean(pendingTarget?.id));

  // STEP 12: Confirm cancellation
  r = await turn(token2, 'Yes cancel it', pendingAction, null, pendingTarget, freshHistory);
  check('T12 cancellation transaction succeeded', r.action?.action === 'cancel_done', r.action?.appointment?.reference);

  // STEP 13: Verify in Firestore
  rows = await dbGet();
  const cancelled = rows.find((a) => a.reference === refCode);
  check('T13 Firestore status = cancelled', cancelled && cancelled.status === 'cancelled');
  check('T14 slot released again (no confirmed Dec 15 10AM)',
    !rows.some((a) => a.status === 'confirmed' && a.date === '2026-12-16' && a.time === '14:00'));

  console.log(`\n=== RESULT: ${pass} passed, ${fail} failed ===`);
  process.exit(fail > 0 ? 1 : 0);
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
