'use strict';

const store = require('../store/dataStore');
const { classify } = require('./classificationService');

// ── Helpers ──────────────────────────────────────────────────────────────────

function authRate(approved, total) {
  if (total === 0) return null;
  return parseFloat(((approved / total) * 100).toFixed(2));
}

function summarise(transactions) {
  const total = transactions.length;
  const approved = transactions.filter((t) => t.status === 'approved').length;
  const declined = total - approved;
  return {
    total,
    approved,
    declined,
    authorization_rate: authRate(approved, total),
  };
}

function groupBy(transactions, keyFn) {
  const map = new Map();
  for (const tx of transactions) {
    const key = keyFn(tx);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(tx);
  }
  return map;
}

// ── Overview ─────────────────────────────────────────────────────────────────

function getOverview() {
  const transactions = store.all();

  const overall = {
    ...summarise(transactions),
    total_revenue: transactions
      .filter((t) => t.status === 'approved')
      .reduce((s, t) => s + t.amount, 0)
      .toFixed(2),
    lost_revenue: transactions
      .filter((t) => t.status === 'declined')
      .reduce((s, t) => s + t.amount, 0)
      .toFixed(2),
  };

  const by_country = [];
  for (const [country, txs] of groupBy(transactions, (t) => t.country)) {
    by_country.push({ country, ...summarise(txs) });
  }
  by_country.sort((a, b) => (b.authorization_rate || 0) - (a.authorization_rate || 0));

  return { overall, by_country };
}

// ── By Acquirer ───────────────────────────────────────────────────────────────

function getByAcquirer(country = null) {
  let transactions = store.all();
  if (country) transactions = transactions.filter((t) => t.country === country.toUpperCase());

  const results = [];
  for (const [acquirer, txs] of groupBy(transactions, (t) => t.acquirer)) {
    const countries = [...new Set(txs.map((t) => t.country))].sort();
    results.push({ acquirer, countries, ...summarise(txs) });
  }
  results.sort((a, b) => (b.authorization_rate || 0) - (a.authorization_rate || 0));
  return results;
}

function getAcquirerCountryMatrix() {
  const transactions = store.all();
  const rows = [];

  for (const [acquirer, acquirerTxs] of groupBy(transactions, (t) => t.acquirer)) {
    for (const [country, txs] of groupBy(acquirerTxs, (t) => t.country)) {
      rows.push({ acquirer, country, ...summarise(txs) });
    }
  }
  rows.sort((a, b) => a.country.localeCompare(b.country) || (b.authorization_rate || 0) - (a.authorization_rate || 0));
  return rows;
}

// ── By Country ────────────────────────────────────────────────────────────────

function getByCountry() {
  const transactions = store.all();
  const results = [];

  for (const [country, countryTxs] of groupBy(transactions, (t) => t.country)) {
    const acquirer_ranking = [];
    for (const [acquirer, txs] of groupBy(countryTxs, (t) => t.acquirer)) {
      acquirer_ranking.push({ acquirer, ...summarise(txs) });
    }
    acquirer_ranking.sort((a, b) => (b.authorization_rate || 0) - (a.authorization_rate || 0));

    results.push({
      country,
      ...summarise(countryTxs),
      best_acquirer: acquirer_ranking[0] || null,
      acquirer_ranking,
    });
  }
  results.sort((a, b) => a.country.localeCompare(b.country));
  return results;
}

// ── By BIN ────────────────────────────────────────────────────────────────────

function getByBin(limit = 50) {
  const transactions = store.all().filter((t) => t.bin);
  const results = [];

  for (const [bin, txs] of groupBy(transactions, (t) => t.bin)) {
    const acquirer_breakdown = [];
    for (const [acquirer, aTxs] of groupBy(txs, (t) => t.acquirer)) {
      acquirer_breakdown.push({ acquirer, ...summarise(aTxs) });
    }
    acquirer_breakdown.sort((a, b) => (b.authorization_rate || 0) - (a.authorization_rate || 0));

    results.push({
      bin,
      ...summarise(txs),
      best_acquirer: acquirer_breakdown[0]?.acquirer || null,
      acquirers: acquirer_breakdown,
    });
  }

  results.sort((a, b) => b.total - a.total);
  return results.slice(0, limit);
}

