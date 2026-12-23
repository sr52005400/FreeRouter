import { randomBytes } from 'node:crypto';
import { isModelNotFoundError } from './payload-adapter';

export interface NormalizedFunctionTool {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ToolCallFallbackDecision {
  output: string;
  function_call: string;
  arguments: Record<string, unknown>;
  skipped: boolean;
}

export function extractFunctionTools(payload: Record<string, unknown>): NormalizedFunctionTool[] {
  const result: NormalizedFunctionTool[] = [];
  const seen = new Set<string>();

  const pushTool = (rawName: unknown, rawDesc: unknown, rawParams: unknown) => {
    if (typeof rawName !== 'string') return;
    const name = rawName.trim();
    if (!name || name === 'skip' || seen.has(name)) return;
    seen.add(name);
    result.push({
      name,
      description: typeof rawDesc === 'string' ? rawDesc.trim() : '',
      parameters:
        rawParams && typeof rawParams === 'object' && !Array.isArray(rawParams)
          ? (rawParams as Record<string, unknown>)
          : { type: 'object', properties: {} },
    });
  };

  if (Array.isArray(payload.tools)) {
    for (const entry of payload.tools) {
      if (!entry || typeof entry !== 'object') continue;
      const obj = entry as Record<string, unknown>;
      if (obj.type === 'function' && obj.function && typeof obj.function === 'object') {
        const fn = obj.function as Record<string, unknown>;
        pushTool(fn.name, fn.description, fn.parameters);
      } else if (typeof obj.name === 'string') {
        pushTool(obj.name, obj.description, obj.parameters);
      }
    }
  }

  if (result.length === 0 && Array.isArray(payload.functions)) {
    for (const entry of payload.functions) {
      if (!entry || typeof entry !== 'object') continue;
      const fn = entry as Record<string, unknown>;
      pushTool(fn.name, fn.description, fn.parameters);
    }
  }

  return result;
}

export function shouldTriggerToolCallFallback(
  status: number,
  payload: Record<string, unknown>,
  errorText: string
): boolean {
  if (status !== 400) return false;
  if (payload.tool_choice === 'none') return false;
  if (isModelNotFoundError(status, errorText)) return false;
  return extractFunctionTools(payload).length > 0;
}

export function buildToolCallFallbackSchema(
  tools: NormalizedFunctionTool[]
): Record<string, unknown> {
  const functionNames = tools.map((t) => t.name);
  const enumValues = [...functionNames, 'skip'];

  return {
    type: 'object',
    properties: {
      output: {
        type: 'string',
        description:
          "The assistant's normal text response when function_call is 'skip', or a brief message accompanying the tool call.",
      },
      function_call: {
        type: 'string',
        enum: enumValues,
        description:
          "Select one of the given function names to invoke, or 'skip' to call no tool.",
      },
      arguments: {
        type: 'object',
        description:
          "Arguments object matching the selected function's JSON parameter schema. Use {} when function_call is 'skip'.",
      },
    },
    required: ['output', 'function_call'],
    additionalProperties: false,
  };
}

function sanitizeMessagesForToollessFallback(rawMessages: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(rawMessages)) return [];
  const cleaned: Array<Record<string, unknown>> = [];

  for (const raw of rawMessages) {
    if (!raw || typeof raw !== 'object') continue;
    const msg = raw as Record<string, unknown>;
    const role = typeof msg.role === 'string' ? msg.role : 'user';

    if (role === 'tool' || role === 'function') {
      const toolName =
        typeof msg.name === 'string' && msg.name.trim()
          ? msg.name.trim()
          : typeof msg.tool_call_id === 'string'
            ? msg.tool_call_id
            : 'tool';
      const contentText =
        typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content ?? '');
      cleaned.push({
        role: 'user',
        content: `[Tool result from ${toolName}]: ${contentText}`,
      });
      continue;
    }

