'use strict';
// AI chat, intake analysis and lawyer matching.

const fs = require('fs');
const { ENV_FILE } = require('../config');
const { callGeminiAPI, callGeminiIntakeAPI, generateFallbackResponse } = require('../services/gemini');
const { analyzeLegalIntake, calculateLawyerMatches, generateLegalAssistantResponse } = require('../services/legalEngine');
const { requireAuth } = require('../auth');
const { readStore } = require('../store');

module.exports = function registerAiRoutes(router) {
  // 1.5 POST /api/chat - AI Legal Assistant Chatbot (Gemini + Local Knowledge Engine)
  router.post('/api/chat', ({ res, getJsonBody }) => {
    getJsonBody((err, body) => {
      if (err || !body || typeof body.message !== 'string') {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'A valid "message" string is required.' }));
        return;
      }

      const userMessage = body.message.trim();
      const history = Array.isArray(body.history) ? body.history : [];
      const userRole = body.role || 'guest';

      if (!userMessage) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Message cannot be empty.' }));
        return;
      }

      const messages = [
        ...history.slice(-8),
        { role: 'user', content: userMessage }
      ];

      if (process.env.GEMINI_API_KEY) {
        callGeminiAPI(messages, (geminiErr, result) => {
          if (!geminiErr && result && result.text) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
              success: true,
              data: {
                reply: result.text,
                provider: result.provider,
                model: result.model,
                disclaimer: 'Information provided for triage and educational purposes only; not formal legal counsel.'
              }
            }));
            return;
          }
          console.warn('[AI Chat] Gemini API error, falling back to local legal engine:', geminiErr ? geminiErr.message : 'Unknown error');
          const fallbackReply = generateLegalAssistantResponse(userMessage, history, userRole);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            success: true,
            data: {
              reply: fallbackReply,
              provider: 'counsel-circle-engine',
              model: 'legal-triage-v1',
              note: 'Using local legal knowledge base. Set valid GEMINI_API_KEY in .env for live Gemini LLM.',
              disclaimer: 'Information provided for triage and educational purposes only; not formal legal counsel.'
            }
          }));
        });
      } else {
        const fallbackReply = generateLegalAssistantResponse(userMessage, history, userRole);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: true,
          data: {
            reply: fallbackReply,
            provider: 'counsel-circle-engine',
            model: 'legal-triage-v1',
            note: 'Using local legal knowledge base. Add GEMINI_API_KEY in .env to connect Google Gemini.',
            disclaimer: 'Information provided for triage and educational purposes only; not formal legal counsel.'
          }
        }));
      }
    });
  });

  // POST /api/ai/chat - Gemini-powered legal chatbot
  router.post('/api/ai/chat', ({ res, getJsonBody }) => {
    getJsonBody((err, body) => {
      if (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Invalid request.' }));
        return;
      }
      const message = (body && body.message) ? body.message : '';
      // Status ping — just acknowledge
      if (message === '__status__' || message === '__ping__') {
        const hasKey = !!(process.env.GEMINI_API_KEY);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, mode: hasKey ? 'gemini' : 'fallback', reply: 'ok' }));
        return;
      }
      if (!message) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Message required.' }));
        return;
      }
      const history = Array.isArray(body.history) ? body.history : [];
      const hasKey  = !!(process.env.GEMINI_API_KEY);

      callGeminiIntakeAPI(history, message)
        .then(result => {
          if (!result || typeof result.reply !== 'string') {
            // Shouldn't happen, but guard anyway
            const fb = generateFallbackResponse(message, history);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, reply: fb.reply, caseAnalysis: fb.caseAnalysis, mode: 'fallback' }));
            return;
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            success: true,
            reply: result.reply,
            caseAnalysis: result.caseAnalysis || null,
            mode: hasKey ? 'gemini' : 'fallback'
          }));
        })
        .catch(e => {
          console.error('Chat handler error:', e.message);
          const fb = generateFallbackResponse(message, history);
          if (!res.headersSent) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, reply: fb.reply, caseAnalysis: fb.caseAnalysis, mode: 'fallback' }));
          }
        });
    });
  });

  // POST /api/ai/set-key - Set Gemini API key at runtime
  router.post('/api/ai/set-key', ({ req, res, getJsonBody }) => {
    if (!requireAuth(req, res, ['admin'])) return; // only the admin may change the API key
    getJsonBody((err, body) => {
      if (err || !body.key) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Key required.' }));
        return;
      }
      process.env.GEMINI_API_KEY = body.key;
      const envPath = ENV_FILE; // project folder, not src/routes
      const envLine = `GEMINI_API_KEY=${body.key}\n`;
      try {
        let existing = '';
        try { existing = fs.readFileSync(envPath, 'utf8'); } catch(e) {}
        const updated = existing.includes('GEMINI_API_KEY=')
          ? existing.replace(/GEMINI_API_KEY=.*\n?/, envLine)
          : existing + envLine;
        fs.writeFileSync(envPath, updated, 'utf8');
      } catch(e) {}
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, message: 'Gemini API key saved.' }));
    });
  });

  // 2. POST /api/intake/analyze - AI legal triage engine
  router.post('/api/intake/analyze', ({ res, getJsonBody }) => {
    getJsonBody((err, body) => {
      if (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Invalid JSON payload' }));
        return;
      }
      const { problemText, city, budget } = body;
      const analysis = analyzeLegalIntake(problemText, city, budget);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, data: analysis }));
    });
  });

  // 3. POST /api/match - Calculate matches for a case
  router.post('/api/match', ({ res, getJsonBody }) => {
    getJsonBody((err, body) => {
      if (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Invalid JSON' }));
        return;
      }
      const store = readStore();
      const matches = calculateLawyerMatches(body, store);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, matches }));
    });
  });
};
