// ============================================================
// Counsel Circle — Firebase Authentication Module
// Replace FIREBASE_CONFIG below with your project's config
// ============================================================

// ✅ Firebase Config — counsel-circle project
const FIREBASE_CONFIG = {
  apiKey: "AIzaSyBhVpANCMtRKYg9XjfB_G53LekW8zIwAT8",
  authDomain: "counsel-circle.firebaseapp.com",
  projectId: "counsel-circle",
  storageBucket: "counsel-circle.firebasestorage.app",
  messagingSenderId: "45407839365",
  appId: "1:45407839365:web:4bdc7d91f2a3e3113f75ec",
  measurementId: "G-169XEX0ET6"
};

// --- Firebase SDK loaded via CDN in index.html ---
// Initialise only once
let _firebaseApp = null;
let _auth = null;

function getFirebaseAuth() {
  if (_auth) return _auth;
  if (typeof firebase === 'undefined') {
    console.warn('Firebase SDK not loaded yet');
    return null;
  }
  if (!_firebaseApp) {
    _firebaseApp = firebase.apps.length
      ? firebase.app()
      : firebase.initializeApp(FIREBASE_CONFIG);
    // Init analytics if available
    if (firebase.analytics) {
      try { firebase.analytics(); } catch(e) {}
    }
  }
  _auth = firebase.auth();
  // Use localhost for development
  _auth.useDeviceLanguage();
  return _auth;
}

// ============================================================
// 1. GOOGLE SIGN-IN  (real Firebase popup)
// ============================================================
window.firebaseGoogleSignIn = async function(role) {
  const auth = getFirebaseAuth();
  if (!auth) { alert('Firebase not loaded'); return; }

  const provider = new firebase.auth.GoogleAuthProvider();
  provider.addScope('profile');
  provider.addScope('email');

  try {
    window.showToast('Google Sign-In', 'Opening Google authentication…', 'info');
    const result = await auth.signInWithPopup(provider);
    const user   = result.user;
    const idToken = await user.getIdToken();

    // Send ONLY the Google-signed ID token. The server verifies its signature and
    // reads the email/name from it; anything else we sent could be faked.
    const res = await fetch('/api/auth/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idToken,
        role: role || 'client'   // only used when creating a new client/lawyer account
      })
    });
    const data = await res.json();

    if (data.success) {
      window.AppState.currentUserId   = data.user.id;
      window.AppState.currentUserRole = data.user.role;
      window.AppState.sessionToken    = data.token;
      localStorage.setItem('counsel_circle_session', JSON.stringify({
        token:  data.token,
        user:   data.user,
        role:   data.user.role,
        lawyer: data.lawyer || null
      }));
      window.closeModal();
      window.showToast('✅ Google Verified', `Signed in as ${user.displayName}`, 'success');
      await window.refreshData();
      window.navigate(data.user.role === 'lawyer' ? 'lawyer-portal' : 'client-portal');
    } else {
      window.showToast('Sign-In Error', data.error || 'Google auth failed.', 'error');
    }
  } catch (err) {
    console.error('Google sign-in error:', err);
    if (err.code === 'auth/popup-closed-by-user') {
      window.showToast('Cancelled', 'Google sign-in was cancelled.', 'warning');
    } else {
      window.showToast('Google Error', err.message || 'Authentication failed.', 'error');
    }
  }
};

// ============================================================
// 2. PHONE OTP  (real Firebase SMS)
// ============================================================

// reCAPTCHA verifier (invisible) — attached once
let _recaptchaVerifier = null;
let _confirmationResult = null;

window.firebaseInitRecaptcha = function() {
  if (_recaptchaVerifier) return;
  const auth = getFirebaseAuth();
  if (!auth) return;
  _recaptchaVerifier = new firebase.auth.RecaptchaVerifier('recaptcha-container', {
    size: 'invisible',
    callback: () => {}
  });
};

// Firebase's SMS errors in plain words. Most mean the Firebase project is
// not set up for phone sign-in yet, which only its owner can fix in the
// Firebase console.
window.explainFirebaseSmsError = function(err) {
  const code = (err && err.code) || '';
  const msg = (err && err.message) || '';
  if (code === 'auth/operation-not-allowed' && /region/i.test(msg)) {
    return 'SMS to this country is not enabled for this app yet (Firebase SMS region policy).';
  }
  if (code === 'auth/operation-not-allowed') return 'Phone sign-in is not enabled for this app yet.';
  if (code === 'auth/billing-not-enabled') return 'SMS sending is not set up for this app yet (Firebase billing).';
  if (code === 'auth/invalid-phone-number') return 'That phone number is not valid.';
  if (code === 'auth/too-many-requests' || code === 'auth/quota-exceeded') return 'Too many SMS requests. Please wait a while and try again.';
  if (code === 'auth/captcha-check-failed' || code === 'auth/invalid-app-credential') return 'The security check failed. Reload the page and try again.';
  if (code === 'auth/unauthorized-domain') return 'SMS sign-in is not allowed from this web address.';
  return msg || 'Could not send the SMS.';
};

