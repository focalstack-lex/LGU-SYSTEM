// Static check for the write-limiter key generator (F-12).
// ipKeyGenerator expects an IP string; passing the request object silently
// collapses every fallback key into one bucket.
// Run: node scripts/smoke-test-rate-limit-key.js
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.resolve(__dirname, '..', 'server', 'index.js'), 'utf8');

let failed = 0;
const check = (label, ok) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`); if (!ok) failed++; };

check('a user-or-IP key generator exists', /keyGenerator:\s*\(req\)\s*=>\s*req\.user\?\.id\s*\|\|/.test(src));
check('ipKeyGenerator receives an IP string', /ipKeyGenerator\(req\.ip\)/.test(src));
check('ipKeyGenerator no longer receives the request object', !/ipKeyGenerator\(req\s*\)/.test(src));

if (failed) { console.log(`\n${failed} check(s) failed`); process.exit(1); }
console.log('\nAll rate-limit key checks passed');
