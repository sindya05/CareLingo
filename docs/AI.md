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

## Speech services (Phase 4 enhancement — ILMU primary, browser fallback)

### Text-to-speech: ILMU `ilmu-tts-v2.1` (primary) → Web Speech (fallback)

- Backend `POST /api/ai/speak` (Firebase-token protected, rate limited) proxies text to
  ILMU TTS and returns WAV audio. Speed requests are **clamped server-side to the official
  0.8–1.2 range** (slow-speech maps to 0.8; unsupported values like 0.6 are never sent).
- Works identically on every device/OS — no dependence on installed system voices.
- Verified live: English, Bahasa Melayu, **Tamil**, and Mandarin audio all return HTTP 200
  with valid audio streams through the protected endpoint.
- Web Speech synthesis takes over automatically when ILMU TTS returns 402/429/502/503 or is
  unconfigured; the UI badge switches from "ILMU cloud voice" to "Browser voice fallback".
- Repeat, pause, stop and speed controls work on both paths; overlapping playback is
  prevented (starting new audio stops the previous). Read-aloud is consent-gated.

### Speech-to-text: ILMU `ilmu-asr-v4.2` (primary) → Web Speech (fallback)

- Backend `POST /api/ai/transcribe` (token-protected, rate limited) accepts raw audio
  (webm/ogg/mp4/wav ≤15 MB, 60 s max recording on the client) and returns `{ text }`.
- The browser records with **MediaRecorder**, dynamically choosing a supported format
  (`audio/webm;codecs=opus` → webm → ogg → mp4 → aac), so it works across desktop and
  mobile browsers where Web Speech recognition is unavailable (Firefox/Safari/iOS).
- Verified round-trip through the protected endpoint: Malay WAV →
  "selamat pagi nombor giliran anda adalah lapan" (exact). English and Mandarin similar.
- Web Speech recognition remains the fallback when MediaRecorder/getUserMedia is missing.
- Recognised text is **never auto-sent**: the patient reviews/corrects it first, or retries.

### Language switching & microphone reliability (Phase 4 enhancement)

- Changing the language **immediately tears down** the active voice session (mic stream,
  MediaRecorder, Web Speech instance, timers) and cancels stale transcription results, so
  the next recording uses the newly selected language — no page refresh required.
- MediaRecorder.start() engagement is verified after getUserMedia resolves; if the engine
  fails to start it retries once and then surfaces a clear "could not start" error.
- Rapid stop-then-start cycles are safe: recording state is released synchronously on stop,
  and results from cancelled/superseded sessions are discarded (never applied to the new one).
- AI playback can be interrupted at any time by tapping the microphone (playback stops first).
- Verified live: EN-TA, TA-MS, MS-ZH, ZH-TA switches, switching mid-recording, and three
  consecutive record/stop cycles.

### Tamil strategy

- **TTS: works well** via ILMU (verified HTTP 200 + audio).
- **Speech recognition: Web Speech `ta-IN` is now the PRIMARY** when the browser supports it
  (Chrome/Edge desktop & Android). ILMU ASR remains primary for English, Bahasa Melayu and
  Mandarin, and is the automatic fallback for Tamil when Web Speech is unavailable. The
  active engine is shown live in the UI ("Recognition: Web Speech (ta-IN) — Tamil" /
  "ILMU ASR" / "Web Speech (browser)") so testers always know which path ran. Selection
  happens automatically when the language changes; no refresh needed.
- Every Tamil transcript still requires explicit patient confirmation before sending, and
  **large Tamil quick-action buttons** (book doctor, collect medicine, queue number, human
  assistance) plus retry/correct/discard controls remain available. No actions execute from
  uncertain transcriptions. Mixed Tamil-English speech works where the underlying engine
  handles code-switching (Web Speech ta-IN does for common cases; quality varies by accent
  and device).
- **Whisper (investigated, not integrated — awaiting approval):** multilingual Whisper
  models support Tamil, but usable accuracy needs the small (~850 MB RAM) or medium
  (~2.1 GB RAM) model — beyond free-tier hosting for a hackathon. Self-hosting via
  whisper.cpp (MIT licence, OpenAI-compatible HTTP server) is the recommended future path:
  quantized small/medium models on a modest VPS could serve Tamil + code-mixed input. A
  free Hugging Face Inference endpoint is possible but rate-limited and unstable for live
  demos. Not integrated because it would require hosting commitments or paid capacity;
  will be added on approval.

### Privacy

- A one-time-per-session **consent card** explains that recordings are sent securely to
  ILMU for transcription; voice features stay off until the patient allows them.
- Audio exists only in browser memory and in the backend request buffer for the duration
  of the API call — **never written to disk, database, or logs**.
- ILMU's docs do not state an audio retention policy for ASR input; that residual
  uncertainty is documented here. Their TTS page notes voice-clone references are
  per-request only.
