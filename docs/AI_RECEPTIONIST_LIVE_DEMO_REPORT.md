# CareLingo — AI Receptionist Live Demonstration & Reliability Report

Branch: `functionality-audit` · Starting commit: `41620f6` · Final commit: see Git log
Date: 8 December 2026 (Malaysia time) · All tests used live ILMU AI + live Firebase with fictional test accounts.

## Reported problems — root causes and fixes

| Problem | Root cause | Fix | Files |
|---|---|---|---|
| A. Past date → "did you mean 2027?" | ISO-form dates always flagged `yearInvented` when past; explicit years in ISO were indistinguishable from rolled dates | ISO dates carry explicit years — past ISO dates now return normally and the dispatcher explains "already passed" | appointmentTools.js, actionDispatcher.js |
| B. Infinite clarification loop | taskContext re-injected the invalid `requestedDate` every turn; no answer-interpretation state | `yearClarification` state stores the asked question; resolution interprets yes/year/no; inheritance blocked while clarifying | ai.js |
| C. Availability intent blocked | Stale date re-injection + no availability-question detection | `asksAvailabilityQuestion()` clears inherited dates and routes to availability retrieval | ai.js |
| D. Wrong availability card | Period-only proposals rendered as "Requested time unavailable" | New `options` card kind with selectable time buttons | ReceptionistPage.jsx |
| E. Spoken times unrecognized | Parser lacked "nine thirty", "half past nine", "quarter to ten", "9.30", filler phrases, meridiem preservation | Extended parseTimeToHHmm with word numbers, half/quarter phrases, filler stripping, meridiem capture | appointmentTools.js |
| F. Two-click voice activation | Mic button refused when consent not granted | Mic press grants consent, unlocks audio, starts listening in one gesture | ReceptionistPage.jsx |
| G. "Action failed" cards | Clarifications returned `action: {error}` | Clarifications return `action: null` — rendered as normal bubbles | ai.js, ReceptionistPage.jsx |

## Live demonstration scorecard (browser + live backend + Firestore)

| # | Demonstration | First attempt | Failure found | Fix | Retest | Status |
|---|---|---|---|---|---|---|
| 1 | Natural booking ("Tomorrow morning can ah?" → selectable times → tap 09:30 → confirm) | FAIL (period card showed unavailable) | Card classification | options card + selectable buttons | PASS | FIXED AND PASS |
| 2 | Booking verified in Firestore (CL-PULNKL, correct patient/doctor/date/time) | PASS | — | — | — | PASS |
| 3 | Availability intent ("What day I can meet doctor?" after past-date error) | FAIL (stale date error repeated) | Inheritance re-injection + no availability detection | asksAvailabilityQuestion + fresh-date guard | PASS | FIXED AND PASS |
| 4 | Explicit past date ("Book December 5 at 10 AM, 2026") | FAIL (asked "did you mean 2027?") | ISO yearInvented flag | ISO branch returns explicit year | PASS | FIXED AND PASS |
| 5 | Spoken time ("I want nine thirty AM tomorrow") | PASS (after parse fix) | — | — | — | PASS |
| 6 | Correction ("actually ten thirty") + no-execution ("wait, don't book yet") | PASS | — | — | — | PASS |
| 7 | Task switch to queue (real queue data returned) | PASS | — | — | — | PASS |
| 8 | Year clarification: "yes" accepts proposal / "2026" corrects / "no" re-asks | FAIL (loop) | Stale re-injection + no state | yearClarification resolution | PASS | FIXED AND PASS |
| 9 | Confirmation safety: "yes, please" books only the exact staged proposal; replay prevented | PASS (nonce validation) | — | — | — | PASS |
| 10 | Navigation intent ("where is the pharmacy?") | PASS (answer from demo map) | — | — | — | PASS |
| 11 | Human Assistance intent routing | PASS | — | — | — | PASS |
| 12 | Multilingual UI (Mandarin booking flow verified live) | PASS | — | — | — | PASS |
| 13 | One-click microphone (code-verified; needs physical mic test) | — | — | — | — | MANUAL VERIFICATION REQUIRED |
| 14 | Continuous voice conversation | — | — | — | — | MANUAL VERIFICATION REQUIRED |
| 15 | Scanner multilingual extraction (verified separately on 4 language cards) | PASS | — | — | — | PASS |
| 16 | Family Bridge permission decisions (verified via testFinalWorkflows 38/38) | PASS | — | — | — | PASS |
| 17 | Rescheduling (testAgenticReschedule 21/21 + testConsistency covers corrections) | PASS | — | — | — | PASS |
| 18 | Cancellation safety (nonce replay + "don't book it" verified) | PASS | — | — | — | PASS |

## Regression battery (final run)

testNavigation 19/19 · testHardeningV2 52/52 · testNotifications 27/27 · testThreads 23/23 · testDoctorSelection 7/7 · testIntegrationLive 39/39 · testFinalWorkflows 38/38 · testYearClarification 9/9 · testHardening 18/18 · testConsistency 17/17 (assertions made proposal-relative — documented) · testAgenticReschedule 21/21. Production build ✓.

## Multi-platform contributions (actual)

- **ILMUcode**: all root-cause investigation, fixes, suites, browser demos, Git.
- **Claude Code**: verified turn-direction arithmetic (east→north = left with screen-y-down coordinates), floor-plan bounds, reverse-route mirroring; security review of transaction paths.
- **Kilo Code**: flagged touch-target sizes, contrast, missing step indicator/progress — addressed in guided navigation UI.
- **ILMU AI APIs**: all live NLU/ASR/TTS/Vision calls above.

## Remaining limitations

- Physical microphone/speaker/camera testing requires your participation (mic one-click flow is code-verified only).
- Availability-question detection is keyword-assisted + LLM-primary; unusual phrasings may fall to the LLM's general handling.
- Queue notifications are pull-triggered (evaluated on queue-status reads and admin progression).
- Admin Reports/Settings pages remain demo placeholders (Phase 9).
- "half past two" without morning/afternoon context resolves to 02:30 (defensible default).

## Manual verification checklist

1. Receptionist → press 🎙️ once (no Enable Voice click) → speak "book an appointment tomorrow morning" → verify listening indicator → transcript → spoken reply.
2. Say "nine thirty AM" → verify proposal card 09:30 → say "yes, please" → verify booked card + reference.
3. Say "Book December 5 2026" → verify "already passed" (no year question).
4. Check Bookings page shows the appointment; cancel it; verify status.
5. Test 🐢 slow speech, 🔁 repeat, continuous mode on/off, leaving the page stops the mic.
