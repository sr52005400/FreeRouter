export const APP_VERSION = 'v1.0.0-beta';

export interface ChangelogChangeItem {
  category: 'Added' | 'Changed' | 'Removed' | 'Fixed';
  text: string;
}

export interface ChangelogEntry {
  version: string;
  date: string;
  channel: 'Beta' | 'Release';
  title: string;
  summary: string;
  changes: ChangelogChangeItem[];
}

export const CHANGELOG_ENTRIES: ChangelogEntry[] = [
  {
    version: 'v1.0.0-beta',
    date: '2026-12-13',
    channel: 'Beta',
    title: 'Per-Provider Rate Limits, Exponential Backoff & Changelogs',
    summary:
      'Removes the fixed global gateway rate limit in favor of optional per-provider quotas and adaptive upstream exponential backoff, alongside versioned release notes.',
    changes: [
      {
        category: 'Removed',
        text: 'Removed the global 6 req/s IP rate limit across /api/v1/* info, model resolution, and inference passthrough endpoints.',
      },
      {
        category: 'Added',
        text: 'Added optional per-provider rate limits in Key Vault configurable per second, per minute, or per day (setting 0 assumes unlimited / no rate limits).',
      },
      {
        category: 'Added',
        text: 'Added adaptive native rate-limit discovery using exponential backoff (respecting upstream Retry-After headers and resetting automatically on recovery) when custom rate limits are disabled.',
      },
      {
        category: 'Added',
        text: 'Added the Changelogs view and exposed v1.0.0-beta release versioning across the UI and /api/v1 service manifest.',
      },
      {
        category: 'Fixed',
        text: 'Fixed Playground React hook stability, accessibility labels, and responsive mobile model-picker dropdown sizing.',
      },
    ],
  },
  {
    version: 'v0.9.0',
    date: '2026-12-10',
    channel: 'Release',
    title: 'Lossless Meta-Models & Interactive Chat Playground',
    summary:
      'Unified model deduplication across hosts under the shortest ID and introduced a multi-thread streaming playground with live inspection.',
    changes: [
      {
        category: 'Added',
        text: 'Merged equivalent models from multiple upstream providers into canonical meta-models using the shortest string identifier.',
      },
      {
        category: 'Added',
        text: 'Shipped the interactive Playground with local thread history, reasoning effort controls, markdown rendering, and code snippets.',
      },
      {
        category: 'Changed',
        text: 'Improved live /api/v1/models and /api/v1/models/resolve scoring for vendor-prefixed, dated, and quantized model slugs.',
      },
    ],
  },
  {
    version: 'v0.8.0',
    date: '2026-12-06',
    channel: 'Release',
    title: 'Multi-Protocol API Gateway',
    summary:
      'Expanded FreeRouter beyond Chat Completions to translate Responses API, Anthropic Messages, Embeddings, and Image workflows.',
    changes: [
      {
        category: 'Added',
        text: 'Added OpenAI Responses API (/api/v1/responses) and Anthropic Messages (/api/v1/messages) SSE stream translators.',
      },
      {
        category: 'Added',
        text: 'Added modality-isolated Image Generation & Editing passthrough at /api/v1/images supporting multipart/form-data uploads.',
      },
      {
        category: 'Added',
        text: 'Added agentic long-running streaming support with 32 MB payloads and 15-second SSE keepalive heartbeats.',
      },
    ],
  },
  {
    version: 'v0.5.0',
    date: '2026-12-03',
    channel: 'Release',
    title: 'AES-256-GCM Key Vault & Trust Charter',
    summary:
      'Initial encrypted provider pool backed by Google Authentication, owner-only vault actions, and zero-key public passthrough routing.',
    changes: [
      {
        category: 'Added',
        text: 'Sealed all contributed API keys server-side using AES-256-GCM with fresh 96-bit random IVs in Cloud SQL PostgreSQL.',
      },
      {
        category: 'Added',
        text: 'Enforced SSRF outbound URL verification, redirect blocking, and automatic token/secret redaction across logs and errors.',
      },
    ],
  },
];
