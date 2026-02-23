# FreshCart Authorization Optimizer

A backend service that analyzes payment transaction decline patterns and surfaces actionable insights to optimize routing strategy — built for Yuno's technical challenge.

## Quick Start (Docker)

```bash
# Build and start (all-in-one)
docker compose up --build

# The service starts at http://localhost:3000
# Seed data is auto-loaded on startup (1,200 transactions)
```

> **No Node.js required locally** — Docker handles everything including test data generation.

---

## Architecture

```
src/
├── app.js                           # Express entry point + auto-seed loader
├── store/dataStore.js               # In-memory store (Map<id, transaction>)
├── services/
│   ├── classificationService.js    # Decline code → soft / hard / do_not_retry
│   ├── analyticsService.js         # Auth rate aggregations by all dimensions
│   └── routingService.js           # Smart routing recommendations with scoring
└── routes/
    ├── transactions.js              # Ingest, list, clear
    ├── analytics.js                 # All insight endpoints
    └── routing.js                   # Routing recommendations
scripts/
└── generateData.js                  # Synthetic dataset generator (1,200 records)
data/
└── transactions.json                # Generated at build time, auto-loaded
```

**Design decisions:**

- **In-memory store** — No database. A `Map<id, transaction>` is sufficient for analytics on ≤50k records and avoids all operational overhead. Data is hydrated from a JSON file at startup and survives restarts via a mounted Docker volume.
- **On-demand aggregation** — All metrics are computed on each request via a single pass over the transaction array. This is fast enough at this scale and avoids stale-cache bugs.
- **Decline classification** — A static lookup table maps each acquirer decline code to `soft`, `hard`, or `do_not_retry`. This mirrors how real payment platforms work; the table is easily extensible.
- **Routing scoring** — A weighted composite score (60% auth rate + 30% sample-size reliability + 10% amount proximity) ranks acquirers rather than using raw auth rate alone. This prevents misleading recommendations from low-volume acquirers with lucky streaks.

---

## API Reference

### Health

```
GET /health
```
```json
{
  "status": "ok",
  "service": "freshcart-auth-optimizer",
  "transactionsLoaded": 1200,
  "uptime": 42
}
```

---

### Transactions

#### Load seed data
```
POST /api/transactions/load-seed
```
Loads the pre-generated `data/transactions.json`. Idempotent (deduplicates by id).

```bash
curl -X POST http://localhost:3000/api/transactions/load-seed
```

#### Ingest custom data
```
POST /api/transactions/ingest
Content-Type: application/json

{ "transactions": [ {...}, {...} ] }
```
or bare array `[{...}, {...}]`. Each record must have: `id`, `acquirer`, `country`, `status` (`approved`/`declined`), and optionally `bin`, `amount`, `currency`, `declineCode`, `timestamp`.

#### List transactions
```
GET /api/transactions?page=1&limit=50
```

#### Clear store
```
DELETE /api/transactions
```

---

### Analytics

#### Overview — auth rate overall and by country
```
GET /api/analytics/overview
```
```json
{
  "overall": {
    "total": 1200, "approved": 911, "declined": 289,
    "authorizationRate": 75.92,
    "totalRevenue": "69510848.97", "lostRevenue": "22918057.47"
  },
  "byCountry": [
    { "country": "CL", "total": 300, "approved": 250, "authorizationRate": 83.33 },
    { "country": "PE", "total": 360, "approved": 274, "authorizationRate": 76.11 },
    { "country": "CO", "total": 540, "approved": 387, "authorizationRate": 71.67 }
  ]
}
```

#### Acquirer performance
```
GET /api/analytics/acquirers           # all acquirers
GET /api/analytics/acquirers?country=CO # filtered by country
GET /api/analytics/acquirers/matrix    # full acquirer × country matrix
```

#### Country breakdown with best acquirer
```
GET /api/analytics/countries
GET /api/analytics/countries/CO/best-acquirer
GET /api/analytics/countries/CO/best-acquirer?minSamples=50
```
```json
{
  "country": "CO",
  "recommendation": {
    "acquirer": "CredibanCo",
    "authorizationRate": 83.54,
    "sampleSize": 158,
    "confidence": "high"
  }
}
```

#### BIN-level auth rates
```
GET /api/analytics/bins
GET /api/analytics/bins?limit=20
```

#### Decline analysis — the key diagnostic view
```
GET /api/analytics/declines
```
Returns:
- `byCode` — every decline code with count, % share, lost revenue, and retriable flag
- `byCategory` — soft / hard / do_not_retry totals and lost revenue
- `byAcquirer` — top decline code per acquirer
- `top5ByRevenue` — the 5 decline reasons costing the most money

