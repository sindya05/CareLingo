/**
 * Admin portal backend tools — real Firestore-backed statistics and management.
 * All functions assume an authenticated admin (verified by the route middleware).
 * Deactivation is preferred over deletion for doctors.
 */
const { getFirestore } = require('../firebaseAdmin');
const { FieldValue } = require('firebase-admin/firestore');

function db() { return getFirestore(); }
const DEMO_CLINIC_ID = 'demo-clinic-kl';

/** Real dashboard statistics — counts from actual collections. */
async function getDashboardStats() {
  const today = new Date().toISOString().slice(0, 10);
  const [patients, caregivers, doctors, apptsToday, queue, pendingHA, callbacks] = await Promise.all([
    db().collection('users').where('role', '==', 'patient').count().get(),
    db().collection('users').where('role', '==', 'caregiver').count().get(),
    db().collection('doctors').where('active', '==', true).count().get(),
    db().collection('appointments').where('clinicId', '==', DEMO_CLINIC_ID).where('date', '==', today).where('status', '==', 'confirmed').count().get(),
    db().doc(`queues/${DEMO_CLINIC_ID}_${today}`).get(),
    db().collection('clinicAssistanceRequests').where('status', 'in', ['pending', 'acknowledged', 'in_progress', 'waiting_for_patient']).count().get(),
    db().collection('callbackRequests').where('status', 'in', ['pending', 'accepted', 'scheduled']).count().get(),
  ]);
  const queueData = queue.exists ? queue.data() : null;
  const activeQueue = queueData ? (queueData.entries || []).filter((e) => !e.served && !e.cancelled).length : 0;
  return {
    patients: patients.data().count,
    caregivers: caregivers.data().count,
    doctorsAvailable: doctors.data().count,
    appointmentsToday: apptsToday.data().count,
    activeQueueEntries: activeQueue,
    currentServing: queueData?.currentServing ?? null,
    pendingHumanAssistance: pendingHA.data().count,
    pendingCallbacks: callbacks.data().count,
    generatedAt: new Date().toISOString(),
  };
}

/** List doctors with live availability state (active flag + today's working day). */
async function listDoctors() {
  const snap = await db().collection('doctors').get();
  const dayKey = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date().getDay()];
  return snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      name: data.name,
      department: data.department,
      workingDays: data.workingDays || [],
      workingHours: data.workingHours || null,
      active: data.active !== false,
      worksToday: (data.workingDays || []).includes(dayKey) && data.active !== false,
      note: data.note || null,
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

/** Update a doctor (name/department/workingDays/active). Never deletes. */
async function updateDoctor({ doctorId, patch }) {
  const ref = db().collection('doctors').doc(doctorId);
  const snap = await ref.get();
  if (!snap.exists) return { ok: false, error: 'not_found' };
  const clean = {};
  if (patch.name !== undefined) clean.name = String(patch.name).slice(0, 80);
  if (patch.department !== undefined) clean.department = String(patch.department).slice(0, 80);
  if (patch.workingDays !== undefined) {
    const valid = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
    if (!Array.isArray(patch.workingDays) || patch.workingDays.some((d) => !valid.includes(d))) {
      return { ok: false, error: 'invalid_working_days' };
    }
    if (patch.workingDays.length === 0) return { ok: false, error: 'invalid_working_days' };
    clean.workingDays = [...new Set(patch.workingDays)];
  }
  if (patch.active !== undefined) clean.active = Boolean(patch.active);
  if (Object.keys(clean).length === 0) return { ok: false, error: 'nothing_to_update' };
  clean.updatedAt = FieldValue.serverTimestamp();
  await ref.update(clean);
  return { ok: true, id: doctorId };
}

/** Call the next queue number (advances currentServing, marks the entry served). */
async function adminCallNext() {
  const today = new Date().toISOString().slice(0, 10);
  const ref = db().doc(`queues/${DEMO_CLINIC_ID}_${today}`);
  const result = await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new Error('queue_not_open');
    const data = snap.data();
    const nextNumber = (data.currentServing || 0) + 1;
    const entry = (data.entries || []).find((e) => e.number === nextNumber && !e.served && !e.cancelled);
    const entries = (data.entries || []).map((e) => (
      e.number === nextNumber && !e.served && !e.cancelled ? { ...e, served: true, servedAt: new Date().toISOString() } : e
    ));
    tx.update(ref, { currentServing: nextNumber, entries, updatedAt: FieldValue.serverTimestamp() });
    return { number: nextNumber, hadEntry: Boolean(entry), patientUid: entry?.patientUid || null };
  });
  // Best-effort queue notification evaluation so waiting patients see updated state
  try {
    const tools = require('./appointmentTools');
    await tools.evaluateQueueNotifications();
  } catch { /* notification evaluation is pull-triggered and best-effort */ }
  return { ok: true, ...result };
}

