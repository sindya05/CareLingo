/**
 * Family Bridge backend tools — secure, validated operations for family linking,
 * permissions, and caregiver-authorised patient management.
 *
 * SECURITY MODEL:
 *  - Every function verifies the authenticated user's identity.
 *  - Patient-initiated actions check patient ownership.
 *  - Caregiver-initiated actions check an ACTIVE family link + the required permission.
 *  - All state-changing operations use Firestore transactions where necessary.
 *  - The LLM never touches Firestore directly — it only names an action; this module
 *    validates and executes it.
 */
const { getFirestore } = require('../firebaseAdmin');
const { FieldValue } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');

function db() { return getFirestore(); }

const PERMISSIONS = [
  'view_appointments',
  'view_appointment_history',
  'book_appointments',
  'reschedule_appointments',
  'cancel_appointments',
  'view_queue',
  'view_scanned_appointments',
  'manage_reminders',
  'receive_reminders',
  'receive_queue_updates',
  'receive_assistance_requests',
];

const RELATIONSHIPS = ['son', 'daughter', 'husband', 'wife', 'grandson', 'granddaughter', 'brother', 'sister', 'relative', 'trusted_caregiver', 'other'];

function generateInvitationCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 8; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

// ---- Patient-initiated: invitation + link management ----

/** Patient creates a family invitation code. Returns { code, expiresAt, invitationId }. */
async function createFamilyInvitation({ uid }) {
  const code = generateInvitationCode();
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes
  const ref = db().collection('familyInvitations').doc();
  await ref.set({
    code,
    patientUid: uid,
    status: 'pending',
    createdAt: FieldValue.serverTimestamp(),
    expiresAt,
    used: false,
  });
  return { invitationId: ref.id, code, expiresAt: expiresAt.toISOString() };
}

/** Patient approves or rejects a pending family link request. */
async function updateFamilyLinkStatus({ uid, linkId, status }) {
  if (!['active', 'rejected', 'revoked'].includes(status)) return { ok: false, error: 'invalid_status' };
  const ref = db().collection('familyLinks').doc(linkId);
  const r = await db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return { ok: false, error: 'not_found' };
    const data = snap.data();
    if (data.patientUid !== uid) return { ok: false, error: 'forbidden' };
    tx.update(ref, {
      status,
      consentAt: status === 'active' ? FieldValue.serverTimestamp() : data.consentAt || null,
      revokedAt: status === 'revoked' ? FieldValue.serverTimestamp() : null,
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { ok: true, caregiverUid: data.caregiverUid };
  });
  return r;
}

/** Patient updates granular permissions for a caregiver link.
 * Transactional (Fix 7): ownership, active status and the permission payload are
 * validated inside the transaction — a concurrently revoked link can never receive
 * a permission update. */
async function updateFamilyPermissions({ uid, linkId, permissions }) {
  const ref = db().collection('familyLinks').doc(linkId);
  const clean = {};
  for (const p of PERMISSIONS) if (permissions?.[p] !== undefined) clean[p] = Boolean(permissions[p]);
  try {
    await db().runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new TypedTxError('not_found');
      const data = snap.data();
      if (data.patientUid !== uid) throw new TypedTxError('forbidden');
      if (data.status !== 'active') throw new TypedTxError('no_active_link');
      tx.update(ref, { permissions: clean, updatedAt: FieldValue.serverTimestamp() });
    });
  } catch (err) {
    if (err instanceof TypedTxError) return { ok: false, error: err.code };
    throw err;
  }
  return { ok: true };
}

/** Patient lists all family links (pending + active). */
async function getFamilyLinksForPatient({ uid }) {
  const snap = await db().collection('familyLinks')
    .where('patientUid', '==', uid)
    .get();
  const links = [];
  for (const d of snap.docs) {
    const data = d.data();
    let caregiverName = null;
    try {
      const cg = await getAuth().getUser(data.caregiverUid);
      caregiverName = cg.displayName || cg.email;
    } catch { /* auth user may be deleted */ }
    links.push({ id: d.id, ...data, caregiverName });
  }
  return links;
}

// ---- Caregiver-initiated: link + authorised patient access ----

