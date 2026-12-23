import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import ModuleApi from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import vm from 'node:vm';
import {
  CODE_ADAPTER_TEMPLATES,
  CODE_DEFAULT_BASE_URL,
  CODE_PLACEHOLDERS,
  MAX_CODE_ADAPTER_BYTES,
  SUGGESTED_CODE_PACKAGES,
  analyzeCodeAdapterSource,
  getBaseNpmPackageName,
  isValidNpmPackageSpecifier,
  type CodeAdapterTemplate,
  type CodePlaceholderDoc,
  type ProviderType,
} from './code-adapter-meta';
import { redactSensitiveTokens, containsControlChars } from './security';
import { assertSafeOutboundUrl } from './url-safety';

export {
  CODE_ADAPTER_TEMPLATES,
  CODE_DEFAULT_BASE_URL,
  CODE_PLACEHOLDERS,
  MAX_CODE_ADAPTER_BYTES,
  SUGGESTED_CODE_PACKAGES,
  getBaseNpmPackageName,
  isValidNpmPackageSpecifier,
  type CodeAdapterTemplate,
  type CodePlaceholderDoc,
  type ProviderType,
};

const execFileAsync = promisify(execFile);

export const CODE_EXECUTION_TIMEOUT_MS = 120_000;
export const CODE_NO_KEY_SENTINEL = '__FREEROUTER_CODE_NO_KEY__';
const NPM_INSTALL_TIMEOUT_MS = 90_000;
const NPM_CACHE_DIR = path.join(os.tmpdir(), 'freerouter-npm-cache');

const inFlightInstalls = new Map<string, Promise<void>>();

export interface CodeValidationResult {
  ok: true;
  packages: string[];
  normalizedCode: string;
}

export interface CodeValidationError {
  ok: false;
  error: string;
}

export function validateCodeAdapterSource(rawCode: unknown): CodeValidationResult | CodeValidationError {
  if (typeof rawCode !== 'string') {
    return { ok: false, error: 'Adapter code must be a string.' };
  }

  const analysis = analyzeCodeAdapterSource(rawCode);
  if (!analysis.ok) {
    return {
      ok: false,
      error: analysis.issues[0]?.message ?? 'Invalid adapter code.',
    };
  }

  // Validate syntax cleanly without executing
  try {
    new vm.Script(`(async () => {\n${analysis.rewrittenCode}\n})`, {
      filename: 'adapter-validation.js',
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Syntax error in adapter code.';
    return { ok: false, error: `Syntax error: ${msg}` };
  }

  return {
    ok: true,
    packages: analysis.packages,
    normalizedCode: analysis.normalizedCode,
  };
}

export function extractDirectInputFromBody(body: Record<string, unknown>): string {
  if (typeof body.input === 'string' && body.input.trim()) {
    return body.input.trim();
  }
  if (typeof body.prompt === 'string' && body.prompt.trim()) {
    return body.prompt.trim();
  }
  if (Array.isArray(body.messages)) {
    const userMessages = body.messages.filter(
      (msg): msg is Record<string, unknown> =>
        Boolean(msg && typeof msg === 'object' && (msg as Record<string, unknown>).role === 'user')
    );
    const lastUser = userMessages[userMessages.length - 1];
    if (lastUser) {
      return extractMessageText(lastUser.content);
    }
    const lastAny = body.messages[body.messages.length - 1];
    if (lastAny && typeof lastAny === 'object') {
      return extractMessageText((lastAny as Record<string, unknown>).content);
    }
  }
  return '';
}

function extractMessageText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') {
          return (part as { text: string }).text;
        }
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  return '';
}

export function extractSystemPromptFromBody(body: Record<string, unknown>): string {
  if (typeof body.instructions === 'string' && body.instructions.trim()) {
    return body.instructions.trim();
  }
  if (!Array.isArray(body.messages)) return '';
  return body.messages
    .filter(
      (msg): msg is Record<string, unknown> =>
        Boolean(
          msg &&
            typeof msg === 'object' &&
            ((msg as Record<string, unknown>).role === 'system' ||
              (msg as Record<string, unknown>).role === 'developer')
        )
    )
    .map((msg) => extractMessageText(msg.content))
    .filter(Boolean)
    .join('\n\n');
}