window.firebaseSendOtp = async function(phone) {
  const auth = getFirebaseAuth();
  if (!auth) { alert('Firebase not loaded'); return false; }

  // Normalise to E.164
  let e164 = phone.replace(/\s+/g, '');
  if (!e164.startsWith('+')) e164 = '+91' + e164.replace(/^0/, '');

  try {
    window.firebaseInitRecaptcha();
    window.showToast('📱 Sending OTP', `Dispatching SMS to ${e164}…`, 'info');
    _confirmationResult = await auth.signInWithPhoneNumber(e164, _recaptchaVerifier);
    window.showToast('✅ OTP Sent', 'Check your SMS inbox. Code valid for 2 minutes.', 'success');
    return true;
  } catch (err) {
    console.error('Send OTP error:', err.code, err.message);
    // Reset reCAPTCHA so user can retry
    if (_recaptchaVerifier) _recaptchaVerifier.render().then(id => grecaptcha.reset(id)).catch(() => {});
    window.lastFirebaseSmsError = window.explainFirebaseSmsError(err);
    return false;
  }
};

window.firebaseVerifyOtp = async function(code, role) {
  if (!_confirmationResult) {
    window.showToast('Session Expired', 'Please request a new OTP.', 'warning');
    return false;
  }

  try {
    window.showToast('Verifying OTP', 'Checking code with Firebase…', 'info');
    const result = await _confirmationResult.confirm(code);
    const user   = result.user;
    const phone  = user.phoneNumber;
    // Proof for the server: a Google-signed token containing this phone number
    const firebaseIdToken = await user.getIdToken();

    // Notify backend
    const res = await fetch('/api/auth/otp/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, role, firebaseIdToken })
    });
    const data = await res.json();

    if (data.success) {
      window.AppState.currentUserId   = data.user.id;
      window.AppState.currentUserRole = data.user.role;
      window.AppState.sessionToken    = data.token;
      localStorage.setItem('counsel_circle_session', JSON.stringify({
        token:  data.token,
        user:   data.user,
        role:   data.user.role,
        lawyer: data.lawyer || null
      }));
      window.closeModal();
      window.showToast('✅ Phone Verified', `Logged in as ${data.user.name || phone}`, 'success');
      await window.refreshData();
      window.navigate(data.user.role === 'lawyer' ? 'lawyer-portal' : 'client-portal');
      return true;
    } else {
      window.showToast('Verification Error', data.error || 'OTP check failed.', 'error');
      return false;
    }
  } catch (err) {
    console.error('Verify OTP error:', err);
    if (err.code === 'auth/invalid-verification-code') {
      window.showToast('Wrong Code', 'The OTP you entered is incorrect.', 'error');
    } else if (err.code === 'auth/code-expired') {
      window.showToast('Code Expired', 'Please request a new OTP.', 'warning');
    } else {
      window.showToast('OTP Error', err.message || 'Verification failed.', 'error');
    }
    return false;
  }
};

// Confirm an SMS code for REGISTRATION and return the Firebase ID token
// (the server checks it before marking the phone as verified).
window.firebaseConfirmOtpForRegistration = async function(code) {
  if (!_confirmationResult) {
    const err = new Error('Please request a new OTP.');
    err.code = 'auth/no-confirmation';
    throw err;
  }
  const result = await _confirmationResult.confirm(code);
  return result.user.getIdToken();
};

// ============================================================
// 3. Firebase Auth State Observer (auto-restore session)
// ============================================================
window.firebaseWatchAuth = function() {
  const auth = getFirebaseAuth();
  if (!auth) return;
  auth.onAuthStateChanged(user => {
    if (!user) return; // Not signed in via Firebase — session may be from email/password
    // Keep AppState in sync if user signed in with Firebase
    if (!window.AppState.currentUserId) {
      // Minimal state restore so navbar shows correctly
      window.AppState.firebaseUser = {
        uid:   user.uid,
        name:  user.displayName,
        email: user.email,
        phone: user.phoneNumber,
        photo: user.photoURL
      };
    }
  });
};

console.log('✅ Firebase Auth module loaded (counsel-circle)');
