export type ModelCapability = 'chat' | 'vision' | 'reasoning' | 'tools' | 'embeddings' | 'code' | 'image';
export type ModelModality = 'chat' | 'embeddings' | 'audio' | 'image' | 'moderation' | 'legacy';
export type ModelTier = 'mini' | 'balanced' | 'flagship';

export interface CatalogModelEntry {
  canonicalId: string;
  displayName: string;
  vendor: string;
  family: string;
  contextWindow: number;
  parameterScale?: string;
  capabilities: ModelCapability[];
  aliases: string[];
}

export interface ParsedModelInfo {
  raw: string;
  trimmed: string;
  vendorPrefix: string | null;
  routingTags: string[];
  quantization: string | null;
  versionStamp: string | null;
  normalizedSlug: string;
  canonicalId: string;
  displayName: string;
  vendor: string;
  family: string;
  modality: ModelModality;
  tier: ModelTier;
  contextWindow: number | null;
  parameterScale: string | null;
  capabilities: ModelCapability[];
  confidence: number;
  matchReason: string;
}

export interface UnifiedModelMatchResult {
  matched: boolean;
  upstreamModelId: string;
  score: number;
  reason: string;
  topAlternatives: Array<{ modelId: string; score: number }>;
}

export interface UnifiedMatchOptions {
  preferredModality?: 'chat' | 'embeddings' | 'image';
  excludeModelIds?: string[];
}

