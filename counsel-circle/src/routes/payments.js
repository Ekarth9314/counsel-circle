'use strict';
// Payments: confirming a payment from the browser (/api/payments/verify) and
// from the provider's server (/api/payments/webhook).
//
// Why both? The browser tells us right away, so the client sees "paid" at
// once. But the browser can close, crash or lose network after paying, and
// then we would never hear about it. The webhook is the provider's
// server-to-server call, retried until we answer 200. Either one may arrive
// first, or both, so funding a case must be IDEMPOTENT: doing it twice has
// the same effect as doing it once.

const crypto = require('crypto');
const { requireAuth } = require('../auth');
const { denyCase } = require('../permissions');
const { database, newId, readStore, writeStore } = require('../store');
const { sendJson } = require('../http');
const { getPaymentProvider } = require('../services/payments');

const rupees = paise => (paise / 100).toLocaleString('en-IN');

// Mark a payment paid and, if it is still the case's current order, fund the
// escrow. Synchronous on purpose: nothing can run between reading and
// writing, so two confirmations of one payment cannot both fund it.
function recordPaidPayment(store, payment, providerPaymentId) {
  if (payment.status === 'paid') {
    return { alreadyPaid: true, funded: payment.providerPaymentId === providerPaymentId };
  }
  const wasSuperseded = payment.status === 'superseded';
  payment.status = 'paid';
  payment.providerPaymentId = providerPaymentId;
  payment.paidAt = new Date().toISOString();

  const currentCase = store.cases.find(c => c.id === payment.caseId);
  const isCurrentOrder = currentCase && currentCase.escrow && currentCase.escrow.orderId === payment.providerOrderId;
  if (wasSuperseded || !isCurrentOrder || currentCase.status !== 'awaiting_payment') {
    // Money arrived for an order the client had already replaced (e.g. paid
    // in an old tab after re-booking). Keep the money traceable and flag it
    // for a refund instead of funding the case twice.
    payment.needsRefund = true;
    console.warn(`[payments] payment ${providerPaymentId} for stale order ${payment.providerOrderId}: flagged for refund`);
    return { funded: false, needsRefund: true };
  }

  currentCase.status = 'booked';
  currentCase.stage = 'lawyer_reviewing';
  currentCase.escrow.status = 'funded_in_escrow';
  currentCase.escrow.paidAt = payment.paidAt;
  currentCase.escrow.paymentId = providerPaymentId;
  for (const ms of store.milestones) {
    if (ms.caseId === currentCase.id && ms.status === 'awaiting_payment') ms.status = 'funded_in_escrow';
  }
  const lawyer = store.lawyers.find(l => l.id === currentCase.lawyerId);
  store.case_messages.push({
    id: newId('msg'),
    caseId: currentCase.id,
    senderId: 'system',
    senderName: 'Counsel Circle Escrow',
    senderRole: 'system',
    message: `Payment of ₹${rupees(payment.amountPaise)} received and held securely in escrow. Case sent to ${lawyer ? lawyer.name : 'your advocate'} for review.`,
    timestamp: new Date().toISOString()
  });
  return { funded: true };
}

function recordFailedPayment(payment, reason) {
  if (payment.status !== 'created') return; // never downgrade a paid payment
  payment.status = 'failed';
  payment.failureReason = String(reason || 'Payment failed').slice(0, 500);
}

