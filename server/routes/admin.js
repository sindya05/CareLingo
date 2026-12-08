/** Admin portal routes — every endpoint requires the admin custom claim. */
const express = require('express');
const { verifyAuth } = require('../firebaseAdmin');
const admin = require('../services/adminTools');

const router = express.Router();

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch((e) => {
  console.error('[CareLingo Admin] request failed:', req.method, req.path, '-', e.code || '', e.message);
  if (res.headersSent) return next(e);
  return res.status(500).json({ error: 'Something went wrong on our side. Please try again.', code: 'internal_error' });
});

router.get('/stats', verifyAuth(true), wrap(async (req, res) => {
  res.json(await admin.getDashboardStats());
}));

router.get('/doctors', verifyAuth(true), wrap(async (req, res) => {
  res.json({ doctors: await admin.listDoctors() });
}));

router.put('/doctors/:id', verifyAuth(true), wrap(async (req, res) => {
  const r = await admin.updateDoctor({ doctorId: req.params.id, patch: req.body || {} });
  if (!r.ok) {
    const status = { not_found: 404, invalid_working_days: 400, nothing_to_update: 400 }[r.error] || 400;
    return res.status(status).json({ error: r.error, code: r.error });
  }
  res.json(r);
}));

router.post('/queue/call-next', verifyAuth(true), wrap(async (req, res) => {
  try {
    res.json(await admin.adminCallNext());
  } catch (e) {
    if (e.message === 'queue_not_open') return res.status(409).json({ error: 'The queue has not opened today.', code: 'queue_not_open' });
    throw e;
  }
}));

router.post('/queue/skip-absent', verifyAuth(true), wrap(async (req, res) => {
  try {
    res.json(await admin.adminSkipAbsent());
  } catch (e) {
    if (e.message === 'queue_not_open') return res.status(409).json({ error: 'The queue has not opened today.', code: 'queue_not_open' });
    throw e;
  }
}));


router.get('/patients', verifyAuth(true), wrap(async (req, res) => {
  const demoAdmin = admin.isDemoAdmin(req);
  res.json({ patients: await admin.searchPatients(req.query.search, { demoAdmin }), demoRestricted: demoAdmin });
}));

router.get('/appointments', verifyAuth(true), wrap(async (req, res) => {
  const demoAdmin = admin.isDemoAdmin(req);
  res.json({ appointments: await admin.listAppointments({
    date: req.query.date || null,
    status: req.query.status || null,
    patientUid: req.query.patientUid || null,
    limit: Number(req.query.limit) || 100,
    demoAdmin,
  }) });
}));

router.put('/appointments/:id/cancel', verifyAuth(true), wrap(async (req, res) => {
  try {
    res.json(await admin.adminCancelAppointment({ appointmentId: req.params.id }));
  } catch (e) {
    const status = { not_found: 404, not_confirmable: 409 }[e.message] || 500;
    return res.status(status).json({ error: e.message, code: e.message });
  }
}));

router.get('/doctors/:id/schedule-impact', verifyAuth(true), wrap(async (req, res) => {
  const days = String(req.query.workingDays || '').split(',').filter(Boolean);
  if (!days.length) return res.status(400).json({ error: 'workingDays query required', code: 'invalid_working_days' });
  res.json(await admin.scheduleImpact(req.params.id, days));
}));


module.exports = router;
