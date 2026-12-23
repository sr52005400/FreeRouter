export type ProviderType = 'openai' | 'code';

export const MAX_CODE_ADAPTER_BYTES = 1024 * 1024; // 1 MB generous ceiling (no artificial 32 KB limit)
export const CODE_DEFAULT_BASE_URL = 'https://code-adapter.freerouter.invalid';

/**
 * Autocomplete hints only — NOT an allowlist. All valid NPM packages are permitted.
 */
export const SUGGESTED_CODE_PACKAGES = [
  '@google/genai',
  '@anthropic-ai/sdk',
  'openai',
  '@mistralai/mistralai',
  'cohere-ai',
  'groq-sdk',
  '@ai-sdk/openai',
  '@ai-sdk/anthropic',
  '@ai-sdk/google',
  'ai',
  'zod',
  'axios',
  '@huggingface/inference',
  'together-ai',
  'replicate',
  'ollama',
] as const;

export interface CodePlaceholderDoc {
  name: string;
  description: string;
  example: string;
}

export const CODE_PLACEHOLDERS: CodePlaceholderDoc[] = [
  { name: '$model', description: 'Resolved model ID string', example: 'gpt-4o' },
  { name: '$prompt', description: 'OpenAI-format messages array', example: '[{ role, content }]' },
  { name: '$input', description: 'Single direct prompt string', example: 'Summarize this...' },
  { name: '$tools', description: 'OpenAI-format tools array', example: '[{ type: "function", ... }]' },
  { name: '$toolChoice', description: 'OpenAI tool_choice value', example: '"auto"' },
  { name: '$system', description: 'Joined system/developer prompt', example: 'You are helpful.' },
  { name: '$temperature', description: 'Sampling temperature (if set)', example: '0.7' },
  { name: '$maxTokens', description: 'Max output tokens (if set)', example: '1024' },
  { name: '$topP', description: 'Top-p sampling value (if set)', example: '0.9' },
  { name: '$stream', description: 'Whether streaming is requested', example: 'true | false' },
  { name: '$reasoningEffort', description: 'Reasoning effort level', example: '"medium"' },
  { name: '$responseFormat', description: 'Structured output schema/format', example: '{ type: "json_object" }' },
  { name: '$stop', description: 'Stop sequence(s)', example: '["\\n\\n"]' },
  { name: '$seed', description: 'Deterministic seed (if set)', example: '42' },
  { name: '$apiKey', description: 'Decrypted API key (RAM only)', example: 'sk-...' },
  { name: '$baseUrl', description: 'Optional provider Base URL', example: 'https://...' },
  { name: '$body', description: 'OpenAI request payload copy', example: '{ model, messages, ... }' },
  { name: '$fetch', description: 'SSRF-safe fetch (blocks redirects)', example: 'await $fetch(url, opts)' },
];

export interface CodeAdapterTemplate {
  id: string;
  label: string;
  description: string;
  packages: string[];
  code: string;
}

export const CODE_ADAPTER_TEMPLATES: CodeAdapterTemplate[] = [
  {
    id: 'google-genai',
    label: 'Google GenAI',
    description: 'Uses @google/genai with $apiKey, $model, $input, and $system',
    packages: ['@google/genai'],
    code: `import { GoogleGenAI } from '@google/genai';

const ai = new GoogleGenAI({ apiKey: $apiKey });

const response = await ai.models.generateContent({
  model: $model,
  contents: $input,
  config: {
    ...($system ? { systemInstruction: $system } : {}),
    ...($temperature !== undefined ? { temperature: $temperature } : {}),
    ...($maxTokens !== undefined ? { maxOutputTokens: $maxTokens } : {}),
  },
});

return response.text ?? '';`,
  },
  {
    id: 'vercel-ai-sdk',
    label: 'Vercel AI SDK',
    description: 'Uses ai + @ai-sdk/openai with $prompt, $tools, and $fetch',
    packages: ['@ai-sdk/openai', 'ai'],
    code: `import { createOpenAI } from '@ai-sdk/openai';
import { generateText } from 'ai';

const provider = createOpenAI({
  apiKey: $apiKey,
  ...($baseUrl ? { baseURL: $baseUrl } : {}),
  fetch: $fetch,
});

const result = await generateText({
  model: provider.chat($model),
  messages: $prompt,
  ...($temperature !== undefined ? { temperature: $temperature } : {}),
  ...($maxTokens !== undefined ? { maxOutputTokens: $maxTokens } : {}),
});

return result.text;`,
  },
  {
    id: 'custom-rest',
    label: 'Custom REST ($fetch)',
    description: 'Zero-dependency SSRF-safe fetch supporting $tools and $stream',
    packages: [],
    code: `const endpoint = $baseUrl || 'https://api.example.com/v1/chat/completions';

const response = await $fetch(endpoint, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    ...($apiKey ? { Authorization: \`Bearer \${$apiKey}\` } : {}),
  },
  body: JSON.stringify({
    model: $model,
    messages: $prompt,
    ...($tools.length > 0 ? { tools: $tools, ...($toolChoice !== undefined ? { tool_choice: $toolChoice } : {}) } : {}),
    ...($temperature !== undefined ? { temperature: $temperature } : {}),
    ...($maxTokens !== undefined ? { max_tokens: $maxTokens } : {}),
    ...($topP !== undefined ? { top_p: $topP } : {}),
    ...($responseFormat ? { response_format: $responseFormat } : {}),
    ...($stop !== undefined ? { stop: $stop } : {}),
    stream: $stream,
  }),
});

return response;`,
  },
];

