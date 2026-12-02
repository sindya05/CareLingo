// Evaluate all ILMU voices per language with identical sample sentences
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const fs = require('fs');
const path = require('path');
const { initAdmin } = require('../firebaseAdmin');
initAdmin();

const KEY = process.env.ILMU_AI_API_KEY;
const BASE = process.env.ILMU_AI_API_URL || 'https://api.ilmu.ai/v1';
const VOICES = ['voice_1', 'voice_2', 'voice_3', 'voice_4', 'voice_5'];
const SAMPLES = {
  en: 'Your appointment is on 20 December 2026 at 10:30 AM with Dr. Lim Wei Ming in the Cardiology department.',
  ms: 'Temu janji anda pada 20 Disember 2026 jam 10:30 pagi dengan Dr. Lim Wei Ming di jabatan Kardiologi.',
  ta: 'உங்களுடைய சந்திப்பு 20 டிசம்பர் 2026 காலை 10:30 மணி டாக்டர் லிம் வே மிங் அவர்களுடன் இருதயவியல் துறையில் உள்ளது.',
  zh: '您的预约是2026年12月20日上午10点30分，与林伟明医生在心脏科。',
};

(async () => {
  const out = {};
  for (const lang of Object.keys(SAMPLES)) {
    out[lang] = [];
    for (const voice of VOICES) {
      const res = await fetch(`${BASE}/audio/speech`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
        body: JSON.stringify({ model: 'ilmu-tts-v2.1', input: SAMPLES[lang], voice, response_format: 'mp3', speed: 0.9 }),
      });
      const buf = Buffer.from(await res.arrayBuffer());
      const ok = res.status === 200 && buf.length > 3000;
      out[lang].push({ voice, ok, bytes: buf.length, file: null });
      if (ok) {
        const f = path.join(__dirname, 'voice-samples', `${lang}-${voice}.mp3`);
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, buf);
        out[lang][out[lang].length - 1].file = f;
      } else {
        console.log(`${lang} ${voice}: ${res.status} ${buf.toString('utf8').slice(0, 100)}`);
      }
    }
    console.log(`${lang}: ${out[lang].filter(v => v.ok).length}/5 voices OK`);
  }
  fs.writeFileSync(path.join(__dirname, 'voice-evaluation.json'), JSON.stringify(out, null, 2));
  console.log('samples written to server/scripts/voice-samples/ for manual listening');
  process.exit(0);
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
