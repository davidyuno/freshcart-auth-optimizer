'use strict';

const store = require('../store/dataStore');

const MIN_SAMPLES = 10;

// ── Helpers ───────────────────────────────────────────────────────────────────

function groupBy(transactions, keyFn) {
  const map = new Map();
  for (const tx of transactions) {
    const key = keyFn(tx);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(tx);
  }
  return map;
}

function summarise(txs) {
  const total = txs.length;
  const approved = txs.filter((t) => t.status === 'approved').length;
  const declined = total - approved;
  const authorization_rate = total > 0 ? parseFloat(((approved / total) * 100).toFixed(2)) : null;
  const avg_amount =
    total > 0 ? parseFloat((txs.reduce((s, t) => s + t.amount, 0) / total).toFixed(2)) : null;
  return { total, approved, declined, authorization_rate, avg_amount };
}

function confidenceLevel(sample_size) {
  if (sample_size >= 200) return 'high';
  if (sample_size >= 50) return 'medium';
  return 'low';
}

// ── Scoring ───────────────────────────────────────────────────────────────────

function scoreAcquirer(stats, targetAmount) {
  if (!stats.authorization_rate) return 0;

  const authScore = stats.authorization_rate * 0.6;
  const sampleScore = Math.min(30, Math.log10(stats.total + 1) * 10);

  let amountScore = 5;
  if (targetAmount != null && stats.avg_amount != null && stats.avg_amount > 0) {
    const proximity = 1 - Math.min(1, Math.abs(targetAmount / stats.avg_amount - 1));
    amountScore = proximity * 10;
  }

  return parseFloat((authScore + sampleScore + amountScore).toFixed(2));
}

// ── Public API ────────────────────────────────────────────────────────────────

function recommend({ country, bin_prefix = null, amount = null }) {
  if (!country) throw new Error('country is required');

  const normalCountry = country.toUpperCase();
  let transactions = store.all().filter((t) => t.country === normalCountry);

  if (transactions.length === 0) {
    return {
      country: normalCountry,
      bin_prefix: bin_prefix || null,
      amount: amount || null,
      match_type: 'no_data',
      recommendation: null,
      candidates: [],
      note: 'No transaction data available for this country',
    };
  }

  let match_type = 'country';
  let subset = transactions;

  if (bin_prefix) {
    const exactMatches = transactions.filter(
      (t) => t.bin && t.bin.startsWith(bin_prefix.slice(0, 6))
    );
    if (exactMatches.length >= MIN_SAMPLES) {
      subset = exactMatches;
      match_type = 'bin_exact';
    } else {
      const prefixMatches = transactions.filter(
        (t) => t.bin && t.bin.startsWith(bin_prefix.slice(0, 4))
      );
      if (prefixMatches.length >= MIN_SAMPLES) {
        subset = prefixMatches;
        match_type = 'bin_prefix';
      }
    }
  }

  const candidates = [];
  for (const [acquirer, txs] of groupBy(subset, (t) => t.acquirer)) {
    if (txs.length < MIN_SAMPLES) continue;
    const stats = summarise(txs);
    candidates.push({
      acquirer,
      authorization_rate: stats.authorization_rate,
      sample_size: stats.total,
      approved: stats.approved,
      declined: stats.declined,
      avg_amount: stats.avg_amount,
      confidence: confidenceLevel(stats.total),
      score: scoreAcquirer(stats, amount),
      rationale: buildRationale(acquirer, stats, match_type, bin_prefix),
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0] || null;

  return {
    country: normalCountry,
    bin_prefix: bin_prefix || null,
    amount: amount || null,
    match_type,
    recommendation: best
      ? {
          acquirer: best.acquirer,
          authorization_rate: best.authorization_rate,
          sample_size: best.sample_size,
          confidence: best.confidence,
          score: best.score,
          rationale: best.rationale,
        }
      : null,
    candidates,
    fallback_note:
      match_type === 'country' && bin_prefix
        ? 'Insufficient BIN-level data; recommendation based on country-level performance'
        : null,
  };
}

function buildRationale(acquirer, stats, match_type, bin_prefix) {
  const scope =
    match_type === 'bin_exact'
      ? `BIN ${bin_prefix}`
      : match_type === 'bin_prefix'
      ? `BIN prefix ${bin_prefix?.slice(0, 4)}`
      : 'country';
  return `${acquirer} has a ${stats.authorization_rate}% authorization rate for ${scope} based on ${stats.total} transactions`;
}

function buildRoutingTable() {
  const transactions = store.all();
  const table = {};

  for (const [country, countryTxs] of groupBy(transactions, (t) => t.country)) {
    table[country] = { country_default: null, by_bin: {} };

    const acquirerStats = [];
    for (const [acq, txs] of groupBy(countryTxs, (t) => t.acquirer)) {
      if (txs.length < MIN_SAMPLES) continue;
      const s = summarise(txs);
      acquirerStats.push({ acquirer: acq, ...s });
    }
    acquirerStats.sort((a, b) => (b.authorization_rate || 0) - (a.authorization_rate || 0));
    if (acquirerStats[0]) {
      const best = acquirerStats[0];
      table[country].country_default = {
        acquirer: best.acquirer,
        authorization_rate: best.authorization_rate,
        sample_size: best.total,
        confidence: confidenceLevel(best.total),
      };
    }

    for (const [bin, binTxs] of groupBy(countryTxs.filter((t) => t.bin), (t) => t.bin)) {
      const binStats = [];
      for (const [acq, txs] of groupBy(binTxs, (t) => t.acquirer)) {
        if (txs.length < MIN_SAMPLES) continue;
        const s = summarise(txs);
        binStats.push({ acquirer: acq, ...s });
      }
      binStats.sort((a, b) => (b.authorization_rate || 0) - (a.authorization_rate || 0));
      if (binStats[0]) {
        const best = binStats[0];
        table[country].by_bin[bin] = {
          acquirer: best.acquirer,
          authorization_rate: best.authorization_rate,
          sample_size: best.total,
          confidence: confidenceLevel(best.total),
        };
      }
    }
  }

  return table;
}

module.exports = { recommend, buildRoutingTable, confidenceLevel };
