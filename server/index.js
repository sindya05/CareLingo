const express = require('express');
const cors = require('cors');
// Load server/.env first, then the repo-root .env (AI keys live there) — later calls
// never overwrite existing values, so server-local settings win.
require('dotenv').config();
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });

const { initAdmin, verifyAuth } = require('./firebaseAdmin');
const aiRoutes = require('./routes/ai');
const speechRoutes = require('./routes/speech');
const scannerRoutes = require('./routes/scanner');
const familyBridgeRoutes = require('./routes/familyBridge');
const clinicAssistanceRoutes = require('./routes/clinicAssistance');
const adminRoutes = require('./routes/admin');

const app = express();
const PORT = process.env.PORT || 5000;

const allowedOrigins = (process.env.ALLOWED_ORIGINS || 'http://localhost:5173,http://localhost:4173').split(',');
app.use(cors({
  origin: (origin, cb) => {
    if (!origin || allowedOrigins.includes(origin) || allowedOrigins.includes('*')) return cb(null, true);
    cb(new Error('Not allowed by CORS'));
  },
}));
app.use(express.json());

// Health check endpoint to verify the backend is running
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'CareLingo API',
    version: '0.2.0',
    phase: 'Phase 3 - Firebase authentication and Firestore security',
    authConfigured: initAdmin(),
    time: new Date().toISOString(),
  });
});

/**
 * Admin login verification: the client sends the Firebase ID token after
 * signInWithEmailAndPassword; the server confirms the caller carries the
 * custom `admin: true` claim (set only by scripts/createAdmin.js).
 * Ordinary users can never reach this endpoint successfully.
 */
app.post('/api/auth/verify-admin', verifyAuth(true), (req, res) => {
  res.json({ ok: true, uid: req.user.uid, role: 'admin' });
});

// ILMU AI endpoints (authenticated + rate limited)
app.use('/api/ai', aiRoutes);

// Speech endpoints (TTS + ASR proxies) — raw body for audio, parsed inside route
app.use('/api/ai', (req, res, next) => {
  if (req.path === '/transcribe') {
    // Raw-body capture; size limit enforced in the route
    const chunks = [];
    let size = 0;
    let aborted = false;
    req.on('data', (c) => {
      size += c.length;
      if (size > 20 * 1024 * 1024) { aborted = true; res.status(400).json({ error: 'Audio too large (max 20 MB).', code: 'asr_too_large' }); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => { if (!aborted) { req.rawBody = Buffer.concat(chunks); next(); } });
    req.on('error', () => {});
  } else {
    next();
  }
}, speechRoutes);

// Scanner endpoints — /extract takes raw image body like /transcribe
app.use('/api/scanner', (req, res, next) => {
  if (req.path === '/extract') {
    const chunks = [];
    let size = 0;
    let aborted = false;
    req.on('data', (c) => {
      size += c.length;
      if (size > 10 * 1024 * 1024) { aborted = true; res.status(400).json({ error: 'Image too large (max 8 MB after limits).', code: 'image_too_large' }); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => { if (!aborted) { req.rawBody = Buffer.concat(chunks); next(); } });
    req.on('error', () => {});
  } else {
    next();
  }
}, scannerRoutes);

// Family Bridge endpoints
app.use('/api/family', familyBridgeRoutes);

// Clinic Human Assistance endpoints (live staff chat, callbacks, availability)
app.use('/api/clinic-assistance', clinicAssistanceRoutes);
app.use('/api/admin', adminRoutes);

// Example of a generic protected endpoint for later phases
app.get('/api/protected/ping', verifyAuth(false), (req, res) => {
  res.json({ ok: true, uid: req.user.uid, email: req.user.email || null });
});

// Export the Express app for serverless hosting (Cloud Functions) and only
// self-listen when run directly as a normal Node process.
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`CareLingo API running on http://localhost:${PORT}`);
  });
}
module.exports = app;
