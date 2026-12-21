// Route-level regression tests for the 2026-12-20 audit. The real server runs
// against an in-memory Supabase stand-in, so no database or .env is needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const makeFake = require('./helpers/fake-supabase');

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const LOAD = '33333333-3333-4333-8333-333333333333';
const OTHER_LOAD = '44444444-4444-4444-8444-444444444444';
const TRANSFER = '55555555-5555-4555-8555-555555555555';
const DONATION = '66666666-6666-4666-8666-666666666666';
const users = {
  admin: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  student: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  program_head: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
};

const COLUMNS = {
  student_units: ['id', 'student_id', 'subject_id', 'school_year', 'semester', 'grade', 'status', 'created_at'],
  enrollment_submissions: ['id', 'student_id', 'student', 'enrollment_submission_items', 'school_year', 'semester', 'status',
    'submitted_at', 'reviewed_by', 'review_notes', 'encoded_at', 'encoded_by', 'created_at', 'updated_at'],
  audit_logs: ['id', 'user_id', 'action', 'details', 'created_at'],
};

const db = makeFake({}, COLUMNS);
db.users = Object.fromEntries(Object.entries(users).map(([role, id]) => [role, { id, email: `${role}@g.cjc.edu.ph` }]));
const supabasePath = require.resolve(path.join(ROOT, 'server/lib/supabase'));
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: db.client };

process.env.PORT = '0';
process.env.ENROLLMENT_PILOT_EMAILS = Object.values(db.users).map(u => u.email).join(',');
delete process.env.BREVO_API_KEY;

// index.js starts listening on require; capture that server to find its port.
const http = require('node:http');
let server;
const listen = http.Server.prototype.listen;
http.Server.prototype.listen = function (...args) { server = this; return listen.apply(this, args); };
require(path.join(ROOT, 'server/index.js'));
http.Server.prototype.listen = listen;

