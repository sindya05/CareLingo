/**
 * Phase 5 E2E test: full conversational booking flow against live Firebase + ILMU AI.
 * Signs in as the test patient, then:
 *  1. "Book a doctor appointment for December 12 at 6 PM" → expect confirm_booking proposal
 *  2. "Yes" with pendingAction=booking → expect booking_confirmed with real reference
 *  3. "What are my appointments?" → expect the new booking in the list
 *  4. "Cancel my appointment" → confirm → cancelled
 *  5. Queue: check in → number assigned
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const path = require('path');
const { initializeApp } = require(path.join(__dirname, '..', '..', 'client', 'node_modules', 'firebase', 'app', 'dist', 'index.cjs.js'));
const authMod = require(path.join(__dirname, '..', '..', 'client', 'node_modules', 'firebase', 'auth', 'dist', 'index.cjs.js'));

const BASE = 'http://localhost:5000/api/ai';

async function turn(token, message, pendingAction = null, history = [], pendingBooking = null) {
  const res = await fetch(`${BASE}/receptionist`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ message, language: 'en', history, pendingAction, pendingBooking }),
  });
  const j = await res.json().catch(() => ({}));
  return { status: res.status, ...j };
}

(async () => {
  const { initializeApp: init } = { initializeApp };
  const app = init({
    apiKey: process.env.VITE_FIREBASE_API_KEY || 'AIzaSyC4yDHkNBRBjg_SghbQIS1NUx-wI1F0H-g',
    authDomain: 'carelingo-e0bd3.firebaseapp.com',
    projectId: 'carelingo-e0bd3',
  });
  const auth = authMod.getAuth(app);
  await authMod.signInWithEmailAndPassword(auth, 'testpatient03@example.com', 'TestPass123');
  const token = await auth.currentUser.getIdToken();
  console.log('signed in ✓');

  const history = [];
  const add = (role, text) => { history.push({ role, text: String(text).slice(0, 300) }); };
  let pendingBooking = null;

  // Cleanup: remove confirmed appointments + today's queue from prior runs (service account)
  const adminPath = path.join(__dirname, '..', 'firebaseAdmin');
  const { initAdmin, getFirestore: gfs } = require(adminPath);
  if (initAdmin()) {
    const adb = gfs();
    const uid = auth.currentUser.uid;
    const olds = await adb.collection('appointments').where('patientUid', '==', uid).get();
    for (const d of olds.docs) {
      if (d.data().status === 'confirmed') await adb.collection('appointments').doc(d.id).delete();
    }
    const qid = 'demo-clinic-kl_' + new Date().toISOString().slice(0, 10);
    await adb.collection('queues').doc(qid).delete().catch(() => {});
    console.log('cleanup done ✓');
  }

  // T1: conversational booking request
  const t1 = await turn(token, 'Please book a doctor appointment for me on December 12 at 6 PM');
  add('user', 'Please book a doctor appointment for me on December 12 at 6 PM');
  add('ai', t1.reply);
  if (t1.action?.action === 'confirm_booking') {
    pendingBooking = { date: t1.action.booking.date, time: t1.action.booking.time, doctors: t1.action.booking.doctors || [] };
  }
  console.log('\nT1 book request:', t1.status, '| pending:', t1.pendingAction, '| action:', t1.action?.action);
  console.log('  reply:', t1.reply?.slice(0, 110));
  console.log('  proposal:', JSON.stringify({ date: t1.action?.booking?.date, time: t1.action?.booking?.time, available: t1.action?.booking?.available }));

  // T2: confirm
  const t2 = await turn(token, 'Yes please confirm', t1.pendingAction, history.slice(-6), pendingBooking);
  add('user', 'Yes please confirm'); add('ai', t2.reply);
  console.log('\nT2 confirm:', t2.status, '| action:', t2.action?.action);
  console.log('  reply:', t2.reply?.slice(0, 110));
  console.log('  appointment:', JSON.stringify(t2.action?.appointment));

  // T3: my appointments
  const t3 = await turn(token, 'What are my upcoming appointments?', null, history.slice(-6));
  add('user', 'What are my upcoming appointments?'); add('ai', t3.reply);
  console.log('\nT3 my appointments:', t3.status, '| action:', t3.action?.action, '| count:', t3.action?.upcoming?.length);
  console.log('  reply:', t3.reply?.slice(0, 110));

  // T4: queue check-in
  const t4 = await turn(token, 'Check me in for my appointment');
  console.log('\nT4 check-in:', t4.status, '| action:', t4.action?.action);
  console.log('  queue:', JSON.stringify(t4.action?.queue));
  console.log('  reply:', t4.reply?.slice(0, 110));

  // T5: queue status
  const t5 = await turn(token, 'How many patients are before me?');
  console.log('\nT5 patients ahead:', t5.status, '| action:', t5.action?.action, '| queue:', JSON.stringify(t5.action?.queue));

  // T6: cancel with confirmation
  const t6 = await turn(token, 'Cancel my appointment');
  add('user', 'Cancel my appointment'); add('ai', t6.reply);
  console.log('\nT6 cancel request:', t6.status, '| pending:', t6.pendingAction, '| action:', t6.action?.action);
  const t7 = await turn(token, 'Yes, cancel it', t6.pendingAction, history.slice(-6));
  console.log('T7 cancel confirm:', t7.status, '| action:', t7.action?.action, '| appt:', JSON.stringify(t7.action?.appointment));

  process.exit(0);
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
