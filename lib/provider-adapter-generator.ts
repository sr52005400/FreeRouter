import { GoogleGenAI } from '@google/genai';
import { CODE_PLACEHOLDERS } from './code-adapter-meta';
import { validateCodeAdapterSource } from './code-adapter';
import { containsControlChars } from './security';
import { crawlUrlWithPlaywright, duckDuckGoSearch } from './web-tools';
import type { GroundedSource } from './types';

export const ADAPTER_GENERATOR_MODEL_ID = 'gemini-3.5-flash-lite';
const MAX_TOOL_TURNS = 6;

export type { GroundedSource };

export interface GeneratedAdapterSuccess {
  ok: true;
  code: string;
  packages: string[];
  suggestedModels: string[];
  baseUrl: string;
  summary: string;
  sources: GroundedSource[];
  model: string;
}

export interface GeneratedAdapterError {
  ok: false;
  statusCode: number;
  error: string;
}

export type GeneratedAdapterResult = GeneratedAdapterSuccess | GeneratedAdapterError;

interface RawGeneratedPayload {
  code?: unknown;
  suggestedModels?: unknown;
  baseUrl?: unknown;
  summary?: unknown;
}

const GENERATOR_TOOLS = [
  {
    type: 'function' as const,
    name: 'duckduckgo_search',
    description:
      'Search the web with DuckDuckGo to find an AI provider’s official Node.js/JavaScript NPM SDK, API documentation, authentication headers, endpoints, and current model IDs.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Concise search query (e.g. "anthropic sdk npm messages api").',
        },
        max_results: {
          type: 'number',
          description: 'Maximum results to return (1 to 10, default 6).',
        },
      },
      required: ['query'],
    },
  },
  {
    type: 'function' as const,
    name: 'crawl_page',
    description:
      'Crawl and render a web page using headless Playwright Chromium to extract readable text, title, and links. Works on official docs, npmjs.com package pages, and https://registry.npmjs.org JSON endpoints.',
    parameters: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'Full HTTP/HTTPS URL to crawl.',
        },
        max_chars: {
          type: 'number',
          description: 'Maximum text characters to return (500 to 24000, default 12000).',
        },
      },
      required: ['url'],
    },
  },
];

const SYSTEM_INSTRUCTION = [
  'You are an expert JavaScript SDK integration engineer for FreeRouter.',
  'You have two tools: `duckduckgo_search` (DuckDuckGo web search) and `crawl_page` (headless Playwright crawler).',
  'Use `duckduckgo_search` and `crawl_page` to verify the requested AI API provider’s official Node.js/JavaScript NPM SDK package name, imports, request format, authentication header, base URL, and current model IDs.',
  'Tip: if DuckDuckGo returns a bot challenge or sparse results, use `crawl_page` directly on the official docs URL, `https://www.npmjs.com/package/<pkg>`, or `https://registry.npmjs.org/-/v1/search?text=<provider>+sdk&size=5`.',
  'Generate a concise, production-ready JavaScript adapter snippet that uses any needed NPM package(s) via standard single-line ES imports (e.g., `import Anthropic from "@anthropic-ai/sdk";`) OR `$fetch` if the API is cleaner over REST.',
  'All valid NPM registry packages are available (do NOT restrict yourself to a small subset).',
  'Always use FreeRouter placeholders instead of hardcoding credentials or user prompts:',
  ...CODE_PLACEHOLDERS.map((p) => `- ${p.name}: ${p.description} (e.g. ${p.example})`),
  'Runtime contract:',
  '- Top-level `await` and top-level `return` are supported (your snippet runs inside an async wrapper).',
  '- Use single-line static `import` statements only (no dynamic `import()`, no `require(variable)`, no side-effect `import "pkg"`).',
  '- Never access `process`, `global`, `globalThis`, `eval`, `new Function`, `__proto__`, `constructor`, `prototype`, `child_process`, or `node:*` built-ins.',
  '- Prefer passing `$apiKey` for authentication, `$baseUrl` when optional custom endpoints apply, `$model` for the model ID, `$prompt` for message arrays or `$input` for single-prompt calls, `$system` for system instructions, `$tools`/`$toolChoice` when supported, `$temperature`/`$maxTokens`/`$topP`/`$responseFormat`/`$stop` conditionally when defined, and `$stream` when streaming is supported.',
  '- Return either a plain string, an OpenAI chat completion JSON object, an async iterable yielding text chunks/objects, or a standard `Response` returned by `$fetch(...)`.',
  'When finished researching, respond ONLY with a valid JSON object matching this exact structure (no extra prose):',
  '{',
  '  "summary": "1-sentence summary of the generated adapter and NPM package used.",',
  '  "baseUrl": "Default HTTPS API base URL if applicable, or empty string.",',
  '  "suggestedModels": ["model-id-1", "model-id-2"],',
  '  "code": "// JavaScript adapter code using imports and $placeholders"',
  '}',
].join('\n');

