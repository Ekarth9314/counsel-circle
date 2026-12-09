// Tests for the router, the request pipeline (404 / 405 for the API) and
// static file serving after server.js was split into src/ modules.
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const { Router } = require('./src/router');

const TEST_PORT = 3121;
const HOST = '127.0.0.1';
const testDb = require('./test-db-helper').makeTestDb('routing'); // own throwaway database

let passed = 0;
function check(condition, message) {
  if (!condition) throw new Error('FAILED: ' + message);
  passed++;
  console.log('✓', message);
}

function unitTests() {
  console.log('[Router]');
  const r = new Router();
  const h1 = () => 'cases', h2 = () => 'deliver', h3 = () => 'state';
  r.post('/api/cases', h1);
  r.post('/api/cases/:id/milestones/:msId/deliver', h2);
  r.get('/api/state', h3);

  check(r.match('POST', '/api/cases').handler === h1, 'exact path matches');
  const m = r.match('POST', '/api/cases/case-123/milestones/ms-9/deliver');
  check(m.handler === h2 && m.params.id === 'case-123' && m.params.msId === 'ms-9', 'named params are extracted');
  check(r.match('POST', '/api/cases/a%20b/milestones/x/deliver').params.id === 'a b', 'params are URL-decoded');
  check(r.match('POST', '/api/cases/a/b/milestones/x/deliver') === null, 'a param never spans a "/"');
  check(r.match('POST', '/api/cases/extra') === null, 'no partial matches');
  check(r.match('POST', '/api/casesX') === null, 'the whole path must match (anchored)');
  check(r.match('POST', '/api/cases/%E0%A4/milestones/x/deliver') === null, 'broken %-encoding is a miss, not a crash');
  const wrongMethod = r.match('DELETE', '/api/state');
  check(wrongMethod && wrongMethod.allowed.join() === 'GET', 'known path + wrong method reports the allowed methods');
  check(r.match('GET', '/api/nothing') === null, 'unknown path -> null');
  const dot = new Router().get('/api/a.b', h1);
  check(dot.match('GET', '/api/a.b') && !dot.match('GET', '/api/aXb'), 'regex characters in a pattern are literal');

  console.log('[Static path check]');
  process.env.DB_FILE = ':memory:';
  const { isInsidePublic } = require('./src/static');
  const { PUBLIC_DIR } = require('./src/config');
  check(isInsidePublic(path.join(PUBLIC_DIR, 'js', 'app.js')), 'a file inside public/ is allowed');
  check(!isInsidePublic(PUBLIC_DIR + '-backup' + path.sep + 'secret.txt'), 'a sibling folder whose name starts with "public" is refused');
  check(!isInsidePublic(path.join(PUBLIC_DIR, '..', 'server.js')), 'going up out of public/ is refused');
}

const serverProcess = spawn('node', [path.join(__dirname, 'server.js')], {
  env: { ...process.env, DB_FILE: testDb.file, PORT: String(TEST_PORT), GEMINI_API_KEY: '', DEMO_MODE: 'false', NODE_ENV: 'test' }
});
let stderr = '';
serverProcess.stderr.on('data', d => { stderr += d; });

// raw http.request so the path is sent exactly as written (fetch would normalise it)
function request(method, rawPath) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: HOST, port: TEST_PORT, method, path: rawPath }, res => {
      let body = '';
      res.on('data', c => { body += c; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(body); } catch (_) {}
        resolve({ status: res.statusCode, headers: res.headers, body, json });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try { if ((await request('GET', '/api/state')).status === 200) return; } catch (e) {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('Server did not start.\n' + stderr);
}

async function serverTests() {
  await waitForServer();

  console.log('[API routing]');
  const notFound = await request('GET', '/api/does-not-exist');
  check(notFound.status === 404 && notFound.json && notFound.json.success === false, 'unknown /api path -> 404 JSON (used to be index.html with 200)');
  const wrong = await request('GET', '/api/cases');
  check(wrong.status === 405 && wrong.headers.allow === 'POST', 'wrong method -> 405 with an Allow header');
  const state = await request('GET', '/api/state?includeCase=case-x');
  check(state.status === 200 && state.json.success === true, 'GET /api/state with a query string still works');
  const bad = await request('POST', '/api/cases/nope/accept');
  check(bad.status === 401, 'route params reach the handler (auth runs: 401 without a token)');

  console.log('[Static files]');
  const home = await request('GET', '/');
  check(home.status === 200 && /<html/i.test(home.body) && /text\/html/.test(home.headers['content-type']), 'home page served as HTML');
  const js = await request('GET', '/js/escape.js');
  check(js.status === 200 && /javascript/.test(js.headers['content-type']) && /window\.esc/.test(js.body), 'a JS file is served with the JS content type');
  const spa = await request('GET', '/some/client/route');
  check(spa.status === 200 && /<html/i.test(spa.body), 'unknown page paths fall back to index.html (single-page app)');
  const traversal = await request('GET', '/../server.js');
  check(!/require\(/.test(traversal.body), '"/../server.js" does not leak the server source');
  const encoded = await request('GET', '/..%2fserver.js');
  check(!/require\(/.test(encoded.body), 'encoded "..%2f" does not leak it either');
  const doubleSlash = await request('GET', '//evil.example/x');
  check(doubleSlash.status === 200 && /<html/i.test(doubleSlash.body), '"//host/x" stays a path on this server');

  check(!/handler error/.test(stderr), 'no handler crashed');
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
  if (ok) console.log(`\n✅ ROUTING TESTS PASSED (${passed} checks)`);
  process.exit(ok ? 0 : 1);
})();