- API keys remain server-side; all speech endpoints require a valid Firebase ID token.

### Cost control

- Both audio endpoints bill from the ILMU pay-as-you-go balance (TTS per character,
  ASR per audio second; exact rates on the ILMU billing dashboard — not published in docs).
- Guards implemented: 800-char TTS limit, 15 MB / 60 s recording limits, per-user rate
  limiting shared with chat, and **HTTP 402 handling** with a friendly "out of credits —
  please type instead" message plus automatic Web Speech fallback.
- No paid services or subscriptions were added; if the hackathon quota does not cover
  audio usage, the app degrades gracefully to browser voices and text input.

## Testing summary (Phase 4 + voice enhancement)

**Chat + intents** — automated suite `server/scripts/testLanguages.js`: **16/16 PASS**
(EN/BM/TA/ZH informal booking, queue, pharmacy; mixed-language; context follow-ups;
emergency → 999; diagnosis refusal; clarification questions).

**Speech endpoints** — `server/scripts/testSpeechEndpoints.js` (authenticated browser-equivalent):
- speak(ms): 200, valid WAV ✓
- speak(speed=0.6): accepted, clamped server-side ✓
- speak(ta): 200, valid WAV ✓
- transcribe(ms) round-trip: exact transcript ✓
- transcribe(16 MB): rejected with friendly 400 ✓
- speak/transcribe without token: 401 ✓

**Browser end-to-end:** consent card shown and grants correctly ✓; live AI conversation ✓;
Manglish queue request understood and navigated to /app/queue ✓; Tamil quick-actions render
large and submit correct Tamil messages, AI replies in Tamil ✓; auto read-aloud toggle ✓;
ILMU-voice badge ✓; mobile layout (390×844) renders correctly with large mic button ✓.

**Manual/untested (cannot be automated in this environment):**
- Real microphone recording on a physical device (requires camera/mic hardware + network
  STT access) — implemented per spec, marked **untested here**.
- Actual *audible* pronunciation quality of ILMU TTS in all four languages — audio files
  verified valid, but human listening checks are pending; perform before elderly testing.
- Web Speech fallback voices on iOS/Safari — code path implemented, untested.

## Appointment persistence (Phase 5 hardening)

Firestore is the single source of truth: the receptionist, My Appointments page, queue page and admin portal all read the same collection.

- **Reschedule updates the SAME document** (no new doc): it sets date/time, preserves originalDate/originalTime, records previousDate/previousTime and a history[] array of every prior slot.
- **Slot lifecycle**: the original slot is released and the new slot is reserved atomically inside one transaction.
- **Honest matching**: findMyAppointment matches by reference code, CURRENT date, or ORIGINAL date (for rescheduled appointments), and refuses to silently substitute a different appointment — if a named date matches nothing it returns no_match and the AI says so. Ambiguity (multiple upcoming appointments, no date given) returns candidates and asks the patient which one.
- **ID-bound confirmations**: the confirm/cancel/reschedule proposal returns the Firestore document ID, the frontend binds its confirmation to that exact ID (pendingTarget), and the backend re-validates ownership + status before executing. The model cannot swap the target.
- **Anti-invention guards**: LLM-invented past years (e.g. "2024-12-12" for "December 12") are normalised to the next future occurrence before any availability check; confirmed slots come only from server-side memory of the proposal.
- Verified by server/scripts/testLifecycle.js — 16/16: book -> Firestore verify -> reschedule -> same-doc verify -> original slot released -> new slot reserved -> re-login -> retrieve by both dates -> cancel by original date -> transactional cancel -> slot released.

## Factual consistency architecture (Phase 5 hardening)

- **The LLM never generates critical appointment facts.** All proposals, confirmations, cancellations, reschedules, queue status and scanned card details are generated from **deterministic language-specific templates** built directly from backend-validated Firestore data (`server/services/speechText.js`). The grounded second-turn LLM call has been removed for these actions.
- The LLM provides conversational warmth (e.g. "Certainly!") only when its reply is short, doesn't mention times/doctors/references, and doesn't conflict with facts.
- Verified by `server/scripts/testConsistency.js`: the reply always contains the real reference, date and time; the Firestore record matches the proposal; the doctor matches; unavailable slots are refused with real alternatives; a deliberately-hallucinating model cannot change what is displayed or spoken.

## Tamil voice (hybrid architecture)

- **TTS output**: browser `speechSynthesis` with `ta-IN` voice as PRIMARY for Tamil (quality depends on the OS Tamil language pack being installed); ILMU TTS as fallback when no Tamil browser voice is available. This hybrid applies to both the receptionist and the scanner.
- **Tamil speech recognition** remains Web Speech `ta-IN` primary (Phase 4), unchanged.
- **Tamil speech normalisation**: dates, times and numbers are converted to natural conversational Tamil (காலை ஒன்பது மணி, காலை பத்தரை மணி, மதியம் இரண்டு மணி, மாலை ஆறு மணி) — not literal word-by-word readings.
- **Alternatives investigated (not integrated — awaiting approval)**: Azure Neural TTS (ta-IN, 500K chars/month free, needs Azure billing), Google Cloud TTS (ta-IN WaveNet, 1M chars/month free, needs GCP billing), HuggingFace MMS-TTS (open-source, rate-limited free tier).

