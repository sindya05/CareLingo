const fs = require('fs');
let s = fs.readFileSync('C:/Users/user/OneDrive/Desktop/MedSpeak/docs/AI.md', 'utf8');
const add = `## Consent-first proposals and period options (reliability round 2)

- **A stated time is a preference, never consent.** Saying "10 AM" after a proposal
  re-proposes that exact slot and waits for an affirmative ("yes", "ya", "好", "சரி").
  The model cannot confirm on the patient's behalf: confirmations are validated against a
  strict affirmative-phrase list regardless of what the model outputs.
- **Preference-only requests present real options:** "Friday morning" (booking or
  reschedule) returns the actual free slots in that period — never a silent 10:00/14:00.
- **Deterministic weekday resolution:** "this Friday" on a Friday means today;
  "next Friday" is the following week. The KL calendar is authoritative and every date is
  weekday-verified before being presented.
- **Replay protection:** re-sending a consumed nonce cannot create a duplicate appointment
  (covered by E2E).
- **Markdown-free conversation:** replies are stripped of bold markers, headings, backticks
  and dash bullets before display and speech.

`;
const i = s.indexOf('## Limitations');
s = s.slice(0, i) + add + s.slice(i);
fs.writeFileSync('C:/Users/user/OneDrive/Desktop/MedSpeak/docs/AI.md', s);
console.log('updated:', s.includes('Consent-first proposals'));
