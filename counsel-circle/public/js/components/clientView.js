// Counsel Circle - Client Portal Component
window.ClientViewComponent = {
  render: function() {
    const store = window.AppState.data;
    const userId = window.AppState.currentUserId;
    const user = store && store.users ? store.users.find(u => u.id === userId) : null;
    const clientCases = store && store.cases ? store.cases.filter(c => c.clientId === userId) : [];

    if (!user) {
      return `
        <div class="max-w-2xl mx-auto py-16 text-center space-y-4 bg-white p-8 rounded-3xl border border-slate-200 shadow-sm">
          <div class="w-14 h-14 bg-blue-50 text-brand-600 rounded-2xl flex items-center justify-center mx-auto">
            <i data-lucide="user-plus" class="w-7 h-7"></i>
          </div>
          <h2 class="text-xl font-bold text-slate-900">Client Sign In Required</h2>
          <p class="text-xs text-slate-500 max-w-sm mx-auto">
            Please sign in to your Client account or register as a new client to access your case tracker and legal documents.
          </p>
          <div class="flex items-center justify-center gap-3 pt-2">
            <button onclick="window.AuthModalComponent.open('client-login')" class="px-5 py-2.5 bg-slate-900 text-white rounded-xl text-xs font-semibold">
              Sign In
            </button>
            <button onclick="window.AuthModalComponent.open('client-register')" class="px-5 py-2.5 bg-brand-600 text-white rounded-xl text-xs font-bold">
              Create Client Account
            </button>
          </div>
        </div>
      `;
    }

    return `
      <div class="max-w-6xl mx-auto space-y-8 pb-12">
        <!-- Client Profile Banner -->
        <div class="bg-gradient-to-r from-slate-900 via-brand-950 to-slate-900 text-white rounded-3xl p-6 sm:p-8 shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div class="flex items-center gap-4">
            <img 
              src="${esc(user.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=150&q=80')}" 
              alt="${esc(user.name)}"
              class="w-16 h-16 rounded-2xl object-cover border-2 border-white/20 shadow-md"
            />
            <div>
              <div class="flex items-center gap-2">
                <h1 class="text-2xl font-bold tracking-tight">${esc(user.name)}</h1>
                <span class="px-2.5 py-0.5 rounded-full bg-brand-500/20 text-brand-300 text-xs font-semibold border border-brand-500/30">
                  Client Account
                </span>
              </div>
              <p class="text-xs text-slate-300 mt-1">
                ${esc(user.email)} • ${esc(user.city || 'Bengaluru')} • Language: ${esc(user.language || 'English')}
              </p>
            </div>
          </div>

          <div class="flex items-center gap-3">
            <button onclick="window.navigate('intake-wizard')" class="px-5 py-3 bg-brand-500 hover:bg-brand-400 text-white font-bold text-xs rounded-xl shadow-lg flex items-center gap-2 transition active:scale-95">
              <i data-lucide="sparkles" class="w-4 h-4 text-amber-300"></i>
              <span>Start AI Case Intake</span>
            </button>
          </div>
        </div>

        ${window.CaseAssistant.renderEntry()}

        <!-- Cases Overview -->
        <div>
          <div class="flex items-center justify-between mb-4">
            <div>
              <h2 class="text-lg font-bold text-slate-900">My Legal Cases</h2>
              <p class="text-xs text-slate-500">Track milestones, escrow balance, and advocate communication.</p>
            </div>
            <span class="text-xs font-semibold text-slate-600 bg-slate-100 px-3 py-1 rounded-lg">
              Total: ${clientCases.length} Cases
            </span>
          </div>

          <div class="space-y-4">
            ${clientCases.length === 0 ? `
              <div class="bg-white p-12 rounded-3xl border border-slate-200 text-center space-y-3 shadow-sm">
                <div class="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                  <i data-lucide="folder-plus" class="w-6 h-6"></i>
                </div>
                <h3 class="text-sm font-bold text-slate-800">No Legal Cases Filed Yet</h3>
                <p class="text-xs text-slate-500 max-w-sm mx-auto">
                  Describe your legal problem to our AI assistant. It will structure your case brief and match you with verified advocates.
                </p>
                <div class="pt-2">
                  <button onclick="window.navigate('intake-wizard')" class="px-6 py-2.5 bg-brand-600 hover:bg-brand-700 text-white font-bold text-xs rounded-xl shadow-md transition">
                    Start Guided Case Intake
                  </button>
                </div>
              </div>
            ` : clientCases.map(c => {
              const lawyer = store.lawyers.find(l => l.id === c.lawyerId);
              const statusBadges = {
                in_progress: 'bg-emerald-100 text-emerald-800 border-emerald-200',
                matching: 'bg-blue-100 text-blue-800 border-blue-200',
                awaiting_payment: 'bg-orange-100 text-orange-800 border-orange-200',
                booked: 'bg-amber-100 text-amber-800 border-amber-200',
                closed: 'bg-slate-100 text-slate-800 border-slate-200'
              };

              return `
                <div class="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm hover:shadow-md transition space-y-4">
                  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div class="flex items-center gap-2 mb-1">
                        <span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${statusBadges[c.status] || 'bg-slate-100'}">
                          ${c.status.replace(/_/g, ' ')}
                        </span>
                        <span class="text-xs text-slate-400">#${c.id}</span>
                        <span class="text-xs text-slate-400">• Created on ${new Date(c.createdAt).toLocaleDateString('en-IN')}</span>
                      </div>
                      <h3 class="text-base font-bold text-slate-900">${esc(c.title)}</h3>
                    </div>

                    <div class="flex items-center gap-2">
                      <button 
                        onclick="window.navigate('case-workspace', { caseId: '${c.id}' })"
                        class="px-4 py-2 bg-slate-900 hover:bg-brand-600 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 transition active:scale-95"
                      >
                        <i data-lucide="folder-open" class="w-4 h-4"></i>
                        <span>Open Case Room</span>
                      </button>
                    </div>
                  </div>

                  <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-xl bg-slate-50 text-xs text-slate-600">
                    <div>
                      <span class="text-slate-400 block text-[10px] font-semibold uppercase">Assigned Advocate</span>
                      <strong class="text-slate-800">${esc(lawyer ? lawyer.name : 'Matching in progress...')}</strong>
                      ${lawyer ? `<span class="block text-[10px] text-slate-500">${esc(lawyer.barId)}</span>` : ''}
                    </div>
                    <div>
                      <span class="text-slate-400 block text-[10px] font-semibold uppercase">Current Stage</span>
                      <strong class="text-brand-700 capitalize">${c.stage.replace('_', ' ')}</strong>
                    </div>
                    <div>
                      <span class="text-slate-400 block text-[10px] font-semibold uppercase">Escrow Status</span>
                      <strong class="${c.escrow && c.escrow.status === 'released' ? 'text-slate-600' : 'text-emerald-700'}">
                        ₹${c.escrow ? c.escrow.totalAmount.toLocaleString('en-IN') : '0'} 
                        (${c.escrow ? c.escrow.status.replace(/_/g, ' ') : 'Unfunded'})
                      </strong>
                    </div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>

        <!-- Document Vault -->
        <div class="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
          <div class="flex items-center justify-between mb-4">
            <div class="flex items-center gap-2">
              <i data-lucide="lock" class="w-5 h-5 text-brand-600"></i>
              <h2 class="text-base font-bold text-slate-900">Encrypted Document Vault</h2>
            </div>
            <span class="text-xs text-slate-400 font-medium">End-to-End Client Privilege</span>
          </div>

          <div class="p-8 text-center text-xs text-slate-500 bg-slate-50 rounded-2xl border border-slate-100">
            <i data-lucide="shield-check" class="w-8 h-8 text-emerald-600 mx-auto mb-2"></i>
            <p class="font-semibold text-slate-700">Encrypted Document Storage Active</p>
            <p class="text-[11px] text-slate-400 mt-0.5">Documents uploaded during case intake or case room discussions are safely indexed here.</p>
          </div>
        </div>
      </div>
    `;
  },

  init: function() {
    lucide.createIcons();
  }
};