## Conversation architecture (Phase 6 hardening)

- **Continuous conversation loop** pauses while TTS plays, the mic is active, a transcript is pending review, or a message is being processed — resuming only when everything is idle. This prevents the mic from recording the AI's voice and stops the loop from starting recording during speech.
- **Transcript preservation**: recognised speech is shown for review before submission; the conversation history retains the original transcript even if the AI mishears it.
- **Human-like personality**: the system prompt instructs the AI to listen carefully, ask one question at a time, handle Malaysian slang/filler words (lah, ah), mixed-language sentences, incomplete sentences and speech-recognition mistakes — focusing on intended meaning rather than exact keywords.
- **Context awareness**: the AI maintains pending proposals (booking/cancel/reschedule) and understands references like "that appointment", "a little later", "actually change it to Friday" without requiring the patient to repeat details.

## Voice-first conversation mode (Phase 5 hardening)

- **Auto-speak is ON by default**: every AI reply is spoken automatically — greetings, clarifications, availability, booking proposals, confirmations, results, queue status, scanned card details, errors. No "Listen" press needed after each response.
- **Audio unlock**: the "Enable Voice Assistant" button plays a short silent audio within the user gesture to unlock browser audio playback for subsequent async-initiated audio (bypassing autoplay policy).
- **Continuous conversation mode**: after the AI finishes speaking, the microphone resumes listening automatically after a 1.2 s gap (so the AI's own voice is never recorded). A "Stop conversation" button ends the loop.
- **Barge-in**: tapping the mic while the AI is speaking stops playback and starts recording.
- **Mute control**: "Voice replies: ON/MUTED" toggles speech while keeping text visible.
- **Avatar states** synced to real activity: Ready, Listening, Understanding, Checking information, Doing it for you, Speaking, Error/retry.
- **TTS language**: the backend returns `replyLanguage` (the patient's preferred language from Firestore) and the frontend uses it for speech, so replies are always spoken in the correct language.
- **Audio Diagnostic Panel**: five tests (browser tone, direct ILMU TTS, authenticated backend, browser TTS, async playback) with specific error names and messages — accessible from "Having audio problems?" link.

## Agentic multi-step execution (Phase 7 hardening)

The receptionist no longer executes one tool per user turn. A bounded orchestrator
(`server/services/agenticOrchestrator.js`) chains read-only tools inside a single request:

1. Resolve the task (booking / reschedule / cancel / queue / family / notifications).
2. Retrieve the patient's real records (find appointment, list appointments).
3. Check actual availability of the requested replacement slot.
4. Propose (nonce-protected) or ask one clarification — never a dead-end.
5. On confirmation, execute the transaction and verify the Firestore result.

Key guarantees:

- **Identify vs replace:** a stated date equal to (or in the past relative to) the
  appointment's own date identifies the appointment; only a future, different date is
  treated as the replacement. LLM-invented past years on replacements are re-interpreted
  into the current/next year (safe — the target is already bound by id in the task context).
- **Task context** (`server/services/taskContext.js`, Firestore, per-uid, 30-min TTL):
  follow-ups like "morning" or "move it to Friday" resolve without repeating details;
  corrections ("actually, make it Friday") invalidate the pending nonce and stage a fresh
  verified proposal.
- **Natural parsing:** word-number dates/times ("december sixteen", "ten am", "the
  sixteenth of december", "three thirty pm") and weekday words ("friday" → next Friday
  against the current Malaysian date) are parsed server-side.
- **Never a dead-end:** taken slots return real alternatives; closed days return the next
  open days; failures return honest deterministic messages with the error card.
- **Processing feedback:** the avatar shows operation-specific states ("Rescheduling your
  appointment…", "Contacting Family Bridge…") driven by the actual backend operation.
- **Security unchanged:** every step calls the same allowlisted, ownership-checked tools;
  writes still require the nonce-protected confirmation; no unrestricted model access.

E2E: `server/scripts/testAgenticReschedule.js` (21 checks) — the reported utterance,
identify-then-replace, corrections, confirmation, taken-slot alternatives, Firestore
verification. Browser-verified live (booking + reschedule in the real UI).

## Consent-first proposals and period options (reliability round 2)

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

## Limitations

- Tamil speech *input* is unreliable on all available services (see Tamil strategy above).
- The rate limiter is in-memory per server instance (adequate for demo; Phase 9 can persist it).
- Audible voice quality on physical devices requires human verification (TTS audio generation is verified; speaker output is not).
- Conversation history lives in React state only — refreshing the page clears it.
