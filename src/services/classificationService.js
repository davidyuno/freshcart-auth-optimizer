'use strict';

/**
 * Decline Code Classification Service
 *
 * Maps raw decline codes into three actionable categories:
 *   - soft:          Temporary — worth retrying
 *   - hard:          Permanent — offer alternative payment method
 *   - do_not_retry:  Fraud/compliance — never retry, flag for review
 */

const DECLINE_CODES = {
  // ── SOFT ──────────────────────────────────────────────────────────────────
  issuer_timeout:      { category: 'soft', description: 'Issuer did not respond in time',                              retriable: true,  customer_message: 'Please try again' },
  try_again_later:     { category: 'soft', description: 'Issuer requested retry',                                      retriable: true,  customer_message: 'Please try again in a few moments' },
  suspected_fraud:     { category: 'soft', description: 'Issuer flagged as suspicious — customer should contact bank', retriable: true,  customer_message: 'Please contact your bank to authorize this transaction' },
  exceeds_limit:       { category: 'soft', description: 'Transaction exceeds the card daily/monthly limit',            retriable: true,  customer_message: 'Transaction exceeds your card limit. Try a smaller amount or a different card' },
  service_not_allowed: { category: 'soft', description: 'Card not enabled for this merchant category',                 retriable: true,  customer_message: 'Your card is not enabled for this type of purchase. Please contact your bank' },
  pick_up_card:        { category: 'soft', description: 'Issuer requested card pick-up (temporary block)',             retriable: true,  customer_message: 'Please contact your bank' },
  system_error:        { category: 'soft', description: 'Acquirer/network system error',                               retriable: true,  customer_message: 'A system error occurred. Please try again' },

  // ── HARD ──────────────────────────────────────────────────────────────────
  insufficient_funds:  { category: 'hard', description: 'Insufficient funds on card/account',                          retriable: false, customer_message: 'Insufficient funds. Please use a different card' },
  card_expired:        { category: 'hard', description: 'Card expiration date has passed',                             retriable: false, customer_message: 'Your card has expired. Please use a different card' },
  do_not_honor:        { category: 'hard', description: 'Generic decline by issuer — card blocked or suspended',       retriable: false, customer_message: 'Your bank declined this payment. Please contact your bank or use a different card' },
  invalid_card:        { category: 'hard', description: 'Card number is not valid or does not exist',                  retriable: false, customer_message: 'Card details are invalid. Please check and try again' },
  card_blocked:        { category: 'hard', description: 'Card is permanently blocked by issuer',                       retriable: false, customer_message: 'Your card is blocked. Please contact your bank' },
  invalid_transaction: { category: 'hard', description: 'Transaction type not permitted for this card',                retriable: false, customer_message: 'This transaction type is not permitted on your card' },
  cvv_mismatch:        { category: 'hard', description: 'CVV/CVC code does not match',                                 retriable: false, customer_message: 'Security code is incorrect. Please check your card details' },

  // ── DO NOT RETRY ──────────────────────────────────────────────────────────
  lost_stolen_card:    { category: 'do_not_retry', description: 'Card reported lost or stolen',                        retriable: false, customer_message: 'Payment declined. Please contact your bank immediately' },
  stolen_card:         { category: 'do_not_retry', description: 'Card reported stolen',                                retriable: false, customer_message: 'Payment declined. Please contact your bank immediately' },
  restricted_card:     { category: 'do_not_retry', description: 'Card is on a restricted list (compliance/sanctions)', retriable: false, customer_message: 'Payment declined. Please contact your bank' },
  security_violation:  { category: 'do_not_retry', description: 'Transaction violates security policy',                retriable: false, customer_message: 'Payment declined for security reasons' },
};

const UNKNOWN_CODE = {
  category: 'hard',
  description: 'Unknown decline code',
  retriable: false,
  customer_message: 'Payment declined. Please try a different payment method',
};

function classify(code) {
  if (!code) return UNKNOWN_CODE;
  return DECLINE_CODES[code] || UNKNOWN_CODE;
}

function getCodesByCategory(category) {
  return Object.entries(DECLINE_CODES)
    .filter(([, meta]) => meta.category === category)
    .map(([code]) => code);
}

function getCatalog() {
  return Object.entries(DECLINE_CODES).map(([code, meta]) => ({ code, ...meta }));
}

module.exports = { classify, getCodesByCategory, getCatalog, DECLINE_CODES };
