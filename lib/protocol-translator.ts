import crypto from 'node:crypto';

function safeJsonParse(str: string, fallback: unknown = {}): unknown {
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

function mapStopReasonToAnthropic(finishReason: string | null | undefined): string {
  switch (finishReason) {
    case 'length':
    case 'max_tokens':
      return 'max_tokens';
    case 'tool_calls':
    case 'function_call':
      return 'tool_use';
    case 'stop_sequence':
      return 'stop_sequence';
    case 'stop':
    default:
      return 'end_turn';
  }
}

function extractTextFromAnthropicContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((block) => {
      if (!block || typeof block !== 'object') return '';
      const b = block as Record<string, unknown>;
      if (b.type === 'text' && typeof b.text === 'string') return b.text;
      if (typeof b.content === 'string') return b.content;
      return '';
    })
    .filter(Boolean)
    .join('\n');
}

function mapAnthropicContentToOpenAiParts(content: unknown): unknown {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';

  const parts: Array<Record<string, unknown>> = [];
  for (const rawBlock of content) {
    if (!rawBlock || typeof rawBlock !== 'object') continue;
    const block = rawBlock as Record<string, unknown>;
    if (block.type === 'text' && typeof block.text === 'string') {
      parts.push({ type: 'text', text: block.text });
    } else if (block.type === 'image' && block.source && typeof block.source === 'object') {
      const src = block.source as Record<string, unknown>;
      if (src.type === 'base64' && typeof src.data === 'string') {
        const mediaType = typeof src.media_type === 'string' ? src.media_type : 'image/png';
        parts.push({
          type: 'image_url',
          image_url: { url: `data:${mediaType};base64,${src.data}` },
        });
      } else if (src.type === 'url' && typeof src.url === 'string') {
        parts.push({
          type: 'image_url',
          image_url: { url: src.url },
        });
      }
    }
  }

  if (parts.length === 0) return '';
  if (parts.every((p) => p.type === 'text')) {
    return parts.map((p) => String(p.text)).join('\n');
  }
  return parts;
}

export function translateAnthropicRequestToChat(
  body: Record<string, unknown>
): Record<string, unknown> {
  const messages: Array<Record<string, unknown>> = [];

  if (body.system !== undefined) {
    const sysText = extractTextFromAnthropicContent(body.system);
    if (sysText.trim()) {
      messages.push({ role: 'system', content: sysText });
    }
  }

  if (Array.isArray(body.messages)) {
    for (const rawMsg of body.messages) {
      if (!rawMsg || typeof rawMsg !== 'object') continue;
      const msg = rawMsg as Record<string, unknown>;
      const role = msg.role === 'assistant' ? 'assistant' : 'user';
      const content = msg.content;

      if (typeof content === 'string') {
        messages.push({ role, content });
        continue;
      }

      if (!Array.isArray(content)) {
        continue;
      }

      if (role === 'assistant') {
        const textParts: string[] = [];
        const toolCalls: Array<Record<string, unknown>> = [];
        for (const rawBlock of content) {
          if (!rawBlock || typeof rawBlock !== 'object') continue;
          const block = rawBlock as Record<string, unknown>;
          if (block.type === 'text' && typeof block.text === 'string') {
            textParts.push(block.text);
          } else if (block.type === 'tool_use') {
            toolCalls.push({
              id: typeof block.id === 'string' ? block.id : `call_${crypto.randomUUID().slice(0, 12)}`,
              type: 'function',
              function: {
                name: typeof block.name === 'string' ? block.name : 'tool',
                arguments: JSON.stringify(block.input ?? {}),
              },
            });
          }
        }
        const assistantMsg: Record<string, unknown> = {
          role: 'assistant',
          content: textParts.length > 0 ? textParts.join('\n') : toolCalls.length > 0 ? null : '',
        };
        if (toolCalls.length > 0) {
          assistantMsg.tool_calls = toolCalls;
        }
        messages.push(assistantMsg);
      } else {
        const regularBlocks: unknown[] = [];
        for (const rawBlock of content) {
          if (!rawBlock || typeof rawBlock !== 'object') continue;
          const block = rawBlock as Record<string, unknown>;
          if (block.type === 'tool_result') {
            const toolText =
              typeof block.content === 'string'
                ? block.content
                : Array.isArray(block.content)
                  ? extractTextFromAnthropicContent(block.content)
                  : JSON.stringify(block.content ?? '');
            messages.push({
              role: 'tool',
              tool_call_id: typeof block.tool_use_id === 'string' ? block.tool_use_id : 'tool_call',
              content: toolText,
            });
          } else {
            regularBlocks.push(rawBlock);
          }
        }

        if (regularBlocks.length > 0) {
          messages.push({
            role: 'user',
            content: mapAnthropicContentToOpenAiParts(regularBlocks),
          });
        }
      }
    }
  }

  const chatPayload: Record<string, unknown> = {
    model: body.model,
    messages,
  };

  if (typeof body.max_tokens === 'number') chatPayload.max_tokens = body.max_tokens;
  if (typeof body.temperature === 'number') chatPayload.temperature = body.temperature;
  if (typeof body.top_p === 'number') chatPayload.top_p = body.top_p;
  if (Array.isArray(body.stop_sequences) && body.stop_sequences.length > 0) {
    chatPayload.stop = body.stop_sequences;
  }
  if (body.stream === true) {
    chatPayload.stream = true;
  }

  if (Array.isArray(body.tools) && body.tools.length > 0) {
    chatPayload.tools = body.tools
      .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
      .map((t) => ({
        type: 'function',
        function: {
          name: typeof t.name === 'string' ? t.name : 'tool',
          ...(typeof t.description === 'string' ? { description: t.description } : {}),
          parameters: t.input_schema ?? { type: 'object', properties: {} },
        },
      }));
  }

  if (body.tool_choice && typeof body.tool_choice === 'object') {
    const tc = body.tool_choice as Record<string, unknown>;
    if (tc.type === 'auto') chatPayload.tool_choice = 'auto';
    else if (tc.type === 'any') chatPayload.tool_choice = 'required';
    else if (tc.type === 'none') chatPayload.tool_choice = 'none';
    else if (tc.type === 'tool' && typeof tc.name === 'string') {
      chatPayload.tool_choice = { type: 'function', function: { name: tc.name } };
    }
  }

  return chatPayload;
}

