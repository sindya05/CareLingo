/** Clinic Human Assistance client — live staff chat, callbacks, contact settings. */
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

export async function getClinicContact() {
  return authedFetch('/api/clinic-assistance/contact');
}

export async function getStaffAvailability() {
  return authedFetch('/api/clinic-assistance/availability');
}

export async function createLiveRequest({ category, message, patientName, language }) {
  return authedFetch('/api/clinic-assistance/requests', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ category, message, patientName, language }),
  });
}

export async function getLiveRequests(role) {
  return authedFetch(`/api/clinic-assistance/requests${role ? `?role=${encodeURIComponent(role)}` : ''}`);
}

export async function acceptLiveRequest(requestId, staffName) {
  return authedFetch(`/api/clinic-assistance/requests/${encodeURIComponent(requestId)}/accept`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ staffName }),
  });
}

export async function updateLiveRequestStatus(requestId, status, role) {
  return authedFetch(`/api/clinic-assistance/requests/${encodeURIComponent(requestId)}/status${role ? `?role=${encodeURIComponent(role)}` : ''}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
}

export async function getLiveMessages(requestId) {
  return authedFetch(`/api/clinic-assistance/requests/${encodeURIComponent(requestId)}/messages`);
}

export async function sendLiveMessage(requestId, text, translateTo, language) {
  return authedFetch(`/api/clinic-assistance/requests/${encodeURIComponent(requestId)}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, translateTo, language }),
  });
}

export async function markLiveMessagesRead(requestId) {
  return authedFetch(`/api/clinic-assistance/requests/${encodeURIComponent(requestId)}/messages/read`, { method: 'PUT' });
}

export async function createCallbackRequest(payload) {
  return authedFetch('/api/clinic-assistance/callbacks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function getCallbackRequests(role) {
  return authedFetch(`/api/clinic-assistance/callbacks${role ? `?role=${encodeURIComponent(role)}` : ''}`);
}

export async function updateCallbackRequest(callbackId, status, outcome) {
  return authedFetch(`/api/clinic-assistance/callbacks/${encodeURIComponent(callbackId)}/status`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status, outcome }),
  });
}

// ---- Staff-side (admin claim verified server-side) ----
export async function setStaffAvailability(status, note) {
  return authedFetch('/api/clinic-assistance/availability', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status, note }),
  });
}

export async function getMyAvailability() {
  return authedFetch('/api/clinic-assistance/availability/mine');
}

export async function setClinicContactSettings(settings) {
  return authedFetch('/api/clinic-assistance/contact', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings),
  });
}
