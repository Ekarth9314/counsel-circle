// Counsel Circle - Shared Case Workspace & Live Milestone Tracker Component
window.CaseWorkspaceComponent = {
  currentCaseId: null,

  render: function(caseId) {
    this.currentCaseId = caseId;
    const store = window.AppState.data;
    const c = store && store.cases ? store.cases.find(item => item.id === caseId) || store.cases[0] : null;

    if (!c) {
      return `
        <div class="max-w-4xl mx-auto py-16 text-center space-y-4">
          <h2 class="text-xl font-bold text-slate-800">Case Matter Not Found</h2>
          <button onclick="window.navigate('client-portal')" class="px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold">
            Return to Dashboard
          </button>
        </div>
      `;
    }

    const client = store.users.find(u => u.id === c.clientId) || { name: 'Rahul Sharma', email: 'client@example.com' };
    const lawyer = store.lawyers.find(l => l.id === c.lawyerId) || { name: 'Adv. Ananya Deshmukh', barId: 'KAR/1842/2015' };
    const milestones = store.milestones.filter(m => m.caseId === c.id);
    const messages = store.case_messages.filter(m => m.caseId === c.id);

    const isClient = window.AppState.currentUserRole === 'client';
    const isLawyer = window.AppState.currentUserRole === 'lawyer';

    // 5 Stages Definition
    const stages = [
      { key: 'case_intake', label: '1. AI Intake & Brief' },
      { key: 'lawyer_engaged', label: '2. Counsel Engaged' },
      { key: 'notice_drafted', label: '3. Notice Drafted' },
      { key: 'notice_served', label: '4. Notice Served' },
      { key: 'resolved', label: '5. Settle & Resolve' }
    ];

    const currentStageIdx = stages.findIndex(s => s.key === c.stage);
    const activeStageIndex = currentStageIdx >= 0 ? currentStageIdx
      : c.status === 'closed' ? 4
      : c.status === 'awaiting_payment' ? 0 // not paid yet: nothing has started
      : 2;

    return `
      <div class="max-w-6xl mx-auto space-y-8 pb-12">
        <!-- Top Case Overview Banner -->
        <div class="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-sm space-y-6">
          <div class="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <div class="flex items-center gap-2 mb-1">
                <span class="px-2.5 py-0.5 rounded-full bg-brand-50 text-brand-700 text-[11px] font-bold border border-brand-200">
                  Active Case Room #${c.id}
                </span>
                <span class="text-xs text-slate-400">• Created on ${new Date(c.createdAt).toLocaleDateString('en-IN')}</span>
              </div>
              <h1 class="text-2xl font-extrabold text-slate-900">${esc(c.title)}</h1>
            </div>

            <!-- Escrow Status Badge & Action -->
            <div class="flex items-center gap-3">
              <div class="text-right">
                <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Milestone Escrow</span>
                <span class="text-base font-extrabold text-emerald-600">
                  ₹${c.escrow ? c.escrow.totalAmount.toLocaleString('en-IN') : '2,500'}
                </span>
                <span class="text-[10px] text-slate-500 block">
                  (${c.escrow ? c.escrow.status.replace(/_/g, ' ') : 'Not funded'})
                </span>
              </div>

              ${c.status === 'awaiting_payment' && isClient ? `
                <button
                  onclick="window.Payments.retry(${jsArg(c.id)})"
                  class="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold rounded-xl shadow-sm transition active:scale-95"
                >
                  Complete Payment
                </button>
              ` : ''}
              ${c.status !== 'closed' && c.status !== 'awaiting_payment' ? `
                <button 
                  onclick="window.CaseWorkspaceComponent.openReviewModal('${c.id}')"
                  class="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-sm transition active:scale-95"
                >
                  Close & Rate Matter
                </button>
              ` : c.status === 'closed' ? `
                <span class="px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold border">
                  ✓ Case Resolved
                </span>
              ` : ''}
            </div>
          </div>

          <!-- Parties Strip -->
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div class="flex items-center gap-3 p-3 bg-slate-50 rounded-xl border border-slate-100">
              <i data-lucide="user" class="w-5 h-5 text-brand-600"></i>
              <div>
                <span class="text-[10px] uppercase font-bold text-slate-400 block">Client</span>
                <strong class="text-slate-900">${esc(client.name)}</strong> (${esc(client.email)})
              </div>
            </div>

            <div class="flex items-center gap-3 p-3 bg-slate-50 rounded-xl border border-slate-100">
              <i data-lucide="scale" class="w-5 h-5 text-emerald-600"></i>
              <div>
                <span class="text-[10px] uppercase font-bold text-slate-400 block">Retained Advocate</span>
                <strong class="text-slate-900">${esc(lawyer.name)}</strong> (Bar ID: ${esc(lawyer.barId)})
              </div>
            </div>
          </div>

          <!-- 5-Stage Live Visual Pipeline Tracker -->
          <div class="pt-4">
            <span class="text-xs font-bold text-slate-400 uppercase tracking-wider block mb-4">Live Matter Progress Tracker:</span>
            <div class="flex items-center justify-between w-full">
              ${stages.map((st, idx) => {
                const isCompleted = idx < activeStageIndex;
                const isActive = idx === activeStageIndex;
                return `
                  <div class="stage-step ${isCompleted ? 'completed' : ''} ${isActive ? 'active' : ''}">
                    <div class="stage-badge ${isCompleted ? 'bg-emerald-600 text-white' : (isActive ? 'bg-brand-600 text-white ring-4 ring-brand-100' : 'bg-slate-200 text-slate-500')}">
                      ${isCompleted ? '✓' : idx + 1}
                    </div>
                    <div class="text-[11px] font-semibold mt-2 ${isActive ? 'text-brand-700 font-bold' : (isCompleted ? 'text-emerald-800' : 'text-slate-400')}">
                      ${st.label}
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        </div>

        <!-- Main Workspace Two-Column Layout -->
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
          
          <!-- Left Column: Milestone Escrow Deliverables (5 Cols) -->
          <div class="lg:col-span-5 space-y-6">
            <div class="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-4">
              <div class="flex items-center justify-between">
                <div class="flex items-center gap-2">
                  <i data-lucide="shield-alert" class="w-5 h-5 text-brand-600"></i>
                  <h3 class="text-sm font-bold text-slate-900">Milestone Escrow Payouts</h3>
                </div>
                <span class="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                  Escrow Protected
                </span>
              </div>

              <p class="text-xs text-slate-500 leading-normal">
                Funds are held securely by Counsel Circle. Release occurs strictly upon client review & approval of legal notice drafts.
              </p>

              <!-- Milestones List -->
              <div class="space-y-3">
                ${milestones.map((ms, index) => {
                  const isReleased = ms.status === 'completed_and_released';
                  const isUnderReview = ms.status === 'under_review';
                  const isFunded = ms.status === 'funded_in_escrow';

                  return `
                    <div class="p-4 rounded-2xl border ${isReleased ? 'border-emerald-200 bg-emerald-50/30' : (isUnderReview ? 'border-amber-300 bg-amber-50/30' : 'border-slate-200 bg-white')} space-y-2">
                      <div class="flex items-start justify-between gap-2">
                        <div>
                          <span class="text-[10px] font-bold uppercase text-slate-400">Milestone ${index + 1}</span>
                          <h4 class="text-xs font-bold text-slate-900">${esc(ms.title)}</h4>
                        </div>
                        <span class="text-xs font-extrabold text-slate-900">₹${ms.amount.toLocaleString('en-IN')}</span>
                      </div>

                      <p class="text-[11px] text-slate-500 leading-relaxed">${esc(ms.description)}</p>

                      ${ms.deliverableUrl ? `
                        <div class="flex items-center justify-between p-2 rounded-lg bg-white border border-slate-200 text-xs mt-2">
                          <button onclick="window.CaseWorkspaceComponent.previewNoticeDraft()" class="text-brand-600 hover:text-brand-800 font-semibold flex items-center gap-1.5 text-[11px]">
                            <i data-lucide="file-text" class="w-3.5 h-3.5"></i>
                            <span>${esc(ms.deliverableUrl)}</span>
                          </button>
                          <span class="text-[10px] text-emerald-600 font-bold">Uploaded</span>
                        </div>
                      ` : ''}

                      <!-- Action Button -->
                      <div class="pt-2 flex items-center justify-between">
                        <span class="text-[10px] font-bold uppercase ${isReleased ? 'text-emerald-700' : (isUnderReview ? 'text-amber-700' : 'text-slate-500')}">
                          Status: ${ms.status.replace(/_/g, ' ')}
                        </span>

                        <!-- Client Release Button -->
                        ${isClient && isUnderReview ? `
                          <button 
                            onclick="window.CaseWorkspaceComponent.releaseMilestone('${c.id}', '${ms.id}', ${ms.amount})"
                            class="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold rounded-lg shadow-sm transition active:scale-95"
                          >
                            Approve & Release ₹${ms.amount}
                          </button>
                        ` : ''}

                        <!-- Lawyer Deliver Button -->
                        ${isLawyer && isFunded ? `
                          <button 
                            onclick="window.CaseWorkspaceComponent.deliverMilestone('${c.id}', '${ms.id}')"
                            class="px-3 py-1 bg-brand-600 hover:bg-brand-700 text-white text-[11px] font-bold rounded-lg shadow-sm transition active:scale-95"
                          >
                            Submit Deliverable
                          </button>
                        ` : ''}

                        ${isReleased ? `
                          <span class="text-emerald-600 text-xs font-bold flex items-center gap-1">
                            <i data-lucide="check-circle-2" class="w-3.5 h-3.5"></i> Released
                          </span>
                        ` : ''}
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            </div>

            <!-- AI Case Brief Quick Reference -->
            <div class="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm space-y-3">
              <div class="flex items-center gap-2">
                <i data-lucide="bot" class="w-4 h-4 text-brand-600"></i>
                <h3 class="text-xs font-bold uppercase tracking-wider text-slate-700">AI Intake Brief Snapshot</h3>
              </div>
              <p class="text-xs text-slate-600 leading-relaxed">${esc(c.rawProblem)}</p>
              <div class="text-[11px] text-slate-500 bg-slate-50 p-2.5 rounded-xl border">
                <strong>Statute:</strong> ${esc(c.aiSummary ? c.aiSummary.statutoryBasis : 'Relevant civil acts')}
              </div>
            </div>
          </div>

          <!-- Right Column: Case Messaging & Legal Notice Hub (7 Cols) -->
          <div class="lg:col-span-7 bg-white rounded-3xl border border-slate-200 shadow-sm flex flex-col h-[650px] overflow-hidden">
            <!-- Chat Header -->
            <div class="p-4 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
              <div class="flex items-center gap-3">
                <div class="w-9 h-9 rounded-xl bg-brand-100 text-brand-800 flex items-center justify-center font-bold text-xs">
                  ⚖️
                </div>
                <div>
                  <h4 class="text-xs font-bold text-slate-900">Encrypted Matter Communication</h4>
                  <span class="text-[10px] text-emerald-600 flex items-center gap-1">
                    <span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span> Attorney-Client Privilege Active
                  </span>
                </div>
              </div>

              <button onclick="window.CaseWorkspaceComponent.previewNoticeDraft()" class="px-3 py-1 bg-white border border-slate-200 hover:border-brand-500 text-xs font-semibold text-slate-700 rounded-lg shadow-sm flex items-center gap-1.5 transition">
                <i data-lucide="file-text" class="w-3.5 h-3.5 text-brand-600"></i>
                <span>View Legal Notice</span>
              </button>
            </div>

            <!-- Message Stream -->
            <div id="case-messages-stream" class="flex-1 p-4 overflow-y-auto space-y-3 bg-slate-50/50">
              ${messages.map(m => {
                const isMe = m.senderId === window.AppState.currentUserId;
                const isSystem = m.senderRole === 'system';

                if (isSystem) {
                  return `
                    <div class="flex justify-center my-2">
                      <div class="px-3 py-1.5 bg-slate-200/70 text-slate-700 text-[10px] font-semibold rounded-full text-center max-w-md">
                        ℹ️ ${esc(m.message)}
                      </div>
                    </div>
                  `;
                }

                return `
                  <div class="flex flex-col ${isMe ? 'items-end' : 'items-start'}">
                    <div class="text-[10px] text-slate-400 font-medium mb-1 px-1">
                      ${esc(m.senderName)} (${m.senderRole})
                    </div>
                    <div class="max-w-md p-3.5 rounded-2xl text-xs leading-relaxed ${isMe ? 'bg-brand-600 text-white rounded-tr-none' : 'bg-white border border-slate-200 text-slate-800 rounded-tl-none shadow-sm'}">
                      <p>${esc(m.message)}</p>
                      
                      ${m.attachment ? `
                        <div class="mt-2 p-2 rounded-xl bg-black/10 border border-white/20 flex items-center justify-between gap-2">
                          <span class="font-bold flex items-center gap-1">
                            <i data-lucide="paperclip" class="w-3 h-3"></i>
                            ${esc(m.attachment.title)}
                          </span>
                          <button onclick="window.CaseWorkspaceComponent.previewNoticeDraft()" class="underline text-[10px] font-bold">
                            View Draft
                          </button>
                        </div>
                      ` : ''}
                    </div>
                    <span class="text-[9px] text-slate-400 mt-1 px-1">
                      ${new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                `;
              }).join('')}
            </div>

            <!-- Chat Input Box -->
            <div class="p-3 bg-white border-t border-slate-100">
              <div class="flex items-center gap-2">
                <input 
                  type="text" 
                  id="case-chat-input"
                  placeholder="Type a message to counsel..." 
                  class="flex-1 p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-brand-500 focus:outline-none"
                  onkeydown="if(event.key === 'Enter') window.CaseWorkspaceComponent.sendMessage()"
                />
                <button 
                  onclick="window.CaseWorkspaceComponent.sendMessage()"
                  class="p-3 bg-brand-600 hover:bg-brand-700 text-white rounded-xl shadow-sm transition active:scale-95"
                >
                  <i data-lucide="send" class="w-4 h-4"></i>
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- Case Assistant: questions about this case, answered with sources -->
        ${window.CaseAssistant.renderPanel(c.id)}
      </div>
    `;
  },

  init: function(caseId) {
    lucide.createIcons();
    const stream = document.getElementById('case-messages-stream');
    if (stream) {
      stream.scrollTop = stream.scrollHeight;
    }
  },

  sendMessage: async function() {
    const input = document.getElementById('case-chat-input');
    const msg = input ? input.value.trim() : '';
    if (!msg) return;

    input.value = '';
    const res = await window.api.sendMessage(this.currentCaseId, msg);
    if (res.success) {
      await window.refreshData();
      window.navigate('case-workspace', { caseId: this.currentCaseId });
    } else {
      input.value = msg; // give the text back so it is not lost
      window.showToast('Message Not Sent', res.error || 'Could not send message.', 'error');
    }
  },

  deliverMilestone: async function(caseId, milestoneId) {
    window.showToast('Submitting Deliverable', 'Uploading final notice draft for client examination...', 'info');
    const res = await window.api.deliverMilestone(caseId, milestoneId);
    if (res.success) {
      await window.refreshData();
      window.showToast('Deliverable Submitted', 'Client notified to inspect and release escrow payment.', 'success');
      window.navigate('case-workspace', { caseId });
    } else {
      window.showToast('Not Submitted', res.error || 'Could not submit deliverable.', 'error');
    }
  },

  releaseMilestone: async function(caseId, milestoneId, amount) {
    window.showToast('Releasing Escrow Funds', `Authorizing payout of ₹${amount.toLocaleString('en-IN')} to advocate...`, 'info');
    const res = await window.api.releaseMilestone(caseId, milestoneId);
    if (res.success) {
      await window.refreshData();
      window.showToast('Payment Released', `Milestone funds successfully disbursed to advocate.`, 'success');
      window.navigate('case-workspace', { caseId });
    } else {
      window.showToast('Not Released', res.error || 'Could not release escrow.', 'error');
    }
  },

  // Modal to preview the actual Advocate-Drafted Legal Notice
  previewNoticeDraft: function() {
    const modalHtml = `
      <div class="bg-white rounded-3xl max-w-2xl w-full p-6 sm:p-8 space-y-6 shadow-2xl border border-slate-100 max-h-[90vh] overflow-y-auto">
        <div class="flex items-center justify-between border-b pb-4">
          <div class="flex items-center gap-2">
            <i data-lucide="file-text" class="w-5 h-5 text-brand-600"></i>
            <div>
              <h3 class="text-sm font-bold text-slate-900">Legal Demand Notice (Statutory Document)</h3>
              <p class="text-[10px] text-slate-500">Drafted by Counsel Circle Verified Advocate</p>
            </div>
          </div>
          <button onclick="window.closeModal()" class="text-slate-400 hover:text-slate-600 text-lg">&times;</button>
        </div>

        <!-- Realistic Document View -->
        <div class="p-8 rounded-2xl legal-document-sheet text-slate-800 text-xs leading-relaxed space-y-4 border border-stone-200 shadow-inner">
          <div class="text-center border-b pb-4 border-stone-300">
            <h2 class="text-base font-bold uppercase tracking-wider text-slate-950">ADV. ANANYA DESHMUKH</h2>
            <p class="text-[11px] text-slate-600">B.A., LL.B. (Hons.) • Advocate, High Court of Karnataka</p>
            <p class="text-[10px] text-slate-500">Bar Council Enrollment No.: KAR/1842/2015</p>
            <p class="text-[10px] text-slate-500">Chamber: #42, Lawyers Chambers, High Court Complex, Bengaluru - 560001</p>
          </div>

          <div class="flex justify-between font-bold text-[11px]">
            <span>SPEED POST A.D. & EMAIL</span>
            <span>Date: 12th November 2026</span>
          </div>

          <div>
            <strong>TO:</strong><br>
            Mr. Ramesh Chandra (Landlord)<br>
            #108, 4th Cross, 5th Block, Koramangala,<br>
            Bengaluru - 560095
          </div>

          <div class="font-bold underline text-center pt-2">
            SUBJECT: STATUTORY DEMAND NOTICE FOR UNLAWFUL WITHHOLDING OF SECURITY DEPOSIT OF ₹65,000/-
          </div>

          <p>
            Under instructions from and on behalf of my client, <strong>Mr. Rahul Sharma</strong>, residing at Indiranagar, Bengaluru, I hereby serve upon you this formal Demand Notice:
          </p>

          <ol class="list-decimal pl-5 space-y-1.5">
            <li>That my client was a lawful tenant in respect of your premises under a signed Tenancy Agreement dated 1st October 2024.</li>
            <li>That pursuant to agreed terms, my client deposited an interest-free refundable security deposit of ₹1,00,000/-.</li>
            <li>That my client dutifully vacated the premises on 30th September 2026 after serving the requisite one-month notice, leaving the premises in good and tenantable repair.</li>
            <li>That on 15th October 2026, you remitted only ₹35,000/- while illegally and arbitrarily withholding ₹65,000/- under the baseless pretext of repainting and deep cleaning, in direct violation of Clause 7 of the Tenancy Agreement and established tenancy jurisprudence.</li>
          </ol>

          <p class="font-bold text-slate-900">
            NOW THEREFORE, I hereby call upon you to remit the outstanding sum of ₹65,000/- along with interest @ 18% p.a. within FIFTEEN (15) DAYS of receipt of this notice, failing which my client shall initiate appropriate civil recovery suits and consumer redressal proceedings holding you liable for all consequential damages and legal costs.
          </p>

          <div class="pt-4 flex justify-between items-end border-t border-stone-300">
            <span class="text-[10px] text-slate-500">Copy retained in advocate record files.</span>
            <div class="text-right">
              <strong class="block font-serif text-slate-900">Ananya Deshmukh</strong>
              <span class="text-[10px] text-slate-600">Advocate for the Claimant</span>
            </div>
          </div>
        </div>

        <div class="flex justify-end pt-2">
          <button onclick="window.closeModal()" class="px-5 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold">
            Close Preview
          </button>
        </div>
      </div>
    `;
    window.showModal(modalHtml);
  },

  // Modal to close case and leave review
  openReviewModal: function(caseId) {
    const modalHtml = `
      <div class="bg-white rounded-3xl max-w-md w-full p-6 sm:p-8 space-y-5 shadow-2xl border border-slate-100">
        <div class="flex items-center justify-between border-b pb-3">
          <div class="flex items-center gap-2">
            <i data-lucide="star" class="w-5 h-5 text-amber-500"></i>
            <h3 class="text-base font-bold text-slate-900">Case Closure & Verified Review</h3>
          </div>
          <button onclick="window.closeModal()" class="text-slate-400 hover:text-slate-600 text-lg">&times;</button>
        </div>

        <p class="text-xs text-slate-500">
          Only verified clients with completed cases can review advocates on Counsel Circle.
        </p>

        <div class="space-y-4 text-xs">
          <div>
            <label class="block font-semibold text-slate-700 mb-1">Case Resolution Outcome:</label>
            <select id="review-outcome" class="w-full p-2.5 border rounded-xl bg-slate-50 text-xs">
              <option value="resolved">Fully Resolved (Recovered Amount)</option>
              <option value="settled">Settled Out of Court</option>
              <option value="partially_resolved">Partially Resolved</option>
            </select>
          </div>

          <div>
            <label class="block font-semibold text-slate-700 mb-1">Rating:</label>
            <div class="flex items-center gap-2">
              <select id="review-rating" class="p-2.5 border rounded-xl bg-slate-50 text-xs font-bold text-amber-600">
                <option value="5">★★★★★ (5.0 - Outstanding)</option>
                <option value="4">★★★★☆ (4.0 - Good)</option>
                <option value="3">★★★☆☆ (3.0 - Average)</option>
              </select>
            </div>
          </div>

          <div>
            <label class="block font-semibold text-slate-700 mb-1">Written Feedback:</label>
            <textarea 
              id="review-comment" 
              rows="3" 
              placeholder="How was your advocate's response time and advice clarity?"
              class="w-full p-3 border rounded-xl text-xs"
            >Advocate delivered a very precise legal notice within 24 hours. The landlord settled immediately upon receipt!</textarea>
          </div>
        </div>

        <div class="flex items-center gap-3 pt-2">
          <button onclick="window.closeModal()" class="flex-1 py-2 rounded-xl border text-xs font-semibold">Cancel</button>
          <button 
            onclick="window.CaseWorkspaceComponent.submitReview('${caseId}')"
            class="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md"
          >
            Submit & Close
          </button>
        </div>
      </div>
    `;
    window.showModal(modalHtml);
  },

  submitReview: async function(caseId) {
    const outcome = document.getElementById('review-outcome').value;
    const rating = document.getElementById('review-rating').value;
    const comment = document.getElementById('review-comment').value;

    window.closeModal();
    window.showToast('Closing Matter', 'Submitting verified rating and updating advocate rankings...', 'info');

    const res = await window.api.closeAndReview(caseId, rating, comment, outcome);
    if (res.success) {
      await window.refreshData();
      window.showToast('Case Closed Successfully', 'Verified review published to advocate profile.', 'success');
      window.navigate('client-portal');
    } else {
      window.showToast('Not Closed', res.error || 'Could not close the case.', 'error');
    }
  }
};
