// Consolidated ILMU speech services verification (TTS + ASR, 4 languages)
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const fs = require('fs');
const os = require('os');
const path = require('path');

const KEY = process.env.ILMU_AI_API_KEY;
const BASE = process.env.ILMU_AI_API_URL || 'https://api.ilmu.ai/v1';

async function tts(text, opts = {}) {
  const r = await fetch(`${BASE}/audio/speech`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({ model: 'ilmu-tts-v2.1', input: text, voice: opts.voice || 'voice_1', response_format: 'wav', ...opts }),
  });
  const buf = Buffer.from(await r.arrayBuffer());
  return { status: r.status, buf };
}

async function asr(buf, lang) {
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type: 'audio/wav' }), 'clip.wav');
  fd.append('model', 'ilmu-asr-v4.2');
  if (lang) fd.append('language', lang);
  const r = await fetch(`${BASE}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEY}` },
    body: fd,
  });
  const j = await r.json().catch(() => null);
  return { status: r.status, j };
}

(async () => {
  console.log('key length:', (KEY || '').length, 'starts sk-:', (KEY || '').startsWith('sk-'));

  const cases = [
    ['ms', 'Saya nak jumpa doktor esok pagi.'],
    ['en', 'Good morning! How can I help you today?'],
    ['zh', '您好，药房在哪里？'],
    ['ta', 'வணக்கம், மருந்தகம் எங்கே?'],
  ];
  for (const [lang, text] of cases) {
    const t = await tts(text);
    const ok = t.status === 200 && t.buf.length > 1000;
    console.log(`TTS ${lang}: ${t.status}, ${t.buf.length} bytes ${ok ? '(audio OK)' : t.buf.length < 1000 ? '(ERROR body: ' + t.buf.toString('utf8').slice(0, 120) + ')' : ''}`);
    if (ok) {
      const a = await asr(t.buf, lang === 'ta' ? null : lang);
      console.log(`  ASR ${lang}: ${a.status}, transcript: "${a.j && a.j.text}"`);
    }
  }

  // Mixed-language clip
  const mix = await tts('Doctor appointment வேணும். Saya nak book.');
  if (mix.buf.length > 1000) {
    const a = await asr(mix.buf);
    console.log(`TTS mixed: ${mix.status}, ASR: "${a.j && a.j.text}"`);
  } else {
    console.log('TTS mixed failed:', mix.buf.toString('utf8').slice(0, 120));
  }
  process.exit(0);
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
