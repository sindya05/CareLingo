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

module.exports = router;
