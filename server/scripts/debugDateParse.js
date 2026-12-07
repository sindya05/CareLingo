// Dispatcher repro: year_unclear on past ISO date
require('dotenv').config({ path: '../../client/.env' });
require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });
(async () => {
  require('../firebaseAdmin').initAdmin();
  const { dispatch } = require('../services/actionDispatcher');
  const r = await dispatch({ uid: 'repro2', intent: 'book_appointment', entities: { date: '2026-12-01', time: '10 AM' } });
  console.log('DISPATCH RESULT:', r.action, '| booking:', JSON.stringify(r.booking || r).slice(0, 160));
  process.exit(0);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
