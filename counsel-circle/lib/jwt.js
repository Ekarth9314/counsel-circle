// Minimal JWT (JSON Web Token) implementation: HS256 only, built on Node's crypto.
//
// A JWT is three base64url parts joined by dots:
//   header.payload.signature
//   header    = {"alg":"HS256","typ":"JWT"}
//   payload   = claims, e.g. {"sub":"user-1","role":"admin","iat":..,"exp":..}
//   signature = HMAC-SHA256(header + "." + payload, SERVER_SECRET)
//
// Anyone can READ a JWT (it is only encoded, not encrypted), so never put
// secrets in the payload. Nobody can CHANGE it without the server's secret,
// because the signature would no longer match.
//
// In a bigger project use the `jsonwebtoken` or `jose` npm package; this file
// exists so the project keeps zero dependencies and the mechanics are visible.
const crypto = require('crypto');

const ALG = 'HS256';
const CLOCK_SKEW_SEC = 30; // tolerate small clock differences between servers

function base64url(input) {
  return Buffer.from(input).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function fromBase64url(str) {
  return Buffer.from(str.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

function hmac(data, secret) {
  return crypto.createHmac('sha256', secret).update(data).digest();
}

class JwtError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code; // 'malformed' | 'bad_alg' | 'bad_signature' | 'expired' | 'not_yet_valid' | 'bad_issuer'
  }
}

/**
 * Create a signed token.
 * @param {object} claims    e.g. { sub: userId, role }
 * @param {string} secret    server secret (>= 32 chars)
 * @param {object} options   { expiresInSec, issuer }
 */
function sign(claims, secret, { expiresInSec = 3600, issuer } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: ALG, typ: 'JWT' };
  const payload = {
    ...claims,
    iat: now,                    // issued at
    exp: now + expiresInSec,     // expiry
    jti: crypto.randomUUID(),    // unique token id (useful for revocation lists later)
    ...(issuer ? { iss: issuer } : {})
  };
  const unsigned = base64url(JSON.stringify(header)) + '.' + base64url(JSON.stringify(payload));
  return unsigned + '.' + base64url(hmac(unsigned, secret));
}

/**
 * Verify a token and return its payload, or throw JwtError.
 */
function verify(token, secret, { issuer } = {}) {
  if (typeof token !== 'string') throw new JwtError('malformed', 'Token missing');
  const parts = token.split('.');
  if (parts.length !== 3) throw new JwtError('malformed', 'Token must have 3 parts');
  const [headerB64, payloadB64, signatureB64] = parts;

  let header, payload;
  try {
    header = JSON.parse(fromBase64url(headerB64).toString('utf8'));
    payload = JSON.parse(fromBase64url(payloadB64).toString('utf8'));
  } catch (e) {
    throw new JwtError('malformed', 'Token is not valid JSON');
  }

  // Only accept the algorithm WE use. Classic JWT attack: a forged token with
  // {"alg":"none"} (no signature) that naive libraries accepted.
  if (!header || header.alg !== ALG) throw new JwtError('bad_alg', 'Unsupported token algorithm');

  const expected = hmac(headerB64 + '.' + payloadB64, secret);
  const given = fromBase64url(signatureB64);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    throw new JwtError('bad_signature', 'Invalid token signature');
  }

  const now = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || now > payload.exp + CLOCK_SKEW_SEC) {
    throw new JwtError('expired', 'Token expired');
  }
  if (typeof payload.nbf === 'number' && now + CLOCK_SKEW_SEC < payload.nbf) {
    throw new JwtError('not_yet_valid', 'Token not valid yet');
  }
  if (issuer && payload.iss !== issuer) throw new JwtError('bad_issuer', 'Wrong token issuer');

  return payload;
}

module.exports = { sign, verify, JwtError };
