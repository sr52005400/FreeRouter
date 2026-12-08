'use client';

import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Check,
  Copy,
  Gauge,
  KeyRound,
  Layers,
  Lock,
  ShieldCheck,
  Terminal,
  Zap,
} from 'lucide-react';
import type { ActiveView } from '@/lib/types';

interface DocsViewProps {
  baseApiUrl: string;
  onNavigate?: (view: ActiveView) => void;
}

type CodeTab = 'curl' | 'typescript' | 'responses' | 'anthropic' | 'images' | 'python';
type ProtocolGuideTab = 'responses' | 'anthropic' | 'images';

const DOC_SECTIONS = [
  { id: 'docs-quickstart', label: '01. Quickstart Integration' },
  { id: 'docs-endpoints', label: '02. Endpoint Reference' },
  { id: 'docs-protocols', label: '03. Protocol & Media Guides' },
  { id: 'docs-recognition', label: '04. Model Search & Adaptation' },
  { id: 'docs-ratelimits', label: '05. Rate Limits & Circuit Breakers' },
  { id: 'docs-security', label: '06. Encryption & Trust Model' },
  { id: 'docs-errors', label: '07. Errors & Troubleshooting' },
  { id: 'docs-headers', label: '08. Diagnostic Headers' },
] as const;

export default function DocsView({ baseApiUrl, onNavigate }: DocsViewProps) {
  const [activeTab, setActiveTab] = useState<CodeTab>('curl');
  const [protocolGuideTab, setProtocolGuideTab] = useState<ProtocolGuideTab>('responses');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<string>('docs-quickstart');

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target.id) {
          setActiveSection(visible[0].target.id);
        }
      },
      { rootMargin: '-15% 0px -65% 0px', threshold: 0 }
    );

    DOC_SECTIONS.forEach((sec) => {
      const el = document.getElementById(sec.id);
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, []);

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

  const retrySnippet = `async function callWithRateLimitRetry(url: string, payload: unknown, maxRetries = 3) {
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

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(id);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const scrollToSection = (id: string) => {
    setActiveSection(id);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
      <aside className="hidden lg:block lg:col-span-3 sticky top-24 space-y-5">
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-500">On This Page</p>
          <nav
            aria-label="Documentation Sections"
            className="space-y-1 border-l border-slate-200 pl-3.5"
          >
            {DOC_SECTIONS.map((sec) => {
              const isCurrent = activeSection === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => scrollToSection(sec.id)}
                  className={`relative block w-full text-left py-1.5 text-xs transition-colors cursor-pointer ${
                    isCurrent
                      ? 'font-semibold text-blue-700'
                      : 'font-medium text-slate-600 hover:text-slate-950'
                  }`}
                >
                  {isCurrent && (
                    <motion.span
                      layoutId="docs-toc-active"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      aria-hidden="true"
                      className="absolute -left-[15px] top-1.5 bottom-1.5 w-[2px] bg-blue-600 rounded-full"
                    />
                  )}
                  {sec.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 space-y-2.5 text-xs shadow-2xs">
          <p className="font-semibold text-slate-950">Gateway Defaults</p>
          <div className="space-y-1.5 font-mono text-[11px] text-slate-600">
            <div className="flex justify-between gap-2">
              <span>Auth Required</span>
              <span className="text-emerald-700 font-semibold">None (/api/v1)</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>Proxy Rate Limit</span>
              <span className="text-slate-950 font-semibold">6 req / sec</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>Max Request Body</span>
              <span className="text-slate-950 font-semibold">32 MB</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>Stream Idle Cap</span>
              <span className="text-emerald-700 font-semibold">Unlimited</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>SSE Keepalive</span>
              <span className="text-slate-950 font-semibold">15 sec</span>
            </div>
          </div>
          {onNavigate && (
            <div className="pt-1 flex flex-col gap-1.5">
              <button
                type="button"
                onClick={() => onNavigate('playground')}
                className="w-full inline-flex items-center justify-between px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200/70 rounded-lg hover:bg-blue-100 transition-colors cursor-pointer"
              >
                <span>Test in Playground</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('tos')}
                className="w-full inline-flex items-center justify-between px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <span>Read Terms &amp; Trust</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </aside>

      <div className="lg:col-span-9 space-y-12">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-500">
            <span>Chat · Responses · Anthropic Messages · Embeddings · Images</span>
            <span aria-hidden="true">·</span>
            <span>6 req/s Sliding Window</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950">
            FreeRouter API Documentation
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed max-w-3xl">
            FreeRouter provides a unified HTTP gateway at{' '}
            <code className="font-mono text-slate-900 bg-slate-200/60 px-1.5 py-0.5 rounded">
              /api/v1
            </code>{' '}
            supporting Chat Completions, Responses API, Anthropic Messages (
            <code className="font-mono text-slate-900 bg-slate-200/60 px-1.5 py-0.5 rounded">
              /api/v1/messages
            </code>
            ), Embeddings, and Image Generation &amp; Editing (
            <code className="font-mono text-slate-900 bg-slate-200/60 px-1.5 py-0.5 rounded">
              /api/v1/images
            </code>
            ). No client API key is required to invoke inference endpoints; upstream keys stay
            sealed with AES-256-GCM and are decrypted strictly in server RAM.
          </p>
        </div>

        {/* 01. Quickstart */}
        <section id="docs-quickstart" className="space-y-4 scroll-mt-24">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-slate-950">01. Quickstart Integration</h2>
            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200/70 rounded-xl">
              {(
                [
                  { id: 'curl', label: 'cURL' },
                  { id: 'typescript', label: 'Chat SDK' },
                  { id: 'responses', label: 'Responses API' },
                  { id: 'anthropic', label: 'Messages API' },
                  { id: 'images', label: 'Images' },
                  { id: 'python', label: 'Python SDKs' },
                ] as const
              ).map((tab) => {
                const isSelected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`relative px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                      isSelected ? 'text-slate-950' : 'text-slate-600 hover:text-slate-950'
                    }`}
                  >
                    {isSelected && (
                      <motion.span
                        layoutId="docs-code-tab"
                        transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                        aria-hidden="true"
                        className="absolute inset-0 bg-white rounded-lg shadow-2xs border border-slate-200/80"
                      />
                    )}
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-slate-950 text-slate-100 rounded-2xl border border-slate-800 overflow-hidden shadow-xs relative">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-blue-400/40 to-transparent"
            />
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800 text-xs text-slate-400">
              <span className="font-mono text-blue-300 truncate">{tabPaths[activeTab]}</span>
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={() => handleCopy('quickstart', snippets[activeTab])}
                className="inline-flex items-center gap-1.5 text-slate-300 hover:text-white transition-colors shrink-0 cursor-pointer"
              >
                <AnimatePresence mode="wait" initial={false}>
                  {copiedKey === 'quickstart' ? (
                    <motion.span
                      key="copied"
                      initial={{ opacity: 0, scale: 0.85 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.85 }}
                      transition={{ duration: 0.14 }}
                      className="inline-flex items-center gap-1.5 text-emerald-400"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Copied
                    </motion.span>
                  ) : (
                    <motion.span
                      key="copy"
                      initial={{ opacity: 0, scale: 0.85 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.85 }}
                      transition={{ duration: 0.14 }}
                      className="inline-flex items-center gap-1.5"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Copy snippet
                    </motion.span>
                  )}
                </AnimatePresence>
              </motion.button>
            </div>
            <AnimatePresence mode="wait">
              <motion.pre
                key={activeTab}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.15 }}
                className="p-4 text-xs sm:text-sm leading-relaxed overflow-x-auto font-mono text-slate-200"
              >
                <code>{snippets[activeTab]}</code>
              </motion.pre>
            </AnimatePresence>
          </div>
        </section>

        {/* 02. Endpoint Reference */}
        <section id="docs-endpoints" className="space-y-4 scroll-mt-24">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <h2 className="text-lg font-semibold text-slate-950">02. Endpoint Reference</h2>
            <span className="text-xs text-slate-500">
              All public routes subject to 6 req/s per IP · CORS enabled
            </span>
          </div>

          <div className="bg-white border border-slate-200/90 rounded-2xl divide-y divide-slate-100 shadow-2xs overflow-hidden">
            {[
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
            ].map((ep) => (
              <div
                key={ep.path}
                className="p-5 space-y-1.5 hover:bg-slate-50/70 transition-colors"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-3">
                    <span
                      className={`font-mono text-xs font-semibold ${
                        ep.method === 'GET' ? 'text-emerald-700' : 'text-blue-700'
                      }`}
                    >
                      {ep.method}
                    </span>
                    <code className="font-mono text-sm font-medium text-slate-950">{ep.path}</code>
                  </div>
                  <span className="text-[11px] font-mono text-slate-500">{ep.auth}</span>
                </div>
                <p className="text-sm text-slate-600 leading-relaxed">{ep.desc}</p>
              </div>
            ))}
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            Security notice: FreeRouter intentionally exposes zero public{' '}
            <code className="font-mono text-slate-800">/providers</code> or{' '}
            <code className="font-mono text-slate-800">/api/providers</code> HTTP endpoints. Key
            submission, rotation, probing, and deletion happen strictly inside the authenticated Key
            Vault UI via owner-scoped Server Actions.
          </p>
        </section>

        {/* 03. Protocol & Media Guides */}
        <section id="docs-protocols" className="space-y-4 scroll-mt-24">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-lg font-semibold text-slate-950">
                03. Protocol &amp; Image Routing Guides
              </h2>
              <p className="text-sm text-slate-600">
                Inspect how Responses, Anthropic Messages, and Image endpoints normalize client
                payloads and route to compatible upstream providers.
              </p>
            </div>
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 border border-slate-200/70 rounded-xl shrink-0">
              {(
                [
                  { id: 'responses', label: 'Responses API' },
                  { id: 'anthropic', label: 'Messages API' },
                  { id: 'images', label: 'Images API' },
                ] as const
              ).map((tab) => {
                const isSelected = protocolGuideTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setProtocolGuideTab(tab.id)}
                    className={`relative px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                      isSelected ? 'text-slate-950' : 'text-slate-600 hover:text-slate-950'
                    }`}
                  >
                    {isSelected && (
                      <motion.span
                        layoutId="docs-protocol-guide-tab"
                        transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                        aria-hidden="true"
                        className="absolute inset-0 bg-white rounded-lg shadow-2xs border border-slate-200/80"
                      />
                    )}
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <AnimatePresence mode="wait">
            {protocolGuideTab === 'responses' ? (
              <motion.div
                key="guide-responses"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className="grid grid-cols-1 md:grid-cols-2 gap-4"
              >
                <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-3 shadow-2xs">
                  <div className="inline-flex items-center gap-2 text-sm font-semibold text-slate-950">
                    <Layers className="w-4 h-4 text-blue-600" />
                    Request &amp; Output Mapping
                  </div>
                  <ul className="space-y-2 text-xs text-slate-600 leading-relaxed">
                    <li>
                      <code className="font-mono text-slate-950">instructions</code> maps to a
                      leading <code className="font-mono">system</code> message.
                    </li>
                    <li>
                      <code className="font-mono text-slate-950">input</code> accepts plain text,
                      message arrays (<code className="font-mono">input_text</code>,{' '}
                      <code className="font-mono">input_image</code>),{' '}
                      <code className="font-mono">function_call</code>, and{' '}
                      <code className="font-mono">function_call_output</code> items.
                    </li>
                    <li>
                      <code className="font-mono text-slate-950">max_output_tokens</code>,{' '}
                      <code className="font-mono text-slate-950">reasoning.effort</code>, and{' '}
                      <code className="font-mono text-slate-950">text.format</code> map cleanly onto
                      provider parameters.
                    </li>
                    <li>
                      Responses return <code className="font-mono text-slate-950">object: &quot;response&quot;</code>,{' '}
                      <code className="font-mono text-slate-950">output[]</code> items, top-level{' '}
                      <code className="font-mono text-slate-950">output_text</code>, and detailed token usage.
                    </li>
                  </ul>
                </div>

                <div className="bg-slate-950 text-slate-100 border border-slate-800 rounded-2xl p-5 space-y-3 shadow-xs">
                  <div className="inline-flex items-center gap-2 text-sm font-semibold text-white">
                    <Terminal className="w-4 h-4 text-emerald-400" />
                    Emitted Responses SSE Events
                  </div>
                  <div className="space-y-1.5 font-mono text-[11px] text-slate-300">
                    <div>1. event: response.created · response.in_progress</div>
                    <div>2. event: response.output_item.added · content_part.added</div>
                    <div className="text-blue-300">
                      3. event: response.output_text.delta (streamed chunks)
                    </div>
                    <div className="text-blue-300">
                      4. event: response.function_call_arguments.delta (if tools)
                    </div>
                    <div>5. event: response.output_text.done · output_item.done</div>
                    <div className="text-emerald-400">
                      6. event: response.completed (final assembled payload)
                    </div>
                  </div>
                </div>
              </motion.div>
            ) : protocolGuideTab === 'anthropic' ? (
              <motion.div
                key="guide-anthropic"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className="grid grid-cols-1 md:grid-cols-2 gap-4"
              >
                <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-3 shadow-2xs">
                  <div className="inline-flex items-center gap-2 text-sm font-semibold text-slate-950">
                    <Layers className="w-4 h-4 text-blue-600" />
                    Anthropic Messages Compatibility
                  </div>
                  <ul className="space-y-2 text-xs text-slate-600 leading-relaxed">
                    <li>
                      Set Anthropic SDK <code className="font-mono text-slate-950">baseURL</code> to{' '}
                      <code className="font-mono text-slate-950">{originUrl}/api</code> (resolves
                      to <code className="font-mono text-slate-950">/api/v1/messages</code>) or call{' '}
                      <code className="font-mono text-slate-950">{baseApiUrl}/messages</code>{' '}
                      directly.
                    </li>
                    <li>
                      Handles{' '}
                      <code className="font-mono text-slate-950">/api/v1/messages</code> and{' '}
                      <code className="font-mono text-slate-950">/api/v1/messages/count_tokens</code>.
                    </li>
                    <li>
                      Translates <code className="font-mono text-slate-950">system</code> strings/blocks,{' '}
                      <code className="font-mono text-slate-950">stop_sequences</code>, multimodal images,{' '}
                      <code className="font-mono text-slate-950">tool_use</code>, and{' '}
                      <code className="font-mono text-slate-950">tool_result</code>.
                    </li>
                    <li>
                      Reasoning models emit native{' '}
                      <code className="font-mono text-slate-950">thinking</code> blocks ahead of{' '}
                      <code className="font-mono text-slate-950">text</code> blocks.
                    </li>
                  </ul>
                </div>

                <div className="bg-slate-950 text-slate-100 border border-slate-800 rounded-2xl p-5 space-y-3 shadow-xs">
                  <div className="inline-flex items-center gap-2 text-sm font-semibold text-white">
                    <Terminal className="w-4 h-4 text-emerald-400" />
                    Emitted Anthropic SSE Events
                  </div>
                  <div className="space-y-1.5 font-mono text-[11px] text-slate-300">
                    <div>1. event: message_start (id, role, model)</div>
                    <div>2. event: content_block_start (thinking / text / tool_use)</div>
                    <div className="text-blue-300">
                      3. event: content_block_delta (thinking_delta / text_delta / input_json_delta)
                    </div>
                    <div>4. event: content_block_stop</div>
                    <div>5. event: message_delta (stop_reason + output_tokens)</div>
                    <div className="text-emerald-400">6. event: message_stop</div>
                  </div>
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="guide-images"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className="grid grid-cols-1 md:grid-cols-2 gap-4"
              >
                <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-3 shadow-2xs">
                  <div className="inline-flex items-center gap-2 text-sm font-semibold text-slate-950">
                    <Layers className="w-4 h-4 text-blue-600" />
                    Image Generation &amp; Editing Routing
                  </div>
                  <ul className="space-y-2 text-xs text-slate-600 leading-relaxed">
                    <li>
                      <code className="font-mono text-slate-950">POST /api/v1/images</code>{' '}
                      automatically dispatches <code className="font-mono">multipart/form-data</code>{' '}
                      or JSON with <code className="font-mono">image</code> to{' '}
                      <code className="font-mono">/images/edits</code>, and JSON prompt payloads to{' '}
                      <code className="font-mono">/images/generations</code>.
                    </li>
                    <li>
                      Strict modality isolation routes requests exclusively to providers hosting{' '}
                      <code className="font-mono text-slate-950">image</code> models (e.g.{' '}
                      <code className="font-mono">gpt-image-1</code>,{' '}
                      <code className="font-mono">dall-e-3</code>,{' '}
                      <code className="font-mono">imagen-3</code>,{' '}
                      <code className="font-mono">flux</code>).
                    </li>
                    <li>
                      Supports up to 32 MB multipart image/mask uploads and forwards either JSON
                      (<code className="font-mono">url</code> / <code className="font-mono">b64_json</code>) or binary{' '}
                      <code className="font-mono">image/*</code> outputs.
                    </li>
                  </ul>
                </div>

                <div className="bg-slate-950 text-slate-100 border border-slate-800 rounded-2xl p-5 space-y-3 shadow-xs">
                  <div className="inline-flex items-center gap-2 text-sm font-semibold text-white">
                    <Terminal className="w-4 h-4 text-emerald-400" />
                    Image Endpoint Mapping
                  </div>
                  <div className="space-y-1.5 font-mono text-[11px] text-slate-300">
                    <div>POST /api/v1/images (auto generation / edit)</div>
                    <div className="text-blue-300">
                      POST /api/v1/images/generations (application/json)
                    </div>
                    <div className="text-blue-300">
                      POST /api/v1/images/edits (multipart/form-data &amp; JSON)
                    </div>
                    <div>X-FreeRouter-Protocol: images</div>
                    <div className="text-emerald-400">
                      Preferred modality filter: image-capable hosts only
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        {/* 04. Unified Model Search & Adaptation */}
        <section id="docs-recognition" className="space-y-4 scroll-mt-24">
          <h2 className="text-lg font-semibold text-slate-950">
            04. Unified Model Search &amp; Adaptation
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            Upstream AI providers often use different naming conventions and optional parameters.
            FreeRouter indexes every active provider&apos;s live model list into a single unified
            search engine: it strictly isolates modalities (<code className="font-mono">chat</code> vs{' '}
            <code className="font-mono">embeddings</code> vs <code className="font-mono">image</code>
            ), scores candidates on a 0–100% scale (exact ID, canonical alias, lexical tokens,
            family, capabilities, and scale), adapts parameters per endpoint, and retries with
            alternative models or stripped optional fields if an upstream host rejects a parameter.
          </p>
          <div className="bg-white border border-slate-200/90 rounded-2xl overflow-x-auto shadow-2xs">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 font-medium text-slate-500">
                  <th className="py-3 px-4">Client Request Format</th>
                  <th className="py-3 px-4">Canonical / Target</th>
                  <th className="py-3 px-4">Unified Search &amp; Adapter Behavior</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                <tr className="hover:bg-slate-50/60 transition-colors">
                  <td className="py-3 px-4 font-mono">provider/model-name:tag</td>
                  <td className="py-3 px-4 font-mono text-slate-950">canonical vendor/slug</td>
                  <td className="py-3 px-4">
                    Strips routing tags &amp; date stamps; matches prefixed or bare host IDs seamlessly
                  </td>
                </tr>
                <tr className="hover:bg-slate-50/60 transition-colors">
                  <td className="py-3 px-4 font-mono">llama-3.3-70b-instruct-fp8</td>
                  <td className="py-3 px-4 font-mono text-slate-950">
                    meta-llama/llama-3.3-70b-instruct
                  </td>
                  <td className="py-3 px-4">
                    Normalizes version syntax and quantization suffixes across compatible hosts
                  </td>
                </tr>
                <tr className="hover:bg-slate-50/60 transition-colors">
                  <td className="py-3 px-4 font-mono">deepseek-reasoner</td>
                  <td className="py-3 px-4 font-mono text-slate-950">deepseek/deepseek-r1</td>
                  <td className="py-3 px-4">
                    Canonical alias equivalence + reasoning capability prioritization
                  </td>
                </tr>
                <tr className="hover:bg-slate-50/60 transition-colors">
                  <td className="py-3 px-4 font-mono">gpt-image-1 · flux-1.1-pro</td>
                  <td className="py-3 px-4 font-mono text-slate-950">image modality hosts</td>
                  <td className="py-3 px-4">
                    Routes /api/v1/images requests exclusively to active image-capable providers
                  </td>
                </tr>
                <tr className="hover:bg-slate-50/60 transition-colors">
                  <td className="py-3 px-4 font-mono">custom-assistant-id</td>
                  <td className="py-3 px-4 font-mono text-slate-950">closest compatible model</td>
                  <td className="py-3 px-4">
                    Falls back to similarity scoring by inferred modality, tier, and capabilities
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* 05. Rate Limits, Quotas & Circuit Breakers */}
        <section id="docs-ratelimits" className="space-y-4 scroll-mt-24">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-slate-950">
              05. Rate Limits, Payload Caps &amp; Circuit Breakers
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Every public proxy route is protected by a per-IP sliding-window rate limiter set to{' '}
              <strong className="text-slate-950 font-semibold">6 requests per second</strong>{' '}
              (1,000 ms sliding window) so contributed upstream quotas remain fair and responsive.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-2 shadow-2xs">
              <div className="inline-flex items-center gap-2 text-sm font-semibold text-slate-950">
                <Gauge className="w-4 h-4 text-blue-600" />
                Proxy Rate Limit
              </div>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-950">
                6 req / sec
              </p>
              <p className="text-xs text-slate-600 leading-relaxed">
                Enforced per client IP across all <code className="font-mono">/api/v1/*</code>{' '}
                routes (chat, responses, messages, completions, embeddings, and images) using a
                sliding 1,000 ms window. Excess requests receive HTTP{' '}
                <code className="font-mono">429</code> with <code className="font-mono">Retry-After</code>.
              </p>
            </div>

            <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-2 shadow-2xs">
              <div className="inline-flex items-center gap-2 text-sm font-semibold text-slate-950">
                <Activity className="w-4 h-4 text-emerald-600" />
                Agentic Streaming &amp; Context Bounds
              </div>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-950">
                32 MB · Unlimited
              </p>
              <p className="text-xs text-slate-600 leading-relaxed">
                32 MB JSON input/output cap for multi-turn tool histories, generous 180s/300s
                prefill TTFB windows, zero stream idle or duration cutoffs, and 15s SSE keepalive
                heartbeats.
              </p>
            </div>

            <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-2 shadow-2xs">
              <div className="inline-flex items-center gap-2 text-sm font-semibold text-slate-950">
                <Zap className="w-4 h-4 text-amber-600" />
                Automatic Circuit Breakers
              </div>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-950">
                Up to 3 Hosts
              </p>
              <p className="text-xs text-slate-600 leading-relaxed">
                Upstream <code className="font-mono">401/403</code> triggers a 5-minute cooldown,{' '}
                <code className="font-mono">429</code> triggers 60s, and <code className="font-mono">5xx</code>{' '}
                or redirects trigger immediate intra-request failover.
              </p>
            </div>
          </div>

          <div className="bg-slate-950 text-slate-100 rounded-2xl border border-slate-800 overflow-hidden shadow-xs">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800 text-xs text-slate-400">
              <span className="font-mono text-slate-200">
                Recommended HTTP 429 Backoff Helper (Respects 6 req/s Limit)
              </span>
              <button
                type="button"
                onClick={() => handleCopy('retry-helper', retrySnippet)}
                className="inline-flex items-center gap-1.5 text-slate-300 hover:text-white transition-colors cursor-pointer"
              >
                {copiedKey === 'retry-helper' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-400">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy helper</span>
                  </>
                )}
              </button>
            </div>
            <pre className="p-4 text-xs leading-relaxed overflow-x-auto font-mono text-slate-200">
              <code>{retrySnippet}</code>
            </pre>
          </div>
        </section>

        {/* 06. Encryption, Privacy & Trust Model */}
        <section id="docs-security" className="space-y-4 scroll-mt-24">
          <h2 className="text-lg font-semibold text-slate-950">
            06. Encryption, Privacy &amp; Trust Model
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-2.5 shadow-2xs">
              <div className="inline-flex items-center gap-2 text-sm font-semibold text-slate-950">
                <Lock className="w-4 h-4 text-emerald-600" />
                AES-256-GCM Vault &amp; RAM-Only Decrypt
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                API keys are sealed server-side using AES-256-GCM with a unique 12-byte random IV
                and 16-byte authentication tag per row. Keys are decrypted strictly in ephemeral RAM
                during active requests, and HTTP 3xx redirects are blocked so Bearer headers never
                forward to untrusted hosts.
              </p>
            </div>
            <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-2.5 shadow-2xs">
              <div className="inline-flex items-center gap-2 text-sm font-semibold text-slate-950">
                <ShieldCheck className="w-4 h-4 text-blue-600" />
                Zero Key Exposure &amp; Prompt Privacy
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Public APIs, logs, and diagnostic headers never reveal contributor emails, partial
                keys, or provider lists. Prompts and completions are never persisted in PostgreSQL, and
                upstream error tokens are redacted automatically.
              </p>
            </div>
          </div>

          {onNavigate && (
            <div className="bg-slate-50 border border-slate-200/90 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs text-slate-700">
                <KeyRound className="w-4 h-4 text-blue-600 shrink-0" />
                <span>
                  Review the full cryptographic &amp; revocation commitments before sharing a key.
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onNavigate('tos')}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Terms &amp; Trust Charter
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('vault')}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-950 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Open Key Vault
                </button>
              </div>
            </div>
          )}
        </section>

        {/* 07. Errors & Troubleshooting */}
        <section id="docs-errors" className="space-y-4 scroll-mt-24">
          <h2 className="text-lg font-semibold text-slate-950">07. Error Formats &amp; Status Codes</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-slate-950 text-slate-100 border border-slate-800 rounded-2xl p-4 space-y-2">
              <p className="text-xs font-mono text-blue-300">OpenAI / Responses Error Envelope</p>
              <pre className="text-xs font-mono text-slate-200 overflow-x-auto">
                <code>{`{
  "error": {
    "message": "Rate limit exceeded (6 requests/second). Retry shortly.",
    "type": "rate_limit_error",
    "code": "rate_limit_exceeded"
  }
}`}</code>
              </pre>
            </div>
            <div className="bg-slate-950 text-slate-100 border border-slate-800 rounded-2xl p-4 space-y-2">
              <p className="text-xs font-mono text-emerald-300">
                Anthropic Messages (/api/v1/messages) Error Envelope
              </p>
              <pre className="text-xs font-mono text-slate-200 overflow-x-auto">
                <code>{`{
  "type": "error",
  "error": {
    "type": "rate_limit_error",
    "message": "Rate limit exceeded (6 requests/second). Retry shortly."
  }
}`}</code>
              </pre>
            </div>
          </div>

          <div className="bg-white border border-slate-200/90 rounded-2xl overflow-x-auto shadow-2xs">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 font-medium text-slate-500">
                  <th className="py-3 px-4">HTTP Status</th>
                  <th className="py-3 px-4">Meaning</th>
                  <th className="py-3 px-4">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                <tr>
                  <td className="py-3 px-4 font-mono font-semibold text-slate-950">400</td>
                  <td className="py-3 px-4">Malformed JSON, missing model, or invalid Base URL</td>
                  <td className="py-3 px-4">Verify JSON body and valid non-control model ID string</td>
                </tr>
                <tr>
                  <td className="py-3 px-4 font-mono font-semibold text-slate-950">405</td>
                  <td className="py-3 px-4">Unsupported HTTP method on a public inference route</td>
                  <td className="py-3 px-4">Use GET for /api/v1/models and POST for inference endpoints</td>
                </tr>
                <tr>
                  <td className="py-3 px-4 font-mono font-semibold text-slate-950">404</td>
                  <td className="py-3 px-4">No healthy provider available for requested modality</td>
                  <td className="py-3 px-4">Contribute a compatible key in Key Vault or wait for cooldown recovery</td>
                </tr>
                <tr>
                  <td className="py-3 px-4 font-mono font-semibold text-slate-950">413</td>
                  <td className="py-3 px-4">Request body exceeded 32 MB agentic proxy payload cap</td>
                  <td className="py-3 px-4">Trim base64 attachments or older turn context</td>
                </tr>
                <tr>
                  <td className="py-3 px-4 font-mono font-semibold text-amber-700">429</td>
                  <td className="py-3 px-4">Client exceeded 6 requests/second sliding-window limit</td>
                  <td className="py-3 px-4">Wait per Retry-After header and apply jittered backoff</td>
                </tr>
                <tr>
                  <td className="py-3 px-4 font-mono font-semibold text-red-700">502</td>
                  <td className="py-3 px-4">All ranked upstream providers failed or timed out</td>
                  <td className="py-3 px-4">Check Key Vault provider health or retry once cooldown expires</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="bg-amber-50/80 border border-amber-200/80 rounded-2xl p-4 text-xs text-amber-950 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <span>
              Notice: FreeRouter strips upstream 401/403 error payloads and redacts bearer tokens or
              key prefixes automatically before forwarding any upstream failure message.
            </span>
          </div>
        </section>

        {/* 08. Diagnostic Headers */}
        <section id="docs-headers" className="space-y-3 scroll-mt-24">
          <h2 className="text-lg font-semibold text-slate-950">08. Response Diagnostic Headers</h2>
          <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-2.5 text-xs font-mono text-slate-700 shadow-2xs">
            <div>
              <span className="text-slate-950 font-semibold">X-FreeRouter-Provider</span> — Anonymized
              pool route indicator (no contributor identity exposed)
            </div>
            <div>
              <span className="text-slate-950 font-semibold">X-FreeRouter-Resolved-Model</span> —
              Concrete model ID forwarded upstream
            </div>
            <div>
              <span className="text-slate-950 font-semibold">X-FreeRouter-Similarity</span> — Unified
              search similarity score (0–100) for the selected model
            </div>
            <div>
              <span className="text-slate-950 font-semibold">X-FreeRouter-Latency-Ms</span> —
              Measured upstream time-to-first-byte in ms
            </div>
            <div>
              <span className="text-slate-950 font-semibold">X-FreeRouter-Protocol</span> —
              Active protocol adapter (chat, responses, anthropic, completions, embeddings, or images)
            </div>
            <div>
              <span className="text-slate-950 font-semibold">X-RateLimit-Limit</span> — Maximum
              requests allowed in the current window (6 req/s on public proxy endpoints)
            </div>
            <div>
              <span className="text-slate-950 font-semibold">X-RateLimit-Remaining</span> —
              Remaining request quota in the current 1-second sliding window
            </div>
            <div>
              <span className="text-slate-950 font-semibold">Retry-After</span> — Recommended wait
              time in seconds when HTTP 429 is returned
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
