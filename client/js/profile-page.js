// =============================================
// profile-page.js - Standalone Profile & Settings Page (/profile)
// Uses ExtensionShell for header, auth gate, theme toggle, states, and toast.
// Reuses Auth.getProfile, Auth.updateProfile, Auth.updatePassword, Auth.logout.
// =============================================

const ProfilePage = (() => {

  const S = () => window.ExtensionShell;

  // Same preset catalog as client/js/profile.js
  const AVATAR_PRESETS = [
    { id: 'coe-logo', name: 'Official COE Seal', src: 'assets/coe-logo.png' },
    { id: 'grizz-1', name: 'Grizz Smiling', src: 'assets/avatars/grizz/grizz-1.webp' },
    { id: 'grizz-2', name: 'Grizz Waving', src: 'assets/avatars/grizz/grizz-2.webp' },
    { id: 'grizz-3', name: 'Grizz Chill', src: 'assets/avatars/grizz/grizz-3.webp' },
    { id: 'grizz-4', name: 'Grizz Happy', src: 'assets/avatars/grizz/grizz-4.webp' },
    { id: 'icebear-1', name: 'Ice Bear Cool', src: 'assets/avatars/icebear/icebear-1.webp' },
    { id: 'icebear-2', name: 'Ice Bear Ninja', src: 'assets/avatars/icebear/icebear-2.webp' },
    { id: 'panda-1', name: 'Panda Cute', src: 'assets/avatars/panda/panda-1.webp' },
    { id: 'panda-2', name: 'Panda Phone', src: 'assets/avatars/panda/panda-2.webp' },
    { id: 'other-1', name: 'Chloe', src: 'assets/avatars/others/other-1.webp' },
  ];

  const ROLE_INFO = {
    student: { label: 'Student', grants: 'Access to council ledger, events, announcements, academic progress, enrollment verification, CV builder, and financial transparency.' },
    officer: { label: 'Officer', grants: 'Student access plus Executive Portal reporting, transaction recording, and roster management.' },
    cashier: { label: 'Cashier', grants: 'Student access plus Executive Portal financial recording and report generation.' },
    governor: { label: 'Governor', grants: 'Full Executive Portal access for events, budgets, announcements, and roster management.' },
    admin: { label: 'Administrator', grants: 'Full access to Student Portal, Executive Portal, user role verification, and audit logs.' },
    faculty: { label: 'Faculty / SA', grants: 'Access to the Faculty Portal encoding queue and student load verification tools.' },
    program_head: { label: 'Program Head', grants: 'Access to the Faculty Portal review queue to evaluate and verify student enrollment loads.' },
    dean: { label: 'Dean', grants: 'Access to the Faculty Portal oversight and enrollment verification records.' },
  };

  let currentSession = null;
  let currentProfile = null;
  let selectedAvatar = null;
  let initialSnapshot = null;
  let dirty = false;

  function computeEnrollmentYear(yearLevel) {
    const y = parseInt(yearLevel, 10);
    if (!y || y < 1) return '';
    return String(2026 - (y - 1));
  }

  function avatarMarkup(avatarUrl, displayName) {
    const esc = S().esc;
    if (avatarUrl && !/^javascript:/i.test(avatarUrl)) {
      return `<img src="${esc(avatarUrl)}" alt="" />`;
    }
    const ch = (displayName || '?').trim().charAt(0).toUpperCase() || '?';
    return esc(ch);
  }

  function setDirty(flag) {
    dirty = Boolean(flag);
    const saveBtn = document.getElementById('prof-save-btn');
    if (saveBtn) saveBtn.disabled = !dirty;
  }

  function checkDirty() {
    if (!initialSnapshot) return;
    const name = document.getElementById('prof-name')?.value.trim() || '';
    const course = document.getElementById('prof-course')?.value || '';
    const year = document.getElementById('prof-year')?.value || '';
    const enroll = document.getElementById('prof-enroll')?.value || '';
    const changed = (
      name !== initialSnapshot.fullName ||
      course !== initialSnapshot.course ||
      year !== initialSnapshot.yearLevel ||
      enroll !== initialSnapshot.enrollmentYear ||
      (selectedAvatar || '') !== (initialSnapshot.avatarUrl || '')
    );
    setDirty(changed);
  }

  function roleRowsHtml(roleKey) {
    const isOfficer = ['admin', 'governor', 'cashier', 'officer'].includes(roleKey);
    const isFaculty = ['faculty', 'program_head', 'dean'].includes(roleKey);

    if (isFaculty) {
      return `
        <a href="/faculty" class="prof-row">
          <span class="prof-row-left">
            <iconify-icon class="prof-row-icon" icon="solar:shield-user-linear" aria-hidden="true"></iconify-icon>
            <span class="prof-row-label">Faculty portal</span>
          </span>
          <span class="prof-row-right">
            <span class="prof-row-value">Review &amp; encoding</span>
            <iconify-icon icon="solar:alt-arrow-right-linear" aria-hidden="true"></iconify-icon>
          </span>
        </a>`;
    }

    if (isOfficer) {
      return `
        <a href="/officer.html" class="prof-row">
          <span class="prof-row-left">
            <iconify-icon class="prof-row-icon" icon="solar:shield-user-linear" aria-hidden="true"></iconify-icon>
            <span class="prof-row-label">Executive portal</span>
          </span>
          <span class="prof-row-right">
            <span class="prof-row-value">Funds &amp; roster</span>
            <iconify-icon icon="solar:alt-arrow-right-linear" aria-hidden="true"></iconify-icon>
          </span>
        </a>
        <a href="/portal" class="prof-row">
          <span class="prof-row-left">
            <iconify-icon class="prof-row-icon" icon="solar:shield-check-linear" aria-hidden="true"></iconify-icon>
            <span class="prof-row-label">Student portal (Admin tools)</span>
          </span>
          <span class="prof-row-right">
            <span class="prof-row-value">Open portal</span>
            <iconify-icon icon="solar:alt-arrow-right-linear" aria-hidden="true"></iconify-icon>
          </span>
        </a>
        <a href="/transparency" class="prof-row">
          <span class="prof-row-left">
            <iconify-icon class="prof-row-icon" icon="solar:document-text-linear" aria-hidden="true"></iconify-icon>
            <span class="prof-row-label">Financial transparency</span>
          </span>
          <span class="prof-row-right">
            <span class="prof-row-value">Summary</span>
            <iconify-icon icon="solar:alt-arrow-right-linear" aria-hidden="true"></iconify-icon>
          </span>
        </a>`;
    }

    return `
      <a href="/portal" class="prof-row">
        <span class="prof-row-left">
          <iconify-icon class="prof-row-icon" icon="solar:widget-2-linear" aria-hidden="true"></iconify-icon>
          <span class="prof-row-label">Student portal (Progress &amp; Enrollment)</span>
        </span>
        <span class="prof-row-right">
          <span class="prof-row-value">Open portal</span>
          <iconify-icon icon="solar:alt-arrow-right-linear" aria-hidden="true"></iconify-icon>
        </span>
      </a>
      <a href="/cv-builder" class="prof-row">
        <span class="prof-row-left">
          <iconify-icon class="prof-row-icon" icon="solar:diploma-verified-linear" aria-hidden="true"></iconify-icon>
          <span class="prof-row-label">CV builder</span>
        </span>
        <span class="prof-row-right">
          <span class="prof-row-value">Career Passport</span>
          <iconify-icon icon="solar:alt-arrow-right-linear" aria-hidden="true"></iconify-icon>
        </span>
      </a>
      <a href="/transparency" class="prof-row">
        <span class="prof-row-left">
          <iconify-icon class="prof-row-icon" icon="solar:document-text-linear" aria-hidden="true"></iconify-icon>
          <span class="prof-row-label">Financial transparency</span>
        </span>
        <span class="prof-row-right">
          <span class="prof-row-value">Summary</span>
          <iconify-icon icon="solar:alt-arrow-right-linear" aria-hidden="true"></iconify-icon>
        </span>
      </a>`;
  }

  function renderProfile(session, profile) {
    const shell = S();
    const esc = shell.esc;
    const root = document.getElementById('prof-root');
    if (!root) return;

    currentSession = session;
    currentProfile = profile || {};
    const roleKey = currentProfile.role || 'student';
    const roleMeta = ROLE_INFO[roleKey] || { label: roleKey, grants: 'Standard portal access.' };
    const isOfficer = ['admin', 'governor', 'cashier', 'officer'].includes(roleKey);
    const isVerified = currentProfile.is_verified === true;
    const academicLocked = isVerified && !isOfficer;

    const fullName = currentProfile.full_name || session.user.email || 'COE User';
    const email = session.user.email || '';
    const course = currentProfile.course || '';
    const yearLevel = currentProfile.year_level != null ? String(currentProfile.year_level) : '';
    const enrollmentYear = currentProfile.enrollment_year != null ? String(currentProfile.enrollment_year) : '';
    selectedAvatar = currentProfile.avatar_url || null;

    initialSnapshot = {
      fullName: currentProfile.full_name || '',
      course,
      yearLevel,
      enrollmentYear,
      avatarUrl: selectedAvatar,
    };
    dirty = false;

    const themeLabel = shell.getTheme() === 'light' ? 'Light' : 'Dark';

    root.removeAttribute('aria-busy');
    shell.setStatus(roleMeta.label, 'live');

    const avatarChoices = AVATAR_PRESETS.map((p) => `
      <button type="button" class="prof-avatar-choice${selectedAvatar === p.src ? ' active' : ''}" data-avatar-src="${esc(p.src)}" title="${esc(p.name)}" aria-label="${esc(p.name)}">
        <img src="${esc(p.src)}" alt="" />
      </button>`).join('');

    root.innerHTML = `
      <section class="prof-hero" aria-label="Account summary">
        <div class="prof-avatar" id="prof-hero-avatar">${avatarMarkup(selectedAvatar, fullName)}</div>
        <div class="prof-hero-info">
          <h1 class="prof-hero-name" id="prof-hero-name">${esc(fullName)}</h1>
          <p class="prof-hero-email">${esc(email)}</p>
          <p class="prof-hero-meta">${esc(roleMeta.label)}${course ? ` · ${esc(course)}` : ''}${yearLevel ? ` · Year ${esc(yearLevel)}` : ''}</p>
        </div>
      </section>

      <section class="prof-group" aria-labelledby="prof-group-account">
        <h2 class="prof-group-title" id="prof-group-account">Account</h2>
        <div class="prof-list">
          <button type="button" class="prof-row" data-toggle-panel="panel-verify" aria-expanded="false" aria-controls="panel-verify">
            <span class="prof-row-left">
              <iconify-icon class="prof-row-icon" icon="solar:shield-check-linear" aria-hidden="true"></iconify-icon>
              <span class="prof-row-label">Verification status</span>
            </span>
            <span class="prof-row-right">
              <span class="prof-row-value ${isVerified ? 'prof-row-value--ok' : 'prof-row-value--warn'}">${isVerified ? 'Verified' : 'Pending'}</span>
              <iconify-icon icon="solar:alt-arrow-down-linear" aria-hidden="true"></iconify-icon>
            </span>
          </button>
          <div class="prof-panel hidden" id="panel-verify">
            <p class="prof-panel-note">
              ${isVerified
                ? 'Your account is verified against the official College of Engineering roster. Your degree program, year level, and enrollment year are locked to protect your academic records.'
                : 'Your account is pending officer verification. Complete your profile details below or contact a College of Engineering Student Council officer to confirm your enrollment record.'}
            </p>
          </div>

          <button type="button" class="prof-row" data-toggle-panel="panel-role" aria-expanded="false" aria-controls="panel-role">
            <span class="prof-row-left">
              <iconify-icon class="prof-row-icon" icon="solar:user-circle-linear" aria-hidden="true"></iconify-icon>
              <span class="prof-row-label">Account role</span>
            </span>
            <span class="prof-row-right">
              <span class="prof-row-value">${esc(roleMeta.label)}</span>
              <iconify-icon icon="solar:alt-arrow-down-linear" aria-hidden="true"></iconify-icon>
            </span>
          </button>
          <div class="prof-panel hidden" id="panel-role">
            <p class="prof-panel-note">${esc(roleMeta.grants)}</p>
          </div>

          <button type="button" class="prof-row" data-toggle-panel="panel-manage" aria-expanded="false" aria-controls="panel-manage">
            <span class="prof-row-left">
              <iconify-icon class="prof-row-icon" icon="solar:pen-new-square-linear" aria-hidden="true"></iconify-icon>
              <span class="prof-row-label">Manage profile</span>
            </span>
            <span class="prof-row-right">
              <span class="prof-row-value">${esc(course || 'Edit details')}</span>
              <iconify-icon icon="solar:alt-arrow-down-linear" aria-hidden="true"></iconify-icon>
            </span>
          </button>
          <div class="prof-panel hidden" id="panel-manage">
            <form class="prof-form" id="prof-general-form" novalidate>
              <div class="prof-field">
                <label for="prof-name">Full Name</label>
                <input type="text" id="prof-name" value="${esc(currentProfile.full_name || '')}" maxlength="120" required />
              </div>
              <div class="prof-form-row">
                <div class="prof-field">
                  <label for="prof-course">Degree Program</label>
                  <select id="prof-course" ${academicLocked ? 'disabled' : ''}>
                    <option value="">Select program…</option>
                    <option value="BSCoE"${course === 'BSCoE' ? ' selected' : ''}>BS Computer Engineering</option>
                    <option value="BSCE"${course === 'BSCE' ? ' selected' : ''}>BS Civil Engineering</option>
                    <option value="BSECE"${course === 'BSECE' ? ' selected' : ''}>BS Electronics Engineering</option>
                  </select>
                </div>
                <div class="prof-field">
                  <label for="prof-year">Year Level</label>
                  <select id="prof-year" ${academicLocked ? 'disabled' : ''}>
                    <option value="">Select year…</option>
                    <option value="1"${yearLevel === '1' ? ' selected' : ''}>1st Year</option>
                    <option value="2"${yearLevel === '2' ? ' selected' : ''}>2nd Year</option>
                    <option value="3"${yearLevel === '3' ? ' selected' : ''}>3rd Year</option>
                    <option value="4"${yearLevel === '4' ? ' selected' : ''}>4th Year</option>
                    <option value="5"${yearLevel === '5' ? ' selected' : ''}>5th Year</option>
                  </select>
                </div>
              </div>
              <div class="prof-field">
                <label for="prof-enroll">Enrollment Year</label>
                <input type="number" id="prof-enroll" value="${esc(enrollmentYear)}" min="2015" max="2035" ${academicLocked ? 'disabled' : ''} />
              </div>
              ${academicLocked ? '<p class="prof-panel-note">Program, year level, and enrollment year are locked for verified student accounts.</p>' : ''}
              <div class="prof-field">
                <label>Avatar</label>
                <div class="prof-avatar-grid" id="prof-avatar-grid">${avatarChoices}</div>
              </div>
              <p class="prof-feedback hidden" id="prof-general-feedback" role="status"></p>
              <div class="prof-form-actions">
                <button type="submit" class="btn btn-primary" id="prof-save-btn" disabled>Save changes</button>
                <button type="button" class="btn btn-secondary" id="prof-reset-avatar-btn">Use initial</button>
              </div>
            </form>
          </div>

          <button type="button" class="prof-row" data-toggle-panel="panel-security" aria-expanded="false" aria-controls="panel-security">
            <span class="prof-row-left">
              <iconify-icon class="prof-row-icon" icon="solar:settings-minimalistic-linear" aria-hidden="true"></iconify-icon>
              <span class="prof-row-label">Password and security</span>
            </span>
            <span class="prof-row-right">
              <span class="prof-row-value">Update password</span>
              <iconify-icon icon="solar:alt-arrow-down-linear" aria-hidden="true"></iconify-icon>
            </span>
          </button>
          <div class="prof-panel hidden" id="panel-security">
            <p class="prof-panel-note">Your email (${esc(email)}) cannot be changed because sign-in is restricted to the official @g.cjc.edu.ph school domain.</p>
            <form class="prof-form" id="prof-security-form" novalidate>
              <div class="prof-field">
                <label for="prof-new-pass">New Password</label>
                <input type="password" id="prof-new-pass" autocomplete="new-password" minlength="6" placeholder="At least 6 characters" />
              </div>
              <div class="prof-field">
                <label for="prof-confirm-pass">Confirm New Password</label>
                <input type="password" id="prof-confirm-pass" autocomplete="new-password" minlength="6" placeholder="Re-enter new password" />
              </div>
              <p class="prof-feedback hidden" id="prof-security-feedback" role="alert"></p>
              <div class="prof-form-actions">
                <button type="submit" class="btn btn-primary" id="prof-pass-btn">Update password</button>
              </div>
            </form>
          </div>

          <a href="/portal" class="prof-row">
            <span class="prof-row-left">
              <iconify-icon class="prof-row-icon" icon="solar:bell-linear" aria-hidden="true"></iconify-icon>
              <span class="prof-row-label">Notifications (in portal)</span>
            </span>
            <span class="prof-row-right">
              <span class="prof-row-value">Open portal</span>
              <iconify-icon icon="solar:alt-arrow-right-linear" aria-hidden="true"></iconify-icon>
            </span>
          </a>

          <button type="button" class="prof-row" data-toggle-panel="panel-cv-privacy" aria-expanded="false" aria-controls="panel-cv-privacy" id="prof-cv-privacy-row">
            <span class="prof-row-left">
              <iconify-icon class="prof-row-icon" icon="solar:diploma-verified-linear" aria-hidden="true"></iconify-icon>
              <span class="prof-row-label">Career Passport sharing</span>
            </span>
            <span class="prof-row-right">
              <span class="prof-row-value" id="prof-cv-share-status">Checking…</span>
              <iconify-icon icon="solar:alt-arrow-down-linear" aria-hidden="true"></iconify-icon>
            </span>
          </button>
          <div class="prof-panel hidden" id="panel-cv-privacy">
            <p class="prof-panel-note">New Career Passports default to private. Turn sharing on only when you want to share a lookup link with an employer or reviewer.</p>
            <p class="prof-panel-note hidden" id="prof-cv-share-link-wrap">Share link: <a href="/cv-verify" id="prof-cv-share-link" target="_blank" rel="noopener">/cv-verify</a></p>
            <p class="prof-feedback hidden" id="prof-cv-share-feedback" role="status"></p>
            <div class="prof-form-actions">
              <button type="button" class="btn btn-secondary" id="prof-cv-share-toggle" disabled>Loading…</button>
            </div>
          </div>

          <button type="button" class="prof-row" id="prof-export-data-btn">
            <span class="prof-row-left">
              <iconify-icon class="prof-row-icon" icon="solar:download-minimalistic-bold" aria-hidden="true"></iconify-icon>
              <span class="prof-row-label">Download my data</span>
            </span>
            <span class="prof-row-right">
              <span class="prof-row-value" id="prof-export-status">JSON export</span>
              <iconify-icon icon="solar:alt-arrow-right-linear" aria-hidden="true"></iconify-icon>
            </span>
          </button>

          <button type="button" class="prof-row" data-toggle-panel="panel-privacy-req" aria-expanded="false" aria-controls="panel-privacy-req">
            <span class="prof-row-left">
              <iconify-icon class="prof-row-icon" icon="solar:info-circle-linear" aria-hidden="true"></iconify-icon>
              <span class="prof-row-label">Request correction or deletion</span>
            </span>
            <span class="prof-row-right">
              <span class="prof-row-value">RA 10173</span>
              <iconify-icon icon="solar:alt-arrow-down-linear" aria-hidden="true"></iconify-icon>
            </span>
          </button>
          <div class="prof-panel hidden" id="panel-privacy-req">
            <p class="prof-panel-note">Financial and enrollment records carry institutional retention duties, so corrections and deletion requests are reviewed by council officers rather than self-deleted.</p>
            <form class="prof-form" id="prof-privacy-req-form" novalidate>
              <div class="prof-field">
                <label for="prof-req-type">Request Type</label>
                <select id="prof-req-type">
                  <option value="correction">Profile or academic record correction</option>
                  <option value="deletion">Account or personal data deletion request</option>
                </select>
              </div>
              <div class="prof-field">
                <label for="prof-req-details">Details</label>
                <textarea id="prof-req-details" rows="3" maxlength="1000" placeholder="Describe the record to correct or remove (at least 10 characters)"></textarea>
              </div>
              <p class="prof-feedback hidden" id="prof-req-feedback" role="status"></p>
              <div class="prof-form-actions">
                <button type="submit" class="btn btn-primary" id="prof-req-submit">Submit request</button>
              </div>
            </form>
          </div>

          ${isOfficer ? `
          <button type="button" class="prof-row" data-toggle-panel="panel-mfa" aria-expanded="false" aria-controls="panel-mfa">
            <span class="prof-row-left">
              <iconify-icon class="prof-row-icon" icon="solar:shield-check-linear" aria-hidden="true"></iconify-icon>
              <span class="prof-row-label">Officer multi-factor authentication (MFA)</span>
            </span>
            <span class="prof-row-right">
              <span class="prof-row-value" id="prof-mfa-status">Checking…</span>
              <iconify-icon icon="solar:alt-arrow-down-linear" aria-hidden="true"></iconify-icon>
            </span>
          </button>
          <div class="prof-panel hidden" id="panel-mfa">
            <p class="prof-panel-note">Officers record funds and approve rosters. Enrolling a TOTP authenticator app adds a second factor. Recovery path: if you lose your authenticator device, contact the system administrator to remove your factor in Supabase Auth.</p>
            <div id="prof-mfa-body"></div>
          </div>` : ''}
        </div>
      </section>

      <section class="prof-group" aria-labelledby="prof-group-role">
        <h2 class="prof-group-title" id="prof-group-role">Your services</h2>
        <div class="prof-list">${roleRowsHtml(roleKey)}</div>
      </section>

      <section class="prof-group" aria-labelledby="prof-group-prefs">
        <h2 class="prof-group-title" id="prof-group-prefs">Preferences</h2>
        <div class="prof-list">
          <a href="/" class="prof-row">
            <span class="prof-row-left">
              <iconify-icon class="prof-row-icon" icon="solar:home-2-linear" aria-hidden="true"></iconify-icon>
              <span class="prof-row-label">About the system</span>
            </span>
            <span class="prof-row-right">
              <span class="prof-row-value">Landing hub</span>
              <iconify-icon icon="solar:alt-arrow-right-linear" aria-hidden="true"></iconify-icon>
            </span>
          </a>
          <button type="button" class="prof-row" id="prof-theme-row">
            <span class="prof-row-left">
              <iconify-icon class="prof-row-icon" icon="solar:sun-linear" aria-hidden="true"></iconify-icon>
              <span class="prof-row-label">Theme</span>
            </span>
            <span class="prof-row-right">
              <span class="prof-row-value" id="prof-theme-value">${esc(themeLabel)}</span>
              <iconify-icon icon="solar:alt-arrow-right-linear" aria-hidden="true"></iconify-icon>
            </span>
          </button>
        </div>
      </section>

      <section class="prof-group" aria-labelledby="prof-group-support">
        <h2 class="prof-group-title" id="prof-group-support">Support</h2>
        <div class="prof-list">
          <a href="/feedback/" class="prof-row">
            <span class="prof-row-left">
              <iconify-icon class="prof-row-icon" icon="solar:pen-new-square-linear" aria-hidden="true"></iconify-icon>
              <span class="prof-row-label">Help and feedback</span>
            </span>
            <span class="prof-row-right">
              <span class="prof-row-value">Send feedback</span>
              <iconify-icon icon="solar:alt-arrow-right-linear" aria-hidden="true"></iconify-icon>
            </span>
          </a>
          <a href="/legal" class="prof-row">
            <span class="prof-row-left">
              <iconify-icon class="prof-row-icon" icon="solar:info-circle-linear" aria-hidden="true"></iconify-icon>
              <span class="prof-row-label">Privacy, terms, and accessibility</span>
            </span>
            <span class="prof-row-right">
              <span class="prof-row-value">Legal</span>
              <iconify-icon icon="solar:alt-arrow-right-linear" aria-hidden="true"></iconify-icon>
            </span>
          </a>
          <button type="button" class="prof-row prof-row--danger" id="prof-signout-row">
            <span class="prof-row-left">
              <iconify-icon class="prof-row-icon" icon="solar:logout-2-linear" aria-hidden="true"></iconify-icon>
              <span class="prof-row-label">Sign out</span>
            </span>
            <span class="prof-row-right">
              <iconify-icon icon="solar:alt-arrow-right-linear" aria-hidden="true"></iconify-icon>
            </span>
          </button>
        </div>
      </section>`;

    bindRenderedEvents(academicLocked);
  }

  function bindRenderedEvents(academicLocked) {
    const shell = S();

    document.querySelectorAll('[data-toggle-panel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const panel = document.getElementById(btn.dataset.togglePanel);
        if (!panel) return;
        const willOpen = panel.classList.contains('hidden');
        panel.classList.toggle('hidden', !willOpen);
        btn.setAttribute('aria-expanded', String(willOpen));
      });
    });

    const yearEl = document.getElementById('prof-year');
    const enrollEl = document.getElementById('prof-enroll');
    if (yearEl && enrollEl) {
      yearEl.addEventListener('change', () => {
        const computed = computeEnrollmentYear(yearEl.value);
        if (computed) enrollEl.value = computed;
        checkDirty();
      });
    }

    ['prof-name', 'prof-course', 'prof-year', 'prof-enroll'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('input', checkDirty);
        el.addEventListener('change', checkDirty);
      }
    });

    document.querySelectorAll('.prof-avatar-choice').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedAvatar = btn.dataset.avatarSrc || null;
        document.querySelectorAll('.prof-avatar-choice').forEach((b) => b.classList.toggle('active', b === btn));
        const heroAv = document.getElementById('prof-hero-avatar');
        if (heroAv) heroAv.innerHTML = avatarMarkup(selectedAvatar, document.getElementById('prof-name')?.value);
        checkDirty();
      });
    });

    document.getElementById('prof-reset-avatar-btn')?.addEventListener('click', () => {
      selectedAvatar = null;
      document.querySelectorAll('.prof-avatar-choice').forEach((b) => b.classList.remove('active'));
      const heroAv = document.getElementById('prof-hero-avatar');
      if (heroAv) heroAv.innerHTML = avatarMarkup(null, document.getElementById('prof-name')?.value);
      checkDirty();
    });

    document.getElementById('prof-general-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fb = document.getElementById('prof-general-feedback');
      const saveBtn = document.getElementById('prof-save-btn');
      const fullName = document.getElementById('prof-name')?.value.trim() || '';
      if (!fullName) {
        if (fb) {
          fb.textContent = 'Full name is required.';
          fb.className = 'prof-feedback prof-feedback--error';
        }
        return;
      }

      const updates = { full_name: fullName, avatar_url: selectedAvatar };
      if (!academicLocked) {
        const courseVal = document.getElementById('prof-course')?.value || '';
        const yearVal = document.getElementById('prof-year')?.value || '';
        const enrollVal = document.getElementById('prof-enroll')?.value || '';
        if (courseVal) updates.course = courseVal;
        if (yearVal) updates.year_level = Number(yearVal);
        if (enrollVal) updates.enrollment_year = Number(enrollVal);
      }

      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = 'Saving…';
      }
      try {
        await window.Auth.updateProfile(currentSession.user.id, updates);
        initialSnapshot = {
          fullName,
          course: document.getElementById('prof-course')?.value || '',
          yearLevel: document.getElementById('prof-year')?.value || '',
          enrollmentYear: document.getElementById('prof-enroll')?.value || '',
          avatarUrl: selectedAvatar,
        };
        setDirty(false);
        const heroName = document.getElementById('prof-hero-name');
        if (heroName) heroName.textContent = fullName;
        if (fb) {
          fb.textContent = 'Profile updated.';
          fb.className = 'prof-feedback prof-feedback--success';
        }
        shell.toast('Profile saved.', 'success');
      } catch (err) {
        if (fb) {
          fb.textContent = err?.message || 'Could not save profile changes.';
          fb.className = 'prof-feedback prof-feedback--error';
        }
        setDirty(true);
      } finally {
        if (saveBtn) saveBtn.textContent = 'Save changes';
      }
    });

    document.getElementById('prof-security-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fb = document.getElementById('prof-security-feedback');
      const btn = document.getElementById('prof-pass-btn');
      const newPass = document.getElementById('prof-new-pass')?.value || '';
      const confirmPass = document.getElementById('prof-confirm-pass')?.value || '';

      if (newPass.length < 6) {
        if (fb) {
          fb.textContent = 'Password must be at least 6 characters.';
          fb.className = 'prof-feedback prof-feedback--error';
        }
        document.getElementById('prof-new-pass')?.focus();
        return;
      }
      if (newPass !== confirmPass) {
        if (fb) {
          fb.textContent = 'Passwords do not match.';
          fb.className = 'prof-feedback prof-feedback--error';
        }
        document.getElementById('prof-confirm-pass')?.focus();
        return;
      }

      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Updating…';
      }
      try {
        await window.Auth.updatePassword(newPass);
        document.getElementById('prof-security-form')?.reset();
        if (fb) {
          fb.textContent = 'Password updated successfully.';
          fb.className = 'prof-feedback prof-feedback--success';
        }
        shell.toast('Password updated.', 'success');
      } catch (err) {
        if (fb) {
          fb.textContent = err?.message || 'Could not update password.';
          fb.className = 'prof-feedback prof-feedback--error';
        }
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Update password';
        }
      }
    });

    document.getElementById('prof-theme-row')?.addEventListener('click', () => {
      const next = shell.toggleTheme();
      const val = document.getElementById('prof-theme-value');
      if (val) val.textContent = next === 'light' ? 'Light' : 'Dark';
    });

    document.addEventListener('ext-theme-change', (e) => {
      const val = document.getElementById('prof-theme-value');
      if (val && e.detail?.theme) {
        val.textContent = e.detail.theme === 'light' ? 'Light' : 'Dark';
      }
    });

    document.getElementById('prof-signout-row')?.addEventListener('click', async () => {
      if (dirty && !window.confirm('You have unsaved profile changes. Sign out anyway?')) return;
      dirty = false;
      await window.Auth.logout();
    });

    initCvSharingControl();
    initDataExportControl();
    initPrivacyRequestForm();
    if (document.getElementById('prof-mfa-body')) {
      initOfficerMfaControl();
    }
  }

  function apiBase() {
    return (window.API_BASE || '').replace(/\/$/, '');
  }

  async function authHeaders() {
    const session = await window.Auth.getSession();
    const token = session?.access_token || '';
    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }

  async function initCvSharingControl() {
    const statusEl = document.getElementById('prof-cv-share-status');
    const toggleBtn = document.getElementById('prof-cv-share-toggle');
    const linkWrap = document.getElementById('prof-cv-share-link-wrap');
    const linkEl = document.getElementById('prof-cv-share-link');
    const fb = document.getElementById('prof-cv-share-feedback');
    if (!statusEl || !toggleBtn) return;

    let isPublic = false;
    let shareToken = null;

    function syncUi() {
      statusEl.textContent = isPublic ? 'Shared by link' : 'Private';
      statusEl.className = `prof-row-value ${isPublic ? 'prof-row-value--ok' : ''}`;
      toggleBtn.disabled = false;
      toggleBtn.textContent = isPublic ? 'Make CV private' : 'Enable share link';
      if (linkWrap && linkEl) {
        if (isPublic && shareToken) {
          const href = `/cv-verify?token=${encodeURIComponent(shareToken)}`;
          linkEl.href = href;
          linkEl.textContent = href;
          linkWrap.classList.remove('hidden');
        } else {
          linkWrap.classList.add('hidden');
        }
      }
    }

    try {
      const res = await fetch(`${apiBase()}/api/cv/me`, { headers: await authHeaders() });
      if (!res.ok) throw new Error('No saved CV');
      const data = await res.json();
      isPublic = Boolean(data?.is_public);
      shareToken = data?.share_token || null;
      syncUi();
    } catch {
      statusEl.textContent = 'Not created';
      toggleBtn.disabled = true;
      toggleBtn.textContent = 'Save a CV first';
      return;
    }

    toggleBtn.addEventListener('click', async () => {
      toggleBtn.disabled = true;
      toggleBtn.textContent = 'Updating…';
      if (fb) fb.classList.add('hidden');
      try {
        const res = await fetch(`${apiBase()}/api/cv/me/sharing`, {
          method: 'PATCH',
          headers: await authHeaders(),
          body: JSON.stringify({ is_public: !isPublic }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Could not update sharing setting.');
        isPublic = Boolean(data.is_public);
        shareToken = data.share_token || null;
        syncUi();
        S().toast(isPublic ? 'Career Passport link enabled.' : 'Career Passport set to private.', 'success');
      } catch (err) {
        if (fb) {
          fb.textContent = err?.message || 'Could not update sharing setting.';
          fb.className = 'prof-feedback prof-feedback--error';
        }
        syncUi();
      }
    });
  }

  function initDataExportControl() {
    const btn = document.getElementById('prof-export-data-btn');
    const status = document.getElementById('prof-export-status');
    if (!btn) return;
    btn.addEventListener('click', async () => {
      if (btn.disabled) return;
      btn.disabled = true;
      if (status) status.textContent = 'Preparing…';
      try {
        const res = await fetch(`${apiBase()}/api/admin/my-data-export`, { headers: await authHeaders() });
        if (!res.ok) throw new Error('Export failed.');
        const data = await res.json();
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'coe-my-data.json';
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        S().toast('Your data export has been downloaded.', 'success');
      } catch {
        S().toast('Could not download your data right now.', 'error');
      } finally {
        btn.disabled = false;
        if (status) status.textContent = 'JSON export';
      }
    });
  }

  function initPrivacyRequestForm() {
    const form = document.getElementById('prof-privacy-req-form');
    const fb = document.getElementById('prof-req-feedback');
    const btn = document.getElementById('prof-req-submit');
    if (!form) return;

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const request_type = document.getElementById('prof-req-type')?.value || 'correction';
      const details = document.getElementById('prof-req-details')?.value.trim() || '';
      if (details.length < 10) {
        if (fb) {
          fb.textContent = 'Please enter at least 10 characters describing your request.';
          fb.className = 'prof-feedback prof-feedback--error';
        }
        return;
      }
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Submitting…';
      }
      try {
        const res = await fetch(`${apiBase()}/api/admin/privacy-request`, {
          method: 'POST',
          headers: await authHeaders(),
          body: JSON.stringify({ request_type, details }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Could not submit request.');
        form.reset();
        if (fb) {
          fb.textContent = data.message || 'Request submitted to council officers.';
          fb.className = 'prof-feedback prof-feedback--success';
        }
        S().toast('Privacy request logged.', 'success');
      } catch (err) {
        if (fb) {
          fb.textContent = err?.message || 'Could not submit request.';
          fb.className = 'prof-feedback prof-feedback--error';
        }
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Submit request';
        }
      }
    });
  }

  async function initOfficerMfaControl() {
    const statusEl = document.getElementById('prof-mfa-status');
    const bodyEl = document.getElementById('prof-mfa-body');
    const mfa = window.supabaseClient?.auth?.mfa;
    if (!statusEl || !bodyEl) return;
    if (!mfa) {
      statusEl.textContent = 'Unavailable';
      bodyEl.innerHTML = '<p class="prof-panel-note">MFA is unavailable in this browser session.</p>';
      return;
    }

    async function refreshMfa() {
      try {
        const { data, error } = await mfa.listFactors();
        if (error) throw error;
        const verified = (data?.totp || []).filter((f) => f.status === 'verified');
        if (verified.length > 0) {
          statusEl.textContent = 'Enabled';
          statusEl.className = 'prof-row-value prof-row-value--ok';
          bodyEl.innerHTML = `
            <p class="prof-panel-note">TOTP authenticator is active on your officer account.</p>
            <div class="prof-form-actions">
              <button type="button" class="btn btn-secondary" id="prof-mfa-unenroll">Disable MFA</button>
            </div>`;
          document.getElementById('prof-mfa-unenroll')?.addEventListener('click', async () => {
            if (!window.confirm('Disable multi-factor authentication on your officer account?')) return;
            await mfa.unenroll({ factorId: verified[0].id });
            S().toast('MFA disabled.', 'info');
            refreshMfa();
          });
        } else {
          statusEl.textContent = 'Not enrolled';
          statusEl.className = 'prof-row-value prof-row-value--warn';
          bodyEl.innerHTML = `
            <div class="prof-form-actions">
              <button type="button" class="btn btn-primary" id="prof-mfa-enroll">Set up authenticator app</button>
            </div>`;
          document.getElementById('prof-mfa-enroll')?.addEventListener('click', async () => {
            const { data: enrolled, error: enrollErr } = await mfa.enroll({ factorType: 'totp' });
            if (enrollErr || !enrolled?.totp) {
              S().toast(enrollErr?.message || 'Could not start MFA enrollment.', 'error');
              return;
            }
            const esc = S().esc;
            bodyEl.innerHTML = `
              <p class="prof-panel-note">Add this setup key to your authenticator app, then enter the 6-digit code to verify:</p>
              <p class="prof-panel-note"><code>${esc(enrolled.totp.secret)}</code></p>
              <form class="prof-form" id="prof-mfa-verify-form" novalidate>
                <div class="prof-field">
                  <label for="prof-mfa-code">6-Digit Authenticator Code</label>
                  <input type="text" id="prof-mfa-code" inputmode="numeric" maxlength="6" placeholder="123456" />
                </div>
                <div class="prof-form-actions">
                  <button type="submit" class="btn btn-primary">Verify &amp; Enable</button>
                </div>
              </form>`;
            document.getElementById('prof-mfa-verify-form')?.addEventListener('submit', async (ev) => {
              ev.preventDefault();
              const code = document.getElementById('prof-mfa-code')?.value.trim() || '';
              const { error: verErr } = await mfa.challengeAndVerify({ factorId: enrolled.id, code });
              if (verErr) {
                S().toast(verErr.message || 'Invalid code. Try again.', 'error');
                return;
              }
              S().toast('Officer MFA enabled.', 'success');
              refreshMfa();
            });
          });
        }
      } catch {
        statusEl.textContent = 'Unavailable';
        bodyEl.innerHTML = '<p class="prof-panel-note">Could not check MFA status right now.</p>';
      }
    }

    refreshMfa();
  }

  async function load(session) {
    const shell = S();
    shell.setStatus('Loading…', 'neutral');
    shell.renderLoading('prof-root', { label: 'Loading your profile…', cards: 2 });

    try {
      const profile = await window.Auth.getProfile();
      renderProfile(session, profile || {});
    } catch (err) {
      shell.setStatus('Unavailable', 'error');
      shell.renderError('prof-root', {
        title: 'Could not load your profile',
        message: err?.message || 'Check your connection and try again.',
        retry: () => load(session),
      });
    }
  }

  function init() {
    const shell = S();
    if (!shell) return;
    shell.renderHeader('ext-header-mount', {
      name: 'Profile & Settings',
      backHref: '/portal',
      backLabel: 'Portal',
      statusText: 'Sign in required',
      statusTone: 'muted',
    });

    // Unsaved-changes guard on browser navigation and header back link
    window.addEventListener('beforeunload', (e) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
    document.addEventListener('click', (e) => {
      const back = e.target.closest('.ext-back-link');
      if (back && dirty && !window.confirm('You have unsaved profile changes. Leave without saving?')) {
        e.preventDefault();
      }
    });

    shell.initAuthGate('prof-root', {
      title: 'Sign in to manage your profile',
      subtitle: 'Use your College of Engineering Google account or portal password.',
      eyebrow: 'My Profile',
      onAuthenticated: (session) => {
        if (window.Api?.setScope) window.Api.setScope(session.user.id);
        load(session);
      },
      onSignedOut: () => {
        dirty = false;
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

window.ProfilePage = ProfilePage;
