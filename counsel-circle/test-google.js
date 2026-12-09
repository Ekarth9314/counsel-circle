// Google / Firebase sign-in tests.
// We cannot get real Google tokens in a test, so we create our OWN RSA key pair,
// sign tokens with it, and run the server (NODE_ENV=test) with that public key.
// The verification code path is exactly the same one used with Google's keys.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { verifyFirebaseIdToken } = require('./lib/firebaseToken');
const { hashPassword } = require('./lib/passwords');

const PROJECT_ID = 'test-project';
const TEST_PORT = 3115;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const testDb = require('./test-db-helper').makeTestDb('google'); // own throwaway database

// --- Our fake "Google" key pair ---
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const KID = 'test-key-1';
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: KID, alg: 'RS256', use: 'sig' };
const otherKey = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey; // NOT published
const jwksFile = path.join(os.tmpdir(), `cc-test-jwks-${process.pid}.json`);
fs.writeFileSync(jwksFile, JSON.stringify({ keys: [jwk] }));

const b64url = v => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

function makeToken(overrides = {}, { key = privateKey, kid = KID, alg = 'RS256' } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: `https://securetoken.google.com/${PROJECT_ID}`,
    aud: PROJECT_ID,
    auth_time: now - 10,
    iat: now - 10,
    exp: now + 3600,
    sub: 'google-uid-123',
    email: 'real.user@gmail.com',
    email_verified: true,
    name: 'Real User',
    picture: 'https://example.com/p.png',
    firebase: { sign_in_provider: 'google.com' },
    ...overrides
  };
  const unsigned = b64url({ alg, kid, typ: 'JWT' }) + '.' + b64url(claims);
  const sig = crypto.sign('RSA-SHA256', Buffer.from(unsigned), key);
  return unsigned + '.' + sig.toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

let passed = 0;
function check(condition, message) {
  if (!condition) throw new Error('FAILED: ' + message);
  passed++;
  console.log('✓', message);
}
async function rejects(promise) {
  try { await promise; return null; } catch (e) { return e.code; }
}

async function unitTests() {
  console.log('[Firebase ID token verifier]');
  const opts = { projectId: PROJECT_ID, getKeys: async () => [jwk] };
  const claims = await verifyFirebaseIdToken(makeToken(), opts);
  check(claims.email === 'real.user@gmail.com', 'valid Google-signed token is accepted');

  const [h, p, s] = makeToken().split('.');
  const tampered = [h, b64url({ ...JSON.parse(Buffer.from(p, 'base64')), email: 'victim@gmail.com' }), s].join('.');
  check(await rejects(verifyFirebaseIdToken(tampered, opts)) === 'bad_signature', 'changing the email inside the token is detected');
  check(await rejects(verifyFirebaseIdToken(makeToken({}, { key: otherKey }), opts)) === 'bad_signature', 'token signed by someone else\'s key is rejected');
  check(await rejects(verifyFirebaseIdToken(makeToken({}, { kid: 'unknown' }), opts)) === 'unknown_key', 'unknown key id is rejected');
  check(await rejects(verifyFirebaseIdToken(makeToken({}, { alg: 'HS256' }), opts)) === 'bad_alg', 'non-RS256 algorithm is rejected');
  check(await rejects(verifyFirebaseIdToken(makeToken({ aud: 'another-app' }), opts)) === 'bad_audience', 'token issued for ANOTHER Firebase project is rejected');
  check(await rejects(verifyFirebaseIdToken(makeToken({ iss: 'https://evil.example' }), opts)) === 'bad_issuer', 'wrong issuer is rejected');
  const now = Math.floor(Date.now() / 1000);
  check(await rejects(verifyFirebaseIdToken(makeToken({ exp: now - 600 }), opts)) === 'expired', 'expired token is rejected');
  check(await rejects(verifyFirebaseIdToken(makeToken({ iat: now + 3600 }), opts)) === 'bad_iat', 'token "issued in the future" is rejected');
  check(await rejects(verifyFirebaseIdToken(makeToken({ sub: '' }), opts)) === 'bad_subject', 'token without a user id is rejected');
  check(await rejects(verifyFirebaseIdToken('not.a.token', opts)) === 'malformed', 'garbage is rejected');
}

// --- API tests against a real server ---
const serverProcess = { proc: null, stderr: '' };
function startServer() {
  serverProcess.proc = spawn('node', [path.join(__dirname, 'server.js')], {
    env: { ...process.env, DB_FILE: testDb.file, PORT: String(TEST_PORT), GEMINI_API_KEY: '', DEMO_MODE: 'false', NODE_ENV: 'test',
      FIREBASE_PROJECT_ID: PROJECT_ID, FIREBASE_TEST_JWKS_FILE: jwksFile }
  });
  serverProcess.proc.stderr.on('data', d => { serverProcess.stderr += d; });
}
async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE_URL + '/api/state')).ok) return; } catch (e) {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('Server did not start.\n' + serverProcess.stderr);
}
async function post(route, body) {
  const res = await fetch(BASE_URL + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, json: await res.json() };
}
const findUser = email => testDb.read().users.find(u => u.email === email);

