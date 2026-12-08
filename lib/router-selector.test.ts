import test from 'node:test';
import assert from 'node:assert/strict';
import { computeNextFailureState, selectProviderCandidates, type ProviderCandidateInput } from './router-selector';

const baseNow = 1_700_000_000_000;

const sampleProviders: ProviderCandidateInput[] = [
  {
    id: 'p-disabled',
    label: 'Disabled Key',
    baseUrl: 'https://api.openai.com/v1',
    models: ['gpt-4o'],
    status: 'disabled',
    healthScore: 100,
    avgLatencyMs: 100,
    lastUsedAt: null,
    cooldownUntil: null,
    consecutiveFailures: 0,
  },
  {
    id: 'p-cooldown',
    label: 'Rate Limited Key',
    baseUrl: 'https://api.openai.com/v1',
    models: ['gpt-4o'],
    status: 'cooldown',
    healthScore: 60,
    avgLatencyMs: 200,
    lastUsedAt: baseNow - 10_000,
    cooldownUntil: baseNow + 30_000,
    consecutiveFailures: 2,
  },
  {
    id: 'p-degraded',
    label: 'Degraded Key',
    baseUrl: 'https://api.openai.com/v1',
    models: ['gpt-4o'],
    status: 'degraded',
    healthScore: 70,
    avgLatencyMs: 300,
    lastUsedAt: baseNow - 60_000,
    cooldownUntil: null,
    consecutiveFailures: 1,
  },
  {
    id: 'p-healthy-fast',
    label: 'Healthy Fast Key',
    baseUrl: 'https://openrouter.ai/api/v1',
    models: ['openai/gpt-4o'],
    status: 'healthy',
    healthScore: 100,
    avgLatencyMs: 140,
    lastUsedAt: baseNow - 120_000,
    cooldownUntil: null,
    consecutiveFailures: 0,
  },
  {
    id: 'p-gemini-only',
    label: 'Gemini Key',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    models: ['gemini-2.5-pro', 'gemini-2.5-flash', 'text-embedding-004'],
    status: 'healthy',
    healthScore: 100,
    avgLatencyMs: 90,
    lastUsedAt: baseNow - 120_000,
    cooldownUntil: null,
    consecutiveFailures: 0,
  },
];

test('selectProviderCandidates ranks by unified similarity + health and excludes disabled/cooldown', () => {
  const ranked = selectProviderCandidates(sampleProviders, 'gpt-4o', baseNow, {
    preferredModality: 'chat',
  });
  assert.equal(ranked.length, 3);
  assert.equal(ranked[0].provider.id, 'p-healthy-fast');
  assert.equal(ranked[0].match.upstreamModelId, 'openai/gpt-4o');
  assert.equal(ranked[1].provider.id, 'p-degraded');
  assert.equal(ranked[1].match.upstreamModelId, 'gpt-4o');
  assert.equal(ranked[2].provider.id, 'p-gemini-only');
  assert.equal(ranked[2].match.upstreamModelId, 'gemini-2.5-pro');
});

test('selectProviderCandidates routes arbitrary unseen model IDs to the closest compatible provider', () => {
  const ranked = selectProviderCandidates(sampleProviders, 'totally-custom-mini-assistant', baseNow, {
    preferredModality: 'chat',
  });
  assert.equal(ranked.length, 3);
  assert.equal(ranked[0].provider.id, 'p-gemini-only');
  assert.equal(ranked[0].match.upstreamModelId, 'gemini-2.5-flash');

  // Embeddings requests only route to providers hosting embedding models
  const embedRanked = selectProviderCandidates(sampleProviders, 'my-custom-embedder', baseNow, {
    preferredModality: 'embeddings',
  });
  assert.equal(embedRanked.length, 1);
  assert.equal(embedRanked[0].provider.id, 'p-gemini-only');
  assert.equal(embedRanked[0].match.upstreamModelId, 'text-embedding-004');
});

test('computeNextFailureState puts 401 and 429 into appropriate cooldown windows', () => {
  const authFail = computeNextFailureState(0, 401, baseNow);
  assert.equal(authFail.status, 'cooldown');
  assert.equal(authFail.cooldownUntil, baseNow + 5 * 60 * 1000);

  const rateLimit = computeNextFailureState(0, 429, baseNow);
  assert.equal(rateLimit.status, 'cooldown');
  assert.equal(rateLimit.cooldownUntil, baseNow + 60 * 1000);

  const transientFirst = computeNextFailureState(0, 502, baseNow);
  assert.equal(transientFirst.status, 'degraded');
  assert.equal(transientFirst.cooldownUntil, null);
});
