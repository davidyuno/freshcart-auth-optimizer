'use strict';

const { Router } = require('express');
const store = require('../store/dataStore');
const path = require('path');
const fs = require('fs');

const router = Router();

/**
 * POST /api/transactions/ingest
 * Bulk-ingest an array of transaction records from the request body.
 *
 * Body: { transactions: [...] }  OR  a bare array [...]
 */
router.post('/ingest', (req, res, next) => {
  try {
    const body = req.body;
    const records = Array.isArray(body) ? body : body?.transactions;

    if (!records || !Array.isArray(records)) {
      return res.status(400).json({
        error: 'Request body must be an array or { transactions: [] }',
      });
    }

    if (records.length === 0) {
      return res.status(400).json({ error: 'No records provided' });
    }

    const result = store.ingest(records);

    return res.status(200).json({
      message: `Ingestion complete. Store now holds ${store.count()} transactions.`,
      ...result,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/transactions/load-seed
 * Load the pre-generated seed file from disk (useful for demos).
 */
router.post('/load_seed', (req, res, next) => {
  try {
    const seedPath = path.join(__dirname, '..', '..', 'data', 'transactions.json');
    if (!fs.existsSync(seedPath)) {
      return res.status(404).json({
        error: 'Seed file not found. Run `npm run generate-data` first.',
        seedPath,
      });
    }
    const result = store.loadFromFile(seedPath);
    return res.status(200).json({
      message: `Seed loaded. Store now holds ${store.count()} transactions.`,
      ...result,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * DELETE /api/transactions
 * Clear all transactions (useful for re-loading a fresh dataset).
 */
router.delete('/', (req, res) => {
  const previous = store.count();
  store.clear();
  res.json({ message: `Cleared ${previous} transactions from store.` });
});

/**
 * GET /api/transactions
 * List transactions with pagination.
 * Query: ?page=1&limit=50
 */
router.get('/', (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit) || 50));
    const result = store.list(page, limit);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/transactions/:id
 */
router.get('/:id', (req, res) => {
  const tx = store.get(req.params.id);
  if (!tx) return res.status(404).json({ error: 'Transaction not found' });
  res.json(tx);
});

module.exports = router;
