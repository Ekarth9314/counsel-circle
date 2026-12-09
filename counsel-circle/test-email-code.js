// Email-code sign-in tests against a FAKE SMTP server inside this test: no
// network, no real mailbox. The fake records each email so the test can read
// the code exactly as a user would.
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');
const { buildMessage, isValidEmail, getMailer } = require('./lib/mailer');

const TEST_PORT = 3129;
const SMTP_PORT = 3130;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const SMTP_USER = 'sender@test.local';
const SMTP_PASS = 'fake-app-password';
const testDb = require('./test-db-helper').makeTestDb('email-code');

let passed = 0;
function check(condition, message) {
  if (!condition) throw new Error('FAILED: ' + message);
  passed++;
  console.log('✓', message);
}

// ---------------------------------------------------------------------------
// Fake SMTP server (speaks just enough SMTP for one message per connection)
// ---------------------------------------------------------------------------
const smtp = { mails: [], mode: 'ok', auths: [] };
const fakeSmtp = net.createServer(sock => {
  sock.setEncoding('utf8');
  let buf = '';
  let state = 'cmd';
  let mail = null;
  let authStep = 0;
  const say = line => sock.write(line + '\r\n');
  say('220 fake.smtp ready');
  sock.on('data', chunk => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\r\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 2);
      if (state === 'data') {
        if (line === '.') { state = 'cmd'; smtp.mails.push(mail); say('250 queued'); continue; }
        mail.data += line + '\r\n';
        continue;
      }
      if (authStep === 1) { smtp.auths.push({ user: Buffer.from(line, 'base64').toString() }); authStep = 2; say('334 UGFzc3dvcmQ6'); continue; }
      if (authStep === 2) {
        smtp.auths[smtp.auths.length - 1].pass = Buffer.from(line, 'base64').toString();
        authStep = 0;
        if (smtp.mode === 'bad-login') say('535 5.7.8 Username and Password not accepted');
        else say('235 accepted');
        continue;
      }
      const cmd = line.toUpperCase();
      if (cmd.startsWith('EHLO')) { sock.write('250-fake.smtp\r\n250-AUTH LOGIN\r\n250 SMTPUTF8\r\n'); }
      else if (cmd === 'AUTH LOGIN') { authStep = 1; say('334 VXNlcm5hbWU6'); }
      else if (cmd.startsWith('MAIL FROM:')) { mail = { from: line.slice(10), to: [], data: '' }; say('250 ok'); }
      else if (cmd.startsWith('RCPT TO:')) { mail.to.push(line.slice(8)); say('250 ok'); }
      else if (cmd === 'DATA') { state = 'data'; say('354 go ahead'); }
      else if (cmd === 'QUIT') { say('221 bye'); sock.end(); }
      else say('500 unknown');
    }
  });
  sock.on('error', () => {});
});
const lastMail = () => smtp.mails[smtp.mails.length - 1];
const codeFrom = mail => (mail.data.match(/^Subject: (\d{6}) is your/m) || [])[1];

// ---------------------------------------------------------------------------
function unitTests() {
  console.log('[Mailer]');
  check(isValidEmail('a.b@example.in') && !isValidEmail('nope') && !isValidEmail('x@y.com\r\nBcc: z@evil.com'), 'email validation rejects CR/LF (header injection)');
  const raw = buildMessage({ fromName: 'Counsel Circle', from: 's@x.in', to: 'u@y.in', subject: 'Héllo', text: 'hi', html: '<b>hi</b>' });
  check(/^Subject: =\?UTF-8\?B\?/m.test(raw), 'non-ASCII subjects are encoded (RFC 2047)');
  check(/Content-Transfer-Encoding: base64/.test(raw) && raw.split('\r\n').every(l => l.length <= 998), 'bodies are base64, no line over the SMTP limit');
  const saved = { ...process.env };
  for (const k of ['SMTP_USER', 'SMTP_PASS', 'NODE_ENV']) delete process.env[k];
  process.env.NODE_ENV = 'production';
  check(getMailer() === null, 'production without SMTP settings -> no mailer (never a fake "sent")');
  process.env.NODE_ENV = 'development';
  check(getMailer().name === 'console', 'development without SMTP -> console mailer');
  Object.assign(process.env, { SMTP_USER: 'me@gmail.com', SMTP_PASS: 'abcd efgh ijkl mnop' });
  check(getMailer().name === 'smtp', 'SMTP settings -> real SMTP mailer');
  for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
  Object.assign(process.env, saved);
}

