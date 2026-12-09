// Password hashing with Node's built-in scrypt (no npm dependency needed).
//
// Why scrypt: it is a deliberately SLOW, MEMORY-HARD key-derivation function,
// so brute-forcing leaked hashes is expensive. Fast hashes like MD5/SHA-256
// are NOT safe for passwords. (bcrypt / argon2 are the other common choices.)
//
// Stored format (self-describing, so parameters can be raised later):
//   scrypt$<N>$<r>$<p>$<saltBase64>$<hashBase64>
const crypto = require('crypto');

const PREFIX = 'scrypt';
const KEY_LENGTH = 64;   // bytes of derived key
const SALT_LENGTH = 16;  // bytes of random salt, unique per password
const DEFAULT_PARAMS = { N: 16384, r: 8, p: 1 }; // N = CPU/memory cost (2^14)

// Accounts created via Google or phone OTP have no password. Older records
// stored these placeholder strings instead; they must never work as passwords.
const NO_PASSWORD_MARKERS = new Set(['google_oauth_managed', 'otp_verified_user']);

function scryptAsync(password, salt, keyLength, params) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keyLength, { ...params, maxmem: 64 * 1024 * 1024 }, (err, key) => {
      if (err) reject(err); else resolve(key);
    });
  });
}

function isHashed(stored) {
  return typeof stored === 'string' && stored.startsWith(PREFIX + '$');
}

async function hashPassword(password, params = DEFAULT_PARAMS) {
  if (typeof password !== 'string' || !password) throw new Error('Password must be a non-empty string');
  const salt = crypto.randomBytes(SALT_LENGTH);
  const key = await scryptAsync(password, salt, KEY_LENGTH, params);
  return [PREFIX, params.N, params.r, params.p, salt.toString('base64'), key.toString('base64')].join('$');
}

/**
 * Check a login attempt against what is stored on the account.
 * Returns { ok, needsRehash }:
 *   needsRehash = true when the stored value is a legacy plain-text password
 *   (or uses old parameters) and should be replaced with a fresh hash.
 */
async function verifyPassword(stored, candidate) {
  const fail = { ok: false, needsRehash: false };
  if (typeof candidate !== 'string' || !candidate) return fail;
  if (typeof stored !== 'string' || !stored || NO_PASSWORD_MARKERS.has(stored)) return fail;

  if (!isHashed(stored)) {
    // Legacy plain-text record (from before hashing existed)
    const a = Buffer.from(stored);
    const b = Buffer.from(candidate);
    const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
    return { ok, needsRehash: ok };
  }

  const parts = stored.split('$');
  if (parts.length !== 6) return fail;
  const [, nStr, rStr, pStr, saltB64, hashB64] = parts;
  const params = { N: Number(nStr), r: Number(rStr), p: Number(pStr) };
  // Refuse absurd parameters so a corrupted record cannot freeze the server
  if (!(params.N >= 1024 && params.N <= 1048576 && params.r >= 1 && params.r <= 32 && params.p >= 1 && params.p <= 16)) {
    return fail;
  }

  const expected = Buffer.from(hashB64, 'base64');
  const actual = await scryptAsync(candidate, Buffer.from(saltB64, 'base64'), expected.length, params);
  // Constant-time comparison: timing does not reveal how many bytes matched
  const ok = actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  const outdated = params.N !== DEFAULT_PARAMS.N || params.r !== DEFAULT_PARAMS.r || params.p !== DEFAULT_PARAMS.p;
  return { ok, needsRehash: ok && outdated };
}

module.exports = { hashPassword, verifyPassword, isHashed, NO_PASSWORD_MARKERS, DEFAULT_PARAMS };
