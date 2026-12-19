import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRequestPayload,
  buildSampleCurl,
  createThread,
  extractNonStreamResponse,
  filterPlaygroundModels,
} from './playground-helpers';
import type { LiveApiModelEntry } from './models-list';

test('createThread initializes clean chat thread state', () => {
  const thread = createThread('gpt-4o-mini');
  assert.match(thread.id, /^chat_\d+_/);
  assert.equal(thread.title, 'New chat');
  assert.equal(thread.model, 'gpt-4o-mini');
  assert.deepEqual(thread.messages, []);
  assert.ok(thread.updatedAt > 0);
});

test('buildRequestPayload builds chat, responses, and anthropic protocol envelopes', () => {
  const messages = [{ role: 'user' as const, content: 'Hello world' }];

  const chatPayload = buildRequestPayload({
    model: 'gpt-4o',
    systemPrompt: 'Be brief.',
    temperature: 0.4,
    maxTokens: 512,
    streamEnabled: true,
    messages,
    protocol: 'chat',
  });
  assert.equal(chatPayload.model, 'gpt-4o');
  assert.deepEqual(chatPayload.messages, [
    { role: 'system', content: 'Be brief.' },
    { role: 'user', content: 'Hello world' },
  ]);
  assert.equal(chatPayload.max_tokens, 512);
  assert.equal(chatPayload.stream, true);

  const responsesPayload = buildRequestPayload({
    model: 'gpt-4o',
    systemPrompt: 'Be brief.',
    temperature: 0.5,
    maxTokens: 256,
    streamEnabled: false,
    messages,
    protocol: 'responses',
  });
  assert.equal(responsesPayload.instructions, 'Be brief.');
  assert.deepEqual(responsesPayload.input, [{ role: 'user', content: 'Hello world' }]);
  assert.equal(responsesPayload.max_output_tokens, 256);

  const anthropicPayload = buildRequestPayload({
    model: 'claude-3-5-sonnet',
    systemPrompt: 'Be brief.',
    temperature: 0.2,
    maxTokens: '',
    streamEnabled: true,
    messages,
    protocol: 'anthropic',
  });
  assert.equal(anthropicPayload.system, 'Be brief.');
  assert.equal(anthropicPayload.max_tokens, 1024);
  assert.deepEqual(anthropicPayload.messages, [{ role: 'user', content: 'Hello world' }]);
});

test('extractNonStreamResponse handles chat, responses, and anthropic outputs', () => {
  const chat = extractNonStreamResponse(
    {
      choices: [{ message: { content: 'Answer text', reasoning_content: 'Thought process' } }],
    },
    'chat'
  );
  assert.equal(chat.content, 'Answer text');
  assert.equal(chat.reasoning, 'Thought process');

  const respDirect = extractNonStreamResponse({ output_text: 'Responses text' }, 'responses');
  assert.equal(respDirect.content, 'Responses text');

  const respItems = extractNonStreamResponse(
    {
      output: [{ content: [{ text: 'Line 1' }, { text: 'Line 2' }] }],
    },
    'responses'
  );
  assert.equal(respItems.content, 'Line 1\nLine 2');

  const anthropic = extractNonStreamResponse(
    {
      content: [
        { type: 'thinking', thinking: 'Step 1' },
        { type: 'text', text: 'Final answer' },
      ],
    },
    'anthropic'
  );
  assert.equal(anthropic.content, 'Final answer');
  assert.equal(anthropic.reasoning, 'Step 1');
});

test('buildSampleCurl renders endpoint and protocol headers accurately', () => {
  const curlAnthropic = buildSampleCurl({
    baseApiUrl: 'https://example.com/api/v1',
    protocol: 'anthropic',
    model: 'claude-3-5-sonnet',
    systemPrompt: '',
    temperature: 0.7,
    maxTokens: '',
    streamEnabled: false,
    messages: [],
    userInput: 'Ping',
  });
  assert.match(curlAnthropic, /https:\/\/example\.com\/api\/v1\/messages/);
  assert.match(curlAnthropic, /anthropic-version: 2023-06-01/);
  assert.match(curlAnthropic, /"content": "Ping"/);
});

test('filterPlaygroundModels filters by id, vendor, and merged model names', () => {
  const entries = [
    {
      id: 'llama-3.3-70b-versatile',
      object: 'model',
      created: 0,
      owned_by: 'meta',
      freerouter: {
        display_name: 'Llama 3.3 70B',
        vendor: 'Meta',
        modality: 'chat',
        tier: 'flagship',
        capabilities: ['chat'],
        is_meta_model: true,
        member_count: 2,
        merged_models: ['llama-3.3-70b-versatile', 'meta-llama/llama-3.3-70b-instruct:free'],
        healthy_providers: 2,
        best_latency_ms: 120,
      },
    },
    {
      id: 'gpt-4o-mini',
      object: 'model',
      created: 0,
      owned_by: 'openai',
      freerouter: {
        display_name: 'GPT-4o mini',
        vendor: 'OpenAI',
        modality: 'chat',
        tier: 'fast',
        capabilities: ['chat'],
        is_meta_model: false,
        member_count: 1,
        merged_models: ['gpt-4o-mini'],
        healthy_providers: 1,
        best_latency_ms: 90,
      },
    },
  ] as unknown as LiveApiModelEntry[];

  assert.equal(filterPlaygroundModels(entries, '').length, 2);
  assert.equal(filterPlaygroundModels(entries, 'meta-llama').length, 1);
  assert.equal(filterPlaygroundModels(entries, 'openai')[0]?.id, 'gpt-4o-mini');
});
