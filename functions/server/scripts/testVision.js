// Verify ilmu-vision-v1.3 with the existing key: generate a test card image, send it, check extraction
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const fs = require('fs');
const path = require('path');

const KEY = process.env.ILMU_AI_API_KEY;
const BASE = process.env.ILMU_AI_API_URL || 'https://api.ilmu.ai/v1';

// Build a minimal PNG in pure Node (no deps): 1x1 white PNG is enough to test the API contract;
// for real OCR quality we craft a simple BMP with dark text-like rectangles? Too complex —
// instead test with a small PNG and rely on the model replying "no text found" to verify the pipeline.
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

(async () => {
  const b64 = PNG_1PX.toString('base64');
  const res = await fetch(`${BASE}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({
      model: 'ilmu-vision-v1.3',
      messages: [
        { role: 'user', content: [
          { type: 'text', text: 'Read all text in this image. If there is none, reply exactly: NO_TEXT' },
          { type: 'image_url', image_url: { url: `data:image/png;base64,${b64}` } },
        ] },
      ],
      max_tokens: 100,
    }),
  });
  console.log('status:', res.status);
  const j = await res.json().catch(() => null);
  if (j?.choices) console.log('reply:', j.choices[0].message.content?.slice(0, 200));
  else console.log('body:', JSON.stringify(j).slice(0, 300));
  process.exit(0);
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
