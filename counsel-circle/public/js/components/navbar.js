// Counsel Circle - Navbar & Authorization Guard Component
window.NavbarComponent = {
  updateUserHeader: function() {
    const container = document.getElementById('nav-user-container');
    if (!container) return;

    const store = window.AppState.data;
    const currentId = window.AppState.currentUserId;
    const role = window.AppState.currentUserRole;

    // Guest / Not signed in state
    if (!currentId || role === 'guest') {
      container.innerHTML = `
        <div class="flex items-center gap-1.5">
          <button 
            onclick="window.AuthModalComponent.open('client-login')"
            class="px-3 py-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition"
          >
            Sign In
          </button>
          <button 
            onclick="window.AuthModalComponent.open('client-register')"
            class="px-3 py-1.5 text-xs font-bold bg-brand-600 hover:bg-brand-700 text-white rounded-xl shadow-sm transition active:scale-95"
          >
            Client Sign Up
          </button>
        </div>
      `;
      lucide.createIcons();
      return;
    }

    const user = store && store.users ? store.users.find(u => u.id === currentId) : null;
    const lawyer = role === 'lawyer' && store && store.lawyers ? store.lawyers.find(l => l.userId === currentId || l.id === currentId) : null;

    const roleBadges = {
      client: '<span class="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 text-[10px] font-bold">Client</span>',
      lawyer: `<span class="px-2 py-0.5 rounded-full ${lawyer && lawyer.verificationStatus === 'verified' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'} text-[10px] font-bold flex items-center gap-1">
        <i data-lucide="shield-check" class="w-3 h-3"></i>
        ${esc(lawyer && lawyer.verificationStatus === 'verified' ? (lawyer.barId || 'Verified Advocate') : 'Pending Bar Audit')}
      </span>`,
      admin: '<span class="px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 text-[10px] font-bold">Compliance Admin</span>'
    };

    container.innerHTML = `
      <div class="flex items-center gap-2 bg-slate-50 border border-slate-200 px-2.5 py-1.5 rounded-xl text-xs">
        <img 
          src="${esc(user ? user.avatar : (lawyer ? lawyer.avatar : 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=150&q=80'))}" 
          alt="${esc(user ? user.name : 'User')}" 
          class="w-6 h-6 rounded-full object-cover border border-slate-300"
        />
        <div class="hidden sm:flex flex-col text-left">
          <span class="font-bold text-slate-800 leading-tight text-[11px]">${esc(user ? user.name : (lawyer ? lawyer.name : 'User'))}</span>
          ${roleBadges[role] || ''}
        </div>
        <div class="flex items-center gap-1 ml-1 border-l pl-1.5 border-slate-200">
          <button 
            onclick="window.AuthModalComponent.logout()"
            title="Sign Out"
            class="p-1 hover:bg-rose-100 rounded-lg text-slate-400 hover:text-rose-700 transition"
          >
            <i data-lucide="log-out" class="w-3.5 h-3.5"></i>
          </button>
        </div>
      </div>
    `;

    lucide.createIcons();
  },

  onNavClick: function(targetView) {
    const currentRole = window.AppState.currentUserRole;
    const currentId = window.AppState.currentUserId;

    // Role Guard: Client Portal
    if (targetView === 'client-portal') {
      if (!currentId || currentRole === 'guest') {
        window.showToast(
          'Sign In Required',
          'Please sign in or create a Client account to view your cases.',
          'info'
        );
        window.AuthModalComponent.open('client-login');
        return;
      }

      if (currentRole === 'client' || currentRole === 'admin') {
        window.navigate('client-portal');
      } else {
        window.showToast(
          'Client Portal Access',
          'You are currently signed in as an Advocate. Sign in with a Client account to view client cases.',
          'warning'
        );
        window.AuthModalComponent.open('client-login');
      }
      return;
    }

    // Role Guard: Lawyer Desk
    if (targetView === 'lawyer-portal') {
      if (!currentId || currentRole === 'guest') {
        window.showToast(
          'Advocate Authorization Required',
          'Please sign in with your Advocate account to access the Lawyer Desk.',
          'info'
        );
        window.AuthModalComponent.open('lawyer-login');
        return;
      }

      if (currentRole === 'lawyer' || currentRole === 'admin') {
        window.navigate('lawyer-portal');
      } else {
        window.showToast(
          'Advocate Authorization Required',
          'The Lawyer Desk is reserved for Bar Council verified advocates.',
          'warning'
        );
        window.AuthModalComponent.open('lawyer-login');
      }
      return;
    }

    // Role Guard: Admin Desk
    if (targetView === 'admin-portal') {
      if (currentRole === 'admin') {
        window.navigate('admin-portal');
      } else {
        window.showToast(
          'Admin Credentials Required',
          'The Compliance Desk is restricted to Counsel Circle administrators.',
          'warning'
        );
        window.AuthModalComponent.open('admin-login');
      }
      return;
    }

    // Default public navigation
    window.navigate(targetView);
  }
};
