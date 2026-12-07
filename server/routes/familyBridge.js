const express = require('express');
const { verifyAuth } = require('../firebaseAdmin');
const { aiRateLimit } = require('../middleware/rateLimit');
const fb = require('../services/familyBridgeTools');

const router = express.Router();

// Consistent error handling (Fix 11): unexpected Firestore/Auth/service failures
// become structured, elderly-friendly responses — never stack traces or internal
// details. Service outages map to 503; anything unexpected maps to 500.
function isServiceOutage(e) {
  const code = String(e?.code || '');
  const msg = String(e?.message || '').toLowerCase();
  return code.startsWith('auth/') || code.includes('unavailable') || code.includes('deadline-exceeded')
    || code.includes('quota') || code.includes('resource-exhausted')
    || msg.includes('fetch failed') || msg.includes('econnrefused') || msg.includes('enotfound');
}
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch((e) => {
  console.error('[CareLingo FamilyBridge] request failed:', req.method, req.path, '-', e.code || '', e.message);
  if (res.headersSent) return next(e);
  if (isServiceOutage(e)) {
    return res.status(503).json({ error: 'The service is temporarily unavailable. Please try again in a moment.', code: 'service_unavailable' });
  }
  return res.status(500).json({ error: 'Something went wrong on our side. Please try again.', code: 'internal_error' });
});

function respondError(res, code, message) {
  const statusMap = {
    forbidden: 403, not_found: 404, permission_denied: 403,
    no_active_link: 403, invitation_not_found: 404, invitation_already_used: 409,
    invitation_invalid: 400, invitation_expired: 400, link_already_exists: 409,
    cannot_link_self: 400, invalid_relationship: 400, invalid_status: 400,
    invalid_type: 400, permission_denied: 403, no_eligible_recipient: 409,
    empty_message: 400, request_closed: 409, not_a_recipient: 400,
    invalid_operation: 400, request_already_pending: 409, already_responded: 409,
    no_permission: 403, permission_inactive: 403, permission_expired: 403,
    invalid_duration: 400, duration_exceeds_max: 400,
  };
  return res.status(statusMap[code] || 400).json({ error: message || code, code });
}

// ---- Patient: invitation management ----
router.post('/invitations', verifyAuth(false), aiRateLimit, wrap(async (req, res) => {
  const r = await fb.createFamilyInvitation({ uid: req.user.uid });
  res.json(r);
}));

router.get('/links', verifyAuth(false), wrap(async (req, res) => {
  const links = await fb.getFamilyLinksForPatient({ uid: req.user.uid });
  res.json({ links });
}));

router.put('/links/:id/status', verifyAuth(false), wrap(async (req, res) => {
  const { status } = req.body || {};
  const r = await fb.updateFamilyLinkStatus({ uid: req.user.uid, linkId: req.params.id, status });
  if (!r.ok) return respondError(res, r.error);
  res.json(r);
}));

router.put('/links/:id/permissions', verifyAuth(false), wrap(async (req, res) => {
  const r = await fb.updateFamilyPermissions({ uid: req.user.uid, linkId: req.params.id, permissions: req.body?.permissions });
  if (!r.ok) return respondError(res, r.error);
  res.json(r);
}));

// ---- Caregiver: link + authorised access ----

// Slot catalogue for the caregiver booking picker (any signed-in user; the actual
// booking still requires an active link with the book_appointments permission)
router.get('/availability', verifyAuth(false), wrap(async (req, res) => {
  const { date } = req.query;
  try {
    const tools = require('../services/appointmentTools');
    const availability = await tools.checkAppointmentAvailability({ date });
    if (availability.error) return respondError(res, availability.error);
    res.json(availability);
  } catch (e) {
    respondError(res, 'availability_failed', e.message);
  }
}));

router.post('/redeem', verifyAuth(false), aiRateLimit, wrap(async (req, res) => {
  const { code, relationship } = req.body || {};
  const r = await fb.redeemFamilyInvitation({ uid: req.user.uid, code, relationship });
  if (!r.ok) return respondError(res, r.error);
  res.json(r);
}));

router.get('/patients', verifyAuth(false), wrap(async (req, res) => {
  const patients = await fb.getLinkedPatients({ uid: req.user.uid });
  res.json({ patients });
}));

router.get('/patients/:patientUid/appointments', verifyAuth(false), wrap(async (req, res) => {
  const r = await fb.getPatientAppointments({ caregiverUid: req.user.uid, patientUid: req.params.patientUid });
  if (!r.ok && r.error) return respondError(res, r.error);
  res.json(r);
}));

router.post('/patients/:patientUid/book', verifyAuth(false), aiRateLimit, wrap(async (req, res) => {
  const { date, time, doctorId, patientName } = req.body || {};
  const r = await fb.bookForPatient({ caregiverUid: req.user.uid, patientUid: req.params.patientUid, date, time, doctorId, patientName });
  if (!r.ok) return respondError(res, r.error);
  res.json(r);
}));

router.put('/patients/:patientUid/appointments/:appointmentId/reschedule', verifyAuth(false), aiRateLimit, wrap(async (req, res) => {
  const { date, time } = req.body || {};
  const r = await fb.reschedulePatientAppointment({ caregiverUid: req.user.uid, patientUid: req.params.patientUid, appointmentId: req.params.appointmentId, date, time });
  if (!r.ok) return respondError(res, r.error);
  res.json(r);
}));