export const KNOWN_MODELS_CATALOG: CatalogModelEntry[] = [
  {
    canonicalId: 'openai/gpt-4o',
    displayName: 'GPT-4o',
    vendor: 'OpenAI',
    family: 'GPT-4o',
    contextWindow: 128000,
    capabilities: ['chat', 'vision', 'tools'],
    aliases: ['gpt-4o', 'gpt4o', 'chatgpt-4o-latest', 'gpt-4o-2024-11-20', 'gpt-4o-2024-08-06', 'gpt-4o-2024-05-13'],
  },
  {
    canonicalId: 'openai/gpt-4o-mini',
    displayName: 'GPT-4o Mini',
    vendor: 'OpenAI',
    family: 'GPT-4o',
    contextWindow: 128000,
    capabilities: ['chat', 'vision', 'tools'],
    aliases: ['gpt-4o-mini', 'gpt4o-mini', 'gpt-4o-mini-2024-07-18'],
  },
  {
    canonicalId: 'openai/gpt-4.1',
    displayName: 'GPT-4.1',
    vendor: 'OpenAI',
    family: 'GPT-4.1',
    contextWindow: 1000000,
    capabilities: ['chat', 'vision', 'tools', 'code'],
    aliases: ['gpt-4.1', 'gpt-4-1', 'gpt-4.1-2025-04-14'],
  },
  {
    canonicalId: 'openai/gpt-4.1-mini',
    displayName: 'GPT-4.1 Mini',
    vendor: 'OpenAI',
    family: 'GPT-4.1',
    contextWindow: 1000000,
    capabilities: ['chat', 'vision', 'tools', 'code'],
    aliases: ['gpt-4.1-mini', 'gpt-4-1-mini'],
  },
  {
    canonicalId: 'openai/o3-mini',
    displayName: 'OpenAI o3-mini',
    vendor: 'OpenAI',
    family: 'OpenAI o-series',
    contextWindow: 200000,
    capabilities: ['chat', 'reasoning', 'tools', 'code'],
    aliases: ['o3-mini', 'o3-mini-high', 'o3-mini-2025-01-31'],
  },
  {
    canonicalId: 'openai/o4-mini',
    displayName: 'OpenAI o4-mini',
    vendor: 'OpenAI',
    family: 'OpenAI o-series',
    contextWindow: 200000,
    capabilities: ['chat', 'reasoning', 'vision', 'tools', 'code'],
    aliases: ['o4-mini', 'o4-mini-2025-04-16'],
  },
  {
    canonicalId: 'openai/text-embedding-3-small',
    displayName: 'Text Embedding 3 Small',
    vendor: 'OpenAI',
    family: 'Embeddings',
    contextWindow: 8191,
    capabilities: ['embeddings'],
    aliases: ['text-embedding-3-small', 'text-embedding-ada-002', 'text-embedding-3-large'],
  },
  {
    canonicalId: 'openai/gpt-image-1',
    displayName: 'GPT Image 1',
    vendor: 'OpenAI',
    family: 'GPT Image',
    contextWindow: 32000,
    capabilities: ['image'],
    aliases: ['gpt-image-1', 'gpt-image-1-mini', 'chatgpt-image-latest'],
  },
  {
    canonicalId: 'openai/dall-e-3',
    displayName: 'DALL-E 3',
    vendor: 'OpenAI',
    family: 'DALL-E',
    contextWindow: 4000,
    capabilities: ['image'],
    aliases: ['dall-e-3', 'dalle-3'],
  },
  {
    canonicalId: 'openai/dall-e-2',
    displayName: 'DALL-E 2',
    vendor: 'OpenAI',
    family: 'DALL-E',
    contextWindow: 1000,
    capabilities: ['image'],
    aliases: ['dall-e-2', 'dalle-2'],
  },
  {
    canonicalId: 'google/imagen-3',
    displayName: 'Imagen 3',
    vendor: 'Google',
    family: 'Imagen',
    contextWindow: 4096,
    capabilities: ['image'],
    aliases: [
      'imagen-3',
      'imagen-3.0-generate-002',
      'imagen-4',
      'imagen-4.0-generate-001',
      'gemini-2.5-flash-image',
      'gemini-2.5-flash-image-preview',
    ],
  },
  {
    canonicalId: 'black-forest-labs/flux-1.1-pro',
    displayName: 'FLUX 1.1 Pro',
    vendor: 'Black Forest Labs',
    family: 'FLUX',
    contextWindow: 4096,
    capabilities: ['image'],
    aliases: ['flux-1.1-pro', 'flux-pro', 'flux-schnell', 'flux-dev', 'flux-kontext-pro', 'flux.1-schnell'],
  },
  {
    canonicalId: 'anthropic/claude-3.7-sonnet',
    displayName: 'Claude 3.7 Sonnet',
    vendor: 'Anthropic',
    family: 'Claude 3.7',
    contextWindow: 200000,
    capabilities: ['chat', 'vision', 'reasoning', 'tools', 'code'],
    aliases: ['claude-3.7-sonnet', 'claude-3-7-sonnet', 'claude-3-7-sonnet-20250219', 'claude-3-7-sonnet-latest'],
  },
  {
    canonicalId: 'anthropic/claude-3.5-sonnet',
    displayName: 'Claude 3.5 Sonnet',
    vendor: 'Anthropic',
    family: 'Claude 3.5',
    contextWindow: 200000,
    capabilities: ['chat', 'vision', 'tools', 'code'],
    aliases: [
      'claude-3.5-sonnet',
      'claude-3-5-sonnet',
      'claude35sonnet',
      'claude-3-5-sonnet-20241022',
      'claude-3-5-sonnet-20240620',
      'claude-3-5-sonnet-latest',
    ],
  },
  {
    canonicalId: 'anthropic/claude-3.5-haiku',
    displayName: 'Claude 3.5 Haiku',
    vendor: 'Anthropic',
    family: 'Claude 3.5',
    contextWindow: 200000,
    capabilities: ['chat', 'tools', 'code'],
    aliases: ['claude-3.5-haiku', 'claude-3-5-haiku', 'claude-3-5-haiku-20241022', 'claude-3-5-haiku-latest'],
  },
  {
    canonicalId: 'anthropic/claude-sonnet-4',
    displayName: 'Claude Sonnet 4',
    vendor: 'Anthropic',
    family: 'Claude 4',
    contextWindow: 200000,
    capabilities: ['chat', 'vision', 'reasoning', 'tools', 'code'],
    aliases: ['claude-sonnet-4', 'claude-4-sonnet', 'claude-sonnet-4-20250514'],
  },
  {
    canonicalId: 'google/gemini-2.5-pro',
    displayName: 'Gemini 2.5 Pro',
    vendor: 'Google',
    family: 'Gemini 2.5',
    contextWindow: 1048576,
    capabilities: ['chat', 'vision', 'reasoning', 'tools', 'code'],
    aliases: ['gemini-2.5-pro', 'gemini-2.5-pro-preview', 'gemini-2.5-pro-exp-03-25', 'gemini25pro'],
  },
  {
    canonicalId: 'google/gemini-2.5-flash',
    displayName: 'Gemini 2.5 Flash',
    vendor: 'Google',
    family: 'Gemini 2.5',
    contextWindow: 1048576,
    capabilities: ['chat', 'vision', 'reasoning', 'tools'],
    aliases: ['gemini-2.5-flash', 'gemini-2.5-flash-preview', 'gemini-2.5-flash-preview-04-17', 'gemini25flash'],
  },
  {
    canonicalId: 'google/gemini-2.0-flash',
    displayName: 'Gemini 2.0 Flash',
    vendor: 'Google',
    family: 'Gemini 2.0',
    contextWindow: 1048576,
    capabilities: ['chat', 'vision', 'tools'],
    aliases: ['gemini-2.0-flash', 'gemini-2.0-flash-001', 'gemini-2.0-flash-lite'],
  },
  {
    canonicalId: 'meta-llama/llama-3.3-70b-instruct',
    displayName: 'Llama 3.3 70B Instruct',
    vendor: 'Meta',
    family: 'Llama 3.3',
    contextWindow: 131072,
    parameterScale: '70B',
    capabilities: ['chat', 'tools', 'code'],
    aliases: [
      'llama-3.3-70b-instruct',
      'llama-3.3-70b-versatile',
      'llama-3.3-70b',
      'llama3.3-70b',
      'llama-v3p3-70b-instruct',
      'meta-llama/llama-3.3-70b-instruct-turbo',
    ],
  },
  {
    canonicalId: 'meta-llama/llama-3.1-8b-instruct',
    displayName: 'Llama 3.1 8B Instruct',
    vendor: 'Meta',
    family: 'Llama 3.1',
    contextWindow: 131072,
    parameterScale: '8B',
    capabilities: ['chat', 'tools'],
    aliases: ['llama-3.1-8b-instruct', 'llama-3.1-8b-instant', 'llama-3.1-8b', 'llama3.1-8b', 'llama-v3p1-8b-instruct'],
  },
  {
    canonicalId: 'meta-llama/llama-3.1-70b-instruct',
    displayName: 'Llama 3.1 70B Instruct',
    vendor: 'Meta',
    family: 'Llama 3.1',
    contextWindow: 131072,
    parameterScale: '70B',
    capabilities: ['chat', 'tools', 'code'],
    aliases: ['llama-3.1-70b-instruct', 'llama-3.1-70b', 'llama3.1-70b', 'llama-v3p1-70b-instruct'],
  },
  {
    canonicalId: 'meta-llama/llama-4-scout-17b-16e-instruct',
    displayName: 'Llama 4 Scout 17B',
    vendor: 'Meta',
    family: 'Llama 4',
    contextWindow: 512000,
    parameterScale: '17B-16E',
    capabilities: ['chat', 'vision', 'tools'],
    aliases: ['llama-4-scout', 'llama-4-scout-17b-16e-instruct', 'meta-llama/llama-4-scout'],
  },
  {
    canonicalId: 'deepseek/deepseek-r1',
    displayName: 'DeepSeek R1',
    vendor: 'DeepSeek',
    family: 'DeepSeek R1',
    contextWindow: 128000,
    parameterScale: '671B MoE',
    capabilities: ['chat', 'reasoning', 'code'],
    aliases: ['deepseek-r1', 'deepseek-reasoner', 'deepseek-r1-0528', 'deepseek-ai/deepseek-r1'],
  },
  {
    canonicalId: 'deepseek/deepseek-chat',
    displayName: 'DeepSeek V3',
    vendor: 'DeepSeek',
    family: 'DeepSeek V3',
    contextWindow: 128000,
    parameterScale: '671B MoE',
    capabilities: ['chat', 'tools', 'code'],
    aliases: ['deepseek-chat', 'deepseek-v3', 'deepseek-v3-0324', 'deepseek-ai/deepseek-v3'],
  },
  {
    canonicalId: 'qwen/qwen-2.5-72b-instruct',
    displayName: 'Qwen 2.5 72B Instruct',
    vendor: 'Qwen',
    family: 'Qwen 2.5',
    contextWindow: 131072,
    parameterScale: '72B',
    capabilities: ['chat', 'tools', 'code'],
    aliases: ['qwen-2.5-72b-instruct', 'qwen2.5-72b-instruct', 'qwen/qwen2.5-72b-instruct', 'qwen-2.5-72b'],
  },
  {
    canonicalId: 'qwen/qwen-2.5-coder-32b-instruct',
    displayName: 'Qwen 2.5 Coder 32B',
    vendor: 'Qwen',
    family: 'Qwen 2.5',
    contextWindow: 131072,
    parameterScale: '32B',
    capabilities: ['chat', 'code'],
    aliases: ['qwen-2.5-coder-32b-instruct', 'qwen2.5-coder-32b-instruct', 'qwen-2.5-coder-32b'],
  },
  {
    canonicalId: 'mistralai/mistral-large',
    displayName: 'Mistral Large',
    vendor: 'Mistral',
    family: 'Mistral Large',
    contextWindow: 128000,
    parameterScale: '123B',
    capabilities: ['chat', 'tools', 'code'],
    aliases: ['mistral-large', 'mistral-large-latest', 'mistral-large-2411', 'mistral-large-2407'],
  },
  {
    canonicalId: 'x-ai/grok-3',
    displayName: 'Grok 3',
    vendor: 'xAI',
    family: 'Grok 3',
    contextWindow: 131072,
    capabilities: ['chat', 'reasoning', 'tools'],
    aliases: ['grok-3', 'grok-3-beta', 'grok-3-latest'],
  },
];