export function buildCodePlaceholderContext(params: {
  model: string;
  body: Record<string, unknown>;
  apiKey: string;
  baseUrl?: string | null;
  safeFetch: typeof fetch;
}): Record<string, unknown> {
  const { model, body, apiKey, baseUrl, safeFetch } = params;
  const messages = Array.isArray(body.messages)
    ? body.messages
    : typeof body.input === 'string'
      ? [{ role: 'user', content: body.input }]
      : typeof body.prompt === 'string'
        ? [{ role: 'user', content: body.prompt }]
        : [];
  const tools = Array.isArray(body.tools) ? body.tools : [];
  const effectiveMaxTokens =
    typeof body.max_completion_tokens === 'number'
      ? body.max_completion_tokens
      : typeof body.max_tokens === 'number'
        ? body.max_tokens
        : undefined;
  const effectiveBaseUrl =
    baseUrl && baseUrl !== CODE_DEFAULT_BASE_URL ? baseUrl : '';
  const effectiveApiKey = apiKey === CODE_NO_KEY_SENTINEL ? '' : apiKey;

  const bodyCopy = structuredClone({
    ...body,
    model,
    messages,
  });

  return {
    $model: model,
    $prompt: structuredClone(messages),
    $input: extractDirectInputFromBody(body),
    $tools: structuredClone(tools),
    $toolChoice: body.tool_choice,
    $system: extractSystemPromptFromBody(body),
    $temperature: typeof body.temperature === 'number' ? body.temperature : undefined,
    $maxTokens: effectiveMaxTokens,
    $topP: typeof body.top_p === 'number' ? body.top_p : undefined,
    $stream: body.stream === true,
    $reasoningEffort: typeof body.reasoning_effort === 'string' ? body.reasoning_effort : undefined,
    $responseFormat: body.response_format,
    $stop: body.stop,
    $seed: typeof body.seed === 'number' ? body.seed : undefined,
    $apiKey: effectiveApiKey,
    $baseUrl: effectiveBaseUrl,
    $body: bodyCopy,
    $fetch: safeFetch,
  };
}

function ensureNpmCacheDir(): void {
  if (!existsSync(NPM_CACHE_DIR)) {
    mkdirSync(NPM_CACHE_DIR, { recursive: true });
  }
  const pkgJsonPath = path.join(NPM_CACHE_DIR, 'package.json');
  if (!existsSync(pkgJsonPath)) {
    writeFileSync(
      pkgJsonPath,
      JSON.stringify({ name: 'freerouter-npm-cache', private: true, version: '1.0.0' }, null, 2),
      'utf8'
    );
  }
}

async function tryRequireOrImport(
  pkg: string,
  req: NodeRequire
): Promise<{ found: true; mod: unknown } | { found: false }> {
  try {
    return { found: true, mod: req(pkg) };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    if (code === 'MODULE_NOT_FOUND' || code === 'ERR_MODULE_NOT_FOUND') {
      return { found: false };
    }
    if (code === 'ERR_REQUIRE_ESM' || code === 'ERR_REQUIRE_ASYNC_MODULE') {
      const resolved = req.resolve(pkg);
      const fileUrl = pathToFileURL(resolved).href;
      const mod = await import(/* webpackIgnore: true */ fileUrl);
      return { found: true, mod };
    }
    // Some ESM-only packages fail inside createRequire without the exact code; try direct resolve+import
    try {
      const resolved = req.resolve(pkg);
      const fileUrl = pathToFileURL(resolved).href;
      const mod = await import(/* webpackIgnore: true */ fileUrl);
      return { found: true, mod };
    } catch {
      throw err;
    }
  }
}

async function installNpmPackageInCache(basePkg: string): Promise<void> {
  const check = isValidNpmPackageSpecifier(basePkg);
  if (!check.ok) {
    throw new Error(check.error);
  }

  const existing = inFlightInstalls.get(check.basePkg);
  if (existing) {
    return existing;
  }

  const installPromise = (async () => {
    ensureNpmCacheDir();
    try {
      await execFileAsync(
        'npm',
        [
          'install',
          '--prefix',
          NPM_CACHE_DIR,
          '--no-save',
          '--no-audit',
          '--no-fund',
          '--omit=dev',
          '--ignore-scripts',
          check.basePkg,
        ],
        {
          timeout: NPM_INSTALL_TIMEOUT_MS,
          maxBuffer: 4 * 1024 * 1024,
        }
      );
    } catch (npmErr) {
      const errCode = (npmErr as NodeJS.ErrnoException | undefined)?.code;
      if (errCode === 'ENOENT') {
        // Fallback to bun if npm is unavailable in the container
        await execFileAsync(
          'bun',
          ['add', '--cwd', NPM_CACHE_DIR, '--ignore-scripts', check.basePkg],
          {
            timeout: NPM_INSTALL_TIMEOUT_MS,
            maxBuffer: 4 * 1024 * 1024,
          }
        );
        return;
      }
      const message = npmErr instanceof Error ? npmErr.message : 'Package install failed.';
      throw new Error(`Failed to install NPM package "${check.basePkg}": ${message.slice(0, 240)}`);
    }
  })().finally(() => {
    inFlightInstalls.delete(check.basePkg);
  });

  inFlightInstalls.set(check.basePkg, installPromise);
  return installPromise;
}

