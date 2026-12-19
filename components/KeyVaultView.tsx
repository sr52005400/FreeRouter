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
import { CODE_ADAPTER_TEMPLATES } from '@/lib/code-adapter-meta';
import type { OwnerProviderView, ProviderType, RateLimitUnit } from '@/lib/types';
import { parseRateLimitInput } from '@/lib/vault-helpers';

interface KeyVaultViewProps {
  providers: OwnerProviderView[];
  encryptionPersistent: boolean;
  onRefresh: () => Promise<void>;
  onOpenTos: () => void;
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
  const [adapterCode, setAdapterCode] = useState(CODE_ADAPTER_TEMPLATES[0].code);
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

    setSubmitting(true);
    try {
      const modelsList = manualModels
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean);

      const result = await createProviderAction(token, {
        label,
        providerType,
        baseUrl: providerType === 'code' ? baseUrl.trim() || undefined : baseUrl,
        apiKey,
        adapterCode: providerType === 'code' ? adapterCode : undefined,
        models: modelsList,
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
      setManualModels('');
      setCustomRateLimitEnabled(false);
      setRateLimitCount('60');
      setRateLimitUnit('minute');
      setFormSuccess(
        providerType === 'code'
          ? `Encrypted and added code adapter "${result.provider.label}" for ${result.provider.models.length} model(s).`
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
        setFormSuccess(`Updated and re-encrypted adapter code for "${result.provider.label}".`);
        await onRefresh();
      } else {
        setFormError(result.error);
      }
    } finally {
      setBusyId(null);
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
            Contribute an OpenAI-compatible API key and Base URL, or register a custom NPM-based
            JavaScript adapter using placeholders like{' '}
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
          adapterCode={adapterCode}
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
          onAdapterCodeChange={setAdapterCode}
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
                    }}
                    onCancelEditCode={() => {
                      setCodeEditingId(null);
                      setEditCodeValue('');
                    }}
                    onEditCodeValueChange={setEditCodeValue}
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
