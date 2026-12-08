import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PROXY_RATE_LIMIT_MAX_REQUESTS,
  PROXY_RATE_LIMIT_WINDOW_MS,
  buildRateLimitHeaders,
  checkRateLimit,
  containsControlChars,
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

test('checkRateLimit enforces 6 requests per second in a true sliding window', () => {
  assert.equal(PROXY_RATE_LIMIT_MAX_REQUESTS, 6);
  assert.equal(PROXY_RATE_LIMIT_WINDOW_MS, 1000);

  const ns = `test-ns-6rps-${Date.now()}`;
  const t0 = 2_000_000;

  for (let i = 0; i < 6; i++) {
    const res = checkRateLimit(
      ns,
      'client-rps',
      PROXY_RATE_LIMIT_MAX_REQUESTS,
      PROXY_RATE_LIMIT_WINDOW_MS,
      t0 + i * 100
    );
    assert.equal(res.allowed, true);
    assert.equal(res.remaining, 5 - i);
  }

  // 7th request inside 1,000 ms must be rejected
  const blocked = checkRateLimit(
    ns,
    'client-rps',
    PROXY_RATE_LIMIT_MAX_REQUESTS,
    PROXY_RATE_LIMIT_WINDOW_MS,
    t0 + 650
  );
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.equal(blocked.retryAfterSeconds, 1);

  const blockedHeaders = buildRateLimitHeaders(blocked);
  assert.equal(blockedHeaders['X-RateLimit-Limit'], '6');
  assert.equal(blockedHeaders['X-RateLimit-Remaining'], '0');
  assert.equal(blockedHeaders['Retry-After'], '1');

  // Once the earliest timestamp (t0) ages past 1,000 ms, 1 slot opens again
  const recovered = checkRateLimit(
    ns,
    'client-rps',
    PROXY_RATE_LIMIT_MAX_REQUESTS,
    PROXY_RATE_LIMIT_WINDOW_MS,
    t0 + 1001
  );
  assert.equal(recovered.allowed, true);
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