/** Caregiver redeems a patient-generated invitation code. Creates a pending family link. */
async function redeemFamilyInvitation({ uid, code, relationship }) {
  if (!RELATIONSHIPS.includes(relationship)) return { ok: false, error: 'invalid_relationship' };
  const result = await db().runTransaction(async (tx) => {
    // Find the invitation by code
    const invSnap = await tx.get(db().collection('familyInvitations').where('code', '==', code));
    if (invSnap.empty) return { ok: false, error: 'invitation_not_found' };
    const invDoc = invSnap.docs[0];
    const inv = invDoc.data();
    if (inv.used) return { ok: false, error: 'invitation_already_used' };
    if (inv.status !== 'pending') return { ok: false, error: 'invitation_invalid' };
    const expiresAt = inv.expiresAt?.toDate ? inv.expiresAt.toDate() : new Date(inv.expiresAt);
    if (Date.now() > expiresAt.getTime()) return { ok: false, error: 'invitation_expired' };
    if (inv.patientUid === uid) return { ok: false, error: 'cannot_link_self' };

    // Prevent duplicate active links
    const dupSnap = await tx.get(db().collection('familyLinks')
      .where('patientUid', '==', inv.patientUid)
      .where('caregiverUid', '==', uid));
    const dupActive = dupSnap.docs.some((d) => ['pending', 'active'].includes(d.data().status));
    if (dupActive) return { ok: false, error: 'link_already_exists' };

    // Mark invitation as used
    tx.update(invDoc.ref, { used: true, usedBy: uid, usedAt: FieldValue.serverTimestamp() });

    // Create pending family link (patient must approve). The doc ID encodes both
    // parties (caregiverUid_patientUid) — the security rules use this to grant
    // linked-caregiver reads of the patient's users/patients/appointments docs.
    const linkRef = db().collection('familyLinks').doc(`${uid}_${inv.patientUid}`);
    tx.set(linkRef, {
      patientUid: inv.patientUid,
      caregiverUid: uid,
      relationship,
      status: 'pending',
      permissions: {}, // patient grants after approval
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { ok: true, linkId: linkRef.id, patientUid: inv.patientUid };
  });
  return result;
}

/** Caregiver lists their linked patients (active links only). */
async function getLinkedPatients({ uid }) {
  const snap = await db().collection('familyLinks')
    .where('caregiverUid', '==', uid)
    .where('status', '==', 'active')
    .get();
  const patients = [];
  for (const d of snap.docs) {
    const data = d.data();
    let patientName = null;
    try {
      const pa = await db().collection('users').doc(data.patientUid).get();
      patientName = pa.exists ? pa.data().name : null;
    } catch { /* user deleted */ }
    patients.push({ linkId: d.id, patientUid: data.patientUid, patientName, relationship: data.relationship, permissions: data.permissions || {} });
  }
  return patients;
}

/** Check a caregiver has an ACTIVE link to a patient with the required permission. */
async function checkCaregiverPermission({ caregiverUid, patientUid, permission }) {
  const snap = await db().collection('familyLinks')
    .where('patientUid', '==', patientUid)
    .where('caregiverUid', '==', caregiverUid)
    .get();
  const link = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
    .find((l) => l.status === 'active');
  if (!link) return { ok: false, error: 'no_active_link' };
  if (permission && !link.permissions?.[permission]) return { ok: false, error: 'permission_denied', permission };
  return { ok: true, linkId: link.id, permissions: link.permissions || {} };
}

/** Caregiver retrieves patient's appointments (requires view_appointments permission). */
async function getPatientAppointments({ caregiverUid, patientUid }) {
  const check = await checkCaregiverPermission({ caregiverUid, patientUid, permission: 'view_appointments' });
  if (!check.ok) return check;
  const snap = await db().collection('appointments')
    .where('patientUid', '==', patientUid)
    .get();
  const today = new Date().toISOString().slice(0, 10);
  const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  return {
    ok: true,
    upcoming: rows.filter((a) => a.status === 'confirmed' && a.date >= today)
      .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''))),
    past: rows.filter((a) => a.status !== 'confirmed' || a.date < today),
  };
}

/** Caregiver books an appointment for a patient (requires book_appointments permission). */
async function bookForPatient({ caregiverUid, patientUid, date, time, doctorId, patientName }) {
  const check = await checkCaregiverPermission({ caregiverUid, patientUid, permission: 'book_appointments' });
  if (!check.ok) return check;
  // Reuse the existing appointment booking infrastructure
  const appointmentTools = require('./appointmentTools');
  const result = await appointmentTools.bookAppointment({
    uid: patientUid, // appointment belongs to the patient
    patientName,
    date,
    time,
    doctorId: doctorId || null,
  });
  if (result.ok) {
    // Audit: mark booking source and caregiver
    await db().collection('appointments').doc(result.appointment.id).update({
      createdBy: caregiverUid,
      bookingSource: 'family_bridge',
      caregiverUid,
    });
    // Audit log
    await db().collection('familyActivityLogs').add({
      patientUid, caregiverUid, action: 'book_appointment',
      appointmentId: result.appointment.id, reference: result.appointment.reference,
      timestamp: FieldValue.serverTimestamp(),
    });
    // Notify the patient
    await db().collection('notifications').add({
      recipientUid: patientUid,
      type: 'appointment_booked_by_family',
      title: 'Appointment booked by family',
      body: `A family member booked an appointment for you on ${date} at ${time}.`,
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });
  }
  return result;
}

/** Caregiver reschedules a patient's appointment (requires reschedule permission). */
async function reschedulePatientAppointment({ caregiverUid, patientUid, appointmentId, date, time }) {
  const check = await checkCaregiverPermission({ caregiverUid, patientUid, permission: 'reschedule_appointments' });
  if (!check.ok) return check;
  const tools = require('./appointmentTools');
  const result = await tools.rescheduleAppointment({ uid: patientUid, appointmentId, date, time });
  if (result.ok) {
    await db().collection('appointments').doc(appointmentId).update({
      lastModifiedBy: caregiverUid,
      bookingSource: 'family_bridge',
    });
    await db().collection('familyActivityLogs').add({
      patientUid, caregiverUid, action: 'reschedule_appointment',
      appointmentId, timestamp: FieldValue.serverTimestamp(),
    });
    await db().collection('notifications').add({
      recipientUid: patientUid, type: 'appointment_rescheduled_by_family',
      title: 'Appointment rescheduled by family',
      body: `Your appointment has been moved to ${date} at ${time}.`,
      read: false, createdAt: FieldValue.serverTimestamp(),
    });
  }
  return result;
}

