'use client';

import React, { useRef, useState } from 'react';
import { AlertTriangle, ShieldCheck } from 'lucide-react';
import {
  createProviderAction,
  deleteProviderAction,
  probeProviderAction,
  updateProviderAction,
} from '@/app/actions/vault';
import { useAuth } from './AuthContext';
import type { CodeAdapterEditorHandle } from './CodeAdapterEditor';
import AddProviderForm from './vault/AddProviderForm';
import ProviderCard from './vault/ProviderCard';
import VaultAuthGate from './vault/VaultAuthGate';
import type { GroundedSource } from '@/lib/provider-adapter-generator';
import type { OwnerProviderView, ProviderType, RateLimitUnit } from '@/lib/types';
import { parseRateLimitInput } from '@/lib/vault-helpers';

interface KeyVaultViewProps {
  providers: OwnerProviderView[];
  encryptionPersistent: boolean;
  onRefresh: () => Promise<void>;
  onOpenTos: () => void;
}

interface GenerateAdapterApiResponse {
  ok?: boolean;
  code?: string;
  packages?: string[];
  suggestedModels?: string[];
  baseUrl?: string;
  summary?: string;
  sources?: GroundedSource[];
  error?: string;
}

export default function KeyVaultView({
  providers,
  encryptionPersistent,
  onRefresh,
  onOpenTos,
}: KeyVaultViewProps) {
  const { user, loading: authLoading, signingIn, authError, signInWithGoogle, getIdToken } =
    useAuth();

  const [providerType, setProviderType] = useState<ProviderType>('openai');
  const [label, setLabel] = useState('');
  const [baseUrl, setBaseUrl] = useState('https://openrouter.ai/api/v1');
  const [apiKey, setApiKey] = useState('');
  const [providerDescription, setProviderDescription] = useState('');
  const [adapterCode, setAdapterCode] = useState('');
  const [adapterGenerated, setAdapterGenerated] = useState(false);
  const [adapterSummary, setAdapterSummary] = useState<string | null>(null);
  const [adapterPackages, setAdapterPackages] = useState<string[]>([]);
  const [adapterSources, setAdapterSources] = useState<GroundedSource[]>([]);
  const [adapterSuggestedModels, setAdapterSuggestedModels] = useState<string[]>([]);
  const [adapterExpanded, setAdapterExpanded] = useState(false);
  const [generatingAdapter, setGeneratingAdapter] = useState(false);
  const [manualModels, setManualModels] = useState('');
  const [autoDiscover, setAutoDiscover] = useState(true);
  const [customRateLimitEnabled, setCustomRateLimitEnabled] = useState(false);
  const [rateLimitCount, setRateLimitCount] = useState('60');
  const [rateLimitUnit, setRateLimitUnit] = useState<RateLimitUnit>('minute');
  const [tosAccepted, setTosAccepted] = useState(false);
  const codeEditorRef = useRef<CodeAdapterEditorHandle | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [rotateKeyValue, setRotateKeyValue] = useState('');
  const [codeEditingId, setCodeEditingId] = useState<string | null>(null);
  const [editCodeValue, setEditCodeValue] = useState('');
  const [editProviderDesc, setEditProviderDesc] = useState('');
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
  const [rateEditingId, setRateEditingId] = useState<string | null>(null);
  const [editRateEnabled, setEditRateEnabled] = useState(false);
  const [editRateCount, setEditRateCount] = useState('60');
  const [editRateUnit, setEditRateUnit] = useState<RateLimitUnit>('minute');

  const insertPlaceholder = (token: string) => {
    if (codeEditorRef.current) {
      codeEditorRef.current.insertText(token);
      return;
    }
    setAdapterCode((prev) => `${prev}${prev.endsWith(' ') || prev.endsWith('\n') ? '' : ' '}${token}`);
  };

  const handleProviderTypeChange = (nextType: ProviderType) => {
    setProviderType(nextType);
    if (nextType === 'openai' && !baseUrl) {
      setBaseUrl('https://openrouter.ai/api/v1');
    } else if (nextType === 'code') {
      setBaseUrl('');
    }
    setFormError(null);
  };

  const requestGeneratedAdapter = async (
    token: string,
    description: string,
    targetBaseUrl?: string,
    targetModels?: string[]
  ): Promise<GenerateAdapterApiResponse> => {
    const res = await fetch('/api/providers/generate-adapter', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        providerDescription: description,
        baseUrl: targetBaseUrl?.trim() || undefined,
        models: targetModels && targetModels.length > 0 ? targetModels : undefined,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as GenerateAdapterApiResponse;
    if (!res.ok || !data.ok || !data.code) {
      return {
        ok: false,
        error: data.error || `Adapter generation failed (HTTP ${res.status}).`,
      };
    }
    return data;
  };

  const handleGenerateAdapter = async (): Promise<GenerateAdapterApiResponse | null> => {
    setFormError(null);
    setFormSuccess(null);

    if (!user) {
      setFormError('Please sign in with Google before generating a provider adapter.');
      return null;
    }
    if (providerDescription.trim().length < 2) {
      setFormError('Please describe which API provider you want to connect.');
      return null;
    }

    const token = await getIdToken();
    if (!token) {
      setFormError('Unable to obtain Google authentication token.');
      return null;
    }

    const modelsList = manualModels
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    setGeneratingAdapter(true);
    try {
      const data = await requestGeneratedAdapter(
        token,
        providerDescription,
        baseUrl,
        modelsList
      );
      if (!data.ok || !data.code) {
        setFormError(data.error || 'Could not generate adapter code.');
        return null;
      }

      setAdapterCode(data.code);
      setAdapterGenerated(true);
      setAdapterSummary(data.summary ?? null);
      setAdapterPackages(Array.isArray(data.packages) ? data.packages : []);
      setAdapterSources(Array.isArray(data.sources) ? data.sources : []);
      const suggested = Array.isArray(data.suggestedModels) ? data.suggestedModels : [];
      setAdapterSuggestedModels(suggested);

      if (!label.trim()) {
        setLabel(providerDescription.trim().slice(0, 60));
      }
      if (!baseUrl.trim() && data.baseUrl) {
        setBaseUrl(data.baseUrl);
      }
      if (!manualModels.trim() && suggested.length > 0) {
        setManualModels(suggested.slice(0, 5).join(', '));
      }
      return data;
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to generate adapter.');
      return null;
    } finally {
      setGeneratingAdapter(false);
    }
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

    const parsedLimit = parseRateLimitInput(customRateLimitEnabled, rateLimitCount, rateLimitUnit);
    if (!parsedLimit.ok) {
      setFormError(parsedLimit.error);
      return;
    }

    let effectiveCode = adapterCode;
    let effectiveBaseUrl = baseUrl;
    let effectiveModels = manualModels
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    // For non-technical users: auto-generate the adapter when they just typed the provider name
    if (providerType === 'code' && !effectiveCode.trim()) {
      if (providerDescription.trim().length < 2) {
        setFormError('Describe which API provider you want to add (or click Generate Adapter).');
        return;
      }
      const generated = await handleGenerateAdapter();
      if (!generated?.ok || !generated.code) return;
      effectiveCode = generated.code;
      if (!effectiveBaseUrl.trim() && generated.baseUrl) {
        effectiveBaseUrl = generated.baseUrl;
      }
      if (effectiveModels.length === 0 && generated.suggestedModels?.length) {
        effectiveModels = generated.suggestedModels.slice(0, 5);
      }
    }

    if (providerType === 'code' && effectiveModels.length === 0) {
      setFormError('Provide at least one supported model ID (or click Generate Adapter to auto-suggest models).');
      return;
    }

    setSubmitting(true);
    try {
      const result = await createProviderAction(token, {
        label,
        providerType,
        baseUrl: providerType === 'code' ? effectiveBaseUrl.trim() || undefined : effectiveBaseUrl,
        apiKey,
        adapterCode: providerType === 'code' ? effectiveCode : undefined,
        models: effectiveModels,
        autoDiscover: providerType === 'code' ? false : autoDiscover,
        tosAccepted,
        rateLimitCount: parsedLimit.count,
        rateLimitUnit: parsedLimit.unit,
      });

      if (!result.ok) {
        setFormError(result.error || `Failed to save provider (HTTP ${result.status}).`);
        return;
      }

      setLabel('');
      setApiKey('');
      setProviderDescription('');
      setAdapterCode('');
      setAdapterGenerated(false);
      setAdapterSummary(null);
      setAdapterPackages([]);
      setAdapterSources([]);
      setAdapterSuggestedModels([]);
      setAdapterExpanded(false);
      setManualModels('');
      setCustomRateLimitEnabled(false);
      setRateLimitCount('60');
      setRateLimitUnit('minute');
      setFormSuccess(
        providerType === 'code'
          ? `Encrypted and added AI adapter "${result.provider.label}" for ${result.provider.models.length} model(s).`
          : `Encrypted and added "${result.provider.label}" with ${result.provider.models.length} discovered models.`
      );
      await onRefresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save provider.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveCode = async (id: string) => {
    if (!editCodeValue.trim()) return;
    const token = await getIdToken();
    if (!token) return;
    setFormError(null);
    setBusyId(id);
    try {
      const result = await updateProviderAction(token, id, {
        adapterCode: editCodeValue,
        status: 'healthy',
      });
      if (result.ok) {
        setCodeEditingId(null);
        setEditCodeValue('');
        setEditProviderDesc('');
        setFormSuccess(`Updated and re-encrypted adapter for "${result.provider.label}".`);
        await onRefresh();
      } else {
        setFormError(result.error);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleRegenerateCodeForProvider = async (provider: OwnerProviderView) => {
    const desc = editProviderDesc.trim() || provider.label;
    const token = await getIdToken();
    if (!token) return;
    setFormError(null);
    setRegeneratingId(provider.id);
    try {
      const data = await requestGeneratedAdapter(
        token,
        desc,
        provider.baseUrl,
        provider.models
      );
      if (!data.ok || !data.code) {
        setFormError(data.error || 'Could not regenerate adapter code.');
        return;
      }
      setEditCodeValue(data.code);
      setFormSuccess(`Regenerated adapter for "${provider.label}" — click Save Adapter to apply.`);
    } finally {
      setRegeneratingId(null);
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
    const parsedLimit = parseRateLimitInput(editRateEnabled, editRateCount, editRateUnit);
    if (!parsedLimit.ok) {
      setFormError(parsedLimit.error);
      return;
    }

    const token = await getIdToken();
    if (!token) return;
    setFormError(null);
    setBusyId(id);
    try {
      const result = await updateProviderAction(token, id, {
        rateLimitCount: parsedLimit.count,
        rateLimitUnit: parsedLimit.unit,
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
            Contribute an OpenAI-compatible API key and Base URL, or simply tell us which API
            provider you use and Gemini uses DuckDuckGo search and Playwright crawling to generate a
            JavaScript adapter using any needed NPM packages and placeholders like{' '}
            <code className="font-mono text-slate-800">$model</code>,{' '}
            <code className="font-mono text-slate-800">$prompt</code>,{' '}
            <code className="font-mono text-slate-800">$input</code>, and{' '}
            <code className="font-mono text-slate-800">$tools</code>. All keys and adapter code are
            encrypted server-side with AES-256-GCM.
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

      {authLoading ? (
        <div className="bg-white border border-slate-200/90 rounded-2xl p-8 text-sm text-slate-500 shadow-2xs">
          Checking authentication state...
        </div>
      ) : !user ? (
        <VaultAuthGate
          signingIn={signingIn}
          authError={authError}
          onSignInWithGoogle={() => void signInWithGoogle()}
          onOpenTos={onOpenTos}
        />
      ) : (
        <AddProviderForm
          providerType={providerType}
          label={label}
          baseUrl={baseUrl}
          apiKey={apiKey}
          providerDescription={providerDescription}
          adapterCode={adapterCode}
          adapterGenerated={adapterGenerated}
          adapterSummary={adapterSummary}
          adapterPackages={adapterPackages}
          adapterSources={adapterSources}
          adapterSuggestedModels={adapterSuggestedModels}
          adapterExpanded={adapterExpanded}
          generatingAdapter={generatingAdapter}
          manualModels={manualModels}
          autoDiscover={autoDiscover}
          customRateLimitEnabled={customRateLimitEnabled}
          rateLimitCount={rateLimitCount}
          rateLimitUnit={rateLimitUnit}
          tosAccepted={tosAccepted}
          submitting={submitting}
          formError={formError}
          formSuccess={formSuccess}
          codeEditorRef={codeEditorRef}
          onProviderTypeChange={handleProviderTypeChange}
          onLabelChange={setLabel}
          onBaseUrlChange={setBaseUrl}
          onApiKeyChange={setApiKey}
          onProviderDescriptionChange={(val) => {
            setProviderDescription(val);
            if (adapterGenerated) {
              setAdapterGenerated(false);
            }
          }}
          onAdapterCodeChange={(val) => {
            setAdapterCode(val);
            if (val.trim().length >= 10) {
              setAdapterGenerated(true);
            }
          }}
          onToggleAdapterExpanded={() => setAdapterExpanded((prev) => !prev)}
          onGenerateAdapter={() => void handleGenerateAdapter()}
          onManualModelsChange={setManualModels}
          onAutoDiscoverChange={setAutoDiscover}
          onCustomRateLimitEnabledChange={setCustomRateLimitEnabled}
          onRateLimitCountChange={setRateLimitCount}
          onRateLimitUnitChange={setRateLimitUnit}
          onTosAcceptedChange={setTosAccepted}
          onInsertPlaceholder={insertPlaceholder}
          onOpenTos={onOpenTos}
          onSubmit={handleSubmit}
        />
      )}

      {user && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-slate-950">Your Contributed Keys</h2>
          <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-2xs">
            {providers.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                You have not contributed any API keys yet. Use the form above to add one.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {providers.map((p, index) => (
                  <ProviderCard
                    key={p.id}
                    provider={p}
                    index={index}
                    busyId={busyId}
                    editingId={editingId}
                    rotateKeyValue={rotateKeyValue}
                    codeEditingId={codeEditingId}
                    editCodeValue={editCodeValue}
                    editProviderDesc={editProviderDesc}
                    regeneratingId={regeneratingId}
                    rateEditingId={rateEditingId}
                    editRateEnabled={editRateEnabled}
                    editRateCount={editRateCount}
                    editRateUnit={editRateUnit}
                    onStartRotateKey={(target) => {
                      setRateEditingId(null);
                      setCodeEditingId(null);
                      setEditingId(target.id);
                      setRotateKeyValue('');
                    }}
                    onCancelRotateKey={() => {
                      setEditingId(null);
                      setRotateKeyValue('');
                    }}
                    onRotateKeyValueChange={setRotateKeyValue}
                    onSaveRotateKey={(id) => void handleRotateKey(id)}
                    onStartEditCode={(target) => {
                      setEditingId(null);
                      setRateEditingId(null);
                      setCodeEditingId(target.id);
                      setEditCodeValue('');
                      setEditProviderDesc(target.label);
                    }}
                    onCancelEditCode={() => {
                      setCodeEditingId(null);
                      setEditCodeValue('');
                      setEditProviderDesc('');
                    }}
                    onEditCodeValueChange={setEditCodeValue}
                    onEditProviderDescChange={setEditProviderDesc}
                    onRegenerateCode={(target) => void handleRegenerateCodeForProvider(target)}
                    onSaveCode={(id) => void handleSaveCode(id)}
                    onStartEditRate={(target) => {
                      setEditingId(null);
                      setCodeEditingId(null);
                      setRateEditingId(target.id);
                      setEditRateEnabled(target.rateLimitCount !== null);
                      setEditRateCount(
                        target.rateLimitCount !== null ? String(target.rateLimitCount) : '60'
                      );
                      setEditRateUnit(target.rateLimitUnit ?? 'minute');
                    }}
                    onCancelEditRate={() => setRateEditingId(null)}
                    onEditRateEnabledChange={setEditRateEnabled}
                    onEditRateCountChange={setEditRateCount}
                    onEditRateUnitChange={setEditRateUnit}
                    onSaveRateLimit={(id) => void handleSaveRateLimit(id)}
                    onProbe={(id) => void handleProbe(id)}
                    onToggleDisabled={(target) => void handleToggleDisabled(target)}
                    onDelete={(id) => void handleDelete(id)}
                  />
                ))}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
