// Handover smoke test (init admin first).
require('dotenv').config({ path: 'client/.env' });
require('dotenv').config();
(async () => {
  try {
    require('../firebaseAdmin').initAdmin();
    const { dispatch } = require('../services/actionDispatcher');
    const r = await dispatch({ uid: '9vUklljvX6R1ZYspR0Ddg2EL8162', intent: 'request_human_handover', entities: {} });
    console.log('RESULT:', JSON.stringify(r));
  } catch (e) {
    console.error('THREW:', e.message);
  }
  process.exit(0);
})();
