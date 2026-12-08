import { parseModelId } from './model-recognizer';

export type ProxyEndpointPath =
  | '/chat/completions'
  | '/completions'
  | '/embeddings'
  | '/images/generations'
  | '/images/edits';

const REASONING_STRICT_OPENAI_REGEX = /^(?:openai\/)?(?:o[134](?:-|$)|gpt-5(?:-|$))/i;
const LEGACY_O1_REGEX = /^(?:openai\/)?o1-(?:mini|preview)/i;

export function adaptUpstreamPayload(
  body: Record<string, unknown>,
  upstreamModelId: string,
  endpointPath: ProxyEndpointPath
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    ...body,
    model: upstreamModelId,
  };

  if (endpointPath === '/images/generations' || endpointPath === '/images/edits') {
    return payload;
  }

  if (endpointPath === '/embeddings') {
    const cleanEmbeddingPayload: Record<string, unknown> = {
      model: upstreamModelId,
    };
    if (body.input !== undefined) cleanEmbeddingPayload.input = body.input;
    if (body.encoding_format !== undefined) cleanEmbeddingPayload.encoding_format = body.encoding_format;
    if (body.dimensions !== undefined) cleanEmbeddingPayload.dimensions = body.dimensions;
    if (body.user !== undefined) cleanEmbeddingPayload.user = body.user;
    return cleanEmbeddingPayload;
  }

  const parsedTarget = parseModelId(upstreamModelId);
  const isStrictOpenAiReasoning = REASONING_STRICT_OPENAI_REGEX.test(upstreamModelId);
  const isTargetReasoning = parsedTarget.capabilities.includes('reasoning');

  // Non-streaming requests should not include stream_options (causes 400 on several OpenAI-compatible hosts)
  if (payload.stream !== true && 'stream_options' in payload) {
    delete payload.stream_options;
  }

  if (isStrictOpenAiReasoning) {
    // OpenAI o-series / gpt-5 reasoning models expect max_completion_tokens and reject non-1 temperature/top_p
    if (typeof payload.max_tokens === 'number' && payload.max_completion_tokens === undefined) {
      payload.max_completion_tokens = payload.max_tokens;
    }
    delete payload.max_tokens;

    if (typeof payload.temperature === 'number' && payload.temperature !== 1) {
      delete payload.temperature;
    }
    if (typeof payload.top_p === 'number' && payload.top_p !== 1) {
      delete payload.top_p;
    }

    // Legacy o1-mini/o1-preview reject system/developer roles
    if (LEGACY_O1_REGEX.test(upstreamModelId) && Array.isArray(payload.messages)) {
      payload.messages = payload.messages.map((msg) => {
        if (
          msg &&
          typeof msg === 'object' &&
          'role' in msg &&
          (msg.role === 'system' || msg.role === 'developer')
        ) {
          return { ...(msg as Record<string, unknown>), role: 'user' };
        }
        return msg;
      });
    }
  } else {
    // Convert max_completion_tokens -> max_tokens on standard OpenAI-compatible upstreams
    if (typeof payload.max_completion_tokens === 'number' && payload.max_tokens === undefined) {
      payload.max_tokens = payload.max_completion_tokens;
    }
    delete payload.max_completion_tokens;

    // Strip OpenAI reasoning_effort when target model doesn't support it
    if (!isTargetReasoning || parsedTarget.vendor !== 'OpenAI') {
      delete payload.reasoning_effort;
    }

    // Normalize OpenAI 'developer' role to 'system' for generic providers (Groq, DeepSeek, Mistral, Gemini, Ollama)
    if (Array.isArray(payload.messages)) {
      let changedRole = false;
      const mappedMessages = payload.messages.map((msg) => {
        if (msg && typeof msg === 'object' && 'role' in msg && msg.role === 'developer') {
          changedRole = true;
          return { ...(msg as Record<string, unknown>), role: 'system' };
        }
        return msg;
      });
      if (changedRole) {
        payload.messages = mappedMessages;
      }
    }
  }

  return payload;
}

