// ============================================================
// Counsel Circle — Smart Authentication Modal
// Flow: Email → detect new/returning → Sign Up OR Sign In
// Verification: Phone OTP (Firebase) + Email link (Firebase)
// ============================================================
window.AuthModalComponent = {
  // State
  portal: 'client',      // 'client' | 'lawyer' | 'admin'
  step: 'email',         // 'email' | 'login' | 'register' | 'phone-otp' | 'done'
  userData: {},          // collects data across steps
  otpSent: false,
  otpTimer: 0,
  otpInterval: null,

  // ── Open modal ──────────────────────────────────────────
  normalizePortal: function (portal = 'client') {
    const raw = String(portal || 'client').toLowerCase();
    const value = raw.replace(/-(login|register)$/, '');
    return ['client', 'lawyer', 'admin'].includes(value) ? value : 'client';
  },

  open: function (portal = 'client') {
    const normalizedPortal = this.normalizePortal(portal);
    const normalizedStep = String(portal || '').toLowerCase().endsWith('-register') ? 'register' : 'email';

    this.portal = normalizedPortal;
    this.step = normalizedStep;
    this.userData = {};
    this.otpSent = false;
    if (this.otpInterval) clearInterval(this.otpInterval);
    this.render();
  },

  // ── Render dispatcher ────────────────────────────────────
  render: function () {
    const html = `
      <div class="bg-white rounded-3xl max-w-md w-full shadow-2xl border border-slate-100 overflow-hidden">
        ${this.renderHeader()}
        <div class="p-6 sm:p-8">
          ${this.renderPortalTabs()}
          ${this.renderStep()}
        </div>
      </div>`;
    window.showModal(html);
    if (window.lucide) lucide.createIcons();
  },

  // ── Header ───────────────────────────────────────────────
  renderHeader: function () {
    const labels = {
      client: { icon: '👤', title: 'Client Portal', color: 'from-brand-700 to-brand-900' },
      lawyer: { icon: '👨‍⚖️', title: 'Advocate Portal', color: 'from-emerald-700 to-emerald-900' },
      admin:  { icon: '🛡️', title: 'Admin Desk', color: 'from-slate-700 to-slate-900' }
    };
    const l = labels[this.portal];
    return `
      <div class="bg-gradient-to-r ${l.color} px-6 py-4 flex items-center justify-between">
        <div class="flex items-center gap-2.5">
          <div class="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center text-lg">${l.icon}</div>
          <div>
            <h2 class="text-sm font-bold text-white">Counsel Circle</h2>
            <p class="text-[11px] text-white/70">${esc(l.title)} · Secure Authentication</p>
          </div>
        </div>
        <button onclick="window.closeModal()" class="text-white/60 hover:text-white text-2xl leading-none">&times;</button>
      </div>`;
  },

  // ── Portal tab switcher ───────────────────────────────────
  renderPortalTabs: function () {
    const tabs = [
      { id: 'client', label: '👤 Client' },
      { id: 'lawyer', label: '⚖️ Advocate' },
      { id: 'admin',  label: '🛡️ Admin' }
    ];
    return `
      <div class="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-xl mb-6 text-[11px] font-semibold">
        ${tabs.map(t => `
          <button onclick="window.AuthModalComponent.switchPortal('${t.id}')"
            class="py-1.5 rounded-lg transition ${this.portal === t.id
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-500 hover:text-slate-800'}">
            ${t.label}
          </button>`).join('')}
      </div>`;
  },

  switchPortal: function (portal) {
    this.portal = this.normalizePortal(portal);
    this.step = 'email';
    this.userData = {};
    this.otpSent = false;
    if (this.otpInterval) clearInterval(this.otpInterval);
    this.render();
  },

  // ── Step dispatcher ──────────────────────────────────────
  renderStep: function () {
    if (this.portal === 'admin') return this.renderAdminLogin();
    switch (this.step) {
      case 'email':      return this.renderEmailStep();
      case 'login':      return this.renderLoginStep();
      case 'register':   return this.renderRegisterStep();
      case 'phone-otp':  return this.renderPhoneOtpStep();
      case 'email-code': return this.renderEmailCodeStep();
      case 'done':       return this.renderDoneStep();
      default:           return this.renderEmailStep();
    }
  },

  // ══════════════════════════════════════════════════════════
  // STEP 1 — Email (detect new vs returning)
  // ══════════════════════════════════════════════════════════
  renderEmailStep: function () {
    const isLawyer = this.portal === 'lawyer';
    return `
      <div class="space-y-5">
        <div class="text-center space-y-1">
          <h3 class="text-base font-bold text-slate-900">
            ${isLawyer ? 'Advocate Sign In / Registration' : 'Client Sign In / Sign Up'}
          </h3>
          <p class="text-xs text-slate-500">Enter your email — we'll detect if you're new or returning</p>
        </div>

        <!-- Google One-Tap -->
        <button type="button"
          onclick="window.AuthModalComponent.handleGoogleSignIn()"
          class="w-full py-2.5 px-4 bg-white hover:bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold text-slate-700 flex items-center justify-center gap-2.5 shadow-sm transition active:scale-95">
          <svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24">
            <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
            <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
            <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
            <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
          </svg>
          <span>Continue with Google</span>
        </button>

        <div class="relative text-center">
          <div class="absolute inset-0 flex items-center"><div class="w-full border-t border-slate-200"></div></div>
          <span class="relative px-3 bg-white text-[10px] font-bold uppercase tracking-wider text-slate-400">Or continue with email</span>
        </div>

        <form onsubmit="window.AuthModalComponent.checkEmail(event)" class="space-y-4 text-xs">
          <div>
            <label class="block font-semibold text-slate-700 mb-1.5">Email Address</label>
            <input type="email" id="auth-email-input"
              placeholder="your.email@example.com"
              value="${esc(this.userData.email || '')}"
              required
              class="w-full p-3 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-brand-500 focus:outline-none" />
          </div>
          <button type="submit"
            class="w-full py-3 bg-slate-900 hover:bg-brand-700 text-white font-bold rounded-xl transition active:scale-95 text-xs flex items-center justify-center gap-2">
            <span>Continue</span>
            <i data-lucide="arrow-right" class="w-3.5 h-3.5"></i>
          </button>
        </form>

        <!-- Passwordless: a 6-digit code by email -->
        <button type="button" onclick="window.AuthModalComponent.sendEmailCode('quick')"
          class="w-full py-2.5 px-4 bg-brand-50 hover:bg-brand-100 border border-brand-200 rounded-xl text-xs font-semibold text-brand-800 flex items-center justify-center gap-2 transition active:scale-95">
          <i data-lucide="mail" class="w-3.5 h-3.5"></i>
          <span>Email me a sign-in code (no password)</span>
        </button>
      </div>`;
  },

  // ══════════════════════════════════════════════════════════
  // Passwordless — 6-digit code sent by email
  // ══════════════════════════════════════════════════════════
  // mode: 'quick' = sign in / sign up with just the code (asks the name if new);
  //       'register' = verify the email of the full sign-up form, then create the account
  sendEmailCode: async function (mode) {
    if (mode) this.userData.codeMode = mode;
    const input = document.getElementById('auth-email-input');
    const email = ((input && input.value) || this.userData.email || '').trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      window.showToast('Email needed', 'Type your email address first.', 'warning');
      if (input) input.focus();
      return;
    }
    this.userData.email = email;
    // A second click while the first request is still running would be
    // refused by the server ("wait 30s") and look like a failure.
    if (this.sendingCode) return;
    this.sendingCode = true;
    let data;
    let status = 0;
    try {
      const res = await fetch('/api/auth/email-code/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email })
      });
      status = res.status;
      data = await res.json();
    } catch (e) {
      return window.showToast('Connection problem', 'Could not send the code. Try again.', 'error');
    } finally {
      this.sendingCode = false;
    }
    if (!data.success) {
      if (status === 429 && this.step === 'email-code') {
        // the earlier code is still valid: say so instead of "not sent"
        return window.showToast('Code already sent', `${data.error} The last code still works: check your inbox and spam folder.`, 'info');
      }
      return window.showToast('Code not sent', data.error || 'Please try again.', 'error');
    }

    this.step = 'email-code';
    this.userData.needsName = false;
    this.render();
    if (data.delivery === 'smtp') {
      window.showToast('📧 Code sent', `Check ${email} (and the spam folder). The code is valid for 10 minutes.`, 'success');
    } else {
      window.showToast('No email sent', 'Email is not set up on this server yet: the code is printed in the server terminal.', 'warning');
    }
    if (data.code) { // DEMO_MODE only
      const c = document.getElementById('email-code-input');
      if (c) c.value = data.code;
    }
  },

  renderEmailCodeStep: function () {
    const needsName = !!this.userData.needsName;
    const isRegister = this.userData.codeMode === 'register';
    return `
      <div class="space-y-5">
        <div class="text-center space-y-1">
          <div class="w-12 h-12 mx-auto rounded-2xl bg-brand-50 text-brand-700 flex items-center justify-center"><i data-lucide="mail-check" class="w-6 h-6"></i></div>
          <h3 class="text-base font-bold text-slate-900">${isRegister ? 'Verify your email' : 'Check your email'}</h3>
          <p class="text-xs text-slate-500">We sent a 6-digit code to <strong class="text-slate-800">${esc(this.userData.email || '')}</strong></p>
          <p class="text-[11px] text-slate-400">Not there after a minute? Check Spam or Promotions, and that the address is spelled right.</p>
        </div>
        <form onsubmit="event.preventDefault(); window.AuthModalComponent.verifyEmailCode()" class="space-y-4 text-xs">
          <div>
            <label class="block font-semibold text-slate-700 mb-1.5">Sign-in code</label>
            <input type="text" id="email-code-input" inputmode="numeric" autocomplete="one-time-code" maxlength="6"
              value="${esc(this.userData.pendingCode || '')}" placeholder="123456" required
              class="w-full p-3 border border-slate-300 rounded-xl text-center text-lg font-bold tracking-[0.5em] focus:ring-2 focus:ring-brand-500 focus:outline-none" />
          </div>
          ${needsName ? `
          <div>
            <label class="block font-semibold text-slate-700 mb-1.5">Your full name (new account)</label>
            <input type="text" id="email-code-name" maxlength="80" required placeholder="e.g. Priya Sharma"
              class="w-full p-3 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-brand-500 focus:outline-none" />
          </div>` : ''}
          <button type="submit" class="w-full py-3 bg-slate-900 hover:bg-brand-700 text-white font-bold rounded-xl transition active:scale-95 text-xs">
            ${isRegister || needsName ? 'Verify & create account' : 'Verify & continue'}
          </button>
        </form>
        <div class="flex items-center justify-between text-[11px]">
          <button type="button" onclick="window.AuthModalComponent.goBack()" class="text-slate-500 hover:text-slate-800">${isRegister ? '← Back to the form' : '← Change email'}</button>
          <button type="button" onclick="window.AuthModalComponent.sendEmailCode()" class="text-brand-700 font-semibold hover:underline">Send a new code</button>
        </div>
      </div>`;
  },

  verifyEmailCode: async function () {
    const code = (document.getElementById('email-code-input')?.value || '').replace(/\s+/g, '');
    const nameEl = document.getElementById('email-code-name');
    const name = nameEl ? nameEl.value.trim() : '';
    if (!/^\d{6}$/.test(code)) return window.showToast('Enter the code', 'The code has 6 digits.', 'warning');
    let data;
    try {
      const res = await fetch('/api/auth/email-code/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: this.userData.email, code, name: name || undefined, portal: this.portal,
          purpose: this.userData.codeMode === 'register' ? 'register' : undefined
        })
      });
      data = await res.json();
    } catch (e) {
      return window.showToast('Connection problem', 'Please try again.', 'error');
    }
    if (this.userData.codeMode === 'register') {
      if (!data.success) return window.showToast('Not verified', data.error || 'Please try again.', 'error');
      // Email proven: now create the account with the form's details
      this.userData.emailProof = data.emailProof;
      return this.completeRegistration();
    }
    if (data.needsName) {
      this.userData.needsName = true;
      this.userData.pendingCode = code;
      this.render();
      document.getElementById('email-code-name')?.focus();
      return window.showToast('Almost there', 'New here? Tell us your name to create your account.', 'info');
    }
    if (!data.success) return window.showToast('Not verified', data.error || 'Please try again.', 'error');

    this.userData.pendingCode = '';
    this.saveSession(data);
    window.closeModal();
    window.showToast(data.created ? '🎉 Account created' : '✅ Signed in', `Welcome, ${data.user?.name || 'there'}!`, 'success');
    await window.refreshData();
    this.navigateByRole(data.user?.role || this.portal);
  },

  checkEmail: async function (e) {
    e.preventDefault();
    const email = document.getElementById('auth-email-input').value.trim();
    if (!email) return;

    this.userData.email = email;

    const btn = e.target.querySelector('button[type=submit]');
    btn.textContent = 'Checking...';
    btn.disabled = true;

    try {
      const res = await fetch('/api/auth/check-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email })
      });
      const data = await res.json();

      if (data.exists) {
        // Returning user
        this.userData.existingUser = data;
        this.step = 'login';
        window.showToast('Welcome Back!', `Account found for ${data.name}. Please sign in.`, 'success');
      } else {
        // New user
        this.step = 'register';
        window.showToast('New Account', 'No account found. Let\'s create one for you!', 'info');
      }
      this.render();
    } catch (err) {
      btn.textContent = 'Continue';
      btn.disabled = false;
      window.showToast('Error', 'Could not check email. Try again.', 'error');
    }
  },

  // ══════════════════════════════════════════════════════════
  // STEP 2A — Login (returning user)
  // ══════════════════════════════════════════════════════════
  renderLoginStep: function () {
    const u = this.userData.existingUser || {};
    return `
      <div class="space-y-5">

        <!-- User identified card -->
        <div class="flex items-center gap-3 p-3 bg-slate-50 rounded-xl border border-slate-200">
          <div class="w-10 h-10 rounded-full bg-brand-600 text-white flex items-center justify-center font-bold text-sm shrink-0">
            ${esc((u.name || 'U').charAt(0).toUpperCase())}
          </div>
          <div class="flex-1 min-w-0">
            <p class="font-bold text-slate-900 text-sm truncate">${esc(u.name || 'User')}</p>
            <p class="text-xs text-slate-500 truncate">${esc(this.userData.email)}</p>
          </div>
          <span class="text-[10px] font-bold px-2 py-0.5 rounded-full ${u.role === 'lawyer' ? 'bg-emerald-100 text-emerald-800' : 'bg-brand-100 text-brand-800'}">
            ${u.role === 'lawyer' ? '⚖️ Advocate' : '👤 Client'}
          </span>
        </div>

        <!-- Verification badges -->
        <div class="flex gap-2 flex-wrap">
          <span class="text-[10px] px-2 py-0.5 rounded-full font-semibold ${u.emailVerified ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'}">
            ${u.emailVerified ? '✓' : '○'} Email Verified
          </span>
          <span class="text-[10px] px-2 py-0.5 rounded-full font-semibold ${u.googleVerified ? 'bg-blue-100 text-blue-800' : 'bg-slate-100 text-slate-500'}">
            ${u.googleVerified ? '✓' : '○'} Google ID
          </span>
        </div>

        <form onsubmit="window.AuthModalComponent.handleLogin(event)" class="space-y-4 text-xs">
          <div>
            <label class="block font-semibold text-slate-700 mb-1.5">Password</label>
            <input type="password" id="auth-password"
              placeholder="Enter your password"
              required
              class="w-full p-3 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-brand-500 focus:outline-none" />
          </div>

          <button type="submit"
            class="w-full py-3 bg-brand-700 hover:bg-brand-800 text-white font-bold rounded-xl transition active:scale-95 text-xs flex items-center justify-center gap-2">
            <i data-lucide="log-in" class="w-3.5 h-3.5"></i>
            <span>Sign In</span>
          </button>
        </form>

        <!-- Divider + OTP alternative -->
        <div class="relative text-center">
          <div class="absolute inset-0 flex items-center"><div class="w-full border-t border-slate-200"></div></div>
          <span class="relative px-3 bg-white text-[10px] font-bold uppercase tracking-wider text-slate-400">Or, no password</span>
        </div>

        <button type="button"
          onclick="window.AuthModalComponent.sendEmailCode('quick')"
          class="w-full py-2.5 border border-slate-300 hover:bg-slate-50 text-slate-700 font-semibold rounded-xl text-xs flex items-center justify-center gap-2 transition">
          <i data-lucide="mail" class="w-3.5 h-3.5"></i>
          <span>Email me a sign-in code instead</span>
        </button>

        <button type="button" onclick="window.AuthModalComponent.goBack()"
          class="w-full text-xs text-slate-400 hover:text-slate-700 text-center py-1 transition">
          ← Use different email
        </button>
      </div>`;
  },

  handleLogin: async function (e) {
    e.preventDefault();
    const password = document.getElementById('auth-password').value;
    const btn = e.target.querySelector('button[type=submit]');
    btn.innerHTML = '<span>Signing in...</span>';
    btn.disabled = true;

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: this.userData.email,
          password,
          expectedRole: this.portal === 'admin' ? 'admin' : this.portal === 'lawyer' ? 'lawyer' : undefined
        })
      });
      const data = await res.json();

      if (data.success) {
        this.saveSession(data);
        window.closeModal();
        window.showToast('✅ Signed In', `Welcome back, ${data.user.name}!`, 'success');
        await window.refreshData();
        this.navigateByRole(data.user.role);
      } else {
        btn.innerHTML = '<i data-lucide="log-in" class="w-3.5 h-3.5"></i><span>Sign In</span>';
        btn.disabled = false;
        window.showToast('Sign In Failed', data.error || 'Invalid password.', 'error');
        lucide.createIcons();
      }
    } catch (err) {
      btn.innerHTML = '<i data-lucide="log-in" class="w-3.5 h-3.5"></i><span>Sign In</span>';
      btn.disabled = false;
      window.showToast('Error', 'Network error. Try again.', 'error');
    }
  },

  goPhoneLogin: function () {
    this.step = 'phone-otp';
    this.userData.otpMode = 'login';
    this.render();
  },

  // ══════════════════════════════════════════════════════════
  // STEP 2B — Register (new user)
  // ══════════════════════════════════════════════════════════
  renderRegisterStep: function () {
    const isLawyer = this.portal === 'lawyer';
    return `
      <div class="space-y-4">
        <div class="flex items-center justify-between">
          <div>
            <h3 class="text-sm font-bold text-slate-900">Create Your Account</h3>
            <p class="text-[11px] text-slate-500">${esc(this.userData.email)}</p>
          </div>
          <span class="text-[10px] px-2 py-1 bg-blue-100 text-blue-800 rounded-full font-bold">New Account</span>
        </div>

        <!-- Verification info banner -->
        <div class="p-3 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-900 flex gap-2">
          <span class="shrink-0">📋</span>
          <span>Next, we'll <strong>email you a 6-digit code</strong> to verify your address. No SMS needed.</span>
        </div>

        <form onsubmit="window.AuthModalComponent.handleRegister(event)" class="space-y-3 text-xs">
          ${this.userData.email ? '' : `
          <div>
            <label class="block font-semibold text-slate-700 mb-1">Email Address *</label>
            <input type="email" id="reg-email" placeholder="your.email@example.com" required
              class="w-full p-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-brand-500 focus:outline-none" />
          </div>`}
          <div>
            <label class="block font-semibold text-slate-700 mb-1">Full Name *</label>
            <input type="text" id="reg-name" placeholder="${isLawyer ? 'Adv. Your Full Name' : 'Your full name'}" required
              class="w-full p-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-brand-500 focus:outline-none" />
          </div>

          <div>
            <div>
              <label class="block font-semibold text-slate-700 mb-1">City</label>
              <select id="reg-city" class="w-full p-2.5 border border-slate-300 rounded-xl bg-white focus:ring-2 focus:ring-brand-500 focus:outline-none">
                <option>Bengaluru</option>
                <option>Delhi NCR</option>
                <option>Mumbai</option>
                <option>Hyderabad</option>
                <option>Chennai</option>
                <option>Kolkata</option>
                <option>Pune</option>
              </select>
            </div>
          </div>

          ${isLawyer ? `
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block font-semibold text-slate-700 mb-1">Bar Council ID *</label>
              <input type="text" id="reg-barid" placeholder="KAR/1234/2021" required
                class="w-full p-2.5 border border-amber-300 bg-amber-50/30 rounded-xl font-mono uppercase focus:ring-2 focus:ring-amber-400 focus:outline-none" />
            </div>
            <div>
              <label class="block font-semibold text-slate-700 mb-1">Experience (years)</label>
              <input type="number" id="reg-exp" min="1" max="50" value="5"
                class="w-full p-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-brand-500 focus:outline-none" />
            </div>
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block font-semibold text-slate-700 mb-1">Practice Area</label>
              <select id="reg-category" class="w-full p-2.5 border border-slate-300 rounded-xl bg-white focus:ring-2 focus:ring-brand-500 focus:outline-none">
                <option value="tenant-disputes">Tenant & Rental Disputes</option>
                <option value="cheque-bounce">Cheque Bounce (Sec 138)</option>
                <option value="consumer-complaints">Consumer Disputes</option>
                <option value="employment-labor">Employment & Labour</option>
                <option value="property-disputes">Property & Title</option>
              </select>
            </div>
            <div>
              <label class="block font-semibold text-slate-700 mb-1">Consultation Fee (₹)</label>
              <input type="number" id="reg-fee" min="300" step="100" value="750"
                class="w-full p-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-brand-500 focus:outline-none" />
            </div>
          </div>
          <div>
            <label class="block font-semibold text-slate-700 mb-1">Courts Practicing Before</label>
            <input type="text" id="reg-courts" placeholder="e.g. High Court, City Civil Court"
              class="w-full p-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-brand-500 focus:outline-none" />
          </div>
          ` : `
          <div>
            <label class="block font-semibold text-slate-700 mb-1">Preferred Language</label>
            <select id="reg-lang" class="w-full p-2.5 border border-slate-300 rounded-xl bg-white focus:ring-2 focus:ring-brand-500 focus:outline-none">
              <option>English</option>
              <option>Hindi</option>
              <option>Kannada</option>
              <option>Tamil</option>
              <option>Telugu</option>
              <option>Marathi</option>
            </select>
          </div>
          `}

          <div>
            <label class="block font-semibold text-slate-700 mb-1">Create Password *</label>
            <input type="password" id="reg-password" placeholder="Minimum 8 characters" required minlength="8"
              class="w-full p-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-brand-500 focus:outline-none" />
          </div>

          <button type="submit"
            class="w-full py-3 ${isLawyer ? 'bg-emerald-700 hover:bg-emerald-800' : 'bg-brand-700 hover:bg-brand-800'} text-white font-bold rounded-xl transition active:scale-95 text-xs flex items-center justify-center gap-2">
            <i data-lucide="user-plus" class="w-3.5 h-3.5"></i>
            <span>${isLawyer ? 'Register as Advocate →' : 'Create Account →'}</span>
          </button>
        </form>

        <button type="button" onclick="window.AuthModalComponent.goBack()"
          class="w-full text-xs text-slate-400 hover:text-slate-700 text-center py-1 transition">
          ← Use different email
        </button>
      </div>`;
  },

  handleRegister: async function (e) {
    e.preventDefault();
    const isLawyer = this.portal === 'lawyer';

    // Opened straight from "Client Sign Up" / "Join as Advocate": the email is typed in this form
    const emailInput = document.getElementById('reg-email');
    if (emailInput) {
      const typed = emailInput.value.trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(typed)) {
        window.showToast('Email needed', 'Enter a valid email address.', 'warning');
        return;
      }
      this.userData.email = typed;
    }
    const name     = document.getElementById('reg-name').value.trim();
    const city     = document.getElementById('reg-city').value;
    const password = document.getElementById('reg-password').value;

    if (!name || !password) {
      window.showToast('Missing Fields', 'Please fill in all required fields.', 'warning');
      return;
    }
    if (password.length < 8) {
      window.showToast('Weak Password', 'Password must be at least 8 characters.', 'warning');
      return;
    }

    // Store registration data, then verify the email with a code
    this.userData = {
      ...this.userData,
      name,
      city,
      password,
      language: isLawyer ? 'English' : (document.getElementById('reg-lang')?.value || 'English'),
      ...(isLawyer ? {
        barId:    document.getElementById('reg-barid').value.trim(),
        exp:      document.getElementById('reg-exp').value,
        category: document.getElementById('reg-category').value,
        fee:      document.getElementById('reg-fee').value,
        courts:   document.getElementById('reg-courts').value,
      } : {})
    };

    if (isLawyer && !this.userData.barId) {
      window.showToast('Bar ID Required', 'Please enter your Bar Council Enrollment ID.', 'warning');
      return;
    }

    // Already registered? Say so now, instead of after the code
    try {
      const check = await (await fetch('/api/auth/check-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: this.userData.email })
      })).json();
      if (check.exists) {
        this.userData.existingUser = check;
        this.step = 'login';
        this.render();
        return window.showToast('Account exists', 'This email is already registered. Sign in with your password or an email code.', 'info');
      }
    } catch (_) { /* the server checks again when the code is entered */ }

    // Verify the email with a 6-digit code, then create the account
    this.userData.codeMode = 'register';
    await this.sendEmailCode();
  },

  // ══════════════════════════════════════════════════════════
  // STEP 3 — Phone OTP verification
  // ══════════════════════════════════════════════════════════
  renderPhoneOtpStep: function () {
    const isRegister = this.userData.otpMode === 'register';
    const phone = this.userData.phone || '';

    return `
      <div class="space-y-5">
        <div class="text-center space-y-1">
          <div class="text-3xl">📱</div>
          <h3 class="text-sm font-bold text-slate-900">Verify Mobile Number</h3>
          <p class="text-xs text-slate-500">
            ${isRegister ? 'We need to verify your phone before creating your account.' : 'Enter your registered phone to sign in.'}
          </p>
        </div>

        ${!this.otpSent ? `
        <div class="space-y-3 text-xs">
          <div>
            <label class="block font-semibold text-slate-700 mb-1.5">Mobile Number</label>
            <div class="flex gap-2">
              <span class="px-3 py-3 bg-slate-100 border border-slate-300 rounded-xl font-bold text-slate-600 text-[11px] flex items-center">+91</span>
              <input type="tel" id="otp-phone"
                placeholder="98765 43210"
                value="${esc((this.userData.phone || '').replace('+91','').trim())}"
                maxlength="10"
                class="flex-1 p-3 border border-slate-300 rounded-xl focus:ring-2 focus:ring-brand-500 focus:outline-none" />
            </div>
          </div>
          <button type="button" onclick="window.AuthModalComponent.sendPhoneOtp()"
            class="w-full py-3 bg-brand-700 hover:bg-brand-800 text-white font-bold rounded-xl transition active:scale-95 text-xs flex items-center justify-center gap-2">
            <i data-lucide="send" class="w-3.5 h-3.5"></i>
            <span>Send OTP via SMS</span>
          </button>
        </div>
        ` : `
        <div class="space-y-4 text-xs">
          <div class="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-900 text-[11px] flex items-center justify-between">
            <span class="flex items-center gap-1.5 font-semibold">
              <i data-lucide="check-circle" class="w-3.5 h-3.5 text-emerald-600"></i>
              OTP sent to ${esc(this.userData.phone)}
            </span>
            <span class="text-slate-400 font-mono" id="otp-timer-display">Valid 5 min</span>
          </div>

          <div>
            <div class="flex justify-between items-center mb-1.5">
              <label class="font-semibold text-slate-700">Enter 6-digit OTP</label>
              <button type="button" onclick="window.AuthModalComponent.resendOtp()"
                class="text-[10px] text-brand-600 hover:underline font-semibold">Resend</button>
            </div>
            <input type="text" id="otp-code"
              placeholder="• • • • • •"
              maxlength="6"
              class="w-full p-3 text-center tracking-[0.5em] text-xl font-mono font-bold border-2 border-brand-400 rounded-xl focus:ring-2 focus:ring-brand-500 focus:outline-none bg-brand-50/20" />
          </div>

          <button type="button" onclick="window.AuthModalComponent.verifyPhoneOtp()"
            class="w-full py-3 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-xl transition active:scale-95 text-xs flex items-center justify-center gap-2">
            <i data-lucide="shield-check" class="w-3.5 h-3.5"></i>
            <span>Verify & ${this.userData.otpMode === 'register' ? 'Create Account' : 'Sign In'}</span>
          </button>
        </div>
        `}

        <button type="button" onclick="window.AuthModalComponent.goBack()"
          class="w-full text-xs text-slate-400 hover:text-slate-700 text-center py-1 transition">
          ← Go back
        </button>
      </div>`;
  },

  sendPhoneOtp: async function () {
    const phoneInput = document.getElementById('otp-phone');
    const raw = phoneInput ? phoneInput.value.replace(/\D/g,'') : '';
    if (raw.length < 10) {
      window.showToast('Invalid Number', 'Enter a valid 10-digit number.', 'warning');
      return;
    }
    const fullPhone = '+91' + raw;
    this.userData.phone = fullPhone;

    // ── Try real Firebase first ──
    window.lastFirebaseSmsError = null;
    if (window.firebaseSendOtp) {
      const sent = await window.firebaseSendOtp(fullPhone);
      if (sent) {
        this.otpSent = true;
        this.render();
        this.startOtpTimer();
        return;
      }
    }

    // ── fallback: server mock OTP if Firebase SMS is unavailable or blocked ──
    const res = await fetch('/api/auth/otp/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: fullPhone })
    });
    const data = await res.json();
    const smsProblem = window.lastFirebaseSmsError || 'SMS is not available.';
    if (data.success && data.delivery === 'server-console' && !data.otp) {
      // Development only: no SMS left the server, so do not pretend one did
      this.otpSent = true;
      this.render();
      this.startOtpTimer();
      window.showToast('No SMS sent', `${smsProblem} For local testing, the code is printed in the terminal running the server.`, 'warning');
    } else if (data.success) {
      this.otpSent = true;
      this.render();
      this.startOtpTimer();
      if (data.otp) {
        // Server only includes the code when DEMO_MODE=true (local demos)
        window.showToast('📱 OTP Sent', `Demo OTP: ${data.otp}`, 'info');
        setTimeout(() => {
          const c = document.getElementById('otp-code');
          if (c) { c.value = data.otp; c.focus(); }
        }, 400);
      } else {
        window.showToast('📱 OTP Sent', `Enter the 6-digit code sent to ${fullPhone}.`, 'info');
      }
    } else {
      window.showToast('SMS not sent', `${smsProblem} ${data.error || ''}`.trim(), 'error');
    }
  },

  resendOtp: function () {
    this.otpSent = false;
    if (this.otpInterval) clearInterval(this.otpInterval);
    this.render();
  },

  startOtpTimer: function () {
    let seconds = 300;
    if (this.otpInterval) clearInterval(this.otpInterval);
    this.otpInterval = setInterval(() => {
      seconds--;
      const el = document.getElementById('otp-timer-display');
      if (el) {
        const m = Math.floor(seconds / 60);
        const s = seconds % 60;
        el.textContent = `${m}:${s.toString().padStart(2,'0')} left`;
      }
      if (seconds <= 0) clearInterval(this.otpInterval);
    }, 1000);
  },

  verifyPhoneOtp: async function () {
    const code = (document.getElementById('otp-code')?.value || '').trim();
    if (!code) {
      window.showToast('Enter OTP', 'Please enter the SMS code.', 'warning');
      return;
    }

    const isRegister = this.userData.otpMode === 'register';

    // ── Real Firebase OTP ──
    if (window.firebaseVerifyOtp && isRegister) {
      const ok = await this.verifyFirebaseOtpAndRegister(code);
      if (ok) return;
    }

    // ── Fallback: mock server verify if Firebase OTP is rejected or unavailable ──
    const res = await fetch('/api/auth/otp/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: this.userData.phone, otp: code, role: this.portal })
    });
    const data = await res.json();

    if (data.success) {
      if (isRegister) {
        // Phone verified — now complete registration
        await this.completeRegistration(true);
      } else {
        this.saveSession(data);
        window.closeModal();
        window.showToast('✅ Phone Verified & Signed In', `Welcome, ${data.user?.name || 'User'}!`, 'success');
        await window.refreshData();
        this.navigateByRole(data.user?.role || this.portal);
      }
    } else {
      window.showToast('Wrong OTP', data.error || 'Invalid code. Try again.', 'error');
    }
  },

  verifyFirebaseOtpAndRegister: async function (code) {
    // Let Firebase verify the phone, then register with its signed proof
    // (this used to read window._confirmationResult, which never existed)
    if (!window.firebaseConfirmOtpForRegistration) return false;
    try {
      window.showToast('Verifying...', 'Checking OTP with Firebase...', 'info');
      this.userData.firebasePhoneToken = await window.firebaseConfirmOtpForRegistration(code);
      // Phone verified by Firebase ✅ — the server re-checks the token
      await this.completeRegistration(true);
      return true;
    } catch (err) {
      if (err.code === 'auth/no-confirmation') return false; // OTP came from our server, not Firebase
      const msg = err.code === 'auth/invalid-verification-code' ? 'Incorrect OTP.' :
                  err.code === 'auth/code-expired' ? 'OTP expired. Request a new one.' :
                  err.message;
      window.showToast('OTP Failed', msg, 'error');
      return false;
    }
  },

  // ── Complete registration after phone is verified ──
  completeRegistration: async function (phoneVerified = false) {
    const isLawyer = this.portal === 'lawyer';
    const u = this.userData;

    const endpoint = isLawyer ? '/api/auth/register-lawyer' : '/api/auth/register-client';
    const payload = isLawyer ? {
      name: u.name, email: u.email, phone: u.phone || undefined, password: u.password, emailProof: u.emailProof,
      city: u.city, barId: u.barId, experienceYears: u.exp,
      categories: [u.category], consultationFee: u.fee,
      courts: (u.courts || '').split(',').map(c => c.trim()),
      languages: ['English', 'Hindi'],
      phoneVerified
    } : {
      name: u.name, email: u.email, phone: u.phone || undefined, password: u.password, emailProof: u.emailProof,
      city: u.city, language: u.language,
      // The server sets phoneVerified only if this Firebase token proves the number
      ...(u.firebasePhoneToken ? { firebaseIdToken: u.firebasePhoneToken } : {})
    };

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();

    if (data.success) {
      // Send Firebase email verification if Firebase is loaded
      if (window.firebase && window.firebase.auth && window.firebase.auth().currentUser) {
        try {
          await window.firebase.auth().currentUser.sendEmailVerification();
          window.showToast('📧 Verify Email', 'A verification link has been sent to your email. Please click it to activate your account.', 'info');
        } catch (err) {}
      }

      this.saveSession(data);
      this.step = 'done';
      this.userData.registeredUser = data.user;
      this.render();
    } else {
      window.showToast('Registration Failed', data.error || 'Could not create account.', 'error');
    }
  },

  // ══════════════════════════════════════════════════════════
  // STEP 4 — Success screen after signup
  // ══════════════════════════════════════════════════════════
  renderDoneStep: function () {
    const u = this.userData.registeredUser || {};
    const isLawyer = this.portal === 'lawyer';
    return `
      <div class="space-y-5 text-center">
        <div class="w-16 h-16 bg-emerald-100 rounded-full flex items-center justify-center mx-auto text-3xl">
          🎉
        </div>
        <div>
          <h3 class="text-base font-bold text-slate-900">Account Created!</h3>
          <p class="text-xs text-slate-500 mt-1">Welcome to Counsel Circle, ${esc(u.name || 'User')}</p>
        </div>

        <div class="text-left space-y-2 text-xs">
          <div class="flex items-center gap-2 p-2.5 bg-emerald-50 rounded-xl border border-emerald-200">
            <i data-lucide="check-circle" class="w-4 h-4 text-emerald-600 shrink-0"></i>
            <span class="text-emerald-900 font-semibold">✅ Phone number verified</span>
          </div>
          <div class="flex items-center gap-2 p-2.5 bg-amber-50 rounded-xl border border-amber-200">
            <i data-lucide="mail" class="w-4 h-4 text-amber-600 shrink-0"></i>
            <span class="text-amber-900">📧 Check <strong>${esc(this.userData.email)}</strong> for verification link</span>
          </div>
          ${isLawyer ? `
          <div class="flex items-center gap-2 p-2.5 bg-slate-50 rounded-xl border border-slate-200">
            <i data-lucide="clock" class="w-4 h-4 text-slate-500 shrink-0"></i>
            <span class="text-slate-700">Bar Council ID under review by Admin desk</span>
          </div>` : ''}
        </div>

        <button type="button"
          onclick="window.AuthModalComponent.goDashboard()"
          class="w-full py-3 bg-brand-700 hover:bg-brand-800 text-white font-bold rounded-xl transition active:scale-95 text-xs">
          Go to My Dashboard →
        </button>
      </div>`;
  },

  goDashboard: async function () {
    window.closeModal();
    await window.refreshData();
    const role = this.userData.registeredUser?.role || this.portal;
    this.navigateByRole(role);
  },

  // ══════════════════════════════════════════════════════════
  // ADMIN LOGIN (no signup ever)
  // ══════════════════════════════════════════════════════════
  renderAdminLogin: function () {
    return `
      <div class="space-y-5">
        <div class="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 text-[11px] flex gap-2">
          <i data-lucide="lock" class="w-4 h-4 text-amber-700 shrink-0"></i>
          <div><strong>Owner-Only Portal:</strong> Public sign-up is permanently disabled. Only the platform owner can access this desk.</div>
        </div>

        <form onsubmit="window.AuthModalComponent.handleAdminLogin(event)" class="space-y-4 text-xs">
          <div>
            <label class="block font-semibold text-slate-700 mb-1.5">Admin ID / Username</label>
            <input type="text" id="admin-email" placeholder="Admin ID or email" autocomplete="username" required
              class="w-full p-3 border border-slate-300 rounded-xl focus:ring-2 focus:ring-amber-400 focus:outline-none" />
          </div>
          <div>
            <label class="block font-semibold text-slate-700 mb-1.5">Password</label>
            <input type="password" id="admin-password" placeholder="••••••••" required
              class="w-full p-3 border border-slate-300 rounded-xl focus:ring-2 focus:ring-amber-400 focus:outline-none" />
          </div>
          <button type="submit"
            class="w-full py-3 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl transition active:scale-95 text-xs flex items-center justify-center gap-2">
            <i data-lucide="shield" class="w-4 h-4 text-amber-400"></i>
            <span>Enter Compliance Desk</span>
          </button>
        </form>
      </div>`;
  },

  handleAdminLogin: async function (e) {
    e.preventDefault();
    const email    = document.getElementById('admin-email').value;
    const password = document.getElementById('admin-password').value;
    const btn = e.target.querySelector('button[type=submit]');
    btn.textContent = 'Verifying...';
    btn.disabled = true;

    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, expectedRole: 'admin' })
    });
    const data = await res.json();

    if (data.success) {
      this.saveSession(data);
      window.closeModal();
      window.showToast('✅ Admin Authorized', 'Compliance desk access granted.', 'success');
      await window.refreshData();
      window.navigate('admin-portal');
    } else {
      btn.innerHTML = '<i data-lucide="shield" class="w-4 h-4 text-amber-400"></i><span>Enter Compliance Desk</span>';
      btn.disabled = false;
      window.showToast('Access Denied', data.error || 'Invalid credentials.', 'error');
      lucide.createIcons();
    }
  },

  // ══════════════════════════════════════════════════════════
  // GOOGLE SIGN-IN
  // ══════════════════════════════════════════════════════════
  handleGoogleSignIn: async function () {
    // Real Firebase Google popup
    if (window.firebaseGoogleSignIn) {
      await window.firebaseGoogleSignIn(this.portal);
      return;
    }

    // Fallback demo picker
    this.showGooglePicker();
  },

  showGooglePicker: function () {
    const role = this.portal;
    const demoAccounts = [
      { name: 'Priya Sharma', email: 'priya.sharma@gmail.com' },
      { name: 'Arjun Mehta', email: 'arjun.mehta@gmail.com' }
    ];
    const html = `
      <div class="bg-white rounded-3xl max-w-sm w-full p-6 space-y-4 shadow-2xl border border-slate-200">
        <div class="flex items-center justify-between border-b pb-3">
          <div class="flex items-center gap-2">
            <svg class="w-5 h-5" viewBox="0 0 24 24">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
            </svg>
            <span class="text-xs font-bold text-slate-800">Sign in with Google</span>
          </div>
          <button onclick="window.AuthModalComponent.render()" class="text-slate-400 hover:text-slate-600 text-lg">&times;</button>
        </div>
        <p class="text-[11px] text-slate-500 text-center">Choose an account to continue to Counsel Circle</p>
        <div class="space-y-2 text-xs">
          ${demoAccounts.map(a => `
            <button type="button"
              onclick="window.AuthModalComponent.executeGoogleLogin(${jsArg(a.name)},${jsArg(a.email)},'${role}')"
              class="w-full p-3 rounded-2xl border border-slate-200 hover:bg-slate-50 flex items-center gap-3 transition text-left">
              <div class="w-9 h-9 rounded-full bg-brand-600 text-white flex items-center justify-center font-bold shrink-0">
                ${esc(a.name.charAt(0))}
              </div>
              <div class="flex-1 min-w-0">
                <span class="font-bold text-slate-900 block truncate">${esc(a.name)}</span>
                <span class="text-slate-500 text-[11px] block truncate">${esc(a.email)}</span>
              </div>
              <i data-lucide="chevron-right" class="w-4 h-4 text-slate-400"></i>
            </button>`).join('')}
        </div>
        <p class="text-[10px] text-slate-400 text-center">Counsel Circle will access your name and email from Google</p>
      </div>`;
    window.showModal(html);
    lucide.createIcons();
  },

  executeGoogleLogin: async function (name, email, role) {
    window.showToast('Signing in with Google...', '', 'info');
    const res = await fetch('/api/auth/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, role: role || 'client', googleId: `goog_${Date.now()}` })
    });
    const data = await res.json();
    if (data.success) {
      this.saveSession(data);
      window.closeModal();
      window.showToast('✅ Google Sign-In', `Signed in as ${name}`, 'success');
      await window.refreshData();
      this.navigateByRole(data.user.role);
    } else {
      window.showToast('Google Error', data.error || 'Failed.', 'error');
    }
  },

  // ══════════════════════════════════════════════════════════
  // HELPERS
  // ══════════════════════════════════════════════════════════
  saveSession: function (data) {
    window.AppState.currentUserId   = data.user?.id;
    window.AppState.currentUserRole = data.user?.role || this.portal;
    window.AppState.sessionToken    = data.token;
    localStorage.setItem('counsel_circle_session', JSON.stringify({
      token:  data.token,
      user:   data.user,
      role:   data.user?.role || this.portal,
      lawyer: data.lawyer || null
    }));
  },

  navigateByRole: function (role) {
    if (role === 'admin')  return window.navigate('admin-portal');
    if (role === 'lawyer') return window.navigate('lawyer-portal');
    return window.navigate('client-portal');
  },

  goBack: function () {
    if (this.step === 'email-code' && this.userData.codeMode === 'register') {
      this.step = 'register';
      return this.render();
    }
    if (this.step === 'phone-otp' && this.userData.otpMode === 'register') {
      this.step = 'register';
    } else if (this.step === 'phone-otp' && this.userData.otpMode === 'login') {
      this.step = 'login';
    } else {
      this.step = 'email';
    }
    if (this.otpInterval) clearInterval(this.otpInterval);
    this.otpSent = false;
    this.render();
  },

  logout: async function () {
    // Also sign out of Firebase if loaded
    if (window.firebase && window.firebase.auth) {
      try { window.firebase.auth().signOut(); } catch(e) {}
    }
    // JWTs are stateless: "logging out" = the browser forgets the token.
    // (Server-side revocation would need a deny-list of token ids: future work.)
    window.clearSession();
    window.AppState.activeCaseId = null;
    // Reload as a guest so the previous user's cases/messages leave memory
    await window.refreshData();
    window.showToast('Signed Out', 'You have been signed out.', 'info');
    window.navigate('landing');
  }
};
