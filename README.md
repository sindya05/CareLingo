# CareLingo — Intelligent Healthcare Accessibility Platform

**Healthcare begins with your voice.**

CareLingo lets elderly patients access healthcare through natural voice conversations — booking appointments, tracking digital queues, scanning appointment cards, and navigating hospitals, in English, Bahasa Melayu, Tamil and Mandarin.

Built for the ILMUcode Jom Bina Hackathon 2026.

## Tech Stack

- **Frontend:** React + Vite (`client/`)
- **Backend:** Node.js + Express (`server/`)
- **Database/Auth:** Firebase Authentication + Firestore (Phase 3 — implemented)
- **AI:** ILMU AI API — real integration (Phase 4 — implemented, see [docs/AI.md](docs/AI.md))
- **Voice:** ILMU TTS/ASR (ilmu-tts-v2.1 / ilmu-asr-v4.2) primary + Web Speech fallback (Phase 4 — implemented, see [docs/AI.md](docs/AI.md))
- **OCR:** appointment card scanning (Phase 6)

## Project Structure

```
CareLingo/
├── client/                # React + Vite frontend
│   └── src/firebase/      # Firebase web SDK config (env-driven)
├── server/                # Express API backend
│   ├── firebaseAdmin.js   # Admin SDK init + ID-token verification middleware
│   └── scripts/           # createAdmin.js (admin provisioning), seedDemoData.js
├── firestore/
│   └── firestore.rules    # Firestore security rules (deploy to Firebase)
├── docs/DATABASE.md       # Firestore collections, schema & security model
├── .env.example           # environment variable template (copy to .env / client/.env)
├── ROADMAP.md             # development roadmap & progress checklist
└── package.json           # root scripts
```

## Firebase setup (Phase 3)

1. Create `client/.env` with the Firebase **web config** (from Firebase Console →
   Project settings → Your apps). Copy the `VITE_FIREBASE_*` lines from `.env.example`.
2. Create root `.env` and set `FIREBASE_SERVICE_ACCOUNT_PATH` to a service-account
   JSON stored **outside this repository** (Firebase Console → Service accounts).
3. Deploy the security rules: paste `firestore/firestore.rules` into
   Firebase Console → Firestore → Rules → Publish (or use Firebase CLI).
4. Seed demo data: `npm run seed:demo`
5. Create an administrator: `npm run create:admin -- "Admin Name" admin@example.com "StrongPass123"`

Without steps 1–2 the app still runs in clearly-labelled **demo mode** (local
session, no Firebase calls) so the UI remains testable.

## Getting Started

Prerequisites: Node.js 18+ (built with Node 24).

```bash
# 1. Start the backend (port 5000)
npm run dev:server

# 2. In a second terminal, start the frontend (port 5173)
npm run dev:client
```

Open **http://localhost:5173** in your browser.

### Previewing the three portals

| Portal | URL | Notes |
|---|---|---|
| Patient | `http://localhost:5173/#/` | Splash → language → login → home. Bottom-nav for mobile. |
| Family | `http://localhost:5173/#/family` | Real caregiver portal (Phase 7) — link by invitation code, manage appointments, queue, help requests. |
| Clinic Admin | `http://localhost:5173/#/admin` | Sidebar dashboard with demo statistics. |

All portal data is **clearly labelled demonstration data** — the AI replies are scripted,
OCR is simulated, and nothing is persisted yet. Firebase and real AI integration begin in
Phase 3–4.

## Development Status

See [ROADMAP.md](ROADMAP.md) for the full phase-by-phase checklist.

- ✅ Phase 1 — Project initialisation and architecture
- ✅ Phase 2 — Design system and three portal interfaces (patient / family / clinic admin)
- ✅ Phase 3 — Firebase authentication, Firestore database and role-based security
- ✅ Phase 4 — ILMU AI virtual receptionist, multilingual voice and intent recognition
- ✅ Phase 5 — Agentic conversational booking, appointments and digital queue (Firestore)
- ✅ Phase 6 — Appointment card scanner (ILMU Vision)
- ✅ Phase 7 — Family Bridge (consent-first caregiver linking, docs/FAMILY_BRIDGE.md)
- ⬜ Phase 8 — Hospital Voice Navigator
- ⬜ Phase 9 — Clinic admin, notifications, security
- ⬜ Phase 10 — Testing, GitHub, deployment

## Notes

- Never commit `.env` files or API keys. All secrets stay server-side.
- Demonstration data is clearly labelled during development — no fake bookings or simulated AI presented as real.
- The AI will not diagnose illnesses or prescribe medication.

## Security review (Phase 3)

### npm advisories — assessed, not fixed by downgrade

The client `firebase` package reports 4 high-severity advisories via `@grpc/grpc-js`
(a Firestore transitive dependency). Both flagged issues concern gRPC **server** behaviour
(mTLS certificate authorization in `getAuthContext`, and error text forwarded in gRPC
status messages). CareLingo runs **no gRPC server**: the browser SDK communicates over
HTTP/WebChannel, and the Express backend only makes outbound calls to Google.
The only available "fix" is a major downgrade to firebase v9, which would break the SDK
APIs used throughout the app. **Assessed as not exploitable in this codebase** — revisit
when Google ships an in-range patch. Run `npm audit --omit=dev` in `client/` to re-check.

### firebase-admin v14 deprecation / migration notes

- `admin.credential.cert()` → `admin.cert()` (top-level export) — handled with a
  compatibility shim in `server/firebaseAdmin.js`.
- `admin.auth()` / `admin.firestore()` → `getAuth()` / `getFirestore()` from
  `firebase-admin/auth` and `firebase-admin/firestore` — used throughout.
- Google auth library logs: *"The `credentials` option is deprecated. Please use the
  `auth` object constructor instead."* — emitted inside google-auth-library when the
  Admin SDK initialises from a service account JSON. Harmless and outside our code;
  expected to disappear in a future library update. No action taken.

### Credential handling

- Service account JSON lives outside the repository (`C:\Users\user\.secrets\`);
  the path is referenced via `FIREBASE_SERVICE_ACCOUNT_PATH` in the git-ignored root `.env`.
- `serviceAccountKey*.json`, `*.pem`, and `client/.env` are git-ignored (verified with
  `git check-ignore`). Administrator passwords are entered through a masked stdin prompt
  (`npm run create:admin`) and never stored in files or shell history by this project.
