# CareLingo — Intelligent Healthcare Accessibility Platform

**Healthcare begins with your voice.**

CareLingo lets elderly patients access healthcare through natural voice conversations — booking appointments, tracking digital queues, scanning appointment cards, and navigating hospitals, in English, Bahasa Melayu, Tamil and Mandarin.

Built for the ILMUcode Jom Bina Hackathon 2026.

## Tech Stack

- **Frontend:** React + Vite (`client/`)
- **Backend:** Node.js + Express (`server/`)
- **Database/Auth:** Firebase Authentication + Firestore (Phase 3)
- **AI:** ILMU AI API for intent recognition (Phase 4)
- **Voice:** Speech-to-text / text-to-speech (Phase 4)
- **OCR:** appointment card scanning (Phase 6)

## Project Structure

```
CareLingo/
├── client/       # React + Vite frontend
│   └── src/
├── server/       # Express API backend
│   └── index.js  # currently: health check endpoint
├── .env.example  # environment variable template (copy to .env)
├── ROADMAP.md    # development roadmap & progress checklist
└── package.json  # root scripts
```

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
- ⬜ Phase 3 — Authentication, Firebase and database structure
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
