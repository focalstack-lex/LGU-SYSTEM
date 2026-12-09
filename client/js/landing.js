// =============================================
// landing.js - Editorial Landing Hub Controller
// Static page behavior only: theme toggle, optional localStorage
// session-hint relabeling, and interactive 5-card fanned deck.
// Does not load Supabase.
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

  function initFannedDeck() {
    const stage = document.getElementById('hub-deck-stage');
    if (!stage) return;
    const cards = Array.from(stage.querySelectorAll('.hub-deck-card'));
    const prevBtn = document.getElementById('hub-deck-prev');
    const nextBtn = document.getElementById('hub-deck-next');
    const counter = document.getElementById('hub-deck-counter');
    if (!cards.length) return;

    const total = cards.length;
    let activeIndex = 2; // Start with COE Student Council centered

    function renderDeck() {
      cards.forEach((card, idx) => {
        let offset = idx - activeIndex;
        // Wrap around circularly so 2 cards always flank each side
        if (offset > 2) offset -= total;
        if (offset < -2) offset += total;
        card.dataset.offset = String(offset);
        card.classList.toggle('is-active', offset === 0);
        card.setAttribute('aria-hidden', offset === 0 ? 'false' : 'true');
      });
      if (counter) {
        counter.textContent = `${activeIndex + 1} / ${total}`;
      }
    }

    function step(delta) {
      activeIndex = (activeIndex + delta + total) % total;
      renderDeck();
    }

    cards.forEach((card, idx) => {
      card.addEventListener('click', (e) => {
        if (idx !== activeIndex) {
          e.preventDefault();
          activeIndex = idx;
          renderDeck();
        }
      });
    });

    prevBtn?.addEventListener('click', () => step(-1));
    nextBtn?.addEventListener('click', () => step(1));

    stage.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
      if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    });

    renderDeck();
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

    initFannedDeck();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
