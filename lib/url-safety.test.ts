import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertSafeOutboundUrl,
  buildUpstreamEndpoint,
  isBlockedIpAddress,
  validateAndNormalizeBaseUrl,
} from './url-safety';

test('validateAndNormalizeBaseUrl accepts valid HTTPS endpoints and strips trailing paths', () => {
  const r1 = validateAndNormalizeBaseUrl('https://api.openai.com/v1/');
  assert.equal(r1.ok, true);
  if (r1.ok) {
    assert.equal(r1.baseUrl, 'https://api.openai.com/v1');
  }

  const r2 = validateAndNormalizeBaseUrl('https://api.groq.com/openai/v1/chat/completions');
  assert.equal(r2.ok, true);
  if (r2.ok) {
    assert.equal(r2.baseUrl, 'https://api.groq.com/openai/v1');
  }

  const r3 = validateAndNormalizeBaseUrl('https://api.anthropic.com/v1/messages');
  assert.equal(r3.ok, true);
  if (r3.ok) {
    assert.equal(r3.baseUrl, 'https://api.anthropic.com');
  }

  const r4 = validateAndNormalizeBaseUrl('https://api.openai.com/v1/images/generations');
  assert.equal(r4.ok, true);
  if (r4.ok) {
    assert.equal(r4.baseUrl, 'https://api.openai.com/v1');
  }

  const r5 = validateAndNormalizeBaseUrl('https://api.openai.com/v1/images/edits');
  assert.equal(r5.ok, true);
  if (r5.ok) {
    assert.equal(r5.baseUrl, 'https://api.openai.com/v1');
  }
});

test('validateAndNormalizeBaseUrl blocks private, loopback, IPv6-mapped, metadata, control chars, and HTTP URLs', async () => {
  assert.equal(validateAndNormalizeBaseUrl('http://api.openai.com/v1').ok, false);
  assert.equal(validateAndNormalizeBaseUrl('https://localhost:8080/v1').ok, false);
  assert.equal(validateAndNormalizeBaseUrl('https://127.0.0.1/v1').ok, false);
  assert.equal(validateAndNormalizeBaseUrl('https://169.254.169.254/latest').ok, false);
  assert.equal(validateAndNormalizeBaseUrl('https://10.0.0.5/v1').ok, false);
  assert.equal(validateAndNormalizeBaseUrl('https://100.64.0.1/v1').ok, false);
  assert.equal(validateAndNormalizeBaseUrl('https://192.168.1.10/v1').ok, false);
  assert.equal(validateAndNormalizeBaseUrl('https://[::ffff:127.0.0.1]/v1').ok, false);
  assert.equal(validateAndNormalizeBaseUrl('https://[::ffff:169.254.169.254]/latest').ok, false);
  assert.equal(validateAndNormalizeBaseUrl('https://[fe80::1]/v1').ok, false);
  assert.equal(validateAndNormalizeBaseUrl('https://[fc00::1]/v1').ok, false);
  assert.equal(validateAndNormalizeBaseUrl('https://api.openai.com/v1\r\n').ok, false);
  assert.equal(validateAndNormalizeBaseUrl('https://user:pass@api.openai.com/v1').ok, false);

  assert.equal(isBlockedIpAddress('::ffff:7f00:1'), true);
  assert.equal(isBlockedIpAddress('2002:7f00:0001::1'), true);
  assert.equal(isBlockedIpAddress('8.8.8.8'), false);

  const dnsBlocked = await assertSafeOutboundUrl('https://[::1]/v1');
  assert.equal(dnsBlocked.ok, false);
});

test('buildUpstreamEndpoint handles root origins and subpath bases cleanly', () => {
  assert.equal(buildUpstreamEndpoint('https://api.openai.com', '/chat/completions'), 'https://api.openai.com/v1/chat/completions');
  assert.equal(buildUpstreamEndpoint('https://api.openai.com/v1', '/chat/completions'), 'https://api.openai.com/v1/chat/completions');
  assert.equal(
    buildUpstreamEndpoint('https://generativelanguage.googleapis.com/v1beta/openai', '/chat/completions'),
    'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'
  );
});
