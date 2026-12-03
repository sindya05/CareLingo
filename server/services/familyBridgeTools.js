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

/** Patient updates granular permissions for a caregiver link. */
async function updateFamilyPermissions({ uid, linkId, permissions }) {
  const ref = db().collection('familyLinks').doc(linkId);
  const snap = await ref.get();
  if (!snap.exists) return { ok: false, error: 'not_found' };
  if (snap.data().patientUid !== uid) return { ok: false, error: 'forbidden' };
  const clean = {};
  for (const p of PERMISSIONS) if (permissions?.[p] !== undefined) clean[p] = Boolean(permissions[p]);
  await ref.update({ permissions: clean, updatedAt: FieldValue.serverTimestamp() });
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
};
