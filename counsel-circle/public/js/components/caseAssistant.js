// Case Assistant UI: a chat panel inside each case page, and a pop-up from
// the dashboards for general questions. Answers come from POST
// /api/ai/assistant, which only uses the signed-in user's own cases.
window.CaseAssistant = {
  // conversations survive page re-renders: key = caseId or 'general'
  conversations: {},
  busy: {},

  keyOf: function (caseId) { return caseId || 'general'; },

  quickQuestions: function (caseId) {
    const role = window.AppState.currentUserRole;
    if (!caseId) return ['What can you help me with?', 'My cheque bounced, what should I do?', 'How does escrow work?'];
    if (role === 'lawyer') return ['What is the client asking for?', 'What should I do next?', 'Which deadlines apply here?'];
    return ['What happens next in my case?', 'Which deadlines should I know about?', 'What documents should I keep ready?'];
  },

  renderPanel: function (caseId, { compact = false } = {}) {
    const key = this.keyOf(caseId);
    const conv = this.conversations[key] || [];
    return `
      <div class="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden ${compact ? '' : 'mt-2'}">
        <div class="flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-gradient-to-r from-indigo-50 to-white">
          <div class="flex items-center gap-2.5">
            <div class="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center">
              <i data-lucide="sparkles" class="w-4 h-4"></i>
            </div>
            <div>
              <h3 class="text-sm font-bold text-slate-900">Case Assistant</h3>
              <p class="text-[11px] text-slate-500">${caseId ? 'Answers about this case, with sources' : 'Answers about your cases and common legal problems'}</p>
            </div>
          </div>
          ${conv.length ? `<button onclick="window.CaseAssistant.clear(${jsArg(key)}, ${jsArg(caseId || '')})" class="text-[11px] text-slate-400 hover:text-slate-600">Clear</button>` : ''}
        </div>

        <div id="ca-msgs-${key}" class="px-5 py-4 space-y-4 ${compact ? 'max-h-[50vh]' : 'max-h-[460px]'} overflow-y-auto">
          ${conv.length ? conv.map(m => this.renderMessage(m)).join('') : `
            <div class="text-xs text-slate-500">
              Ask anything about ${caseId ? 'this case: its status, next steps, deadlines or payments' : 'your cases or a legal problem'}.
              Answers cite their sources.
            </div>
            <div class="flex flex-wrap gap-2 mt-3">
              ${this.quickQuestions(caseId).map(q => `
                <button onclick="window.CaseAssistant.ask(${jsArg(caseId || '')}, ${jsArg(q)})"
                  class="px-3 py-1.5 rounded-full bg-indigo-50 text-indigo-700 text-[11px] font-semibold border border-indigo-100 hover:bg-indigo-100">${esc(q)}</button>
              `).join('')}
            </div>`}
        </div>

        <form onsubmit="event.preventDefault(); window.CaseAssistant.submit(${jsArg(caseId || '')})" class="flex items-center gap-2 px-5 py-3 border-t border-slate-100 bg-slate-50/60">
          <input id="ca-input-${key}" type="text" maxlength="1000" autocomplete="off"
            placeholder="${caseId ? 'Ask about this case...' : 'Ask a question...'}"
            class="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-300" />
          <button type="submit" class="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1">
            <i data-lucide="send" class="w-3.5 h-3.5"></i><span>Ask</span>
          </button>
        </form>
      </div>
    `;
  },

  // Escape FIRST (the answer is untrusted model output), then add our own
  // small formatting: **bold**, bullet lines, line breaks, [n] citations.
  formatAnswer: function (text) {
    return esc(text)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[\s(])\*([^*\n]+?)\*(?=[\s.,;:!?)]|$)/gm, '$1<em>$2</em>')
      .replace(/^\s*[-*•]\s+/gm, '• ')
      .replace(/\[(\d{1,2})\]/g, '<sup class="ml-0.5 px-1 rounded bg-indigo-100 text-indigo-700 text-[9px] font-bold">$1</sup>')
      .replace(/\n/g, '<br>');
  },

  renderMessage: function (m) {
    if (m.role === 'user') {
      return `<div class="flex justify-end"><div class="max-w-[85%] px-3.5 py-2 rounded-2xl rounded-tr-sm bg-indigo-600 text-white text-xs leading-relaxed">${esc(m.text)}</div></div>`;
    }
    if (m.role === 'error') {
      return `<div class="text-xs text-rose-600">${esc(m.text)}</div>`;
    }
    const d = m.data || {};
    const sources = (d.sources || []).map(s => `
      <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px]">
        <strong class="text-indigo-700">${Number(s.n)}</strong>
        ${s.type === 'case' ? 'Your case' : s.type === 'outcomes' ? 'Past outcomes' : 'Guide'}: ${esc(s.title)}
      </span>`).join('');
    const actions = (d.suggestedActions || []).map(a => a.action ? `
      <button onclick="window.CaseAssistant.runAction(${jsArg(a.action)}, ${jsArg(a.caseId)})"
        class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold">${esc(a.label)}</button>` : `
      <span class="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-600 text-[11px]">${esc(a.label)}</span>`).join('');
    const myCases = (d.myCases || []).length > 1 ? `
      <div class="flex flex-wrap gap-1.5">${d.myCases.map(c => `
        <button onclick="window.navigate('case-workspace', { caseId: ${jsArg(c.id)} })"
          class="px-2.5 py-1 rounded-lg border border-slate-200 text-[10px] text-slate-700 hover:bg-slate-50">Open: ${esc(c.title)}</button>`).join('')}
      </div>` : '';
    return `
      <div class="flex gap-2.5">
        <div class="w-7 h-7 shrink-0 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center"><i data-lucide="sparkles" class="w-3.5 h-3.5"></i></div>
        <div class="flex-1 space-y-2">
          <div class="text-xs text-slate-800 leading-relaxed">${this.formatAnswer(d.answer || '')}</div>
          ${actions ? `<div class="flex flex-wrap gap-2">${actions}</div>` : ''}
          ${myCases}
          ${sources ? `<div class="flex flex-wrap gap-1.5 pt-1">${sources}</div>` : ''}
          <p class="text-[10px] text-slate-400">${d.mode === 'offline' ? 'Answered from our guides (AI unavailable). ' : ''}${esc(d.disclaimer || '')}</p>
        </div>
      </div>`;
  },

  rerender: function (key) {
    const box = document.getElementById(`ca-msgs-${key}`);
    if (!box) return;
    const conv = this.conversations[key] || [];
    box.innerHTML = conv.map(m => this.renderMessage(m)).join('') +
      (this.busy[key] ? '<div class="text-xs text-slate-400 animate-pulse">Looking through your case and our guides...</div>' : '');
    if (window.lucide) lucide.createIcons();
    box.scrollTop = box.scrollHeight;
  },

  submit: function (caseId) {
    const key = this.keyOf(caseId);
    const input = document.getElementById(`ca-input-${key}`);
    if (!input || !input.value.trim()) return;
    const q = input.value.trim();
    input.value = '';
    this.ask(caseId, q);
  },

  ask: async function (caseId, question) {
    const key = this.keyOf(caseId);
    if (this.busy[key]) return;
    const conv = this.conversations[key] = this.conversations[key] || [];
    // earlier turns give the model context for follow-up questions
    const history = conv.filter(m => m.role !== 'error').slice(-6).map(m => ({
      role: m.role === 'user' ? 'user' : 'assistant',
      text: m.role === 'user' ? m.text : (m.data && m.data.answer) || ''
    }));
    conv.push({ role: 'user', text: question });
    this.busy[key] = true;
    this.rerender(key);
    try {
      const res = await window.api.askAssistant({ question, caseId: caseId || null, history });
      if (res.success) conv.push({ role: 'assistant', data: res.data });
      else conv.push({ role: 'error', text: res.error || 'The assistant could not answer right now.' });
    } catch (e) {
      conv.push({ role: 'error', text: 'Connection problem. Please try again.' });
    } finally {
      this.busy[key] = false;
      this.rerender(key);
    }
  },

  clear: function (key, caseId) {
    delete this.conversations[key];
    if (caseId) window.navigate('case-workspace', { caseId });
    else this.openModal();
  },

  runAction: function (action, caseId) {
    window.closeModal();
    if (action === 'pay') return window.Payments.retry(caseId);
    if (action === 'find-lawyer') return window.navigate('matches', { caseId });
    return window.navigate('case-workspace', { caseId });
  },

  openModal: function () {
    window.showModal(`
      <div class="max-w-xl w-full relative">
        <button onclick="window.closeModal()" class="absolute -top-3 -right-3 z-10 w-8 h-8 rounded-full bg-white shadow border text-slate-500 hover:text-slate-800">&times;</button>
        ${this.renderPanel(null, { compact: true })}
      </div>
    `);
    const box = document.getElementById('ca-msgs-general');
    if (box) box.scrollTop = box.scrollHeight;
  },

  // Small entry card for the dashboards
  renderEntry: function () {
    return `
      <button onclick="window.CaseAssistant.openModal()"
        class="w-full text-left bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-700 hover:to-indigo-600 rounded-2xl p-4 text-white flex items-center gap-3 shadow-sm transition">
        <div class="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center"><i data-lucide="sparkles" class="w-5 h-5"></i></div>
        <div class="flex-1">
          <span class="block text-sm font-bold">Ask the Case Assistant</span>
          <span class="block text-[11px] text-indigo-100">Status, next steps, deadlines and payments for your cases, with sources.</span>
        </div>
        <i data-lucide="arrow-right" class="w-4 h-4"></i>
      </button>`;
  }
};
