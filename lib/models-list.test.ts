import assert from 'node:assert/strict';
import test from 'node:test';
import { buildLiveModelsList } from './models-list';
import type { ProviderCandidateInput } from './router-selector';

test('buildLiveModelsList returns empty list when no active providers exist (no inexistent catalog models)', () => {
  assert.deepEqual(buildLiveModelsList([]), []);
});

test('buildLiveModelsList returns only live models from active non-cooldown providers', () => {
  const now = 1_750_000_000_000;
  const providers: ProviderCandidateInput[] = [
    {
      id: 'p1',
      label: 'Groq Primary',
      baseUrl: 'https://api.groq.com/openai/v1',
      models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'llama-3.3-70b-versatile'],
      status: 'healthy',
      healthScore: 100,
      avgLatencyMs: 120,
      lastUsedAt: null,
      cooldownUntil: null,
      consecutiveFailures: 0,
    },
    {
      id: 'p2',
      label: 'Groq Backup',
      baseUrl: 'https://api.groq.com/openai/v1',
      models: ['llama-3.3-70b-versatile'],
      status: 'degraded',
      healthScore: 70,
      avgLatencyMs: 250,
      lastUsedAt: null,
      cooldownUntil: null,
      consecutiveFailures: 1,
    },
    {
      id: 'p3',
      label: 'Disabled Node',
      baseUrl: 'https://api.openai.com/v1',
      models: ['gpt-4o'],
      status: 'disabled',
      healthScore: 100,
      avgLatencyMs: 180,
      lastUsedAt: null,
      cooldownUntil: null,
      consecutiveFailures: 0,
    },
    {
      id: 'p4',
      label: 'Cooldown Node',
      baseUrl: 'https://api.anthropic.com/v1',
      models: ['claude-3-5-sonnet-20241022'],
      status: 'cooldown',
      healthScore: 40,
      avgLatencyMs: 300,
      lastUsedAt: null,
      cooldownUntil: now + 60_000,
      consecutiveFailures: 3,
    },
  ];

  const models = buildLiveModelsList(providers, now);
  const ids = models.map((m) => m.id);

  assert.deepEqual(ids, ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant']);
  assert.equal(models[0].freerouter.healthy_providers, 2);
  assert.equal(models[0].freerouter.live_available, true);
  assert.equal(models[1].freerouter.healthy_providers, 1);

  // Must never include models from disabled/cooldown providers or unconfigured catalog defaults
  assert.equal(ids.includes('gpt-4o'), false);
  assert.equal(ids.includes('openai/gpt-4o'), false);
  assert.equal(ids.includes('claude-3-5-sonnet-20241022'), false);
  assert.equal(ids.includes('google/gemini-2.5-pro'), false);
});

test('buildLiveModelsList merges similar models across providers into meta-models using the smallest ID', () => {
  const now = 1_750_000_000_000;
  const providers: ProviderCandidateInput[] = [
    {
      id: 'or',
      label: 'Aggregator',
      baseUrl: 'https://openrouter.ai/api/v1',
      models: ['meta-llama/llama-3.3-70b-instruct:free', 'openai/gpt-4o'],
      status: 'healthy',
      healthScore: 100,
      avgLatencyMs: 180,
      lastUsedAt: null,
      cooldownUntil: null,
      consecutiveFailures: 0,
    },
    {
      id: 'groq',
      label: 'Bare API',
      baseUrl: 'https://api.groq.com/openai/v1',
      models: ['llama-3.3-70b-versatile', 'gpt-4o'],
      status: 'healthy',
      healthScore: 100,
      avgLatencyMs: 90,
      lastUsedAt: null,
      cooldownUntil: null,
      consecutiveFailures: 0,
    },
  ];

  const models = buildLiveModelsList(providers, now);
  assert.equal(models.length, 2);
  assert.deepEqual(
    models.map((m) => m.id),
    ['gpt-4o', 'llama-3.3-70b-versatile']
  );
  assert.equal(models[0].freerouter.is_meta_model, true);
  assert.equal(models[0].freerouter.healthy_providers, 2);
  assert.deepEqual(models[0].freerouter.merged_models, ['gpt-4o', 'openai/gpt-4o']);
  assert.equal(models[1].freerouter.is_meta_model, true);
  assert.equal(models[1].freerouter.healthy_providers, 2);
  assert.deepEqual(models[1].freerouter.merged_models, [
    'llama-3.3-70b-versatile',
    'meta-llama/llama-3.3-70b-instruct:free',
  ]);
});
