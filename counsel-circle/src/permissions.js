'use strict';
// Authorization: who may touch which case, and which slice of the data
// each role receives from GET /api/state.

const { publicUser } = require('./auth');
const { sendJson } = require('./http');

// --- Case permissions (authorization) ---
// Authentication = WHO you are (the JWT). Authorization = WHAT you may do.
// Role alone is not enough: a client may only touch THEIR OWN cases, and a
// lawyer only the cases ASSIGNED to them. Checking ownership prevents IDOR
// (Insecure Direct Object Reference): changing an id in the URL to reach
// someone else's data.

function lawyerProfileOf(store, user) {
  return user && user.role === 'lawyer' ? store.lawyers.find(l => l.userId === user.id) || null : null;
}

function isCaseOwner(user, caseObj) {
  return user.role === 'client' && caseObj.clientId === user.id;
}

function isAssignedLawyer(store, user, caseObj) {
  const profile = lawyerProfileOf(store, user);
  return !!profile && caseObj.lawyerId === profile.id;
}

// 404 when the case does not exist; 403 when it exists but is not yours.
// (Some APIs return 404 for both so they do not reveal which ids exist.)
function denyCase(res, message) {
  sendJson(res, 403, { success: false, error: message || 'You do not have access to this case.' });
}

// --- What each role may see in GET /api/state ---
// Principle of least privilege: send each user only the data their screens need.
// Filtering happens on the SERVER; hiding things in the UI is not security,
// because anyone can call the API directly.

// Fields of another user that are safe to show (no email, phone, ids of logins)
function publicProfile(user) {
  return { id: user.id, name: user.name, role: user.role, avatar: user.avatar, city: user.city, language: user.language };
}

// Lawyer profile as the public marketplace sees it (no certificate file, no internal flags)
function publicLawyer(lawyer) {
  const { barCertificate, ...rest } = lawyer;
  return rest;
}

/**
 * @param store          full data store
 * @param user           signed-in user, or null for a guest
 * @param includeCaseId  an UNCLAIMED guest case the caller created (they know its random UUID)
 */
// An advocate's photo is stored on their user record; the marketplace cards
// read it from the advocate profile, so copy it across (a public photo only).
function withAvatar(lawyer, users) {
  if (lawyer.avatar) return lawyer;
  const owner = users.find(u => u.id === lawyer.userId);
  return owner && owner.avatar ? { ...lawyer, avatar: owner.avatar } : lawyer;
}

function buildVisibleState(store, user, includeCaseId) {
  const all = {
    categories: store.categories || [],
    users: store.users || [],
    lawyers: (store.lawyers || []).map(l => withAvatar(l, store.users || [])),
    cases: store.cases || [],
    milestones: store.milestones || [],
    case_messages: store.case_messages || [],
    reviews: store.reviews || [],
    disputes: store.disputes || [],
    adminSettings: store.adminSettings || {}
  };

  // Admin: everything (still never passwords)
  if (user && user.role === 'admin') {
    return { ...all, users: all.users.map(publicUser) };
  }

  // Which cases may this person see?
  const myLawyer = lawyerProfileOf(all, user);
  const visibleCases = all.cases.filter(c => {
    if (user && user.role === 'client' && c.clientId === user.id) return true;
    if (myLawyer && c.lawyerId === myLawyer.id) return true;
    // A guest intake that has not been claimed yet, requested by its exact id
    if (includeCaseId && c.id === includeCaseId && !c.clientId) return true;
    return false;
  });
  const caseIds = new Set(visibleCases.map(c => c.id));

  // People: yourself in full (minus password), the other party on your cases as a public profile
  const users = [];
  if (user) users.push(publicUser(user));
  const counterpartIds = new Set();
  for (const c of visibleCases) {
    if (c.clientId) counterpartIds.add(c.clientId);
    const caseLawyer = all.lawyers.find(l => l.id === c.lawyerId);
    if (caseLawyer) counterpartIds.add(caseLawyer.userId);
  }
  for (const u of all.users) {
    if (counterpartIds.has(u.id) && (!user || u.id !== user.id)) users.push(publicProfile(u));
  }

  // Marketplace shows verified advocates; a lawyer always sees their own profile
  const lawyers = all.lawyers
    .filter(l => l.verificationStatus === 'verified' || (myLawyer && l.id === myLawyer.id))
    .map(l => (myLawyer && l.id === myLawyer.id) ? l : publicLawyer(l));

  return {
    categories: all.categories,
    users,
    lawyers,
    cases: visibleCases,
    milestones: all.milestones.filter(m => caseIds.has(m.caseId)),
    case_messages: all.case_messages.filter(m => caseIds.has(m.caseId)),
    // Reviews are public (that is their purpose), but not who wrote them by id
    reviews: all.reviews.map(({ clientId, ...rest }) => rest),
    disputes: all.disputes.filter(d => caseIds.has(d.caseId)),
    // Only what the booking screen needs
    adminSettings: { platformCommissionPercent: all.adminSettings.platformCommissionPercent }
  };
}

module.exports = {
  buildVisibleState,
  denyCase,
  isAssignedLawyer,
  isCaseOwner,
  lawyerProfileOf
};
