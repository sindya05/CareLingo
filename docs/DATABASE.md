# CareLingo Firestore Database Structure (Phase 3)

All documents use Firestore **server timestamps** (`createdAt` / `updatedAt`).
Roles are stored only in `users/{uid}.role`; admin authority additionally uses the
custom auth claim `admin: true`, which only the backend can set.
Every seeded demo document carries `isDemoData: true`.

## Collections

### users/{uid}
| Field | Type | Notes |
|---|---|---|
| name | string | display name |
| email | string | auth email |
| role | `"patient" \| "caregiver" \| "admin"` | immutable for clients |
| preferredLanguage | `"en" \| "ms" \| "ta" \| "zh"` | optional |
| phone, age | string / number | optional |
| createdAt / updatedAt | timestamp | |

### patients/{uid}  (id = users/{uid})
`userId, name, preferredLanguage, phone, age, createdAt`
Readable by the patient, admins, and approved linked caregivers.

### caregivers/{uid}
`userId, name, createdAt`

### familyLinks/{caregiverUid_patientUid}
`caregiverUid, patientUid, status: "pending" | "active" | "rejected" | "revoked", relationship?, permissions{}, createdAt`
Only the **patient** may set status (consent gate). Caregivers gain patient
read access only while status = `active`.

### clinics/{clinicId}
`name, address, phone, isDemoData, createdAt`

### doctors/{doctorId}
`clinicId, name, department, workingDays[], workingHours, active, isDemoData, createdAt`

### appointmentSlots/{doctorId}
`doctorId, clinicId, slotTimes[], capacityPerSlot, isDemoData, createdAt`
(Phase 5 will move to per-date slot documents with transactional booking.)

### appointments/{apptId}   *(written from Phase 5)*
`patientUid, clinicId, doctorId, date (YYYY-MM-DD), time (HH:mm), status: "confirmed" | "cancelled" | "completed", source: "voice" | "manual" | "family", createdAt, updatedAt`
Create requires `patientUid == auth.uid` and `status == "confirmed"`.
Duplicate/conflict prevention lands in Phase 5 with backend transactions.

### scannedAppointments/{scanId}
`ownerUid, hospital, date, time, department, doctor?, imageUrl?, source: "camera" | "upload", isExternalRecord: true, reminder?, createdAt`
Marked as externally issued records — never CareLingo bookings.

### queues/{clinicId_date}
`clinicId, date, currentServing, lastNumber, entries[], isDemoData, createdAt`
Real-time sync via Firestore snapshots (Phase 5). Client writes admin-only.

### notifications/{notifId}
`recipientUid, type, title, body, read, appointmentRef?, createdAt`
Created by admins/system; recipients may mark read or delete their own.

### hospitalMaps/{mapId}
`name, isDemoData, createdAt`

### navigationLocations/{mapId_locationId}
`mapId, locationId, name, position {x,y,w,h}, connections[], isDemoData, createdAt`

### administrators/{uid}   *(mirror of Auth users with admin claim)*
`name, email, createdAt` — written **only** by the Admin SDK
(`server/scripts/createAdmin.js`); client writes are denied.

## Required indexes

Phase 3 queries are single-document / single-collection reads, so no composite
indexes are required yet. Phase 5 will need (created automatically by the
Firebase console link when a query first runs):

- `appointments`: composite (patientUid ASC, date ASC)
- `appointments`: composite (clinicId ASC, date ASC, status ASC)
- `notifications`: composite (recipientUid ASC, createdAt DESC)
- `queues`: single-field (clinicId ASC, date DESC) — automatic

## Family Bridge & Clinic Assistance collections (Phase 7+)

### familyInvitations/{invId}
`code, patientUid, status: "pending", expiresAt, used, usedBy?, usedAt?` — single-use,
15-minute expiry; created and consumed only by the backend.

### assistanceRequests/{reqId}
`patientUid, recipients[], type, message, status: "pending" | "acknowledged" | "in_progress" |
"completed" | "cancelled", response?, createdAt` — created/updated only by the backend.
Subcollections:
- `messages/{msgId}`: `senderUid, senderRole, senderName, text, translation?, language,
  readBy[], legacy?` — backend-only writes.
- `permissionRequests/{prId}`: `caregiverUid, operation, status: "pending" | "approved" |
  "declined", createdAt, respondedAt?` — approval is transactional (single-decision).
- `temporaryPermissions/{caregiverUid_operation}`: `caregiverUid, operation,
  status: "active" | "used" | "expired" | "revoked", grantedAt, expiresAt, usedAt?`.
  Duration: default 24h, server-capped at 72h; booking permissions are SINGLE-USE and
  consumed atomically inside the booking transaction.

### clinicAssistanceRequests/{reqId} (Human Assistance)
`patientUid, patientName, category, message, language, status, assignedStaffUid?,
assignedStaffName?, createdAt` + `messages/{msgId}`, `temporaryPermissions/*`,
`audit/{auditId}` subcollections. Staff are gated on the `admin:true` custom claim;
acceptance is transactional (no double-assign).

### callbackRequests/{cbId}, staffAvailability/{uid}, clinicContactSettings/{id}
Callback queue, staff presence, and clinic contact details — backend-managed.

### taskContext/{uid}
Per-user conversation task context (30-minute TTL), best-effort; never authorises writes.

### familyActivityLogs/{logId}
Append-only audit trail for caregiver actions on patient data. Client read/write: denied.

## Appointment booking rules (per-doctor model)

- A doctor+date+time pair is the booking resource: two doctors MAY see patients at the
  same time; the same doctor cannot be double-booked.
- A patient cannot hold two confirmed appointments at the same date+time.
- All rules are enforced inside the booking/rescheduling transaction (works across
  multiple server instances); availability pre-checks use the identical model.
- Impossible calendar dates (e.g. Feb 30, non-leap Feb 29) are rejected at parse time.

## Security model summary

1. Frontend route guards = UX only. Real enforcement = these rules + backend ID-token verification (`server/firebaseAdmin.js`).
2. Self-registration can create only `patient` or `caregiver` roles; `users` update rules forbid touching `role/uid/email`.
3. Admin custom claim `admin:true` is set exclusively by `server/scripts/createAdmin.js`.
4. Caregiver access to patient data requires an `active` familyLink approved by the patient.
5. Unknown collections are denied by the catch-all rule.
