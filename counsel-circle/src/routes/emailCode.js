'use strict';
// Sign in or sign up with a 6-digit code sent by email ("passwordless").
//
//   POST /api/auth/email-code/send    { email }
//   POST /api/auth/email-code/verify  { email, code, name?, portal? }
//
// Knowing the code proves the person can read that inbox, so a correct code
// both signs them in and marks the email as verified. New accounts are
// created as clients; advocates must register through the advocate form
// (Bar Council details), then can sign in here.

const crypto = require('crypto');
const { getMailer, isValidEmail } = require('../../lib/mailer');
const { OTP_MAX_ATTEMPTS, OTP_RESEND_GAP_MS, isDemoMode, issueEmailProof, issueToken, publicUser } = require('../auth');
const { database, newId, readStore, writeStore } = require('../store');
const { sendJson, sendTooMany } = require('../http');

const CODE_TTL_MS = 10 * 60 * 1000;          // a code is valid for 10 minutes
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_SENDS_PER_DAY = Number(process.env.EMAIL_CODE_DAILY_LIMIT) || 10; // per address

const normalizeEmail = e => (typeof e === 'string' ? e.trim().toLowerCase() : '');

// Salted hash: a leaked database does not reveal live codes directly.
const hashCode = (salt, code) => crypto.createHash('sha256').update(`${salt}:${code}`).digest('hex');

