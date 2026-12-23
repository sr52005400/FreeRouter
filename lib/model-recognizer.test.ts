import test from 'node:test';
import assert from 'node:assert/strict';
import {
  matchModelUnified,
  parseModelId,
  searchCompatibleProviderModels,
  serializeModelId,
} from './model-recognizer';

test('parseModelId normalizes vendor prefixes, routing tags, dates, Ollama sizes, and compact names', () => {
  const claude = parseModelId('anthropic/claude-3-5-sonnet-20241022:free');
  assert.equal(claude.normalizedSlug, 'claude-3.5-sonnet');
  assert.equal(claude.vendor, 'Anthropic');
  assert.deepEqual(claude.routingTags, ['free']);
  assert.equal(claude.versionStamp, '20241022');
  assert.equal(claude.modality, 'chat');
  assert.equal(claude.tier, 'flagship');

  const compactClaude = parseModelId('claude35sonnet');
  assert.equal(compactClaude.normalizedSlug, 'claude-3.5-sonnet');
  assert.equal(compactClaude.vendor, 'Anthropic');

  const llama = parseModelId('accounts/fireworks/models/llama-v3p3-70b-instruct-fp8');
  assert.equal(llama.normalizedSlug, 'llama-3.3-70b-instruct');
  assert.equal(llama.quantization, 'fp8');
  assert.equal(llama.vendor, 'Meta');

  const ollamaQwen = parseModelId('qwen2.5:14b');
  assert.equal(ollamaQwen.normalizedSlug, 'qwen-2.5-14b');
  assert.equal(ollamaQwen.parameterScale, '14B');
  assert.deepEqual(ollamaQwen.routingTags, []);

  const customCoder = parseModelId('my-fast-coding-agent');
  assert.equal(customCoder.modality, 'chat');
  assert.equal(customCoder.tier, 'mini');
  assert.ok(customCoder.capabilities.includes('code'));
});

test('matchModelUnified bridges provider/model and bare model APIs without wildcard passthrough', () => {
  const bareOpenAiCatalog = ['gpt-4o', 'gpt-4o-mini', 'o3-mini', 'text-embedding-3-small'];

  // Requesting with provider/ prefix matches bare upstream ID via normalized slug without canonical resolver
  const prefixedReq = matchModelUnified('openai/gpt-4o', bareOpenAiCatalog);
  assert.equal(prefixedReq.matched, true);
  assert.equal(prefixedReq.upstreamModelId, 'gpt-4o');
  assert.equal(prefixedReq.score, 93);

  // Requesting bare ID against prefixed catalog also resolves cleanly via normalized slug
  const openRouterCatalog = ['openai/gpt-4o', 'anthropic/claude-3.5-sonnet'];
  const bareReq = matchModelUnified('gpt-4o', openRouterCatalog);
  assert.equal(bareReq.matched, true);
  assert.equal(bareReq.upstreamModelId, 'openai/gpt-4o');
  assert.equal(bareReq.score, 93);
});

test('matchModelUnified ranks the most similar compatible model like a search engine', () => {
  const groqModels = [
    'llama-3.3-70b-versatile',
    'llama-3.1-8b-instant',
    'whisper-large-v3',
    'llama-guard-3-8b',
  ];

  const exact = matchModelUnified('llama-3.3-70b-versatile', groqModels);
  assert.equal(exact.matched, true);
  assert.equal(exact.score, 100);
  assert.equal(exact.upstreamModelId, 'llama-3.3-70b-versatile');

  const coreMatch = matchModelUnified('meta-llama/llama-3.3-70b-instruct:free', groqModels);
  assert.equal(coreMatch.matched, true);
  assert.equal(coreMatch.score, 91);
  assert.equal(coreMatch.upstreamModelId, 'llama-3.3-70b-versatile');

  // Arbitrary flagship chat ID ranks flagship llama-3.3-70b-versatile ahead of 8b, and excludes whisper/guard
  const arbitraryFlagship = matchModelUnified('anthropic/claude-3.5-sonnet', groqModels);
  assert.equal(arbitraryFlagship.matched, true);
  assert.equal(arbitraryFlagship.upstreamModelId, 'llama-3.3-70b-versatile');
  assert.ok(arbitraryFlagship.score > 0 && arbitraryFlagship.score < 90);

  // Arbitrary mini/fast ID ranks llama-3.1-8b-instant first
  const arbitraryMini = matchModelUnified('my-fast-mini-assistant', groqModels);
  assert.equal(arbitraryMini.matched, true);
  assert.equal(arbitraryMini.upstreamModelId, 'llama-3.1-8b-instant');

  // Scale-aware similarity search picks 14B Qwen over 72B Qwen
  const qwenCatalog = ['qwen2.5-72b-instruct', 'qwen2.5-14b-instruct', 'llama-3.1-8b-instant'];
  const qwen14 = matchModelUnified('qwen2.5:14b', qwenCatalog);
  assert.equal(qwen14.matched, true);
  assert.equal(qwen14.upstreamModelId, 'qwen2.5-14b-instruct');

  // Exclude first model allows retrying second-most-similar model cleanly
  const fallbackOn404 = matchModelUnified('qwen2.5:14b', qwenCatalog, {
    excludeModelIds: ['qwen2.5-14b-instruct'],
  });
  assert.equal(fallbackOn404.matched, true);
  assert.equal(fallbackOn404.upstreamModelId, 'qwen2.5-72b-instruct');
});

