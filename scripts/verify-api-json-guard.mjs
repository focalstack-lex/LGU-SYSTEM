// Regression test for F-07 on the client: a non-JSON response must produce a
// readable error, not a JSON parse failure.
// Run with the server up (npm start, port 3000):
//   node scripts/verify-api-json-guard.mjs
import { chromium } from 'playwright';
import { routeMocks, seedSession, receiptPng } from './lib-capture-mocks.mjs';

const BASE = 'http://127.0.0.1:3000';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await seedSession(page);
await routeMocks(page, await receiptPng());

let mode = 'html';
await page.route('**/api/units/my', (route) => {
  if (mode === 'html') {
    route.fulfill({ status: 200, contentType: 'text/html', body: '<!DOCTYPE html><html></html>' });
  } else {
    route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Server said no.' }) });
  }
});

await page.goto(BASE + '/', { waitUntil: 'networkidle' });
await page.waitForTimeout(600);
await page.evaluate(() => Api.invalidateCache());

let failed = 0;
const check = (label, ok, detail) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  [${detail}]` : ''}`);
  if (!ok) failed++;
};

const htmlError = await page.evaluate(async () => {
  try { await Api.units.my(); return 'no error'; } catch (e) { return e.message; }
});
check('HTML response yields a readable error', /Unexpected 200 response/.test(htmlError), htmlError);
check('the parse failure does not leak through', !/JSON|Unexpected token/i.test(htmlError), htmlError);

mode = 'json';
await page.evaluate(() => Api.invalidateCache());
const jsonError = await page.evaluate(async () => {
  try { await Api.units.my(); return 'no error'; } catch (e) { return e.message; }
});
check('JSON error still surfaces the server message', jsonError === 'Server said no.', jsonError);

await browser.close();
console.log(`\n${3}/${3} json-guard assertions ${failed ? 'FAILED' : 'passed'}`);
process.exit(failed ? 1 : 0);
