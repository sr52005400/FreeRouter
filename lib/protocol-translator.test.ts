import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createChatSseToAnthropicSseStream,
  createChatSseToResponsesSseStream,
  translateAnthropicRequestToChat,
  translateChatJsonToAnthropic,
  translateChatJsonToResponses,
  translateResponsesRequestToChat,
} from './protocol-translator';

async function readStreamText(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let out = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) out += decoder.decode(value, { stream: true });
  }
  out += decoder.decode();
  return out;
}

test('translateAnthropicRequestToChat translates system prompt, messages, tools, and stop_sequences', () => {
  const chat = translateAnthropicRequestToChat({
    model: 'claude-3-5-sonnet',
    system: 'Be concise.',
    max_tokens: 512,
    stop_sequences: ['STOP'],
    messages: [
      { role: 'user', content: [{ type: 'text', text: 'Check weather' }] },
      {
        role: 'assistant',
        content: [
          { type: 'tool_use', id: 'toolu_1', name: 'get_weather', input: { city: 'Paris' } },
        ],
      },
      {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: '20C sunny' }],
      },
    ],
    tools: [
      {
        name: 'get_weather',
        description: 'Get current weather',
        input_schema: { type: 'object', properties: { city: { type: 'string' } } },
      },
    ],
    tool_choice: { type: 'tool', name: 'get_weather' },
    stream: true,
  });

  assert.equal(chat.model, 'claude-3-5-sonnet');
  assert.equal(chat.max_tokens, 512);
  assert.deepEqual(chat.stop, ['STOP']);
  assert.equal(chat.stream, true);
  const msgs = chat.messages as Array<Record<string, unknown>>;
  assert.equal(msgs[0].role, 'system');
  assert.equal(msgs[1].role, 'user');
  assert.equal(msgs[2].role, 'assistant');
  assert.equal(msgs[3].role, 'tool');
  assert.equal(msgs[3].tool_call_id, 'toolu_1');
});

test('translateChatJsonToAnthropic converts chat completion JSON including thinking and tool_calls', () => {
  const anthropic = translateChatJsonToAnthropic(
    {
      id: 'chatcmpl-123',
      model: 'deepseek-r1',
      choices: [
        {
          finish_reason: 'tool_calls',
          message: {
            reasoning_content: 'Thinking step',
            content: 'Calling tool now.',
            tool_calls: [
              {
                id: 'call_abc',
                type: 'function',
                function: { name: 'lookup', arguments: '{"q":"docs"}' },
              },
            ],
          },
        },
      ],
      usage: { prompt_tokens: 12, completion_tokens: 8 },
    },
    'deepseek-r1'
  );

  assert.equal(anthropic.type, 'message');
  assert.equal(anthropic.stop_reason, 'tool_use');
  const blocks = anthropic.content as Array<Record<string, unknown>>;
  assert.equal(blocks[0].type, 'thinking');
  assert.equal(blocks[1].type, 'text');
  assert.equal(blocks[2].type, 'tool_use');
  assert.deepEqual(blocks[2].input, { q: 'docs' });
});

test('createChatSseToAnthropicSseStream emits message_start, content_block_delta, and message_stop', async () => {
  const upstreamChunks = [
    'data: {"choices":[{"delta":{"reasoning_content":"Think..."}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"world"},"finish_reason":"stop"}],"usage":{"completion_tokens":5}}\n\n',
    'data: [DONE]\n\n',
  ];

  const encoder = new TextEncoder();
  const upstream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of upstreamChunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });

  const translated = await readStreamText(createChatSseToAnthropicSseStream(upstream, 'claude-sonnet-4'));
  assert.equal(translated.includes('event: message_start'), true);
  assert.equal(translated.includes('"type":"thinking_delta"'), true);
  assert.equal(translated.includes('"type":"text_delta"'), true);
  assert.equal(translated.includes('"text":"Hello "'), true);
  assert.equal(translated.includes('event: message_delta'), true);
  assert.equal(translated.includes('event: message_stop'), true);
});

test('translateResponsesRequestToChat and translateChatJsonToResponses handle OpenAI Responses schema', () => {
  const chat = translateResponsesRequestToChat({
    model: 'gpt-4.1',
    instructions: 'Reply briefly',
    input: [
      { role: 'user', content: [{ type: 'input_text', text: 'Summarize status' }] },
      { type: 'function_call', call_id: 'fc_1', name: 'status', arguments: '{}' },
      { type: 'function_call_output', call_id: 'fc_1', output: 'ok' },
    ],
    max_output_tokens: 256,
    reasoning: { effort: 'low' },
  });

  assert.equal(chat.max_tokens, 256);
  assert.equal(chat.reasoning_effort, 'low');
  const msgs = chat.messages as Array<Record<string, unknown>>;
  assert.equal(msgs[0].role, 'system');
  assert.equal(msgs[1].content, 'Summarize status');
  assert.equal(msgs[2].role, 'assistant');
  assert.equal(msgs[3].role, 'tool');

  const respJson = translateChatJsonToResponses(
    {
      model: 'gpt-4.1',
      choices: [{ finish_reason: 'stop', message: { content: 'All systems healthy.' } }],
      usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
    },
    'gpt-4.1',
    { max_output_tokens: 256 }
  );

  assert.equal(respJson.object, 'response');
  assert.equal(respJson.status, 'completed');
  assert.equal(respJson.output_text, 'All systems healthy.');
  assert.equal((respJson.usage as Record<string, unknown>).total_tokens, 14);
});

test('createChatSseToResponsesSseStream emits Responses lifecycle events cleanly', async () => {
  const encoder = new TextEncoder();
  const upstream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"Hi "}}]}\n\n'));
      controller.enqueue(
        encoder.encode(
          'data: {"choices":[{"delta":{"content":"there"},"finish_reason":"stop"}],"usage":{"prompt_tokens":3,"completion_tokens":2}}\n\n'
        )
      );
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });

  const translated = await readStreamText(createChatSseToResponsesSseStream(upstream, 'gpt-4o'));
  assert.equal(translated.includes('event: response.created'), true);
  assert.equal(translated.includes('event: response.output_text.delta'), true);
  assert.equal(translated.includes('"delta":"Hi "'), true);
  assert.equal(translated.includes('event: response.output_text.done'), true);
  assert.equal(translated.includes('event: response.completed'), true);
});
