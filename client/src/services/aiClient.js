/**
 * Client for the protected CareLingo AI endpoints (server-side ILMU AI).
 * Attaches the caller's Firebase ID token; the server verifies, rate-limits,
 * and validates every response. The API key never reaches this file.
 */
import { auth } from '../firebase/config';

async function authedFetch(path, options = {}) {
  if (!auth?.currentUser) throw new Error('Not signed in.');
  const token = await auth.currentUser.getIdToken();
  const res = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.code = data.code;
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function aiStatus() {
  return authedFetch('/api/ai/status');
}

/**
 * Send one receptionist turn. history: [{role:'ai'|'user', text}]
 * Returns { reply, intent, entities, missing, needsClarification }
 */
export async function sendReceptionistMessage({ message, language, history }) {
  return authedFetch('/api/ai/receptionist', {
    method: 'POST',
    body: JSON.stringify({ message, language, history }),
  });
}