    if (role === 'assistant' && Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) {
      const existingText =
        typeof msg.content === 'string'
          ? msg.content
          : '';
      const callSummaries = msg.tool_calls
        .map((tc) => {
          if (!tc || typeof tc !== 'object') return '';
          const fn = (tc as Record<string, unknown>).function as Record<string, unknown> | undefined;
          if (!fn || typeof fn.name !== 'string') return '';
          const args = typeof fn.arguments === 'string' ? fn.arguments : JSON.stringify(fn.arguments ?? {});
          return `[Called function ${fn.name}(${args})]`;
        })
        .filter(Boolean)
        .join('\n');
      cleaned.push({
        role: 'assistant',
        content: [existingText, callSummaries].filter(Boolean).join('\n'),
      });
      continue;
    }

    const copy: Record<string, unknown> = { ...msg };
    delete copy.tool_calls;
    delete copy.tool_call_id;
    delete copy.function_call;
    cleaned.push(copy);
  }

  return cleaned;
}

export function buildToolCallFallbackPayload(
  payload: Record<string, unknown>,
  tools: NormalizedFunctionTool[],
  mode: 'json_schema' | 'json_object' = 'json_schema'
): Record<string, unknown> {
  const schema = buildToolCallFallbackSchema(tools);
  const fnNames = tools.map((t) => t.name);

  const toolSpecLines = tools.map((tool) => {
    const desc = tool.description ? ` — ${tool.description}` : '';
    return `- ${tool.name}${desc}\n  parameters: ${JSON.stringify(tool.parameters)}`;
  });

  const instruction = [
    'You must decide whether to call one of the available functions or respond directly without calling any tool.',
    'Respond ONLY with a single valid JSON object matching this schema:',
    JSON.stringify(schema),
    '',
    'Rules:',
    `- Set "function_call" to one of: ${JSON.stringify([...fnNames, 'skip'])}.`,
    '- Choose "skip" if no tool is needed, and put your complete reply in "output".',
    '- If calling a tool, set "function_call" to its exact name and pass its required parameters in "arguments".',
    '',
    'Available functions:',
    ...toolSpecLines,
  ].join('\n');

  const fallbackPayload: Record<string, unknown> = { ...payload };
  delete fallbackPayload.tools;
  delete fallbackPayload.tool_choice;
  delete fallbackPayload.parallel_tool_calls;
  delete fallbackPayload.functions;
  delete fallbackPayload.function_call;
  delete fallbackPayload.stream_options;

  fallbackPayload.stream = false;
  fallbackPayload.response_format =
    mode === 'json_schema'
      ? {
          type: 'json_schema',
          json_schema: {
            name: 'tool_call_fallback',
            strict: false,
            schema,
          },
        }
      : { type: 'json_object' };

  const messages = sanitizeMessagesForToollessFallback(payload.messages);
  fallbackPayload.messages = [
    { role: 'system', content: instruction },
    ...messages,
  ];

  return fallbackPayload;
}

function extractRawJsonCandidate(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  const candidates: string[] = [];
  if (trimmed) candidates.push(trimmed);

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced?.[1]) candidates.unshift(fenced[1].trim());

  const braced = trimmed.match(/\{[\s\S]*\}/);
  if (braced?.[0]) candidates.push(braced[0].trim());

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // try next candidate
    }
  }
  return null;
}

export function parseToolCallFallbackDecision(
  rawAssistantContent: string,
  allowedToolNames: string[]
): ToolCallFallbackDecision {
  const allowedSet = new Set(allowedToolNames);
  const parsed = extractRawJsonCandidate(rawAssistantContent);

  if (!parsed) {
    return {
      output: rawAssistantContent,
      function_call: 'skip',
      arguments: {},
      skipped: true,
    };
  }

  const output = typeof parsed.output === 'string' ? parsed.output : '';
  const requestedFn =
    typeof parsed.function_call === 'string' ? parsed.function_call.trim() : 'skip';

  if (requestedFn === 'skip' || !allowedSet.has(requestedFn)) {
    return {
      output,
      function_call: 'skip',
      arguments: {},
      skipped: true,
    };
  }

  let argsObj: Record<string, unknown> = {};
  if (parsed.arguments && typeof parsed.arguments === 'object' && !Array.isArray(parsed.arguments)) {
    argsObj = parsed.arguments as Record<string, unknown>;
  } else if (typeof parsed.arguments === 'string' && parsed.arguments.trim()) {
    try {
      const parsedArgs = JSON.parse(parsed.arguments) as unknown;
      if (parsedArgs && typeof parsedArgs === 'object' && !Array.isArray(parsedArgs)) {
        argsObj = parsedArgs as Record<string, unknown>;
      }
    } catch {
      argsObj = {};
    }
  }

  return {
    output,
    function_call: requestedFn,
    arguments: argsObj,
    skipped: false,
  };
}

