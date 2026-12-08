// =============================================
// legal.js - Static Legal Page Theme Controller
// No auth, no Supabase. Matches init-theme.js.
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
    const icon = document.getElementById('legal-theme-icon');
    if (icon) {
      icon.setAttribute('icon', next === 'dark' ? 'solar:sun-linear' : 'solar:moon-linear');
    }
    const btn = document.getElementById('legal-theme-toggle');
    if (btn) {
      const label = next === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
    }
  }

  function init() {
    applyTheme(getTheme());
    const btn = document.getElementById('legal-theme-toggle');
    if (btn) {
      btn.addEventListener('click', () => {
        applyTheme(getTheme() === 'dark' ? 'light' : 'dark');
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
