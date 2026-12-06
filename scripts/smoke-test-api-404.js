// Static wiring checks for the API 404 handler (F-07).
// Run: node scripts/smoke-test-api-404.js
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.resolve(__dirname, '..', 'server', 'index.js'), 'utf8');

let failed = 0;
const check = (label, ok) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`); if (!ok) failed++; };

const api404 = src.indexOf('app.use("/api", (req, res) =>');
const spa = src.indexOf('app.get("*"');

check('an /api 404 handler exists', api404 !== -1);
check('the API 404 handler is mounted before the SPA fallback', api404 !== -1 && spa !== -1 && api404 < spa);
check('the 404 answers with JSON, not the shell', /status\(404\)\.json\(/.test(src.slice(api404, api404 + 200)));

if (failed) { console.log(`\n${failed} check(s) failed`); process.exit(1); }
console.log('\nAll API 404 checks passed');
