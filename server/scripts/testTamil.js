// Temporary prompt-tuning test for Tamil "எனக்கு மருந்து எடுக்கணும்" (I need to take medicine → pharmacy)
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const { chat, buildReceptionistMessages } = require('../services/aiService');

(async () => {
  const r = await chat({
    messages: buildReceptionistMessages({ history: [], userMessage: 'எனக்கு மருந்து எடுக்கணும்', language: 'ta', patientName: 'Test' }),
    userId: 'prompt-test',
  });
  console.log('intent:', r.intent, '| dest:', JSON.stringify(r.entities.destination));
  console.log('reply:', r.reply);
  process.exit(0);
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
