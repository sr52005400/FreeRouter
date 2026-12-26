'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowUp,
  Atom,
  Box,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileCode2,
  FolderOpen,
  Globe,
  Loader2,
  MessageSquare,
  PanelRight,
  RotateCcw,
  Search,
  Terminal,
  Trash2,
  Wrench,
} from 'lucide-react';
import PlaygroundMarkdown from '../PlaygroundMarkdown';
import PublishModal from './PublishModal';
import WorkspaceInspector from './WorkspaceInspector';
import type {
  AgentSessionInfo,
  AgentToolActivity,
  PublishedAppRecord,
  WorkspaceFileEntry,
} from '@/lib/types';
import type { LiveApiModelEntry } from '@/lib/models-list';

interface AgentChatEntry {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  steps?: AgentToolActivity[];
  error?: string;
}

let agentMsgCounter = 0;

function makeAgentMsgId(prefix: string): string {
  agentMsgCounter += 1;
  return `${prefix}-${agentMsgCounter}`;
}

const STARTER_TASKS = [
  {
    title: 'Build a playable browser game',
    prompt: 'Create a polished, responsive Snake game in index.html with score tracking, smooth controls, and restart button.',
  },
  {
    title: 'Create a landing page',
    prompt: 'Build a clean SaaS landing page in index.html with hero, feature grid, pricing section, and subtle animations.',
  },
  {
    title: 'Research & summarize',
    prompt: 'Search the web using DuckDuckGo for the latest Web Canvas API performance tips and save a concise guide to tips.md.',
  },
  {
    title: 'Inspect workspace',
    prompt: 'List the files in this workspace and check the Node.js version available in the container.',
  },
];

function getToolIcon(tool: AgentToolActivity['tool']) {
  switch (tool) {
    case 'fs_list':
      return <FolderOpen className="w-3 h-3" />;
    case 'fs_read':
    case 'fs_write':
      return <FileCode2 className="w-3 h-3" />;
    case 'fs_delete':
      return <Trash2 className="w-3 h-3" />;
    case 'terminal_exec':
      return <Terminal className="w-3 h-3" />;
    case 'web_search':
      return <Search className="w-3 h-3" />;
    default:
      return <Wrench className="w-3 h-3" />;
  }
}

