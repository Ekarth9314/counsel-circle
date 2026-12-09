'use strict';
// Payment providers behind one small interface, so routes never talk to a
// payment API directly:
//
//   provider.createOrder({ amountPaise, currency, receipt, notes }) -> { orderId }
//   provider.verifyPayment({ orderId, paymentId, signature, simulate }) -> { ok, paymentId, reason }
//   provider.verifyWebhook(rawBody, signatureHeader) -> boolean
//
// Providers:
//   razorpay   real payments (test or live mode, decided by the keys you use)
//   simulated  development only: a "test payment" button, no money moves.
//              Refused when NODE_ENV=production, so it can never be left on.
//
// Choice: PAYMENTS_PROVIDER=razorpay|simulated, or automatic: razorpay when
// RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are set, otherwise simulated.

require('../config');
const crypto = require('crypto');

const RAZORPAY_API = 'https://api.razorpay.com';

class PaymentError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.name = 'PaymentError';
    this.status = status;
  }
}

// HMAC-SHA256 hex digest, compared in constant time. A normal === comparison
// stops at the first differing character, and that timing difference can be
// used to guess a valid signature one character at a time.
function hmacHex(secret, message) {
  return crypto.createHmac('sha256', secret).update(message).digest('hex');
}
function safeEqualHex(expectedHex, givenHex) {
  if (typeof givenHex !== 'string' || !/^[0-9a-f]+$/i.test(givenHex)) return false;
  const a = Buffer.from(expectedHex, 'hex');
  const b = Buffer.from(givenHex, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---------------------------------------------------------------------------
function razorpayProvider({ keyId, keySecret, webhookSecret, apiBase }) {
  const auth = 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64');
  return {
    name: 'razorpay',
    publicKey: keyId, // the key id is public (it goes to the browser); the secret never does

    async createOrder({ amountPaise, currency, receipt, notes }) {
      let res;
      try {
        res = await fetch(`${apiBase}/v1/orders`, {
          method: 'POST',
          headers: { Authorization: auth, 'Content-Type': 'application/json' },
          body: JSON.stringify({ amount: amountPaise, currency, receipt, notes }),
          signal: AbortSignal.timeout(10000) // never hang a request on a slow provider
        });
      } catch (err) {
        throw new PaymentError('The payment provider could not be reached. Please try again.');
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.id) {
        const detail = data && data.error && data.error.description;
        console.error('[payments] Razorpay order failed:', res.status, detail || '');
        throw new PaymentError('The payment provider refused to create the order.');
      }
      if (Number(data.amount) !== amountPaise) {
        throw new PaymentError('The payment provider returned a different amount.');
      }
      return { orderId: data.id };
    },

    // Checkout hands the browser { razorpay_order_id, razorpay_payment_id,
    // razorpay_signature }. The signature is HMAC_SHA256(order_id + "|" +
    // payment_id) with OUR secret: only Razorpay could have produced it, so a
    // client cannot claim "I paid" without paying.
    verifyPayment({ orderId, paymentId, signature }) {
      if (!paymentId || !signature) return { ok: false, reason: 'Missing payment id or signature.' };
      const expected = hmacHex(keySecret, `${orderId}|${paymentId}`);
      return safeEqualHex(expected, signature)
        ? { ok: true, paymentId }
        : { ok: false, reason: 'Payment signature does not match.' };
    },

    // Webhooks: HMAC_SHA256 of the RAW request body with the webhook secret.
    // Must be the raw bytes: re-serialising parsed JSON can change spacing or
    // key order and break the signature.
    verifyWebhook(rawBody, signatureHeader) {
      if (!webhookSecret) return false;
      return safeEqualHex(hmacHex(webhookSecret, rawBody), signatureHeader);
    }
  };
}

// ---------------------------------------------------------------------------
function simulatedProvider() {
  return {
    name: 'simulated',
    publicKey: null,
    async createOrder() {
      return { orderId: `sim_order_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}` };
    },
    verifyPayment({ simulate }) {
      if (simulate === 'success') return { ok: true, paymentId: `sim_pay_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}` };
      return { ok: false, reason: 'Simulated payment declined.' };
    },
    verifyWebhook() {
      return false; // the simulated provider sends no webhooks
    }
  };
}

// ---------------------------------------------------------------------------
// Reads the env each time, so tests and an admin changing settings take
// effect without a restart. Returns null when payments are not available.
function getPaymentProvider() {
  const env = process.env;
  const production = env.NODE_ENV === 'production';
  const hasKeys = !!(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);
  const choice = env.PAYMENTS_PROVIDER || (hasKeys ? 'razorpay' : 'simulated');

  if (choice === 'razorpay') {
    if (!hasKeys) return null;
    // RAZORPAY_API_BASE lets the tests point at a fake Razorpay. Only in
    // NODE_ENV=test, so a misconfigured server can never send the secret key
    // to some other host.
    const apiBase = env.NODE_ENV === 'test' && env.RAZORPAY_API_BASE ? env.RAZORPAY_API_BASE : RAZORPAY_API;
    return razorpayProvider({
      keyId: env.RAZORPAY_KEY_ID,
      keySecret: env.RAZORPAY_KEY_SECRET,
      webhookSecret: env.RAZORPAY_WEBHOOK_SECRET || '',
      apiBase
    });
  }
  if (choice === 'simulated') {
    if (production) return null; // free "payments" must never reach production
    return simulatedProvider();
  }
  return null;
}

// Rupees (what prices are written in) -> paise (what payment APIs take).
// Math.round, because 19.99 * 100 is 1998.9999999999998 in floating point.
function rupeesToPaise(rupees) {
  return Math.round(Number(rupees) * 100);
}

module.exports = { getPaymentProvider, rupeesToPaise, PaymentError, hmacHex, safeEqualHex };
