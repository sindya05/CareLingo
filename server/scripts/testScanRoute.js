const express = require('express');
const app = express();
const scannerRoutes = require('../routes/scanner');
app.use('/api/scanner', (req, res, next) => { if (req.path === '/extract') { req.rawBody = Buffer.alloc(0); next(); } else next(); }, scannerRoutes);
const srv = app.listen(5099, async () => {
  const r = await fetch('http://localhost:5099/api/scanner/extract?mimeType=image/jpeg', { method: 'POST', body: Buffer.alloc(1000) });
  console.log('in-process status:', r.status);
  srv.close();
  process.exit(0);
});
