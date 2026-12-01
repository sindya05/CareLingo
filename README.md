# CareLingo — Intelligent Healthcare Accessibility Platform

**Healthcare begins with your voice.**

CareLingo lets elderly patients access healthcare through natural voice conversations — booking appointments, tracking digital queues, scanning appointment cards, and navigating hospitals, in English, Bahasa Melayu, Tamil and Mandarin.

Built for the ILMUcode Jom Bina Hackathon 2026.

## Tech Stack

- **Frontend:** React + Vite (`client/`)
- **Backend:** Node.js + Express (`server/`)
- **Database/Auth:** Firebase Authentication + Firestore (Phase 3 — implemented)
- **AI:** ILMU AI API for intent recognition (Phase 4)
- **Voice:** Speech-to-text / text-to-speech (Phase 4)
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
| Family | `http://localhost:5173/#/family` | Caregiver dashboard demo. |
| Clinic Admin | `http://localhost:5173/#/admin` | Sidebar dashboard with demo statistics. |

All portal data is **clearly labelled demonstration data** — the AI replies are scripted,
OCR is simulated, and nothing is persisted yet. Firebase and real AI integration begin in
Phase 3–4.

## Development Status

See [ROADMAP.md](ROADMAP.md) for the full phase-by-phase checklist.

- ✅ Phase 1 — Project initialisation and architecture
- ✅ Phase 2 — Design system and three portal interfaces (patient / family / clinic admin)
- ✅ Phase 3 — Firebase authentication, Firestore database and role-based security
- ⬜ Phase 4 — AI virtual receptionist and voice services
- ⬜ Phase 4 — AI virtual receptionist and voice services
- ⬜ Phase 5 — Appointments and digital queue
- ⬜ Phase 6 — Appointment card scanner
- ⬜ Phase 7 — Family Bridge
- ⬜ Phase 8 — Hospital Voice Navigator
- ⬜ Phase 9 — Clinic admin, notifications, security
- ⬜ Phase 10 — Testing, GitHub, deployment

## Notes

- Never commit `.env` files or API keys. All secrets stay server-side.
- Demonstration data is clearly labelled during development — no fake bookings or simulated AI presented as real.
- The AI will not diagnose illnesses or prescribe medication.
