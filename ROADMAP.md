# CareLingo — Development Roadmap

Last updated: Phase 7 complete.

## Phase Checklist

### Phase 1 — Project initialisation and architecture ✅
- [x] Inspect workspace and verify Node.js / npm
- [x] Scaffold Vite + React client (`client/`)
- [x] Scaffold Express backend (`server/`) with health check API
- [x] Folder structure and root scripts
- [x] `.env.example`, `.gitignore`, README, roadmap
- [x] Working landing page verifying frontend ↔ backend connection
- [x] Renamed to CareLingo; Git initialised and pushed to GitHub (main)

### Phase 2 — UI, navigation and three portal layouts ✅
- [x] Design system (teal/blue palette, rounded cards, animations, reusable CSS components)
- [x] CareLingo logo and branding
- [x] Patient portal: splash, language select (native scripts), login/register, home, receptionist, booking, queue, scanner, navigator, appointments, notifications, profile, family bridge, help
- [x] AI Virtual Receptionist signature interface: animated avatar (blink/talk/think/listen states), voice waveform, mic button, conversation log, text input, repeat/slow-speech controls — scripted demo replies, clearly labelled
- [x] Smart Scanner interface: camera frame, scan animation, editable extraction, history — OCR simulated
- [x] Digital Queue interface: large numbers, progress bar, check-in flow
- [x] Family Bridge patient view + full Family portal (dashboard, patients, appointments, notifications, permissions)
- [x] Hospital Voice Navigator: interactive demo floor plan (SVG), working BFS route calculation, step-by-step instructions in 4 languages, large arrows, staff assist button
- [x] Clinic admin portal: sidebar layout, dashboard with chart, patients, doctors, appointments, working demo queue (call next/skip/complete), schedules, maps, reports, settings
- [x] React Router navigation across all 27 routes — all links verified working
- [x] Responsive layouts (mobile bottom nav, collapsible admin sidebar)
- [ ] Backend persistence of any portal data (Phase 3+)

### Phase 3 — Authentication, Firebase and database structure ✅
- [x] Firebase web SDK (client) + Admin SDK (server), env-driven config, graceful demo mode
- [x] Auth for all roles: patient/caregiver register + login + logout + password reset; separate admin login
- [x] Persistent sessions (Firebase persistence / local demo session)
- [x] Protected routes with role checks (patient / caregiver / admin portals)
- [x] Admin privilege via server-set custom claim; admin login verified through backend ID-token check; no self-registration
- [x] Firestore schema for all 14 collections (docs/DATABASE.md)
- [x] Firestore security rules: role immutability, consent-gated caregiver access, admin-only writes, default deny
- [x] Profile persistence (name, phone, preferred language) with whitelisted client updates
- [x] Demo seed script (fictional clinic, doctors, slots, map, queue) + createAdmin script
- [x] Backend verify-admin endpoint + protected-ping endpoint (verifyAuth middleware)
- [x] Service account stored outside repo; masked-password admin provisioning (interactive prompt)
- [x] Admin account created & verified: dashboard access, admin-only sub-pages, patient/family portals blocked
- [x] Demo data seeded & verified: clinics(1), doctors(4), appointmentSlots(4), hospitalMaps(1), navigationLocations(8), queues(1)
- [x] firebase-admin v14 migration (cert/getAuth/getFirestore), Vite /api proxy, token force-refresh on claim race
- [x] npm advisory risk assessment documented (gRPC advisories not exploitable here)
- [ ] Real-data booking/queue writes (Phase 5)

