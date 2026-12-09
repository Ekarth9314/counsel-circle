'use strict';
// Authentication: password rules, login lookup, JWT session tokens,
// requireAuth() route guard and Firebase (Google / phone) token checks.

require('./config'); // loads .env before the settings below are read
const fs = require('fs');
const crypto = require('crypto');
const jwt = require('../lib/jwt');
const { verifyFirebaseIdToken } = require('../lib/firebaseToken');
const { readStore } = require('./store');
const { sendJson } = require('./http');

// --- Auth helpers ---
const MIN_PASSWORD_LENGTH = 8;
const OTP_TTL_MS = 5 * 60 * 1000;        // code valid for 5 minutes
const OTP_RESEND_GAP_MS = 30 * 1000;     // at most one code per phone every 30s
const OTP_MAX_ATTEMPTS = 5;              // wrong guesses before the code is burned

// DEMO_MODE=true (local demos only) returns the OTP in the API response so the
// UI can show it. Never enable this on a deployed server.
function isDemoMode() {
  return process.env.DEMO_MODE === 'true';
}

function findUserByLoginId(store, rawInput) {
  const input = String(rawInput || '').trim().toLowerCase();
  if (!input) return null;
  return store.users.find(u =>
    (u.email && u.email.toLowerCase() === input) ||
    (u.username && u.username.toLowerCase() === input) ||
    (u.adminId && u.adminId.toLowerCase() === input)
  ) || null;
}

// --- JWT login tokens ---
const JWT_ISSUER = 'counsel-circle';
const JWT_EXPIRES_IN_SEC = Number(process.env.JWT_EXPIRES_IN_SEC) || 8 * 60 * 60; // 8 hours

function resolveJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (secret && secret.length >= 32) return secret;
  if (process.env.NODE_ENV === 'production') {
    // Fail fast: a deployed server must never run with a weak or random secret
    throw new Error('JWT_SECRET must be set (at least 32 characters) when NODE_ENV=production');
  }
  if (secret) console.warn('[auth] JWT_SECRET is shorter than 32 characters; using a random one instead.');
  else console.warn('[auth] JWT_SECRET not set: using a random secret. Logins reset when the server restarts.');
  return crypto.randomBytes(48).toString('base64');
}
const JWT_SECRET = resolveJwtSecret();

function issueToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, JWT_SECRET, {
    expiresInSec: JWT_EXPIRES_IN_SEC,
    issuer: JWT_ISSUER
  });
}

// Email proof: a short-lived signed note "this browser entered the right
// email code for <email>". Sign-up sends it back to mark the email verified.
// It uses a DIFFERENT issuer, so it can never be used as a login token
// (authenticateRequest only accepts JWT_ISSUER).
const EMAIL_PROOF_ISSUER = 'counsel-circle/email-proof';
function issueEmailProof(email) {
  return jwt.sign({ email: String(email).toLowerCase(), purpose: 'email-proof' }, JWT_SECRET, {
    expiresInSec: 15 * 60,
    issuer: EMAIL_PROOF_ISSUER
  });
}
function verifyEmailProof(token, email) {
  if (typeof token !== 'string' || !token || typeof email !== 'string') return false;
  try {
    const claims = jwt.verify(token, JWT_SECRET, { issuer: EMAIL_PROOF_ISSUER });
    return claims.purpose === 'email-proof' && claims.email === email.trim().toLowerCase();
  } catch (_) {
    return false;
  }
}

/**
 * Read "Authorization: Bearer <jwt>", verify it, and load the CURRENT user
 * from the store. Returns { user, claims } or { error, status }.
 * Loading the user (not just trusting the token) means a deleted account or
 * a changed role stops working immediately, even if the token has not expired.
 */
function authenticateRequest(req) {
  const header = req.headers['authorization'] || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return { status: 401, error: 'Sign in required.' };

  let claims;
  try {
    claims = jwt.verify(match[1].trim(), JWT_SECRET, { issuer: JWT_ISSUER });
  } catch (e) {
    const msg = e.code === 'expired' ? 'Session expired. Please sign in again.' : 'Invalid session. Please sign in again.';
    return { status: 401, error: msg };
  }

  const store = readStore();
  const user = store.users.find(u => u.id === claims.sub);
  if (!user || user.role !== claims.role) {
    return { status: 401, error: 'Invalid session. Please sign in again.' };
  }
  return { user, claims, store };
}

/**
 * Route guard. Returns the authenticated user, or sends 401/403 and returns null.
 *   const auth = requireAuth(req, res, ['admin']); if (!auth) return;
 */
function requireAuth(req, res, allowedRoles) {
  const result = authenticateRequest(req);
  if (result.error) {
    res.writeHead(result.status, { 'Content-Type': 'application/json', 'WWW-Authenticate': 'Bearer' });
    res.end(JSON.stringify({ success: false, error: result.error }));
    return null;
  }
  if (allowedRoles && !allowedRoles.includes(result.user.role)) {
    // 401 = "who are you?" (not signed in). 403 = "I know who you are, and no."
    res.writeHead(403, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: false, error: `This action requires the ${allowedRoles.join(' or ')} role.` }));
    return null;
  }
  return result;
}

// --- Firebase (Google / phone) sign-in verification ---
// The project id is public (it is in the frontend config), so a default is fine.
const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'counsel-circle';
const SELF_SIGNUP_ROLES = ['client', 'lawyer']; // nobody can make themselves an admin

// "+91 98450 11223" and "+919845011223" are the same number
function samePhone(a, b) {
  const digits = v => String(v || '').replace(/\D/g, '');
  return !!digits(a) && digits(a) === digits(b);
}

// Tests cannot get real Google tokens, so in NODE_ENV=test only, the public keys
// may come from a local file (the test signs tokens with its own key pair).
function firebaseKeyProvider() {
  const file = process.env.FIREBASE_TEST_JWKS_FILE;
  if (process.env.NODE_ENV === 'test' && file) {
    return async () => JSON.parse(fs.readFileSync(file, 'utf8')).keys;
  }
  return undefined; // use Google's real keys
}

/**
 * Verify a Firebase ID token from the request. Sends 401 and returns null on failure.
 * @param expectedProvider 'google.com' or 'phone'
 */
async function verifyFirebaseOrReject(res, idToken, expectedProvider) {
  let claims;
  try {
    claims = await verifyFirebaseIdToken(idToken, { projectId: FIREBASE_PROJECT_ID, getKeys: firebaseKeyProvider() });
  } catch (e) {
    console.warn(`[auth] Firebase token rejected (${e.code || 'error'}): ${e.message}`);
    const status = e.code === 'not_configured' ? 503 : 401;
    sendJson(res, status, { success: false, error: 'Could not verify your sign-in with Google. Please try again.' });
    return null;
  }
  const provider = claims.firebase && claims.firebase.sign_in_provider;
  if (provider !== expectedProvider) {
    sendJson(res, 401, { success: false, error: 'This sign-in method does not match.' });
    return null;
  }
  return claims;
}

// Never send password fields to the browser.
function publicUser(user) {
  if (!user) return user;
  const { password, ...safe } = user;
  return safe;
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  return null;
}

module.exports = {
  issueEmailProof,
  verifyEmailProof,
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_GAP_MS,
  OTP_TTL_MS,
  SELF_SIGNUP_ROLES,
  findUserByLoginId,
  isDemoMode,
  issueToken,
  publicUser,
  requireAuth,
  samePhone,
  validatePassword,
  verifyFirebaseOrReject
};
