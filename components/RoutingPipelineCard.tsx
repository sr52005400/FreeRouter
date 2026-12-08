'use client';

import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Copy, Cpu, Globe, KeyRound, ShieldCheck } from 'lucide-react';
import type { ActiveView } from '@/lib/types';

interface RoutingPipelineCardProps {
  baseApiUrl: string;
  healthyProviders: number;
  totalModels: number;
  onNavigate: (view: ActiveView) => void;
}

const PIPELINE_STAGES = [
  {
    id: 'client',
    label: 'Zero-Key Client',
    short: '/api/v1',
    icon: Globe,
    detail: 'Any OpenAI, Anthropic, or HTTP client sends chat, embedding, or image requests with no API key.',
  },
  {
    id: 'search',
    label: 'Model Search',
    short: '0–100% Match',
    icon: Cpu,
    detail: 'Unified search normalizes aliases, strips tags, and ranks compatible models across hosts.',
  },
  {
    id: 'vault',
    label: 'AES-256 Vault',
    short: 'Memory Decrypt',
    icon: ShieldCheck,
    detail: 'Encrypted credentials are decrypted strictly inside server memory with zero disk leakage.',
  },
  {
    id: 'upstream',
    label: 'Healthy Host',
    short: 'Auto Failover',
    icon: KeyRound,
    detail: 'Circuit breaker routes around 401/429/5xx hosts automatically mid-request.',
  },
] as const;

const ENDPOINTS = [
  { label: 'Chat Completions', method: 'POST', path: '/api/v1/chat/completions', view: 'playground' as ActiveView },
  { label: 'Responses API', method: 'POST', path: '/api/v1/responses', view: 'playground' as ActiveView },
  { label: 'Anthropic Messages', method: 'POST', path: '/api/v1/messages', view: 'playground' as ActiveView },
  { label: 'Images (Gen & Edit)', method: 'POST', path: '/api/v1/images', view: 'docs' as ActiveView },
  { label: 'Model Resolver', method: 'POST', path: '/api/v1/models/resolve', view: 'overview' as ActiveView },
];

export default function RoutingPipelineCard({
  baseApiUrl,
  healthyProviders,
  totalModels,
  onNavigate,
}: RoutingPipelineCardProps) {
  const [copiedBase, setCopiedBase] = useState(false);
  const [selectedStage, setSelectedStage] = useState<string>('search');

  const activeStage = PIPELINE_STAGES.find((s) => s.id === selectedStage) ?? PIPELINE_STAGES[1];

  const handleCopyBase = async () => {
    try {
      await navigator.clipboard.writeText(baseApiUrl);
      setCopiedBase(true);
      setTimeout(() => setCopiedBase(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.42, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
      className="relative bg-slate-950 text-slate-100 border border-slate-800/90 rounded-2xl p-6 flex flex-col justify-between space-y-5 shadow-[0_18px_40px_-24px_rgba(15,23,42,0.45)] overflow-hidden"
    >
      {/* Subtle Top Specular Edge */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-blue-400/50 to-transparent"
      />

      {/* Top Endpoint Copy Bar */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-slate-200">Platform Base Endpoint</span>
          <span className="font-mono tabular-nums text-slate-400">
            {healthyProviders} healthy · {totalModels} models
          </span>
        </div>
        <div className="flex items-center justify-between gap-2 bg-slate-900/90 border border-slate-800 rounded-xl px-3.5 py-2.5">
          <code className="text-xs sm:text-sm text-blue-300 truncate font-mono">
            {baseApiUrl}
          </code>
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={handleCopyBase}
            aria-label="Copy /api/v1 base URL"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-100 bg-slate-800 border border-slate-700 rounded-lg hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <AnimatePresence mode="wait" initial={false}>
              {copiedBase ? (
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
                  Copy
                </motion.span>
              )}
            </AnimatePresence>
          </motion.button>
        </div>
      </div>

      {/* Interactive Request Routing Visualizer */}
      <div className="border-t border-slate-800/90 pt-4 space-y-3">
        <div className="flex items-center justify-between text-[11px] text-slate-400">
          <span className="font-medium text-slate-300">Server-Side Routing Path</span>
          <span>Inspect stage</span>
        </div>

        <div className="relative">
          {/* Animated Signal Beam Track */}
          <div
            aria-hidden="true"
            className="hidden sm:block absolute top-5 left-8 right-8 h-[2px] bg-slate-800 overflow-hidden rounded-full"
          >
            <div className="h-full w-1/3 bg-gradient-to-r from-transparent via-blue-400 to-indigo-400 animate-wire-flow" />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 relative z-10">
            {PIPELINE_STAGES.map((stage) => {
              const Icon = stage.icon;
              const isSelected = stage.id === selectedStage;
              return (
                <button
                  key={stage.id}
                  type="button"
                  onClick={() => setSelectedStage(stage.id)}
                  aria-pressed={isSelected}
                  className={`relative flex flex-col items-start gap-1.5 p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-blue-500/60 bg-slate-900 text-white'
                      : 'border-slate-800/80 bg-slate-900/50 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                  }`}
                >
                  {isSelected && (
                    <motion.span
                      layoutId="pipeline-stage-ring"
                      transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-xl ring-1 ring-blue-400/50 pointer-events-none"
                    />
                  )}
                  <span
                    className={`inline-flex items-center justify-center w-6 h-6 rounded-lg ${
                      isSelected ? 'bg-blue-600/25 text-blue-300' : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </span>
                  <span className="text-[11px] font-semibold leading-tight">{stage.label}</span>
                  <span className="text-[10px] font-mono text-slate-400">{stage.short}</span>
                </button>
              );
            })}
          </div>
        </div>

        <AnimatePresence mode="wait">
          <motion.p
            key={activeStage.id}
            initial={{ opacity: 0, y: 3 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -3 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="text-xs text-slate-300 leading-relaxed min-h-[34px]"
          >
            <span className="font-semibold text-blue-300">{activeStage.label}:</span>{' '}
            {activeStage.detail}
          </motion.p>
        </AnimatePresence>
      </div>

      {/* Quick Endpoint Rows */}
      <div className="border-t border-slate-800/90 pt-3.5 space-y-2 text-xs">
        {ENDPOINTS.map((ep) => (
          <button
            key={ep.path}
            type="button"
            onClick={() => onNavigate(ep.view)}
            className="w-full flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-3 py-1 px-1.5 -mx-1.5 rounded-md text-left hover:bg-slate-900/90 transition-colors group cursor-pointer"
          >
            <span className="text-slate-400 group-hover:text-slate-200 transition-colors shrink-0">
              {ep.label}
            </span>
            <code className="font-mono text-slate-200 group-hover:text-blue-300 transition-colors break-all sm:text-right">
              {ep.method} {ep.path}
            </code>
          </button>
        ))}
      </div>
    </motion.div>
  );
}