export function translateChatJsonToAnthropic(
  chatJson: Record<string, unknown>,
  requestedOrResolvedModel: string
): Record<string, unknown> {
  const choices = Array.isArray(chatJson.choices) ? chatJson.choices : [];
  const firstChoice = (choices[0] ?? {}) as Record<string, unknown>;
  const message = (firstChoice.message ?? {}) as Record<string, unknown>;
  const usage = (chatJson.usage ?? {}) as Record<string, unknown>;

  const contentBlocks: Array<Record<string, unknown>> = [];

  const reasoningText =
    typeof message.reasoning_content === 'string'
      ? message.reasoning_content
      : typeof message.reasoning === 'string'
        ? message.reasoning
        : '';

  if (reasoningText) {
    contentBlocks.push({
      type: 'thinking',
      thinking: reasoningText,
    });
  }

  if (typeof message.content === 'string' && message.content.length > 0) {
    contentBlocks.push({
      type: 'text',
      text: message.content,
    });
  }

  if (Array.isArray(message.tool_calls)) {
    for (const rawTc of message.tool_calls) {
      if (!rawTc || typeof rawTc !== 'object') continue;
      const tc = rawTc as Record<string, unknown>;
      const fn = (tc.function ?? {}) as Record<string, unknown>;
      const argsObj =
        typeof fn.arguments === 'string'
          ? safeJsonParse(fn.arguments, {})
          : fn.arguments && typeof fn.arguments === 'object'
            ? fn.arguments
            : {};
      contentBlocks.push({
        type: 'tool_use',
        id: typeof tc.id === 'string' ? tc.id : `toolu_${crypto.randomUUID().slice(0, 12)}`,
        name: typeof fn.name === 'string' ? fn.name : 'tool',
        input: argsObj,
      });
    }
  }

  if (contentBlocks.length === 0) {
    contentBlocks.push({ type: 'text', text: '' });
  }

  return {
    id:
      typeof chatJson.id === 'string' && chatJson.id.startsWith('msg_')
        ? chatJson.id
        : `msg_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`,
    type: 'message',
    role: 'assistant',
    model: typeof chatJson.model === 'string' ? chatJson.model : requestedOrResolvedModel,
    content: contentBlocks,
    stop_reason: mapStopReasonToAnthropic(
      typeof firstChoice.finish_reason === 'string' ? firstChoice.finish_reason : null
    ),
    stop_sequence: null,
    usage: {
      input_tokens: typeof usage.prompt_tokens === 'number' ? usage.prompt_tokens : 0,
      output_tokens: typeof usage.completion_tokens === 'number' ? usage.completion_tokens : 0,
    },
  };
}

