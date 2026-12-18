import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMetaModels, findMetaModelGroup } from './meta-models';

const now = 1_750_000_000_000;

test('buildMetaModels merges 2+ similar models under the smallest string ID and reduces count losslessly', () => {
  const result = buildMetaModels(
    [
      {
        id: 'openrouter',
        status: 'healthy',
        cooldownUntil: null,
        models: [
          'meta-llama/llama-3.3-70b-instruct:free',
          'openai/gpt-4o',
          'openai/gpt-4o-mini',
        ],
      },
      {
        id: 'groq',
        status: 'healthy',
        cooldownUntil: null,
        models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
      },
      {
        id: 'fireworks',
        status: 'healthy',
        cooldownUntil: null,
        models: ['accounts/fireworks/models/llama-v3p3-70b-instruct'],
      },
      {
        id: 'openai-direct',
        status: 'healthy',
        cooldownUntil: null,
        models: ['gpt-4o', 'gpt-4o-2024-11-20'],
      },
      {
        id: 'gemini',
        status: 'healthy',
        cooldownUntil: null,
        models: ['models/gemini-2.5-flash', 'google/gemini-2.5-flash', 'gemini-2.5-flash'],
      },
    ],
    now
  );

  // Raw unique IDs = 11 -> Deduplicated lossless count = 5
  assert.equal(result.rawModelCount, 11);
  assert.equal(result.deduplicatedModelCount, 5);
  assert.equal(result.metaModelCount, 3);

  const llamaMeta = findMetaModelGroup('meta-llama/llama-3.3-70b-instruct:free', result.groups);
  assert.ok(llamaMeta);
  assert.equal(llamaMeta.id, 'llama-3.3-70b-versatile');
  assert.equal(llamaMeta.isMetaModel, true);
  assert.equal(llamaMeta.healthyProviders, 3);
  assert.deepEqual(llamaMeta.mergedModels, [
    'llama-3.3-70b-versatile',
    'meta-llama/llama-3.3-70b-instruct:free',
    'accounts/fireworks/models/llama-v3p3-70b-instruct',
  ]);

  const gpt4oMeta = findMetaModelGroup('gpt-4o', result.groups);
  assert.ok(gpt4oMeta);
  assert.equal(gpt4oMeta.id, 'gpt-4o');
  assert.equal(gpt4oMeta.isMetaModel, true);
  assert.equal(gpt4oMeta.healthyProviders, 2);
  assert.deepEqual(gpt4oMeta.mergedModels, ['gpt-4o', 'openai/gpt-4o', 'gpt-4o-2024-11-20']);

  const geminiFlashMeta = findMetaModelGroup('models/gemini-2.5-flash', result.groups);
  assert.ok(geminiFlashMeta);
  assert.equal(geminiFlashMeta.id, 'gemini-2.5-flash');
  assert.equal(geminiFlashMeta.isMetaModel, true);

  // Standalone models remain untouched with isMetaModel = false
  const gpt4oMini = findMetaModelGroup('openai/gpt-4o-mini', result.groups);
  assert.ok(gpt4oMini);
  assert.equal(gpt4oMini.id, 'openai/gpt-4o-mini');
  assert.equal(gpt4oMini.isMetaModel, false);
  assert.notEqual(gpt4oMini.id, gpt4oMeta.id);
});

test('buildMetaModels merges custom non-OpenRouter models cleanly and never merges distinct capabilities or sizes', () => {
  const result = buildMetaModels(
    [
      {
        id: 'hf-node',
        status: 'healthy',
        cooldownUntil: null,
        models: [
          'hf:acme/Nova-14B-Instruct',
          'Qwen/Qwen2.5-Coder-32B-Instruct',
          'deepseek/deepseek-r1',
        ],
      },
      {
        id: 'vllm-node',
        status: 'healthy',
        cooldownUntil: null,
        models: [
          'nova-14b-chat',
          'qwen2.5-32b-instruct',
          'deepseek-chat',
        ],
      },
    ],
    now
  );

  const novaMeta = findMetaModelGroup('hf:acme/Nova-14B-Instruct', result.groups);
  assert.ok(novaMeta);
  assert.equal(novaMeta.isMetaModel, true);
  assert.equal(novaMeta.id, 'nova-14b-chat');

  // Coder vs non-coder and reasoning vs chat must stay distinct (lossless!)
  const coderGroup = findMetaModelGroup('Qwen/Qwen2.5-Coder-32B-Instruct', result.groups);
  const nonCoderGroup = findMetaModelGroup('qwen2.5-32b-instruct', result.groups);
  assert.ok(coderGroup && nonCoderGroup);
  assert.notEqual(coderGroup.id, nonCoderGroup.id);

  const r1Group = findMetaModelGroup('deepseek/deepseek-r1', result.groups);
  const chatGroup = findMetaModelGroup('deepseek-chat', result.groups);
  assert.ok(r1Group && chatGroup);
  assert.notEqual(r1Group.id, chatGroup.id);
});
