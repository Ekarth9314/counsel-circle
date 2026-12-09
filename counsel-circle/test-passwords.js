// Unit tests for lib/passwords.js (no server needed)
const { hashPassword, verifyPassword, isHashed } = require('./lib/passwords');

let passed = 0;
function check(condition, message) {
  if (!condition) throw new Error('FAILED: ' + message);
  passed++;
  console.log('✓', message);
}

async function run() {
  console.log('[Password Hashing Unit Tests]');
  const h1 = await hashPassword('Correct-Horse-9');
  const h2 = await hashPassword('Correct-Horse-9');

  check(isHashed(h1) && h1.split('$').length === 6, 'hash uses the scrypt$N$r$p$salt$hash format');
  check(!h1.includes('Correct-Horse-9'), 'hash does not contain the plain password');
  check(h1 !== h2, 'same password hashed twice gives different hashes (random salt)');

  check((await verifyPassword(h1, 'Correct-Horse-9')).ok, 'correct password verifies');
  check(!(await verifyPassword(h1, 'correct-horse-9')).ok, 'wrong case is rejected');
  check(!(await verifyPassword(h1, '')).ok, 'empty password is rejected');
  check(!(await verifyPassword(h1, undefined)).ok, 'missing password is rejected');

  const legacy = await verifyPassword('old-plain-pass', 'old-plain-pass');
  check(legacy.ok && legacy.needsRehash, 'legacy plain-text match works once and is flagged for rehash');
  check(!(await verifyPassword('old-plain-pass', 'nope')).ok, 'legacy plain-text mismatch is rejected');

  check(!(await verifyPassword(null, 'anything')).ok, 'account with no password cannot log in');
  check(!(await verifyPassword('google_oauth_managed', 'google_oauth_managed')).ok, 'placeholder string never works as a password');
  check(!(await verifyPassword('scrypt$999999999$8$1$AAAA$AAAA', 'x')).ok, 'corrupted record with absurd cost is refused, not computed');

  const weak = await hashPassword('pw', { N: 1024, r: 8, p: 1 });
  const res = await verifyPassword(weak, 'pw');
  check(res.ok && res.needsRehash, 'hash with old/weaker parameters is flagged for upgrade');

  console.log(`\n✅ PASSWORD HASHING TESTS PASSED (${passed} checks)`);
}

run().catch(err => { console.error('❌', err.message); process.exit(1); });
