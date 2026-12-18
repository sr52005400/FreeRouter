import assert from 'node:assert/strict';
import test from 'node:test';

process.env.FREEROUTER_USE_MEMORY_DB = '1';

import { recordProviderFailure, recordProviderSuccess, resetMemoryStoreForTests } from './db';
import type { VerifiedUser } from './firebase-admin';
import {
  createVaultProvider,
  deleteVaultProvider,
  getVaultStateForUser,
  probeVaultProvider,
  updateVaultProvider,
} from './vault-service';

const ALICE: VerifiedUser = {
  uid: 'uid-alice',
  email: 'alice@example.com',
  emailVerified: true,
  name: 'Alice',
};

const BOB: VerifiedUser = {
  uid: 'uid-bob',
  email: 'bob@example.com',
  emailVerified: true,
  name: 'Bob',
};

const UNVERIFIED: VerifiedUser = {
  uid: 'uid-unverified',
  email: 'unverified@example.com',
  emailVerified: false,
  name: 'Unverified',
};

test.beforeEach(() => {
  resetMemoryStoreForTests();
});

test('vault service requires verified Google account and Terms of Service acceptance', async () => {
  const noUser = await createVaultProvider(null, '198.51.100.1', {
    label: 'Test Node',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: 'sk-valid-key-123456',
    models: ['gpt-4o'],
    autoDiscover: false,
    tosAccepted: true,
  });
  assert.equal(noUser.ok, false);
  if (!noUser.ok) assert.equal(noUser.status, 401);

  const unverified = await createVaultProvider(UNVERIFIED, '198.51.100.1', {
    label: 'Test Node',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: 'sk-valid-key-123456',
    models: ['gpt-4o'],
    autoDiscover: false,
    tosAccepted: true,
  });
  assert.equal(unverified.ok, false);
  if (!unverified.ok) assert.equal(unverified.status, 403);

  const noTos = await createVaultProvider(ALICE, '198.51.100.1', {
    label: 'Test Node',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: 'sk-valid-key-123456',
    models: ['gpt-4o'],
    autoDiscover: false,
    tosAccepted: false,
  });
  assert.equal(noTos.ok, false);
  if (!noTos.ok) assert.equal(noTos.status, 400);
});

test('vault service rejects unsafe internal base URLs and control characters', async () => {
  const privateUrl = await createVaultProvider(ALICE, '198.51.100.2', {
    label: 'Localhost Probe',
    baseUrl: 'https://127.0.0.1/v1',
    apiKey: 'sk-valid-key-123456',
    models: ['gpt-4o'],
    autoDiscover: false,
    tosAccepted: true,
  });
  assert.equal(privateUrl.ok, false);
  if (!privateUrl.ok) assert.equal(privateUrl.status, 400);

  const controlLabel = await createVaultProvider(ALICE, '198.51.100.2', {
    label: 'Bad\r\nLabel',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: 'sk-valid-key-123456',
    models: ['gpt-4o'],
    autoDiscover: false,
    tosAccepted: true,
  });
  assert.equal(controlLabel.ok, false);
  if (!controlLabel.ok) assert.equal(controlLabel.status, 400);
});

