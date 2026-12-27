export const APP_VERSION = 'v1.1.1';

export interface ChangelogChangeItem {
  category: 'Added' | 'Changed' | 'Removed' | 'Fixed';
  text: string;
}

export interface ChangelogEntry {
  version: string;
  date: string;
  channel: 'Beta' | 'RC' | 'Release';
  title: string;
  summary: string;
  changes: ChangelogChangeItem[];
}

export const CHANGELOG_ENTRIES: ChangelogEntry[] = [
  {
    version: 'v1.1.1',
    date: '2026-12-27',
    channel: 'Release',
    title: 'Production PostgreSQL Connection & Migrations',
    summary:
      'Standardizes PostgreSQL connectivity for independent database providers with verified TLS, bounded connection pooling, and repeatable Drizzle migrations.',
    changes: [
      {
        category: 'Changed',
        text: 'Replaced Cloud SQL-specific connection fields with a standard server-only DATABASE_URL for PostgreSQL.',
      },
      {
        category: 'Added',
        text: 'Enabled verified TLS by default in production, configurable bounded connection pooling, and PostgreSQL migration commands.',
      },
      {
        category: 'Added',
        text: 'Added an initial PostgreSQL schema migration for provider, user, and request-log tables.',
      },
    ],
  },
  {
    version: 'v1.1.0',
    date: '2026-12-24',
    channel: 'Release',
    title: 'Atom Identity, FreeAgent Containers & Public Domain Hosting',
    summary:
      'Introduces the new Atom brand mark, splits the Playground into Chat (with syntax-highlighted code blocks) and Agent modes, launches the FreeAgent workspace powered by the Vercel AI SDK and per-session containers with DuckDuckGo search, and enables instant site/game publishing to /apps/public/[domain].',
    changes: [
      {
        category: 'Changed',
        text: 'Replaced the FreeRouter brand mark with an animated Atom icon across the shell, Playground, and FreeAgent workspace.',
      },
      {
        category: 'Added',
        text: 'Added Chat and Agent modes to the Playground, plus full AST syntax highlighting (via lowlight) with line numbers and copy controls on generated code blocks and cURL snippets.',
      },
      {
        category: 'Added',
        text: 'Launched FreeAgent (/freeagent), backed by a Vercel AI SDK agent harness with automatic per-session Docker containers (with isolated workspace sandbox fallback), filesystem & terminal tools, and DuckDuckGo web search.',
      },
      {
        category: 'Added',
        text: 'Added domain (re)publishing from FreeAgent to host generated websites and games inside sandboxed routes at /apps/public/[domain].',
      },
      {
        category: 'Changed',
        text: 'Optimized FreeAgent for mobile devices with dynamic viewport height, safe-area insets, responsive model picker sheet, collapsible file explorer, touch-accessible file actions, and a bottom-sheet publish dialog.',
      },
    ],
  },
  {
    version: 'v1.0.3',
    date: '2026-12-23',
    channel: 'Release',
    title: 'All NPM Packages, AI Adapter Generator & Tool Call Fallback',
    summary:
      'Removes the artificial NPM package allowlist and tight adapter size cap, replaces default code editing with a plain-English provider input powered by Gemini Web Search, and adds an automatic JSON schema fallback when native function calling returns HTTP 400.',
    changes: [
      {
        category: 'Removed',
        text: 'Removed the artificial 4-package NPM allowlist (and raised the code adapter ceiling to 1 MB) so adapters can import any valid NPM registry package, installed on demand in an isolated cache directory.',
      },
      {
        category: 'Added',
        text: 'Added a Gemini (gemini-3.5-flash-lite) adapter generator (POST /api/providers/generate-adapter) equipped with DuckDuckGo search and headless Playwright crawling tools, replacing the default Key Vault code editor with a simple provider description input while keeping Monaco inside an optional advanced toggle.',
      },
      {
        category: 'Added',
        text: 'Added an automatic JSON schema tool-calling fallback when upstream function calling returns HTTP 400, constraining output and function_call (enum of available functions plus "skip") and returning normal tool_calls or plain responses seamlessly.',
      },
    ],
  },
  {
    version: 'v1.0.2',
    date: '2026-12-23',
    channel: 'Release',
    title: 'Gemini Decision Rule Gate & Bare Model ID Routing',
    summary:
      'Upgrades Suggest Update rule evaluation to the Gemini Decisions API (gemini-decision-2) with calibrated probabilities, and removes the vendor-prefixed canonical model ID resolver so routing matches bare and provider-native model IDs directly.',
    changes: [
      {
        category: 'Added',
        text: 'Integrated Gemini Decision (gemini-decision-2 via @google/genai v3 Decisions API on v1beta) to evaluate Serious (no pop culture) and Lossless (preserving the core idea) submission rules with calibrated pass probabilities.',
      },
      {
        category: 'Removed',
        text: 'Removed the vendor-prefixed canonical model ID resolver (canonicalId / canonical_id equivalence step) across model recognition, meta-models, /api/v1/models, and proxy 404 payloads.',
      },
      {
        category: 'Changed',
        text: 'Updated non-admin submission rules to Serious (no pop culture) and Lossless (preserving the core idea) and bumped release metadata to v1.0.2.',
      },
    ],
  },
  {
    version: 'v1.0.1',
    date: '2026-12-23',
    channel: 'Release',
    title: 'Suggest Update Privacy & Hosting Build Reliability',
    summary:
      'Removes creator account details from the Suggest Update dialog box while keeping server-verified submission handling intact, and stabilizes Cloud Run standalone builds.',
    changes: [
      {
        category: 'Changed',
        text: 'Hidden the creator account banner and email address from the Suggest Update dialog box so the dialog renders a uniform submission rules view.',
      },
      {
        category: 'Fixed',
        text: 'Marked remaining database-backed /api/v1 routes as force-dynamic and decoupled production TypeScript checks from webpack builds for reliable publishing.',
      },
      {
        category: 'Changed',
        text: 'Updated release version metadata and changelog entries to v1.0.1.',
      },
    ],
  },
  {
    version: 'v1.0.0',
    date: '2026-12-19',
    channel: 'Release',
    title: 'FreeRouter v1.0.0 General Availability & Full Architecture Refactor',
    summary:
      'Promotes FreeRouter to v1.0.0 with a modularized codebase across proxy pipelines, database mappers, and UI workspaces, alongside Monaco code adapter tooling and resilient client chunk loading.',
    changes: [
      {
        category: 'Changed',
        text: 'Modularized PlaygroundView, KeyVaultView, OverviewView, and DocsView into focused subcomponents and decoupled pure client helpers.',
      },
      {
        category: 'Changed',
        text: 'Consolidated shared CORS, error formatting, retry status detection, and telemetry deferral across text and image proxy pipelines.',
      },
      {
        category: 'Changed',
        text: 'Extracted database normalization and memory-store helpers from lib/db.ts and lazy-loaded Firestore in Playground presets.',
      },
      {
        category: 'Fixed',
        text: 'Eliminated SuggestUpdateDialog ChunkLoadError and hardened ErrorBoundary recovery for stale client chunks.',
      },
    ],
  },
  {
    version: 'v1.0.0-rc',
    date: '2026-12-19',
    channel: 'RC',
    title: 'Model ID Serialization Before Routing',
    summary:
      'Serializes requested model identifiers (trim, lowercase, and convert spaces to hyphens) before meta-model lookup, similarity matching, and upstream routing.',
    changes: [
      {
        category: 'Added',
        text: 'Added a shared serializeModelId helper that trims whitespace, lowercases characters, and replaces spaces with hyphens before model resolution.',
      },
      {
        category: 'Changed',
        text: 'Updated proxy passthrough, image routing, /api/v1/models/resolve, meta-model lookup, and candidate selection to serialize model IDs prior to routing.',
      },
      {
        category: 'Changed',
        text: 'Updated release version metadata and changelog entries to v1.0.0-rc.',
      },
    ],
  },
  {
    version: 'v1.1.0-beta',
    date: '2026-12-18',
    channel: 'Beta',
    title: 'Organized UI, Motion Polish & Autonomous Update Agent',
    summary:
      'Streamlines navigation with refined spacing and smooth animations, and adds a Suggest Update dialog backed by a Vercel AI SDK agent harness powered by FreeRouter (gpt-6.1-terra) targeting sr52005400/FreeRouter.',
    changes: [
      {
        category: 'Added',
        text: 'Added the Suggest Update dialog with real-time quality rule checks (not vague, serious, lossless) and server-verified creator bypass for barcasouhail284@gmail.com.',
      },
      {
        category: 'Added',
        text: 'Integrated a bounded Vercel AI SDK + Octokit agentic harness routed through FreeRouter (gpt-6.1-terra) that inspects sr52005400/FreeRouter, stages safe lossless edits, and opens GitHub Pull Requests using GITHUB_ACCESS_TOKEN.',
      },
      {
        category: 'Changed',
        text: 'Organized the top navigation bar and metadata layout with cleaner hierarchy, unboxed typographic separators, and single-line controls.',
      },
      {
        category: 'Changed',
        text: 'Added smooth scroll progress, staggered view reveals, spring modal transitions, and interactive hover/press micro-animations respecting reduced-motion preferences.',
      },
      {
        category: 'Fixed',
        text: 'Hardened standalone production builds with forced production NODE_ENV, copied static assets into .next/standalone, and removed unused better-sqlite3 dependencies.',
      },
    ],
  },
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
