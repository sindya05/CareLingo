// Replace the prompt OUTPUT FORMAT block in aiService.js with the agentic version
const fs = require('fs');
const path = require('path');
const file = path.join(__dirname, '..', 'services', 'aiService.js');
let s = fs.readFileSync(file, 'utf8');
const start = s.indexOf('OUTPUT FORMAT — always a single JSON object, no markdown:');
const endMarker = 'module.exports';
const end = s.indexOf(endMarker);
if (start === -1 || end === -1) { console.log('markers not found'); process.exit(1); }
const replacement = `BOOKING CONTEXT (system-injected, may appear as a [SYSTEM] message in the conversation):
- When a booking proposal is pending, you will receive "action_result" data describing
  availability or a confirmation card. Use it to answer naturally — NEVER invent slots,
  doctors, or confirmation references. Only state what the action_result contains.
- When the patient confirms ("yes", "haa", "ஆமாம்", "好"), and a pending action exists,
  set intent=confirm_action. The backend executes it and returns the real result.

OUTPUT FORMAT — always a single JSON object, no markdown:
{
  "reply": "<your spoken response in the patient's language>",
  "intent": "<one of: book_appointment | confirm_action | reschedule_appointment | cancel_appointment |
            check_queue | check_in | patients_ahead | check_appointments | get_clinics | get_doctors |
            check_availability | find_department | navigate_pharmacy | navigate_consultation |
            navigate_counter | navigate_toilets | navigate_lifts | navigate_waiting |
            scan_card | family_assistance | human_assistance | change_language | update_profile |
            repeat | navigate_route | smalltalk | unclear>",
  "entities": {
    "date": "<ISO date (YYYY-MM-DD) or natural text like 'december 12'/'tomorrow' if mentioned, else null>",
    "time": "<raw time text like '6 PM'/'18:00'/'சாயங்காலம் 6 மணி' if mentioned, else null>",
    "timePreference": "<morning|afternoon|null>",
    "doctor": "<doctor name if mentioned, else null>",
    "destination": "<pharmacy|consultation|counter|toilets|lifts|waiting|null>",
    "language": "<en|ms|ta|zh|null>",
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
OUTPUT RULES: Reply with ONLY the raw JSON object. No markdown, no code fences, no text
before or after the JSON.

`;
s = s.slice(0, start) + replacement + s.slice(end);
fs.writeFileSync(file, s);
console.log('prompt updated');
