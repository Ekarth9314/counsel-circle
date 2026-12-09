// Verify a Firebase Authentication ID token on the server, without npm packages.
// (Same checks the official firebase-admin `verifyIdToken()` does.)
//
// When the browser signs in with Google (or a Firebase phone OTP), Firebase
// gives it an ID token: a JWT signed by GOOGLE with RS256 (RSA private key).
// We verify it with Google's PUBLIC keys. Unlike our own HS256 login tokens,
// we do not share a secret with Google: anyone can verify, only Google can sign.
//
// Why this matters: the old code trusted {email, name} sent by the browser, so
// anyone could POST {"email":"victim@gmail.com"} and be logged in as the victim.
const crypto = require('crypto');
const https = require('https');

const GOOGLE_JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const CLOCK_SKEW_SEC = 60;

class FirebaseTokenError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// --- Google's public keys, cached as long as Google's Cache-Control allows ---
let keyCache = { keys: null, expiresAt: 0 };

function fetchGoogleKeys() {
  return new Promise((resolve, reject) => {
    const req = https.get(GOOGLE_JWKS_URL, { timeout: 8000 }, (res) => {
      let body = '';
      res.on('data', c => { body += c; });
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error(`Google keys HTTP ${res.statusCode}`));
        try {
          const json = JSON.parse(body);
          const maxAge = Number((String(res.headers['cache-control'] || '').match(/max-age=(\d+)/) || [])[1]) || 3600;
          resolve({ keys: json.keys || [], maxAgeSec: maxAge });
        } catch (e) {
          reject(e);
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error('Timed out fetching Google keys')));
    req.on('error', reject);
  });
}

async function getGoogleKeys() {
  if (keyCache.keys && Date.now() < keyCache.expiresAt) return keyCache.keys;
  const { keys, maxAgeSec } = await fetchGoogleKeys();
  keyCache = { keys, expiresAt: Date.now() + maxAgeSec * 1000 };
  return keys;
}

function decodePart(part) {
  return JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
}

/**
 * Verify a Firebase ID token and return its claims.
 * @param {string} idToken
 * @param {object} opts
 *   projectId  Firebase project id (the token's audience)
 *   getKeys    async () => [JWK]   (injectable for tests; defaults to Google's keys)
 */
async function verifyFirebaseIdToken(idToken, { projectId, getKeys = getGoogleKeys } = {}) {
  if (!projectId) throw new FirebaseTokenError('not_configured', 'Firebase project id is not configured');
  if (typeof idToken !== 'string' || idToken.split('.').length !== 3) {
    throw new FirebaseTokenError('malformed', 'ID token missing or malformed');
  }
  const [headerB64, payloadB64, signatureB64] = idToken.split('.');

  let header, claims;
  try {
    header = decodePart(headerB64);
    claims = decodePart(payloadB64);
  } catch (e) {
    throw new FirebaseTokenError('malformed', 'ID token is not valid JSON');
  }

  // 1. Algorithm must be RS256 and the key id must be one of Google's current keys
  if (header.alg !== 'RS256') throw new FirebaseTokenError('bad_alg', 'ID token must be RS256');
  const keys = await getKeys();
  const jwk = keys.find(k => k.kid === header.kid);
  if (!jwk) throw new FirebaseTokenError('unknown_key', 'ID token signed with an unknown key');

  // 2. Signature: proves Google issued it and nobody changed it
  const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const signatureOk = crypto.verify(
    'RSA-SHA256',
    Buffer.from(headerB64 + '.' + payloadB64),
    publicKey,
    Buffer.from(signatureB64.replace(/-/g, '+').replace(/_/g, '/'), 'base64')
  );
  if (!signatureOk) throw new FirebaseTokenError('bad_signature', 'ID token signature is invalid');

  // 3. Claims: issued for OUR project, by Firebase, still valid
  const now = Math.floor(Date.now() / 1000);
  if (claims.aud !== projectId) throw new FirebaseTokenError('bad_audience', 'ID token was issued for a different project');
  if (claims.iss !== `https://securetoken.google.com/${projectId}`) throw new FirebaseTokenError('bad_issuer', 'ID token has the wrong issuer');
  if (typeof claims.exp !== 'number' || now > claims.exp + CLOCK_SKEW_SEC) throw new FirebaseTokenError('expired', 'ID token expired');
  if (typeof claims.iat !== 'number' || claims.iat > now + CLOCK_SKEW_SEC) throw new FirebaseTokenError('bad_iat', 'ID token issued in the future');
  if (typeof claims.auth_time === 'number' && claims.auth_time > now + CLOCK_SKEW_SEC) {
    throw new FirebaseTokenError('bad_auth_time', 'ID token auth_time is in the future');
  }
  if (typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 128) {
    throw new FirebaseTokenError('bad_subject', 'ID token has no valid user id');
  }

  return claims; // e.g. { sub, email, email_verified, name, picture, phone_number, firebase: { sign_in_provider } }
}

module.exports = { verifyFirebaseIdToken, FirebaseTokenError, GOOGLE_JWKS_URL };
