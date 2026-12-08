import test from 'node:test';
import assert from 'node:assert/strict';
import { createSseStreamParser } from './sse-parser';

test('SSE parser accumulates split chunks and flushes trailing buffer without newline', () => {
  const parser = createSseStreamParser();

  const part1 = parser.push('data: {"choices":[{"delta":{"content":"Hello"}}]}\r\n\r\ndata: {"cho');
  assert.equal(part1.content, 'Hello');
  assert.equal(part1.done, false);

  const part2 = parser.push('ices":[{"delta":{"content":" world"}}]}\r\ndata: {"choices":[{"delta":{"content":"!"}}]}');
  assert.equal(part2.content, ' world');

  // Final chunk without trailing newline must be flushed by finish()
  const flushed = parser.finish();
  assert.equal(flushed.content, '!');
});

test('SSE parser ignores keepalive comments and extracts reasoning + legacy text deltas', () => {
  const parser = createSseStreamParser();

  const res = parser.push(
    ': keep-alive\n\n' +
      'data: {"choices":[{"delta":{"reasoning_content":"Step 1. "}}]}\n' +
      'data: {"choices":[{"delta":{"content":"Answer"}}]}\n' +
      'data: [DONE]\n'
  );

  assert.equal(res.reasoning, 'Step 1. ');
  assert.equal(res.content, 'Answer');
  assert.equal(res.done, true);
  assert.equal(res.errorMessage, null);
});

test('SSE parser surfaces inline upstream stream error events cleanly', () => {
  const parser = createSseStreamParser();
  const res = parser.push('data: {"error":{"message":"Upstream capacity reached"}}\n');
  assert.equal(res.errorMessage, 'Upstream capacity reached');
});

test('SSE parser extracts OpenAI Responses API and Anthropic Messages SSE events', () => {
  const respParser = createSseStreamParser();
  const respOut = respParser.push(
    'event: response.output_text.delta\n' +
      'data: {"type":"response.output_text.delta","delta":"Responses hello"}\n\n' +
      'event: response.completed\n' +
      'data: {"type":"response.completed"}\n'
  );
  assert.equal(respOut.content, 'Responses hello');
  assert.equal(respOut.done, true);

  const antParser = createSseStreamParser();
  const antOut = antParser.push(
    'event: content_block_delta\n' +
      'data: {"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"Plan "}}\n\n' +
      'event: content_block_delta\n' +
      'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Anthropic hello"}}\n\n' +
      'event: message_stop\n' +
      'data: {"type":"message_stop"}\n'
  );
  assert.equal(antOut.reasoning, 'Plan ');
  assert.equal(antOut.content, 'Anthropic hello');
  assert.equal(antOut.done, true);
});