function formatSseEvent(eventName: string, data: unknown): Uint8Array {
  const payload = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
  return new TextEncoder().encode(payload);
}

export function createChatSseToAnthropicSseStream(
  upstreamBody: ReadableStream<Uint8Array>,
  modelName: string
): ReadableStream<Uint8Array> {
  const msgId = `msg_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`;
  const decoder = new TextDecoder();
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let buffer = '';
  let started = false;
  let finished = false;
  let nextBlockIndex = 0;
  let thinkingBlockIdx: number | null = null;
  let textBlockIdx: number | null = null;
  const toolBlocks = new Map<number, { blockIndex: number; id: string; name: string }>();
  let finishReason: string | null = null;
  let outputTokens = 0;

  const ensureStart = (controller: ReadableStreamDefaultController<Uint8Array>) => {
    if (started) return;
    started = true;
    controller.enqueue(
      formatSseEvent('message_start', {
        type: 'message_start',
        message: {
          id: msgId,
          type: 'message',
          role: 'assistant',
          model: modelName,
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 0, output_tokens: 0 },
        },
      })
    );
  };

  const closeOpenBlocks = (controller: ReadableStreamDefaultController<Uint8Array>) => {
    if (thinkingBlockIdx !== null) {
      controller.enqueue(
        formatSseEvent('content_block_stop', { type: 'content_block_stop', index: thinkingBlockIdx })
      );
      thinkingBlockIdx = null;
    }
    if (textBlockIdx !== null) {
      controller.enqueue(
        formatSseEvent('content_block_stop', { type: 'content_block_stop', index: textBlockIdx })
      );
      textBlockIdx = null;
    }
    for (const entry of toolBlocks.values()) {
      controller.enqueue(
        formatSseEvent('content_block_stop', { type: 'content_block_stop', index: entry.blockIndex })
      );
    }
    toolBlocks.clear();
  };

  const emitStop = (controller: ReadableStreamDefaultController<Uint8Array>) => {
    if (finished) return;
    finished = true;
    ensureStart(controller);
    closeOpenBlocks(controller);
    controller.enqueue(
      formatSseEvent('message_delta', {
        type: 'message_delta',
        delta: {
          stop_reason: mapStopReasonToAnthropic(finishReason),
          stop_sequence: null,
        },
        usage: { output_tokens: outputTokens },
      })
    );
    controller.enqueue(formatSseEvent('message_stop', { type: 'message_stop' }));
  };

  const processLines = (
    lines: string[],
    controller: ReadableStreamDefaultController<Uint8Array>
  ) => {
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith(':') || !line.startsWith('data:')) continue;
      const dataStr = line.slice(5).trim();
      if (!dataStr) continue;
      if (dataStr === '[DONE]') {
        emitStop(controller);
        continue;
      }

      const parsed = safeJsonParse(dataStr, null) as Record<string, unknown> | null;
      if (!parsed) continue;

      if (parsed.error) {
        const errMsg =
          typeof parsed.error === 'string'
            ? parsed.error
            : typeof (parsed.error as Record<string, unknown>).message === 'string'
              ? String((parsed.error as Record<string, unknown>).message)
              : 'Upstream stream error.';
        controller.enqueue(
          formatSseEvent('error', {
            type: 'error',
            error: { type: 'api_error', message: errMsg },
          })
        );
        continue;
      }

      if (parsed.usage && typeof parsed.usage === 'object') {
        const u = parsed.usage as Record<string, unknown>;
        if (typeof u.completion_tokens === 'number') {
          outputTokens = u.completion_tokens;
        }
      }

      const choices = Array.isArray(parsed.choices) ? parsed.choices : [];
      const choice = choices[0] as Record<string, unknown> | undefined;
      if (!choice) continue;

      if (typeof choice.finish_reason === 'string') {
        finishReason = choice.finish_reason;
      }

      const delta = (choice.delta ?? choice.message ?? {}) as Record<string, unknown>;

      const reasoningDelta =
        typeof delta.reasoning_content === 'string'
          ? delta.reasoning_content
          : typeof delta.reasoning === 'string'
            ? delta.reasoning
            : '';

      if (reasoningDelta) {
        ensureStart(controller);
        if (thinkingBlockIdx === null) {
          thinkingBlockIdx = nextBlockIndex++;
          controller.enqueue(
            formatSseEvent('content_block_start', {
              type: 'content_block_start',
              index: thinkingBlockIdx,
              content_block: { type: 'thinking', thinking: '' },
            })
          );
        }
        controller.enqueue(
          formatSseEvent('content_block_delta', {
            type: 'content_block_delta',
            index: thinkingBlockIdx,
            delta: { type: 'thinking_delta', thinking: reasoningDelta },
          })
        );
      }

      const textDelta =
        typeof delta.content === 'string'
          ? delta.content
          : typeof choice.text === 'string'
            ? choice.text
            : '';

      if (textDelta) {
        ensureStart(controller);
        if (thinkingBlockIdx !== null) {
          controller.enqueue(
            formatSseEvent('content_block_stop', { type: 'content_block_stop', index: thinkingBlockIdx })
          );
          thinkingBlockIdx = null;
        }
        if (textBlockIdx === null) {
          textBlockIdx = nextBlockIndex++;
          controller.enqueue(
            formatSseEvent('content_block_start', {
              type: 'content_block_start',
              index: textBlockIdx,
              content_block: { type: 'text', text: '' },
            })
          );
        }
        controller.enqueue(
          formatSseEvent('content_block_delta', {
            type: 'content_block_delta',
            index: textBlockIdx,
            delta: { type: 'text_delta', text: textDelta },
          })
        );
      }

      if (Array.isArray(delta.tool_calls)) {
        ensureStart(controller);
        if (thinkingBlockIdx !== null) {
          controller.enqueue(
            formatSseEvent('content_block_stop', { type: 'content_block_stop', index: thinkingBlockIdx })
          );
          thinkingBlockIdx = null;
        }
        if (textBlockIdx !== null) {
          controller.enqueue(
            formatSseEvent('content_block_stop', { type: 'content_block_stop', index: textBlockIdx })
          );
          textBlockIdx = null;
        }

        for (const rawTc of delta.tool_calls) {
          if (!rawTc || typeof rawTc !== 'object') continue;
          const tc = rawTc as Record<string, unknown>;
          const tcIdx = typeof tc.index === 'number' ? tc.index : 0;
          const fn = (tc.function ?? {}) as Record<string, unknown>;

          let tracked = toolBlocks.get(tcIdx);
          if (!tracked) {
            const blockIndex = nextBlockIndex++;
            tracked = {
              blockIndex,
              id: typeof tc.id === 'string' ? tc.id : `toolu_${crypto.randomUUID().slice(0, 12)}`,
              name: typeof fn.name === 'string' ? fn.name : 'tool',
            };
            toolBlocks.set(tcIdx, tracked);
            controller.enqueue(
              formatSseEvent('content_block_start', {
                type: 'content_block_start',
                index: blockIndex,
                content_block: {
                  type: 'tool_use',
                  id: tracked.id,
                  name: tracked.name,
                  input: {},
                },
              })
            );
          }

          if (typeof fn.arguments === 'string' && fn.arguments.length > 0) {
            controller.enqueue(
              formatSseEvent('content_block_delta', {
                type: 'content_block_delta',
                index: tracked.blockIndex,
                delta: {
                  type: 'input_json_delta',
                  partial_json: fn.arguments,
                },
              })
            );
          }
        }
      }
    }
  };

  return new ReadableStream<Uint8Array>({
    start(controller) {
      reader = upstreamBody.getReader();
      ensureStart(controller);
    },
    async pull(controller) {
      if (!reader) return;
      try {
        const { done, value } = await reader.read();
        if (done) {
          const tail = buffer + decoder.decode();
          buffer = '';
          if (tail.trim()) {
            processLines(tail.split(/\r?\n/), controller);
          }
          emitStop(controller);
          controller.close();
          return;
        }
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';
        processLines(lines, controller);
      } catch (err) {
        controller.error(err);
      }
    },
    async cancel(reason) {
      try {
        await reader?.cancel(reason);
      } catch {
        // ignore cancel error
      }
    },
  });
}

