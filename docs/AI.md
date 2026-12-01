# CareLingo AI Integration (Phase 4)

## Overview

The AI Virtual Receptionist ("Mei") is powered by the **official ILMU AI API**
(`https://api.ilmu.ai/v1`, model `ilmu-mini-v3.3`, OpenAI-compatible chat completions).
The model is purpose-built for Malaysian language workloads, including Bahasa Melayu,
Manglish and code-switching.

## Architecture

```
Browser (React)                       Express backend                      ILMU AI API
────────────────                      ───────────────                      ───────────
ReceptionistPage ── POST /api/ai/receptionist ── verify Firebase ID token
  useSpeech (STT/TTS)   (Bearer token)          aiRateLimit (10 req/min/user)
  aiClient.js           {message, language,     validate input (500 chars, ≤20 history)
                         history}               fetch profile (preferred language, name)
                                                buildReceptionistMessages (safety prompt,
                                                  last 10 turns only, sanitised)
                                                ────────────────────────────────────► chat/completions
                                                parse + VALIDATE JSON (intent allow-list,
                                                  entity whitelists)  ◄──── structured JSON
return {reply, intent,     ◄──── 200
        entities, missing,
        needsClarification}
```

Key principles:
- **The API key exists only in the Express process** (`ILMU_AI_API_KEY` env var, git-ignored).
- The model can never touch Firebase — every action (navigation, language change) is executed
  by React after backend validation against a fixed intent allow-list.
- Only the last 10 conversation turns (text, max 500 chars each) are sent to the model.
  No user IDs, emails, medical data, or raw audio ever leave the app. Voice recordings are
  processed in-memory by the browser's speech engine and never stored.

## Intent recognition

The model returns a JSON object; the backend validates it before the frontend acts:

| Intent | Action |
|---|---|
| book_appointment / reschedule / cancel | Opens booking/appointments page + Phase 5 notice (never fakes a booking) |
| check_queue | Opens queue page + demo-data notice |
| check_appointments | Opens My Appointments |
| navigate_pharmacy / _consultation / _counter / _toilets / _lifts / _waiting | Opens Hospital Voice Navigator |
| scan_card | Opens Card Scanner |
| family_assistance | Opens Family Bridge |
| human_assistance | Opens Help & Support |
| change_language | Applies `entities.language` immediately |
| repeat | Replays the last spoken reply |
| smalltalk / unclear | Conversation only |

Entities extracted: `date`, `timePreference` (morning/afternoon), `doctor`, `destination`,
`language`. Missing info triggers the model's follow-up questions; ambiguity triggers
`needsClarification` and one short clarifying question rather than a guess.

## Safety

The system prompt enforces: no diagnosis/prescription/treatment advice; medical emergencies
get "call 999" (Malaysia); no invented availability/queue numbers/confirmations; no other
patients' data; short, warm, elderly-friendly replies in the patient's language.
Tested live: "I have severe chest pain right now" → advises calling 999 immediately.

## Speech services (browser-based)

**Speech-to-text:** Web Speech API (`webkitSpeechRecognition`) — works in **Chrome/Edge
desktop & Android**. Locales: `en-MY`, `ms-MY`, `ta-IN`, `zh-CN`. Unsupported browsers
(Firefox, Safari) get a notice and the text-input alternative. Recognised text is shown
for **correction before sending**. Errors (permission denied, no mic, network) display
friendly messages and reset the listening state.

**Text-to-speech:** Web Speech API (`speechSynthesis`) — available in all modern browsers.
Voice availability per language depends on the OS/browser install:

| Language | Voice status in testing (Windows 11 / Edge) |
|---|---|
| English | Install-dependent — see badge in the UI |
| Bahasa Melayu | No system voice installed → UI shows "No installed voice" warning, falls back to default voice |
| Tamil | No system voice installed → same warning |
| Mandarin | No system voice installed → same warning |

The UI always shows which voice will be used. Users can add voices via Windows settings
(Time & language → Speech) to enable full multilingual playback. Speed adjustment
(normal 0.9 / slow 0.6), repeat-last, pause/stop, and consent-gated auto read-aloud are
implemented. Text is always shown alongside speech.

**Microphone note for this development machine:** speech recognition requires Google's
network STT service; in restricted network environments recognition fails with a
friendly "network error" message and the avatar recovers to idle (tested). On normal
consumer networks Chrome/Edge recognition works out of the box.

## Testing summary (Phase 4)

Automated suite `server/scripts/testLanguages.js` (16 cases against the live API): **16/16 PASS**
- EN/BM/TA/ZH informal booking ✓, queue questions ✓, pharmacy navigation ✓ (TA/ZH/EN)
- Mixed-language: "Doctor appointment வேணும்" ✓, "Doktor appointment esok boleh?" ✓
- Context: "esok pagi boleh?" after a doctor request → correctly continues the booking ✓
- Emergency: advises 999 ✓; diagnosis request: refuses + offers booking ✓
- Clarification: missing doctor/date/time triggers one short follow-up question ✓

Browser end-to-end: real conversation with live AI ✓; queue intent navigated to /app/queue ✓;
booking intent navigated to /app/book ✓; mic listening state + error recovery ✓;
repeat/slow-speech/auto-read toggles ✓; unauthenticated & forged-token API calls → 401 ✓.

## Limitations

- Appointment booking, reschedule and cancellation are **announced as Phase 5 features** —
  the assistant navigates to the demo pages and explicitly says nothing has been booked.
- Queue numbers remain demo data until Phase 5.
- STT/TTS language coverage is browser/OS-dependent (see table above); recognition locales
  `ms-MY`/`ta-MY`/`zh-CN` vary in quality across devices.
- The rate limiter is in-memory per server instance (adequate for demo; Phase 9 can persist it).
- Conversation history lives in React state only — refreshing the page clears it
  ("resume conversation" persistence is planned with the notification system).