// ---------------------------------------------------------------------------
function startServer() {
  const proc = spawn(process.execPath, [path.join(__dirname, 'server.js')], {
    env: {
      ...process.env, PORT: String(TEST_PORT), DB_FILE: testDb.file, NODE_ENV: 'test', DEMO_MODE: 'false', GEMINI_API_KEY: '',
      SMTP_HOST: '127.0.0.1', SMTP_PORT: String(SMTP_PORT), SMTP_SECURE: 'false',
      SMTP_USER, SMTP_PASS, MAIL_FROM: 'noreply@counselcircle.test', EMAIL_CODE_DAILY_LIMIT: '3',
      RATE_LIMIT_OTP: '100' // this test sends more codes than one IP normally may
    }
  });
  proc.stderrText = '';
  proc.stderr.on('data', d => { proc.stderrText += d; });
  return proc;
}
async function waitFor(proc) {
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE_URL + '/api/state')).ok) return; } catch (e) {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('Server did not start.\n' + proc.stderrText);
}
async function post(route, body, headers = {}) {
  const res = await fetch(BASE_URL + route, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body || {}) });
  return { status: res.status, json: await res.json().catch(() => null) };
}
const send = email => post('/api/auth/email-code/send', { email });
const verify = body => post('/api/auth/email-code/verify', body);

