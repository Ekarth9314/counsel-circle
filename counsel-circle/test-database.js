// Tests for the SQLite storage layer (lib/db.js) and what it guarantees
// through the running server: migrations, round trips, row-level writes,
// transactions, constraints, races and persistence across restarts.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { openDatabase, DbConflictError } = require('./lib/db');

const SEED_FILE = path.join(__dirname, 'data', 'store.json');
const TMP = os.tmpdir();
const TEST_PORT = 3119;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

let passed = 0;
function check(condition, message) {
  if (!condition) throw new Error('FAILED: ' + message);
  passed++;
  console.log('✓', message);
}
function throws(fn, matcher) {
  try { fn(); } catch (e) { return matcher ? matcher(e) : true; }
  return false;
}
function rmDb(file) {
  for (const f of [file, `${file}-wal`, `${file}-shm`]) { try { fs.rmSync(f, { force: true }); } catch (_) {} }
}

// ---------------------------------------------------------------------------
function unitTests() {
  const file = path.join(TMP, 'counsel-circle-test-dbunit.db');
  rmDb(file);
  const seed = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8'));

  console.log('[Migrations and seeding]');
  let db = openDatabase(file, { seedFile: SEED_FILE });
  const versions = db.db.prepare('SELECT version FROM schema_migrations').all().map(r => Number(r.version));
  check(versions.join() === '1,2,3', 'migrations 1-3 applied in order and recorded in schema_migrations');
  check(db.counts().users === seed.users.length && db.counts().lawyers === seed.lawyers.length, 'empty database filled from the seed file');
  db.close();
  db = openDatabase(file, { seedFile: SEED_FILE });
  check(db.counts().users === seed.users.length, 'opening again neither re-runs migrations nor imports the seed twice');
  check(db.db.prepare('PRAGMA foreign_keys').get().foreign_keys === 1, 'foreign keys are switched on');
  check(String(db.db.prepare('PRAGMA journal_mode').get().journal_mode).toLowerCase() === 'wal', 'WAL journal mode');

  console.log('[Round trip]');
  const s = db.readStore();
  const sameAsSeed = seed.users.every(u => {
    const back = s.users.find(x => x.id === u.id);
    return Object.keys(u).every(k => JSON.stringify(u[k]) === JSON.stringify(back[k]));
  });
  check(sameAsSeed, 'every seed user field reads back unchanged');
  const lawyer = s.lawyers[0];
  check(Array.isArray(lawyer.packages) && Array.isArray(lawyer.courts), 'JSON columns come back as arrays');
  check(typeof lawyer.acceptingCases === 'boolean', 'booleans come back as booleans, not 0/1');
  s.users[0].brandNewField = { nested: [1, 2] };
  db.writeStore(s);
  check(JSON.stringify(db.readStore().users[0].brandNewField) === '{"nested":[1,2]}', 'a field the schema does not know is kept (extra column), not dropped');
  check(JSON.stringify(db.readStore().adminSettings) === JSON.stringify(seed.adminSettings), 'adminSettings survive the round trip');

  console.log('[Only changed rows are written]');
  const s2 = db.readStore();
  check(db.writeStore(s2) === 0, 'writing an unchanged store writes 0 rows');
  s2.lawyers[1].bio = 'Updated bio';
  check(db.writeStore(s2) === 1, 'changing one field writes exactly 1 row');

  console.log('[No lost updates between requests]');
  // Two requests read at the same time, each changes a DIFFERENT row, then
  // both save. With the JSON file the second save overwrote the first.
  const reqA = db.readStore();
  const reqB = db.readStore();
  reqA.users[1].city = 'Chennai';
  reqB.users[2].city = 'Kolkata';
  db.writeStore(reqA);
  db.writeStore(reqB);
  const after = db.readStore();
  check(after.users[1].city === 'Chennai' && after.users[2].city === 'Kolkata', 'both changes survive (row-level writes)');

  console.log('[Transactions]');
  const t = db.readStore();
  t.users[1].city = 'SHOULD-ROLL-BACK';
  t.users.push({ ...t.users[2], id: 'user-dup', email: t.users[2].email.toUpperCase() });
  check(throws(() => db.writeStore(t), e => e instanceof DbConflictError), 'duplicate email (any letter case) -> DbConflictError');
  check(db.readStore().users[1].city === 'Chennai', 'the whole write was rolled back: the valid change in it was not saved either');

  console.log('[Constraints the database enforces]');
  const c = db.readStore();
  c.users.push({ id: 'user-bad-role', name: 'X', email: 'badrole@test.local', role: 'superadmin' });
  check(throws(() => db.writeStore(c), e => /CHECK/.test(e.message)), 'role must be client / lawyer / admin');
  const c2 = db.readStore();
  c2.milestones.push({ id: 'ms-orphan', caseId: 'case-does-not-exist', title: 'x', status: 'open' });
  check(throws(() => db.writeStore(c2), e => /FOREIGN KEY/.test(e.message)), 'a milestone cannot point at a case that does not exist');
  const c3 = db.readStore();
  c3.lawyers.push({ ...c3.lawyers[0], id: 'lawyer-dup-bar', userId: null, barId: c3.lawyers[0].barId.toLowerCase() });
  check(throws(() => db.writeStore(c3), e => e instanceof DbConflictError), 'two lawyers cannot share a Bar ID');
  const c4 = db.readStore();
  // its own client: the seed file does not have to contain any
  c4.users.push({ id: 'user-client-dbtest', name: 'DB Test', email: 'dbtest@example.com', role: 'client', password: null, createdAt: new Date().toISOString() });
  c4.cases.push({ id: 'case-r', status: 'resolved', clientId: 'user-client-dbtest' });
  db.writeStore(c4);
  const c5 = db.readStore();
  c5.reviews.push({ id: 'rev-bad', caseId: 'case-r', lawyerId: c5.lawyers[0].id, rating: 9 });
  check(throws(() => db.writeStore(c5), e => /CHECK/.test(e.message)), 'rating must be between 1 and 5');

  console.log('[Deletes]');
  const d = db.readStore();
  d.cases = d.cases.filter(x => x.id !== 'case-r');
  db.writeStore(d);
  check(!db.readStore().cases.some(x => x.id === 'case-r'), 'a record removed from the list is deleted');

  db.close();
  rmDb(file);
}

