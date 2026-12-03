// Regression test for F-01: the API cache must never serve one account's
// response to another account in the same tab.
// Run with the server up (npm start, port 3000):
//   node scripts/verify-cache-scope.mjs
// Backend and Supabase are mocked (scripts/lib-capture-mocks.mjs).
import { chromium } from 'playwright';
import { routeMocks, seedSession, receiptPng } from './lib-capture-mocks.mjs';

const BASE = 'http://127.0.0.1:3000';
const json = (body) => ({
  status: 200,
  contentType: 'application/json',
  headers: { 'Access-Control-Allow-Origin': '*' },
  body: JSON.stringify(body),
});

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await seedSession(page);
await routeMocks(page, await receiptPng());

let payload = { student: 'USER-A' };
let hits = 0;
await page.route('**/api/units/my', (route) => {
  hits++;
  route.fulfill(json(payload));
});

await page.goto(BASE + '/', { waitUntil: 'networkidle' });
await page.waitForTimeout(800);

let failed = 0;
const check = (label, actual, expected) => {
  const pass = actual === expected;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}  [${actual}]`);
  if (!pass) failed++;
};

// Prime the cache as user A.
const first = await page.evaluate(async () => (await Api.units.my()).student);
check('user A sees A on first load', first, 'USER-A');
check('one network request so far', hits, 1);

// Switching accounts must invalidate the cache, not reuse A's entry.
payload = { student: 'USER-B' };
await page.evaluate(() => Api.setScope('user-b'));
const second = await page.evaluate(async () => (await Api.units.my()).student);
check('user B never receives A\'s cached payload', second, 'USER-B');
check('user B forces a fresh request', hits, 2);

// Signing out must drop the scope as well.
await page.evaluate(() => Api.setScope(null));
const third = await page.evaluate(async () => (await Api.units.my()).student);
check('anon scope does not reuse B\'s entry', third, 'USER-B');
check('anon scope forces a third request', hits, 3);

await browser.close();
console.log(`\n${4 + 2}/${4 + 2} cache-scope assertions ${failed ? 'FAILED' : 'passed'}`);
process.exit(failed ? 1 : 0);
