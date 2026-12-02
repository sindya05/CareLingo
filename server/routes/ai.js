const express = require('express');
const { verifyAuth } = require('../firebaseAdmin');
const { aiRateLimit } = require('../middleware/rateLimit');
const { chat, buildReceptionistMessages, aiConfigured, AiError } = require('../services/aiService');
const { dispatch } = require('../services/actionDispatcher');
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
 * POST /api/ai/receptionist — agentic receptionist turn.
 * 1. Validates input; pulls preferred language from Firestore.
 * 2. Calls ILMU AI with bounded history (+ pending action context).
 * 3. If the intent maps to an action tool, executes it server-side (validated).
 * 4. Returns the model's reply + the structured action result for the UI card.
 */
router.post('/receptionist', verifyAuth(false), aiRateLimit, async (req, res) => {
  if (!aiConfigured()) {
    return res.status(503).json({ error: 'AI service not configured on the server.' });
  }
  const { errors, message } = validateChatBody(req.body);
  if (errors.length) return res.status(400).json({ error: errors.join(' ') });

  const uid = req.user.uid;
  try {
    let language = req.body.language;
    let patientName = null;
    try {
      const snap = await getFirestore().doc(`users/${uid}`).get();
      if (snap.exists === true || (typeof snap.exists === "function" ? snap.exists() : snap.exists)) {
        patientName = String(snap.data().name || '').slice(0, 80);
        if (!language) language = snap.data().preferredLanguage;
      }
    } catch (e) {
      console.error('[CareLingo AI] profile fetch failed:', e.message);
    }
    if (!language) language = 'en';

    const history = (req.body.history || []).slice(-10).map((m) => ({
      role: m.role,
      text: String(m.text).slice(0, 500),
    }));
    const pendingAction = typeof req.body.pendingAction === 'string' ? req.body.pendingAction.slice(0, 300) : null;
    // Server-side memory of the proposed booking details (immune to model re-invention)
    const pendingBooking = (req.body.pendingBooking && typeof req.body.pendingBooking === 'object')
      ? { date: String(req.body.pendingBooking.date || ''), time: String(req.body.pendingBooking.time || ''), doctors: Array.isArray(req.body.pendingBooking.doctors) ? req.body.pendingBooking.doctors : [] }
      : null;

    // First model turn: understand intent + entities
    const result = await chat({
      messages: buildReceptionistMessages({ history, userMessage: message, language, patientName: patientName || 'the patient' }),
      userId: uid,
    });

    let entities = result.entities;
    let reply = result.reply;

    // Confirmation detection: pending action exists and patient agrees
    let confirm = entities.confirm === true;
    if (!confirm && pendingAction && /^(yes|yeah|haa|yep|ok(ay)?|sure|confirm|go ahead|please do|ஆமாம்|ஆமா|हाँ|是|好|对|ya|ha|betul)\b/i.test(message)) {
      confirm = true;
    }

    // Resolve which action to run
    let intent = result.intent;
    console.log('[CareLingo AI] intent:', intent, '| entities:', JSON.stringify(entities), '| pending:', pendingAction, '| confirm:', confirm);
    let dispatcherIntent = intent;
    if (pendingAction === 'booking' && confirm) dispatcherIntent = 'confirm_booking_execute';
    if (pendingAction === 'cancellation' && confirm) dispatcherIntent = 'cancel_appointment_confirmed';
    if (pendingAction === 'reschedule' && confirm) dispatcherIntent = 'reschedule_appointment_confirmed';

    let actionResult = null;
    // Server-remembered target appointment (bound at proposal time, survives re-invention)
    const pendingTarget = (req.body.pendingTarget && typeof req.body.pendingTarget === 'object' && req.body.pendingTarget.id)
      ? { id: String(req.body.pendingTarget.id), reference: String(req.body.pendingTarget.reference || '') }
      : null;
    // Server-remembered NEW date/time for a pending reschedule (from confirm_reschedule proposal)
    const pendingReschedule = (req.body.pendingReschedule && typeof req.body.pendingReschedule === 'object')
      ? { newDate: String(req.body.pendingReschedule.newDate || ''), newTime: String(req.body.pendingReschedule.newTime || '') }
      : null;
    // Fallback: accept the model's date only if it parses to a FUTURE date (anti-invention guard)
    if ((!pendingReschedule || !pendingReschedule.newDate) && entities.date) {
      const parsed = require('../services/appointmentTools').parseDateToISO(entities.date);
      if (parsed) entities.date = parsed; // normalised year, e.g. 2024-12-12 → 2026-12-12
      else entities.date = null;
    }

    if (dispatcherIntent === 'confirm_booking_execute') {
      // Use the SERVER-REMEMBERED proposal (date/time/doctors) — never the model's re-invention
      const b = pendingBooking || { date: entities.date, time: entities.time, doctors: [] };
      actionResult = await dispatch({
        uid, patientName, intent: 'confirm_booking_execute',
        entities: { ...entities, booking: b }, confirm: true,
      });
    } else if (dispatcherIntent === 'cancel_appointment_confirmed' || dispatcherIntent === 'reschedule_appointment_confirmed') {
      // Bind the confirmation to the EXACT appointment identified at proposal time
      const tools = require('../services/appointmentTools');
      let target = null;
      if (pendingTarget) {
        const snap = await tools.getAppointmentById(uid, pendingTarget.id);
        if (snap && snap.patientUid === uid && snap.status === 'confirmed') {
          target = { id: pendingTarget.id, ...snap };
        }
      }
      if (!target) {
        const t = await tools.findMyAppointment({ uid, date: entities.date, time: entities.time });
        if (t.found) target = t.appointment;
        else {
          actionResult = {
            action: 'error',
            code: t.reason === 'ambiguous' ? 'ambiguous_appointment' : 'no_appointment',
            candidates: t.candidates || [], requestedDate: t.requestedDate || null,
          };
        }
      }
      if (target) {
        // For reschedule confirmation, use the server-remembered NEW date/time (immune to
        // model re-invention) falling back to the model's entities
        const newDate = pendingReschedule?.newDate || entities.date;
        const newTime = pendingReschedule?.newTime || entities.time;
        actionResult = await dispatch({
          uid, patientName,
          intent: dispatcherIntent === 'cancel_appointment_confirmed' ? 'cancel_appointment_confirmed' : 'reschedule_appointment_confirmed',
          entities: { ...entities, appointmentId: target.id, date: newDate, time: newTime },
          confirm: true,
        });
      }
    } else if (dispatcherIntent !== 'confirm_action') {
      actionResult = await dispatch({ uid, patientName, intent: dispatcherIntent, entities, confirm });
    }

    // Non-confirmation intents that should still run their tool
    if (!actionResult) {
      actionResult = await dispatch({ uid, patientName, intent, entities, confirm: false });
    }

    // Second model turn: craft the final reply grounded in the real action result
    let finalReply = reply;
    let actionForClient = null;
    if (actionResult && actionResult.action !== 'confirm_booking' || (actionResult && actionResult.action === 'confirm_booking')) {
      // Ask the model to phrase the result naturally (works for both proposal & completion)
      try {
        const context = JSON.stringify(actionResult);
        const grounded = await chat({
          messages: buildReceptionistMessages({
            history,
            userMessage: message + '\n[The patient just said the above. A system action ran with this result: ' + context + ']',
            language,
            patientName: patientName || 'the patient',
            systemContext: context,
          }),
          userId: uid,
        });
        finalReply = grounded.reply || reply;
      } catch {
        finalReply = reply; // keep the first reply if the second call fails
      }
    }

    // Tell the client which pending action to remember (for the next confirmation turn)
    let pendingActionOut = null;
    if (actionResult?.action === 'confirm_booking') pendingActionOut = 'booking';
    if (actionResult?.action === 'confirm_cancel') pendingActionOut = 'cancellation';
    if (actionResult?.action === 'confirm_reschedule' || actionResult?.action === 'confirm_reschedule_pending') pendingActionOut = 'reschedule';

    res.json({
      reply: finalReply,
      intent,
      entities,
      missing: result.missing,
      needsClarification: result.needsClarification,
      action: actionResult,
      pendingAction: pendingActionOut,
    });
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