let server;
async function serverTests() {
  await new Promise(r => fakeSmtp.listen(SMTP_PORT, '127.0.0.1', r));
  server = startServer();
  await waitFor(server);
  const stamp = Date.now().toString().slice(-6);

  console.log('[Sending a code]');
  let r = await send('not-an-email');
  check(r.status === 400, 'invalid email -> 400');
  const newEmail = `New.User${stamp}@Example.com`;
  r = await send(newEmail);
  check(r.status === 200 && r.json.delivery === 'smtp', 'code is sent by SMTP');
  check(!('code' in r.json), 'the code is NOT in the API response');
  const m1 = lastMail();
  check(m1.to[0] === `<new.user${stamp}@example.com>` && m1.from === '<noreply@counselcircle.test>', 'email goes to the (lower-cased) address, from MAIL_FROM');
  check(smtp.auths[0].user === SMTP_USER && smtp.auths[0].pass === SMTP_PASS, 'server logs in to SMTP with the configured user and password');
  const code1 = codeFrom(m1);
  check(/^\d{6}$/.test(code1), 'the email contains a 6-digit code');
  r = await send(newEmail);
  check(r.status === 429, 'asking again within 30s -> 429');

  console.log('[New user: name, then account]');
  r = await verify({ email: newEmail, code: code1 });
  check(r.status === 200 && r.json.needsName === true && !r.json.token, 'right code, no account yet -> asks for a name, no token');
  r = await verify({ email: newEmail, code: code1, name: 'Neha Verma' });
  check(r.status === 200 && r.json.success && r.json.created && r.json.token, '...with the name -> account created and signed in');
  check(r.json.user.emailVerified === true && r.json.user.role === 'client' && !('password' in r.json.user), 'new account: client, email verified, no password field');
  const me = await fetch(BASE_URL + '/api/auth/me', { headers: { Authorization: `Bearer ${r.json.token}` } });
  check(me.status === 200, 'the token works');
  r = await verify({ email: newEmail, code: code1, name: 'Neha Verma' });
  check(r.status === 401, 'the same code cannot be used twice');

  console.log('[Existing user signs in]');
  const L = 'ananya.law@counselcircle.org';
  r = await send(L);
  r = await verify({ email: L, code: codeFrom(lastMail()), portal: 'lawyer' });
  check(r.status === 200 && r.json.user.role === 'lawyer' && !r.json.created && r.json.lawyer, 'an existing advocate signs in with an email code (no name needed)');

  console.log('[Brute force and abuse]');
  const victim = `victim${stamp}@example.com`;
  await send(victim);
  const real = codeFrom(lastMail());
  const wrong = real === '000000' ? '111111' : '000000';
  for (let i = 0; i < 4; i++) {
    r = await verify({ email: victim, code: wrong });
    check(r.status === 401 && new RegExp(`${4 - i} tries left`).test(r.json.error), `wrong guess ${i + 1} -> ${4 - i} tries left`);
  }
  r = await verify({ email: victim, code: wrong });
  check(r.status === 401 && /Too many wrong tries/.test(r.json.error), '5th wrong guess burns the code');
  r = await verify({ email: victim, code: real, name: 'Attacker' });
  check(r.status === 401, '...after that even the right code fails');
  r = await verify({ email: victim, code: '12345' });
  check(r.status === 400, 'a code that is not 6 digits -> 400');
  r = await verify({ email: `nobody${stamp}@example.com`, code: '123456' });
  check(r.status === 401, 'no code was ever sent -> 401');

  console.log('[Expiry]');
  const exp = `exp${stamp}@example.com`;
  await send(exp);
  const expCode = codeFrom(lastMail());
  const { DatabaseSync } = require('node:sqlite');
  const raw = new DatabaseSync(testDb.file);
  raw.prepare('UPDATE email_codes SET expires_at = ? WHERE email = ?').run(Date.now() - 1000, exp);
  r = await verify({ email: exp, code: expCode, name: 'Late' });
  check(r.status === 401 && /expired/.test(r.json.error), 'an expired code is refused');

  console.log('[Daily cap per address]');
  // move "last sent" back so the 30s gap does not apply; cap is 3 in this test
  const cap = `cap${stamp}@example.com`;
  for (let i = 0; i < 3; i++) {
    r = await send(cap);
    check(r.status === 200, `send ${i + 1} of 3 allowed`);
    raw.prepare('UPDATE email_codes SET sent_at = ? WHERE email = ?').run(Date.now() - 60000, cap);
  }
  r = await send(cap);
  check(r.status === 429 && /today/.test(r.json.error), '4th code to the same address in a day -> 429 (no inbox flooding)');

  console.log('[Roles]');
  r = await send('ekarth9314');
  check(r.status === 400, 'admin login id (not an email) is refused');
  const lawyerNew = `newadv${stamp}@example.com`;
  await send(lawyerNew);
  r = await verify({ email: lawyerNew, code: codeFrom(lastMail()), name: 'X', portal: 'lawyer' });
  check(r.status === 404, 'email code cannot create an ADVOCATE account (needs Bar Council details)');

  console.log('[Full sign-up form verified by email code]');
  const reg = `formuser${stamp}@example.com`;
  await send(reg);
  r = await verify({ email: reg, code: codeFrom(lastMail()), purpose: 'register' });
  check(r.status === 200 && typeof r.json.emailProof === 'string' && !r.json.token, 'register purpose: right code -> an email proof, but no login token yet');
  const proof = r.json.emailProof;
  const asLogin = await fetch(BASE_URL + '/api/auth/me', { headers: { Authorization: `Bearer ${proof}` } });
  check(asLogin.status === 401, 'an email proof cannot be used as a login token');
  r = await post('/api/auth/register-client', { name: 'Form User', email: `other${stamp}@example.com`, password: 'Form-User-Pass-1', emailProof: proof });
  check(r.status === 201 && r.json.user.emailVerified === false, 'a proof for a DIFFERENT email does not verify this one');
  r = await post('/api/auth/register-client', { name: 'Form User', email: reg, password: 'Form-User-Pass-1', city: 'Pune', emailProof: proof });
  check(r.status === 201 && r.json.user.emailVerified === true && r.json.user.city === 'Pune', 'sign-up with the proof -> email verified, form details kept');
  r = await post('/api/auth/register-client', { name: 'No Proof', email: `noproof${stamp}@example.com`, password: 'No-Proof-Pass-1', emailProof: 'garbage' });
  check(r.status === 201 && r.json.user.emailVerified === false, 'a forged proof is ignored (email stays unverified)');
  raw.prepare('UPDATE email_codes SET sent_at = ? WHERE email = ?').run(Date.now() - 60000, reg); // skip the 30s resend gap
  check((await send(reg)).status === 200, 'a new code can be sent after the resend gap');
  r = await verify({ email: reg, code: codeFrom(lastMail()), purpose: 'register' });
  check(r.status === 409, 'register purpose for an email that already has an account -> 409');
  const advEmail = `adv${stamp}@example.com`;
  await send(advEmail);
  r = await verify({ email: advEmail, code: codeFrom(lastMail()), purpose: 'register', portal: 'lawyer' });
  r = await post('/api/auth/register-lawyer', { name: 'Adv. Form', email: advEmail, password: 'Adv-Form-Pass-1', barId: `KAR/${stamp}/2020`, emailProof: r.json.emailProof });
  check(r.status === 201 && r.json.user.emailVerified === true, 'advocate sign-up is verified by email code too');

  console.log('[SMTP failure]');
  smtp.mode = 'bad-login';
  const failing = `fail${stamp}@example.com`;
  r = await send(failing);
  check(r.status === 502 && !/password/i.test(JSON.stringify(r.json)), 'SMTP login fails -> 502, no SMTP details leaked');
  const burned = raw.prepare('SELECT code_hash FROM email_codes WHERE email = ?').get(failing);
  check(burned && burned.code_hash === null, 'a code that could not be emailed is not left valid');
  smtp.mode = 'ok';

  const stored = raw.prepare('SELECT code_hash, salt FROM email_codes WHERE email = ?').get(exp);
  check(stored && !JSON.stringify(stored).includes(expCode), 'the database stores only a salted hash, never the code');
  raw.close();
}

(async () => {
  try {
    unitTests();
    await serverTests();
    console.log(`\n✅ EMAIL CODE TESTS PASSED (${passed} checks)`);
  } catch (err) {
    console.error(err.message);
    if (server && server.stderrText) console.error(server.stderrText.slice(-2000));
    process.exitCode = 1;
  } finally {
    if (server) server.kill();
    fakeSmtp.close();
    setTimeout(() => testDb.cleanup(), 300);
  }
})();
