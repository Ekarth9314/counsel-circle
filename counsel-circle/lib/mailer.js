'use strict';
// Sends email over SMTP using only Node's built-in tls/net modules (no npm).
//
// SMTP is a plain-text conversation: the client sends a command, the server
// answers with a 3-digit code. A successful send looks like this:
//
//   S: 220 smtp.gmail.com ready           C: EHLO counselcircle
//   S: 250-... 250 SMTPUTF8               C: AUTH LOGIN
//   S: 334 (asks for user)                C: base64(user)
//   S: 334 (asks for password)            C: base64(app password)
//   S: 235 accepted                       C: MAIL FROM:<from>
//   S: 250                                C: RCPT TO:<to>
//   S: 250                                C: DATA
//   S: 354 send it                        C: headers + body, then "." alone
//   S: 250 queued                         C: QUIT
//
// Port 465 is "implicit TLS": the connection is encrypted from the first
// byte, so the password never travels in clear text.

const tls = require('tls');
const net = require('net');
const crypto = require('crypto');
const os = require('os');

class MailError extends Error {}

// A header value or address must never contain CR/LF: otherwise a user
// could inject extra headers or recipients ("header injection").
function assertSingleLine(value, what) {
  if (typeof value !== 'string' || /[\r\n]/.test(value)) throw new MailError(`Invalid ${what}`);
  return value;
}

