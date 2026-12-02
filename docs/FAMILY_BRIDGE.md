# Phase 7 — Family Bridge

The Family Bridge connects an elderly patient with family caregivers through **consent-first,
server-validated linking**. The patient always stays in control: nothing is visible to a
caregiver until the patient approves the link AND grants explicit permissions.

## Architecture

```
Patient app (voice-first)                Family portal (caregiver)
├─ FamilyBridgePage                      ├─ FamilyPatients (redeem code)
│   ├─ generate invitation code          ├─ FamilyDashboard (linked patients)
│   ├─ approve/reject requests           ├─ FamilyAppointments (view/book/move/cancel, queue)
│   ├─ grant permissions                 ├─ FamilyPermissions (read-only view of grants)
│   └─ request family assistance         └─ FamilyNotifications (live Firestore stream)
        │                                        │
        ▼ REST /api/family/* (Firebase ID token) ▼
        Server (familyBridgeTools.js) — verifies link + permission on EVERY call,
        writes audit logs to familyActivityLogs, notifies the patient.
```

The client can never write to `familyLinks`, `familyInvitations`,
`assistanceRequests`, or `familyActivityLogs` directly — Firestore rules deny all
client writes; the backend (Admin SDK) is the only writer.

## Consent flow

1. **Patient** taps *Show my invitation code* → 8-character code, valid 15 minutes, single-use.
2. **Caregiver** enters the code + relationship in *Patients* → server transaction marks the
   invitation used and creates a `familyLinks` doc with `status: 'pending'`, empty permissions.
3. **Patient** sees *Waiting for your approval* → Allow / No. Only the patient can change
   status (`active` / `rejected` / `revoked`); caregivers are rejected by ownership checks.
4. **Patient** grants permissions per caregiver via checkboxes.
5. Caregiver actions are checked against the **active link + granular permission** on every
   request (`checkCaregiverPermission`), then executed server-side.

## Permissions (grantable by the patient)

| Permission | Enables |
|---|---|
| `view_appointments` | See upcoming + past appointments |
| `view_appointment_history` | Full history access |
| `book_appointments` | Book for the patient (slot-transaction safe) |
| `reschedule_appointments` | Move an appointment |
| `cancel_appointments` | Cancel an appointment |
| `view_queue` | See live queue number / serving number |
| `view_scanned_appointments` | See scanned external appointment cards |
| `manage_reminders` / `receive_reminders` / `receive_queue_updates` | Reminder/alert features |
| `receive_assistance_requests` | Receive the patient's help requests |

## Assistance requests

Patient picks a help type (booking, understanding a card, managing a visit, transport,
"contact me", other) + optional message. Caregivers with `receive_assistance_requests` are
notified; the lifecycle is `pending → acknowledged → in_progress → completed` (or
`cancelled` by the patient). Voice path: "tell my family I need help" triggers intent
`family_assistance`; "what can my family see?" triggers `get_family_members` — both are
backend-executed tools; the LLM never invents the result.

## Security invariants (verified by E2E)

- Unauthenticated requests → 401.
- Invitation codes: unknown / expired / reused codes rejected; single-use enforced in a transaction.
- No access before patient approval (`no_active_link`).
- No data access without the matching permission (`permission_denied`).
- Caregiver cannot self-approve, cannot grant/escalate permissions, cannot alter status.
- Invalid statuses/types rejected (whitelist validation).
- After revoke, all caregiver access is denied again.
- Every caregiver write writes an audit entry to `familyActivityLogs` and notifies the patient.
- Bookings are marked `bookingSource: 'family_bridge'`, `createdBy: <caregiverUid>` and reuse
  the same transactional slot check as self-booking (no double-booking).

## Firestore collections (Phase 7)

| Collection | Client read | Client write |
|---|---|---|
| `familyLinks` | parties + admin only | **deny all** (backend only); patient may delete own link |
| `familyInvitations` | creator only | **deny all** |
| `assistanceRequests` | patient / recipients | **deny all** |
| `familyActivityLogs` | deny | **deny** (audit, backend only) |

Rules also use `status == 'active'` for the linked-caregiver read paths (`users`,
`patients`, `appointments`), matching the backend's consent vocabulary.

## Endpoints (`/api/family`, all Firebase-ID-token authenticated)

| Method & path | Who | Purpose |
|---|---|---|
| POST `/invitations` | patient | Create invitation code |
| GET `/links` | patient | List pending + active links |
| PUT `/links/:id/status` | patient | Approve / reject / revoke |
| PUT `/links/:id/permissions` | patient | Grant granular permissions |
| POST `/redeem` | caregiver | Redeem code → pending link |
| GET `/patients` | caregiver | Linked patients + granted permissions |
| GET `/availability?date=` | any signed-in | Slot catalogue for the booking picker |
| GET `/patients/:uid/appointments` | caregiver (view_appointments) | Upcoming + past |
| POST `/patients/:uid/book` | caregiver (book_appointments) | Book for patient |
| PUT `/patients/:uid/appointments/:id/reschedule` | caregiver (reschedule) | Move |
| DELETE `/patients/:uid/appointments/:id` | caregiver (cancel) | Cancel |
| GET `/patients/:uid/queue` | caregiver (view_queue) | Live queue |
| GET `/patients/:uid/scanned` | caregiver (view_scanned) | Scanned cards |
| POST `/assistance` · GET `/assistance` · PUT `/assistance/:id/status` | patient / caregiver | Request lifecycle |

## Testing

```
node server/scripts/testFamilyBridge.js
```
Runs a full 31-check E2E against the real Firebase project using throwaway accounts
(created and deleted in the same run — no real patient data): consent flow, permission
enforcement, booking/reschedule/cancel with audit + notification verification,
assistance lifecycle, revoke, and abuse cases. Last run: **31 passed, 0 failed**.
