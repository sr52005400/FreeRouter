'use client';

import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bookmark,
  Check,
  Copy,
  KeyRound,
  Loader2,
  Play,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { useAuth } from './AuthContext';
import { getFirebaseClient, handleFirestoreError, OperationType } from '@/lib/firebase-client';
import { createSseStreamParser } from '@/lib/sse-parser';
import type { ActiveView, PublicProviderView, ResolveModelResponse } from '@/lib/types';

interface PlaygroundViewProps {
  baseApiUrl: string;
  providers: PublicProviderView[];
  initialModel?: string;
  onNavigate: (view: ActiveView) => void;
  onRefreshPool: () => Promise<void>;
}

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

type PlaygroundProtocol = 'chat' | 'responses' | 'anthropic';

const PROTOCOL_CONFIG: Record<
  PlaygroundProtocol,
  { label: string; endpointPath: string; hint: string }
> = {
  chat: {
    label: 'Chat Completions',
    endpointPath: '/api/v1/chat/completions',
    hint: 'OpenAI Chat Completions',
  },
  responses: {
    label: 'Responses API',
    endpointPath: '/api/v1/responses',
    hint: 'OpenAI Responses API',
  },
  anthropic: {
    label: 'Anthropic Messages',
    endpointPath: '/api/v1/messages',
    hint: 'Anthropic Messages API',
  },
};

interface SavedPreset {
  id: string;
  title: string;
  model: string;
  systemPrompt: string;
  temperature: number;
  maxTokens: number;
}

const QUICK_PROMPTS = [
  'Explain how AES-256-GCM protects API keys at rest in three bullet points.',
  'Write a TypeScript helper that retries HTTP 429 responses with exponential backoff.',
  'Summarize the difference between SSE streaming and standard JSON responses.',
];