async function loadNpmModules(packages: string[]): Promise<Record<string, unknown>> {
  const loaded: Record<string, unknown> = {};
  if (packages.length === 0) return loaded;

  const makeRequire = ModuleApi.createRequire.bind(ModuleApi);
  const hostRequire = makeRequire(path.join(process.cwd(), 'package.json'));

  for (const pkg of packages) {
    const check = isValidNpmPackageSpecifier(pkg);
    if (!check.ok) {
      throw new Error(check.error);
    }

    // 1. Try pre-installed packages from the host app first (fast path)
    const hostResult = await tryRequireOrImport(check.pkg, hostRequire);
    if (hostResult.found) {
      loaded[check.pkg] = hostResult.mod;
      continue;
    }

    // 2. Try previously cached runtime installs
    ensureNpmCacheDir();
    const cacheRequire = makeRequire(path.join(NPM_CACHE_DIR, 'package.json'));
    const cacheResult = await tryRequireOrImport(check.pkg, cacheRequire);
    if (cacheResult.found) {
      loaded[check.pkg] = cacheResult.mod;
      continue;
    }

    // 3. Dynamically install from the NPM registry (no shell, scripts disabled)
    await installNpmPackageInCache(check.basePkg);
    const freshCacheRequire = makeRequire(path.join(NPM_CACHE_DIR, 'package.json'));
    const installedResult = await tryRequireOrImport(check.pkg, freshCacheRequire);
    if (!installedResult.found) {
      throw new Error(`NPM package "${check.pkg}" was installed but could not be resolved.`);
    }
    loaded[check.pkg] = installedResult.mod;
  }

  return loaded;
}

function createSsrfSafeFetch(clientSignal?: AbortSignal): typeof fetch {
  return async (input, init) => {
    const rawUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    if (!rawUrl || containsControlChars(rawUrl)) {
      throw new Error('Invalid outbound URL.');
    }
    const check = await assertSafeOutboundUrl(rawUrl);
    if (!check.ok) {
      throw new Error(`Blocked unsafe outbound URL: ${check.error}`);
    }
    const mergedSignal = clientSignal
      ? init?.signal
        ? AbortSignal.any([clientSignal, init.signal])
        : clientSignal
      : init?.signal;

    const response = await fetch(rawUrl, {
      ...init,
      redirect: 'manual',
      signal: mergedSignal,
    });
    if (response.status >= 300 && response.status < 400) {
      throw new Error('Outbound redirect blocked for credential safety.');
    }
    return response;
  };
}

function isAsyncIterable(value: unknown): value is AsyncIterable<unknown> {
  return Boolean(
    value &&
      typeof value === 'object' &&
      typeof (value as AsyncIterable<unknown>)[Symbol.asyncIterator] === 'function'
  );
}

function extractChunkText(chunk: unknown): string {
  if (typeof chunk === 'string') return chunk;
  if (!chunk || typeof chunk !== 'object') return '';
  const obj = chunk as Record<string, unknown>;
  if (typeof obj.text === 'string') return obj.text;
  if (typeof obj.delta === 'string') return obj.delta;
  if (typeof obj.content === 'string') return obj.content;
  if (Array.isArray(obj.choices) && obj.choices[0] && typeof obj.choices[0] === 'object') {
    const choice = obj.choices[0] as Record<string, unknown>;
    if (choice.delta && typeof choice.delta === 'object') {
      const content = (choice.delta as Record<string, unknown>).content;
      if (typeof content === 'string') return content;
    }
    if (typeof choice.text === 'string') return choice.text;
  }
  return '';
}

