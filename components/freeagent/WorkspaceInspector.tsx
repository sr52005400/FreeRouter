'use client';

import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Check,
  ChevronDown,
  Code2,
  Eye,
  FileCode2,
  Folder,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Terminal,
  Trash2,
} from 'lucide-react';
import SyntaxHighlightedCode from '../SyntaxHighlightedCode';
import { detectLanguageFromPath } from '@/lib/syntax-highlight';
import type { WorkspaceFileEntry } from '@/lib/types';

type InspectorTab = 'files' | 'terminal' | 'preview';

interface TerminalLogItem {
  id: string;
  command: string;
  stdout: string;
  stderr: string;
  exitCode: number;
  durationMs: number;
}

interface WorkspaceInspectorProps {
  sessionId: string | null;
  files: WorkspaceFileEntry[];
  refreshKey: number;
  onRefreshFiles: () => Promise<void>;
}

let terminalLogCounter = 0;

function makeTerminalLogId(): string {
  terminalLogCounter += 1;
  return `term-${terminalLogCounter}`;
}

export default function WorkspaceInspector({
  sessionId,
  files,
  refreshKey,
  onRefreshFiles,
}: WorkspaceInspectorProps) {
  const [activeTab, setActiveTab] = useState<InspectorTab>('files');
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [fileContent, setFileContent] = useState('');
  const [fileLoading, setFileLoading] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [newFilePath, setNewFilePath] = useState('');
  const [creatingFile, setCreatingFile] = useState(false);
  const [mobileFilesOpen, setMobileFilesOpen] = useState(false);

  const [cmdInput, setCmdInput] = useState('');
  const [cmdRunning, setCmdRunning] = useState(false);
  const [terminalLogs, setTerminalLogs] = useState<TerminalLogItem[]>([]);
  const [previewNonce, setPreviewNonce] = useState(0);

  const selectedPathRef = useRef<string | null>(null);
  const editModeRef = useRef(false);
  const lastSessionIdRef = useRef<string | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    selectedPathRef.current = selectedPath;
  }, [selectedPath]);

  useEffect(() => {
    editModeRef.current = editMode;
  }, [editMode]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (lastSessionIdRef.current === sessionId) return;
    lastSessionIdRef.current = sessionId;
    selectedPathRef.current = null;
    editModeRef.current = false;
    setSelectedPath(null);
    setFileContent('');
    setFileError(null);
    setEditMode(false);
    setSaveSuccess(false);
    setNewFilePath('');
    setTerminalLogs([]);
    setPreviewNonce((n) => n + 1);
  }, [sessionId]);

  const loadFile = async (targetPath: string) => {
    if (!sessionId) return;
    selectedPathRef.current = targetPath;
    setSelectedPath(targetPath);
    setFileLoading(true);
    setFileError(null);
    setEditMode(false);
    setSaveSuccess(false);

    try {
      const res = await fetch(
        `/api/freeagent/files?sessionId=${encodeURIComponent(sessionId)}&path=${encodeURIComponent(targetPath)}`
      );
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        file?: { path: string; content: string };
        error?: string;
      } | null;

      if (selectedPathRef.current !== targetPath) return;
      if (!res.ok || !data?.file) {
        setFileError(data?.error || 'Could not load file.');
        return;
      }
      setFileContent(data.file.content);
    } catch (err) {
      if (selectedPathRef.current === targetPath) {
        setFileError(err instanceof Error ? err.message : 'Unable to read file.');
      }
    } finally {
      if (selectedPathRef.current === targetPath) {
        setFileLoading(false);
      }
    }
  };

  useEffect(() => {
    if (!sessionId || files.length === 0) return;
    const current = selectedPathRef.current;
    const currentExists = current && files.some((f) => f.path === current && f.type === 'file');
    if (currentExists && editModeRef.current) return;

    const targetPath = currentExists
      ? current
      : files.find((f) => f.path === 'index.html' && f.type === 'file')?.path ||
        files.find((f) => f.type === 'file')?.path;
    if (!targetPath) return;
    if (currentExists && current === targetPath && refreshKey === 0) return;

    let cancelled = false;
    async function loadDefault() {
      selectedPathRef.current = targetPath!;
      setSelectedPath(targetPath!);
      setFileLoading(true);
      setFileError(null);
      setSaveSuccess(false);
      try {
        const res = await fetch(
          `/api/freeagent/files?sessionId=${encodeURIComponent(sessionId!)}&path=${encodeURIComponent(targetPath!)}`
        );
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          file?: { path: string; content: string };
          error?: string;
        } | null;
        if (cancelled || selectedPathRef.current !== targetPath) return;
        if (!res.ok || !data?.file) {
          setFileError(data?.error || 'Could not load file.');
          return;
        }
        setFileContent(data.file.content);
      } catch (err) {
        if (!cancelled && selectedPathRef.current === targetPath) {
          setFileError(err instanceof Error ? err.message : 'Unable to read file.');
        }
      } finally {
        if (!cancelled && selectedPathRef.current === targetPath) {
          setFileLoading(false);
        }
      }
    }

    void loadDefault();
    return () => {
      cancelled = true;
    };
  }, [sessionId, files, refreshKey]);

  const handleSaveFile = async () => {
    if (!sessionId || !selectedPath) return;
    setSaving(true);
    setFileError(null);
    setSaveSuccess(false);

    try {
      const res = await fetch('/api/freeagent/files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'write',
          sessionId,
          path: selectedPath,
          content: fileContent,
        }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data?.ok) {
        setFileError(data?.error || 'Failed to save file.');
        return;
      }
      setSaveSuccess(true);
      setPreviewNonce((n) => n + 1);
      await onRefreshFiles();
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => setSaveSuccess(false), 1800);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateFile = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newFilePath.trim();
    if (!sessionId || !clean) return;
    setCreatingFile(true);
    setFileError(null);
    try {
      const res = await fetch('/api/freeagent/files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'write',
          sessionId,
          path: clean,
          content: '',
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        file?: { path: string };
        error?: string;
      } | null;
      if (!res.ok || !data?.ok) {
        setFileError(data?.error || 'Could not create file.');
        return;
      }
      const createdPath = data.file?.path || clean;
      setNewFilePath('');
      selectedPathRef.current = createdPath;
      editModeRef.current = true;
      setSelectedPath(createdPath);
      setFileContent('');
      setEditMode(true);
      await onRefreshFiles();
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Could not create file.');
    } finally {
      setCreatingFile(false);
    }
  };

  const handleDeleteFile = async (targetPath: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!sessionId) return;
    setFileError(null);
    try {
      const res = await fetch('/api/freeagent/files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'delete',
          sessionId,
          path: targetPath,
        }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok) {
        setFileError(data?.error || 'Could not delete file.');
        return;
      }
      if (selectedPath === targetPath) {
        selectedPathRef.current = null;
        editModeRef.current = false;
        setSelectedPath(null);
        setFileContent('');
        setEditMode(false);
      }
      setPreviewNonce((n) => n + 1);
      await onRefreshFiles();
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Could not delete file.');
    }
  };

  const handleRunCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    const command = cmdInput.trim();
    if (!sessionId || !command || cmdRunning) return;

    setCmdRunning(true);
    setCmdInput('');
    try {
      const res = await fetch('/api/freeagent/terminal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, command }),
      });
      const data = (await res.json().catch(() => null)) as {
        stdout?: string;
        stderr?: string;
        exitCode?: number;
        durationMs?: number;
        error?: string;
      } | null;

      setTerminalLogs((prev) => [
        ...prev.slice(-49),
        {
          id: makeTerminalLogId(),
          command,
          stdout: data?.stdout || '',
          stderr: data?.stderr || data?.error || '',
          exitCode: typeof data?.exitCode === 'number' ? data.exitCode : res.ok ? 0 : 1,
          durationMs: typeof data?.durationMs === 'number' ? data.durationMs : 0,
        },
      ]);
      await onRefreshFiles();
      setPreviewNonce((n) => n + 1);
    } catch (err) {
      setTerminalLogs((prev) => [
        ...prev.slice(-49),
        {
          id: makeTerminalLogId(),
          command,
          stdout: '',
          stderr: err instanceof Error ? err.message : 'Terminal request failed.',
          exitCode: 1,
          durationMs: 0,
        },
      ]);
    } finally {
      setCmdRunning(false);
    }
  };

  const tabs: Array<{ id: InspectorTab; label: string; icon: React.ReactNode }> = [
    { id: 'files', label: 'Files', icon: <Code2 className="w-3.5 h-3.5" /> },
    { id: 'terminal', label: 'Terminal', icon: <Terminal className="w-3.5 h-3.5" /> },
    { id: 'preview', label: 'Preview', icon: <Eye className="w-3.5 h-3.5" /> },
  ];

  const previewUrl = sessionId
    ? `/api/freeagent/preview/${encodeURIComponent(sessionId)}?v=${previewNonce}-${refreshKey}`
    : null;

  return (
    <div className="flex flex-col h-full bg-white min-w-0">
      <div className="h-12 px-3 border-b border-slate-200/80 flex items-center justify-between gap-2 shrink-0 bg-slate-50/70">
        <div role="tablist" aria-label="Workspace Inspector" className="inline-flex items-center gap-1">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`relative inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  active ? 'text-slate-950' : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="inspector-active-tab"
                    transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                    aria-hidden="true"
                    className="absolute inset-0 bg-white border border-slate-200/90 rounded-lg shadow-2xs"
                  />
                )}
                <span className="relative z-10">{tab.icon}</span>
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => {
            setPreviewNonce((n) => n + 1);
            void onRefreshFiles();
          }}
          title="Refresh workspace"
          aria-label="Refresh workspace"
          className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-slate-500 hover:text-slate-950 hover:bg-white transition-colors cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </div>

      {activeTab === 'files' && (
        <div className="flex-1 min-h-0 flex flex-col sm:flex-row">
          <div className="sm:hidden px-3 py-2 border-b border-slate-200/80 bg-slate-50/80 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setMobileFilesOpen((prev) => !prev)}
              aria-expanded={mobileFilesOpen}
              className="inline-flex items-center gap-2 min-w-0 flex-1 text-left text-xs font-medium text-slate-800 min-h-[32px] cursor-pointer"
            >
              <Folder className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span className="font-mono truncate">{selectedPath || 'Browse files'}</span>
              <span className="text-[11px] text-slate-400 shrink-0">({files.length})</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-slate-400 ml-auto shrink-0 transition-transform ${
                  mobileFilesOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
          </div>

          <div
            className={`${
              mobileFilesOpen ? 'flex' : 'hidden'
            } sm:flex w-full sm:w-48 shrink-0 border-b sm:border-b-0 sm:border-r border-slate-200/80 bg-slate-50/50 flex-col max-h-[42dvh] sm:max-h-none`}
          >
            <form onSubmit={(e) => void handleCreateFile(e)} className="p-2 border-b border-slate-200/70 flex gap-1.5">
              <input
                type="text"
                value={newFilePath}
                onChange={(e) => setNewFilePath(e.target.value)}
                placeholder="new-file.js"
                aria-label="New file path"
                className="flex-1 min-w-0 px-2 py-1.5 sm:py-1 text-base sm:text-[11px] font-mono bg-white border border-slate-200 rounded-md focus:outline-none focus:border-blue-500"
              />
              <button
                type="submit"
                disabled={creatingFile || !newFilePath.trim() || !sessionId}
                aria-label="Create file"
                className="inline-flex items-center justify-center w-8 h-8 sm:w-6 sm:h-6 rounded-md bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 cursor-pointer shrink-0 self-center"
              >
                <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              </button>
            </form>

            <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
              {files.length === 0 ? (
                <p className="text-[11px] text-slate-400 p-2">Workspace empty.</p>
              ) : (
                files.map((entry) => {
                  const isSelected = selectedPath === entry.path;
                  return (
                    <div
                      key={entry.path}
                      className={`group flex items-center justify-between gap-1 px-2 py-1.5 sm:py-1 rounded-md text-xs sm:text-[11px] ${
                        isSelected
                          ? 'bg-blue-50 text-blue-800 font-medium'
                          : 'text-slate-700 hover:bg-white'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (entry.type === 'file') {
                            void loadFile(entry.path);
                            setMobileFilesOpen(false);
                          }
                        }}
                        className="flex-1 min-w-0 flex items-center gap-1.5 text-left truncate min-h-[28px] sm:min-h-0 cursor-pointer"
                      >
                        {entry.type === 'directory' ? (
                          <Folder className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        ) : (
                          <FileCode2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        )}
                        <span className="font-mono truncate">{entry.path}</span>
                      </button>
                      {entry.type === 'file' && (
                        <button
                          type="button"
                          onClick={(e) => void handleDeleteFile(entry.path, e)}
                          aria-label={`Delete ${entry.path}`}
                          className="opacity-75 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 p-1.5 sm:p-0.5 text-slate-400 hover:text-red-600 transition-opacity cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="flex-1 min-w-0 min-h-0 flex flex-col">
            <div className="px-3 py-2 border-b border-slate-100 flex items-center justify-between gap-2 text-xs bg-white shrink-0">
              <span className="font-mono text-slate-700 truncate">
                {selectedPath || 'Select a file'}
              </span>
              {selectedPath && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setEditMode((prev) => !prev)}
                    className="px-2.5 py-1.5 sm:px-2 sm:py-1 text-xs sm:text-[11px] font-medium rounded-md border border-slate-200 text-slate-600 hover:text-slate-950 hover:bg-slate-50 cursor-pointer"
                  >
                    {editMode ? 'Highlight' : 'Edit'}
                  </button>
                  {editMode && (
                    <button
                      type="button"
                      onClick={() => void handleSaveFile()}
                      disabled={saving}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 sm:py-1 text-xs sm:text-[11px] font-semibold rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
                    >
                      {saveSuccess ? (
                        <>
                          <Check className="w-3 h-3" />
                          Saved
                        </>
                      ) : saving ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <>
                          <Save className="w-3 h-3" />
                          Save
                        </>
                      )}
                    </button>
                  )}
                </div>
              )}
            </div>

            {fileError && (
              <div className="px-3 py-2 text-xs text-red-700 bg-red-50 border-b border-red-200">
                {fileError}
              </div>
            )}

            <div className="flex-1 min-h-0 overflow-auto bg-slate-50/40 pb-[env(safe-area-inset-bottom)]">
              {fileLoading ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-400 gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Loading file...
                </div>
              ) : !selectedPath ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-400 p-6 text-center">
                  Pick a file from the container workspace or ask FreeAgent to generate one.
                </div>
              ) : editMode ? (
                <textarea
                  value={fileContent}
                  onChange={(e) => setFileContent(e.target.value)}
                  spellCheck={false}
                  className="w-full h-full min-h-[260px] p-3.5 text-sm sm:text-xs font-mono leading-relaxed text-slate-900 bg-white focus:outline-none resize-none"
                />
              ) : (
                <pre className="p-3 sm:p-3.5 text-[11px] sm:text-xs font-mono leading-relaxed text-slate-900 overflow-x-auto">
                  <SyntaxHighlightedCode
                    code={fileContent}
                    language={detectLanguageFromPath(selectedPath)}
                    showLineNumbers
                  />
                </pre>
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'terminal' && (
        <div className="flex-1 min-h-0 flex flex-col bg-slate-950 text-slate-100">
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 font-mono text-xs">
            {terminalLogs.length === 0 ? (
              <p className="text-slate-400 leading-relaxed">
                Container shell ready. Try running <code className="text-slate-200">ls -la</code>,{' '}
                <code className="text-slate-200">node -v</code>, or any workspace command.
              </p>
            ) : (
              terminalLogs.map((log) => (
                <div key={log.id} className="space-y-1 border-b border-slate-800/80 pb-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-emerald-400 break-all">$ {log.command}</span>
                    <span
                      className={`text-[10px] shrink-0 tabular-nums ${
                        log.exitCode === 0 ? 'text-slate-400' : 'text-rose-400'
                      }`}
                    >
                      exit {log.exitCode} · {log.durationMs}ms
                    </span>
                  </div>
                  {log.stdout && (
                    <pre className="whitespace-pre-wrap break-words text-slate-200 leading-relaxed">
                      {log.stdout}
                    </pre>
                  )}
                  {log.stderr && (
                    <pre className="whitespace-pre-wrap break-words text-rose-300 leading-relaxed">
                      {log.stderr}
                    </pre>
                  )}
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={(e) => void handleRunCommand(e)}
            className="p-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] border-t border-slate-800 flex items-center gap-2 bg-slate-900/90"
          >
            <span className="font-mono text-xs text-emerald-400 pl-1">$</span>
            <input
              type="text"
              value={cmdInput}
              onChange={(e) => setCmdInput(e.target.value)}
              placeholder="ls -la"
              aria-label="Terminal command"
              className="flex-1 min-w-0 bg-transparent text-base sm:text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={cmdRunning || !cmdInput.trim() || !sessionId}
              className="px-3.5 py-2 sm:px-3 sm:py-1.5 text-xs sm:text-[11px] font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-40 cursor-pointer shrink-0"
            >
              {cmdRunning ? 'Running...' : 'Run'}
            </button>
          </form>
        </div>
      )}

      {activeTab === 'preview' && (
        <div className="flex-1 min-h-0 flex flex-col bg-slate-50">
          <div className="px-3 py-1.5 border-b border-slate-200/80 bg-white flex items-center justify-between gap-2 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1.5 font-mono truncate">
              <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              Sandboxed preview
            </span>
            {previewUrl && (
              <button
                type="button"
                onClick={() => setPreviewNonce((n) => n + 1)}
                className="font-medium text-blue-700 hover:text-blue-900 cursor-pointer shrink-0"
              >
                Reload frame
              </button>
            )}
          </div>
          {previewUrl ? (
            <iframe
              key={previewUrl}
              src={previewUrl}
              title="FreeAgent Workspace Preview"
              sandbox="allow-scripts allow-forms allow-pointer-lock allow-modals"
              className="flex-1 w-full bg-white border-0"
            />
          ) : (
            <div className="flex-1 flex items-center justify-center text-xs text-slate-400">
              Starting container preview...
            </div>
          )}
        </div>
      )}
    </div>
  );
}
