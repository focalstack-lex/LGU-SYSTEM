// =============================================
// landing.js - Public Landing Hub Controller
// Static page behavior only: theme toggle and optional localStorage
// session-hint relabeling for the primary CTA. Does not load Supabase.
// =============================================

(function () {
  'use strict';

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
      const bg = getComputedStyle(document.documentElement).getPropertyValue('--background').trim();
      if (bg) meta.setAttribute('content', bg);
    }
    const icon = document.getElementById('landing-theme-icon');
    if (icon) {
      icon.setAttribute('icon', next === 'dark' ? 'solar:sun-linear' : 'solar:moon-linear');
    }
    const btn = document.getElementById('landing-theme-toggle');
    if (btn) {
      const label = next === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
    }
  }

  function hasStoredSessionHint() {
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && /^sb-.+-auth-token$/.test(key) && localStorage.getItem(key)) {
          return true;
        }
      }
    } catch {
      return false;
    }
    return false;
  }

  function init() {
    applyTheme(getTheme());

    const toggleBtn = document.getElementById('landing-theme-toggle');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        applyTheme(getTheme() === 'dark' ? 'light' : 'dark');
      });
    }

    const primaryCta = document.getElementById('landing-portal-cta');
    if (primaryCta && hasStoredSessionHint()) {
      primaryCta.textContent = 'Continue to portal';
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
