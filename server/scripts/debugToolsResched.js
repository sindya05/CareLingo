require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const { initAdmin, getFirestore } = require('../firebaseAdmin');
const tools = require('../services/appointmentTools');
initAdmin();
(async () => {
  // Book first via tools
  const uid = 'GMxuwj9ORnXY0NPAnCxRpcvyXKc2';
  const b = await tools.bookAppointment({ uid, patientName: 'Test', date: '2026-12-21', time: '9 AM' });
  console.log('booked:', b.ok, b.appointment?.reference, b.appointment?.date, b.appointment?.time);
  if (!b.ok) process.exit(1);
  const id = b.appointment.id;
  const r = await tools.rescheduleAppointment({ uid, appointmentId: id, date: '2026-12-18', time: '11:00 AM' });
  console.log('reschedule:', JSON.stringify({ ok: r.ok, error: r.error, date: r.appointment?.date, time: r.appointment?.time, prev: r.appointment?.previousDate, history: (r.appointment?.history || []).map((h) => h.date) }));
  process.exit(0);
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
