'use strict';
// Runs before every route: security headers, CORS allowlist and rate limits.
// The settings come from env vars (see .env.example).

require('./config'); // loads .env before the settings below are read
const protections = require('../lib/protections');
const { sendJson, sendTooMany } = require('./http');

const IS_PRODUCTION = process.env.NODE_ENV === 'production';
// TRUST_PROXY: 'true' (= 1 proxy) or a number of proxy hops; CLIENT_IP_HEADER:
// a header the hosting edge sets (see lib/protections.js clientIp)
const TRUST_PROXY = process.env.TRUST_PROXY === 'true' ? 1 : (Number(process.env.TRUST_PROXY) || 0);
const CLIENT_IP_HEADER = (process.env.CLIENT_IP_HEADER || '').trim() || null;
const CORS_ORIGINS = protections.parseOrigins(process.env.CORS_ORIGINS);
const SECURITY_HEADERS = protections.securityHeaders({ production: IS_PRODUCTION });

function envInt(name, fallback) {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}
const MIN = 60 * 1000;
// One limiter per bucket, each counted per client IP. Numbers are per window.
const RATE_LIMITS = {
  auth:   protections.createRateLimiter({ windowMs: 15 * MIN, max: envInt('RATE_LIMIT_AUTH', 100) }),
  otp:    protections.createRateLimiter({ windowMs: 10 * MIN, max: envInt('RATE_LIMIT_OTP', 10) }),
  ai:     protections.createRateLimiter({ windowMs: 1 * MIN,  max: envInt('RATE_LIMIT_AI', 30) }),
  api:    protections.createRateLimiter({ windowMs: 1 * MIN,  max: envInt('RATE_LIMIT_API', 300) })
};
// Per-account lockout: counts failed passwords for one login id, from any IP,
// so a botnet spreading guesses over many IPs still hits it.
const LOGIN_FAILURES = protections.createRateLimiter({ windowMs: 15 * MIN, max: envInt('LOGIN_MAX_FAILURES', 5) });

const sweepTimer = setInterval(() => {
  Object.values(RATE_LIMITS).forEach(l => l.sweep());
  LOGIN_FAILURES.sweep();
}, MIN);
sweepTimer.unref(); // do not keep the process alive just for this

// Which bucket does a request fall in? null = not limited (static files).
function rateLimitBucket(pathname) {
  if (!pathname.startsWith('/api/')) return null;
  if (pathname === '/api/auth/otp/send' || pathname === '/api/auth/email-code/send') return 'otp';
  if (pathname.startsWith('/api/auth/')) return pathname === '/api/auth/me' ? 'api' : 'auth';
  if (pathname === '/api/chat' || pathname.startsWith('/api/ai/')) return 'ai';
  return 'api';
}

// Returns true when it has already answered the request (preflight,
// forbidden origin, rate limit hit); the caller must then stop.
function applyProtections(req, res, pathname, method) {
  // Security headers on every response (pages, files and API)
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);

  // CORS: only our own origin and the ones listed in CORS_ORIGINS. Instead of
  // "*" we echo back the one allowed origin, and Vary tells caches the answer
  // depends on Origin.
  const origin = req.headers.origin;
  const originAllowed = protections.isOriginAllowed(origin, req.headers.host, CORS_ORIGINS);
  res.setHeader('Vary', 'Origin');
  if (origin && originAllowed) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Max-Age', '600');
  }
  if (method === 'OPTIONS') {
    res.writeHead(originAllowed ? 204 : 403);
    res.end();
    return true;
  }
  // CORS only stops the browser from *reading* the answer; a cross-site form
  // POST still reaches us. So API calls from a foreign origin are refused
  // outright, before any handler runs.
  if (!originAllowed && pathname.startsWith('/api/')) {
    sendJson(res, 403, { success: false, error: 'Origin not allowed.' });
    return true;
  }

  // Rate limiting per client IP and bucket
  const bucket = rateLimitBucket(pathname);
  if (bucket) {
    const ip = protections.clientIp(req, TRUST_PROXY, CLIENT_IP_HEADER);
    const verdict = RATE_LIMITS[bucket].hit(ip);
    res.setHeader('RateLimit-Limit', String(verdict.limit));
    res.setHeader('RateLimit-Remaining', String(verdict.remaining));
    if (!verdict.allowed) {
      sendTooMany(res, verdict.retryAfterSec);
      return true;
    }
  }

  return false;
}

// The client IP exactly as the rate limiter sees it
const requestIp = req => protections.clientIp(req, TRUST_PROXY, CLIENT_IP_HEADER);

module.exports = {
  LOGIN_FAILURES,
  applyProtections,
  requestIp
};
