// Payment tests against a FAKE Razorpay API running inside this test, so no
// network and no real keys. Covers: order creation, signature checks,
// idempotency, webhooks (signature, retries, amount check), superseded
// orders, provider outages and the production guard.
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { rupeesToPaise, safeEqualHex, getPaymentProvider } = require('./src/services/payments');

const TEST_PORT = 3123;
const FAKE_RZP_PORT = 3124;
const PROD_PORT = 3125;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const KEY_ID = 'rzp_test_FAKEKEY000001';
const KEY_SECRET = 'fake_key_secret_for_tests_only';
const WEBHOOK_SECRET = 'fake_webhook_secret_for_tests';
const testDb = require('./test-db-helper').makeTestDb('payments');
const prodDb = require('./test-db-helper').makeTestDb('payments-prod');

let passed = 0;
function check(condition, message) {
  if (!condition) throw new Error('FAILED: ' + message);
  passed++;
  console.log('✓', message);
}
const hmac = (secret, msg) => crypto.createHmac('sha256', secret).update(msg).digest('hex');

// ---------------------------------------------------------------------------
// Fake Razorpay: POST /v1/orders
// ---------------------------------------------------------------------------
const fake = { orders: [], mode: 'ok', n: 0 };
const fakeRazorpay = http.createServer((req, res) => {
  let raw = '';
  req.on('data', c => { raw += c; });
  req.on('end', () => {
    const send = (status, obj) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.method !== 'POST' || req.url !== '/v1/orders') return send(404, { error: { description: 'not found' } });
    const expectedAuth = 'Basic ' + Buffer.from(`${KEY_ID}:${KEY_SECRET}`).toString('base64');
    if (req.headers.authorization !== expectedAuth) return send(401, { error: { description: 'bad key' } });
    const body = JSON.parse(raw);
    fake.orders.push(body);
    if (fake.mode === 'down') return send(500, { error: { description: 'server error' } });
    const id = `order_FAKE${String(++fake.n).padStart(6, '0')}`;
    send(200, { id, entity: 'order', amount: body.amount, currency: body.currency, receipt: body.receipt, status: 'created' });
  });
});

function unitTests() {
  console.log('[Money and helpers]');
  check(rupeesToPaise(19.99) === 1999, 'rupees -> paise rounds (19.99 * 100 is 1998.9999... in floating point)');
  check(rupeesToPaise(2250) === 225000, '₹2,250 -> 225000 paise');
  check(safeEqualHex(hmac('k', 'm'), hmac('k', 'm')) && !safeEqualHex(hmac('k', 'm'), hmac('k', 'x')), 'constant-time hex compare');
  check(!safeEqualHex(hmac('k', 'm'), 'zz-not-hex') && !safeEqualHex(hmac('k', 'm'), undefined), 'garbage signatures are rejected, not crashed on');

  console.log('[Provider selection]');
  const saved = { ...process.env };
  const setEnv = (vars) => {
    for (const k of ['NODE_ENV', 'PAYMENTS_PROVIDER', 'RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_API_BASE']) delete process.env[k];
    Object.assign(process.env, vars);
  };
  setEnv({ NODE_ENV: 'development' });
  check(getPaymentProvider().name === 'simulated', 'no keys in development -> simulated');
  setEnv({ NODE_ENV: 'production' });
  check(getPaymentProvider() === null, 'no keys in production -> no provider (no free "payments")');
  setEnv({ NODE_ENV: 'production', PAYMENTS_PROVIDER: 'simulated' });
  check(getPaymentProvider() === null, 'forcing simulated in production is refused too');
  setEnv({ NODE_ENV: 'development', RAZORPAY_KEY_ID: KEY_ID, RAZORPAY_KEY_SECRET: KEY_SECRET });
  check(getPaymentProvider().name === 'razorpay' && getPaymentProvider().publicKey === KEY_ID, 'keys set -> razorpay, key id is the public key');
  setEnv({ NODE_ENV: 'development', PAYMENTS_PROVIDER: 'razorpay' });
  check(getPaymentProvider() === null, 'razorpay forced without keys -> no provider');
  for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
  Object.assign(process.env, saved);
}

