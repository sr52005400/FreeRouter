export type CodeTab = 'curl' | 'typescript' | 'responses' | 'anthropic' | 'images' | 'python';
export type ProtocolGuideTab = 'responses' | 'anthropic' | 'images';

export const DOC_SECTIONS = [
  { id: 'docs-quickstart', label: '01. Quickstart Integration' },
  { id: 'docs-endpoints', label: '02. Endpoint Reference' },
  { id: 'docs-protocols', label: '03. Protocol & Media Guides' },
  { id: 'docs-recognition', label: '04. Model Search & Adaptation' },
  { id: 'docs-ratelimits', label: '05. Rate Limits & Circuit Breakers' },
  { id: 'docs-security', label: '06. Encryption & Trust Model' },
  { id: 'docs-errors', label: '07. Errors & Troubleshooting' },
  { id: 'docs-headers', label: '08. Diagnostic Headers' },
] as const;

export const DOCS_QUICKSTART_TABS: ReadonlyArray<{ id: CodeTab; label: string }> = [
  { id: 'curl', label: 'cURL' },
  { id: 'typescript', label: 'Chat SDK' },
  { id: 'responses', label: 'Responses API' },
  { id: 'anthropic', label: 'Messages API' },
  { id: 'images', label: 'Images' },
  { id: 'python', label: 'Python SDKs' },
];

export const DOCS_RETRY_SNIPPET = `async function callWithRateLimitRetry(url: string, payload: unknown, maxRetries = 3) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (res.status !== 429 || attempt === maxRetries) return res;

    const retryAfterSec = Number(res.headers.get("Retry-After") ?? "1");
    const delayMs = Math.max(250, retryAfterSec * 1000) + attempt * 200;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
}`;

export interface DocsEndpointEntry {
  method: 'GET' | 'POST';
  path: string;
  auth: string;
  desc: string;
}

export const DOCS_ENDPOINTS: DocsEndpointEntry[] = [
  {
    method: 'GET',
    path: '/api/v1',
    auth: 'Public',
    desc: 'Service capability manifest returning supported protocols, active rate-limit policy, endpoint map, and anonymized pool health counts.',
  },
  {
    method: 'GET',
    path: '/api/v1/models',
    auth: 'Public',
    desc: 'Returns an OpenAI-compatible list of live models actually hosted by active, healthy pool providers, enriched with canonical IDs, vendor metadata, and capabilities.',
  },
  {
    method: 'POST',
    path: '/api/v1/models/resolve',
    auth: 'Public',
    desc: 'Runs the Unified Model Search engine on a requested model string (or array up to 20 items) and previews candidate match scores and anonymized routes without executing inference.',
  },
  {
    method: 'POST',
    path: '/api/v1/chat/completions',
    auth: 'Public',
    desc: 'Full OpenAI Chat Completions passthrough. Supports SSE streaming (stream: true), tool calling, structured response_format, reasoning_effort, and multi-provider failover.',
  },
  {
    method: 'POST',
    path: '/api/v1/responses',
    auth: 'Public',
    desc: 'OpenAI Responses API gateway supporting instructions, polymorphic input arrays, function_call items, reasoning summaries, and response.output_text.delta SSE streaming.',
  },
  {
    method: 'POST',
    path: '/api/v1/messages',
    auth: 'Public',
    desc: 'Anthropic Messages gateway supporting direct POSTs, SDK routing (baseURL: /api), /api/v1/messages/count_tokens, system prompts, thinking blocks, tools, and Anthropic SSE events.',
  },
  {
    method: 'POST',
    path: '/api/v1/images',
    auth: 'Public',
    desc: 'Unified image generation & editing gateway for providers supporting image models. Accepts JSON generation/edit requests or multipart/form-data uploads, automatically routing to /images/generations or /images/edits.',
  },
  {
    method: 'POST',
    path: '/api/v1/images/generations',
    auth: 'Public',
    desc: 'OpenAI-compatible image generation endpoint routed exclusively to active providers hosting image-capable models (e.g. gpt-image-1, dall-e-3, imagen-3, flux).',
  },
  {
    method: 'POST',
    path: '/api/v1/images/edits',
    auth: 'Public',
    desc: 'Image editing and inpainting passthrough supporting multipart/form-data image uploads (up to 32 MB) as well as JSON payloads.',
  },
  {
    method: 'POST',
    path: '/api/v1/completions',
    auth: 'Public',
    desc: 'Text prompt completions passthrough routed through the healthy provider selector and model adapter.',
  },
  {
    method: 'POST',
    path: '/api/v1/embeddings',
    auth: 'Public',
    desc: 'Vector embeddings passthrough matching embedding-capable models in the encrypted provider pool.',
  },
];

export const DOCS_STATUS_CODES = [
  {
    status: '400',
    tone: 'text-slate-950',
    meaning: 'Malformed JSON, missing model, or invalid Base URL',
    action: 'Verify JSON body and valid non-control model ID string',
  },
  {
    status: '405',
    tone: 'text-slate-950',
    meaning: 'Unsupported HTTP method on a public inference route',
    action: 'Use GET for /api/v1/models and POST for inference endpoints',
  },
  {
    status: '404',
    tone: 'text-slate-950',
    meaning: 'No healthy provider available for requested modality',
    action: 'Contribute a compatible key in Key Vault or wait for cooldown recovery',
  },
  {
    status: '413',
    tone: 'text-slate-950',
    meaning: 'Request body exceeded 32 MB agentic proxy payload cap',
    action: 'Trim base64 attachments or older turn context',
  },
  {
    status: '429',
    tone: 'text-amber-700',
    meaning: 'All matching providers exhausted custom or native rate limits',
    action: 'Wait per Retry-After header and apply jittered backoff',
  },
  {
    status: '502',
    tone: 'text-red-700',
    meaning: 'All ranked upstream providers failed or timed out',
    action: 'Check Key Vault provider health or retry once cooldown expires',
  },
] as const;

