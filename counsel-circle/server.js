// Counsel Circle - AI Legal Intake & Lawyer Matching Marketplace
// Entry point: create the HTTP server, start listening, shut down cleanly.
//
// The code lives in src/:
//   config.js            .env loading, paths, settings (loaded FIRST)
//   app.js               request pipeline: protections -> router -> static
//   router.js            "POST /api/cases/:id/book" -> handler
//   middleware.js        security headers, CORS, rate limits
//   http.js              sendJson, error responses, JSON body reader
//   store.js             SQLite connection, readStore / writeStore
//   auth.js              passwords, JWT sessions, requireAuth, Firebase checks
//   permissions.js       case ownership rules, per-role /api/state filtering
//   static.js            serves public/
//   services/gemini.js       Gemini API calls and offline fallback replies
//   services/legalEngine.js  triage, lawyer matching, legal Q&A
//   routes/*.js          one file per area: auth, state, ai, cases, admin
const config = require('./src/config'); // must stay first: it loads .env
const http = require('http');
const path = require('path');
const { requestListener } = require('./src/app');
const { database } = require('./src/store');
const { analyzeLegalIntake, calculateLawyerMatches, generateLegalAssistantResponse } = require('./src/services/legalEngine');
const { callGeminiAPI, callGeminiIntakeAPI } = require('./src/services/gemini');

const server = http.createServer(requestListener);

// Slow-client protection (Slowloris): a client that sends headers or a body
// a few bytes at a time would otherwise hold a connection open for minutes.
server.headersTimeout = 20 * 1000;
server.requestTimeout = 30 * 1000;

if (require.main === module) {
  // Account safety first (admin password from ADMIN_PASSWORD, demo logins off
  // in production), then start taking requests.
  require('./src/bootstrap').secureAccountsOnStartup()
    .catch(err => console.error('[startup] account checks failed:', err.message))
    .then(() => server.listen(config.PORT, onListening));
}

function onListening() {
  console.log(`\n======================================================`);
  console.log(`⚖️  Counsel Circle - Legal Help Platform`);
  console.log(`🚀 Server operational on: http://localhost:${config.PORT}`);
  console.log(`🗄️  Database: ${path.relative(__dirname, config.DB_FILE) || config.DB_FILE} (SQLite)`);
  console.log(`======================================================\n`);
}

if (require.main === module) {
  // Clean shutdown: stop taking requests, then close the database so the
  // WAL journal is folded back into the main file.
  const shutdown = (signal) => {
    console.log(`\n${signal} received, shutting down...`);
    server.close(() => {
      database.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

// Kept for the tests that import these directly
module.exports = {
  server,
  analyzeLegalIntake,
  generateLegalAssistantResponse,
  callGeminiAPI,
  callGeminiIntakeAPI,
  calculateLawyerMatches
};