export interface CodeAdapterIssue {
  message: string;
  severity: 'error' | 'warning';
  startLineNumber: number;
  startColumn: number;
  endLineNumber: number;
  endColumn: number;
}

export interface CodeAdapterAnalysis {
  ok: boolean;
  packages: string[];
  byteSize: number;
  issues: CodeAdapterIssue[];
  normalizedCode: string;
  rewrittenCode: string;
}

export const DISALLOWED_CODE_PATTERNS: ReadonlyArray<{ regex: RegExp; reason: string }> = [
  { regex: /\bimport\s*\(/g, reason: 'Dynamic import() is not allowed in code adapters. Use top-level static imports.' },
  { regex: /\beval\s*\(/g, reason: 'eval() is not allowed in code adapters.' },
  { regex: /\bnew\s+Function\b|\bFunction\s*\(/g, reason: 'Dynamic Function creation is not allowed.' },
  { regex: /\bprocess\b/g, reason: 'Direct access to process is blocked for security.' },
  { regex: /\bglobalThis\b|\bglobal\b/g, reason: 'Direct access to global / globalThis is blocked.' },
  { regex: /\b__proto__\b|\bconstructor\b|\bprototype\b/g, reason: 'Prototype chain manipulation is blocked.' },
  { regex: /\bchild_process\b/g, reason: 'child_process access is blocked.' },
  { regex: /\bnode:/g, reason: 'Node.js built-in module imports (node:*) are blocked.' },
];

const BLOCKED_NODE_BUILTINS = new Set<string>([
  'assert',
  'async_hooks',
  'child_process',
  'cluster',
  'console',
  'constants',
  'dgram',
  'diagnostics_channel',
  'dns',
  'domain',
  'fs',
  'http',
  'http2',
  'https',
  'inspector',
  'module',
  'net',
  'os',
  'path',
  'perf_hooks',
  'process',
  'punycode',
  'querystring',
  'readline',
  'repl',
  'sea',
  'sqlite',
  'stream',
  'string_decoder',
  'sys',
  'test',
  'timers',
  'tls',
  'trace_events',
  'tty',
  'url',
  'util',
  'v8',
  'vm',
  'wasi',
  'worker_threads',
  'zlib',
]);

const NPM_SPECIFIER_REGEX = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*(?:\/[A-Za-z0-9._-]+)*$/;

export function getBaseNpmPackageName(specifier: string): string {
  const clean = specifier.trim();
  if (clean.startsWith('@')) {
    const parts = clean.split('/');
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : clean;
  }
  return clean.split('/')[0] ?? clean;
}

export function isValidNpmPackageSpecifier(
  specifier: string
): { ok: true; pkg: string; basePkg: string } | { ok: false; error: string } {
  const clean = specifier.trim();
  if (!clean) {
    return { ok: false, error: 'Package specifier cannot be empty.' };
  }
  if (clean.length > 214) {
    return { ok: false, error: `Package specifier "${clean.slice(0, 40)}..." exceeds NPM length limit (214 chars).` };
  }
  if (clean.startsWith('node:')) {
    return { ok: false, error: 'Node.js built-in module imports (node:*) are blocked.' };
  }
  if (
    clean.startsWith('.') ||
    clean.startsWith('/') ||
    clean.includes('\\') ||
    clean.includes('..') ||
    /^[a-zA-Z]+:/.test(clean)
  ) {
    return {
      ok: false,
      error: `Invalid NPM package specifier "${clean}". Only registry package names are allowed (no relative, absolute, or URL imports).`,
    };
  }
  if (!NPM_SPECIFIER_REGEX.test(clean)) {
    return {
      ok: false,
      error: `Invalid NPM package name "${clean}".`,
    };
  }
  const basePkg = getBaseNpmPackageName(clean);
  if (BLOCKED_NODE_BUILTINS.has(basePkg)) {
    return {
      ok: false,
      error: `Node.js built-in module "${basePkg}" is blocked for security. Use NPM packages or built-in $fetch.`,
    };
  }
  return { ok: true, pkg: clean, basePkg };
}

const utf8Encoder = new TextEncoder();

export function getUtf8ByteLength(text: string): number {
  return utf8Encoder.encode(text).length;
}

function offsetToLineColumn(source: string, offset: number): { lineNumber: number; column: number } {
  const safeOffset = Math.max(0, Math.min(offset, source.length));
  let lineNumber = 1;
  let lastNewline = -1;
  for (let i = 0; i < safeOffset; i++) {
    if (source.charCodeAt(i) === 10) {
      lineNumber++;
      lastNewline = i;
    }
  }
  return { lineNumber, column: safeOffset - lastNewline };
}

function makeIssueAtSpan(
  source: string,
  startOffset: number,
  endOffset: number,
  message: string,
  severity: 'error' | 'warning' = 'error'
): CodeAdapterIssue {
  const start = offsetToLineColumn(source, startOffset);
  const end = offsetToLineColumn(source, Math.max(startOffset + 1, endOffset));
  return {
    message,
    severity,
    startLineNumber: start.lineNumber,
    startColumn: start.column,
    endLineNumber: end.lineNumber,
    endColumn: end.column,
  };
}

function findDisallowedControlCharOffset(code: string): number {
  for (let i = 0; i < code.length; i++) {
    const ch = code.charCodeAt(i);
    if (ch === 9 || ch === 10 || ch === 13) continue;
    if (ch < 32 || ch === 127) return i;
  }
  return -1;
}

export function analyzeCodeAdapterSource(rawCode: string): CodeAdapterAnalysis {
  const normalizedCode = rawCode.trim();
  const byteSize = getUtf8ByteLength(normalizedCode);
  const issues: CodeAdapterIssue[] = [];
  const packages = new Set<string>();

  if (normalizedCode.length < 10) {
    issues.push(
      makeIssueAtSpan(
        rawCode,
        0,
        Math.max(1, rawCode.length),
        'Adapter code must be at least 10 characters long.'
      )
    );
  }

  if (byteSize > MAX_CODE_ADAPTER_BYTES) {
    issues.push(
      makeIssueAtSpan(
        rawCode,
        0,
        Math.max(1, rawCode.indexOf('\n') > 0 ? rawCode.indexOf('\n') : rawCode.length),
        `Adapter code exceeds maximum allowed size (${MAX_CODE_ADAPTER_BYTES / 1024} KB).`
      )
    );
  }

  const badCharOffset = findDisallowedControlCharOffset(normalizedCode);
  if (badCharOffset !== -1) {
    const rawOffset = Math.max(0, rawCode.indexOf(normalizedCode[badCharOffset]));
    issues.push(
      makeIssueAtSpan(rawCode, rawOffset, rawOffset + 1, 'Adapter code contains disallowed control characters.')
    );
  }

  for (const rule of DISALLOWED_CODE_PATTERNS) {
    const rx = new RegExp(rule.regex.source, rule.regex.flags);
    let match: RegExpExecArray | null;
    while ((match = rx.exec(rawCode)) !== null) {
      issues.push(makeIssueAtSpan(rawCode, match.index, match.index + match[0].length, rule.reason));
    }
  }

  const recordSpecifierIssue = (fullMatch: string, matchOffset: number, spec: string, msg: string) => {
    const specIdx = fullMatch.indexOf(spec);
    const startOffset = specIdx >= 0 ? matchOffset + specIdx : matchOffset;
    const endOffset = specIdx >= 0 ? startOffset + spec.length : matchOffset + fullMatch.length;
    issues.push(makeIssueAtSpan(rawCode, startOffset, endOffset, msg));
  };

  let rewritten = normalizedCode;

  // Reject side-effect imports on rawCode for exact line markers
  const sideEffectImportScan = /^[ \t]*import[ \t]+['"]([^'"]+)['"][ \t]*;?[ \t]*$/gm;
  let seMatch: RegExpExecArray | null;
  while ((seMatch = sideEffectImportScan.exec(rawCode)) !== null) {
    issues.push(
      makeIssueAtSpan(
        rawCode,
        seMatch.index,
        seMatch.index + seMatch[0].length,
        'Side-effect imports (import "pkg") are not supported. Use named or default imports.'
      )
    );
  }

  // Rewrite mixed imports: import Default, { a, b as c } from 'pkg';
  const mixedImportRegex =
    /^\s*import\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*,\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]\s*(?:;|$)/gm;
  const mixedScan = new RegExp(mixedImportRegex.source, mixedImportRegex.flags);
  let scanMatch: RegExpExecArray | null;
  while ((scanMatch = mixedScan.exec(rawCode)) !== null) {
    const check = isValidNpmPackageSpecifier(scanMatch[3]);
    if (!check.ok) {
      recordSpecifierIssue(scanMatch[0], scanMatch.index, scanMatch[3], check.error);
    }
  }
  rewritten = rewritten.replace(mixedImportRegex, (_full, defName: string, namedPart: string, spec: string) => {
    const check = isValidNpmPackageSpecifier(spec);
    if (!check.ok) return '';
    packages.add(check.pkg);
    const cleanedNamed = namedPart.replace(/\bas\b/g, ':').trim();
    const tmpVar = `__mod_${packages.size}_${defName}`;
    return `const ${tmpVar} = __require(${JSON.stringify(check.pkg)}); const ${defName} = ${tmpVar}.default ?? ${tmpVar}; const { ${cleanedNamed} } = ${tmpVar};`;
  });

  // Rewrite named imports: import { a, b as c } from 'pkg';
  const namedImportRegex = /^\s*import\s+\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]\s*(?:;|$)/gm;
  const namedScan = new RegExp(namedImportRegex.source, namedImportRegex.flags);
  while ((scanMatch = namedScan.exec(rawCode)) !== null) {
    const check = isValidNpmPackageSpecifier(scanMatch[2]);
    if (!check.ok) {
      recordSpecifierIssue(scanMatch[0], scanMatch.index, scanMatch[2], check.error);
    }
  }
  rewritten = rewritten.replace(namedImportRegex, (_full, namedPart: string, spec: string) => {
    const check = isValidNpmPackageSpecifier(spec);
    if (!check.ok) return '';
    packages.add(check.pkg);
    const cleanedNamed = namedPart.replace(/\bas\b/g, ':').trim();
    return `const { ${cleanedNamed} } = __require(${JSON.stringify(check.pkg)});`;
  });

  // Rewrite namespace imports: import * as Ns from 'pkg';
  const namespaceImportRegex = /^\s*import\s+\*\s+as\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*from\s*['"]([^'"]+)['"]\s*(?:;|$)/gm;
  const nsScan = new RegExp(namespaceImportRegex.source, namespaceImportRegex.flags);
  while ((scanMatch = nsScan.exec(rawCode)) !== null) {
    const check = isValidNpmPackageSpecifier(scanMatch[2]);
    if (!check.ok) {
      recordSpecifierIssue(scanMatch[0], scanMatch.index, scanMatch[2], check.error);
    }
  }
  rewritten = rewritten.replace(namespaceImportRegex, (_full, nsName: string, spec: string) => {
    const check = isValidNpmPackageSpecifier(spec);
    if (!check.ok) return '';
    packages.add(check.pkg);
    return `const ${nsName} = __require(${JSON.stringify(check.pkg)});`;
  });

  // Rewrite default imports: import Default from 'pkg';
  const defaultImportRegex = /^\s*import\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*from\s*['"]([^'"]+)['"]\s*(?:;|$)/gm;
  const defScan = new RegExp(defaultImportRegex.source, defaultImportRegex.flags);
  while ((scanMatch = defScan.exec(rawCode)) !== null) {
    const check = isValidNpmPackageSpecifier(scanMatch[2]);
    if (!check.ok) {
      recordSpecifierIssue(scanMatch[0], scanMatch.index, scanMatch[2], check.error);
    }
  }
  rewritten = rewritten.replace(defaultImportRegex, (_full, defName: string, spec: string) => {
    const check = isValidNpmPackageSpecifier(spec);
    if (!check.ok) return '';
    packages.add(check.pkg);
    const tmpVar = `__mod_${packages.size}_${defName}`;
    return `const ${tmpVar} = __require(${JSON.stringify(check.pkg)}); const ${defName} = ${tmpVar}.default ?? ${tmpVar};`;
  });

  // Detect unsupported raw import declarations that weren't rewritten
  if (/^\s*import\s+/m.test(rewritten)) {
    const rawImportRegex = /^[ \t]*import[ \t]+[^\n]*/gm;
    const supportedChecks = [
      /^[ \t]*import[ \t]+[A-Za-z_$][A-Za-z0-9_$]*[ \t]*,[ \t]*\{[^}]+\}[ \t]*from[ \t]*['"][^'"]+['"][ \t]*(?:;|$)/,
      /^[ \t]*import[ \t]+\{[^}]+\}[ \t]*from[ \t]*['"][^'"]+['"][ \t]*(?:;|$)/,
      /^[ \t]*import[ \t]+\*[ \t]+as[ \t]+[A-Za-z_$][A-Za-z0-9_$]*[ \t]*from[ \t]*['"][^'"]+['"][ \t]*(?:;|$)/,
      /^[ \t]*import[ \t]+[A-Za-z_$][A-Za-z0-9_$]*[ \t]*from[ \t]*['"][^'"]+['"][ \t]*(?:;|$)/,
      /^[ \t]*import[ \t]+['"][^'"]+['"][ \t]*(?:;|$)/,
      /^[ \t]*import[ \t]*\(/,
    ];
    let impMatch: RegExpExecArray | null;
    let recorded = false;
    while ((impMatch = rawImportRegex.exec(rawCode)) !== null) {
      const line = impMatch[0];
      if (!supportedChecks.some((rx) => rx.test(line))) {
        issues.push(
          makeIssueAtSpan(
            rawCode,
            impMatch.index,
            impMatch.index + line.length,
            'Unsupported import syntax. Use standard single-line import statements for NPM packages.'
          )
        );
        recorded = true;
      }
    }
    if (!recorded) {
      issues.push(
        makeIssueAtSpan(
          rawCode,
          0,
          Math.max(1, rawCode.length),
          'Unsupported import syntax. Use standard single-line import statements for NPM packages.'
        )
      );
    }
  }

  // Rewrite require('pkg') to __require('pkg') after validating package name
  const requireRegex = /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  const reqScan = new RegExp(requireRegex.source, requireRegex.flags);
  while ((scanMatch = reqScan.exec(rawCode)) !== null) {
    const check = isValidNpmPackageSpecifier(scanMatch[1]);
    if (!check.ok) {
      recordSpecifierIssue(scanMatch[0], scanMatch.index, scanMatch[1], check.error);
    }
  }
  rewritten = rewritten.replace(requireRegex, (_full, spec: string) => {
    const check = isValidNpmPackageSpecifier(spec);
    if (!check.ok) return '';
    packages.add(check.pkg);
    return `__require(${JSON.stringify(check.pkg)})`;
  });

  // Block dynamic require(variable)
  if (/\brequire\s*\(/.test(rewritten)) {
    const dynReqRegex = /\brequire\s*\([^)]*\)?/g;
    let dynMatch: RegExpExecArray | null;
    while ((dynMatch = dynReqRegex.exec(rawCode)) !== null) {
      if (!/^require\s*\(\s*['"][^'"]+['"]\s*\)$/.test(dynMatch[0].trim())) {
        issues.push(
          makeIssueAtSpan(
            rawCode,
            dynMatch.index,
            dynMatch.index + dynMatch[0].length,
            'Dynamic require() calls with non-literal specifiers are not allowed.'
          )
        );
      }
    }
  }

  // Support optional `export default async function ...`
  rewritten = rewritten.replace(
    /^\s*export\s+default\s+async\s+function\s*([A-Za-z_$][A-Za-z0-9_$]*)?\s*\([^)]*\)\s*\{([\s\S]*)\}\s*$/m,
    (_full, _name: string | undefined, fnBody: string) => fnBody
  );

  return {
    ok: issues.length === 0,
    packages: Array.from(packages),
    byteSize,
    issues,
    normalizedCode,
    rewrittenCode: rewritten,
  };
}
