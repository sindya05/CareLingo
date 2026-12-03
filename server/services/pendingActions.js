/**
 * Server-side pending action store — the authoritative state for proposals awaiting
 * patient confirmation (booking / cancellation / reschedule).
 *
 * Guarantees:
 *  - Server-side memory: the patient cannot forge or alter the proposal payload.
 *  - Expiry: proposals auto-expire (default 5 minutes) and are rejected afterwards.
 *  - Nonce: each proposal has a unique nonce; the confirmation turn must present it,
 *    so a stale or replayed confirmation cannot execute a different action.
 *  - Replay protection: a proposal is consumed (single-use) on first successful execution.
 *  - Per-user isolation: keyed by uid.
 */
const crypto = require('crypto');

const DEFAULT_TTL_MS = Number(process.env.PENDING_ACTION_TTL_MS || 5 * 60 * 1000);
const store = new Map(); // uid → { nonce, type, payload, expiresAt, consumed }

function prune() {
  const now = Date.now();
  for (const [uid, p] of store) {
    if (now > p.expiresAt || p.consumed) store.delete(uid);
  }
}

/** Create a pending proposal for a user. Returns { nonce, expiresAt }. */
function createPending(uid, { type, payload, ttlMs = DEFAULT_TTL_MS }) {
  prune();
  const nonce = crypto.randomBytes(16).toString('hex');
  const entry = {
    nonce,
    type, // 'booking' | 'cancellation' | 'reschedule'
    payload, // server-trusted data (dates, doctors, appointmentId…)
    createdAt: Date.now(),
    expiresAt: Date.now() + ttlMs,
    consumed: false,
  };
  store.set(uid, entry);
  return { nonce, expiresAt: entry.expiresAt, ttlMs };
}

/**
 * Validate and consume a pending proposal.
 * Returns { ok, type, payload } or { ok: false, code: 'expired'|'nonce_mismatch'|'none' }.
 * A nonce mismatch does NOT consume the proposal (the patient may have restarted the flow),
 * but a correct nonce consumes it atomically — a second confirm with the same nonce fails.
 */
function consumePending(uid, nonce) {
  prune();
  const p = store.get(uid);
  if (!p) return { ok: false, code: 'none' };
  if (p.consumed) return { ok: false, code: 'expired' };
  if (Date.now() > p.expiresAt) { store.delete(uid); return { ok: false, code: 'expired' }; }
  if (!nonce || nonce !== p.nonce) return { ok: false, code: 'nonce_mismatch' };
  p.consumed = true; // single-use
  const { type, payload } = p;
  store.delete(uid);
  return { ok: true, type, payload };
}

/** Peek at the current pending proposal without consuming it (for client display). */
function peekPending(uid) {
  prune();
  const p = store.get(uid);
  if (!p) return null;
  return { nonce: p.nonce, type: p.type, expiresAt: p.expiresAt };
}

/** Full peek including the payload (server-side only; never sent raw to the client). */
function peekPendingFull(uid) {
  prune();
  const p = store.get(uid);
  if (!p) return null;
  return { nonce: p.nonce, type: p.type, expiresAt: p.expiresAt, payload: p.payload };
}

/** Drop any pending proposal (e.g. conversation cleared). */
function clearPending(uid) { store.delete(uid); }

module.exports = { createPending, consumePending, peekPending, peekPendingFull, clearPending };
