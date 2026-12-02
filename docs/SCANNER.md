# CareLingo Smart Appointment Card Scanner (Phase 6)

## Overview

Elderly patients photograph a physical hospital appointment card and CareLingo extracts the
appointment details using the **ILMU Vision model (`ilmu-vision-v1.3`)** — the same API key and
backend as the chat service. Extracted fields are reviewed/corrected by the patient, then saved
to Firestore as an **externally issued appointment** (never a CareLingo booking).

## Architecture

```
Browser                            Express backend                    ILMU Vision API
───────                            ───────────────                    ───────────────
Camera / gallery file
  → prepareImage(): canvas
    downscale ≤1600px, JPEG 0.85   POST /api/scanner/extract
  → Blob (memory only) ─────────►  verify Firebase ID token
                                    rate limit, 8 MB / mime checks
                                    base64 in JSON message ────────►  ilmu-vision-v1.3
                                    parse + validate JSON ◄─────────  structured JSON
Review card (edit/confirm)
  → saveScannedAppointment() ───►  POST /api/scanner/appointments
                                    Firestore scannedAppointments ◄─ (owner = patient)
```

- API key stays server-side. Images exist **only in memory** and are never written to disk,
  Firestore, or logs. Card photos are never stored — only the fields the patient confirms.
- Consent card shown before first use (same pattern as microphone consent).

## Extraction format

The vision model returns strict JSON with `foundText`, `quality` (good/blurry/dark/unreadable),
`qualityNote`, and per-field values plus per-field `confidence`. The backend validates the shape,
trims values to 300 chars, and only accepts the fixed field list — the model cannot inject
arbitrary keys. Fields: hospitalName, patientName, date, time, department, doctorName, reference,
room, address, instructions, handwritten, languages.

Rules enforced in the prompt: copy text exactly as written (no translation/correction/invention);
`null` for absent fields; date ambiguity copied verbatim; no medical interpretation of the
department.

## Image preprocessing (client-side, in `prepareImage`)

- Orientation: the browser decodes EXIF-aware via `createImageBitmap`.
- Resizing: longest edge ≤1600 px.
- Compression: JPEG quality 0.85 (typical card photo ≈ 200–500 KB).
- The original image stays visible during review; retake/replace available at every step.
- Guidance returned to the patient when the model reports blurry/dark/unreadable cards.

## Supported languages

The vision model reads printed text in English, Bahasa Melayu, Tamil, Mandarin and mixed-language
cards (multilingual model). Handwritten recognition is supported by the model but **quality is not
guaranteed** — handwritten content is extracted into its own `handwritten` field and marked for
patient review; we do not claim reliable handwriting recognition. Every non-high-confidence field
is flagged ⚠ in the review UI.

## Review & correction

- Original image shown beside extracted fields.
- Uncertain/missing fields flagged with text ⚠ (not colour alone).
- Every field editable; nothing saved until "Confirm & save".
- Read-aloud per field and full summary (ILMU TTS), repeat, slow, stop — natural sentences,
  not raw JSON.

## Translation

Uses the existing ILMU chat integration conceptually — the model prompt already copies values
verbatim; the review screen shows original card text alongside the confirmed structured fields.
Field *values* (names, references, dates, room numbers) are never rewritten by translation; only
descriptions/instructions may be re-phrased, and only on explicit request (Phase 9 refinement).

## Voice read-aloud

ILMU TTS via `useCareLingoTts` — same stop/pause/slow/repeat controls as the receptionist; starting
a scan or read-aloud cancels any receptionist playback so audio never overlaps.

## Firestore: `scannedAppointments`

```
{
  ownerUid, hospitalName, patientName, date (as written), confirmedDateIso (YYYY-MM-DD
  when confirmed), time, department, doctorName, reference, room, address, instructions,
  handwritten, rawText (≤2000 chars), languages[], reminder (none|week_before|day_before|
  hours_2_before|custom), source (camera_or_upload | ai_conversation),
  isExternalAppointment: true, status: 'active', createdAt, updatedAt
}
```

