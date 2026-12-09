'use strict';
// Sign-up, sign-in (password, Google, phone OTP) and the current session.

const crypto = require('crypto');
const { hashPassword, verifyPassword } = require('../../lib/passwords');
const { verifyEmailProof, OTP_MAX_ATTEMPTS, OTP_RESEND_GAP_MS, OTP_TTL_MS, SELF_SIGNUP_ROLES, findUserByLoginId, isDemoMode, issueToken, publicUser, requireAuth, samePhone, validatePassword, verifyFirebaseOrReject } = require('../auth');
const { newId, readStore, writeStore } = require('../store');
const { sendJson, sendTooMany } = require('../http');
const { LOGIN_FAILURES } = require('../middleware');

const activeOtps = new Map(); // phone -> { code, expiresAt, sentAt, attempts }

module.exports = function registerAuthRoutes(router) {
  // POST /api/auth/register-client - Customer Sign Up
  router.post('/api/auth/register-client', ({ res, getJsonBody }) => {
    getJsonBody(async (err, body) => {
      if (err || !body.email || !body.name) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Name and email are required.' }));
        return;
      }
      const clientPwError = validatePassword(body.password);
      if (clientPwError) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: clientPwError }));
        return;
      }
      // phoneVerified is only true when Firebase PROVED this number (signed token
      // whose phone_number matches). Before, the browser could just send phoneVerified:true.
      let phoneVerified = false;
      if (body.firebaseIdToken) {
        const phoneClaims = await verifyFirebaseOrReject(res, body.firebaseIdToken, 'phone');
        if (!phoneClaims) return;
        phoneVerified = samePhone(phoneClaims.phone_number, body.phone);
        if (!phoneVerified) {
          return sendJson(res, 400, { success: false, error: 'The verified phone number does not match the one entered.' });
        }
      }
      // Hash BEFORE reading the store, so no await sits between read and write
      const clientPasswordHash = await hashPassword(body.password);
      const store = readStore();
      const existing = store.users.find(u => u.email.toLowerCase() === body.email.toLowerCase());
      if (existing) {
        res.writeHead(409, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'An account with this email already exists.' }));
        return;
      }

      const userId = newId('user-client');
      const newUser = {
        id: userId,
        name: body.name.trim(),
        email: body.email.trim().toLowerCase(),
        phone: body.phone || '',
        role: 'client',
        city: body.city || 'Bengaluru',
        language: body.language || 'English',
        password: clientPasswordHash, // scrypt hash, never the plain password
        avatar: `https://ui-avatars.com/api/?name=${encodeURIComponent(body.name.trim())}&background=1d4ed8&color=fff&size=150`,
        // true only with proof: the email code was entered (emailProof) or Google verified it
        emailVerified: verifyEmailProof(body.emailProof, body.email),
        phoneVerified,
        googleVerified: false,
        createdAt: new Date().toISOString()
      };

      store.users.push(newUser);
      writeStore(store);

      const token = issueToken(newUser); // signed JWT
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        success: true,
        message: 'Client registration successful',
        token,
        user: publicUser(newUser)
      }));
    });
  });

  // POST /api/auth/register-lawyer - Advocate Professional Registration
  router.post('/api/auth/register-lawyer', ({ res, getJsonBody }) => {
    getJsonBody(async (err, body) => {
      if (err || !body.email || !body.name || !body.barId) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Name, email, and Bar Council ID are required.' }));
        return;
      }
      const lawyerPwError = validatePassword(body.password);
      if (lawyerPwError) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: lawyerPwError }));
        return;
      }
      const lawyerPasswordHash = await hashPassword(body.password);
      const store = readStore();
      const existingEmail = store.users.find(u => u.email.toLowerCase() === body.email.toLowerCase());
      if (existingEmail) {
        res.writeHead(409, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'An account with this email already exists.' }));
        return;
      }
      const normalizedBarId = body.barId.trim().toUpperCase();
      const existingBar = store.lawyers.find(l => l.barId.toUpperCase() === normalizedBarId);
      if (existingBar) {
        res.writeHead(409, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'This Bar Council ID is already registered.' }));
        return;
      }

      const userId = newId('user-lawyer');
      const lawyerId = newId('lawyer');

      const courtsArr = Array.isArray(body.courts) ? body.courts : (body.courts ? body.courts.split(',').map(c => c.trim()) : ['City Civil Court']);
      const categoriesArr = Array.isArray(body.categories) ? body.categories : (body.categories ? [body.categories] : ['tenant-disputes']);
      const languagesArr = Array.isArray(body.languages) ? body.languages : (body.languages ? body.languages.split(',').map(l => l.trim()) : ['English']);

      const newUser = {
        id: userId,
        name: body.name.trim(),
        email: body.email.trim().toLowerCase(),
        phone: body.phone || '', // no made-up number: sign-up is verified by email
        role: 'lawyer',
        city: body.city || 'Bengaluru',
        language: languagesArr[0] || 'English',
        password: lawyerPasswordHash, // scrypt hash, never the plain password
        avatar: `https://images.unsplash.com/photo-1560250097-0b93528c311a?auto=format&fit=crop&w=200&q=80`,
        emailVerified: verifyEmailProof(body.emailProof, body.email),
        createdAt: new Date().toISOString()
      };

      const newLawyer = {
        id: lawyerId,
        userId: userId,
        name: body.name.trim(),
        barId: normalizedBarId,
        verificationStatus: 'pending', // Automatic pending state until verified by platform admin!
        experienceYears: Number(body.experienceYears) || 3,
        categories: categoriesArr,
        courts: courtsArr,
        languages: languagesArr,
        city: body.city || 'Bengaluru',
        bio: body.bio || `Specialized advocate in ${categoriesArr.join(', ')}. Practicing before ${courtsArr.join(', ')}.`,
        consultationFee: Number(body.consultationFee) || 750,
        packages: [
          {
            id: newId('pkg'),
            title: "Pre-Litigation Legal Demand Notice",
            description: "Statutory notice drafting with legal citation, served via registered speed post.",
            price: (Number(body.consultationFee) || 750) * 3,
            duration: "2 business days"
          },
          {
            id: newId('pkg'),
            title: "Comprehensive Representation & Drafting",
            description: "Complete matter drafting, reply to counter-notices, and dispute negotiation.",
            price: (Number(body.consultationFee) || 750) * 7,
            duration: "5 business days"
          }
        ],
        rating: 5.0,
        reviewsCount: 0,
        completedCases: 0,
        settledCount: 0,
        responseTimeMinutes: 20,
        acceptingCases: false, // Cannot accept client matters until admin approves Bar credentials
        verifiedDate: null,
        barCertificate: body.barCertificate || "Bar_Council_Certificate_Scan.pdf"
      };

      store.users.push(newUser);
      store.lawyers.push(newLawyer);
      writeStore(store);

      const token = issueToken(newUser); // signed JWT
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        success: true,
        message: 'Advocate registered successfully. Bar Council ID credentials submitted for compliance audit.',
        token,
        user: publicUser(newUser),
        lawyer: newLawyer
      }));
    });
  });

  // POST /api/auth/check-email - Detect new vs returning user
  router.post('/api/auth/check-email', ({ res, getJsonBody }) => {
    getJsonBody((err, body) => {
      if (err || !body.email) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Email or ID required.' }));
        return;
      }
      const store = readStore();
      const user = findUserByLoginId(store, body.email);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (user) {
        // Returning user — reveal just enough info (no password)
        res.end(JSON.stringify({
          exists: true,
          role: user.role,
          name: user.name,
          phoneVerified: user.phoneVerified || false,
          emailVerified: user.emailVerified || false,
          googleVerified: user.googleVerified || false
        }));
      } else {
        res.end(JSON.stringify({ exists: false }));
      }
    });
  });

  // POST /api/auth/login - Universal Login with Role Enforcement
  router.post('/api/auth/login', ({ res, getJsonBody }) => {
    getJsonBody(async (err, body) => {
      if (err || !body.email || !body.password) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'ID/Email and password required.' }));
        return;
      }
      // Lockout: too many failed passwords for this login id → stop checking
      // for a while, whatever IP the guesses come from.
      const lockKey = String(body.email).trim().toLowerCase();
      const lock = LOGIN_FAILURES.peek(lockKey);
      if (!lock.allowed) {
        sendTooMany(res, lock.retryAfterSec, 'Too many failed sign-in attempts for this account. Try again later.');
        return;
      }
      let store = readStore();
      let user = findUserByLoginId(store, body.email);
      if (!user) {
        LOGIN_FAILURES.hit(lockKey);
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'No account found with this ID or email address.' }));
        return;
      }

      // Only the password stored on this account is accepted: no master passwords.
      const { ok, needsRehash } = await verifyPassword(user.password, body.password);
      if (!ok) {
        LOGIN_FAILURES.hit(lockKey);
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Invalid password.' }));
        return;
      }

      // Upgrade-on-login: a legacy plain-text password that just matched is
      // replaced with a hash. Re-read the store after the await so we do not
      // overwrite changes another request made in the meantime.
      if (needsRehash) {
        const newHash = await hashPassword(body.password);
        store = readStore();
        const fresh = store.users.find(u => u.id === user.id);
        if (fresh) {
          fresh.password = newHash;
          writeStore(store);
          user = fresh;
        }
      }

      // Check requested role if specified
      if (body.expectedRole && body.expectedRole !== user.role) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: false,
          error: `Role Mismatch: This account is registered as a ${user.role.toUpperCase()}. Please use the ${user.role.toUpperCase()} sign-in portal.`
        }));
        return;
      }

      LOGIN_FAILURES.reset(lockKey); // right password: clear the failure count

      const lawyer = user.role === 'lawyer' ? store.lawyers.find(l => l.userId === user.id) : null;
      const token = issueToken(user); // signed JWT

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        success: true,
        message: `Welcome back, ${user.name}!`,
        token,
        user: publicUser(user),
        lawyer
      }));
    });
  });

  // POST /api/auth/google - Google ID Verification & Sign-In
  router.post('/api/auth/google', ({ res, getJsonBody }) => {
    getJsonBody(async (err, body) => {
      if (err || !body) {
        return sendJson(res, 400, { success: false, error: 'Invalid request.' });
      }

      // WHO the user is comes ONLY from a Google-signed ID token, never from
      // body.email / body.name (anyone can type someone else's email there).
      let identity;
      if (body.idToken) {
        const claims = await verifyFirebaseOrReject(res, body.idToken, 'google.com');
        if (!claims) return;
        if (!claims.email || claims.email_verified !== true) {
          return sendJson(res, 401, { success: false, error: 'Your Google account email is not verified.' });
        }
        identity = {
          email: String(claims.email).toLowerCase(),
          name: claims.name || claims.email.split('@')[0],
          avatar: claims.picture || null,
          googleId: claims.sub // Firebase uid: stable id for this Google account
        };
      } else if (isDemoMode()) {
        // DEMO_MODE only (local demos): the fake account picker, no real Google
        if (!body.email || !body.name) {
          return sendJson(res, 400, { success: false, error: 'Google email and name are required.' });
        }
        identity = { email: String(body.email).trim().toLowerCase(), name: String(body.name).trim(), avatar: null, googleId: null };
      } else {
        return sendJson(res, 401, { success: false, error: 'Google sign-in requires a verified Google token.' });
      }

      const store = readStore();
      const email = identity.email;
      let user = store.users.find(u => u.email && u.email.toLowerCase() === email);

      if (user && user.role === 'admin') {
        // The admin desk is password-only; Google cannot be used to reach it
        return sendJson(res, 403, { success: false, error: 'Admin accounts must sign in through the admin portal.' });
      }
      // Already linked to a DIFFERENT Google account? (old "goog_..." ids were never verified)
      if (user && identity.googleId && user.googleId && !String(user.googleId).startsWith('goog_') && user.googleId !== identity.googleId) {
        return sendJson(res, 409, { success: false, error: 'This email is linked to a different Google account.' });
      }

      // A NEW account may only be client or lawyer. Before, body.role:"admin" worked.
      const requestedRole = SELF_SIGNUP_ROLES.includes(body.role) ? body.role : 'client';
      const role = user ? user.role : requestedRole;
      let lawyer = null;

      if (!user) {
        // Register new user via Google Identity
        const userId = newId(`user-${role}`);
        user = {
          id: userId,
          name: identity.name,
          email: email,
          phone: '',
          role: role,
          city: body.city || 'Bengaluru',
          language: body.language || 'English',
          password: null, // Google-managed login: no password can be used for this account
          avatar: identity.avatar || `https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=150&q=80`,
          googleId: identity.googleId,
          googleVerified: !!identity.googleId, // false for DEMO_MODE fake picker accounts
          phoneVerified: false,
          createdAt: new Date().toISOString()
        };
        store.users.push(user);

        // If registering as lawyer with Bar Council credentials
        if (role === 'lawyer') {
          const lawyerId = newId('lawyer');
          const normalizedBarId = (body.barId || `PENDING/${crypto.randomUUID().slice(0, 8)}`).toUpperCase().trim();
          lawyer = {
            id: lawyerId,
            userId: user.id,
            name: user.name,
            barId: normalizedBarId,
            verificationStatus: 'pending',
            experienceYears: Number(body.experienceYears) || 3,
            categories: body.categories || ['tenant-disputes'],
            courts: body.courts || ['City Civil Court'],
            languages: ['English', 'Hindi'],
            city: user.city,
            bio: body.bio || `Specialized advocate authenticated via Google ID. Practicing before City Civil Courts.`,
            consultationFee: Number(body.consultationFee) || 750,
            packages: [
              {
                id: newId('pkg'),
                title: "Statutory Demand Legal Notice",
                description: "Notice drafted with statutory citations, sent via speed post.",
                price: 2250,
                duration: "2 business days"
              }
            ],
            rating: 5.0,
            reviewsCount: 0,
            completedCases: 0,
            settledCount: 0,
            responseTimeMinutes: 20,
            acceptingCases: false,
            verifiedDate: null
          };
          store.lawyers.push(lawyer);
        }
      } else {
        // Existing user: link the VERIFIED Google account (Google proved they own this email)
        if (identity.googleId) {
          user.googleVerified = true;
          user.googleId = identity.googleId;
          user.emailVerified = true;
        }
        if (identity.avatar && (!user.avatar || user.avatar.includes('unsplash'))) {
          user.avatar = identity.avatar;
        }
        if (user.role === 'lawyer') {
          lawyer = store.lawyers.find(l => l.userId === user.id);
        }
      }

      writeStore(store);

      const token = issueToken(user); // signed JWT
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        success: true,
        message: 'Google Identity verification successful',
        token,
        user: publicUser(user),
        lawyer
      }));
    });
  });

  // POST /api/auth/otp/send - server-side OTP (the fallback when Firebase SMS fails)
  // No SMS gateway is connected, so this route NEVER sends a text message. It
  // says so in "delivery", instead of claiming "OTP dispatched" while the code
  // only goes to the server console. Real SMS comes from Firebase Phone Auth.
  router.post('/api/auth/otp/send', ({ res, getJsonBody }) => {
    getJsonBody((err, body) => {
      if (process.env.NODE_ENV === 'production') {
        return sendJson(res, 503, { success: false, delivery: 'none', error: 'SMS codes cannot be sent right now. Please sign in with email or Google.' });
      }
      if (err || !body.phone) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Mobile number is required.' }));
        return;
      }

      const phone = body.phone.trim();
      const now = Date.now();
      const previous = activeOtps.get(phone);
      if (previous && now - previous.sentAt < OTP_RESEND_GAP_MS) {
        const waitSec = Math.ceil((OTP_RESEND_GAP_MS - (now - previous.sentAt)) / 1000);
        res.writeHead(429, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: `Please wait ${waitSec}s before requesting another OTP.` }));
        return;
      }

      // crypto.randomInt is unpredictable; Math.random is not safe for secrets.
      const code = crypto.randomInt(100000, 1000000).toString(); // 6 digits
      activeOtps.set(phone, { code, sentAt: now, expiresAt: now + OTP_TTL_MS, attempts: 0 });

      // No SMS provider is wired up yet. Outside production, print the code in
      // the server console (visible only to whoever runs the server).
      if (process.env.NODE_ENV !== 'production') {
        console.log(`[DEV OTP] ${phone} -> ${code} (valid 5 min)`);
      }

      // 'server-console': the code is in the terminal running the server, not on the phone
      const response = { success: true, delivery: 'server-console', message: 'No SMS was sent: the code is printed in the server console (development only).' };
      if (isDemoMode()) response.otp = code; // local demos only, see DEMO_MODE
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(response));
    });
  });

  // POST /api/auth/otp/verify - Verify Phone OTP & Authenticate
  router.post('/api/auth/otp/verify', ({ res, getJsonBody }) => {
    getJsonBody(async (err, body) => {
      const { phone, otp, name } = body || {};
      const role = SELF_SIGNUP_ROLES.includes((body || {}).role) ? body.role : undefined; // never 'admin'

      // Path A: Firebase sent the SMS and checked the code. Trust it only via a
      // Google-signed ID token whose phone_number matches (not "firebaseVerified": true).
      if (!err && body && body.firebaseIdToken) {
        if (typeof phone !== 'string' || !phone.trim()) {
          return sendJson(res, 400, { success: false, error: 'Phone number is required.' });
        }
        const claims = await verifyFirebaseOrReject(res, body.firebaseIdToken, 'phone');
        if (!claims) return;
        if (!samePhone(claims.phone_number, phone)) {
          return sendJson(res, 401, { success: false, error: 'The verified phone number does not match.' });
        }
        return finishPhoneLogin(phone.trim(), role, name);
      }

      // Path B: our own server-side OTP
      if (err || typeof phone !== 'string' || typeof otp !== 'string' || !phone.trim() || !otp.trim()) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Phone number and OTP code are required.' }));
        return;
      }

      const phoneKey = phone.trim();
      const cached = activeOtps.get(phoneKey);
      const rejectOtp = (message) => {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: message }));
      };

      if (!cached || Date.now() > cached.expiresAt) {
        activeOtps.delete(phoneKey);
        return rejectOtp('Invalid or expired OTP code. Please request a new one.');
      }
      if (cached.code !== otp.trim()) {
        cached.attempts += 1;
        if (cached.attempts >= OTP_MAX_ATTEMPTS) {
          activeOtps.delete(phoneKey); // burn the code so it cannot be brute-forced
          return rejectOtp('Too many wrong attempts. Please request a new OTP.');
        }
        return rejectOtp(`Invalid OTP code. ${OTP_MAX_ATTEMPTS - cached.attempts} attempt(s) left.`);
      }

      // Correct code: one-time use
      activeOtps.delete(phoneKey);
      return finishPhoneLogin(phoneKey, role, name);

    // Shared by both paths, once the phone number is PROVEN
    function finishPhoneLogin(phoneValue, role, name) {
      const phone = phoneValue;
      const store = readStore();
      let user = store.users.find(u => samePhone(u.phone, phone));
      if (user && user.role === 'admin') {
        return sendJson(res, 403, { success: false, error: 'Admin accounts must sign in through the admin portal.' });
      }
      const userRole = user ? user.role : (role || 'client');

      if (!user) {
        const userId = newId(`user-${userRole}`);
        user = {
          id: userId,
          name: name || 'Verified Citizen',
          email: `${phone.replace(/\D/g, '')}@mobile.counselcircle.org`,
          phone: phone.trim(),
          role: userRole,
          city: 'Bengaluru',
          language: 'English',
          password: null, // phone-OTP login: no password can be used for this account
          avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=150&q=80',
          googleVerified: false,
          phoneVerified: true,
          createdAt: new Date().toISOString()
        };
        store.users.push(user);
      } else {
        user.phoneVerified = true;
      }

      writeStore(store);

      const lawyer = user.role === 'lawyer' ? store.lawyers.find(l => l.userId === user.id) : null;
      const token = issueToken(user); // signed JWT

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        success: true,
        message: 'Mobile number verified successfully!',
        token,
        user: publicUser(user),
        lawyer
      }));
    }
    });
  });

  // GET /api/auth/me - Who does this token belong to? (used to restore a session)
  router.get('/api/auth/me', ({ req, res }) => {
    const auth = requireAuth(req, res);
    if (!auth) return;
    const lawyer = auth.user.role === 'lawyer' ? auth.store.lawyers.find(l => l.userId === auth.user.id) : null;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      success: true,
      user: publicUser(auth.user),
      lawyer,
      expiresAt: new Date(auth.claims.exp * 1000).toISOString()
    }));
  });
};
