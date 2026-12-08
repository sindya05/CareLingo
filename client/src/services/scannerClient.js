/**
 * Scanner client — image capture/upload, extract and scanned-appointment CRUD.
 * Images are processed in memory only; card images are never stored.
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

/** Downscale + compress an image File/Blob in memory via canvas. Returns JPEG Blob. */
export async function prepareImage(file, maxDim = 1600, quality = 0.85) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', quality));
}

/** Send image to the vision extraction endpoint. lang = preferred spoken language. */
export async function extractCard(blob, lang = 'en') {
  if (!auth?.currentUser) throw new Error('Not signed in.');
  const token = await auth.currentUser.getIdToken();
  const res = await fetch(apiUrl(`/api/scanner/extract?mimeType=${encodeURIComponent(blob.type || 'image/jpeg')}&lang=${encodeURIComponent(lang)}`), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': blob.type || 'image/jpeg' },
    body: blob,
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(j.error || `Extraction failed (${res.status})`); e.code = j.code; throw e; }
  return j;
}

/** Save a confirmed scan. */
export async function saveScannedAppointment(payload) {
  return authedFetch('/api/scanner/appointments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

/** Update an existing scanned record (fields / reminder). */
export async function updateScannedAppointment(id, updates) {
  return authedFetch(`/api/scanner/appointments/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
}

/** Delete a scanned record. */
export async function deleteScannedAppointment(id) {
  return authedFetch(`/api/scanner/appointments/${id}`, { method: 'DELETE' });
}

/** List the patient's scanned appointments. */
export async function listScannedAppointments() {
  return authedFetch('/api/scanner/appointments');
}