Example excerpt:
```json
{
  "byCategory": {
    "soft":        { "count": 119, "percentage": 41.18, "lostRevenue": 9106191.18 },
    "hard":        { "count": 145, "percentage": 50.17, "lostRevenue": 11335592.18 },
    "do_not_retry":{ "count": 25,  "percentage": 8.65,  "lostRevenue": 2476274.11 }
  }
}
```

#### Decline code catalog (reference)
```
GET /api/analytics/decline-codes
```

---

### Smart Routing (Stretch Goal)

#### Recommend acquirer for a transaction context
```
POST /api/routing/recommend
Content-Type: application/json

{
  "country": "CO",         // required
  "binPrefix": "411111",   // optional — first 4-6 BIN digits
  "amount": 50000          // optional — transaction amount
}
```

Also available as GET:
```
GET /api/routing/recommend?country=CO&binPrefix=411111&amount=50000
```

```json
{
  "country": "CO",
  "binPrefix": "411111",
  "matchType": "bin_exact",
  "recommendation": {
    "acquirer": "CredibanCo",
    "authorizationRate": 93.75,
    "sampleSize": 32,
    "confidence": "low",
    "score": 74.9,
    "rationale": "CredibanCo has a 93.75% authorization rate for BIN 411111 based on 32 transactions"
  },
  "candidates": [ ... ],
  "fallbackNote": null
}
```

`matchType` indicates how the recommendation was derived:
- `bin_exact` — sufficient data for the exact 6-digit BIN
- `bin_prefix` — fell back to 4-digit BIN prefix
- `country` — no BIN data; country-level performance used

Confidence levels: `high` (≥200 transactions), `medium` (50–199), `low` (<50)

#### Full routing table
```
GET /api/routing/table
```
Pre-computed best acquirer for every country and BIN combination. Useful for exporting as a routing config.

---

## Decline Classification Logic

Decline codes are mapped to three categories:

| Category | Meaning | Action | Example Codes |
|---|---|---|---|
| `soft` | Temporary / transient | Retry (possibly via different acquirer) | `issuer_timeout`, `suspected_fraud`, `try_again_later`, `exceeds_limit` |
| `hard` | Permanent card issue | Offer alternative payment method | `insufficient_funds`, `card_expired`, `do_not_honor`, `card_blocked` |
| `do_not_retry` | Fraud / compliance | Flag for review, never retry | `lost_stolen_card`, `restricted_card`, `security_violation` |

The classification table lives in `src/services/classificationService.js` and is the single source of truth — used by both the analytics service and the API reference endpoint.

---

## Test Dataset

Generated by `scripts/generateData.js` — **1,200 transactions** across:

| Country | Acquirers | Approx. Auth Rate |
|---|---|---|
| Colombia (CO) | Redeban (degraded: ~67%), CredibanCo (best: ~84%), Kushki_CO (~67%) | ~72% |
| Peru (PE) | Niubiz (best: ~80%), Culqi (~72%), Kushki_PE (~64%) | ~76% |
| Chile (CL) | Transbank (best: ~89%), Getnet_CL (~87%), Khipu (~66%) | ~83% |

- **Overall auth rate:** ~76% (reflects the "silent decline epidemic")
- **Soft declines:** ~41% of all declines (retriable)
- **13 unique BINs** representing different issuing banks
- **Spread over last 30 days** of timestamps
- BINs have individual modifiers (e.g., `402321` BBVA Colombia has -8% vs base rate)
- Cross-border debit cards have -9% to -12% modifiers (realistic higher decline rate)

To regenerate a fresh dataset:
```bash
docker compose run --rm freshcart-optimizer node scripts/generateData.js
```

---

## Running Without Docker

If you have Node.js ≥20 installed:

```bash
npm install
npm run generate-data   # creates data/transactions.json
npm start
```

---

## Example curl Session

```bash
# 1. Check health
curl http://localhost:3000/health

# 2. Get overall auth rate
curl http://localhost:3000/api/analytics/overview

# 3. Which acquirer should we route Colombian Visa cards to?
curl "http://localhost:3000/api/analytics/countries/CO/best-acquirer"

# 4. Top 5 decline reasons by lost revenue
curl http://localhost:3000/api/analytics/declines | jq '.top5ByRevenue'

# 5. Soft vs hard vs do-not-retry split
curl http://localhost:3000/api/analytics/declines | jq '.byCategory'

# 6. Smart routing recommendation
curl -X POST http://localhost:3000/api/routing/recommend \
  -H "Content-Type: application/json" \
  -d '{"country":"CO","binPrefix":"411111","amount":50000}'

# 7. Full routing table for all countries
curl http://localhost:3000/api/routing/table

# 8. Load your own dataset
curl -X POST http://localhost:3000/api/transactions/ingest \
  -H "Content-Type: application/json" \
  -d '{"transactions":[{"id":"t1","acquirer":"Redeban","country":"CO","status":"declined","declineCode":"issuer_timeout","bin":"411111","amount":45000,"currency":"COP"}]}'
```
