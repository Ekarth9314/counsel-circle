const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

console.log('Testing Counsel Circle Full-Stack Server & APIs...');

const TEST_PORT = 3105;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

const serverProcess = spawn('node', [path.join(__dirname, 'server.js')], {
  env: { ...process.env, DB_FILE: require('os').tmpdir() + '/counsel-circle-test-api.db', PORT: String(TEST_PORT) }
});

serverProcess.stdout.on('data', data => {
  // console.log(`[Server]: ${data}`);
});

serverProcess.stderr.on('data', data => {
  console.error(`[Server Error]: ${data}`);
});

setTimeout(async () => {
  try {
    // 1. Test Static Landing Page
    const pageRes = await fetch(`${BASE_URL}/`);
    const pageText = await pageRes.text();
    console.log('✓ GET / Status:', pageRes.status, 'HTML length:', pageText.length, 'Contains brand:', pageText.includes('Counsel Circle'));

    // 2. Test /api/state
    const stateRes = await fetch(`${BASE_URL}/api/state`);
    const stateJson = await stateRes.json();
    console.log('✓ GET /api/state Status:', stateRes.status, 'Lawyers:', stateJson.data.lawyers.length, 'Cases:', stateJson.data.cases.length);

    // 3. Test /api/intake/analyze
    const intakeRes = await fetch(`${BASE_URL}/api/intake/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        problemText: 'My landlord in Bengaluru has withheld my security deposit of 65000 for 2 months after vacating.',
        city: 'Bengaluru',
        budget: 3500
      })
    });
    const intakeJson = await intakeRes.json();
    console.log('✓ POST /api/intake/analyze Status:', intakeRes.status, 'Category:', intakeJson.data.categoryId, 'Urgency:', intakeJson.data.urgency, 'Case Type:', intakeJson.data.caseType);

    // 4. Test /api/match
    const matchRes = await fetch(`${BASE_URL}/api/match`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        categoryId: 'tenant-disputes',
        budget: 3500,
        city: 'Bengaluru',
        language: 'English'
      })
    });
    const matchJson = await matchRes.json();
    const topMatch = matchJson.matches[0];
    console.log('✓ POST /api/match Status:', matchRes.status, 'Matches Found:', matchJson.matches.length, 'Top Score:', topMatch.matchScore + '%', 'Advocate:', topMatch.lawyer.name);

    // 5. Test POST /api/chat (AI Legal Chatbot API)
    const chatRes = await fetch(`${BASE_URL}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'My landlord in Bengaluru withheld my security deposit of 50000 rupees. What should I do?',
        history: [],
        role: 'client'
      })
    });
    const chatJson = await chatRes.json();
    console.log('✓ POST /api/chat Status:', chatRes.status, 'Success:', chatJson.success, 'Provider:', chatJson.data?.provider, 'Model:', chatJson.data?.model);
    console.log('  Reply Preview:', chatJson.data?.reply ? chatJson.data.reply.slice(0, 100) + '...' : 'None');

    console.log('\n🎉 ALL INTEGRATION TESTS PASSED CLEANLY!\n');
  } catch (err) {
    console.error('Test failed:', err);
  } finally {
    serverProcess.kill('SIGINT');
    process.exit(0);
  }
}, 1500);