/** Caregiver cancels a patient's appointment (requires cancel permission). */
async function cancelPatientAppointment({ caregiverUid, patientUid, appointmentId }) {
  const check = await checkCaregiverPermission({ caregiverUid, patientUid, permission: 'cancel_appointments' });
  if (!check.ok) return check;
  const tools = require('./appointmentTools');
  const result = await tools.cancelAppointment({ uid: patientUid, appointmentId });
  if (result.ok) {
    await db().collection('familyActivityLogs').add({
      patientUid, caregiverUid, action: 'cancel_appointment',
      appointmentId, timestamp: FieldValue.serverTimestamp(),
    });
    await db().collection('notifications').add({
      recipientUid: patientUid, type: 'appointment_cancelled_by_family',
      title: 'Appointment cancelled by family',
      body: 'Your appointment has been cancelled by a family member.',
      read: false, createdAt: FieldValue.serverTimestamp(),
    });
  }
  return result;
}

/** Caregiver retrieves patient's queue status (requires view_queue permission). */
async function getPatientQueueStatus({ caregiverUid, patientUid }) {
  const check = await checkCaregiverPermission({ caregiverUid, patientUid, permission: 'view_queue' });
  if (!check.ok) return check;
  const tools = require('./appointmentTools');
  return { ok: true, queue: await tools.getQueueStatus({ uid: patientUid }) };
}

/** Caregiver retrieves patient's scanned appointments (requires view_scanned_appointments). */
async function getPatientScannedAppointments({ caregiverUid, patientUid }) {
  const check = await checkCaregiverPermission({ caregiverUid, patientUid, permission: 'view_scanned_appointments' });
  if (!check.ok) return check;
  const snap = await db().collection('scannedAppointments')
    .where('ownerUid', '==', patientUid)
    .get();
  const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  return { ok: true, records: rows.filter((a) => a.status !== 'deleted') };
}

// ---- Assistance requests ----

const ASSISTANCE_TYPES = ['book_appointment', 'understand_card', 'manage_visit', 'transportation', 'contact_me', 'other'];
const ASSISTANCE_STATUSES = ['pending', 'acknowledged', 'in_progress', 'completed', 'cancelled'];

