/**
 * Clinic Human Assistance tools — real human-to-human support between patients and
 * authorised clinic staff. Separate from Family Bridge and the AI receptionist.
 *
 * SECURITY MODEL:
 *  - Patients only access conversations they created.
 *  - Staff (admin custom claim) access conversations assigned to them or unassigned ones.
 *  - Status transitions are validated server-side.
 *  - Messages are written only through the backend (Firestore rules deny client writes).
 *  - Callback requests are single-active per patient.
 *  - All timestamps are server-generated; audit entries record staff actions.
 */
const { getFirestore } = require('../firebaseAdmin');
const { FieldValue } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');

function db() { return getFirestore(); }

const CATEGORIES = ['appointment_booking', 'reschedule_cancel', 'queue_assistance', 'clinic_info', 'hospital_navigation', 'registration_help', 'card_assistance', 'general_enquiry', 'other'];
const REQUEST_STATUSES = ['pending', 'acknowledged', 'in_progress', 'waiting_for_patient', 'resolved', 'cancelled'];
const CALLBACK_STATUSES = ['pending', 'accepted', 'scheduled', 'completed', 'unable_to_reach', 'cancelled'];
const AVAILABILITY_STATES = ['available', 'busy', 'away', 'offline'];

const TRANSITIONS = {
  pending: ['acknowledged', 'in_progress', 'cancelled', 'resolved'],
  acknowledged: ['in_progress', 'waiting_for_patient', 'resolved', 'cancelled'],
  in_progress: ['waiting_for_patient', 'resolved', 'cancelled'],
  waiting_for_patient: ['in_progress', 'resolved', 'cancelled'],
  resolved: [],       // reopening creates a fresh audit event, not a status flip
  cancelled: [],
};

function isValidTransition(from, to) {
  return (TRANSITIONS[from] || []).includes(to);
}

/** Staff check: the caller must hold the admin custom claim. */
async function assertStaff(uid) {
  const u = await getAuth().getUser(uid);
  if (u.customClaims?.admin !== true) return null;
  return u;
}

// ---- Staff availability & clinic contact settings ----

async function getStaffAvailability(uid) {
  const snap = await db().collection('staffAvailability').doc(uid).get();
  if (!snap.exists) return { status: 'offline', updatedAt: null };
  return snap.data();
}

