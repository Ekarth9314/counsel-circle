// Counsel Circle - AI Guided Legal Intake Wizard Component
window.IntakeWizardComponent = {
  state: {
    step: 1, // 1: Story Input, 2: Follow-up Questions, 3: Document Upload, 4: Case Brief & Preferences
    problemText: '',
    city: 'Bengaluru',
    language: 'English',
    budget: 3500,
    uploadedDocuments: [],
    analysisResult: null,
    isAnalyzing: false,
    isVoiceRecording: false,
    followUpAnswers: {
      opposingParty: '',
      hasPriorNotice: 'no'
    }
  },

  render: function() {
    const brief = window.AppState.currentIntakeBrief;
    if (brief && brief.rawProblem && !this.state.problemText) {
      this.state.problemText = brief.rawProblem;
    }

    return `
      <div class="max-w-4xl mx-auto space-y-8 pb-12">
        <!-- Header -->
        <div class="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 pb-6">
          <div>
            <div class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-brand-50 text-brand-700 text-xs font-semibold mb-2">
              <i data-lucide="bot" class="w-3.5 h-3.5 text-brand-600"></i>
              AI Legal Intake Assistant
            </div>
            <h1 class="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">Guided Case Intake & Briefing</h1>
            <p class="text-xs sm:text-sm text-slate-500 mt-1">
              Describe your legal grievance. The assistant structures your case and extracts key evidence for advocate matching.
            </p>
          </div>

          <!-- Wizard Step Indicator -->
          <div class="flex items-center gap-2 bg-white px-3 py-2 rounded-xl border border-slate-200 shadow-sm text-xs font-semibold">
            <span class="${this.state.step >= 1 ? 'text-brand-600' : 'text-slate-400'}">1. Describe</span>
            <span class="text-slate-300">›</span>
            <span class="${this.state.step >= 2 ? 'text-brand-600' : 'text-slate-400'}">2. Clarify</span>
            <span class="text-slate-300">›</span>
            <span class="${this.state.step >= 3 ? 'text-brand-600' : 'text-slate-400'}">3. Documents</span>
            <span class="text-slate-300">›</span>
            <span class="${this.state.step >= 4 ? 'text-brand-600' : 'text-slate-400'}">4. Match</span>
          </div>
        </div>

        <!-- Wizard Dynamic Content -->
        <div id="wizard-stage-container">
          ${this.renderStepContent()}
        </div>
      </div>
    `;
  },

  renderStepContent: function() {
    if (this.state.step === 1) {
      return `
        <div class="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8 space-y-6">
          <div class="flex items-start gap-4">
            <div class="w-10 h-10 rounded-xl bg-brand-50 text-brand-600 flex items-center justify-center shrink-0">
              <i data-lucide="message-square-text" class="w-5 h-5"></i>
            </div>
            <div>
              <h2 class="text-lg font-bold text-slate-900">Step 1: Describe your situation</h2>
              <p class="text-xs text-slate-500 mt-0.5">
                Speak or type in your natural everyday words. Include what occurred, approximate dates, and money involved.
              </p>
            </div>
          </div>

          <div class="relative">
            <textarea 
              id="wizard-problem-input"
              rows="6"
              placeholder="Example: I rented a 2BHK flat in Indiranagar, Bengaluru. My lease ended on October 15. The landlord has refused to return my ₹70,000 security deposit claiming arbitrary repainting charges, even though we have an inspection video showing no damages..."
              class="w-full p-4 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-brand-500 focus:border-brand-500 focus:outline-none placeholder-slate-400"
            >${this.state.problemText}</textarea>

            <!-- Voice Dictation Simulation Button -->
            <button 
              onclick="window.IntakeWizardComponent.toggleVoiceInput()" 
              id="voice-toggle-btn"
              class="absolute bottom-4 right-4 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 flex items-center gap-1.5 transition"
            >
              <i data-lucide="mic" class="w-4 h-4 text-rose-500"></i>
              <span id="voice-btn-label">Dictate Problem</span>
            </button>
          </div>

          <!-- Quick presets -->
          <div class="flex flex-wrap items-center gap-2 text-xs">
            <span class="text-slate-400 font-medium">Or load sample case:</span>
            <button onclick="window.IntakeWizardComponent.loadPreset('tenancy')" class="px-2.5 py-1 bg-slate-100 hover:bg-brand-50 text-slate-700 rounded-lg border border-slate-200 transition">
              🏠 Tenancy Deposit Deduction
            </button>
            <button onclick="window.IntakeWizardComponent.loadPreset('cheque')" class="px-2.5 py-1 bg-slate-100 hover:bg-brand-50 text-slate-700 rounded-lg border border-slate-200 transition">
              💳 Section 138 Cheque Bounce
            </button>
            <button onclick="window.IntakeWizardComponent.loadPreset('consumer')" class="px-2.5 py-1 bg-slate-100 hover:bg-brand-50 text-slate-700 rounded-lg border border-slate-200 transition">
              🛍️ Defective Product & Refund Denied
            </button>
          </div>

          <div class="pt-4 border-t border-slate-100 flex justify-end">
            <button 
              onclick="window.IntakeWizardComponent.processStep1()"
              class="px-6 py-3 bg-brand-600 hover:bg-brand-700 text-white font-semibold text-sm rounded-xl shadow-md flex items-center gap-2 transition active:scale-95"
            >
              <span>Analyze with AI</span>
              <i data-lucide="sparkles" class="w-4 h-4 text-amber-300"></i>
            </button>
          </div>
        </div>
      `;
    }

    if (this.state.step === 2) {
      const analysis = this.state.analysisResult;
      return `
        <div class="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8 space-y-6">
          <!-- AI Diagnostic Tag -->
          <div class="p-4 rounded-xl bg-brand-50 border border-brand-200/80 flex items-start gap-3">
            <i data-lucide="sparkles" class="w-5 h-5 text-brand-600 shrink-0 mt-0.5"></i>
            <div>
              <span class="text-xs font-bold uppercase tracking-wider text-brand-700">AI Initial Diagnosis</span>
              <h3 class="text-sm font-bold text-slate-900 mt-0.5">${esc(analysis ? analysis.caseType : 'Case Classification')}</h3>
              <p class="text-xs text-slate-600 mt-1">
                Detected Category: <strong class="text-slate-800">${analysis ? analysis.categoryId : ''}</strong> | 
                Urgency Level: <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${analysis && analysis.urgency === 'high' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'}">${analysis ? analysis.urgency.toUpperCase() : 'MEDIUM'}</span>
              </p>
            </div>
          </div>

          <div class="space-y-4">
            <h3 class="text-base font-bold text-slate-900">Step 2: Key Clarifications</h3>
            
            <div>
              <label class="block text-xs font-semibold text-slate-700 mb-1">
                Opposing Party Details (Landlord name, company, or individual):
              </label>
              <input 
                type="text" 
                id="wizard-opposing-input"
                placeholder="e.g. Ramesh Chandra (Landlord) or TechSol Pvt Ltd"
                value="${this.state.followUpAnswers.opposingParty}"
                class="w-full p-3 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-brand-500 focus:outline-none"
              />
            </div>

            <div>
              <label class="block text-xs font-semibold text-slate-700 mb-1">
                Have you already sent a written demand or email notice?
              </label>
              <select 
                id="wizard-prior-notice"
                class="w-full p-3 border border-slate-300 rounded-xl text-sm focus:ring-2 focus:ring-brand-500 focus:outline-none"
              >
                <option value="no" ${this.state.followUpAnswers.hasPriorNotice === 'no' ? 'selected' : ''}>No formal notice sent yet</option>
                <option value="informal" ${this.state.followUpAnswers.hasPriorNotice === 'informal' ? 'selected' : ''}>Sent emails / WhatsApp messages, but no legal letter</option>
                <option value="yes" ${this.state.followUpAnswers.hasPriorNotice === 'yes' ? 'selected' : ''}>Yes, already sent an advocate notice</option>
              </select>
            </div>
          </div>

          <div class="pt-4 border-t border-slate-100 flex items-center justify-between">
            <button onclick="window.IntakeWizardComponent.setStep(1)" class="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900">
              ← Back
            </button>
            <button 
              onclick="window.IntakeWizardComponent.processStep2()"
              class="px-6 py-2.5 bg-brand-600 hover:bg-brand-700 text-white font-semibold text-sm rounded-xl shadow-md flex items-center gap-2 transition"
            >
              <span>Continue to Documents</span>
              <i data-lucide="arrow-right" class="w-4 h-4"></i>
            </button>
          </div>
        </div>
      `;
    }

    if (this.state.step === 3) {
      return `
        <div class="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8 space-y-6">
          <div class="flex items-start gap-4">
            <div class="w-10 h-10 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
              <i data-lucide="file-up" class="w-5 h-5"></i>
            </div>
            <div>
              <h2 class="text-lg font-bold text-slate-900">Step 3: Document Verification (Optional but Recommended)</h2>
              <p class="text-xs text-slate-500 mt-0.5">
                Upload your lease contract, dishonoured cheque memo, invoices, or communications for AI clause extraction.
              </p>
            </div>
          </div>

          <!-- Document Upload Dropzone -->
          <div class="border-2 border-dashed border-slate-300 rounded-2xl p-8 text-center hover:border-brand-500 hover:bg-brand-50/20 transition cursor-pointer" onclick="window.IntakeWizardComponent.simulateDocUpload()">
            <i data-lucide="upload-cloud" class="w-10 h-10 text-slate-400 mx-auto mb-2"></i>
            <p class="text-sm font-semibold text-slate-700">Click to upload agreements or receipts</p>
            <p class="text-xs text-slate-400 mt-1">PDF, JPG, PNG up to 25MB (Encrypted & Client-Confidential)</p>
          </div>

          <!-- Uploaded Docs List -->
          <div id="uploaded-docs-list" class="space-y-2">
            ${this.state.uploadedDocuments.map(doc => `
              <div class="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                <div class="flex items-center gap-2.5">
                  <i data-lucide="file-text" class="w-4 h-4 text-brand-600"></i>
                  <div>
                    <span class="font-semibold text-slate-800">${esc(doc.name)}</span>
                    <span class="text-slate-400 ml-1.5">(${doc.size})</span>
                    <span class="block text-[11px] text-emerald-600 mt-0.5">✓ AI Clause Extraction complete: Verified signature & notice clauses</span>
                  </div>
                </div>
                <span class="px-2 py-0.5 bg-emerald-100 text-emerald-800 font-bold rounded-full text-[10px]">Verified</span>
              </div>
            `).join('')}
          </div>

          <div class="pt-4 border-t border-slate-100 flex items-center justify-between">
            <button onclick="window.IntakeWizardComponent.setStep(2)" class="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900">
              ← Back
            </button>
            <button 
              onclick="window.IntakeWizardComponent.processStep3()"
              class="px-6 py-2.5 bg-brand-600 hover:bg-brand-700 text-white font-semibold text-sm rounded-xl shadow-md flex items-center gap-2 transition"
            >
              <span>Generate Case Brief</span>
              <i data-lucide="file-check" class="w-4 h-4 text-emerald-300"></i>
            </button>
          </div>
        </div>
      `;
    }

    if (this.state.step === 4) {
      const brief = this.state.analysisResult ? this.state.analysisResult.aiSummary : null;
      return `
        <div class="space-y-6">
          <!-- The Generated Structured Case Brief Card -->
          <div class="bg-white rounded-2xl border border-slate-200 shadow-md overflow-hidden">
            <div class="bg-gradient-to-r from-slate-900 to-brand-900 text-white p-6">
              <div class="flex flex-wrap items-center justify-between gap-3 mb-2">
                <span class="text-[11px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-white/10 border border-white/20">
                  AI-Prepared Legal Case Brief
                </span>
                <span class="text-xs px-2.5 py-1 rounded-full bg-amber-400 text-slate-950 font-bold">
                  Ready for Advocate Review
                </span>
              </div>
              <h2 class="text-xl font-bold">${esc(brief ? brief.caseType : 'Case Brief')}</h2>
              <p class="text-xs text-slate-300 mt-1">Governing Framework: ${esc(brief ? brief.statutoryBasis : '')}</p>
            </div>

            <div class="p-6 space-y-6">
              <!-- Plain Language Explainer -->
              <div class="p-4 rounded-xl bg-blue-50/70 border border-blue-200 text-xs text-slate-700 leading-relaxed">
                <strong class="text-brand-800 font-bold block mb-1">💡 What this means in plain words:</strong>
                ${esc(brief ? brief.plainExplanation : '')}
              </div>

              <!-- Key Facts Grid -->
              <div>
                <h3 class="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">Established Key Facts</h3>
                <ul class="space-y-1.5 text-xs text-slate-700">
                  ${brief && brief.keyFacts ? brief.keyFacts.map(f => `
                    <li class="flex items-start gap-2">
                      <i data-lucide="check" class="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5"></i>
                      <span>${f}</span>
                    </li>
                  `).join('') : ''}
                </ul>
              </div>

              <!-- Timeline -->
              <div>
                <h3 class="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">Dispute Timeline</h3>
                <div class="space-y-2 border-l-2 border-slate-200 pl-3 ml-1 text-xs">
                  ${brief && brief.timeline ? brief.timeline.map(t => `
                    <div>
                      <span class="font-semibold text-slate-800">${esc(t.date)}:</span>
                      <span class="text-slate-600 ml-1">${esc(t.event)}</span>
                    </div>
                  `).join('') : ''}
                </div>
              </div>

              <!-- Statutory Disclaimer Banner -->
              <div class="p-3 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                ${brief ? brief.disclaimer : ''}
              </div>
            </div>
          </div>

          <!-- Matching Preferences Panel -->
          <div class="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-5">
            <h3 class="text-base font-bold text-slate-900">Set Advocate Preferences</h3>
            
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <!-- Location / City -->
              <div>
                <label class="block text-xs font-semibold text-slate-700 mb-1">City / Court Jurisdiction</label>
                <select id="pref-city" class="w-full p-2.5 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-brand-500 focus:outline-none">
                  <option value="Bengaluru" ${this.state.city === 'Bengaluru' ? 'selected' : ''}>Bengaluru (Local Courts)</option>
                  <option value="Delhi" ${this.state.city === 'Delhi' ? 'selected' : ''}>Delhi (District / HC)</option>
                  <option value="Mumbai" ${this.state.city === 'Mumbai' ? 'selected' : ''}>Mumbai</option>
                  <option value="Virtual">Virtual / Remote Notice Only</option>
                </select>
              </div>

              <!-- Language Preference -->
              <div>
                <label class="block text-xs font-semibold text-slate-700 mb-1">Preferred Language</label>
                <select id="pref-lang" class="w-full p-2.5 border border-slate-300 rounded-xl text-xs focus:ring-2 focus:ring-brand-500 focus:outline-none">
                  <option value="English" ${this.state.language === 'English' ? 'selected' : ''}>English</option>
                  <option value="Hindi" ${this.state.language === 'Hindi' ? 'selected' : ''}>Hindi</option>
                  <option value="Kannada" ${this.state.language === 'Kannada' ? 'selected' : ''}>Kannada</option>
                  <option value="Tamil">Tamil</option>
                </select>
              </div>

              <!-- Budget Range -->
              <div>
                <label class="block text-xs font-semibold text-slate-700 mb-1">
                  Budget Ceiling: <span id="budget-label" class="text-brand-600 font-bold">₹${Number(this.state.budget).toLocaleString('en-IN')}</span>
                </label>
                <input 
                  type="range" 
                  id="pref-budget" 
                  min="1000" 
                  max="15000" 
                  step="500" 
                  value="${this.state.budget}" 
                  oninput="document.getElementById('budget-label').innerText = '₹' + Number(this.value).toLocaleString('en-IN')"
                  class="w-full accent-brand-600 cursor-pointer"
                />
              </div>
            </div>

            <!-- Run Smart Match Engine Button -->
            <div class="pt-4 border-t border-slate-100 flex items-center justify-between">
              <button onclick="window.IntakeWizardComponent.setStep(3)" class="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900">
                ← Edit Documents
              </button>
              <button 
                onclick="window.IntakeWizardComponent.runMatchEngine()"
                class="px-8 py-3 bg-gradient-to-r from-brand-600 to-indigo-600 hover:from-brand-700 hover:to-indigo-700 text-white font-bold text-sm rounded-xl shadow-lg flex items-center gap-2 transition active:scale-95"
              >
                <span>Run Smart Match Engine (Weighted 6-Factor)</span>
                <i data-lucide="sparkles" class="w-4 h-4 text-amber-300"></i>
              </button>
            </div>
          </div>
        </div>
      `;
    }
  },

  init: function() {
    lucide.createIcons();
  },

  setStep: function(s) {
    this.state.step = s;
    const container = document.getElementById('wizard-stage-container');
    if (container) {
      container.innerHTML = this.renderStepContent();
      lucide.createIcons();
    }
  },

  loadPreset: function(type) {
    const textarea = document.getElementById('wizard-problem-input');
    if (type === 'tenancy') {
      this.state.problemText = "I vacated my 2BHK flat in Koramangala, Bengaluru on September 30 after giving 1 month prior written notice. The landlord deducted ₹65,000 from my ₹1,00,000 security deposit claiming repainting and deep cleaning, even though the flat was handed over in pristine condition without damages. He has stopped taking calls.";
      this.state.city = 'Bengaluru';
      this.state.budget = 3500;
    } else if (type === 'cheque') {
      this.state.problemText = "Delivered IT hardware worth ₹1,50,000 to a commercial supplier. Cheque #003412 dated 20 October 2026 was presented to HDFC Bank and bounced with return memo 'Funds Insufficient'. The 30-day statutory limitation deadline is approaching.";
      this.state.city = 'Bengaluru';
      this.state.budget = 5000;
    } else if (type === 'consumer') {
      this.state.problemText = "Purchased a premium 65-inch OLED TV for ₹1,20,000 from an authorized electronics store. Within 14 days the display died with vertical lines. Authorized service center verified internal panel failure, but manufacturer refused warranty replacement claiming transit damage.";
      this.state.city = 'Bengaluru';
      this.state.budget = 2500;
    }
    if (textarea) textarea.value = this.state.problemText;
  },

  toggleVoiceInput: function() {
    const label = document.getElementById('voice-btn-label');
    const textarea = document.getElementById('wizard-problem-input');
    if (!this.state.isVoiceRecording) {
      this.state.isVoiceRecording = true;
      if (label) label.innerText = 'Listening (Hindi/Eng)...';
      window.showToast('Voice Dictation Started', 'Simulating multilingual speech-to-text input...', 'info');
      setTimeout(() => {
        if (textarea) {
          textarea.value = "My landlord in Bengaluru has withheld my security deposit of ₹65,000 for 45 days after I moved out. He is citing regular painting charges which is illegal under tenancy rules.";
          this.state.problemText = textarea.value;
        }
        this.state.isVoiceRecording = false;
        if (label) label.innerText = 'Dictate Problem';
        window.showToast('Speech Processed', 'Transcribed with 98% audio fidelity.', 'success');
      }, 2000);
    }
  },

  processStep1: async function() {
    const textarea = document.getElementById('wizard-problem-input');
    const text = textarea ? textarea.value.trim() : this.state.problemText;
    if (!text) {
      window.showToast('Input Required', 'Please enter a description of your issue.', 'warning');
      return;
    }
    this.state.problemText = text;

    window.showToast('Analyzing Legal Grievance', 'Extracting category, urgency, and relevant statutes...', 'info');
    const res = await window.api.analyzeIntake(text, this.state.city, this.state.budget);
    if (res.success) {
      this.state.analysisResult = res.data;
      this.setStep(2);
    }
  },

  processStep2: function() {
    const oppInput = document.getElementById('wizard-opposing-input');
    const priorSelect = document.getElementById('wizard-prior-notice');
    if (oppInput) this.state.followUpAnswers.opposingParty = oppInput.value;
    if (priorSelect) this.state.followUpAnswers.hasPriorNotice = priorSelect.value;
    this.setStep(3);
  },

  simulateDocUpload: function() {
    const sampleDocs = [
      { name: 'Signed_Rental_Agreement_2024.pdf', size: '1.8 MB' },
      { name: 'Bank_Cheque_Dishonour_Memo.pdf', size: '420 KB' },
      { name: 'Exit_Inspection_Video_Receipt.png', size: '3.1 MB' }
    ];
    const picked = sampleDocs[Math.floor(Math.random() * sampleDocs.length)];
    if (!this.state.uploadedDocuments.some(d => d.name === picked.name)) {
      this.state.uploadedDocuments.push(picked);
      window.showToast('Document Uploaded', `${picked.name} analyzed by AI document assistant.`, 'success');
      this.setStep(3);
    }
  },

  processStep3: function() {
    this.setStep(4);
  },

  runMatchEngine: async function() {
    const citySelect = document.getElementById('pref-city');
    const langSelect = document.getElementById('pref-lang');
    const budgetInput = document.getElementById('pref-budget');

    if (citySelect) this.state.city = citySelect.value;
    if (langSelect) this.state.language = langSelect.value;
    if (budgetInput) this.state.budget = Number(budgetInput.value);

    // Create the case on the server
    const analysis = this.state.analysisResult || {};
    // No clientId here: the server takes the owner from the login token
    const payload = {
      categoryId: analysis.categoryId || 'tenant-disputes',
      title: `${analysis.caseType || 'Legal Case'} - ${this.state.city}`,
      rawProblem: this.state.problemText,
      urgency: analysis.urgency || 'medium',
      budget: this.state.budget,
      city: this.state.city,
      language: this.state.language,
      aiSummary: analysis.aiSummary
    };

    window.showToast('Executing Smart Matching', 'Applying 6-factor weighted algorithm to verified advocates...', 'info');
    const createRes = await window.api.createCase(payload);
    if (createRes.success) {
      await window.refreshData();
      window.AppState.activeCaseId = createRes.data.id;
      window.navigate('matches', { caseId: createRes.data.id });
    } else {
      window.showToast('Could Not Create Case', createRes.error || 'Please try again.', 'error');
    }
  }
};
