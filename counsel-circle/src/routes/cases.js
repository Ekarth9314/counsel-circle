'use strict';
// The case lifecycle: create, book, accept / decline, milestones, messages, review.

const crypto = require('crypto');
const { calculateLawyerMatches } = require('../services/legalEngine');
const { requireAuth } = require('../auth');
const { denyCase, isAssignedLawyer, isCaseOwner, lawyerProfileOf } = require('../permissions');
const { newId, readStore, writeStore } = require('../store');
const { sendJson } = require('../http');
const { getPaymentProvider, rupeesToPaise, PaymentError } = require('../services/payments');

module.exports = function registerCaseRoutes(router) {
  // 4. POST /api/cases - Create new case with AI brief
  router.post('/api/cases', ({ req, res, getJsonBody }) => {
    // Guests may start an intake before signing up, so a token is optional here.
    // But if a token IS sent it must be valid and belong to a client.
    let creator = null;
    if (req.headers['authorization']) {
      const auth = requireAuth(req, res, ['client']);
      if (!auth) return;
      creator = auth.user;
    }
    getJsonBody((err, body) => {
      if (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Invalid JSON' }));
        return;
      }
      const store = readStore();
      // Random, unguessable id: an unclaimed guest case can be claimed by whoever
      // books it first, so its id must not be guessable like "case-1234".
      const newCaseId = `case-${crypto.randomUUID()}`;
      const newCase = {
        id: newCaseId,
        // Owner comes from the token, NEVER from body.clientId (which anyone can fake).
        // null = guest intake, claimed by the client who books it.
        clientId: creator ? creator.id : null,
        lawyerId: null,
        categoryId: body.categoryId || 'tenant-disputes',
        title: body.title || 'Legal Consultation Request',
        rawProblem: body.rawProblem || '',
        urgency: body.urgency || 'medium',
        budget: Number(body.budget || 3000),
        city: body.city || 'Bengaluru',
        status: 'intake',
        stage: 'case_intake',
        createdAt: new Date().toISOString(),
        aiSummary: body.aiSummary || null,
        escrow: null
      };

      store.cases.unshift(newCase);
      writeStore(store);

      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, data: newCase }));
    });
  });

  // 5. POST /api/cases/:id/book - Book a lawyer and create the payment order.
  //    Escrow is funded only when the payment is confirmed (routes/payments.js).
  router.post('/api/cases/:id/book', ({ req, res, params, getJsonBody }) => {
    const caseId = params.id;
    const auth = requireAuth(req, res, ['client']); // only clients book (and pay)
    if (!auth) return;
    getJsonBody(async (err, body) => {
      if (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Invalid JSON' }));
        return;
      }

      // Checks shared by both passes below (before and after the provider call)
      const validate = (store) => {
        const currentCase = store.cases.find(c => c.id === caseId);
        if (!currentCase) return { status: 404, error: 'Case not found' };
        // Your own case, or an unclaimed guest intake (which you now claim)
        if (currentCase.clientId && currentCase.clientId !== auth.user.id) return { deny: true };
        // 'awaiting_payment': booked but not paid yet, so the client may change
        // advocate / package or simply retry the payment
        if (currentCase.status !== 'intake' && currentCase.status !== 'awaiting_payment') {
          return { status: 409, error: 'This case is already booked.' };
        }
        const lawyer = store.lawyers.find(l => l.id === body.lawyerId);
        if (!lawyer || lawyer.verificationStatus !== 'verified' || !lawyer.acceptingCases) {
          return { status: 400, error: 'Choose a verified advocate who is accepting cases.' };
        }
        return { currentCase, lawyer };
      };
      const fail = (v) => v.deny ? denyCase(res) : sendJson(res, v.status, { success: false, error: v.error });

      let store = readStore();
      let v = validate(store);
      if (!v.currentCase) return fail(v);

      const provider = getPaymentProvider();
      if (!provider) {
        return sendJson(res, 503, { success: false, error: 'Online payments are not configured on this server yet.' });
      }

      const packages = Array.isArray(v.lawyer.packages) ? v.lawyer.packages : [];
      const pkg = packages.find(p => p.id === body.packageId) || packages[0] || null;
      // Price always comes from the server's data, never from the request body
      const totalAmount = pkg ? pkg.price : (Number(v.lawyer.consultationFee) || 2500);
      const amountPaise = rupeesToPaise(totalAmount);
      if (!(amountPaise > 0)) return sendJson(res, 400, { success: false, error: 'This package has no valid price.' });
      const commissionPercent = store.adminSettings.platformCommissionPercent || 12;
      const platformFee = Math.round((totalAmount * commissionPercent) / 100);
      const lawyerPayout = totalAmount - platformFee;

      // Ask the provider for an order. This is a network call: other requests
      // run while we wait, so everything is read and checked AGAIN afterwards.
      const paymentRowId = newId('pay');
      let order;
      try {
        order = await provider.createOrder({
          amountPaise,
          currency: 'INR',
          receipt: paymentRowId.slice(0, 40), // Razorpay: max 40 characters
          notes: { caseId, lawyerId: v.lawyer.id }
        });
      } catch (payErr) {
        if (payErr instanceof PaymentError) return sendJson(res, payErr.status, { success: false, error: payErr.message });
        throw payErr;
      }

      store = readStore();
      v = validate(store);
      if (!v.currentCase) return fail(v); // e.g. a double click already paid for it
      const { currentCase, lawyer } = v;

      // An earlier unpaid order for this case is replaced by this one
      for (const p of store.payments) {
        if (p.caseId === caseId && p.status === 'created') p.status = 'superseded';
      }
      // ... and so is its not-yet-funded milestone
      store.milestones = store.milestones.filter(m => !(m.caseId === caseId && m.status === 'awaiting_payment'));

      store.payments.push({
        id: paymentRowId,
        caseId,
        clientId: auth.user.id,
        provider: provider.name,
        providerOrderId: order.orderId,
        providerPaymentId: null,
        amountPaise,
        currency: 'INR',
        status: 'created',
        needsRefund: false,
        failureReason: null,
        createdAt: new Date().toISOString(),
        paidAt: null
      });

      currentCase.clientId = auth.user.id;
      currentCase.lawyerId = lawyer.id;
      currentCase.status = 'awaiting_payment'; // the lawyer sees it only once it is paid
      currentCase.stage = 'payment_pending';
      currentCase.escrow = {
        packageId: pkg ? pkg.id : 'custom',
        packageName: pkg ? pkg.title : 'Standard Legal Package',
        totalAmount,
        platformFee,
        lawyerPayout,
        status: 'awaiting_payment',
        provider: provider.name,
        orderId: order.orderId,
        bookedAt: new Date().toISOString()
      };

      // Initial milestone: funded once the payment is confirmed
      store.milestones.push({
        id: newId('ms'),
        caseId: currentCase.id,
        title: pkg ? pkg.title : 'Initial Case Review & Statutory Notice',
        description: pkg ? pkg.description : 'Examine facts, prepare and serve notice on opposite party.',
        amount: totalAmount,
        status: 'awaiting_payment',
        deliverableUrl: null,
        completedAt: null
      });

      writeStore(store);
      return sendJson(res, 200, {
        success: true,
        data: currentCase,
        // what the browser needs to open the checkout (never the secret key)
        payment: {
          provider: provider.name,
          orderId: order.orderId,
          amountPaise,
          currency: 'INR',
          keyId: provider.publicKey,
          description: `${pkg ? pkg.title : 'Legal package'} - ${lawyer.name}`
        }
      });
    });
  });

  // 6. POST /api/cases/:id/accept - Lawyer accepts case request
  router.post('/api/cases/:id/accept', ({ req, res, params }) => {
    const caseId = params.id;
    const auth = requireAuth(req, res, ['lawyer']);
    if (!auth) return;
    const store = auth.store;
    const currentCase = store.cases.find(c => c.id === caseId);
    if (!currentCase) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Case not found' }));
      return;
    }
    if (!isAssignedLawyer(store, auth.user, currentCase)) {
      return denyCase(res, 'This case is not assigned to you.');
    }
    if (currentCase.status !== 'booked' && currentCase.status !== 'matching') {
      return sendJson(res, 409, { success: false, error: `Case cannot be accepted while it is "${currentCase.status}".` });
    }

    const lawyer = store.lawyers.find(l => l.id === currentCase.lawyerId);
    if (lawyer && lawyer.verificationStatus !== 'verified') {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        success: false,
        error: `Bar Council ID (${lawyer.barId}) is pending compliance verification by the Platform Administrator. You cannot accept client matters until approved.`
      }));
      return;
    }

    currentCase.status = 'in_progress';
    currentCase.stage = 'lawyer_engaged';

    store.case_messages.push({
      id: newId('msg'),
      caseId: currentCase.id,
      senderId: currentCase.lawyerId,
      senderName: lawyer ? lawyer.name : 'Advocate',
      senderRole: 'lawyer',
      message: `Greetings! I have reviewed your AI case brief and accepted your case. I am starting work on the initial filings. Feel free to share any additional documents here.`,
      timestamp: new Date().toISOString()
    });

    writeStore(store);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, data: currentCase }));
  });

  // 7. POST /api/cases/:id/decline - Lawyer declines case (auto re-route to next best match)
  router.post('/api/cases/:id/decline', ({ req, res, params }) => {
    const caseId = params.id;
    const auth = requireAuth(req, res, ['lawyer']);
    if (!auth) return;
    const store = auth.store;
    const currentCase = store.cases.find(c => c.id === caseId);
    if (!currentCase) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Case not found' }));
      return;
    }
    if (!isAssignedLawyer(store, auth.user, currentCase)) {
      return denyCase(res, 'This case is not assigned to you.');
    }
    if (currentCase.status !== 'booked' && currentCase.status !== 'matching') {
      return sendJson(res, 409, { success: false, error: `Case cannot be declined while it is "${currentCase.status}".` });
    }

    const prevLawyerId = currentCase.lawyerId;
    const matches = calculateLawyerMatches(currentCase, store);
    const nextMatch = matches.find(m => m.lawyer.id !== prevLawyerId);

    if (nextMatch) {
      currentCase.lawyerId = nextMatch.lawyer.id;
      currentCase.status = 'matching';
      currentCase.stage = 'lawyer_reviewing';
      store.case_messages.push({
        id: newId('msg'),
        caseId: currentCase.id,
        senderId: 'system',
        senderName: 'Counsel Circle Matchmaker',
        senderRole: 'system',
        message: `Previous counsel had a scheduling conflict. Case automatically re-routed to next top-ranked advocate: ${nextMatch.lawyer.name} (${nextMatch.matchScore}% Match).`,
        timestamp: new Date().toISOString()
      });
    }

    writeStore(store);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, data: currentCase, nextLawyer: nextMatch ? nextMatch.lawyer : null }));
  });

  // 8. POST /api/cases/:id/milestones/:msId/deliver - Lawyer marks milestone completed
  router.post('/api/cases/:id/milestones/:msId/deliver', ({ req, res, params }) => {
    const caseId = params.id;
    const msId = params.msId;
    const auth = requireAuth(req, res, ['lawyer']);
    if (!auth) return;
    const store = auth.store;
    const milestone = store.milestones.find(m => m.id === msId && m.caseId === caseId);
    const currentCase = store.cases.find(c => c.id === caseId);

    if (!milestone || !currentCase) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Milestone not found' }));
      return;
    }
    if (!isAssignedLawyer(store, auth.user, currentCase)) {
      return denyCase(res, 'Only the advocate assigned to this case can submit deliverables.');
    }
    if (currentCase.status !== 'in_progress') {
      return sendJson(res, 409, { success: false, error: 'Accept the case before submitting deliverables.' });
    }
    if (milestone.status !== 'funded_in_escrow') {
      return sendJson(res, 409, { success: false, error: `Milestone is "${milestone.status}" and cannot be delivered again.` });
    }

    milestone.status = 'under_review';
    milestone.deliverableUrl = 'Advocate_Signed_Statutory_Notice_vFinal.pdf';
    currentCase.stage = 'notice_drafted';

    const assignedLawyer = lawyerProfileOf(store, auth.user);
    store.case_messages.push({
      id: newId('msg'),
      caseId: caseId,
      senderId: assignedLawyer.id,
      senderName: assignedLawyer.name,
      senderRole: 'lawyer',
      message: `I have finalized and uploaded the deliverable for "${milestone.title}". Please review the attached notice document. Once satisfied, click 'Approve Deliverable' to release the milestone funds from escrow.`,
      attachment: {
        title: 'Advocate_Signed_Statutory_Notice_vFinal.pdf',
        size: '310 KB'
      },
      timestamp: new Date().toISOString()
    });

    writeStore(store);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, data: milestone }));
  });

  // 9. POST /api/cases/:id/milestones/:msId/release - Client releases escrow funds
  router.post('/api/cases/:id/milestones/:msId/release', ({ req, res, params }) => {
    const caseId = params.id;
    const msId = params.msId;
    const auth = requireAuth(req, res, ['client']); // only the paying client releases money
    if (!auth) return;
    const store = auth.store;
    const milestone = store.milestones.find(m => m.id === msId && m.caseId === caseId);
    const currentCase = store.cases.find(c => c.id === caseId);

    if (!milestone || !currentCase) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Milestone not found' }));
      return;
    }
    if (!isCaseOwner(auth.user, currentCase)) {
      return denyCase(res, 'Only the client who owns this case can release its escrow.');
    }
    // Money only moves after the advocate has delivered and the client reviewed it
    if (milestone.status !== 'under_review') {
      return sendJson(res, 409, {
        success: false,
        error: milestone.status === 'completed_and_released'
          ? 'This milestone has already been released.'
          : 'The advocate has not submitted a deliverable for this milestone yet.'
      });
    }

    milestone.status = 'completed_and_released';
    milestone.completedAt = new Date().toISOString();

    currentCase.stage = 'notice_served';
    // The case's escrow is "released" only once EVERY milestone has been released
    const caseMilestones = store.milestones.filter(m => m.caseId === caseId);
    if (currentCase.escrow && caseMilestones.every(m => m.status === 'completed_and_released')) {
      currentCase.escrow.status = 'released';
    }

    store.case_messages.push({
      id: newId('msg'),
      caseId: caseId,
      senderId: 'system',
      senderName: 'Counsel Circle Escrow',
      senderRole: 'system',
      message: `Milestone "${milestone.title}" approved by client! ₹${milestone.amount.toLocaleString('en-IN')} escrow payment has been released to advocate payout balance.`,
      timestamp: new Date().toISOString()
    });

    writeStore(store);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, data: milestone }));
  });

  // 10. POST /api/cases/:id/messages - Send chat message
  router.post('/api/cases/:id/messages', ({ req, res, params, getJsonBody }) => {
    const caseId = params.id;
    const auth = requireAuth(req, res, ['client', 'lawyer', 'admin']);
    if (!auth) return;
    getJsonBody((err, body) => {
      if (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Invalid JSON' }));
        return;
      }
      const store = readStore();
      const currentCase = store.cases.find(c => c.id === caseId);
      if (!currentCase) {
        return sendJson(res, 404, { success: false, error: 'Case not found' });
      }
      // Only the people on this case (or an admin) may post in its chat
      const allowed = auth.user.role === 'admin'
        || isCaseOwner(auth.user, currentCase)
        || isAssignedLawyer(store, auth.user, currentCase);
      if (!allowed) return denyCase(res);

      const text = typeof body.message === 'string' ? body.message.trim() : '';
      if (!text || text.length > 5000) {
        return sendJson(res, 400, { success: false, error: 'Message must be 1 to 5000 characters.' });
      }

      const newMsg = {
        id: newId('msg'),
        caseId: caseId,
        // Sender comes from the token. Before, anyone could post as anyone
        // by setting senderId/senderName/senderRole in the request body.
        senderId: auth.user.id,
        senderName: auth.user.name,
        senderRole: auth.user.role,
        message: text,
        attachment: body.attachment || null,
        timestamp: new Date().toISOString()
      };

      store.case_messages.push(newMsg);
      writeStore(store);

      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, data: newMsg }));
    });
  });

  // 11. POST /api/cases/:id/close-review - Close case & write review
  router.post('/api/cases/:id/close-review', ({ req, res, params, getJsonBody }) => {
    const caseId = params.id;
    const auth = requireAuth(req, res, ['client']);
    if (!auth) return;
    getJsonBody((err, body) => {
      if (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Invalid JSON' }));
        return;
      }
      const store = readStore();
      const currentCase = store.cases.find(c => c.id === caseId);
      if (!currentCase) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Case not found' }));
        return;
      }
      // Only the client of this case can close it and review THEIR advocate:
      // stops fake reviews that inflate or damage a lawyer's rating
      if (!isCaseOwner(auth.user, currentCase)) {
        return denyCase(res, 'Only the client who owns this case can close and review it.');
      }
      if (currentCase.status !== 'in_progress' || !currentCase.lawyerId) {
        return sendJson(res, 409, { success: false, error: 'Only an active case with an engaged advocate can be closed and reviewed.' });
      }
      const rating = Math.round(Number(body.rating));
      if (!(rating >= 1 && rating <= 5)) {
        return sendJson(res, 400, { success: false, error: 'Rating must be between 1 and 5.' });
      }

      currentCase.status = 'closed';
      currentCase.stage = 'resolved';

      const newReview = {
        id: newId('rev'),
        caseId: currentCase.id,
        lawyerId: currentCase.lawyerId,
        clientId: currentCase.clientId,
        clientName: auth.user.name, // from the token, not the request body
        rating,
        comment: typeof body.comment === 'string' && body.comment.trim()
          ? body.comment.trim().slice(0, 2000)
          : 'Case settled successfully. Highly recommend Counsel Circle!',
        outcome: ['resolved', 'settled', 'partially_resolved'].includes(body.outcome) ? body.outcome : 'resolved',
        date: new Date().toISOString().split('T')[0]
      };

      store.reviews.unshift(newReview);

      // Update lawyer's completed cases and rating
      const lawyer = store.lawyers.find(l => l.id === currentCase.lawyerId);
      if (lawyer) {
        lawyer.completedCases = (lawyer.completedCases || 0) + 1;
        if (newReview.outcome === 'resolved' || newReview.outcome === 'settled') {
          lawyer.settledCount = (lawyer.settledCount || 0) + 1;
        }
      }

      writeStore(store);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, data: { case: currentCase, review: newReview } }));
    });
  });
};
