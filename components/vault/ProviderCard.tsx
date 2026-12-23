'use client';

import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  Ban,
  CheckCircle2,
  Code2,
  Gauge,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import CodeAdapterEditor from '../CodeAdapterEditor';
import { CODE_DEFAULT_BASE_URL } from '@/lib/code-adapter-meta';
import { formatRateLimitSummary } from '@/lib/vault-helpers';
import type { OwnerProviderView, RateLimitUnit } from '@/lib/types';

interface ProviderCardProps {
  provider: OwnerProviderView;
  index: number;
  busyId: string | null;
  editingId: string | null;
  rotateKeyValue: string;
  codeEditingId: string | null;
  editCodeValue: string;
  editProviderDesc: string;
  regeneratingId: string | null;
  rateEditingId: string | null;
  editRateEnabled: boolean;
  editRateCount: string;
  editRateUnit: RateLimitUnit;
  onStartRotateKey: (provider: OwnerProviderView) => void;
  onCancelRotateKey: () => void;
  onRotateKeyValueChange: (val: string) => void;
  onSaveRotateKey: (id: string) => void;
  onStartEditCode: (provider: OwnerProviderView) => void;
  onCancelEditCode: () => void;
  onEditCodeValueChange: (val: string) => void;
  onEditProviderDescChange: (val: string) => void;
  onRegenerateCode: (provider: OwnerProviderView) => void;
  onSaveCode: (id: string) => void;
  onStartEditRate: (provider: OwnerProviderView) => void;
  onCancelEditRate: () => void;
  onEditRateEnabledChange: (enabled: boolean) => void;
  onEditRateCountChange: (val: string) => void;
  onEditRateUnitChange: (unit: RateLimitUnit) => void;
  onSaveRateLimit: (id: string) => void;
  onProbe: (id: string) => void;
  onToggleDisabled: (provider: OwnerProviderView) => void;
  onDelete: (id: string) => void;
}