// ── Decline Analysis ──────────────────────────────────────────────────────────

function getDeclineAnalysis() {
  const transactions = store.all();
  const declined = transactions.filter((t) => t.status === 'declined');
  const total_declined = declined.length;

  if (total_declined === 0) {
    return { total_declined: 0, by_code: [], by_category: {}, by_acquirer: [] };
  }

  // ── By code ──
  const codeMap = new Map();
  for (const tx of declined) {
    const code = tx.decline_code || 'unknown';
    if (!codeMap.has(code)) codeMap.set(code, { count: 0, revenue: 0 });
    const entry = codeMap.get(code);
    entry.count++;
    entry.revenue += tx.amount;
  }

  const by_code = [];
  for (const [code, stats] of codeMap) {
    const meta = classify(code);
    by_code.push({
      decline_code: code,
      category: meta.category,
      description: meta.description,
      retriable: meta.retriable,
      count: stats.count,
      lost_revenue: parseFloat(stats.revenue.toFixed(2)),
      percentage: parseFloat(((stats.count / total_declined) * 100).toFixed(2)),
    });
  }
  by_code.sort((a, b) => b.count - a.count);

  // ── By category ──
  const categoryTotals = { soft: 0, hard: 0, do_not_retry: 0, unknown: 0 };
  const categoryRevenue = { soft: 0, hard: 0, do_not_retry: 0, unknown: 0 };

  for (const tx of declined) {
    const meta = classify(tx.decline_code);
    const cat = meta.category || 'unknown';
    categoryTotals[cat] = (categoryTotals[cat] || 0) + 1;
    categoryRevenue[cat] = (categoryRevenue[cat] || 0) + tx.amount;
  }

  const by_category = {};
  for (const [cat, count] of Object.entries(categoryTotals)) {
    if (count === 0) continue;
    by_category[cat] = {
      count,
      percentage: parseFloat(((count / total_declined) * 100).toFixed(2)),
      lost_revenue: parseFloat((categoryRevenue[cat] || 0).toFixed(2)),
    };
  }

  // ── By acquirer ──
  const by_acquirer = [];
  for (const [acquirer, txs] of groupBy(declined, (t) => t.acquirer)) {
    const topCode = [...groupBy(txs, (t) => t.decline_code || 'unknown').entries()]
      .sort((a, b) => b[1].length - a[1].length)[0];
    by_acquirer.push({
      acquirer,
      total_declined: txs.length,
      top_decline_code: topCode ? topCode[0] : null,
      top_decline_count: topCode ? topCode[1].length : 0,
    });
  }
  by_acquirer.sort((a, b) => b.total_declined - a.total_declined);

  const top_5_by_revenue = [...by_code]
    .sort((a, b) => b.lost_revenue - a.lost_revenue)
    .slice(0, 5);

  return { total_declined, by_code, by_category, by_acquirer, top_5_by_revenue };
}

// ── Best Acquirer ─────────────────────────────────────────────────────────────

function getBestAcquirerForCountry(country, min_samples = 30) {
  const transactions = store.all().filter((t) => t.country === country.toUpperCase());

  if (transactions.length === 0) {
    return { country: country.toUpperCase(), acquirers: [], recommendation: null };
  }

  const acquirers = [];
  for (const [acquirer, txs] of groupBy(transactions, (t) => t.acquirer)) {
    const s = summarise(txs);
    acquirers.push({ acquirer, ...s, reliable: s.total >= min_samples });
  }
  acquirers.sort((a, b) => (b.authorization_rate || 0) - (a.authorization_rate || 0));

  const recommendation = acquirers.filter((a) => a.reliable)[0] || acquirers[0] || null;

  return {
    country: country.toUpperCase(),
    total_transactions: transactions.length,
    acquirers,
    recommendation: recommendation
      ? {
          acquirer: recommendation.acquirer,
          authorization_rate: recommendation.authorization_rate,
          sample_size: recommendation.total,
          confidence: recommendation.reliable ? 'high' : 'low',
        }
      : null,
  };
}

module.exports = {
  getOverview,
  getByAcquirer,
  getAcquirerCountryMatrix,
  getByCountry,
  getByBin,
  getDeclineAnalysis,
  getBestAcquirerForCountry,
};