test('vault service enforces strict owner isolation across read, update, probe, and delete', async () => {
  const created = await createVaultProvider(ALICE, '198.51.100.3', {
    label: 'Alice OpenAI Pool',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: 'sk-alice-secret-key-999999',
    models: ['gpt-4o', 'gpt-4o-mini'],
    autoDiscover: false,
    tosAccepted: true,
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  const providerId = created.provider.id;

  // Anonymous snapshot never returns contributed routes
  const anonSnapshot = await getVaultStateForUser(null);
  assert.equal(anonSnapshot.providers.length, 0);
  assert.equal(anonSnapshot.stats.totalProviders, 1);

  // Another contributor cannot see, modify, probe, or delete Alice's route
  const bobSnapshot = await getVaultStateForUser(BOB);
  assert.equal(bobSnapshot.providers.length, 0);

  const bobUpdate = await updateVaultProvider(BOB, '198.51.100.4', providerId, {
    status: 'disabled',
  });
  assert.equal(bobUpdate.ok, false);
  if (!bobUpdate.ok) assert.equal(bobUpdate.status, 403);

  const bobProbe = await probeVaultProvider(BOB, '198.51.100.4', providerId);
  assert.equal(bobProbe.ok, false);
  if (!bobProbe.ok) assert.equal(bobProbe.status, 403);

  const bobDelete = await deleteVaultProvider(BOB, '198.51.100.4', providerId);
  assert.equal(bobDelete.ok, false);
  if (!bobDelete.ok) assert.equal(bobDelete.status, 403);

  // Invalid ID rejected safely
  const badId = await updateVaultProvider(ALICE, '198.51.100.3', '../bad', { status: 'disabled' });
  assert.equal(badId.ok, false);
  if (!badId.ok) assert.equal(badId.status, 400);

  // Owner can pause and delete their own route
  const alicePause = await updateVaultProvider(ALICE, '198.51.100.3', providerId, {
    status: 'disabled',
  });
  assert.equal(alicePause.ok, true);
  if (alicePause.ok) assert.equal(alicePause.provider.status, 'disabled');

  const aliceDelete = await deleteVaultProvider(ALICE, '198.51.100.3', providerId);
  assert.equal(aliceDelete.ok, true);
  assert.equal((await getVaultStateForUser(ALICE)).providers.length, 0);
});

test('repeated upstream failures never automatically delete contributed providers', async () => {
  const created = await createVaultProvider(ALICE, '198.51.100.5', {
    label: 'Persistent OpenAI Node',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: 'sk-alice-persistent-key-111111',
    models: ['gpt-4o'],
    autoDiscover: false,
    tosAccepted: true,
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;

  const providerId = created.provider.id;
  for (const statusCode of [500, 502, 429, 401, 403, 503]) {
    await recordProviderFailure(providerId, statusCode, `Simulated HTTP ${statusCode}`);
  }

  const snapshot = await getVaultStateForUser(ALICE);
  const found = snapshot.providers.find((p) => p.id === providerId);
  assert.ok(found, 'provider must never be automatically deleted after failures');
  assert.equal(found.status, 'cooldown');
  assert.equal(found.failedRequests, 6);
});

test('vault service validates optional per-provider rate limits (second/minute/day, 0, and native backoff)', async () => {
  const invalidNeg = await createVaultProvider(ALICE, '198.51.100.6', {
    label: 'Invalid Limit Node',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: 'sk-alice-valid-key-222222',
    models: ['gpt-4o'],
    autoDiscover: false,
    tosAccepted: true,
    rateLimitCount: -5,
    rateLimitUnit: 'minute',
  });
  assert.equal(invalidNeg.ok, false);
  if (!invalidNeg.ok) assert.equal(invalidNeg.status, 400);

  const created = await createVaultProvider(ALICE, '198.51.100.6', {
    label: 'Custom Rate Node',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: 'sk-alice-valid-key-333333',
    models: ['gpt-4o'],
    autoDiscover: false,
    tosAccepted: true,
    rateLimitCount: 120,
    rateLimitUnit: 'minute',
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.equal(created.provider.rateLimitCount, 120);
  assert.equal(created.provider.rateLimitUnit, 'minute');

  // Update to 0 (unlimited / assumes no rate limits)
  const updatedZero = await updateVaultProvider(ALICE, '198.51.100.6', created.provider.id, {
    rateLimitCount: 0,
    rateLimitUnit: 'day',
  });
  assert.equal(updatedZero.ok, true);
  if (updatedZero.ok) {
    assert.equal(updatedZero.provider.rateLimitCount, 0);
  }

  // Disable custom rate limit -> native exponential backoff
  const updatedNative = await updateVaultProvider(ALICE, '198.51.100.6', created.provider.id, {
    rateLimitCount: null,
    rateLimitUnit: null,
  });
  assert.equal(updatedNative.ok, true);
  if (updatedNative.ok) {
    assert.equal(updatedNative.provider.rateLimitCount, null);
    assert.equal(updatedNative.provider.rateLimitUnit, null);
  }

  // Consecutive 429s trigger exponential backoff and reset on success
  await recordProviderFailure(created.provider.id, 429, 'Rate limit 1');
  await recordProviderFailure(created.provider.id, 429, 'Rate limit 2');
  const duringBackoff = (await getVaultStateForUser(ALICE)).providers[0];
  assert.equal(duringBackoff.consecutiveFailures, 2);
  assert.equal(duringBackoff.status, 'cooldown');
  assert.ok(duringBackoff.cooldownUntil && duringBackoff.cooldownUntil > Date.now());

  await recordProviderSuccess(created.provider.id, 140);
  const afterRecovery = (await getVaultStateForUser(ALICE)).providers[0];
  assert.equal(afterRecovery.consecutiveFailures, 0);
  assert.equal(afterRecovery.status, 'healthy');
  assert.equal(afterRecovery.cooldownUntil, null);
});