function isValidEmail(email) {
  return typeof email === 'string' && email.length <= 254 && !/[\r\n<>"\s]/.test(email) &&
    /^[^@]+@[^@]+\.[^@]+$/.test(email);
}

// Non-ASCII subjects/names must be encoded (RFC 2047)
function encodeWord(text) {
  return /^[\x20-\x7e]*$/.test(text) ? text : `=?UTF-8?B?${Buffer.from(text, 'utf8').toString('base64')}?=`;
}

const wrap76 = b64 => b64.replace(/.{1,76}/g, '$&\r\n');

function buildMessage({ fromName, from, to, subject, text, html }) {
  const boundary = `cc-${crypto.randomBytes(12).toString('hex')}`;
  const domain = from.split('@')[1] || 'localhost';
  const headers = [
    `From: ${encodeWord(fromName)} <${from}>`,
    `To: <${to}>`,
    `Subject: ${encodeWord(subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@${domain}>`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`
  ];
  // base64 bodies: no long lines and no line that is just "." to worry about
  const part = (type, body) => [
    `--${boundary}`,
    `Content-Type: ${type}; charset=UTF-8`,
    'Content-Transfer-Encoding: base64',
    '',
    wrap76(Buffer.from(body, 'utf8').toString('base64'))
  ].join('\r\n');
  return headers.join('\r\n') + '\r\n\r\n' + part('text/plain', text) + '\r\n' + part('text/html', html) + `\r\n--${boundary}--\r\n`;
}

// One SMTP session. Resolves when the server accepted the message.
function smtpSend(config, message) {
  return new Promise((resolve, reject) => {
    const socket = config.secure
      ? tls.connect({ host: config.host, port: config.port, servername: config.host })
      : net.connect({ host: config.host, port: config.port });
    socket.setEncoding('utf8');
    socket.setTimeout(config.timeoutMs || 15000);

    let buffer = '';
    const replies = [];   // complete replies not read yet
    let waiting = null;   // resolver of a read() waiting for the next reply
    let finished = false;
    const fail = err => {
      if (finished) return;
      finished = true;
      socket.destroy();
      reject(err instanceof MailError ? err : new MailError(err.message));
    };

    socket.on('timeout', () => fail(new MailError('SMTP server timed out')));
    socket.on('error', fail);
    socket.on('close', () => fail(new MailError('SMTP connection closed early')));
    socket.on('data', chunk => {
      buffer += chunk;
      // A reply ends at a line "NNN text"; "NNN-text" means more lines follow
      let start = 0;
      const lines = buffer.split('\r\n');
      for (let i = 0; i < lines.length - 1; i++) {
        if (/^\d{3}( |$)/.test(lines[i])) {
          replies.push(lines.slice(start, i + 1).join('\n'));
          start = i + 1;
        }
      }
      buffer = lines.slice(start).join('\r\n');
      while (waiting && replies.length) { const w = waiting; waiting = null; w(replies.shift()); }
    });

    const read = () => new Promise(r => {
      if (replies.length) r(replies.shift()); else waiting = r;
    });
    const expect = async (codes, what) => {
      const reply = await read();
      const code = Number(reply.slice(0, 3));
      if (!codes.includes(code)) {
        // never echo the password; the reply is the server's text only
        throw new MailError(`SMTP ${what} failed: ${reply.split('\n').pop().slice(0, 200)}`);
      }
      return reply;
    };
    const send = line => socket.write(line + '\r\n');

    (async () => {
      await expect([220], 'greeting');
      send(`EHLO ${os.hostname().replace(/[^a-zA-Z0-9.-]/g, '') || 'localhost'}`);
      await expect([250], 'EHLO');
      send('AUTH LOGIN');
      await expect([334], 'AUTH');
      send(Buffer.from(config.user).toString('base64'));
      await expect([334], 'AUTH user');
      send(Buffer.from(config.pass).toString('base64'));
      await expect([235], 'login (check SMTP_USER and the App Password)');
      send(`MAIL FROM:<${message.from}>`);
      await expect([250], 'MAIL FROM');
      send(`RCPT TO:<${message.to}>`);
      await expect([250, 251], 'RCPT TO');
      send('DATA');
      await expect([354], 'DATA');
      // dot-stuffing: a line starting with "." gets an extra "." (RFC 5321)
      socket.write(message.raw.replace(/\r\n\./g, '\r\n..') + '\r\n.\r\n');
      await expect([250], 'message');
      send('QUIT');
      finished = true;
      socket.end();
      resolve();
    })().catch(fail);
  });
}

/**
 * Returns the configured mail transport:
 *   { name: 'smtp' | 'console', send({ to, subject, text, html }) }
 * or null when email cannot be sent (production without SMTP settings).
 *
 * 'console' (development only, no SMTP set): prints the email in the server
 * terminal instead of sending it.
 */
function getMailer() {
  const user = process.env.SMTP_USER && process.env.SMTP_USER.trim();
  const pass = process.env.SMTP_PASS && process.env.SMTP_PASS.replace(/\s+/g, ''); // Google shows App Passwords with spaces
  const from = (process.env.MAIL_FROM || user || '').trim();
  const fromName = (process.env.MAIL_FROM_NAME || 'Counsel Circle').trim();

  if (user && pass) {
    const config = {
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port: Number(process.env.SMTP_PORT) || 465,
      // plain, unencrypted SMTP only for the fake server in the tests
      secure: !(process.env.NODE_ENV === 'test' && process.env.SMTP_SECURE === 'false'),
      user,
      pass
    };
    return {
      name: 'smtp',
      async send({ to, subject, text, html }) {
        if (!isValidEmail(to)) throw new MailError('Invalid recipient');
        assertSingleLine(subject, 'subject');
        assertSingleLine(fromName, 'sender name');
        if (!isValidEmail(from)) throw new MailError('MAIL_FROM is not a valid address');
        const raw = buildMessage({ fromName, from, to, subject, text, html });
        await smtpSend(config, { from, to, raw });
      }
    };
  }
  if (process.env.NODE_ENV === 'production') return null;
  return {
    name: 'console',
    async send({ to, subject, text }) {
      if (!isValidEmail(to)) throw new MailError('Invalid recipient');
      console.log(`\n[DEV EMAIL] (SMTP not configured, nothing was sent)\nTo: ${to}\nSubject: ${subject}\n${text}\n`);
    }
  };
}

module.exports = { getMailer, isValidEmail, buildMessage, MailError };
