'use client';

import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronDown,
  ChevronUp,
  Code2,
  ExternalLink,
  Globe,
  KeyRound,
  Loader2,
  Plus,
  Sparkles,
} from 'lucide-react';
import CodeAdapterEditor, { type CodeAdapterEditorHandle } from '../CodeAdapterEditor';
import {
  CODE_ADAPTER_TEMPLATES,
  CODE_PLACEHOLDERS,
} from '@/lib/code-adapter-meta';
import type { GroundedSource } from '@/lib/provider-adapter-generator';
import { CURRENT_TOS_VERSION } from '@/lib/security';
import { PROVIDER_TEMPLATES } from '@/lib/vault-helpers';
import type { ProviderType, RateLimitUnit } from '@/lib/types';

interface AddProviderFormProps {
  providerType: ProviderType;
  label: string;
  baseUrl: string;
  apiKey: string;
  providerDescription: string;
  adapterCode: string;
  adapterGenerated: boolean;
  adapterSummary: string | null;
  adapterPackages: string[];
  adapterSources: GroundedSource[];
  adapterSuggestedModels: string[];
  adapterExpanded: boolean;
  generatingAdapter: boolean;
  manualModels: string;
  autoDiscover: boolean;
  customRateLimitEnabled: boolean;
  rateLimitCount: string;
  rateLimitUnit: RateLimitUnit;
  tosAccepted: boolean;
  submitting: boolean;
  formError: string | null;
  formSuccess: string | null;
  codeEditorRef: React.RefObject<CodeAdapterEditorHandle | null>;
  onProviderTypeChange: (nextType: ProviderType) => void;
  onLabelChange: (val: string) => void;
  onBaseUrlChange: (val: string) => void;
  onApiKeyChange: (val: string) => void;
  onProviderDescriptionChange: (val: string) => void;
  onAdapterCodeChange: (val: string) => void;
  onToggleAdapterExpanded: () => void;
  onGenerateAdapter: () => void;
  onManualModelsChange: (val: string) => void;
  onAutoDiscoverChange: (checked: boolean) => void;
  onCustomRateLimitEnabledChange: (checked: boolean) => void;
  onRateLimitCountChange: (val: string) => void;
  onRateLimitUnitChange: (unit: RateLimitUnit) => void;
  onTosAcceptedChange: (checked: boolean) => void;
  onInsertPlaceholder: (token: string) => void;
  onOpenTos: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export default function AddProviderForm({
  providerType,
  label,
  baseUrl,
  apiKey,
  providerDescription,
  adapterCode,
  adapterGenerated,
  adapterSummary,
  adapterPackages,
  adapterSources,
  adapterSuggestedModels,
  adapterExpanded,
  generatingAdapter,
  manualModels,
  autoDiscover,
  customRateLimitEnabled,
  rateLimitCount,
  rateLimitUnit,
  tosAccepted,
  submitting,
  formError,
  formSuccess,
  codeEditorRef,
  onProviderTypeChange,
  onLabelChange,
  onBaseUrlChange,
  onApiKeyChange,
  onProviderDescriptionChange,
  onAdapterCodeChange,
  onToggleAdapterExpanded,
  onGenerateAdapter,
  onManualModelsChange,
  onAutoDiscoverChange,
  onCustomRateLimitEnabledChange,
  onRateLimitCountChange,
  onRateLimitUnitChange,
  onTosAcceptedChange,
  onInsertPlaceholder,
  onOpenTos,
  onSubmit,
}: AddProviderFormProps) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="bg-white border border-slate-200/90 rounded-2xl p-6 space-y-6 shadow-2xs"
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-950">Add Provider</h2>
            <p className="text-xs text-slate-500">
              Authenticated via Google · Choose OpenAI-compatible endpoint or describe any API provider
            </p>
          </div>
          <div
            role="tablist"
            aria-label="Provider type"
            className="inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200/80 shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={providerType === 'openai'}
              onClick={() => onProviderTypeChange('openai')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-all cursor-pointer ${
                providerType === 'openai'
                  ? 'bg-white text-slate-950 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              OpenAI-Compatible API
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={providerType === 'code'}
              onClick={() => onProviderTypeChange('code')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-all cursor-pointer ${
                providerType === 'code'
                  ? 'bg-white text-slate-950 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              Custom Provider (AI Adapter)
            </button>
          </div>
        </div>

        {providerType === 'openai' ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {PROVIDER_TEMPLATES.map((tpl) => {
              const isSelected = label === tpl.label && baseUrl === tpl.baseUrl;
              return (
                <button
                  key={tpl.label}
                  type="button"
                  onClick={() => {
                    onLabelChange(tpl.label);
                    onBaseUrlChange(tpl.baseUrl);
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
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-slate-500 mr-1">Quick examples:</span>
            {['Anthropic Claude API', 'Mistral AI SDK', 'Cohere Chat v2 API', 'Google GenAI SDK'].map(
              (example) => (
                <button
                  key={example}
                  type="button"
                  onClick={() => {
                    onProviderDescriptionChange(example);
                    if (!label.trim()) onLabelChange(example);
                  }}
                  className="px-2.5 py-1 text-xs font-medium rounded-lg border text-slate-700 bg-slate-50 border-slate-200/80 hover:bg-slate-100 transition-colors whitespace-nowrap cursor-pointer"
                >
                  {example}
                </button>
              )
            )}
          </div>
        )}
      </div>

      <form onSubmit={onSubmit} className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="space-y-1.5">
          <label htmlFor="provider-label" className="block text-xs font-medium text-slate-700">
            Provider Label
          </label>
          <input
            id="provider-label"
            type="text"
            required
            value={label}
            onChange={(e) => onLabelChange(e.target.value)}
            placeholder={
              providerType === 'code' ? 'e.g. Anthropic Claude Adapter' : 'e.g. Groq Primary Pool'
            }
            className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 focus:bg-white transition-all"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="provider-baseurl" className="block text-xs font-medium text-slate-700">
            {providerType === 'code'
              ? 'Optional Base URL (auto-detected if blank)'
              : 'OpenAI-Compatible Base URL (HTTPS)'}
          </label>
          <input
            id="provider-baseurl"
            type="url"
            required={providerType === 'openai'}
            value={baseUrl}
            onChange={(e) => onBaseUrlChange(e.target.value)}
            placeholder={
              providerType === 'code'
                ? 'Optional: https://api.example.com/v1'
                : 'https://api.openai.com/v1'
            }
            className="w-full px-3.5 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 focus:bg-white transition-all"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="provider-apikey" className="block text-xs font-medium text-slate-700">
            {providerType === 'code'
              ? 'API Key (optional, injected securely in RAM)'
              : 'API Key (Encrypted with AES-256-GCM)'}
          </label>
          <input
            id="provider-apikey"
            type="password"
            required={providerType === 'openai'}
            autoComplete="off"
            value={apiKey}
            onChange={(e) => onApiKeyChange(e.target.value)}
            placeholder={providerType === 'code' ? 'Optional secret (sk-... / AIza...)' : 'sk-...'}
            className="w-full px-3.5 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 focus:bg-white transition-all"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="provider-models" className="block text-xs font-medium text-slate-700">
            {providerType === 'code'
              ? 'Supported Model IDs (optional — auto-suggested)'
              : 'Additional Model IDs (optional, comma-separated)'}
          </label>
          <input
            id="provider-models"
            type="text"
            required={providerType === 'code' && adapterGenerated && adapterSuggestedModels.length === 0}
            value={manualModels}
            onChange={(e) => onManualModelsChange(e.target.value)}
            placeholder={
              providerType === 'code'
                ? 'e.g. claude-sonnet-4-5, mistral-large-latest'
                : 'gpt-4o, llama-3.3-70b-versatile'
            }
            className="w-full px-3.5 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 focus:bg-white transition-all"
          />
        </div>

        {providerType === 'code' && (
          <div className="md:col-span-2 space-y-4 bg-slate-50/80 border border-slate-200/80 rounded-xl p-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <label
                  htmlFor="provider-ai-description"
                  className="block text-xs font-semibold text-slate-900"
                >
                  Which API provider is this?
                </label>
                <p className="text-[11px] text-slate-500">
                  No coding required — Gemini (gemini-3.5-flash-lite) searches DuckDuckGo and crawls
                  docs with Playwright to build the adapter automatically using any needed NPM
                  modules.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-emerald-700 shrink-0">
                <Globe className="w-3.5 h-3.5" />
                DuckDuckGo · Playwright · All NPM
              </span>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                id="provider-ai-description"
                type="text"
                value={providerDescription}
                onChange={(e) => onProviderDescriptionChange(e.target.value)}
                placeholder="e.g. Anthropic Claude Messages API, Cohere Chat v2, Replicate, or paste docs URL..."
                className="flex-1 px-3.5 py-2.5 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 transition-all"
              />
              <button
                type="button"
                onClick={onGenerateAdapter}
                disabled={generatingAdapter || providerDescription.trim().length < 2}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-950 rounded-xl hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {generatingAdapter ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Searching &amp; Building...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    {adapterGenerated ? 'Regenerate Adapter' : 'Generate Adapter'}
                  </>
                )}
              </button>
            </div>

            {adapterGenerated && (
              <div className="bg-white border border-slate-200/90 rounded-xl p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-emerald-800">
                    Adapter ready &amp; validated
                  </span>
                  <span className="text-[11px] font-mono text-slate-500">
                    NPM modules:{' '}
                    {adapterPackages.length > 0 ? adapterPackages.join(', ') : 'Built-in $fetch'}
                  </span>
                </div>
                {adapterSummary && (
                  <p className="text-xs text-slate-600 leading-relaxed">{adapterSummary}</p>
                )}
                {adapterSuggestedModels.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-500">Suggested models:</span>
                    {adapterSuggestedModels.slice(0, 6).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          const existing = manualModels
                            .split(/[\n,]+/)
                            .map((s) => s.trim())
                            .filter(Boolean);
                          if (!existing.includes(m)) {
                            onManualModelsChange([...existing, m].join(', '));
                          }
                        }}
                        className="px-2 py-0.5 text-[11px] font-mono text-blue-700 bg-blue-50 border border-blue-200/70 rounded-md hover:bg-blue-100 transition-colors cursor-pointer"
                      >
                        + {m}
                      </button>
                    ))}
                  </div>
                )}
                {adapterSources.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <span className="text-[11px] text-slate-500">Web sources:</span>
                    {adapterSources.slice(0, 4).map((src) => (
                      <a
                        key={src.url}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-blue-600 hover:text-blue-800 underline underline-offset-2"
                      >
                        {src.title || new URL(src.url).hostname}
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="pt-1 border-t border-slate-200/70">
              <button
                type="button"
                onClick={onToggleAdapterExpanded}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-950 transition-colors cursor-pointer"
              >
                <Code2 className="w-3.5 h-3.5" />
                {adapterExpanded
                  ? 'Hide generated JavaScript code'
                  : 'Advanced: View or edit generated JavaScript code'}
                {adapterExpanded ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>

              <AnimatePresence initial={false}>
                {adapterExpanded && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.2 }}
                    className="overflow-hidden pt-3 space-y-3"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-medium text-slate-500 mr-1">
                        Starter templates:
                      </span>
                      {CODE_ADAPTER_TEMPLATES.map((tpl) => (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => {
                            onAdapterCodeChange(tpl.code);
                            if (!label.trim()) onLabelChange(`${tpl.label} Adapter`);
                          }}
                          title={tpl.description}
                          className="px-2 py-0.5 text-[11px] font-medium rounded-md border text-slate-700 bg-white border-slate-200 hover:bg-slate-100 transition-colors cursor-pointer"
                        >
                          {tpl.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-slate-500 mr-0.5">Insert placeholder:</span>
                      {CODE_PLACEHOLDERS.map((ph) => (
                        <button
                          key={ph.name}
                          type="button"
                          onClick={() => onInsertPlaceholder(ph.name)}
                          title={`${ph.description} — e.g. ${ph.example}`}
                          className="px-2 py-0.5 text-[11px] font-mono text-blue-700 bg-white border border-blue-200/80 rounded-md hover:bg-blue-50 transition-colors cursor-pointer"
                        >
                          {ph.name}
                        </button>
                      ))}
                    </div>

                    <CodeAdapterEditor
                      ref={codeEditorRef}
                      id="provider-adapter-code"
                      ariaLabel="Custom adapter JavaScript editor"
                      value={adapterCode}
                      onChange={onAdapterCodeChange}
                      height={260}
                    />

                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      Any valid NPM registry package can be imported (installed automatically in an
                      isolated server cache on first run). Return a string, OpenAI chat JSON, an
                      async iterable stream, or a{' '}
                      <code className="font-mono text-slate-700">Response</code> from{' '}
                      <code className="font-mono text-slate-700">$fetch</code>.
                    </p>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        )}

        <div className="md:col-span-2 bg-slate-50/80 border border-slate-200/80 rounded-xl p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
              <input
                id="provider-ratelimit-enabled"
                type="checkbox"
                checked={customRateLimitEnabled}
                onChange={(e) => onCustomRateLimitEnabledChange(e.target.checked)}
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
                  onChange={(e) => onRateLimitCountChange(e.target.value)}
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
                  onChange={(e) => onRateLimitUnitChange(e.target.value as RateLimitUnit)}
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
              Leave unchecked to use the provider&apos;s native rate limit automatically, discovered
              and adapted via exponential backoff on upstream HTTP 429 responses.
            </p>
          )}
        </div>

        <div className="md:col-span-2 space-y-4 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-col gap-2.5 text-xs text-slate-700">
              {providerType === 'openai' && (
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoDiscover}
                    onChange={(e) => onAutoDiscoverChange(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  Auto-discover models via <code className="font-mono">/models</code>
                </label>
              )}
              <div className="flex flex-wrap items-center gap-1.5">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={tosAccepted}
                    onChange={(e) => onTosAcceptedChange(e.target.checked)}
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
              disabled={submitting || generatingAdapter || !tosAccepted}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-xl hover:bg-blue-700 disabled:opacity-50 shadow-[0_6px_16px_-6px_rgba(37,99,235,0.65)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {submitting
                ? 'Encrypting & Validating...'
                : generatingAdapter
                  ? 'Generating Adapter...'
                  : 'Encrypt & Save Provider'}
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
  );
}