// ---------------------------------------------------------------------------
function startServer(port, env) {
  const proc = spawn('node', [path.join(__dirname, 'server.js')], {
    env: { ...process.env, PORT: String(port), GEMINI_API_KEY: '', DEMO_MODE: 'false', ...env }
  });
  proc.stderrText = '';
  proc.stderr.on('data', d => { proc.stderrText += d; });
  return proc;
}
async function waitFor(base, proc) {
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(base + '/api/state')).ok) return; } catch (e) {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('Server did not start.\n' + proc.stderrText);
}
async function call(base, route, body, token, headers = {}) {
  const h = { 'Content-Type': 'application/json', ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  const res = await fetch(base + route, { method: 'POST', headers: h, body: typeof body === 'string' ? body : JSON.stringify(body || {}) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) {}
  return { status: res.status, json, text };
}
const post = (route, body, token, headers) => call(BASE_URL, route, body, token, headers);

let server;
async function serverTests() {
  await new Promise(r => fakeRazorpay.listen(FAKE_RZP_PORT, '127.0.0.1', r));
  server = startServer(TEST_PORT, {
    DB_FILE: testDb.file, NODE_ENV: 'test',
    RAZORPAY_KEY_ID: KEY_ID, RAZORPAY_KEY_SECRET: KEY_SECRET, RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
    RAZORPAY_API_BASE: `http://127.0.0.1:${FAKE_RZP_PORT}`, PAYMENTS_PROVIDER: ''
  });
  await waitFor(BASE_URL, server);
  const stamp = Date.now().toString().slice(-6);

  const A = (await post('/api/auth/register-client', { name: 'Payer A', email: `pa${stamp}@test.local`, password: 'Payer-A-Pass-1' })).json;
  const B = (await post('/api/auth/register-client', { name: 'Payer B', email: `pb${stamp}@test.local`, password: 'Payer-B-Pass-1' })).json;
  const L1 = (await post('/api/auth/login', { email: 'ananya.law@counselcircle.org', password: 'password123' })).json;
  const lawyer1 = testDb.read().lawyers.find(l => l.userId === L1.user.id);
  const pkg = lawyer1.packages[0];
  const newCase = async (title) => (await post('/api/cases', { title }, A.token)).json.data.id;
  const book = (caseId) => post(`/api/cases/${caseId}/book`, { lawyerId: lawyer1.id, packageId: pkg.id, amount: 1 }, A.token);
  const escrowMessages = (caseId) => testDb.read().case_messages.filter(m => m.caseId === caseId && /received and held securely/.test(m.message)).length;

  console.log('[Booking creates a Razorpay order]');
  const c1 = await newCase('Payment case 1');
  let r = await book(c1);
  check(r.status === 200 && r.json.payment.provider === 'razorpay', 'book -> 200 with a razorpay payment order');
  const order = fake.orders[fake.orders.length - 1];
  check(order.amount === pkg.price * 100 && order.currency === 'INR', `order amount is the server price in paise (${order.amount}), not the "amount: 1" sent`);
  check(order.receipt.length <= 40, 'receipt fits Razorpay\'s 40-character limit');
  check(r.json.payment.keyId === KEY_ID && !r.text.includes(KEY_SECRET), 'browser gets the public key id, never the secret');
  check(r.json.data.status === 'awaiting_payment', 'case waits for payment');
  const order1 = r.json.payment.orderId;
  check((await post(`/api/cases/${c1}/accept`, null, L1.token)).status === 409, 'lawyer cannot accept before payment');

  console.log('[Verify: signature from Checkout]');
  r = await post('/api/payments/verify', { razorpay_order_id: order1, razorpay_payment_id: 'pay_FORGED', razorpay_signature: hmac('wrong-secret', `${order1}|pay_FORGED`) }, A.token);
  check(r.status === 400, 'a forged signature -> 400');
  check(testDb.read().cases.find(c => c.id === c1).status === 'awaiting_payment', '...and the case stays unpaid');
  const pay1 = 'pay_REAL000001';
  const sig1 = hmac(KEY_SECRET, `${order1}|${pay1}`);
  r = await post('/api/payments/verify', { razorpay_order_id: order1, razorpay_payment_id: pay1, razorpay_signature: sig1 }, B.token);
  check(r.status === 403, "another client cannot confirm A's payment");
  r = await post('/api/payments/verify', { razorpay_order_id: order1, razorpay_payment_id: pay1, razorpay_signature: sig1 }, A.token);
  check(r.status === 200 && r.json.data.funded && r.json.data.caseStatus === 'booked', 'valid signature -> escrow funded, case booked');
  const ms1 = testDb.read().milestones.filter(m => m.caseId === c1);
  check(ms1.length === 1 && ms1[0].status === 'funded_in_escrow', 'the milestone is funded');
  r = await post('/api/payments/verify', { razorpay_order_id: order1, razorpay_payment_id: pay1, razorpay_signature: sig1 }, A.token);
  check(r.status === 200 && escrowMessages(c1) === 1, 'confirming the same payment again is harmless (idempotent: one escrow message)');
  const pay1b = 'pay_OTHER00001';
  r = await post('/api/payments/verify', { razorpay_order_id: order1, razorpay_payment_id: pay1b, razorpay_signature: hmac(KEY_SECRET, `${order1}|${pay1b}`) }, A.token);
  check(r.status === 409, 'a second, different payment for a paid order -> 409');
  check((await post(`/api/cases/${c1}/accept`, null, L1.token)).status === 200, 'after payment the lawyer can accept');

  console.log('[Webhook]');
  const c2 = await newCase('Payment case 2');
  const order2 = (await book(c2)).json.payment.orderId;
  const event = (name, orderId, payId, amount) => JSON.stringify({
    entity: 'event', event: name,
    payload: { payment: { entity: { id: payId, order_id: orderId, amount, currency: 'INR', status: name === 'payment.failed' ? 'failed' : 'captured', error_description: name === 'payment.failed' ? 'Card declined by bank' : null } } }
  });
  const hook = (raw, sig, eventId) => post('/api/payments/webhook', raw, null, { 'X-Razorpay-Signature': sig, 'X-Razorpay-Event-Id': eventId });
  const raw2 = event('payment.captured', order2, 'pay_HOOK000002', pkg.price * 100);
  r = await hook(raw2, hmac('not-the-secret', raw2), 'evt_bad');
  check(r.status === 400, 'webhook with a bad signature -> 400');
  r = await hook(raw2, hmac(WEBHOOK_SECRET, raw2) , 'evt_0002');
  check(r.status === 200 && testDb.read().cases.find(c => c.id === c2).status === 'booked', 'signed payment.captured webhook funds the case (browser never reported back)');
  r = await hook(raw2, hmac(WEBHOOK_SECRET, raw2), 'evt_0002');
  check(r.status === 200 && r.json.duplicate === true && escrowMessages(c2) === 1, 'a retried delivery of the same event is skipped');
  const tampered = raw2.replace('"amount":', '"amount": ');
  r = await hook(tampered, hmac(WEBHOOK_SECRET, raw2), 'evt_tamper');
  check(r.status === 400, 'changing the body (even whitespace) breaks the signature: it covers the RAW bytes');

  const c3 = await newCase('Payment case 3');
  const order3 = (await book(c3)).json.payment.orderId;
  const raw3 = event('payment.captured', order3, 'pay_HOOK000003', 100);
  await hook(raw3, hmac(WEBHOOK_SECRET, raw3), 'evt_0003');
  const p3 = testDb.read().payments.find(p => p.providerOrderId === order3);
  check(testDb.read().cases.find(c => c.id === c3).status === 'awaiting_payment' && p3.needsRefund, 'captured amount different from the order -> not funded, flagged');

  console.log('[Failed payment, re-booking, stale order]');
  const c4 = await newCase('Payment case 4');
  const order4a = (await book(c4)).json.payment.orderId;
  const raw4 = event('payment.failed', order4a, 'pay_FAIL000004', pkg.price * 100);
  await hook(raw4, hmac(WEBHOOK_SECRET, raw4), 'evt_0004');
  const p4a = testDb.read().payments.find(p => p.providerOrderId === order4a);
  check(p4a.status === 'failed' && /declined/.test(p4a.failureReason), 'payment.failed webhook records the failure and reason');
  r = await book(c4);
  check(r.status === 200 && r.json.payment.orderId !== order4a, 'an unpaid case can be booked again: a fresh order');
  const order4b = r.json.payment.orderId;
  const order4c = (await book(c4)).json.payment.orderId; // client clicks again
  check(testDb.read().payments.find(p => p.providerOrderId === order4b).status === 'superseded', 'the previous open order is marked superseded');
  check(testDb.read().milestones.filter(m => m.caseId === c4).length === 1, 'still exactly one milestone for the case');
  const payOld = 'pay_STALE00004';
  r = await post('/api/payments/verify', { razorpay_order_id: order4b, razorpay_payment_id: payOld, razorpay_signature: hmac(KEY_SECRET, `${order4b}|${payOld}`) }, A.token);
  check(r.status === 200 && !r.json.data.funded && r.json.data.needsRefund, 'paying a superseded order (old tab) is flagged for refund, not double-funded');
  const payNew = 'pay_CURRENT004';
  r = await post('/api/payments/verify', { razorpay_order_id: order4c, razorpay_payment_id: payNew, razorpay_signature: hmac(KEY_SECRET, `${order4c}|${payNew}`) }, A.token);
  check(r.status === 200 && r.json.data.funded, 'paying the current order funds the case');

  console.log('[Provider outage]');
  fake.mode = 'down';
  const c5 = await newCase('Payment case 5');
  r = await book(c5);
  check(r.status === 502 && testDb.read().cases.find(c => c.id === c5).status === 'intake', 'Razorpay down -> 502, case untouched');
  fake.mode = 'ok';

  check(!/handler error/.test(server.stderrText), 'no handler crashed');
}

let prod;
async function productionGuard() {
  console.log('[Production without keys]');
  prod = startServer(PROD_PORT, {
    DB_FILE: prodDb.file, NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(40),
    RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: '', PAYMENTS_PROVIDER: ''
  });
  const base = `http://127.0.0.1:${PROD_PORT}`;
  await waitFor(base, prod);
  const stamp = Date.now().toString().slice(-6);
  const A = (await call(base, '/api/auth/register-client', { name: 'Prod A', email: `prod${stamp}@test.local`, password: 'Prod-A-Pass-12' })).json;
  const caseId = (await call(base, '/api/cases', { title: 'Prod case' }, A.token)).json.data.id;
  const lawyerId = prodDb.read().lawyers.find(l => l.verificationStatus === 'verified').id;
  const r = await call(base, `/api/cases/${caseId}/book`, { lawyerId }, A.token);
  check(r.status === 503, 'booking -> 503 "payments not configured" instead of a free simulated payment');
}

(async () => {
  let ok = false;
  try {
    unitTests();
    await serverTests();
    await productionGuard();
    ok = true;
  } catch (e) {
    console.error('\n❌', e.message);
    if (server && server.stderrText) console.error('--- server stderr ---\n' + server.stderrText);
    if (prod && prod.stderrText) console.error('--- prod server stderr ---\n' + prod.stderrText);
  } finally {
    if (server) server.kill();
    if (prod) prod.kill();
    fakeRazorpay.close();
    testDb.cleanup();
    prodDb.cleanup();
  }
  if (ok) console.log(`\n✅ PAYMENT TESTS PASSED (${passed} checks)`);
  process.exit(ok ? 0 : 1);
})();
