import test from 'node:test';
import assert from 'node:assert/strict';
import { formatRateLimitSummary, parseRateLimitInput } from './vault-helpers';

test('formatRateLimitSummary formats native, unlimited, and capped rate-limit modes', () => {
  assert.equal(formatRateLimitSummary(null, null), 'Native rate limit (exp. backoff)');
  assert.equal(formatRateLimitSummary(0, 'minute'), 'No rate limit (0)');
  assert.equal(formatRateLimitSummary(120, 'second'), '120 req / second');
  assert.equal(formatRateLimitSummary(500, null), '500 req / minute');
});

test('parseRateLimitInput validates whole non-negative integers when enabled', () => {
  assert.deepEqual(parseRateLimitInput(false, '60', 'minute'), {
    ok: true,
    count: null,
    unit: null,
  });
  assert.deepEqual(parseRateLimitInput(true, '0', 'day'), {
    ok: true,
    count: 0,
    unit: 'day',
  });
  assert.deepEqual(parseRateLimitInput(true, '150', 'minute'), {
    ok: true,
    count: 150,
    unit: 'minute',
  });

  const invalid = parseRateLimitInput(true, '-5', 'minute');
  assert.equal(invalid.ok, false);
  const blank = parseRateLimitInput(true, '', 'second');
  assert.equal(blank.ok, false);
});