export function isModelNotFoundError(status: number, errorText: string): boolean {
  if (status === 404) return true;
  if (status !== 400 && status !== 422) return false;

  const lower = errorText.toLowerCase();
  if (lower.includes('model_not_found')) return true;
  if (
    lower.includes('model') &&
    (lower.includes('not found') ||
      lower.includes('does not exist') ||
      lower.includes('invalid model') ||
      lower.includes('unknown model') ||
      lower.includes('no such model') ||
      lower.includes('not supported') ||
      lower.includes('decommissioned'))
  ) {
    return true;
  }
  return false;
}

const OPTIONAL_STRIPPABLE_PARAMS = [
  'reasoning_effort',
  'max_completion_tokens',
  'max_tokens',
  'temperature',
  'top_p',
  'frequency_penalty',
  'presence_penalty',
  'stream_options',
  'response_format',
  'parallel_tool_calls',
  'tool_choice',
  'tools',
  'seed',
  'logprobs',
  'top_logprobs',
  'logit_bias',
  'service_tier',
  'store',
  'metadata',
  'prediction',
  'audio',
  'modalities',
  'stop',
  'n',
  'user',
  'quality',
  'style',
  'background',
  'output_format',
  'output_compression',
  'moderation',
  'size',
] as const;

export function stripUnsupportedParamsFromError(
  payload: Record<string, unknown>,
  errorText: string
): { repairedPayload: Record<string, unknown>; removedFields: string[] } | null {
  const lower = errorText.toLowerCase();

  const looksLikeParamError =
    lower.includes('unsupported') ||
    lower.includes('unrecognized') ||
    lower.includes('unknown') ||
    lower.includes('extra inputs') ||
    lower.includes('not permitted') ||
    lower.includes('not allowed') ||
    lower.includes('not supported') ||
    lower.includes('invalid value') ||
    lower.includes('invalid_request_error') ||
    lower.includes('param');

  if (!looksLikeParamError) {
    return null;
  }

  const repaired: Record<string, unknown> = { ...payload };
  const removedFields: string[] = [];

  try {
    const parsedJson = JSON.parse(errorText) as { error?: { param?: unknown } };
    const paramName = typeof parsedJson?.error?.param === 'string' ? parsedJson.error.param : null;
    if (
      paramName &&
      paramName in repaired &&
      (OPTIONAL_STRIPPABLE_PARAMS as readonly string[]).includes(paramName)
    ) {
      if (paramName === 'max_tokens' && repaired.max_completion_tokens === undefined) {
        repaired.max_completion_tokens = repaired.max_tokens;
      } else if (paramName === 'max_completion_tokens' && repaired.max_tokens === undefined) {
        repaired.max_tokens = repaired.max_completion_tokens;
      }
      delete repaired[paramName];
      removedFields.push(paramName);
    }
  } catch {
    // non-JSON error text
  }

  for (const param of OPTIONAL_STRIPPABLE_PARAMS) {
    if (!(param in repaired)) continue;
    if (lower.includes(param)) {
      if (
        param === 'max_tokens' &&
        lower.includes('max_completion_tokens') &&
        repaired.max_completion_tokens === undefined
      ) {
        repaired.max_completion_tokens = repaired.max_tokens;
      }
      delete repaired[param];
      if (!removedFields.includes(param)) {
        removedFields.push(param);
      }
    }
  }

  if (
    (lower.includes('system') || lower.includes('developer')) &&
    lower.includes('role') &&
    Array.isArray(repaired.messages)
  ) {
    let changed = false;
    const updatedMessages = repaired.messages.map((msg) => {
      if (
        msg &&
        typeof msg === 'object' &&
        'role' in msg &&
        (msg.role === 'system' || msg.role === 'developer')
      ) {
        changed = true;
        return { ...(msg as Record<string, unknown>), role: 'user' };
      }
      return msg;
    });
    if (changed) {
      repaired.messages = updatedMessages;
      removedFields.push('messages.system_role');
    }
  }

  if (removedFields.length === 0) {
    return null;
  }

  return { repairedPayload: repaired, removedFields };
}
