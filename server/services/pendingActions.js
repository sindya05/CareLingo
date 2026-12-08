/**
 * Server-side pending action store — the authoritative state for proposals awaiting
 * patient confirmation (booking / cancellation / reschedule).
 *
 * Serverless-compatible: entries live in Firestore (collection 'pendingActions'),
 * so the proposal created in one function invocation is visible to the next even
 * on a different lambda instance. Guarantees:
 *  - Server-side memory: the patient cannot forge or alter the proposal payload.
 *  - Expiry: proposals auto-expire (default 5 minutes) and are rejected afterwards.
 *  - Nonce: each proposal has a unique nonce; the confirmation turn must present it,
 *    so a stale or replayed confirmation cannot execute a different action.
 *  - Replay protection: a proposal is consumed (single-use) ATOMICALLY on first
 *    successful execution — the transaction itself flips consumed=true, so two
 *    simultaneous confirmations can never both execute.
 *  - Per-user isolation: keyed by uid.
 */
const crypto = require('crypto');
const { getFirestore } = require('../firebaseAdmin');
const { FieldValue } = require('firebase-admin/firestore');

const DEFAULT_TTL_MS = Number(process.env.PENDING_ACTION_TTL_MS || 5 * 60 * 1000);
const TTL_BUFFER_MS = 10 * 60 * 1000; // keep doc 10 min past expiry, prune lazily

function col() { return getFirestore().collection('pendingActions'); }

function newEntry({ type, payload, ttlMs }) {
  return {
    nonce: crypto.randomBytes(16).toString('hex'),
    type, // 'booking' | 'cancellation' | 'reschedule'
    payload, // server-trusted data (dates, doctors, appointmentId…)
    createdAt: Date.now(),
    expiresAt: Date.now() + ttlMs,
    consumed: false,
  };
}

/** Create a pending proposal for a user. Returns { nonce, expiresAt }. */
async function createPending(uid, { type, payload, ttlMs = DEFAULT_TTL_MS }) {
  const entry = newEntry({ type, payload, ttlMs });
  try {
    await col().doc(uid).set({ ...entry, updatedAt: FieldValue.serverTimestamp() });
  } catch (e) {
    console.error('[CareLingo Pending] create failed:', e.message);
    throw e;
  }
  return { nonce: entry.nonce, expiresAt: entry.expiresAt, ttlMs };
}

/**
 * Validate and consume a pending proposal.
 * Returns { ok, type, payload } or { ok: false, code: 'expired'|'nonce_mismatch'|'none' }.
 * A nonce mismatch does NOT consume the proposal (the patient may have restarted the flow),
 * but a correct nonce consumes it atomically in a transaction — a second confirm with the
 * same nonce fails, and concurrent confirms cannot both execute.
 */
async function consumePending(uid, nonce) {
  const ref = col().doc(uid);
  try {
    const result = await getFirestore().runTransaction(async (tx) => {
      const doc = await tx.get(ref);
      if (!doc.exists) return { ok: false, code: 'none' };
      const p = doc.data();
      if (p.consumed) return { ok: false, code: 'expired' };
      if (Date.now() > p.expiresAt) return { ok: false, code: 'expired' };
      if (!nonce || nonce !== p.nonce) return { ok: false, code: 'nonce_mismatch' };
      tx.update(ref, { consumed: true, consumedAt: FieldValue.serverTimestamp() });
      return { ok: true, type: p.type, payload: p.payload };
    });
    return result;
  } catch (e) {
    console.error('[CareLingo Pending] consume failed:', e.message);
    return { ok: false, code: 'none' };
  }
}

/** Peek at the current pending proposal without consuming it (for client display). */
async function peekPending(uid) {
  try {
    const doc = await col().doc(uid).get();
    if (!doc.exists) return null;
    const p = doc.data();
    if (p.consumed || Date.now() > p.expiresAt) return null;
    return { nonce: p.nonce, type: p.type, expiresAt: p.expiresAt };
  } catch { return null; }
}

/** Full peek including the payload (server-side only; never sent raw to the client). */
async function peekPendingFull(uid) {
  try {
    const doc = await col().doc(uid).get();
    if (!doc.exists) return null;
    const p = doc.data();
    if (p.consumed || Date.now() > p.expiresAt) return null;
    return { nonce: p.nonce, type: p.type, expiresAt: p.expiresAt, payload: p.payload };
  } catch { return null; }
}

/** Drop any pending proposal (e.g. conversation cleared). */
async function clearPending(uid) {
  try { await col().doc(uid).delete(); } catch { /* already gone */ }
}

module.exports = { createPending, consumePending, peekPending, peekPendingFull, clearPending };
