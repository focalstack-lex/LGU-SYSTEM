// =============================================
// capture-design-evolution.mjs
// Screenshots every design milestone of the client, from the initial commit
// to the present, for the showcase. Each milestone's client/ folder is
// extracted with `git archive` into a temp folder and served to Playwright
// through page.route (no dev server), with the shared mock layer standing in
// for Supabase and the Express API. Hosts outside the CDN allowlist are
// aborted, so no run reaches the live project.
//
// Usage: node scripts/capture-design-evolution.mjs [--only=<id>,<id>]
// Output: showcase/design-evolution/<NN-date-slug>/*.png
// =============================================
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { receiptPng, routeMocks, seedSession, BASE, PROFILE } from './lib-capture-mocks.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'showcase', 'design-evolution');
const WORK_DIR = path.join(os.tmpdir(), 'lgu-design-evolution');

export const MILESTONES = [
  { id: '01', commit: 'd33152e', slug: 'initial-commit', title: 'Initial commit', note: 'First working build of the COE Budget Transparency System.' },
  { id: '02', commit: 'f076515', slug: 'logo-and-lucide-icons', title: 'Official logo and Lucide icons', note: 'Emojis replaced with Lucide SVG icons, real COE logo, mobile bottom navigation.' },
  { id: '03', commit: '9b0d862', slug: 'glassmorphism-theme-switcher', title: 'Glassmorphism and theme switcher', note: 'Light and dark modes, splash screen, card ledger on mobile, glass search bar.' },
  { id: '04', commit: '9eaedba', slug: 'foundation-modernization', title: 'Foundation modernization', note: 'Typography, semantic colors and layout density pass.' },
  { id: '05', commit: 'b8e7455', slug: 'institutional-portal-login', title: 'Institutional portal login', note: 'Split login with Google SSO first, app made permanently dark.' },
  { id: '06', commit: 'abd2b2e', slug: 'graphite-steel-orange', title: 'Graphite, steel blue and engineering orange', note: 'New palette and Icon Park outline icons.' },
  { id: '07', commit: 'f5cc4cc', slug: 'visual-hierarchy-overhaul', title: 'Visual hierarchy overhaul', note: 'Card polish, five-tab mobile navigation with a More sheet, auto-hiding floating nav.', approvedRequest: true },
  { id: '08', commit: '66ff86a', slug: 'electric-orange-gradient', title: 'Electric orange gradient', note: 'Vibrant gradient accent with luminous styling.' },
  { id: '09', commit: '18d17c9', slug: 'flat-charcoal-coral', title: 'Flat charcoal and coral', note: 'Gradients removed: flat dark charcoal surfaces with a coral accent.', theme: 'dark' },
  { id: '10', commit: '32b0b7d', slug: 'dashboard-redesign-polish', title: 'Dashboard redesign polish', note: 'Financial summary hierarchy, minimalist announcements feed.' },
  { id: '11', commit: 'd4aa379', slug: 'smoothness-and-skeletons', title: 'Smoothness and skeletons', note: 'View transitions, spring physics and a matching loading skeleton.' },
  { id: '12', commit: '20e81ad', slug: 'soft-coral-palette', title: 'Soft coral palette', note: 'Lower intensity palette that is easier on the eyes.' },
  { id: '13', commit: '3ecb2e8', slug: 'nav-consolidation', title: 'Navigation consolidation', note: 'Five sidebar entries with pill tabs, one button family.' },
  { id: '14', commit: '9fad918', slug: 'present', title: 'Present', note: 'Color audit applied: one grey family, accent as information.' },
];

// Third-party hosts the historical builds load libraries and fonts from.
const ALLOWED_HOSTS = [
  'localhost', 'cdn.jsdelivr.net', 'unpkg.com', 'cdnjs.cloudflare.com',
  'fonts.googleapis.com', 'fonts.gstatic.com', 'code.iconify.design',
  'api.iconify.design', 'api.simplesvg.com', 'api.unisvg.com',
];

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.txt': 'text/plain',
};

const VIEWS = ['dashboard', 'events', 'transactions', 'reports'];