let base;
test.before(async () => {
  if (!server.listening) await new Promise(r => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(() => { server.closeAllConnections?.(); server.close(); setTimeout(() => process.exit(), 50).unref(); });

// 1000 donated. A: 200 allocated + 500 from General + 100 from B = 800.
// B: 300 allocated - 100 to A = 200. General Fund: 1000 - 500 - 500 = 0.
test.beforeEach(() => {
  db.failOn = {};
  db.log.length = 0;
  for (const t of Object.keys(db.tables)) delete db.tables[t];
  Object.assign(db.tables, {
    profiles: Object.entries(users).map(([role, id]) => ({ id, role, course: 'BSCE', full_name: role })),
    events: [
      { id: A, event_name: 'Engineering Week – 2026 ₱ 🎉', allocated_budget: 200, remaining_budget: 800, status: 'upcoming' },
      { id: B, event_name: 'B', allocated_budget: 300, remaining_budget: 200, status: 'upcoming' },
    ],
    transactions: [
      { id: DONATION, event_id: null, type: 'donation', amount: 1000, description: 'Food & drinks', transaction_date: '2026-12-01' },
      { id: TRANSFER, event_id: null, type: 'transfer', direction: 'out', amount: 500, description: 't', transaction_date: '2026-12-02' },
      { id: '7', event_id: A, type: 'transfer', direction: 'in', amount: 500, description: 't', transaction_date: '2026-12-02' },
      { id: '8', event_id: B, type: 'transfer', direction: 'out', amount: 100, description: 't', transaction_date: '2026-12-03' },
      { id: '9', event_id: A, type: 'transfer', direction: 'in', amount: 100, description: 't', transaction_date: '2026-12-03' },
    ],
    audit_logs: [], notifications: [], feedback: [], student_cvs: [],
  });
});

async function call(method, url, { as = 'admin', body } = {}) {
  const res = await fetch(base + url, {
    method,
    headers: { authorization: `Bearer ${as}`, 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  const buf = Buffer.from(await res.arrayBuffer());
  let json = null;
  try { json = JSON.parse(buf); } catch { /* binary */ }
  return { status: res.status, json, buf, headers: res.headers };
}
const expense = (body) => call('POST', '/transactions', { body: { type: 'expense', description: 'x', transaction_date: '2026-12-04', ...body } });

test('every balance endpoint agrees once money has been transferred', async () => {
  const summary = (await call('GET', '/reports/summary')).json;
  assert.equal(summary.remainingBalance, 0);
  assert.equal(summary.availableGeneralFund, 0);
  assert.equal(summary.breakdown.reserved_envelopes, 1000);
  for (const url of ['/events', '/reports/events-summary']) {
    const rows = (await call('GET', url)).json;
    assert.equal(rows.find(e => e.id === A).computed_remaining, 800, url);
    assert.equal(rows.find(e => e.id === B).computed_remaining, 200, url);
  }
  const december = (await call('GET', '/reports/monthly')).json.find(m => m.month === '2026-12');
  assert.equal(december.income, 1000, 'transfers are not income');
});

test('event expenses are checked against the transferred balance', async () => {
  assert.equal((await expense({ amount: 700, event_id: A, use_allocation: true })).status, 201);
  assert.equal((await expense({ amount: 300, event_id: B, use_allocation: true })).status, 400);
  assert.equal((await expense({ amount: 200, event_id: B, use_allocation: true })).status, 201);
});

test('the General Fund cannot be spent or transferred twice', async () => {
  assert.equal((await expense({ amount: 1, use_allocation: false })).status, 400);
  const transfer = await call('POST', '/admin/budget-transfer', { body: { from_event_id: 'GENERAL', to_event_id: B, amount: 1, reason: 'again please' } });
  assert.equal(transfer.status, 400);
});

test('omitting use_allocation checks the budget the row is booked to', async () => {
  db.tables.transactions.push({ id: 'x', event_id: null, type: 'donation', amount: 5000, transaction_date: '2026-12-01' });
  assert.equal((await expense({ amount: 400, event_id: B })).status, 400);
  const general = await expense({ amount: 400 });
  assert.equal(general.status, 201);
  assert.equal(general.json.use_allocation, false);
});

test('balances include rows past the 1000-row page limit', async () => {
  for (let i = 0; i < 2500; i++) db.tables.transactions.push({ id: `p${String(i).padStart(5, '0')}`, event_id: null, type: 'donation', amount: 1, transaction_date: '2026-12-01' });
  assert.equal((await call('GET', '/reports/summary')).json.totalIncome, 3500);
});

test('bulk import stores known columns only and rejects bad receipt links', async () => {
  const row = { type: 'donation', amount: 5, description: 'ok', transaction_date: '2026-12-01' };
  const ok = await call('POST', '/transactions/bulk', { body: { transactions: [{ ...row, created_at: 'forged', direction: 'in' }] } });
  assert.equal(ok.status, 201);
  const saved = db.tables.transactions.at(-1);
  assert.notEqual(saved.created_at, 'forged');
  assert.equal('direction' in saved, false);
  const bad = await call('POST', '/transactions/bulk', { body: { transactions: [{ ...row, receipt_url: 'javascript:alert(1)' }] } });
  assert.equal(bad.status, 400);
});

test('editing a transaction keeps links intact and refuses transfers', async () => {
  const link = 'https://drive.google.com/open?id=1&usp=sharing';
  const edit = (id, body) => call('PATCH', `/transactions/${id}`, { body: { reason: 'fixing it', ...body } });
  assert.equal((await edit(DONATION, { receipt_url: link, description: 'R&D' })).status, 200);
  const saved = db.tables.transactions.find(t => t.id === DONATION);
  assert.equal(saved.receipt_url, link);
  assert.equal(saved.description, 'R&D');
  assert.equal((await edit(DONATION, { receipt_url: 'https://evil.example/x' })).status, 400);
  assert.equal((await edit(TRANSFER, { amount: 1 })).status, 400);
});

test('reports export for event names with dashes, peso signs and emoji', async () => {
  const pdf = await call('GET', `/reports/pdf/${A}`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get('content-disposition'), 'attachment; filename="LGU-Report-Engineering-Week-2026.pdf"');
  const xlsx = await call('GET', `/reports/excel/${A}`);
  assert.equal(xlsx.status, 200);
  const ExcelJS = require('exceljs');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(xlsx.buf);
  const cells = [];
  wb.worksheets[0].eachRow(r => cells.push(r.values));
  const value = (label) => cells.find(r => r[4] === label)[5];
  assert.equal(value('Remaining Budget:'), '₱800.00');
  assert.equal(value('Total Income:'), 0);
  assert.equal(value('Net Transfers:'), 600);
});

test('a malformed request cannot take the server down', async () => {
  assert.equal((await call('GET', '/transactions?type=expense&type=donation', { as: 'student' })).status, 200);
  const original = db.client.from;
  db.client.from = (t) => { if (t === 'announcements') throw new Error('boom'); return original(t); };
  try {
    assert.equal((await call('GET', '/announcements', { as: 'student' })).status, 500);
  } finally { db.client.from = original; }
  assert.equal((await call('GET', '/health')).status, 200);
});

test('the sensitive limiter covers trailing-slash and upper-case paths', async () => {
  const statuses = [];
  for (let i = 0; i < 24; i++) statuses.push((await call('POST', ['/announcements', '/announcements/', '/ANNOUNCEMENTS'][i % 3], { as: 'student' })).status);
  assert.ok(statuses.includes(429));
  assert.equal(statuses.at(-1), 429);
});

test('privacy requests are stored, and a failed save is reported', async () => {
  const send = () => call('POST', '/admin/privacy-request', { as: 'student', body: { request_type: 'deletion', details: 'please delete my data' } });
  assert.equal((await send()).status, 201);
  const row = db.tables.audit_logs.at(-1);
  assert.equal(row.user_id, users.student);
  assert.equal(row.action, 'PRIVACY_DELETION_REQUEST');
  assert.equal(row.details.summary, 'please delete my data');
  db.failOn['audit_logs:insert'] = true;
  assert.equal((await send()).status, 500);
});

test('data export returns the academic records and never hides a failure', async () => {
  db.tables.student_units = [{ id: 'u', student_id: users.student }];
  db.tables.enrollment_submissions = [{ id: LOAD, student_id: users.student }];
  const res = await call('GET', '/admin/my-data-export', { as: 'student' });
  assert.equal(res.json.academic_units.length, 1);
  assert.equal(res.json.enrollment_submissions.length, 1);
  db.failOn['student_units:select'] = true;
  assert.equal((await call('GET', '/admin/my-data-export', { as: 'student' })).status, 500);
});

test('personal notifications are requested for their owner only', async () => {
  await call('GET', '/notifications', { as: 'student' });
  assert.equal(db.log.find(l => l.or).or, `user_id.eq.${users.student},and(user_id.is.null,target_role.in.(all,student))`);
});

test('a student can submit a load', async () => {
  db.tables.enrollment_submissions = [{ id: LOAD, student_id: users.student, status: 'draft', school_year: '2026-2027', semester: 1 }];
  db.tables.enrollment_submission_items = [{ id: 'i', submission_id: LOAD, item_state: 'submitted', subjects: { units: 3 } }];
  const res = await call('POST', `/enrollment/submissions/${LOAD}/submit`, { as: 'student', body: {} });
  assert.equal(res.status, 200);
  assert.equal(res.json.submission.status, 'submitted');
});

test('a program head only opens loads from their own program', async () => {
  db.tables.enrollment_submissions = [
    { id: LOAD, student: { course: 'BSCE' }, status: 'submitted' },
    { id: OTHER_LOAD, student: { course: 'BSECE' }, status: 'submitted' },
  ];
  assert.equal((await call('GET', `/faculty/submissions/${LOAD}`, { as: 'program_head' })).status, 200);
  assert.equal((await call('GET', `/faculty/submissions/${OTHER_LOAD}`, { as: 'program_head' })).status, 403);
  assert.equal((await call('GET', `/faculty/submissions/${OTHER_LOAD}`)).status, 200);
});

test('feedback keeps the program and is limited per account', async () => {
  const statuses = [];
  for (let i = 0; i < 7; i++) statuses.push((await call('POST', '/feedback', { as: 'student', body: { ease: 5, program: 'BSCoE' } })).status);
  assert.deepEqual(statuses, [201, 201, 201, 201, 201, 429, 429]);
  assert.equal(db.tables.feedback[0].program, 'BSCoE');
  assert.equal((await call('POST', '/feedback', { body: { ease: 5 } })).status, 201, 'another account is unaffected');
});

test('email content is escaped', () => {
  const { buildEmailTemplate } = require(path.join(ROOT, 'server/lib/email'));
  const html = buildEmailTemplate({ subject: '<b>R&D</b>', preheader: '"hi"', content: '' });
  assert.match(html, /&lt;b&gt;R&amp;D&lt;\/b&gt;/);
});
