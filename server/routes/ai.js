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

  /** Availability-question detection — the patient asks about days, not a stale date. */
function asksAvailabilityQuestion(message) {
  const bd = String.fromCharCode(92) + 'b';
  return new RegExp(bd + 'b(what day|which day|when can|who is free|any day|any other day|which doctor|available appointment)').test(message || '')
    && !new RegExp(bd + 'b(book|reserve|tempah)').test(message || '');
}

const uid = req.user.uid;
  // Firestore free-tier per-minute quotas intermittently fail reads/writes under load.
  // A short backoff retry rides out the second-level recovery window transparently.
  const isQuotaErr = (e) => /RESOURCE_EXHAUSTED|Quota exceeded|quota/i.test(String(e?.message || ''));
  const withRetry = async (fn, attempts = 3) => {
    let lastErr;
    for (let i = 0; i < attempts; i++) {
      try { return await fn(); } catch (e) {
        lastErr = e;
        if (!isQuotaErr(e)) throw e;
        await new Promise((r) => setTimeout(r, 1200 * (i + 1)));
      }
    }
    throw lastErr;
  };
  try {
    let language = req.body.language;
    let patientName = null;
    try {
      const snap = await withRetry(() => getFirestore().doc(`users/${uid}`).get());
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
    const pending = await withRetry(() => pendingStore.peekPending(uid));
    const taskCtx = await withRetry(() => require('../services/taskContext').get(uid));

    // First model turn: understand intent + entities
    const result = await chat({
      messages: buildReceptionistMessages({ history, userMessage: message, language, patientName: patientName || 'the patient' }),
      userId: uid,
    });

    let entities = result.entities;
    let reply = result.reply;
    let intent = result.intent;

    /** Booking-verb match helper used by the deterministic entity fallback. */
function bookingVerbMatch(message) {
  return /\bbook\b.*appointment|\bnew appointment\b|book|tempah|முன்பதிவு|预约|செய்யவும்|appointment/i.test(message || '');
}

/** Chinese year words ("二〇二六") → "2026". Returns null when not parseable. */
function convertCjkYear(raw) {
  const digits = { '〇': '0', '零': '0', '一': '1', '二': '2', '三': '3', '四': '4', '五': '5', '六': '6', '七': '7', '八': '8', '九': '9' };
  const s = String(raw);
  const m = s.match(/[〇零一二三四五六七八九]{4}/);
  if (!m) return /^\d{4}$/.test(s) ? s : null;
  return m[0].split('').map((c) => digits[c] || '').join('');
}

/** Normalise multilingual month/date words to an English form parseDateToISO accepts. */
function normaliseMultilingualDate(raw) {
  const MONTH_MAP = {
    januari: 'january', februari: 'february', mac: 'march', mei: 'may', ogos: 'august',
    disember: 'december', dis: 'december',
    'ஜனவரி': 'january', 'பிப்ரவரி': 'february', 'மார்ச்': 'march', 'ஏப்ரல்': 'april',
    'மே': 'may', 'ஜூன்': 'june', 'ஜூலை': 'july', 'ஆகஸ்ட்': 'august',
    'செப்டம்பர்': 'september', 'அக்டோபர்': 'october', 'நவம்பர்': 'november', 'டிசம்பர்': 'december',
  };
  let s = String(raw);
  // Tamil month + day + year ("டிசம்பர் 28 2026") → "december 28 2026"
  s = s.replace(/(ஜனவரி|பிப்ரவரி|மார்ச்|ஏப்ரல்|மே|ஜூன்|ஜூலை|ஆகஸ்ட்|செப்டம்பர்|அக்டோபர்|நவம்பர்|டிசம்பர்)/, (m) => MONTH_MAP[m]);
  s = s.replace(/\b(januari|februari|mac|mei|ogos|disember)\b/gi, (m) => MONTH_MAP[m.toLowerCase()]);
  // Mandarin "2026年12月28日" → "2026-12-28"
  const zh = s.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*[日號]/);
  if (zh) return `${zh[1]}-${zh[2].padStart(2, '0')}-${zh[3].padStart(2, '0')}`;
  return s;
}

    // Explicit booking verbs override a stale reschedule task — "book a new appointment"
    // after a reschedule conversation means a NEW booking, never a modification. But
    // "move/change" verbs keep the reschedule workflow even if the LLM says book.
    const booksFresh = /\bbook\b/i.test(message) && !/\b(move|change|reschedul|swap|transfer|மாத்த)\b/i.test(message);
    if (intent !== 'cancel_appointment' && intent !== 'confirm_action' && booksFresh
        && /\bbook\b.*appointment|\bnew appointment\b/i.test(message)) {
      intent = 'book_appointment';
      result.intent = 'book_appointment';
    }
    // Multilingual booking verbs: the LLM often classifies Malay/Tamil/Mandarin booking
    // utterances as smalltalk/unclear. A clear booking verb + date in the message is a
    // booking — promote it (entities get filled by the fallback below; a pending
    // proposal with newly stated details is re-proposed, never auto-confirmed).
    const MULTILINGUAL_BOOKING = /(tempah|buat temu janji|முன்பதிவு|预约|預約)/i;

    // Family-reply questions: "did my brother reply?", "read his message" — promote
    // so the deterministic family_replies retrieval runs even if the LLM misclassifies.
    const FAMILY_REPLY_ASK = /(did .*reply|any reply|read (his|her|their) message|read my family|family reply)/i;
    if (['smalltalk', 'unclear', 'family_list'].includes(intent) && FAMILY_REPLY_ASK.test(message)) {
      intent = 'read_family_replies';
      result.intent = intent;
    }
    if (['smalltalk', 'unclear'].includes(intent)
        && MULTILINGUAL_BOOKING.test(message)
        && !/\b(move|change|reschedul|swap|transfer|batalkan|tunda)\b/i.test(message)) {
      intent = 'book_appointment';
      result.intent = 'book_appointment';
    }

    // ---- Deterministic entity fallback for booking intents ----
    // The LLM sometimes classifies a clearly-booked utterance as smalltalk/unclear and
    // drops the date/time entities entirely. parseDateToISO/parseTimeToHHmm parse the
    // RAW message reliably — fill missing entities from it rather than dropping the
    // request (fixes "book … on December 24 2026 at 6 AM" being answered as chat).
    // Runs even with a pending proposal: the pending+stated-time re-propose path below
    // consumes the filled entities and stages a fresh, correctly slotted proposal.
    if (intent === 'book_appointment' || bookingVerbMatch(message)) {
      const tools2 = require('../services/appointmentTools');
      // The LLM sometimes invents a date that doesn't match the raw message (e.g. the
      // patient said "december 1" but the model sent "2028-12-28"). The raw message wins.
      const rawMonthDay = message.match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}|\d{1,2}\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|disember)/i);
      if (entities.date && rawMonthDay) {
        const parsedRaw = tools2.parseDateToISO(normaliseMultilingualDate(rawMonthDay[0]));
        if (parsedRaw?.iso && entities.date !== parsedRaw.iso) {
          entities.date = parsedRaw.iso;
        }
      }
      if (!entities.date) {
        // Multi-language month words too (Malay "Disember", Tamil "டிசம்பர்", Mandarin numbers)
        const mDate = message.match(
          /\b(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|jun(e)?|jul(y)?|aug(ust)?|sep(tember)?|oct(ober)?|nov(ember)?|dec(ember)?|januari|februari|mac|mei|ogos|disember)\s+\d{1,2}(st|nd|rd|th)?(\s+\d{4})?|\b\d{1,2}(st|nd|rd|th)?\s+(of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|disember|januari)[a-z]*|\b\d{4}-\d{2}-\d{2}\b|\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*[日號]|(ஜனவரி|பிப்ரவரி|மார்ச்|ஏப்ரல்|மே|ஜூன்|ஜூலை|ஆகஸ்ட்|செப்டம்பர்|அக்டோபர்|நவம்பர்|டிசம்பர்)\s*\d{1,2}\s*\d{4}/i);
        if (mDate) {
          const parsed = tools2.parseDateToISO(normaliseMultilingualDate(mDate[0]));
          if (parsed?.iso) entities.date = parsed.iso;
        }
      }
      if (!entities.time) {
        const mTime = message.match(/\b(\d{1,2})(:\d{2})?\s*(am|pm|a\.m\.|p\.m\.|o'?clock)\b|\b(\d{1,2}):(\d{2})\b|\d{1,2}\s*மணி|\d{1,2}\s*点/i);
        if (mTime) entities.time = mTime[0].trim();
      }
    }

    // ---- Confirmation detection (before context/correction handling) ----
    let confirm = entities.confirm === true;
    if (!confirm && pending && /^(yes|yeah|haa|yep|ok(ay)?|sure|confirm|go ahead|please do|yes please|that's right|ஆமாம்|ஆமா|हाँ|是|好|对|ya|ha|betul)\b/i.test(message)) {
      confirm = true;
    }
    // NOTE: a bare time/date ("10 AM", "Friday morning") is a PREFERENCE, not consent —
    // it never auto-confirms, no matter what the model set. Only an affirmative word
    // (or an exact affirmative phrase) may confirm a proposal that modifies Firestore.
    const AFFIRMATIVE = /^(yes|yeah|haa|yep|ok(ay)?|okay|sure|confirm|go ahead|please do|yes please|that's right|correct|sound(s)? good|do it|ஆமாம்|ஆமா|சரி|हाँ|हां|是|好|对|嗯|ya|ha|betul|boleh|ok boleh)\b/i;
    if (confirm && !AFFIRMATIVE.test(message.trim())) {
      confirm = false;
      entities.confirm = false;
    }

    // ---- Task cancellation: "forget it / don't book it / never mind" ----
    // Clears the pending workflow and task context WITHOUT touching any appointment.
    const cancelTask = /\b(forget it|forget the booking|don't book|do not book|never mind)\b/i.test(message);
    if (cancelTask && pending && !confirm) {
      await pendingStore.consumePending(uid, clientNonce || pending.nonce);
      await (async()=>{ try{ await require('../services/taskContext').clear(uid);}catch{} })().catch(() => {});
      return res.json({
        reply: 'No problem — I have cancelled that pending request. Nothing was booked or changed. What would you like to do instead?',
        intent: 'smalltalk', entities, missing: [], needsClarification: false,
        action: null, pendingNonce: null,
      });
    }

    // ---- Corrections: patient changes a pending proposal's details ----
    // "actually make it Friday afternoon" / "wait, not Friday" invalidates the pending
    // nonce — a fresh proposal is verified and staged instead. Runs BEFORE task-context
    // so the corrected details route into the right workflow with the new slot.
    const correctionWords = /(actually|wait|instead|not that|change it|make it|no,? (not|make))/i;
    const isCorrection = pending && correctionWords.test(message) && !confirm;
    if (isCorrection && ['confirm_action', 'reschedule_appointment', 'book_appointment', 'cancel_appointment'].includes(result.intent)) {
      intent = pending.type === 'reschedule' ? 'reschedule_appointment'
        : pending.type === 'booking' ? 'book_appointment' : 'cancel_appointment';
      result.intent = intent;
      entities.appointmentId = pending.payload?.appointmentId || entities.appointmentId;
      await pendingStore.consumePending(uid, clientNonce || pending.nonce); // invalidate stale proposal
    }

      // Resolve which action to run
    let actionResult = null;
    let pendingOut = null;
    let statusReply = null; // set when the turn was a booking-STATUS question
    let skipDispatch = false; // set when a turn only re-proposes a slot

    // ---- Task context: fill gaps from the previous turn without re-asking ----
    // If the patient is mid-task (e.g. asked "move it to Friday", we asked
    // "morning or afternoon?") the follow-up often carries ONLY the missing piece.
    // When a booking proposal is pending and the patient states an exact time, re-propose
    // with that slot (a time is a PREFERENCE — it re-proposes, it never confirms).
    if (pending?.type === 'booking' && !confirm) {
      const p = await pendingStore.peekPendingFull(uid);
      const statedTime = entities?.time ? require('../services/appointmentTools').parseTimeToHHmm(entities.time) : null;
      // Bare-year correction: patient replies with just a year to an existing proposal —
      // replace the proposed year, keep the month/day/time, and re-propose.
      const yearOnly = message.trim().match(/^(20\d{2})\b/);
      if (yearOnly && p?.payload?.date) {
        const rebuiltDate = p.payload.date.replace(/^\d{4}/, yearOnly[1]);
        const toolsY = require('../services/appointmentTools');
        const availability = await toolsY.checkAppointmentAvailability({ date: rebuiltDate, time: p.payload.time });
        if (availability.error === 'invalid_date' || availability.error === 'past_date') {
          actionResult = { action: 'error', code: availability.error };
        } else {
          const issued = await pendingStore.createPending(uid, {
            type: 'booking',
            payload: { date: availability.date, time: availability.requestedTime, doctorId: availability.doctors?.[0]?.id || null },
          });
          pendingOut = { nonce: issued.nonce, expiresAt: issued.expiresAt };
          actionResult = {
            action: 'confirm_booking',
            booking: {
              clinic: 'CareLingo Demo Clinic (KL)', date: availability.date, time: availability.requestedTime,
              available: availability.available === true, alternatives: availability.slotTimes || [],
              doctors: availability.doctors || [], timeNotOffered: Boolean(availability.timeNotOffered),
            },
            pendingNonce: issued.nonce, expiresAt: issued.expiresAt,
          };
          skipDispatch = true;
        }
      } else if (p?.payload?.date && statedTime) {
        // Fresh proposal bound to the stated exact slot — patient must still confirm it.
        const availability = await require('../services/appointmentTools').checkAppointmentAvailability({ date: p.payload.date, time: statedTime });
        if (availability.error === 'invalid_date' || availability.error === 'past_date') {
          actionResult = { action: 'error', code: availability.error };
        } else {
          const issued = await pendingStore.createPending(uid, {
            type: 'booking',
            payload: { date: availability.date, time: availability.requestedTime, doctorId: availability.doctors?.[0]?.id || null },
          });
          pendingOut = { nonce: issued.nonce, expiresAt: issued.expiresAt };
          actionResult = {
            action: 'confirm_booking',
            booking: {
              clinic: 'CareLingo Demo Clinic (KL)', date: availability.date, time: availability.requestedTime,
              available: availability.available === true, alternatives: availability.slotTimes || [],
              doctors: availability.doctors || [], timeNotOffered: Boolean(availability.timeNotOffered),
            },
            pendingNonce: issued.nonce, expiresAt: issued.expiresAt,
          };
          // Skip the normal dispatch — this turn only re-proposes the exact slot
          skipDispatch = true;
        }
      }
    }
    if (taskCtx?.task && !['smalltalk', 'unclear', 'change_language', 'repeat'].includes(intent)) {
      // A fresh booking never inherits dates from a reschedule task — that produced
      // "did you mean 2026?" for brand-new booking requests.
      const inheritsDates = !(intent === 'book_appointment' && taskCtx.task === 'reschedule');
      // While a year-clarification is pending, the stored requestedDate is the INVALID
      // date the patient was asked about — never re-inject it here; the clarification
      // resolution block below interprets the answer and writes a corrected date.
      const asksAvail = asksAvailabilityQuestion(message);
      const clarifying = Boolean(taskCtx.yearClarification) || asksAvail;
      if (asksAvail) { entities.date = null; entities.time = null; entities.timePreference = null; }
      const freshDateInMessage = /\bb(tomorrow|today|tonight|yesterday|monday|tuesday|wednesday|thursday|friday|saturday|sunday|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|januari|februari|mac|mei|ogos|disember| esok|hari ini|minggu|month|week)\bb/i.test(message);
      if (inheritsDates && !clarifying && !freshDateInMessage && !entities.date && taskCtx.requestedDate) entities.date = taskCtx.requestedDate;
      if (inheritsDates && !clarifying && !entities.time && !entities.timePreference && taskCtx.requestedTime) entities.time = taskCtx.requestedTime;
      if (taskCtx.task === 'reschedule') {
        // continuing a reschedule — the target appointment is already known
        if (taskCtx.appointmentId && !entities.appointmentId) entities.appointmentId = taskCtx.appointmentId;
        // follow-up supplying a replacement slot for the current task. The LLM often
        // classifies "move it to Friday 11" as check_availability/unclear — route it back
        // to the reschedule workflow. "Book a NEW appointment" starts a fresh booking.
        const booksNew = /\bbook\b/i.test(message) && !/\b(move|change|reschedul|swap|transfer)\b/i.test(message);
        const moveWords = /\b(move|change|reschedul|swap|transfer|how about|what about|make it)\b/i.test(message);
        if (!booksNew && moveWords && intent === 'unclear') {
          // Short follow-up the LLM couldn't classify — extract the replacement slot from
          // the raw message (parseDateToISO/parseTimeToHHmm handle natural text)
          intent = 'reschedule_appointment';
          result.intent = 'reschedule_appointment';
          if (!entities.date) entities.date = message;
          if (!entities.time) entities.time = message;
        } else if (!booksNew && (entities.date || entities.time || entities.timePreference)
            && ['check_availability', 'confirm_action', 'unclear', 'smalltalk'].includes(intent)) {
          intent = 'reschedule_appointment';
          result.intent = 'reschedule_appointment';
        }
      }
    }

    // ---- Deterministic calendar resolution (Asia/Kuala_Lumpur) ----
    // The LLM must never compute dates itself — it resolved "Friday" to Saturday 5 Dec
    // and invented past years. Relative expressions are resolved HERE from the raw
    // message, deterministically, with weekday verification.
    const dr = require('../services/dateResolver');
    const drResolved = dr.resolveDateExpression(message);
    if (drResolved?.iso && !entities.date) entities.date = drResolved.iso;
    if (drResolved?.iso && entities.date) {
      // The model's own date loses to the deterministic resolver when they disagree
      // (it once mapped "Friday" to Saturday). Prefer the calendar truth.
      const modelIso = require('../services/appointmentTools').parseDateToISO(entities.date)?.iso;
      if (!modelIso || modelIso !== drResolved.iso) entities.date = drResolved.iso;
    }
    // Morning/afternoon/evening from the raw message (multi-language, incl. "pagi")
    if (!entities.timePreference) {
      if (/\b(morning|pagi|காலை|早上|上午)\b/i.test(message)) entities.timePreference = 'morning';
      else if (/\b(afternoon|tengah hari|மதியம்|下午)\b/i.test(message)) entities.timePreference = 'afternoon';
      else if (/\b(evening|petang|மாலை|晚上)\b/i.test(message)) entities.timePreference = 'afternoon';
    }
    // If the message states only a PERIOD (no clock digits / o'clock), the model's
    // "2 PM" is its own guess — clear it so the orchestrator presents real options.
    const statesPeriodOnly = entities.timePreference && !/\b\d{1,2}(:\d{2})?\s*(am|pm)?\b|\b\d{1,2}\s*(o'?clock|மணி|点|点鐘)\b/i.test(message);
    if (statesPeriodOnly) {
      entities.time = null;
    }

    // ---- Pending year-clarification resolution ----
    // The previous turn asked "did you mean <year>?" about a specific date. Interpret the
    // patient's short answer against that question: affirmation accepts the proposed year,
    // a bare year number replaces it, "no" re-asks. The rebuilt date is validated here —
    // past dates are explained clearly, and the clarification state is cleared so the
    // question can never repeat. The stale invalid date in requestedDate is overwritten.
    const AFFIRMATIVE_RE = /^(yes|yeah|haa|yep|ok(ay)?|sure|correct|that's right|confirm|ya|ha|betul|是|好|对|ஆமாம்|ஆமா|சரி)\b/i;
    const YEAR_ONLY_RE = /^(20\d{2}|\u4e8c\u3007[\u4e00-\u9fa5]{1,4}|\d{4})\b/;
    // Only treat the message as an answer if the question was asked recently —
    // an old yearClarification (e.g. left over from an earlier task) must never
    // hijack "Yes please confirm" for a booking proposal.
    const ycRecent = taskCtx?.yearClarification?.askedAt
      && (Date.now() - new Date(taskCtx.yearClarification.askedAt).getTime()) < 120000;
    if (taskCtx?.yearClarification && ycRecent) {
      console.log('[CareLingo AI] year-clarification state present:', JSON.stringify(taskCtx.yearClarification), '| message:', message.slice(0, 40));
      const yc = taskCtx.yearClarification;
      const AFF = AFFIRMATIVE_RE.test(message.trim());
      const yearMatch = message.trim().match(YEAR_ONLY_RE);
      const saysNo = /^(no|nope|nah|bukan|tidak|不|不是)/i.test(message.trim());
      // Only interpret when the message is actually an answer to the year question
      // (affirmation / bare year / explicit no). Any other message — critically
      // "Yes please confirm" for an existing booking proposal — leaves the state and
      // any pending proposal untouched so the normal confirmation flow runs.
      if (!AFF && !yearMatch && !saysNo) {
        console.log('[CareLingo AI] not a year answer — skipping clarification resolution');
      } else {
        // A pending proposal from before the clarification is stale — its date was the
        // one being questioned. Invalidate it so the rebuilt proposal gets a fresh nonce.
        if (pending) await pendingStore.consumePending(uid, clientNonce || pending.nonce);
        pending = null; // stale proposal gone — never confirm against it
        let rebuiltYear = null;
        if (AFF) rebuiltYear = yc.proposedYear;
        else if (yearMatch) rebuiltYear = /^\d{4}$/.test(yearMatch[1]) ? yearMatch[1] : convertCjkYear(yearMatch[1]);
        else if (saysNo) {
          // "No" without a replacement year — re-ask ONCE, differently
          await require('../services/taskContext').update(uid, {
            yearClarification: { ...yc, reAsked: true },
            task: 'booking', requestedDate: yc.originalRaw, requestedTime: yc.time || null,
          }).catch(() => {});
          return res.json({
            reply: 'OK — what year would you like? For example, 2026 or 2027.',
            intent, entities, missing: ['date'], needsClarification: true,
            action: null, pendingNonce: null,
          });
        }
        if (rebuiltYear) {
          // Rebuild the date: swap the wrong/missing year, keep month/day/time
          const rebuiltRaw = /\b(19|20)\d{2}\b/.test(yc.originalRaw)
            ? yc.originalRaw.replace(/\b(19|20)\d{2}\b/, rebuiltYear)
            : yc.originalRaw + ' ' + rebuiltYear;
          const toolsY = require('../services/appointmentTools');
          const rebuilt = toolsY.parseDateToISO(normaliseMultilingualDate(rebuiltRaw));
          const newTime = entities?.time || yc.time || null;
          // Clear the clarification state — the question is answered, never repeated.
          await require('../services/taskContext').update(uid, {
            task: 'booking',
            yearClarification: null,
            requestedDate: rebuilt?.iso || null,
            requestedTime: newTime,
            appointmentId: null,
          }).catch(() => {});
          if (!rebuilt?.iso) {
            return res.json({
              reply: "I couldn't build that date — could you give me the full date, for example \"December 24 2026\"?",
              intent, entities, missing: ['date'], needsClarification: true,
              action: null, pendingNonce: null,
            });
          }
          if (rebuilt.iso < new Date().toISOString().slice(0, 10)) {
            return res.json({
              reply: `${require('../services/speechText').spokenDate(rebuilt.iso, language)} has already passed. Please choose a future date and I'll set it up.`,
              intent, entities, missing: ['date'], needsClarification: true,
              action: null, pendingNonce: null,
            });
          }
          // Rebuilt date is valid and future — continue into the normal flow
          entities.date = rebuilt.iso;
          if (newTime && !entities.time) entities.time = newTime;
          entities.yearClarified = true;
        }
      }
    }
    // Anti-invention date guard: applies to NEW booking dates only. For reschedule/cancel/
    // check_appointments the date IDENTIFIES an existing appointment (whose original date may
    // legitimately be in the past), so the year must not be questioned there.
    // A pending year-clarification is resolved BEFORE this guard so the patient's answer
    // ("yes", "2026", "no, 2026") is interpreted against the PREVIOUS question — the stale
    // invalid date is never re-injected and the question is never repeated.
    const bookingish = ['book_appointment', 'check_availability', 'get_clinics', 'get_doctors', 'smalltalk', 'unclear'].includes(result.intent);

    if (entities.date && bookingish) {
      const parsed = require('../services/appointmentTools').parseDateToISO(entities.date);
      if (parsed?.yearInvented && !entities.yearClarified) {
        // Persist the booking task AND the clarification state (proposed year = stated
        // year + 1) so the next turn can interpret "yes" / a bare year as the answer.
        // Propose a year that actually puts the stated month/day in the future
        const toolsGuard = require('../services/appointmentTools');
        const mDay = entities.date.match(/-(\d{2})$/);
        const monthIdx = entities.date.match(/^(\d{4})-(\d{2})/) ? parseInt(entities.date.match(/^(\d{4})-(\d{2})/)[2], 10) - 1 : null;
        const proposedYear = mDay && monthIdx !== null
          ? toolsGuard.nextFutureYear(monthIdx, parseInt(mDay[1], 10))
          : Number(parsed.statedYear) + 1;
        await require('../services/taskContext').update(uid, {
          task: 'booking',
          yearClarification: {
            originalRaw: entities.date,
            statedYear: parsed.statedYear,
            proposedYear,
            time: entities.time || null,
            askedAt: new Date().toISOString(),
          },
          requestedDate: entities.date,
          requestedTime: entities.time || null,
          appointmentId: null,
        }).catch(() => {});
        return res.json({
          reply: `I want to make sure I heard the year correctly — did you mean ${proposedYear}? You can say yes, or tell me the year you want.`,
          intent: result.intent, entities, missing: ['date'], needsClarification: true,
          action: null, pendingNonce: null,
        });
      }
      if (parsed?.iso) entities.date = parsed.iso;
    } else if (entities.date) {
      // Identify-mode: normalise format without questioning the year
      const parsed = require('../services/appointmentTools').parseDateToISO(entities.date);
      if (parsed?.iso) entities.date = parsed.iso;
    }
    if (entities.time === 'morning' && !entities.timePreference) entities.timePreference = 'morning';
    // Weekday entity: "friday" / "next friday" resolved against the CURRENT Malaysian date
    if (entities.date && /^(next\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)$/i.test(entities.date)) {
      entities.weekday = entities.date.replace(/^next\s+/i, '');
      entities.date = null;
    }

    console.log('[CareLingo AI] intent:', intent, '| entities:', JSON.stringify(entities), '| pending:', pending?.type || null, '| confirm:', confirm);

    const isConfirmationTurn = confirm && pending;
    const confirmedType = isConfirmationTurn ? pending.type : null;

    if (isConfirmationTurn) {
      // Validate + CONSUME the pending proposal (nonce + expiry + replay protection)
      const consumed = await pendingStore.consumePending(uid, clientNonce);
      if (!consumed.ok) {
        // Proposal expired, lost (e.g. server restart) or nonce mismatch — do NOT execute.
        // Nonce mismatch with a live proposal: keep it, ask the patient to re-confirm (no
        // re-proposal — that would overwrite the original and invalidate its nonce).
        // Expired/lost: run a FRESH availability check on the stated date and re-propose.
        const tools = require('../services/appointmentTools');
        if (consumed.code === 'nonce_mismatch' && await pendingStore.peekPending(uid)) {
          const still = await pendingStore.peekPending(uid);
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
                ? "I'm sorry, that date has already passed. Would you like me to check available appointments for today or another date?"
                : "I couldn't understand that date. Could you say it again?",
              intent, entities, missing: ['date'], needsClarification: true,
              action: null, pendingNonce: null, // clarification, not an action failure
            });
          }
          const issued = await pendingStore.createPending(uid, {
            type: 'booking',
            payload: { date: availability.date, time: availability.requestedTime, doctorId: availability.doctors?.[0]?.id || null },
          });
          const st2 = require('../services/speechText');
          return res.json({
            reply: `Got it — ${st2.spokenDate(availability.date, language)} at ${st2.spokenTimeNatural(availability.requestedTime, language)}. Shall I confirm this booking?`,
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
      // Execute the consumed, server-trusted payload — the model cannot alter it.
      // A pending with a null time should never exist (preference-only proposals are not
      // staged), but guard anyway: re-propose with real availability instead of executing.
      if (consumed.type === 'booking') {
        const b = consumed.payload;
        if (!b?.date || !b?.time) {
          const availability = await require('../services/appointmentTools').checkAppointmentAvailability({ date: b?.date, time: b?.time || null });
          if (availability.error === 'invalid_date' || !b?.date) {
            actionResult = { action: 'error', code: 'invalid_date' };
          } else {
            const issued = await pendingStore.createPending(uid, {
              type: 'booking',
              payload: { date: availability.date, time: availability.requestedTime || '10:00', doctorId: availability.doctors?.[0]?.id || null },
            });
            pendingOut = { nonce: issued.nonce, expiresAt: issued.expiresAt };
            actionResult = {
              action: 'confirm_booking',
              booking: { clinic: 'CareLingo Demo Clinic (KL)', date: availability.date, time: availability.requestedTime || '10:00', available: availability.available === true, alternatives: availability.slotTimes || [], doctors: availability.doctors || [] },
              pendingNonce: issued.nonce,
              expiresAt: issued.expiresAt,
            };
          }
        } else {
          const result2 = await require('../services/appointmentTools').bookAppointment({ uid, patientName, date: b.date, time: b.time, doctorId: b.doctorId || null });
          actionResult = result2.ok
            ? { action: 'booking_confirmed', appointment: { reference: result2.appointment.reference, clinic: 'CareLingo Demo Clinic (KL)', doctor: result2.appointment.doctorName, department: result2.appointment.department, date: result2.appointment.date, time: result2.appointment.time } }
            : { action: 'error', code: result2.error, alternatives: result2.alternatives || [] };
        }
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
      // Booking-STATUS questions ("so you booked already?", "is it confirmed?") must NOT create
      // anything — retrieve the real records and answer from them.
    const asksStatus = /\b(have you booked|did you book|so you booked|already booked|is my appointment|my appointment|when is my|next appointment|who is my doctor|what time should i come|what is my appointment|my appointment.*confirm|booking.*confirmed|confirm(ed)?\s*\?*.*yet|berjaya|sudah book|确认了吗|已确认|உறுதி)\b/i.test(message)
        && !/\b(book|reserve)\b.*\b(for me|please|can you|saya nak|帮我)\b/i.test(message)
        && !/\b(move|change|reschedul|shift|push|swap|transfer)\b/i.test(message);
      if (asksStatus && intent !== 'cancel_appointment' && intent !== 'reschedule_appointment') {
        const mine = await require('../services/appointmentTools').getMyAppointments({ uid });
        actionResult = { action: 'my_appointments', ...mine };
        const upcoming = mine.upcoming || [];
        if (upcoming.length > 0) {
          const st = require('../services/speechText');
          const a = upcoming[0];
          statusReply = `Yes — your appointment is confirmed: ${st.appointmentSummary({ doctor: a.doctorName, date: a.date, time: a.time, clinic: 'CareLingo Demo Clinic (KL)' }, language)} (reference ${a.reference}).`;
        } else {
          statusReply = 'No appointment has been booked yet. Tell me the day and time you prefer and I\'ll set it up for you.';
        }
      } else if (!skipDispatch) {
        const effectiveIntent = intent === 'confirm_action' ? 'book_appointment' : intent;
        actionResult = await dispatch({ uid, patientName, intent: effectiveIntent, entities, confirm: false });
      }

      // Stage proposals into the pending store (nonce issued here)
      console.log("[CareLingo AI] staging:", actionResult && actionResult.action);
      if (actionResult?.action === 'confirm_booking') {
        const b = actionResult.booking;
        // A concrete proposal supersedes any outstanding year-clarification.
        await require('../services/taskContext').update(uid, { yearClarification: null }).catch(() => {});
        const issued = await pendingStore.createPending(uid, {
          type: 'booking',
          payload: { date: b.date, time: b.time, doctorId: b.doctors?.[0]?.id || null },
        });
        pendingOut = { nonce: issued.nonce, expiresAt: issued.expiresAt };
        actionResult.pendingNonce = issued.nonce;
        actionResult.expiresAt = issued.expiresAt;
      } else if (actionResult?.action === 'confirm_cancel') {
        const issued = await pendingStore.createPending(uid, {
          type: 'cancellation',
          payload: { appointmentId: actionResult.appointment.id },
        });
        pendingOut = { nonce: issued.nonce, expiresAt: issued.expiresAt };
        actionResult.pendingNonce = issued.nonce;
        actionResult.expiresAt = issued.expiresAt;
      } else if (actionResult?.action === 'confirm_reschedule') {
        // Unavailable replacement slot (taken or clinic closed): do NOT stage a pending —
        // nothing is executable until the patient picks a real alternative.
        if (actionResult.available === false) {
          const st = require('../services/speechText');
          let reply;
          if (actionResult.closed) {
            const alt = (actionResult.alternatives || [])[0];
            reply = `The clinic is closed on ${st.spokenDate(actionResult.newDate, language)}. `
              + (alt ? `The next open day is ${st.spokenDate(alt.date, language)}. Which day would you prefer?` : 'Please suggest another day.');
          } else {
            const alts = actionResult.alternatives || [];
            reply = `${st.spokenTime(actionResult.newTime, language)} on ${st.spokenDate(actionResult.newDate, language)} is already taken. `
              + (alts.length ? `I have ${alts.slice(0, 3).map((tm) => st.spokenTime(tm, language)).join(', ')} free that day — which would you like?` : 'Please try another time or day.');
          }
          return res.json({
            reply, intent, entities, missing: [], needsClarification: true,
            action: actionResult, pendingNonce: null, replyLanguage: language,
          });
        }
        const issued = await pendingStore.createPending(uid, {
          type: 'reschedule',
          payload: { appointmentId: actionResult.appointment.id, newDate: actionResult.newDate, newTime: actionResult.newTime },
        });
        pendingOut = { nonce: issued.nonce, expiresAt: issued.expiresAt };
        actionResult.pendingNonce = issued.nonce;
        actionResult.expiresAt = issued.expiresAt;
      } else if (actionResult?.action === 'my_appointments' && actionResult.rescheduleAsk) {
        // Orchestrator: appointment located, replacement slot not yet known.
        // Deterministic ask — never leave the patient with just "let me check".
        const a = actionResult.upcoming?.[0];
        if (actionResult.missingInfo === 'which_appointment' || actionResult.upcoming?.length > 1) {
          const st = require('../services/speechText');
          actionResult.replyOverride = null; // LLM turn-2 builds the list question from real data
        } else if (a) {
          const st = require('../services/speechText');
          const summary = st.appointmentSummary({ doctor: a.doctorName, date: a.date, time: a.time, clinic: 'CareLingo Demo Clinic (KL)' }, language);
          // Slot options were fetched (date + preference given, no exact time) — present
          // them; otherwise ask an open question.
          let askReply;
          if (actionResult.slotDate && actionResult.slotPeriod && Array.isArray(actionResult.slotOptions)) {
            askReply = actionResult.slotOptions.length > 0
              ? `I can move it to ${st.spokenDate(actionResult.slotDate, language)} ${actionResult.slotPeriod === 'morning' ? 'morning' : 'afternoon'}. These times are free: ${actionResult.slotOptions.slice(0, 4).map((t) => st.spokenTime(t, language)).join(', ')}. Which one would you like?`
              : `There are no ${actionResult.slotPeriod} slots free on ${st.spokenDate(actionResult.slotDate, language)}. Would another day work?`;
          } else {
            const what = (result.missing || []).includes('new_time') ? 'what time' : 'when';
            askReply = `I found your appointment — ${summary.replace(/\.$/, '')}. ${what.charAt(0).toUpperCase() + what.slice(1)} would you like to move it to?`;
          }
          // task context must persist even on this early-return path so the follow-up
          // ("move it to Friday 11") routes back into the reschedule workflow
          await require('../services/taskContext').update(uid, {
            task: 'reschedule',
            appointmentId: a.id,
            requestedDate: null,
            requestedTime: null,
          }).catch(() => {});
          return res.json({
            reply: askReply,
            intent, entities, missing: result.missing || ['new_date'], needsClarification: true,
            action: actionResult, pendingNonce: null, replyLanguage: language,
          });
        }
      } else if (actionResult?.action === 'error' && actionResult.code === 'year_unclear') {
        // Availability check flagged an invented year — ask, don't guess. Store the
        // clarification state so the patient's short answer is interpreted next turn,
        // and return a clarification (action:null), not an error card.
        // Propose a genuinely future year for the stated month/day
        const toolsDisp = require('../services/appointmentTools');
        const rawDisp = String(entities?.date || message);
        // Derive month/day from the parsed date (works for ISO entities and text dates)
        const parsedDisp = toolsDisp.parseDateToISO(rawDisp);
        let proposedYear = Number(actionResult.statedYear) + 1;
        if (parsedDisp?.iso) {
          const mi = parseInt(parsedDisp.iso.slice(5, 7), 10) - 1;
          const dayNum = parseInt(parsedDisp.iso.slice(8, 10), 10);
          proposedYear = toolsDisp.nextFutureYear(mi, dayNum);
        }
        await require('../services/taskContext').update(uid, {
          task: 'booking',
          yearClarification: {
            originalRaw: entities?.date || message,
            statedYear: actionResult.statedYear,
            proposedYear,
            time: entities?.time || null,
            askedAt: new Date().toISOString(),
          },
          requestedDate: entities?.date || null,
          requestedTime: entities?.time || null,
          appointmentId: null,
        }).catch(() => {});
        return res.json({
          reply: `I want to make sure I heard the year correctly — did you mean ${proposedYear}? You can say yes, or tell me the year you want.`,
          intent: result.intent, entities, missing: ['date'], needsClarification: true,
          action: null, pendingNonce: null,
        });
      }
    }

    // Final reply: for actions involving critical appointment facts, use DETERMINISTIC
    // language-specific templates built from backend-validated data. The LLM's second turn
    // previously re-invented dates/times/doctors — that path is removed entirely for these
    // actions so the spoken and displayed facts always match the proposal and Firestore.
    // The LLM's first-turn reply is still used for conversational intents (smalltalk etc.).
    let finalReply = statusReply || reply;
    const factActions = new Set([      'confirm_booking', 'booking_confirmed', 'cancel_done', 'reschedule_done',
      'slot_taken', 'queue_status', 'checked_in', 'scanned_read', 'scanned_list',
      'confirm_cancel', 'confirm_reschedule', 'confirm_reschedule_pending', 'error', 'availability_dates',
      'family_replies', 'family_message_sent', 'confirm_grant_permission', 'family_permission_granted', 'human_handover',
      'family_list', 'family_assistance_sent',
    ]);
    let usedTemplate = false;
    if (actionResult && factActions.has(actionResult.action)) {
      const st = require('../services/speechText');
      const a = actionResult;
      switch (a.action) {
        case 'confirm_booking': {
          if (a.booking.available === null && a.booking.periodOptions?.length) {
            // Preference-only: present the real free options in the requested period
            finalReply = `There are free ${a.booking.period} times on ${st.spokenDate(a.booking.date, language)}: `
              + `${a.booking.periodOptions.slice(0, 4).map((t) => st.spokenTime(t, language)).join(', ')}. Which one would you like?`;
          } else if (a.booking.available) {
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
        case 'availability_dates': {
          const ds = (a.dates || []).map((d) => `${st.spokenDate(d.date, language)} with ${d.doctor} (${(d.times || []).slice(0, 2).map((t) => st.spokenTimeNatural(t, language)).join(', ')})`);
          finalReply = 'Here are the next available appointment days: ' + ds.join('; ') + '. Which day would you like?';
          usedTemplate = true;
          break;
        }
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
        case 'confirm_reschedule': {
          // Deterministic proposal: BOTH the existing appointment and the replacement —
          // the LLM must never rephrase these facts (it previously said "book" for a move).
          if (a.available === false) {
            finalReply = a.closed
              ? `The clinic is closed on ${st.spokenDate(a.newDate, language)}.`
              : st.slotTakenSummary({ date: a.newDate, alternatives: a.alternatives || [] }, language);
          } else {
            finalReply = `Your appointment ${a.appointment.reference} is on ${st.spokenDate(a.appointment.date, language)} at ${st.spokenTime(a.appointment.time, language)}. `
              + `I can move it to ${st.spokenDate(a.newDate, language)} at ${st.spokenTime(a.newTime, language)}. Shall I confirm this change?`;
          }
          usedTemplate = true;
          break;
        }
        case 'human_handover': {
          finalReply = (a.staffAvailable
            ? 'Staff are available right now. '
            : 'Staff are currently away, but you can leave a message. ')
            + 'I can hand you over: open Help & Human Assistance for live chat with clinic staff, or call the clinic at ' + (a.phone || '') + '. A callback request is also available there.';
          usedTemplate = true;
          break;
        }
        case 'family_replies': {
          if (!a.replies?.length) {
            finalReply = 'Your family has not replied to any requests yet.';
          } else {
            const r0 = a.replies[0];
            finalReply = `Your family replied about "${r0.type.replace(/_/g, ' ')}": "${r0.text}". `
              + (a.replies.length > 1 ? `You have ${a.replies.length} requests with replies. ` : '')
              + 'Open Family Bridge to read the full conversation.';
          }
          usedTemplate = true;
          break;
        }
        case 'family_message_sent':
          finalReply = `Your message has been sent to your family: "${a.preview}". They will be notified.`;
          usedTemplate = true;
          break;
        case 'confirm_grant_permission':
          finalReply = `Shall I allow ${a.recipient} to ${a.operation.replace(/_/g, ' ')} for this request? Say yes to grant it, or no to keep it as is.`;
          usedTemplate = true;
          break;
        case 'family_permission_granted':
          finalReply = `Done — your family member can now ${a.operation.replace(/_/g, ' ')} for this request. They have been notified.`;
          usedTemplate = true;
          break;
        case 'error': {
          // Honest, deterministic failure messages — the LLM must never soften an
          // unexecuted operation into a promise ("let me check…").
          const honest = {
            no_appointment: 'You don\'t have any upcoming appointments to change right now. I can book a new one for you if you tell me the date and time.',
            no_appointments: 'You don\'t have any upcoming appointments to change right now.',
            invalid_date: 'I couldn\'t understand that date. Could you tell me the day and time again — for example "Friday morning" or "December 23 at 10 AM"?',
            invalid_date_time: 'I need both a date and a time to do that. For example: "Friday at 10 AM".',
            past_date: "I'm sorry, that date has already passed. Would you like me to check available appointments for today or another date?",
          };
          if (honest[a.code]) { finalReply = honest[a.code]; usedTemplate = true; }
          break;
        }
        default:
          break;
      }
      if (usedTemplate && !['confirm_booking', 'confirm_reschedule', 'error', 'family_replies', 'family_message_sent', 'confirm_grant_permission', 'family_permission_granted', 'family_list', 'family_assistance_sent'].includes(a.action)) {
        // Append the conversational first-turn reply when it adds warmth and doesn't
        // conflict with facts (e.g. "Certainly!" from the model).
        if (reply && reply.length < 160 && !/\d{1,2}[:.]?\d{0,2}\s*(AM|PM|மணி|点)/i.test(reply)) {
          finalReply = reply.replace(/[.。]+$/, '') + '. ' + finalReply;
        }
      }
    }

    // Strip raw Markdown symbols from the reply — the conversation is displayed and
    // spoken, and "**bold**" or "* bullets" read aloud are confusing for elderly users.
    finalReply = finalReply
      .replace(/\*\*(.+?)\*\*/g, '$1')     // bold
      .replace(/(^|\s)\*(?!\s)([^*]+)\*/g, '$1$2') // italics / bullets
      .replace(/^#{1,6}\s+/gm, '')         // headings
      .replace(/`([^`]+)`/g, '$1')         // inline code
      .replace(/^\s*[-•]\s+/gm, '');       // dash bullets

    // Persist task context so follow-ups resolve without re-asking
    const tc = require('../services/taskContext');
    if (intent === 'reschedule_appointment') {
      await tc.update(uid, {
        task: 'reschedule',
        appointmentId: actionResult?.appointment?.id || actionResult?.appointment?.id || (actionResult?.upcoming?.[0]?.id ?? null),
        requestedDate: entities?.date || null,
        requestedTime: entities?.time || null,
      });
    } else if (intent === 'book_appointment') {
      await tc.update(uid, { task: 'booking', requestedDate: entities?.date || null, requestedTime: entities?.time || null, appointmentId: null });
    } else if (['cancel_appointment', 'confirm_action', 'check_queue', 'check_in'].includes(intent) || intent.startsWith('navigate_')) {
      await tc.update(uid, { task: intent.replace('_appointment', '').replace('confirm_action', 'pending_confirm'), appointmentId: actionResult?.appointment?.id || null });
    } else if (intent === 'smalltalk' && !pending) {
      await tc.clear(uid);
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
    // Firestore free-tier quota exhaustion (RESOURCE_EXHAUSTED) comes through as a
    // plain GoogleApiError — surface it as a retryable service-busy response, not a
    // generic 500, so users understand the service will work again shortly.
    const msg = String(err.message || '');
    if (/RESOURCE_EXHAUSTED|Quota exceeded|quota/i.test(msg)) {
      console.error('[CareLingo AI] quota exceeded (retryable):', msg.slice(0, 120));
      return res.status(429).json({
        error: 'The clinic service is very busy right now. Please wait a few seconds and try again.',
        code: 'service_busy',
      });
    }
    console.error('[CareLingo AI] unexpected error:', msg);
    res.status(500).json({ error: 'Unexpected AI error. Please try again.', code: 'internal_error' });
  }
});

/** GET /api/ai/status — lets the frontend check whether real AI is configured. */
router.get('/status', verifyAuth(false), (req, res) => {
  res.json({ aiConfigured: aiConfigured(), model: process.env.ILMU_AI_MODEL || 'ilmu-mini-v3.3' });
});

module.exports = router;
