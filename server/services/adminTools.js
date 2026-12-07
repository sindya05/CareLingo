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
      e.number === nextNumber && !e.served && !e.cancelled ? { ...e, served: true, servedAt: FieldValue.serverTimestamp() } : e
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
      e.number === nextNumber && !e.served && !e.cancelled ? { ...e, missed: true, missedAt: FieldValue.serverTimestamp() } : e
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

module.exports = { getDashboardStats, listDoctors, updateDoctor, adminCallNext, adminSkipAbsent };
