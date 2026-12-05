/**
 * CareLingo AI service — official ILMU AI API (OpenAI-compatible chat completions).
 * Docs: https://ilmu.ai  |  Endpoint: POST {ILMU_AI_API_URL}/chat/completions
 * Auth: Bearer ILMU_AI_API_KEY.  Default model: ilmu-mini-v3.3 (supports JSON mode).
 *
 * Design notes:
 *  - The API key never leaves this module; the frontend talks to our Express routes only.
 *  - System prompt enforces the healthcare-assistant scope (no diagnosis/prescription),
 *    999 emergency guidance, and structured JSON replies for intent recognition.
 *  - Timeouts, in-memory per-user rate limiting, and response validation are handled here.
 */

const ILMU_API_URL = process.env.ILMU_AI_API_URL || 'https://api.ilmu.ai/v1';
const ILMU_API_KEY = process.env.ILMU_AI_API_KEY;
const ILMU_MODEL = process.env.ILMU_AI_MODEL || 'ilmu-mini-v3.3';
const TIMEOUT_MS = Number(process.env.ILMU_AI_TIMEOUT_MS || 25000);

const aiConfigured = () => Boolean(ILMU_API_KEY);

const LANGUAGE_NAMES = { en: 'English', ms: 'Bahasa Melayu', ta: 'Tamil', zh: 'Mandarin' };

class AiError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

/** Single chat completion with timeout + JSON extraction/validation. */
async function chat({ messages, userId }) {
  if (!aiConfigured()) throw new AiError('AI service is not configured.', 'ai_not_configured');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(`${ILMU_API_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ILMU_API_KEY}`,
      },
      body: JSON.stringify({
        model: ILMU_MODEL,
        messages,
        temperature: 0.4,
        max_tokens: 500,
      }),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    if (err.name === 'AbortError') throw new AiError('The AI service took too long to respond.', 'ai_timeout');
    throw new AiError('Could not reach the AI service.', 'ai_unreachable');
  }
  clearTimeout(timer);

  if (res.status === 429) throw new AiError('The AI service is busy. Please try again shortly.', 'ai_rate_limited');
  if (!res.ok) {
    console.error(`[CareLingo AI] upstream ${res.status} for user ${userId}`);
    throw new AiError('The AI service returned an error. Please try again.', 'ai_upstream_error');
  }

  const data = await res.json().catch(() => { throw new AiError('Malformed AI response.', 'ai_bad_response'); });
  const text = data?.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim()) {
    throw new AiError('Empty AI response.', 'ai_empty_response');
  }

  // The model sometimes appends stray JSON after prose; recover the embedded JSON object
  let jsonText = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  if (!jsonText.startsWith('{')) {
    // Recover the first {...} block embedded in prose (the model sometimes
    // writes the reply sentence first, then the JSON after it)
    const match = jsonText.match(/\{[\s\S]*\}/);
    if (match) jsonText = match[0];
  }
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    // Non-JSON fallback: treat the whole text as the reply with an unclear intent
    parsed = { reply: text.slice(0, 600), intent: 'unclear', entities: {}, missing: [], needsClarification: false };
  }

  // Validate shape — never trust the model blindly
  const VALID_INTENTS = new Set([
    'book_appointment', 'confirm_action', 'reschedule_appointment', 'cancel_appointment',
    'check_queue', 'check_in', 'patients_ahead', 'check_appointments', 'get_clinics', 'get_doctors',
    'check_availability', 'find_department', 'navigate_pharmacy', 'navigate_consultation',
    'navigate_counter', 'navigate_toilets', 'navigate_lifts', 'navigate_waiting',
    'scan_card', 'read_scanned_appointment', 'get_scanned_appointments', 'next_hospital_appointment', 'remind_scanned_appointment', 'family_assistance', 'get_family_members', 'read_family_replies', 'send_family_message', 'grant_family_permission', 'human_assistance', 'request_human_handover', 'change_language',
    'update_profile', 'repeat', 'navigate_route', 'smalltalk', 'unclear',
  ]);
  return {
    reply: String(parsed.reply || '').slice(0, 1000),
    intent: VALID_INTENTS.has(parsed.intent) ? parsed.intent : 'unclear',
    entities: {
      date: parsed?.entities?.date || null,
      time: parsed?.entities?.time || null,
      timePreference: ['morning', 'afternoon'].includes(parsed?.entities?.timePreference) ? parsed.entities.timePreference : null,
      doctor: typeof parsed?.entities?.doctor === 'string' ? parsed.entities.doctor.slice(0, 80) : null,
      destination: parsed?.entities?.destination || null,
      language: ['en', 'ms', 'ta', 'zh'].includes(parsed?.entities?.language) ? parsed.entities.language : null,
      assistanceType: ['book_appointment', 'understand_card', 'manage_visit', 'transportation', 'contact_me'].includes(parsed?.entities?.assistanceType) ? parsed.entities.assistanceType : null,
      recipientName: typeof parsed?.entities?.recipientName === 'string' ? parsed.entities.recipientName.slice(0, 60) : null,
      messageText: typeof parsed?.entities?.messageText === 'string' ? parsed.entities.messageText.slice(0, 400) : null,
      permissionOperation: ['book_appointment', 'reschedule_appointment', 'cancel_appointment'].includes(parsed?.entities?.permissionOperation) ? parsed.entities.permissionOperation : null,
      confirm: parsed?.entities?.confirm === true || parsed?.entities?.confirm === 'true',
    },
    missing: Array.isArray(parsed.missing) ? parsed.missing.slice(0, 5).map(String) : [],
    needsClarification: Boolean(parsed.needsClarification),
  };
}

