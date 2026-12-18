'use client';

import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  Ban,
  CheckCircle2,
  Cpu,
  Database,
  Gauge,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  createProviderAction,
  deleteProviderAction,
  probeProviderAction,
  updateProviderAction,
} from '@/app/actions/vault';
import { useAuth } from './AuthContext';
import { CURRENT_TOS_VERSION } from '@/lib/security';
import type { OwnerProviderView, RateLimitUnit } from '@/lib/types';

interface KeyVaultViewProps {
  providers: OwnerProviderView[];
  encryptionPersistent: boolean;
  onRefresh: () => Promise<void>;
  onOpenTos: () => void;
}

const PROVIDER_TEMPLATES = [
  { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1' },
  { label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1' },
  { label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1' },
  { label: 'Together AI', baseUrl: 'https://api.together.xyz/v1' },
  { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1' },
  { label: 'Fireworks AI', baseUrl: 'https://api.fireworks.ai/inference/v1' },
  {
    label: 'Google Gemini (OpenAI)',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
  },
];

const ENCRYPTION_STEPS = [
  {
    title: 'Plaintext Credential Submitted',
    detail: 'Received over TLS after verifying your Google Firebase ID token.',
    icon: KeyRound,
  },
  {
    title: '12-Byte Random IV Generated',
    detail: 'Fresh CSPRNG initialization vector generated per credential record.',
    icon: Cpu,
  },
  {
    title: 'AES-256-GCM Sealed + Auth Tag',
    detail: 'Ciphertext + 16-byte authentication tag prevents tampering before storage.',
    icon: ShieldCheck,
  },
  {
    title: 'Server-Memory Decrypt Only',
    detail: 'Stored encrypted in PostgreSQL; decrypted in RAM strictly during outbound proxy calls.',
    icon: Database,
  },
];

export default function KeyVaultView({
  providers,
  encryptionPersistent,
  onRefresh,
  onOpenTos,
}: KeyVaultViewProps) {
  const { user, loading: authLoading, signingIn, authError, signInWithGoogle, getIdToken } =
    useAuth();

  const [label, setLabel] = useState('');
  const [baseUrl, setBaseUrl] = useState('https://openrouter.ai/api/v1');
  const [apiKey, setApiKey] = useState('');
  const [manualModels, setManualModels] = useState('');
  const [autoDiscover, setAutoDiscover] = useState(true);
  const [customRateLimitEnabled, setCustomRateLimitEnabled] = useState(false);
  const [rateLimitCount, setRateLimitCount] = useState('60');
  const [rateLimitUnit, setRateLimitUnit] = useState<RateLimitUnit>('minute');
  const [tosAccepted, setTosAccepted] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [rotateKeyValue, setRotateKeyValue] = useState('');
  const [rateEditingId, setRateEditingId] = useState<string | null>(null);
  const [editRateEnabled, setEditRateEnabled] = useState(false);
  const [editRateCount, setEditRateCount] = useState('60');
  const [editRateUnit, setEditRateUnit] = useState<RateLimitUnit>('minute');

  const myProviders = providers;

  const formatRateLimitSummary = (p: OwnerProviderView): string => {
    if (p.rateLimitCount === null || p.rateLimitCount === undefined) {
      return 'Native rate limit (exp. backoff)';
    }
    if (p.rateLimitCount === 0) {
      return 'No rate limit (0)';
    }
    return `${p.rateLimitCount} req / ${p.rateLimitUnit ?? 'minute'}`;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    if (!user) {
      setFormError('Please sign in with Google before adding an API key.');
      return;
    }

    if (!tosAccepted) {
      setFormError('Please accept the Terms of Service & Trust Guarantees before saving an API key.');
      return;
    }

    const token = await getIdToken();
    if (!token) {
      setFormError('Unable to obtain Google authentication token.');
      return;
    }

    let resolvedRateCount: number | null = null;
    let resolvedRateUnit: RateLimitUnit | null = null;
    if (customRateLimitEnabled) {
      const trimmedCount = rateLimitCount.trim();
      const parsedCount = Number(trimmedCount);
      if (trimmedCount === '' || !Number.isInteger(parsedCount) || parsedCount < 0) {
        setFormError(
          'Rate limit must be a whole number (0 for no rate limits, or a positive request cap).'
        );
        return;
      }
      resolvedRateCount = parsedCount;
      resolvedRateUnit = rateLimitUnit;
    }

    setSubmitting(true);
    try {
      const modelsList = manualModels
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean);

      const result = await createProviderAction(token, {
        label,
        baseUrl,
        apiKey,
        models: modelsList,
        autoDiscover,
        tosAccepted,
        rateLimitCount: resolvedRateCount,
        rateLimitUnit: resolvedRateUnit,
      });

      if (!result.ok) {
        setFormError(result.error || `Failed to save provider (HTTP ${result.status}).`);
        return;
      }

      setLabel('');
      setApiKey('');
      setManualModels('');
      setCustomRateLimitEnabled(false);
      setRateLimitCount('60');
      setRateLimitUnit('minute');
      setFormSuccess(
        `Encrypted and added "${result.provider.label}" with ${result.provider.models.length} discovered models.`
      );
      await onRefresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save provider.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleProbe = async (id: string) => {
    const token = await getIdToken();
    if (!token) return;
    setFormError(null);
    setBusyId(id);
    try {
      const result = await probeProviderAction(token, id);
      if (!result.ok) {
        setFormError(result.error);
      } else if (!result.probeOk && result.errorMessage) {
        setFormError(result.errorMessage);
      }
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleDisabled = async (p: OwnerProviderView) => {
    const token = await getIdToken();
    if (!token) return;
    setFormError(null);
    setBusyId(p.id);
    try {
      const result = await updateProviderAction(token, p.id, {
        status: p.status === 'disabled' ? 'healthy' : 'disabled',
      });
      if (!result.ok) {
        setFormError(result.error);
      }
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleRotateKey = async (id: string) => {
    if (!rotateKeyValue.trim()) return;
    const token = await getIdToken();
    if (!token) return;
    setFormError(null);
    setBusyId(id);
    try {
      const result = await updateProviderAction(token, id, {
        apiKey: rotateKeyValue.trim(),
        status: 'healthy',
      });
      if (result.ok) {
        setEditingId(null);
        setRotateKeyValue('');
        await onRefresh();
      } else {
        setFormError(result.error);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveRateLimit = async (id: string) => {
    let resolvedRateCount: number | null = null;
    let resolvedRateUnit: RateLimitUnit | null = null;

    if (editRateEnabled) {
      const trimmed = editRateCount.trim();
      const parsed = Number(trimmed);
      if (trimmed === '' || !Number.isInteger(parsed) || parsed < 0) {
        setFormError(
          'Rate limit must be a whole number (0 for no rate limits, or a positive request cap).'
        );
        return;
      }
      resolvedRateCount = parsed;
      resolvedRateUnit = editRateUnit;
    }

    const token = await getIdToken();
    if (!token) return;
    setFormError(null);
    setBusyId(id);
    try {
      const result = await updateProviderAction(token, id, {
        rateLimitCount: resolvedRateCount,
        rateLimitUnit: resolvedRateUnit,
      });
      if (result.ok) {
        setRateEditingId(null);
        await onRefresh();
      } else {
        setFormError(result.error);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    const token = await getIdToken();
    if (!token) return;
    setFormError(null);
    setBusyId(id);
    try {
      const result = await deleteProviderAction(token, id);
      if (!result.ok) {
        setFormError(result.error);
      }
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950">
            Encrypted Key Vault
          </h1>
          <p className="text-sm text-slate-600 max-w-2xl">
            Contribute an OpenAI-compatible API key and Base URL. Secrets are encrypted server-side
            with AES-256-GCM before storage and never returned to any client.
          </p>
        </div>

        <div className="inline-flex items-center gap-2 text-xs text-slate-600 shrink-0">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
          <span className="font-mono">AES-256-GCM · Random 96-bit IV</span>
        </div>
      </div>

      {!encryptionPersistent && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-xs text-amber-900 flex items-start gap-3">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">Ephemeral preview encryption key active:</span> Set{' '}
            <code className="font-mono bg-amber-100 px-1 py-0.5 rounded">FREEROUTER_AES_KEY</code>{' '}
            in environment secrets to persist decryption across server restarts.
          </div>
        </div>
      )}

      {/* Auth Gate or Add Key Form */}
      {authLoading ? (
        <div className="bg-white border border-slate-200/90 rounded-2xl p-8 text-sm text-slate-500 shadow-2xs">
          Checking authentication state...
        </div>
      ) : !user ? (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
          className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch"
        >
          <div className="lg:col-span-6 bg-white border border-slate-200/90 rounded-2xl p-7 sm:p-9 flex flex-col justify-between space-y-6 shadow-2xs">
            <div className="space-y-4">
              <div className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 text-blue-600">
                <Lock className="w-5 h-5" />
              </div>
              <h2 className="text-xl font-bold text-slate-950 leading-snug">
                Google Authentication Required to Contribute Keys
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Reading the{' '}
                <code className="font-mono text-slate-900 bg-slate-100 px-1.5 py-0.5 rounded">
                  /api/v1
                </code>{' '}
                passthrough proxy is open and requires no API key. However, putting, rotating,
                probing, or deleting upstream API keys in the vault requires signing in with Google
                so each key is bound to its verified owner.
              </p>
              {authError && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5">
                  {authError}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <motion.button
                type="button"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.98 }}
                onClick={signInWithGoogle}
                disabled={signingIn}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-xl hover:bg-blue-700 shadow-[0_8px_20px_-8px_rgba(37,99,235,0.65)] disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <KeyRound className="w-4 h-4" />
                {signingIn ? 'Signing in...' : 'Sign in with Google'}
              </motion.button>
              <button
                type="button"
                onClick={onOpenTos}
                className="px-3.5 py-2.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer"
              >
                Read Terms &amp; Trust Guarantees
              </button>
            </div>
          </div>

          <div className="lg:col-span-6 bg-white border border-slate-200/90 rounded-2xl p-7 sm:p-9 space-y-5 shadow-2xs">
            <div className="space-y-1">
              <p className="text-xs font-mono text-emerald-700">Zero-Knowledge Storage Lifecycle</p>
              <h3 className="text-base font-semibold text-slate-950">
                How Your Contributed Keys Stay Sealed
              </h3>
            </div>

            <div className="space-y-3.5">
              {ENCRYPTION_STEPS.map((step, idx) => {
                const Icon = step.icon;
                return (
                  <motion.div
                    key={step.title}
                    initial={{ opacity: 0, x: -6 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.2, delay: 0.06 + idx * 0.04 }}
                    className="flex items-start gap-3.5"
                  >
                    <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-slate-100 border border-slate-200/80 text-blue-600 shrink-0 mt-0.5">
                      <Icon className="w-4 h-4" />
                    </span>
                    <div className="space-y-0.5">
                      <p className="text-xs font-semibold text-slate-950">{step.title}</p>
                      <p className="text-xs text-slate-600 leading-relaxed">{step.detail}</p>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </div>
        </motion.div>
      ) : (
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
          className="bg-white border border-slate-200/90 rounded-2xl p-6 space-y-6 shadow-2xs"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-950">Add Provider API Key</h2>
              <p className="text-xs text-slate-500">
                Authenticated via Google · Keys are validated against upstream before encryption
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {PROVIDER_TEMPLATES.map((tpl) => {
                const isSelected = label === tpl.label && baseUrl === tpl.baseUrl;
                return (
                  <button
                    key={tpl.label}
                    type="button"
                    onClick={() => {
                      setLabel(tpl.label);
                      setBaseUrl(tpl.baseUrl);
                    }}
                    className={`relative px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                      isSelected
                        ? 'text-blue-700 bg-blue-50 border-blue-200'
                        : 'text-slate-700 bg-slate-50 border-slate-200/80 hover:bg-slate-100'
                    }`}
                  >
                    {isSelected && (
                      <motion.span
                        layoutId="vault-template-active"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        aria-hidden="true"
                        className="absolute inset-0 rounded-lg ring-1 ring-blue-500/40 pointer-events-none"
                      />
                    )}
                    {tpl.label}
                  </button>
                );
              })}
            </div>
          </div>

          <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-1.5">
              <label htmlFor="provider-label" className="block text-xs font-medium text-slate-700">
                Provider Label
              </label>
              <input
                id="provider-label"
                type="text"
                required
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g. Groq Primary Pool"
                className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 focus:bg-white transition-all"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="provider-baseurl" className="block text-xs font-medium text-slate-700">
                OpenAI-Compatible Base URL (HTTPS)
              </label>
              <input
                id="provider-baseurl"
                type="url"
                required
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://api.openai.com/v1"
                className="w-full px-3.5 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 focus:bg-white transition-all"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="provider-apikey" className="block text-xs font-medium text-slate-700">
                API Key (Encrypted with AES-256-GCM)
              </label>
              <input
                id="provider-apikey"
                type="password"
                required
                autoComplete="off"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="sk-..."
                className="w-full px-3.5 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 focus:bg-white transition-all"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="provider-models" className="block text-xs font-medium text-slate-700">
                Additional Model IDs (optional, comma-separated)
              </label>
              <input
                id="provider-models"
                type="text"
                value={manualModels}
                onChange={(e) => setManualModels(e.target.value)}
                placeholder="gpt-4o, llama-3.3-70b-versatile"
                className="w-full px-3.5 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 focus:bg-white transition-all"
              />
            </div>

            <div className="md:col-span-2 bg-slate-50/80 border border-slate-200/80 rounded-xl p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                  <input
                    id="provider-ratelimit-enabled"
                    type="checkbox"
                    checked={customRateLimitEnabled}
                    onChange={(e) => setCustomRateLimitEnabled(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>Optional custom provider rate limit</span>
                </label>
                <span className="text-[11px] font-mono text-slate-500">
                  {customRateLimitEnabled
                    ? Number(rateLimitCount) === 0
                      ? 'Mode: Unlimited (assumes no rate limits)'
                      : `Mode: Max ${rateLimitCount || '0'} req / ${rateLimitUnit}`
                    : 'Mode: Native rate limit (exponential backoff)'}
                </span>
              </div>

              {customRateLimitEnabled ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div className="space-y-1">
                    <label
                      htmlFor="provider-ratelimit-count"
                      className="block text-[11px] font-medium text-slate-600"
                    >
                      Requests Allowed (0 = no rate limits)
                    </label>
                    <input
                      id="provider-ratelimit-count"
                      type="number"
                      min={0}
                      max={10000000}
                      step={1}
                      value={rateLimitCount}
                      onChange={(e) => setRateLimitCount(e.target.value)}
                      placeholder="e.g. 60 or 0"
                      className="w-full px-3 py-1.5 text-sm font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="provider-ratelimit-unit"
                      className="block text-[11px] font-medium text-slate-600"
                    >
                      Time Window
                    </label>
                    <select
                      id="provider-ratelimit-unit"
                      value={rateLimitUnit}
                      onChange={(e) => setRateLimitUnit(e.target.value as RateLimitUnit)}
                      className="w-full px-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
                    >
                      <option value="second">Per second</option>
                      <option value="minute">Per minute</option>
                      <option value="day">Per day</option>
                    </select>
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Leave unchecked to use the provider&apos;s native rate limit automatically,
                  discovered and adapted via exponential backoff on upstream HTTP 429 responses.
                </p>
              )}
            </div>

            <div className="md:col-span-2 space-y-4 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-col gap-2.5 text-xs text-slate-700">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoDiscover}
                      onChange={(e) => setAutoDiscover(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    Auto-discover models via <code className="font-mono">/models</code>
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={tosAccepted}
                        onChange={(e) => setTosAccepted(e.target.checked)}
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span>
                        I accept the{' '}
                        <span className="font-medium text-slate-900">
                          Terms of Service &amp; Trust Guarantees
                        </span>{' '}
                        (v{CURRENT_TOS_VERSION})
                      </span>
                    </label>
                    <button
                      type="button"
                      onClick={onOpenTos}
                      className="text-blue-600 hover:text-blue-800 underline underline-offset-2 font-medium cursor-pointer"
                    >
                      Read Charter
                    </button>
                  </div>
                </div>

                <motion.button
                  type="submit"
                  whileTap={{ scale: 0.98 }}
                  disabled={submitting || !tosAccepted}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-xl hover:bg-blue-700 disabled:opacity-50 shadow-[0_6px_16px_-6px_rgba(37,99,235,0.65)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  {submitting ? 'Encrypting & Validating...' : 'Encrypt & Save Provider'}
                </motion.button>
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Trust Guarantee: Zero plaintext key/email exposure, strict server-RAM decryption only,
                zero prompt logging, and instant permanent deletion by your Google account.
              </p>
            </div>
          </form>

          <AnimatePresence>
            {formError && (
              <motion.div
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5"
              >
                {formError}
              </motion.div>
            )}
            {formSuccess && (
              <motion.div
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5"
              >
                {formSuccess}
              </motion.div>
            )}
          </AnimatePresence>
        </motion.section>
      )}

      {/* Owner's Vault Keys */}
      {user && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-slate-950">Your Contributed Keys</h2>
          <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-2xs">
            {myProviders.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                You have not contributed any API keys yet. Use the form above to add one.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {myProviders.map((p, index) => (
                  <motion.div
                    key={p.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.22, delay: Math.min(index * 0.04, 0.2) }}
                    className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/60 transition-colors"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="font-semibold text-slate-950">{p.label}</span>
                        <span className="text-xs text-slate-400">·</span>
                        <span className="text-xs font-medium text-slate-700 capitalize">
                          {p.status}
                        </span>
                      </div>
                      <div className="text-xs font-mono text-slate-600 truncate">{p.baseUrl}</div>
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
                        <span>· {formatRateLimitSummary(p)}</span>
                      </div>
                      {p.lastError && (
                        <div className="text-xs text-amber-700 pt-0.5">
                          Last error: {p.lastError}
                        </div>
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
                              onChange={(e) => setRotateKeyValue(e.target.value)}
                              placeholder="New API key"
                              aria-label={`New API key for ${p.label}`}
                              className="px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-lg w-44 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                            />
                            <button
                              type="button"
                              onClick={() => handleRotateKey(p.id)}
                              disabled={busyId === p.id}
                              className="px-3 py-1.5 text-xs font-medium text-white bg-slate-950 rounded-lg hover:bg-slate-800 cursor-pointer"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(null);
                                setRotateKeyValue('');
                              }}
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
                                onChange={(e) => setEditRateEnabled(e.target.checked)}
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
                                  onChange={(e) => setEditRateCount(e.target.value)}
                                  aria-label={`Rate limit count for ${p.label}`}
                                  className="px-2 py-1.5 text-xs font-mono border border-slate-200 rounded-lg w-24 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                                />
                                <select
                                  value={editRateUnit}
                                  onChange={(e) => setEditRateUnit(e.target.value as RateLimitUnit)}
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
                              onClick={() => handleSaveRateLimit(p.id)}
                              disabled={busyId === p.id}
                              className="px-3 py-1.5 text-xs font-medium text-white bg-slate-950 rounded-lg hover:bg-slate-800 cursor-pointer"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setRateEditingId(null)}
                              className="px-2.5 py-1.5 text-xs text-slate-600 hover:text-slate-950 cursor-pointer"
                            >
                              Cancel
                            </button>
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
                              onClick={() => handleProbe(p.id)}
                              disabled={busyId === p.id}
                              aria-label={`Probe health for ${p.label}`}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                            >
                              <Activity className="w-3.5 h-3.5" />
                              Probe
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(null);
                                setRateEditingId(p.id);
                                setEditRateEnabled(p.rateLimitCount !== null);
                                setEditRateCount(
                                  p.rateLimitCount !== null ? String(p.rateLimitCount) : '60'
                                );
                                setEditRateUnit(p.rateLimitUnit ?? 'minute');
                              }}
                              aria-label={`Configure rate limit for ${p.label}`}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                            >
                              <Gauge className="w-3.5 h-3.5" />
                              Rate Limit
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRateEditingId(null);
                                setEditingId(p.id);
                                setRotateKeyValue('');
                              }}
                              aria-label={`Rotate key for ${p.label}`}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              Rotate Key
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleDisabled(p)}
                              disabled={busyId === p.id}
                              aria-label={
                                p.status === 'disabled' ? `Enable ${p.label}` : `Disable ${p.label}`
                              }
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
                              onClick={() => handleDelete(p.id)}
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
                ))}
              </div>
            )}
          </div>
        </section>
      )}

    </div>
  );
}
