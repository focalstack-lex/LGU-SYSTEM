// =============================================
// extension-shell.js - Shared Standalone Extension Shell
// Provides header, theme toggle, opt-in auth gate (via window.Auth),
// loading/empty/error states, and toast notifications.
// =============================================

const ExtensionShell = (() => {

  let _toastTimer = null;

  function esc(str) {
    return String(str ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));
  }

  function resolveEl(target) {
    return typeof target === 'string' ? document.getElementById(target) : target;
  }

  // ---- Theme Handling (matches client/js/init-theme.js) ----
  function getTheme() {
    return document.documentElement.getAttribute('data-theme')
      || localStorage.getItem('theme')
      || 'dark';
  }

  function applyTheme(theme) {
    const next = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('theme', next); } catch {}
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      const bg = getThemeColor('--background');
      if (bg) meta.setAttribute('content', bg);
    }
    const icon = document.getElementById('ext-theme-icon');
    if (icon) {
      icon.setAttribute('icon', next === 'dark' ? 'solar:sun-linear' : 'solar:moon-linear');
    }
    const btn = document.getElementById('ext-theme-toggle');
    if (btn) {
      btn.setAttribute('aria-label', next === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
      btn.setAttribute('title', next === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    }
    document.dispatchEvent(new CustomEvent('ext-theme-change', { detail: { theme: next } }));
    return next;
  }

  function toggleTheme() {
    return applyTheme(getTheme() === 'dark' ? 'light' : 'dark');
  }

  function getThemeColor(token, fallback = '') {
    const val = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
    return val || fallback;
  }

  // ---- Header ----
  function renderHeader(mountTarget, options = {}) {
    const mount = resolveEl(mountTarget);
    if (!mount) return null;

    const {
      name = 'Extension',
      backHref = '/',
      backLabel = 'Portal',
      statusText = '',
      statusTone = 'neutral',
      showSignOut = false,
      onSignOut = null,
    } = options;

    const currentTheme = getTheme();
    const themeIcon = currentTheme === 'dark' ? 'solar:sun-linear' : 'solar:moon-linear';

    mount.innerHTML = `
      <header class="ext-header">
        <div class="ext-header-inner">
          <div class="ext-header-left">
            <a href="${esc(backHref)}" class="ext-back-link" aria-label="Return to Student Portal" title="Return to Student Portal">
              <iconify-icon icon="solar:arrow-left-linear" aria-hidden="true"></iconify-icon>
              <span class="ext-back-label">${esc(backLabel)}</span>
            </a>
            <div class="ext-header-sep" aria-hidden="true"></div>
            <div class="ext-brand-group">
              <img src="assets/coe-logo.png" alt="" class="ext-brand-logo" />
              <div class="ext-brand-titles">
                <span class="ext-brand-portal">College of Engineering</span>
                <span class="ext-brand-badge">${esc(name)}</span>
              </div>
            </div>
          </div>
          <div class="ext-header-right">
            <div class="ext-status-slot" id="ext-status-slot" data-tone="${esc(statusTone)}" role="status" aria-live="polite"></div>
            <button type="button" class="ext-icon-btn" id="ext-theme-toggle" aria-label="Toggle theme" title="Toggle theme">
              <iconify-icon icon="${themeIcon}" id="ext-theme-icon" aria-hidden="true"></iconify-icon>
            </button>
            <button type="button" class="ext-icon-btn${showSignOut ? '' : ' hidden'}" id="ext-signout-btn" aria-label="Sign out" title="Sign out">
              <iconify-icon icon="solar:logout-2-linear" aria-hidden="true"></iconify-icon>
            </button>
          </div>
        </div>
      </header>`;

    if (statusText) {
      setStatus(statusText, statusTone);
    }

    const themeBtn = document.getElementById('ext-theme-toggle');
    if (themeBtn) {
      themeBtn.addEventListener('click', () => toggleTheme());
    }
    applyTheme(currentTheme);

    const signOutBtn = document.getElementById('ext-signout-btn');
    if (signOutBtn && typeof onSignOut === 'function') {
      signOutBtn.addEventListener('click', () => onSignOut());
    }

    return mount;
  }

  function setStatus(text, tone = 'neutral') {
    const slot = document.getElementById('ext-status-slot');
    if (!slot) return;
    if (!text) {
      slot.innerHTML = '';
      slot.removeAttribute('data-tone');
      return;
    }
    slot.setAttribute('data-tone', tone);
    slot.innerHTML = `<span class="ext-status-dot" aria-hidden="true"></span><span>${esc(text)}</span>`;
  }

  // ---- Shared States ----
  function renderLoading(target, options = {}) {
    const el = resolveEl(target);
    if (!el) return null;
    const { label = 'Loading content…', cards = 3 } = options;
    const cardMarkup = Array.from({ length: cards }, () => `
      <div class="ext-skeleton-card">
        <div class="ext-skeleton-bar ext-skeleton-bar--sm"></div>
        <div class="ext-skeleton-bar ext-skeleton-bar--lg"></div>
        <div class="ext-skeleton-bar ext-skeleton-bar--mid"></div>
      </div>`).join('');

    el.setAttribute('aria-busy', 'true');
    el.innerHTML = `
      <div class="ext-skeleton-wrap" role="status" aria-label="${esc(label)}">
        <div class="ext-skeleton-card">
          <div class="ext-skeleton-bar ext-skeleton-bar--sm"></div>
          <div class="ext-skeleton-bar ext-skeleton-bar--lg"></div>
        </div>
        <div class="ext-skeleton-grid">${cardMarkup}</div>
        <div class="ext-skeleton-card">
          <div class="ext-skeleton-bar ext-skeleton-bar--sm"></div>
          <div class="ext-skeleton-bar ext-skeleton-bar--full"></div>
          <div class="ext-skeleton-bar ext-skeleton-bar--mid"></div>
        </div>
      </div>`;
    return el;
  }

  function renderState(target, options = {}) {
    const el = resolveEl(target);
    if (!el) return null;
    const {
      kind = 'empty',
      icon = kind === 'error' ? 'solar:danger-triangle-linear' : 'solar:box-minimalistic-linear',
      title = '',
      message = '',
      retry = null,
      retryLabel = 'Retry',
      actionHref = '',
      actionLabel = '',
    } = options;

    el.removeAttribute('aria-busy');
    const roleAttr = kind === 'error' ? ' role="alert"' : ' role="status"';
    const retryHtml = typeof retry === 'function'
      ? `<button type="button" class="btn btn-secondary ext-retry-btn">${esc(retryLabel)}</button>`
      : '';
    const linkHtml = actionHref && actionLabel
      ? `<a href="${esc(actionHref)}" class="btn btn-primary">${esc(actionLabel)}</a>`
      : '';
    const actionsHtml = (retryHtml || linkHtml)
      ? `<div class="ext-state-actions">${retryHtml}${linkHtml}</div>`
      : '';

    el.innerHTML = `
      <section class="ext-state-card ext-state-card--${esc(kind)}"${roleAttr}>
        <div class="ext-state-icon" aria-hidden="true">
          <iconify-icon icon="${esc(icon)}"></iconify-icon>
        </div>
        ${title ? `<h2 class="ext-state-title">${esc(title)}</h2>` : ''}
        ${message ? `<p class="ext-state-message">${esc(message)}</p>` : ''}
        ${actionsHtml}
      </section>`;

    if (typeof retry === 'function') {
      const btn = el.querySelector('.ext-retry-btn');
      if (btn) {
        btn.addEventListener('click', async () => {
          if (btn.disabled) return;
          btn.disabled = true;
          btn.textContent = 'Retrying…';
          el.setAttribute('aria-busy', 'true');
          try {
            await retry();
          } finally {
            if (btn.isConnected) {
              btn.disabled = false;
              btn.textContent = retryLabel;
              el.removeAttribute('aria-busy');
            }
          }
        });
      }
    }
    return el;
  }

  function renderEmpty(target, options = {}) {
    return renderState(target, { ...options, kind: 'empty' });
  }

  function renderError(target, options = {}) {
    return renderState(target, { ...options, kind: 'error' });
  }

  // ---- Toast ----
  function toast(message, type = 'info', duration = 3400) {
    let el = document.getElementById('ext-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'ext-toast';
      el.className = 'ext-toast hidden';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    el.setAttribute('data-type', type);
    el.textContent = String(message || '');
    el.classList.remove('hidden');
    clearTimeout(_toastTimer);
    _toastTimer = setTimeout(() => {
      el.classList.add('hidden');
    }, duration);
  }

  // ---- Opt-in Auth Gate (reuses window.Auth from client/js/auth.js) ----
  async function initAuthGate(mountTarget, options = {}) {
    const mount = resolveEl(mountTarget);
    const {
      title = 'Sign in to continue',
      subtitle = 'Use your CJC Google account or portal email and password.',
      eyebrow = '',
      note = '',
      onAuthenticated = () => {},
      onSignedOut = () => {},
    } = options;

    if (!window.Auth) {
      if (mount) {
        renderError(mount, {
          title: 'Authentication unavailable',
          message: 'The authentication module could not be loaded. Refresh this page and try again.',
        });
      }
      return null;
    }

    const signOutBtn = document.getElementById('ext-signout-btn');
    if (signOutBtn && !signOutBtn.dataset.boundAuth) {
      signOutBtn.dataset.boundAuth = '1';
      signOutBtn.addEventListener('click', async () => {
        await window.Auth.logout();
      });
    }

    function showGate(errMsg) {
      if (signOutBtn) signOutBtn.classList.add('hidden');
      if (!mount) return;
      mount.innerHTML = `
        <section class="ext-auth-card">
          <div class="ext-auth-stripe" aria-hidden="true"><span></span><span></span><span></span></div>
          <div class="ext-auth-head">
            <div class="ext-auth-badge-row">
              <span class="ext-auth-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>
              </span>
              ${eyebrow ? `<span class="ext-auth-eyebrow">${esc(eyebrow)}</span>` : ''}
            </div>
            <h1>${esc(title)}</h1>
            <p>${esc(subtitle)}</p>
          </div>
          <form class="ext-auth-form" id="ext-auth-form" novalidate>
            <button type="button" class="btn btn-secondary btn-full ext-google-btn" id="ext-google-btn">
              <svg class="ext-google-logo" viewBox="0 0 48 48" width="18" height="18" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>
              <span>Continue with CJC Google Account</span>
            </button>
            <div class="ext-auth-divider"><span>or sign in with password</span></div>
            <div class="ext-auth-field">
              <label for="ext-auth-email">Email Address</label>
              <div class="ext-auth-input">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>
                <input type="email" id="ext-auth-email" autocomplete="email" placeholder="you@g.cjc.edu.ph" required />
              </div>
            </div>
            <div class="ext-auth-field">
              <label for="ext-auth-password">Password</label>
              <div class="ext-auth-input">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="15" r="4"/><path d="m10.85 12.15 8.65-8.65M18 5l2 2M15 8l2 2"/></svg>
                <input type="password" id="ext-auth-password" autocomplete="current-password" required />
              </div>
            </div>
            <div class="auth-error${errMsg ? '' : ' hidden'}" id="ext-auth-error" role="alert">${esc(errMsg || '')}</div>
            <button type="submit" class="btn btn-primary btn-full ext-auth-submit" id="ext-auth-submit">Sign In</button>
          </form>
          ${note ? `<p class="ext-auth-note"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg><span>${esc(note)}</span></p>` : ''}
        </section>`;

      const form = document.getElementById('ext-auth-form');
      const errEl = document.getElementById('ext-auth-error');
      const submitBtn = document.getElementById('ext-auth-submit');
      const googleBtn = document.getElementById('ext-google-btn');

      form?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (errEl) errEl.classList.add('hidden');
        const email = document.getElementById('ext-auth-email')?.value.trim() || '';
        const pass = document.getElementById('ext-auth-password')?.value || '';
        if (!email || !pass) {
          if (errEl) {
            errEl.textContent = 'Please enter your email and password.';
            errEl.classList.remove('hidden');
          }
          return;
        }
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = 'Signing in…';
        }
        try {
          await window.Auth.login(email, pass);
        } catch (err) {
          if (errEl) {
            errEl.textContent = err?.message || 'Sign in failed. Please try again.';
            errEl.classList.remove('hidden');
          }
        } finally {
          if (submitBtn && submitBtn.isConnected) {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Sign In';
          }
        }
      });

      googleBtn?.addEventListener('click', async () => {
        if (errEl) errEl.classList.add('hidden');
        googleBtn.disabled = true;
        try {
          await window.Auth.loginWithGoogle();
        } catch (err) {
          if (errEl) {
            errEl.textContent = err?.message || 'Google sign-in failed. Please try again.';
            errEl.classList.remove('hidden');
          }
          googleBtn.disabled = false;
        }
      });
    }

    let activeUserId = null;

    function handleSession(session) {
      if (session?.user?.id) {
        if (activeUserId === session.user.id) return;
        activeUserId = session.user.id;
        if (signOutBtn) signOutBtn.classList.remove('hidden');
        onAuthenticated(session);
      } else {
        activeUserId = null;
        showGate();
        onSignedOut();
      }
    }

    window.Auth.onAuthChange((_event, session) => {
      handleSession(session);
    });

    const initial = await (window.Auth.validateSession ? window.Auth.validateSession() : window.Auth.getSession());
    handleSession(initial);
    return initial;
  }

  return {
    esc,
    getTheme,
    applyTheme,
    toggleTheme,
    getThemeColor,
    renderHeader,
    setStatus,
    renderLoading,
    renderEmpty,
    renderError,
    renderState,
    toast,
    initAuthGate,
  };
})();

window.ExtensionShell = ExtensionShell;
