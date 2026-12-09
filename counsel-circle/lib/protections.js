'use strict';
// Basic HTTP protections with no dependencies: rate limiting, client IP,
// CORS allowlist and security headers. Kept apart from server.js so each
// piece can be unit-tested without starting a server.

// ---------------------------------------------------------------------------
// Rate limiting: fixed window counter per key, kept in memory.
//
// Fine for one Node process. With several instances behind a load balancer
// each one would count separately, so the counters would move to Redis
// (INCR + EXPIRE) with the same interface.
// ---------------------------------------------------------------------------
function createRateLimiter({ windowMs, max, now = Date.now }) {
  const hits = new Map(); // key -> { count, resetAt }

  function entryFor(key) {
    const t = now();
    let e = hits.get(key);
    if (!e || e.resetAt <= t) {
      e = { count: 0, resetAt: t + windowMs };
      hits.set(key, e);
    }
    return e;
  }

  function verdict(e) {
    return {
      allowed: e.count <= max,
      limit: max,
      remaining: Math.max(0, max - e.count),
      retryAfterSec: Math.max(1, Math.ceil((e.resetAt - now()) / 1000))
    };
  }

  return {
    // count one request and say whether it is still within the limit
    hit(key) {
      const e = entryFor(key);
      e.count++;
      return verdict(e);
    },
    // look without counting (used by the login lockout before a password check)
    peek(key) {
      const e = hits.get(key);
      if (!e || e.resetAt <= now()) return { allowed: true, limit: max, remaining: max, retryAfterSec: 0 };
      return { ...verdict(e), allowed: e.count < max };
    },
    reset(key) { hits.delete(key); },
    // drop finished windows so the map does not grow forever
    sweep() {
      const t = now();
      for (const [k, e] of hits) if (e.resetAt <= t) hits.delete(k);
    },
    size() { return hits.size; }
  };
}

// ---------------------------------------------------------------------------
// Client IP. X-Forwarded-For can be typed by anyone, so it is only read when
// TRUST_PROXY says a proxy we control sits in front. That proxy *appends* the
// address it saw, so the trustworthy value is the LAST entry, not the first.
// ---------------------------------------------------------------------------
// trustProxy: false/0 = no proxy (use the socket address)
//             true/1  = one proxy: its appended (last) X-Forwarded-For entry
//             N       = N proxies in a row (e.g. a CDN in front of a load
//                       balancer): the entry N places from the end
// ipHeader:   a header a trusted edge sets itself, such as Cloudflare's
//             cf-connecting-ip; used first when present
function clientIp(req, trustProxy, ipHeader) {
  if (ipHeader) {
    const v = req.headers[String(ipHeader).toLowerCase()];
    if (v) return String(v).split(',')[0].trim();
  }
  const hops = trustProxy === true ? 1 : Number(trustProxy) || 0;
  if (hops > 0) {
    const xff = req.headers['x-forwarded-for'];
    if (xff) {
      const parts = String(xff).split(',').map(s => s.trim()).filter(Boolean);
      // fewer entries than proxies: the first one is the closest we have
      if (parts.length) return parts[Math.max(0, parts.length - hops)];
    }
  }
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

// ---------------------------------------------------------------------------
// CORS
// ---------------------------------------------------------------------------
function parseOrigins(value) {
  return String(value || '')
    .split(',')
    .map(s => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

// Is this Origin allowed to call the API? Same origin (the page this server
// served) always is; anything else must be listed in CORS_ORIGINS.
function isOriginAllowed(origin, host, allowlist) {
  if (!origin) return true; // not a browser cross-site request (curl, same-origin GET)
  if (allowlist.includes(origin)) return true;
  try {
    return new URL(origin).host === host;
  } catch (_) {
    return false; // "null" (sandboxed iframe, file://) or garbage
  }
}

// ---------------------------------------------------------------------------
// Security headers
// ---------------------------------------------------------------------------

// The page still uses inline <script>, onclick= handlers and the Tailwind
// play CDN, so a strict script-src would break it. Two policies, then:
//  - ENFORCED: only directives that are safe today (no plugins, no <base>
//    hijack, no framing, forms only to us).
//  - REPORT-ONLY: the full allowlist. Browsers log what it *would* block, so
//    it can be tightened and later moved to enforced once inline handlers
//    are gone.
const CSP_ENFORCED = [
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'"
].join('; ');

const CSP_REPORT_ONLY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://cdn.tailwindcss.com https://unpkg.com https://www.gstatic.com https://apis.google.com https://www.google.com https://www.googletagmanager.com https://checkout.razorpay.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: https:",
  "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://*.google-analytics.com https://www.googletagmanager.com https://*.razorpay.com",
  "frame-src https://*.firebaseapp.com https://www.google.com https://*.razorpay.com",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'"
].join('; ');

function securityHeaders({ production }) {
  const h = {
    'X-Content-Type-Options': 'nosniff',          // no MIME sniffing a .json into a script
    'X-Frame-Options': 'DENY',                    // clickjacking, for old browsers (CSP frame-ancestors for new)
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    // Firebase Google sign-in uses a popup that must talk back to this window
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    'Content-Security-Policy': CSP_ENFORCED,
    'Content-Security-Policy-Report-Only': CSP_REPORT_ONLY
  };
  // HSTS only behind real HTTPS: sending it on http://localhost does nothing
  // useful and pinning a dev domain to HTTPS is a pain to undo.
  if (production) h['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  return h;
}

module.exports = {
  createRateLimiter,
  clientIp,
  parseOrigins,
  isOriginAllowed,
  securityHeaders,
  CSP_ENFORCED,
  CSP_REPORT_ONLY
};
