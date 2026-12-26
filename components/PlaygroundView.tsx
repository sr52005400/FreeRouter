'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUp, Check, Copy, Square, X } from 'lucide-react';
import { useAuth } from './AuthContext';
import PlaygroundHeader from './playground/PlaygroundHeader';
import PlaygroundMessages from './playground/PlaygroundMessages';
import PlaygroundSidebar from './playground/PlaygroundSidebar';
import SyntaxHighlightedCode from './SyntaxHighlightedCode';
import { getFirestoreDb, handleFirestoreError, OperationType } from '@/lib/firebase-client';
import type { LiveApiModelEntry } from '@/lib/models-list';
import {
  buildRequestPayload,
  buildSampleCurl,
  createMessageId,
  createThread,
  extractNonStreamResponse,
  filterPlaygroundModels,
  PROTOCOL_CONFIG,
  THREADS_STORAGE_KEY,
  type ChatMessage,
  type ChatThread,
  type PlaygroundProtocol,
  type SavedPreset,
} from '@/lib/playground-helpers';
import { createSseStreamParser } from '@/lib/sse-parser';
import type { ActiveView, PublicProviderView, ResolveModelResponse } from '@/lib/types';

interface PlaygroundViewProps {
  baseApiUrl: string;
  providers: PublicProviderView[];
  initialModel?: string;
  onNavigate: (view: ActiveView) => void;
  onRefreshPool: () => Promise<void>;
}

