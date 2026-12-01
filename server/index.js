const express = require('express');
const cors = require('cors');
require('dotenv').config();

const { initAdmin, verifyAuth } = require('./firebaseAdmin');
const aiRoutes = require('./routes/ai');

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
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

// Example of a generic protected endpoint for later phases
app.get('/api/protected/ping', verifyAuth(false), (req, res) => {
  res.json({ ok: true, uid: req.user.uid, email: req.user.email || null });
});

app.listen(PORT, () => {
  console.log(`CareLingo API running on http://localhost:${PORT}`);
});
