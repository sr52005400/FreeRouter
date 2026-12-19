import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NATIVE_429_BASE_BACKOFF_MS,
  NATIVE_429_MAX_BACKOFF_MS,
  computeNextFailureState,
  parseRetryAfterSeconds,
  selectProviderCandidates,
  type ProviderCandidateInput,
} from './router-selector';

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

test('computeNextFailureState applies 401 cooldown and exponential backoff on 429', () => {
  const authFail = computeNextFailureState(0, 401, baseNow);
  assert.equal(authFail.status, 'cooldown');
  assert.equal(authFail.cooldownUntil, baseNow + 5 * 60 * 1000);

  // Consecutive 429s double from 15s -> 30s -> 60s -> 120s up to 30m cap
  const rl0 = computeNextFailureState(0, 429, baseNow);
  assert.equal(rl0.status, 'cooldown');
  assert.equal(rl0.cooldownUntil, baseNow + NATIVE_429_BASE_BACKOFF_MS);

  const rl1 = computeNextFailureState(1, 429, baseNow);
  assert.equal(rl1.cooldownUntil, baseNow + NATIVE_429_BASE_BACKOFF_MS * 2);

  const rl2 = computeNextFailureState(2, 429, baseNow);
  assert.equal(rl2.cooldownUntil, baseNow + NATIVE_429_BASE_BACKOFF_MS * 4);

  const rlCapped = computeNextFailureState(12, 429, baseNow);
  assert.equal(rlCapped.cooldownUntil, baseNow + NATIVE_429_MAX_BACKOFF_MS);

  // Honors larger upstream Retry-After header
  const rlRetryAfter = computeNextFailureState(0, 429, baseNow, { retryAfterSeconds: 90 });
  assert.equal(rlRetryAfter.cooldownUntil, baseNow + 90 * 1000);

  // Rate limit = 0 assumes no rate limits when upstream sends no Retry-After
  const rlZero = computeNextFailureState(0, 429, baseNow, { rateLimitCount: 0 });
  assert.equal(rlZero.status, 'degraded');
  assert.equal(rlZero.cooldownUntil, null);

  const transientFirst = computeNextFailureState(0, 502, baseNow);
  assert.equal(transientFirst.status, 'degraded');
  assert.equal(transientFirst.cooldownUntil, null);
});

test('parseRetryAfterSeconds parses integer seconds and HTTP-dates safely', () => {
  assert.equal(parseRetryAfterSeconds('45', baseNow), 45);
  assert.equal(parseRetryAfterSeconds('0', baseNow), null);
  assert.equal(parseRetryAfterSeconds('invalid', baseNow), null);
  const futureDate = new Date(baseNow + 25_000).toUTCString();
  assert.equal(parseRetryAfterSeconds(futureDate, baseNow), 25);
});

test('selectProviderCandidates routes a meta-model ID across any provider hosting a merged member', () => {
  const providers: ProviderCandidateInput[] = [
    {
      id: 'p-bare-degraded',
      label: 'Bare Degraded',
      baseUrl: 'https://api.groq.com/openai/v1',
      models: ['llama-3.3-70b-versatile'],
      status: 'degraded',
      healthScore: 65,
      avgLatencyMs: 320,
      lastUsedAt: baseNow - 10_000,
      cooldownUntil: null,
      consecutiveFailures: 1,
    },
    {
      id: 'p-prefixed-healthy',
      label: 'Prefixed Healthy Fast',
      baseUrl: 'https://openrouter.ai/api/v1',
      models: ['meta-llama/llama-3.3-70b-instruct:free'],
      status: 'healthy',
      healthScore: 100,
      avgLatencyMs: 95,
      lastUsedAt: baseNow - 60_000,
      cooldownUntil: null,
      consecutiveFailures: 0,
    },
  ];

  // Requesting the smallest meta-model ID routes to the healthy provider using its native upstream ID
  const ranked = selectProviderCandidates(providers, 'llama-3.3-70b-versatile', baseNow, {
    preferredModality: 'chat',
  });
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].provider.id, 'p-prefixed-healthy');
  assert.equal(ranked[0].match.upstreamModelId, 'meta-llama/llama-3.3-70b-instruct:free');
  assert.equal(ranked[0].match.score, 100);
  assert.equal(ranked[1].provider.id, 'p-bare-degraded');
  assert.equal(ranked[1].match.upstreamModelId, 'llama-3.3-70b-versatile');
});

test('selectProviderCandidates serializes model IDs before exact and meta-model routing', () => {
  const ranked = selectProviderCandidates(sampleProviders, '  GPT 4o  ', baseNow, {
    preferredModality: 'chat',
  });
  assert.equal(ranked.length, 3);
  assert.equal(ranked[0].provider.id, 'p-healthy-fast');
  assert.equal(ranked[0].match.upstreamModelId, 'openai/gpt-4o');
  assert.equal(ranked[0].match.score, 100);
  assert.equal(ranked[1].provider.id, 'p-degraded');
  assert.equal(ranked[1].match.upstreamModelId, 'gpt-4o');
  assert.equal(ranked[1].match.score, 100);

  const customProviders: ProviderCandidateInput[] = [
    {
      id: 'p-custom',
      label: 'Custom Key',
      baseUrl: 'https://api.example.com/v1',
      models: ['my-custom-model'],
      status: 'healthy',
      healthScore: 100,
      avgLatencyMs: 100,
      lastUsedAt: baseNow - 60_000,
      cooldownUntil: null,
      consecutiveFailures: 0,
    },
  ];
  const customRanked = selectProviderCandidates(customProviders, '  My   Custom Model  ', baseNow, {
    preferredModality: 'chat',
  });
  assert.equal(customRanked.length, 1);
  assert.equal(customRanked[0].match.upstreamModelId, 'my-custom-model');
  assert.equal(customRanked[0].match.score, 100);
});
