// Static wiring checks for the static-file denylist (F-09).
// Run: node scripts/smoke-test-static-guard.js
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.resolve(__dirname, '..', 'server', 'index.js'), 'utf8');

let failed = 0;
const check = (label, ok) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`); if (!ok) failed++; };

const guard = src.indexOf('BLOCKED_STATIC');
const serve = src.indexOf('app.use(express.static(clientDir))');

check('a static denylist exists', guard !== -1);
check('the denylist runs before express.static', guard !== -1 && serve !== -1 && guard < serve);
check('package.json is blocked', /package\(\?:-lock\)\?\\\.json/.test(src));
check('vite.config.mjs is blocked', /vite\\\.config\\\.mjs/.test(src));
check('backup files are blocked', /\\\.bak/.test(src));

if (failed) { console.log(`\n${failed} check(s) failed`); process.exit(1); }
console.log('\nAll static-guard checks passed');
