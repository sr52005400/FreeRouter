import test from 'node:test';
import assert from 'node:assert/strict';
import { decryptApiKey, encryptApiKey, maskApiKey } from './crypto';

test('AES-256-GCM encrypts and decrypts API keys round-trip', () => {
  const secret = 'test-master-secret-32-bytes-minimum-length';
  const apiKey = 'sk-or-v1-9876543210abcdef9876543210abcdef';

  const enc1 = encryptApiKey(apiKey, secret);
  const enc2 = encryptApiKey(apiKey, secret);

  assert.notEqual(enc1.iv, enc2.iv, 'each encryption must generate a unique random IV');
  assert.notEqual(enc1.encryptedKey, apiKey);
  assert.equal(decryptApiKey(enc1, secret), apiKey);
  assert.equal(decryptApiKey(enc2, secret), apiKey);
});

test('AES-256-GCM rejects tampered ciphertext or auth tag', () => {
  const secret = 'test-master-secret-32-bytes-minimum-length';
  const enc = encryptApiKey('sk-live-secret-token-1234', secret);

  const tampered = {
    ...enc,
    authTag: '00'.repeat(16),
  };

  assert.throws(() => decryptApiKey(tampered, secret));
});

test('maskApiKey preserves safe prefix and last 4 characters', () => {
  assert.equal(maskApiKey('sk-or-v1-1234567890abcdef'), 'sk-or-••••cdef');
  assert.equal(maskApiKey('gsk_abcdefgh1234'), 'gsk_••••1234');
});
