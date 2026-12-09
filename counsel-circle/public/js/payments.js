// Frontend side of payments. The server decides the price and creates the
// order (POST /api/cases/:id/book); this file only opens the checkout and
// reports the result back to the server, which checks it before funding.
(function () {
  const CHECKOUT_SRC = 'https://checkout.razorpay.com/v1/checkout.js';
  let checkoutLoading = null;

  // Load Razorpay's checkout script only when someone actually pays
  function loadCheckout() {
    if (window.Razorpay) return Promise.resolve();
    if (!checkoutLoading) {
      checkoutLoading = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = CHECKOUT_SRC;
        s.onload = () => resolve();
        s.onerror = () => { checkoutLoading = null; reject(new Error('Could not load the payment window.')); };
        document.head.appendChild(s);
      });
    }
    return checkoutLoading;
  }

  const rupees = paise => (paise / 100).toLocaleString('en-IN');

  window.Payments = {
    // payment = the "payment" object returned by POST /api/cases/:id/book
    start: async function (payment, caseId) {
      if (!payment) return;
      if (payment.provider === 'razorpay') return this.openRazorpay(payment, caseId);
      return this.openSimulated(payment, caseId);
    },

    openRazorpay: async function (payment, caseId) {
      try {
        await loadCheckout();
      } catch (e) {
        window.showToast('Payment Unavailable', e.message + ' Your booking is saved; try again from the case page.', 'error');
        return;
      }
      const me = (window.AppState.data && window.AppState.data.users || []).find(u => u.id === window.AppState.currentUserId) || {};
      const rzp = new window.Razorpay({
        key: payment.keyId,                 // public key id; the secret stays on the server
        order_id: payment.orderId,          // amount and currency are fixed by this order
        amount: payment.amountPaise,
        currency: payment.currency,
        name: 'Counsel Circle',
        description: payment.description,
        prefill: { name: me.name || '', email: me.email || '', contact: me.phone || '' },
        theme: { color: '#059669' },
        // Checkout calls this with razorpay_order_id / _payment_id / _signature
        handler: response => this.confirm(response, caseId),
        modal: {
          ondismiss: () => window.showToast('Payment Not Completed', 'Your booking is saved. You can complete the payment from the case page.', 'info')
        }
      });
      rzp.on('payment.failed', resp => {
        const reason = resp && resp.error && resp.error.description;
        window.showToast('Payment Failed', reason || 'The payment did not go through. You can try again.', 'error');
      });
      rzp.open();
    },

    // Development only: the server refuses this provider in production
    openSimulated: function (payment, caseId) {
      window.showModal(`
        <div class="bg-white rounded-3xl max-w-md w-full p-6 space-y-5 shadow-2xl border border-slate-100">
          <div class="flex items-center justify-between border-b pb-3">
            <h3 class="text-base font-bold text-slate-900">Test Payment</h3>
            <button onclick="window.closeModal()" class="text-slate-400 hover:text-slate-600 text-lg">&times;</button>
          </div>
          <div class="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] leading-relaxed">
            <strong>Test mode:</strong> no real money moves. This server has no Razorpay keys configured,
            so payments are simulated. Add test keys in .env to use the real Razorpay checkout.
          </div>
          <div class="flex justify-between text-sm">
            <span class="text-slate-600">${esc(payment.description)}</span>
            <strong class="text-slate-900">₹${rupees(payment.amountPaise)}</strong>
          </div>
          <div class="flex gap-3">
            <button onclick="window.Payments.simulate(${jsArg(payment.orderId)}, ${jsArg(caseId)}, 'failure')"
              class="flex-1 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50">
              Simulate failure
            </button>
            <button onclick="window.Payments.simulate(${jsArg(payment.orderId)}, ${jsArg(caseId)}, 'success')"
              class="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold">
              Pay ₹${rupees(payment.amountPaise)} (test)
            </button>
          </div>
        </div>
      `);
    },

    simulate: function (orderId, caseId, outcome) {
      window.closeModal();
      return this.confirm({ orderId, simulate: outcome }, caseId);
    },

    // Report the checkout result; the SERVER verifies it before funding.
    confirm: async function (body, caseId) {
      window.showToast('Confirming Payment', 'Verifying your payment with the server...', 'info');
      const res = await window.api.verifyPayment(body);
      if (res.success && res.data.funded) {
        await window.refreshData();
        window.showToast('Payment Received', 'Funds are held in escrow and your advocate has received the case brief.', 'success');
        window.navigate('case-workspace', { caseId });
      } else if (res.success && res.data.needsRefund) {
        window.showToast('Payment Flagged for Refund', 'This payment was for an older booking of this case. It will be refunded.', 'info');
      } else {
        await window.refreshData();
        window.showToast('Payment Not Confirmed', res.error || 'The payment could not be verified.', 'error');
      }
    },

    // "Complete payment" on a case that was booked but not paid: ask the
    // server for a fresh order for the same advocate and package.
    retry: async function (caseId) {
      const c = (window.AppState.data.cases || []).find(x => x.id === caseId);
      if (!c || !c.lawyerId) return;
      const res = await window.api.bookLawyer(caseId, c.lawyerId, c.escrow ? c.escrow.packageId : undefined);
      if (!res.success) {
        window.showToast('Payment Unavailable', res.error || 'Could not start the payment.', 'error');
        return;
      }
      await window.refreshData();
      this.start(res.payment, caseId);
    }
  };
})();
