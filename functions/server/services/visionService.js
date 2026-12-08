/**
 * CareLingo Vision service — ilmu-vision-v1.3 via the ILMU AI API.
 * Appointment card image → structured JSON extraction.
 * API key never leaves this module. Images processed in memory, never stored.
 */
const ILMU_API_URL = process.env.ILMU_AI_API_URL || 'https://api.ilmu.ai/v1';
const ILMU_API_KEY = process.env.ILMU_AI_API_KEY;
const ILMU_VISION_MODEL = process.env.ILMU_AI_VISION_MODEL || 'ilmu-vision-v1.3';
const TIMEOUT_MS = Number(process.env.ILMU_AI_TIMEOUT_MS || 25000) + 35000; // vision can be slow

const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB after base64-decode
const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

const EXTRACTION_PROMPT = `You are an appointment card reader for a hospital system.
Extract appointment information from this card image. Reply with ONLY a JSON object, no markdown:
{
  "foundText": true|false,
  "quality": "good"|"blurry"|"dark"|"unreadable",
  "qualityNote": "<one short sentence if quality is poor, else empty>",
  "hospitalName": "<or null>",
  "patientName": "<or null>",
  "date": "<as written on the card, e.g. '15 Dec 2026' or '2026-12-15', or null>",
  "time": "<as written, e.g. '10:30 AM', or null>",
  "department": "<or null>",
  "doctorName": "<or null>",
  "reference": "<appointment reference number, or null>",
  "room": "<room/counter number, or null>",
  "address": "<hospital address, or null>",
  "instructions": "<any special instructions, or null>",
  "handwritten": "<any handwritten notes, or null>",
  "languages": ["<languages seen on the card>"],
  "confidence": {"<field>": "high"|"medium"|"low", ...}
}
RULES: Copy text EXACTLY as written — do not translate, correct or invent values.
If a field is absent, use null. If the image has no readable text, set foundText=false
and quality="unreadable". Date ambiguity (e.g. no year): copy exactly as written.`;

/** Extract appointment fields from an image buffer via ilmu-vision. */
async function extractFromImage({ buffer, mimeType }) {
  if (!ILMU_API_KEY) { const e = new Error('ai_not_configured'); throw e; }
  if (!Buffer.isBuffer(buffer) || buffer.length < 500) { const e = new Error('image_empty'); throw e; }
  if (buffer.length > MAX_IMAGE_BYTES) { const e = new Error('image_too_large'); throw e; }
  const baseMime = (ALLOWED_MIME.find((m) => mimeType?.startsWith(m.split('/')[0]) && mimeType.includes(m.split('/')[1])) ) || (mimeType?.startsWith('image/') ? mimeType : null);
  if (!baseMime) { const e = new Error('unsupported_type'); throw e; }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(`${ILMU_API_URL}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ILMU_API_KEY}` },
      body: JSON.stringify({
        model: ILMU_VISION_MODEL,
        messages: [{ role: 'user', content: [
          { type: 'text', text: EXTRACTION_PROMPT },
          { type: 'image_url', image_url: { url: `data:${baseMime};base64,${buffer.toString('base64')}` } },
        ] }],
        max_tokens: 700,
        temperature: 0.1,
      }),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    throw new Error(err.name === 'AbortError' ? 'ai_timeout' : 'ai_unreachable');
  }
  clearTimeout(timer);

  if (res.status === 402) { const e = new Error('speech_out_of_credits'); throw e; }
  if (res.status === 429) { const e = new Error('vision_busy'); throw e; }
  if (!res.ok) {
    console.error('[CareLingo Vision] upstream', res.status);
    throw new Error('vision_upstream_error');
  }
  const j = await res.json().catch(() => { throw new Error('vision_bad_response'); });
  const text = j?.choices?.[0]?.message?.content;
  if (!text) { const e = new Error('vision_bad_response'); throw e; }

  // Recover JSON (tolerate prose/fences)
  let jsonText = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  if (!jsonText.startsWith('{')) {
    const match = jsonText.match(/\{[\s\S]*\}/);
    if (match) jsonText = match[0];
  }
  let parsed;
  try { parsed = JSON.parse(jsonText); } catch { throw new Error('vision_bad_response'); }

  const S = (v) => (typeof v === 'string' && v.trim() && v.trim().toLowerCase() !== 'null' ? v.trim().slice(0, 300) : null);
  return {
    foundText: parsed.foundText === true,
    quality: ['good', 'blurry', 'dark', 'unreadable'].includes(parsed.quality) ? parsed.quality : 'good',
    qualityNote: S(parsed.qualityNote) || '',
    fields: {
      hospitalName: S(parsed.hospitalName),
      patientName: S(parsed.patientName),
      date: S(parsed.date),
      time: S(parsed.time),
      department: S(parsed.department),
      doctorName: S(parsed.doctorName),
      reference: S(parsed.reference),
      room: S(parsed.room),
      address: S(parsed.address),
      instructions: S(parsed.instructions),
      handwritten: S(parsed.handwritten),
    },
    languages: Array.isArray(parsed.languages) ? parsed.languages.slice(0, 5).map(String) : [],
    confidence: parsed.confidence && typeof parsed.confidence === 'object' ? parsed.confidence : {},
  };
}

module.exports = { extractFromImage, MAX_IMAGE_BYTES, ALLOWED_MIME, ILMU_VISION_MODEL };