function normalizeCodeOutputToChatJson(output: unknown, model: string): Record<string, unknown> {
  const nowSec = Math.floor(Date.now() / 1000);
  const id = `chatcmpl-code-${Date.now().toString(36)}`;

  if (output && typeof output === 'object' && Array.isArray((output as Record<string, unknown>).choices)) {
    const obj = output as Record<string, unknown>;
    return {
      ...obj,
      id: typeof obj.id === 'string' ? obj.id : id,
      object: typeof obj.object === 'string' ? obj.object : 'chat.completion',
      created: typeof obj.created === 'number' ? obj.created : nowSec,
      model: typeof obj.model === 'string' ? obj.model : model,
    };
  }

  let text = '';
  let toolCalls: unknown[] | undefined;

  if (typeof output === 'string') {
    text = output;
  } else if (output && typeof output === 'object') {
    const obj = output as Record<string, unknown>;
    if (typeof obj.text === 'string') {
      text = obj.text;
    } else if (typeof obj.content === 'string') {
      text = obj.content;
    } else if (typeof obj.output_text === 'string') {
      text = obj.output_text;
    } else if (Array.isArray(obj.tool_calls)) {
      toolCalls = obj.tool_calls;
    } else {
      text = JSON.stringify(output);
    }
    if (!toolCalls && Array.isArray(obj.tool_calls)) {
      toolCalls = obj.tool_calls;
    }
  } else if (output !== null && output !== undefined) {
    text = String(output);
  }

  const message: Record<string, unknown> = {
    role: 'assistant',
    content: toolCalls && !text ? null : text,
  };
  if (toolCalls) {
    message.tool_calls = toolCalls;
  }

  return {
    id,
    object: 'chat.completion',
    created: nowSec,
    model,
    choices: [
      {
        index: 0,
        message,
        finish_reason: toolCalls ? 'tool_calls' : 'stop',
      },
    ],
    usage: {
      prompt_tokens: 0,
      completion_tokens: 0,
      total_tokens: 0,
    },
  };
}

function buildSingleChunkChatSseStream(chatJson: Record<string, unknown>): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const id = typeof chatJson.id === 'string' ? chatJson.id : `chatcmpl-code-${Date.now().toString(36)}`;
  const model = typeof chatJson.model === 'string' ? chatJson.model : 'code-adapter';
  const created = typeof chatJson.created === 'number' ? chatJson.created : Math.floor(Date.now() / 1000);
  const choices = Array.isArray(chatJson.choices) ? chatJson.choices : [];
  const first = (choices[0] && typeof choices[0] === 'object' ? choices[0] : {}) as Record<string, unknown>;
  const message = (first.message && typeof first.message === 'object' ? first.message : {}) as Record<string, unknown>;
  const content = typeof message.content === 'string' ? message.content : '';
  const finishReason = typeof first.finish_reason === 'string' ? first.finish_reason : 'stop';

  return new ReadableStream<Uint8Array>({
    start(controller) {
      const deltaPayload: Record<string, unknown> = { role: 'assistant', content };
      if (Array.isArray(message.tool_calls)) {
        deltaPayload.tool_calls = message.tool_calls;
      }
      const chunk1 = {
        id,
        object: 'chat.completion.chunk',
        created,
        model,
        choices: [{ index: 0, delta: deltaPayload, finish_reason: null }],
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

function buildAsyncIterableChatSseStream(
  iterable: AsyncIterable<unknown>,
  model: string,
  secretToRedact: string
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const id = `chatcmpl-code-${Date.now().toString(36)}`;
  const created = Math.floor(Date.now() / 1000);

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const chunk of iterable) {
          const text = extractChunkText(chunk);
          if (!text) continue;
          const payload = {
            id,
            object: 'chat.completion.chunk',
            created,
            model,
            choices: [{ index: 0, delta: { content: text }, finish_reason: null }],
          };
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        }
        const finalPayload = {
          id,
          object: 'chat.completion.chunk',
          created,
          model,
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
        };
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(finalPayload)}\n\n`));
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      } catch (err) {
        const raw = err instanceof Error ? err.message : 'Code adapter stream failed.';
        const safe = redactWithSecret(raw, secretToRedact);
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ error: { message: safe } })}\n\n`)
        );
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        controller.close();
      }
    },
  });
}

function redactWithSecret(message: string, secret: string): string {
  let result = redactSensitiveTokens(message);
  if (secret && secret !== CODE_NO_KEY_SENTINEL && secret.length >= 6) {
    result = result.split(secret).join('[REDACTED_KEY]');
  }
  return result.slice(0, 400);
}

