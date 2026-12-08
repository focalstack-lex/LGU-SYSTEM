// ==========================================================================
// cv-verify.js - Shared Career Passport Lookup View
// All API-sourced values are escaped before insertion.
// ==========================================================================
document.addEventListener('DOMContentLoaded', async () => {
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
    const icon = document.getElementById('cvv-theme-icon');
    if (icon) icon.setAttribute('icon', next === 'dark' ? 'solar:sun-linear' : 'solar:moon-linear');
  }

  applyTheme(getTheme());
  document.getElementById('cvv-theme-toggle')?.addEventListener('click', () => {
    applyTheme(getTheme() === 'dark' ? 'light' : 'dark');
  });

  const urlParams = new URLSearchParams(window.location.search);
  const token = urlParams.get('token');
  const container = document.getElementById('verify-container');

  if (!container) return;

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));

  if (!token) {
    container.innerHTML = `
      <div class="cvv-state" role="alert">
        <span class="cvv-state-icon cvv-state-icon--error" aria-hidden="true"><iconify-icon icon="solar:danger-triangle-linear"></iconify-icon></span>
        <h1>Invalid Share Link</h1>
        <p>No Career Passport share token was provided in this link.</p>
      </div>`;
    return;
  }

  try {
    const res = await fetch(`/api/cv/verify/${encodeURIComponent(token)}`);
    if (!res.ok) throw new Error('Lookup failed');

    const data = await res.json();
    const updatedStr = data.updated_at
      ? new Date(data.updated_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
      : 'Not recorded';

    container.innerHTML = `
      <div class="verify-badge">
        <iconify-icon icon="solar:shield-check-linear" aria-hidden="true"></iconify-icon>
        <span>COE Portal Record</span>
      </div>

      <h1 class="student-name">${esc(data.student_name)}</h1>
      <div class="student-course">${esc(data.course)}${data.enrollment_year ? ` · Batch ${esc(data.enrollment_year)}` : ''}</div>
      <p class="student-headline">${esc(data.headline || 'College of Engineering Student')}</p>

      <div class="meta-list">
        <div class="meta-row">
          <span>Student</span>
          <strong>${esc(data.student_name)} (${esc(data.course)})</strong>
        </div>
        <div class="meta-row">
          <span>Enrollment Year</span>
          <strong>${esc(data.enrollment_year || 'Not listed')}</strong>
        </div>
        <div class="meta-row">
          <span>Last Updated</span>
          <strong>${esc(updatedStr)}</strong>
        </div>
        <div class="meta-row">
          <span>Institution</span>
          <strong>Cor Jesu College, College of Engineering</strong>
        </div>
      </div>

      <div class="security-seal">
        <span class="security-seal-icon" aria-hidden="true"><iconify-icon icon="solar:shield-check-linear"></iconify-icon></span>
        <div>
          <strong class="security-seal-title">Database-Matched Portal Record</strong>
          <span class="security-seal-text">This summary matches a student-shared Career Passport record stored in the College of Engineering portal database.</span>
        </div>
      </div>`;
  } catch {
    container.innerHTML = `
      <div class="cvv-state" role="alert">
        <span class="cvv-state-icon cvv-state-icon--error" aria-hidden="true"><iconify-icon icon="solar:danger-triangle-linear"></iconify-icon></span>
        <h1>Record Not Found or Private</h1>
        <p>This Career Passport link is invalid, private, or no longer shared by the student.</p>
      </div>`;
  }
});
