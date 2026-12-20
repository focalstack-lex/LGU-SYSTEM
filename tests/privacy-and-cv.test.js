// Unit and static-contract tests for Phase 4 (CV privacy + verify trim)
// and Phase 5 (RA 10173 data export + privacy request).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

test('migration 042 sets student_cvs.is_public DEFAULT FALSE without editing 029', () => {
  const m042 = fs.readFileSync(path.join(ROOT, 'supabase/migrations/042_cv_private_by_default.sql'), 'utf8');
  assert.match(m042, /ALTER\s+TABLE\s+public\.student_cvs/i);
  assert.match(m042, /ALTER\s+COLUMN\s+is_public\s+SET\s+DEFAULT\s+FALSE/i);
  assert.doesNotMatch(m042, /UPDATE\s+public\.student_cvs/i, 'must not backfill existing rows without explicit approval');
});

test('GET /api/cv/verify/:token trims response to rendered fields only (no contact_email or share_token)', () => {
  const cvSrc = fs.readFileSync(path.join(ROOT, 'server/routes/cv.js'), 'utf8');
  const idx = cvSrc.indexOf("router.get('/verify/:token'");
  assert.ok(idx !== -1, 'verify route exists');
  const block = cvSrc.slice(idx);
  assert.doesNotMatch(block, /contact_email/, 'must not expose contact_email');
  assert.doesNotMatch(block, /linkedin_url/, 'must not expose linkedin_url');
  assert.doesNotMatch(block, /portfolio_url/, 'must not expose portfolio_url');
  assert.doesNotMatch(block, /work_experience/, 'must not expose work_experience');
  assert.doesNotMatch(block, /share_token:/, 'must not echo share_token in response');
  assert.match(block, /student_name:/);
  assert.match(block, /course:/);
  assert.match(block, /enrollment_year:/);
  assert.match(block, /headline:/);
  assert.match(block, /updated_at:/);
});

test('cv-verify page makes no cryptographic signature claim and has no inline style attributes', () => {
  const html = fs.readFileSync(path.join(ROOT, 'client/cv-verify.html'), 'utf8');
  const js = fs.readFileSync(path.join(ROOT, 'client/js/cv-verify.js'), 'utf8');
  assert.doesNotMatch(js, /Cryptographically Signed/i);
  assert.doesNotMatch(js, /OFFICIALLY VERIFIED STUDENT CREDENTIALS/i);
  assert.doesNotMatch(html, /style="/i);
  assert.doesNotMatch(js, /style="/i);
  assert.match(html, /class="skip-link"/);
});

test('GET /api/admin/my-data-export scopes every query to req.user.id and omits receipts/donor names', () => {
  const adminSrc = fs.readFileSync(path.join(ROOT, 'server/routes/admin.js'), 'utf8');
  const start = adminSrc.indexOf("router.get('/my-data-export'");
  const end = adminSrc.indexOf("router.post('/privacy-request'", start);
  assert.ok(start !== -1 && end !== -1, 'export and privacy-request routes exist');
  const block = adminSrc.slice(start, end);
  assert.match(block, /\.eq\('id', userId\)/);
  // student_units and enrollment_submissions are keyed by student_id, not user_id
  assert.equal((block.match(/\.eq\('student_id', userId\)/g) || []).length, 2, 'academic tables scoped to userId');
  assert.equal((block.match(/\.eq\('user_id', userId\)/g) || []).length, 1, 'CV scoped to userId');
  assert.doesNotMatch(block, /receipt_url|donor_name|transactions/, 'must not export financial receipts or donor names');
});