const VENDOR_DISPLAY_MAP: Record<string, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  google: 'Google',
  'meta-llama': 'Meta',
  meta: 'Meta',
  deepseek: 'DeepSeek',
  'deepseek-ai': 'DeepSeek',
  qwen: 'Qwen',
  mistralai: 'Mistral',
  mistral: 'Mistral',
  'x-ai': 'xAI',
  xai: 'xAI',
  cohere: 'Cohere',
  groq: 'Groq',
  fireworks: 'Fireworks',
  together: 'Together',
  'black-forest-labs': 'Black Forest Labs',
  bfl: 'Black Forest Labs',
  stabilityai: 'Stability AI',
  stability: 'Stability AI',
  togethercomputer: 'Together',
  bedrock: 'AWS Bedrock',
  azure: 'Azure',
  ollama: 'Ollama',
  nvidia: 'NVIDIA',
  nousresearch: 'Nous Research',
  '01-ai': '01.AI',
  perplexity: 'Perplexity',
  amazon: 'Amazon',
};

const KNOWN_QUANTIZATIONS = [
  'fp8',
  'bf16',
  'fp16',
  'int4',
  'int8',
  'awq',
  'gptq',
  'gguf',
  'q4_k_m',
  'q8_0',
  'hf',
  'maas',
];

const FLAVOR_TOKENS = new Set([
  'instruct',
  'chat',
  'turbo',
  'versatile',
  'instant',
  'latest',
  'preview',
  'exp',
  'experimental',
  'beta',
  'it',
  'distill',
  'hf',
  'free',
  'online',
  'nitro',
  'floor',
  'exacto',
  'maas',
]);

const GENERIC_PATH_PREFIXES = new Set(['models', 'model', 'v1', 'v1beta', 'openai', 'deployments']);

export function serializeModelId(rawModelId: string): string {
  return rawModelId.trim().toLowerCase().replace(/\s+/g, '-');
}

