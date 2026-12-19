import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSuccessRoutingHeaders,
  formatProtocolError,
  isRetryableHealthStatus,
} from './proxy-shared';

test('isRetryableHealthStatus classifies retryable auth, redirect, rate-limit, and 5xx codes', () => {
  for (const status of [301, 302, 401, 403, 429, 500, 502, 503]) {
    assert.equal(isRetryableHealthStatus(status), true, `Expected ${status} to be retryable`);
  }
  for (const status of [200, 201, 400, 404, 422]) {
    assert.equal(isRetryableHealthStatus(status), false, `Expected ${status} not to be retryable`);
  }
});

test('formatProtocolError formats OpenAI vs Anthropic error envelopes with CORS headers', async () => {
  const openaiRes = formatProtocolError(
    'chat',
    429,
    'Quota hit',
    'rate_limit_exceeded',
    undefined,
    { 'Retry-After': '10' }
  );
  assert.equal(openaiRes.status, 429);
  assert.equal(openaiRes.headers.get('Retry-After'), '10');
  assert.equal(openaiRes.headers.get('Access-Control-Allow-Origin'), '*');
  const openaiJson = (await openaiRes.json()) as {
    error: { message: string; type: string; code: string };
  };
  assert.equal(openaiJson.error.message, 'Quota hit');
  assert.equal(openaiJson.error.code, 'rate_limit_exceeded');
  assert.equal(openaiJson.error.type, 'invalid_request_error');

  const anthropicRes = formatProtocolError('anthropic', 429, 'Quota hit', 'rate_limit_exceeded');
  assert.equal(anthropicRes.status, 429);
  const anthropicJson = (await anthropicRes.json()) as {
    type: string;
    error: { type: string; message: string };
  };
  assert.equal(anthropicJson.type, 'error');
  assert.equal(anthropicJson.error.type, 'rate_limit_error');
  assert.equal(anthropicJson.error.message, 'Quota hit');
});

test('buildSuccessRoutingHeaders anonymizes provider route and sanitizes resolved model header', () => {
  const headers = buildSuccessRoutingHeaders({
    protocol: 'responses',
    effectiveModel: 'gpt-4o-mini\r\nX-Injected: bad',
    effectiveScore: 98,
    latencyMs: 142,
    rateHeaders: { 'X-RateLimit-Limit': '60', 'X-RateLimit-Remaining': '59' },
    contentType: 'text/event-stream; charset=utf-8',
  });

  assert.equal(headers['X-FreeRouter-Provider'], 'Healthy Pool Route');
  assert.equal(headers['X-FreeRouter-Protocol'], 'responses');
  assert.equal(headers['X-FreeRouter-Similarity'], '98');
  assert.equal(headers['X-FreeRouter-Latency-Ms'], '142');
  assert.equal(headers['X-RateLimit-Remaining'], '59');
  assert.equal(headers['Content-Type'], 'text/event-stream; charset=utf-8');
  assert.ok(!headers['X-FreeRouter-Resolved-Model'].includes('\n'));
  assert.ok(!headers['X-FreeRouter-Resolved-Model'].includes('\r'));
});