type InteractionStep = {
  type: string;
  id?: string;
  name?: string;
  arguments?: Record<string, unknown>;
  content?: Array<{ type: string; text?: string }>;
};

type InteractionResult = {
  output_text?: string;
  steps?: InteractionStep[];
};

function extractAllOutputText(interaction: InteractionResult): string {
  if (typeof interaction.output_text === 'string' && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }
  let combined = '';
  for (const step of interaction.steps ?? []) {
    if (step.type === 'model_output' && Array.isArray(step.content)) {
      for (const block of step.content) {
        if (block.type === 'text' && typeof block.text === 'string') {
          combined += block.text;
        }
      }
    }
  }
  return combined.trim();
}

function parseGeneratedJson(rawText: string): RawGeneratedPayload | null {
  const candidates: string[] = [];
  const trimmed = rawText.trim();
  if (trimmed) candidates.push(trimmed);

  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fencedMatch?.[1]) candidates.unshift(fencedMatch[1].trim());

  const objectMatch = trimmed.match(/\{[\s\S]*\}/);
  if (objectMatch?.[0]) candidates.push(objectMatch[0].trim());

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as RawGeneratedPayload;
      }
    } catch {
      // try next candidate
    }
  }
  return null;
}

function sanitizeSuggestedModels(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const models: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const clean = item.trim();
    if (!clean || clean.length > 160 || containsControlChars(clean)) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    models.push(clean);
    if (models.length >= 12) break;
  }
  return models;
}

function sanitizeBaseUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const clean = raw.trim();
  if (!clean || !/^https:\/\//i.test(clean) || containsControlChars(clean) || clean.length > 300) {
    return '';
  }
  return clean;
}

