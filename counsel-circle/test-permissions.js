// Authorization tests: walks one case through its whole life and, at every
// step, tries the action as the WRONG person first (no token, other client,
// other lawyer, wrong role) before doing it as the right person.
//
// Each run uses its own throwaway database (test-db-helper.js).
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const TEST_PORT = 3111;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const testDb = require('./test-db-helper').makeTestDb('permissions'); // own throwaway database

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

async function call(method, route, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(BASE_URL + route, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, json: await res.json() };
}
const post = (route, body, token) => call('POST', route, body, token);
const readStore = () => testDb.read();

async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE_URL + '/api/state')).ok) return; } catch (e) {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('Server did not start.\n' + stderr);
}

async function login(email, password) {
  const r = await post('/api/auth/login', { email, password });
  if (r.status !== 200) throw new Error(`login failed for ${email}: ${r.json.error}`);
  return { token: r.json.token, user: r.json.user };
}

async function run() {
  await waitForServer();
  const stamp = Date.now().toString().slice(-6);

  // Two clients (registered through the API) and two seed lawyers
  const regA = await post('/api/auth/register-client', { name: 'Client A', email: `a${stamp}@test.local`, password: 'Client-A-Pass-1' });
  const regB = await post('/api/auth/register-client', { name: 'Client B', email: `b${stamp}@test.local`, password: 'Client-B-Pass-1' });
  const A = { token: regA.json.token, user: regA.json.user };
  const B = { token: regB.json.token, user: regB.json.user };
  const L1 = await login('ananya.law@counselcircle.org', 'password123');
  const L2 = await login('rajesh.verma@advocate.in', 'password123');
  const store0 = readStore();
  const lawyer1 = store0.lawyers.find(l => l.userId === L1.user.id);
  const pendingLawyer = store0.lawyers.find(l => l.verificationStatus === 'pending');

  console.log('[Create case: owner comes from the token]');
  let r = await post('/api/cases', { title: 'Guest case', clientId: A.user.id });
  check(r.status === 201 && r.json.data.clientId === null, 'guest can start an intake; body.clientId is ignored (case unclaimed)');
  const guestCaseId = r.json.data.id;
  check(/^case-[0-9a-f-]{36}$/.test(guestCaseId), 'case id is a random UUID, not guessable');

  r = await post('/api/cases', { title: 'A case', clientId: B.user.id }, A.token);
  check(r.json.data.clientId === A.user.id, 'signed-in client owns the case even if body.clientId says someone else');
  const caseId = r.json.data.id;

  r = await post('/api/cases', { title: 'Lawyer case' }, L1.token);
  check(r.status === 403, 'a lawyer cannot create client cases');

  console.log('\n[Book + fund escrow: owning client only]');
  const book = { lawyerId: lawyer1.id, packageId: lawyer1.packages[0].id, amount: 1 };
  r = await post(`/api/cases/${caseId}/book`, book);
  check(r.status === 401, 'book with no token -> 401');
  r = await post(`/api/cases/${caseId}/book`, book, L1.token);
  check(r.status === 403, 'book as a lawyer -> 403');
  r = await post(`/api/cases/${caseId}/book`, book, B.token);
  check(r.status === 403, "book someone else's case -> 403");
  r = await post(`/api/cases/${caseId}/book`, { lawyerId: pendingLawyer.id }, A.token);
  check(r.status === 400, 'book an unverified (pending) lawyer -> 400');
  r = await post(`/api/cases/${caseId}/book`, book, A.token);
  check(r.status === 200, 'owner books a verified lawyer -> 200');
  check(r.json.data.escrow.totalAmount === lawyer1.packages[0].price, 'price comes from the server (amount: 1 in the body is ignored)');
  check(r.json.data.status === 'awaiting_payment' && r.json.payment.amountPaise === lawyer1.packages[0].price * 100, 'booking creates a payment order for the server price; the case waits for payment');
  const orderId = r.json.payment.orderId;
  r = await post(`/api/cases/${caseId}/accept`, null, L1.token);
  check(r.status === 409, 'the lawyer cannot accept a case that is not paid yet');
  r = await post('/api/payments/verify', { orderId, simulate: 'success' }, B.token);
  check(r.status === 403, "another client cannot confirm A's payment");
  r = await post('/api/payments/verify', { orderId, simulate: 'success' }, A.token);
  check(r.status === 200 && r.json.data.funded && r.json.data.caseStatus === 'booked', 'confirmed payment funds the escrow -> booked');
  r = await post(`/api/cases/${caseId}/book`, book, A.token);
  check(r.status === 409, 'booking a paid case again -> 409');

  r = await post(`/api/cases/${guestCaseId}/book`, book, B.token);
  check(r.status === 200 && r.json.data.clientId === B.user.id, 'unclaimed guest case is claimed by the client who books it');
  await post('/api/payments/verify', { orderId: r.json.payment.orderId, simulate: 'success' }, B.token);

  console.log('\n[Accept: assigned lawyer only]');
  r = await post(`/api/cases/${caseId}/accept`, null, A.token);
  check(r.status === 403, 'client cannot accept -> 403');
  r = await post(`/api/cases/${caseId}/accept`, null, L2.token);
  check(r.status === 403, 'a different lawyer cannot accept -> 403');
  r = await post(`/api/cases/${caseId}/accept`, null, L1.token);
  check(r.status === 200 && r.json.data.status === 'in_progress', 'assigned lawyer accepts -> 200');
  r = await post(`/api/cases/${caseId}/accept`, null, L1.token);
  check(r.status === 409, 'accepting twice -> 409');

  const milestone = readStore().milestones.find(m => m.caseId === caseId);
  const ms = `/api/cases/${caseId}/milestones/${milestone.id}`;

  console.log('\n[Escrow: no release before delivery]');
  r = await post(`${ms}/release`, null, A.token);
  check(r.status === 409, 'client cannot release money before anything is delivered -> 409');

  console.log('\n[Deliver: assigned lawyer only]');
  r = await post(`${ms}/deliver`, null, L2.token);
  check(r.status === 403, 'a different lawyer cannot deliver -> 403');
  r = await post(`${ms}/deliver`, null, A.token);
  check(r.status === 403, 'client cannot mark work as delivered -> 403');
  r = await post(`${ms}/deliver`, null, L1.token);
  check(r.status === 200 && r.json.data.status === 'under_review', 'assigned lawyer delivers -> 200');
  r = await post(`${ms}/deliver`, null, L1.token);
  check(r.status === 409, 'delivering twice -> 409');

  console.log('\n[Release escrow: owning client only]');
  r = await post(`${ms}/release`, null, B.token);
  check(r.status === 403, "another client cannot release A's escrow -> 403");
  r = await post(`${ms}/release`, null, L1.token);
  check(r.status === 403, 'the lawyer cannot release money to themselves -> 403');
  r = await post(`${ms}/release`, null, A.token);
  check(r.status === 200 && r.json.data.status === 'completed_and_released', 'owner releases after delivery -> 200');
  r = await post(`${ms}/release`, null, A.token);
  check(r.status === 409, 'releasing twice -> 409 (no double payout)');

  console.log('\n[Case chat: only people on the case]');
  r = await post(`/api/cases/${caseId}/messages`, { message: 'hi' });
  check(r.status === 401, 'message with no token -> 401');
  r = await post(`/api/cases/${caseId}/messages`, { message: 'hi' }, B.token);
  check(r.status === 403, "another client cannot post in A's case -> 403");
  r = await post(`/api/cases/${caseId}/messages`, { message: 'hi' }, L2.token);
  check(r.status === 403, 'an unassigned lawyer cannot post -> 403');
  r = await post(`/api/cases/${caseId}/messages`, { message: 'Hello', senderName: 'Fake Admin', senderRole: 'admin', senderId: 'user-admin-1' }, A.token);
  check(r.status === 201 && r.json.data.senderName === 'Client A' && r.json.data.senderRole === 'client', 'sender comes from the token (spoofed senderName/role ignored)');
  r = await post(`/api/cases/${caseId}/messages`, { message: 'Noted' }, L1.token);
  check(r.status === 201, 'assigned lawyer can post');
  r = await post(`/api/cases/${caseId}/messages`, { message: '   ' }, A.token);
  check(r.status === 400, 'empty message -> 400');

  console.log('\n[Close + review: owning client only]');
  r = await post(`/api/cases/${caseId}/close-review`, { rating: 1 }, B.token);
  check(r.status === 403, "another client cannot leave a review on A's lawyer -> 403");
  r = await post(`/api/cases/${caseId}/close-review`, { rating: 5 }, L1.token);
  check(r.status === 403, 'a lawyer cannot review themselves -> 403');
  r = await post(`/api/cases/${caseId}/close-review`, { rating: 9 }, A.token);
  check(r.status === 400, 'rating outside 1-5 -> 400');
  r = await post(`/api/cases/${caseId}/close-review`, { rating: 5, clientName: 'Someone Famous', outcome: 'settled' }, A.token);
  check(r.status === 200 && r.json.data.review.clientName === 'Client A', 'owner closes; reviewer name comes from the token');
  r = await post(`/api/cases/${caseId}/close-review`, { rating: 5 }, A.token);
  check(r.status === 409, 'closing twice -> 409 (no duplicate reviews)');

  console.log('\n[Decline: assigned lawyer only]');
  r = await post(`/api/cases/${guestCaseId}/decline`, null, L2.token);
  check(r.status === 403, 'a different lawyer cannot decline -> 403');
  r = await post(`/api/cases/${guestCaseId}/decline`, null, L1.token);
  check(r.status === 200 && r.json.data.lawyerId !== lawyer1.id, 'assigned lawyer declines and the case is re-routed');

  console.log(`\n✅ PERMISSION TESTS PASSED (${passed} checks)`);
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
