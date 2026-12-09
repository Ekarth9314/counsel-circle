// Tests for the basic HTTP protections: body size limit, rate limits, login
// lockout, CORS allowlist, security headers and the frontend escape helpers.
// Limits are set very low through env vars so they are quick to hit.
const fs = require('fs');
const path = require('path');
const http = require('http');
const vm = require('vm');
const { spawn } = require('child_process');
const protections = require('./lib/protections');

const TEST_PORT = 3117;
const HOST = '127.0.0.1';
const BASE_URL = `http://${HOST}:${TEST_PORT}`;
const testDb = require('./test-db-helper').makeTestDb('protections'); // own throwaway database
const ALLOWED_ORIGIN = 'https://app.example.com';

let passed = 0;
function check(condition, message) {
  if (!condition) throw new Error('FAILED: ' + message);
  passed++;
  console.log('✓', message);
}

// ---------------------------------------------------------------------------
// Unit tests (no server)
// ---------------------------------------------------------------------------
function unitTests() {
  console.log('[Rate limiter]');
  let t = 1000;
  const lim = protections.createRateLimiter({ windowMs: 10000, max: 3, now: () => t });
  check([1, 2, 3].every(() => lim.hit('ip1').allowed), '3 hits within the limit are allowed');
  const fourth = lim.hit('ip1');
  check(!fourth.allowed && fourth.retryAfterSec === 10, '4th hit is refused with Retry-After 10s');
  check(lim.hit('ip2').allowed, 'another key has its own counter');
  t += 10000;
  check(lim.hit('ip1').allowed, 'counter starts again once the window has passed');
  lim.sweep();
  check(lim.size() === 1, 'sweep drops the finished window (ip2) and keeps the live one (ip1)');
  t += 20000;
  lim.sweep();
  check(lim.size() === 0, 'sweep drops finished windows (no memory leak)');
  lim.hit('k'); lim.hit('k'); lim.hit('k');
  check(!lim.peek('k').allowed, 'peek reports a key that used up its allowance');
  lim.reset('k');
  check(lim.peek('k').allowed, 'reset clears a key');

  console.log('[Client IP]');
  const req = { headers: { 'x-forwarded-for': '6.6.6.6, 10.0.0.5' }, socket: { remoteAddress: '10.0.0.9' } };
  check(protections.clientIp(req, false) === '10.0.0.9', 'X-Forwarded-For ignored unless TRUST_PROXY');
  check(protections.clientIp(req, true) === '10.0.0.5', 'with TRUST_PROXY the proxy-appended (last) entry is used, not the spoofable first');

  console.log('[CORS origin check]');
  const allow = protections.parseOrigins('https://a.com/, https://b.com');
  check(allow.length === 2 && allow[0] === 'https://a.com', 'CORS_ORIGINS parsed, trailing slash removed');
  check(protections.isOriginAllowed('https://a.com', 'x:1', allow), 'listed origin allowed');
  check(protections.isOriginAllowed('http://x:1', 'x:1', allow), 'same origin allowed');
  check(!protections.isOriginAllowed('https://evil.com', 'x:1', allow), 'unlisted origin refused');
  check(!protections.isOriginAllowed('null', 'x:1', allow), '"null" origin refused');
  check(!protections.isOriginAllowed('https://a.com.evil.com', 'x:1', allow), 'look-alike origin refused (exact match, not prefix)');

  console.log('[Frontend escaping]');
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'public', 'js', 'escape.js'), 'utf8'), sandbox);
  const { esc, jsArg } = sandbox.window;
  check(esc('<img src=x onerror=alert(1)>') === '&lt;img src=x onerror=alert(1)&gt;', 'esc neutralises tags');
  check(esc('" onmouseover="x') === '&quot; onmouseover=&quot;x', 'esc stops breaking out of an attribute');
  check(esc(null) === '' && esc(undefined) === '' && esc(0) === '0', 'esc handles null/undefined/numbers');
  // jsArg: simulate the browser. 1) HTML parser decodes entities in the
  // attribute, 2) JS engine evaluates the result. The value must come back
  // unchanged and nothing else must run.
  const decode = s => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#96;/g, '`').replace(/&amp;/g, '&');
  const nasty = `x'); window.pwned = 1; ('"</script>`;
  const attr = jsArg(nasty);
  check(!/["'<>]/.test(attr), 'jsArg output has no raw quotes or angle brackets inside the attribute');
  const jsCtx = { window: {} };
  vm.createContext(jsCtx);
  const roundTrip = vm.runInContext(`(function(a){ return a; })(${decode(attr)})`, jsCtx);
  check(roundTrip === nasty && !jsCtx.window.pwned, 'jsArg value survives HTML+JS parsing intact and runs no code');
}

// ---------------------------------------------------------------------------
// Server tests
// ---------------------------------------------------------------------------
const serverProcess = spawn('node', [path.join(__dirname, 'server.js')], {
  env: {
    ...process.env, DB_FILE: testDb.file, PORT: String(TEST_PORT), GEMINI_API_KEY: '', DEMO_MODE: 'false', NODE_ENV: 'test',
    MAX_BODY_BYTES: '2048', CORS_ORIGINS: ALLOWED_ORIGIN,
    RATE_LIMIT_OTP: '3', RATE_LIMIT_AI: '4', RATE_LIMIT_AUTH: '1000', RATE_LIMIT_API: '1000',
    LOGIN_MAX_FAILURES: '3', TRUST_PROXY: 'false'
  }
});
let stderr = '';
serverProcess.stderr.on('data', d => { stderr += d; });

// raw http so we fully control headers (Origin, Content-Length, chunking)
function request({ method = 'GET', route, headers = {}, body, chunked = false }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: HOST, port: TEST_PORT, method, path: route, headers }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch (_) {}
        resolve({ status: res.statusCode, headers: res.headers, json, text });
      });
    });
    req.on('error', reject);
    if (body !== undefined) {
      if (chunked) {
        // no Content-Length: send in pieces so only the byte count can catch it
        const buf = Buffer.from(body);
        for (let i = 0; i < buf.length; i += 500) req.write(buf.subarray(i, i + 500));
      } else {
        req.write(body);
      }
    }
    req.end();
  });
}
const postJson = (route, obj, headers = {}) => {
  const body = JSON.stringify(obj);
  return request({ method: 'POST', route, body, headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), ...headers } });
};

