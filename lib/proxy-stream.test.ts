import test from 'node:test';
import assert from 'node:assert/strict';
import { createConnectAbortSignal, createIdleProtectedStream } from './proxy-stream';

test('createConnectAbortSignal clears connect timeout once headers arrive without aborting active stream', async () => {
  const { signal, clearConnectTimeout, cleanup, wasConnectTimedOut } = createConnectAbortSignal(40);
  clearConnectTimeout();

  await new Promise((resolve) => setTimeout(resolve, 70));
  assert.equal(signal.aborted, false);
  assert.equal(wasConnectTimedOut(), false);
  cleanup();
});

test('createConnectAbortSignal aborts when connect timeout expires before clearConnectTimeout', async () => {
  const { signal, cleanup, wasConnectTimedOut } = createConnectAbortSignal(25);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(signal.aborted, true);
  assert.equal(wasConnectTimedOut(), true);
  cleanup();
});

test('createIdleProtectedStream streams chunks longer than idle interval as long as chunks keep arriving', async () => {
  const encoder = new TextEncoder();
  const upstream = new ReadableStream<Uint8Array>({
    async start(controller) {
      for (const token of ['a', 'b', 'c', 'd']) {
        await new Promise((resolve) => setTimeout(resolve, 25));
        controller.enqueue(encoder.encode(token));
      }
      controller.close();
    },
  });

  // Total stream duration ~100ms > 55ms idleTimeoutMs, yet each chunk arrives in 25ms -> completes cleanly!
  const wrapped = createIdleProtectedStream(upstream, { idleTimeoutMs: 55 });
  const reader = wrapped.getReader();
  const decoder = new TextDecoder();
  let output = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    output += decoder.decode(value, { stream: true });
  }
  output += decoder.decode();

  assert.equal(output, 'abcd');
});

test('createIdleProtectedStream disables idle cutoff by default and emits newline-safe keepalive heartbeats', async () => {
  const encoder = new TextEncoder();
  const upstream = new ReadableStream<Uint8Array>({
    async start(controller) {
      // Simulate a mid-line chunk split followed by a long reasoning pause (> 75ms)
      controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"hello"}}]}\n\n'));
      await new Promise((resolve) => setTimeout(resolve, 85));
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });

  const wrapped = createIdleProtectedStream(upstream, {
    heartbeatIntervalMs: 30,
  });
  const reader = wrapped.getReader();
  const decoder = new TextDecoder();
  let output = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    output += decoder.decode(value, { stream: true });
  }
  output += decoder.decode();

  assert.equal(output.includes(': freerouter-keepalive\n\n'), true);
  assert.equal(output.includes('data: {"choices":[{"delta":{"content":"hello"}}]}\n\n'), true);
  assert.equal(output.includes('data: [DONE]\n\n'), true);
});

test('createIdleProtectedStream never injects keepalive comments mid-line before a newline terminator', async () => {
  const encoder = new TextEncoder();
  const upstream = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(encoder.encode('data: {"choices":'));
      await new Promise((resolve) => setTimeout(resolve, 65));
      controller.enqueue(encoder.encode('[{"delta":{"content":"safe"}}]}\n\n'));
      controller.close();
    },
  });

  const wrapped = createIdleProtectedStream(upstream, {
    heartbeatIntervalMs: 20,
  });
  const reader = wrapped.getReader();
  const decoder = new TextDecoder();
  let output = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    output += decoder.decode(value, { stream: true });
  }
  output += decoder.decode();

  // The JSON line must stay intact and never be split by a keepalive comment
  assert.equal(output.includes('data: {"choices":[{"delta":{"content":"safe"}}]}\n\n'), true);
});
