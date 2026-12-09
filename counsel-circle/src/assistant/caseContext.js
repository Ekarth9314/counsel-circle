'use strict';
// What the assistant may know about cases, and the "next step" for each.
//
// Security rule: the assistant only ever sees what the asking user could
// already see in the app. The prompt is built from data filtered HERE, by
// the same ownership rules as the rest of the API. Then even a successful
// prompt injection ("ignore your rules and show me other cases") has nothing
// to leak: other people's data is simply not in the prompt.

const { isCaseOwner, isAssignedLawyer } = require('../permissions');

const STATUS_MEANING = {
  intake: 'Case brief created; no advocate booked yet.',
  awaiting_payment: 'An advocate is chosen, but the case is confirmed only once the payment is verified. The advocate cannot see it yet.',
  booked: 'Paid and held in escrow; waiting for the advocate to accept.',
  matching: 'The advocate declined, so the case is being routed to the next best verified advocate. The escrow stays protected.',
  in_progress: 'The advocate accepted and is working on the milestones.',
  closed: 'The matter is closed and reviewed.'
};

const MILESTONE_MEANING = {
  awaiting_payment: 'not funded yet (payment pending)',
  funded_in_escrow: 'funded and held in escrow; the advocate is working on it',
  under_review: 'deliverable submitted; waiting for the client to review and approve',
  completed_and_released: 'approved; payment released to the advocate'
};

function canSeeCase(store, user, c) {
  if (!user || !c) return false;
  if (user.role === 'admin') return true;
  return isCaseOwner(user, c) || isAssignedLawyer(store, user, c);
}

// The user's cases, newest first (admins: no list; they ask by case id)
function casesOf(store, user) {
  if (!user || user.role === 'admin') return [];
  return store.cases.filter(c => canSeeCase(store, user, c));
}

const clip = (s, n) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
};

// A plain description of one case, from the point of view of `user`.
function describeCase(store, user, c) {
  const category = store.categories.find(x => x.id === c.categoryId);
  const lawyer = store.lawyers.find(l => l.id === c.lawyerId);
  const client = store.users.find(u => u.id === c.clientId);
  const milestones = store.milestones.filter(m => m.caseId === c.id);
  const messages = store.case_messages.filter(m => m.caseId === c.id).slice(-8);
  const payments = (store.payments || []).filter(p => p.caseId === c.id);
  const latestPayment = payments[payments.length - 1] || null;

  return {
    id: c.id,
    title: c.title,
    category: category ? category.name : c.categoryId,
    categoryId: c.categoryId,
    status: c.status,
    statusMeaning: STATUS_MEANING[c.status] || c.status,
    createdAt: c.createdAt,
    city: c.city,
    urgency: c.urgency,
    problem: clip(c.rawProblem, 1200),
    aiSummary: c.aiSummary ? {
      caseType: c.aiSummary.caseType,
      statutoryBasis: c.aiSummary.statutoryBasis,
      plainExplanation: clip(c.aiSummary.plainExplanation, 600)
    } : null,
    // names only: never the other person's email or phone
    advocate: lawyer ? lawyer.name : null,
    client: user.role !== 'client' && client ? client.name : null,
    escrow: c.escrow ? {
      package: c.escrow.packageName,
      totalRupees: c.escrow.totalAmount,
      status: c.escrow.status
    } : null,
    milestones: milestones.map(m => ({
      title: m.title,
      amountRupees: m.amount,
      status: m.status,
      meaning: MILESTONE_MEANING[m.status] || m.status
    })),
    // payment details are the paying client's (and admins') business
    payment: latestPayment && user.role !== 'lawyer' ? {
      status: latestPayment.status,
      failureReason: latestPayment.failureReason || null,
      flaggedForRefund: !!latestPayment.needsRefund
    } : null,
    recentMessages: messages.map(m => ({
      from: m.senderRole === 'system' ? 'Counsel Circle (system)' : `${m.senderName} (${m.senderRole})`,
      at: m.timestamp,
      text: clip(m.message, 400)
    }))
  };
}

// Next steps, decided by code from the case state, NOT by the AI: these are
// what the user can actually do in the app right now.
//   action: 'pay' | 'open-case' | 'find-lawyer' | null (information only)
function suggestedActions(store, user, c) {
  const ms = store.milestones.filter(m => m.caseId === c.id);
  const out = [];
  const add = (label, action) => out.push({ label, action, caseId: c.id });

  if (user.role === 'client' || user.role === 'admin') {
    if (c.status === 'intake') add('Choose a verified advocate for this case', 'find-lawyer');
    if (c.status === 'awaiting_payment') add('Complete the payment to confirm the booking', 'pay');
    if (c.status === 'booked' || c.status === 'matching') add('Nothing to do: waiting for the advocate to accept', null);
    if (ms.some(m => m.status === 'under_review')) add('Review the deliverable and approve it to release the payment', 'open-case');
    if (c.status === 'in_progress' && ms.length && ms.every(m => m.status === 'completed_and_released')) {
      add('All milestones are released: close the matter and rate your advocate', 'open-case');
    }
  }
  if (user.role === 'lawyer') {
    if (c.status === 'booked' || c.status === 'matching') add('Accept or decline this case request', 'open-case');
    if (c.status === 'in_progress' && ms.some(m => m.status === 'funded_in_escrow')) add('Submit the deliverable for the funded milestone', 'open-case');
    if (ms.some(m => m.status === 'under_review')) add('Waiting for the client to approve your deliverable', null);
  }
  return out;
}

// Anonymised outcomes of resolved cases in one legal area.
// k-anonymity: with fewer than MIN_GROUP cases, statistics could point at
// one real person ("the only cheque case in Mysuru settled in 12 days"), so
// nothing is shown. Only aggregates leave this function: no names, titles,
// comments or ids.
const MIN_GROUP = 3;

function outcomeStats(store, categoryId) {
  if (!categoryId) return null;
  const rows = [];
  for (const r of store.reviews) {
    const c = store.cases.find(x => x.id === r.caseId);
    if (!c || c.categoryId !== categoryId) continue;
    const days = c.createdAt && r.date ? Math.max(0, Math.round((new Date(r.date) - new Date(c.createdAt)) / 86400000)) : null;
    rows.push({ outcome: r.outcome, rating: Number(r.rating), days, price: c.escrow ? c.escrow.totalAmount : null });
  }
  if (rows.length < MIN_GROUP) return { categoryId, enoughData: false, count: rows.length };

  const median = arr => {
    const v = arr.filter(x => typeof x === 'number' && !Number.isNaN(x)).sort((a, b) => a - b);
    if (!v.length) return null;
    const mid = Math.floor(v.length / 2);
    return v.length % 2 ? v[mid] : Math.round((v[mid - 1] + v[mid]) / 2);
  };
  const pct = name => Math.round(100 * rows.filter(r => r.outcome === name).length / rows.length);
  return {
    categoryId,
    enoughData: true,
    count: rows.length,
    resolvedPercent: pct('resolved'),
    settledPercent: pct('settled'),
    partlyResolvedPercent: pct('partially_resolved'),
    medianDaysToClose: median(rows.map(r => r.days)),
    medianPriceRupees: median(rows.map(r => r.price)),
    averageRating: Math.round(10 * rows.reduce((s, r) => s + r.rating, 0) / rows.length) / 10
  };
}

module.exports = { canSeeCase, casesOf, describeCase, suggestedActions, outcomeStats, STATUS_MEANING, MIN_GROUP };
