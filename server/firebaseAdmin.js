const admin = require('firebase-admin');

let initialised = false;

/**
 * Initialise Firebase Admin SDK from a service account file.
 * Path comes from FIREBASE_SERVICE_ACCOUNT_PATH (.env, git-ignored).
 * When absent the server still runs — auth-protected endpoints report 503.
 */
function initAdmin() {
  if (initialised) return true;
  const path = process.env.FIREBASE_SERVICE_ACCOUNT_PATH;
  if (!path) {
    console.warn(
      '[CareLingo] FIREBASE_SERVICE_ACCOUNT_PATH not set — protected backend ' +
        'endpoints are disabled. Place the service account JSON outside the repo.'
    );
    return false;
  }
  try {
    // require() resolves the JSON file at runtime; the file must never be committed
    const serviceAccount = require(path);
    admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
    initialised = true;
    console.log('[CareLingo] Firebase Admin initialised.');
    return true;
  } catch (err) {
    console.error('[CareLingo] Failed to load service account:', err.message);
    return false;
  }
}

/** Express middleware: verifies the Bearer ID token and (optionally) admin claim. */
function verifyAuth(requireAdmin = false) {
  return async (req, res, next) => {
    if (!initAdmin()) {
      return res.status(503).json({ error: 'Authentication service not configured on the server.' });
    }
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Missing authentication token.' });
    try {
      const decoded = admin.auth().verifyIdToken(token);
      const claims = await decoded;
      if (requireAdmin && claims.admin !== true) {
        return res.status(403).json({ error: 'Not authorised as clinic administrator.' });
      }
      req.user = claims;
      return next();
    } catch (err) {
      return res.status(401).json({ error: 'Invalid or expired token.' });
    }
  };
}

module.exports = { initAdmin, verifyAuth, admin };