function mapResponsesContentToChatContent(content: unknown): unknown {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';

  const parts: Array<Record<string, unknown>> = [];
  for (const rawPart of content) {
    if (!rawPart || typeof rawPart !== 'object') continue;
    const part = rawPart as Record<string, unknown>;
    if (
      (part.type === 'input_text' || part.type === 'output_text' || part.type === 'text') &&
      typeof part.text === 'string'
    ) {
      parts.push({ type: 'text', text: part.text });
    } else if (part.type === 'input_image' && typeof part.image_url === 'string') {
      parts.push({ type: 'image_url', image_url: { url: part.image_url } });
    } else if (part.type === 'input_image' && part.image_url && typeof part.image_url === 'object') {
      parts.push({ type: 'image_url', image_url: part.image_url });
    }
  }

  if (parts.length === 0) return '';
  if (parts.every((p) => p.type === 'text')) {
    return parts.map((p) => String(p.text)).join('\n');
  }
  return parts;
}

export function translateResponsesRequestToChat(
  body: Record<string, unknown>
): Record<string, unknown> {
  const messages: Array<Record<string, unknown>> = [];

  if (typeof body.instructions === 'string' && body.instructions.trim()) {
    messages.push({ role: 'system', content: body.instructions.trim() });
  }

  if (typeof body.input === 'string') {
    messages.push({ role: 'user', content: body.input });
  } else if (Array.isArray(body.input)) {
    for (const rawItem of body.input) {
      if (typeof rawItem === 'string') {
        messages.push({ role: 'user', content: rawItem });
        continue;
      }
      if (!rawItem || typeof rawItem !== 'object') continue;
      const item = rawItem as Record<string, unknown>;

      if (item.type === 'function_call') {
        messages.push({
          role: 'assistant',
          content: null,
          tool_calls: [
            {
              id: typeof item.call_id === 'string' ? item.call_id : `call_${crypto.randomUUID().slice(0, 12)}`,
              type: 'function',
              function: {
                name: typeof item.name === 'string' ? item.name : 'tool',
                arguments: typeof item.arguments === 'string' ? item.arguments : JSON.stringify(item.arguments ?? {}),
              },
            },
          ],
        });
        continue;
      }

      if (item.type === 'function_call_output') {
        messages.push({
          role: 'tool',
          tool_call_id: typeof item.call_id === 'string' ? item.call_id : 'call',
          content: typeof item.output === 'string' ? item.output : JSON.stringify(item.output ?? ''),
        });
        continue;
      }

      const role =
        item.role === 'assistant' ||
        item.role === 'system' ||
        item.role === 'developer'
          ? item.role
          : 'user';

      messages.push({
        role,
        content: mapResponsesContentToChatContent(item.content),
      });
    }
  }

  const chatPayload: Record<string, unknown> = {
    model: body.model,
    messages,
  };

  if (typeof body.temperature === 'number') chatPayload.temperature = body.temperature;
  if (typeof body.top_p === 'number') chatPayload.top_p = body.top_p;
  if (typeof body.max_output_tokens === 'number') chatPayload.max_tokens = body.max_output_tokens;
  if (typeof body.parallel_tool_calls === 'boolean') {
    chatPayload.parallel_tool_calls = body.parallel_tool_calls;
  }
  if (body.stream === true) {
    chatPayload.stream = true;
  }

  if (body.reasoning && typeof body.reasoning === 'object') {
    const r = body.reasoning as Record<string, unknown>;
    if (typeof r.effort === 'string') {
      chatPayload.reasoning_effort = r.effort;
    }
  }

  if (body.text && typeof body.text === 'object') {
    const t = body.text as Record<string, unknown>;
    if (t.format && typeof t.format === 'object') {
      chatPayload.response_format = t.format;
    }
  }

  if (Array.isArray(body.tools) && body.tools.length > 0) {
    chatPayload.tools = body.tools
      .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
      .map((t) => {
        if (t.function && typeof t.function === 'object') {
          return t;
        }
        return {
          type: 'function',
          function: {
            name: typeof t.name === 'string' ? t.name : 'tool',
            ...(typeof t.description === 'string' ? { description: t.description } : {}),
            ...(t.parameters ? { parameters: t.parameters } : {}),
          },
        };
      });
  }

  if (body.tool_choice !== undefined) {
    if (typeof body.tool_choice === 'string') {
      chatPayload.tool_choice = body.tool_choice;
    } else if (body.tool_choice && typeof body.tool_choice === 'object') {
      const tc = body.tool_choice as Record<string, unknown>;
      if (tc.type === 'function' && typeof tc.name === 'string') {
        chatPayload.tool_choice = { type: 'function', function: { name: tc.name } };
      } else {
        chatPayload.tool_choice = tc;
      }
    }
  }

  return chatPayload;
}

