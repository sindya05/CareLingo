const express = require('express');
const { verifyAuth } = require('../firebaseAdmin');
const { aiRateLimit } = require('../middleware/rateLimit');
const { speak, transcribe, MAX_TTS_CHARS, MAX_ASR_BYTES } = require('../services/speechService');

const router = express.Router();

const ERROR_MESSAGES = {
  ai_not_configured: ['Speech service is not configured on the server.', 503],
  ai_timeout: ['The speech service took too long. Please try again.', 504],
  ai_unreachable: ['Could not reach the speech service. Please check your connection.', 502],
  speech_out_of_credits: ['Voice service is temporarily unavailable (out of credits). Please type your message instead.', 402],
  speech_busy: ['Voice service is busy. Please try again in a moment.', 429],
  speech_upstream_error: ['Voice service error. Please try again.', 502],
  tts_empty: ['No text provided to speak.', 400],
  tts_too_long: [`Text too long to speak (max ${MAX_TTS_CHARS} characters).`, 400],
  tts_bad_audio: ['Voice service returned invalid audio. Please try again.', 502],
  asr_empty: ['Recording is too short or empty. Please hold the microphone and speak.', 400],
  asr_too_large: [`Recording too large (max ${Math.round(MAX_ASR_BYTES / 1024 / 1024)} MB). Please speak for a shorter time.`, 400],
  asr_bad_response: ['Speech recognition returned an invalid response.', 502],
  asr_no_speech: ["I couldn't hear any speech. Please try again.", 400],
};

function respondError(res, code) {
  const [message, status] = ERROR_MESSAGES[code] || ['Unexpected speech error. Please try again.', 500];
  return res.status(status).json({ error: message, code });
}

const VOICES = new Set(['voice_1', 'voice_2', 'voice_3', 'voice_4', 'voice_5']);
const LANGS = new Set(['en', 'ms', 'ta', 'zh']);

/**
 * POST /api/ai/speak  — ILMU TTS proxy.
 * Body: { text, language, speed }. Returns audio/wav stream.
 * Speed is clamped server-side to the official 0.8–1.2 range.
 * Authenticated + rate limited. Audio is never stored.
 */
router.post('/speak', verifyAuth(false), aiRateLimit, async (req, res) => {
  const { text, language, speed, voice } = req.body || {};
  if (typeof text !== 'string' || !text.trim()) return respondError(res, 'tts_empty');
  if (text.length > MAX_TTS_CHARS) return respondError(res, 'tts_too_long');
  if (!LANGS.has(language)) return res.status(400).json({ error: 'Language must be en, ms, ta or zh.', code: 'bad_language' });
  const safeVoice = VOICES.has(voice) ? voice : 'voice_1';

  try {
    const { buffer, contentType } = await speak({ text: text.trim(), voice: safeVoice, speed: Number(speed) || 1.0, format: 'wav' });
    res.set('Content-Type', contentType);
    res.set('Cache-Control', 'no-store');
    return res.send(buffer);
  } catch (err) {
    return respondError(res, err.message);
  }
});

/**
 * POST /api/ai/transcribe  — ILMU ASR proxy.
 * Raw audio body (webm/ogg/mp4/wav, ≤15 MB) with query params language + mimeType.
 * Returns { text }. Authenticated + rate limited. Audio is never stored.
 */
router.post('/transcribe', verifyAuth(false), aiRateLimit, (req, res) => {
  try {
    const audio = req.rawBody;
    if (!audio || audio.length === 0) return respondError(res, 'asr_empty');
    if (audio.length > MAX_ASR_BYTES) return respondError(res, 'asr_too_large');
    const language = LANGS.has(req.query.language) ? req.query.language : null;
    const mimeType = String(req.query.mimeType || 'audio/webm').slice(0, 60);
    // Respond only after async transcription completes
    transcribe({ audio, langHint: language, mimeType })
      .then(({ text }) => res.json({ text }))
      .catch((err) => respondError(res, err.message));
  } catch (err) {
    return respondError(res, err.message);
  }
});

module.exports = router;