- Security rules: `ownerUid == request.auth.uid` for all access (see firestore.rules —
  scannedAppointments match block). Cross-patient access is impossible.
- `isExternalAppointment: true` distinguishes scans from CareLingo bookings; scanning never
  reserves a slot or queue number.
- **No card images are stored by default.** Optional storage would require explicit consent +
  access restrictions (not implemented).
- Deletion removes the record entirely (images were never stored).

## Agentic AI integration

New intents: `get_scanned_appointments`, `read_scanned_appointment`,
`next_hospital_appointment`, `remind_scanned_appointment`. The AI retrieves real records through
the dispatcher (server-side, ownership-checked) and answers "When is my next hospital appointment?"
etc. from actual data — it never invents card details. "Scan my appointment card" opens the
scanner interface. Scanned external cards are clearly distinguished from CareLingo bookings in
every response.

## Reminders

Reminder **preferences** are stored per scanned record (week/day/2h/custom). Preference storage is
real; background notification delivery arrives in Phase 9 — the UI states this explicitly.

## API cost / quota

Vision calls bill per image against the same pay-as-you-go balance as chat/TTS/ASR (rates on the
ILMU billing dashboard). Guards: 8 MB image limit, 10 req/min rate limit, 60 s timeout. If credits
are exhausted (402) the scanner shows a friendly message and nothing is saved. No new paid services.

## Demo appointment cards

`server/scripts/demoCards/` contains fictional SVG cards used for testing:
`card-en.svg`, `card-ms.svg`, `card-bilingual.svg`, `card-ta.svg`, `card-zh.svg`,
`card-missing.svg` (missing fields), `card-handwritten.svg` (handwritten note), `card-ambiguous.svg`
(no year). All identities are fictional. Open any in a browser, screenshot, and upload to the
scanner for deterministic testing.

## Testing results (Phase 6)

| Test | Result |
|---|---|
| Vision API contract (data URL, existing key, model available) | ✅ live |
| **Live extraction of all 8 demo cards** (EN/MS/bilingual/TA/ZH/missing/handwritten/ambiguous) — hospital, date, time, dept, doctor, ref all extracted correctly | ✅ browser, live vision API |
| Image handling pipeline (PNG, 640×320 synthetic card) | ✅ live |
| Extraction endpoint auth (no token → 401) | ✅ live |
| Raw body size limit (>10 MB → 400) | ✅ live |
| Non-image mime rejection | ✅ code path, ✅ via unit |
| CRUD endpoints (save/list/update/delete) | ✅ live |
| Ownership enforcement (other patient's record → 404) | ✅ live |
| Review UI: uncertain/missing flags, edit, confirm-gate | ✅ browser |
| Read-aloud / repeat / stop (TTS) | ✅ browser |
| Reminders stored (preference only) | ✅ live |
| Agentic intents (list/read/next/open scanner) | ✅ browser |
| Cross-patient access prevention | ✅ rules + live 404 |
| Camera capture on real device | ⚠ requires physical camera — untested here |
| Blurry/dark real photos | ⚠ quality guidance implemented; human verification pending |
| Handwritten accuracy | ⚠ model supports it; marked unreliable until tested |
| 429/402 handling | ✅ code paths verified |

## Remaining limitations

- Handwritten text quality unverified — always review-flagged.
- Live vision extraction verified on all 8 demo SVG cards via browser-rendered PNGs — printed EN/MS/TA/ZH text, missing fields, handwritten card, and ambiguous date all extracted correctly.
- Reminder delivery (notifications) is Phase 9; only preferences exist now.
- Reminder delivery (notifications) is Phase 9; only preferences exist now.
- Card images never stored — if storage is later requested, it needs explicit consent + rules.
- Vision extraction of very small text or poor lighting may require retakes (guidance shown).
- No live camera in the dev environment; camera capture verified by code review only.
