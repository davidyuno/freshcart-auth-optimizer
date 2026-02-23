'use strict';

const { Router } = require('express');
const analytics = require('../services/analyticsService');
const { getCatalog } = require('../services/classificationService');
const store = require('../store/dataStore');

const router = Router();

// Guard: ensure data is loaded
function requireData(req, res, next) {
  if (store.isEmpty()) {
    return res.status(422).json({
      error: 'No transaction data loaded. POST to /api/transactions/load_seed or /api/transactions/ingest first.',
    });
  }
  next();
}

/**
 * GET /api/analytics/overview
 * Overall authorization rate + per-country breakdown.
 *
 * Response:
 *   {
 *     overall: { total, approved, declined, authorizationRate, totalRevenue, lostRevenue },
 *     byCountry: [{ country, total, approved, declined, authorizationRate }]
 *   }
 */
router.get('/overview', requireData, (req, res, next) => {
  try {
    res.json(analytics.getOverview());
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/analytics/acquirers
 * Authorization rate per acquirer.
 * Query: ?country=CO  (optional filter)
 *
 * Response: [{ acquirer, countries, total, approved, declined, authorizationRate }]
 */
router.get('/acquirers', requireData, (req, res, next) => {
  try {
    const { country } = req.query;
    res.json(analytics.getByAcquirer(country || null));
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/analytics/acquirers/matrix
 * Auth rate per acquirer × country — full routing matrix.
 */
router.get('/acquirers/matrix', requireData, (req, res, next) => {
  try {
    res.json(analytics.getAcquirerCountryMatrix());
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/analytics/countries
 * Per-country breakdown including best acquirer.
 */
router.get('/countries', requireData, (req, res, next) => {
  try {
    res.json(analytics.getByCountry());
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/analytics/countries/:country/best-acquirer
 * Best acquirer for a specific country.
 * Query: ?minSamples=30
 */
router.get('/countries/:country/best_acquirer', requireData, (req, res, next) => {
  try {
    const min_samples = parseInt(req.query.min_samples) || 30;
    res.json(analytics.getBestAcquirerForCountry(req.params.country, min_samples));
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/analytics/bins
 * Auth rates by card BIN (first 6 digits).
 * Query: ?limit=50
 */
router.get('/bins', requireData, (req, res, next) => {
  try {
    const limit = Math.min(200, parseInt(req.query.limit) || 50);
    res.json(analytics.getByBin(limit));
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/analytics/declines
 * Decline reason distribution, categories, top 5 by lost revenue.
 *
 * Answers:
 *   - "What are the top 5 decline reasons costing us the most revenue?"
 *   - "How many declines were soft vs hard?"
 */
router.get('/declines', requireData, (req, res, next) => {
  try {
    res.json(analytics.getDeclineAnalysis());
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/analytics/decline-codes
 * Reference catalog of all supported decline codes and their categories.
 */
router.get('/decline_codes', (req, res) => {
  res.json(getCatalog());
});

module.exports = router;
