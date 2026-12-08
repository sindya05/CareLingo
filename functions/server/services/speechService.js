/**
 * CareLingo speech services — ILMU TTS (ilmu-tts-v2.1) and ASR (ilmu-asr-v4.2).
 * Same API key/base URL as the chat service; key never leaves this module.
 * Official speed range for TTS is 0.8–1.2; values are clamped, never sent raw.
 * Audio is processed in memory only — nothing is written to disk or database.
 */

const ILMU_API_URL = process.env.ILMU_AI_API_URL || 'https://api.ilmu.ai/v1';
const ILMU_API_KEY = process.env.ILMU_AI_API_KEY;
const ILMU_TTS_MODEL = process.env.ILMU_AI_TTS_MODEL || 'ilmu-tts-v2.1';
const ILMU_ASR_MODEL = process.env.ILMU_AI_ASR_MODEL || 'ilmu-asr-v4.2';
const TIMEOUT_MS = Number(process.env.ILMU_AI_TIMEOUT_MS || 25000);
const ASR_TIMEOUT_MS = Number(process.env.ILMU_AI_TIMEOUT_MS || 25000) + 35000; // ASR can take longer

const TTS_SPEED_MIN = 0.8; // officially supported range
const TTS_SPEED_MAX = 1.2;
const MAX_TTS_CHARS = 800;
const MAX_ASR_BYTES = 15 * 1024 * 1024; // 15 MB

function configured() { return Boolean(ILMU_API_KEY); }

function mapError(res) {
  if (res.status === 402) return new Error('speech_out_of_credits');
  if (res.status === 429) return new Error('speech_busy');
  return new Error('speech_upstream_error');
}

/** Synthesise speech via ILMU TTS. Returns { buffer, contentType }. */
async function speak({ text, voice = 'voice_1', speed = 1.0, format = 'wav' }) {
  if (!configured()) { const e = new Error('ai_not_configured'); throw e; }
  const clean = String(text || '').trim();
  if (!clean) { const e = new Error('tts_empty'); throw e; }
  if (clean.length > MAX_TTS_CHARS) { const e = new Error('tts_too_long'); throw e; }
  const safeSpeed = Math.min(TTS_SPEED_MAX, Math.max(TTS_SPEED_MIN, Number(speed) || 1.0));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(`${ILMU_API_URL}/audio/speech`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ILMU_API_KEY}` },
      body: JSON.stringify({ model: ILMU_TTS_MODEL, input: clean, voice, speed: safeSpeed, response_format: format }),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    throw new Error(err.name === 'AbortError' ? 'ai_timeout' : 'ai_unreachable');
  }
  clearTimeout(timer);

  if (!res.ok) {
    console.error('[CareLingo TTS] upstream', res.status);
    throw mapError(res);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 1000) { const e = new Error('tts_bad_audio'); throw e; }
  return { buffer: buf, contentType: format === 'wav' ? 'audio/wav' : format === 'mp3' ? 'audio/mpeg' : 'application/octet-stream' };
}

/** Transcribe audio via ILMU ASR. Returns { text }. langHint: en|ms|zh|null (ta unsupported upstream). */
async function transcribe({ audio, langHint = null, mimeType = 'audio/webm' }) {
  if (!configured()) { const e = new Error('ai_not_configured'); throw e; }
  if (!Buffer.isBuffer(audio) || audio.length < 1000) { const e = new Error('asr_empty'); throw e; }
  if (audio.length > MAX_ASR_BYTES) { const e = new Error('asr_too_large'); throw e; }

  const fd = new FormData();
  const ext = mimeType.includes('ogg') ? 'ogg'
    : mimeType.includes('mp4') || mimeType.includes('aac') ? 'mp4'
    : mimeType.includes('mpeg') || mimeType.includes('mp3') ? 'mp3'
    : mimeType.includes('wav') ? 'wav' : 'webm';
  fd.append('file', new Blob([audio], { type: mimeType }), `clip.${ext}`);
  fd.append('model', ILMU_ASR_MODEL);
  if (langHint && langHint !== 'ta') fd.append('language', langHint); // Tamil hint not supported upstream

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ASR_TIMEOUT_MS);
  let res;
  try {
    res = await fetch(`${ILMU_API_URL}/audio/transcriptions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ILMU_API_KEY}` },
      body: fd,
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    throw new Error(err.name === 'AbortError' ? 'ai_timeout' : 'ai_unreachable');
  }
  clearTimeout(timer);

  if (!res.ok) {
    console.error('[CareLingo ASR] upstream', res.status);
    throw mapError(res);
  }
  const j = await res.json().catch(() => { throw new Error('asr_bad_response'); });
  const text = String(j.text || '').trim();
  if (!text) { const e = new Error('asr_no_speech'); throw e; }
  return { text: text.slice(0, 500) };
}

module.exports = { speak, transcribe, MAX_TTS_CHARS, MAX_ASR_BYTES, TTS_SPEED_MIN, TTS_SPEED_MAX };
