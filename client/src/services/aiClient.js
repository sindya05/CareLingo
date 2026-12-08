/**
 * Client for the protected CareLingo AI + speech endpoints.
 * Attaches the caller's Firebase ID token; the server verifies, rate-limits,
 * and validates everything. The API key never reaches this file.
 * Audio is processed in memory only — nothing is stored locally or remotely by us.
 */
import { apiUrl } from '../utils/apiBase';
import { auth } from '../firebase/config';

async function authedFetch(path, options = {}) {
  if (!auth?.currentUser) throw new Error('Not signed in.');
  const token = await auth.currentUser.getIdToken();
  const res = await fetch(apiUrl(path), {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });
  // Audio responses bypass JSON parsing
  const contentType = res.headers.get('content-type') || '';
  if (!res.ok) {
    let data = {};
    if (contentType.includes('json')) data = await res.json().catch(() => ({}));
    else data = { error: `Request failed (${res.status})` };
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.code = data.code;
    err.status = res.status;
    throw err;
  }
  return { res, contentType };
}

export async function aiStatus() {
  const { res } = await authedFetch('/api/ai/status');
  return res.json();
}

/**
 * Send one receptionist turn. history: [{role:'ai'|'user', text}]
 * pendingNonce: nonce of the server-side pending proposal awaiting confirmation (or null).
 * The proposal payload lives ONLY on the server — the client echoes just the nonce.
 * Returns { reply, intent, entities, action, pendingAction, pendingNonce, pendingExpiresAt, replyLanguage }
 */
export async function sendReceptionistMessage({ message, language, history, pendingNonce = null }) {
  const { res } = await authedFetch('/api/ai/receptionist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, language, history, pendingNonce }),
  });
  return res.json();
}

/**
 * ILMU TTS: returns an object URL for the synthesised audio (wav).
 * Caller MUST revoke the URL after playback. speed clamped server-side to 0.8–1.2.
 */
export async function synthesizeSpeech({ text, language, speed = 1.0 }) {
  const { res } = await authedFetch('/api/ai/speak', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, language, speed }),
  });
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

/**
 * ILMU ASR: upload a recorded audio Blob, get { text }.
 * Recording bytes exist only in memory for the duration of the request.
 */
export async function transcribeAudio({ blob, language, mimeType }) {
  const qs = `?language=${encodeURIComponent(language || '')}&mimeType=${encodeURIComponent(mimeType || blob.type || 'audio/webm')}`;
  const { res } = await authedFetch(`/api/ai/transcribe${qs}`, {
    method: 'POST',
    headers: { 'Content-Type': mimeType || blob.type || 'audio/webm' },
    body: blob,
  });
  return res.json();
}
