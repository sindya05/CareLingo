/**
 * Family Bridge client — patient invitation/link management and caregiver
 * authorised access to a linked patient's appointments, queue and assistance.
 * All calls hit /api/family/* with the signed-in user's ID token; the backend
 * re-checks consent and granular permissions on every request.
 */
import { apiUrl } from '../utils/apiBase';
import { auth } from '../firebase/config';

async function authedFetch(path, options = {}) {
  if (!auth?.currentUser) throw new Error('Not signed in.');
  const token = await auth.currentUser.getIdToken();
  const res = await fetch(apiUrl(path), {
    ...options,
    headers: { Authorization: `Bearer ${token}`, ...(options.headers || {}) },
  });
  const ct = res.headers.get('content-type') || '';
  if (!res.ok) {
    let data = {};
    if (ct.includes('json')) data = await res.json().catch(() => ({}));
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.code = data.code;
    err.status = res.status;
    throw err;
  }
  return res.json();
}

// ---------- Patient side ----------
export async function createFamilyInvitation() {
  return authedFetch('/api/family/invitations', { method: 'POST' });
}

export async function getFamilyLinksForPatient() {
  return authedFetch('/api/family/links');
}

export async function updateFamilyLinkStatus(linkId, status) {
  return authedFetch(`/api/family/links/${encodeURIComponent(linkId)}/status`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
}

export async function updateFamilyPermissions(linkId, permissions) {
  return authedFetch(`/api/family/links/${encodeURIComponent(linkId)}/permissions`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ permissions }),
  });
}

export async function createAssistanceRequest({ type, message, caregiverUid } = {}) {
  return authedFetch('/api/family/assistance', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type, message, caregiverUid }),
  });
}

export async function listAssistanceRequests(role = 'patient') {
  return authedFetch(`/api/family/assistance?role=${encodeURIComponent(role)}`);
}

export async function setAssistanceRequestStatus(id, status, role = 'patient', response) {
  return authedFetch(`/api/family/assistance/${encodeURIComponent(id)}/status?role=${encodeURIComponent(role)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status, ...(response !== undefined ? { response } : {}) }),
  });
}

/** Send only a response text (auto-acknowledges a pending request server-side). */
export async function respondToAssistanceRequest(id, response, role = 'caregiver') {
  return authedFetch(`/api/family/assistance/${encodeURIComponent(id)}/status?role=${encodeURIComponent(role)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ response }),
  });
}

// ---- Two-way conversation ----
export async function sendMessage(requestId, text, translateTo, language) {
  return authedFetch(`/api/family/assistance/${encodeURIComponent(requestId)}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, translateTo, language }),
  });
}

export async function getMessages(requestId) {
  return authedFetch(`/api/family/assistance/${encodeURIComponent(requestId)}/messages`);
}

export async function markMessagesRead(requestId) {
  return authedFetch(`/api/family/assistance/${encodeURIComponent(requestId)}/messages/read`, { method: 'PUT' });
}

export async function migrateLegacyReply(requestId) {
  return authedFetch(`/api/family/assistance/${encodeURIComponent(requestId)}/migrate-reply`, { method: 'POST' });
}

// ---- Temporary request-scoped permissions ----
export async function grantTemporaryPermission(requestId, caregiverUid, operation, durationHours) {
  return authedFetch(`/api/family/assistance/${encodeURIComponent(requestId)}/permissions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ caregiverUid, operation, durationHours }),
  });
}

export async function requestTemporaryPermission(requestId, operation) {
  return authedFetch(`/api/family/assistance/${encodeURIComponent(requestId)}/permissions/request`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ operation }),
  });
}

export async function respondPermissionRequest(requestId, permRequestId, approve) {
  return authedFetch(`/api/family/assistance/${encodeURIComponent(requestId)}/permissions/${encodeURIComponent(permRequestId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ approve }),
  });
}

/** Caregiver books for the patient under the request's temporary/permanent permission. */
export async function bookViaRequest(requestId, { date, time, doctorId, patientName }) {
  return authedFetch(`/api/family/assistance/${encodeURIComponent(requestId)}/book`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ date, time, doctorId, patientName }),
  });
}

/** Backend-checked temporary booking-permission status for this request. */
export async function checkTempPermission(requestId) {
  return authedFetch(`/api/family/assistance/${encodeURIComponent(requestId)}/permissions/status`);
}

// ---------- Caregiver side ----------
export async function checkAvailability(date) {
  return authedFetch(`/api/family/availability?date=${encodeURIComponent(date)}`);
}

export async function getLinkedPatients() {
  // Backend resolves patient names (Admin SDK) so the dashboard does not depend
  // on client-side rules access to users/{uid}
  return authedFetch('/api/family/patients');
}

export async function redeemInvitation(code, relationship) {
  return authedFetch('/api/family/redeem', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, relationship }),
  });
}

export async function getPatientAppointments(patientUid) {
  return authedFetch(`/api/family/patients/${encodeURIComponent(patientUid)}/appointments`);
}

export async function bookForPatient(patientUid, { date, time, doctorId, patientName }) {
  return authedFetch(`/api/family/patients/${encodeURIComponent(patientUid)}/book`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ date, time, doctorId, patientName }),
  });
}

export async function reschedulePatientAppointment(patientUid, appointmentId, { date, time }) {
  return authedFetch(
    `/api/family/patients/${encodeURIComponent(patientUid)}/appointments/${encodeURIComponent(appointmentId)}/reschedule`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date, time }),
    }
  );
}

export async function cancelPatientAppointment(patientUid, appointmentId) {
  return authedFetch(
    `/api/family/patients/${encodeURIComponent(patientUid)}/appointments/${encodeURIComponent(appointmentId)}`,
    { method: 'DELETE' }
  );
}

export async function getPatientQueue(patientUid) {
  return authedFetch(`/api/family/patients/${encodeURIComponent(patientUid)}/queue`);
}

export async function getPatientScanned(patientUid) {
  return authedFetch(`/api/family/patients/${encodeURIComponent(patientUid)}/scanned`);
}
