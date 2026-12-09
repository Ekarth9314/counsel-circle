'use strict';
// Admin-only actions: Bar ID verification and dispute resolution.

const { requireAuth } = require('../auth');
const { readStore, writeStore } = require('../store');
const { requestIp } = require('../middleware');
const { sendJson } = require('../http');

module.exports = function registerAdminRoutes(router) {
  // GET /api/admin/request-info - admin only: which IP the server sees for
  // you behind the hosting proxy. Compare it with your real public IP to set
  // TRUST_PROXY / CLIENT_IP_HEADER correctly (rate limits are per IP).
  router.get('/api/admin/request-info', ({ req, res }) => {
    if (!requireAuth(req, res, ['admin'])) return;
    const h = req.headers;
    return sendJson(res, 200, {
      ipUsedForRateLimits: requestIp(req),
      socketAddress: req.socket && req.socket.remoteAddress,
      xForwardedFor: h['x-forwarded-for'] || null,
      cfConnectingIp: h['cf-connecting-ip'] || null,
      trueClientIp: h['true-client-ip'] || null,
      xRealIp: h['x-real-ip'] || null
    });
  });

  // 12. POST /api/admin/verify-lawyer - Admin approve or reject lawyer Bar ID
  router.post('/api/admin/verify-lawyer', ({ req, res, getJsonBody }) => {
    if (!requireAuth(req, res, ['admin'])) return;
    getJsonBody((err, body) => {
      if (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Invalid JSON' }));
        return;
      }
      const store = readStore();
      const lawyer = store.lawyers.find(l => l.id === body.lawyerId);
      if (!lawyer) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Lawyer not found' }));
        return;
      }

      if (body.status !== 'verified' && body.status !== 'rejected') {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'status must be "verified" or "rejected".' }));
        return;
      }
      lawyer.verificationStatus = body.status; // 'verified' | 'rejected'
      lawyer.acceptingCases = (body.status === 'verified');
      if (body.status === 'verified') {
        lawyer.verifiedDate = new Date().toISOString().split('T')[0];
      }

      writeStore(store);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, data: lawyer }));
    });
  });

  // 13. POST /api/admin/resolve-dispute - Admin handles dispute
  router.post('/api/admin/resolve-dispute', ({ req, res, getJsonBody }) => {
    if (!requireAuth(req, res, ['admin'])) return;
    getJsonBody((err, body) => {
      if (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Invalid JSON' }));
        return;
      }
      const store = readStore();
      const dispute = store.disputes.find(d => d.id === body.disputeId);
      if (dispute) {
        dispute.status = body.decision === 'refund' ? 'refunded_to_client' : 'released_to_lawyer';
        dispute.resolutionNote = body.note || 'Admin arbitration complete';
      }
      writeStore(store);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, data: dispute }));
    });
  });
};
