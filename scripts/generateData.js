'use strict';

/**
 * Synthetic Transaction Data Generator
 *
 * Produces a realistic dataset of payment authorization attempts across
 * Colombia, Peru, and Chile with varied acquirers, BINs, and decline patterns.
 *
 * Design goals:
 *   - ~70-80% overall approval rate (realistic for LATAM e-commerce)
 *   - Auth rates intentionally vary by acquirer × country to make analysis interesting
 *   - At least 30% of declines are soft (retriable)
 *   - 10+ distinct BINs representing different issuing banks
 *   - At least 500 transactions (we generate 1,200 for richer analysis)
 */

const { randomUUID } = require('crypto');
const fs = require('fs');
const path = require('path');

// ── Configuration ─────────────────────────────────────────────────────────────

const TOTAL_TRANSACTIONS = 1200;

const COUNTRIES = ['CO', 'PE', 'CL'];

// Country distribution: CO 45%, PE 30%, CL 25%
const COUNTRY_WEIGHTS = { CO: 0.45, PE: 0.30, CL: 0.25 };

/**
 * Acquirers per country with their base auth rates and processing volumes.
 * These rates reflect the "silent decline epidemic" story:
 *   - Redeban historically good in CO but degraded
 *   - Niubiz solid in PE
 *   - Transbank reliable in CL
 */
const ACQUIRERS = {
  CO: [
    { name: 'Redeban',     weight: 0.55, baseAuthRate: 0.76 }, // degraded (was 0.85)
    { name: 'CredibanCo',  weight: 0.30, baseAuthRate: 0.83 }, // better performer
    { name: 'Kushki_CO',   weight: 0.15, baseAuthRate: 0.71 }, // fintech, lower rate
  ],
  PE: [
    { name: 'Niubiz',      weight: 0.60, baseAuthRate: 0.85 }, // strong in PE
    { name: 'Culqi',       weight: 0.30, baseAuthRate: 0.78 },
    { name: 'Kushki_PE',   weight: 0.10, baseAuthRate: 0.68 },
  ],
  CL: [
    { name: 'Transbank',   weight: 0.65, baseAuthRate: 0.87 }, // dominant + reliable
    { name: 'Khipu',       weight: 0.20, baseAuthRate: 0.73 },
    { name: 'Getnet_CL',   weight: 0.15, baseAuthRate: 0.80 },
  ],
};

/**
 * BINs — first 6 digits representing different issuing banks.
 * Each BIN has a modifier that shifts the auth rate up or down.
 * Some BINs perform poorly with specific acquirers (realistic cross-effect).
 */
const BINS = [
  // Colombia issuers
  { bin: '411111', bank: 'Bancolombia Visa',   country: 'CO', modifier: +0.05 },
  { bin: '514761', bank: 'Davivienda MC',      country: 'CO', modifier: -0.03 },
  { bin: '557615', bank: 'Banco de Bogotá MC', country: 'CO', modifier: +0.02 },
  { bin: '402321', bank: 'BBVA Colombia Visa', country: 'CO', modifier: -0.08 }, // problematic BIN

  // Peru issuers
  { bin: '437655', bank: 'BCP Visa',           country: 'PE', modifier: +0.04 },
  { bin: '531622', bank: 'Interbank MC',        country: 'PE', modifier: +0.01 },
  { bin: '520051', bank: 'BBVA Peru MC',        country: 'PE', modifier: -0.06 },
  { bin: '454742', bank: 'Scotiabank Peru Visa',country: 'PE', modifier: +0.03 },

  // Chile issuers
  { bin: '461700', bank: 'BancoEstado Visa',   country: 'CL', modifier: +0.06 },
  { bin: '543276', bank: 'BCI MC',             country: 'CL', modifier: +0.02 },
  { bin: '521403', bank: 'Santander Chile MC', country: 'CL', modifier: -0.04 },

  // Cross-border cards (any country)
  { bin: '400000', bank: 'Intl Visa Debit',    country: null, modifier: -0.12 }, // high decline
  { bin: '510510', bank: 'Intl MC Debit',      country: null, modifier: -0.09 },
];

/**
 * Decline code pool with probabilities per category.
 * Soft declines make up ~35% of all declines.
 */
const DECLINE_CODES = [
  // Hard (55% of declines)
  { code: 'insufficient_funds',  weight: 0.22, category: 'hard' },
  { code: 'do_not_honor',        weight: 0.15, category: 'hard' },
  { code: 'card_expired',        weight: 0.08, category: 'hard' },
  { code: 'card_blocked',        weight: 0.05, category: 'hard' },
  { code: 'invalid_card',        weight: 0.03, category: 'hard' },
  { code: 'cvv_mismatch',        weight: 0.02, category: 'hard' },

  // Soft (35% of declines)
  { code: 'issuer_timeout',      weight: 0.14, category: 'soft' },
  { code: 'suspected_fraud',     weight: 0.10, category: 'soft' },
  { code: 'try_again_later',     weight: 0.07, category: 'soft' },
  { code: 'exceeds_limit',       weight: 0.04, category: 'soft' },

  // Do-not-retry (10% of declines)
  { code: 'lost_stolen_card',    weight: 0.06, category: 'do_not_retry' },
  { code: 'restricted_card',     weight: 0.02, category: 'do_not_retry' },
  { code: 'security_violation',  weight: 0.02, category: 'do_not_retry' },
];