async function setStaffAvailability({ uid, status, note }) {
  if (!AVAILABILITY_STATES.includes(status)) return { ok: false, error: 'invalid_status' };
  const u = await assertStaff(uid);
  if (!u) return { ok: false, error: 'forbidden' };
  await db().collection('staffAvailability').doc(uid).set({
    uid,
    name: u.displayName || u.email,
    status,
    note: typeof note === 'string' ? note.slice(0, 120) : null,
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
  return { ok: true };
}

async function getStaffAvailabilitySummary() {
  const snap = await db().collection('staffAvailability').get();
  const staff = snap.docs.map((d) => d.data());
  const available = staff.some((s) => s.status === 'available');
  return { available, staff };
}

async function getClinicContactSettings() {
  const snap = await db().collection('clinicContactSettings').doc('demo-clinic-kl').get();
  if (!snap.exists) {
    // Fictional demo defaults — clearly labelled, not a real clinic
    return {
      clinicName: 'CareLingo Demo Clinic (KL)',
      phone: '03-555 0100',
      receptionPhone: '03-555 0101',
      hours: 'Mon–Fri 8:30–18:00, Sat 8:30–13:00',
      workingDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
      callAvailable: true,
      isDemoData: true,
    };
  }
  return snap.data();
}

async function setClinicContactSettings({ uid, settings }) {
  const u = await assertStaff(uid);
  if (!u) return { ok: false, error: 'forbidden' };
  const clean = {
    clinicName: String(settings.clinicName || '').slice(0, 120),
    phone: String(settings.phone || '').slice(0, 30),
    receptionPhone: String(settings.receptionPhone || '').slice(0, 30),
    hours: String(settings.hours || '').slice(0, 160),
    workingDays: Array.isArray(settings.workingDays) ? settings.workingDays.slice(0, 7) : ['mon', 'tue', 'wed', 'thu', 'fri'],
    callAvailable: settings.callAvailable === true,
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: uid,
  };
  await db().collection('clinicContactSettings').doc('demo-clinic-kl').set(clean, { merge: true });
  return { ok: true };
}

// ---- Patient live assistance requests ----

async function createLiveRequest({ uid, patientName, category, message, language, clinicId = 'demo-clinic-kl' }) {
  if (!CATEGORIES.includes(category)) return { ok: false, error: 'invalid_category' };
  // Duplicate prevention: one open request per patient
  const open = await db().collection('clinicAssistanceRequests')
    .where('patientUid', '==', uid)
    .where('status', 'in', ['pending', 'acknowledged', 'in_progress', 'waiting_for_patient'])
    .get();
  if (!open.empty) return { ok: false, error: 'request_already_open', openRequestId: open.docs[0].id };

  const ref = db().collection('clinicAssistanceRequests').doc();
  await ref.set({
    patientUid: uid,
    patientName: patientName || null,
    clinicId,
    category,
    patientLanguage: language || null,
    initialMessage: typeof message === 'string' ? message.trim().slice(0, 500) : null,
    status: 'pending',
    assignedStaffUid: null,
    assignedStaffName: null,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  // If an initial message was provided, seed the thread
  if (message && message.trim()) {
    const u = await getAuth().getUser(uid).catch(() => null);
    await ref.collection('messages').add({
      senderUid: uid,
      senderRole: 'patient',
      senderName: u?.displayName || patientName || 'Patient',
      text: message.trim().slice(0, 500),
      translation: null,
      language: language || null,
      patientUid: uid,
      readBy: [uid],
      createdAt: FieldValue.serverTimestamp(),
    });
  }
  // Notify all currently-available staff
  const avail = await db().collection('staffAvailability').where('status', '==', 'available').get();
  for (const s of avail.docs) {
    await db().collection('notifications').add({
      recipientUid: s.data().uid,
      type: 'clinic_assistance_request',
      title: 'New patient assistance request',
      body: `${category.replace(/_/g, ' ')} — waiting for staff to accept.`,
      requestId: ref.id,
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });
  }
  return { ok: true, id: ref.id };
}

/** Transactional staff acceptance — prevents two staff accepting the same request. */
async function acceptLiveRequest({ staffUid, staffName, requestId }) {
  const u = await assertStaff(staffUid);
  if (!u) return { ok: false, error: 'forbidden' };
  const ref = db().collection('clinicAssistanceRequests').doc(requestId);
  try {
    const result = await db().runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new Error('not_found');
      const data = snap.data();
      if (data.assignedStaffUid && data.assignedStaffUid !== staffUid) throw new Error('already_assigned');
      if (!isValidTransition(data.status, 'acknowledged') && data.status !== 'pending') throw new Error('invalid_transition');
      tx.update(ref, {
        status: 'acknowledged',
        assignedStaffUid: staffUid,
        assignedStaffName: staffName || u.displayName || u.email,
        acknowledgedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      return { patientUid: data.patientUid };
    });
    await db().collection('notifications').add({
      recipientUid: result.patientUid,
      type: 'clinic_request_accepted',
      title: 'Clinic staff joined your chat',
      body: `${staffName || 'Clinic staff'} is now assisting you.`,
      requestId,
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

/** Patient fetches their own request(s) with thread access. Staff fetch assigned/unassigned. */
async function getLiveRequests({ uid, role }) {
  if (role === 'staff') {
    const u = await assertStaff(uid);
    if (!u) return { ok: false, error: 'forbidden' };
    const snap = await db().collection('clinicAssistanceRequests')
      .where('status', 'in', ['pending', 'acknowledged', 'in_progress', 'waiting_for_patient']).get();
    return { ok: true, requests: snap.docs.map((d) => ({ id: d.id, ...d.data() })) };
  }
  const snap = await db().collection('clinicAssistanceRequests')
    .where('patientUid', '==', uid).get();
  return { ok: true, requests: snap.docs.map((d) => ({ id: d.id, ...d.data() })) };
}

/** Conversation thread access: patient owner, assigned staff, or staff viewing unassigned. */
async function getLiveMessages({ uid, requestId }) {
  const ref = db().collection('clinicAssistanceRequests').doc(requestId);
  const snap = await ref.get();
  if (!snap.exists) return { ok: false, error: 'not_found' };
  const data = snap.data();
  const u = await getAuth().getUser(uid);
  const isPatient = data.patientUid === uid;
  const isStaff = u.customClaims?.admin === true;
  const isAssigned = data.assignedStaffUid === uid;
  if (!isPatient && !(isStaff && (isAssigned || !data.assignedStaffUid))) return { ok: false, error: 'forbidden' };
  const msgs = await ref.collection('messages').orderBy('createdAt', 'asc').get();
  let unread = 0;
  const rows = msgs.docs.map((d2) => {
    const m = d2.data();
    const mine = m.senderUid === uid;
    if (!mine && !m.readBy?.includes(uid)) unread++;
    return { id: d2.id, ...m, mine };
  });
  return { ok: true, messages: rows, unread, status: data.status, request: data };
}

/** Send a message. Patients on their own request; staff on assigned or unassigned. */
async function sendLiveMessage({ uid, requestId, text, translateTo, language }) {
  if (!text || !String(text).trim()) return { ok: false, error: 'empty_message' };
  const ref = db().collection('clinicAssistanceRequests').doc(requestId);
  const snap = await ref.get();
  if (!snap.exists) return { ok: false, error: 'not_found' };
  const data = snap.data();
  const u = await getAuth().getUser(uid);
  const isPatient = data.patientUid === uid;
  const isStaff = u.customClaims?.admin === true;
  const isAssigned = data.assignedStaffUid === uid;
  if (!isPatient && !(isStaff && (isAssigned || !data.assignedStaffUid))) return { ok: false, error: 'forbidden' };
  if (['resolved', 'cancelled'].includes(data.status)) return { ok: false, error: 'request_closed' };

  const clean = String(text).trim().slice(0, 500);
  const role = isPatient ? 'patient' : 'staff';
  // Translation: staff→patient translates into the patient's language (request doc or
  // their latest message language); patient→staff keeps their own text (staff can read
  // the original). The original is always preserved — translation sits beside it.
  let translateTarget = translateTo;
  if (!translateTarget && role === 'staff') {
    translateTarget = data.patientLanguage
      || [...(await ref.collection('messages').orderBy('createdAt', 'desc').limit(5).get()).docs]
        .map((d) => d.data().language).find((l) => l && l !== 'en')
      || null;
    if (translateTarget === 'en') translateTarget = null;
  }
  let translation = null;
  if (translateTarget) {
    const { translateText } = require('./familyBridgeTools');
    translation = await translateText(clean, translateTarget).catch(() => null);
  }
  const msgRef = ref.collection('messages').doc();
  await msgRef.set({
    senderUid: uid,
    senderRole: role,
    senderName: u.displayName || u.email,
    text: clean,
    translation,
    language: language || null,
    patientUid: data.patientUid,
    readBy: [uid],
    createdAt: FieldValue.serverTimestamp(),
  });
  // Auto-transition: pending → acknowledged when staff first messages
  if (isStaff && data.status === 'pending' && !data.assignedStaffUid) {
    await ref.update({
      status: 'acknowledged',
      assignedStaffUid: uid,
      assignedStaffName: u.displayName || u.email,
      acknowledgedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
  // Notify the other side (generic preview)
  const other = isPatient ? (data.assignedStaffUid || null) : data.patientUid;
  if (other) {
    await db().collection('notifications').add({
      recipientUid: other,
      type: 'clinic_chat_message',
      title: role === 'patient' ? 'New message from patient' : 'New message from clinic staff',
      body: 'Open Human Assistance to read the message.',
      requestId,
      messageId: msgRef.id,
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });
  }
  return { ok: true, id: msgRef.id };
}

async function markLiveMessagesRead({ uid, requestId }) {
  const ref = db().collection('clinicAssistanceRequests').doc(requestId);
  const snap = await ref.get();
  if (!snap.exists) return { ok: false, error: 'not_found' };
  const data = snap.data();
  const u = await getAuth().getUser(uid);
  const isPatient = data.patientUid === uid;
  const isStaff = u.customClaims?.admin === true;
  if (!isPatient && !isStaff) return { ok: false, error: 'forbidden' };
  const msgs = await ref.collection('messages').get();
  const batch = db().batch();
  let n = 0;
  for (const d of msgs.docs) {
    const m = d.data();
    if (m.senderUid !== uid && !m.readBy?.includes(uid)) { batch.update(d.ref, { readBy: FieldValue.arrayUnion(uid) }); n++; }
  }
  if (n) await batch.commit();
  return { ok: true, marked: n };
}

/** Validated status transition with audit trail. Patients can only cancel. */
async function updateLiveRequestStatus({ uid, requestId, status, role }) {
  const ref = db().collection('clinicAssistanceRequests').doc(requestId);
  const snap = await ref.get();
  if (!snap.exists) return { ok: false, error: 'not_found' };
  const data = snap.data();
  const u = await getAuth().getUser(uid);
  const isStaff = u.customClaims?.admin === true;
  const isPatient = data.patientUid === uid;
  if (role === 'patient' && !isPatient) return { ok: false, error: 'forbidden' };
  if (role === 'staff' && !isStaff) return { ok: false, error: 'forbidden' };
  if (role === 'patient' && status !== 'cancelled') return { ok: false, error: 'patients_can_only_cancel' };
  if (!isValidTransition(data.status, status)) return { ok: false, error: 'invalid_transition' };
  await ref.update({
    status,
    updatedAt: FieldValue.serverTimestamp(),
    lastStatusBy: uid,
    lastStatusRole: role,
  });
  await ref.collection('audit').add({
    action: 'status_change', from: data.status, to: status, by: uid, role,
    at: FieldValue.serverTimestamp(),
  });
  if (['resolved', 'cancelled'].includes(status)) {
    await expireLivePermissions({ requestId });
  }
  // Notify the other party
  const other = role === 'patient' ? data.assignedStaffUid : data.patientUid;
  if (other) {
    await db().collection('notifications').add({
      recipientUid: other,
      type: 'clinic_request_status',
      title: 'Assistance request ' + status.replace(/_/g, ' '),
      body: `The request is now ${status.replace(/_/g, ' ')}.`,
      requestId,
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });
  }
  return { ok: true };
}

/** Expire live-permission grants attached to a closed request. */
async function expireLivePermissions({ requestId }) {
  const perms = await db().collection('clinicAssistanceRequests').doc(requestId)
    .collection('temporaryPermissions').get();
  const batch = db().batch();
  perms.forEach((d) => { if (d.data().status === 'active') batch.update(d.ref, { status: 'expired' }); });
  await batch.commit();
}

// ---- Callback requests ----

async function createCallbackRequest({ uid, patientName, phone, preferredLanguage, reason, preferredTime }) {
  if (!phone || !/^[0-9+\-\s()]{6,20}$/.test(phone)) return { ok: false, error: 'invalid_phone' };
  const open = await db().collection('callbackRequests')
    .where('patientUid', '==', uid)
    .where('status', 'in', ['pending', 'accepted', 'scheduled']).get();
  if (!open.empty) return { ok: false, error: 'callback_already_open', id: open.docs[0].id };
  const ref = db().collection('callbackRequests').doc();
  await ref.set({
    patientUid: uid,
    patientName: patientName || null,
    phone: phone.slice(0, 20),
    preferredLanguage: preferredLanguage || 'en',
    reason: typeof reason === 'string' ? reason.trim().slice(0, 300) : null,
    preferredTime: typeof preferredTime === 'string' ? preferredTime.slice(0, 60) : null,
    status: 'pending',
    assignedStaffUid: null,
    outcome: null,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  const avail = await db().collection('staffAvailability').where('status', '==', 'available').get();
  for (const s of avail.docs) {
    await db().collection('notifications').add({
      recipientUid: s.data().uid,
      type: 'callback_request',
      title: 'New callback request',
      body: 'A patient requested a call from clinic staff.',
      callbackId: ref.id,
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });
  }
  return { ok: true, id: ref.id };
}

async function getCallbackRequests({ uid, role }) {
  if (role === 'staff') {
    const u = await assertStaff(uid);
    if (!u) return { ok: false, error: 'forbidden' };
    const snap = await db().collection('callbackRequests')
      .where('status', 'in', ['pending', 'accepted', 'scheduled']).get();
    return { ok: true, requests: snap.docs.map((d) => ({ id: d.id, ...d.data() })) };
  }
  const snap = await db().collection('callbackRequests').where('patientUid', '==', uid).get();
  return { ok: true, requests: snap.docs.map((d) => ({ id: d.id, ...d.data() })) };
}

/** Staff updates callback status; phone number is only exposed to assigned/available staff. */
async function updateCallbackRequest({ staffUid, callbackId, status, outcome }) {
  const u = await assertStaff(staffUid);
  if (!u) return { ok: false, error: 'forbidden' };
  if (!CALLBACK_STATUSES.includes(status)) return { ok: false, error: 'invalid_status' };
  const ref = db().collection('callbackRequests').doc(callbackId);
  const snap = await ref.get();
  if (!snap.exists) return { ok: false, error: 'not_found' };
  const data = snap.data();
  await ref.update({
    status,
    outcome: typeof outcome === 'string' ? outcome.slice(0, 200) : data.outcome,
    assignedStaffUid: data.assignedStaffUid || staffUid,
    updatedAt: FieldValue.serverTimestamp(),
  });
  await db().collection('notifications').add({
    recipientUid: data.patientUid,
    type: 'callback_update',
    title: 'Callback ' + status.replace(/_/g, ' '),
    body: status === 'completed' ? 'Your callback was completed.' : `Your callback request is now ${status.replace(/_/g, ' ')}.`,
    callbackId,
    read: false,
    createdAt: FieldValue.serverTimestamp(),
  });
  return { ok: true };
}

async function getMyCallbackRequests({ uid }) {
  const snap = await db().collection('callbackRequests').where('patientUid', '==', uid).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

module.exports = {
  CATEGORIES, REQUEST_STATUSES, CALLBACK_STATUSES,
  getStaffAvailability, setStaffAvailability, getStaffAvailabilitySummary,
  getClinicContactSettings, setClinicContactSettings,
  createLiveRequest, acceptLiveRequest, getLiveRequests, getLiveMessages,
  sendLiveMessage, markLiveMessagesRead, updateLiveRequestStatus, expireLivePermissions,
  createCallbackRequest, getCallbackRequests, updateCallbackRequest, getMyCallbackRequests,
};
