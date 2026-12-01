# CareLingo — Development Roadmap

Last updated: Phase 1 complete.

## Phase Checklist

### Phase 1 — Project initialisation and architecture ✅
- [x] Inspect workspace and verify Node.js / npm
- [x] Scaffold Vite + React client (`client/`)
- [x] Scaffold Express backend (`server/`) with health check API
- [x] Folder structure and root scripts
- [x] `.env.example`, `.gitignore`, README, roadmap
- [x] Working landing page verifying frontend ↔ backend connection
- [x] Renamed to CareLingo; Git initialised and pushed to GitHub (main)

### Phase 2 — UI, navigation and three portal layouts ⬜
- [ ] Design system (colours, typography, reusable components)
- [ ] Patient portal layout + routing (home, receptionist, booking, queue, scanner, map, profile…)
- [ ] Family portal layout + routing
- [ ] Clinic admin portal layout + routing
- [ ] Language switcher scaffold (EN / BM / TA / ZH)
- [ ] Responsive mobile-first layout
- [ ] Page transitions and loading states

### Phase 3 — Authentication, Firebase and database structure ⬜
- [ ] Firebase project setup and config
- [ ] Firestore collections: Users, Patients, Caregivers, FamilyLinks, Clinics, Doctors, AppointmentSlots, Appointments, ScannedAppointments, Queues, Notifications, HospitalMaps, NavigationLocations, Administrators
- [ ] Auth (register/login/logout) for all three roles
- [ ] Role-based access control + security rules
- [ ] Input validation and error handling

### Phase 4 — AI virtual receptionist and voice services ⬜
- [ ] Verify ILMU AI API availability / languages (do not invent endpoints)
- [ ] Speech-to-text and text-to-speech integration
- [ ] Intent recognition with multilingual / mixed-language / informal input
- [ ] Conversation context, follow-ups, confirmation flow
- [ ] Receptionist avatar with listening/thinking/speaking states
- [ ] Voice-guided navigation and read-aloud

### Phase 5 — Appointments and digital queue ⬜
- [ ] Clinic/doctor/slot selection, voice + manual booking
- [ ] Duplicate/conflict prevention (transactions)
- [ ] Reschedule / cancel / history
- [ ] Digital queue numbers, real-time sync, check-in
- [ ] Queue notifications and voice announcements

### Phase 6 — Appointment card scanner ⬜
- [ ] Camera capture / upload
- [ ] OCR extraction (hospital, date/time, department, doctor)
- [ ] Uncertain-field highlighting, manual correction, confirmation
- [ ] Read aloud, reminders, scanned card history

### Phase 7 — Family Bridge ⬜
- [ ] Caregiver registration + patient linking with consent
- [ ] Family dashboard, remote booking, queue monitoring
- [ ] Assistance requests, access revocation

### Phase 8 — Hospital Voice Navigator ⬜
- [ ] Demo hospital floor plan with interconnected locations
- [ ] Route calculation + step-by-step voice navigation
- [ ] Multilingual instructions, large directional arrows
- [ ] Staff assistance request

### Phase 9 — Clinic admin, notifications, security ⬜
- [ ] Admin dashboard with statistics and charts
- [ ] Doctor/schedule/queue management, call next patient
- [ ] Notification centre (in-app + browser)
- [ ] Security verification, data deletion

### Phase 10 — Testing, GitHub, deployment ⬜
- [ ] Multilingual and voice testing, mobile responsiveness
- [x] GitHub repository connected (sindya05/CareLingo)
- [ ] HTTPS deployment (Railway or similar)
- [ ] Documentation for elderly user testing

## Key Decisions

- **Monorepo layout:** `client/` + `server/` under one root keeps deployment (e.g. Railway) simple — one repo, one backend service.
- **Backend-first secrets:** All third-party API keys (ILMU AI, Firebase admin) will live only in the Express server via environment variables; the frontend talks to our own API.
- **Labelled demo data:** Any demonstration appointments, queues or doctors are clearly marked as demo until real clinic data exists.
