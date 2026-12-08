/**
 * Per-user conversation task context — survives across turns server-side.
 * Tracks the current task so follow-ups ("morning", "the second one", "yes") resolve
 * against real state instead of raw chat history, and corrections invalidate pending
 * proposals without requiring the patient to repeat themselves.
 *
 * SECURITY: keyed by authenticated uid; stores only appointment references/dates —
 * no medical data. Pending write-protection still comes exclusively from the
 * nonce-based pendingActions store; this module never authorises a write.
 */
const { getFirestore } = require('../firebaseAdmin');
const { FieldValue } = require('firebase-admin/firestore');

const TTL_MS = 30 * 60 * 1000; // 30 minutes

function col() { return getFirestore().collection('taskContext'); }

// Free-tier Firestore intermittently throws RESOURCE_EXHAUSTED under load; a short
// backoff retry rides out the second-level recovery window transparently.
const isQuotaErr = (e) => /RESOURCE_EXHAUSTED|Quota exceeded|quota/i.test(String(e?.message || ''));
async function withRetry(fn, attempts = 3) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try { return await fn(); } catch (e) {
      lastErr = e;
      if (!isQuotaErr(e)) throw e;
      await new Promise((r) => setTimeout(r, 1200 * (i + 1)));
    }
  }
  throw lastErr;
}

async function get(uid) {
  try {
    const snap = await withRetry(() => col().doc(uid).get());
    if (!snap.exists) return null;
    const data = snap.data();
    if (!data.updatedAt || Date.now() - data.updatedAt.toMillis() > TTL_MS) return null;
    return data;
  } catch { return null; }
}

async function update(uid, patch) {
  try {
    await withRetry(() => col().doc(uid).set({
      ...patch,
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true }));
  } catch { /* context is best-effort; never block the task */ }
}

async function clear(uid) {
  try { await col().doc(uid).delete(); } catch { /* ignore */ }
}

module.exports = { get, update, clear, TTL_MS };
