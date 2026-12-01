const express = require('express');
const { verifyAuth } = require('../firebaseAdmin');
const { aiRateLimit } = require('../middleware/rateLimit');
const { chat, buildReceptionistMessages, aiConfigured, AiError } = require('../services/aiService');
const { getFirestore } = require('../firebaseAdmin');

const router = express.Router();

/** Basic input validation for a receptionist turn. */
function validateChatBody(body) {
  const errors = [];
  if (!body || typeof body !== 'object') errors.push('Request body required.');
  const message = typeof body?.message === 'string' ? body.message.trim() : '';
  if (!message) errors.push('Message text is required.');
  if (message.length > 500) errors.push('Message too long (max 500 characters).');
  if (body?.language !== null && body?.language !== undefined && !['en', 'ms', 'ta', 'zh'].includes(body.language)) {
    errors.push('Language must be en, ms, ta or zh (or null to use the stored preference).');
  }
  if (body?.history !== undefined) {
    if (!Array.isArray(body.history) || body.history.length > 20) errors.push('History must be an array of at most 20 messages.');
    else if (body.history.some((m) => !m || typeof m.text !== 'string' || !['ai', 'user'].includes(m.role))) {
      errors.push('History messages must have role ai|user and text.');
    }
  }
  return { errors, message };
}

/**
 * POST /api/ai/receptionist
 * Authenticated receptionist turn: validates input, pulls the patient's preferred
 * language from Firestore when the client does not supply one, calls ILMU AI with
 * bounded conversation history, and returns a validated structured response.
 */
router.post('/receptionist', verifyAuth(false), aiRateLimit, async (req, res) => {
  if (!aiConfigured()) {
    return res.status(503).json({ error: 'AI service not configured on the server.' });
  }
  const { errors, message } = validateChatBody(req.body);
  if (errors.length) return res.status(400).json({ error: errors.join(' ') });

  const uid = req.user.uid;
  try {
    // Preferred language: client value may override; profile is the source of truth
    let language = req.body.language;
    let patientName = null;
    try {
      const snap = await getFirestore().doc(`users/${uid}`).get();
      if (snap.exists()) {
        patientName = String(snap.data().name || '').slice(0, 80);
        if (!language) language = snap.data().preferredLanguage;
      }
    } catch (e) {
      console.error('[CareLingo AI] profile fetch failed:', e.message);
    }
    if (!language) language = 'en';

    // Only expose safe, patient-supplied context to the model — no uid/email/medical data
    const history = (req.body.history || []).slice(-10).map((m) => ({
      role: m.role,
      text: String(m.text).slice(0, 500),
    }));

    const result = await chat({
      messages: buildReceptionistMessages({
        history,
        userMessage: message,
        language,
        patientName: patientName || 'the patient',
      }),
      userId: uid,
    });

    res.json(result);
  } catch (err) {
    if (err instanceof AiError) {
      const status = { ai_not_configured: 503, ai_timeout: 504, ai_rate_limited: 429 }[err.code] || 502;
      return res.status(status).json({ error: err.message, code: err.code });
    }
    console.error('[CareLingo AI] unexpected error:', err.message);
    res.status(500).json({ error: 'Unexpected AI error. Please try again.' });
  }
});

/** GET /api/ai/status — lets the frontend check whether real AI is configured. */
router.get('/status', verifyAuth(false), (req, res) => {
  res.json({ aiConfigured: aiConfigured(), model: process.env.ILMU_AI_MODEL || 'ilmu-mini-v3.3' });
});

module.exports = router;
