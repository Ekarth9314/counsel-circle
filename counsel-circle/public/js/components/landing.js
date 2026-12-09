// Counsel Circle - Public Landing Page Component
window.LandingComponent = {
  render: function() {
    const categories = window.AppState.data ? window.AppState.data.categories : [];

    return `
      <div class="space-y-16 pb-12">
        <!-- Hero Section -->
        <section class="relative pt-6 pb-12 text-center max-w-4xl mx-auto">
          <!-- Live Badge -->
          <div class="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-brand-50 border border-brand-200 text-brand-700 text-xs font-semibold mb-6 shadow-sm">
            <i data-lucide="sparkles" class="w-3.5 h-3.5 text-amber-500"></i>
            <span>AI Legal Triage + Verified Advocate Marketplace</span>
          </div>

          <h1 class="text-4xl sm:text-5xl lg:text-6xl font-extrabold text-slate-900 tracking-tight leading-[1.15] mb-6">
            Describe your problem in plain words. <br/>
            <span class="text-transparent bg-clip-text bg-gradient-to-r from-brand-700 via-brand-600 to-indigo-600">
              We structure your case & match you with the right lawyer.
            </span>
          </h1>

          <p class="text-lg text-slate-600 max-w-2xl mx-auto mb-10 leading-relaxed">
            No confusing legal jargon. No surprise legal bills. Our legal AI assistant organizes your facts, builds your case brief, and pairs you with top-rated, bar-verified advocates with milestone escrow safety.
          </p>

          <!-- Interactive Quick-Start Triage Card -->
          <div class="glass-panel p-4 sm:p-5 rounded-2xl shadow-xl border border-slate-200 text-left max-w-2xl mx-auto transition-all hover:shadow-2xl">
            <label class="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
              What legal issue are you facing today?
            </label>
            <div class="flex flex-col sm:flex-row gap-2">
              <div class="relative flex-1">
                <i data-lucide="message-square" class="w-5 h-5 text-slate-400 absolute left-3.5 top-3.5"></i>
                <input 
                  type="text" 
                  id="landing-quick-input"
                  placeholder="e.g. My landlord refuses to refund my ₹65,000 security deposit..." 
                  class="w-full pl-11 pr-4 py-3 bg-white border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-brand-500 focus:border-brand-500 focus:outline-none placeholder-slate-400"
                />
              </div>
              <button 
                onclick="window.LandingComponent.submitQuickIntake()"
                class="px-6 py-3 bg-brand-600 hover:bg-brand-700 text-white font-semibold text-sm rounded-xl shadow-md flex items-center justify-center gap-2 whitespace-nowrap transition-all active:scale-95"
              >
                <span>Analyze with AI</span>
                <i data-lucide="arrow-right" class="w-4 h-4"></i>
              </button>
            </div>

            <!-- Quick Template Prompt Chips -->
            <div class="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
              <span class="font-medium mr-1">Try one:</span>
              <button onclick="window.LandingComponent.fillQuickPrompt('Tenant deposit withheld of ₹65,000 in Koramangala after vacating')" class="px-2.5 py-1 bg-slate-100 hover:bg-brand-50 hover:text-brand-700 rounded-lg text-slate-600 border border-slate-200 transition">
                🏠 Rent Deposit Withholding
              </button>
              <button onclick="window.LandingComponent.fillQuickPrompt('Client cheque of ₹1,50,000 bounced with memo Funds Insufficient')" class="px-2.5 py-1 bg-slate-100 hover:bg-brand-50 hover:text-brand-700 rounded-lg text-slate-600 border border-slate-200 transition">
                💳 Sec 138 Cheque Dishonour
              </button>
              <button onclick="window.LandingComponent.fillQuickPrompt('Purchased defective electronics for ₹45,000, company refused warranty')" class="px-2.5 py-1 bg-slate-100 hover:bg-brand-50 hover:text-brand-700 rounded-lg text-slate-600 border border-slate-200 transition">
                📱 Consumer Warranty Fraud
              </button>
            </div>
          </div>

          <!-- Trust Badges -->
          <div class="mt-8 flex flex-wrap items-center justify-center gap-6 text-xs text-slate-500 font-medium">
            <span class="flex items-center gap-1.5"><i data-lucide="shield-check" class="w-4 h-4 text-emerald-600"></i> Bar Council ID Verified</span>
            <span class="flex items-center gap-1.5"><i data-lucide="lock" class="w-4 h-4 text-brand-600"></i> 100% Escrow Protected</span>
            <span class="flex items-center gap-1.5"><i data-lucide="clock" class="w-4 h-4 text-amber-600"></i> Average 18-min Response</span>
            <span class="flex items-center gap-1.5"><i data-lucide="award" class="w-4 h-4 text-purple-600"></i> 91% Settlement Rate</span>
          </div>
        </section>

        <!-- 4 Pillars Section -->
        <section class="border-t border-slate-200 pt-16">
          <div class="text-center max-w-3xl mx-auto mb-12">
            <h2 class="text-3xl font-bold text-slate-900 mb-3">How Counsel Circle Solves Everyday Legal Problems</h2>
            <p class="text-slate-600 text-sm">
              Traditional legal services leave you in the dark. We guide you from initial confusion to verified advocate resolution.
            </p>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            <!-- Card 1 -->
            <div class="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition">
              <div class="w-12 h-12 rounded-xl bg-blue-50 text-brand-600 flex items-center justify-center mb-4">
                <i data-lucide="bot" class="w-6 h-6"></i>
              </div>
              <h3 class="text-base font-bold text-slate-900 mb-2">1. AI Guided Intake</h3>
              <p class="text-xs text-slate-600 leading-relaxed">
                Tell your story in plain language. The AI asks pertinent questions, extracts dates & amounts, and drafts a clean legal Case Brief.
              </p>
            </div>

            <!-- Card 2 -->
            <div class="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition">
              <div class="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center mb-4">
                <i data-lucide="git-merge" class="w-6 h-6"></i>
              </div>
              <h3 class="text-base font-bold text-slate-900 mb-2">2. Weighted Matching</h3>
              <p class="text-xs text-slate-600 leading-relaxed">
                Matches based on Category (30%), Budget (20%), Court Jurisdiction (15%), Language (10%), and Verified Ratings (15%).
              </p>
            </div>

            <!-- Card 3 -->
            <div class="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition">
              <div class="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center mb-4">
                <i data-lucide="shield-alert" class="w-6 h-6"></i>
              </div>
              <h3 class="text-base font-bold text-slate-900 mb-2">3. Milestone Escrow</h3>
              <p class="text-xs text-slate-600 leading-relaxed">
                Your payment is held safely in escrow. Funds are released to the advocate only when you approve each delivered notice or milestone.
              </p>
            </div>

            <!-- Card 4 -->
            <div class="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition">
              <div class="w-12 h-12 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center mb-4">
                <i data-lucide="activity" class="w-6 h-6"></i>
              </div>
              <h3 class="text-base font-bold text-slate-900 mb-2">4. Live Case Tracker</h3>
              <p class="text-xs text-slate-600 leading-relaxed">
                Follow your case stages live: Intake $\rightarrow$ Notice Drafted $\rightarrow$ Served $\rightarrow$ Negotiation $\rightarrow$ Resolution.
              </p>
            </div>
          </div>
        </section>

        <!-- Launch Practice Categories -->
        <section class="border-t border-slate-200 pt-16">
          <div class="flex flex-col md:flex-row md:items-end justify-between mb-8 gap-4">
            <div>
              <span class="text-xs font-bold uppercase tracking-wider text-brand-600">Focus Niches</span>
              <h2 class="text-2xl sm:text-3xl font-bold text-slate-900 mt-1">Specialized Launch Categories</h2>
            </div>
            <button onclick="window.navigate('marketplace')" class="text-sm font-semibold text-brand-600 hover:text-brand-700 flex items-center gap-1">
              <span>View all categories & advocates</span>
              <i data-lucide="chevron-right" class="w-4 h-4"></i>
            </button>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
            ${categories.slice(0, 3).map(cat => `
              <div class="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm hover:border-brand-300 hover:shadow-md transition flex flex-col justify-between">
                <div>
                  <div class="flex items-center justify-between mb-4">
                    <span class="p-3 bg-brand-50 text-brand-700 rounded-xl">
                      <i data-lucide="${cat.icon || 'folder'}" class="w-6 h-6"></i>
                    </span>
                    <span class="text-[11px] font-semibold px-2.5 py-1 bg-slate-100 rounded-full text-slate-600">
                      ~${cat.typicalNoticeWindowDays}-day Notice Window
                    </span>
                  </div>
                  <h3 class="text-lg font-bold text-slate-900 mb-2">${esc(cat.name)}</h3>
                  <p class="text-xs text-slate-600 leading-relaxed mb-4">${esc(cat.description)}</p>
                  <div class="text-[11px] text-slate-500 bg-slate-50 p-2.5 rounded-lg border border-slate-100 mb-4">
                    <strong>Governing Law:</strong> ${cat.statute}
                  </div>
                </div>
                <button onclick="window.LandingComponent.startIntakeWithCategory('${cat.id}')" class="w-full py-2.5 px-4 bg-slate-900 hover:bg-brand-600 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition">
                  <span>Start Intake in this Category</span>
                  <i data-lucide="arrow-right" class="w-3.5 h-3.5"></i>
                </button>
              </div>
            `).join('')}
          </div>
        </section>

        <!-- CTA Callout Banner -->
        <section class="bg-gradient-to-r from-slate-900 via-brand-900 to-slate-900 text-white rounded-3xl p-8 sm:p-12 text-center relative overflow-hidden shadow-2xl">
          <div class="max-w-2xl mx-auto space-y-6 relative z-10">
            <h2 class="text-3xl sm:text-4xl font-extrabold tracking-tight">
              Ready to resolve your legal dispute?
            </h2>
            <p class="text-slate-300 text-sm leading-relaxed">
              Start with our guided AI intake. It takes under 3 minutes to summarize your facts and view matched advocates with verified track records.
            </p>
            <div class="pt-2 flex flex-wrap items-center justify-center gap-4">
              <button onclick="window.navigate('intake-wizard')" class="px-8 py-3.5 bg-brand-500 hover:bg-brand-400 text-white font-bold text-sm rounded-xl shadow-lg transition active:scale-95 flex items-center gap-2">
                <i data-lucide="sparkles" class="w-4 h-4 text-amber-300"></i>
                <span>Start Free AI Intake</span>
              </button>
              <button onclick="window.navigate('marketplace')" class="px-6 py-3.5 bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-sm rounded-xl border border-slate-700 transition">
                <span>Browse Verified Advocates</span>
              </button>
            </div>
          </div>
        </section>
      </div>
    `;
  },

  init: function() {
    lucide.createIcons();
    const quickInput = document.getElementById('landing-quick-input');
    if (quickInput) {
      quickInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          window.LandingComponent.submitQuickIntake();
        }
      });
    }
  },

  fillQuickPrompt: function(text) {
    const input = document.getElementById('landing-quick-input');
    if (input) {
      input.value = text;
      input.focus();
    }
  },

  submitQuickIntake: function() {
    const input = document.getElementById('landing-quick-input');
    const val = input ? input.value.trim() : '';
    if (!val) {
      window.showToast('Please describe your issue', 'Type a brief summary of what happened to start.', 'warning');
      return;
    }
    window.navigate('intake-wizard', { brief: { rawProblem: val } });
  },

  startIntakeWithCategory: function(catId) {
    window.navigate('intake-wizard', { brief: { categoryId: catId } });
  }
};