export default function FreeAgentWorkspace() {
  const searchParams = useSearchParams();
  const initialModelParam = searchParams.get('model')?.trim() || 'gpt-4o-mini';

  const [model, setModel] = useState(initialModelParam);
  const [liveModels, setLiveModels] = useState<LiveApiModelEntry[]>([]);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [modelFilter, setModelFilter] = useState('');

  const [session, setSession] = useState<AgentSessionInfo | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [files, setFiles] = useState<WorkspaceFileEntry[]>([]);
  const [workspaceRefreshKey, setWorkspaceRefreshKey] = useState(0);

  const [messages, setMessages] = useState<AgentChatEntry[]>([]);
  const [input, setInput] = useState('');
  const [running, setRunning] = useState(false);
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});

  const [publishOpen, setPublishOpen] = useState(false);
  const [publishedApps, setPublishedApps] = useState<PublishedAppRecord[]>([]);
  const [mobilePane, setMobilePane] = useState<'chat' | 'workspace'>('chat');

  const activeSessionIdRef = useRef<string | null>(null);
  const modelPickerRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const refreshFilesFor = useCallback(async (targetSessionId: string | null) => {
    if (!targetSessionId) return;
    try {
      const res = await fetch(
        `/api/freeagent/files?sessionId=${encodeURIComponent(targetSessionId)}`
      );
      if (!res.ok) return;
      const data = (await res.json()) as { files?: WorkspaceFileEntry[] };
      if (activeSessionIdRef.current === targetSessionId && Array.isArray(data.files)) {
        setFiles(data.files);
      }
    } catch {
      // ignore transient refresh failure
    }
  }, []);

  const handleRefreshFiles = useCallback(async () => {
    await refreshFilesFor(activeSessionIdRef.current);
  }, [refreshFilesFor]);

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      setSessionLoading(true);
      setSessionError(null);

      try {
        const [modelsRes, appsRes, sessionRes] = await Promise.all([
          fetch('/api/v1/models').catch(() => null),
          fetch('/api/freeagent/publish').catch(() => null),
          fetch('/api/freeagent/session', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
          }),
        ]);

        if (cancelled) return;

        if (modelsRes?.ok) {
          const mJson = (await modelsRes.json()) as { data?: LiveApiModelEntry[] };
          if (!cancelled && Array.isArray(mJson.data)) {
            setLiveModels(mJson.data);
          }
        }

        if (appsRes?.ok) {
          const aJson = (await appsRes.json()) as { apps?: PublishedAppRecord[] };
          if (!cancelled && Array.isArray(aJson.apps)) {
            setPublishedApps(aJson.apps);
          }
        }

        const sJson = (await sessionRes.json().catch(() => null)) as {
          ok?: boolean;
          session?: AgentSessionInfo;
          error?: string;
        } | null;

        if (cancelled) return;

        if (!sessionRes.ok || !sJson?.session) {
          setSessionError(sJson?.error || 'Could not initialize container session.');
          return;
        }

        activeSessionIdRef.current = sJson.session.sessionId;
        setSession(sJson.session);

        const filesRes = await fetch(
          `/api/freeagent/files?sessionId=${encodeURIComponent(sJson.session.sessionId)}`
        ).catch(() => null);

        if (!cancelled && filesRes?.ok) {
          const fJson = (await filesRes.json()) as { files?: WorkspaceFileEntry[] };
          if (!cancelled && Array.isArray(fJson.files)) {
            setFiles(fJson.files);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setSessionError(err instanceof Error ? err.message : 'Unable to start FreeAgent session.');
        }
      } finally {
        if (!cancelled) {
          setSessionLoading(false);
        }
      }
    }

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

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

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, running]);

  const handleNewSession = async () => {
    if (running) return;
    const prevId = activeSessionIdRef.current;
    setSessionLoading(true);
    setSessionError(null);
    setMessages([]);
    setFiles([]);

    try {
      if (prevId) {
        activeSessionIdRef.current = null;
        setSession(null);
        await fetch(`/api/freeagent/session?sessionId=${encodeURIComponent(prevId)}`, {
          method: 'DELETE',
        }).catch(() => {});
      }

      const res = await fetch('/api/freeagent/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = (await res.json().catch(() => null)) as {
        session?: AgentSessionInfo;
        error?: string;
      } | null;

      if (!res.ok || !data?.session) {
        setSessionError(data?.error || 'Could not create a new session container.');
        return;
      }

      activeSessionIdRef.current = data.session.sessionId;
      setSession(data.session);
      await refreshFilesFor(data.session.sessionId);
      setWorkspaceRefreshKey((k) => k + 1);
    } catch (err) {
      setSessionError(err instanceof Error ? err.message : 'Unable to reset session.');
    } finally {
      setSessionLoading(false);
    }
  };

  const filteredModels = useMemo(() => {
    const q = modelFilter.trim().toLowerCase();
    if (!q) return liveModels;
    return liveModels.filter(
      (entry) =>
        entry.id.toLowerCase().includes(q) ||
        entry.freerouter.vendor.toLowerCase().includes(q) ||
        entry.freerouter.display_name.toLowerCase().includes(q)
    );
  }, [liveModels, modelFilter]);

  const sendMessage = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || running) return;

    const userMsg: AgentChatEntry = {
      id: makeAgentMsgId('u'),
      role: 'user',
      content: text,
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setRunning(true);

    const requestSessionId = activeSessionIdRef.current;

    try {
      const res = await fetch('/api/freeagent/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: requestSessionId,
          model: model.trim() || 'gpt-4o-mini',
          messages: nextHistory
            .filter((m) => m.content.trim())
            .map((m) => ({ role: m.role, content: m.content })),
        }),
      });

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        reply?: string;
        steps?: AgentToolActivity[];
        sessionId?: string;
        session?: AgentSessionInfo;
        error?: string;
      } | null;

      // Ignore stale responses if the user started a fresh session mid-flight.
      if (requestSessionId && activeSessionIdRef.current !== requestSessionId) {
        return;
      }

      if (data?.session) {
        activeSessionIdRef.current = data.session.sessionId;
        setSession(data.session);
      }

      const assistantId = makeAgentMsgId('a');
      if (!res.ok || !data?.ok) {
        setMessages((prev) => [
          ...prev,
          {
            id: assistantId,
            role: 'assistant',
            content: '',
            steps: data?.steps || [],
            error: data?.error || `Agent request returned HTTP ${res.status}.`,
          },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: assistantId,
            role: 'assistant',
            content: data.reply || 'Done.',
            steps: data.steps || [],
          },
        ]);
      }

      const sid = data?.session?.sessionId || data?.sessionId || activeSessionIdRef.current;
      await refreshFilesFor(sid);
      setWorkspaceRefreshKey((k) => k + 1);
    } catch (err) {
      if (requestSessionId && activeSessionIdRef.current !== requestSessionId) {
        return;
      }
      setMessages((prev) => [
        ...prev,
        {
          id: makeAgentMsgId('a'),
          role: 'assistant',
          content: '',
          error: err instanceof Error ? err.message : 'Unable to reach FreeAgent.',
        },
      ]);
    } finally {
      setRunning(false);
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="h-dvh min-h-0 flex flex-col bg-[#F8FAFC] overflow-hidden overscroll-none">
        <header className="h-14 shrink-0 bg-white/95 backdrop-blur-md border-b border-slate-200/80 px-2.5 sm:px-5 pt-[env(safe-area-inset-top)] flex items-center justify-between gap-2 sm:gap-3 z-30">
          <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 flex-1">
            <Link
              href="/#playground"
              aria-label="FreeAgent home — back to Playground"
              className="inline-flex items-center gap-2 text-slate-950 font-bold tracking-tight text-sm sm:text-base whitespace-nowrap shrink-0 group min-h-[36px]"
            >
              <span className="inline-flex items-center justify-center w-8 h-8 sm:w-7 sm:h-7 rounded-lg bg-slate-950 text-white shadow-xs group-hover:bg-blue-600 transition-colors">
                <Atom className="w-4 h-4 animate-atom-slow" />
              </span>
              <span className="hidden sm:inline">FreeAgent</span>
            </Link>

            <span className="hidden sm:inline-block h-4 w-px bg-slate-200" aria-hidden="true" />

            <Link
              href="/#playground"
              aria-label="Back to Chat Mode"
              className="inline-flex items-center justify-center gap-1 min-w-[36px] min-h-[36px] px-2 text-xs font-medium text-slate-600 hover:text-slate-950 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              <span className="hidden md:inline">Chat Mode</span>
            </Link>

            <div ref={modelPickerRef} className="relative min-w-0 flex-1 sm:flex-none">
              <button
                type="button"
                onClick={() => setModelPickerOpen((prev) => !prev)}
                aria-expanded={modelPickerOpen}
                aria-label={`Select model (current: ${model})`}
                className="inline-flex items-center justify-between gap-1.5 px-2.5 min-h-[36px] rounded-xl bg-slate-50 border border-slate-200/90 hover:bg-slate-100 text-xs font-mono font-medium text-slate-900 w-full max-w-[190px] sm:w-auto sm:max-w-[260px] transition-colors cursor-pointer"
              >
                <span className="truncate">{model}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-500 shrink-0 transition-transform ${
                    modelPickerOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              <AnimatePresence>
                {modelPickerOpen && (
                  <>
                    <motion.div
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.14 }}
                      onClick={() => setModelPickerOpen(false)}
                      className="sm:hidden fixed inset-0 top-14 bg-slate-950/25 backdrop-blur-2xs z-30"
                      aria-hidden="true"
                    />
                    <motion.div
                      initial={{ opacity: 0, y: 4, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 4, scale: 0.98 }}
                      transition={{ duration: 0.14 }}
                      className="fixed left-3 right-3 top-[3.85rem] sm:absolute sm:left-0 sm:right-auto sm:top-full sm:mt-1.5 sm:w-80 bg-white border border-slate-200 rounded-2xl shadow-xl p-2.5 z-40 space-y-2"
                    >
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (modelFilter.trim()) {
                            setModel(modelFilter.trim());
                            setModelFilter('');
                            setModelPickerOpen(false);
                          }
                        }}
                        className="relative"
                      >
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={modelFilter}
                          onChange={(e) => setModelFilter(e.target.value)}
                          placeholder="Filter pool or enter custom ID..."
                          autoFocus
                          className="w-full pl-8 pr-3 py-2 text-base sm:text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-blue-500"
                        />
                      </form>
                      {modelFilter.trim() &&
                        !liveModels.some(
                          (m) => m.id.toLowerCase() === modelFilter.trim().toLowerCase()
                        ) && (
                          <button
                            type="button"
                            onClick={() => {
                              setModel(modelFilter.trim());
                              setModelFilter('');
                              setModelPickerOpen(false);
                            }}
                            className="w-full flex items-center justify-between px-3 py-2.5 sm:py-1.5 text-xs text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-xl cursor-pointer"
                          >
                            <span className="font-mono truncate">Use &quot;{modelFilter.trim()}&quot;</span>
                            <span className="font-medium shrink-0">Select →</span>
                          </button>
                        )}
                      <div className="max-h-[45dvh] sm:max-h-56 overflow-y-auto divide-y divide-slate-100">
                        {filteredModels.length > 0 ? (
                          filteredModels.map((entry) => (
                            <button
                              key={entry.id}
                              type="button"
                              onClick={() => {
                                setModel(entry.id);
                                setModelFilter('');
                                setModelPickerOpen(false);
                              }}
                              className={`w-full text-left px-3 py-2.5 sm:py-2 rounded-lg flex items-center justify-between gap-2 text-xs cursor-pointer ${
                                entry.id === model ? 'bg-slate-100' : 'hover:bg-slate-50'
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="font-mono font-medium text-slate-950 truncate">{entry.id}</p>
                                <p className="text-[11px] text-slate-500 truncate">
                                  {entry.freerouter.vendor}
                                </p>
                              </div>
                              {entry.id === model && <Check className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                            </button>
                          ))
                        ) : (
                          <p className="py-4 text-center text-xs text-slate-400">
                            No live pool models yet. Enter any ID above or add keys in Key Vault.
                          </p>
                        )}
                      </div>
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleNewSession()}
              disabled={sessionLoading || running}
              title="Reset container session"
              aria-label="New Session"
              className="inline-flex items-center justify-center gap-1.5 min-w-[36px] min-h-[36px] px-2 sm:px-2.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 hover:text-slate-950 rounded-lg disabled:opacity-50 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden md:inline">New Session</span>
            </button>
            <button
              type="button"
              onClick={() => setPublishOpen(true)}
              disabled={!session}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 sm:px-3.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg shadow-xs transition-colors cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Publish</span>
            </button>
          </div>
        </header>

        <div className="h-9 shrink-0 px-3 sm:px-5 bg-slate-50/90 border-b border-slate-200/80 flex items-center justify-between gap-2 text-[11px] text-slate-600">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <Box className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            {sessionLoading ? (
              <span className="inline-flex items-center gap-1.5 truncate">
                <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                <span>Starting session...</span>
              </span>
            ) : session ? (
              <span className="truncate">
                <strong className="font-semibold text-slate-900">
                  {session.backend === 'docker' ? 'Docker' : 'Isolated Sandbox'}
                </strong>
                <span className="hidden sm:inline font-mono">
                  {' '}
                  · {session.containerName}
                  {session.backend === 'sandbox' ? ' (Docker unavailable on host)' : ''}
                </span>
              </span>
            ) : (
              <span className="text-red-700 truncate">{sessionError || 'Session unavailable'}</span>
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0 font-mono text-slate-500">
            <span>{files.length} file{files.length === 1 ? '' : 's'}</span>
            {publishedApps.length > 0 && (
              <a
                href={publishedApps[0].url}
                target="_blank"
                rel="noopener noreferrer"
                className="hidden sm:inline-flex items-center gap-1 text-blue-700 hover:text-blue-900"
              >
                {publishedApps[0].domain}
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        </div>

        <div
          role="tablist"
          aria-label="FreeAgent Pane"
          className="lg:hidden px-3 py-2 bg-white border-b border-slate-200/80 grid grid-cols-2 gap-1.5 shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === 'chat'}
            onClick={() => setMobilePane('chat')}
            className={`relative inline-flex items-center justify-center gap-1.5 min-h-[38px] text-xs font-medium rounded-xl transition-colors cursor-pointer ${
              mobilePane === 'chat' ? 'text-white' : 'text-slate-600 bg-slate-100/90'
            }`}
          >
            {mobilePane === 'chat' && (
              <motion.span
                layoutId="freeagent-mobile-pane"
                transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                aria-hidden="true"
                className="absolute inset-0 bg-slate-950 rounded-xl shadow-xs"
              />
            )}
            <MessageSquare className="w-3.5 h-3.5 relative z-10" />
            <span className="relative z-10">Agent Chat</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === 'workspace'}
            onClick={() => setMobilePane('workspace')}
            className={`relative inline-flex items-center justify-center gap-1.5 min-h-[38px] text-xs font-medium rounded-xl transition-colors cursor-pointer ${
              mobilePane === 'workspace' ? 'text-white' : 'text-slate-600 bg-slate-100/90'
            }`}
          >
            {mobilePane === 'workspace' && (
              <motion.span
                layoutId="freeagent-mobile-pane"
                transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                aria-hidden="true"
                className="absolute inset-0 bg-slate-950 rounded-xl shadow-xs"
              />
            )}
            <PanelRight className="w-3.5 h-3.5 relative z-10" />
            <span className="relative z-10">Workspace ({files.length})</span>
          </button>
        </div>

        <div className="flex-1 min-h-0 flex">
          <section
            className={`${
              mobilePane === 'chat' ? 'flex' : 'hidden'
            } lg:flex flex-col w-full lg:w-[48%] xl:w-[46%] min-w-0 bg-white lg:border-r border-slate-200/80`}
          >
            <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-5 space-y-5">
              {messages.length === 0 ? (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
                  className="max-w-lg mx-auto py-6 sm:py-10 space-y-5 text-center"
                >
                  <div className="inline-flex items-center justify-center w-11 h-11 rounded-2xl bg-slate-950 text-white shadow-xs mx-auto">
                    <Atom className="w-5 h-5 animate-atom-slow" />
                  </div>
                  <div className="space-y-2">
                    <h1 className="text-2xl font-bold tracking-tight text-slate-950">
                      Build, search &amp; publish
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-500 leading-relaxed">
                      Chat with any FreeRouter model backed by the Vercel AI SDK agent harness,
                      container filesystem &amp; terminal tools, and DuckDuckGo web search.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-left">
                    {STARTER_TASKS.map((task, idx) => (
                      <motion.button
                        key={task.title}
                        type="button"
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.2, delay: 0.04 + idx * 0.04 }}
                        whileHover={{ y: -2 }}
                        onClick={() => void sendMessage(task.prompt)}
                        disabled={sessionLoading}
                        className="p-3 rounded-xl border border-slate-200/90 bg-slate-50/50 hover:bg-white hover:border-slate-300 text-left space-y-1 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <p className="text-xs font-semibold text-slate-900">{task.title}</p>
                        <p className="text-[11px] text-slate-500 line-clamp-2">{task.prompt}</p>
                      </motion.button>
                    ))}
                  </div>
                </motion.div>
              ) : (
                messages.map((msg) => {
                  if (msg.role === 'user') {
                    return (
                      <motion.div
                        key={msg.id}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="flex justify-end"
                      >
                        <div className="bg-slate-100 text-slate-950 rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap max-w-[88%]">
                          {msg.content}
                        </div>
                      </motion.div>
                    );
                  }

                  const open = Boolean(expandedSteps[msg.id]);
                  return (
                    <motion.div
                      key={msg.id}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="flex items-start gap-3"
                    >
                      <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-slate-950 text-white shrink-0 mt-0.5">
                        <Atom className="w-3.5 h-3.5" />
                      </span>
                      <div className="flex-1 min-w-0 space-y-2.5">
                        {msg.steps && msg.steps.length > 0 && (
                          <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 overflow-hidden">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedSteps((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                              }
                              className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-xs text-slate-600 hover:text-slate-950 cursor-pointer"
                            >
                              <span className="inline-flex items-center gap-1.5 font-medium">
                                {open ? (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronRight className="w-3.5 h-3.5" />
                                )}
                                {msg.steps.length} tool step{msg.steps.length === 1 ? '' : 's'}
                              </span>
                              <span className="font-mono text-[10px] text-slate-400">
                                {Array.from(new Set(msg.steps.map((s) => s.tool))).join(', ')}
                              </span>
                            </button>
                            {open && (
                              <div className="border-t border-slate-200/70 divide-y divide-slate-200/60">
                                {msg.steps.map((step) => (
                                  <div key={step.id} className="px-3 py-2 text-[11px] space-y-1">
                                    <div className="flex items-center justify-between gap-2">
                                      <span
                                        className={`inline-flex items-center gap-1.5 font-mono font-medium ${
                                          step.status === 'ok' ? 'text-slate-800' : 'text-red-700'
                                        }`}
                                      >
                                        {getToolIcon(step.tool)}
                                        {step.tool}
                                      </span>
                                      <span className="text-slate-500 truncate">{step.summary}</span>
                                    </div>
                                    <p className="font-mono text-[10px] text-slate-500 break-all">
                                      {step.inputPreview}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        {msg.error && (
                          <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
                            {msg.error}
                          </div>
                        )}

                        {msg.content && <PlaygroundMarkdown content={msg.content} />}
                      </div>
                    </motion.div>
                  );
                })
              )}

              {running && (
                <div className="flex items-center gap-3 text-xs text-slate-500">
                  <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-slate-950 text-white shrink-0">
                    <Atom className="w-3.5 h-3.5 animate-spin" />
                  </span>
                  <span>Running agent loop (files, terminal, DuckDuckGo search)...</span>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            <div className="p-3 sm:p-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-slate-100 bg-white shrink-0">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendMessage(input);
                }}
                className="rounded-2xl bg-slate-50 border border-slate-200/90 focus-within:bg-white focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-500/15 p-2.5 transition-all"
              >
                <label htmlFor="freeagent-composer" className="sr-only">
                  Ask FreeAgent
                </label>
                <textarea
                  id="freeagent-composer"
                  rows={2}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void sendMessage(input);
                    }
                  }}
                  placeholder={`Ask ${model} to build a website, game, run commands, or search the web...`}
                  className="w-full px-1.5 py-1 text-base sm:text-sm bg-transparent text-slate-950 placeholder:text-slate-400 focus:outline-none resize-none"
                />
                <div className="flex items-center justify-between gap-2 pt-1.5 px-1">
                  <span className="text-[11px] text-slate-400 truncate">
                    Vercel AI SDK · FS + Terminal + DuckDuckGo
                  </span>
                  <button
                    type="submit"
                    disabled={running || !input.trim() || sessionLoading}
                    aria-label="Send to FreeAgent"
                    className="inline-flex items-center justify-center w-9 h-9 sm:w-8 sm:h-8 rounded-xl bg-slate-950 text-white hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0"
                  >
                    {running ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <ArrowUp className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </form>
            </div>
          </section>

          <section
            className={`${
              mobilePane === 'workspace' ? 'flex' : 'hidden'
            } lg:flex flex-col flex-1 min-w-0`}
          >
            <WorkspaceInspector
              sessionId={session?.sessionId ?? null}
              files={files}
              refreshKey={workspaceRefreshKey}
              onRefreshFiles={handleRefreshFiles}
            />
          </section>
        </div>

        <PublishModal
          open={publishOpen}
          sessionId={session?.sessionId ?? null}
          publishedApps={publishedApps}
          onClose={() => setPublishOpen(false)}
          onPublished={(app) => {
            setPublishedApps((prev) => [
              app,
              ...prev.filter((existing) => existing.domain !== app.domain),
            ]);
          }}
        />
      </div>
    </MotionConfig>
  );
}
