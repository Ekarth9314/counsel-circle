// Security regression tests for login / OTP. Each test tries an old backdoor
// and expects it to be CLOSED. Talks to a real server over HTTP.
//
// Each run uses its own throwaway database (test-db-helper.js).
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { hashPassword } = require('./lib/passwords');

const TEST_PORT = 3109;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const testDb = require('./test-db-helper').makeTestDb('auth-api'); // own throwaway database

const serverProcess = spawn('node', [path.join(__dirname, 'server.js')], {
  env: { ...process.env, DB_FILE: testDb.file, PORT: String(TEST_PORT), GEMINI_API_KEY: '', DEMO_MODE: 'false', NODE_ENV: 'test' }
});
let stdout = '';
let stderr = '';
serverProcess.stdout.on('data', d => { stdout += d; });
serverProcess.stderr.on('data', d => { stderr += d; });

let passed = 0;
function check(condition, message) {
  if (!condition) throw new Error('FAILED: ' + message);
  passed++;
  console.log('✓', message);
}

async function post(route, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(BASE_URL + route, { method: 'POST', headers, body: JSON.stringify(body) });
  return { status: res.status, json: await res.json() };
}

async function get(route, token) {
  const res = await fetch(BASE_URL + route, { headers: token ? { 'Authorization': `Bearer ${token}` } : {} });
  return { status: res.status, json: await res.json() };
}

async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE_URL + '/api/state')).ok) return; } catch (e) {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('Server did not start.\n' + stderr);
}

function lastDevOtp(phone) {
  const re = new RegExp(`\\[DEV OTP\\] ${phone.replace(/[+]/g, '\\+')} -> (\\d{6})`, 'g');
  let m, code = null;
  while ((m = re.exec(stdout))) code = m[1];
  return code;
}

