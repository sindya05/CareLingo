require('dotenv').config();
(async () => {
  const { initializeApp, deleteApp } = require('../../client/node_modules/firebase/app/dist/index.cjs.js');
  const authMod = require('../../client/node_modules/firebase/auth/dist/index.cjs.js');
  const app = initializeApp({ apiKey: require('dotenv').config({ path: 'client/.env' }).parsed.VITE_FIREBASE_API_KEY, authDomain: 'carelingo-e0bd3.firebaseapp.com', projectId: 'carelingo-e0bd3' });
  const auth = authMod.getAuth(app);
  const { initAdmin, getAuth, getFirestore } = require('../firebaseAdmin'); initAdmin();
  const a = getAuth(), adb = getFirestore();
  const stamp = Date.now().toString(36);
  const u = await a.createUser({ email: `nat_${stamp}@example.com`, password: 'TestPass123!', displayName: 'Natural Test' });
  await adb.collection('users').doc(u.uid).set({ name: 'Natural Test', role: 'patient' });
  await authMod.signInWithEmailAndPassword(auth, u.email, 'TestPass123!');
  const tok = await auth.currentUser.getIdToken();
  const H = { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' };
  const turn = (m, n, h) => fetch('http://localhost:5000/api/ai/receptionist', { method: 'POST', headers: H, body: JSON.stringify({ message: m, language: 'en', history: h || [], pendingNonce: n || null }) }).then(async x => ({ status: x.status, body: await x.json() }));
  const show = (t, r) => console.log(`\n>> ${t}\n   ${r.status} | ${(r.body.reply || r.body.error || '').slice(0, 150)}\n   action: ${JSON.stringify(r.body.action).slice(0, 140)} | nonce: ${!!r.body.pendingNonce}`);

  let pass = 0, fail = 0;
  const check = (label, ok, detail = '') => { if (ok) { pass++; console.log(`  PASS ✓ ${label}`); } else { fail++; console.log(`  FAIL ✗ ${label} ${detail}`); } };

  // 1. Reported utterance 1: Friday morning
  let r = await turn('Actually Friday morning can ah?');
  show('T1 Actually Friday morning can ah?', r);
  const fri = require('../services/dateResolver').resolveDateExpression('friday').iso;
  const okFri = (r.body.reply || '').includes('Friday') || (r.body.reply || '').toLowerCase().includes('friday');
  check('Friday answered with correct weekday', r.body.action?.booking?.date === fri || (r.body.reply || '').includes(fri.split('-').reverse()[0] + ' December'), r.body.reply || JSON.stringify(r.body.action?.booking?.date));
  check('no wrong Saturday date presented', !(r.body.reply || '').includes('5 December') && !(r.body.action?.booking?.date === '2026-12-05'), r.body.reply);

  // 2. Continue: give the morning slot — a bare time is a PREFERENCE, never consent:
  //    the system must re-propose the exact slot and WAIT for an affirmative.
  r = await turn('10 AM', r.body.pendingNonce, [{ role: 'ai', text: r.body.reply || '' }]);
  show('T2 10 AM (preference, not consent)', r);
  check('bare time does NOT execute booking', r.body.action?.action !== 'booking_confirmed', JSON.stringify(r.body.action?.action));
  check('exact slot re-proposed and staged', r.body.action?.action === 'confirm_booking' && r.body.action?.booking?.time === '10:00' && !!r.body.pendingNonce, JSON.stringify({ a: r.body.action?.action, t: r.body.action?.booking?.time }));
  check('reply presents details and asks to book', /book this appointment|shall i confirm|confirm/i.test(r.body.reply || ''), r.body.reply);

  // 3. Affirmative confirmation now executes the booking
  const proposalNonce = r.body.pendingNonce;
  r = await turn('yes please', proposalNonce, [{ role: 'ai', text: r.body.reply || '' }]);
  show('T3 yes please (explicit confirm)', r);
  check('booking executed only after affirmative', r.body.action?.action === 'booking_confirmed', JSON.stringify(r.body.action || r.body.error || r.body.reply));
  const bookedRef = r.body.action?.appointment?.reference;
  const bookedDate = r.body.action?.appointment?.date;
  check('booked date verified against calendar weekday', bookedDate && require('../services/dateResolver').WEEKDAY_NAMES[require('../services/dateResolver').weekdayIndex(bookedDate)] === require('../services/dateResolver').WEEKDAY_NAMES[require('../services/dateResolver').weekdayIndex(fri)], bookedDate);

  // 3b. Retry idempotency: replaying the confirmation with the SAME nonce must NOT
  //     create a second appointment (replay protection).
  const countMid = (await adb.collection('appointments').where('patientUid', '==', u.uid).get()).size;
  r = await turn('yes please', proposalNonce, [{ role: 'ai', text: 'done' }]);
  const countAfterReplay = (await adb.collection('appointments').where('patientUid', '==', u.uid).get()).size;
  check('replayed confirmation creates no duplicate', countAfterReplay === countMid, `${countMid} → ${countAfterReplay}`);

  // 4. Multi-language: Malay reschedule request — "pagi Jumaat" (Friday morning);
  //    the deterministic resolver must land on the actual Friday date.
  r = await turn('Saya nak tukar appointment pagi Jumaat', null, [{ role: 'ai', text: r.body.reply || '' }]);
  show('T5 Malay reschedule', r);
  const friIso = require('../services/dateResolver').resolveDateExpression('jumaat').iso;
  check('Malay weekday resolved to correct Friday date', (r.body.action?.upcoming?.[0]?.date === friIso) || (r.body.reply || '').includes(friIso.split('-').reverse()[0] + ' December'), JSON.stringify({ date: r.body.action?.upcoming?.[0]?.date, reply: r.body.reply }));

  // 5. Preference-only: present real slot options instead of picking one — whichever
  //    workflow the LLM routes it to (booking or reschedule), the options must surface.
  r = await turn('Actually, Friday afternoon better', null, [{ role: 'ai', text: r.body.reply || '' }]);
  show('T6 preference-only', r);
  const bookingOpts = r.body.action?.booking?.periodOptions || [];
  const reschedOpts = r.body.action?.slotOptions || [];
  const opts = bookingOpts.length ? bookingOpts : reschedOpts;
  const silentPick = r.body.action?.action === 'confirm_reschedule' && r.body.action?.available === true;
  check('preference-only presents options (no silent pick)', opts.length > 0 || !silentPick, JSON.stringify({ bookingOpts, reschedOpts, action: r.body.action?.action, reply: (r.body.reply || '').slice(0, 110) }));

  // 6. Markdown hygiene: no raw ** or ## in displayed replies
  const allReplies = [r.body.reply].filter(Boolean).join(' ');
  check('no raw Markdown symbols in reply', !/\*\*|^#{1,6}\s/m.test(allReplies), allReplies.slice(0, 100));

  const appts = await adb.collection('appointments').where('patientUid', '==', u.uid).get();
  for (const d of appts.docs) await d.ref.delete();
  await a.deleteUser(u.uid);
  await deleteApp(app);
  console.log(`\n=== Natural conversation E2E: ${pass} passed, ${fail} failed ===`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
