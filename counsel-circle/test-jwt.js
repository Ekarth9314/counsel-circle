// Unit tests for lib/jwt.js (no server needed)
const jwt = require('./lib/jwt');

const SECRET = 'test-secret-that-is-definitely-longer-than-32-chars';
let passed = 0;
function check(condition, message) {
  if (!condition) throw new Error('FAILED: ' + message);
  passed++;
  console.log('✓', message);
}
function errorCode(fn) {
  try { fn(); return null; } catch (e) { return e.code; }
}
const b64url = obj => Buffer.from(JSON.stringify(obj)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

console.log('[JWT Unit Tests]');

const token = jwt.sign({ sub: 'user-1', role: 'client' }, SECRET, { expiresInSec: 60, issuer: 'counsel-circle' });
check(token.split('.').length === 3, 'token has header.payload.signature');

const claims = jwt.verify(token, SECRET, { issuer: 'counsel-circle' });
check(claims.sub === 'user-1' && claims.role === 'client', 'valid token verifies and returns its claims');
check(claims.exp - claims.iat === 60 && typeof claims.jti === 'string', 'iat, exp and jti are set');

// Attack 1: change the role inside the payload, keep the old signature
const [h, , s] = token.split('.');
const forged = [h, b64url({ ...claims, role: 'admin' }), s].join('.');
check(errorCode(() => jwt.verify(forged, SECRET)) === 'bad_signature', 'editing the payload (client -> admin) is detected');

// Attack 2: "alg: none" with no signature
const noneToken = [b64url({ alg: 'none', typ: 'JWT' }), b64url({ ...claims, role: 'admin' }), ''].join('.');
check(errorCode(() => jwt.verify(noneToken, SECRET)) === 'bad_alg', '"alg":"none" tokens are rejected');

// Attack 3: signed with a different secret
const otherSecret = jwt.sign({ sub: 'user-1', role: 'admin' }, 'some-other-secret-also-longer-than-32-chars');
check(errorCode(() => jwt.verify(otherSecret, SECRET)) === 'bad_signature', 'token signed with another secret is rejected');

const expired = jwt.sign({ sub: 'user-1', role: 'client' }, SECRET, { expiresInSec: -120 });
check(errorCode(() => jwt.verify(expired, SECRET)) === 'expired', 'expired token is rejected');

const wrongIss = jwt.sign({ sub: 'user-1' }, SECRET, { issuer: 'someone-else' });
check(errorCode(() => jwt.verify(wrongIss, SECRET, { issuer: 'counsel-circle' })) === 'bad_issuer', 'token from another issuer is rejected');

check(errorCode(() => jwt.verify('token-user-admin-1-1700000000', SECRET)) === 'malformed', 'old fake "token-<id>-<time>" format is rejected');
check(errorCode(() => jwt.verify('a.b.c', SECRET)) === 'malformed', 'garbage token is rejected');
check(errorCode(() => jwt.verify(undefined, SECRET)) === 'malformed', 'missing token is rejected');

console.log(`\n✅ JWT TESTS PASSED (${passed} checks)`);