/**
 * Amount ranges by country (realistic grocery delivery order values in local currency).
 */
const AMOUNT_RANGES = {
  CO: { min: 12000,  max: 280000,  currency: 'COP' }, // Colombian pesos
  PE: { min: 15,     max: 350,     currency: 'PEN' }, // Peruvian soles
  CL: { min: 3000,   max: 85000,   currency: 'CLP' }, // Chilean pesos
};

// ── Utility functions ─────────────────────────────────────────────────────────

function weighted(items) {
  const r = Math.random();
  let cumulative = 0;
  for (const item of items) {
    cumulative += item.weight;
    if (r < cumulative) return item;
  }
  return items[items.length - 1];
}

function randFloat(min, max) {
  return min + Math.random() * (max - min);
}

function randInt(min, max) {
  return Math.floor(randFloat(min, max + 1));
}

/**
 * Clamp auth rate between sensible bounds.
 */
function clamp(rate) {
  return Math.max(0.40, Math.min(0.97, rate));
}

/**
 * Generate a random timestamp spread over the last 30 days.
 */
function randomTimestamp() {
  const now = Date.now();
  const thirtyDaysAgo = now - 30 * 24 * 60 * 60 * 1000;
  return new Date(thirtyDaysAgo + Math.random() * (now - thirtyDaysAgo)).toISOString();
}

// ── Generator ─────────────────────────────────────────────────────────────────

function generate(count = TOTAL_TRANSACTIONS) {
  const transactions = [];

  // Build country pool based on weights
  const countryPool = [];
  for (const [country, weight] of Object.entries(COUNTRY_WEIGHTS)) {
    const n = Math.round(count * weight);
    for (let i = 0; i < n; i++) countryPool.push(country);
  }
  // Fill any rounding gaps
  while (countryPool.length < count) countryPool.push('CO');
  // Shuffle
  countryPool.sort(() => Math.random() - 0.5);

  for (let i = 0; i < count; i++) {
    const country = countryPool[i] || 'CO';
    const acquirerConfig = weighted(ACQUIRERS[country]);

    // Pick a BIN — prefer same-country BINs, occasionally cross-border
    const compatibleBins = Math.random() < 0.12
      ? BINS.filter((b) => b.country === null)
      : BINS.filter((b) => b.country === country || b.country === null);
    const binConfig = compatibleBins[Math.floor(Math.random() * compatibleBins.length)];

    // Effective auth rate = base ± BIN modifier ± small noise
    const noise = (Math.random() - 0.5) * 0.06;
    const effectiveRate = clamp(acquirerConfig.baseAuthRate + (binConfig?.modifier || 0) + noise);

    const approved = Math.random() < effectiveRate;

    // Amount
    const range = AMOUNT_RANGES[country];
    const amount = parseFloat(randFloat(range.min, range.max).toFixed(2));

    // Decline code (only if declined)
    let declineCode = null;
    if (!approved) {
      declineCode = weighted(DECLINE_CODES).code;
    }

    transactions.push({
      id: randomUUID(),
      timestamp: randomTimestamp(),
      acquirer: acquirerConfig.name,
      country,
      bin: binConfig?.bin || null,
      amount,
      currency: range.currency,
      status: approved ? 'approved' : 'declined',
      decline_code: declineCode,
    });
  }

  return transactions;
}

// ── Main ──────────────────────────────────────────────────────────────────────

function main() {
  const transactions = generate(TOTAL_TRANSACTIONS);

  const total = transactions.length;
  const approved = transactions.filter((t) => t.status === 'approved').length;
  const declined = total - approved;
  const softDeclines = transactions.filter(
    (t) => t.status === 'declined' &&
      ['issuer_timeout', 'suspected_fraud', 'try_again_later', 'exceeds_limit'].includes(t.declineCode)
  ).length;

  console.log('\nGenerated transaction dataset:');
  console.log(`  Total:         ${total}`);
  console.log(`  Approved:      ${approved} (${((approved / total) * 100).toFixed(1)}%)`);
  console.log(`  Declined:      ${declined} (${((declined / total) * 100).toFixed(1)}%)`);
  console.log(`  Soft declines: ${softDeclines} (${((softDeclines / declined) * 100).toFixed(1)}% of declines)`);
  console.log(`  Countries:     ${[...new Set(transactions.map((t) => t.country))].join(', ')}`);
  console.log(`  Acquirers:     ${[...new Set(transactions.map((t) => t.acquirer))].join(', ')}`);
  console.log(`  Unique BINs:   ${[...new Set(transactions.map((t) => t.bin).filter(Boolean))].length}`);

  const outputPath = path.join(process.cwd(), 'data', 'transactions.json');
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, JSON.stringify(transactions, null, 2), 'utf8');
  console.log(`\nSaved to: ${outputPath}\n`);
}

main();
