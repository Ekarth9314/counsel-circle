// Regression test: the chat widget endpoint (/api/ai/chat) must answer and
// must NOT crash the server. It used to, because two functions were both
// named callGeminiAPI and the second silently replaced the first.
//
// Runs offline: GEMINI_API_KEY is forced empty so the built-in fallback answers.
const path = require('path');
const { spawn } = require('child_process');

const TEST_PORT = 3107;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

const serverProcess = spawn('node', [path.join(__dirname, 'server.js')], {
  // Empty string (not undefined) stops server.js from loading the real key from .env
  env: { ...process.env, DB_FILE: require('os').tmpdir() + '/counsel-circle-test-chat.db', PORT: String(TEST_PORT), GEMINI_API_KEY: '' }
});

let serverExited = false;
let stderr = '';
serverProcess.on('exit', () => { serverExited = true; });
serverProcess.stderr.on('data', d => { stderr += d; });

function assert(condition, message) {
  if (!condition) throw new Error('Assertion failed: ' + message);
}

async function postJson(route, body) {
  const res = await fetch(BASE_URL + route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  return { status: res.status, json: await res.json() };
}

async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try {
      const res = await fetch(BASE_URL + '/api/state');
      if (res.ok) return;
    } catch (e) { /* not up yet */ }
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('Server did not start. stderr:\n' + stderr);
}

async function run() {
  await waitForServer();
  console.log('[Chat Widget Regression Tests]:');

  // 1. Status ping used by the widget on load
  const ping = await postJson('/api/ai/chat', { message: '__status__' });
  assert(ping.status === 200 && ping.json.success, 'status ping returns success');
  console.log('✓ Status ping OK (mode:', ping.json.mode + ')');

  // 2. First message: this is the request that used to crash the server
  const first = await postJson('/api/ai/chat', { message: 'My landlord kept my deposit', history: [] });
  assert(first.status === 200, 'first message returns 200');
  assert(typeof first.json.reply === 'string' && first.json.reply.length > 0, 'first message has a reply');
  console.log('✓ First chat message answered');

  // 3. Later turn with history reaches the case-analysis branch
  const history = [
    { role: 'user', text: 'Hi' },
    { role: 'ai', text: 'Hello! Describe your problem.' },
    { role: 'user', text: 'Landlord issue' },
    { role: 'ai', text: 'How much is the deposit?' }
  ];
  const later = await postJson('/api/ai/chat', { message: 'The deposit is 50000 rupees, landlord refuses', history });
  assert(later.status === 200, 'later message returns 200');
  assert(later.json.caseAnalysis && later.json.caseAnalysis.category === 'tenant-disputes', 'tenancy case detected');
  console.log('✓ Case analysis returned:', later.json.caseAnalysis.category);

  // 4. Empty message is rejected cleanly, not a crash
  const empty = await postJson('/api/ai/chat', { message: '' });
  assert(empty.status === 400, 'empty message returns 400');
  console.log('✓ Empty message rejected with 400');

  // 5. The other chatbot route still works
  const legacy = await postJson('/api/chat', { message: 'cheque bounced', history: [] });
  assert(legacy.status === 200 && legacy.json.data.reply.includes('138'), '/api/chat still answers');
  console.log('✓ /api/chat still answers');

  // 6. Server must still be alive after all of the above
  await new Promise(r => setTimeout(r, 300));
  assert(!serverExited, 'server process is still running');
  const state = await fetch(BASE_URL + '/api/state');
  assert(state.ok, 'server still serves requests');
  console.log('✓ Server still running after chat requests');

  console.log('\n✅ CHAT REGRESSION TESTS PASSED');
}

run()
  .then(() => { serverProcess.kill(); process.exit(0); })
  .catch(err => {
    console.error('❌', err.message);
    if (stderr) console.error('Server stderr:\n' + stderr);
    serverProcess.kill();
    process.exit(1);
  });
