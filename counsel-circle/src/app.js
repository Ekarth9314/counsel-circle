'use strict';
// The request pipeline, in order:
//   1. parse the URL
//   2. protections (security headers, CORS, rate limits)   -> middleware.js
//   3. /api/... -> the matching route, or 404 / 405 JSON      -> routes/*.js
//   4. anything else -> a file from public/                  -> static.js
// Any error thrown along the way becomes a 500 (or 409) for that one request.

const { Router } = require('./router');
const { applyProtections } = require('./middleware');
const { sendJson, sendServerError, createBodyReader } = require('./http');
const { serveStatic } = require('./static');

const router = new Router();
require('./routes/auth')(router);
require('./routes/state')(router);
require('./routes/ai')(router);
require('./routes/cases')(router);
require('./routes/admin')(router);
require('./routes/payments')(router);
require('./routes/assistant')(router);
require('./routes/emailCode')(router);

function handleRequest(req, res) {
  let parsed;
  try {
    // Prefix the origin ourselves instead of using req.url as a full URL:
    // a request line like "GET //evil.com/x" must stay a PATH here.
    parsed = new URL('http://localhost' + req.url);
  } catch (_) {
    sendJson(res, 400, { success: false, error: 'Malformed URL.' });
    return;
  }
  const pathname = parsed.pathname;
  const method = req.method;

  if (applyProtections(req, res, pathname, method)) return;

  if (pathname.startsWith('/api/')) {
    const found = router.match(method, pathname);
    if (!found) {
      // used to fall through to index.html with a 200, which hid typos
      sendJson(res, 404, { success: false, error: `No API route ${method} ${pathname}.` });
      return;
    }
    if (found.allowed) {
      res.setHeader('Allow', found.allowed.join(', '));
      sendJson(res, 405, { success: false, error: `Use ${found.allowed.join(' or ')} for ${pathname}.` });
      return;
    }
    const context = `${method} ${pathname}`;
    const result = found.handler({
      req,
      res,
      params: found.params,
      query: Object.fromEntries(parsed.searchParams),
      getJsonBody: createBodyReader(req, res, context)
    });
    // an async handler's rejection must also become a 500, not a crash
    if (result && typeof result.catch === 'function') result.catch(err => sendServerError(res, err, context));
    return;
  }

  serveStatic(req, res, pathname);
}

// Routes that do not read a body run synchronously in here; a throw from one
// of them (e.g. a failed database write) becomes a 500/409 instead of an
// uncaught exception that would kill the whole process.
function requestListener(req, res) {
  try {
    handleRequest(req, res);
  } catch (err) {
    sendServerError(res, err, `${req.method} ${req.url}`);
  }
}

module.exports = { requestListener, router };