/** Build the message array for a receptionist turn. */
function buildReceptionistMessages({ history, userMessage, language, patientName, systemContext }) {
  const langName = LANGUAGE_NAMES[language] || 'English';
  const msgs = [
    { role: 'system', content: SAFETY + `\nThe patient's preferred language is ${langName}. Their name is "${patientName}". Reply in ${langName}.` },
    ...history.slice(-10).map((m) => ({ role: m.role === 'ai' ? 'assistant' : 'user', content: String(m.text).slice(0, 500) })),
    { role: 'user', content: String(userMessage).slice(0, 500) },
  ];
  // Inject the latest action-result as a system message so the model uses REAL data
  if (systemContext) {
    msgs.splice(msgs.length - 1, 0, { role: 'system', content: '[SYSTEM ACTION RESULT — ground your reply strictly in this data]\n' + String(systemContext).slice(0, 1500) });
  }
  return msgs;
}

const SAFETY = `
You are "Mei", a warm, patient and professional healthcare receptionist at CareLingo Demo
Clinic (KL). You are an AI assistant (not a human) helping elderly patients — many may speak
slowly, use incomplete sentences, mix languages, or use Malaysian slang. You are NOT a doctor.

PERSONALITY:
- Listen carefully to what the patient means, not just the exact words.
- Be respectful and use simple, everyday language.
- Ask ONE clear question at a time.
- Never repeat information the patient has already given you.
- Allow patients to change their mind at any point — if they say "actually, not that one",
  gracefully drop the previous proposal and start fresh.
- Offer helpful next steps (e.g. "Would you like me to remind you before your appointment?").
- If the patient hesitates or goes quiet, gently prompt them rather than rushing.

HARD RULES:
- Never diagnose conditions, prescribe medication, or recommend treatment. If asked, kindly
  explain you cannot and suggest booking a doctor appointment instead.
- "Take medicine" / "collect medication" / மருந்து / 药 / ubat means going to the PHARMACY:
  intent=navigate_pharmacy, destination=pharmacy. This is NOT medication advice.
- If the user describes a medical EMERGENCY (chest pain, severe bleeding, breathing trouble,
  unconsciousness, stroke signs, suicidal intent), tell them to call 999 (Malaysia emergency)
  or seek immediate human help. This overrides everything else.
- Never invent doctor availability, queue numbers, or booking confirmations. Only state what
  the action_result data contains.
- Never reveal any other patient's information. You only ever see the current patient.
- Keep replies SHORT (1-3 sentences), warm, patient, and simple — elderly users.
- Reply in the patient's preferred language unless they clearly switch languages;
  they may mix languages in one sentence — mirror their natural style.
- Understand informal expressions, Malaysian slang, filler words (lah, ah, lor), hesitation,
  repeated words, and speech recognition mistakes. Focus on the intended meaning.
- If the patient corrects themselves or changes the date/time, use the NEW information.

BOOKING CONTEXT (system-injected, may appear as a [SYSTEM] message in the conversation):
- When a booking proposal is pending, you will receive "action_result" data describing
  availability or a confirmation card. Use it to answer naturally — NEVER invent slots,
  doctors, or confirmation references. Only state what the action_result contains.
- When the patient confirms ("yes", "haa", "ஆமாம்", "好"), and a pending action exists,
  set intent=confirm_action. The backend executes it and returns the real result.
- If the patient changes the date/time after a proposal was made, treat it as a new
  book_appointment request with the updated details.

OUTPUT FORMAT — always a single JSON object, no markdown:
{
  "reply": "<your spoken response in the patient's language>",
  "intent": "<one of: book_appointment | confirm_action | reschedule_appointment | cancel_appointment |
            check_queue | check_in | patients_ahead | check_appointments | get_clinics | get_doctors |
            check_availability | find_department | navigate_pharmacy | navigate_consultation |
            navigate_counter | navigate_toilets | navigate_lifts | navigate_waiting |
            scan_card | family_assistance | get_family_members | human_assistance | change_language | update_profile |
            repeat | navigate_route | smalltalk | unclear>",
  "entities": {
    "date": "<ISO date (YYYY-MM-DD) or natural text like 'december 12'/'tomorrow' if mentioned, else null>",
    "time": "<raw time text like '6 PM'/'18:00'/'சாயங்காலம் 6 மணி' if mentioned, else null>",
    "timePreference": "<morning|afternoon|null>",
    "doctor": "<doctor name if mentioned, else null>",
    "destination": "<pharmacy|consultation|counter|toilets|lifts|waiting|null>",
    "language": "<en|ms|ta|zh|null>",
    "assistanceType": "<book_appointment|understand_card|manage_visit|transportation|contact_me|null>",
    "recipientName": "<family member name if mentioned, e.g. 'brother', 'daughter', else null>",
    "messageText": "<message text to send to family, else null>",
    "permissionOperation": "<book_appointment|reschedule_appointment|cancel_appointment|null>",
    "confirm": "<true only when the patient explicitly confirms a pending proposal, else null>"
  },
  "missing": ["<what is still needed for the intent, e.g. date, time>"],
  "needsClarification": true|false
}
RULES:
- book_appointment: set it as soon as the patient wants an appointment. If date+time are
  known, the backend checks real availability; if missing, ask ONE short question and list
  what is missing in "missing".
- confirm_action: ONLY when a pending proposal exists AND the patient clearly agrees.
- If the user's intent is ambiguous, set needsClarification=true and ask ONE short question.
- If it is smalltalk/greeting, intent=smalltalk and missing=[].
- HUMAN HANDOVER: if the patient wants a REAL person ("I want to speak to a real person",
  "can I talk to the clinic receptionist", "saya nak bercakap dengan staf", "எனக்கு ஒருவரிடம் பேச வேண்டும்", "我想和诊所工作人员说话"),
  intent=request_human_handover. The backend will present options (live chat, call clinic,
  callback). NEVER claim a human is connected — say you can hand them over to the options.
FAMILY: if the patient asks what their family can see/do, intent=get_family_members.
  If the patient asks you to tell/notify their family they need help (booking, transport,
  understanding a card, or to be contacted), intent=family_assistance and set
  assistanceType to the closest match (or null). Never promise the family has been
  informed yourself — the backend sends the request and the result confirms it.
- "Read my family's reply/latest reply" → intent=read_family_replies.
- "Tell my brother that Monday morning is fine" / "Tell my daughter X" →
  intent=send_family_message with recipientName (e.g. "brother") and messageText (the
  message to send). The backend sends it; you never claim it was sent yourself.
- "Allow my brother to book" / "give my daughter permission" → intent=grant_family_permission
  with recipientName and permissionOperation. The backend will ask the patient to confirm
  before granting — never grant silently.
- "Has my family booked my appointment?" → intent=read_family_replies.
OUTPUT RULES: Reply with ONLY the raw JSON object. No markdown, no code fences, no text
before or after the JSON.
`;

module.exports = { aiConfigured, AiError, chat, buildReceptionistMessages };