function sameHash(a, b) {
  const x = Buffer.from(String(a), 'hex');
  const y = Buffer.from(String(b), 'hex');
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

function emailContent(code) {
  const text = `Your Counsel Circle sign-in code is ${code}\n\n` +
    'It is valid for 10 minutes. If you did not ask for this code, you can ignore this email: nobody can sign in without it.\n\n' +
    'Never share this code. Counsel Circle staff will never ask you for it.';
  const html = `<div style="font-family:Arial,sans-serif;max-width:420px;margin:auto;color:#0f172a">
  <h2 style="margin:0 0 12px">Counsel Circle</h2>
  <p>Your sign-in code is:</p>
  <p style="font-size:32px;font-weight:bold;letter-spacing:8px;margin:16px 0">${code}</p>
  <p style="color:#475569;font-size:13px">It is valid for 10 minutes. If you did not ask for this code, you can ignore this email: nobody can sign in without it.</p>
  <p style="color:#475569;font-size:13px">Never share this code. Counsel Circle staff will never ask you for it.</p>
</div>`;
  return { subject: `${code} is your Counsel Circle sign-in code`, text, html };
}

module.exports = function registerEmailCodeRoutes(router) {
  router.post('/api/auth/email-code/send', ({ res, getJsonBody }) => {
    getJsonBody(async (err, body) => {
      const email = normalizeEmail(body && body.email);
      if (err || !isValidEmail(email)) return sendJson(res, 400, { success: false, error: 'Please enter a valid email address.' });

      const mailer = getMailer();
      if (!mailer) return sendJson(res, 503, { success: false, error: 'Email sign-in is not available right now.' });

      const now = Date.now();
      const previous = database.emailCodes.get(email);
      if (previous && now - Number(previous.sent_at) < OTP_RESEND_GAP_MS) {
        const wait = Math.ceil((OTP_RESEND_GAP_MS - (now - Number(previous.sent_at))) / 1000);
        return sendTooMany(res, wait, `Please wait ${wait}s before asking for another code.`);
      }
      const sameWindow = previous && now - Number(previous.window_start) < DAY_MS;
      const sendCount = sameWindow ? Number(previous.send_count) : 0;
      if (sendCount >= MAX_SENDS_PER_DAY) {
        return sendTooMany(res, 3600, 'Too many codes were sent to this email today. Please try again later.');
      }

      const code = crypto.randomInt(0, 1000000).toString().padStart(6, '0');
      const salt = crypto.randomBytes(16).toString('hex');
      database.emailCodes.put({
        email, codeHash: hashCode(salt, code), salt,
        expiresAt: now + CODE_TTL_MS, sentAt: now,
        sendCount: sendCount + 1, windowStart: sameWindow ? Number(previous.window_start) : now
      });

      try {
        await mailer.send({ to: email, ...emailContent(code) });
      } catch (sendErr) {
        console.error('[email-code] could not send:', sendErr.message);
        database.emailCodes.burn(email); // a code nobody received must not stay valid
        return sendJson(res, 502, { success: false, error: 'We could not send the email. Please check the address or try again later.' });
      }

      // The same answer whether or not an account exists for this email, so
      // this form cannot be used to find out who is registered.
      const response = {
        success: true,
        delivery: mailer.name, // 'smtp' = really emailed; 'console' = development only, printed in the server terminal
        message: mailer.name === 'smtp'
          ? `We sent a 6-digit code to ${email}. It is valid for 10 minutes.`
          : 'Email is not set up (no SMTP settings): the code is printed in the server terminal.'
      };
      if (isDemoMode()) response.code = code; // local demos only
      return sendJson(res, 200, response);
    });
  });

  router.post('/api/auth/email-code/verify', ({ res, getJsonBody }) => {
    getJsonBody((err, body) => {
      const email = normalizeEmail(body && body.email);
      const code = body && typeof body.code === 'string' ? body.code.replace(/\s+/g, '') : '';
      if (err || !isValidEmail(email) || !/^\d{6}$/.test(code)) {
        return sendJson(res, 400, { success: false, error: 'Enter your email and the 6-digit code.' });
      }

      const now = Date.now();
      const row = database.emailCodes.get(email);
      if (!row || !row.code_hash || Number(row.expires_at) <= now) {
        return sendJson(res, 401, { success: false, error: 'This code has expired or was already used. Please ask for a new one.' });
      }
      const hash = hashCode(row.salt, code);
      if (!sameHash(hash, row.code_hash)) {
        const attempts = database.emailCodes.addAttempt(email);
        if (attempts >= OTP_MAX_ATTEMPTS) {
          database.emailCodes.burn(email); // stop brute force: 5 wrong tries end this code
          return sendJson(res, 401, { success: false, error: 'Too many wrong tries. Please ask for a new code.' });
        }
        return sendJson(res, 401, { success: false, error: `Wrong code. ${OTP_MAX_ATTEMPTS - attempts} tries left.` });
      }

      // Correct code. The caller has proved they own this inbox.
      const store = readStore();
      let user = store.users.find(u => (u.email || '').toLowerCase() === email);
      if (user && user.role === 'admin') {
        return sendJson(res, 403, { success: false, error: 'Admin accounts must sign in through the admin portal.' });
      }
      // purpose 'register': the full sign-up form (password, city, or an
      // advocate's Bar Council details) verifies the email first, then sends
      // the returned emailProof to /api/auth/register-client or -lawyer.
      if (body.purpose === 'register') {
        if (user) return sendJson(res, 409, { success: false, error: 'An account with this email already exists. Please sign in.' });
        if (!database.emailCodes.consume(email, hash, now)) {
          return sendJson(res, 401, { success: false, error: 'This code has expired or was already used. Please ask for a new one.' });
        }
        return sendJson(res, 200, { success: true, emailVerified: true, emailProof: issueEmailProof(email) });
      }

      const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
      if (!user) {
        if (body.portal === 'lawyer') {
          return sendJson(res, 404, { success: false, error: 'No advocate account uses this email. Please register as an advocate first.' });
        }
        // New account: ask for a name first. The code is NOT used up yet, so
        // the next request (with the name) can still use it.
        if (!name) return sendJson(res, 200, { success: false, needsName: true, message: 'Welcome! Tell us your name to create your account.' });
        if (name.length > 80) return sendJson(res, 400, { success: false, error: 'Name is too long.' });
      }

      // Use the code exactly once, atomically: of two parallel requests with
      // the same code, only one succeeds.
      if (!database.emailCodes.consume(email, hash, now)) {
        return sendJson(res, 401, { success: false, error: 'This code has expired or was already used. Please ask for a new one.' });
      }

      let created = false;
      if (!user) {
        user = {
          id: newId('user-client'),
          name,
          email,
          phone: null,
          role: 'client',
          city: 'Bengaluru',
          language: 'English',
          password: null, // passwordless account: signs in with email codes or Google
          avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=150&q=80',
          googleVerified: false,
          phoneVerified: false,
          emailVerified: true,
          createdAt: new Date().toISOString()
        };
        store.users.push(user);
        created = true;
      } else {
        user.emailVerified = true;
      }
      writeStore(store); // a duplicate-email race throws DbConflictError -> 409

      const lawyer = user.role === 'lawyer' ? store.lawyers.find(l => l.userId === user.id) || null : null;
      return sendJson(res, 200, {
        success: true,
        created,
        message: created ? 'Account created and email verified.' : 'Signed in.',
        token: issueToken(user),
        user: publicUser(user),
        lawyer
      });
    });
  });
};
