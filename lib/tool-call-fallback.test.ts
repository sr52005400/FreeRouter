import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildChatCompletionFromToolFallback,
  buildChatSseStreamFromCompletion,
  buildToolCallFallbackPayload,
  buildToolCallFallbackSchema,
  extractFunctionTools,
  parseToolCallFallbackDecision,
  shouldTriggerToolCallFallback,
} from './tool-call-fallback';

const SAMPLE_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'get_weather',
      description: 'Get current weather for a city.',
      parameters: {
        type: 'object',
        properties: { city: { type: 'string' } },
        required: ['city'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_docs',
      description: 'Search API docs.',
      parameters: {
        type: 'object',
        properties: { query: { type: 'string' } },
        required: ['query'],
      },
    },
  },
];

test('shouldTriggerToolCallFallback activates only on HTTP 400 with callable tools', () => {
  const payload = {
    model: 'demo-model',
    messages: [{ role: 'user', content: 'Weather in Paris?' }],
    tools: SAMPLE_TOOLS,
  };

  assert.equal(shouldTriggerToolCallFallback(400, payload, 'tools not supported'), true);
  assert.equal(shouldTriggerToolCallFallback(500, payload, 'internal error'), false);
  assert.equal(shouldTriggerToolCallFallback(400, payload, 'Model not found'), false);
  assert.equal(
    shouldTriggerToolCallFallback(400, { ...payload, tool_choice: 'none' }, 'bad request'),
    false
  );
  assert.equal(
    shouldTriggerToolCallFallback(400, { model: 'demo', messages: [] }, 'bad request'),
    false
  );
});

test('buildToolCallFallbackSchema includes output and function_call enum with skip', () => {
  const normalized = extractFunctionTools({ tools: SAMPLE_TOOLS });
  assert.deepEqual(
    normalized.map((t) => t.name),
    ['get_weather', 'search_docs']
  );

  const schema = buildToolCallFallbackSchema(normalized) as {
    properties: {
      output: { type: string };
      function_call: { type: string; enum: string[] };
    };
    required: string[];
  };
  assert.equal(schema.properties.output.type, 'string');
  assert.equal(schema.properties.function_call.type, 'string');
  assert.deepEqual(schema.properties.function_call.enum, ['get_weather', 'search_docs', 'skip']);
  assert.ok(schema.required.includes('output'));
  assert.ok(schema.required.includes('function_call'));
});

test('buildToolCallFallbackPayload strips native tools, flattens tool messages, and applies json_schema', () => {
  const normalized = extractFunctionTools({ tools: SAMPLE_TOOLS });
  const fbPayload = buildToolCallFallbackPayload(
    {
      model: 'demo-model',
      tools: SAMPLE_TOOLS,
      tool_choice: 'auto',
      parallel_tool_calls: true,
      stream: true,
      messages: [
        { role: 'user', content: 'Hi' },
        {
          role: 'assistant',
          content: null,
          tool_calls: [
            {
              id: 'call_1',
              type: 'function',
              function: { name: 'get_weather', arguments: '{"city":"Paris"}' },
            },
          ],
        },
        { role: 'tool', name: 'get_weather', tool_call_id: 'call_1', content: '{"temp":20}' },
        { role: 'user', content: 'And London?' },
      ],
    },
    normalized,
    'json_schema'
  );

  assert.equal('tools' in fbPayload, false);
  assert.equal('tool_choice' in fbPayload, false);
  assert.equal('parallel_tool_calls' in fbPayload, false);
  assert.equal(fbPayload.stream, false);
  const rf = fbPayload.response_format as {
    type: string;
    json_schema: { schema: { properties: { function_call: { enum: string[] } } } };
  };
  assert.equal(rf.type, 'json_schema');
  assert.deepEqual(rf.json_schema.schema.properties.function_call.enum, [
    'get_weather',
    'search_docs',
    'skip',
  ]);
  const msgs = fbPayload.messages as Array<{ role: string; content: string }>;
  assert.equal(msgs[0].role, 'system');
  assert.equal(msgs.some((m) => m.role === 'tool'), false);
});

test('parseToolCallFallbackDecision and completion/SSE builders handle tool call and skip cleanly', async () => {
  const allowed = ['get_weather', 'search_docs'];

  const callDecision = parseToolCallFallbackDecision(
    '```json\n{"output":"Checking weather.","function_call":"get_weather","arguments":{"city":"Paris"}}\n```',
    allowed
  );
  assert.equal(callDecision.skipped, false);
  assert.equal(callDecision.function_call, 'get_weather');
  assert.deepEqual(callDecision.arguments, { city: 'Paris' });

  const callCompletion = buildChatCompletionFromToolFallback(callDecision, 'demo-model') as {
    choices: Array<{
      finish_reason: string;
      message: { content: string | null; tool_calls?: Array<{ function: { name: string; arguments: string } }> };
    }>;
  };
  assert.equal(callCompletion.choices[0].finish_reason, 'tool_calls');
  assert.equal(callCompletion.choices[0].message.tool_calls?.[0].function.name, 'get_weather');
  assert.equal(
    callCompletion.choices[0].message.tool_calls?.[0].function.arguments,
    '{"city":"Paris"}'
  );

  const sseStream = buildChatSseStreamFromCompletion(callCompletion);
  const sseText = await new Response(sseStream).text();
  assert.match(sseText, /"tool_calls"/);
  assert.match(sseText, /"finish_reason":"tool_calls"/);
  assert.match(sseText, /data: \[DONE\]/);

  const skipDecision = parseToolCallFallbackDecision(
    JSON.stringify({ output: 'No tool needed here!', function_call: 'skip', arguments: {} }),
    allowed
  );
  assert.equal(skipDecision.skipped, true);
  assert.equal(skipDecision.function_call, 'skip');

  const skipCompletion = buildChatCompletionFromToolFallback(skipDecision, 'demo-model') as {
    choices: Array<{
      finish_reason: string;
      message: { content: string; tool_calls?: unknown[] };
    }>;
  };
  assert.equal(skipCompletion.choices[0].finish_reason, 'stop');
  assert.equal(skipCompletion.choices[0].message.content, 'No tool needed here!');
  assert.equal(skipCompletion.choices[0].message.tool_calls, undefined);

  // Unknown hallucinated function name gracefully degrades to skip
  const unknownDecision = parseToolCallFallbackDecision(
    JSON.stringify({ output: 'Fallback text', function_call: 'non_existent_tool' }),
    allowed
  );
  assert.equal(unknownDecision.skipped, true);
  assert.equal(unknownDecision.function_call, 'skip');
});
