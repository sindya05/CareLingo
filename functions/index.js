// Cloud Functions (gen1) wrapper: serves the existing Express CareLingo API under /api.
const functions = require('firebase-functions');
const app = require('./server/index');

// Same-origin hosting (carelingo-e0bd3.web.app) plus localhost dev origins.
process.env.ALLOWED_ORIGINS = [
  'https://carelingo-e0bd3.web.app',
  'https://carelingo-e0bd3.firebaseapp.com',
  'http://localhost:5173',
  'http://localhost:4173',
].join(',');

exports.api = functions.runWith({ maxInstances: 3, memory: '512MB', timeoutSeconds: 60 }).https.onRequest(app);
