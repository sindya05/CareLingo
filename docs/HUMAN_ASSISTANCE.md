# Human Assistance — Real Human Clinic Support (Phase 8 prep)

## What this is
Human Assistance connects patients to **real clinic staff** — a human, not AI. It is
separate from the AI Receptionist (Talk page) and from Family Bridge (family members).

- Patient entry point: **Help & Human Assistance** (`#/app/help`) — 4 options:
  1. 💬 Live Chat — real-time staff↔patient messaging
  2. 📞 Call Clinic — `tel:` link with copy-phone fallback (no tracking; privacy notice)
  3. 📲 Request a Callback — statuses: pending → accepted → scheduled → completed /
     unable_to_reach / cancelled; single active callback per patient
  4. 📋 My History — past requests with final statuses
- Staff entry point: Admin portal → **Human Assistance** (`#/admin/human-assistance`)
  — availability buttons (available/busy/away/offline), summary counters, callback
  list with `tel:` link and status buttons, request list with Accept (concurrency-safe),
  conversation view, status transitions.

## Architecture
- Backend: `server/services/clinicAssistanceTools.js` + `server/routes/clinicAssistance.js`
  (mounted at `/api/clinic-assistance`). All writes go through the backend; Firestore
  rules deny client writes to these collections.
- Collections: `clinicAssistanceRequests` (+ `messages/`, `audit/` subcollections),
  `callbackRequests`, `staffAvailability`, `clinicContactSettings`.
- Security: patients read only their own docs (`patientUid == auth.uid`); staff need
  the server-assigned `admin: true` custom claim. List queries must filter on
  `patientUid` (rules prove access from the doc itself — see HelpPage messages query).
- **Concurrency-safe accept**: `acceptLiveRequest` runs a transaction that re-checks
  `assignedStaffUid`; a second staff member gets `already_assigned` (409).
- **Request lifecycle** (validated server-side, audited in the `audit` subcollection):
  `pending → acknowledged → in_progress ⇄ waiting_for_patient → resolved | cancelled`
  (patients may only cancel their own request).
- **Translation**: messages keep the original text; `translation` is stored beside it.
  Staff replies are auto-translated into the patient's language (from the request's
  `patientLanguage` or the patient's latest message language). Staff UI shows
  "Original: …" under translated patient messages; patient UI shows the translation
  with a 🔊 listen button.
- **AI handover**: the AI receptionist recognises `request_human_handover` and replies
  with a deterministic template (staff availability + clinic phone + Help page pointer).

## Demo vs configured mode
- Clinic contact settings default to demo values (CareLingo Demo Clinic (KL),
  03-555 0100, Mon–Fri 8:30–18:00). Staff can edit via `PUT /api/clinic-assistance/contact`.
- "Staff available" banner on the Help page is live from `staffAvailability`
  (any staff member set to Available).

## Emergency safety
The Help page and live chat state clearly that this is **not for emergencies — call 999**.

## Environment note
`server/index.js` loads `server/.env` **and** the repo-root `.env` (AI keys and the
Firebase service-account path live there; the service-account file itself stays
outside the repo). Without the root `.env`, AI translation returns null silently.
