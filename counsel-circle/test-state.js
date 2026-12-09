// Data-exposure tests for GET /api/state: each kind of user must receive
// ONLY what they are allowed to see. Runs on a throwaway database (test-db-helper.js).
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { hashPassword } = require('./lib/passwords');

const TEST_PORT = 3113;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const testDb = require('./test-db-helper').makeTestDb('state'); // own throwaway database

const serverProcess = spawn('node', [path.join(__dirname, 'server.js')], {
  env: { ...process.env, DB_FILE: testDb.file, PORT: String(TEST_PORT), GEMINI_API_KEY: '', DEMO_MODE: 'false', NODE_ENV: 'test' }
});
let stderr = '';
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
  const res = await fetch(BASE_URL + route, { method: 'POST', headers, body: JSON.stringify(body || {}) });
  return { status: res.status, json: await res.json() };
}
async function state(token, query = '') {
  const res = await fetch(BASE_URL + '/api/state' + query, { headers: token ? { 'Authorization': `Bearer ${token}` } : {} });
  const json = await res.json();
  return { status: res.status, data: json.data, raw: JSON.stringify(json) };
}
async function login(email, password) {
  const r = await post('/api/auth/login', { email, password });
  if (r.status !== 200) throw new Error(`login failed for ${email}: ${r.json.error}`);
  return { token: r.json.token, user: r.json.user };
}
async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE_URL + '/api/state')).ok) return; } catch (e) {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('Server did not start.\n' + stderr);
}

async function run() {
  await waitForServer();
  const stamp = Date.now().toString().slice(-6);

  // --- Setup: two clients, two lawyers, a pending lawyer, an admin, three cases ---
  const regA = await post('/api/auth/register-client', { name: 'Client A', email: `a${stamp}@test.local`, phone: '+919000000001', password: 'Client-A-Pass-1' });
  const regB = await post('/api/auth/register-client', { name: 'Client B', email: `b${stamp}@test.local`, password: 'Client-B-Pass-1' });
  const A = { token: regA.json.token, user: regA.json.user };
  const B = { token: regB.json.token, user: regB.json.user };
  const L1 = await login('ananya.law@counselcircle.org', 'password123');
  const L2 = await login('rajesh.verma@advocate.in', 'password123');
  const LP = await login('harsh.rao@lawpartners.com', 'password123'); // pending Bar ID

  const s = testDb.read();
  s.users.push({ id: `user-admin-test-${stamp}`, name: 'Test Admin', email: `admin${stamp}@test.local`, role: 'admin', password: await hashPassword('Admin-Test-Pass-1') });
  testDb.write(s);
  const ADMIN = await login(`admin${stamp}@test.local`, 'Admin-Test-Pass-1');

  const lawyer1 = s.lawyers.find(l => l.userId === L1.user.id);
  const pendingLawyer = s.lawyers.find(l => l.userId === LP.user.id);

  const caseA = (await post('/api/cases', { title: 'A secret case' }, A.token)).json.data.id;
  const booked = await post(`/api/cases/${caseA}/book`, { lawyerId: lawyer1.id }, A.token);
  await post('/api/payments/verify', { orderId: booked.json.payment.orderId, simulate: 'success' }, A.token);
  await post(`/api/cases/${caseA}/accept`, null, L1.token);
  await post(`/api/cases/${caseA}/messages`, { message: 'A private message' }, A.token);
  const caseB = (await post('/api/cases', { title: 'B secret case' }, B.token)).json.data.id;
  const guestCase = (await post('/api/cases', { title: 'Guest intake' })).json.data.id;

  console.log('[Guest (no token)]');
  let g = await state();
  check(g.status === 200, 'guest can load the public marketplace');
  check(g.data.cases.length === 0 && g.data.milestones.length === 0 && g.data.case_messages.length === 0, 'guest sees no cases, milestones or messages');
  check(g.data.users.length === 0, 'guest sees no user accounts');
  check(!g.raw.includes('@test.local') && !g.raw.includes('+919000000001'), 'no emails or phone numbers anywhere in the guest response');
  check(g.data.lawyers.every(l => l.verificationStatus === 'verified'), 'guest marketplace lists only verified advocates');
  check(g.data.lawyers.every(l => !('barCertificate' in l)), 'bar certificate files are not public');
  check(Object.keys(g.data.adminSettings).join() === 'platformCommissionPercent', 'only the commission % of admin settings is public');
  check(!g.raw.includes('"password"'), 'no password fields');

  g = await state(null, `?includeCase=${guestCase}`);
  check(g.data.cases.length === 1 && g.data.cases[0].id === guestCase, 'guest can load THEIR unclaimed intake by its id');
  g = await state(null, `?includeCase=${caseA}`);
  check(g.data.cases.length === 0, "includeCase cannot be used to read someone else's (claimed) case");

  console.log('\n[Client A]');
  let a = await state(A.token);
  check(a.data.cases.map(c => c.id).join() === caseA, 'client A sees exactly their own case');
  check(!a.raw.includes('B secret case'), "client A cannot see client B's case");
  check(a.data.case_messages.some(m => m.message === 'A private message') && a.data.case_messages.every(m => m.caseId === caseA),
    "client A sees their case's messages, and only those");
  check(a.data.milestones.length === 1 && a.data.milestones[0].caseId === caseA, "client A sees their case's milestone");
  const meA = a.data.users.find(u => u.id === A.user.id);
  check(meA && meA.email === A.user.email && !('password' in meA), 'client A gets their own full profile (no password)');
  const lawyerProfileForA = a.data.users.find(u => u.id === L1.user.id);
  check(lawyerProfileForA && !('email' in lawyerProfileForA) && !('phone' in lawyerProfileForA), "client A sees their lawyer's public profile only (no email/phone)");
  check(a.data.users.length === 2, 'client A sees no other users');

  console.log('\n[Client B]');
  const b = await state(B.token);
  check(b.data.cases.map(c => c.id).join() === caseB, 'client B sees only their own case');
  check(!b.raw.includes('A private message') && !b.raw.includes(A.user.email), "client B sees nothing of A's case, messages or email");

  console.log('\n[Lawyers]');
  const l1 = await state(L1.token);
  check(l1.data.cases.some(c => c.id === caseA) && !l1.raw.includes('B secret case'), 'assigned lawyer sees the case; not unrelated ones');
  const clientForL1 = l1.data.users.find(u => u.id === A.user.id);
  check(clientForL1 && !('email' in clientForL1) && !('phone' in clientForL1), 'lawyer sees the client as a public profile (no email/phone)');
  const l2 = await state(L2.token);
  check(l2.data.cases.length === 0 && !l2.raw.includes('A private message'), 'a lawyer NOT on the case sees nothing of it');
  const lp = await state(LP.token);
  check(lp.data.lawyers.some(l => l.id === pendingLawyer.id), 'a pending lawyer still sees their own profile');

  console.log('\n[Admin]');
  const ad = await state(ADMIN.token);
  check([caseA, caseB, guestCase].every(id => ad.data.cases.some(c => c.id === id)), 'admin sees all cases');
  check(ad.data.users.some(u => u.email === A.user.email), 'admin sees full user records');
  check(!ad.raw.includes('"password"'), 'even admin never receives passwords');
  check(ad.data.lawyers.some(l => l.verificationStatus === 'pending'), 'admin sees pending lawyers to verify them');

  console.log('\n[Bad tokens]');
  const bad = await state('not-a-real-token');
  check(bad.status === 401, 'an invalid token gets 401 (not silently treated as a guest)');

  console.log(`\n✅ STATE FILTERING TESTS PASSED (${passed} checks)`);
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