export async function executeCodeAdapterToResponse(params: {
  code: string;
  apiKey: string;
  baseUrl?: string | null;
  model: string;
  body: Record<string, unknown>;
  endpointPath: '/chat/completions' | '/completions' | '/embeddings';
  isStreaming: boolean;
  clientSignal?: AbortSignal;
  customFetch?: typeof fetch;
}): Promise<Response> {
  const validation = validateCodeAdapterSource(params.code);
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  const analysis = analyzeCodeAdapterSource(validation.normalizedCode);
  if (!analysis.ok) {
    throw new Error(analysis.issues[0]?.message ?? 'Invalid adapter code.');
  }

  const loadedModules = await loadNpmModules(analysis.packages);
  const safeFetch = params.customFetch ?? createSsrfSafeFetch(params.clientSignal);
  const placeholders = buildCodePlaceholderContext({
    model: params.model,
    body: params.body,
    apiKey: params.apiKey,
    baseUrl: params.baseUrl,
    safeFetch,
  });

  const safeConsole = {
    log: () => {},
    info: () => {},
    warn: () => {},
    error: () => {},
    debug: () => {},
  };

  const sandbox = Object.assign(Object.create(null), placeholders, {
    __require: (pkg: string) => {
      if (!(pkg in loadedModules)) {
        throw new Error(`Package "${pkg}" was not preloaded.`);
      }
      return loadedModules[pkg];
    },
    fetch: safeFetch,
    console: safeConsole,
    JSON,
    Math,
    Date,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    URL,
    URLSearchParams,
    Headers,
    Response,
    Request,
    Blob,
    FormData,
    ReadableStream,
    TransformStream,
    TextEncoder,
    TextDecoder,
    AbortController,
    AbortSignal,
    Uint8Array,
    ArrayBuffer,
    DataView,
    structuredClone,
    Map,
    Set,
    Symbol,
    Error,
    TypeError,
    RangeError,
    Promise,
    encodeURIComponent,
    decodeURIComponent,
    btoa,
    atob,
    setTimeout,
    clearTimeout,
  });

  const context = vm.createContext(sandbox, {
    codeGeneration: { strings: false, wasm: false },
  });

  const script = new vm.Script(`(async () => {\n${analysis.rewrittenCode}\n})()`, {
    filename: 'freerouter-code-adapter.js',
  });

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Code adapter timed out after ${CODE_EXECUTION_TIMEOUT_MS / 1000}s.`));
    }, CODE_EXECUTION_TIMEOUT_MS);
  });

  let output: unknown;
  try {
    const execPromise = script.runInContext(context, { timeout: 5_000 }) as Promise<unknown>;
    output = await Promise.race([execPromise, timeoutPromise]);
  } catch (err) {
    const raw = err instanceof Error ? err.message : 'Code adapter execution error.';
    throw new Error(redactWithSecret(raw, params.apiKey));
  } finally {
    if (timer) clearTimeout(timer);
  }

  // Pass through standard Response objects returned by user code (e.g. `return await $fetch(...)`)
  if (output instanceof Response) {
    return output;
  }

  if (params.endpointPath === '/embeddings') {
    const normalized =
      output && typeof output === 'object'
        ? output
        : { object: 'list', data: [], model: params.model, usage: { prompt_tokens: 0, total_tokens: 0 } };
    return new Response(JSON.stringify(normalized), {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  if (params.endpointPath === '/completions') {
    const chatJson = normalizeCodeOutputToChatJson(output, params.model);
    const first = Array.isArray(chatJson.choices) ? (chatJson.choices[0] as Record<string, unknown>) : undefined;
    const msg = first?.message as Record<string, unknown> | undefined;
    const text = typeof msg?.content === 'string' ? msg.content : '';
    const completionJson = {
      id: `cmpl-code-${Date.now().toString(36)}`,
      object: 'text_completion',
      created: Math.floor(Date.now() / 1000),
      model: params.model,
      choices: [{ text, index: 0, finish_reason: 'stop' }],
    };
    return new Response(JSON.stringify(completionJson), {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  if (params.isStreaming && isAsyncIterable(output)) {
    return new Response(buildAsyncIterableChatSseStream(output, params.model, params.apiKey), {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
    });
  }

  const chatJson = normalizeCodeOutputToChatJson(output, params.model);
  if (params.isStreaming) {
    return new Response(buildSingleChunkChatSseStream(chatJson), {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
    });
  }

  return new Response(JSON.stringify(chatJson), {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}
