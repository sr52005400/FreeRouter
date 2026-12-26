'use client';

import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, CheckCircle2, ExternalLink, Globe, Loader2, X } from 'lucide-react';
import type { PublishedAppRecord } from '@/lib/types';

interface PublishModalProps {
  open: boolean;
  sessionId: string | null;
  publishedApps: PublishedAppRecord[];
  onClose: () => void;
  onPublished: (app: PublishedAppRecord, republished: boolean) => void;
}

function validateDomainClient(raw: string): string | null {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .split('/')[0]
    .replace(/\.+$/, '');
  if (!clean) return 'Enter a domain name to publish.';
  if (clean.length < 2 || clean.length > 63) return 'Domain must be between 2 and 63 characters.';
  if (clean.includes('..')) return 'Domain cannot contain consecutive dots.';
  if (!/^[a-z0-9](?:[a-z0-9.-]{0,61}[a-z0-9])?$/.test(clean)) {
    return 'Use lowercase letters, numbers, dots, and hyphens only.';
  }
  if (clean === 'api' || clean === 'admin' || clean === 'public') {
    return `"${clean}" is a reserved name.`;
  }
  return null;
}

export default function PublishModal({
  open,
  sessionId,
  publishedApps,
  onClose,
  onPublished,
}: PublishModalProps) {
  const [domainInput, setDomainInput] = useState('');
  const [sourceSubdir, setSourceSubdir] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successInfo, setSuccessInfo] = useState<{
    app: PublishedAppRecord;
    republished: boolean;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const normalizedPreview = domainInput
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .split('/')[0]
    .replace(/\.+$/, '');

  const willOverwrite =
    Boolean(normalizedPreview) &&
    successInfo?.app.domain !== normalizedPreview &&
    publishedApps.some((app) => app.domain === normalizedPreview);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionId) {
      setErrorMsg('Session container is still starting.');
      return;
    }
    const clientError = validateDomainClient(domainInput);
    if (clientError) {
      setErrorMsg(clientError);
      return;
    }

    setErrorMsg(null);
    setSuccessInfo(null);
    setSubmitting(true);

    try {
      const res = await fetch('/api/freeagent/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          domain: domainInput,
          sourceSubdir: sourceSubdir.trim() || undefined,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        app?: PublishedAppRecord;
        republished?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok || !data.app) {
        setErrorMsg(data?.error || `Publish failed (HTTP ${res.status}).`);
        return;
      }

      const nextResult = { app: data.app, republished: Boolean(data.republished) };
      setSuccessInfo(nextResult);
      onPublished(data.app, Boolean(data.republished));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error while publishing.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="publish-modal-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="absolute inset-0 bg-slate-950/35 backdrop-blur-xs"
          />

          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.99 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="relative w-full sm:max-w-lg max-h-[92dvh] overflow-y-auto bg-white border border-slate-200 rounded-t-2xl sm:rounded-2xl shadow-xl pb-[env(safe-area-inset-bottom)]"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-blue-50 text-blue-600 border border-blue-100">
                  <Globe className="w-4 h-4" />
                </span>
                <div>
                  <h2 id="publish-modal-title" className="text-sm font-semibold text-slate-950">
                    Publish Site or Game
                  </h2>
                  <p className="text-xs text-slate-500">
                    Host this workspace at <span className="font-mono">/apps/public/[domain]</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close publish dialog"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handlePublish(e)} className="p-5 space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="publish-domain-input" className="block text-xs font-medium text-slate-700">
                  Domain Name
                </label>
                <div className="flex items-center rounded-xl border border-slate-200 bg-slate-50 focus-within:bg-white focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/20 overflow-hidden transition-all">
                  <span className="pl-3 pr-1 text-xs font-mono text-slate-400 select-none shrink-0">
                    /apps/public/
                  </span>
                  <input
                    id="publish-domain-input"
                    type="text"
                    value={domainInput}
                    onChange={(e) => {
                      setDomainInput(e.target.value);
                      setErrorMsg(null);
                      setSuccessInfo(null);
                    }}
                    placeholder="my-arcade-game"
                    autoFocus
                    className="flex-1 min-w-0 py-2.5 pr-3 text-base sm:text-xs font-mono bg-transparent text-slate-950 placeholder:text-slate-400 focus:outline-none"
                  />
                </div>
                {willOverwrite && (
                  <p className="text-[11px] text-amber-700 flex items-center gap-1 pt-0.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      <strong>{normalizedPreview}</strong> already exists. Publishing will replace the live version.
                    </span>
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="publish-subdir-input" className="block text-xs font-medium text-slate-700">
                  Source folder <span className="text-slate-400 font-normal">(optional, auto-detects dist/)</span>
                </label>
                <input
                  id="publish-subdir-input"
                  type="text"
                  value={sourceSubdir}
                  onChange={(e) => setSourceSubdir(e.target.value)}
                  placeholder="workspace root (or e.g. dist)"
                  className="w-full px-3 py-2.5 sm:py-2 text-base sm:text-xs font-mono rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none transition-all"
                />
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="flex items-start gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {successInfo && (
                <div className="flex items-start justify-between gap-3 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                  <div className="flex items-start gap-2 min-w-0">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="font-semibold">
                        {successInfo.republished ? 'Republished live!' : 'Published live!'}
                      </p>
                      <p className="font-mono text-[11px] text-emerald-800 truncate">
                        {successInfo.app.url} · {successInfo.app.fileCount} files
                      </p>
                    </div>
                  </div>
                  <a
                    href={successInfo.app.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white font-medium hover:bg-emerald-700 transition-colors shrink-0"
                  >
                    Open
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-950 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={submitting || !domainInput.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-xl shadow-xs transition-colors cursor-pointer"
                >
                  {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {willOverwrite ? 'Republish Domain' : 'Publish Live'}
                </button>
              </div>
            </form>

            {publishedApps.length > 0 && (
              <div className="border-t border-slate-100 bg-slate-50/70 px-5 py-3.5 space-y-2">
                <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                  Published Apps ({publishedApps.length})
                </p>
                <div className="max-h-36 overflow-y-auto divide-y divide-slate-200/70">
                  {publishedApps.map((app) => (
                    <div
                      key={app.domain}
                      className="flex items-center justify-between gap-3 py-2 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setDomainInput(app.domain);
                          setErrorMsg(null);
                          setSuccessInfo(null);
                        }}
                        className="min-w-0 text-left cursor-pointer group"
                      >
                        <p className="font-mono font-medium text-slate-900 group-hover:text-blue-700 truncate">
                          {app.domain}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {app.fileCount} files · click to republish
                        </p>
                      </button>
                      <a
                        href={app.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-[11px] text-blue-700 hover:text-blue-900 shrink-0"
                      >
                        Visit
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
