// =============================================
// transparency.js - COE Financial Transparency Extension
// Requires College of Engineering sign-in via ExtensionShell.initAuthGate
// and consumes authenticated Api.reports.summary() + Api.events.list().
// =============================================

const TransparencyExtension = (() => {

  const S = () => window.ExtensionShell;
  let allEvents = [];
  let activeFilter = 'all';

  function currency(n) {
    const val = Number(n || 0);
    const sign = val < 0 ? '-' : '';
    return `${sign}₱${Math.abs(val).toLocaleString('en-PH', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }

  function formatDate(iso) {
    if (!iso) return 'Date TBA';
    const d = new Date(iso.includes('T') ? iso : `${iso}T00:00:00`);
    if (Number.isNaN(d.getTime())) return 'Date TBA';
    return d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function capitalize(str) {
    const s = String(str || '').trim();
    return s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : 'Scheduled';
  }

  function renderEventsGrid() {
    const shell = S();
    const esc = shell.esc;
    const grid = document.getElementById('pt-events-grid');
    if (!grid) return;

    const filtered = activeFilter === 'all'
      ? allEvents
      : allEvents.filter((ev) => String(ev.status || '').toLowerCase() === activeFilter);

    if (!filtered.length) {
      const msg = allEvents.length === 0
        ? 'No council events have been recorded yet.'
        : `No ${activeFilter} events found.`;
      shell.renderEmpty(grid, {
        icon: 'solar:calendar-date-linear',
        title: 'No events to display',
        message: msg,
      });
      return;
    }

    grid.innerHTML = filtered.map((ev) => {
      const statusKey = String(ev.status || 'upcoming').toLowerCase();
      const budget = Number(ev.allocated_budget) || 0;
      const spent = Number(ev.computed_expenses) || 0;
      const remaining = ev.computed_remaining != null
        ? Number(ev.computed_remaining)
        : (budget - spent);
      const pct = budget > 0 ? Math.min(100, Math.max(0, Math.round((spent / budget) * 100))) : 0;
      const over = remaining < 0;

      return `
        <article class="pt-event-card">
          <div class="pt-event-top">
            <div>
              <h3 class="pt-event-title">${esc(ev.event_name || 'Untitled Event')}</h3>
              <p class="pt-event-meta">${esc(formatDate(ev.event_date))} · ${esc(ev.funding_source || 'General Fund')}</p>
            </div>
            <span class="pt-event-status">
              <span class="pt-status-dot pt-status-dot--${esc(statusKey)}" aria-hidden="true"></span>
              <span>${esc(capitalize(statusKey))}</span>
            </span>
          </div>
          ${ev.description ? `<p class="pt-event-desc">${esc(ev.description)}</p>` : ''}
          <div class="pt-bar-track" aria-hidden="true">
            <div class="pt-bar-fill${over ? ' pt-bar-fill--over' : ''}" data-pct="${pct}"></div>
          </div>
          <div class="pt-event-numbers">
            <div class="pt-num-cell">
              <span class="pt-num-label">Allocated</span>
              <span class="pt-num-val">${esc(currency(budget))}</span>
            </div>
            <div class="pt-num-cell">
              <span class="pt-num-label">Expenses</span>
              <span class="pt-num-val pt-num-val--expense">${esc(currency(spent))}</span>
            </div>
            <div class="pt-num-cell">
              <span class="pt-num-label">Remaining</span>
              <span class="pt-num-val ${over ? 'pt-num-val--deficit' : 'pt-num-val--positive'}">${esc(currency(remaining))}</span>
            </div>
          </div>
        </article>`;
    }).join('');

    grid.querySelectorAll('.pt-bar-fill[data-pct]').forEach((bar) => {
      bar.style.width = `${bar.dataset.pct}%`;
    });
  }

  function renderDashboard(summary, events) {
    const shell = S();
    const esc = shell.esc;
    const root = document.getElementById('pt-root');
    if (!root) return;

    allEvents = (Array.isArray(events) ? events : []).filter(
      (ev) => String(ev.status || '').toLowerCase() !== 'archived'
    );
    const breakdown = summary?.breakdown || {};
    const totalIncome = Number(summary?.totalIncome) || 0;
    const totalExpense = Number(summary?.totalExpense) || 0;
    const remainingBalance = Number(summary?.remainingBalance) || 0;
    const netCash = totalIncome - totalExpense;
    const reserved = Number(breakdown.reserved_envelopes) || 0;
    const generalExp = Number(summary?.generalExpense ?? breakdown.general_expense) || 0;

    root.removeAttribute('aria-busy');
    shell.setStatus('COE Verified', 'live');

    root.innerHTML = `
      <section class="pt-summary-section" aria-label="Financial summary">
        <div class="pt-hero-card">
          <div class="pt-metric-head">
            <span class="pt-metric-icon pt-metric-icon--primary" aria-hidden="true">
              <iconify-icon icon="solar:wallet-2-linear"></iconify-icon>
            </span>
            <p class="pt-metric-label">Available General Fund</p>
          </div>
          <p class="pt-hero-value">${esc(currency(remainingBalance))}</p>
          <p class="pt-hero-meta">Net Cash Balance: ${esc(currency(netCash))} · Reserved Event Envelopes: ${esc(currency(reserved))}</p>
        </div>

        <div class="pt-metrics-grid">
          <div class="pt-metric-card">
            <div class="pt-metric-head">
              <span class="pt-metric-icon pt-metric-icon--success" aria-hidden="true">
                <iconify-icon icon="solar:chart-2-linear"></iconify-icon>
              </span>
              <p class="pt-metric-label">Total Income</p>
            </div>
            <p class="pt-metric-value">${esc(currency(totalIncome))}</p>
            <p class="pt-metric-sub">Donations ${esc(currency(breakdown.donation))} · Collections ${esc(currency(breakdown.collection))} · Allocations ${esc(currency(breakdown.allocation))}</p>
          </div>

          <div class="pt-metric-card">
            <div class="pt-metric-head">
              <span class="pt-metric-icon pt-metric-icon--error" aria-hidden="true">
                <iconify-icon icon="solar:chart-square-linear"></iconify-icon>
              </span>
              <p class="pt-metric-label">Total Expenses</p>
            </div>
            <p class="pt-metric-value">${esc(currency(totalExpense))}</p>
            <p class="pt-metric-sub">General fund expenses ${esc(currency(generalExp))} · Event expenses ${esc(currency(Math.max(0, totalExpense - generalExp)))}</p>
          </div>

          <div class="pt-metric-card">
            <div class="pt-metric-head">
              <span class="pt-metric-icon pt-metric-icon--info" aria-hidden="true">
                <iconify-icon icon="solar:calendar-date-linear"></iconify-icon>
              </span>
              <p class="pt-metric-label">Tracked Events</p>
            </div>
            <p class="pt-metric-value">${esc(String(allEvents.length))}</p>
            <p class="pt-metric-sub">Active and completed council events with tracked budgets</p>
          </div>
        </div>
      </section>

      <section class="pt-events-section" aria-label="Events and budgets">
        <div class="pt-section-head">
          <h2>Events & Budget Utilization</h2>
          <div class="pt-filter-track" role="tablist" aria-label="Filter events by status">
            <button type="button" class="pt-filter-btn active" role="tab" aria-selected="true" data-status="all">All</button>
            <button type="button" class="pt-filter-btn" role="tab" aria-selected="false" data-status="ongoing">Ongoing</button>
            <button type="button" class="pt-filter-btn" role="tab" aria-selected="false" data-status="upcoming">Upcoming</button>
            <button type="button" class="pt-filter-btn" role="tab" aria-selected="false" data-status="completed">Completed</button>
          </div>
        </div>
        <div class="pt-events-grid" id="pt-events-grid"></div>
      </section>`;

    root.querySelectorAll('.pt-filter-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeFilter = btn.dataset.status || 'all';
        root.querySelectorAll('.pt-filter-btn').forEach((b) => {
          const isOn = b === btn;
          b.classList.toggle('active', isOn);
          b.setAttribute('aria-selected', String(isOn));
        });
        renderEventsGrid();
      });
    });

    renderEventsGrid();
  }

  async function load() {
    const shell = S();
    shell.setStatus('Loading…', 'neutral');
    shell.renderLoading('pt-root', { label: 'Loading council financial summary and events…', cards: 3 });

    try {
      const [summary, events] = await Promise.all([
        window.Api.reports.summary(),
        window.Api.events.list(),
      ]);
      renderDashboard(summary, events);
    } catch (err) {
      shell.setStatus('Unavailable', 'error');
      shell.renderError('pt-root', {
        title: 'Could not load financial data',
        message: err?.message || 'Check your connection and try again.',
        retry: () => load(),
      });
    }
  }

  function init() {
    const shell = S();
    if (!shell) return;
    shell.renderHeader('ext-header-mount', {
      name: 'Financial Transparency',
      backHref: '/',
      backLabel: 'Portal',
      statusText: 'Sign in required',
      statusTone: 'muted',
    });

    shell.initAuthGate('pt-root', {
      title: 'Sign in with your COE account',
      subtitle: 'Financial transparency records are restricted to College of Engineering students and officers.',
      eyebrow: 'Students & Officers',
      note: 'Read-only access. Nothing can be changed from this page.',
      onAuthenticated: (session) => {
        if (window.Api?.setScope) window.Api.setScope(session.user.id);
        load();
      },
      onSignedOut: () => {
        if (window.Api?.setScope) window.Api.setScope(null);
        shell.setStatus('Sign in required', 'muted');
      },
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  return { load };
})();

window.TransparencyExtension = TransparencyExtension;
