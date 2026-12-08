export interface ParsedSseDeltas {
  content: string;
  reasoning: string;
  errorMessage: string | null;
  done: boolean;
}

export interface SseStreamParser {
  push: (chunkText: string) => ParsedSseDeltas;
  finish: (trailingText?: string) => ParsedSseDeltas;
}

export function extractSsePayload(dataStr: string): {
  content: string;
  reasoning: string;
  errorMessage: string | null;
  done: boolean;
} {
  if (dataStr === '[DONE]') {
    return { content: '', reasoning: '', errorMessage: null, done: true };
  }

  try {
    const parsed = JSON.parse(dataStr) as {
      type?: unknown;
      delta?: {
        type?: unknown;
        text?: unknown;
        thinking?: unknown;
      } | string;
      response?: {
        error?: { message?: unknown };
      };
      error?: { message?: unknown } | string;
      choices?: Array<{
        text?: unknown;
        delta?: {
          content?: unknown;
          reasoning_content?: unknown;
          reasoning?: unknown;
        };
        message?: {
          content?: unknown;
          reasoning_content?: unknown;
          reasoning?: unknown;
        };
      }>;
    };

    if (parsed?.error) {
      const msg =
        typeof parsed.error === 'string'
          ? parsed.error
          : typeof parsed.error?.message === 'string'
            ? parsed.error.message
            : 'Upstream stream returned an error event.';
      return { content: '', reasoning: '', errorMessage: msg, done: false };
    }

    // OpenAI Responses API SSE events
    if (parsed?.type === 'response.output_text.delta' && typeof parsed.delta === 'string') {
      return { content: parsed.delta, reasoning: '', errorMessage: null, done: false };
    }
    if (parsed?.type === 'response.reasoning_summary_text.delta' && typeof parsed.delta === 'string') {
      return { content: '', reasoning: parsed.delta, errorMessage: null, done: false };
    }
    if (parsed?.type === 'response.completed') {
      return { content: '', reasoning: '', errorMessage: null, done: true };
    }
    if (parsed?.type === 'response.failed') {
      const msg =
        typeof parsed.response?.error?.message === 'string'
          ? parsed.response.error.message
          : 'Upstream Responses stream failed.';
      return { content: '', reasoning: '', errorMessage: msg, done: true };
    }

    // Anthropic Messages API SSE events
    if (parsed?.type === 'content_block_delta' && parsed.delta && typeof parsed.delta === 'object') {
      if (parsed.delta.type === 'text_delta' && typeof parsed.delta.text === 'string') {
        return { content: parsed.delta.text, reasoning: '', errorMessage: null, done: false };
      }
      if (parsed.delta.type === 'thinking_delta' && typeof parsed.delta.thinking === 'string') {
        return { content: '', reasoning: parsed.delta.thinking, errorMessage: null, done: false };
      }
    }
    if (parsed?.type === 'message_stop') {
      return { content: '', reasoning: '', errorMessage: null, done: true };
    }

    const choice = parsed?.choices?.[0];
    if (!choice) {
      return { content: '', reasoning: '', errorMessage: null, done: false };
    }

    const content =
      typeof choice.delta?.content === 'string'
        ? choice.delta.content
        : typeof choice.text === 'string'
          ? choice.text
          : typeof choice.message?.content === 'string'
            ? choice.message.content
            : '';

    const reasoning =
      typeof choice.delta?.reasoning_content === 'string'
        ? choice.delta.reasoning_content
        : typeof choice.delta?.reasoning === 'string'
          ? choice.delta.reasoning
          : typeof choice.message?.reasoning_content === 'string'
            ? choice.message.reasoning_content
            : typeof choice.message?.reasoning === 'string'
              ? choice.message.reasoning
              : '';

    return { content, reasoning, errorMessage: null, done: false };
  } catch {
    return { content: '', reasoning: '', errorMessage: null, done: false };
  }
}

function processLines(lines: string[]): ParsedSseDeltas {
  let content = '';
  let reasoning = '';
  let errorMessage: string | null = null;
  let done = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith(':')) continue;
    if (!line.startsWith('data:')) continue;

    const dataStr = line.slice(5).trim();
    if (!dataStr) continue;

    const extracted = extractSsePayload(dataStr);
    if (extracted.content) content += extracted.content;
    if (extracted.reasoning) reasoning += extracted.reasoning;
    if (extracted.errorMessage && !errorMessage) errorMessage = extracted.errorMessage;
    if (extracted.done) done = true;
  }

  return { content, reasoning, errorMessage, done };
}

export function createSseStreamParser(): SseStreamParser {
  let buffer = '';

  return {
    push(chunkText: string): ParsedSseDeltas {
      buffer += chunkText;
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      return processLines(lines);
    },
    finish(trailingText: string = ''): ParsedSseDeltas {
      const combined = buffer + trailingText;
      buffer = '';
      if (!combined.trim()) {
        return { content: '', reasoning: '', errorMessage: null, done: false };
      }
      return processLines(combined.split(/\r?\n/));
    },
  };
}
