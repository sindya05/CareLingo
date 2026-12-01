/**
 * Per-user in-memory rate limiter for AI endpoints (simple sliding window).
 * Sufficient for a hackathon demo; Phase 9 can swap for a persistent store.
 */
const WINDOW_MS = 60_000;
const MAX_REQUESTS = 10; // per user per minute
const buckets = new Map();

function aiRateLimit(req, res, next) {
  const uid = req.user?.uid || req.ip;
  const now = Date.now();
  const entry = buckets.get(uid) || { count: 0, resetAt: now + WINDOW_MS };
  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + WINDOW_MS;
  }
  entry.count += 1;
  buckets.set(uid, entry);
  if (entry.count > MAX_REQUESTS) {
    const secs = Math.ceil((entry.resetAt - now) / 1000);
    res.set('Retry-After', String(secs));
    return res.status(429).json({ error: `Too many requests. Please wait ${secs}s.` });
  }
  next();
}

// Basic periodic cleanup so the map does not grow forever
setInterval(() => {
  const now = Date.now();
  for (const [uid, entry] of buckets) {
    if (now > entry.resetAt) buckets.delete(uid);
  }
}, WINDOW_MS).unref();

module.exports = { aiRateLimit };
