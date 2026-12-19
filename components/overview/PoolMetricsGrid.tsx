'use client';

import React from 'react';
import { motion } from 'motion/react';
import { Activity, Gauge, Layers, Lock, Server, Sparkles } from 'lucide-react';
import AnimatedCounter from '../AnimatedCounter';
import type { PoolStats } from '@/lib/types';

interface PoolMetricsGridProps {
  stats: PoolStats;
  itemVariants: {
    hidden: { opacity: number; y: number };
    visible: {
      opacity: number;
      y: number;
      transition: { duration: number; ease: readonly [number, number, number, number] };
    };
  };
}

const EASE_OUT = [0.16, 1, 0.3, 1] as const;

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

export default function PoolMetricsGrid({ stats, itemVariants }: PoolMetricsGridProps) {
  const healthyRatio =
    stats.totalProviders > 0 ? Math.min(1, stats.healthyProviders / stats.totalProviders) : 0;

  return (
    <>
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
    </>
  );
}