router.delete('/patients/:patientUid/appointments/:appointmentId', verifyAuth(false), wrap(async (req, res) => {
  const r = await fb.cancelPatientAppointment({ caregiverUid: req.user.uid, patientUid: req.params.patientUid, appointmentId: req.params.appointmentId });
  if (!r.ok) return respondError(res, r.error);
  res.json(r);
}));

router.get('/patients/:patientUid/queue', verifyAuth(false), wrap(async (req, res) => {
  const r = await fb.getPatientQueueStatus({ caregiverUid: req.user.uid, patientUid: req.params.patientUid });
  if (!r.ok && r.error) return respondError(res, r.error);
  res.json(r);
}));

router.get('/patients/:patientUid/scanned', verifyAuth(false), wrap(async (req, res) => {
  const r = await fb.getPatientScannedAppointments({ caregiverUid: req.user.uid, patientUid: req.params.patientUid });
  if (!r.ok && r.error) return respondError(res, r.error);
  res.json(r);
}));

// ---- Assistance requests ----
router.post('/assistance', verifyAuth(false), aiRateLimit, wrap(async (req, res) => {
  const { type, message, caregiverUid } = req.body || {};
  const r = await fb.createAssistanceRequest({ uid: req.user.uid, type, message, caregiverUid });
  if (!r.ok) return respondError(res, r.error);
  res.json(r);
}));

router.get('/assistance', verifyAuth(false), wrap(async (req, res) => {
  const role = req.query.role === 'caregiver' ? 'caregiver' : 'patient';
  const requests = await fb.getAssistanceRequests({ uid: req.user.uid, role });
  res.json({ requests });
}));

router.put('/assistance/:id/status', verifyAuth(false), wrap(async (req, res) => {
  const { status, response } = req.body || {};
  const role = req.query.role === 'caregiver' ? 'caregiver' : 'patient';
  const updates = {};
  if (status !== undefined) updates.status = status;
  if (response !== undefined) updates.response = response;
  const r = await fb.updateAssistanceRequest({ uid: req.user.uid, requestId: req.params.id, updates, role });
  if (!r.ok) return respondError(res, r.error);
  res.json(r);
}));

// ---- Two-way conversation threads ----
router.post('/assistance/:id/messages', verifyAuth(false), aiRateLimit, wrap(async (req, res) => {
  const { text, translateTo, language } = req.body || {};
  const r = await fb.sendMessage({ uid: req.user.uid, requestId: req.params.id, text, translateTo, language });
  if (!r.ok) return respondError(res, r.error);
  res.json(r);
}));

router.get('/assistance/:id/messages', verifyAuth(false), wrap(async (req, res) => {
  const r = await fb.getMessages({ uid: req.user.uid, requestId: req.params.id });
  if (!r.ok) return respondError(res, r.error);
  res.json(r);
}));

router.put('/assistance/:id/messages/read', verifyAuth(false), wrap(async (req, res) => {
  const r = await fb.markMessagesRead({ uid: req.user.uid, requestId: req.params.id });
  if (!r.ok) return respondError(res, r.error);
  res.json(r);
}));

router.post('/assistance/:id/migrate-reply', verifyAuth(false), wrap(async (req, res) => {
  const r = await fb.migrateLegacyReply({ uid: req.user.uid, requestId: req.params.id });
  if (!r.ok) return respondError(res, r.error);
  res.json(r);
}));

// ---- Temporary request-scoped permissions ----
router.post('/assistance/:id/permissions', verifyAuth(false), wrap(async (req, res) => {
  const { caregiverUid, operation, durationHours } = req.body || {};
  const r = await fb.grantTemporaryPermission({ uid: req.user.uid, requestId: req.params.id, caregiverUid, operation, durationHours });
  if (!r.ok) return respondError(res, r.error);
  res.json(r);
}));

router.post('/assistance/:id/permissions/request', verifyAuth(false), wrap(async (req, res) => {
  const { operation } = req.body || {};
  const r = await fb.requestTemporaryPermission({ uid: req.user.uid, requestId: req.params.id, operation });
  if (!r.ok) return respondError(res, r.error);
  res.json(r);
}));

router.put('/assistance/:id/permissions/:permRequestId', verifyAuth(false), wrap(async (req, res) => {
  const { approve } = req.body || {};
  const r = await fb.respondPermissionRequest({ uid: req.user.uid, requestId: req.params.id, permRequestId: req.params.permRequestId, approve: approve === true });
  if (!r.ok) return respondError(res, r.error);
  res.json(r);
}));

// Caregiver booking via temporary (or permanent) permission, associated with the request
router.post('/assistance/:id/book', verifyAuth(false), aiRateLimit, wrap(async (req, res) => {
  const { date, time, doctorId, patientName } = req.body || {};
  const r = await fb.bookWithTemporaryPermission({ caregiverUid: req.user.uid, requestId: req.params.id, date, time, doctorId, patientName });
  if (!r.ok) return respondError(res, r.error, r.error);
  res.json(r);
}));

// Temp-permission status for the caregiver's dashboard (Admin SDK read; the caregiver's
// own collectionGroup listener is denied by rules, so the UI polls this on render).
router.get('/assistance/:id/permissions/status', verifyAuth(false), wrap(async (req, res) => {
  const check = await fb.checkTemporaryPermission({ caregiverUid: req.user.uid, requestId: req.params.id, operation: 'book_appointment' });
  res.json({ granted: check.ok, error: check.error || null });
}));

module.exports = router;