export default function PlaygroundView({
  baseApiUrl,
  providers,
  initialModel,
  onNavigate,
  onRefreshPool,
}: PlaygroundViewProps) {
  const router = useRouter();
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
  const threadsHydratedRef = useRef(false);

  // Sync threads with localStorage after mount
  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => {
      try {
        const saved = window.localStorage.getItem(THREADS_STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved) as unknown;
          const validThreads = Array.isArray(parsed)
            ? (parsed as ChatThread[]).filter(
                (t) => t && typeof t === 'object' && typeof t.id === 'string' && Array.isArray(t.messages)
              )
            : [];
          if (validThreads.length > 0) {
            if (initialModel && initialModel.trim()) {
              const fresh = createThread(initialModel.trim());
              setThreads([fresh, ...validThreads.filter((t) => t.messages.length > 0).slice(0, 24)]);
              setActiveThreadId(fresh.id);
            } else {
              setThreads(validThreads.slice(0, 25));
              setActiveThreadId(validThreads[0].id);
              setModel(validThreads[0].model || 'gpt-4o-mini');
            }
          }
        }
      } catch {
        // ignore invalid storage state
      } finally {
        threadsHydratedRef.current = true;
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [initialModel]);

  useEffect(() => {
    if (!threadsHydratedRef.current) return;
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
      if (modelPickerRef.current && !modelPickerRef.current.contains(event.target as Node)) {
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

  // Load Firestore saved presets for authenticated user (lazy-loaded SDK)
  useEffect(() => {
    if (!user || !user.emailVerified) return;

    let active = true;
    let unsub: (() => void) | undefined;
    const presetsPath = `users/${user.uid}/presets`;

    void Promise.all([getFirestoreDb(), import('firebase/firestore')])
      .then(([db, fs]) => {
        if (!active) return;
        const q = fs.query(fs.collection(db, presetsPath), fs.where('userId', '==', user.uid));
        unsub = fs.onSnapshot(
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

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, lastMessageContent]);

  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 176)}px`;
  }, [userInput]);

  const activeProtocolMeta = PROTOCOL_CONFIG[protocol];
  const topResolved = resolvedPreview?.routable ? resolvedPreview.matched_providers[0] : null;
  const activeMetaModel = resolvedPreview?.meta_model?.is_meta_model
    ? resolvedPreview.meta_model
    : null;
  const visiblePresets = user && user.emailVerified ? presets : [];

  const filteredModelEntries = useMemo(
    () => filterPlaygroundModels(liveModels, modelFilter),
    [liveModels, modelFilter]
  );

  const updateActiveThread = (updater: (thread: ChatThread) => ChatThread) => {
    setThreads((prev) => prev.map((t) => (t.id === activeThread.id ? updater(t) : t)));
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
      updatedAt: Date.now(),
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
        body: JSON.stringify(
          buildRequestPayload({
            model,
            systemPrompt,
            temperature,
            maxTokens,
            streamEnabled,
            messages: nextHistory,
            protocol,
          })
        ),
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
          updatedAt: Date.now(),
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
            updatedAt: Date.now(),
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
          updatedAt: Date.now(),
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
      const [db, fs] = await Promise.all([getFirestoreDb(), import('firebase/firestore')]);
      await fs.setDoc(fs.doc(db, 'users', user.uid, 'presets', id), {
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
        createdAt: fs.serverTimestamp(),
        updatedAt: fs.serverTimestamp(),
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
      const [db, fs] = await Promise.all([getFirestoreDb(), import('firebase/firestore')]);
      await fs.deleteDoc(fs.doc(db, 'users', user.uid, 'presets', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, docPath);
    }
  };

  const sampleCurl = buildSampleCurl({
    baseApiUrl,
    protocol,
    model,
    systemPrompt,
    temperature,
    maxTokens,
    streamEnabled,
    messages,
    userInput,
  });

  const handleCopyCurl = async () => {
    try {
      await navigator.clipboard.writeText(sampleCurl);
      setCopiedCurl(true);
      setTimeout(() => setCopiedCurl(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const sidebarProps = {
    threads,
    activeThreadId: activeThread.id,
    isAuthenticated: Boolean(user),
    presets: visiblePresets,
    presetTitle,
    savingPreset,
    paramsOpen,
    protocol,
    systemPrompt,
    temperature,
    maxTokens,
    streamEnabled,
    onNewChat: handleNewChat,
    onSelectThread: handleSelectThread,
    onDeleteThread: handleDeleteThread,
    onPresetTitleChange: setPresetTitle,
    onSavePreset: () => void handleSavePreset(),
    onApplyPreset: (preset: SavedPreset) => {
      handleSelectModel(preset.model);
      setSystemPrompt(preset.systemPrompt);
      setTemperature(preset.temperature);
      setMaxTokens(preset.maxTokens || '');
      setMobileSidebarOpen(false);
    },
    onDeletePreset: (id: string) => void handleDeletePreset(id),
    onToggleParams: () => setParamsOpen((prev) => !prev),
    onProtocolChange: setProtocol,
    onSystemPromptChange: setSystemPrompt,
    onTemperatureChange: setTemperature,
    onMaxTokensChange: setMaxTokens,
    onStreamEnabledChange: setStreamEnabled,
  };

  return (
    <div className="h-[calc(100vh-8.25rem)] min-h-[580px] bg-white border border-slate-200/90 rounded-2xl shadow-2xs overflow-hidden flex relative">
      {sidebarOpen && (
        <aside className="hidden lg:block w-64 shrink-0 bg-slate-50/90 border-r border-slate-200/80">
          <PlaygroundSidebar {...sidebarProps} />
        </aside>
      )}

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
              <div className="h-[calc(100%-2.5rem)]">
                <PlaygroundSidebar {...sidebarProps} />
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      <div className="flex-1 flex flex-col min-w-0 bg-white relative">
        <PlaygroundHeader
          model={model}
          modelPickerOpen={modelPickerOpen}
          modelFilter={modelFilter}
          liveModels={liveModels}
          filteredModelEntries={filteredModelEntries}
          activeMetaModel={activeMetaModel}
          topResolved={topResolved}
          codeDrawerOpen={codeDrawerOpen}
          modelPickerRef={modelPickerRef}
          onToggleDesktopSidebar={() => setSidebarOpen((prev) => !prev)}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
          onToggleModelPicker={() => setModelPickerOpen((prev) => !prev)}
          onModelFilterChange={setModelFilter}
          onSelectModel={handleSelectModel}
          onToggleCodeDrawer={() => setCodeDrawerOpen((prev) => !prev)}
          onOpenAgent={() => {
            const targetModel = model.trim() || 'gpt-4o-mini';
            router.push(`/freeagent?model=${encodeURIComponent(targetModel)}`);
          }}
        />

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
                  <SyntaxHighlightedCode code={sampleCurl} language="bash" />
                </pre>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <PlaygroundMessages
          model={model}
          messages={messages}
          running={running}
          copiedMessageId={copiedMessageId}
          expandedReasoningIds={expandedReasoningIds}
          activeMetaModel={activeMetaModel}
          topResolved={topResolved}
          messagesEndRef={messagesEndRef}
          onNavigate={onNavigate}
          onSendStarter={(prompt) => void sendPrompt(prompt)}
          onToggleReasoning={(messageId) =>
            setExpandedReasoningIds((prev) => ({
              ...prev,
              [messageId]: !prev[messageId],
            }))
          }
          onCopyMessage={(messageId, content) => void handleCopyMessage(messageId, content)}
          onRegenerateLast={handleRegenerateLast}
        />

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
