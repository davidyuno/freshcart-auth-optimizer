'use strict';

const spec = {
  openapi: '3.0.3',
  info: {
    title: 'FreshCart Authorization Optimizer API',
    version: '1.0.0',
    description:
      'Analyzes payment transaction decline patterns and surfaces actionable insights to optimize ' +
      'payment routing strategy across Colombia, Peru, and Chile.',
    contact: { name: 'FreshCart Payments Team' },
  },
  servers: [{ url: 'http://localhost:3000', description: 'Local / Docker' }],
  tags: [
    { name: 'Health',       description: 'Service health check' },
    { name: 'Transactions', description: 'Ingest and retrieve raw transaction records' },
    { name: 'Analytics',    description: 'Authorization rate aggregations and decline analysis' },
    { name: 'Routing',      description: 'Smart acquirer routing recommendations' },
  ],

  components: {
    schemas: {

      Transaction: {
        type: 'object',
        properties: {
          id:           { type: 'string',  example: 'a1b2c3d4-0000-0000-0000-000000000001' },
          timestamp:    { type: 'string',  format: 'date-time', example: '2026-02-10T14:32:00.000Z' },
          acquirer:     { type: 'string',  example: 'Redeban' },
          country:      { type: 'string',  example: 'CO', description: 'ISO-2 country code' },
          bin:          { type: 'string',  example: '411111', description: 'First 6 digits of card number' },
          amount:       { type: 'number',  example: 48500 },
          currency:     { type: 'string',  example: 'COP' },
          status:       { type: 'string',  enum: ['approved', 'declined'] },
          decline_code: { type: 'string',  nullable: true, example: 'issuer_timeout' },
        },
        required: ['id', 'acquirer', 'country', 'status'],
      },

      AuthSummary: {
        type: 'object',
        properties: {
          total:              { type: 'integer', example: 540 },
          approved:           { type: 'integer', example: 381 },
          declined:           { type: 'integer', example: 159 },
          authorization_rate: { type: 'number',  example: 70.56, description: 'Percentage of approved transactions' },
        },
      },

      DeclineCodeEntry: {
        type: 'object',
        properties: {
          decline_code:  { type: 'string',  example: 'issuer_timeout' },
          category:      { type: 'string',  enum: ['soft', 'hard', 'do_not_retry'] },
          description:   { type: 'string',  example: 'Issuer did not respond in time' },
          retriable:     { type: 'boolean', example: true },
          count:         { type: 'integer', example: 43 },
          lost_revenue:  { type: 'number',  example: 3909278.09 },
          percentage:    { type: 'number',  example: 14.38 },
        },
      },

      RoutingCandidate: {
        type: 'object',
        properties: {
          acquirer:           { type: 'string',  example: 'CredibanCo' },
          authorization_rate: { type: 'number',  example: 83.54 },
          sample_size:        { type: 'integer', example: 158 },
          approved:           { type: 'integer', example: 132 },
          declined:           { type: 'integer', example: 26 },
          avg_amount:         { type: 'number',  example: 52300 },
          confidence:         { type: 'string',  enum: ['high', 'medium', 'low'] },
          score:              { type: 'number',  example: 74.9 },
          rationale:          { type: 'string',  example: 'CredibanCo has a 83.54% authorization rate for BIN 411111 based on 158 transactions' },
        },
      },

      RoutingRecommendation: {
        type: 'object',
        properties: {
          acquirer:           { type: 'string',  example: 'CredibanCo' },
          authorization_rate: { type: 'number',  example: 83.54 },
          sample_size:        { type: 'integer', example: 158 },
          confidence:         { type: 'string',  enum: ['high', 'medium', 'low'] },
          score:              { type: 'number',  example: 74.9 },
          rationale:          { type: 'string',  example: 'CredibanCo has a 83.54% authorization rate for BIN 411111 based on 158 transactions' },
        },
      },

      RoutingTableEntry: {
        type: 'object',
        properties: {
          acquirer:           { type: 'string',  example: 'Transbank' },
          authorization_rate: { type: 'number',  example: 80.2 },
          sample_size:        { type: 'integer', example: 202 },
          confidence:         { type: 'string',  enum: ['high', 'medium', 'low'] },
        },
      },

      IngestResult: {
        type: 'object',
        properties: {
          message:    { type: 'string',  example: 'Ingestion complete. Store now holds 1200 transactions.' },
          inserted:   { type: 'integer', example: 1200 },
          duplicates: { type: 'integer', example: 0 },
          errors:     { type: 'array', items: { type: 'string' } },
        },
      },

      Error: {
        type: 'object',
        properties: {
          error: { type: 'string', example: 'No transaction data loaded.' },
        },
      },
    },

    parameters: {
      countryPath: {
        name: 'country', in: 'path', required: true,
        schema: { type: 'string', example: 'CO' },
        description: 'ISO-2 country code (CO, PE, CL)',
      },
      page: {
        name: 'page', in: 'query',
        schema: { type: 'integer', default: 1, minimum: 1 },
      },
      limit: {
        name: 'limit', in: 'query',
        schema: { type: 'integer', default: 50, minimum: 1, maximum: 200 },
      },
    },
  },

  paths: {

    // ── Health ────────────────────────────────────────────────────────────────
    '/health': {
      get: {
        tags: ['Health'],
        summary: 'Service health check',
        responses: {
          200: {
            description: 'Service is up',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    status:                { type: 'string',  example: 'ok' },
                    service:               { type: 'string',  example: 'freshcart-auth-optimizer' },
                    transactions_loaded:   { type: 'integer', example: 1200 },
                    uptime:                { type: 'integer', example: 42 },
                  },
                },
              },
            },
          },
        },
      },
    },

    // ── Transactions ──────────────────────────────────────────────────────────
    '/api/transactions': {
      get: {
        tags: ['Transactions'],
        summary: 'List transactions (paginated)',
        parameters: [
          { $ref: '#/components/parameters/page' },
          { $ref: '#/components/parameters/limit' },
        ],
        responses: {
          200: {
            description: 'Paginated list',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    data:  { type: 'array', items: { $ref: '#/components/schemas/Transaction' } },
                    total: { type: 'integer', example: 1200 },
                    page:  { type: 'integer', example: 1 },
                    pages: { type: 'integer', example: 24 },
                    limit: { type: 'integer', example: 50 },
                  },
                },
              },
            },
          },
        },
      },
      delete: {
        tags: ['Transactions'],
        summary: 'Clear all transactions from the store',
        responses: {
          200: {
            description: 'Store cleared',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { message: { type: 'string', example: 'Cleared 1200 transactions from store.' } },
                },
              },
            },
          },
        },
      },
    },

    '/api/transactions/{id}': {
      get: {
        tags: ['Transactions'],
        summary: 'Get a single transaction by ID',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' }, description: 'Transaction UUID' },
        ],
        responses: {
          200: { description: 'Transaction',  content: { 'application/json': { schema: { $ref: '#/components/schemas/Transaction' } } } },
          404: { description: 'Not found',    content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        },
      },
    },

    '/api/transactions/ingest': {
      post: {
        tags: ['Transactions'],
        summary: 'Bulk-ingest transaction records',
        description: 'Accepts a bare array `[...]` or `{ "transactions": [...] }`. Deduplicates by `id`.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                oneOf: [
                  { type: 'array', items: { $ref: '#/components/schemas/Transaction' } },
                  {
                    type: 'object',
                    required: ['transactions'],
                    properties: {
                      transactions: { type: 'array', items: { $ref: '#/components/schemas/Transaction' } },
                    },
                  },
                ],
              },
              example: {
                transactions: [{
                  id: 'txn-001', acquirer: 'Redeban', country: 'CO',
                  status: 'declined', decline_code: 'issuer_timeout',
                  bin: '411111', amount: 48000, currency: 'COP',
                  timestamp: '2026-02-23T10:00:00Z',
                }],
              },
            },
          },
        },
        responses: {
          200: { description: 'Ingestion result', content: { 'application/json': { schema: { $ref: '#/components/schemas/IngestResult' } } } },
          400: { description: 'Bad request',      content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        },
      },
    },

    '/api/transactions/load_seed': {
      post: {
        tags: ['Transactions'],
        summary: 'Load pre-generated seed dataset from disk',
        description: 'Loads `data/transactions.json` (generated at build time). Idempotent — deduplicates by id.',
        responses: {
          200: { description: 'Seed loaded',         content: { 'application/json': { schema: { $ref: '#/components/schemas/IngestResult' } } } },
          404: { description: 'Seed file not found', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        },
      },
    },

    // ── Analytics ─────────────────────────────────────────────────────────────
    '/api/analytics/overview': {
      get: {
        tags: ['Analytics'],
        summary: 'Overall authorization rate + per-country breakdown',
        responses: {
          200: {
            description: 'Overview metrics',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    overall: {
                      allOf: [
                        { $ref: '#/components/schemas/AuthSummary' },
                        {
                          type: 'object',
                          properties: {
                            total_revenue: { type: 'string', example: '66842299.60' },
                            lost_revenue:  { type: 'string', example: '27256948.25' },
                          },
                        },
                      ],
                    },
                    by_country: {
                      type: 'array',
                      items: {
                        allOf: [
                          { $ref: '#/components/schemas/AuthSummary' },
                          { type: 'object', properties: { country: { type: 'string', example: 'CL' } } },
                        ],
                      },
                    },
                  },
                },
                example: {
                  overall: { total: 1200, approved: 901, declined: 299, authorization_rate: 75.08, total_revenue: '66842299.60', lost_revenue: '27256948.25' },
                  by_country: [
                    { country: 'PE', total: 360, approved: 286, declined: 74, authorization_rate: 79.44 },
                    { country: 'CL', total: 300, approved: 234, declined: 66, authorization_rate: 78.0 },
                    { country: 'CO', total: 540, approved: 381, declined: 159, authorization_rate: 70.56 },
                  ],
                },
              },
            },
          },
          422: { description: 'No data loaded', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        },
      },
    },

    '/api/analytics/acquirers': {
      get: {
        tags: ['Analytics'],
        summary: 'Authorization rate per acquirer',
        description: 'Ranked by auth rate. Optionally filter to a single country.',
        parameters: [
          { name: 'country', in: 'query', schema: { type: 'string', example: 'CO' }, description: 'Optional ISO-2 country filter' },
        ],
        responses: {
          200: {
            description: 'Acquirer list',
            content: {
              'application/json': {
                schema: {
                  type: 'array',
                  items: {
                    allOf: [
                      { $ref: '#/components/schemas/AuthSummary' },
                      {
                        type: 'object',
                        properties: {
                          acquirer:  { type: 'string', example: 'Niubiz' },
                          countries: { type: 'array', items: { type: 'string' }, example: ['PE'] },
                        },
                      },
                    ],
                  },
                },
              },
            },
          },
          422: { description: 'No data loaded', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        },
      },
    },

    '/api/analytics/acquirers/matrix': {
      get: {
        tags: ['Analytics'],
        summary: 'Acquirer × country routing matrix',
        description: 'Auth rate for every acquirer × country combination.',
        responses: {
          200: {
            description: 'Matrix rows',
            content: {
              'application/json': {
                schema: {
                  type: 'array',
                  items: {
                    allOf: [
                      { $ref: '#/components/schemas/AuthSummary' },
                      {
                        type: 'object',
                        properties: {
                          acquirer: { type: 'string', example: 'Transbank' },
                          country:  { type: 'string', example: 'CL' },
                        },
                      },
                    ],
                  },
                },
              },
            },
          },
          422: { description: 'No data loaded', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        },
      },
    },

    '/api/analytics/countries': {
      get: {
        tags: ['Analytics'],
        summary: 'Per-country breakdown with best acquirer',
        responses: {
          200: {
            description: 'Country summaries',
            content: {
              'application/json': {
                schema: {
                  type: 'array',
                  items: {
                    allOf: [
                      { $ref: '#/components/schemas/AuthSummary' },
                      {
                        type: 'object',
                        properties: {
                          country:          { type: 'string', example: 'CO' },
                          best_acquirer:    { $ref: '#/components/schemas/AuthSummary' },
                          acquirer_ranking: { type: 'array', items: { $ref: '#/components/schemas/AuthSummary' } },
                        },
                      },
                    ],
                  },
                },
              },
            },
          },
          422: { description: 'No data loaded', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        },
      },
    },

    '/api/analytics/countries/{country}/best_acquirer': {
      get: {
        tags: ['Analytics'],
        summary: 'Best acquirer for a specific country',
        parameters: [
          { $ref: '#/components/parameters/countryPath' },
          {
            name: 'min_samples', in: 'query',
            schema: { type: 'integer', default: 30, minimum: 1 },
            description: 'Minimum transactions for an acquirer to be considered reliable',
          },
        ],
        responses: {
          200: {
            description: 'Best acquirer recommendation',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    country:            { type: 'string',  example: 'CO' },
                    total_transactions: { type: 'integer', example: 540 },
                    acquirers: {
                      type: 'array',
                      items: {
                        allOf: [
                          { $ref: '#/components/schemas/AuthSummary' },
                          {
                            type: 'object',
                            properties: {
                              acquirer: { type: 'string' },
                              reliable: { type: 'boolean' },
                            },
                          },
                        ],
                      },
                    },
                    recommendation: {
                      type: 'object', nullable: true,
                      properties: {
                        acquirer:           { type: 'string',  example: 'CredibanCo' },
                        authorization_rate: { type: 'number',  example: 76.27 },
                        sample_size:        { type: 'integer', example: 177 },
                        confidence:         { type: 'string',  enum: ['high', 'medium', 'low'] },
                      },
                    },
                  },
                },
                example: {
                  country: 'CO', total_transactions: 540,
                  recommendation: { acquirer: 'CredibanCo', authorization_rate: 76.27, sample_size: 177, confidence: 'high' },
                },
              },
            },
          },
          422: { description: 'No data loaded', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        },
      },
    },

    '/api/analytics/bins': {
      get: {
        tags: ['Analytics'],
        summary: 'Authorization rates by card BIN',
        description: 'Sorted by transaction volume. Each entry includes a per-acquirer breakdown.',
        parameters: [
          {
            name: 'limit', in: 'query',
            schema: { type: 'integer', default: 50, minimum: 1, maximum: 200 },
            description: 'Max BINs to return',
          },
        ],
        responses: {
          200: {
            description: 'BIN metrics',
            content: {
              'application/json': {
                schema: {
                  type: 'array',
                  items: {
                    allOf: [
                      { $ref: '#/components/schemas/AuthSummary' },
                      {
                        type: 'object',
                        properties: {
                          bin:          { type: 'string', example: '411111' },
                          best_acquirer: { type: 'string', example: 'CredibanCo' },
                          acquirers:    { type: 'array', items: { $ref: '#/components/schemas/AuthSummary' } },
                        },
                      },
                    ],
                  },
                },
              },
            },
          },
          422: { description: 'No data loaded', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        },
      },
    },

    '/api/analytics/declines': {
      get: {
        tags: ['Analytics'],
        summary: 'Full decline pattern analysis',
        description: 'Decline reasons by code, soft/hard/do_not_retry category totals, per-acquirer top codes, and top-5 by lost revenue.',
        responses: {
          200: {
            description: 'Decline analysis',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    total_declined: { type: 'integer', example: 299 },
                    by_code: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/DeclineCodeEntry' },
                    },
                    by_category: {
                      type: 'object',
                      additionalProperties: {
                        type: 'object',
                        properties: {
                          count:        { type: 'integer' },
                          percentage:   { type: 'number' },
                          lost_revenue: { type: 'number' },
                        },
                      },
                      example: {
                        soft:         { count: 94,  percentage: 31.44, lost_revenue: 9291912.07 },
                        hard:         { count: 167, percentage: 55.85, lost_revenue: 14366787.9 },
                        do_not_retry: { count: 38,  percentage: 12.71, lost_revenue: 3598248.28 },
                      },
                    },
                    by_acquirer: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          acquirer:          { type: 'string' },
                          total_declined:    { type: 'integer' },
                          top_decline_code:  { type: 'string' },
                          top_decline_count: { type: 'integer' },
                        },
                      },
                    },
                    top_5_by_revenue: {
                      type: 'array',
                      items: { $ref: '#/components/schemas/DeclineCodeEntry' },
                      description: 'Top 5 decline codes by lost revenue',
                    },
                  },
                },
              },
            },
          },
          422: { description: 'No data loaded', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        },
      },
    },

    '/api/analytics/decline_codes': {
      get: {
        tags: ['Analytics'],
        summary: 'Reference catalog of all supported decline codes',
        responses: {
          200: {
            description: 'Decline code catalog',
            content: {
              'application/json': {
                schema: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      code:             { type: 'string',  example: 'issuer_timeout' },
                      category:         { type: 'string',  enum: ['soft', 'hard', 'do_not_retry'] },
                      description:      { type: 'string' },
                      retriable:        { type: 'boolean' },
                      customer_message: { type: 'string' },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },

    // ── Routing ───────────────────────────────────────────────────────────────
    '/api/routing/recommend': {
      get: {
        tags: ['Routing'],
        summary: 'Get routing recommendation (GET)',
        parameters: [
          { name: 'country',    in: 'query', required: true, schema: { type: 'string', example: 'CO' } },
          { name: 'bin_prefix', in: 'query', schema: { type: 'string', example: '411111' }, description: 'First 4-6 digits of card BIN (optional)' },
          { name: 'amount',     in: 'query', schema: { type: 'number', example: 50000 },    description: 'Transaction amount (optional)' },
        ],
        responses: {
          200: { description: 'Routing recommendation', content: { 'application/json': { schema: { $ref: '#/components/schemas/RoutingResult' } } } },
          400: { description: 'Missing country',        content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
          422: { description: 'No data loaded',         content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        },
      },
      post: {
        tags: ['Routing'],
        summary: 'Get routing recommendation (POST)',
        description:
          'Given country, BIN prefix, and amount, recommends the best acquirer based on historical performance. ' +
          'Falls back: BIN-exact → BIN-prefix → country-level.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['country'],
                properties: {
                  country:    { type: 'string', example: 'CO',     description: 'ISO-2 country code' },
                  bin_prefix: { type: 'string', example: '411111', description: 'First 4-6 digits of BIN (optional)' },
                  amount:     { type: 'number', example: 50000,    description: 'Transaction amount (optional)' },
                },
              },
              example: { country: 'CO', bin_prefix: '411111', amount: 50000 },
            },
          },
        },
        responses: {
          200: { description: 'Routing recommendation', content: { 'application/json': { schema: { $ref: '#/components/schemas/RoutingResult' } } } },
          400: { description: 'Missing country',        content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
          422: { description: 'No data loaded',         content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        },
      },
    },

    '/api/routing/table': {
      get: {
        tags: ['Routing'],
        summary: 'Full pre-computed routing table',
        description: 'Best acquirer for every country (country_default) and every BIN (by_bin). Export as a static routing config.',
        responses: {
          200: {
            description: 'Routing table keyed by country',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  additionalProperties: {
                    type: 'object',
                    properties: {
                      country_default: { $ref: '#/components/schemas/RoutingTableEntry' },
                      by_bin: {
                        type: 'object',
                        additionalProperties: { $ref: '#/components/schemas/RoutingTableEntry' },
                      },
                    },
                  },
                },
                example: {
                  CO: {
                    country_default: { acquirer: 'CredibanCo', authorization_rate: 76.27, sample_size: 177, confidence: 'high' },
                    by_bin: { '411111': { acquirer: 'Redeban', authorization_rate: 81.82, sample_size: 44, confidence: 'low' } },
                  },
                },
              },
            },
          },
          422: { description: 'No data loaded', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        },
      },
    },
  },
};

// Routing result schema (referenced by both GET and POST /recommend)
spec.components.schemas.RoutingResult = {
  type: 'object',
  properties: {
    country:        { type: 'string',  example: 'CO' },
    bin_prefix:     { type: 'string',  nullable: true, example: '411111' },
    amount:         { type: 'number',  nullable: true, example: 50000 },
    match_type:     { type: 'string',  enum: ['bin_exact', 'bin_prefix', 'country', 'no_data'] },
    recommendation: { $ref: '#/components/schemas/RoutingRecommendation' },
    candidates:     { type: 'array', items: { $ref: '#/components/schemas/RoutingCandidate' } },
    fallback_note:  { type: 'string',  nullable: true },
  },
};

module.exports = spec;