function normalizeModelSlug(input: string): {
  vendorPrefix: string | null;
  routingTags: string[];
  quantization: string | null;
  versionStamp: string | null;
  slug: string;
} {
  let working = serializeModelId(input);

  // Strip Hugging Face namespace wrappers (hf:org/model or hf.co/org/model)
  if (working.startsWith('hf:')) {
    working = working.slice(3);
  } else if (working.startsWith('hf.co/')) {
    working = working.slice(6);
  } else if (working.startsWith('huggingface.co/')) {
    working = working.slice(15);
  }

  // Extract routing tags vs Ollama parameter tags (e.g., qwen2.5:14b vs claude:free vs bedrock :0)
  const routingTags: string[] = [];
  const colonIdx = working.indexOf(':');
  if (colonIdx !== -1) {
    const tagPart = working.slice(colonIdx + 1);
    working = working.slice(0, colonIdx);
    if (tagPart) {
      const subParts = tagPart.split(':').filter(Boolean);
      for (const tag of subParts) {
        if (/^\d+(?:\.\d+)?b(?:[-_].*)?$/i.test(tag)) {
          const sizeMatch = tag.match(/^(\d+(?:\.\d+)?b)/i);
          if (sizeMatch && !working.includes(sizeMatch[1])) {
            working = `${working}-${sizeMatch[1].toLowerCase()}`;
          }
          const remainder = tag.slice(sizeMatch![1].length).replace(/^[-_]+/, '');
          if (remainder) routingTags.push(remainder);
        } else if (!/^\d+$/.test(tag)) {
          routingTags.push(tag);
        }
      }
    }
  }

  const atIdx = working.indexOf('@');
  if (atIdx !== -1) {
    const atPart = working.slice(atIdx + 1);
    working = working.slice(0, atIdx);
    if (atPart) {
      routingTags.push(atPart);
    }
  }

  // Strip vendor/host path prefixes cleanly without assuming OpenRouter format
  let vendorPrefix: string | null = null;
  if (working.startsWith('accounts/')) {
    const parts = working.split('/').filter(Boolean);
    if (parts.length >= 4 && parts[2] === 'models') {
      vendorPrefix = parts[1];
      working = parts.slice(3).join('/');
    } else if (parts.length >= 2) {
      working = parts[parts.length - 1];
    }
  } else if (working.startsWith('publishers/')) {
    const parts = working.split('/').filter(Boolean);
    if (parts.length >= 4 && parts[2] === 'models') {
      vendorPrefix = parts[1];
      working = parts.slice(3).join('/');
    }
  } else if (working.includes('/')) {
    const parts = working.split('/').filter(Boolean);
    if (parts.length >= 2 && GENERIC_PATH_PREFIXES.has(parts[0])) {
      // e.g. Gemini OpenAI-compat "models/gemini-2.5-flash" -> bare slug without fake vendor
      working = parts.slice(1).join('/');
    } else if (parts.length >= 2) {
      vendorPrefix = parts[0];
      working = parts.slice(1).join('/');
    }
  } else {
    // Handle AWS Bedrock dot prefixes: anthropic.claude-..., meta.llama3-...
    const dotMatch = working.match(/^(anthropic|meta|amazon|mistral|cohere|deepseek|ai21)\.(.+)$/);
    if (dotMatch) {
      vendorPrefix = dotMatch[1] === 'meta' ? 'meta-llama' : dotMatch[1];
      working = dotMatch[2];
    }
  }

  // Normalize underscores to hyphens
  working = working.replace(/_/g, '-');

  // Convert Fireworks v3p3 -> 3.3, v3p1 -> 3.1
  working = working.replace(/v(\d+)p(\d+)/g, '$1.$2');

  // Strip trailing AWS Bedrock revision suffixes (-v1, -v2)
  working = working.replace(/-v\d+$/, '');

  // Normalize compact model names like gpt4o, claude35sonnet, gemini25flash, llama3.3, qwen2.5
  working = working
    .replace(/^gpt(\d)/, 'gpt-$1')
    .replace(/^llama(\d)/, 'llama-$1')
    .replace(/^qwen(\d)/, 'qwen-$1')
    .replace(/^gemini(\d)(\d)([a-z])/, 'gemini-$1.$2-$3')
    .replace(/^gemini(\d)/, 'gemini-$1')
    .replace(/^claude(\d)(\d)([a-z])/, 'claude-$1.$2-$3')
    .replace(/^claude(\d)/, 'claude-$1');

  // Extract quantization/packaging suffix (may appear before or after date stamp)
  let quantization: string | null = null;
  for (const q of KNOWN_QUANTIZATIONS) {
    if (working.endsWith(`-${q}`)) {
      quantization = q;
      working = working.slice(0, -(q.length + 1));
      break;
    }
  }

  // Extract date/version stamps like -2024-11-20, -20241022, -03-25, -001, -0528
  let versionStamp: string | null = null;
  const datePatterns = [
    /-(\d{4}-\d{2}-\d{2})$/,
    /-(\d{8})$/,
    /-(\d{4})$/,
    /-(\d{2}-\d{2})$/,
    /-(\d{3})$/,
  ];
  for (const regex of datePatterns) {
    const match = working.match(regex);
    if (match) {
      versionStamp = match[1];
      working = working.slice(0, -match[0].length);
      break;
    }
  }

  // Re-check quantization if date stamp followed quantization
  if (!quantization) {
    for (const q of KNOWN_QUANTIZATIONS) {
      if (working.endsWith(`-${q}`)) {
        quantization = q;
        working = working.slice(0, -(q.length + 1));
        break;
      }
    }
  }

  // Normalize version dots vs hyphens (e.g., claude-3-5-sonnet -> claude-3.5-sonnet)
  working = working.replace(/(\d)-(\d)(?=-|$)/g, '$1.$2');

  return {
    vendorPrefix,
    routingTags,
    quantization,
    versionStamp,
    slug: working,
  };
}

function tokenizeModel(slug: string, includeFlavor: boolean = false): string[] {
  return slug
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 0 && (includeFlavor || !FLAVOR_TOKENS.has(t)));
}

export function computeCoreSignature(slug: string): string {
  return tokenizeModel(slug, false).join('-');
}

