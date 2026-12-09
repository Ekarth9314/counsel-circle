// Counsel Circle - Admin Control Desk Component
window.AdminViewComponent = {
  activeTab: 'clients', // 'clients' | 'advocates' | 'cases' | 'disputes'

  render: function() {
    const store = window.AppState.data;
    const users = store ? store.users : [];
    const registeredClients = users.filter(u => u.role === 'client');
    const lawyers = store ? store.lawyers : [];
    const pendingLawyers = lawyers.filter(l => l.verificationStatus === 'pending');
    const verifiedLawyers = lawyers.filter(l => l.verificationStatus === 'verified');
    const cases = store ? store.cases : [];
    const disputes = store ? store.disputes : [];
    const settings = store ? store.adminSettings : { platformCommissionPercent: 12 };

    const totalEscrowVolume = cases.reduce((acc, c) => acc + (c.escrow ? c.escrow.totalAmount : 0), 0);

    return `
      <div class="max-w-6xl mx-auto space-y-8 pb-12">
        <!-- Admin Header -->
        <div class="bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-white rounded-3xl p-6 sm:p-8 shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div class="flex items-center gap-4">
            <div class="w-14 h-14 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center border border-amber-500/30">
              <i data-lucide="shield-check" class="w-7 h-7"></i>
            </div>
            <div>
              <div class="flex items-center gap-2">
                <h1 class="text-2xl font-bold tracking-tight">Platform Master Control Desk</h1>
                <span class="px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-xs font-semibold">Super Admin Only</span>
              </div>
              <p class="text-xs text-slate-300 mt-1">Live visibility of all registered clients, advocates, Bar Council IDs, and escrow funds.</p>
            </div>
          </div>

          <div class="flex items-center gap-2 text-xs">
            <span class="px-3 py-1.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-300">
              Commission: <strong>${settings.platformCommissionPercent}%</strong>
            </span>
            <span class="px-3 py-1.5 rounded-xl bg-emerald-950/60 border border-emerald-800/60 text-emerald-300">
              Admin Privilege: <strong>Full Access</strong>
            </span>
          </div>
        </div>

        <!-- Metrics Grid -->
        <div class="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
            <span class="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Registered Clients</span>
            <div class="text-2xl font-extrabold text-brand-600 mt-1">${registeredClients.length}</div>
            <span class="text-[10px] text-slate-500 mt-0.5 block">Live Customer Registry</span>
          </div>

          <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
            <span class="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Advocates on Platform</span>
            <div class="text-2xl font-extrabold text-emerald-600 mt-1">${lawyers.length}</div>
            <span class="text-[10px] text-amber-600 font-semibold mt-0.5 block">${pendingLawyers.length} pending Bar verification</span>
          </div>

          <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
            <span class="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Total Platform Cases</span>
            <div class="text-2xl font-extrabold text-slate-900 mt-1">${cases.length}</div>
            <span class="text-[10px] text-slate-500 mt-0.5 block">AI Intake & Matched Matters</span>
          </div>

          <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
            <span class="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Total Escrow Vault</span>
            <div class="text-2xl font-extrabold text-purple-600 mt-1">₹${totalEscrowVolume.toLocaleString('en-IN')}</div>
            <span class="text-[10px] text-slate-500 mt-0.5 block">${disputes.length} active disputes</span>
          </div>
        </div>

        <!-- Admin Section Tabs -->
        <div class="flex items-center gap-2 border-b border-slate-200 pb-3 text-xs font-bold">
          <button 
            onclick="window.AdminViewComponent.setTab('clients')" 
            class="px-4 py-2 rounded-xl transition ${this.activeTab === 'clients' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'}"
          >
            Registered Clients (${registeredClients.length})
          </button>
          <button 
            onclick="window.AdminViewComponent.setTab('advocates')" 
            class="px-4 py-2 rounded-xl transition ${this.activeTab === 'advocates' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'}"
          >
            Advocates & Bar IDs (${lawyers.length})
            ${pendingLawyers.length > 0 ? `<span class="ml-1 px-1.5 py-0.2 bg-amber-500 text-slate-900 rounded-full text-[10px] font-extrabold">${pendingLawyers.length}</span>` : ''}
          </button>
          <button 
            onclick="window.AdminViewComponent.setTab('cases')" 
            class="px-4 py-2 rounded-xl transition ${this.activeTab === 'cases' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'}"
          >
            All Platform Cases (${cases.length})
          </button>
          <button 
            onclick="window.AdminViewComponent.setTab('disputes')" 
            class="px-4 py-2 rounded-xl transition ${this.activeTab === 'disputes' ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'}"
          >
            Escrow Disputes (${disputes.length})
          </button>
        </div>

        <!-- Tab Content -->
        <div id="admin-tab-content">
          ${this.renderActiveTab(registeredClients, lawyers, pendingLawyers, cases, disputes)}
        </div>
      </div>
    `;
  },

  renderActiveTab: function(clients, lawyers, pendingLawyers, cases, disputes) {
    // 1. REGISTERED CLIENTS REGISTRY
    if (this.activeTab === 'clients') {
      return `
        <div class="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-sm space-y-6">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b pb-4">
            <div>
              <h2 class="text-base font-bold text-slate-900">Registered Clients Database</h2>
              <p class="text-xs text-slate-500">Live records of all registered citizen and client accounts reflecting in real time.</p>
            </div>
            <span class="text-xs font-semibold px-3 py-1 rounded-full bg-blue-50 text-brand-700 border border-blue-200">
              ${clients.length} Clients Registered
            </span>
          </div>

          ${clients.length === 0 ? `
            <div class="p-12 text-center text-xs text-slate-500 bg-slate-50 rounded-2xl border space-y-2">
              <i data-lucide="users" class="w-10 h-10 text-slate-300 mx-auto"></i>
              <p class="font-bold text-slate-700">No Clients Registered Yet</p>
              <p class="text-slate-400">When visitors use the "Client Sign Up" form, their records immediately appear here with ID, contact info, and case history.</p>
            </div>
          ` : `
            <div class="overflow-x-auto">
              <table class="w-full text-left text-xs">
                <thead>
                  <tr class="border-b text-slate-400 uppercase text-[10px] tracking-wider">
                    <th class="pb-3 font-semibold">Client Name</th>
                    <th class="pb-3 font-semibold">Contact Email</th>
                    <th class="pb-3 font-semibold">Phone (SMS OTP)</th>
                    <th class="pb-3 font-semibold">Verification Badges</th>
                    <th class="pb-3 font-semibold">City</th>
                    <th class="pb-3 font-semibold">Cases Filed</th>
                    <th class="pb-3 font-semibold">Joined Date</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                  ${clients.map(c => {
                    const clientCaseCount = cases.filter(item => item.clientId === c.id).length;
                    return `
                      <tr class="hover:bg-slate-50/80 transition">
                        <td class="py-3.5 font-bold text-slate-900 flex items-center gap-2">
                          <img src="${esc(c.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=150&q=80')}" class="w-7 h-7 rounded-full object-cover border" />
                          <span>${esc(c.name)}</span>
                        </td>
                        <td class="py-3.5 text-slate-600">${esc(c.email)}</td>
                        <td class="py-3.5 text-slate-600 font-mono text-[11px]">${esc(c.phone || '—')}</td>
                        <td class="py-3.5">
                          <div class="flex flex-wrap gap-1">
                            ${c.googleVerified ? `
                              <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[10px] font-bold border border-blue-200">
                                <svg class="w-2.5 h-2.5" viewBox="0 0 24 24"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/></svg>
                                Google ID
                              </span>
                            ` : ''}
                            ${c.phoneVerified ? `
                              <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold border border-emerald-200">
                                <i data-lucide="smartphone" class="w-2.5 h-2.5"></i>
                                Phone OTP
                              </span>
                            ` : ''}
                            ${!c.googleVerified && !c.phoneVerified ? `
                              <span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[10px]">Email/Pwd</span>
                            ` : ''}
                          </div>
                        </td>
                        <td class="py-3.5 text-slate-600">${esc(c.city || 'Bengaluru')}</td>
                        <td class="py-3.5">
                          <span class="px-2 py-0.5 rounded-md font-bold text-[10px] ${clientCaseCount > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}">
                            ${clientCaseCount} Cases
                          </span>
                        </td>
                        <td class="py-3.5 text-slate-400 text-[11px]">${c.createdAt ? new Date(c.createdAt).toLocaleDateString('en-IN') : 'Today'}</td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          `}
        </div>
      `;
    }

    // 2. ALL ADVOCATES & BAR VERIFICATION QUEUE
    if (this.activeTab === 'advocates') {
      return `
        <div class="space-y-6">
          <!-- Pending Verification Callout -->
          ${pendingLawyers.length > 0 ? `
            <div class="bg-amber-50/60 rounded-3xl border-2 border-amber-300 p-6 space-y-4">
              <div class="flex items-center justify-between">
                <div class="flex items-center gap-2">
                  <i data-lucide="alert-circle" class="w-5 h-5 text-amber-600"></i>
                  <h3 class="text-sm font-bold text-amber-900">Bar Council Verification Queue (${pendingLawyers.length} Pending Audit)</h3>
                </div>
                <span class="text-[10px] font-bold uppercase tracking-wider text-amber-800 bg-amber-200 px-2.5 py-0.5 rounded-full">
                  Action Required
                </span>
              </div>
              <p class="text-xs text-amber-800">
                These advocates registered with Bar Council credentials and are awaiting your admin approval before they can accept client bookings.
              </p>

              <div class="space-y-3">
                ${pendingLawyers.map(l => `
                  <div class="p-4 bg-white rounded-2xl border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs shadow-sm">
                    <div class="flex items-start gap-3">
                      <img src="${esc(l.avatar)}" class="w-12 h-12 rounded-xl object-cover border" />
                      <div>
                        <div class="flex items-center gap-2">
                          <span class="font-bold text-slate-900 text-sm">${esc(l.name)}</span>
                          <span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-mono font-bold text-[10px]">
                            Bar ID: ${esc(l.barId)}
                          </span>
                        </div>
                        <p class="text-slate-500 mt-0.5">${l.experienceYears} Years Exp • Courts: ${esc(l.courts.join(', '))} • Base: ${esc(l.city)}</p>
                        <p class="text-slate-400 text-[11px] mt-0.5">Practice Focus: ${l.categories.join(', ')} | Rate: ₹${l.consultationFee}</p>
                      </div>
                    </div>

                    <div class="flex items-center gap-2">
                      <button 
                        onclick="window.AdminViewComponent.verifyLawyer('${l.id}', 'rejected')"
                        class="px-3.5 py-2 border border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-bold rounded-xl transition"
                      >
                        Reject
                      </button>
                      <button 
                        onclick="window.AdminViewComponent.verifyLawyer('${l.id}', 'verified')"
                        class="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-md transition active:scale-95 flex items-center gap-1.5"
                      >
                        <i data-lucide="check" class="w-4 h-4"></i>
                        <span>Approve Bar Credentials</span>
                      </button>
                    </div>
                  </div>
                `).join('')}
              </div>
            </div>
          ` : ''}

          <!-- All Registered Advocates Table -->
          <div class="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-sm space-y-4">
            <div class="flex items-center justify-between border-b pb-4">
              <div>
                <h3 class="text-base font-bold text-slate-900">All Registered Advocates Directory</h3>
                <p class="text-xs text-slate-500">Master database of all legal practitioners admitted or pending on the platform.</p>
              </div>
              <span class="text-xs font-bold text-slate-700 bg-slate-100 px-3 py-1 rounded-full">
                Total: ${lawyers.length} Advocates
              </span>
            </div>

            <div class="overflow-x-auto">
              <table class="w-full text-left text-xs">
                <thead>
                  <tr class="border-b text-slate-400 uppercase text-[10px] tracking-wider">
                    <th class="pb-3 font-semibold">Advocate</th>
                    <th class="pb-3 font-semibold">Bar Council ID</th>
                    <th class="pb-3 font-semibold">Verification Status</th>
                    <th class="pb-3 font-semibold">Experience</th>
                    <th class="pb-3 font-semibold">Courts</th>
                    <th class="pb-3 font-semibold">Rating</th>
                    <th class="pb-3 font-semibold">Fee</th>
                    <th class="pb-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                  ${lawyers.map(l => `
                    <tr class="hover:bg-slate-50/80 transition">
                      <td class="py-3 font-bold text-slate-900 flex items-center gap-2">
                        <img src="${esc(l.avatar)}" class="w-7 h-7 rounded-full object-cover border" />
                        <span>${esc(l.name)}</span>
                      </td>
                      <td class="py-3 font-mono font-bold text-slate-700 text-[11px]">${esc(l.barId)}</td>
                      <td class="py-3">
                        <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${l.verificationStatus === 'verified' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}">
                          ${l.verificationStatus.toUpperCase()}
                        </span>
                      </td>
                      <td class="py-3 text-slate-600">${l.experienceYears} yrs</td>
                      <td class="py-3 text-slate-500 max-w-xs truncate">${esc(l.courts.join(', '))}</td>
                      <td class="py-3 font-semibold text-amber-600">★ ${l.rating || '5.0'}</td>
                      <td class="py-3 font-bold text-slate-800">₹${l.consultationFee}</td>
                      <td class="py-3 text-right">
                        ${l.verificationStatus === 'pending' ? `
                          <button onclick="window.AdminViewComponent.verifyLawyer('${l.id}', 'verified')" class="text-emerald-600 hover:underline font-bold text-[11px]">
                            Approve
                          </button>
                        ` : `
                          <span class="text-emerald-700 font-bold text-[11px]">Active</span>
                        `}
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
    }

    // 3. ALL PLATFORM CASES DOCKET
    if (this.activeTab === 'cases') {
      return `
        <div class="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-sm space-y-6">
          <div class="flex items-center justify-between border-b pb-4">
            <div>
              <h2 class="text-base font-bold text-slate-900">Platform Case Docket</h2>
              <p class="text-xs text-slate-500">Every legal case filed by clients, AI briefs, and assigned advocates.</p>
            </div>
            <span class="text-xs font-semibold px-3 py-1 rounded-full bg-slate-100 text-slate-700">
              Total: ${cases.length} Cases
            </span>
          </div>

          ${cases.length === 0 ? `
            <div class="p-12 text-center text-xs text-slate-500 bg-slate-50 rounded-2xl border space-y-2">
              <i data-lucide="folder" class="w-10 h-10 text-slate-300 mx-auto"></i>
              <p class="font-bold text-slate-700">No Cases Active Yet</p>
              <p class="text-slate-400">Cases created by clients via the AI Legal Intake Assistant will appear here with live stage tracking and escrow balance.</p>
            </div>
          ` : `
            <div class="overflow-x-auto">
              <table class="w-full text-left text-xs">
                <thead>
                  <tr class="border-b text-slate-400 uppercase text-[10px] tracking-wider">
                    <th class="pb-3 font-semibold">Case ID</th>
                    <th class="pb-3 font-semibold">Title</th>
                    <th class="pb-3 font-semibold">Category</th>
                    <th class="pb-3 font-semibold">Assigned Advocate</th>
                    <th class="pb-3 font-semibold">Stage</th>
                    <th class="pb-3 font-semibold">Escrow Value</th>
                    <th class="pb-3 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                  ${cases.map(c => {
                    const lawyer = lawyers.find(l => l.id === c.lawyerId);
                    return `
                      <tr class="hover:bg-slate-50/80 transition">
                        <td class="py-3 font-mono font-bold text-slate-700 text-[11px]">#${c.id}</td>
                        <td class="py-3 font-bold text-slate-900 max-w-xs truncate">${esc(c.title)}</td>
                        <td class="py-3 text-slate-500">${c.categoryId}</td>
                        <td class="py-3 text-slate-700 font-semibold">${esc(lawyer ? lawyer.name : 'Unassigned')}</td>
                        <td class="py-3">
                          <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800">
                            ${c.stage ? c.stage.replace('_', ' ') : 'Intake'}
                          </span>
                        </td>
                        <td class="py-3 font-extrabold text-emerald-600">
                          ₹${c.escrow ? c.escrow.totalAmount.toLocaleString('en-IN') : '0'}
                        </td>
                        <td class="py-3 text-right">
                          <button onclick="window.navigate('case-workspace', { caseId: '${c.id}' })" class="text-brand-600 hover:text-brand-800 font-bold text-[11px]">
                            Inspect Room →
                          </button>
                        </td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          `}
        </div>
      `;
    }

    // 4. ESCROW DISPUTES
    if (this.activeTab === 'disputes') {
      return `
        <div class="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-sm space-y-6">
          <div class="flex items-center justify-between border-b pb-4">
            <div>
              <h2 class="text-base font-bold text-slate-900">Escrow Dispute & Mediation Center</h2>
              <p class="text-xs text-slate-500">Handle complaints between clients and advocates regarding milestones and deliverables.</p>
            </div>
            <span class="text-xs font-semibold text-slate-400">Escrow Intermediation</span>
          </div>

          <div class="space-y-3">
            ${disputes.length === 0 ? `
              <div class="p-8 text-center text-xs text-slate-500 bg-slate-50 rounded-2xl border">
                ✓ No active disputes. All milestones operating normally.
              </div>
            ` : disputes.map(d => `
              <div class="p-4 rounded-2xl border border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
                <div>
                  <div class="flex items-center gap-2 mb-1">
                    <span class="font-bold text-slate-900">Dispute #${d.id}</span>
                    <span class="text-slate-400">• Linked to Case: #${d.caseId}</span>
                    <span class="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-bold">
                      ${d.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <p class="text-slate-700"><strong>Reason:</strong> ${esc(d.reason)}</p>
                  <span class="text-[11px] text-slate-500 mt-0.5 block">Disputed Escrow Sum: ₹${d.amountInEscrow.toLocaleString('en-IN')}</span>
                </div>

                ${d.status === 'under_admin_review' ? `
                  <div class="flex items-center gap-2">
                    <button 
                      onclick="window.AdminViewComponent.resolveDispute('${d.id}', 'refund')"
                      class="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold rounded-xl shadow-sm transition"
                    >
                      Refund to Client
                    </button>
                    <button 
                      onclick="window.AdminViewComponent.resolveDispute('${d.id}', 'release')"
                      class="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl shadow-sm transition"
                    >
                      Release to Advocate
                    </button>
                  </div>
                ` : `
                  <span class="text-emerald-700 font-bold">✓ Resolved by Admin</span>
                `}
              </div>
            `).join('')}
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

  verifyLawyer: async function(lawyerId, status) {
    window.showToast('Auditing Bar ID', `Marking advocate as ${status}...`, 'info');
    const res = await window.api.verifyLawyer(lawyerId, status);
    if (res.success) {
      await window.refreshData();
      window.showToast('Verification Audit Complete', `Advocate status updated to ${status}.`, 'success');
      window.renderActiveView();
    } else {
      window.showToast('Not Allowed', res.error || 'Admin sign-in required.', 'error');
    }
  },

  resolveDispute: async function(disputeId, decision) {
    window.showToast('Resolving Dispute', `Applying decision: ${decision}...`, 'info');
    const res = await window.api.resolveDispute(disputeId, decision, 'Arbitrated per platform policy');
    if (res.success) {
      await window.refreshData();
      window.showToast('Dispute Arbitrated', 'Escrow ledger updated accordingly.', 'success');
      window.renderActiveView();
    } else {
      window.showToast('Not Allowed', res.error || 'Admin sign-in required.', 'error');
    }
  }
};