export default function PlaygroundView({
  baseApiUrl,
  providers,
  initialModel,
  onNavigate,
  onRefreshPool,
}: PlaygroundViewProps) {
  const { user } = useAuth();

  const [protocol, setProtocol] = useState<PlaygroundProtocol>('chat');
  const [model, setModel] = useState(initialModel || 'openai/gpt-4o-mini');
  const [systemPrompt, setSystemPrompt] = useState(
    'You are a concise, accurate technical assistant.'
  );
  const [userInput, setUserInput] = useState(
    'Explain how AES-256-GCM protects API keys at rest in three bullet points.'
  );
  const [temperature, setTemperature] = useState(0.7);
  const [maxTokens, setMaxTokens] = useState<number | ''>('');
  const [streamEnabled, setStreamEnabled] = useState(true);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [running, setRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [wireMeta, setWireMeta] = useState<{
    provider: string | null;
    resolvedModel: string | null;
    similarity: string | null;
    latencyMs: string | null;
    status: number | null;
  } | null>(null);

  const [resolvedPreview, setResolvedPreview] = useState<ResolveModelResponse | null>(null);
  const [liveApiModels, setLiveApiModels] = useState<string[]>([]);
  const [presets, setPresets] = useState<SavedPreset[]>([]);
  const [presetTitle, setPresetTitle] = useState('');
  const [savingPreset, setSavingPreset] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);

  // Fetch live models actually hosted by active pool providers
  useEffect(() => {
    let active = true;
    const loadLiveModels = async () => {
      try {
        const res = await fetch('/api/v1/models');
        if (!res.ok) return;
        const json = (await res.json()) as { data?: Array<{ id?: string }> };
        if (active && Array.isArray(json.data)) {
          const ids = json.data
            .map((item) => (typeof item?.id === 'string' ? item.id.trim() : ''))
            .filter(Boolean);
          setLiveApiModels(ids);
        }
      } catch {
        // ignore transient network fetch failures
      }
    };
    void loadLiveModels();
    return () => {
      active = false;
    };
  }, [providers]);

  const poolModels = Array.from(
    new Set([
      ...providers.flatMap((p) => p.models),
      ...liveApiModels,
    ])
  ).slice(0, 80);

  // Live smart model resolution preview
  useEffect(() => {
    const trimmed = model.trim();
    if (!trimmed) {
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch('/api/v1/models/resolve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: trimmed }),
          signal: controller.signal,
        });
        if (!controller.signal.aborted && res.ok) {
          setResolvedPreview((await res.json()) as ResolveModelResponse);
        }
      } catch {
        // ignore aborted or transient network check
      }
    }, 100);

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [model]);

  // Load saved presets from Firestore for authenticated user
  useEffect(() => {
    if (!user || !user.emailVerified) {
      return;
    }

    let active = true;
    let unsub: (() => void) | undefined;
    const presetsPath = `users/${user.uid}/presets`;

    void getFirebaseClient()
      .then(({ db }) => {
        if (!active) return;
        const q = query(collection(db, presetsPath), where('userId', '==', user.uid));
        unsub = onSnapshot(
          q,
          (snapshot) => {
            const items: SavedPreset[] = snapshot.docs
              .map((d) => {
                const data = d.data();
                const updatedMs =
                  typeof data.updatedAt?.toMillis === 'function' ? data.updatedAt.toMillis() : 0;
                return {
                  id: d.id,
                  title: String(data.title || 'Preset'),
                  model: String(data.model || 'openai/gpt-4o-mini'),
                  systemPrompt: String(data.systemPrompt || ''),
                  temperature: typeof data.temperature === 'number' ? data.temperature : 0.7,
                  maxTokens: typeof data.maxTokens === 'number' ? data.maxTokens : 1024,
                  updatedMs,
                };
              })
              .sort((a, b) => b.updatedMs - a.updatedMs)
              .map(({ updatedMs: _ignored, ...rest }) => rest);
            setPresets(items);
          },
          (err) => {
            if (err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
              handleFirestoreError(err, OperationType.LIST, presetsPath);
            }
          }
        );
      })
      .catch((err) => {
        console.warn('Unable to load presets:', err);
      });

    return () => {
      active = false;
      unsub?.();
    };
  }, [user]);

  const activeResolvedPreview = model.trim() ? resolvedPreview : null;
  const topResolved = activeResolvedPreview?.routable
    ? activeResolvedPreview.matched_providers[0]
    : null;
  const visiblePresets = user && user.emailVerified ? presets : [];

  const activeProtocolMeta = PROTOCOL_CONFIG[protocol];

  const buildRequestPayload = (nextMessages: ChatMessage[], activeProto: PlaygroundProtocol = protocol) => {
    const trimmedModel = model.trim() || 'openai/gpt-4o-mini';
    const sys = systemPrompt.trim();

    if (activeProto === 'responses') {
      return {
        model: trimmedModel,
        ...(sys ? { instructions: sys } : {}),
        input: nextMessages.map((m) => ({
          role: m.role,
          content: m.content,
        })),
        temperature,
        ...(typeof maxTokens === 'number' && maxTokens > 0
          ? { max_output_tokens: maxTokens }
          : {}),
        stream: streamEnabled,
      };
    }

    if (activeProto === 'anthropic') {
      return {
        model: trimmedModel,
        ...(sys ? { system: sys } : {}),
        messages: nextMessages.map((m) => ({
          role: m.role,
          content: m.content,
        })),
        max_tokens: typeof maxTokens === 'number' && maxTokens > 0 ? maxTokens : 1024,
        temperature,
        stream: streamEnabled,
      };
    }

    return {
      model: trimmedModel,
      messages: [
        ...(sys ? [{ role: 'system', content: sys }] : []),
        ...nextMessages,
      ],
      temperature,
      ...(typeof maxTokens === 'number' && maxTokens > 0 ? { max_tokens: maxTokens } : {}),
      stream: streamEnabled,
    };
  };

  const extractNonStreamResponseText = (
    data: Record<string, unknown>,
    activeProto: PlaygroundProtocol
  ): string => {
    if (activeProto === 'responses') {
      if (typeof data.output_text === 'string' && data.output_text.length > 0) {
        return data.output_text;
      }
      if (Array.isArray(data.output)) {
        const text = data.output
          .flatMap((item) => {
            if (!item || typeof item !== 'object') return [];
            const content = (item as { content?: unknown }).content;
            return Array.isArray(content) ? content : [];
          })
          .map((part) => (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string' ? (part as { text: string }).text : ''))
          .filter(Boolean)
          .join('\n');
        if (text) return text;
      }
      return JSON.stringify(data, null, 2);
    }

    if (activeProto === 'anthropic') {
      if (Array.isArray(data.content)) {
        const text = data.content
          .map((block) => {
            if (!block || typeof block !== 'object') return '';
            const b = block as { type?: unknown; text?: unknown; thinking?: unknown };
            if (b.type === 'text' && typeof b.text === 'string') return b.text;
            if (b.type === 'thinking' && typeof b.thinking === 'string') return `Thinking:\n${b.thinking}`;
            return '';
          })
          .filter(Boolean)
          .join('\n\n');
        if (text) return text;
      }
      return JSON.stringify(data, null, 2);
    }

    const choices = Array.isArray(data.choices) ? data.choices : [];
    const first = (choices[0] ?? {}) as { message?: { content?: string } };
    return first.message?.content ?? JSON.stringify(data, null, 2);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedInput = userInput.trim();
    if (!trimmedInput || running) return;

    setErrorMsg(null);
    const nextHistory: ChatMessage[] = [...messages, { role: 'user', content: trimmedInput }];
    setMessages(nextHistory);
    setUserInput('');
    setRunning(true);

    try {
      const res = await fetch(activeProtocolMeta.endpointPath, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(protocol === 'anthropic' ? { 'anthropic-version': '2023-06-01' } : {}),
        },
        body: JSON.stringify(buildRequestPayload(nextHistory, protocol)),
      });

      setWireMeta({
        provider: res.headers.get('X-FreeRouter-Provider'),
        resolvedModel: res.headers.get('X-FreeRouter-Resolved-Model'),
        similarity: res.headers.get('X-FreeRouter-Similarity'),
        latencyMs: res.headers.get('X-FreeRouter-Latency-Ms'),
        status: res.status,
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setErrorMsg(errBody?.error?.message || `Proxy returned HTTP ${res.status}.`);
        return;
      }

      if (streamEnabled && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        const parser = createSseStreamParser();
        let assistantContent = '';
        let reasoningContent = '';

        setMessages((prev) => [...prev, { role: 'assistant', content: '' }]);

        const applyParsed = (parsed: ReturnType<typeof parser.push>) => {
          if (parsed.errorMessage) {
            setErrorMsg(parsed.errorMessage);
          }
          if (!parsed.content && !parsed.reasoning) return;
          if (parsed.reasoning) reasoningContent += parsed.reasoning;
          if (parsed.content) assistantContent += parsed.content;

          const combined =
            assistantContent || (reasoningContent ? `Thinking:\n${reasoningContent}` : '');
          setMessages((prev) => {
            const copy = [...prev];
            copy[copy.length - 1] = { role: 'assistant', content: combined };
            return copy;
          });
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) {
            const trailingText = decoder.decode();
            applyParsed(parser.finish(trailingText));
            break;
          }
          const chunkText = decoder.decode(value, { stream: true });
          if (chunkText) {
            applyParsed(parser.push(chunkText));
          }
        }
      } else {
        const data = (await res.json()) as Record<string, unknown>;
        const content = extractNonStreamResponseText(data, protocol);
        setMessages((prev) => [...prev, { role: 'assistant', content }]);
      }

      void onRefreshPool();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setRunning(false);
    }
  };

  const handleSavePreset = async () => {
    if (!user || !user.emailVerified) return;
    const title = (presetTitle.trim() || `${model.trim().slice(0, 32)} Preset`).slice(0, 100);
    const id = `preset_${Date.now()}`;
    const docPath = `users/${user.uid}/presets/${id}`;

    setSavingPreset(true);
    try {
      const { db } = await getFirebaseClient();
      await setDoc(doc(db, 'users', user.uid, 'presets', id), {
        id,
        userId: user.uid,
        title,
        model: model.trim().slice(0, 160),
        systemPrompt: systemPrompt.slice(0, 4000),
        temperature: Number(temperature),
        maxTokens:
          typeof maxTokens === 'number' && maxTokens > 0
            ? Math.max(1, Math.min(128000, Math.round(maxTokens)))
            : 4096,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setPresetTitle('');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, docPath);
    } finally {
      setSavingPreset(false);
    }
  };

  const handleDeletePreset = async (id: string) => {
    if (!user) return;
    const docPath = `users/${user.uid}/presets/${id}`;
    try {
      const { db } = await getFirebaseClient();
      await deleteDoc(doc(db, 'users', user.uid, 'presets', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, docPath);
    }
  };

  const curlTargetUrl =
    protocol === 'anthropic'
      ? `${baseApiUrl}/messages`
      : protocol === 'responses'
        ? `${baseApiUrl}/responses`
        : `${baseApiUrl}/chat/completions`;

  const curlPreview = `curl -X POST "${curlTargetUrl}" \\
  -H "Content-Type: application/json" \\${
    protocol === 'anthropic' ? '\n  -H "anthropic-version: 2023-06-01" \\' : ''
  }
  -d '${JSON.stringify(
    buildRequestPayload([{ role: 'user', content: userInput.trim() || 'Hello!' }], protocol),
    null,
    2
  )}'`;

  const handleCopyCurl = async () => {
    try {
      await navigator.clipboard.writeText(curlPreview);
      setCopiedCurl(true);
      setTimeout(() => setCopiedCurl(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950">
            API Playground
          </h1>
          <p className="text-sm text-slate-600">
            Invoke{' '}
            <code className="font-mono text-slate-900 bg-slate-200/60 px-1.5 py-0.5 rounded">
              {activeProtocolMeta.endpointPath}
            </code>{' '}
            directly with zero API keys and inspect live smart model resolution.
          </p>
        </div>

        <motion.button
          type="button"
          whileTap={{ scale: 0.97 }}
          onClick={() => {
            setMessages([]);
            setErrorMsg(null);
            setWireMeta(null);
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:border-slate-300 shadow-2xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Clear Thread
        </motion.button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Configuration Column */}
        <aside className="lg:col-span-4 bg-white border border-slate-200/90 rounded-2xl p-5 space-y-5 shadow-2xs">
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-slate-800">Protocol Mode</span>
            <div
              role="group"
              aria-label="API Protocol Mode"
              className="grid grid-cols-3 gap-1 p-1 bg-slate-100 border border-slate-200/70 rounded-xl"
            >
              {(Object.keys(PROTOCOL_CONFIG) as PlaygroundProtocol[]).map((key) => {
                const isSelected = protocol === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setProtocol(key)}
                    aria-pressed={isSelected}
                    className={`relative px-2 py-1.5 text-[11px] font-medium rounded-lg transition-colors text-center truncate cursor-pointer ${
                      isSelected ? 'text-slate-950' : 'text-slate-600 hover:text-slate-950'
                    }`}
                  >
                    {isSelected && (
                      <motion.span
                        layoutId="playground-protocol-pill"
                        transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                        aria-hidden="true"
                        className="absolute inset-0 bg-white rounded-lg shadow-2xs border border-slate-200/80"
                      />
                    )}
                    <span className="relative z-10">{PROTOCOL_CONFIG[key].label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2 border-t border-slate-100 pt-4">
            <label htmlFor="playground-model" className="block text-xs font-semibold text-slate-800">
              Model ID (Smart Recognition Active)
            </label>
            <input
              id="playground-model"
              type="text"
              list="freerouter-model-suggestions"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="Any model ID (e.g. claude-3.5-sonnet or custom-bot)"
              className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 focus:bg-white transition-all"
            />
            <datalist id="freerouter-model-suggestions">
              {poolModels.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>

            <AnimatePresence mode="wait">
              {activeResolvedPreview && (
                <motion.div
                  key={`${activeResolvedPreview.parsed.canonicalId}-${topResolved?.provider_id ?? 'none'}`}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -3 }}
                  transition={{ duration: 0.16 }}
                  className="pt-2 text-xs space-y-2 text-slate-600"
                >
                  <div className="h-1 w-full bg-slate-100 rounded-full overflow-hidden">
                    <motion.div
                      className={`h-full origin-left rounded-full ${
                        !topResolved
                          ? 'bg-amber-400'
                          : topResolved.match_score >= 80
                            ? 'bg-emerald-500'
                            : 'bg-blue-600'
                      }`}
                      initial={{ scaleX: 0 }}
                      animate={{
                        scaleX: topResolved ? Math.max(0.05, topResolved.match_score / 100) : 0.05,
                      }}
                      transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span>Canonical</span>
                    <code className="font-mono text-slate-900 truncate">
                      {activeResolvedPreview.parsed.canonicalId}
                    </code>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span>Route Status</span>
                    {topResolved ? (
                      <span className="font-medium text-emerald-700 text-right tabular-nums">
                        {topResolved.provider_label} ({topResolved.match_score}% match)
                      </span>
                    ) : (
                      <span className="font-medium text-amber-700">No healthy provider</span>
                    )}
                  </div>
                  {topResolved && (
                    <div className="flex items-center justify-between gap-2">
                      <span>Upstream ID</span>
                      <code className="font-mono text-slate-700 truncate">
                        {topResolved.upstream_model_id}
                      </code>
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="space-y-1.5 border-t border-slate-100 pt-4">
            <label htmlFor="playground-system" className="block text-xs font-semibold text-slate-800">
              System Prompt
            </label>
            <textarea
              id="playground-system"
              rows={3}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 focus:bg-white resize-y transition-all"
            />
          </div>

          <div className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-4">
            <div className="space-y-1.5">
              <label
                htmlFor="playground-temp"
                className="block text-xs font-medium text-slate-700 tabular-nums"
              >
                Temperature ({temperature.toFixed(1)})
              </label>
              <input
                id="playground-temp"
                type="range"
                min={0}
                max={2}
                step={0.1}
                value={temperature}
                onChange={(e) => setTemperature(Number(e.target.value))}
                className="w-full accent-blue-600"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="playground-tokens" className="block text-xs font-medium text-slate-700">
                Max Tokens
              </label>
              <input
                id="playground-tokens"
                type="number"
                min={1}
                max={128000}
                value={maxTokens}
                placeholder="Auto"
                onChange={(e) => {
                  const raw = e.target.value.trim();
                  if (!raw) {
                    setMaxTokens('');
                    return;
                  }
                  const parsed = Number(raw);
                  setMaxTokens(Number.isFinite(parsed) && parsed > 0 ? parsed : '');
                }}
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:bg-white"
              />
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-slate-100 pt-4">
            <span id="stream-sse-label" className="text-xs font-medium text-slate-700">
              Stream SSE Response
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={streamEnabled}
              aria-labelledby="stream-sse-label"
              onClick={() => setStreamEnabled((prev) => !prev)}
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                streamEnabled ? 'bg-blue-600' : 'bg-slate-300'
              }`}
            >
              <motion.span
                layout
                transition={{ type: 'spring', stiffness: 500, damping: 32 }}
                className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs ${
                  streamEnabled ? 'translate-x-[18px]' : 'translate-x-[3px]'
                }`}
              />
            </button>
          </div>

          {/* Saved Presets (Firestore) */}
          <div className="border-t border-slate-100 pt-4 space-y-3">
            <p className="text-xs font-semibold text-slate-800">Saved Presets</p>
            {!user ? (
              <p className="text-xs text-slate-500">
                Sign in with Google to save and load prompt presets across sessions.
              </p>
            ) : (
              <>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={presetTitle}
                    onChange={(e) => setPresetTitle(e.target.value)}
                    placeholder="Preset name"
                    aria-label="Preset name"
                    className="flex-1 px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={handleSavePreset}
                    disabled={savingPreset}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Bookmark className="w-3.5 h-3.5" />
                    Save
                  </button>
                </div>

                {visiblePresets.length > 0 && (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {visiblePresets.map((preset) => (
                      <div
                        key={preset.id}
                        className="flex items-center justify-between gap-2 text-xs bg-slate-50 px-2.5 py-1.5 rounded-lg"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setModel(preset.model);
                            setSystemPrompt(preset.systemPrompt);
                            setTemperature(preset.temperature);
                            setMaxTokens(preset.maxTokens);
                          }}
                          className="text-left truncate font-medium text-slate-800 hover:text-blue-700 cursor-pointer"
                        >
                          {preset.title}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeletePreset(preset.id)}
                          aria-label={`Delete preset ${preset.title}`}
                          className="text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </aside>

        {/* Right Interactive Chat & Wire Inspector */}
        <div className="lg:col-span-8 space-y-5">
          <div className="bg-white border border-slate-200/90 rounded-2xl flex flex-col min-h-[440px] shadow-2xs overflow-hidden">
            {/* Dark Obsidian Wire Telemetry Header */}
            <div className="px-5 py-3 bg-slate-950 text-slate-300 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="font-mono text-slate-100 flex items-center gap-2">
                {running && <Loader2 className="w-3.5 h-3.5 text-blue-400 animate-spin" />}
                POST {activeProtocolMeta.endpointPath}
              </span>
              {wireMeta ? (
                <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums text-slate-300">
                  <span
                    className={
                      wireMeta.status && wireMeta.status >= 200 && wireMeta.status < 300
                        ? 'text-emerald-400 font-semibold'
                        : 'text-amber-400 font-semibold'
                    }
                  >
                    HTTP {wireMeta.status}
                  </span>
                  {wireMeta.provider && <span>· {wireMeta.provider}</span>}
                  {wireMeta.resolvedModel && (
                    <span className="text-blue-300">· {wireMeta.resolvedModel}</span>
                  )}
                  {wireMeta.similarity && <span>· {wireMeta.similarity}% match</span>}
                  {wireMeta.latencyMs && <span>· {wireMeta.latencyMs} ms</span>}
                </div>
              ) : (
                <span className="text-slate-400">Ready · No API key required</span>
              )}
            </div>

            {/* Messages Thread */}
            <div className="flex-1 p-5 space-y-4 overflow-y-auto max-h-[460px]">
              {messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center py-10 space-y-4">
                  <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div className="space-y-1.5">
                    <p className="text-sm font-semibold text-slate-900">
                      Send a message to test live routing
                    </p>
                    <p className="text-xs text-slate-500 max-w-md">
                      FreeRouter resolves your model ID, selects a healthy encrypted key from the
                      database, and streams the upstream response.
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-center gap-2 pt-2 max-w-xl">
                    {QUICK_PROMPTS.map((qp) => (
                      <button
                        key={qp}
                        type="button"
                        onClick={() => setUserInput(qp)}
                        className="text-left px-3 py-1.5 text-xs text-slate-600 bg-slate-50 border border-slate-200/80 rounded-lg hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
                      >
                        {qp}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <AnimatePresence initial={false}>
                  {messages.map((msg, idx) => (
                    <motion.div
                      key={idx}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                      className={`rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                        msg.role === 'user'
                          ? 'bg-slate-950 text-white ml-8 sm:ml-16 shadow-xs'
                          : 'bg-slate-50 border border-slate-200/90 text-slate-900 mr-8 sm:mr-16 whitespace-pre-wrap'
                      }`}
                    >
                      <p className="text-[11px] font-medium opacity-70 mb-1">
                        {msg.role === 'user' ? 'User' : 'Assistant'}
                      </p>
                      <div>
                        {msg.content ||
                          (running ? (
                            <span className="inline-flex items-center gap-2 text-slate-500">
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
                              Streaming response...
                            </span>
                          ) : (
                            ''
                          ))}
                      </div>
                    </motion.div>
                  ))}
                </AnimatePresence>
              )}

              <AnimatePresence>
                {errorMsg && (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-xs text-amber-900 space-y-2"
                  >
                    <p className="font-medium">{errorMsg}</p>
                    {errorMsg.includes('No healthy upstream provider') && (
                      <button
                        type="button"
                        onClick={() => onNavigate('vault')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        Add Key in Vault
                      </button>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Prompt Composer */}
            <form
              onSubmit={handleSend}
              className="p-4 border-t border-slate-200 bg-slate-50/50 flex gap-3"
            >
              <label htmlFor="playground-prompt" className="sr-only">
                Prompt message
              </label>
              <input
                id="playground-prompt"
                type="text"
                value={userInput}
                onChange={(e) => setUserInput(e.target.value)}
                placeholder="Type your prompt..."
                className="flex-1 px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 transition-all"
              />
              <motion.button
                type="submit"
                whileTap={{ scale: 0.97 }}
                disabled={running || !userInput.trim()}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-xl hover:bg-blue-700 disabled:opacity-50 shadow-[0_6px_16px_-6px_rgba(37,99,235,0.65)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {running ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Play className="w-4 h-4" />
                )}
                {running ? 'Routing...' : 'Run'}
              </motion.button>
            </form>
          </div>

          {/* Live cURL Equivalent */}
          <div className="bg-slate-950 text-slate-100 border border-slate-800 rounded-2xl overflow-hidden shadow-xs">
            <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between text-xs text-slate-400">
              <span>Generated cURL Request</span>
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={handleCopyCurl}
                className="inline-flex items-center gap-1.5 text-slate-300 hover:text-white transition-colors cursor-pointer"
              >
                <AnimatePresence mode="wait" initial={false}>
                  {copiedCurl ? (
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
                      Copy cURL
                    </motion.span>
                  )}
                </AnimatePresence>
              </motion.button>
            </div>
            <pre className="p-4 text-xs leading-relaxed overflow-x-auto font-mono text-slate-200">
              <code>{curlPreview}</code>
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