/** Skip an absent queue number (advances without marking served normally). */
async function adminSkipAbsent() {
  const today = new Date().toISOString().slice(0, 10);
  const ref = db().doc(`queues/${DEMO_CLINIC_ID}_${today}`);
  const result = await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new Error('queue_not_open');
    const data = snap.data();
    const nextNumber = (data.currentServing || 0) + 1;
    const entries = (data.entries || []).map((e) => (
      e.number === nextNumber && !e.served && !e.cancelled ? { ...e, missed: true, missedAt: new Date().toISOString() } : e
    ));
    tx.update(ref, { currentServing: nextNumber, entries, updatedAt: FieldValue.serverTimestamp() });
    return { number: nextNumber };
  });
  try {
    const tools = require('./appointmentTools');
    await tools.evaluateQueueNotifications();
  } catch { /* best-effort */ }
  return { ok: true, ...result };
}


/**
 * Demo-admin data isolation: the shared demonstration account must never see
 * real users. It is restricted to fictional test/seed accounts (example.com
 * / carelingo.test emails and known fictional profiles); everything else is
 * filtered out SERVER-SIDE before any data leaves the database.
 */
const DEMO_ADMIN_EMAIL = 'admin.demo@carelingo.test';
function isDemoAdmin(req) {
  return String(req.user?.email || '').toLowerCase() === DEMO_ADMIN_EMAIL;
}
const DEMO_UID_ALLOW = new Set([
  // Known fictional seed/test accounts created for the hackathon demo
]);
async function demoIsolationFilter(users) {
  return users.filter((u) => {
    const email = String(u.email || '').toLowerCase();
    return email.endsWith('@example.com') || email.endsWith('@carelingo.test');
  });
}

/** Patient search by name/email — minimal fields only (admin-claim gated). */
async function searchPatients(term, { demoAdmin = false } = {}) {
  const q = String(term || '').trim().toLowerCase();
  const snap = await db().collection('users').where('role', '==', 'patient').get();
  let users = snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
  if (demoAdmin) users = await demoIsolationFilter(users);
  return users
    .filter((u) => !q || (u.name || '').toLowerCase().includes(q) || (u.email || '').toLowerCase().includes(q))
    .slice(0, 50)
    .map((u) => ({
      uid: u.uid,
      name: u.name || null,
      email: u.email || null,
      createdAt: u.createdAt || null,
      // No phone/address/medical data exposed — administration minimum necessary.
    }));
}

/** Appointment management — filterable list (date/status/patientUid). */
async function listAppointments({ date, status, patientUid, limit = 100, demoAdmin = false }) {
  let q = db().collection('appointments').where('clinicId', '==', DEMO_CLINIC_ID);
  if (date) q = q.where('date', '==', date);
  if (status) q = q.where('status', '==', status);
  if (patientUid) q = q.where('patientUid', '==', patientUid);
  const snap = await q.limit(Math.min(limit, 200)).get();
  let rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || '')));
  if (demoAdmin) {
    // Restrict to appointments of fictional test accounts only.
    const users = await db().collection('users').where('role', 'in', ['patient', 'caregiver']).get();
    const demoUids = new Set((await demoIsolationFilter(users.docs.map((d) => ({ uid: d.id, ...d.data() })))).map((u) => u.uid));
    rows = rows.filter((a) => demoUids.has(a.patientUid));
  }
  return rows;
}

/** Admin cancel an appointment (status management, transaction-guarded). */
async function adminCancelAppointment({ appointmentId }) {
  const ref = db().collection('appointments').doc(appointmentId);
  const result = await db().runTransaction(async (tx) => {
    const doc = await tx.get(ref);
    if (!doc.exists) throw new Error('not_found');
    if (doc.data().status !== 'confirmed') throw new Error('not_confirmable');
    tx.update(ref, { status: 'cancelled', cancelledBy: 'admin', updatedAt: FieldValue.serverTimestamp() });
    return doc.data();
  });
  // Notify the patient (best-effort, dedup ID like other appointment notifications)
  try {
    const a = { id: appointmentId, ...result };
    await db().collection('notifications').doc('appt_' + appointmentId + '_appointment_cancelled_' + a.date + '_' + a.time).set({
      type: 'appointment_cancelled',
      title: 'Appointment cancelled',
      body: (a.doctorName || 'The doctor') + ', ' + a.date + ' at ' + a.time + '.',
      recipientUid: a.patientUid,
      appointmentRef: appointmentId,
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });
  } catch (e) { console.error('[CareLingo Admin] cancel notification failed:', e.message); }
  return { ok: true, id: appointmentId };
}

/** Schedule conflicts check — confirmed appointments that would clash with a working-day change. */
async function scheduleImpact(doctorId, newWorkingDays) {
  const snap = await db().collection('appointments')
    .where('clinicId', '==', DEMO_CLINIC_ID)
    .where('doctorId', '==', doctorId)
    .where('status', '==', 'confirmed')
    .get();
  const dayOf = (iso) => ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date(iso + 'T00:00:00').getDay()];
  const future = snap.docs.map((d) => d.data()).filter((a) => a.date >= new Date().toISOString().slice(0, 10));
  const clashes = future.filter((a) => !newWorkingDays.includes(dayOf(a.date)));
  return { upcomingCount: future.length, clashCount: clashes.length, clashes: clashes.slice(0, 5).map((a) => ({ date: a.date, time: a.time, reference: a.reference })) };
}

module.exports = { getDashboardStats, listDoctors, updateDoctor, adminCallNext, adminSkipAbsent, searchPatients, listAppointments, adminCancelAppointment, scheduleImpact, isDemoAdmin };

