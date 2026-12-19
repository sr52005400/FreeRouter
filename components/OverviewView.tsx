'use client';

import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  ArrowRight,
  Check,
  Copy,
  Gauge,
  GitPullRequest,
  KeyRound,
  Layers,
  Lock,
  Search,
  Server,
  Sparkles,
  Terminal,
} from 'lucide-react';
import AnimatedCounter from './AnimatedCounter';
import { APP_VERSION } from '@/lib/changelog';
import type { LiveApiModelEntry } from '@/lib/models-list';
import type {
  ActiveView,
  PoolStats,
  RequestLogView,
  ResolveModelResponse,
} from '@/lib/types';

interface OverviewViewProps {
  baseApiUrl: string;
  stats: PoolStats;
  logs: RequestLogView[];
  onNavigate: (view: ActiveView, prefillModel?: string) => void;
  onOpenSuggestUpdate: () => void;
}

const CAPABILITY_PILLARS = [
  {
    title: 'Multi-Protocol API Gateway',
    description:
      'Drop-in support for OpenAI Chat Completions, Responses API, Anthropic Messages (/api/v1/messages), Embeddings, and Images (/api/v1/images).',
    icon: Layers,
  },
  {
    title: 'Smart Routing & Meta-Models',
    description:
      'Matches bare, vendor-prefixed, or custom model names across providers and merges equivalent models losslessly under their shortest ID.',
    icon: Sparkles,
  },
  {
    title: 'Encrypted Key Vault',
    description:
      'Upstream keys are sealed with AES-256-GCM at rest, decrypted strictly in server RAM per request, and controlled exclusively by their owner.',
    icon: Lock,
  },
] as const;

const EASE_OUT = [0.16, 1, 0.3, 1] as const;

const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.055,
      delayChildren: 0.04,
    },
  },
};

const itemVariants = {
  hidden: { opacity: 0, y: 12 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.32, ease: EASE_OUT },
  },
};

