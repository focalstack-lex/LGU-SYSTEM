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