export const DOCS_DIAGNOSTIC_HEADERS = [
  {
    name: 'X-FreeRouter-Provider',
    desc: 'Anonymized pool route indicator (no contributor identity exposed)',
  },
  {
    name: 'X-FreeRouter-Resolved-Model',
    desc: 'Concrete model ID forwarded upstream',
  },
  {
    name: 'X-FreeRouter-Similarity',
    desc: 'Unified search similarity score (0–100) for the selected model',
  },
  {
    name: 'X-FreeRouter-Latency-Ms',
    desc: 'Measured upstream time-to-first-byte in ms',
  },
  {
    name: 'X-FreeRouter-Protocol',
    desc: 'Active protocol adapter (chat, responses, anthropic, completions, embeddings, or images)',
  },
  {
    name: 'X-RateLimit-Limit',
    desc: 'Custom provider quota when configured on the selected host (omitted if unlimited or native backoff)',
  },
  {
    name: 'X-RateLimit-Remaining',
    desc: 'Remaining quota on the selected provider when a custom rate limit is active',
  },
  {
    name: 'Retry-After',
    desc: 'Recommended wait time in seconds when HTTP 429 is returned',
  },
] as const;

export function getDocsSnippets(baseApiUrl: string): {
  originUrl: string;
  snippets: Record<CodeTab, string>;
  tabPaths: Record<CodeTab, string>;
} {
  const originUrl = baseApiUrl.replace(/\/api\/v1$/, '');

  const snippets: Record<CodeTab, string> = {
    curl: `# Chat Completions (zero API key required)
curl -X POST "${baseApiUrl}/chat/completions" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "gpt-4o-mini",
    "messages": [
      { "role": "user", "content": "Summarize how a passthrough AI gateway works." }
    ],
    "stream": false
  }'`,
    typescript: `import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "${baseApiUrl}",
  apiKey: "not-required", // FreeRouter requires no client API key
});

const stream = await client.chat.completions.create({
  model: "gpt-4o",
  messages: [{ role: "user", content: "Explain stateless streaming proxies." }],
  stream: true,
});

for await (const chunk of stream) {
  process.stdout.write(chunk.choices[0]?.delta?.content ?? "");
}`,
    responses: `import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "${baseApiUrl}",
  apiKey: "not-required",
});

// Streaming Responses API
const stream = await client.responses.create({
  model: "gpt-4o",
  instructions: "Be concise and clear.",
  input: [
    { role: "user", content: [{ type: "input_text", text: "List 3 circuit breaker states." }] }
  ],
  reasoning: { effort: "medium" },
  max_output_tokens: 400,
  stream: true,
});

for await (const event of stream) {
  if (event.type === "response.output_text.delta") {
    process.stdout.write(event.delta);
  }
}`,
    anthropic: `import Anthropic from "@anthropic-ai/sdk";

// The Anthropic SDK appends /v1/messages to baseURL -> ${originUrl}/api/v1/messages
const client = new Anthropic({
  baseURL: "${originUrl}/api",
  apiKey: "not-required",
});

const message = await client.messages.create({
  model: "claude-3.5-sonnet",
  system: "Respond concisely.",
  max_tokens: 1024,
  messages: [{ role: "user", content: "Hello via /api/v1/messages!" }],
});

console.log(message.content);`,
    images: `# 1) Image Generation (JSON)
curl -X POST "${baseApiUrl}/images/generations" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "gpt-image-1",
    "prompt": "Minimal architectural pavilion in soft morning light",
    "size": "1024x1024"
  }'

# 2) Image Editing (multipart/form-data upload)
curl -X POST "${baseApiUrl}/images/edits" \\
  -F "model=gpt-image-1" \\
  -F "image=@input.png" \\
  -F "prompt=Add warm golden sunset lighting"`,
    python: `from openai import OpenAI
from anthropic import Anthropic

# 1) OpenAI SDK (Chat, Responses, Embeddings, Images)
openai_client = OpenAI(base_url="${baseApiUrl}", api_key="not-required")
resp = openai_client.responses.create(
    model="gpt-4o-mini",
    input="Summarize merge sort complexity.",
)
print(resp.output_text)

# 2) Anthropic Python SDK (resolves to /api/v1/messages)
ant_client = Anthropic(base_url="${originUrl}/api", api_key="not-required")
msg = ant_client.messages.create(
    model="claude-3-5-sonnet",
    max_tokens=512,
    messages=[{"role": "user", "content": "Compare SSE and WebSockets."}],
)
print(msg.content)`,
  };

  const tabPaths: Record<CodeTab, string> = {
    curl: `${baseApiUrl}/chat/completions`,
    typescript: `${baseApiUrl}/chat/completions`,
    responses: `${baseApiUrl}/responses`,
    anthropic: `${baseApiUrl}/messages`,
    images: `${baseApiUrl}/images`,
    python: `${baseApiUrl} · ${baseApiUrl}/messages`,
  };

  return { originUrl, snippets, tabPaths };
}
