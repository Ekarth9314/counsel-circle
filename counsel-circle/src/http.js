'use strict';
// Small response helpers and the JSON body reader (with its size limit).

const { DbConflictError } = require('../lib/db');
const { MAX_BODY_BYTES } = require('./config');

function sendJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(payload));
}

// One place that turns an unexpected error into a response.
function sendServerError(res, err, context) {
  if (err instanceof DbConflictError) {
    // a UNIQUE rule in the database caught a duplicate the route did not
    // (for example two sign-ups with the same email at the same moment)
    if (!res.headersSent) sendJson(res, 409, { success: false, error: 'That record already exists (duplicate email, ID or Bar ID).' });
    return;
  }
  console.error(`[${context}] handler error:`, err);
  if (!res.headersSent) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: false, error: 'Internal server error' }));
  }
}

function sendTooMany(res, retryAfterSec, message) {
  res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': String(retryAfterSec) });
  res.end(JSON.stringify({ success: false, error: message || 'Too many requests. Please slow down and try again shortly.' }));
}

// Returns getJsonBody(callback) for one request. callback(err, json) runs
// once the whole body has arrived; errors thrown by it (or a rejected
// promise from an async callback) are answered with a 500/409.
function createBodyReader(req, res, context) {
  return function getJsonBody(callback) {
    // Size limit: without it one request with a 2 GB body is held in memory
    // and the process dies. Check the declared length first, then count the
    // bytes that actually arrive (Content-Length can lie or be absent).
    const tooLarge = () => {
      if (res.headersSent) return;
      res.writeHead(413, { 'Content-Type': 'application/json', Connection: 'close' });
      res.end(JSON.stringify({ success: false, error: `Request body too large (max ${MAX_BODY_BYTES} bytes).` }));
    };
    const declared = Number(req.headers['content-length']);
    if (declared > MAX_BODY_BYTES) {
      tooLarge();
      req.resume(); // throw the rest away instead of buffering it
      return;
    }
    const chunks = [];
    let received = 0;
    let aborted = false;
    req.on('data', chunk => {
      if (aborted) return;
      received += chunk.length;
      if (received > MAX_BODY_BYTES) {
        aborted = true;
        chunks.length = 0;
        tooLarge();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (aborted) return;
      // join Buffers, then decode once: a multi-byte character split across
      // two chunks would be corrupted by `body += chunk`
      const body = Buffer.concat(chunks).toString('utf8');
      let json;
      try {
        json = body ? JSON.parse(body) : {};
      } catch (err) {
        return callback(err);
      }
      // A bug inside one route handler must not take down the whole server:
      // catch it, log it, and answer this one request with a 500.
      const handleError = (handlerErr) => sendServerError(res, handlerErr, context);
      try {
        const result = callback(null, json, body); // body = raw text, for signature checks (webhooks)
        // async handlers return a Promise: a rejection must also become a 500
        if (result && typeof result.catch === 'function') result.catch(handleError);
      } catch (handlerErr) {
        handleError(handlerErr);
      }
    });
  };
}

module.exports = {
  createBodyReader,
  sendJson,
  sendServerError,
  sendTooMany
};