// ---------------------------------------------------------------------------
const SERVER_DB = path.join(TMP, 'counsel-circle-test-dbserver.db');
let serverProcess = null;
let stderr = '';
function startServer() {
  serverProcess = spawn('node', [path.join(__dirname, 'server.js')], {
    env: { ...process.env, DB_FILE: SERVER_DB, PORT: String(TEST_PORT), GEMINI_API_KEY: '', DEMO_MODE: 'false', NODE_ENV: 'test' }
  });
  serverProcess.stderr.on('data', d => { stderr += d; });
}
function stopServer() {
  return new Promise(resolve => {
    if (!serverProcess || serverProcess.exitCode !== null) return resolve();
    serverProcess.once('exit', resolve);
    serverProcess.kill();
  });
}
async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE_URL + '/api/state')).ok) return; } catch (e) {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('Server did not start.\n' + stderr);
}
async function post(route, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(BASE_URL + route, { method: 'POST', headers, body: JSON.stringify(body || {}) });
  return { status: res.status, json: await res.json() };
}

async function serverTests() {
  rmDb(SERVER_DB);
  startServer();
  await waitForServer();
  const stamp = Date.now();

  console.log('[Race: same email at the same moment]');
  // Two layers stop a duplicate account: the route hashes the password BEFORE
  // it reads the store (no await between its "email exists?" check and the
  // save), and the UNIQUE rule in the database catches anything that slips
  // through a future route that does await in between (unit test above).
  const email = `race${stamp}@test.local`;
  const results = await Promise.all([1, 2, 3].map(i =>
    post('/api/auth/register-client', { name: `Racer ${i}`, email, password: 'Race-Pass-123' })));
  const statuses = results.map(r => r.status).sort();
  check(statuses.filter(s => s === 201).length === 1, 'exactly one of three simultaneous sign-ups succeeds');
  check(statuses.filter(s => s === 409).length === 2, 'the others get 409 Conflict (not 500, not a duplicate account)');

  console.log('[Unique ids]');
  const ids = await Promise.all([1, 2, 3, 4].map(i =>
    post('/api/auth/register-client', { name: `U${i}`, email: `u${i}-${stamp}@test.local`, password: 'Unique-Pass-123' })
      .then(r => r.json.user.id)));
  check(new Set(ids).size === 4 && ids.every(id => /^user-client-[0-9a-f-]{36}$/.test(id)), 'ids are UUID-based and never repeat');

  console.log('[Data survives a restart]');
  const client = results.find(r => r.status === 201).json;
  const created = await post('/api/cases', { title: 'Persistence check' }, client.token);
  check(created.status === 201, 'case created');
  await stopServer();
  startServer();
  await waitForServer();
  const login = await post('/api/auth/login', { email, password: 'Race-Pass-123' });
  check(login.status === 200, 'account still there after the server restarted');
  const state = await (await fetch(BASE_URL + '/api/state', { headers: { Authorization: `Bearer ${login.json.token}` } })).json();
  check(state.data.cases.some(c => c.id === created.json.data.id && c.title === 'Persistence check'), 'case still there after the restart');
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
    await stopServer();
    rmDb(SERVER_DB);
  }
  if (ok) console.log(`\n✅ DATABASE TESTS PASSED (${passed} checks)`);
  process.exit(ok ? 0 : 1);
})();