async function createAssistanceRequest({ uid, type, message, caregiverUid }) {
  if (!ASSISTANCE_TYPES.includes(type)) return { ok: false, error: 'invalid_type' };

  // Eligible recipients: the named caregiver (if authorised), else ALL active caregivers
  // holding the receive_assistance_requests permission granted by the patient.
  const links = await db().collection('familyLinks')
    .where('patientUid', '==', uid).where('status', '==', 'active').get();

  let eligible = [];
  if (caregiverUid) {
    const target = links.docs.find((d) => d.data().caregiverUid === caregiverUid
      && d.data().permissions?.receive_assistance_requests);
    if (target) eligible = [{ caregiverUid, linkId: target.id }];
  } else {
    eligible = links.docs
      .filter((d) => d.data().permissions?.receive_assistance_requests)
      .map((d) => ({ caregiverUid: d.data().caregiverUid, linkId: d.id }));
  }
  if (eligible.length === 0) {
    // Never create a silent, undeliverable request — tell the patient instead
    return { ok: false, error: 'no_eligible_recipient' };
  }

  const ref = db().collection('assistanceRequests').doc();
  await ref.set({
    patientUid: uid,
    type,
    message: typeof message === 'string' && message.trim() ? message.trim().slice(0, 500) : null,
    recipients: eligible.map((e) => e.caregiverUid),
    status: 'pending',
    response: null,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  // Real-time notifications to each eligible caregiver
  const typeLabel = type.replace(/_/g, ' ');
  for (const e of eligible) {
    await db().collection('notifications').add({
      recipientUid: e.caregiverUid,
      type: 'assistance_request',
      title: 'New assistance request',
      body: `${typeLabel}${message ? ': ' + message.trim().slice(0, 80) : ''}`,
      requestId: ref.id,
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });
  }
  return { ok: true, id: ref.id, recipientCount: eligible.length };
}

async function getAssistanceRequests({ uid, role }) {
  let snap;
  if (role === 'caregiver') {
    snap = await db().collection('assistanceRequests')
      .where('recipients', 'array-contains', uid).get();
  } else {
    snap = await db().collection('assistanceRequests')
      .where('patientUid', '==', uid).get();
  }
  const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
  // Attach patient names so the caregiver UI can display who is asking
  const nameCache = {};
  for (const r of rows) {
    if (nameCache[r.patientUid] === undefined) {
      try {
        const u = await getAuth().getUser(r.patientUid);
        nameCache[r.patientUid] = u.displayName || u.email;
      } catch { nameCache[r.patientUid] = null; }
    }
    r.patientName = nameCache[r.patientUid];
  }
  return rows;
}

async function updateAssistanceRequest({ uid, requestId, updates, role }) {
  // updates: { status?, response? } — caregiver may set status and/or a response text
  const ref = db().collection('assistanceRequests').doc(requestId);
  const snap = await ref.get();
  if (!snap.exists) return { ok: false, error: 'not_found' };
  const data = snap.data();
  if (role === 'caregiver' && !data.recipients?.includes(uid)) return { ok: false, error: 'forbidden' };
  if (role === 'patient' && data.patientUid !== uid) return { ok: false, error: 'forbidden' };

  const patch = { updatedAt: FieldValue.serverTimestamp(), respondedAt: FieldValue.serverTimestamp() };
  if (updates.status !== undefined) {
    if (!ASSISTANCE_STATUSES.includes(updates.status)) return { ok: false, error: 'invalid_status' };
    patch.status = updates.status;
  }
  if (updates.response !== undefined) {
    patch.response = typeof updates.response === 'string' && updates.response.trim()
      ? updates.response.trim().slice(0, 300) : null;
    if (patch.response && data.status === 'pending') patch.status = 'acknowledged';
  }
  await ref.update(patch);

  // Notify the other party so both sides stay in sync
  if (role === 'caregiver') {
    const responderName = (await getAuth().getUser(uid).catch(() => null))?.displayName || 'Your family member';
    await db().collection('notifications').add({
      recipientUid: data.patientUid,
      type: 'assistance_update',
      title: 'Family replied to your request',
      body: patch.response
        ? `${responderName}: ${patch.response.slice(0, 80)}`
        : `Status: ${String(patch.status || '').replace(/_/g, ' ')}.`,
      requestId,
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });
  } else if (patch.status && patch.status !== data.status) {
    // Patient changed status (e.g. cancelled) — inform recipient caregivers
    for (const cg of data.recipients || []) {
      await db().collection('notifications').add({
        recipientUid: cg,
        type: 'assistance_update',
        title: 'Assistance request updated',
        body: `The patient marked the request as ${patch.status.replace(/_/g, ' ')}.`,
        requestId,
        read: false,
        createdAt: FieldValue.serverTimestamp(),
      });
    }
  }
  return { ok: true };
}

module.exports = {
  PERMISSIONS, RELATIONSHIPS, ASSISTANCE_TYPES, ASSISTANCE_STATUSES,
  createFamilyInvitation, redeemFamilyInvitation, updateFamilyLinkStatus,
  updateFamilyPermissions, getFamilyLinksForPatient, getLinkedPatients,
  checkCaregiverPermission, getPatientAppointments, bookForPatient,
  reschedulePatientAppointment, cancelPatientAppointment, getPatientQueueStatus,
  getPatientScannedAppointments, createAssistanceRequest, getAssistanceRequests,
  updateAssistanceRequest,
  sendMessage, getMessages, markMessagesRead, migrateLegacyReply,
  grantTemporaryPermission, requestTemporaryPermission, respondPermissionRequest,
  checkTemporaryPermission, consumeTemporaryPermission, expireRequestPermissions,
  bookWithTemporaryPermission,
  translateText,
};

// ---- Two-way conversation threads (messages subcollection per assistance request) ----

const MESSAGE_MAX = 500;

/** Verify the caller participates in the request (patient or authorised recipient). */
async function assertParticipant(uid, reqData) {
  if (reqData.patientUid === uid) return 'patient';
  if (reqData.recipients?.includes(uid)) return 'caregiver';
  return null;
}

/** Send a message into a request's thread. Optionally translates for the other side. */
async function sendMessage({ uid, requestId, text, translateTo, language }) {
  if (!text || !String(text).trim()) return { ok: false, error: 'empty_message' };
  const ref = db().collection('assistanceRequests').doc(requestId);
  const snap = await ref.get();
  if (!snap.exists) return { ok: false, error: 'not_found' };
  const reqData = snap.data();
  const role = await assertParticipant(uid, reqData);
  if (!role) return { ok: false, error: 'forbidden' };
  // Completed/cancelled requests are read-only — history is preserved
  if (['completed', 'cancelled'].includes(reqData.status)) return { ok: false, error: 'request_closed' };

  const senderName = (await getAuth().getUser(uid).catch(() => null))?.displayName || null;
  const clean = String(text).trim().slice(0, MESSAGE_MAX);

  // Optional AI translation for the recipient (original preserved; graceful fallback)
  let translation = null;
  if (translateTo && translateTo !== language) {
    translation = await translateText(clean, translateTo).catch(() => null);
  }

  const msgRef = ref.collection('messages').doc();
  await msgRef.set({
    senderUid: uid,
    senderRole: role,
    senderName,
    text: clean,
    translation, // { text, language } or null
    language: language || null,
    readBy: [uid],
    createdAt: FieldValue.serverTimestamp(),
  });

  // Notify the other participants (preview is generic — no sensitive content in the
  // notification body; the full text is only visible inside the conversation).
  const others = role === 'patient'
    ? (reqData.recipients || [])
    : [reqData.patientUid];
  for (const other of others) {
    await db().collection('notifications').add({
      recipientUid: other,
      type: 'family_message',
      title: 'New message from your family',
      body: 'Open Family Bridge to read the message.',
      requestId,
      messageId: msgRef.id,
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    });
  }
  // A message auto-acknowledges a still-pending request
  if (reqData.status === 'pending') {
    await ref.update({ status: 'acknowledged', updatedAt: FieldValue.serverTimestamp() });
  }
  return { ok: true, id: msgRef.id, translation };
}

/** Full conversation history (oldest first). Unread count relative to the caller. */
async function getMessages({ uid, requestId }) {
  const ref = db().collection('assistanceRequests').doc(requestId);
  const snap = await ref.get();
  if (!snap.exists) return { ok: false, error: 'not_found' };
  const reqData = snap.data();
  if (!await assertParticipant(uid, reqData)) return { ok: false, error: 'forbidden' };

  const msgs = await ref.collection('messages').orderBy('createdAt', 'asc').get();
  let unread = 0;
  const rows = msgs.docs.map((d) => {
    const m = d.data();
    const mine = m.senderUid === uid;
    if (!mine && !m.readBy?.includes(uid)) unread++;
    return { id: d.id, ...m, mine };
  });
  return { ok: true, messages: rows, unread, status: reqData.status };
}

/** Mark the caller's received messages as read. */
async function markMessagesRead({ uid, requestId }) {
  const ref = db().collection('assistanceRequests').doc(requestId);
  const snap = await ref.get();
  if (!snap.exists) return { ok: false, error: 'not_found' };
  const reqData = snap.data();
  if (!await assertParticipant(uid, reqData)) return { ok: false, error: 'forbidden' };
  const msgs = await ref.collection('messages').get();
  const batch = db().batch();
  let n = 0;
  for (const d of msgs.docs) {
    const m = d.data();
    if (m.senderUid !== uid && !m.readBy?.includes(uid)) {
      batch.update(d.ref, { readBy: FieldValue.arrayUnion(uid) });
      n++;
    }
  }
  if (n) await batch.commit();
  return { ok: true, marked: n };
}

/** One-time migration: legacy single `response` → first thread message (idempotent). */
async function migrateLegacyReply({ uid, requestId }) {
  const ref = db().collection('assistanceRequests').doc(requestId);
  const snap = await ref.get();
  if (!snap.exists) return { ok: false, error: 'not_found' };
  const data = snap.data();
  // Authorisation: only an authenticated participant (patient or current recipient
  // of the request) may trigger migration.
  if (!uid || !(await assertParticipant(uid, data))) return { ok: false, error: 'forbidden' };
  if (!data.response) return { ok: true, migrated: false };
  const existing = await ref.collection('messages')
    .where('legacy', '==', true).limit(1).get();
  if (!existing.empty) return { ok: true, migrated: false }; // already migrated — no duplicates
  const caregiver = data.recipients?.[0] || null;
  const senderName = caregiver
    ? (await getAuth().getUser(caregiver).catch(() => null))?.displayName || null
    : 'Family member';
  await ref.collection('messages').add({
    senderUid: caregiver,
    senderRole: 'caregiver',
    senderName,
    text: data.response,
    translation: null,
    language: null,
    readBy: caregiver ? [caregiver] : [],
    legacy: true, // migrated from the old single-reply field
    createdAt: data.respondedAt || FieldValue.serverTimestamp(),
  });
  return { ok: true, migrated: true };
}

// ---- Temporary request-scoped permissions ----

const TEMP_PERMISSION_OPS = ['book_appointment', 'reschedule_appointment', 'cancel_appointment', 'view_appointments', 'view_queue', 'view_scanned_appointments'];

/** Typed error carrier so in-transaction failures keep their error codes. */
class TypedTxError extends Error {
  constructor(code) { super(code); this.code = code; }
}

// Duration bounds: default 24h, hard server-side max 72h. Malformed explicitly
// supplied durations are REJECTED, not silently accepted — a NaN duration would
// otherwise produce an expiry of Infinity-in-past semantics (never expires).
const TEMP_PERM_DEFAULT_HOURS = 24;
const TEMP_PERM_MAX_HOURS = 72;
function resolveDurationHours(raw) {
  if (raw === undefined || raw === null || raw === '') return { hours: TEMP_PERM_DEFAULT_HOURS };
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return { error: 'invalid_duration' };
  if (n > TEMP_PERM_MAX_HOURS) return { error: 'duration_exceeds_max', maxHours: TEMP_PERM_MAX_HOURS };
  return { hours: n };
}

/**
 * Patient grants a temporary, request-scoped permission. Single-use for bookings:
 * consumed on the first successful authorised booking.
 */
async function grantTemporaryPermission({ uid, requestId, caregiverUid, operation, durationHours = TEMP_PERM_DEFAULT_HOURS }) {
  if (!TEMP_PERMISSION_OPS.includes(operation)) return { ok: false, error: 'invalid_operation' };
  const dur = resolveDurationHours(durationHours);
  if (dur.error) return { ok: false, error: dur.error, ...(dur.maxHours ? { maxHours: dur.maxHours } : {}) };
  const ref = db().collection('assistanceRequests').doc(requestId);
  const snap = await ref.get();
  if (!snap.exists) return { ok: false, error: 'not_found' };
  const reqData = snap.data();
  if (reqData.patientUid !== uid) return { ok: false, error: 'forbidden' }; // only the patient grants
  if (!reqData.recipients?.includes(caregiverUid)) return { ok: false, error: 'not_a_recipient' };
  if (['completed', 'cancelled'].includes(reqData.status)) return { ok: false, error: 'request_closed' };
  // Active relationship check — a revoked link kills the grant
  const linkSnap = await db().collection('familyLinks')
    .where('patientUid', '==', uid).where('caregiverUid', '==', caregiverUid).get();
  if (!linkSnap.docs.some((d) => d.data().status === 'active')) return { ok: false, error: 'no_active_link' };

  const expiresAt = new Date(Date.now() + dur.hours * 3600 * 1000);
  await ref.collection('temporaryPermissions').doc(caregiverUid + '_' + operation).set({
    caregiverUid,
    operation,
    status: 'active',
    grantedAt: FieldValue.serverTimestamp(),
    expiresAt,
    usedAt: null,
  });
  await db().collection('notifications').add({
    recipientUid: caregiverUid,
    type: 'permission_granted',
    title: 'Permission granted',
    body: `The patient allowed you to ${operation.replace(/_/g, ' ')} for this request.`,
    requestId,
    read: false,
    createdAt: FieldValue.serverTimestamp(),
  });
  return { ok: true, expiresAt: expiresAt.toISOString() };
}

/** Caregiver asks the patient for a temporary permission (anti-spam: one open ask). */
async function requestTemporaryPermission({ uid, requestId, operation }) {
  if (!TEMP_PERMISSION_OPS.includes(operation)) return { ok: false, error: 'invalid_operation' };
  const ref = db().collection('assistanceRequests').doc(requestId);
  const snap = await ref.get();
  if (!snap.exists) return { ok: false, error: 'not_found' };
  const reqData = snap.data();
  if (!reqData.recipients?.includes(uid)) return { ok: false, error: 'forbidden' };
  if (['completed', 'cancelled'].includes(reqData.status)) return { ok: false, error: 'request_closed' };

  const existing = await ref.collection('permissionRequests')
    .where('caregiverUid', '==', uid).where('operation', '==', operation)
    .where('status', '==', 'pending').limit(1).get();
  if (!existing.empty) return { ok: false, error: 'request_already_pending' };

  await ref.collection('permissionRequests').add({
    caregiverUid: uid,
    caregiverName: (await getAuth().getUser(uid).catch(() => null))?.displayName || null,
    operation,
    status: 'pending',
    createdAt: FieldValue.serverTimestamp(),
  });
  await db().collection('notifications').add({
    recipientUid: reqData.patientUid,
    type: 'permission_request',
    title: 'Permission needed',
    body: `${(await getAuth().getUser(uid).catch(() => null))?.displayName || 'Your family member'} needs permission to ${operation.replace(/_/g, ' ')} for this request.`,
    requestId,
    read: false,
    createdAt: FieldValue.serverTimestamp(),
  });
  return { ok: true };
}

/** Patient approves/declines a caregiver's permission request.
 * ATOMIC (Fix 6): the status flip and the temporary-permission grant commit in ONE
 * transaction — two concurrent approvals cannot both succeed, approve/decline cannot
 * interleave, and the permission is never marked approved while the grant failed.
 * Notifications are written after the transaction so they never corrupt state. */
async function respondPermissionRequest({ uid, requestId, permRequestId, approve }) {
  const ref = db().collection('assistanceRequests').doc(requestId);
  const snap = await ref.get();
  if (!snap.exists) return { ok: false, error: 'not_found' };
  const reqData = snap.data();
  if (reqData.patientUid !== uid) return { ok: false, error: 'forbidden' };
  if (['completed', 'cancelled'].includes(reqData.status)) return { ok: false, error: 'request_closed' };
  const prRef = ref.collection('permissionRequests').doc(permRequestId);

  // Pre-validate the caregiver's relationship outside the tx for fast, friendly errors
  const prPre = (await prRef.get()).data();
  if (!prPre) return { ok: false, error: 'not_found' };
  if (prPre.status !== 'pending') return { ok: false, error: 'already_responded' };
  if (approve) {
    const dur = resolveDurationHours(TEMP_PERM_DEFAULT_HOURS);
    const linkSnap = await db().collection('familyLinks')
      .where('patientUid', '==', uid).where('caregiverUid', '==', prPre.caregiverUid).get();
    if (!linkSnap.docs.some((d) => d.data().status === 'active')) return { ok: false, error: 'no_active_link' };
  }

  const expiresAt = new Date(Date.now() + TEMP_PERM_DEFAULT_HOURS * 3600 * 1000);
  const permRef = ref.collection('temporaryPermissions').doc(prPre.caregiverUid + '_' + prPre.operation);
  let declinedCaregiver = null;

  try {
    await db().runTransaction(async (tx) => {
      const prSnap = await tx.get(prRef);
      if (!prSnap.exists) throw new TypedTxError('not_found');
      const pr = prSnap.data();
      if (pr.status !== 'pending') throw new TypedTxError('already_responded'); // single-decision
      const reqTx = await tx.get(ref);
      if (!reqTx.exists) throw new TypedTxError('not_found');
      if (['completed', 'cancelled'].includes(reqTx.data().status)) throw new TypedTxError('request_closed');

      if (approve) {
        // The permission doc is the contention point for concurrent approvals of
        // different permission requests with the same operation — last write wins
        // only if this transaction commits, and the loser's whole tx rolls back.
        const permSnap = await tx.get(permRef);
        if (permSnap.exists && permSnap.data().status === 'active') {
          const expMs = permSnap.data().expiresAt?.toMillis?.() ?? null;
          if (typeof expMs === 'number' && Date.now() < expMs) throw new TypedTxError('already_responded');
        }
        tx.update(prRef, { status: 'approved', respondedAt: FieldValue.serverTimestamp() });
        tx.set(permRef, {
          caregiverUid: pr.caregiverUid,
          operation: pr.operation,
          status: 'active',
          grantedAt: FieldValue.serverTimestamp(),
          expiresAt,
          usedAt: null,
        });
      } else {
        tx.update(prRef, { status: 'declined', respondedAt: FieldValue.serverTimestamp() });
        declinedCaregiver = pr.caregiverUid;
      }
    });
  } catch (err) {
    if (err instanceof TypedTxError) return { ok: false, error: err.code };
    throw err;
  }

  // Notifications AFTER the committed state — never compromise the permission itself
  if (approve) {
    await db().collection('notifications').add({
      recipientUid: prPre.caregiverUid,
      type: 'permission_granted',
      title: 'Permission granted',
      body: `The patient allowed you to ${prPre.operation.replace(/_/g, ' ')} for this request.`,
      requestId,
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    }).catch((e) => console.error('[CareLingo FamilyBridge] grant notification failed:', e.message));
  } else if (declinedCaregiver) {
    await db().collection('notifications').add({
      recipientUid: declinedCaregiver,
      type: 'permission_declined',
      title: 'Permission declined',
      body: 'The patient did not grant this permission.',
      requestId,
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    }).catch((e) => console.error('[CareLingo FamilyBridge] decline notification failed:', e.message));
  }
  return { ok: true, approved: !!approve, expiresAt: approve ? expiresAt.toISOString() : null };
}

/**
 * Backend enforcement: does a valid temporary permission exist for this
 * caregiver + request + operation? Checks expiry, request status, relationship
 * status and single-use consumption. Returns the permission id when valid.
 */
async function checkTemporaryPermission({ caregiverUid, requestId, operation }) {
  const ref = db().collection('assistanceRequests').doc(requestId);
  const snap = await ref.get();
  if (!snap.exists) return { ok: false, error: 'not_found' };
  const reqData = snap.data();
  if (!reqData.recipients?.includes(caregiverUid)) return { ok: false, error: 'forbidden' };
  if (['completed', 'cancelled'].includes(reqData.status)) return { ok: false, error: 'request_closed' };

  const permSnap = await ref.collection('temporaryPermissions').doc(caregiverUid + '_' + operation).get();
  if (!permSnap.exists) return { ok: false, error: 'no_permission' };
  const perm = permSnap.data();
  if (perm.status !== 'active') return { ok: false, error: 'permission_inactive' };
  // Missing, malformed or past expiry all invalidate. A corrupted/absent expiresAt
  // must NEVER behave like "no expiry" (permanent permission) — fail closed.
  const expMs = perm.expiresAt?.toMillis?.() ?? (perm.expiresAt instanceof Date ? perm.expiresAt.getTime() : null);
  if (typeof expMs !== 'number' || !Number.isFinite(expMs) || Date.now() > expMs) {
    await permSnap.ref.update({ status: 'expired' }).catch(() => {});
    return { ok: false, error: 'permission_expired' };
  }
  // The relationship must still be active at use-time
  const linkSnap = await db().collection('familyLinks')
    .where('patientUid', '==', reqData.patientUid).where('caregiverUid', '==', caregiverUid).get();
  if (!linkSnap.docs.some((d) => d.data().status === 'active')) {
    await permSnap.ref.update({ status: 'revoked' });
    return { ok: false, error: 'no_active_link' };
  }
  return { ok: true, permissionId: permSnap.id, patientUid: reqData.patientUid };
}

/** Consume a single-use booking permission (transaction-safe, called AFTER a successful booking). */
async function consumeTemporaryPermission({ requestId, caregiverUid, operation, appointmentId }) {
  const permRef = db().collection('assistanceRequests')
    .doc(requestId).collection('temporaryPermissions').doc(caregiverUid + '_' + operation);
  await db().runTransaction(async (tx) => {
    const p = await tx.get(permRef);
    if (!p.exists) throw new Error('no_permission');
    const data = p.data();
    if (data.status !== 'active') throw new Error('permission_inactive');
    if (operation === 'book_appointment') {
      // single-use: only a booking consumes it
      tx.update(permRef, { status: 'used', usedAt: FieldValue.serverTimestamp(), appointmentId: appointmentId || null });
    }
  });
  return { ok: true };
}

/**
 * Caregiver books for the patient using a temporary (or permanent) permission.
 *
 * ATOMIC SINGLE-USE (Fix 9): when a temporary permission authorises the booking,
 * validation and consumption happen INSIDE the booking transaction via the
 * `reserveInTx` hook — booking and consumption commit together or not at all:
 *   - booking fails  → the permission stays valid (no wrongful consumption);
 *   - booking works  → the permission is consumed in the same commit, so a
 *     simultaneous second request cannot reuse it (Firestore transactions are
 *     serialised across all backend instances — replay-safe).
 * The permission document is the contention point: both concurrent transactions
 * must read+write it, so exactly one commits.
 */
async function bookWithTemporaryPermission({ caregiverUid, requestId, date, time, doctorId, patientName }) {
  const ref = db().collection('assistanceRequests').doc(requestId);
  const reqSnap = await ref.get();
  if (!reqSnap.exists) return { ok: false, error: 'not_found' };
  const reqData = reqSnap.data();
  const patientUid = reqData.patientUid;
  if (!patientUid) return { ok: false, error: 'not_found' };

  const permCheck = await checkTemporaryPermission({ caregiverUid, requestId, operation: 'book_appointment' });
  let viaTemp = false;
  if (permCheck.ok) {
    // Caregiver must be an authorised recipient of this request (revalidated in-tx too)
    if (!reqData.recipients?.includes(caregiverUid)) return { ok: false, error: 'forbidden' };
    viaTemp = true;
  } else if (!['no_permission', 'permission_inactive', 'permission_expired', 'request_closed'].includes(permCheck.error)) {
    // not_found / forbidden etc. are terminal — do NOT fall back to permanent access
    return { ok: false, error: permCheck.error };
  } else {
    // Fall back to the permanent book_appointments permission
    const permanent = await checkCaregiverPermission({ caregiverUid, patientUid, permission: 'book_appointments' });
    if (!permanent.ok) {
      return { ok: false, error: permCheck.error !== 'no_permission' ? permCheck.error : 'permission_denied', permission: 'book_appointments' };
    }
  }

  const appointmentTools = require('./appointmentTools');
  const permRef = ref.collection('temporaryPermissions').doc(caregiverUid + '_book_appointment');
  // NOTE: the query REF (not .get()) — tx.get() must run the query inside the transaction
  const linkQuery = () => db().collection('familyLinks')
    .where('patientUid', '==', patientUid).where('caregiverUid', '==', caregiverUid);

  const reserveInTx = viaTemp ? async (tx) => {
    // Full in-transaction revalidation before consuming: request status, recipient,
    // permission state, expiry and the live caregiver relationship.
    const reqTx = await tx.get(ref);
    if (!reqTx.exists) return { ok: false, error: 'not_found' };
    const rd = reqTx.data();
    if (['completed', 'cancelled'].includes(rd.status)) return { ok: false, error: 'request_closed' };
    if (!rd.recipients?.includes(caregiverUid)) return { ok: false, error: 'forbidden' };
    const p = await tx.get(permRef);
    if (!p.exists) return { ok: false, error: 'no_permission' };
    const pd = p.data();
    if (pd.status !== 'active') return { ok: false, error: 'permission_inactive' };
    const expMs = pd.expiresAt?.toMillis?.() ?? (pd.expiresAt instanceof Date ? pd.expiresAt.getTime() : null);
    if (typeof expMs !== 'number' || !Number.isFinite(expMs) || Date.now() > expMs) return { ok: false, error: 'permission_expired' };
    const links = await tx.get(linkQuery());
    if (!links.docs.some((d) => d.data().status === 'active')) return { ok: false, error: 'no_active_link' };
    // Single-use consumption, committed WITH the booking
    tx.update(permRef, { status: 'used', usedAt: FieldValue.serverTimestamp() });
    return { ok: true };
  } : null;

  const result = await appointmentTools.bookAppointment({
    uid: patientUid, patientName, date, time, doctorId: doctorId || null, reserveInTx,
  });
  if (!result.ok) {
    // Booking failed — the permission was never consumed (same-transaction guarantee),
    // so the caregiver can simply retry. Surface the real error, never swallow it.
    return result;
  }

  const dbRef = db().collection('appointments').doc(result.appointment.id);
  await dbRef.update({
    createdBy: caregiverUid,
    bookingSource: 'family_bridge',
    caregiverUid,
    assistanceRequestId: requestId,
  });
  // Re-fetch so the returned appointment carries the request association
  result.appointment = { ...result.appointment, ...(await dbRef.get()).data() };
  await db().collection('familyActivityLogs').add({
    patientUid, caregiverUid, action: 'book_appointment',
    appointmentId: result.appointment.id, reference: result.appointment.reference,
    assistanceRequestId: requestId,
    viaTemporaryPermission: viaTemp,
    timestamp: FieldValue.serverTimestamp(),
  });
  if (viaTemp) {
    // Post the verified booking details into the conversation thread. Idempotent:
    // the thread is checked for this booking reference first, so a client retry
    // cannot duplicate the message (the booking itself is already duplicate-safe).
    const st = require('./speechText');
    const text = `Booked: ${result.appointment.doctorName || 'doctor'}, ${st.spokenDate(result.appointment.date, 'en')} at ${result.appointment.time}. Ref ${result.appointment.reference}.`;
    try {
      const existing = await ref.collection('messages')
        .where('text', '==', text).limit(1).get();
      if (existing.empty) {
        await sendMessage({ uid: caregiverUid, requestId, text, translateTo: null, language: 'en' });
      }
    } catch (e) {
      console.error('[CareLingo FamilyBridge] booking thread message failed:', e.message);
    }
  }
  await db().collection('notifications').add({
    recipientUid: patientUid,
    type: 'appointment_booked_by_family',
    title: 'Appointment booked by family',
    body: `A family member booked an appointment for you on ${date} at ${time}.`,
    read: false,
    createdAt: FieldValue.serverTimestamp(),
  });
  return { ok: true, appointment: result.appointment, viaTemporaryPermission: viaTemp };
}

/** Expire/close all temp permissions when a request completes or is cancelled. */
async function expireRequestPermissions({ requestId }) {
  const ref = db().collection('assistanceRequests').doc(requestId);
  const perms = await ref.collection('temporaryPermissions').get();
  const batch = db().batch();
  perms.forEach((d) => {
    if (d.data().status === 'active') batch.update(d.ref, { status: 'expired', expiredAt: FieldValue.serverTimestamp() });
  });
  await batch.commit();
}

/** Simple translation via the existing ILMU chat API (original always preserved). */
async function translateText(text, targetLanguage) {
  const { chat } = require('./aiService');
  const result = await chat({
    messages: [
      { role: 'system', content: `You are a translation assistant for healthcare communication. Translate the user's message into ${targetLanguage}. Preserve dates, times, names, appointment references and instructions EXACTLY. Output ONLY the translation — no explanations, no quotes.` },
      { role: 'user', content: text },
    ],
    userId: 'translation',
  });
  const t = result.reply || result.text || '';
  return t && t.trim() ? { text: String(t).trim().slice(0, MESSAGE_MAX), language: targetLanguage } : null;
}
