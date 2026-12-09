// Counsel Circle - Master Application State & Routing
window.AppState = {
  data: null,
  currentUserId: null,
  currentUserRole: 'guest',
  activeView: 'landing',
  activeCaseId: null,
  currentIntakeBrief: null,
  filters: {
    category: 'all',
    city: 'all',
    maxBudget: 10000
  }
};

// Global Navigation Function
window.navigate = function(view, params = {}) {
  window.AppState.activeView = view;
  if (params.caseId) {
    window.AppState.activeCaseId = params.caseId;
  }
  if (params.brief) {
    window.AppState.currentIntakeBrief = params.brief;
  }
  
  window.renderActiveView();
  window.scrollTo({ top: 0, behavior: 'smooth' });
};

// Toast Notifications
window.showToast = function(title, message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  const colors = {
    success: 'bg-emerald-900/90 border-emerald-500/50 text-emerald-100',
    error: 'bg-rose-900/90 border-rose-500/50 text-rose-100',
    info: 'bg-slate-900/90 border-brand-500/50 text-slate-100',
    warning: 'bg-amber-900/90 border-amber-500/50 text-amber-100'
  };

  const icons = {
    success: 'check-circle-2',
    error: 'alert-circle',
    info: 'info',
    warning: 'alert-triangle'
  };

  toast.className = `flex items-start gap-3 p-4 rounded-xl border backdrop-blur-md shadow-xl text-xs max-w-sm pointer-events-auto transform transition-all duration-300 translate-y-2 opacity-0 ${colors[type] || colors.info}`;
  toast.innerHTML = `
    <i data-lucide="${icons[type] || 'info'}" class="w-4 h-4 shrink-0 mt-0.5"></i>
    <div class="flex-1">
      <div class="font-semibold text-sm mb-0.5">${esc(title)}</div>
      <div class="opacity-90 leading-relaxed">${esc(message)}</div>
    </div>
    <button onclick="this.parentElement.remove()" class="opacity-60 hover:opacity-100 text-sm ml-1">&times;</button>
  `;

  container.appendChild(toast);
  lucide.createIcons();

  requestAnimationFrame(() => {
    toast.classList.remove('translate-y-2', 'opacity-0');
  });

  setTimeout(() => {
    toast.classList.add('opacity-0', 'translate-y-2');
    setTimeout(() => toast.remove(), 300);
  }, 4500);
};

// Modal Helper
window.showModal = function(htmlContent) {
  const container = document.getElementById('modal-container');
  container.innerHTML = htmlContent;
  container.classList.remove('hidden');
  lucide.createIcons();
};

window.closeModal = function() {
  const container = document.getElementById('modal-container');
  container.classList.add('hidden');
  container.innerHTML = '';
};

// Clear the signed-in session everywhere (memory + localStorage)
window.clearSession = function() {
  localStorage.removeItem('counsel_circle_session');
  window.AppState.sessionToken = null;
  window.AppState.currentUserId = null;
  window.AppState.currentUserRole = 'guest';
};

// fetch() wrapper for our API: attaches "Authorization: Bearer <JWT>" when signed in,
// and signs the user out if the server says the token is expired or invalid.
window.apiFetch = async function(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  const token = window.AppState.sessionToken;
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(url, { ...options, headers }); // the browser's real fetch
  if (res.status === 401 && token) {
    window.clearSession();
    window.showToast('Signed Out', 'Your session expired. Please sign in again.', 'warning');
  }
  return res;
};
const apiFetch = window.apiFetch;

// API Client Helper
window.api = {
  async getState() {
    // The server returns only what this user may see. A guest who just created
    // an intake asks for that one unclaimed case by its (secret, random) id.
    const caseId = window.AppState.activeCaseId;
    const url = caseId ? `/api/state?includeCase=${encodeURIComponent(caseId)}` : '/api/state';
    const res = await apiFetch(url);
    const json = await res.json();
    return json.data;
  },
  async analyzeIntake(problemText, city, budget) {
    const res = await apiFetch('/api/intake/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ problemText, city, budget })
    });
    return res.json();
  },
  async getMatches(payload) {
    const res = await apiFetch('/api/match', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    return res.json();
  },
  async createCase(caseData) {
    const res = await apiFetch('/api/cases', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(caseData)
    });
    return res.json();
  },
  // The price is NOT sent: the server takes it from the advocate's package
  async bookLawyer(caseId, lawyerId, packageId) {
    const res = await apiFetch(`/api/cases/${caseId}/book`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lawyerId, packageId })
    });
    return res.json();
  },
  async askAssistant(body) {
    const res = await apiFetch('/api/ai/assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    return res.json();
  },
  async verifyPayment(body) {
    const res = await apiFetch('/api/payments/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    return res.json();
  },
  async acceptCase(caseId) {
    const res = await apiFetch(`/api/cases/${caseId}/accept`, {
      method: 'POST'
    });
    return res.json();
  },
  async declineCase(caseId) {
    const res = await apiFetch(`/api/cases/${caseId}/decline`, {
      method: 'POST'
    });
    return res.json();
  },
  async deliverMilestone(caseId, milestoneId) {
    const res = await apiFetch(`/api/cases/${caseId}/milestones/${milestoneId}/deliver`, {
      method: 'POST'
    });
    return res.json();
  },
  async releaseMilestone(caseId, milestoneId) {
    const res = await apiFetch(`/api/cases/${caseId}/milestones/${milestoneId}/release`, {
      method: 'POST'
    });
    return res.json();
  },
  async sendMessage(caseId, message, attachment = null) {
    // Sender id/name/role are taken from the login token on the server
    const res = await apiFetch(`/api/cases/${caseId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, attachment })
    });
    return res.json();
  },
  async closeAndReview(caseId, rating, comment, outcome) {
    const res = await apiFetch(`/api/cases/${caseId}/close-review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rating, comment, outcome })
    });
    return res.json();
  },
  async verifyLawyer(lawyerId, status) {
    const res = await apiFetch('/api/admin/verify-lawyer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lawyerId, status })
    });
    return res.json();
  },
  async resolveDispute(disputeId, decision, note) {
    const res = await apiFetch('/api/admin/resolve-dispute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ disputeId, decision, note })
    });
    return res.json();
  },
  async sendChatMessage(message, history = []) {
    const res = await apiFetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message,
        history,
        role: window.AppState.currentUserRole
      })
    });
    return res.json();
  }
};