test('unified search strictly isolates chat, audio, image, moderation, and embeddings', () => {
  const mixedOpenAiCatalog = [
    'whisper-1',
    'tts-1',
    'dall-e-3',
    'omni-moderation-latest',
    'text-embedding-3-small',
    'gpt-4o-mini',
    'o3-mini',
  ];

  const reasoning = searchCompatibleProviderModels('deepseek-reasoner', mixedOpenAiCatalog, {
    preferredModality: 'chat',
  });
  assert.equal(reasoning.length, 2);
  assert.equal(reasoning[0].upstreamModelId, 'o3-mini');

  const miniChat = matchModelUnified('gemini-2.5-flash', mixedOpenAiCatalog, {
    preferredModality: 'chat',
  });
  assert.equal(miniChat.upstreamModelId, 'gpt-4o-mini');

  const embed = matchModelUnified('my-custom-embedder', mixedOpenAiCatalog, {
    preferredModality: 'embeddings',
  });
  assert.equal(embed.matched, true);
  assert.equal(embed.upstreamModelId, 'text-embedding-3-small');

  const audioOnly = matchModelUnified('totally-custom-bot', ['whisper-1', 'tts-1', 'llama-guard-3-8b'], {
    preferredModality: 'chat',
  });
  assert.equal(audioOnly.matched, false);
  assert.equal(audioOnly.score, 0);

  // Image modality matches image models cleanly and rejects chat-only providers
  const imageMatch = matchModelUnified('gpt-image-1', mixedOpenAiCatalog, {
    preferredModality: 'image',
  });
  assert.equal(imageMatch.matched, true);
  assert.equal(imageMatch.upstreamModelId, 'dall-e-3');

  const chatOnlyForImages = matchModelUnified('gpt-image-1', ['gpt-4o', 'claude-3.5-sonnet'], {
    preferredModality: 'image',
  });
  assert.equal(chatOnlyForImages.matched, false);

  const fluxParsed = parseModelId('black-forest-labs/flux-1.1-pro');
  assert.equal(fluxParsed.modality, 'image');
  assert.deepEqual(fluxParsed.capabilities, ['image']);
});

test('model recognizer handles generic OpenAI-compatible API IDs without vendor-prefixed canonical IDs', () => {
  const geminiCompat = parseModelId('models/gemini-2.5-flash');
  assert.equal(geminiCompat.vendor, 'Google');
  assert.equal(geminiCompat.normalizedSlug, 'gemini-2.5-flash');
  assert.equal('canonicalId' in geminiCompat, false);

  const hfModel = parseModelId('hf:Qwen/Qwen2.5-72B-Instruct');
  assert.equal(hfModel.normalizedSlug, 'qwen-2.5-72b-instruct');
  assert.equal(hfModel.vendor, 'Qwen');

  const bedrockClaude = parseModelId('anthropic.claude-3-5-sonnet-20241022-v2:0');
  assert.equal(bedrockClaude.normalizedSlug, 'claude-3.5-sonnet');
  assert.equal(bedrockClaude.vendor, 'Anthropic');

  const customBare = parseModelId('local-custom-assistant');
  assert.equal(customBare.vendor, 'Custom');
  assert.equal(customBare.normalizedSlug, 'local-custom-assistant');

  // Smart string similarity matches typo/close bare IDs cleanly
  const closeMatch = matchModelUnified('nova-14b-instruct', ['nova-14b-chat', 'llama-3.1-8b-instant']);
  assert.equal(closeMatch.matched, true);
  assert.equal(closeMatch.upstreamModelId, 'nova-14b-chat');
  assert.ok(closeMatch.score >= 90);
});

test('serializeModelId trims, lowercases, and converts spaces to hyphens before matching', () => {
  assert.equal(serializeModelId('  GPT 4o Mini  '), 'gpt-4o-mini');
  assert.equal(serializeModelId('Claude   3.5 Sonnet'), 'claude-3.5-sonnet');
  assert.equal(serializeModelId('  Anthropic/Claude 3.5 Sonnet:Free '), 'anthropic/claude-3.5-sonnet:free');

  const exactFromSpaced = matchModelUnified('  GPT 4o Mini  ', ['gpt-4o', 'gpt-4o-mini']);
  assert.equal(exactFromSpaced.matched, true);
  assert.equal(exactFromSpaced.upstreamModelId, 'gpt-4o-mini');
  assert.equal(exactFromSpaced.score, 100);
});
