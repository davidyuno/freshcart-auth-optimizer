'use strict';

const express = require('express');
const compression = require('compression');
const cors = require('cors');
const path = require('path');
const swaggerUi = require('swagger-ui-express');

const transactionsRouter = require('./routes/transactions');
const analyticsRouter = require('./routes/analytics');
const routingRouter = require('./routes/routing');
const errorHandler = require('./middleware/errorHandler');
const store = require('./store/dataStore');
const swaggerSpec = require('./swagger');

const app = express();

// ── Middleware ────────────────────────────────────────────────────────────────
app.use(compression());
app.use(cors());
app.use(express.json({ limit: '50mb' }));

// ── Health ────────────────────────────────────────────────────────────────────
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'freshcart-auth-optimizer',
    transactions_loaded: store.count(),
    uptime: Math.floor(process.uptime()),
  });
});

// ── Swagger UI ────────────────────────────────────────────────────────────────
app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
  customSiteTitle: 'FreshCart Auth Optimizer API',
}));
app.get('/api/docs.json', (req, res) => res.json(swaggerSpec));

// ── API routes ────────────────────────────────────────────────────────────────
app.use('/api/transactions', transactionsRouter);
app.use('/api/analytics', analyticsRouter);
app.use('/api/routing', routingRouter);

// ── 404 ───────────────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.path}` });
});

// ── Error handler ─────────────────────────────────────────────────────────────
app.use(errorHandler);

// ── Seed data ─────────────────────────────────────────────────────────────────
// Runs at module load time — works for both local server and Vercel cold starts.
if (process.env.AUTO_LOAD_SEED !== 'false') {
  const seedPath = path.join(__dirname, '..', 'data', 'transactions.json');
  const result = store.loadFromFile(seedPath);
  if (result.inserted > 0) {
    console.log(`[startup] Auto-loaded ${result.inserted} transactions from seed file`);
  }
}

// ── Local server ──────────────────────────────────────────────────────────────
// Only bind a port when run directly (`node src/app.js`).
// Vercel imports this module as a serverless handler — no listen() needed there.
if (require.main === module) {
  const PORT = parseInt(process.env.PORT) || 3000;
  app.listen(PORT, () => {
    console.log(`\nFreshCart Authorization Optimizer`);
    console.log(`─────────────────────────────────`);
    console.log(`Server:     http://localhost:${PORT}`);
    console.log(`Swagger UI: http://localhost:${PORT}/api/docs`);
    console.log(`─────────────────────────────────\n`);
  });
}

module.exports = app;