function recordSource(sources: GroundedSource[], seen: Set<string>, url: string, title?: string) {
  if (!url || !/^https?:\/\//i.test(url) || seen.has(url)) return;
  seen.add(url);
  sources.push({
    url,
    title: title && title.trim() ? title.trim().slice(0, 120) : undefined,
  });
}

async function runToolCall(
  call: { name?: string; arguments?: Record<string, unknown> },
  sources: GroundedSource[],
  seenUrls: Set<string>
): Promise<unknown> {
  const args = call.arguments && typeof call.arguments === 'object' ? call.arguments : {};

  if (call.name === 'duckduckgo_search') {
    const query = typeof args.query === 'string' ? args.query : '';
    const maxResults = typeof args.max_results === 'number' ? args.max_results : 6;
    const res = await duckDuckGoSearch(query, maxResults);
    for (const item of res.results) {
      recordSource(sources, seenUrls, item.url, item.title);
    }
    return res;
  }

  if (call.name === 'crawl_page') {
    const url = typeof args.url === 'string' ? args.url : '';
    const maxChars = typeof args.max_chars === 'number' ? args.max_chars : 12_000;
    const res = await crawlUrlWithPlaywright(url, { maxChars });
    if (res.ok && res.url) {
      recordSource(sources, seenUrls, res.url, res.title);
    }
    return res;
  }

  return { ok: false, error: `Unknown tool: ${call.name ?? 'unnamed'}` };
}

export async function generateProviderAdapterWithGemini(params: {
  providerDescription: string;
  baseUrl?: string;
  models?: string[];
  apiKeyOverride?: string;
}): Promise<GeneratedAdapterResult> {
  const description = params.providerDescription.trim();
  if (description.length < 2) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Please state which API provider you want to connect (at least 2 characters).',
    };
  }
  if (description.length > 1500) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Provider description must be 1,500 characters or fewer.',
    };
  }
  if (containsControlChars(description)) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Provider description contains invalid control characters.',
    };
  }

  const geminiKey = params.apiKeyOverride ?? process.env.GEMINI_API_KEY?.trim();
  if (!geminiKey) {
    return {
      ok: false,
      statusCode: 503,
      error: 'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to generate adapters.',
    };
  }

  const ai = new GoogleGenAI({
    apiKey: geminiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const extraContext: string[] = [`API Provider: ${description}`];
  if (params.baseUrl?.trim()) {
    extraContext.push(`User-specified Base URL: ${params.baseUrl.trim()}`);
  }
  if (params.models && params.models.length > 0) {
    extraContext.push(`Target Model IDs: ${params.models.slice(0, 12).join(', ')}`);
  }

  const sources: GroundedSource[] = [];
  const seenUrls = new Set<string>();

  const runToolLoop = async (initialPrompt: string): Promise<string> => {
    const history: unknown[] = [
      {
        type: 'user_input',
        content: [{ type: 'text', text: initialPrompt }],
      },
    ];

    let lastText = '';
    for (let turn = 0; turn < MAX_TOOL_TURNS; turn++) {
      const interaction = (await ai.interactions.create({
        model: ADAPTER_GENERATOR_MODEL_ID,
        system_instruction: SYSTEM_INSTRUCTION,
        input: history as Parameters<typeof ai.interactions.create>[0]['input'],
        tools: GENERATOR_TOOLS,
        store: false,
      })) as unknown as InteractionResult;

      const steps = Array.isArray(interaction.steps) ? interaction.steps : [];
      history.push(...steps);

      const functionCalls = steps.filter(
        (step): step is InteractionStep & { id: string; name: string } =>
          step.type === 'function_call' && typeof step.id === 'string' && typeof step.name === 'string'
      );

      if (functionCalls.length === 0) {
        lastText = extractAllOutputText(interaction);
        return lastText;
      }

      const resultSteps = await Promise.all(
        functionCalls.map(async (call) => {
          const output = await runToolCall(call, sources, seenUrls);
          return {
            type: 'function_result' as const,
            call_id: call.id,
            name: call.name,
            result: JSON.stringify(output),
          };
        })
      );

      history.push(...resultSteps);
    }

    // Final synthesis turn without tools so the model always returns structured JSON
    history.push({
      type: 'user_input',
      content: [
        {
          type: 'text',
          text: 'Stop searching and output ONLY the final JSON object { "summary", "baseUrl", "suggestedModels", "code" } using what you have learned.',
        },
      ],
    });
    const finalInteraction = (await ai.interactions.create({
      model: ADAPTER_GENERATOR_MODEL_ID,
      system_instruction: SYSTEM_INSTRUCTION,
      input: history as Parameters<typeof ai.interactions.create>[0]['input'],
      store: false,
    })) as unknown as InteractionResult;
    return extractAllOutputText(finalInteraction);
  };

  try {
    const firstText = await runToolLoop(
      `${extraContext.join('\n')}\n\nUse duckduckgo_search (and crawl_page if needed) to verify this provider's official JavaScript/Node.js NPM SDK and API specification, then output the FreeRouter JS adapter JSON.`
    );

    let parsed = parseGeneratedJson(firstText);
    if (!parsed || typeof parsed.code !== 'string') {
      return {
        ok: false,
        statusCode: 502,
        error: 'Gemini returned an unexpected format instead of adapter code JSON. Please try again with a clearer provider name.',
      };
    }

    let validation = validateCodeAdapterSource(parsed.code);

    // One repair attempt if the generated snippet tripped a syntax or sandbox rule
    if (!validation.ok) {
      const repairInteraction = (await ai.interactions.create({
        model: ADAPTER_GENERATOR_MODEL_ID,
        system_instruction: SYSTEM_INSTRUCTION,
        input: [
          ...extraContext,
          '',
          `The previous generated adapter failed validation with this error: ${validation.error}`,
          '',
          'Previous code:',
          '```javascript',
          parsed.code,
          '```',
          '',
          'Fix the error while preserving the exact provider integration and placeholders, and respond ONLY with the JSON object.',
        ].join('\n'),
        store: false,
      })) as unknown as InteractionResult;
      const repairedParsed = parseGeneratedJson(extractAllOutputText(repairInteraction));
      if (repairedParsed && typeof repairedParsed.code === 'string') {
        parsed = repairedParsed;
        validation = validateCodeAdapterSource(parsed.code);
      }
    }

    if (!validation.ok) {
      return {
        ok: false,
        statusCode: 422,
        error: `Generated adapter failed validation: ${validation.error}`,
      };
    }

    const summary =
      typeof parsed.summary === 'string' && parsed.summary.trim()
        ? parsed.summary.trim().slice(0, 320)
        : `Generated adapter for ${description}${
            validation.packages.length > 0 ? ` using ${validation.packages.join(', ')}` : ' using $fetch'
          }.`;

    return {
      ok: true,
      code: validation.normalizedCode,
      packages: validation.packages,
      suggestedModels: sanitizeSuggestedModels(parsed.suggestedModels),
      baseUrl: sanitizeBaseUrl(parsed.baseUrl),
      summary,
      sources: sources.slice(0, 8),
      model: ADAPTER_GENERATOR_MODEL_ID,
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Failed to generate adapter code.';
    const lower = rawMsg.toLowerCase();
    const statusCode = lower.includes('api key') || lower.includes('permission')
      ? 403
      : lower.includes('429') || lower.includes('quota') || lower.includes('resource_exhausted')
        ? 429
        : 502;
    return {
      ok: false,
      statusCode,
      error: rawMsg.slice(0, 300),
    };
  }
}