async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try { if ((await request({ route: '/api/state' })).status === 200) return; } catch (e) {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('Server did not start.\n' + stderr);
}

async function serverTests() {
  await waitForServer();

  console.log('[Security headers]');
  const page = await request({ route: '/' });
  check(page.status === 200, 'home page still served');
  check(page.headers['x-content-type-options'] === 'nosniff', 'X-Content-Type-Options: nosniff');
  check(page.headers['x-frame-options'] === 'DENY', 'X-Frame-Options: DENY');
  check(/frame-ancestors 'none'/.test(page.headers['content-security-policy']) && /object-src 'none'/.test(page.headers['content-security-policy']), 'enforced CSP blocks framing and plugins');
  check(/script-src/.test(page.headers['content-security-policy-report-only']), 'full CSP is sent as report-only');
  check(!/script-src/.test(page.headers['content-security-policy']), 'enforced CSP does not (yet) restrict scripts, so the page keeps working');
  check(page.headers['referrer-policy'] === 'strict-origin-when-cross-origin', 'Referrer-Policy set');
  check(page.headers['cross-origin-opener-policy'] === 'same-origin-allow-popups', 'COOP allows the Firebase sign-in popup');
  check(!page.headers['strict-transport-security'], 'no HSTS outside production');
  const api = await request({ route: '/api/state' });
  check(api.headers['x-content-type-options'] === 'nosniff', 'API responses get the headers too');

  console.log('[CORS]');
  check(!api.headers['access-control-allow-origin'], 'no CORS header without an Origin (no more "*")');
  const okPre = await request({ method: 'OPTIONS', route: '/api/cases', headers: { Origin: ALLOWED_ORIGIN, 'Access-Control-Request-Method': 'POST' } });
  check(okPre.status === 204 && okPre.headers['access-control-allow-origin'] === ALLOWED_ORIGIN, 'preflight from an allowed origin: 204 and the origin echoed back');
  check(/Origin/.test(okPre.headers['vary'] || ''), 'Vary: Origin so caches keep answers apart');
  const badPre = await request({ method: 'OPTIONS', route: '/api/cases', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' } });
  check(badPre.status === 403 && !badPre.headers['access-control-allow-origin'], 'preflight from an unknown origin: 403, no allow header');
  const evilPost = await postJson('/api/cases', { title: 'csrf' }, { Origin: 'https://evil.example' });
  check(evilPost.status === 403, 'a cross-site POST (no preflight needed) is refused before the handler runs');
  const samePost = await request({ route: '/api/state', headers: { Origin: BASE_URL } });
  check(samePost.status === 200, 'requests from our own origin work');

  console.log('[Body size limit]');
  const big = JSON.stringify({ email: 'x@y.z', padding: 'A'.repeat(5000) });
  const r413 = await request({ method: 'POST', route: '/api/auth/check-email', body: big, headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(big) } });
  check(r413.status === 413, 'body over the limit with Content-Length -> 413');
  const r413b = await request({ method: 'POST', route: '/api/auth/check-email', body: big, chunked: true, headers: { 'Content-Type': 'application/json' } });
  check(r413b.status === 413, 'chunked body with no Content-Length is still cut off -> 413');
  const small = await postJson('/api/auth/check-email', { email: 'nobody@nowhere.test' });
  check(small.status === 200, 'normal-sized bodies still work, server still up');
  // a multi-byte character split across two chunks must not be corrupted
  const uni = Buffer.from(JSON.stringify({ message: 'ठीक है' }));
  const split = await new Promise((resolve, reject) => {
    const req = http.request({ host: HOST, port: TEST_PORT, method: 'POST', path: '/api/chat', headers: { 'Content-Type': 'application/json' } }, res => {
      let t = ''; res.on('data', c => t += c); res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    const cut = uni.indexOf(Buffer.from('ठ')) + 1; // middle of a 3-byte character
    req.write(uni.subarray(0, cut));
    setTimeout(() => { req.end(uni.subarray(cut)); }, 30);
  });
  check(split === 200, 'UTF-8 character split across chunks parses fine');

  console.log('[Rate limits]');
  // AI bucket: limit 4/min; the chat call above already used 1
  let ai;
  for (let i = 0; i < 3; i++) ai = await postJson('/api/chat', { message: 'hello' });
  check(ai.status === 200, 'AI chat requests within the limit work');
  ai = await postJson('/api/chat', { message: 'hello' });
  check(ai.status === 429, '5th AI call in a minute -> 429');
  check(Number(ai.headers['retry-after']) > 0, '429 carries Retry-After');
  check(ai.headers['ratelimit-remaining'] === '0', 'RateLimit-Remaining tells the client it is out');
  check((await request({ route: '/api/state' })).status === 200, 'other buckets are not affected by the AI limit');

  for (let i = 0; i < 3; i++) {
    const r = await postJson('/api/auth/otp/send', { phone: `+9190000001${i}0` });
    check(r.status === 200, `OTP send ${i + 1}/3 allowed (different numbers)`);
  }
  const otp4 = await postJson('/api/auth/otp/send', { phone: '+919000000999' });
  check(otp4.status === 429, '4th OTP send from one IP -> 429 even for a new number (stops SMS bombing / cost abuse)');

  console.log('[Login lockout]');
  for (let i = 0; i < 3; i++) {
    const r = await postJson('/api/auth/login', { email: 'ananya.law@counselcircle.org', password: 'wrong-guess-' + i });
    check(r.status === 401, `wrong password ${i + 1}/3 -> 401`);
  }
  const locked = await postJson('/api/auth/login', { email: 'ananya.law@counselcircle.org', password: 'password123' });
  check(locked.status === 429, 'after 3 failures even the right password is refused for now (guessing stops)');
  const lockedCase = await postJson('/api/auth/login', { email: '  ANANYA.law@counselcircle.org ', password: 'password123' });
  check(lockedCase.status === 429, 'lockout cannot be dodged by changing case or adding spaces');
  const other = await postJson('/api/auth/login', { email: 'rajesh.verma@advocate.in', password: 'password123' });
  check(other.status === 200, 'other accounts are not locked');

  await postJson('/api/auth/login', { email: 'rajesh.verma@advocate.in', password: 'bad-1' });
  await postJson('/api/auth/login', { email: 'rajesh.verma@advocate.in', password: 'bad-2' });
  check((await postJson('/api/auth/login', { email: 'rajesh.verma@advocate.in', password: 'password123' })).status === 200, 'a successful login resets the failure count...');
  await postJson('/api/auth/login', { email: 'rajesh.verma@advocate.in', password: 'bad-3' });
  await postJson('/api/auth/login', { email: 'rajesh.verma@advocate.in', password: 'bad-4' });
  check((await postJson('/api/auth/login', { email: 'rajesh.verma@advocate.in', password: 'password123' })).status === 200, '...so a user who mistypes now and then is never locked out');

  console.log('[Server health]');
  check(!/handler error/.test(stderr), 'no handler crashed during the tests');
}

(async () => {
  let ok = false;
  try {
    unitTests();
    await serverTests();
    ok = true;
  } catch (e) {
    console.error('\n❌', e.message);
    if (stderr) console.error('--- server stderr ---\n' + stderr);
  } finally {
    serverProcess.kill();
    testDb.cleanup();
  }
  if (ok) console.log(`\n✅ PROTECTION TESTS PASSED (${passed} checks)`);
  process.exit(ok ? 0 : 1);
})();
