// Direct ILMU TTS API test — checks status, error, credits, content-type, audio validity
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const KEY = process.env.ILMU_AI_API_KEY;
const BASE = process.env.ILMU_AI_API_URL || 'https://api.ilmu.ai/v1';

(async () => {
  console.log('key present:', Boolean(KEY), '| length:', (KEY || '').length);

  // 1. TTS request
  const r = await fetch(`${BASE}/audio/speech`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({ model: 'ilmu-tts-v2.1', input: 'Hello, testing.', voice: 'voice_1', response_format: 'wav' }),
  });
  const buf = Buffer.from(await r.arrayBuffer());
  console.log('TTS status:', r.status);
  console.log('content-type:', r.headers.get('content-type'));
  console.log('bytes:', buf.length);
  if (r.status !== 200) console.log('body:', buf.toString('utf8').slice(0, 300));
  else console.log('valid audio:', buf.length > 1000);

  // 2. Rate limit headers
  console.log('x-ratelimit-remaining:', r.headers.get('x-ratelimit-remaining'));
  console.log('retry-after:', r.headers.get('retry-after'));
  process.exit(0);
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
