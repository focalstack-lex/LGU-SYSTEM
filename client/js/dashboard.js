// =============================================
// dashboard.js - Dashboard View Module
// =============================================

const Dashboard = (() => {

  let realtimeChannel = null;
  let _popoversBound = false;
  let _txListenerBound = false;
  let _nextEventFailed = false;

  async function load() {
    await Promise.all([loadStats(), loadNextEvent(), loadRecentTransactions(), loadAnnouncements()]);
    subscribeRealtime();
    bindPopovers();
    bindViewAll();

    // Listen for local updates (e.g. from Income tab)
    if (!_txListenerBound) {
      _txListenerBound = true;
      document.addEventListener('transaction-updated', () => {
        loadStats();
        loadRecentTransactions();
      });
    }
  }

  function setFinancialCardsUnavailable(unavailable) {
    document.querySelectorAll('.stat-balance, .stat-income, .stat-expense').forEach(card => {
      card.classList.toggle('is-unavailable', unavailable);
      card.classList.remove('hover-active');
      if (unavailable) {
        card.setAttribute('aria-disabled', 'true');
        card.setAttribute('tabindex', '-1');
      } else {
        card.removeAttribute('aria-disabled');
        card.setAttribute('tabindex', '0');
      }
    });
  }

  function bindPopovers() {
    if (_popoversBound) return;
    const cards = Array.from(document.querySelectorAll('.stat-card'));
    if (!cards.length) return;
    _popoversBound = true;

    let activeCard = null;
    let longPressTimer = null;
    let touchStartX = 0;
    let touchStartY = 0;
    let isTouchInteracting = false;
    let hasLongPressed = false;
    let suppressClickUntil = 0;

    function adjustPosition(card) {
      const popover = card.querySelector('.stat-popover');
      if (!popover) return;
      popover.style.transform = '';
      const rect = popover.getBoundingClientRect();
      const pad = 12;
      const vw = window.innerWidth;

      if (rect.right > vw - pad) {
        const overflow = rect.right - (vw - pad);
        popover.style.transform = `translateY(12px) translateX(-${overflow}px)`;
      } else if (rect.left < pad) {
        const overflow = pad - rect.left;
        popover.style.transform = `translateY(12px) translateX(${overflow}px)`;
      }
    }

    function showCard(card) {
      if (!card || card.classList.contains('is-unavailable')) return;
      if (activeCard && activeCard !== card) {
        activeCard.classList.remove('hover-active');
      }
      activeCard = card;
      card.classList.add('hover-active');
      adjustPosition(card);
    }

    function hideCard(card) {
      if (card) {
        card.classList.remove('hover-active');
        if (activeCard === card) activeCard = null;
      }
    }

    function hideAll() {
      cards.forEach(c => c.classList.remove('hover-active'));
      activeCard = null;
    }

    cards.forEach(card => {
      // Desktop mouse hover
      card.addEventListener('mouseenter', () => {
        if (!isTouchInteracting) showCard(card);
      });
      card.addEventListener('mouseleave', () => {
        if (!isTouchInteracting) hideCard(card);
      });

      // Mobile touch interactions: Touch & Hold + Finger Slide
      card.addEventListener('touchstart', (e) => {
        if (!e.touches || !e.touches[0]) return;
        isTouchInteracting = true;
        hasLongPressed = false;
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;

        clearTimeout(longPressTimer);
        longPressTimer = setTimeout(() => {
          hasLongPressed = true;
          showCard(card);
          if (navigator.vibrate) {
            try { navigator.vibrate(25); } catch {}
          }
        }, 220); // 220ms hold trigger
      }, { passive: true });

      card.addEventListener('touchmove', (e) => {
        if (!e.touches || !e.touches[0]) return;
        const touch = e.touches[0];
        const dist = Math.hypot(touch.clientX - touchStartX, touch.clientY - touchStartY);

        // Cancel long-press timer if finger moves > 10px before firing (allows smooth natural scrolling)
        if (dist > 10 && !hasLongPressed) {
          clearTimeout(longPressTimer);
        }

        // Finger slide scrubbing: switch popover to whichever card the finger slides over
        if (hasLongPressed || activeCard) {
          const el = document.elementFromPoint(touch.clientX, touch.clientY);
          const hoveredCard = el ? el.closest('.stat-card') : null;
          if (hoveredCard && hoveredCard !== activeCard) {
            showCard(hoveredCard);
            if (navigator.vibrate) {
              try { navigator.vibrate(15); } catch {}
            }
          }
        }
      }, { passive: true });

      card.addEventListener('touchend', () => {
        clearTimeout(longPressTimer);
        if (hasLongPressed) {
          // Keep popover open on release; suppress the immediate synthetic click
          suppressClickUntil = Date.now() + 350;
        }
        setTimeout(() => { isTouchInteracting = false; }, 350);
      });

      card.addEventListener('touchcancel', () => {
        clearTimeout(longPressTimer);
        isTouchInteracting = false;
      });

      // Tap / Click Handler
      card.addEventListener('click', (e) => {
        if (card.classList.contains('is-unavailable')) {
          e.stopPropagation();
          e.preventDefault();
          return;
        }
        const actionLink = e.target.closest('.stat-pop-action');
        if (actionLink) {
          e.stopPropagation();
          const targetView = actionLink.dataset.nav || card.dataset.nav;
          hideAll();
          if (targetView && typeof window.navigateTo === 'function') {
            window.navigateTo(targetView);
          }
          return;
        }

        // If long-press just ended, suppress navigation so user can view dropdown
        if (Date.now() < suppressClickUntil) {
          e.stopPropagation();
          e.preventDefault();
          return;
        }

        const isTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0) || (window.innerWidth <= 768);

        if (isTouch) {
          // On touch: first tap reveals the dropdown popover!
          if (activeCard !== card) {
            e.stopPropagation();
            e.preventDefault();
            showCard(card);
            return;
          }
        }

        // If already active or mouse click on desktop: navigate to target view
        const targetView = card.dataset.nav;
        if (targetView && typeof window.navigateTo === 'function') {
          e.stopPropagation();
          hideAll();
          window.navigateTo(targetView);
        }
      });
    });

    // Close any open popovers when tapping or clicking elsewhere
    const handleOutside = (e) => {
      if (!e.target.closest('.stat-card')) {
        hideAll();
      }
    };
    document.addEventListener('click', handleOutside);
    document.addEventListener('touchstart', (e) => {
      if (!e.target.closest('.stat-card')) {
        hideAll();
      }
    }, { passive: true });
  }

  async function loadStats() {
    const statsStateEl = document.getElementById('dashboard-stats-state');
    try {
      const summary = await Api.reports.summary();
      setFinancialCardsUnavailable(false);
      if (statsStateEl) statsStateEl.innerHTML = '';
      document.getElementById('stat-income').textContent    = UI.currency(summary.totalIncome);
      document.getElementById('stat-expense').textContent   = UI.currency(summary.totalExpense);
      document.getElementById('stat-balance').textContent   = UI.currency(summary.remainingBalance);
      loadMonthToDate();

      // Populate popover breakdowns with 1-tap action links
      document.getElementById('pop-income').innerHTML = `
        <div class="stat-pop-row"><span>Donations</span> <span>${UI.currency(summary.breakdown.donation)}</span></div>
        <div class="stat-pop-row"><span>Collections</span> <span>${UI.currency(summary.breakdown.collection)}</span></div>
        <div class="stat-pop-row"><span>Allocations In</span> <span>${UI.currency(summary.breakdown.allocation)}</span></div>
        <div class="stat-pop-row total"><span>Total Income</span> <span>${UI.currency(summary.totalIncome)}</span></div>
        <a class="stat-pop-action" data-nav="income"><span>View Total Income Tracker</span> <iconify-icon icon="solar:arrow-right-linear"></iconify-icon></a>
      `;

      const eventExpense = summary.totalExpense - summary.generalExpense;
      document.getElementById('pop-expense').innerHTML = `
        <div class="stat-pop-row"><span>General/Misc</span> <span>${UI.currency(summary.generalExpense)}</span></div>
        <div class="stat-pop-row"><span>Event Spending</span> <span>${UI.currency(eventExpense)}</span></div>
        <div class="stat-pop-row total"><span>Total Spent</span> <span>${UI.currency(summary.totalExpense)}</span></div>
        <a class="stat-pop-action" data-nav="transactions"><span>View Transactions Ledger</span> <iconify-icon icon="solar:arrow-right-linear"></iconify-icon></a>
      `;

      const netCashBalance = summary.totalIncome - summary.totalExpense;
      document.getElementById('pop-balance').innerHTML = `
        <div class="stat-pop-row income"><span>Total Income</span> <span>${UI.currency(summary.totalIncome)}</span></div>
        <div class="stat-pop-row expense"><span>Total Expenses</span> <span>-${UI.currency(summary.totalExpense)}</span></div>
        <div class="stat-pop-row" style="border-top:1px dashed var(--border);margin-top:0.25rem;padding-top:0.25rem;font-weight:600;"><span>Net Cash Balance</span> <span>${UI.currency(netCashBalance)}</span></div>
        <div class="stat-pop-row" style="color:var(--status-neutral)"><span>Unspent Envelopes</span> <span>-${UI.currency(Math.max(0, (summary.breakdown.reserved_envelopes || 0) - (summary.totalExpense - summary.generalExpense)))}</span></div>
        <div class="stat-pop-row total"><span>Available General Fund</span> <span>${UI.currency(summary.remainingBalance)}</span></div>
        <p style="font-size:0.75rem;color:var(--text-tertiary);margin-top:0.4rem;line-height:1.3;">Available General Fund = Net Cash Balance minus unspent event envelopes.</p>
        <a class="stat-pop-action" data-nav="reports"><span>View Financial Reports & Trends</span> <iconify-icon icon="solar:arrow-right-linear"></iconify-icon></a>
      `;

    } catch (err) {
      console.error('Stats load error:', err);
      setFinancialCardsUnavailable(true);
      const balanceEl = document.getElementById('stat-balance');
      const incomeEl = document.getElementById('stat-income');
      const expenseEl = document.getElementById('stat-expense');
      const incomeMonthEl = document.getElementById('stat-income-month');
      const expenseMonthEl = document.getElementById('stat-expense-month');
      if (balanceEl) balanceEl.textContent = 'Data unavailable';
      if (incomeEl) incomeEl.textContent = 'Data unavailable';
      if (expenseEl) expenseEl.textContent = 'Data unavailable';
      if (incomeMonthEl) incomeMonthEl.textContent = '';
      if (expenseMonthEl) expenseMonthEl.textContent = '';
      ['pop-balance', 'pop-income', 'pop-expense'].forEach(id => {
        const pop = document.getElementById(id);
        if (pop) pop.innerHTML = '';
      });
      if (statsStateEl) {
        UI.dataState(statsStateEl, {
          state: 'error',
          compact: true,
          title: 'Financial summary unavailable',
          message: err?.message || 'Could not load Student Council fund totals. Check your connection and try again.',
          retry: () => _nextEventFailed ? Promise.all([loadStats(), loadNextEvent()]) : loadStats()
        });
      }
    }
  }

  // Second line of the income and expense cards: this month's movement,
  // from the same monthly series the Reports tab charts.
  async function loadMonthToDate() {
    const incomeEl = document.getElementById('stat-income-month');
    const expenseEl = document.getElementById('stat-expense-month');
    if (!incomeEl || !expenseEl) return;
    try {
      const rows = await Api.reports.monthly();
      const key = new Date().toISOString().slice(0, 7);
      const row = (rows || []).find(r => r.month === key) || { income: 0, expense: 0 };
      incomeEl.textContent  = `${UI.currency(row.income)} this month`;
      expenseEl.textContent = `${UI.currency(row.expense)} this month`;
    } catch (err) {
      console.error('Month-to-date load error:', err);
      incomeEl.textContent = '';
      expenseEl.textContent = '';
    }
  }

  // Next upcoming event, in the slot the donations card used to hold.
  // Donations stay available as the breakdown inside Total Income.
  async function loadNextEvent() {
    const nameEl = document.getElementById('stat-next-event');
    const dateEl = document.getElementById('stat-next-event-date');
    const card = nameEl?.closest('.stat-event');
    if (!nameEl || !dateEl) return;
    try {
      const events = await Api.events.list();
      _nextEventFailed = false;
      if (card) {
        card.classList.remove('is-unavailable');
        card.removeAttribute('aria-disabled');
        card.setAttribute('tabindex', '0');
        card.querySelector('.stat-retry-btn')?.remove();
      }
      const today = UI.todayStr();
      const next = (events || [])
        .filter(ev => ev.event_date && ev.event_date >= today && ev.status !== 'archived')
        .sort((a, b) => a.event_date.localeCompare(b.event_date))[0];
      nameEl.textContent = next ? next.event_name : 'Nothing scheduled';
      if (next) {
        const days = Math.round((new Date(next.event_date + 'T00:00:00') - new Date(today + 'T00:00:00')) / 86400000);
        const when = days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`;
        dateEl.textContent = `${UI.dateStr(next.event_date)} · ${when}`;
      } else {
        dateEl.textContent = 'See all events';
      }
    } catch (err) {
      console.error('Next event load error:', err);
      _nextEventFailed = true;
      nameEl.textContent = 'Data unavailable';
      dateEl.textContent = 'Could not load upcoming events.';
      if (card) {
        card.classList.add('is-unavailable');
        card.setAttribute('aria-disabled', 'true');
        card.setAttribute('tabindex', '-1');
        const body = card.querySelector('.stat-body');
        if (body && !body.querySelector('.stat-retry-btn')) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'btn btn-ghost stat-retry-btn';
          btn.textContent = 'Retry';
          btn.addEventListener('click', async (e) => {
            e.stopPropagation();
            if (btn.disabled) return;
            btn.disabled = true;
            btn.textContent = 'Retrying…';
            try {
              await loadNextEvent();
            } finally {
              if (btn.isConnected) {
                btn.disabled = false;
                btn.textContent = 'Retry';
              }
            }
          });
          body.appendChild(btn);
        }
      }
    }
  }

  async function loadRecentTransactions() {
    const container = document.getElementById('recent-tx-list');
    try {
      // Three rows; the ledger is one tap away under Money
      const txs = (await Api.transactions.list({ limit: 8 })).slice(0, 3);
      if (!txs.length) { UI.setEmpty('recent-tx-list', 'solar:card-transfer-linear', 'No transactions yet.'); return; }

      container.innerHTML = txs.map(tx => `
        <div class="tx-item">
          <div class="tx-item-left">
            <div class="tx-title" title="${UI.esc(tx.description)}">${UI.esc(tx.description)}</div>
            <div class="tx-sub-info">
              <span class="tx-type-pill tx-type-${tx.type}">${UI.capitalize(tx.type)}</span>
              ${tx.events?.event_name ? `<span class="tx-event-name">&bull; ${UI.esc(tx.events.event_name)}</span>` : ''}
              <span class="tx-date">&bull; ${UI.dateStr(tx.transaction_date)}</span>
            </div>
          </div>
          <div class="tx-item-right">
            <div class="tx-amount ${tx.type}">
              ${tx.type === 'expense' || tx.direction === 'out' ? '-' : '+'}${UI.currency(tx.amount)}
            </div>
          </div>
        </div>
      `).join('');
    } catch (err) {
      console.error('Recent transactions load failed:', err);
      UI.dataState(container, {
        state: 'error',
        compact: true,
        title: 'Could not load recent transactions',
        message: err?.message || 'Check your connection and try again.',
        retry: () => loadRecentTransactions()
      });
    }
  }

  function formatTitle(title) {
    if (!title) return '';
    if (title === title.toUpperCase() && title.length > 3) {
      return title.toLowerCase().replace(/(?:^|\s|-|:\s*)\w/g, m => m.toUpperCase());
    }
    return title;
  }

  async function loadAnnouncements() {
    const container = document.getElementById('announcement-list');
    try {
      const list = await Api.announcements.list();
      const data = (list || []).slice(0, 2);

      if (!data.length) { UI.setEmpty('announcement-list', 'solar:bell-linear', 'No announcements yet.'); return; }

      container.innerHTML = data.map((a) => {
        const title = formatTitle(a.title);
        const author = a.author || 'COE LGU';
        const body = a.body || '';
        const hasLongBody = body.length > 180;

        return `
          <div class="announce-item">
            <h4 class="announce-title">${title}</h4>
            <p class="announce-body">${body.replace(/\n/g, '<br>')}</p>
            ${hasLongBody ? `
              <button class="announce-expand-btn" type="button">
                <span>Show more</span>
                <iconify-icon icon="solar:alt-arrow-down-linear"></iconify-icon>
              </button>` : ''}
            <div class="announce-meta">
              <span>${author}</span>
              <span class="announce-meta-dot">•</span>
              <span>${UI.dateStr(a.created_at)}</span>
            </div>
          </div>
        `;
      }).join('');

      container.querySelectorAll('.announce-expand-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const item = btn.closest('.announce-item');
          const bodyEl = item.querySelector('.announce-body');
          const textSpan = btn.querySelector('span');
          const iconEl = btn.querySelector('iconify-icon');
          const expanded = bodyEl.classList.toggle('expanded');
          if (textSpan) textSpan.textContent = expanded ? 'Show less' : 'Show more';
          if (iconEl) iconEl.setAttribute('icon', expanded ? 'solar:alt-arrow-up-linear' : 'solar:alt-arrow-down-linear');
        });
      });
    } catch (err) {
      console.error('Announcements load failed:', err);
      UI.dataState(container, {
        state: 'error',
        compact: true,
        title: 'Could not load announcements',
        message: err?.message || 'Check your connection and try again.',
        retry: () => loadAnnouncements()
      });
    }
  }

  let _viewAllBound = false;
  function bindViewAll() {
    const link = document.getElementById('announcements-view-all');
    if (!link || _viewAllBound) return;
    _viewAllBound = true;
    link.addEventListener('click', e => { e.preventDefault(); if (window.navigateTo) window.navigateTo('announcements'); });
  }

  async function subscribeRealtime() {
    if (!window.supabaseClient || typeof window.supabaseClient.channel !== 'function') return;

    try {
      const { data: { session } } = await window.supabaseClient.auth.getSession();
      const token = session?.access_token || window.SUPABASE_ANON;
      if (!token || typeof token !== 'string' || token.split('.').length !== 3) {
        return;
      }
    } catch {
      return;
    }

    if (realtimeChannel) window.supabaseClient.removeChannel(realtimeChannel);

    realtimeChannel = window.supabaseClient
      .channel('dashboard-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'transactions' }, () => {
        if (typeof Api !== 'undefined' && Api.invalidateCache) {
          Api.invalidateCache('/reports', '/transactions', '/dashboard', '/income', '/events');
        }
        loadStats();
        loadRecentTransactions();
        document.dispatchEvent(new CustomEvent('transaction-updated'));
        UI.toast('Dashboard updated with a new transaction.', 'info');
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'announcements' }, () => {
        loadAnnouncements();
        UI.toast('New announcement posted!', 'info');
      })
      .subscribe();
  }

  function destroy() {
    if (realtimeChannel && window.supabaseClient) {
      try { window.supabaseClient.removeChannel(realtimeChannel); } catch {}
    }
    realtimeChannel = null;
  }

  return { load, destroy };
})();

// Module build (Vite): the page scripts are ES modules, so this namespace is
// published on window for the other scripts and the HTML to reach it.
window.Dashboard = Dashboard;
