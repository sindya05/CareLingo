const express = require('express');
const cors = require('cors');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

// Health check endpoint to verify the backend is running
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'CareLingo API',
    version: '0.1.0',
    phase: 'Phase 1 - Project initialisation',
    time: new Date().toISOString(),
  });
});

app.listen(PORT, () => {
  console.log(`CareLingo API running on http://localhost:${PORT}`);
});
