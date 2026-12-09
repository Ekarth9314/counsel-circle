// ============================================================
// Counsel Circle — Lex AI Legal Chatbot Widget
// Powered by Google Gemini API
// ============================================================
window.LexChatbot = {
  isOpen: false,
  isTyping: false,
  history: [],       // { role: 'user'|'ai', text: '...' }
  caseAnalysis: null,
  unread: 0,

  // ── Bootstrap: inject widget into DOM ───────────────────
  init: function () {
    if (document.getElementById('lex-chatbot')) return;

    const wrapper = document.createElement('div');
    wrapper.id = 'lex-chatbot';
    wrapper.innerHTML = `
      <!-- Floating Button -->
      <button id="lex-toggle-btn"
        onclick="window.LexChatbot.toggle()"
        title="Chat with Lex — AI Legal Assistant"
        style="
          position:fixed; bottom:24px; right:24px; z-index:9999;
          width:60px; height:60px; border-radius:50%;
          background:linear-gradient(135deg,#1d4ed8,#1e3a8a);
          color:#fff; border:none; cursor:pointer;
          box-shadow:0 8px 25px rgba(29,78,216,0.5);
          display:flex; align-items:center; justify-content:center;
          font-size:26px; transition:transform 0.2s, box-shadow 0.2s;
        "
        onmouseover="this.style.transform='scale(1.1)'"
        onmouseout="this.style.transform='scale(1)'"
      >
        ⚖️
        <span id="lex-unread-badge" style="
          display:none; position:absolute; top:-4px; right:-4px;
          background:#ef4444; color:#fff; border-radius:50%;
          width:20px; height:20px; font-size:11px; font-weight:700;
          align-items:center; justify-content:center;
        ">0</span>
      </button>

      <!-- Chat Panel -->
      <div id="lex-panel" style="
        display:none; position:fixed; bottom:96px; right:24px; z-index:9998;
        width:370px; max-height:580px; border-radius:20px;
        background:#fff; box-shadow:0 20px 60px rgba(0,0,0,0.18);
        border:1px solid #e2e8f0; overflow:hidden;
        flex-direction:column; font-family:inherit;
      ">
        <!-- Header -->
        <div style="background:linear-gradient(135deg,#1d4ed8,#1e3a8a);padding:14px 16px;display:flex;align-items:center;gap:10px;">
          <div style="width:38px;height:38px;border-radius:50%;background:rgba(255,255,255,0.15);display:flex;align-items:center;justify-content:center;font-size:20px;flex-shrink:0;">⚖️</div>
          <div style="flex:1">
            <div style="color:#fff;font-weight:700;font-size:14px;">Lex — AI Legal Assistant</div>
            <div style="color:rgba(255,255,255,0.7);font-size:11px;display:flex;align-items:center;gap:4px;">
              <span style="width:7px;height:7px;border-radius:50%;background:#34d399;display:inline-block;"></span>
              Online · Powered by Gemini AI
            </div>
          </div>
          <div style="display:flex;gap:6px;">
            <button onclick="window.LexChatbot.clearChat()" title="Clear chat" style="background:rgba(255,255,255,0.15);border:none;color:#fff;cursor:pointer;width:28px;height:28px;border-radius:8px;font-size:14px;display:flex;align-items:center;justify-content:center;">🗑</button>
            <button onclick="window.LexChatbot.toggle()" style="background:rgba(255,255,255,0.15);border:none;color:#fff;cursor:pointer;width:28px;height:28px;border-radius:8px;font-size:16px;display:flex;align-items:center;justify-content:center;">&times;</button>
          </div>
        </div>

        <!-- Messages Area -->
        <div id="lex-messages" style="flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:10px;max-height:360px;scroll-behavior:smooth;background:#f8fafc;"></div>

        <!-- Case Analysis Banner -->
        <div id="lex-case-banner" style="display:none;margin:0 12px 8px;border-radius:12px;background:linear-gradient(135deg,#ecfdf5,#d1fae5);border:1px solid #6ee7b7;padding:10px 12px;">
          <div style="font-size:11px;font-weight:700;color:#065f46;margin-bottom:4px;">✅ Case Categorized by AI</div>
          <div id="lex-case-info" style="font-size:12px;color:#047857;"></div>
          <button onclick="window.LexChatbot.goToMatch()" style="margin-top:8px;width:100%;padding:8px;background:#059669;color:#fff;border:none;border-radius:8px;font-weight:700;font-size:12px;cursor:pointer;">
            🔍 Find Verified Advocates for My Case
          </button>
        </div>

        <!-- Quick Start Suggestions -->
        <div id="lex-suggestions" style="padding:0 12px 8px;display:flex;flex-wrap:wrap;gap:6px;">
          <span style="font-size:10px;color:#94a3b8;width:100%;font-weight:600;text-transform:uppercase;letter-spacing:0.05em;">Quick Start:</span>
          <button onclick="window.LexChatbot.sendSuggestion('My landlord is not returning my security deposit')" style="padding:5px 10px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:20px;font-size:11px;color:#1d4ed8;cursor:pointer;font-weight:600;">🏠 Deposit not returned</button>
          <button onclick="window.LexChatbot.sendSuggestion('My cheque bounced, what should I do?')" style="padding:5px 10px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:20px;font-size:11px;color:#1d4ed8;cursor:pointer;font-weight:600;">💳 Cheque bounced</button>
          <button onclick="window.LexChatbot.sendSuggestion('I was fired from my job without notice')" style="padding:5px 10px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:20px;font-size:11px;color:#1d4ed8;cursor:pointer;font-weight:600;">💼 Job termination</button>
          <button onclick="window.LexChatbot.sendSuggestion('Builder delayed my flat possession by 2 years')" style="padding:5px 10px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:20px;font-size:11px;color:#1d4ed8;cursor:pointer;font-weight:600;">🏗️ Builder delay</button>
          <button onclick="window.LexChatbot.sendSuggestion('I want to file a consumer complaint')" style="padding:5px 10px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:20px;font-size:11px;color:#1d4ed8;cursor:pointer;font-weight:600;">🛒 Consumer complaint</button>
        </div>

        <!-- Input Bar -->
        <div style="padding:10px 12px;border-top:1px solid #e2e8f0;background:#fff;display:flex;gap:8px;align-items:center;">
          <input id="lex-input" type="text" placeholder="Describe your legal issue..."
            onkeydown="if(event.key==='Enter'){event.preventDefault();window.LexChatbot.send();}"
            style="flex:1;padding:10px 12px;border:1.5px solid #e2e8f0;border-radius:12px;font-size:12px;outline:none;font-family:inherit;"
            onfocus="this.style.borderColor='#1d4ed8'" onblur="this.style.borderColor='#e2e8f0'"
          />
          <button onclick="window.LexChatbot.send()" style="width:40px;height:40px;border-radius:12px;background:linear-gradient(135deg,#1d4ed8,#1e3a8a);border:none;color:#fff;cursor:pointer;font-size:16px;display:flex;align-items:center;justify-content:center;flex-shrink:0;">➤</button>
        </div>

        <!-- Gemini Key Banner -->
        <div id="lex-key-banner" style="display:none;padding:7px 12px;background:#fffbeb;border-top:1px solid #fde68a;font-size:10px;color:#92400e;text-align:center;">
          ⚡ Smart fallback mode active.
          <a href="#" onclick="window.LexChatbot.showKeySetup();return false;" style="color:#b45309;font-weight:700;">Add Gemini API key for full AI power →</a>
        </div>
      </div>

      <!-- Key Setup Modal -->
      <div id="lex-key-modal" style="display:none;position:fixed;inset:0;z-index:10000;background:rgba(15,23,42,0.6);align-items:center;justify-content:center;">
        <div style="background:#fff;border-radius:20px;padding:24px;max-width:380px;width:90%;box-shadow:0 25px 60px rgba(0,0,0,0.3);">
          <h3 style="font-size:16px;font-weight:700;color:#1e293b;margin:0 0 6px;">🔑 Add Gemini API Key</h3>
          <p style="font-size:12px;color:#64748b;margin:0 0 14px;">
            Get a <strong>free key</strong> from
            <a href="https://aistudio.google.com/app/apikey" target="_blank" style="color:#1d4ed8;">aistudio.google.com</a>
            — no credit card needed. 1 million tokens/day free.
          </p>
          <input id="lex-key-input" type="text" placeholder="AIzaSy..."
            style="width:100%;padding:10px 12px;border:1.5px solid #e2e8f0;border-radius:10px;font-size:12px;font-family:monospace;box-sizing:border-box;outline:none;"
            onfocus="this.style.borderColor='#1d4ed8'" onblur="this.style.borderColor='#e2e8f0'"
          />
          <div style="display:flex;gap:8px;margin-top:12px;">
            <button onclick="window.LexChatbot.saveApiKey()" style="flex:1;padding:10px;background:#1d4ed8;color:#fff;border:none;border-radius:10px;font-weight:700;font-size:12px;cursor:pointer;">Save & Activate AI</button>
            <button onclick="document.getElementById('lex-key-modal').style.display='none'" style="padding:10px 16px;background:#f1f5f9;color:#64748b;border:none;border-radius:10px;font-size:12px;cursor:pointer;">Cancel</button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(wrapper);

    // Greeting after short delay
    setTimeout(() => {
      window.LexChatbot.addMessage('ai',
        "👋 Hi! I'm **Lex**, your AI legal assistant at Counsel Circle.\n\nTell me about your legal issue — I'll categorize your case and help you find the right verified advocate."
      );
    }, 800);

    // Check if Gemini key is configured
    setTimeout(() => {
      fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: '__status__', history: [] })
      }).then(r => r.json()).then(d => {
        const keyBanner = document.getElementById('lex-key-banner');
        if (keyBanner && d.mode === 'fallback') keyBanner.style.display = 'block';
      }).catch(() => {});
    }, 1500);
  },

  toggle: function () {
    this.isOpen = !this.isOpen;
    const panel = document.getElementById('lex-panel');
    if (panel) {
      panel.style.display = this.isOpen ? 'flex' : 'none';
      if (this.isOpen) panel.style.flexDirection = 'column';
    }
    if (this.isOpen) {
      this.unread = 0;
      this.updateBadge();
      setTimeout(() => {
        const input = document.getElementById('lex-input');
        if (input) input.focus();
        this.scrollToBottom();
      }, 100);
    }
  },

  send: async function () {
    const input = document.getElementById('lex-input');
    const text  = input ? input.value.trim() : '';
    if (!text || this.isTyping) return;

    input.value = '';
    this.hideSuggestions();
    this.addMessage('user', text);
    this.showTyping();

    try {
      const res  = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text, history: this.history.slice(-12) })
      });
      const data = await res.json();
      this.hideTyping();

      if (data.success) {
        this.addMessage('ai', data.reply);
        if (data.caseAnalysis && data.caseAnalysis.readyToMatch) {
          this.showCaseAnalysis(data.caseAnalysis);
        }
        // Show key banner if running in fallback mode
        if (data.mode === 'fallback') {
          const kb = document.getElementById('lex-key-banner');
          if (kb) kb.style.display = 'block';
        }
      } else {
        this.addMessage('ai', "I'm having trouble right now. Please try again in a moment.");
      }
    } catch (e) {
      this.hideTyping();
      this.addMessage('ai', "Connection error. Please check your internet and try again.");
    }
  },

  sendSuggestion: function (text) {
    if (!this.isOpen) this.toggle();
    const input = document.getElementById('lex-input');
    if (input) { input.value = text; }
    setTimeout(() => this.send(), 100);
  },

  addMessage: function (role, text) {
    if (text === '__status__' || text === '__ping__') return;
    this.history.push({ role, text });

    const container = document.getElementById('lex-messages');
    if (!container) return;

    const isAI = role === 'ai';
    // Escape first, then apply our own tiny markdown. The AI reply is
    // untrusted text (prompt injection can make it emit <img onerror=...>).
    const formatted = esc(text)
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      .replace(/\n/g, '<br>');

    const div = document.createElement('div');
    div.style.cssText = `display:flex;gap:8px;align-items:flex-end;${isAI ? '' : 'flex-direction:row-reverse;'}`;
    div.innerHTML = `
      <div style="width:30px;height:30px;border-radius:50%;flex-shrink:0;background:${isAI ? 'linear-gradient(135deg,#1d4ed8,#1e3a8a)' : '#e2e8f0'};display:flex;align-items:center;justify-content:center;font-size:14px;">${isAI ? '⚖️' : '👤'}</div>
      <div style="max-width:78%;padding:10px 13px;border-radius:${isAI ? '4px 14px 14px 14px' : '14px 4px 14px 14px'};background:${isAI ? '#fff' : '#1d4ed8'};color:${isAI ? '#1e293b' : '#fff'};font-size:12.5px;line-height:1.65;box-shadow:0 1px 4px rgba(0,0,0,0.08);border:${isAI ? '1px solid #e2e8f0' : 'none'};">
        ${formatted}
        <div style="font-size:10px;opacity:0.45;margin-top:4px;text-align:right;">${new Date().toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'})}</div>
      </div>`;

    container.appendChild(div);
    this.scrollToBottom();

    if (!this.isOpen && role === 'ai') {
      this.unread++;
      this.updateBadge();
    }
  },

  showTyping: function () {
    this.isTyping = true;
    const container = document.getElementById('lex-messages');
    if (!container) return;
    const div = document.createElement('div');
    div.id = 'lex-typing';
    div.style.cssText = 'display:flex;gap:8px;align-items:flex-end;';
    div.innerHTML = `
      <div style="width:30px;height:30px;border-radius:50%;background:linear-gradient(135deg,#1d4ed8,#1e3a8a);display:flex;align-items:center;justify-content:center;font-size:14px;">⚖️</div>
      <div style="padding:12px 16px;background:#fff;border:1px solid #e2e8f0;border-radius:4px 14px 14px 14px;box-shadow:0 1px 3px rgba(0,0,0,0.08);">
        <div style="display:flex;gap:5px;align-items:center;">
          <span style="width:7px;height:7px;border-radius:50%;background:#94a3b8;animation:lexBounce 1s infinite 0s;display:inline-block;"></span>
          <span style="width:7px;height:7px;border-radius:50%;background:#94a3b8;animation:lexBounce 1s infinite 0.2s;display:inline-block;"></span>
          <span style="width:7px;height:7px;border-radius:50%;background:#94a3b8;animation:lexBounce 1s infinite 0.4s;display:inline-block;"></span>
        </div>
      </div>`;
    container.appendChild(div);
    if (!document.getElementById('lex-anim-style')) {
      const s = document.createElement('style');
      s.id = 'lex-anim-style';
      s.textContent = '@keyframes lexBounce{0%,80%,100%{transform:translateY(0)}40%{transform:translateY(-6px)}}';
      document.head.appendChild(s);
    }
    this.scrollToBottom();
  },

  hideTyping: function () {
    this.isTyping = false;
    const el = document.getElementById('lex-typing');
    if (el) el.remove();
  },

  showCaseAnalysis: function (analysis) {
    this.caseAnalysis = analysis;
    const banner = document.getElementById('lex-case-banner');
    const info   = document.getElementById('lex-case-info');
    if (!banner || !info) return;

    const labels = {
      'tenant-disputes':     '🏠 Tenant & Landlord Dispute',
      'cheque-bounce':       '💳 Cheque Bounce (Sec 138 NI Act)',
      'consumer-complaints': '🛒 Consumer Complaint',
      'employment-labor':    '💼 Employment & Labour Law',
      'property-disputes':   '🏗️ Property & RERA Dispute'
    };
    const urgencyColor = { urgent:'#dc2626', high:'#d97706', medium:'#2563eb', low:'#16a34a' };

    info.innerHTML = `
      <strong>${esc(labels[analysis.category] || analysis.category)}</strong><br>
      Urgency: <span style="color:${urgencyColor[analysis.urgency]||'#64748b'};font-weight:700;">${esc(String(analysis.urgency||'medium').toUpperCase())}</span>
      ${analysis.estimatedAmount ? ` &nbsp;·&nbsp; Amount: <strong>${esc(analysis.estimatedAmount)}</strong>` : ''}
    `;
    banner.style.display = 'block';
    this.scrollToBottom();
  },

  goToMatch: function () {
    if (!this.caseAnalysis) return;
    this.toggle();
    window.AppState.currentIntakeBrief = {
      categoryId: this.caseAnalysis.category,
      urgency:    this.caseAnalysis.urgency,
      summary:    this.caseAnalysis.keyFacts || 'Case from AI intake chat',
      amount:     this.caseAnalysis.estimatedAmount || ''
    };
    window.navigate('marketplace');
    setTimeout(() => {
      if (window.showToast) window.showToast('🔍 Finding Advocates', `Matching you with verified ${this.caseAnalysis.category.replace(/-/g,' ')} experts...`, 'info');
    }, 300);
  },

  clearChat: function () {
    this.history = [];
    this.caseAnalysis = null;
    const c = document.getElementById('lex-messages');
    if (c) c.innerHTML = '';
    const b = document.getElementById('lex-case-banner');
    if (b) b.style.display = 'none';
    const s = document.getElementById('lex-suggestions');
    if (s) s.style.display = 'flex';
    setTimeout(() => this.addMessage('ai', "Chat cleared! Tell me about your legal issue and I'll help you right away."), 100);
  },

  hideSuggestions: function () {
    const s = document.getElementById('lex-suggestions');
    if (s) s.style.display = 'none';
  },

  scrollToBottom: function () {
    const c = document.getElementById('lex-messages');
    if (c) setTimeout(() => { c.scrollTop = c.scrollHeight; }, 50);
  },

  updateBadge: function () {
    const badge = document.getElementById('lex-unread-badge');
    if (!badge) return;
    badge.style.display = this.unread > 0 ? 'flex' : 'none';
    badge.textContent = this.unread > 9 ? '9+' : this.unread;
  },

  showKeySetup: function () {
    const m = document.getElementById('lex-key-modal');
    if (m) m.style.display = 'flex';
  },

  saveApiKey: async function () {
    const keyInput = document.getElementById('lex-key-input');
    const key = keyInput ? keyInput.value.trim() : '';
    if (!key.startsWith('AIzaSy')) {
      alert('Please enter a valid Gemini API key (starts with AIzaSy...)');
      return;
    }
    try {
      // Admin-only on the server: apiFetch attaches the signed-in user's token
      const res  = await window.apiFetch('/api/ai/set-key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key })
      });
      const data = await res.json();
      if (data.success) {
        document.getElementById('lex-key-modal').style.display = 'none';
        document.getElementById('lex-key-banner').style.display = 'none';
        this.addMessage('ai', '✅ Gemini AI fully activated! Ask me anything about your legal situation.');
      } else {
        alert(data.error || 'Could not save the key.');
      }
    } catch (e) {
      alert('Error saving key. Try again.');
    }
  }
};

// Auto-init
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => window.LexChatbot.init());
} else {
  setTimeout(() => window.LexChatbot.init(), 500);
}
