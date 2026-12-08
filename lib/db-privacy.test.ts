import assert from 'node:assert/strict';
import test from 'node:test';

process.env.FREEROUTER_USE_MEMORY_DB = '1';

import {
  createProvider,
  getPoolStats,
  getProviderForOwner,
  listProvidersForOwner,
  listRecentLogs,
  recordRequestLog,
  resetMemoryStoreForTests,
} from './db';

test.beforeEach(() => {
  resetMemoryStoreForTests();
});

test('listProvidersForOwner isolates keys per owner and omits partial keys and emails', async () => {
  const createdA = await createProvider({
    ownerUid: 'user-alpha',
    ownerEmail: 'alpha@example.com',
    label: 'Alpha Provider',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: 'sk-secret-alpha-123456',
    models: ['gpt-4o'],
  });

  await createProvider({
    ownerUid: 'user-beta',
    ownerEmail: 'beta@example.com',
    label: 'Beta Secret Provider',
    baseUrl: 'https://api.groq.com/openai/v1',
    apiKey: 'gsk_secret_beta_987654',
    models: ['llama-3.3-70b-versatile'],
  });

  const alphaList = await listProvidersForOwner('user-alpha');
  assert.equal(alphaList.length, 1);
  assert.equal(alphaList[0].id, createdA.id);
  assert.equal(alphaList[0].label, 'Alpha Provider');

  // Verify no partial key or owner PII properties exist anywhere in serialized payload
  const serialized = JSON.stringify(alphaList);
  assert.equal(serialized.includes('maskedKey'), false);
  assert.equal(serialized.includes('ownerDisplay'), false);
  assert.equal(serialized.includes('ownerEmail'), false);
  assert.equal(serialized.includes('alpha@example.com'), false);
  assert.equal(serialized.includes('sk-sec'), false);
  assert.equal(serialized.includes('123456'), false);
  assert.equal(serialized.includes('Beta Secret Provider'), false);

  // Unauthenticated or other-owner lookup returns empty / null
  assert.deepEqual(await listProvidersForOwner(''), []);
  assert.equal(await getProviderForOwner(createdA.id, 'user-beta'), null);
});

test('listRecentLogs and getPoolStats omit provider labels, partial keys, and owner emails', async () => {
  await createProvider({
    ownerUid: 'user-alpha',
    ownerEmail: 'alpha@example.com',
    label: 'Alpha Provider',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: 'sk-secret-alpha-123456',
    models: ['gpt-4o'],
  });

  await createProvider({
    ownerUid: 'user-beta',
    ownerEmail: 'beta@example.com',
    label: 'Beta Secret Provider',
    baseUrl: 'https://api.groq.com/openai/v1',
    apiKey: 'gsk_secret_beta_987654',
    models: ['llama-3.3-70b-versatile'],
  });

  await recordRequestLog({
    requestedModel: 'gpt-4o',
    resolvedModel: 'gpt-4o',
    providerId: 'some-id',
    providerLabel: 'Secret Owner Label',
    statusCode: 200,
    latencyMs: 120,
    streaming: true,
  });

  const logs = await listRecentLogs(10);
  assert.equal(logs.length, 1);
  const logJson = JSON.stringify(logs);
  assert.equal(logJson.includes('providerLabel'), false);
  assert.equal(logJson.includes('providerId'), false);
  assert.equal(logJson.includes('Secret Owner Label'), false);

  const stats = await getPoolStats();
  assert.equal(stats.totalProviders, 2);
  assert.equal(stats.healthyProviders, 2);
  assert.equal(stats.totalModels, 2);
});

test('createProvider records tosAcceptedVersion and omits legacy maskedKey/email fields from stored provider record', async () => {
  const created = await createProvider({
    ownerUid: 'user-tos',
    ownerEmail: 'tos@example.com',
    label: 'ToS Verified Node',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: 'sk-secret-tos-777777',
    models: ['gpt-4.1'],
    tosVersion: '2026-12-03',
  });

  assert.equal(created.tosAcceptedVersion, '2026-12-03');
  const stored = globalThis.__freeRouterMemoryStore?.providers.get(created.id);
  assert.ok(stored);
  assert.equal('maskedKey' in stored, false);
  assert.equal('ownerEmail' in stored, false);
  assert.equal(stored.tosAcceptedVersion, '2026-12-03');
});