export default function OverviewView({
  baseApiUrl,
  stats,
  logs,
  onNavigate,
  onOpenSuggestUpdate,
}: OverviewViewProps) {
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [liveModels, setLiveModels] = useState<LiveApiModelEntry[]>([]);
  const [modelQuery, setModelQuery] = useState('');
  const [resolvedInfo, setResolvedInfo] = useState<ResolveModelResponse | null>(null);
  const [resolving, setResolving] = useState(false);

  useEffect(() => {
    let active = true;
    const loadModels = async () => {
      try {
        const res = await fetch('/api/v1/models');
        if (!res.ok) return;
        const json = (await res.json()) as { data?: LiveApiModelEntry[] };
        if (active && Array.isArray(json.data)) {
          setLiveModels(json.data);
        }
      } catch {
        // ignore transient network failure
      }
    };
    void loadModels();
    return () => {
      active = false;
    };
  }, [stats.totalModels, stats.healthyProviders]);

  const handleCopyEndpoint = async () => {
    try {
      await navigator.clipboard.writeText(baseApiUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const runModelLookup = async (query: string) => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResolvedInfo(null);
      return;
    }
    setResolving(true);
    try {
      const res = await fetch('/api/v1/models/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: trimmed }),
      });
      if (res.ok) {
        const data = (await res.json()) as ResolveModelResponse;
        setResolvedInfo(data);
      }
    } finally {
      setResolving(false);
    }
  };

  const filteredModels = modelQuery.trim()
    ? liveModels.filter((entry) => {
        const q = modelQuery.trim().toLowerCase();
        return (
          entry.id.toLowerCase().includes(q) ||
          entry.freerouter.display_name.toLowerCase().includes(q) ||
          entry.freerouter.vendor.toLowerCase().includes(q) ||
          entry.freerouter.merged_models.some((m) => m.toLowerCase().includes(q))
        );
      })
    : liveModels;

  const topMatch = resolvedInfo?.matched_providers[0] ?? null;
  const healthyRatio =
    stats.totalProviders > 0 ? Math.min(1, stats.healthyProviders / stats.totalProviders) : 0;

  return (
    <motion.div
      variants={containerVariants}
      initial="hidden"
      animate="visible"
      className="space-y-10"
    >
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch pt-2">
        <motion.div
          variants={itemVariants}
          className="lg:col-span-7 flex flex-col justify-center space-y-6 py-2"
        >
          <div className="space-y-3.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-medium text-blue-700">Open AI Passthrough Gateway</span>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onNavigate('changelog')}
                className="font-mono text-slate-700 hover:text-blue-700 transition-colors cursor-pointer"
              >
                {APP_VERSION}
              </button>
              <span aria-hidden="true">·</span>
              <span>Zero client API key required</span>
            </div>
            <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight text-slate-950 leading-[1.12] [text-wrap:balance]">
              One unified endpoint for{' '}
              <span className="text-blue-600">every compatible AI model</span>.
            </h1>
            <p className="text-base text-slate-600 leading-relaxed max-w-2xl">
              Connect any OpenAI or Anthropic SDK to{' '}
              <code className="text-slate-900 font-mono text-sm bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200/80">
                /api/v1
              </code>{' '}
              for chat, responses, messages, embeddings, and image generation without managing client
              keys. FreeRouter merges duplicate models across hosts, routes to healthy providers,
              and protects contributor credentials with server-side encryption.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <motion.button
              type="button"
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.98 }}
              transition={{ duration: 0.16, ease: EASE_OUT }}
              onClick={() => onNavigate('playground')}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-xl hover:bg-blue-700 shadow-[0_8px_20px_-8px_rgba(37,99,235,0.55)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Terminal className="w-4 h-4" />
              Open Playground
            </motion.button>
            <motion.button
              type="button"
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.98 }}
              transition={{ duration: 0.16, ease: EASE_OUT }}
              onClick={() => onNavigate('vault')}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 hover:border-slate-300 shadow-2xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <KeyRound className="w-4 h-4 text-slate-600" />
              Contribute API Key
            </motion.button>
            <motion.button
              type="button"
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.98 }}
              transition={{ duration: 0.16, ease: EASE_OUT }}
              onClick={onOpenSuggestUpdate}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-blue-700 bg-blue-50/70 border border-blue-200/80 rounded-xl hover:bg-blue-100/80 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <GitPullRequest className="w-4 h-4" />
              Suggest Update
            </motion.button>
            <button
              type="button"
              onClick={() => onNavigate('docs')}
              className="inline-flex items-center gap-1.5 px-2.5 py-2.5 text-sm font-medium text-slate-600 hover:text-slate-950 transition-colors group whitespace-nowrap shrink-0 cursor-pointer"
            >
              API Docs
              <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
            </button>
          </div>
        </motion.div>

        <motion.div
          variants={itemVariants}
          whileHover={{ y: -2 }}
          transition={{ duration: 0.2, ease: EASE_OUT }}
          className="lg:col-span-5 bg-white border border-slate-200/90 rounded-2xl p-6 flex flex-col justify-between space-y-5 shadow-2xs"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-sm font-semibold text-slate-950">Gateway Quickstart</span>
              <span className="font-mono text-emerald-700">Public · No key needed</span>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-slate-500">Base API URL</p>
              <div className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200/80 rounded-xl px-3.5 py-2.5">
                <code className="text-xs font-mono text-slate-900 truncate">{baseApiUrl}</code>
                <button
                  type="button"
                  onClick={handleCopyEndpoint}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-950 shrink-0 cursor-pointer"
                >
                  {copiedUrl ? (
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
              </div>
            </div>

            <div className="divide-y divide-slate-100 text-xs">
              <div className="flex items-center justify-between py-2">
                <span className="text-slate-500">Chat &amp; Responses</span>
                <code className="font-mono text-slate-800">/chat/completions · /responses</code>
              </div>
              <div className="flex items-center justify-between py-2">
                <span className="text-slate-500">Anthropic Messages</span>
                <code className="font-mono text-slate-800">/messages</code>
              </div>
              <div className="flex items-center justify-between py-2">
                <span className="text-slate-500">Embeddings &amp; Images</span>
                <code className="font-mono text-slate-800">/embeddings · /images</code>
              </div>
              <div className="flex items-center justify-between py-2">
                <span className="text-slate-500">Model Catalog</span>
                <code className="font-mono text-slate-800">/models · /models/resolve</code>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs">
            <span className="text-slate-500">Per-provider quotas · Adaptive backoff</span>
            <button
              type="button"
              onClick={() => onNavigate('changelog')}
              className="font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Changelog →
            </button>
          </div>
        </motion.div>
      </section>

      <motion.section
        variants={itemVariants}
        aria-label="Pool Metrics"
        className="grid grid-cols-2 lg:grid-cols-4 gap-4"
      >
        {[
          {
            label: 'Healthy Providers',
            icon: Server,
            iconClass: 'text-emerald-600',
            content: (
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-950">
                <AnimatedCounter value={stats.healthyProviders} />
                <span className="text-sm font-normal text-slate-400"> / {stats.totalProviders}</span>
              </p>
            ),
            footer: (
              <div className="space-y-1.5">
                <div className="h-1 w-full bg-slate-100 rounded-full overflow-hidden">
                  <motion.div
                    className="h-full bg-emerald-500 origin-left rounded-full"
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: healthyRatio }}
                    transition={{ duration: 0.5, ease: EASE_OUT }}
                  />
                </div>
                <p className="text-xs text-slate-500 tabular-nums">
                  {stats.degradedProviders} degraded · {stats.cooldownProviders} cooldown
                </p>
              </div>
            ),
          },
          {
            label: 'Available Models',
            icon: Sparkles,
            iconClass: 'text-blue-600',
            content: (
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-950">
                <AnimatedCounter value={stats.totalModels} localeFormat />
              </p>
            ),
            footer: (
              <p className="text-xs text-slate-500 tabular-nums">
                {stats.metaModels && stats.metaModels > 0
                  ? `${stats.metaModels} meta-models · ${stats.rawModels ?? stats.totalModels} raw`
                  : 'Live from active providers'}
              </p>
            ),
          },
          {
            label: 'Avg Latency',
            icon: Gauge,
            iconClass: 'text-indigo-600',
            content: (
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-950">
                <AnimatedCounter value={stats.avgLatencyMs} suffix=" ms" zeroFallback="—" />
              </p>
            ),
            footer: <p className="text-xs text-slate-500">Measured upstream response time</p>,
          },
          {
            label: 'Proxied Requests',
            icon: Activity,
            iconClass: 'text-slate-600',
            content: (
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-950">
                <AnimatedCounter value={stats.totalRequests} localeFormat />
              </p>
            ),
            footer: <p className="text-xs text-slate-500">Automatic multi-host failover</p>,
          },
        ].map((metric) => {
          const Icon = metric.icon;
          return (
            <motion.div
              key={metric.label}
              whileHover={{ y: -2 }}
              transition={{ duration: 0.16, ease: EASE_OUT }}
              className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-2 shadow-2xs"
            >
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>{metric.label}</span>
                <Icon className={`w-3.5 h-3.5 ${metric.iconClass}`} />
              </div>
              {metric.content}
              {metric.footer}
            </motion.div>
          );
        })}
      </motion.section>

      <motion.section
        variants={itemVariants}
        aria-label="Core Platform Architecture"
        className="grid grid-cols-1 md:grid-cols-3 gap-4"
      >
        {CAPABILITY_PILLARS.map((pillar) => {
          const Icon = pillar.icon;
          return (
            <motion.div
              key={pillar.title}
              whileHover={{ y: -2 }}
              transition={{ duration: 0.16, ease: EASE_OUT }}
              className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-2.5 shadow-2xs"
            >
              <div className="inline-flex items-center gap-2.5 text-sm font-semibold text-slate-950">
                <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-slate-100 text-slate-700 shrink-0">
                  <Icon className="w-4 h-4 text-blue-600" />
                </span>
                <span>{pillar.title}</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">{pillar.description}</p>
            </motion.div>
          );
        })}
      </motion.section>

      <motion.section
        variants={itemVariants}
        className="bg-white border border-slate-200/90 rounded-2xl p-6 space-y-5 shadow-2xs"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-slate-950">
              Active Models &amp; Meta-Models
            </h2>
            <p className="text-sm text-slate-600">
              Browse live models hosted across active providers or check how any model ID resolves.
              Similar models across APIs merge losslessly into a single meta-model using the
              shortest ID.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('playground', modelQuery.trim() || liveModels[0]?.id)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200/80 rounded-lg hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Open in Playground
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runModelLookup(modelQuery);
          }}
          className="flex flex-col sm:flex-row gap-3"
        >
          <div className="flex-1 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="overview-model-search"
              type="text"
              value={modelQuery}
              onChange={(e) => {
                setModelQuery(e.target.value);
                if (!e.target.value.trim()) setResolvedInfo(null);
              }}
              placeholder="Filter live models or resolve any model ID (e.g. gpt-4o-mini, llama-3.3-70b-versatile)..."
              className="w-full pl-10 pr-4 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 focus:bg-white text-slate-900 transition-all"
            />
          </div>
          <button
            type="submit"
            disabled={resolving || !modelQuery.trim()}
            className="px-5 py-2.5 text-sm font-medium text-white bg-slate-900 rounded-xl hover:bg-slate-800 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {resolving ? 'Checking...' : 'Check Route'}
          </button>
        </form>

        <AnimatePresence mode="wait">
          {resolvedInfo && (
            <motion.div
              key={resolvedInfo.query}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
              className="bg-slate-50 border border-slate-200/80 rounded-xl p-4 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs"
            >
              <div className="space-y-1">
                <p className="text-slate-500 font-medium">Requested Model</p>
                <p className="font-mono font-semibold text-slate-950 break-all">
                  {resolvedInfo.query}
                </p>
                <p className="text-slate-600">
                  {resolvedInfo.parsed.displayName} · {resolvedInfo.parsed.vendor} ·{' '}
                  {resolvedInfo.parsed.modality || 'chat'}
                </p>
              </div>

              <div className="space-y-1">
                <p className="text-slate-500 font-medium">Meta-Model Grouping</p>
                {resolvedInfo.meta_model?.is_meta_model ? (
                  <>
                    <p className="font-mono font-semibold text-blue-700 break-all">
                      {resolvedInfo.meta_model.id}
                    </p>
                    <p className="text-slate-600 break-all">
                      Merges {resolvedInfo.meta_model.merged_models.length} IDs:{' '}
                      {resolvedInfo.meta_model.merged_models.join(', ')}
                    </p>
                  </>
                ) : (
                  <p className="text-slate-600">Standalone model (single variant in pool)</p>
                )}
              </div>

              <div className="space-y-1">
                <p className="text-slate-500 font-medium">Best Active Route</p>
                {topMatch ? (
                  <>
                    <p className="font-semibold text-emerald-700">
                      {topMatch.provider_label} ({topMatch.match_score}% match)
                    </p>
                    <p className="font-mono text-slate-700 break-all">
                      Upstream ID: {topMatch.upstream_model_id}
                    </p>
                  </>
                ) : (
                  <p className="text-amber-700 font-medium">
                    No active provider available for this model right now.
                  </p>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {filteredModels.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-1">
            {filteredModels.slice(0, 12).map((entry) => (
              <motion.div
                key={entry.id}
                whileHover={{ y: -2 }}
                transition={{ duration: 0.16, ease: EASE_OUT }}
                className="border border-slate-200/80 rounded-xl p-3.5 flex flex-col justify-between gap-2.5 hover:border-slate-300 transition-colors bg-slate-50/40"
              >
                <div className="space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <code className="text-xs font-mono font-semibold text-slate-950 break-all">
                      {entry.id}
                    </code>
                    <span className="text-[11px] font-mono text-slate-500 shrink-0 tabular-nums">
                      {entry.freerouter.healthy_providers}{' '}
                      {entry.freerouter.healthy_providers === 1 ? 'host' : 'hosts'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600">
                    {entry.freerouter.vendor} · {entry.freerouter.modality}
                    {entry.freerouter.is_meta_model
                      ? ` · Meta-model (${entry.freerouter.member_count} merged)`
                      : ''}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 text-xs">
                  <span className="text-slate-500 truncate font-mono text-[11px]">
                    {entry.freerouter.is_meta_model
                      ? entry.freerouter.merged_models.slice(1).join(', ')
                      : entry.freerouter.capabilities.join(' · ')}
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate('playground', entry.id)}
                    className="font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Chat →
                  </button>
                </div>
              </motion.div>
            ))}
          </div>
        ) : (
          <div className="border border-dashed border-slate-200 rounded-xl p-6 text-center space-y-2 bg-slate-50/40">
            <p className="text-sm font-medium text-slate-800">
              {liveModels.length === 0
                ? 'No active models in the pool yet'
                : `No active models match "${modelQuery.trim()}"`}
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {liveModels.length === 0
                ? 'Add an API key in Key Vault to populate live models and meta-models automatically.'
                : 'Try clearing your filter or press Check Route to test similarity routing.'}
            </p>
            {liveModels.length === 0 && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate('vault')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Add Provider Key
                </button>
              </div>
            )}
          </div>
        )}
      </motion.section>

      {logs.length > 0 && (
        <motion.section variants={itemVariants} className="space-y-3">
          <h2 className="text-lg font-semibold text-slate-950">Recent Activity</h2>
          <div className="bg-white border border-slate-200/90 rounded-2xl overflow-x-auto shadow-2xs">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Requested Model</th>
                  <th className="py-2.5 px-4">Resolved Upstream</th>
                  <th className="py-2.5 px-4 text-right">Status</th>
                  <th className="py-2.5 px-4 text-right">Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-2.5 px-4 font-mono text-slate-900">{log.requestedModel}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-600">{log.resolvedModel}</td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono tabular-nums font-medium ${
                        log.statusCode >= 200 && log.statusCode < 300
                          ? 'text-emerald-700'
                          : 'text-red-700'
                      }`}
                    >
                      HTTP {log.statusCode}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                      {log.latencyMs} ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </motion.section>
      )}
    </motion.div>
  );
}