async function apiTests() {
  startServer();
  await waitForServer();
  const stamp = Date.now().toString().slice(-6);

  console.log('\n[POST /api/auth/google]');
  let r = await post('/api/auth/google', { email: 'ananya.law@counselcircle.org', name: 'Attacker' });
  check(r.status === 401, 'OLD ATTACK: sending someone\'s email without a Google token is rejected (401)');

  const email = `user${stamp}@gmail.com`;
  r = await post('/api/auth/google', { idToken: makeToken({ email, sub: `uid-${stamp}` }), email: 'attacker@evil.com', name: 'Evil' });
  check(r.status === 200 && r.json.user.email === email, 'valid token signs in; email comes from the TOKEN, body.email is ignored');
  check(r.json.user.name === 'Real User', 'name comes from the token too');
  check(typeof r.json.token === 'string' && r.json.token.split('.').length === 3, 'our own JWT session token is returned');

  r = await post('/api/auth/google', { idToken: makeToken({ email: `admin${stamp}@gmail.com`, sub: `uid-a-${stamp}` }), role: 'admin' });
  check(r.status === 200 && r.json.user.role === 'client', 'body.role "admin" is ignored: new Google accounts can only be client or lawyer');

  r = await post('/api/auth/google', { idToken: makeToken({ email: `law${stamp}@gmail.com`, sub: `uid-l-${stamp}` }), role: 'lawyer' });
  check(r.status === 200 && r.json.user.role === 'lawyer' && r.json.lawyer.verificationStatus === 'pending', 'lawyer sign-up via Google is allowed but starts PENDING');

  r = await post('/api/auth/google', { idToken: makeToken({ email: `unv${stamp}@gmail.com`, email_verified: false }) });
  check(r.status === 401, 'Google account with an unverified email is rejected');
  r = await post('/api/auth/google', { idToken: makeToken({ firebase: { sign_in_provider: 'password' } }) });
  check(r.status === 401, 'a Firebase token from a different sign-in method is rejected');
  r = await post('/api/auth/google', { idToken: makeToken({ exp: Math.floor(Date.now() / 1000) - 600 }) });
  check(r.status === 401, 'expired Google token is rejected');
  r = await post('/api/auth/google', { idToken: makeToken({}, { key: otherKey }) });
  check(r.status === 401, 'forged Google token (wrong key) is rejected');

  // Same email, different Google account
  r = await post('/api/auth/google', { idToken: makeToken({ email, sub: 'someone-else' }) });
  check(r.status === 409, 'an email already linked to another Google account cannot be taken over');

  // Admin accounts cannot be reached via Google
  const s = testDb.read();
  s.users.push({ id: `user-admin-g-${stamp}`, name: 'Admin', email: `boss${stamp}@gmail.com`, phone: `+9177${stamp}11`, role: 'admin', password: await hashPassword('Admin-Pass-123') });
  testDb.write(s);
  r = await post('/api/auth/google', { idToken: makeToken({ email: `boss${stamp}@gmail.com`, sub: `uid-boss-${stamp}` }) });
  check(r.status === 403, 'Google sign-in to an ADMIN account is refused');

  console.log('\n[Phone sign-in via Firebase]');
  const phone = `+9198${stamp}00`;
  const phoneToken = (num) => makeToken({ phone_number: num, email: undefined, sub: `p-${stamp}`, firebase: { sign_in_provider: 'phone' } });
  r = await post('/api/auth/otp/verify', { phone, otp: '999999', firebaseVerified: true });
  check(r.status === 401, 'OLD ATTACK: "firebaseVerified": true without proof is ignored');
  r = await post('/api/auth/otp/verify', { phone, firebaseIdToken: phoneToken('+911111111111') });
  check(r.status === 401, 'Firebase phone token for a DIFFERENT number is rejected');
  r = await post('/api/auth/otp/verify', { phone, firebaseIdToken: makeToken({ phone_number: phone }) });
  check(r.status === 401, 'a Google (not phone) token cannot be used for phone login');
  r = await post('/api/auth/otp/verify', { phone, firebaseIdToken: phoneToken(phone), role: 'admin' });
  check(r.status === 200 && r.json.user.role === 'client', 'valid phone token signs in (and role "admin" is ignored)');
  r = await post('/api/auth/otp/verify', { phone: `+9177${stamp}11`, firebaseIdToken: phoneToken(`+9177${stamp}11`) });
  check(r.status === 403, 'phone sign-in to an ADMIN account is refused');

  console.log('\n[Registration flags cannot be self-declared]');
  const e1 = `reg${stamp}@test.local`;
  r = await post('/api/auth/register-client', { name: 'R1', email: e1, phone: '+919000011111', password: 'Reg-Pass-12345', phoneVerified: true, emailVerified: true });
  check(r.status === 201 && findUser(e1).phoneVerified === false && findUser(e1).emailVerified === false, 'phoneVerified/emailVerified in the body are ignored');
  const e2 = `reg2${stamp}@test.local`;
  r = await post('/api/auth/register-client', { name: 'R2', email: e2, phone: '+91 90000 22222', password: 'Reg-Pass-12345', firebaseIdToken: phoneToken('+919000022222') });
  check(r.status === 201 && findUser(e2).phoneVerified === true, 'phone is marked verified only with a matching Firebase phone token');
  r = await post('/api/auth/register-client', { name: 'R3', email: `reg3${stamp}@test.local`, phone: '+919000033333', password: 'Reg-Pass-12345', firebaseIdToken: phoneToken('+919999999999') });
  check(r.status === 400, 'a phone token for a different number is rejected at registration');
}

function cleanup() {
  if (serverProcess.proc) serverProcess.proc.kill();
  testDb.cleanup();
  try { fs.unlinkSync(jwksFile); } catch (e) {}
}

unitTests()
  .then(apiTests)
  .then(() => { console.log(`\n✅ GOOGLE SIGN-IN TESTS PASSED (${passed} checks)`); cleanup(); process.exit(0); })
  .catch(err => {
    console.error('❌', err.message);
    if (serverProcess.stderr) console.error('Server stderr:\n' + serverProcess.stderr);
    cleanup();
    process.exit(1);
  });
