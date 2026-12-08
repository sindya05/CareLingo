// Tamil TTS + ASR round-trip verification (docs say Tamil TTS is unsupported — verify reality)
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const fs = require('fs');
const os = require('os');
const path = require('path');

(async () => {
  const k = process.env.ILMU_AI_API_KEY;
  const t = await fetch('https://api.ilmu.ai/v1/audio/speech', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${k}` },
    body: JSON.stringify({ model: 'ilmu-tts-v2.1', input: 'வணக்கம், மருந்தகம் எங்கே?', voice: 'voice_1', response_format: 'wav' }),
  });
  const buf = Buffer.from(await t.arrayBuffer());
  console.log('ta-tts status:', t.status, 'bytes:', buf.length);
  const f = path.join(os.tmpdir(), 'ta-tts.wav');
  fs.writeFileSync(f, buf);
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type: 'audio/wav' }), 'ta.wav');
  fd.append('model', 'ilmu-asr-v4.2');
  const a = await fetch('https://api.ilmu.ai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${k}` },
    body: fd,
  });
  const j = await a.json().catch(() => null);
  console.log('ta-asr status:', a.status, '| text:', j && (j.text || JSON.stringify(j.error)));
  process.exit(0);
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