export function translateChatJsonToResponses(
  chatJson: Record<string, unknown>,
  requestedOrResolvedModel: string,
  originalBody?: Record<string, unknown>
): Record<string, unknown> {
  const choices = Array.isArray(chatJson.choices) ? chatJson.choices : [];
  const firstChoice = (choices[0] ?? {}) as Record<string, unknown>;
  const message = (firstChoice.message ?? {}) as Record<string, unknown>;
  const usage = (chatJson.usage ?? {}) as Record<string, unknown>;

  const output: Array<Record<string, unknown>> = [];
  const outputText = typeof message.content === 'string' ? message.content : '';
  const reasoningText =
    typeof message.reasoning_content === 'string'
      ? message.reasoning_content
      : typeof message.reasoning === 'string'
        ? message.reasoning
        : '';

  if (reasoningText) {
    output.push({
      id: `rs_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`,
      type: 'reasoning',
      summary: [{ type: 'summary_text', text: reasoningText }],
    });
  }

  if (outputText || !Array.isArray(message.tool_calls) || message.tool_calls.length === 0) {
    output.push({
      id: `msg_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`,
      type: 'message',
      status: 'completed',
      role: 'assistant',
      content: [
        {
          type: 'output_text',
          text: outputText,
          annotations: [],
        },
      ],
    });
  }

  if (Array.isArray(message.tool_calls)) {
    for (const rawTc of message.tool_calls) {
      if (!rawTc || typeof rawTc !== 'object') continue;
      const tc = rawTc as Record<string, unknown>;
      const fn = (tc.function ?? {}) as Record<string, unknown>;
      output.push({
        id: `fc_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`,
        type: 'function_call',
        status: 'completed',
        call_id: typeof tc.id === 'string' ? tc.id : `call_${crypto.randomUUID().slice(0, 12)}`,
        name: typeof fn.name === 'string' ? fn.name : 'tool',
        arguments:
          typeof fn.arguments === 'string' ? fn.arguments : JSON.stringify(fn.arguments ?? {}),
      });
    }
  }

  const inputTokens = typeof usage.prompt_tokens === 'number' ? usage.prompt_tokens : 0;
  const outputTokens = typeof usage.completion_tokens === 'number' ? usage.completion_tokens : 0;

  return {
    id: `resp_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`,
    object: 'response',
    created_at:
      typeof chatJson.created === 'number' ? chatJson.created : Math.floor(Date.now() / 1000),
    status: 'completed',
    error: null,
    incomplete_details: null,
    instructions:
      typeof originalBody?.instructions === 'string' ? originalBody.instructions : null,
    max_output_tokens:
      typeof originalBody?.max_output_tokens === 'number' ? originalBody.max_output_tokens : null,
    model: typeof chatJson.model === 'string' ? chatJson.model : requestedOrResolvedModel,
    output,
    output_text: outputText,
    parallel_tool_calls:
      typeof originalBody?.parallel_tool_calls === 'boolean'
        ? originalBody.parallel_tool_calls
        : true,
    temperature: typeof originalBody?.temperature === 'number' ? originalBody.temperature : 1,
    top_p: typeof originalBody?.top_p === 'number' ? originalBody.top_p : 1,
    usage: {
      input_tokens: inputTokens,
      input_tokens_details: { cached_tokens: 0 },
      output_tokens: outputTokens,
      output_tokens_details: { reasoning_tokens: 0 },
      total_tokens:
        typeof usage.total_tokens === 'number' ? usage.total_tokens : inputTokens + outputTokens,
    },
  };
}

