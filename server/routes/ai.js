const express = require('express');
const { verifyAuth } = require('../firebaseAdmin');
const { aiRateLimit } = require('../middleware/rateLimit');
const { chat, buildReceptionistMessages, aiConfigured, AiError } = require('../services/aiService');
const { dispatch } = require('../services/actionDispatcher');
const pendingStore = require('../services/pendingActions');
const { getFirestore } = require('../firebaseAdmin');

const router = express.Router();
function suggestedYear(statedYear) {
  const now = new Date();
  // Malaysia = UTC+8
  const malaysiaYear = new Date(now.getTime() + 8 * 3600 * 1000).getUTCFullYear();
  const next = Number(statedYear) + 1;
  return next >= malaysiaYear ? next : malaysiaYear;
}


const ERROR_MESSAGES = {
  year_unclear: ['I want to make sure I heard the year correctly — could you tell me the full date, including the year?', 400],
  slot_taken: ['That time is no longer available. Here are the alternatives.', 409],
  past_date: ['That date has already passed. Please choose a future date.', 400],
  invalid_date: ["I couldn't understand that date. Could you say it again, for example 'December 12'?", 400],
  no_appointment: ["I couldn't find that appointment in your records.", 404],
  ambiguous_appointment: ['You have more than one appointment — which one do you mean?', 409],
  duplicate_appointment: ['You already have an appointment at that exact time.', 409],
  forbidden: ["That appointment doesn't belong to your account.", 403],
  not_confirmable: ['That appointment is no longer active.', 409],
};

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
 * Pending proposals live in SERVER-side state (pendingActions store) with expiry, nonce and
 * replay protection — the client echoes only the nonce, never the payload.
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
      if (snap.exists === true || (typeof snap.exists === 'function' ? snap.exists() : snap.exists)) {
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
    // Nonce echoed by the client for the confirmation turn; payload stays server-side
    const clientNonce = typeof req.body.pendingNonce === 'string' ? req.body.pendingNonce.slice(0, 64) : null;
    const pending = pendingStore.peekPending(uid);

    // First model turn: understand intent + entities
    const result = await chat({
      messages: buildReceptionistMessages({ history, userMessage: message, language, patientName: patientName || 'the patient' }),
      userId: uid,
    });

    let entities = result.entities;
    let reply = result.reply;

    // Anti-invention date guard: applies to NEW booking dates only. For reschedule/cancel/
    // check_appointments the date IDENTIFIES an existing appointment (whose original date may
    // legitimately be in the past), so the year must not be questioned there.
    const bookingish = ['book_appointment', 'check_availability', 'get_clinics', 'get_doctors', 'smalltalk', 'unclear'].includes(result.intent);
    if (entities.date && bookingish) {
      const parsed = require('../services/appointmentTools').parseDateToISO(entities.date);
      if (parsed?.yearInvented) {
        const errCard = { action: 'error', code: 'year_unclear', statedYear: parsed.statedYear };
        return res.json({
          reply: `I want to make sure I heard the year correctly — did you mean ${suggestedYear(parsed.statedYear)}? Please tell me the full date including the year.`,
          intent: result.intent, entities, missing: ['date'], needsClarification: true,
          action: errCard, pendingNonce: null,
        });
      }
      if (parsed?.iso) entities.date = parsed.iso;
    } else if (entities.date) {
      // Identify-mode: normalise format without questioning the year
      const parsed = require('../services/appointmentTools').parseDateToISO(entities.date);
      if (parsed?.iso) entities.date = parsed.iso;
    }
    if (entities.time === 'morning' && !entities.timePreference) entities.timePreference = 'morning';

    // Confirmation detection: pending proposal exists and patient agrees
    let confirm = entities.confirm === true;
    if (!confirm && pending && /^(yes|yeah|haa|yep|ok(ay)?|sure|confirm|go ahead|please do|yes please|that's right|ஆமாம்|ஆமா|हाँ|是|好|对|ya|ha|betul)\b/i.test(message)) {
      confirm = true;
    }

    let intent = result.intent;
    console.log('[CareLingo AI] intent:', intent, '| entities:', JSON.stringify(entities), '| pending:', pending?.type || null, '| confirm:', confirm);

    // Resolve which action to run
    let actionResult = null;
    let pendingOut = null;

    const isConfirmationTurn = confirm && pending;
    const confirmedType = isConfirmationTurn ? pending.type : null;

    if (isConfirmationTurn) {
      // Validate + CONSUME the pending proposal (nonce + expiry + replay protection)
      const consumed = pendingStore.consumePending(uid, clientNonce);
      if (!consumed.ok) {
        // Proposal expired, lost (e.g. server restart) or nonce mismatch — do NOT execute.
        // Nonce mismatch with a live proposal: keep it, ask the patient to re-confirm (no
        // re-proposal — that would overwrite the original and invalidate its nonce).
        // Expired/lost: run a FRESH availability check on the stated date and re-propose.
        const tools = require('../services/appointmentTools');
        if (consumed.code === 'nonce_mismatch' && pendingStore.peekPending(uid)) {
          const still = pendingStore.peekPending(uid);
          return res.json({
            reply: 'Something went out of sync with that request. Could you say "yes" again to confirm?',
            intent, entities, missing: [], needsClarification: true,
            action: {
              action: 'confirm_' + (still.type === 'booking' ? 'booking' : still.type === 'cancellation' ? 'cancel' : 'reschedule'),
              ...(still.type === 'booking'
                ? { booking: { clinic: 'CareLingo Demo Clinic (KL)', date: still.payload.date, time: still.payload.time, available: true, alternatives: [], doctors: [] } }
                : { appointment: still.payload }),
            },
            pendingAction: still.type,
            pendingNonce: still.nonce,
            pendingExpiresAt: still.expiresAt,
          });
        }
        if (entities.date) {
          const availability = await tools.checkAppointmentAvailability({ date: entities.date, time: entities.time });
          if (availability.error === 'invalid_date' || availability.error === 'past_date' || availability.error === 'year_unclear') {
            return res.json({
              reply: availability.error === 'past_date'
                ? 'That date has already passed — please choose a future date.'
                : "I couldn't understand that date. Could you say it again?",
              intent, entities, missing: ['date'], needsClarification: true,
              action: { action: 'error', code: availability.error }, pendingNonce: null,
            });
          }
          const issued = pendingStore.createPending(uid, {
            type: 'booking',
            payload: { date: availability.date, time: availability.requestedTime, doctorId: availability.doctors?.[0]?.id || null },
          });
          return res.json({
            reply: 'Let me check that again for you.',
            intent, entities, missing: [], needsClarification: true,
            action: {
              action: 'confirm_booking',
              booking: {
                clinic: 'CareLingo Demo Clinic (KL)',
                date: availability.date,
                time: availability.requestedTime,
                available: availability.available === true,
                alternatives: availability.slotTimes || [],
                doctors: availability.doctors || [],
              },
              pendingNonce: issued.nonce,
              expiresAt: issued.expiresAt,
            },
            pendingAction: 'booking',
            pendingNonce: issued.nonce,
            pendingExpiresAt: issued.expiresAt,
          });
        }
        const msgs = {
          expired: 'That proposal has expired — could you tell me again what you would like to do?',
          nonce_mismatch: 'Something went out of sync with that request. Could you repeat what you would like to do?',
          none: 'There is nothing pending to confirm.',
        };
        return res.json({
          reply: msgs[consumed.code] || 'That request is no longer valid.',
          intent, entities, missing: [], needsClarification: true,
          action: { action: 'error', code: 'proposal_' + consumed.code },
          pendingNonce: null,
        });
      }
      // Execute the consumed, server-trusted payload — the model cannot alter it
      if (consumed.type === 'booking') {
        const b = consumed.payload;
        const result2 = await require('../services/appointmentTools').bookAppointment({ uid, patientName, date: b.date, time: b.time, doctorId: b.doctorId || null });
        actionResult = result2.ok
          ? { action: 'booking_confirmed', appointment: { reference: result2.appointment.reference, clinic: 'CareLingo Demo Clinic (KL)', doctor: result2.appointment.doctorName, department: result2.appointment.department, date: result2.appointment.date, time: result2.appointment.time } }
          : { action: 'error', code: result2.error, alternatives: result2.alternatives || [] };
      } else if (consumed.type === 'cancellation') {
        const t2 = require('../services/appointmentTools');
        const target = await t2.getAppointmentById(uid, consumed.payload.appointmentId);
        if (!target || target.status !== 'confirmed') {
          actionResult = { action: 'error', code: target ? 'not_confirmable' : 'no_appointment' };
        } else {
          const r = await t2.cancelAppointment({ uid, appointmentId: consumed.payload.appointmentId });
          actionResult = r.ok
            ? { action: 'cancel_done', appointment: { reference: target.reference, date: target.date, time: target.time } }
            : { action: 'error', code: r.error };
        }
      } else if (consumed.type === 'reschedule') {
        const t2 = require('../services/appointmentTools');
        const target = await t2.getAppointmentById(uid, consumed.payload.appointmentId);
        if (!target || target.status !== 'confirmed') {
          actionResult = { action: 'error', code: target ? 'not_confirmable' : 'no_appointment' };
        } else {
          const r = await t2.rescheduleAppointment({ uid, appointmentId: consumed.payload.appointmentId, date: consumed.payload.newDate, time: consumed.payload.newTime });
          actionResult = r.ok
            ? { action: 'reschedule_done', appointment: { reference: r.appointment.reference, date: r.appointment.date, time: r.appointment.time, doctor: r.appointment.doctorName, previousDate: r.appointment.previousDate } }
            : { action: 'error', code: r.error, alternatives: r.alternatives || [] };
        }
      }
    } else {
      // Normal (non-confirmation) turn: run the intent's tool; proposals create pending state.
      // If the model signalled confirm_action but no proposal is pending (expired/none), treat
      // the message as a NEW request so we never fake success for an action that wasn't proposed.
      const effectiveIntent = intent === 'confirm_action' ? 'book_appointment' : intent;
      actionResult = await dispatch({ uid, patientName, intent: effectiveIntent, entities, confirm: false });

      // Stage proposals into the pending store (nonce issued here)
      console.log("[CareLingo AI] staging:", actionResult && actionResult.action);
      if (actionResult?.action === 'confirm_booking') {
        const b = actionResult.booking;
        const issued = pendingStore.createPending(uid, {
          type: 'booking',
          payload: { date: b.date, time: b.time, doctorId: b.doctors?.[0]?.id || null },
        });
        pendingOut = { nonce: issued.nonce, expiresAt: issued.expiresAt };
        actionResult.pendingNonce = issued.nonce;
        actionResult.expiresAt = issued.expiresAt;
      } else if (actionResult?.action === 'confirm_cancel') {
        const issued = pendingStore.createPending(uid, {
          type: 'cancellation',
          payload: { appointmentId: actionResult.appointment.id },
        });
        pendingOut = { nonce: issued.nonce, expiresAt: issued.expiresAt };
        actionResult.pendingNonce = issued.nonce;
        actionResult.expiresAt = issued.expiresAt;
      } else if (actionResult?.action === 'confirm_reschedule') {
        const issued = pendingStore.createPending(uid, {
          type: 'reschedule',
          payload: { appointmentId: actionResult.appointment.id, newDate: actionResult.newDate, newTime: actionResult.newTime },
        });
        pendingOut = { nonce: issued.nonce, expiresAt: issued.expiresAt };
        actionResult.pendingNonce = issued.nonce;
        actionResult.expiresAt = issued.expiresAt;
      } else if (actionResult?.action === 'error' && actionResult.code === 'year_unclear') {
        // Availability check flagged an invented year — ask, don't guess
        return res.json({
          reply: `I want to make sure I heard the year correctly — did you mean ${suggestedYear(actionResult.statedYear)}? Please tell me the full date including the year.`,
          intent: result.intent, entities, missing: ['date'], needsClarification: true,
          action: actionResult, pendingNonce: null,
        });
      }
    }

    // Final reply: for actions involving critical appointment facts, use DETERMINISTIC
    // language-specific templates built from backend-validated data. The LLM's second turn
    // previously re-invented dates/times/doctors — that path is removed entirely for these
    // actions so the spoken and displayed facts always match the proposal and Firestore.
    // The LLM's first-turn reply is still used for conversational intents (smalltalk etc.).
    let finalReply = reply;
    const factActions = new Set([
      'confirm_booking', 'booking_confirmed', 'cancel_done', 'reschedule_done',
      'slot_taken', 'queue_status', 'checked_in', 'scanned_read', 'scanned_list',
      'confirm_cancel', 'confirm_reschedule', 'confirm_reschedule_pending',
    ]);
    let usedTemplate = false;
    if (actionResult && factActions.has(actionResult.action)) {
      const st = require('../services/speechText');
      const a = actionResult;
      switch (a.action) {
        case 'confirm_booking': {
          if (a.booking.available) {
            finalReply = st.proposalSummary({ doctor: a.booking.doctors?.[0]?.name, date: a.booking.date, time: a.booking.time, clinic: a.booking.clinic }, language);
            if (a.booking.timeNotOffered && a.booking.alternatives?.length) {
              finalReply = st.slotTakenSummary({ date: a.booking.date, alternatives: a.booking.alternatives }, language);
            }
          } else {
            finalReply = st.slotTakenSummary({ date: a.booking.date, alternatives: a.booking.alternatives }, language);
          }
          usedTemplate = true;
          break;
        }
        case 'booking_confirmed':
          finalReply = st.bookingConfirmedSummary(a.appointment, language);
          usedTemplate = true;
          break;
        case 'cancel_done':
          finalReply = st.cancelDoneSummary(a.appointment, language);
          usedTemplate = true;
          break;
        case 'reschedule_done':
          finalReply = st.rescheduleDoneSummary(a.appointment, language);
          usedTemplate = true;
          break;
        case 'slot_taken':
          finalReply = st.slotTakenSummary({ date: a.date || entities.date, alternatives: a.alternatives }, language);
          usedTemplate = true;
          break;
        case 'queue_status':
          finalReply = st.queueSummary(a.queue, language);
          usedTemplate = true;
          break;
        case 'checked_in':
          finalReply = st.queueSummary({ queueOpen: true, myNumber: a.queue.number, currentServing: null, patientsAhead: a.queue.patientsAhead }, language);
          usedTemplate = true;
          break;
        default:
          break;
      }
      if (usedTemplate && a.action !== 'confirm_booking' && a.action !== 'error') {
        // Append the conversational first-turn reply when it adds warmth and doesn't
        // conflict with facts (e.g. "Certainly!" from the model).
        if (reply && reply.length < 160 && !/\d{1,2}[:.]?\d{0,2}\s*(AM|PM|மணி|点)/i.test(reply)) {
          finalReply = reply.replace(/[.。]+$/, '') + '. ' + finalReply;
        }
      }
    }

    res.json({
      reply: finalReply,
      intent,
      entities,
      missing: result.missing,
      needsClarification: result.needsClarification,
      action: actionResult,
      pendingAction: pendingOut?.type || null,
      pendingNonce: pendingOut?.nonce || null,
      pendingExpiresAt: pendingOut?.expiresAt || null,
      replyLanguage: language,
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
