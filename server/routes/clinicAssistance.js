/** Clinic Human Assistance — real staff↔patient support, callbacks, contact settings. */
const express = require('express');
const { verifyAuth } = require('../firebaseAdmin');
const { aiRateLimit } = require('../middleware/rateLimit');
const clinic = require('../services/clinicAssistanceTools');

const router = express.Router();

// Consistent error handling (Fix 11): same contract as the Family Bridge router.
function isServiceOutage(e) {
  const code = String(e?.code || '');
  const msg = String(e?.message || '').toLowerCase();
  return code.startsWith('auth/') || code.includes('unavailable') || code.includes('deadline-exceeded')
    || code.includes('quota') || code.includes('resource-exhausted')
    || msg.includes('fetch failed') || msg.includes('econnrefused') || msg.includes('enotfound');
}
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch((e) => {
  console.error('[CareLingo ClinicAssistance] request failed:', req.method, req.path, '-', e.code || '', e.message);
  if (res.headersSent) return next(e);
  if (isServiceOutage(e)) {
    return res.status(503).json({ error: 'The service is temporarily unavailable. Please try again in a moment.', code: 'service_unavailable' });
  }
  return res.status(500).json({ error: 'Something went wrong on our side. Please try again.', code: 'internal_error' });
});

function respondError(res, code, message) {
  const statusMap = {
    forbidden: 403, not_found: 404, invalid_category: 400, invalid_status: 400,
    invalid_transition: 409, request_already_open: 409, callback_already_open: 409,
    invalid_phone: 400, empty_message: 400, request_closed: 409,
    already_assigned: 409, patients_can_only_cancel: 403, invalid_status: 400,
  };
  return res.status(statusMap[code] || 400).json({ error: message || code, code });
}

// ---- Public-ish (authenticated): contact settings + availability ----
router.get('/contact', verifyAuth(false), wrap(async (req, res) => {
  res.json(await clinic.getClinicContactSettings());
}));

router.get('/availability', verifyAuth(false), wrap(async (req, res) => {
  res.json(await clinic.getStaffAvailabilitySummary());
}));

// ---- Staff: availability + contact settings management ----
router.put('/availability', verifyAuth(true), wrap(async (req, res) => {
  const r = await clinic.setStaffAvailability({ uid: req.user.uid, status: req.body?.status, note: req.body?.note });
  if (!r.ok) return respondError(res, r.error);
  res.json(r);
}));

router.get('/availability/mine', verifyAuth(true), wrap(async (req, res) => {
  res.json(await clinic.getStaffAvailability(req.user.uid));
}));

router.put('/contact', verifyAuth(true), wrap(async (req, res) => {
  const r = await clinic.setClinicContactSettings({ uid: req.user.uid, settings: req.body?.settings || req.body || {} });
  if (!r.ok) return respondError(res, r.error);
  res.json(r);
}));

// ---- Patient: live assistance requests ----
router.post('/requests', verifyAuth(false), aiRateLimit, wrap(async (req, res) => {
  const { category, message } = req.body || {};
  const r = await clinic.createLiveRequest({
    uid: req.user.uid, patientName: req.body?.patientName,
    category, message, language: req.body?.language, clinicId: req.body?.clinicId,
  });
  if (!r.ok) return respondError(res, r.error);
  res.json(r);
}));

router.get('/requests', verifyAuth(false), wrap(async (req, res) => {
  const role = req.query.role === 'staff' ? 'staff' : 'patient';
  const r = await clinic.getLiveRequests({ uid: req.user.uid, role });
  if (!r.ok) return respondError(res, r.error);
  res.json(r);
}));

router.post('/requests/:id/accept', verifyAuth(true), aiRateLimit, wrap(async (req, res) => {
  const r = await clinic.acceptLiveRequest({
    staffUid: req.user.uid, staffName: req.body?.staffName || req.user.name, requestId: req.params.id,
  });
  if (!r.ok) return respondError(res, r.error);
  res.json(r);
}));

router.put('/requests/:id/status', verifyAuth(false), wrap(async (req, res) => {
  const role = req.query.role === 'staff' ? 'staff' : 'patient';
  const r = await clinic.updateLiveRequestStatus({ uid: req.user.uid, requestId: req.params.id, status: req.body?.status, role });
  if (!r.ok) return respondError(res, r.error);
  res.json(r);
}));

// ---- Conversation ----
router.get('/requests/:id/messages', verifyAuth(false), wrap(async (req, res) => {
  const r = await clinic.getLiveMessages({ uid: req.user.uid, requestId: req.params.id });
  if (!r.ok) return respondError(res, r.error);
  res.json(r);
}));

router.post('/requests/:id/messages', verifyAuth(false), aiRateLimit, wrap(async (req, res) => {
  const { text, translateTo, language } = req.body || {};
  const r = await clinic.sendLiveMessage({ uid: req.user.uid, requestId: req.params.id, text, translateTo, language });
  if (!r.ok) return respondError(res, r.error);
  res.json(r);
}));

router.put('/requests/:id/messages/read', verifyAuth(false), wrap(async (req, res) => {
  const r = await clinic.markLiveMessagesRead({ uid: req.user.uid, requestId: req.params.id });
  if (!r.ok) return respondError(res, r.error);
  res.json(r);
}));

// ---- Callback requests ----
router.post('/callbacks', verifyAuth(false), aiRateLimit, wrap(async (req, res) => {
  const r = await clinic.createCallbackRequest({
    uid: req.user.uid, patientName: req.body?.patientName, phone: req.body?.phone,
    preferredLanguage: req.body?.preferredLanguage, reason: req.body?.reason,
    preferredTime: req.body?.preferredTime,
  });
  if (!r.ok) return respondError(res, r.error);
  res.json(r);
}));

router.get('/callbacks', verifyAuth(false), wrap(async (req, res) => {
  const role = req.query.role === 'staff' ? 'staff' : 'patient';
  const r = await clinic.getCallbackRequests({ uid: req.user.uid, role });
  if (!r.ok) return respondError(res, r.error);
  res.json(r);
}));

router.put('/callbacks/:id/status', verifyAuth(true), wrap(async (req, res) => {
  const r = await clinic.updateCallbackRequest({ staffUid: req.user.uid, callbackId: req.params.id, status: req.body?.status, outcome: req.body?.outcome });
  if (!r.ok) return respondError(res, r.error);
  res.json(r);
}));

module.exports = router;