function computeEditSimilarity(a: string, b: string): number {
  const s1 = a.toLowerCase().replace(/[^a-z0-9.]/g, '');
  const s2 = b.toLowerCase().replace(/[^a-z0-9.]/g, '');
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  const maxLen = Math.max(s1.length, s2.length);
  if (maxLen === 0) return 1;

  // Bounded Levenshtein distance
  let prev = new Array<number>(s2.length + 1);
  let curr = new Array<number>(s2.length + 1);
  for (let j = 0; j <= s2.length; j++) prev[j] = j;

  for (let i = 1; i <= s1.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= s2.length; j++) {
      const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  return Math.max(0, 1 - prev[s2.length] / maxLen);
}

function computePrefixContainment(a: string, b: string): number {
  const s1 = a.toLowerCase().replace(/[^a-z0-9.]/g, '');
  const s2 = b.toLowerCase().replace(/[^a-z0-9.]/g, '');
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  if (s1.includes(s2) || s2.includes(s1)) {
    return Math.min(s1.length, s2.length) / Math.max(s1.length, s2.length);
  }
  let prefixLen = 0;
  const minLen = Math.min(s1.length, s2.length);
  while (prefixLen < minLen && s1[prefixLen] === s2[prefixLen]) {
    prefixLen++;
  }
  return prefixLen / Math.max(s1.length, s2.length);
}

function computeBigramDiceSimilarity(a: string, b: string): number {
  const s1 = a.toLowerCase().replace(/[^a-z0-9]/g, '');
  const s2 = b.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  if (s1.length < 2 || s2.length < 2) {
    return s1 === s2 ? 1 : 0;
  }

  const bigrams1 = new Map<string, number>();
  for (let i = 0; i < s1.length - 1; i++) {
    const bg = s1.slice(i, i + 2);
    bigrams1.set(bg, (bigrams1.get(bg) ?? 0) + 1);
  }

  let matches = 0;
  for (let i = 0; i < s2.length - 1; i++) {
    const bg = s2.slice(i, i + 2);
    const count = bigrams1.get(bg) ?? 0;
    if (count > 0) {
      matches += 1;
      bigrams1.set(bg, count - 1);
    }
  }

  return (2 * matches) / (s1.length - 1 + (s2.length - 1));
}

function inferVendorFromSlug(slug: string, vendorPrefix: string | null): string {
  if (vendorPrefix && VENDOR_DISPLAY_MAP[vendorPrefix]) {
    return VENDOR_DISPLAY_MAP[vendorPrefix];
  }
  if (
    slug.startsWith('gpt-') ||
    /^o\d/.test(slug) ||
    slug.startsWith('text-embedding') ||
    slug.startsWith('dall-e') ||
    slug.startsWith('chatgpt-image')
  ) {
    return 'OpenAI';
  }
  if (slug.startsWith('claude-')) return 'Anthropic';
  if (slug.startsWith('gemini-') || slug.startsWith('gemma-') || slug.startsWith('imagen')) return 'Google';
  if (slug.startsWith('llama-') || slug.startsWith('llama')) return 'Meta';
  if (slug.startsWith('deepseek-')) return 'DeepSeek';
  if (slug.startsWith('qwen') || slug.startsWith('qwq')) return 'Qwen';
  if (slug.startsWith('mistral') || slug.startsWith('mixtral') || slug.startsWith('codestral')) return 'Mistral';
  if (slug.startsWith('grok-')) return 'xAI';
  if (slug.startsWith('command-')) return 'Cohere';
  if (slug.startsWith('flux')) return 'Black Forest Labs';
  if (slug.startsWith('stable-diffusion') || slug.startsWith('sdxl') || slug.startsWith('sd3')) {
    return 'Stability AI';
  }
  return vendorPrefix ? vendorPrefix.charAt(0).toUpperCase() + vendorPrefix.slice(1) : 'Custom';
}

export function inferModality(slug: string): ModelModality {
  const s = slug.toLowerCase();
  if (
    s.includes('embed') ||
    s.startsWith('bge-') ||
    s.startsWith('e5-') ||
    s.includes('nomic-embed') ||
    s.includes('mxbai-embed')
  ) {
    return 'embeddings';
  }
  if (
    s.includes('whisper') ||
    s.startsWith('tts-') ||
    s.includes('-tts') ||
    s.includes('transcribe') ||
    s.includes('realtime') ||
    s.includes('audio-preview')
  ) {
    return 'audio';
  }
  if (
    s.includes('dall-e') ||
    s.includes('dalle') ||
    s.includes('gpt-image') ||
    s.includes('chatgpt-image') ||
    s.includes('imagen') ||
    s.includes('stable-diffusion') ||
    s.includes('sdxl') ||
    s.startsWith('sd3') ||
    s.startsWith('flux') ||
    s.includes('-image-') ||
    s.endsWith('-image') ||
    s.includes('recraft') ||
    s.includes('ideogram') ||
    s.includes('seedream') ||
    s.startsWith('veo') ||
    s.startsWith('sora')
  ) {
    return 'image';
  }
  if (s.includes('moderation') || s.includes('llama-guard') || s.includes('shieldgemma')) {
    return 'moderation';
  }
  if (s === 'babbage-002' || s === 'davinci-002' || s.startsWith('babbage') || s.startsWith('davinci')) {
    return 'legacy';
  }
  return 'chat';
}

export function inferCapabilities(slug: string, modality?: ModelModality): ModelCapability[] {
  const mod = modality ?? inferModality(slug);
  if (mod === 'embeddings') return ['embeddings'];
  if (mod === 'image') return ['image'];
  if (mod !== 'chat') return [];

  const s = slug.toLowerCase();
  const caps = new Set<ModelCapability>(['chat']);
  if (
    s.includes('r1') ||
    s.includes('reason') ||
    s.includes('qwq') ||
    /^o[134](?:-|$)/.test(s) ||
    s.includes('thinking') ||
    s.includes('opus')
  ) {
    caps.add('reasoning');
  }
  if (
    s.includes('coder') ||
    s.includes('codestral') ||
    s.includes('devstral') ||
    s.includes('code') ||
    s.includes('coding')
  ) {
    caps.add('code');
  }
  if (s.includes('vision') || s.includes('-vl') || s.includes('4o') || s.includes('gemini') || s.includes('claude-3') || s.includes('claude-4') || s.includes('pixtral')) {
    caps.add('vision');
  }
  if (!s.includes('r1')) {
    caps.add('tools');
  }
  return Array.from(caps);
}

export function inferTier(slug: string): ModelTier {
  const s = slug.toLowerCase();
  if (
    /\b(mini|flash|haiku|nano|lite|instant|small|micro|tiny|fast)\b/.test(s) ||
    /-(mini|flash|haiku|nano|lite|instant|small|micro|tiny|fast)(?:-|$)/.test(s) ||
    /(?:^|-)([1-9]|1[0-2])b(?:-|$)/.test(s)
  ) {
    return 'mini';
  }
  if (
    /\b(pro|opus|large|max|ultra|flagship|heavy|sonnet)\b/.test(s) ||
    /-(pro|opus|large|max|ultra|flagship|heavy|sonnet)(?:-|$)/.test(s) ||
    /(?:^|-)(70|72|123|235|405|671)b(?:-|$)/.test(s) ||
    s.includes('gpt-4o') ||
    s.includes('gpt-4.1') ||
    s.includes('gpt-5') ||
    s.includes('grok-3') ||
    s.includes('deepseek-r1') ||
    s.includes('deepseek-chat')
  ) {
    return 'flagship';
  }
  return 'balanced';
}

function inferParameterScale(slug: string): string | null {
  const match = slug.match(/(\d+(?:\.\d+)?b)(?:-(\d+e))?/i);
  if (!match) return null;
  return match[2] ? `${match[1].toUpperCase()}-${match[2].toUpperCase()}` : match[1].toUpperCase();
}

export function extractNumericBillions(scale: string | null): number | null {
  if (!scale) return null;
  const m = scale.match(/^(\d+(?:\.\d+)?)B/i);
  return m ? Number(m[1]) : null;
}

interface IndexedCatalogEntry {
  entry: CatalogModelEntry;
  entrySlug: string;
  entryTokens: string[];
  modality: 'chat' | 'embeddings' | 'image';
  tier: ModelTier;
}

const CATALOG_INDEX: {
  exactMap: Map<string, IndexedCatalogEntry>;
  aliasSlugMap: Map<string, IndexedCatalogEntry>;
  items: IndexedCatalogEntry[];
} = (() => {
  const exactMap = new Map<string, IndexedCatalogEntry>();
  const aliasSlugMap = new Map<string, IndexedCatalogEntry>();
  const items: IndexedCatalogEntry[] = [];

  for (const entry of KNOWN_MODELS_CATALOG) {
    const entrySlug = entry.canonicalId.split('/').pop() ?? entry.canonicalId;
    const indexed: IndexedCatalogEntry = {
      entry,
      entrySlug,
      entryTokens: tokenizeModel(entrySlug),
      modality: entry.capabilities.includes('embeddings')
        ? 'embeddings'
        : entry.capabilities.includes('image')
          ? 'image'
          : 'chat',
      tier: inferTier(entrySlug),
    };
    items.push(indexed);
    exactMap.set(entry.canonicalId.toLowerCase(), indexed);
    if (!aliasSlugMap.has(entrySlug)) {
      aliasSlugMap.set(entrySlug, indexed);
    }
    for (const alias of entry.aliases) {
      const normalized = normalizeModelSlug(alias).slug;
      if (normalized && !aliasSlugMap.has(normalized)) {
        aliasSlugMap.set(normalized, indexed);
      }
    }
  }

  return { exactMap, aliasSlugMap, items };
})();

const PARSE_MODEL_CACHE = new Map<string, ParsedModelInfo>();
const MAX_PARSE_CACHE_SIZE = 2000;

export function parseModelId(rawModelId: string): ParsedModelInfo {
  const cached = PARSE_MODEL_CACHE.get(rawModelId);
  if (cached) {
    return cached;
  }

  const result = parseModelIdUncached(rawModelId);
  if (PARSE_MODEL_CACHE.size >= MAX_PARSE_CACHE_SIZE) {
    const oldestKey = PARSE_MODEL_CACHE.keys().next().value;
    if (oldestKey !== undefined) {
      PARSE_MODEL_CACHE.delete(oldestKey);
    }
  }
  PARSE_MODEL_CACHE.set(rawModelId, result);
  return result;
}

function parseModelIdUncached(rawModelId: string): ParsedModelInfo {
  const trimmed = rawModelId.trim();
  const serialized = serializeModelId(rawModelId);
  const { vendorPrefix, routingTags, quantization, versionStamp, slug } = normalizeModelSlug(serialized);
  const modality = inferModality(slug);
  const tier = inferTier(slug);

  // 1. Exact canonical or pre-indexed normalized alias lookup in O(1)
  const exactIndexed = CATALOG_INDEX.exactMap.get(serialized);
  if (exactIndexed) {
    const { entry } = exactIndexed;
    return {
      raw: rawModelId,
      trimmed,
      vendorPrefix,
      routingTags,
      quantization,
      versionStamp,
      normalizedSlug: slug,
      canonicalId: entry.canonicalId,
      displayName: entry.displayName,
      vendor: entry.vendor,
      family: entry.family,
      modality: exactIndexed.modality,
      tier: exactIndexed.tier,
      contextWindow: entry.contextWindow,
      parameterScale: entry.parameterScale ?? null,
      capabilities: entry.capabilities,
      confidence: 1.0,
      matchReason: 'Exact canonical model ID match',
    };
  }

  const aliasIndexed = CATALOG_INDEX.aliasSlugMap.get(slug);
  if (aliasIndexed) {
    const { entry } = aliasIndexed;
    return {
      raw: rawModelId,
      trimmed,
      vendorPrefix,
      routingTags,
      quantization,
      versionStamp,
      normalizedSlug: slug,
      canonicalId: entry.canonicalId,
      displayName: entry.displayName,
      vendor: entry.vendor,
      family: entry.family,
      modality: aliasIndexed.modality,
      tier: aliasIndexed.tier,
      contextWindow: entry.contextWindow,
      parameterScale: entry.parameterScale ?? null,
      capabilities: entry.capabilities,
      confidence: 0.96,
      matchReason: 'Normalized alias & tag resolution',
    };
  }

  // 2. Token-similarity match against catalog
  const reqTokens = tokenizeModel(slug);
  let bestIndexed: IndexedCatalogEntry | null = null;
  let bestScore = 0;

  if (reqTokens.length > 0) {
    for (const item of CATALOG_INDEX.items) {
      const entryTokens = item.entryTokens;
      const overlap = reqTokens.filter((t) => entryTokens.includes(t)).length;
      const union = new Set([...reqTokens, ...entryTokens]).size;
      const jaccard = union > 0 ? overlap / union : 0;

      if (jaccard > bestScore && overlap >= Math.min(2, entryTokens.length)) {
        bestScore = jaccard;
        bestIndexed = item;
      }
    }
  }

  if (bestIndexed && bestScore >= 0.6) {
    const { entry } = bestIndexed;
    return {
      raw: rawModelId,
      trimmed,
      vendorPrefix,
      routingTags,
      quantization,
      versionStamp,
      normalizedSlug: slug,
      canonicalId: entry.canonicalId,
      displayName: entry.displayName,
      vendor: entry.vendor,
      family: entry.family,
      modality: bestIndexed.modality,
      tier: inferTier(entry.canonicalId),
      contextWindow: entry.contextWindow,
      parameterScale: entry.parameterScale ?? inferParameterScale(slug),
      capabilities: entry.capabilities,
      confidence: Number((0.75 + bestScore * 0.2).toFixed(2)),
      matchReason: 'Fuzzy token signature match against catalog',
    };
  }

  // 3. Heuristic fallback for arbitrary / unseen / custom model IDs (avoid forcing fake vendor/ prefixes)
  const vendor = inferVendorFromSlug(slug, vendorPrefix);
  const effectiveSlug = slug || serialized;
  const canonicalId = vendorPrefix
    ? `${vendorPrefix}/${effectiveSlug}`
    : vendor !== 'Custom'
      ? `${vendor.toLowerCase().replace(/\s+/g, '-')}/${effectiveSlug}`
      : effectiveSlug;
  const displayName = (slug || trimmed)
    .split('-')
    .map((part) => (part.length <= 3 ? part.toUpperCase() : part.charAt(0).toUpperCase() + part.slice(1)))
    .join(' ');

  return {
    raw: rawModelId,
    trimmed,
    vendorPrefix,
    routingTags,
    quantization,
    versionStamp,
    normalizedSlug: slug,
    canonicalId,
    displayName,
    vendor,
    family: displayName.split(' ').slice(0, 2).join(' '),
    modality,
    tier,
    contextWindow: null,
    parameterScale: inferParameterScale(slug),
    capabilities: inferCapabilities(slug, modality),
    confidence: 0.6,
    matchReason: 'Dynamic vendor & capability heuristic inference',
  };
}

function scoreCandidateUnified(
  parsedReq: ParsedModelInfo,
  candidateId: string,
  targetModality: 'chat' | 'embeddings' | 'image'
): { score: number; reason: string } {
  const candTrimmed = candidateId.trim();
  const reqTrimmed = parsedReq.trimmed;

  // 1. Direct string equality after serialization (100%)
  if (serializeModelId(candTrimmed) === serializeModelId(reqTrimmed)) {
    return {
      score: 100,
      reason: `Exact model ID match (${candTrimmed})`,
    };
  }

  const parsedCand = parseModelId(candTrimmed);

  // Strict modality compatibility gate (never route chat -> whisper/tts/dall-e/embeddings/moderation)
  if (parsedCand.modality !== targetModality) {
    return { score: -1, reason: 'Incompatible modality' };
  }

  // 2. Canonical model equivalence (95%) — bridges `provider/model` and bare `model` formats
  if (parsedCand.canonicalId === parsedReq.canonicalId) {
    return {
      score: 95,
      reason: `Canonical equivalence (${parsedReq.canonicalId} → ${candTrimmed})`,
    };
  }

  // 3. Normalized slug equality (93%) — handles provider prefixes, routing tags, and timestamps seamlessly
  if (parsedCand.normalizedSlug.length > 0 && parsedCand.normalizedSlug === parsedReq.normalizedSlug) {
    return {
      score: 93,
      reason: `Normalized slug match (${parsedReq.normalizedSlug} → ${candTrimmed})`,
    };
  }

  // 3b. Flavor-neutral core signature match (91%) — e.g. my-org/nova-7b-instruct vs nova-7b-chat
  const reqCore = computeCoreSignature(parsedReq.normalizedSlug);
  const candCore = computeCoreSignature(parsedCand.normalizedSlug);
  if (
    reqCore.length > 2 &&
    reqCore === candCore &&
    parsedReq.tier === parsedCand.tier &&
    parsedReq.capabilities.includes('reasoning') === parsedCand.capabilities.includes('reasoning')
  ) {
    return {
      score: 91,
      reason: `Core model signature match (${reqCore} → ${candTrimmed})`,
    };
  }

  // 4. Unified similarity search scoring (15..89) across lexical, edit distance, prefix/substring, family, capability, and scale signals
  let score = 14;
  const reasons: string[] = [];

  // Lexical token overlap (against normalized slug, core signature, and canonical slug)
  const reqTokens = Array.from(
    new Set([
      ...tokenizeModel(parsedReq.normalizedSlug),
      ...tokenizeModel(parsedReq.canonicalId.split('/').pop() ?? ''),
    ])
  );
  const candTokens = Array.from(
    new Set([
      ...tokenizeModel(parsedCand.normalizedSlug),
      ...tokenizeModel(parsedCand.canonicalId.split('/').pop() ?? ''),
    ])
  );

  if (reqTokens.length > 0 && candTokens.length > 0) {
    const overlap = reqTokens.filter((t) => candTokens.includes(t)).length;
    const union = new Set([...reqTokens, ...candTokens]).size;
    const jaccard = union > 0 ? overlap / union : 0;
    score += jaccard * 26;
    if (jaccard >= 0.4) {
      reasons.push('lexical token overlap');
    }
  }

  // Character bigram Dice + bounded Levenshtein edit distance + shared prefix/substring containment
  const reqCompare = reqCore || parsedReq.normalizedSlug;
  const candCompare = candCore || parsedCand.normalizedSlug;
  const dice = computeBigramDiceSimilarity(reqCompare, candCompare);
  const editSim = computeEditSimilarity(reqCompare, candCompare);
  const containment = computePrefixContainment(reqCompare, candCompare);
  score += dice * 10 + editSim * 10 + containment * 7;
  if (editSim >= 0.7 || containment >= 0.65) {
    reasons.push('string similarity');
  }

  // Family & vendor affinity
  if (
    parsedReq.family &&
    parsedCand.family &&
    parsedReq.family.toLowerCase() === parsedCand.family.toLowerCase()
  ) {
    score += 13;
    reasons.push('same model family');
  } else if (
    parsedReq.vendor !== 'Custom' &&
    parsedCand.vendor !== 'Custom' &&
    parsedReq.vendor === parsedCand.vendor
  ) {
    score += 6;
    reasons.push(`same vendor (${parsedCand.vendor})`);
  }

  // Capability alignment
  if (parsedReq.capabilities.includes('reasoning')) {
    if (parsedCand.capabilities.includes('reasoning')) {
      score += 8;
      reasons.push('reasoning');
    } else {
      score -= 3;
    }
  } else if (parsedCand.capabilities.includes('reasoning')) {
    score -= 4;
  }
  if (parsedReq.capabilities.includes('code') && parsedCand.capabilities.includes('code')) {
    score += 6;
    reasons.push('code');
  }
  if (parsedReq.capabilities.includes('vision')) {
    if (parsedCand.capabilities.includes('vision')) {
      score += 8;
      reasons.push('vision');
    } else {
      score -= 2;
    }
  }

  // Size tier & parameter scale alignment (penalize large scale mismatches when both specify B)
  if (parsedReq.tier === parsedCand.tier) {
    score += 8;
    reasons.push(`${parsedCand.tier} tier`);
  } else if (
    (parsedReq.tier === 'balanced' && parsedCand.tier === 'flagship') ||
    (parsedReq.tier === 'flagship' && parsedCand.tier === 'balanced')
  ) {
    score += 3;
  }

  const reqB = extractNumericBillions(parsedReq.parameterScale);
  const candB = extractNumericBillions(parsedCand.parameterScale);
  if (reqB !== null && candB !== null) {
    const ratio = Math.min(reqB, candB) / Math.max(reqB, candB);
    if (ratio >= 0.85) {
      score += 8;
    } else if (ratio < 0.35) {
      score -= 10;
    }
  }

  // Modern workhorse preference vs outdated legacy chat weights
  const lower = candTrimmed.toLowerCase();
  if (
    lower.includes('gpt-4.1') ||
    lower.includes('gpt-4o') ||
    lower.includes('gemini-2.5') ||
    lower.includes('claude-sonnet-4') ||
    lower.includes('claude-3.7') ||
    lower.includes('claude-3-7') ||
    lower.includes('llama-3.3') ||
    lower.includes('llama-4') ||
    lower.includes('deepseek-chat') ||
    lower.includes('deepseek-v3') ||
    lower.includes('deepseek-r1') ||
    lower.includes('qwen-2.5') ||
    lower.includes('qwen2.5')
  ) {
    score += 5;
  }
  if (
    lower.includes('gpt-3.5') ||
    lower.includes('-0314') ||
    lower.includes('-0613') ||
    lower.includes('search-preview') ||
    lower.includes('audio') ||
    lower.includes('realtime')
  ) {
    score -= 9;
  }

  const finalScore = Math.max(15, Math.min(89, Math.round(score)));
  const summary = reasons.length > 0 ? reasons.join(', ') : `${parsedCand.tier} ${targetModality}`;
  return {
    score: finalScore,
    reason: `Similarity search ${finalScore}% (${summary} → ${candTrimmed})`,
  };
}

export function searchCompatibleProviderModels(
  requestedModel: string,
  providerModels: string[],
  options?: UnifiedMatchOptions
): Array<{ upstreamModelId: string; score: number; reason: string }> {
  const excluded = new Set((options?.excludeModelIds ?? []).map((m) => serializeModelId(m)));
  const serializedReq = serializeModelId(requestedModel);
  const parsedReq = parseModelId(serializedReq);
  const targetModality: 'chat' | 'embeddings' | 'image' =
    options?.preferredModality ??
    (parsedReq.modality === 'embeddings'
      ? 'embeddings'
      : parsedReq.modality === 'image'
        ? 'image'
        : 'chat');

  const results: Array<{ upstreamModelId: string; score: number; reason: string }> = [];

  for (const candidate of providerModels) {
    const trimmed = candidate.trim();
    if (!trimmed || excluded.has(serializeModelId(trimmed))) {
      continue;
    }

    const { score, reason } = scoreCandidateUnified(parsedReq, trimmed, targetModality);
    if (score > 0) {
      results.push({
        upstreamModelId: trimmed,
        score,
        reason,
      });
    }
  }

  results.sort((a, b) => b.score - a.score);
  return results;
}

export function matchModelUnified(
  requestedModel: string,
  providerModels: string[],
  options?: UnifiedMatchOptions
): UnifiedModelMatchResult {
  const reqSerialized = serializeModelId(requestedModel);
  if (!reqSerialized || providerModels.length === 0) {
    return {
      matched: false,
      upstreamModelId: reqSerialized,
      score: 0,
      reason: 'Provider has no available models to search',
      topAlternatives: [],
    };
  }

  const ranked = searchCompatibleProviderModels(reqSerialized, providerModels, options);
  if (ranked.length === 0) {
    return {
      matched: false,
      upstreamModelId: reqSerialized,
      score: 0,
      reason: 'No compatible model found on provider',
      topAlternatives: [],
    };
  }

  const best = ranked[0];
  return {
    matched: true,
    upstreamModelId: best.upstreamModelId,
    score: best.score,
    reason: best.reason,
    topAlternatives: ranked.slice(0, 3).map((r) => ({
      modelId: r.upstreamModelId,
      score: r.score,
    })),
  };
}
