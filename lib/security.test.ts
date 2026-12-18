import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRateLimitHeaders,
  checkProviderRateLimit,
  checkRateLimit,
  containsControlChars,
  getRateLimitWindowMs,
  isValidProviderId,
  readJsonBodyLimited,
  redactSensitiveTokens,
  sanitizeHeaderValue,
  sanitizeUpstreamError,
} from './security';

test('redactSensitiveTokens strips Bearer tokens, LLM API keys, Google AIza keys, query secrets, and masked remnants', () => {
  const input =
    'Authorization: Bearer secret_jwt_token_123456 x-goog-api-key: AIzaSyTestFakeGoogleKey9876543210 failed for key sk-proj-abc123456789xyz, key_AIzaSyAnotherFakeKey1234567890, and gsk_9876543210abcdef at https://example.com?api_key=my_secret_value&ok=1 with sk-or-••••abcd';

  const redacted = redactSensitiveTokens(input);
  assert.equal(redacted.includes('secret_jwt_token_123456'), false);
  assert.equal(redacted.includes('AIzaSyTestFakeGoogleKey9876543210'), false);
  assert.equal(redacted.includes('AIzaSyAnotherFakeKey1234567890'), false);
  assert.equal(redacted.includes('sk-proj-abc123456789xyz'), false);
  assert.equal(redacted.includes('gsk_9876543210abcdef'), false);
  assert.equal(redacted.includes('my_secret_value'), false);
  assert.equal(redacted.includes('sk-or-••••abcd'), false);
  assert.equal(redacted.includes('[REDACTED]'), true);
  assert.equal(redacted.includes('[REDACTED_KEY]'), true);
  assert.equal(redacted.includes('ok=1'), true);
});

test('sanitizeUpstreamError isolates 401/403 bodies and strips HTML pages', () => {
  const authErr = sanitizeUpstreamError(
    401,
    'Invalid token sk-ant-api03-1234567890abcdef returned by upstream'
  );
  assert.equal(authErr.includes('sk-ant'), false);
  assert.equal(authErr.includes('HTTP 401'), true);

  const htmlErr = sanitizeUpstreamError(
    502,
    '<!DOCTYPE html><html><body><script>alert(1)</script>Bad Gateway</body></html>'
  );
  assert.equal(htmlErr.includes('<script>'), false);
  assert.equal(htmlErr.includes('HTML error page'), true);
});

test('sanitizeHeaderValue and containsControlChars block CRLF header injection', () => {
  assert.equal(containsControlChars('gpt-4o\r\nX-Injected: evil'), true);
  assert.equal(containsControlChars('gpt-4o'), false);

  const clean = sanitizeHeaderValue('gpt-4o\r\nSet-Cookie: evil=1\n');
  assert.equal(clean.includes('\r'), false);
  assert.equal(clean.includes('\n'), false);
  assert.equal(clean, 'gpt-4o Set-Cookie: evil=1');
});

test('isValidProviderId enforces strict safe identifier bounds', () => {
  assert.equal(isValidProviderId('550e8400-e29b-41d4-a716-446655440000'), true);
  assert.equal(isValidProviderId('../../etc/passwd'), false);
  assert.equal(isValidProviderId('short'), false);
  assert.equal(isValidProviderId('id with spaces'), false);
});

test('checkProviderRateLimit enforces second, minute, and day windows and treats 0 or null as unlimited locally', () => {
  assert.equal(getRateLimitWindowMs('second'), 1_000);
  assert.equal(getRateLimitWindowMs('minute'), 60_000);
  assert.equal(getRateLimitWindowMs('day'), 86_400_000);

  const t0 = 2_000_000;

  // 0 = assumes no rate limits (enforced: false)
  for (let i = 0; i < 15; i++) {
    const unlimited = checkProviderRateLimit(`prov-zero-${t0}`, 0, 'second', t0 + i);
    assert.equal(unlimited.allowed, true);
    assert.equal(unlimited.enforced, false);
    assert.deepEqual(buildRateLimitHeaders(unlimited), {});
  }

  // null = disabled custom limit (uses native rate limit via exponential backoff)
  const native = checkProviderRateLimit(`prov-null-${t0}`, null, null, t0);
  assert.equal(native.allowed, true);
  assert.equal(native.enforced, false);

  // Per-second limit of 2
  const pidSec = `prov-sec-${Date.now()}`;
  assert.equal(checkProviderRateLimit(pidSec, 2, 'second', t0).allowed, true);
  assert.equal(checkProviderRateLimit(pidSec, 2, 'second', t0 + 200).allowed, true);
  const secBlocked = checkProviderRateLimit(pidSec, 2, 'second', t0 + 400);
  assert.equal(secBlocked.allowed, false);
  assert.equal(secBlocked.enforced, true);
  assert.equal(secBlocked.retryAfterSeconds, 1);
  assert.equal(buildRateLimitHeaders(secBlocked)['X-RateLimit-Limit'], '2');
  assert.equal(checkProviderRateLimit(pidSec, 2, 'second', t0 + 1001).allowed, true);

  // Per-minute limit of 2
  const pidMin = `prov-min-${Date.now()}`;
  assert.equal(checkProviderRateLimit(pidMin, 2, 'minute', t0).allowed, true);
  assert.equal(checkProviderRateLimit(pidMin, 2, 'minute', t0 + 5_000).allowed, true);
  const minBlocked = checkProviderRateLimit(pidMin, 2, 'minute', t0 + 10_000);
  assert.equal(minBlocked.allowed, false);
  assert.equal(minBlocked.retryAfterSeconds, 50);
  assert.equal(checkProviderRateLimit(pidMin, 2, 'minute', t0 + 60_001).allowed, true);

  // Per-day limit of 2
  const pidDay = `prov-day-${Date.now()}`;
  assert.equal(checkProviderRateLimit(pidDay, 2, 'day', t0).allowed, true);
  assert.equal(checkProviderRateLimit(pidDay, 2, 'day', t0 + 1_000).allowed, true);
  const dayBlocked = checkProviderRateLimit(pidDay, 2, 'day', t0 + 2_000);
  assert.equal(dayBlocked.allowed, false);
  assert.equal(checkProviderRateLimit(pidDay, 2, 'day', t0 + 86_400_001).allowed, true);
});

test('checkRateLimit handles high-volume quotas in O(1) memory without dropping enforcement', () => {
  const ns = `test-large-${Date.now()}`;
  const t0 = 86_400_000 * 10;
  for (let i = 0; i < 2500; i++) {
    const ok = checkRateLimit(ns, 'big-provider', 2500, 86_400_000, t0 + i);
    assert.equal(ok.allowed, true);
  }
  const blocked = checkRateLimit(ns, 'big-provider', 2500, 86_400_000, t0 + 3000);
  assert.equal(blocked.allowed, false);
});

test('readJsonBodyLimited rejects oversized payloads cleanly', async () => {
  const req = new Request('https://example.com/api/test', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ data: 'x'.repeat(2048) }),
  });

  const res = await readJsonBodyLimited(req, 512);
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.status, 413);
  }
});