export function createChatSseToResponsesSseStream(
  upstreamBody: ReadableStream<Uint8Array>,
  modelName: string,
  originalBody?: Record<string, unknown>
): ReadableStream<Uint8Array> {
  const responseId = `resp_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`;
  const messageItemId = `msg_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  const createdAt = Math.floor(Date.now() / 1000);
  const decoder = new TextDecoder();

  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let buffer = '';
  let sequenceNumber = 0;
  let started = false;
  let messageAdded = false;
  let finished = false;
  let accumulatedText = '';
  let nextOutputIndex = 0;
  let messageOutputIndex = 0;
  const toolCalls = new Map<
    number,
    { outputIndex: number; itemId: string; callId: string; name: string; args: string }
  >();
  let usageInfo = { input_tokens: 0, output_tokens: 0, total_tokens: 0 };

  const emit = (
    controller: ReadableStreamDefaultController<Uint8Array>,
    eventName: string,
    payload: Record<string, unknown>
  ) => {
    controller.enqueue(
      formatSseEvent(eventName, {
        type: eventName,
        sequence_number: sequenceNumber++,
        ...payload,
      })
    );
  };

  const baseResponseSnapshot = (status: 'in_progress' | 'completed', outputItems: unknown[]) => ({
    id: responseId,
    object: 'response',
    created_at: createdAt,
    status,
    error: null,
    incomplete_details: null,
    instructions:
      typeof originalBody?.instructions === 'string' ? originalBody.instructions : null,
    max_output_tokens:
      typeof originalBody?.max_output_tokens === 'number' ? originalBody.max_output_tokens : null,
    model: modelName,
    output: outputItems,
    ...(status === 'completed' ? { output_text: accumulatedText } : {}),
    parallel_tool_calls: true,
    temperature: typeof originalBody?.temperature === 'number' ? originalBody.temperature : 1,
    top_p: typeof originalBody?.top_p === 'number' ? originalBody.top_p : 1,
    ...(status === 'completed'
      ? {
          usage: {
            input_tokens: usageInfo.input_tokens,
            input_tokens_details: { cached_tokens: 0 },
            output_tokens: usageInfo.output_tokens,
            output_tokens_details: { reasoning_tokens: 0 },
            total_tokens: usageInfo.total_tokens,
          },
        }
      : {}),
  });

  const ensureStarted = (controller: ReadableStreamDefaultController<Uint8Array>) => {
    if (started) return;
    started = true;
    emit(controller, 'response.created', {
      response: baseResponseSnapshot('in_progress', []),
    });
    emit(controller, 'response.in_progress', {
      response: baseResponseSnapshot('in_progress', []),
    });
  };

  const ensureMessageItem = (controller: ReadableStreamDefaultController<Uint8Array>) => {
    ensureStarted(controller);
    if (messageAdded) return;
    messageAdded = true;
    messageOutputIndex = nextOutputIndex++;
    emit(controller, 'response.output_item.added', {
      output_index: messageOutputIndex,
      item: {
        id: messageItemId,
        type: 'message',
        status: 'in_progress',
        role: 'assistant',
        content: [],
      },
    });
    emit(controller, 'response.content_part.added', {
      item_id: messageItemId,
      output_index: messageOutputIndex,
      content_index: 0,
      part: {
        type: 'output_text',
        text: '',
        annotations: [],
      },
    });
  };

  const finalizeStream = (controller: ReadableStreamDefaultController<Uint8Array>) => {
    if (finished) return;
    finished = true;
    ensureStarted(controller);

    const finalOutput: Array<Record<string, unknown>> = [];

    if (messageAdded || toolCalls.size === 0) {
      if (!messageAdded) {
        ensureMessageItem(controller);
      }
      const textPart = { type: 'output_text', text: accumulatedText, annotations: [] };
      emit(controller, 'response.output_text.done', {
        item_id: messageItemId,
        output_index: messageOutputIndex,
        content_index: 0,
        text: accumulatedText,
      });
      emit(controller, 'response.content_part.done', {
        item_id: messageItemId,
        output_index: messageOutputIndex,
        content_index: 0,
        part: textPart,
      });
      const completedMsg = {
        id: messageItemId,
        type: 'message',
        status: 'completed',
        role: 'assistant',
        content: [textPart],
      };
      emit(controller, 'response.output_item.done', {
        output_index: messageOutputIndex,
        item: completedMsg,
      });
      finalOutput.push(completedMsg);
    }

    for (const tc of toolCalls.values()) {
      emit(controller, 'response.function_call_arguments.done', {
        item_id: tc.itemId,
        output_index: tc.outputIndex,
        arguments: tc.args,
      });
      const completedFc = {
        id: tc.itemId,
        type: 'function_call',
        status: 'completed',
        call_id: tc.callId,
        name: tc.name,
        arguments: tc.args,
      };
      emit(controller, 'response.output_item.done', {
        output_index: tc.outputIndex,
        item: completedFc,
      });
      finalOutput.push(completedFc);
    }

    emit(controller, 'response.completed', {
      response: baseResponseSnapshot('completed', finalOutput),
    });
  };

  const processLines = (
    lines: string[],
    controller: ReadableStreamDefaultController<Uint8Array>
  ) => {
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith(':') || !line.startsWith('data:')) continue;
      const dataStr = line.slice(5).trim();
      if (!dataStr) continue;

      if (dataStr === '[DONE]') {
        finalizeStream(controller);
        continue;
      }

      const parsed = safeJsonParse(dataStr, null) as Record<string, unknown> | null;
      if (!parsed) continue;

      if (parsed.error) {
        const errMsg =
          typeof parsed.error === 'string'
            ? parsed.error
            : typeof (parsed.error as Record<string, unknown>).message === 'string'
              ? String((parsed.error as Record<string, unknown>).message)
              : 'Upstream stream error.';
        emit(controller, 'response.failed', {
          response: {
            ...baseResponseSnapshot('completed', []),
            status: 'failed',
            error: { code: 'upstream_error', message: errMsg },
          },
        });
        continue;
      }

      if (parsed.usage && typeof parsed.usage === 'object') {
        const u = parsed.usage as Record<string, unknown>;
        const inTok = typeof u.prompt_tokens === 'number' ? u.prompt_tokens : usageInfo.input_tokens;
        const outTok =
          typeof u.completion_tokens === 'number' ? u.completion_tokens : usageInfo.output_tokens;
        usageInfo = {
          input_tokens: inTok,
          output_tokens: outTok,
          total_tokens: typeof u.total_tokens === 'number' ? u.total_tokens : inTok + outTok,
        };
      }

      const choices = Array.isArray(parsed.choices) ? parsed.choices : [];
      const choice = choices[0] as Record<string, unknown> | undefined;
      if (!choice) continue;

      const delta = (choice.delta ?? choice.message ?? {}) as Record<string, unknown>;
      const textDelta =
        typeof delta.content === 'string'
          ? delta.content
          : typeof choice.text === 'string'
            ? choice.text
            : '';

      if (textDelta) {
        ensureMessageItem(controller);
        accumulatedText += textDelta;
        emit(controller, 'response.output_text.delta', {
          item_id: messageItemId,
          output_index: messageOutputIndex,
          content_index: 0,
          delta: textDelta,
        });
      }

      if (Array.isArray(delta.tool_calls)) {
        ensureStarted(controller);
        for (const rawTc of delta.tool_calls) {
          if (!rawTc || typeof rawTc !== 'object') continue;
          const tc = rawTc as Record<string, unknown>;
          const tcIdx = typeof tc.index === 'number' ? tc.index : 0;
          const fn = (tc.function ?? {}) as Record<string, unknown>;

          let tracked = toolCalls.get(tcIdx);
          if (!tracked) {
            tracked = {
              outputIndex: nextOutputIndex++,
              itemId: `fc_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`,
              callId:
                typeof tc.id === 'string' ? tc.id : `call_${crypto.randomUUID().slice(0, 12)}`,
              name: typeof fn.name === 'string' ? fn.name : 'tool',
              args: '',
            };
            toolCalls.set(tcIdx, tracked);
            emit(controller, 'response.output_item.added', {
              output_index: tracked.outputIndex,
              item: {
                id: tracked.itemId,
                type: 'function_call',
                status: 'in_progress',
                call_id: tracked.callId,
                name: tracked.name,
                arguments: '',
              },
            });
          }

          if (typeof fn.arguments === 'string' && fn.arguments.length > 0) {
            tracked.args += fn.arguments;
            emit(controller, 'response.function_call_arguments.delta', {
              item_id: tracked.itemId,
              output_index: tracked.outputIndex,
              delta: fn.arguments,
            });
          }
        }
      }
    }
  };

  return new ReadableStream<Uint8Array>({
    start(controller) {
      reader = upstreamBody.getReader();
      ensureStarted(controller);
    },
    async pull(controller) {
      if (!reader) return;
      try {
        const { done, value } = await reader.read();
        if (done) {
          const tail = buffer + decoder.decode();
          buffer = '';
          if (tail.trim()) {
            processLines(tail.split(/\r?\n/), controller);
          }
          finalizeStream(controller);
          controller.close();
          return;
        }
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';
        processLines(lines, controller);
      } catch (err) {
        controller.error(err);
      }
    },
    async cancel(reason) {
      try {
        await reader?.cancel(reason);
      } catch {
        // ignore cancel error
      }
    },
  });
}
