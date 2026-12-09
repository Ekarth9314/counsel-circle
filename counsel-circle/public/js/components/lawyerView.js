// Counsel Circle - Lawyer Portal Component
window.LawyerViewComponent = {
  activeTab: 'requests', // 'requests' | 'active' | 'earnings'

  render: function() {
    const store = window.AppState.data;
    const userId = window.AppState.currentUserId;
    const currentLawyer = store && store.lawyers ? store.lawyers.find(l => l.userId === userId) || store.lawyers[0] : null;

    // Incoming requests for this lawyer
    const incomingRequests = store && store.cases ? store.cases.filter(c => c.lawyerId === currentLawyer.id && (c.status === 'booked' || c.status === 'matching')) : [];
    // Active cases
    const activeCases = store && store.cases ? store.cases.filter(c => c.lawyerId === currentLawyer.id && c.status === 'in_progress') : [];
    // Closed cases
    const closedCases = store && store.cases ? store.cases.filter(c => c.lawyerId === currentLawyer.id && c.status === 'closed') : [];

    const isPending = currentLawyer.verificationStatus === 'pending';

    return `
      <div class="max-w-6xl mx-auto space-y-8 pb-12">
        <!-- Lawyer Header Profile -->
        <div class="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white rounded-3xl p-6 sm:p-8 shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div class="flex items-center gap-4">
            <img 
              src="${esc(currentLawyer.avatar)}" 
              alt="${esc(currentLawyer.name)}" 
              class="w-16 h-16 rounded-2xl object-cover border-2 border-white/20 shadow-md"
            />
            <div>
              <div class="flex flex-wrap items-center gap-2">
                <h1 class="text-2xl font-bold tracking-tight">${esc(currentLawyer.name)}</h1>
                ${isPending ? `
                  <span class="px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-xs font-semibold border border-amber-500/30">
                    ⏳ Bar ID Pending Verification
                  </span>
                ` : `
                  <span class="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-xs font-semibold border border-emerald-500/30 flex items-center gap-1">
                    <i data-lucide="shield-check" class="w-3.5 h-3.5 text-emerald-400"></i>
                    Bar Verified: ${esc(currentLawyer.barId)}
                  </span>
                `}
              </div>
              <p class="text-xs text-slate-300 mt-1">
                ${currentLawyer.experienceYears} Years Experience • Courts: ${esc(currentLawyer.courts.join(', '))} • ${esc(currentLawyer.city)}
              </p>
            </div>
          </div>

          <!-- Quick Stats Pill -->
          <div class="flex items-center gap-4 text-xs">
            <div class="bg-white/10 px-4 py-2.5 rounded-2xl border border-white/10 text-center">
              <span class="block text-slate-400 text-[10px] uppercase font-bold">Client Rating</span>
              <span class="text-base font-extrabold text-amber-300">★ ${currentLawyer.rating}</span>
            </div>
            <div class="bg-white/10 px-4 py-2.5 rounded-2xl border border-white/10 text-center">
              <span class="block text-slate-400 text-[10px] uppercase font-bold">Total Settled</span>
              <span class="text-base font-extrabold text-emerald-400">${currentLawyer.settledCount} cases</span>
            </div>
            <div class="bg-white/10 px-4 py-2.5 rounded-2xl border border-white/10 text-center">
              <span class="block text-slate-400 text-[10px] uppercase font-bold">Avg Response</span>
              <span class="text-base font-extrabold text-brand-300">${currentLawyer.responseTimeMinutes}m</span>
            </div>
          </div>
        </div>

        ${isPending ? `
          <div class="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-3">
            <i data-lucide="alert-triangle" class="w-5 h-5 text-amber-600 shrink-0 mt-0.5"></i>
            <div>
              <strong class="font-bold">Bar Council ID Verification in Progress:</strong>
              Your profile has been submitted to the Counsel Circle compliance officer. You can inspect the portal features, but will only be eligible to accept client requests once approved in the Admin Desk.
            </div>
          </div>
        ` : ''}

        ${window.CaseAssistant.renderEntry()}

        <!-- Tab Controls -->
        <div class="flex items-center gap-2 border-b border-slate-200 pb-3">
          <button 
            onclick="window.LawyerViewComponent.setTab('requests')"
            class="px-4 py-2 rounded-xl text-xs font-bold transition ${this.activeTab === 'requests' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'}"
          >
            New Case Requests (${incomingRequests.length})
          </button>
          <button 
            onclick="window.LawyerViewComponent.setTab('active')"
            class="px-4 py-2 rounded-xl text-xs font-bold transition ${this.activeTab === 'active' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'}"
          >
            Active Retained Matters (${activeCases.length})
          </button>
          <button 
            onclick="window.LawyerViewComponent.setTab('earnings')"
            class="px-4 py-2 rounded-xl text-xs font-bold transition ${this.activeTab === 'earnings' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'}"
          >
            Escrow Earnings Ledger
          </button>
        </div>

        <!-- Tab Body -->
        <div id="lawyer-tab-container">
          ${this.renderTabContent(currentLawyer, incomingRequests, activeCases, closedCases)}
        </div>
      </div>
    `;
  },

  renderTabContent: function(lawyer, incoming, active, closed) {
    if (this.activeTab === 'requests') {
      if (incoming.length === 0) {
        return `
          <div class="bg-white p-12 rounded-2xl border border-slate-200 text-center space-y-3">
            <i data-lucide="inbox" class="w-12 h-12 text-slate-300 mx-auto"></i>
            <h3 class="text-sm font-bold text-slate-800">No Pending Case Requests</h3>
            <p class="text-xs text-slate-500 max-w-sm mx-auto">
              You are currently ready to receive high-intent, AI-structured case leads as clients run the Smart Match Engine.
            </p>
          </div>
        `;
      }

      return `
        <div class="space-y-6">
          ${incoming.map(c => {
            const brief = c.aiSummary;
            const escrowAmount = c.escrow ? c.escrow.lawyerPayout : 2200;

            return `
              <div class="bg-white rounded-2xl border-2 border-brand-500/30 p-6 shadow-md space-y-6">
                <!-- Case Header & Action Buttons -->
                <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
                  <div>
                    <div class="flex items-center gap-2 mb-1">
                      <span class="px-2.5 py-0.5 rounded-full bg-brand-100 text-brand-800 text-[10px] font-bold uppercase">
                        AI Case Brief Ready
                      </span>
                      <span class="text-xs text-slate-400">#${c.id}</span>
                      <span class="text-xs text-amber-600 font-semibold">• Escrow Guaranteed: ₹${escrowAmount.toLocaleString('en-IN')}</span>
                    </div>
                    <h2 class="text-lg font-bold text-slate-900">${esc(c.title)}</h2>
                  </div>

                  <!-- Accept / Decline Controls -->
                  <div class="flex items-center gap-2">
                    <button 
                      onclick="window.LawyerViewComponent.declineCase('${c.id}')"
                      class="px-4 py-2 border border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-bold rounded-xl transition active:scale-95 flex items-center gap-1.5"
                    >
                      <i data-lucide="x" class="w-4 h-4"></i>
                      <span>Decline (Auto Re-route)</span>
                    </button>
                    <button 
                      onclick="window.LawyerViewComponent.acceptCase('${c.id}')"
                      class="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-md transition active:scale-95 flex items-center gap-1.5"
                    >
                      <i data-lucide="check" class="w-4 h-4"></i>
                      <span>Accept Case Request</span>
                    </button>
                  </div>
                </div>

                <!-- Structured AI Case Brief -->
                <div class="bg-slate-50 rounded-xl p-5 border border-slate-200 text-xs space-y-4">
                  <div class="flex items-center gap-2 text-brand-800 font-bold">
                    <i data-lucide="bot" class="w-4 h-4 text-brand-600"></i>
                    <span>Structured Case Summary: ${esc(brief ? brief.caseType : '')}</span>
                  </div>

                  <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <strong class="text-slate-500 uppercase text-[10px] block mb-1">Key Facts:</strong>
                      <ul class="space-y-1 text-slate-700">
                        ${brief && brief.keyFacts ? brief.keyFacts.map(f => `<li>• ${f}</li>`).join('') : ''}
                      </ul>
                    </div>

                    <div>
                      <strong class="text-slate-500 uppercase text-[10px] block mb-1">Client Goal:</strong>
                      <p class="text-slate-800 font-medium">${esc(brief ? brief.clientGoal : '')}</p>
                      
                      <strong class="text-slate-500 uppercase text-[10px] block mt-3 mb-1">Available Evidence:</strong>
                      <div class="flex flex-wrap gap-1">
                        ${brief && brief.evidenceList ? brief.evidenceList.map(e => `
                          <span class="px-2 py-0.5 bg-white border border-slate-200 rounded text-[10px] text-slate-600">${e}</span>
                        `).join('') : ''}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `;
    }

    if (this.activeTab === 'active') {
      return `
        <div class="space-y-4">
          ${active.map(c => `
            <div class="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div class="flex items-center gap-2 mb-1">
                  <span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold uppercase">
                    ${c.stage.replace('_', ' ')}
                  </span>
                  <span class="text-xs text-slate-400">#${c.id}</span>
                </div>
                <h3 class="text-base font-bold text-slate-900">${esc(c.title)}</h3>
                <p class="text-xs text-slate-500 mt-1">Escrow Payout: ₹${c.escrow ? c.escrow.lawyerPayout.toLocaleString('en-IN') : '2,200'} upon deliverable approval.</p>
              </div>

              <button 
                onclick="window.navigate('case-workspace', { caseId: '${c.id}' })"
                class="px-5 py-2.5 bg-slate-900 hover:bg-brand-600 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 transition active:scale-95"
              >
                <i data-lucide="external-link" class="w-4 h-4"></i>
                <span>Open Case Room & Deliverables</span>
              </button>
            </div>
          `).join('')}
        </div>
      `;
    }

    if (this.activeTab === 'earnings') {
      return `
        <div class="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 space-y-6">
          <h3 class="text-base font-bold text-slate-900">Financial Ledger & Escrow Vault</h3>
          
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div class="p-4 rounded-xl bg-emerald-50 border border-emerald-200">
              <span class="text-[11px] font-bold text-emerald-800 uppercase">Available Payout</span>
              <div class="text-2xl font-extrabold text-emerald-700 mt-1">₹4,840</div>
              <span class="text-[10px] text-emerald-600">Disbursed automatically every Friday</span>
            </div>

            <div class="p-4 rounded-xl bg-blue-50 border border-blue-200">
              <span class="text-[11px] font-bold text-blue-800 uppercase">Locked in Escrow</span>
              <div class="text-2xl font-extrabold text-blue-700 mt-1">₹3,200</div>
              <span class="text-[10px] text-blue-600">Releases upon client milestone approval</span>
            </div>

            <div class="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <span class="text-[11px] font-bold text-slate-700 uppercase">Lifetime Earnings</span>
              <div class="text-2xl font-extrabold text-slate-900 mt-1">₹1,42,600</div>
              <span class="text-[10px] text-slate-500">Net of 12% Counsel Circle platform fee</span>
            </div>
          </div>
        </div>
      `;
    }
  },

  init: function() {
    lucide.createIcons();
  },

  setTab: function(tab) {
    this.activeTab = tab;
    window.renderActiveView();
  },

  acceptCase: async function(caseId) {
    window.showToast('Checking Authorization', 'Verifying Bar Council status and credentials...', 'info');
    const res = await window.api.acceptCase(caseId);
    if (res.success) {
      await window.refreshData();
      window.showToast('Case Engaged', 'Matter moved to your active docket.', 'success');
      window.navigate('case-workspace', { caseId });
    } else {
      window.showToast('Authorization Blocked', res.error || 'Cannot accept case.', 'error');
      // Show full compliance modal if pending
      if (res.error && res.error.includes('pending')) {
        const modalHtml = `
          <div class="bg-white rounded-3xl max-w-md w-full p-6 sm:p-8 space-y-5 shadow-2xl border border-slate-100">
            <div class="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
              <i data-lucide="shield-alert" class="w-6 h-6"></i>
            </div>
            <div class="text-center space-y-2">
              <h3 class="text-base font-bold text-slate-900">Bar Council Verification Required</h3>
              <p class="text-xs text-slate-600 leading-relaxed">
                ${res.error}
              </p>
            </div>
            <div class="p-3 bg-slate-50 rounded-xl border border-slate-200 text-[11px] text-slate-500 text-left">
              <strong>Tip for Live Prototype:</strong> Switch to the <strong>Admin Desk</strong> using the top demo bar to approve this advocate's Bar ID credentials!
            </div>
            <div class="flex items-center gap-3">
              <button onclick="window.closeModal()" class="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl">
                Close
              </button>
              <button onclick="window.closeModal(); window.NavbarComponent.onNavClick('admin-portal');" class="flex-1 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl shadow-md">
                Go to Admin Desk
              </button>
            </div>
          </div>
        `;
        window.showModal(modalHtml);
      }
    }
  },

  declineCase: async function(caseId) {
    window.showToast('Declining Case', 'Initiating automatic re-routing to next matched advocate...', 'warning');
    const res = await window.api.declineCase(caseId);
    if (res.success) {
      await window.refreshData();
      const nextName = res.nextLawyer ? res.nextLawyer.name : 'next qualified counsel';
      window.showToast('Case Re-Routed', `Lead handed over seamlessly to ${nextName}.`, 'info');
      window.renderActiveView();
    } else {
      window.showToast('Not Declined', res.error || 'Could not decline the case.', 'error');
    }
  }
};