function extract(commit) {
  const dir = path.join(WORK_DIR, commit);
  if (fs.existsSync(path.join(dir, 'client', 'index.html'))) return path.join(dir, 'client');
  fs.mkdirSync(dir, { recursive: true });
  // Relative names only: GNU tar on Windows reads "C:" as a remote host.
  const tar = path.join(dir, 'client.tar');
  execFileSync('git', ['archive', '--format=tar', '-o', tar, commit, 'client'], { cwd: ROOT });
  execFileSync('tar', ['-xf', 'client.tar'], { cwd: dir });
  fs.rmSync(tar);
  return path.join(dir, 'client');
}

async function serveFrom(page, clientDir) {
  // Lowest priority: abort anything not on the allowlist.
  await page.route(url => !ALLOWED_HOSTS.includes(url.hostname) && !/supabase\.co$/.test(url.hostname) && !/\/api\//.test(url.pathname),
    r => r.abort('blockedbyclient'));
  await page.route(url => url.hostname !== 'localhost' && /\/api\//.test(url.pathname) && !/supabase\.co$/.test(url.hostname),
    r => r.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': '*' }, body: '{}' }));
}

async function serveStatic(page, clientDir) {
  await page.route(url => url.hostname === 'localhost' && !/\/api\//.test(url.pathname) && !/\/sw\.js$/.test(url.pathname) && !/mock-receipt/.test(url.pathname), r => {
    let p = decodeURIComponent(new URL(r.request().url()).pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(clientDir, p);
    if (!file.startsWith(clientDir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      return r.fulfill({ status: 404, body: '' });
    }
    return r.fulfill({ status: 200, contentType: MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', body: fs.readFileSync(file) });
  });
}

async function newPage(browser, clientDir, receipt, device, { session, approvedRequest, theme }) {
  const ctx = await browser.newContext({ ...device, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
  await serveFrom(page, clientDir);
  await routeMocks(page, receipt);
  await serveStatic(page, clientDir);
  // Older builds read the profile with .single(), which asks PostgREST for one
  // object; the shared mock always answers with an array, so the role read as
  // undefined and the admin rendered as a gated student.
  await page.route(/supabase\.co\/rest\/v1\/profiles/, r => {
    const single = /vnd\.pgrst\.object/.test(r.request().headers()['accept'] || '');
    return r.fulfill({ status: 200, contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS' },
      body: JSON.stringify(single ? PROFILE : [PROFILE]) });
  });
  // Builds from early September gate the portal on an approved enrollment
  // verification request; the shared mocks answer that table with [].
  if (approvedRequest) {
    await page.route(/supabase\.co\/rest\/v1\/enrollment_verification_requests/, r => r.fulfill({
      status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' },
      body: JSON.stringify([{ id: 'req1', status: 'approved', email: 'alex.reyes@g.cjc.edu.ph', full_name: 'Alex Reyes', course: 'BSCoE', year_level: '4' }]),
    }));
  }
  if (session) await seedSession(page);
  // This build defaulted first visits to light (fixed hours later in b0def76);
  // seed the theme its design was named for.
  if (theme) await page.addInitScript(t => { try { localStorage.setItem('theme', t); } catch {} }, theme);
  // Shift the clock (offset, not frozen, so splash timers still elapse) to the
  // date the mock data was written for, so countdowns and month figures read current.
  await page.addInitScript((target) => {
    const offset = target - Date.now();
    const RealDate = Date;
    const realNow = RealDate.now.bind(RealDate);
    class ShiftedDate extends RealDate {
      constructor(...args) { super(...(args.length ? args : [realNow() + offset])); }
      static now() { return realNow() + offset; }
    }
    globalThis.Date = ShiftedDate;
  }, Date.parse('2026-08-30T10:00:00+08:00'));
  return { ctx, page, errors };
}

async function go(page, view) {
  return page.evaluate((v) => {
    const visible = el => el && el.offsetParent !== null;
    const el = [...document.querySelectorAll(`.nav-item[data-view="${v}"], .bottom-nav-item[data-view="${v}"], .view-tab[data-view="${v}"]`)].find(visible);
    if (el) { el.click(); return 'click'; }
    if (typeof window.navigateTo === 'function') { window.navigateTo(v); return 'navigateTo'; }
    return 'missing';
  }, view);
}

async function waitForApp(page) {
  try {
    await page.waitForFunction(() => {
      const el = document.getElementById('app-screen');
      return el && getComputedStyle(el).display !== 'none' && el.offsetHeight > 0;
    }, { timeout: 30000 });
    await page.waitForTimeout(3500); // splash and entrance animations
    return true;
  } catch { return false; }
}

async function captureMilestone(browser, receipt, m) {
  const clientDir = extract(m.commit);
  const dir = path.join(OUT_DIR, `${m.id}-${m.slug}`);
  fs.mkdirSync(dir, { recursive: true });
  const shots = [];
  const desktop = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 };
  const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true };

  // Login (no session)
  for (const [label, device] of [['desktop', desktop], ['mobile', phone]]) {
    const { ctx, page } = await newPage(browser, clientDir, receipt, device, { session: false, theme: m.theme });
    await page.goto(BASE + '/', { waitUntil: 'load', timeout: 60000 });
    await page.waitForTimeout(2500);
    const f = `login-${label}.png`;
    await page.screenshot({ path: path.join(dir, f) });
    shots.push(f);
    await ctx.close();
  }

  // Signed-in views, desktop
  {
    const { ctx, page, errors } = await newPage(browser, clientDir, receipt, desktop, { session: true, approvedRequest: m.approvedRequest, theme: m.theme });
    await page.goto(BASE + '/', { waitUntil: 'load', timeout: 60000 });
    if (await waitForApp(page)) {
      for (const v of VIEWS) {
        if (v !== 'dashboard') {
          const how = await go(page, v);
          if (how === 'missing') continue;
          await page.waitForTimeout(v === 'reports' ? 2500 : 1500);
        }
        await page.evaluate(() => window.scrollTo(0, 0));
        const f = `${v}-desktop.png`;
        await page.screenshot({ path: path.join(dir, f) });
        shots.push(f);
      }
    } else {
      console.log(`  [${m.id}] app screen never appeared on desktop`);
    }
    if (errors.length) console.log(`  [${m.id}] page errors: ${errors.slice(0, 3).join(' | ')}`);
    await ctx.close();
  }

  // Signed-in views, phone
  {
    const { ctx, page } = await newPage(browser, clientDir, receipt, phone, { session: true, approvedRequest: m.approvedRequest, theme: m.theme });
    await page.goto(BASE + '/', { waitUntil: 'load', timeout: 60000 });
    if (await waitForApp(page)) {
      for (const v of ['dashboard', 'transactions']) {
        if (v !== 'dashboard') {
          if (await go(page, v) === 'missing') continue;
          await page.waitForTimeout(1500);
        }
        const f = `${v}-mobile.png`;
        await page.screenshot({ path: path.join(dir, f) });
        shots.push(f);
      }
    }
    await ctx.close();
  }
  return shots;
}

async function main() {
  const only = (process.argv.find(a => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(WORK_DIR, { recursive: true });
  const browser = await chromium.launch();
  const receipt = await receiptPng();
  const manifest = [];
  for (const m of MILESTONES) {
    if (only.length && !only.includes(m.id)) continue;
    const date = execFileSync('git', ['log', '-1', '--format=%ad', '--date=short', m.commit], { cwd: ROOT }).toString().trim();
    console.log(`${m.id} ${m.commit} ${date} ${m.title}`);
    const shots = await captureMilestone(browser, receipt, m);
    console.log(`  ${shots.length} shots: ${shots.join(', ')}`);
    manifest.push({ ...m, date, dir: `${m.id}-${m.slug}`, shots });
  }
  await browser.close();
  const file = path.join(OUT_DIR, 'manifest.json');
  const prev = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
  const merged = [...prev.filter(p => !manifest.some(n => n.id === p.id)), ...manifest].sort((a, b) => a.id.localeCompare(b.id));
  fs.writeFileSync(file, JSON.stringify(merged, null, 2));
  console.log('DONE');
}

main().catch(err => { console.error(err); process.exit(1); });