### Phase 4 — AI virtual receptionist and voice services ✅
- [x] Official ILMU AI API integrated server-side (ilmu-mini-v3.3, OpenAI-compatible)
- [x] Reusable AI service module: timeout, error mapping, JSON validation, intent allow-list
- [x] POST /api/ai/receptionist: Firebase token auth, 10 req/min/user rate limit, input validation
- [x] Safety prompt: no diagnosis/prescription, 999 emergency guidance, no invented data
- [x] Intent recognition: 21 intents incl. booking/queue/navigation/language/repeat/human help
- [x] Entity extraction: date, timePreference, doctor, destination, language
- [x] Multilingual: EN/MS/TA/ZH + mixed-language + informal — 16/16 automated cases pass
- [x] Conversation context (last 10 turns), follow-ups, clarification-on-ambiguity
- [x] ILMU ASR (ilmu-asr-v4.2) primary via MediaRecorder (cross-browser, dynamic format) + Web Speech fallback; consent gate; review-before-send; size/duration limits
- [x] ILMU TTS (ilmu-tts-v2.1) primary (all 4 languages incl. Tamil audio) + Web Speech fallback; speed clamped to official 0.8–1.2; repeat/pause/stop; overlap prevention
- [x] HTTP 402 out-of-credit handling with graceful text-mode degradation
- [x] Tamil quick-action buttons (ASR unreliable for Tamil — documented)
- [x] Tamil recognition: Web Speech ta-IN is primary when browser-supported (auto-selected on language change); ILMU ASR remains for en/ms/zh; active engine shown in UI; Whisper self-hosting documented as future option (not integrated — awaiting approval)
- [x] Avatar states driven by real activity (listening/thinking/speaking/error)
- [x] Navigation intents wired to existing routes; Phase 5 actions clearly announced as not yet functional
- [x] Language switching tears down voice sessions immediately (mic/recorder/state/stale requests); mic start verification with retry; playback interruption; consecutive recordings verified
- [x] docs/AI.md — architecture, safety, language results, limitations
- [ ] Voice recordings are never stored (browser processes audio in memory) — confirmed by design
- [ ] Appointment booking via voice executes real transactions (Phase 5)

### Phase 5 — Appointments and digital queue ✅ (agentic conversational core)
- [x] Action tools module: getAvailableClinics/Doctors, checkAppointmentAvailability, bookAppointment, getMyAppointments, rescheduleAppointment, cancelAppointment, checkInPatient, getQueueStatus, getPatientsAhead — all server-side, ownership-checked, transactional
- [x] Action dispatcher + agentic receptionist: AI names an action, backend executes; booking flow = availability check → proposal → explicit confirmation → transactional booking → real reference (CL-XXXXXX)
- [x] Never redirects for actionable tasks; booking/cancel/reschedule/queue/check-in completed in-chat with confirmation cards
- [x] Server-remembered pending proposals (immune to model re-invention); duplicate booking prevention; past-date normalisation (LLM year invention handled)
- [x] Real alternative slots offered when requested time unavailable
- [x] Conversation confirmation flow works in all languages (same intent path)
- [x] MyAppointments + Queue pages read live Firestore (onSnapshot)
- [x] E2E verified live: booking proposal → confirmation (CL-W75MQR), appointments list, check-in, queue status, cancel with confirmation — via API + browser UI

### Phase 7 — Family Bridge ✅
- [x] Consent-first linking: patient-generated single-use invitation codes (8 chars, 15-min expiry, transaction-validated redemption)
- [x] Patient approval gate: caregiver sees nothing until the patient approves; only the patient can approve/reject/revoke
- [x] Granular permission model (11 permissions) granted by the patient per caregiver; enforced server-side on every request
- [x] Caregiver portal: link patient by code, dashboard of linked patients, appointments view, remote booking with live availability, reschedule, cancel, queue monitoring — all ownership/permission-checked
- [x] Assistance request lifecycle (6 types): pending → acknowledged → in_progress → completed; patient voice path ("tell my family I need help") via family_assistance + get_family_members AI intents
- [x] Audit trail (familyActivityLogs, backend-only) + patient notifications on every caregiver action; bookings marked bookingSource=family_bridge
- [x] Firestore rules: client writes to familyLinks/familyInvitations/assistanceRequests/familyActivityLogs fully denied (backend-only), reads restricted to parties
- [x] Live patient & caregiver notification pages (real-time Firestore onSnapshot)
- [x] E2E suite: 31/31 checks passed against real Firebase (throwaway accounts, auto-cleaned) — server/scripts/testFamilyBridge.js; docs/FAMILY_BRIDGE.md
- [ ] Browser push notifications (Phase 9)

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
