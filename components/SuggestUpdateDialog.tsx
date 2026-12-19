'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  GitBranch,
  GitPullRequest,
  KeyRound,
  Loader2,
  Send,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from './AuthContext';
import {
  GITHUB_OWNER,
  GITHUB_REPO,
  MAX_SUGGESTION_CHARS,
  UPDATE_MODEL_ID,
  countMeaningfulWords,
  evaluateSuggestionRulesLocal,
  isCreatorAccount,
  type SuggestUpdateResponse,
} from '@/lib/update-suggester';
import type { ActiveView } from '@/lib/types';

interface SuggestUpdateDialogProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (view: ActiveView) => void;
}

const RULE_META: Array<{
  key: 'not_vague' | 'serious' | 'lossless';
  label: string;
  hint: string;
}> = [
  {
    key: 'not_vague',
    label: 'Not vague',
    hint: 'Name the specific view, endpoint, or behavior to change.',
  },
  {
    key: 'serious',
    label: 'Serious',
    hint: 'Constructive engineering or product improvement only.',
  },
  {
    key: 'lossless',
    label: 'Lossless',
    hint: 'Preserves existing features, API contracts, data, and security.',
  },
];

export default function SuggestUpdateDialog({
  open,
  onClose,
  onNavigate,
}: SuggestUpdateDialogProps) {
  const { user, getIdToken } = useAuth();
  const [suggestion, setSuggestion] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<SuggestUpdateResponse | null>(null);
  const [clientError, setClientError] = useState<string | null>(null);
  const [showTrace, setShowTrace] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const isCreator = useMemo(
    () =>
      isCreatorAccount(
        user
          ? {
              email: user.email,
              emailVerified: Boolean(user.emailVerified),
            }
          : null
      ),
    [user]
  );

  const liveEval = useMemo(
    () => evaluateSuggestionRulesLocal(suggestion, { isCreator }),
    [suggestion, isCreator]
  );

  const wordCount = useMemo(() => countMeaningfulWords(suggestion), [suggestion]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const timer = window.setTimeout(() => {
      textareaRef.current?.focus();
    }, 80);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.clearTimeout(timer);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose, submitting]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setClientError(null);
    setResult(null);

    if (!suggestion.trim()) {
      setClientError('Enter an update description before submitting.');
      return;
    }

    if (!isCreator && !liveEval.allowed) {
      setClientError(liveEval.summary);
      return;
    }

    setSubmitting(true);
    try {
      const token = user ? await getIdToken() : null;
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }

      const res = await fetch('/api/suggest-update', {
        method: 'POST',
        headers,
        body: JSON.stringify({ suggestion: suggestion.trim() }),
      });

      const data = (await res.json()) as SuggestUpdateResponse;
      setResult(data);
      if (data.status === 'pr_created') {
        setShowTrace(false);
      } else {
        setShowTrace(Boolean(data.steps && data.steps.length > 0));
      }
    } catch (err) {
      setClientError(
        err instanceof Error ? err.message : 'Unable to reach the update agent endpoint.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const resetDraft = () => {
    setResult(null);
    setClientError(null);
    setSuggestion('');
    setShowTrace(false);
    window.setTimeout(() => textareaRef.current?.focus(), 40);
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="suggest-update-title"
          aria-describedby="suggest-update-description"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => {
              if (!submitting) onClose();
            }}
            className="absolute inset-0 bg-slate-950/45 backdrop-blur-[3px]"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="relative w-full max-w-2xl max-h-[90vh] flex flex-col bg-white border border-slate-200 rounded-2xl shadow-[0_24px_64px_-20px_rgba(15,23,42,0.28)] overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-slate-200/80 flex items-start justify-between gap-4 shrink-0">
              <div className="space-y-1">
                <h2
                  id="suggest-update-title"
                  className="text-lg font-semibold text-slate-950 tracking-tight"
                >
                  Suggest an Update
                </h2>
                <p id="suggest-update-description" className="text-xs text-slate-500 font-mono">
                  {GITHUB_OWNER}/{GITHUB_REPO} · {UPDATE_MODEL_ID} · Vercel AI SDK Agent Harness
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                aria-label="Close suggest update dialog"
                className="p-2 -mr-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors disabled:opacity-40 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-6 py-5 overflow-y-auto space-y-5 flex-1">
              {isCreator ? (
                <div className="flex items-start gap-3 p-3.5 rounded-xl bg-blue-50/80 border border-blue-200/80 text-xs text-blue-900">
                  <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-semibold">Creator bypass active</p>
                    <p className="text-blue-800/90 leading-relaxed">
                      Signed in with the verified creator account ({user?.email}). Quality gate
                      restrictions are bypassed; requests are sent directly to the{' '}
                      <code className="font-mono">{UPDATE_MODEL_ID}</code> agent harness (still
                      verified server-side).
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span className="font-medium text-slate-700">Submission rules</span>
                    <span>Evaluated locally &amp; by {UPDATE_MODEL_ID}</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {RULE_META.map((rule) => {
                      const hasInput = suggestion.trim().length > 0;
                      const activeEval = result?.rules ?? liveEval.rules;
                      const status = activeEval[rule.key];
                      const showResult = hasInput || Boolean(result);
                      return (
                        <div
                          key={rule.key}
                          className={`rounded-xl border p-3 transition-colors ${
                            !showResult
                              ? 'border-slate-200 bg-slate-50/60'
                              : status.passed
                                ? 'border-emerald-200 bg-emerald-50/60'
                                : 'border-amber-200 bg-amber-50/60'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                            <span
                              className={
                                !showResult
                                  ? 'text-slate-800'
                                  : status.passed
                                    ? 'text-emerald-800'
                                    : 'text-amber-900'
                              }
                            >
                              {rule.label}
                            </span>
                            {showResult &&
                              (status.passed ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              ) : (
                                <XCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                              ))}
                          </div>
                          <p className="text-[11px] text-slate-600 mt-1 leading-snug">
                            {showResult ? status.reason : rule.hint}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <form id="suggest-update-form" onSubmit={handleSubmit} className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="suggest-update-textarea"
                    className="text-xs font-medium text-slate-700"
                  >
                    Describe the update to apply
                  </label>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400">
                    {wordCount} key terms · {suggestion.length}/{MAX_SUGGESTION_CHARS}
                  </span>
                </div>
                <textarea
                  ref={textareaRef}
                  id="suggest-update-textarea"
                  value={suggestion}
                  onChange={(e) => {
                    setSuggestion(e.target.value);
                    if (clientError) setClientError(null);
                  }}
                  maxLength={MAX_SUGGESTION_CHARS}
                  rows={5}
                  disabled={submitting}
                  placeholder="Example: Add a Ctrl+K keyboard shortcut in OverviewView to focus the model resolver search bar and highlight the top matching provider without changing any /api/v1 endpoints."
                  className="w-full px-3.5 py-3 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500 focus:bg-white transition-all resize-y disabled:opacity-60 leading-relaxed"
                />
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Accepted updates run inside an agent loop that reads files, stages safe
                  edits, and opens a Pull Request on{' '}
                  <span className="font-mono text-slate-700">
                    {GITHUB_OWNER}/{GITHUB_REPO}
                  </span>{' '}
                  without directly overwriting the default branch.
                </p>
              </form>

              <AnimatePresence mode="wait">
                {clientError && (
                  <motion.div
                    key="client-error"
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16 }}
                    role="alert"
                    className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800"
                  >
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <span>{clientError}</span>
                  </motion.div>
                )}

                {submitting && (
                  <motion.div
                    key="submitting"
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16 }}
                    className="flex items-center gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700"
                  >
                    <Loader2 className="w-4 h-4 animate-spin text-blue-600 shrink-0" />
                    <div className="space-y-0.5">
                      <p className="font-semibold text-slate-900">
                        Running {UPDATE_MODEL_ID} update agent...
                      </p>
                      <p className="text-slate-500">
                        Checking rules, inspecting {GITHUB_OWNER}/{GITHUB_REPO}, and preparing a
                        pull request.
                      </p>
                    </div>
                  </motion.div>
                )}

                {!submitting && result && (
                  <motion.div
                    key={`result-${result.status}`}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                    className={`rounded-xl border p-4 space-y-3 text-xs ${
                      result.status === 'pr_created'
                        ? 'bg-emerald-50/70 border-emerald-200'
                        : result.status === 'rejected_rules'
                          ? 'bg-amber-50/70 border-amber-200'
                          : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5">
                        {result.status === 'pr_created' ? (
                          <GitPullRequest className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                        ) : result.status === 'rejected_rules' ? (
                          <XCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                        ) : (
                          <AlertCircle className="w-4 h-4 text-slate-600 shrink-0 mt-0.5" />
                        )}
                        <div className="space-y-1">
                          <p className="font-semibold text-slate-950">
                            {result.status === 'pr_created'
                              ? `Pull Request #${result.prNumber} opened`
                              : result.status === 'rejected_rules'
                                ? 'Suggestion did not pass quality rules'
                                : result.status === 'no_changes'
                                  ? 'No file changes staged'
                                  : 'Update agent unavailable'}
                          </p>
                          <p className="text-slate-700 leading-relaxed">{result.summary}</p>
                          {result.error && (
                            <p className="text-red-700 font-medium leading-relaxed">
                              {result.error}
                            </p>
                          )}
                        </div>
                      </div>
                      {result.prUrl && (
                        <a
                          href={result.prUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                        >
                          View PR
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>

                    {result.branch && (
                      <div className="flex items-center gap-1.5 font-mono text-[11px] text-slate-600">
                        <GitBranch className="w-3.5 h-3.5" />
                        <span>{result.branch}</span>
                      </div>
                    )}

                    {result.changedFiles && result.changedFiles.length > 0 && (
                      <div className="border-t border-emerald-200/80 pt-2.5 space-y-1.5">
                        <p className="font-medium text-emerald-950">Modified files</p>
                        <ul className="space-y-1">
                          {result.changedFiles.map((file) => (
                            <li
                              key={file.path}
                              className="flex flex-wrap items-center justify-between gap-2 text-[11px]"
                            >
                              <code className="font-mono text-slate-900">{file.path}</code>
                              <span className="text-slate-600 truncate max-w-[300px]">
                                {file.summary}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {result.status === 'unavailable' &&
                      result.error?.includes('Key Vault') && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onNavigate('vault');
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-slate-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            Open Key Vault
                          </button>
                        </div>
                      )}

                    {result.steps && result.steps.length > 0 && (
                      <div className="border-t border-slate-200/80 pt-2">
                        <button
                          type="button"
                          onClick={() => setShowTrace((prev) => !prev)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-950 cursor-pointer"
                        >
                          {showTrace ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                          {showTrace ? 'Hide' : 'Show'} agent trace ({result.steps.length})
                        </button>
                        <AnimatePresence>
                          {showTrace && (
                            <motion.ul
                              initial={{ opacity: 0, height: 0 }}
                              animate={{ opacity: 1, height: 'auto' }}
                              exit={{ opacity: 0, height: 0 }}
                              transition={{ duration: 0.16 }}
                              className="overflow-hidden mt-2 space-y-1.5 font-mono text-[11px]"
                            >
                              {result.steps.map((step) => (
                                <li
                                  key={step.id}
                                  className="flex items-start gap-2 text-slate-600"
                                >
                                  <span
                                    className={`shrink-0 font-semibold ${
                                      step.outcome === 'ok'
                                        ? 'text-emerald-700'
                                        : step.outcome === 'blocked'
                                          ? 'text-amber-700'
                                          : step.outcome === 'error'
                                            ? 'text-red-700'
                                            : 'text-blue-700'
                                    }`}
                                  >
                                    {step.tool}
                                  </span>
                                  <span className="break-words">{step.detail}</span>
                                </li>
                              ))}
                            </motion.ul>
                          )}
                        </AnimatePresence>
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div className="px-6 py-3.5 bg-slate-50/80 border-t border-slate-200/80 flex items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                onClick={result ? resetDraft : onClose}
                disabled={submitting}
                className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-950 rounded-lg hover:bg-slate-200/60 transition-colors disabled:opacity-40 cursor-pointer"
              >
                {result ? 'New suggestion' : 'Cancel'}
              </button>

              <motion.button
                type="submit"
                form="suggest-update-form"
                whileHover={submitting ? undefined : { y: -1 }}
                whileTap={submitting ? undefined : { scale: 0.98 }}
                disabled={submitting || !suggestion.trim()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 shadow-[0_6px_16px_-6px_rgba(37,99,235,0.55)] disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Running agent...
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    Submit Update Suggestion
                  </>
                )}
              </motion.button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
