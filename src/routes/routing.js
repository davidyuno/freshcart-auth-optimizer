'use strict';

const { Router } = require('express');
const { recommend, buildRoutingTable } = require('../services/routingService');
const store = require('../store/dataStore');

const router = Router();

function requireData(req, res, next) {
  if (store.isEmpty()) {
    return res.status(422).json({
      error: 'No transaction data loaded. POST to /api/transactions/load-seed first.',
    });
  }
  next();
}

/**
 * POST /api/routing/recommend
 * Get smart routing recommendation for a transaction.
 *
 * Body:
 *   {
 *     "country": "CO",         // required - ISO-2 country code
 *     "binPrefix": "411111",   // optional - first 4-6 digits of BIN
 *     "amount": 35000          // optional - transaction amount
 *   }
 *
 * Response:
 *   {
 *     country, binPrefix, amount, matchType,
 *     recommendation: { acquirer, authorizationRate, sampleSize, confidence, score, rationale },
 *     candidates: [...],
 *     fallbackNote
 *   }
 */
router.post('/recommend', requireData, (req, res, next) => {
  try {
    const { country, bin_prefix, amount } = req.body;

    if (!country) {
      return res.status(400).json({ error: '`country` is required in request body' });
    }

    const result = recommend({
      country,
      bin_prefix: bin_prefix || null,
      amount: amount != null ? parseFloat(amount) : null,
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/routing/recommend
 * Same as POST but via query string (easier to use with curl/browser).
 * Query: ?country=CO&binPrefix=411111&amount=35000
 */
router.get('/recommend', requireData, (req, res, next) => {
  try {
    const { country, bin_prefix, amount } = req.query;

    if (!country) {
      return res.status(400).json({ error: '`country` query param is required' });
    }

    const result = recommend({
      country,
      bin_prefix: bin_prefix || null,
      amount: amount != null ? parseFloat(amount) : null,
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/routing/table
 * Full pre-computed routing table: best acquirer per country and per BIN.
 * Useful for exporting as a config or caching on the client side.
 */
router.get('/table', requireData, (req, res, next) => {
  try {
    res.json(buildRoutingTable());
  } catch (err) {
    next(err);
  }
});

module.exports = router;