// Refresh Data from Server
window.refreshData = async function() {
  try {
    const data = await window.api.getState();
    window.AppState.data = data;
    return data;
  } catch (err) {
    console.error('Failed to load application state:', err);
    window.showToast('Network Error', 'Unable to connect to the backend server.', 'error');
  }
};

// Render Controller
window.renderActiveView = function() {
  const main = document.getElementById('main-content');
  if (!main || !window.AppState.data) return;

  const view = window.AppState.activeView;

  switch (view) {
    case 'landing':
      main.innerHTML = window.LandingComponent.render();
      window.LandingComponent.init();
      break;
    case 'intake-wizard':
      main.innerHTML = window.IntakeWizardComponent.render();
      window.IntakeWizardComponent.init();
      break;
    case 'matches':
      main.innerHTML = window.MatchEngineComponent.render();
      window.MatchEngineComponent.init();
      break;
    case 'client-portal':
      main.innerHTML = window.ClientViewComponent.render();
      window.ClientViewComponent.init();
      break;
    case 'lawyer-portal':
      main.innerHTML = window.LawyerViewComponent.render();
      window.LawyerViewComponent.init();
      break;
    case 'admin-portal':
      main.innerHTML = window.AdminViewComponent.render();
      window.AdminViewComponent.init();
      break;
    case 'case-workspace':
      main.innerHTML = window.CaseWorkspaceComponent.render(window.AppState.activeCaseId);
      window.CaseWorkspaceComponent.init(window.AppState.activeCaseId);
      break;
    case 'marketplace':
      main.innerHTML = window.MatchEngineComponent.renderDirectory();
      window.MatchEngineComponent.initDirectory();
      break;
    default:
      main.innerHTML = window.LandingComponent.render();
      window.LandingComponent.init();
  }

  if (window.NavbarComponent) {
    window.NavbarComponent.updateUserHeader();
  }

  lucide.createIcons();
};

// App Initialization
document.addEventListener('DOMContentLoaded', async () => {
  // Restore saved session FIRST, so the data we load is the signed-in user's view
  // (it is filtered per user on the server). Validated by the server, not trusted.
  try {
    const saved = localStorage.getItem('counsel_circle_session');
    if (saved) {
      const sess = JSON.parse(saved);
      if (sess && sess.token) {
        const res = await fetch('/api/auth/me', { headers: { 'Authorization': `Bearer ${sess.token}` } });
        const me = res.ok ? await res.json() : null;
        if (me && me.success) {
          window.AppState.currentUserId = me.user.id;
          window.AppState.currentUserRole = me.user.role; // role comes from the server, not localStorage
          window.AppState.sessionToken = sess.token;
        } else {
          window.clearSession(); // expired, tampered, or from before JWTs existed
        }
      } else {
        window.clearSession();
      }
    }
  } catch (err) {
    console.error('Session restore error:', err);
  }

  await window.refreshData();

  // Role Switcher Listener
  const roleSelect = document.getElementById('role-select');
  if (roleSelect) {
    // Sync dropdown with current state
    if (!window.AppState.currentUserId || window.AppState.currentUserRole === 'guest') roleSelect.value = 'guest';
    else if (window.AppState.currentUserId === 'user-lawyer-1') roleSelect.value = 'lawyer-1';
    else if (window.AppState.currentUserId === 'user-lawyer-2') roleSelect.value = 'lawyer-2';
    else if (window.AppState.currentUserId === 'user-lawyer-5') roleSelect.value = 'lawyer-5';
    else if (window.AppState.currentUserId === 'user-admin-1') roleSelect.value = 'admin-1';

    roleSelect.addEventListener('change', async (e) => {
      const selected = e.target.value;
      // The server only sends each user their own data, so "viewing as" someone
      // without signing in would show empty screens. The switcher now opens the
      // matching sign-in instead of impersonating anyone.
      if (selected === 'guest') {
        window.clearSession();
        await window.refreshData();
        window.showToast('Guest Mode', 'Browsing Counsel Circle as a guest visitor.', 'info');
        window.navigate('landing');
      } else if (selected.startsWith('lawyer-')) {
        window.showToast('Advocate Sign-In', 'Sign in with the advocate account to open the lawyer desk.', 'info');
        window.AuthModalComponent.open('lawyer-login');
      } else if (selected.startsWith('admin-')) {
        window.showToast('Admin Sign-In', 'Sign in as the administrator to open the compliance desk.', 'info');
        window.AuthModalComponent.open('admin-login');
      }
    });
  }

  // Initial Render
  window.renderActiveView();

  // Initialize Floating AI Chatbot Widget
  if (window.ChatWidgetComponent) {
    window.ChatWidgetComponent.init();
  }
});