export default function ProviderCard({
  provider: p,
  index,
  busyId,
  editingId,
  rotateKeyValue,
  codeEditingId,
  editCodeValue,
  editProviderDesc,
  regeneratingId,
  rateEditingId,
  editRateEnabled,
  editRateCount,
  editRateUnit,
  onStartRotateKey,
  onCancelRotateKey,
  onRotateKeyValueChange,
  onSaveRotateKey,
  onStartEditCode,
  onCancelEditCode,
  onEditCodeValueChange,
  onEditProviderDescChange,
  onRegenerateCode,
  onSaveCode,
  onStartEditRate,
  onCancelEditRate,
  onEditRateEnabledChange,
  onEditRateCountChange,
  onEditRateUnitChange,
  onSaveRateLimit,
  onProbe,
  onToggleDisabled,
  onDelete,
}: ProviderCardProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, delay: Math.min(index * 0.04, 0.2) }}
      className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/60 transition-colors"
    >
      <div className="space-y-1.5 min-w-0">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-semibold text-slate-950">{p.label}</span>
          <span className="text-xs text-slate-400">·</span>
          <span className="text-xs font-medium text-slate-700 capitalize">{p.status}</span>
          {p.providerType === 'code' && (
            <>
              <span className="text-xs text-slate-400">·</span>
              <span className="inline-flex items-center gap-1 text-xs font-mono text-indigo-700">
                <Code2 className="w-3 h-3" />
                Code Adapter
              </span>
            </>
          )}
        </div>
        <div className="text-xs font-mono text-slate-600 truncate">
          {p.providerType === 'code'
            ? `${
                p.codePackages && p.codePackages.length > 0
                  ? p.codePackages.join(', ')
                  : 'Built-in $fetch'
              }${
                p.baseUrl && p.baseUrl !== CODE_DEFAULT_BASE_URL ? ` · ${p.baseUrl}` : ''
              }`
            : p.baseUrl}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 font-mono tabular-nums">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-12 h-1.5 bg-slate-100 rounded-full overflow-hidden">
              <span
                className={`block h-full rounded-full ${
                  p.healthScore >= 80
                    ? 'bg-emerald-500'
                    : p.healthScore >= 50
                      ? 'bg-amber-500'
                      : 'bg-red-500'
                }`}
                style={{ width: `${Math.max(0, Math.min(100, p.healthScore))}%` }}
              />
            </span>
            {p.healthScore}% health
          </span>
          <span>· {p.models.length} models</span>
          <span>· {p.avgLatencyMs} ms</span>
          <span>· {p.totalRequests} requests</span>
          <span>· {formatRateLimitSummary(p.rateLimitCount, p.rateLimitUnit)}</span>
        </div>
        {p.lastError && (
          <div className="text-xs text-amber-700 pt-0.5">Last error: {p.lastError}</div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <AnimatePresence mode="wait" initial={false}>
          {editingId === p.id ? (
            <motion.div
              key="editing"
              initial={{ opacity: 0, x: 6 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -6 }}
              transition={{ duration: 0.16 }}
              className="flex items-center gap-2"
            >
              <input
                type="password"
                value={rotateKeyValue}
                onChange={(e) => onRotateKeyValueChange(e.target.value)}
                placeholder="New API key"
                aria-label={`New API key for ${p.label}`}
                className="px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg w-44 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              />
              <button
                type="button"
                onClick={() => onSaveRotateKey(p.id)}
                disabled={busyId === p.id}
                className="px-3 py-1.5 text-xs font-medium text-white bg-slate-950 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                Save
              </button>
              <button
                type="button"
                onClick={onCancelRotateKey}
                className="px-2.5 py-1.5 text-xs text-slate-600 hover:text-slate-950 cursor-pointer"
              >
                Cancel
              </button>
            </motion.div>
          ) : rateEditingId === p.id ? (
            <motion.div
              key="editing-rate"
              initial={{ opacity: 0, x: 6 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -6 }}
              transition={{ duration: 0.16 }}
              className="flex flex-wrap items-center gap-2"
            >
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editRateEnabled}
                  onChange={(e) => onEditRateEnabledChange(e.target.checked)}
                  aria-label={`Enable custom rate limit for ${p.label}`}
                  className="rounded border-slate-300 text-blue-600"
                />
                <span>Custom</span>
              </label>
              {editRateEnabled && (
                <>
                  <input
                    type="number"
                    min={0}
                    max={10000000}
                    step={1}
                    value={editRateCount}
                    onChange={(e) => onEditRateCountChange(e.target.value)}
                    aria-label={`Rate limit count for ${p.label}`}
                    className="px-2 py-1.5 text-xs font-mono border border-slate-200 rounded-lg w-24 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                  />
                  <select
                    value={editRateUnit}
                    onChange={(e) => onEditRateUnitChange(e.target.value as RateLimitUnit)}
                    aria-label={`Rate limit window for ${p.label}`}
                    className="px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                  >
                    <option value="second">/ sec</option>
                    <option value="minute">/ min</option>
                    <option value="day">/ day</option>
                  </select>
                </>
              )}
              <button
                type="button"
                onClick={() => onSaveRateLimit(p.id)}
                disabled={busyId === p.id}
                className="px-3 py-1.5 text-xs font-medium text-white bg-slate-950 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                Save
              </button>
              <button
                type="button"
                onClick={onCancelEditRate}
                className="px-2.5 py-1.5 text-xs text-slate-600 hover:text-slate-950 cursor-pointer"
              >
                Cancel
              </button>
            </motion.div>
          ) : codeEditingId === p.id ? (
            <motion.div
              key="editing-code"
              initial={{ opacity: 0, x: 6 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -6 }}
              transition={{ duration: 0.16 }}
              className="flex flex-col gap-2 w-full sm:w-[440px]"
            >
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={editProviderDesc}
                  onChange={(e) => onEditProviderDescChange(e.target.value)}
                  placeholder="Describe provider to regenerate adapter..."
                  aria-label={`Provider description for ${p.label}`}
                  className="flex-1 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                />
                <button
                  type="button"
                  onClick={() => onRegenerateCode(p)}
                  disabled={regeneratingId === p.id || busyId === p.id}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  {regeneratingId === p.id ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Sparkles className="w-3 h-3" />
                  )}
                  Regenerate
                </button>
              </div>
              <CodeAdapterEditor
                value={editCodeValue}
                onChange={onEditCodeValueChange}
                height={200}
                ariaLabel={`Updated adapter code for ${p.label}`}
              />
              <div className="flex items-center gap-2 justify-end">
                <button
                  type="button"
                  onClick={() => onSaveCode(p.id)}
                  disabled={busyId === p.id || !editCodeValue.trim()}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-slate-950 rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  Save Adapter
                </button>
                <button
                  type="button"
                  onClick={onCancelEditCode}
                  className="px-2.5 py-1.5 text-xs text-slate-600 hover:text-slate-950 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="actions"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14 }}
              className="flex flex-wrap items-center gap-2"
            >
              <button
                type="button"
                onClick={() => onProbe(p.id)}
                disabled={busyId === p.id}
                aria-label={`Probe health for ${p.label}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <Activity className="w-3.5 h-3.5" />
                Probe
              </button>
              {p.providerType === 'code' && (
                <button
                  type="button"
                  onClick={() => onStartEditCode(p)}
                  aria-label={`Update code for ${p.label}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  <Code2 className="w-3.5 h-3.5" />
                  Update Code
                </button>
              )}
              <button
                type="button"
                onClick={() => onStartEditRate(p)}
                aria-label={`Configure rate limit for ${p.label}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <Gauge className="w-3.5 h-3.5" />
                Rate Limit
              </button>
              <button
                type="button"
                onClick={() => onStartRotateKey(p)}
                aria-label={`Rotate key for ${p.label}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Rotate Key
              </button>
              <button
                type="button"
                onClick={() => onToggleDisabled(p)}
                disabled={busyId === p.id}
                aria-label={p.status === 'disabled' ? `Enable ${p.label}` : `Disable ${p.label}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              >
                {p.status === 'disabled' ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    Enable
                  </>
                ) : (
                  <>
                    <Ban className="w-3.5 h-3.5 text-amber-600" />
                    Disable
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => onDelete(p.id)}
                disabled={busyId === p.id}
                aria-label={`Delete ${p.label}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}