export function buildChatCompletionFromToolFallback(
  decision: ToolCallFallbackDecision,
  model: string,
  originalCompletion?: Record<string, unknown>
): Record<string, unknown> {
  const id =
    typeof originalCompletion?.id === 'string'
      ? originalCompletion.id
      : `chatcmpl-tc-fallback-${randomBytes(6).toString('hex')}`;
  const created =
    typeof originalCompletion?.created === 'number'
      ? originalCompletion.created
      : Math.floor(Date.now() / 1000);
  const usage =
    originalCompletion?.usage && typeof originalCompletion.usage === 'object'
      ? originalCompletion.usage
      : { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };

  if (decision.skipped) {
    return {
      id,
      object: 'chat.completion',
      created,
      model,
      choices: [
        {
          index: 0,
          message: {
            role: 'assistant',
            content: decision.output,
          },
          finish_reason: 'stop',
        },
      ],
      usage,
    };
  }

  const callId = `call_${randomBytes(8).toString('hex')}`;
  return {
    id,
    object: 'chat.completion',
    created,
    model,
    choices: [
      {
        index: 0,
        message: {
          role: 'assistant',
          content: decision.output || null,
          tool_calls: [
            {
              id: callId,
              type: 'function',
              function: {
                name: decision.function_call,
                arguments: JSON.stringify(decision.arguments),
              },
            },
          ],
        },
        finish_reason: 'tool_calls',
      },
    ],
    usage,
  };
}

export function extractAssistantTextFromChatJson(chatJson: Record<string, unknown>): string {
  const choices = Array.isArray(chatJson.choices) ? chatJson.choices : [];
  const first = choices[0] && typeof choices[0] === 'object' ? (choices[0] as Record<string, unknown>) : null;
  const message = first?.message && typeof first.message === 'object' ? (first.message as Record<string, unknown>) : null;
  if (typeof message?.content === 'string') return message.content;
  return '';
}

export function buildChatSseStreamFromCompletion(
  chatJson: Record<string, unknown>
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const id = typeof chatJson.id === 'string' ? chatJson.id : `chatcmpl-tc-${randomBytes(4).toString('hex')}`;
  const created = typeof chatJson.created === 'number' ? chatJson.created : Math.floor(Date.now() / 1000);
  const model = typeof chatJson.model === 'string' ? chatJson.model : 'unknown';
  const choices = Array.isArray(chatJson.choices) ? chatJson.choices : [];
  const first = choices[0] && typeof choices[0] === 'object' ? (choices[0] as Record<string, unknown>) : {};
  const message = first.message && typeof first.message === 'object' ? (first.message as Record<string, unknown>) : {};
  const finishReason = typeof first.finish_reason === 'string' ? first.finish_reason : 'stop';

  return new ReadableStream<Uint8Array>({
    start(controller) {
      const delta: Record<string, unknown> = { role: 'assistant' };
      if (typeof message.content === 'string') {
        delta.content = message.content;
      }
      if (Array.isArray(message.tool_calls) && message.tool_calls.length > 0) {
        delta.tool_calls = message.tool_calls.map((tc, index) => ({
          index,
          ...(tc as Record<string, unknown>),
        }));
      }

      const chunk1 = {
        id,
        object: 'chat.completion.chunk',
        created,
        model,
        choices: [{ index: 0, delta, finish_reason: null }],
      };
      const chunk2 = {
        id,
        object: 'chat.completion.chunk',
        created,
        model,
        choices: [{ index: 0, delta: {}, finish_reason: finishReason }],
      };

      controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk1)}\n\n`));
      controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk2)}\n\n`));
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    },
  });
}
