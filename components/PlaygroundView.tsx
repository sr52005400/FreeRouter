'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUp,
  Bookmark,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  KeyRound,
  MessageSquare,
  PanelLeft,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Square,
  Trash2,
  Waypoints,
  X,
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
import PlaygroundMarkdown from './PlaygroundMarkdown';
import { getFirebaseClient, handleFirestoreError, OperationType } from '@/lib/firebase-client';
import type { LiveApiModelEntry } from '@/lib/models-list';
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
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  resolvedModel?: string | null;
  latencyMs?: string | null;
}

interface ChatThread {
  id: string;
  title: string;
  model: string;
  messages: ChatMessage[];
  updatedAt: number;
}

type PlaygroundProtocol = 'chat' | 'responses' | 'anthropic';

const PROTOCOL_CONFIG: Record<
  PlaygroundProtocol,
  { label: string; shortLabel: string; endpointPath: string }
> = {
  chat: {
    label: 'Chat Completions',
    shortLabel: 'Chat',
    endpointPath: '/api/v1/chat/completions',
  },
  responses: {
    label: 'Responses API',
    shortLabel: 'Responses',
    endpointPath: '/api/v1/responses',
  },
  anthropic: {
    label: 'Messages API',
    shortLabel: 'Messages',
    endpointPath: '/api/v1/messages',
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

const STARTER_PROMPTS = [
  {
    title: 'Explain a technical concept',
    subtitle: 'How AES-256-GCM keeps API keys sealed',
    prompt: 'Explain how AES-256-GCM protects API keys at rest in three clear bullet points.',
  },
  {
    title: 'Write clean TypeScript',
    subtitle: 'HTTP 429 retry helper with backoff',
    prompt: 'Write a concise TypeScript helper that retries HTTP 429 responses using Retry-After.',
  },
  {
    title: 'Compare architectures',
    subtitle: 'SSE streaming vs buffered JSON responses',
    prompt: 'Compare Server-Sent Events streaming and standard JSON responses for LLM gateways.',
  },
  {
    title: 'Debug or refactor code',
    subtitle: 'Review an async request pipeline',
    prompt: 'What are the most common bugs when proxying streaming responses in Next.js API routes?',
  },
];

const THREADS_STORAGE_KEY = 'freerouter.playground.threads.v1';

function createThread(model: string): ChatThread {
  return {
    id: `chat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: 'New chat',
    model,
    messages: [],
    updatedAt: Date.now(),
  };
}

function createMessageId(prefix: 'u' | 'a' | 'preset'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
}

function currentTimeMs(): number {
  return Date.now();
}

export default function PlaygroundView({
  baseApiUrl,
  providers,
  initialModel,
  onNavigate,
  onRefreshPool,
}: PlaygroundViewProps) {
  const { user } = useAuth();

  const [protocol, setProtocol] = useState<PlaygroundProtocol>('chat');
  const [model, setModel] = useState(initialModel || 'gpt-4o-mini');
  const [systemPrompt, setSystemPrompt] = useState(
    'You are a helpful, concise, and accurate assistant.'
  );
  const [userInput, setUserInput] = useState('');
  const [temperature, setTemperature] = useState(0.7);
  const [maxTokens, setMaxTokens] = useState<number | ''>('');
  const [streamEnabled, setStreamEnabled] = useState(true);

  const [threads, setThreads] = useState<ChatThread[]>(() => [
    createThread(initialModel || 'gpt-4o-mini'),
  ]);
  const [activeThreadId, setActiveThreadId] = useState<string>(() => threads[0].id);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [paramsOpen, setParamsOpen] = useState(false);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [modelFilter, setModelFilter] = useState('');
  const [codeDrawerOpen, setCodeDrawerOpen] = useState(false);

  const [running, setRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [expandedReasoningIds, setExpandedReasoningIds] = useState<Record<string, boolean>>({});

  const [liveModels, setLiveModels] = useState<LiveApiModelEntry[]>([]);
  const [resolvedPreview, setResolvedPreview] = useState<ResolveModelResponse | null>(null);
  const [presets, setPresets] = useState<SavedPreset[]>([]);
  const [presetTitle, setPresetTitle] = useState('');
  const [savingPreset, setSavingPreset] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const modelPickerRef = useRef<HTMLDivElement | null>(null);

  // Sync threads with localStorage after mount
  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => {
      try {
        const saved = window.localStorage.getItem(THREADS_STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved) as ChatThread[];
          if (Array.isArray(parsed) && parsed.length > 0) {
            if (initialModel && initialModel.trim()) {
              const fresh = createThread(initialModel.trim());
              setThreads([fresh, ...parsed.filter((t) => t.messages.length > 0).slice(0, 24)]);
              setActiveThreadId(fresh.id);
            } else {
              setThreads(parsed.slice(0, 25));
              setActiveThreadId(parsed[0].id);
              setModel(parsed[0].model || 'gpt-4o-mini');
            }
          }
        }
      } catch {
        // ignore invalid storage state
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [initialModel]);

  useEffect(() => {
    try {
      window.localStorage.setItem(THREADS_STORAGE_KEY, JSON.stringify(threads.slice(0, 25)));
    } catch {
      // ignore storage quota errors
    }
  }, [threads]);

  // Load live models & meta-models
  useEffect(() => {
    let active = true;
    const loadLiveModels = async () => {
      try {
        const res = await fetch('/api/v1/models');
        if (!res.ok) return;
        const json = (await res.json()) as { data?: LiveApiModelEntry[] };
        if (active && Array.isArray(json.data)) {
          setLiveModels(json.data);
        }
      } catch {
        // ignore transient network errors
      }
    };
    void loadLiveModels();
    return () => {
      active = false;
    };
  }, [providers]);

  // Close model dropdown when clicking outside
  useEffect(() => {
    if (!modelPickerOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (
        modelPickerRef.current &&
        !modelPickerRef.current.contains(event.target as Node)
      ) {
        setModelPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [modelPickerOpen]);

  // Live route check for active model
  useEffect(() => {
    const trimmed = model.trim();
    if (!trimmed) return;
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
        // ignore aborted check
      }
    }, 120);

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [model]);

  // Load Firestore saved presets for authenticated user
  useEffect(() => {
    if (!user || !user.emailVerified) return;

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
                  model: String(data.model || 'gpt-4o-mini'),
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

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) ?? threads[0],
    [threads, activeThreadId]
  );

  const messages = activeThread?.messages ?? [];
  const lastMessageContent = messages[messages.length - 1]?.content ?? '';

  // Auto-scroll when messages update
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, lastMessageContent]);

  // Auto-resize composer textarea
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 176)}px`;
  }, [userInput]);

  const activeProtocolMeta = PROTOCOL_CONFIG[protocol];
  const topResolved = resolvedPreview?.routable
    ? resolvedPreview.matched_providers[0]
    : null;
  const activeMetaModel = resolvedPreview?.meta_model?.is_meta_model
    ? resolvedPreview.meta_model
    : null;
  const visiblePresets = user && user.emailVerified ? presets : [];

  const filteredModelEntries = useMemo(() => {
    const q = modelFilter.trim().toLowerCase();
    if (!q) return liveModels;
    return liveModels.filter(
      (entry) =>
        entry.id.toLowerCase().includes(q) ||
        entry.freerouter.vendor.toLowerCase().includes(q) ||
        entry.freerouter.merged_models.some((m) => m.toLowerCase().includes(q))
    );
  }, [liveModels, modelFilter]);

  const updateActiveThread = (updater: (thread: ChatThread) => ChatThread) => {
    setThreads((prev) =>
      prev.map((t) => (t.id === activeThread.id ? updater(t) : t))
    );
  };

  const handleNewChat = () => {
    if (running) {
      abortControllerRef.current?.abort();
      setRunning(false);
    }
    setErrorMsg(null);
    const fresh = createThread(model);
    setThreads((prev) => [fresh, ...prev.filter((t) => t.messages.length > 0).slice(0, 24)]);
    setActiveThreadId(fresh.id);
    setMobileSidebarOpen(false);
    composerRef.current?.focus();
  };

  const handleSelectThread = (thread: ChatThread) => {
    if (running) {
      abortControllerRef.current?.abort();
      setRunning(false);
    }
    setErrorMsg(null);
    setActiveThreadId(thread.id);
    if (thread.model) {
      setModel(thread.model);
    }
    setMobileSidebarOpen(false);
  };

  const handleDeleteThread = (threadId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setThreads((prev) => {
      const remaining = prev.filter((t) => t.id !== threadId);
      if (remaining.length === 0) {
        const fresh = createThread(model);
        setActiveThreadId(fresh.id);
        return [fresh];
      }
      if (activeThreadId === threadId) {
        setActiveThreadId(remaining[0].id);
        if (remaining[0].model) setModel(remaining[0].model);
      }
      return remaining;
    });
  };

  const handleSelectModel = (nextModelId: string) => {
    const clean = nextModelId.trim();
    if (!clean) return;
    setModel(clean);
    updateActiveThread((t) => ({ ...t, model: clean }));
    setModelPickerOpen(false);
    setModelFilter('');
  };

  const buildRequestPayload = (
    nextMessages: ChatMessage[],
    activeProto: PlaygroundProtocol = protocol
  ) => {
    const trimmedModel = model.trim() || 'gpt-4o-mini';
    const sys = systemPrompt.trim();
    const wireMessages = nextMessages.map((m) => ({ role: m.role, content: m.content }));

    if (activeProto === 'responses') {
      return {
        model: trimmedModel,
        ...(sys ? { instructions: sys } : {}),
        input: wireMessages,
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
        messages: wireMessages,
        max_tokens: typeof maxTokens === 'number' && maxTokens > 0 ? maxTokens : 1024,
        temperature,
        stream: streamEnabled,
      };
    }

    return {
      model: trimmedModel,
      messages: [
        ...(sys ? [{ role: 'system', content: sys }] : []),
        ...wireMessages,
      ],
      temperature,
      ...(typeof maxTokens === 'number' && maxTokens > 0 ? { max_tokens: maxTokens } : {}),
      stream: streamEnabled,
    };
  };

  const extractNonStreamResponse = (
    data: Record<string, unknown>,
    activeProto: PlaygroundProtocol
  ): { content: string; reasoning?: string } => {
    if (activeProto === 'responses') {
      if (typeof data.output_text === 'string' && data.output_text.length > 0) {
        return { content: data.output_text };
      }
      if (Array.isArray(data.output)) {
        const text = data.output
          .flatMap((item) => {
            if (!item || typeof item !== 'object') return [];
            const content = (item as { content?: unknown }).content;
            return Array.isArray(content) ? content : [];
          })
          .map((part) =>
            part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string'
              ? (part as { text: string }).text
              : ''
          )
          .filter(Boolean)
          .join('\n');
        if (text) return { content: text };
      }
      return { content: JSON.stringify(data, null, 2) };
    }

    if (activeProto === 'anthropic') {
      if (Array.isArray(data.content)) {
        const texts: string[] = [];
        const thoughts: string[] = [];
        for (const block of data.content) {
          if (!block || typeof block !== 'object') continue;
          const b = block as { type?: unknown; text?: unknown; thinking?: unknown };
          if (b.type === 'text' && typeof b.text === 'string') texts.push(b.text);
          if (b.type === 'thinking' && typeof b.thinking === 'string') thoughts.push(b.thinking);
        }
        return {
          content: texts.join('\n\n') || JSON.stringify(data, null, 2),
          reasoning: thoughts.join('\n\n') || undefined,
        };
      }
      return { content: JSON.stringify(data, null, 2) };
    }

    const choices = Array.isArray(data.choices) ? data.choices : [];
    const first = (choices[0] ?? {}) as {
      message?: { content?: string; reasoning_content?: string };
    };
    return {
      content: first.message?.content ?? JSON.stringify(data, null, 2),
      reasoning: first.message?.reasoning_content,
    };
  };

  const sendPrompt = async (promptText: string, baseHistory?: ChatMessage[]) => {
    const trimmedInput = promptText.trim();
    if (!trimmedInput || running) return;

    setErrorMsg(null);
    const historySeed = baseHistory ?? messages;
    const userMsg: ChatMessage = {
      id: createMessageId('u'),
      role: 'user',
      content: trimmedInput,
    };
    const nextHistory = [...historySeed, userMsg];
    const derivedTitle =
      historySeed.length === 0
        ? trimmedInput.slice(0, 42) + (trimmedInput.length > 42 ? '...' : '')
        : activeThread.title;

    updateActiveThread((t) => ({
      ...t,
      title: derivedTitle,
      model: model.trim() || t.model,
      messages: nextHistory,
      updatedAt: currentTimeMs(),
    }));
    setUserInput('');
    setRunning(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const res = await fetch(activeProtocolMeta.endpointPath, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(protocol === 'anthropic' ? { 'anthropic-version': '2023-06-01' } : {}),
        },
        body: JSON.stringify(buildRequestPayload(nextHistory, protocol)),
        signal: controller.signal,
      });

      const resolvedModelHeader = res.headers.get('X-FreeRouter-Resolved-Model');
      const latencyHeader = res.headers.get('X-FreeRouter-Latency-Ms');

      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setErrorMsg(errBody?.error?.message || `Gateway returned HTTP ${res.status}.`);
        return;
      }

      const assistantId = createMessageId('a');

      if (streamEnabled && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        const parser = createSseStreamParser();
        let assistantContent = '';
        let reasoningContent = '';

        updateActiveThread((t) => ({
          ...t,
          messages: [
            ...nextHistory,
            {
              id: assistantId,
              role: 'assistant',
              content: '',
              resolvedModel: resolvedModelHeader,
              latencyMs: latencyHeader,
            },
          ],
          updatedAt: currentTimeMs(),
        }));

        const applyParsed = (parsed: ReturnType<typeof parser.push>) => {
          if (parsed.errorMessage) {
            setErrorMsg(parsed.errorMessage);
          }
          if (!parsed.content && !parsed.reasoning) return;
          if (parsed.reasoning) reasoningContent += parsed.reasoning;
          if (parsed.content) assistantContent += parsed.content;

          updateActiveThread((t) => ({
            ...t,
            messages: t.messages.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    content: assistantContent,
                    reasoning: reasoningContent || undefined,
                  }
                : m
            ),
            updatedAt: currentTimeMs(),
          }));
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
        const parsed = extractNonStreamResponse(data, protocol);
        updateActiveThread((t) => ({
          ...t,
          messages: [
            ...nextHistory,
            {
              id: assistantId,
              role: 'assistant',
              content: parsed.content,
              reasoning: parsed.reasoning,
              resolvedModel: resolvedModelHeader,
              latencyMs: latencyHeader,
            },
          ],
          updatedAt: currentTimeMs(),
        }));
      }

      void onRefreshPool();
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setRunning(false);
    }
  };

  const handleStopStream = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setRunning(false);
  };

  const handleRegenerateLast = () => {
    if (running || messages.length === 0) return;
    const lastUserIndex = [...messages].reverse().findIndex((m) => m.role === 'user');
    if (lastUserIndex === -1) return;
    const idx = messages.length - 1 - lastUserIndex;
    const lastUser = messages[idx];
    const priorHistory = messages.slice(0, idx);
    void sendPrompt(lastUser.content, priorHistory);
  };

  const handleCopyMessage = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMessageId(id);
      setTimeout(() => setCopiedMessageId(null), 1600);
    } catch {
      // clipboard unavailable
    }
  };

  const handleSavePreset = async () => {
    if (!user || !user.emailVerified) return;
    const title = (presetTitle.trim() || `${model.trim().slice(0, 28)} Preset`).slice(0, 100);
    const id = createMessageId('preset');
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

  const sampleCurl = `curl -X POST "${curlTargetUrl}" \\
  -H "Content-Type: application/json" \\
  ${protocol === 'anthropic' ? `-H "anthropic-version: 2023-06-01" \\\n  ` : ''}-d '${JSON.stringify(
    buildRequestPayload(
      messages.length > 0
        ? messages
        : [
            {
              id: 'sample',
              role: 'user',
              content: userInput.trim() || 'Hello!',
            },
          ],
      protocol
    ),
    null,
    2
  )}'`;

  const handleCopyCurl = async () => {
    try {
      await navigator.clipboard.writeText(sampleCurl);
      setCopiedCurl(true);
      setTimeout(() => setCopiedCurl(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      {/* New Chat Button */}
      <div className="p-3 border-b border-slate-200/80">
        <button
          type="button"
          onClick={handleNewChat}
          className="w-full flex items-center justify-between px-3 py-2 text-xs font-semibold text-slate-900 bg-white border border-slate-200 rounded-xl hover:bg-slate-100/70 transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            <Plus className="w-4 h-4 text-blue-600" />
            New chat
          </span>
          <span className="font-mono text-[10px] text-slate-400">Reset</span>
        </button>
      </div>

      {/* Chats + Saved Presets */}
      <div className="flex-1 overflow-y-auto p-2.5 space-y-5">
        <div className="space-y-1">
          <p className="px-2 text-[11px] font-medium text-slate-500">Conversations</p>
          {threads.map((thread) => {
            const isCurrent = thread.id === activeThread.id;
            return (
              <div
                key={thread.id}
                className={`group flex items-center justify-between gap-1 rounded-xl text-xs transition-colors ${
                  isCurrent
                    ? 'bg-white text-slate-950 font-medium border border-slate-200/90 shadow-2xs'
                    : 'text-slate-700 hover:bg-slate-200/50 border border-transparent'
                }`}
              >
                <button
                  type="button"
                  onClick={() => handleSelectThread(thread)}
                  className="flex-1 flex items-center gap-2 min-w-0 px-2.5 py-2 text-left cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="truncate">{thread.title}</span>
                </button>
                {threads.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Delete conversation ${thread.title}`}
                    onClick={(e) => handleDeleteThread(thread.id, e)}
                    className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-slate-400 hover:text-red-600 p-1.5 mr-1 transition-opacity cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Cloud Presets */}
        <div className="space-y-1.5 pt-2 border-t border-slate-200/70">
          <div className="px-2 flex items-center justify-between">
            <span className="text-[11px] font-medium text-slate-500">Saved Presets</span>
            <Bookmark className="w-3 h-3 text-slate-400" />
          </div>

          {!user ? (
            <p className="px-2 text-[11px] text-slate-500 leading-relaxed">
              Sign in with Google to save model &amp; system prompt presets.
            </p>
          ) : (
            <div className="space-y-2 px-1">
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={presetTitle}
                  onChange={(e) => setPresetTitle(e.target.value)}
                  placeholder="Preset name..."
                  className="flex-1 min-w-0 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
                <button
                  type="button"
                  onClick={handleSavePreset}
                  disabled={savingPreset}
                  className="px-2.5 py-1.5 text-[11px] font-medium text-slate-800 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors shrink-0 cursor-pointer"
                >
                  Save
                </button>
              </div>
              {visiblePresets.map((preset) => (
                <div
                  key={preset.id}
                  className="group flex items-center justify-between gap-1 rounded-lg text-xs text-slate-700 hover:bg-white border border-transparent hover:border-slate-200/80 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => {
                      handleSelectModel(preset.model);
                      setSystemPrompt(preset.systemPrompt);
                      setTemperature(preset.temperature);
                      setMaxTokens(preset.maxTokens || '');
                      setMobileSidebarOpen(false);
                    }}
                    className="flex-1 min-w-0 px-2 py-1.5 text-left cursor-pointer"
                  >
                    <p className="truncate font-medium text-slate-900">{preset.title}</p>
                    <p className="truncate font-mono text-[10px] text-slate-500">{preset.model}</p>
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete preset ${preset.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleDeletePreset(preset.id);
                    }}
                    className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-slate-400 hover:text-red-600 p-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Parameters Accordion */}
      <div className="border-t border-slate-200/80 p-2.5 bg-slate-50">
        <button
          type="button"
          onClick={() => setParamsOpen((prev) => !prev)}
          className="w-full flex items-center justify-between px-2.5 py-2 text-xs font-medium text-slate-800 hover:bg-white rounded-xl transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
            Parameters &amp; System
          </span>
          <ChevronDown
            className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
              paramsOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        <AnimatePresence initial={false}>
          {paramsOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.16 }}
              className="overflow-hidden"
            >
              <div className="pt-2.5 px-1 space-y-3 text-xs">
                <div className="space-y-1">
                  <span className="text-[11px] font-medium text-slate-500">Protocol</span>
                  <div className="grid grid-cols-3 gap-1 p-0.5 bg-slate-200/60 rounded-lg">
                    {(Object.keys(PROTOCOL_CONFIG) as PlaygroundProtocol[]).map((key) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setProtocol(key)}
                        className={`py-1 px-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                          protocol === key
                            ? 'bg-white text-slate-950 shadow-2xs'
                            : 'text-slate-600 hover:text-slate-950'
                        }`}
                      >
                        {PROTOCOL_CONFIG[key].shortLabel}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="pg-system-prompt" className="text-[11px] font-medium text-slate-500">
                    System Instructions
                  </label>
                  <textarea
                    id="pg-system-prompt"
                    rows={2}
                    value={systemPrompt}
                    onChange={(e) => setSystemPrompt(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 resize-y"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-500 font-medium">Temperature</span>
                    <span className="font-mono tabular-nums text-slate-800">{temperature}</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="2"
                    step="0.1"
                    value={temperature}
                    onChange={(e) => setTemperature(Number(e.target.value))}
                    className="w-full accent-blue-600 cursor-pointer"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2 items-center">
                  <div className="space-y-1">
                    <label htmlFor="pg-max-tokens" className="text-[11px] font-medium text-slate-500">
                      Max Tokens
                    </label>
                    <input
                      id="pg-max-tokens"
                      type="number"
                      min={1}
                      max={128000}
                      placeholder="Auto"
                      value={maxTokens}
                      onChange={(e) =>
                        setMaxTokens(e.target.value === '' ? '' : Number(e.target.value))
                      }
                      className="w-full px-2 py-1 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </div>
                  <label className="inline-flex items-center gap-1.5 pt-4 text-[11px] text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={streamEnabled}
                      onChange={(e) => setStreamEnabled(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span>Stream SSE</span>
                  </label>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );

  return (
    <div className="h-[calc(100vh-8.25rem)] min-h-[580px] bg-white border border-slate-200/90 rounded-2xl shadow-2xs overflow-hidden flex relative">
      {/* Desktop Collapsible Left Sidebar */}
      {sidebarOpen && (
        <aside className="hidden lg:block w-64 shrink-0 bg-slate-50/90 border-r border-slate-200/80">
          {renderSidebarContent()}
        </aside>
      )}

      {/* Mobile Sidebar Overlay */}
      <AnimatePresence>
        {mobileSidebarOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileSidebarOpen(false)}
              className="lg:hidden fixed inset-0 z-40 bg-slate-900/25 backdrop-blur-2xs"
            />
            <motion.aside
              initial={{ x: -272 }}
              animate={{ x: 0 }}
              exit={{ x: -272 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="lg:hidden fixed inset-y-0 left-0 z-50 w-68 bg-slate-50 border-r border-slate-200 shadow-xl"
            >
              <div className="flex items-center justify-between px-3 py-2 border-b border-slate-200/80 bg-white">
                <span className="text-xs font-semibold text-slate-900">Workspace</span>
                <button
                  type="button"
                  aria-label="Close sidebar"
                  onClick={() => setMobileSidebarOpen(false)}
                  className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="h-[calc(100%-2.5rem)]">{renderSidebarContent()}</div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* Main Chat Canvas */}
      <div className="flex-1 flex flex-col min-w-0 bg-white relative">
        {/* ChatGPT-style Top Bar */}
        <header className="h-14 border-b border-slate-100 px-3 sm:px-4 flex items-center justify-between gap-2 shrink-0 bg-white z-20">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen((prev) => !prev)}
              aria-label="Toggle sidebar"
              className="hidden lg:inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-500 hover:text-slate-950 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <PanelLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Open sidebar"
              className="lg:hidden inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-500 hover:text-slate-950 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <PanelLeft className="w-4 h-4" />
            </button>

            {/* Interactive Model / Meta-Model Selector Dropdown */}
            <div ref={modelPickerRef} className="relative min-w-0">
              <button
                type="button"
                id="playground-model-selector"
                onClick={() => setModelPickerOpen((prev) => !prev)}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl hover:bg-slate-100/80 transition-colors text-left max-w-[230px] sm:max-w-sm cursor-pointer"
              >
                <span className="font-semibold text-sm text-slate-950 truncate">{model}</span>
                {activeMetaModel && (
                  <span className="hidden sm:inline text-[11px] font-mono text-blue-700 shrink-0">
                    Meta ({activeMetaModel.merged_models.length})
                  </span>
                )}
                <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              </button>

              <AnimatePresence>
                {modelPickerOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 4, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: 0.14 }}
                    className="absolute left-0 top-full mt-1.5 w-[min(21rem,calc(100vw-4.5rem))] sm:w-96 bg-white border border-slate-200 rounded-2xl shadow-lg p-2.5 z-30 space-y-2"
                  >
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (modelFilter.trim()) handleSelectModel(modelFilter);
                      }}
                      className="relative"
                    >
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={modelFilter}
                        onChange={(e) => setModelFilter(e.target.value)}
                        placeholder="Search models or enter any custom model ID..."
                        autoFocus
                        className="w-full pl-8 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500 focus:bg-white"
                      />
                    </form>

                    {modelFilter.trim() &&
                      !liveModels.some(
                        (m) => m.id.toLowerCase() === modelFilter.trim().toLowerCase()
                      ) && (
                        <button
                          type="button"
                          onClick={() => handleSelectModel(modelFilter)}
                          className="w-full flex items-center justify-between px-3 py-2 text-xs text-blue-700 bg-blue-50/70 hover:bg-blue-100/70 rounded-xl transition-colors cursor-pointer"
                        >
                          <span className="font-mono truncate">
                            Use &quot;{modelFilter.trim()}&quot;
                          </span>
                          <span className="font-medium shrink-0">Select →</span>
                        </button>
                      )}

                    <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
                      {filteredModelEntries.length > 0 ? (
                        filteredModelEntries.map((entry) => {
                          const isSelected = entry.id === model;
                          return (
                            <button
                              key={entry.id}
                              type="button"
                              onClick={() => handleSelectModel(entry.id)}
                              className={`w-full text-left px-3 py-2 rounded-xl flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                                isSelected ? 'bg-slate-100' : 'hover:bg-slate-50'
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-mono font-medium text-slate-950 truncate">
                                  {entry.id}
                                </p>
                                <p className="text-[11px] text-slate-500 truncate">
                                  {entry.freerouter.vendor}
                                  {entry.freerouter.is_meta_model
                                    ? ` · Meta-model (${entry.freerouter.member_count} merged)`
                                    : ''}
                                </p>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                                  {entry.freerouter.healthy_providers}h
                                </span>
                                {isSelected && <Check className="w-3.5 h-3.5 text-blue-600" />}
                              </div>
                            </button>
                          );
                        })
                      ) : (
                        <div className="py-5 px-3 text-center text-xs text-slate-500 space-y-1">
                          <p>
                            {liveModels.length === 0
                              ? 'No live models in pool yet.'
                              : 'No active models match your filter.'}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            Enter any ID above or add an API key in Key Vault.
                          </p>
                        </div>
                      )}
                    </div>

                    <div className="pt-1.5 border-t border-slate-100 px-1 flex items-center justify-between text-[11px] text-slate-500">
                      <span className="truncate">
                        {topResolved
                          ? `Routes to ${topResolved.upstream_model_id} (${topResolved.match_score}%)`
                          : 'No active host for current selection'}
                      </span>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden md:inline-block text-xs text-slate-500 font-mono">
              {topResolved ? `${topResolved.match_score}% route ready` : 'No active host'}
            </span>
            <button
              type="button"
              aria-label="View Code"
              onClick={() => setCodeDrawerOpen((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                codeDrawerOpen
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">View Code</span>
            </button>
          </div>
        </header>

        {/* Collapsible Light Code Drawer */}
        <AnimatePresence>
          {codeDrawerOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.16 }}
              className="border-b border-slate-200 bg-slate-50/90 overflow-hidden shrink-0"
            >
              <div className="max-w-3xl mx-auto px-4 sm:px-6 py-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono text-slate-700">
                    POST {activeProtocolMeta.endpointPath}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyCurl}
                    className="inline-flex items-center gap-1.5 font-medium text-slate-700 hover:text-slate-950 cursor-pointer"
                  >
                    {copiedCurl ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="text-emerald-700">Copied cURL</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy cURL</span>
                      </>
                    )}
                  </button>
                </div>
                <pre className="p-3 bg-white border border-slate-200/80 rounded-xl text-[11px] font-mono text-slate-800 overflow-x-auto max-h-40">
                  <code>{sampleCurl}</code>
                </pre>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Message Feed */}
        <div className="flex-1 overflow-y-auto">
          {messages.length === 0 ? (
            <div className="max-w-2xl mx-auto px-4 sm:px-6 py-5 sm:py-10 min-h-full flex flex-col items-center justify-start sm:justify-center text-center space-y-4 sm:space-y-6">
              <div className="space-y-2.5">
                <div className="inline-flex items-center justify-center w-11 h-11 rounded-2xl bg-slate-100 border border-slate-200/80 text-slate-800 mx-auto">
                  <Waypoints className="w-5 h-5" />
                </div>
                <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-950">
                  What can I help with?
                </h1>
                <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
                  {activeMetaModel
                    ? `Using meta-model ${activeMetaModel.id} (${activeMetaModel.merged_models.length} merged models · ${activeMetaModel.healthy_providers} active hosts)`
                    : topResolved
                      ? `Routing ${model} to ${topResolved.upstream_model_id}`
                      : `Selected model: ${model}`}
                </p>
              </div>

              {!topResolved && (
                <div className="inline-flex flex-wrap items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-amber-50/80 border border-amber-200/80 text-xs text-amber-900">
                  <span>No healthy provider in pool yet.</span>
                  <button
                    type="button"
                    onClick={() => onNavigate('vault')}
                    className="inline-flex items-center gap-1 font-semibold underline underline-offset-2 hover:text-amber-950 cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    Add API Key in Key Vault
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full text-left pt-1">
                {STARTER_PROMPTS.map((starter) => (
                  <button
                    key={starter.title}
                    type="button"
                    onClick={() => void sendPrompt(starter.prompt)}
                    className="p-3.5 rounded-2xl border border-slate-200/90 bg-white hover:bg-slate-50 hover:border-slate-300 transition-colors space-y-1 text-left cursor-pointer"
                  >
                    <p className="text-xs font-semibold text-slate-900">{starter.title}</p>
                    <p className="text-xs text-slate-500 line-clamp-1">{starter.subtitle}</p>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 space-y-6">
              {messages.map((msg, idx) => {
                const isLastAssistant =
                  msg.role === 'assistant' && idx === messages.length - 1;
                const reasoningOpen = !!expandedReasoningIds[msg.id];

                if (msg.role === 'user') {
                  return (
                    <div key={msg.id} className="flex justify-end">
                      <div className="bg-slate-100 text-slate-950 rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap max-w-[85%] sm:max-w-[78%]">
                        {msg.content}
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={msg.id} className="flex items-start gap-3.5 group">
                    <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-slate-100 border border-slate-200/80 text-slate-700 shrink-0 mt-0.5">
                      <Waypoints className="w-3.5 h-3.5" />
                    </span>

                    <div className="flex-1 min-w-0 space-y-2">
                      {msg.reasoning && (
                        <div className="border border-slate-200/80 rounded-xl bg-slate-50/70 overflow-hidden">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedReasoningIds((prev) => ({
                                ...prev,
                                [msg.id]: !prev[msg.id],
                              }))
                            }
                            className="w-full flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-950 cursor-pointer"
                          >
                            <ChevronRight
                              className={`w-3.5 h-3.5 transition-transform ${
                                reasoningOpen ? 'rotate-90' : ''
                              }`}
                            />
                            <span>Reasoning</span>
                          </button>
                          {reasoningOpen && (
                            <div className="px-3 pb-2.5 text-xs text-slate-600 whitespace-pre-wrap border-t border-slate-200/60 pt-2">
                              {msg.reasoning}
                            </div>
                          )}
                        </div>
                      )}

                      {msg.content ? (
                        <PlaygroundMarkdown content={msg.content} />
                      ) : running && isLastAssistant ? (
                        <div className="flex items-center gap-1.5 py-2 text-xs text-slate-400">
                          <span className="inline-block w-1.5 h-4 bg-slate-400 animate-pulse rounded-xs" />
                          <span>Generating...</span>
                        </div>
                      ) : null}

                      {(!running || !isLastAssistant) && msg.content && (
                        <div className="flex flex-wrap items-center gap-3 pt-0.5 text-xs text-slate-400">
                          <button
                            type="button"
                            onClick={() => handleCopyMessage(msg.id, msg.content)}
                            className="inline-flex items-center gap-1 hover:text-slate-800 transition-colors cursor-pointer"
                          >
                            {copiedMessageId === msg.id ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                                <span className="text-emerald-700">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>

                          {isLastAssistant && (
                            <button
                              type="button"
                              onClick={handleRegenerateLast}
                              className="inline-flex items-center gap-1 hover:text-slate-800 transition-colors cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Regenerate</span>
                            </button>
                          )}

                          {msg.resolvedModel && (
                            <span className="font-mono text-[11px] text-slate-400">
                              {msg.resolvedModel}
                              {msg.latencyMs ? ` · ${msg.latencyMs} ms` : ''}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        {/* Floating Bottom Composer */}
        <div className="px-3 sm:px-6 pb-4 pt-2 bg-gradient-to-t from-white via-white to-transparent shrink-0">
          <div className="max-w-3xl mx-auto space-y-2">
            {errorMsg && (
              <div className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                <span className="truncate">{errorMsg}</span>
                <button
                  type="button"
                  aria-label="Dismiss error"
                  onClick={() => setErrorMsg(null)}
                  className="text-red-500 hover:text-red-800 shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendPrompt(userInput);
              }}
              className="rounded-2xl bg-slate-50 border border-slate-200/90 focus-within:border-blue-400 focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-500/15 transition-all p-2.5 shadow-xs"
            >
              <label htmlFor="playground-composer" className="sr-only">
                Message prompt
              </label>
              <textarea
                id="playground-composer"
                ref={composerRef}
                rows={1}
                value={userInput}
                onChange={(e) => setUserInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (!running && userInput.trim()) {
                      void sendPrompt(userInput);
                    }
                  }
                }}
                placeholder={`Message ${model}...`}
                className="w-full px-1.5 py-1 text-sm bg-transparent text-slate-950 placeholder:text-slate-400 focus:outline-none resize-none max-h-44"
              />

              <div className="flex items-center justify-between gap-2 pt-1.5 px-1">
                <span className="text-[11px] text-slate-400 truncate">
                  {activeProtocolMeta.label} · Shift+Enter for new line
                </span>

                {running ? (
                  <button
                    type="button"
                    onClick={handleStopStream}
                    aria-label="Stop response"
                    className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-slate-900 text-white hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!userInput.trim()}
                    aria-label="Send message"
                    className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed transition-colors shrink-0 cursor-pointer"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
