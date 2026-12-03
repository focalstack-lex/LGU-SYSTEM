const { test } = require('node:test');
const assert = require('node:assert');
const { normalizeEventId } = require('../server/lib/validate');

// F-02: a malformed event id must be rejected, never coerced to null.
// Silently nulling it books the transaction to the General Fund instead.

test('sentinels resolve to the general fund', () => {
  for (const value of ['GENERAL', 'null', '', '  ', undefined, null]) {
    const result = normalizeEventId(value);
    assert.equal(result.ok, true, `expected ${JSON.stringify(value)} to be accepted`);
    assert.equal(result.value, null);
  }
});

test('a canonical UUID is preserved', () => {
  const id = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';
  assert.deepEqual(normalizeEventId(id), { ok: true, value: id });
});

test('surrounding whitespace is trimmed from a valid UUID', () => {
  const id = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';
  assert.deepEqual(normalizeEventId(`  ${id}  `), { ok: true, value: id });
});

test('a malformed id is rejected', () => {
  for (const value of ['not-a-uuid', '123', '3f2504e0', 'GENERAL-FUND', 'undefined']) {
    assert.equal(normalizeEventId(value).ok, false, `expected ${JSON.stringify(value)} to be rejected`);
  }
});

test('non-string values are rejected', () => {
  for (const value of [123, true, {}, []]) {
    assert.equal(normalizeEventId(value).ok, false);
  }
});
