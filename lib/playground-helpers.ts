import type { LiveApiModelEntry } from './models-list';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  resolvedModel?: string | null;
  latencyMs?: string | null;
}

export interface ChatThread {
  id: string;
  title: string;
  model: string;
  messages: ChatMessage[];
  updatedAt: number;
}

export type PlaygroundProtocol = 'chat' | 'responses' | 'anthropic';

export const PROTOCOL_CONFIG: Record<
  PlaygroundProtocol,
  { label: string; shortLabel: string; endpointPath: string }
> = {
  chat: {
    label: 'Chat Completions',
    shortLabel: 'Chat',
    endpointPath: '/api/v1/chat/completions',
  },
  responses: {
    label: 'Responses API',
    shortLabel: 'Responses',
    endpointPath: '/api/v1/responses',
  },
  anthropic: {
    label: 'Messages API',
    shortLabel: 'Messages',
    endpointPath: '/api/v1/messages',
  },
};

export interface SavedPreset {
  id: string;
  title: string;
  model: string;
  systemPrompt: string;
  temperature: number;
  maxTokens: number;
}

export const STARTER_PROMPTS = [
  {
    title: 'Explain a technical concept',
    subtitle: 'How AES-256-GCM keeps API keys sealed',
    prompt: 'Explain how AES-256-GCM protects API keys at rest in three clear bullet points.',
  },
  {
    title: 'Write clean TypeScript',
    subtitle: 'HTTP 429 retry helper with backoff',
    prompt: 'Write a concise TypeScript helper that retries HTTP 429 responses using Retry-After.',
  },
  {
    title: 'Compare architectures',
    subtitle: 'SSE streaming vs buffered JSON responses',
    prompt: 'Compare Server-Sent Events streaming and standard JSON responses for LLM gateways.',
  },
  {
    title: 'Debug or refactor code',
    subtitle: 'Review an async request pipeline',
    prompt: 'What are the most common bugs when proxying streaming responses in Next.js API routes?',
  },
] as const;

export const THREADS_STORAGE_KEY = 'freerouter.playground.threads.v1';

export function createThread(model: string): ChatThread {
  return {
    id: `chat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: 'New chat',
    model,
    messages: [],
    updatedAt: Date.now(),
  };
}

export function createMessageId(prefix: 'u' | 'a' | 'preset'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

export interface BuildPlaygroundPayloadInput {
  model: string;
  systemPrompt: string;
  temperature: number;
  maxTokens: number | '';
  streamEnabled: boolean;
  messages: Pick<ChatMessage, 'role' | 'content'>[];
  protocol: PlaygroundProtocol;
}

export function buildRequestPayload({
  model,
  systemPrompt,
  temperature,
  maxTokens,
  streamEnabled,
  messages,
  protocol,
}: BuildPlaygroundPayloadInput): Record<string, unknown> {
  const trimmedModel = model.trim() || 'gpt-4o-mini';
  const sys = systemPrompt.trim();
  const wireMessages = messages.map((m) => ({ role: m.role, content: m.content }));

  if (protocol === 'responses') {
    return {
      model: trimmedModel,
      ...(sys ? { instructions: sys } : {}),
      input: wireMessages,
      temperature,
      ...(typeof maxTokens === 'number' && maxTokens > 0
        ? { max_output_tokens: maxTokens }
        : {}),
      stream: streamEnabled,
    };
  }

  if (protocol === 'anthropic') {
    return {
      model: trimmedModel,
      ...(sys ? { system: sys } : {}),
      messages: wireMessages,
      max_tokens: typeof maxTokens === 'number' && maxTokens > 0 ? maxTokens : 1024,
      temperature,
      stream: streamEnabled,
    };
  }

  return {
    model: trimmedModel,
    messages: [
      ...(sys ? [{ role: 'system', content: sys }] : []),
      ...wireMessages,
    ],
    temperature,
    ...(typeof maxTokens === 'number' && maxTokens > 0 ? { max_tokens: maxTokens } : {}),
    stream: streamEnabled,
  };
}

export function extractNonStreamResponse(
  data: Record<string, unknown>,
  protocol: PlaygroundProtocol
): { content: string; reasoning?: string } {
  if (protocol === 'responses') {
    if (typeof data.output_text === 'string' && data.output_text.length > 0) {
      return { content: data.output_text };
    }
    if (Array.isArray(data.output)) {
      const text = data.output
        .flatMap((item) => {
          if (!item || typeof item !== 'object') return [];
          const content = (item as { content?: unknown }).content;
          return Array.isArray(content) ? content : [];
        })
        .map((part) =>
          part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string'
            ? (part as { text: string }).text
            : ''
        )
        .filter(Boolean)
        .join('\n');
      if (text) return { content: text };
    }
    return { content: JSON.stringify(data, null, 2) };
  }

  if (protocol === 'anthropic') {
    if (Array.isArray(data.content)) {
      const texts: string[] = [];
      const thoughts: string[] = [];
      for (const block of data.content) {
        if (!block || typeof block !== 'object') continue;
        const b = block as { type?: unknown; text?: unknown; thinking?: unknown };
        if (b.type === 'text' && typeof b.text === 'string') texts.push(b.text);
        if (b.type === 'thinking' && typeof b.thinking === 'string') thoughts.push(b.thinking);
      }
      return {
        content: texts.join('\n\n') || JSON.stringify(data, null, 2),
        reasoning: thoughts.join('\n\n') || undefined,
      };
    }
    return { content: JSON.stringify(data, null, 2) };
  }

  const choices = Array.isArray(data.choices) ? data.choices : [];
  const first = (choices[0] ?? {}) as {
    message?: { content?: string; reasoning_content?: string };
  };
  return {
    content: first.message?.content ?? JSON.stringify(data, null, 2),
    reasoning: first.message?.reasoning_content,
  };
}

export function buildSampleCurl(
  params: Omit<BuildPlaygroundPayloadInput, 'messages'> & {
    baseApiUrl: string;
    messages: ChatMessage[];
    userInput: string;
  }
): string {
  const { baseApiUrl, protocol, messages, userInput, ...payloadRest } = params;
  const curlTargetUrl =
    protocol === 'anthropic'
      ? `${baseApiUrl}/messages`
      : protocol === 'responses'
        ? `${baseApiUrl}/responses`
        : `${baseApiUrl}/chat/completions`;

  const effectiveMessages =
    messages.length > 0
      ? messages
      : [{ role: 'user' as const, content: userInput.trim() || 'Hello!' }];

  const payload = buildRequestPayload({
    ...payloadRest,
    messages: effectiveMessages,
    protocol,
  });

  return `curl -X POST "${curlTargetUrl}" \\
  -H "Content-Type: application/json" \\
  ${protocol === 'anthropic' ? `-H "anthropic-version: 2023-06-01" \\\n  ` : ''}-d '${JSON.stringify(
    payload,
    null,
    2
  )}'`;
}

export function filterPlaygroundModels(
  liveModels: LiveApiModelEntry[],
  filter: string
): LiveApiModelEntry[] {
  const q = filter.trim().toLowerCase();
  if (!q) return liveModels;
  return liveModels.filter(
    (entry) =>
      entry.id.toLowerCase().includes(q) ||
      entry.freerouter.vendor.toLowerCase().includes(q) ||
      entry.freerouter.merged_models.some((m) => m.toLowerCase().includes(q))
  );
}
