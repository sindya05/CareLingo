const express = require('express');
const { verifyAuth, getFirestore } = require('../firebaseAdmin');
const { aiRateLimit } = require('../middleware/rateLimit');
const { extractFromImage, MAX_IMAGE_BYTES } = require('../services/visionService');
const { appointmentSummary } = require('../services/speechText');
const { FieldValue } = require('firebase-admin/firestore');

const router = express.Router();

const ERRORS = {
  ai_not_configured: ['Vision service is not configured on the server.', 503],
  ai_timeout: ['Reading the card took too long. Please try again.', 504],
  ai_unreachable: ['Could not reach the vision service. Please check your connection.', 502],
  vision_busy: ['Vision service is busy. Please try again in a moment.', 429],
  vision_upstream_error: ['Card reading failed. Please try again.', 502],
  vision_bad_response: ['Card reading returned an invalid response. Please try again.', 502],
  image_empty: ['No image received. Please capture or upload a card image.', 400],
  image_too_large: ['Image too large (max 8 MB). Please retake or upload a smaller photo.', 400],
  unsupported_type: ['Unsupported file type. Please use a JPG, PNG or WebP image.', 400],
  speech_out_of_credits: ['Card reading is temporarily unavailable (out of credits).', 402],
};

function respondError(res, code) {
  const [message, status] = ERRORS[code] || ['Unexpected scanner error. Please try again.', 500];
  return res.status(status).json({ error: message, code });
}

const SCAN_FIELDS = ['hospitalName', 'patientName', 'date', 'time', 'department', 'doctorName', 'reference', 'room', 'address', 'instructions', 'handwritten'];
const REMINDER_OPTIONS = ['none', 'week_before', 'day_before', 'hours_2_before', 'custom'];

function cleanFields(input) {
  const out = {};
  for (const f of SCAN_FIELDS) {
    if (typeof input?.[f] === 'string' && input[f].trim()) out[f] = input[f].trim().slice(0, 300);
  }
  return out;
}

/**
 * POST /api/scanner/extract — raw image body → structured extraction (vision service).
 * Authenticated + rate limited. Image processed in memory, never stored.
 */
router.post('/extract', verifyAuth(false), aiRateLimit, (req, res) => {
  const audio = req.rawBody;
  if (!audio || audio.length === 0) return respondError(res, 'image_empty');
  if (audio.length > MAX_IMAGE_BYTES) return respondError(res, 'image_too_large');
  const mime = String(req.query.mimeType || 'image/jpeg').slice(0, 60);
  if (!mime.startsWith('image/')) return respondError(res, 'unsupported_type');
  extractFromImage({ buffer: audio, mimeType: mime })
    .then((result) => {
      // Language-aware spoken summary per requested language (query param ?lang=)
      const lang = ['en', 'ms', 'ta', 'zh'].includes(req.query.lang) ? req.query.lang : 'en';
      const spoken = appointmentSummary(result.fields, lang);
      res.json({ ...result, spokenSummary: spoken, spokenLang: lang });
    })
    .catch((err) => respondError(res, err.message));
});

/**
 * GET /api/scanner/appointments — the authenticated patient's scanned records.
 */
router.get('/appointments', verifyAuth(false), async (req, res) => {
  try {
    const snap = await getFirestore().collection('scannedAppointments')
      .where('ownerUid', '==', req.user.uid)
      .get();
    const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const today = new Date().toISOString().slice(0, 10);
    res.json({
      upcoming: rows.filter((a) => a.status !== 'deleted' && (a.date || '') >= today)
        .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''))),
      past: rows.filter((a) => a.status === 'deleted' || (a.date || '') < today),
    });
  } catch (err) {
    console.error('[CareLingo Scanner] list failed:', err.message);
    res.status(500).json({ error: 'Could not load scanned appointments.' });
  }
});

/**
 * POST /api/scanner/appointments — save a CONFIRMED scan.
 * Body: { fields: {...}, rawText?, languages?, reminder?, dateKey?, source? }
 * Server assigns ownerUid, timestamps and an externally-issued marker.
 */
router.post('/appointments', verifyAuth(false), async (req, res) => {
  const body = req.body || {};
  const fields = cleanFields(body.fields);
  if (!fields.hospitalName && !fields.date) {
    return res.status(400).json({ error: 'Nothing to save — please confirm at least the hospital or date.', code: 'empty_save' });
  }
  // Normalise ISO date for sorting when the patient confirmed a real date
  const parsedDate = body.confirmedDateIso || null;
  const reminder = REMINDER_OPTIONS.includes(body.reminder) ? body.reminder : 'none';
  try {
    const ref = await getFirestore().collection('scannedAppointments').add({
      ownerUid: req.user.uid,
      ...fields,
      confirmedDateIso: parsedDate,
      rawText: typeof body.rawText === 'string' ? body.rawText.slice(0, 2000) : null,
      languages: Array.isArray(body.languages) ? body.languages.slice(0, 5) : [],
      reminder,
      source: body.source === 'ai_conversation' ? 'ai_conversation' : 'camera_or_upload',
      isExternalAppointment: true, // scanned card ≠ CareLingo booking
      status: 'active',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    res.json({ ok: true, id: ref.id });
  } catch (err) {
    console.error('[CareLingo Scanner] save failed:', err.message);
    res.status(500).json({ error: 'Could not save the scanned appointment.' });
  }
});

/**
 * PUT /api/scanner/appointments/:id — edit fields or reminder (ownership enforced).
 */
router.put('/appointments/:id', verifyAuth(false), async (req, res) => {
  try {
    const ref = getFirestore().collection('scannedAppointments').doc(req.params.id);
    const snap = await ref.get();
    if (!snap.exists || snap.data().ownerUid !== req.user.uid) {
      return res.status(404).json({ error: 'Record not found.' });
    }
    const updates = {};
    if (req.body.fields) Object.assign(updates, cleanFields(req.body.fields));
    if (REMINDER_OPTIONS.includes(req.body.reminder)) updates.reminder = req.body.reminder;
    if (typeof req.body.confirmedDateIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.confirmedDateIso)) {
      updates.confirmedDateIso = req.body.confirmedDateIso;
    }
    updates.updatedAt = FieldValue.serverTimestamp();
    await ref.update(updates);
    res.json({ ok: true });
  } catch (err) {
    console.error('[CareLingo Scanner] update failed:', err.message);
    res.status(500).json({ error: 'Could not update the record.' });
  }
});

/**
 * DELETE /api/scanner/appointments/:id — secure deletion (ownership enforced).
 */
router.delete('/appointments/:id', verifyAuth(false), async (req, res) => {
  try {
    const ref = getFirestore().collection('scannedAppointments').doc(req.params.id);
    const snap = await ref.get();
    if (!snap.exists || snap.data().ownerUid !== req.user.uid) {
      return res.status(404).json({ error: 'Record not found.' });
    }
    await ref.delete(); // card images were never stored — only extracted text is deleted
    res.json({ ok: true });
  } catch (err) {
    console.error('[CareLingo Scanner] delete failed:', err.message);
    res.status(500).json({ error: 'Could not delete the record.' });
  }
});

module.exports = router;