async function run() {
  await waitForServer();
  const stamp = Date.now().toString().slice(-6);

  console.log('\n[Master passwords removed]');
  // Admin account with the old universal password
  let r = await post('/api/auth/login', { email: 'ekarth9314', password: 'password123', expectedRole: 'admin' });
  check(r.status === 401, 'admin cannot log in with "password123"');

  // Legit seed accounts still work with the password stored on THEIR account
  r = await post('/api/auth/login', { email: 'ananya.law@counselcircle.org', password: 'password123', expectedRole: 'lawyer' });
  check(r.status === 200, 'seed lawyer still logs in with her own stored password (no lock-out)');

  // Hardcoded admin alias that no account actually owns
  r = await post('/api/auth/check-email', { email: 'admin@counselcircle.org' });
  check(r.json.exists === false, '"admin@counselcircle.org" no longer maps to the admin account');

  console.log('\n[Registration requires a real password]');
  r = await post('/api/auth/register-client', { name: 'No Pass', email: `nopass${stamp}@test.local` });
  check(r.status === 400, 'register without password is rejected (no default "password123")');
  r = await post('/api/auth/register-client', { name: 'Short', email: `short${stamp}@test.local`, password: 'abc' });
  check(r.status === 400, 'register with a 3-char password is rejected');

  const email = `client${stamp}@test.local`;
  r = await post('/api/auth/register-client', { name: 'Test Client', email, password: 'Correct-Horse-9' });
  check(r.status === 201, 'register with a valid password works');
  check(!('password' in r.json.user), 'register response does not include the password');

  const saved = testDb.read().users.find(u => u.email === email);
  check(saved.password.startsWith('scrypt$') && !saved.password.includes('Correct-Horse-9'),
    'password is stored on disk as a scrypt hash, not plain text');

  console.log('\n[Login uses only the account\'s own password]');
  r = await post('/api/auth/login', { email, password: 'password123' });
  check(r.status === 401, 'client cannot log in with the old master password "password123"');
  r = await post('/api/auth/login', { email, password: 'Correct-Horse-9' });
  check(r.status === 200, 'client can log in with their own password');
  check(!('password' in r.json.user), 'login response does not include the password');

  console.log('\n[Legacy plain-text passwords are upgraded on login]');
  const legacyEmail = `legacy${stamp}@test.local`;
  const legacyStore = testDb.read();
  legacyStore.users.push({ id: `user-legacy-${stamp}`, name: 'Legacy', email: legacyEmail, role: 'client', password: 'Old-Plain-Pass-1' });
  testDb.write(legacyStore);
  r = await post('/api/auth/login', { email: legacyEmail, password: 'Old-Plain-Pass-1' });
  check(r.status === 200, 'legacy plain-text account can still log in');
  const upgraded = testDb.read().users.find(u => u.email === legacyEmail);
  check(upgraded.password.startsWith('scrypt$'), 'after login its password is replaced by a hash on disk');
  r = await post('/api/auth/login', { email: legacyEmail, password: 'Old-Plain-Pass-1' });
  check(r.status === 200, 'and it still logs in using the new hash');

  console.log('\n[Password-less accounts cannot be logged into with placeholders]');
  // A Google-created account (no password) and a legacy record with the old placeholder
  const gEmail = `google${stamp}@test.local`;
  const legacyGEmail = `legacyg${stamp}@test.local`;
  const gStore = testDb.read();
  gStore.users.push({ id: `user-g-${stamp}`, name: 'Google User', email: gEmail, role: 'client', password: null, googleVerified: true });
  gStore.users.push({ id: `user-lg-${stamp}`, name: 'Legacy G', email: legacyGEmail, role: 'client', password: 'google_oauth_managed' });
  testDb.write(gStore);
  r = await post('/api/auth/login', { email: legacyGEmail, password: 'google_oauth_managed' });
  check(r.status === 401, 'legacy placeholder "google_oauth_managed" does not work as a password');
  r = await post('/api/auth/login', { email: gEmail, password: 'google_oauth_managed' });
  check(r.status === 401, 'Google account cannot be logged into with "google_oauth_managed"');
  r = await post('/api/auth/login', { email: gEmail, password: 'null' });
  check(r.status === 401, 'Google account cannot be logged into with "null"');

  console.log('\n[JWT login tokens]');
  r = await post('/api/auth/login', { email, password: 'Correct-Horse-9' });
  const clientToken = r.json.token;
  check(typeof clientToken === 'string' && clientToken.split('.').length === 3, 'login returns a signed JWT');

  const me = await get('/api/auth/me', clientToken);
  check(me.status === 200 && me.json.user.email === email && me.json.user.role === 'client', '/api/auth/me identifies the user from the token');
  check((await get('/api/auth/me')).status === 401, '/api/auth/me without a token is 401');

  const [h, p, s] = clientToken.split('.');
  const payload = JSON.parse(Buffer.from(p, 'base64').toString());
  const forgedPayload = Buffer.from(JSON.stringify({ ...payload, role: 'admin' })).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  check((await get('/api/auth/me', `${h}.${forgedPayload}.${s}`)).status === 401, 'token edited to role=admin is rejected');
  check((await get('/api/auth/me', `token-user-admin-1-${Date.now()}`)).status === 401, 'old fake "token-<id>-<time>" is rejected');

  console.log('\n[Admin routes need an admin token]');
  const pending = testDb.read().lawyers.find(l => l.verificationStatus === 'pending');
  r = await post('/api/admin/verify-lawyer', { lawyerId: pending.id, status: 'verified' });
  check(r.status === 401, 'verify-lawyer with no token is 401');
  r = await post('/api/admin/verify-lawyer', { lawyerId: pending.id, status: 'verified' }, clientToken);
  check(r.status === 403, 'verify-lawyer with a CLIENT token is 403');
  r = await post('/api/admin/resolve-dispute', { disputeId: 'x', decision: 'refund' }, clientToken);
  check(r.status === 403, 'resolve-dispute with a CLIENT token is 403');
  r = await post('/api/ai/set-key', { key: 'AIzaSyFAKE' });
  check(r.status === 401, 'set-key with no token is 401 (API key cannot be hijacked)');

  // A throwaway admin account, so the test never needs the real admin password
  const testAdmin = { id: `user-admin-test-${stamp}`, name: 'Test Admin', email: `admin${stamp}@test.local`,
    role: 'admin', password: await hashPassword('Admin-Test-Pass-1') };
  const s2 = testDb.read();
  s2.users.push(testAdmin);
  testDb.write(s2);
  r = await post('/api/auth/login', { email: testAdmin.email, password: 'Admin-Test-Pass-1', expectedRole: 'admin' });
  const adminToken = r.json.token;
  r = await post('/api/admin/verify-lawyer', { lawyerId: pending.id, status: 'verified' }, adminToken);
  check(r.status === 200 && r.json.data.verificationStatus === 'verified', 'verify-lawyer with an ADMIN token works');
  r = await post('/api/admin/verify-lawyer', { lawyerId: pending.id, status: 'hacked' }, adminToken);
  check(r.status === 400, 'verify-lawyer rejects an invalid status value');

  // Deleting the account makes its still-unexpired token useless
  const s3 = testDb.read();
  s3.users = s3.users.filter(u => u.id !== testAdmin.id);
  testDb.write(s3);
  check((await get('/api/auth/me', adminToken)).status === 401, 'token of a deleted account is rejected');

  console.log('\n[/api/state no longer leaks passwords]');
  const state = await (await fetch(BASE_URL + '/api/state')).json();
  check(state.data.users.every(u => !('password' in u)), 'no user in /api/state has a password field');

  console.log('\n[OTP backdoors removed]');
  const phone = `+9199${stamp}00`;
  r = await post('/api/auth/otp/send', { phone });
  check(r.status === 200 && !('otp' in r.json), 'OTP is not returned in the API response');
  check(r.json.delivery === 'server-console' && !/dispatched/i.test(r.json.message), 'the response says honestly that no SMS was sent');

  r = await post('/api/auth/otp/send', { phone });
  check(r.status === 429, 'second OTP request within 30s is rate-limited');

  r = await post('/api/auth/otp/verify', { phone, otp: '1234' });
  check(r.status === 401, 'fixed code "1234" no longer works');
  r = await post('/api/auth/otp/verify', { phone, otp: '0000' });
  check(r.status === 401, 'fixed code "0000" no longer works');

  const code = lastDevOtp(phone);
  check(code && code.length === 6, 'a 6-digit code was generated (read from dev log)');
  r = await post('/api/auth/otp/verify', { phone, otp: code, role: 'client', name: 'OTP User' });
  check(r.status === 200, 'the real code logs in');
  r = await post('/api/auth/otp/verify', { phone, otp: code });
  check(r.status === 401, 'the same code cannot be used twice');

  // Brute force: 5 wrong guesses burn the code, even the right one fails afterwards
  const phone2 = `+9188${stamp}00`;
  await post('/api/auth/otp/send', { phone: phone2 });
  const code2 = lastDevOtp(phone2);
  const wrong = code2 === '111111' ? '222222' : '111111';
  for (let i = 0; i < 5; i++) await post('/api/auth/otp/verify', { phone: phone2, otp: wrong });
  r = await post('/api/auth/otp/verify', { phone: phone2, otp: code2 });
  check(r.status === 401, 'after 5 wrong guesses the code is burned (brute force blocked)');

  r = await post('/api/auth/otp/verify', {});
  check(r.status === 400, 'verify with no body returns 400, not a crash');

  console.log(`\n✅ AUTH SECURITY TESTS PASSED (${passed} checks)`);
}

function cleanup() {
  serverProcess.kill();
  testDb.cleanup();
}

run()
  .then(() => { cleanup(); process.exit(0); })
  .catch(err => {
    console.error('❌', err.message);
    if (stderr) console.error('Server stderr:\n' + stderr);
    cleanup();
    process.exit(1);
  });
