import { GoogleGenAI } from '@google/genai';
import { CODE_PLACEHOLDERS } from './code-adapter-meta';
import { validateCodeAdapterSource } from './code-adapter';
import { containsControlChars } from './security';

export const ADAPTER_GENERATOR_MODEL_ID = 'gemini-4-hydrogen';

export interface GroundedSource {
  url: string;
  title?: string;
}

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

const SYSTEM_INSTRUCTION = [
  'You are an expert JavaScript SDK integration engineer for FreeRouter.',
  'Use Google Search to verify the requested AI API provider’s official Node.js/JavaScript NPM SDK package name, imports, request format, authentication header, base URL, and current model IDs.',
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
  'Respond ONLY with a valid JSON object matching this exact structure (no extra prose):',
  '{',
  '  "summary": "1-sentence summary of the generated adapter and NPM package used.",',
  '  "baseUrl": "Default HTTPS API base URL if applicable, or empty string.",',
  '  "suggestedModels": ["model-id-1", "model-id-2"],',
  '  "code": "// JavaScript adapter code using imports and $placeholders"',
  '}',
].join('\n');

function extractAllOutputText(interaction: {
  output_text?: string;
  steps?: Array<{ type: string; content?: Array<{ type: string; text?: string }> }>;
}): string {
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

function extractGroundedSources(interaction: {
  steps?: Array<{
    type: string;
    content?: Array<{
      type: string;
      annotations?: Array<{ type: string; url?: string; title?: string }>;
    }>;
  }>;
}): GroundedSource[] {
  const seen = new Set<string>();
  const sources: GroundedSource[] = [];
  for (const step of interaction.steps ?? []) {
    if (step.type !== 'model_output' || !Array.isArray(step.content)) continue;
    for (const block of step.content) {
      if (block.type !== 'text' || !Array.isArray(block.annotations)) continue;
      for (const ann of block.annotations) {
        if (ann.type === 'url_citation' && typeof ann.url === 'string' && /^https?:\/\//i.test(ann.url)) {
          if (!seen.has(ann.url)) {
            seen.add(ann.url);
            sources.push({
              url: ann.url,
              title: typeof ann.title === 'string' && ann.title.trim() ? ann.title.trim() : undefined,
            });
          }
        }
      }
    }
  }
  return sources.slice(0, 8);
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

  const requestAdapter = async (promptText: string) => {
    const interaction = await ai.interactions.create({
      model: ADAPTER_GENERATOR_MODEL_ID,
      system_instruction: SYSTEM_INSTRUCTION,
      input: promptText,
      tools: [{ type: 'google_search' }],
      store: false,
    });
    return {
      text: extractAllOutputText(interaction as Parameters<typeof extractAllOutputText>[0]),
      sources: extractGroundedSources(interaction as Parameters<typeof extractGroundedSources>[0]),
    };
  };

  try {
    let first = await requestAdapter(
      `${extraContext.join('\n')}\n\nSearch for this provider's latest official JavaScript/Node.js NPM SDK and API specification, then generate the FreeRouter JS adapter JSON.`
    );

    let parsed = parseGeneratedJson(first.text);
    if (!parsed || typeof parsed.code !== 'string') {
      return {
        ok: false,
        statusCode: 502,
        error: 'Gemini returned an unexpected format instead of adapter code JSON. Please try again with a clearer provider name.',
      };
    }

    let validation = validateCodeAdapterSource(parsed.code);
    let combinedSources = [...first.sources];

    // One repair attempt if the generated snippet tripped a syntax or sandbox rule
    if (!validation.ok) {
      const repair = await requestAdapter(
        [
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
        ].join('\n')
      );
      const seenUrls = new Set(combinedSources.map((s) => s.url));
      for (const s of repair.sources) {
        if (!seenUrls.has(s.url)) {
          seenUrls.add(s.url);
          combinedSources.push(s);
        }
      }
      const repairedParsed = parseGeneratedJson(repair.text);
      if (repairedParsed && typeof repairedParsed.code === 'string') {
        parsed = repairedParsed;
        first = repair;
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
      sources: combinedSources.slice(0, 8),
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
