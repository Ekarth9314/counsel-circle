'use strict';
// GET /api/state: the data the frontend renders, filtered per role.

const { requireAuth } = require('../auth');
const { buildVisibleState } = require('../permissions');
const { readStore } = require('../store');

module.exports = function registerStateRoutes(router) {
  // GET /api/health - for the hosting platform's health check: cheap, no data
  router.get('/api/health', ({ res }) => {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ok: true }));
  });

  // 1. GET /api/state - Full or role-based state
  router.get('/api/state', ({ req, res, query }) => {
    // Token optional: guests get the public marketplace view.
    // A token that IS sent must be valid (401 tells the browser to sign out).
    let viewer = null;
    let store;
    if (req.headers['authorization']) {
      const auth = requireAuth(req, res);
      if (!auth) return;
      viewer = auth.user;
      store = auth.store;
    } else {
      store = readStore();
    }
    const includeCaseId = typeof query.includeCase === 'string' ? query.includeCase : null;
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ success: true, data: buildVisibleState(store, viewer, includeCaseId) }));
  });
};
