// Production readiness: startup account checks, health check, client IP
// behind proxies. Uses its own throwaway database.
const os = require('os');
const path = require('path');
const fs = require('fs');

const DB = path.join(os.tmpdir(), `counsel-circle-test-bootstrap-${process.pid}.db`);
process.env.DB_FILE = DB;              // before anything opens the store
process.env.NODE_ENV = 'test';

const { secureAccountsOnStartup } = require('./src/bootstrap');
const { readStore } = require('./src/store');
const { verifyPassword } = require('./lib/passwords');
const protections = require('./lib/protections');

let passed = 0;
function check(condition, message) {
  if (!condition) throw new Error('FAILED: ' + message);
  passed++;
  console.log('✓', message);
}
const quiet = { log() {}, warn() {}, error() {} };
const admin = () => readStore().users.find(u => u.role === 'admin');
const lawyers = () => readStore().users.filter(u => u.role === 'lawyer');

(async () => {
  try {
    console.log('[Client IP behind proxies]');
    const req = (xff, extra = {}) => ({ headers: { 'x-forwarded-for': xff, ...extra }, socket: { remoteAddress: '10.0.0.1' } });
    check(protections.clientIp(req('6.6.6.6, 1.1.1.1'), 1) === '1.1.1.1', '1 hop: the entry our proxy appended');
    check(protections.clientIp(req('6.6.6.6, 1.1.1.1, 172.16.0.2'), 2) === '1.1.1.1', '2 hops (CDN + load balancer): skip the inner proxy, ignore the spoofed first entry');
    check(protections.clientIp(req('1.1.1.1'), 3) === '1.1.1.1', 'fewer entries than hops: the first one');
    check(protections.clientIp(req('6.6.6.6', { 'cf-connecting-ip': '2.2.2.2' }), 1, 'CF-Connecting-IP') === '2.2.2.2', 'a configured edge header wins');
    check(protections.clientIp(req('6.6.6.6'), 0) === '10.0.0.1', 'no proxy trusted: the socket address');

    console.log('[Startup account checks]');
    check((await verifyPassword(lawyers()[0].password, 'password123')).ok, 'seed advocates start with the demo password');
    await secureAccountsOnStartup({ env: { NODE_ENV: 'development' }, log: quiet });
    check((await verifyPassword(lawyers()[0].password, 'password123')).ok, 'outside production the demo logins keep working');

    await secureAccountsOnStartup({ env: { NODE_ENV: 'production', ADMIN_PASSWORD: 'short' }, log: quiet });
    check(!(await verifyPassword(admin().password, 'short')).ok, 'a too-short ADMIN_PASSWORD is ignored');
    check(lawyers().every(u => u.password === null), 'production: every account with the public demo password has sign-in turned off');

    const NEW = 'A-Strong-Admin-Pass-2026';
    const r = await secureAccountsOnStartup({ env: { NODE_ENV: 'production', ADMIN_PASSWORD: NEW }, log: quiet });
    check(r.changed && (await verifyPassword(admin().password, NEW)).ok, 'ADMIN_PASSWORD becomes the admin password');
    check(admin().password.startsWith('scrypt$'), '...stored as a hash, not as text');
    const again = await secureAccountsOnStartup({ env: { NODE_ENV: 'production', ADMIN_PASSWORD: NEW }, log: quiet });
    check(!again.changed, 'a restart with the same value changes nothing');

    console.log('[Advocate photos]');
    const { buildVisibleState } = require('./src/permissions');
    const shown = buildVisibleState(readStore(), null).lawyers;
    check(shown.length > 0 && shown.every(l => /^https:\/\//.test(l.avatar || '')), 'marketplace advocates carry the photo from their user record');

    console.log('[Health check]');
    const { requestListener } = require('./src/app');
    const http = require('http');
    const server = http.createServer(requestListener);
    await new Promise(res => server.listen(0, '127.0.0.1', res));
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/health`);
    check(res.status === 200 && (await res.json()).ok === true, 'GET /api/health -> 200 { ok: true }');
    const info = await fetch(`http://127.0.0.1:${server.address().port}/api/admin/request-info`);
    check(info.status === 401, 'the admin IP diagnostic needs an admin sign-in');
    server.close();

    console.log(`\n✅ PRODUCTION READINESS TESTS PASSED (${passed} checks)`);
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  } finally {
    try { require('./src/store').database.close(); } catch (_) {}
    for (const f of [DB, `${DB}-wal`, `${DB}-shm`]) try { fs.rmSync(f, { force: true }); } catch (_) {}
  }
})();
