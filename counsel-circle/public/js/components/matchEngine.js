// Counsel Circle - Smart Matching Engine & Advocate Marketplace Component
window.MatchEngineComponent = {
  matches: [],
  currentCase: null,

  render: function() {
    const caseId = window.AppState.activeCaseId;
    const store = window.AppState.data;
    const currentCase = store && store.cases ? store.cases.find(c => c.id === caseId) : null;
    this.currentCase = currentCase;

    return `
      <div class="max-w-5xl mx-auto space-y-8 pb-12">
        <!-- Header Banner -->
        <div class="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div class="flex items-center gap-2 mb-1">
              <span class="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                Smart Match Engine Results
              </span>
              <span class="text-xs text-slate-400">Case ID: #${caseId || '101'}</span>
            </div>
            <h1 class="text-2xl font-extrabold text-slate-900">
              ${esc(currentCase ? currentCase.title : 'Matched Advocates for Your Case')}
            </h1>
            <p class="text-xs text-slate-500 mt-1">
              Ranked using: Category (30%) • Budget (20%) • Location (15%) • Language (10%) • Rating (15%) • Speed (10%)
            </p>
          </div>

          <div class="flex items-center gap-2">
            <button onclick="window.navigate('intake-wizard')" class="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl transition">
              Adjust Preferences
            </button>
          </div>
        </div>

        <!-- Matched Advocates List -->
        <div id="matches-list-container" class="space-y-6">
          <div class="text-center py-12">
            <div class="w-10 h-10 border-4 border-brand-200 border-t-brand-600 rounded-full animate-spin mx-auto mb-3"></div>
            <p class="text-xs text-slate-500 font-medium">Computing multi-factor algorithmic rankings...</p>
          </div>
        </div>
      </div>
    `;
  },

  init: async function() {
    lucide.createIcons();
    const caseId = window.AppState.activeCaseId;
    const store = window.AppState.data;
    const currentCase = store && store.cases ? store.cases.find(c => c.id === caseId) : null;

    if (!currentCase) {
      document.getElementById('matches-list-container').innerHTML = `
        <div class="bg-white p-8 rounded-2xl border text-center text-slate-500 text-sm">
          Please run the AI Legal Intake first to generate your case requirements.
        </div>
      `;
      return;
    }

    // Call /api/match
    const res = await window.api.getMatches(currentCase);
    if (res.success) {
      this.matches = res.matches;
      this.renderMatchesList();
    }
  },

  renderMatchesList: function() {
    const container = document.getElementById('matches-list-container');
    if (!container) return;

    if (!this.matches || this.matches.length === 0) {
      container.innerHTML = `
        <div class="bg-white p-8 rounded-2xl border text-center text-slate-500 text-sm">
          No verified advocates currently available matching these exact criteria.
        </div>
      `;
      return;
    }

    container.innerHTML = this.matches.map((item, idx) => {
      const lawyer = item.lawyer;
      const score = item.matchScore;
      const isTopMatch = idx === 0;

      return `
        <div class="bg-white rounded-2xl border ${isTopMatch ? 'border-brand-500 ring-2 ring-brand-500/20 shadow-lg' : 'border-slate-200 shadow-sm'} overflow-hidden transition-all hover:shadow-md">
          
          ${isTopMatch ? `
            <div class="bg-gradient-to-r from-brand-600 to-indigo-600 text-white px-6 py-2 text-xs font-bold flex items-center justify-between">
              <span class="flex items-center gap-1.5"><i data-lucide="award" class="w-4 h-4 text-amber-300"></i> Top Algorithmic Recommendation</span>
              <span class="bg-white/20 px-2 py-0.5 rounded-full text-[11px]">${score}% Match Fit</span>
            </div>
          ` : ''}

          <div class="p-6 sm:p-8 space-y-6">
            <div class="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <!-- Lawyer Avatar & Info -->
              <div class="flex items-start gap-4">
                <img 
                  src="${esc(lawyer.avatar || 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&w=200&q=80')}" 
                  alt="${esc(lawyer.name)}" 
                  class="w-16 h-16 rounded-2xl object-cover border-2 border-slate-100 shadow-sm"
                />
                <div>
                  <div class="flex items-center gap-2">
                    <h3 class="text-lg font-bold text-slate-900">${esc(lawyer.name)}</h3>
                    <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold border border-emerald-200">
                      <i data-lucide="shield-check" class="w-3 h-3 text-emerald-600"></i>
                      Bar Verified: ${esc(lawyer.barId)}
                    </span>
                  </div>
                  <p class="text-xs text-slate-500 mt-0.5">
                    ${lawyer.experienceYears} Years Experience • Practicing in: <strong class="text-slate-700">${esc(lawyer.courts.join(', '))}</strong>
                  </p>
                  
                  <div class="flex flex-wrap items-center gap-3 mt-2 text-xs text-slate-600">
                    <span class="flex items-center gap-1 font-semibold text-amber-600">
                      ★ ${lawyer.rating} <span class="text-slate-400 font-normal">(${lawyer.reviewsCount} reviews)</span>
                    </span>
                    <span class="text-slate-300">•</span>
                    <span class="text-emerald-700 font-semibold">
                      ${lawyer.completedCases} cases completed (${lawyer.settledCount} settled)
                    </span>
                    <span class="text-slate-300">•</span>
                    <span class="text-slate-500 flex items-center gap-1">
                      <i data-lucide="clock" class="w-3.5 h-3.5"></i> ~${lawyer.responseTimeMinutes} min response
                    </span>
                  </div>
                </div>
              </div>

              <!-- Match Score Badge -->
              <div class="text-right shrink-0">
                <div class="text-3xl font-extrabold text-brand-600">${score}%</div>
                <div class="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Match Score</div>
              </div>
            </div>

            <!-- Match Reasons Pills -->
            <div class="p-3 rounded-xl bg-slate-50 border border-slate-100">
              <span class="text-[11px] font-bold text-slate-500 uppercase tracking-wider block mb-1.5">Why this match:</span>
              <div class="flex flex-wrap gap-1.5">
                ${item.reasons.map(r => `
                  <span class="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-medium text-slate-700 flex items-center gap-1">
                    <i data-lucide="check-circle" class="w-3 h-3 text-emerald-500"></i>
                    ${r}
                  </span>
                `).join('')}
              </div>
            </div>

            <!-- Lawyer Bio -->
            <p class="text-xs text-slate-600 leading-relaxed">
              ${esc(lawyer.bio)}
            </p>

            <!-- Fixed-Price Packages Offered -->
            <div class="border-t border-slate-100 pt-4">
              <span class="text-xs font-bold text-slate-700 block mb-3">Transparent Fixed-Price Packages:</span>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                ${lawyer.packages.map(pkg => `
                  <div class="p-3.5 rounded-xl border border-slate-200 bg-white hover:border-brand-500 hover:bg-brand-50/10 transition flex flex-col justify-between">
                    <div>
                      <div class="flex items-center justify-between mb-1">
                        <span class="text-xs font-bold text-slate-900">${esc(pkg.title)}</span>
                        <span class="text-xs font-extrabold text-brand-600">₹${pkg.price.toLocaleString('en-IN')}</span>
                      </div>
                      <p class="text-[11px] text-slate-500 leading-normal mb-2">${esc(pkg.description)}</p>
                    </div>
                    <div class="flex items-center justify-between pt-2 border-t border-slate-100 text-[11px]">
                      <span class="text-slate-400">Est. turnaround: ${pkg.duration}</span>
                      <button 
                        onclick="window.MatchEngineComponent.openBookingModal('${lawyer.id}', '${pkg.id}', ${pkg.price}, ${jsArg(pkg.title)})"
                        class="px-3 py-1 bg-brand-600 hover:bg-brand-700 text-white font-semibold rounded-lg shadow-sm transition active:scale-95"
                      >
                        Book in Escrow
                      </button>
                    </div>
                  </div>
                `).join('')}
              </div>
            </div>
          </div>
        </div>
      `;
    }).join('');

    lucide.createIcons();
  },

  openBookingModal: function(lawyerId, packageId, amount, packageTitle) {
    if (!window.AppState.currentUserId || window.AppState.currentUserRole !== 'client') {
      window.showToast('Client Sign In Required', 'Please sign in or create a Client account to book an advocate and fund escrow.', 'info');
      window.AuthModalComponent.open('client-login');
      return;
    }
    const store = window.AppState.data;
    const lawyer = store.lawyers.find(l => l.id === lawyerId);
    const platformFee = Math.round((amount * 12) / 100);
    const totalDeposit = amount;

    const modalHtml = `
      <div class="bg-white rounded-3xl max-w-lg w-full p-6 sm:p-8 space-y-6 shadow-2xl border border-slate-100">
        <div class="flex items-center justify-between border-b pb-4">
          <div class="flex items-center gap-2">
            <div class="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center">
              <i data-lucide="shield-check" class="w-5 h-5 text-emerald-600"></i>
            </div>
            <div>
              <h3 class="text-base font-bold text-slate-900">Secure Escrow Booking</h3>
              <p class="text-[11px] text-slate-500">Counsel Circle Milestone Protection</p>
            </div>
          </div>
          <button onclick="window.closeModal()" class="text-slate-400 hover:text-slate-600 text-lg">&times;</button>
        </div>

        <div class="space-y-3 text-xs">
          <div class="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <span class="text-slate-400 block text-[10px] font-semibold uppercase">Selected Advocate</span>
            <span class="text-sm font-bold text-slate-900">${esc(lawyer ? lawyer.name : 'Advocate')}</span>
            <span class="block text-[11px] text-slate-500">Bar ID: ${esc(lawyer ? lawyer.barId : '')}</span>
          </div>

          <div class="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <span class="text-slate-400 block text-[10px] font-semibold uppercase">Deliverable Package</span>
            <span class="text-sm font-bold text-brand-700">${esc(packageTitle)}</span>
          </div>

          <!-- Escrow Cost Breakdown -->
          <div class="border border-slate-200 rounded-xl p-3.5 space-y-2 bg-white">
            <div class="flex justify-between text-slate-600">
              <span>Advocate Professional Fee:</span>
              <span class="font-semibold text-slate-800">₹${(amount - platformFee).toLocaleString('en-IN')}</span>
            </div>
            <div class="flex justify-between text-slate-600">
              <span>Counsel Circle Escrow & Platform Fee (12%):</span>
              <span class="font-semibold text-slate-800">₹${platformFee.toLocaleString('en-IN')}</span>
            </div>
            <div class="pt-2 border-t flex justify-between text-sm font-extrabold text-slate-900">
              <span>Total Escrow Deposit:</span>
              <span class="text-emerald-600">₹${totalDeposit.toLocaleString('en-IN')}</span>
            </div>
          </div>

          <!-- Escrow Guarantee Notice -->
          <div class="p-3 bg-emerald-50 rounded-xl border border-emerald-200 text-emerald-900 text-[11px] leading-relaxed flex items-start gap-2">
            <i data-lucide="lock" class="w-4 h-4 text-emerald-600 shrink-0 mt-0.5"></i>
            <div>
              <strong>100% Escrow Milestone Guarantee:</strong> Your funds are held securely by Counsel Circle. The advocate only receives payment when you examine and approve the delivered legal notice or drafting.
            </div>
          </div>
        </div>

        <div class="flex items-center gap-3 pt-2">
          <button onclick="window.closeModal()" class="flex-1 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            Cancel
          </button>
          <button 
            onclick="window.MatchEngineComponent.confirmBooking('${lawyerId}', '${packageId}', ${totalDeposit})"
            class="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md transition active:scale-95 flex items-center justify-center gap-1.5"
          >
            <i data-lucide="check" class="w-4 h-4"></i>
            <span>Proceed to Payment</span>
          </button>
        </div>
      </div>
    `;

    window.showModal(modalHtml);
  },

  confirmBooking: async function(lawyerId, packageId, amount) {
    const caseId = window.AppState.activeCaseId;
    window.closeModal();
    window.showToast('Preparing Payment', 'Creating your secure escrow payment order...', 'info');

    const res = await window.api.bookLawyer(caseId, lawyerId, packageId);
    if (res.success) {
      await window.refreshData();
      // The case is booked but NOT funded until the payment is confirmed
      window.Payments.start(res.payment, caseId);
    } else {
      window.showToast('Booking Failed', res.error || 'Could not book this advocate.', 'error');
    }
  },

  // General Directory View for All Lawyers
  renderDirectory: function() {
    const lawyers = window.AppState.data ? window.AppState.data.lawyers : [];

    return `
      <div class="max-w-6xl mx-auto space-y-8 pb-12">
        <div class="border-b border-slate-200 pb-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 class="text-3xl font-extrabold text-slate-900">Verified Advocates Directory</h1>
            <p class="text-sm text-slate-500 mt-1">Browse Bar Council verified advocates with transparent rates and audited settlement records.</p>
          </div>
          <button onclick="window.navigate('intake-wizard')" class="px-5 py-2.5 bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold rounded-xl flex items-center gap-2">
            <i data-lucide="sparkles" class="w-4 h-4 text-amber-300"></i>
            <span>Match with AI Assistant</span>
          </button>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          ${lawyers.map(l => `
            <div class="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm hover:shadow-md transition flex flex-col justify-between">
              <div>
                <div class="flex items-start gap-3 mb-4">
                  <img src="${esc(l.avatar)}" alt="${esc(l.name)}" class="w-14 h-14 rounded-xl object-cover border" />
                  <div>
                    <h3 class="font-bold text-slate-900">${esc(l.name)}</h3>
                    <span class="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                      ${esc(l.barId)} (${l.verificationStatus})
                    </span>
                    <p class="text-xs text-slate-500 mt-1">${esc(l.city)} • ${l.experienceYears} yrs exp</p>
                  </div>
                </div>
                <p class="text-xs text-slate-600 mb-4 line-clamp-3">${esc(l.bio)}</p>
                <div class="flex flex-wrap gap-1 mb-4">
                  ${l.categories.map(c => `
                    <span class="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-medium">${c}</span>
                  `).join('')}
                </div>
              </div>
              <div class="pt-3 border-t border-slate-100 flex items-center justify-between">
                <div>
                  <span class="text-[10px] text-slate-400 block">Consultation</span>
                  <span class="text-sm font-bold text-slate-900">₹${l.consultationFee}</span>
                </div>
                <button onclick="window.navigate('intake-wizard')" class="px-3 py-1.5 bg-slate-900 hover:bg-brand-600 text-white text-xs font-semibold rounded-lg transition">
                  Consult Advocate
                </button>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  },

  initDirectory: function() {
    lucide.createIcons();
  }
};
