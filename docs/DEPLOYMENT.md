# CareLingo — Deployment Guide

## Required environment variables

### Backend (server) — set on the hosting platform, NEVER committed
| Variable | Purpose |
|---|---|
| `FIREBASE_SERVICE_ACCOUNT_PATH` | Absolute path to the service-account JSON (or paste JSON into a `FIREBASE_SERVICE_ACCOUNT` secret and adapt `server/firebaseAdmin.js`). Keep the file **outside the repo**. |
| `ILMU_AI_API_URL` | `https://api.ilmu.ai/v1` |
| `ILMU_AI_API_KEY` | ILMU API key (secret) |
| `ILMU_AI_MODEL` | e.g. `ilmu-mini-v3.3` |
| `ILMU_AI_VISION_MODEL` | `ilmu-vision-v1.3` (used by card scanner, check `server/services/visionService.js`) |
| `PORT` | Usually injected by the host |

### Frontend (client/.env) — Vite variables are PUBLIC by design
```
VITE_FIREBASE_API_KEY, VITE_FIREBASE_AUTH_DOMAIN, VITE_FIREBASE_PROJECT_ID,
VITE_FIREBASE_STORAGE_BUCKET, VITE_FIREBASE_MESSAGING_SENDER_ID, VITE_FIREBASE_APP_ID
```
Firebase web keys are public; security comes from Firestore rules + Authorized Domains.

## Hosting (free/affordable options)

**Frontend:** Firebase Hosting (free tier, same project — simplest), Netlify, Vercel, Cloudflare Pages.
- Build: `cd client && npm run build` → deploy `client/dist/`.
- SPA routing: add `client/dist/index.html` fallback rewrite (hash routing already avoids most issues).

**Backend:** Render free tier / Railway / Fly.io / Google Cloud Run.
- Start: `cd server && node index.js` (defaults to PORT 5000; use the host's injected PORT).
- Free tiers sleep; first request is slow. Render free tier works for a hackathon demo.

**Firestore + Auth:** existing `carelingo-e0bd3` Firebase project (Spark/free plan is sufficient).

## Configuration checklist

1. **CORS** — `server/index.js` uses `app.use(cors())` (all origins). Before production, restrict:
   `app.use(cors({ origin: ['https://your-frontend-domain'] }))`.
2. **Frontend API URL** — the client calls relative `/api/...`; on separate domains configure the
   Vite dev proxy equivalent for production (either host frontend+backend on one domain, or change
   `client/src/services/*.js` to use an absolute base URL from `import.meta.env.VITE_API_BASE`).
3. **HTTPS is mandatory** for microphone (speech recognition) and camera (card scanner) —
   Firebase Hosting, Render, Netlify etc. provide it automatically. `localhost` also works.
4. **Firebase Console → Authentication → Settings → Authorized Domains**: add the deployed frontend domain.
5. **Firestore rules**: deploy `firestore/firestore.rules` (`firebase deploy --only firestore:rules`)
   — the rules in the repo are production rules; demo data is protected by the same rules.
6. **Admin accounts**: create with `node server/scripts/createAdmin.js` (sets the `admin:true`
   custom claim). Verify the script points at the production Firebase project before running.
7. **Service account**: download from Firebase Console → Project Settings → Service Accounts.
   Do NOT commit. Set the env var on the host.

## Pre-deployment verification

- `cd client && npm run build` — must pass.
- Run the regression suites (`server/scripts/test*.js`) against a staging Firebase project or accept they run against production data with fictional accounts.
- All three portals smoke-tested manually.

## Known security limitations

- CORS is currently open — restrict before production.
- The demo clinic banner data is fictional by design.
- Queue notifications are pull-triggered (evaluated when queue status is read or admin advances the queue) — there is no background push service.
- `server/scripts/ilmu-anthropic-shim.js` is a DEV-ONLY tool (binds 127.0.0.1) and must NOT be deployed.
- Firebase web API key appears in client bundles by design; protect data via Firestore rules, not key secrecy.

## Physical microphone & camera test (manual, needs a human)

1. Open the deployed site over HTTPS in Chrome, sign in as a patient.
2. Receptionist → Enable Voice Assistant → allow microphone → press 🎙️ and speak; verify transcript appears, is reviewed before send, and the reply is spoken aloud.
3. Test 🐢 Slow speech and 🔁 Repeat; verify TTS pauses when the mic is active (no self-recording).
4. Scanner → 📷 Use camera → allow camera → point at a demo card (server/scripts/demoCards/*.png printed or on another screen) → verify extraction, review/edit, save.
