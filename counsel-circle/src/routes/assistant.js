'use strict';
// POST /api/ai/assistant - the Case Assistant (see src/assistant/assistant.js).
// Under /api/ai/ so it shares the AI rate limit (30 requests a minute per IP).
//
// Body: { question, caseId?, history?: [{ role: 'user'|'assistant', text }] }

const { requireAuth } = require('../auth');
const { readStore } = require('../store');
const { sendJson } = require('../http');
const { answerQuestion } = require('../assistant/assistant');

module.exports = function registerAssistantRoutes(router) {
  router.post('/api/ai/assistant', ({ req, res, getJsonBody }) => {
    // signed-in users only: answers use their case data
    const auth = requireAuth(req, res, ['client', 'lawyer', 'admin']);
    if (!auth) return;
    getJsonBody(async (err, body) => {
      if (err) return sendJson(res, 400, { success: false, error: 'Invalid JSON' });
      const result = await answerQuestion({
        store: readStore(),
        user: auth.user,
        question: body.question,
        caseId: typeof body.caseId === 'string' && body.caseId ? body.caseId : null,
        history: body.history
      });
      if (result.error) return sendJson(res, result.status, { success: false, error: result.error });
      return sendJson(res, 200, { success: true, data: result });
    });
  });
};
