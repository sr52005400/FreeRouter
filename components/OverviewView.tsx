'use client';

import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  ArrowRight,
  Gauge,
  KeyRound,
  Search,
  Server,
  Sparkles,
  Terminal,
} from 'lucide-react';
import AnimatedCounter from './AnimatedCounter';
import RoutingPipelineCard from './RoutingPipelineCard';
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
}

const SAMPLE_MODEL_QUERIES = [
  'gpt-4o',
  'claude-3.5-sonnet:free',
  'llama-3.3-70b-instruct',
  'deepseek-reasoner',
  'gpt-image-1',
  'text-embedding-3-small',
];

export default function OverviewView({
  baseApiUrl,
  stats,
  logs,
  onNavigate,
}: OverviewViewProps) {
  const [modelQuery, setModelQuery] = useState('gpt-4o');
  const [resolvedInfo, setResolvedInfo] = useState<ResolveModelResponse | null>(null);
  const [resolving, setResolving] = useState(false);

  const runModelResolver = async (query: string) => {
    const trimmed = query.trim();
    if (!trimmed) return;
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

  useEffect(() => {
    let active = true;
    const initResolve = async () => {
      try {
        const res = await fetch('/api/v1/models/resolve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: 'gpt-4o' }),
        });
        if (active && res.ok) {
          const data = (await res.json()) as ResolveModelResponse;
          setResolvedInfo(data);
        }
      } catch {
        // ignore initial fetch error
      }
    };
    void initResolve();
    return () => {
      active = false;
    };
  }, []);

  const topMatch = resolvedInfo?.matched_providers[0] ?? null;
  const healthyRatio =
    stats.totalProviders > 0 ? Math.min(1, stats.healthyProviders / stats.totalProviders) : 0;

  return (
    <div className="space-y-12">
      {/* Hero Section */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch pt-2">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.36, ease: [0.16, 1, 0.3, 1] }}
          className="lg:col-span-7 flex flex-col justify-center space-y-7 py-2"
        >
          <div className="space-y-4">
            <p className="text-xs font-medium text-blue-700 tracking-wide">
              Unified AI Passthrough Gateway · Zero Client API Key Required
            </p>
            <h1 className="text-3xl sm:text-4xl lg:text-[44px] font-bold tracking-tight text-slate-950 leading-[1.1] [text-wrap:balance]">
              Route any AI client through a{' '}
              <span className="bg-gradient-to-r from-blue-600 to-indigo-600 bg-clip-text text-transparent">
                healthy, AES-encrypted
              </span>{' '}
              key pool.
            </h1>
            <p className="text-base text-slate-600 leading-relaxed max-w-2xl">
              Point your SDK or HTTP client to{' '}
              <code className="text-slate-900 font-medium bg-slate-200/60 px-1.5 py-0.5 rounded">
                /api/v1
              </code>{' '}
              for chat, responses, messages, embeddings, or image generation and editing without a
              client API key. FreeRouter matches compatible models across providers, decrypts
              credentials strictly in server memory, and fails over automatically.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <motion.button
              type="button"
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => onNavigate('playground')}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-xl hover:bg-blue-700 shadow-[0_8px_20px_-8px_rgba(37,99,235,0.65)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Terminal className="w-4 h-4" />
              Open Playground
            </motion.button>
            <motion.button
              type="button"
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => onNavigate('vault')}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 hover:border-slate-300 shadow-2xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <KeyRound className="w-4 h-4 text-slate-600" />
              Contribute API Key
            </motion.button>
            <button
              type="button"
              onClick={() => onNavigate('docs')}
              className="inline-flex items-center gap-1.5 px-3 py-2.5 text-sm font-medium text-slate-600 hover:text-slate-950 transition-colors group whitespace-nowrap shrink-0 cursor-pointer"
            >
              Read API Docs
              <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
            </button>
          </div>
        </motion.div>

        {/* Interactive Animated Routing Pipeline & Endpoint Card */}
        <div className="lg:col-span-5">
          <RoutingPipelineCard
            baseApiUrl={baseApiUrl}
            healthyProviders={stats.healthyProviders}
            totalModels={stats.totalModels}
            onNavigate={(view) => onNavigate(view)}
          />
        </div>
      </section>

      {/* 4-Column KPI Strip */}
      <section aria-label="Pool Metrics" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, delay: 0.06, ease: [0.16, 1, 0.3, 1] }}
          className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-2 shadow-2xs hover:border-slate-300 hover:-translate-y-0.5 transition-all"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Healthy Providers</span>
            <Server className="w-3.5 h-3.5 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-950">
            <AnimatedCounter value={stats.healthyProviders} />
            <span className="text-sm font-normal text-slate-400"> / {stats.totalProviders}</span>
          </p>
          <div className="space-y-1.5">
            <div className="h-1 w-full bg-slate-100 rounded-full overflow-hidden">
              <motion.div
                className="h-full bg-emerald-500 origin-left rounded-full"
                initial={{ scaleX: 0 }}
                animate={{ scaleX: healthyRatio }}
                transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
              />
            </div>
            <p className="text-xs text-slate-500 tabular-nums">
              {stats.degradedProviders} degraded · {stats.cooldownProviders} cooldown
            </p>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, delay: 0.11, ease: [0.16, 1, 0.3, 1] }}
          className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-2 shadow-2xs hover:border-slate-300 hover:-translate-y-0.5 transition-all"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Discovered Models</span>
            <Sparkles className="w-3.5 h-3.5 text-blue-600" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-950">
            <AnimatedCounter value={stats.totalModels} localeFormat />
          </p>
          <p className="text-xs text-slate-500">Normalized via canonical aliases</p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, delay: 0.16, ease: [0.16, 1, 0.3, 1] }}
          className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-2 shadow-2xs hover:border-slate-300 hover:-translate-y-0.5 transition-all"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Avg Upstream Latency</span>
            <Gauge className="w-3.5 h-3.5 text-indigo-600" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-950">
            <AnimatedCounter value={stats.avgLatencyMs} suffix=" ms" zeroFallback="—" />
          </p>
          <p className="text-xs text-slate-500">Exponential moving average</p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, delay: 0.21, ease: [0.16, 1, 0.3, 1] }}
          className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-2 shadow-2xs hover:border-slate-300 hover:-translate-y-0.5 transition-all"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Proxied Requests</span>
            <Activity className="w-3.5 h-3.5 text-slate-600" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-950">
            <AnimatedCounter value={stats.totalRequests} localeFormat />
          </p>
          <p className="text-xs text-slate-500">Automatic multi-key failover</p>
        </motion.div>
      </section>

      {/* Interactive Smart Model ID Recognizer */}
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.34, delay: 0.14, ease: [0.16, 1, 0.3, 1] }}
        className="bg-white border border-slate-200/90 rounded-2xl p-6 space-y-5 shadow-2xs"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-slate-950">Smart Model ID Search</h2>
            <p className="text-sm text-slate-600">
              Test how any model identifier resolves across active providers—FreeRouter normalizes
              naming formats, isolates modalities (chat, embeddings, image), and ranks the closest
              compatible upstream model.
            </p>
          </div>
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={() => onNavigate('playground', modelQuery)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-blue-700 bg-blue-50/80 border border-blue-200 rounded-lg hover:bg-blue-100/80 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Test in Playground
            <ArrowRight className="w-3.5 h-3.5" />
          </motion.button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runModelResolver(modelQuery);
          }}
          className="flex flex-col sm:flex-row gap-3"
        >
          <div className="flex-1">
            <label htmlFor="smart-model-input" className="sr-only">
              Model ID to recognize
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="smart-model-input"
                type="text"
                value={modelQuery}
                onChange={(e) => setModelQuery(e.target.value)}
                placeholder="Enter any model ID (e.g. gpt-4o, claude-3.5-sonnet, or gpt-image-1)"
                className="w-full pl-10 pr-4 py-2.5 text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 focus:bg-white text-slate-900 transition-all"
              />
            </div>
          </div>
          <motion.button
            type="submit"
            whileTap={{ scale: 0.98 }}
            disabled={resolving}
            className="px-5 py-2.5 text-sm font-medium text-white bg-slate-950 rounded-xl hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {resolving ? 'Resolving...' : 'Recognize Model'}
          </motion.button>
        </form>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-500">Try examples:</span>
          {SAMPLE_MODEL_QUERIES.map((sample) => {
            const isSelected = modelQuery === sample;
            return (
              <button
                key={sample}
                type="button"
                onClick={() => {
                  setModelQuery(sample);
                  void runModelResolver(sample);
                }}
                className={`px-2.5 py-1 font-mono rounded-lg border transition-all cursor-pointer ${
                  isSelected
                    ? 'text-blue-700 bg-blue-50 border-blue-200 font-medium'
                    : 'text-slate-700 bg-slate-50 border-slate-200/80 hover:bg-slate-100 hover:border-slate-300'
                }`}
              >
                {sample}
              </button>
            );
          })}
        </div>

        <AnimatePresence mode="wait">
          {resolvedInfo && (
            <motion.div
              key={`${resolvedInfo.parsed.canonicalId}-${topMatch?.provider_id ?? 'none'}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="border-t border-slate-100 pt-5 space-y-5"
            >
              {/* Similarity Confidence Meter */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500 font-medium">
                    Unified Search Similarity Confidence
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900">
                    {topMatch ? `${topMatch.match_score}% match` : '0% (No healthy provider)'}
                  </span>
                </div>
                <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                  <motion.div
                    className={`h-full origin-left rounded-full ${
                      !topMatch
                        ? 'bg-amber-400'
                        : topMatch.match_score >= 80
                          ? 'bg-emerald-500'
                          : topMatch.match_score >= 50
                            ? 'bg-blue-600'
                            : 'bg-amber-500'
                    }`}
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: topMatch ? Math.max(0.04, topMatch.match_score / 100) : 0.04 }}
                    transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-5 text-sm">
                <div className="space-y-1">
                  <p className="text-xs text-slate-500">Canonical Model ID</p>
                  <p className="font-mono font-medium text-slate-950 break-all">
                    {resolvedInfo.parsed.canonicalId}
                  </p>
                  <p className="text-xs text-slate-500">
                    {resolvedInfo.parsed.displayName} · {resolvedInfo.parsed.vendor}
                  </p>
                </div>

                <div className="space-y-1">
                  <p className="text-xs text-slate-500">Extracted Modifiers</p>
                  <p className="font-mono text-xs text-slate-800">
                    Tags:{' '}
                    {resolvedInfo.parsed.routingTags.length
                      ? resolvedInfo.parsed.routingTags.join(', ')
                      : 'none'}
                  </p>
                  <p className="font-mono text-xs text-slate-600">
                    Quant: {resolvedInfo.parsed.quantization || 'none'} · Stamp:{' '}
                    {resolvedInfo.parsed.versionStamp || 'none'}
                  </p>
                </div>

                <div className="space-y-1">
                  <p className="text-xs text-slate-500">Inferred Capabilities</p>
                  <p className="text-xs font-medium text-slate-800">
                    {resolvedInfo.parsed.capabilities.join(' · ')}
                  </p>
                  <p className="text-xs text-slate-500 font-mono tabular-nums">
                    {resolvedInfo.parsed.modality ? `${resolvedInfo.parsed.modality}` : 'chat'}
                    {resolvedInfo.parsed.tier ? ` · ${resolvedInfo.parsed.tier}` : ''}
                    {resolvedInfo.parsed.contextWindow
                      ? ` · ${resolvedInfo.parsed.contextWindow.toLocaleString()} ctx`
                      : ' · Dynamic ctx'}
                    {resolvedInfo.parsed.parameterScale
                      ? ` · ${resolvedInfo.parsed.parameterScale}`
                      : ''}
                  </p>
                </div>

                <div className="space-y-1">
                  <p className="text-xs text-slate-500">Healthy Pool Route</p>
                  {topMatch ? (
                    <>
                      <p className="text-xs font-semibold text-emerald-700">
                        {topMatch.provider_label} ({topMatch.match_score}% match)
                      </p>
                      <p className="font-mono text-xs text-slate-600 truncate">
                        Best match: {topMatch.upstream_model_id}
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="text-xs font-medium text-amber-700">
                        No healthy provider matched
                      </p>
                      <p className="text-xs text-slate-500">
                        Contribute a compatible key in Key Vault
                      </p>
                    </>
                  )}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.section>

      {/* Recent Proxy Logs (Anonymized — no provider identities or keys) */}
      {logs.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-slate-950">Recent Proxy Activity</h2>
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
        </section>
      )}
    </div>
  );
}