module.exports = function registerPaymentRoutes(router) {
  // POST /api/payments/verify - the browser reports a finished checkout.
  // Razorpay Checkout returns razorpay_order_id / razorpay_payment_id /
  // razorpay_signature; the simulated provider sends { orderId, simulate }.
  router.post('/api/payments/verify', ({ req, res, getJsonBody }) => {
    const auth = requireAuth(req, res, ['client']);
    if (!auth) return;
    getJsonBody((err, body) => {
      if (err) return sendJson(res, 400, { success: false, error: 'Invalid JSON' });
      const orderId = body.razorpay_order_id || body.orderId;
      const paymentId = body.razorpay_payment_id || body.paymentId;
      const signature = body.razorpay_signature || body.signature;
      if (typeof orderId !== 'string' || !orderId) {
        return sendJson(res, 400, { success: false, error: 'orderId is required.' });
      }

      const store = readStore();
      const payment = store.payments.find(p => p.providerOrderId === orderId);
      if (!payment) return sendJson(res, 404, { success: false, error: 'Payment order not found.' });
      if (payment.clientId !== auth.user.id) {
        return denyCase(res, 'This payment belongs to another account.');
      }
      const provider = getPaymentProvider();
      if (!provider || provider.name !== payment.provider) {
        return sendJson(res, 409, { success: false, error: 'This order was made with a payment provider that is no longer active.' });
      }

      const check = provider.verifyPayment({ orderId, paymentId, signature, simulate: body.simulate });
      if (!check.ok) {
        // only the simulated provider reports a real decline here; a bad
        // Razorpay signature is just refused (it proves nothing either way)
        if (payment.provider === 'simulated') {
          recordFailedPayment(payment, check.reason);
          writeStore(store);
        }
        return sendJson(res, 400, { success: false, error: check.reason });
      }
      if (payment.status === 'paid' && payment.providerPaymentId !== check.paymentId) {
        return sendJson(res, 409, { success: false, error: 'This order was already paid by a different payment.' });
      }

      const result = recordPaidPayment(store, payment, check.paymentId);
      writeStore(store);
      const currentCase = store.cases.find(c => c.id === payment.caseId);
      return sendJson(res, 200, {
        success: true,
        data: {
          caseId: payment.caseId,
          caseStatus: currentCase ? currentCase.status : null,
          paymentStatus: payment.status,
          funded: !!result.funded,
          needsRefund: !!payment.needsRefund
        }
      });
    });
  });

  // POST /api/payments/webhook - Razorpay's server calls this. No login: the
  // signature over the raw body IS the authentication. Answer 200 for every
  // genuine event (even ones we ignore), or Razorpay keeps retrying it.
  router.post('/api/payments/webhook', ({ req, res, getJsonBody }) => {
    getJsonBody((err, body, raw) => {
      if (err) return sendJson(res, 400, { success: false, error: 'Invalid JSON' });
      const provider = getPaymentProvider();
      if (!provider || provider.name !== 'razorpay') {
        return sendJson(res, 404, { success: false, error: 'Webhooks are not enabled.' });
      }
      if (!provider.verifyWebhook(raw, req.headers['x-razorpay-signature'])) {
        return sendJson(res, 400, { success: false, error: 'Invalid webhook signature.' });
      }

      // Retried deliveries carry the same event id: process each one once.
      const eventId = req.headers['x-razorpay-event-id'] || crypto.createHash('sha256').update(raw).digest('hex');
      if (!database.recordWebhookEvent(eventId, 'razorpay', body.event)) {
        return sendJson(res, 200, { success: true, duplicate: true });
      }

      try {
        const entity = body.payload && body.payload.payment && body.payload.payment.entity;
        if (!entity || !entity.order_id) return sendJson(res, 200, { success: true, ignored: true });

        const store = readStore();
        const payment = store.payments.find(p => p.providerOrderId === entity.order_id);
        if (!payment) return sendJson(res, 200, { success: true, ignored: true }); // not one of our orders

        if (body.event === 'payment.captured' || body.event === 'order.paid') {
          if (Number(entity.amount) !== payment.amountPaise) {
            // should be impossible (we set the order amount), so stop and look
            console.error(`[payments] webhook amount ${entity.amount} != order amount ${payment.amountPaise} for ${entity.order_id}`);
            payment.needsRefund = true;
          } else {
            recordPaidPayment(store, payment, entity.id);
          }
        } else if (body.event === 'payment.failed') {
          recordFailedPayment(payment, entity.error_description);
        }
        writeStore(store);
        return sendJson(res, 200, { success: true });
      } catch (handlerErr) {
        // processing failed: forget the event so Razorpay's retry is handled
        database.forgetWebhookEvent(eventId);
        throw handlerErr;
      }
    });
  });
};

module.exports.recordPaidPayment = recordPaidPayment;
