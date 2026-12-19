import { isPersistentEncryptionKeyConfigured } from './crypto';
import {
  createProvider,
  deleteProvider,
  getPoolStats,
  getProviderForOwner,
  getProviderOwnerAndSecret,
  getProviderOwnerMetadata,
  listProvidersForOwner,
  listRecentLogs,
  recordProviderFailure,
  recordProviderSuccess,
  updateProvider,
} from './db';
import type { VerifiedUser } from './firebase-admin';
import { parseRetryAfterSeconds, type ProviderStatus } from './router-selector';
import {
  CURRENT_TOS_VERSION,
  checkRateLimit,
  containsControlChars,
  isValidProviderId,
  readResponseTextLimited,
  sanitizeUpstreamError,
} from './security';
import {
  CODE_DEFAULT_BASE_URL,
  CODE_NO_KEY_SENTINEL,
  validateCodeAdapterSource,
} from './code-adapter';
import type { OwnerProviderView, ProviderType, RateLimitUnit, VaultPayload } from './types';
import { assertSafeOutboundUrl, buildUpstreamEndpoint } from './url-safety';

export type VaultServiceResult<T> =
  | ({ ok: true; status: number } & T)
  | { ok: false; status: number; error: string };

export interface CreateVaultProviderInput {
  label: string;
  baseUrl?: string;
  apiKey?: string;
  providerType?: ProviderType;
  adapterCode?: string;
  models?: string[];
  autoDiscover?: boolean;
  tosAccepted: boolean;
  rateLimitCount?: number | null;
  rateLimitUnit?: RateLimitUnit | null;
}

export interface UpdateVaultProviderInput {
  label?: string;
  baseUrl?: string;
  apiKey?: string;
  adapterCode?: string;
  models?: string[];
  status?: 'healthy' | 'disabled';
  rateLimitCount?: number | null;
  rateLimitUnit?: RateLimitUnit | null;
}

function validateRateLimitInput(
  rateLimitCount: unknown,
  rateLimitUnit: unknown
):
  | { ok: true; provided: false }
  | { ok: true; provided: true; rateLimitCount: number | null; rateLimitUnit: RateLimitUnit | null }
  | { ok: false; error: string } {
  if (rateLimitCount === undefined && rateLimitUnit === undefined) {
    return { ok: true, provided: false };
  }

  if (rateLimitCount === null || rateLimitCount === undefined) {
    return { ok: true, provided: true, rateLimitCount: null, rateLimitUnit: null };
  }

  if (
    typeof rateLimitCount !== 'number' ||
    !Number.isInteger(rateLimitCount) ||
    rateLimitCount < 0 ||
    rateLimitCount > 10_000_000
  ) {
    return {
      ok: false,
      error: 'Rate limit count must be a whole number between 0 (unlimited) and 10,000,000.',
    };
  }

  const validUnit =
    rateLimitUnit === 'second' || rateLimitUnit === 'minute' || rateLimitUnit === 'day'
      ? rateLimitUnit
      : null;

  if (rateLimitCount === 0) {
    return { ok: true, provided: true, rateLimitCount: 0, rateLimitUnit: validUnit };
  }

  if (!validUnit) {
    return {
      ok: false,
      error: 'Rate limit unit must be "second", "minute", or "day".',
    };
  }

  return { ok: true, provided: true, rateLimitCount, rateLimitUnit: validUnit };
}

async function probeUpstreamModels(
  baseUrl: string,
  apiKey: string
): Promise<{
  ok: boolean;
  authRejected: boolean;
  statusCode: number | null;
  latencyMs: number;
  discoveredModels: string[];
  errorMessage: string | null;
}> {
  const startedAt = Date.now();
  const safeCheck = await assertSafeOutboundUrl(baseUrl);
  if (!safeCheck.ok) {
    return {
      ok: false,
      authRejected: false,
      statusCode: null,
      latencyMs: Date.now() - startedAt,
      discoveredModels: [],
      errorMessage: safeCheck.error,
    };
  }

  const modelsUrl = buildUpstreamEndpoint(safeCheck.baseUrl, '/models');

  try {
    const res = await fetch(modelsUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(10000),
    });

    const latencyMs = Date.now() - startedAt;

    if (res.status >= 300 && res.status < 400) {
      return {
        ok: false,
        authRejected: false,
        statusCode: res.status,
        latencyMs,
        discoveredModels: [],
        errorMessage: 'Upstream /models returned a redirect, which is blocked for credential safety.',
      };
    }

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        authRejected: true,
        statusCode: res.status,
        latencyMs,
        discoveredModels: [],
        errorMessage: `Upstream provider rejected the API key (HTTP ${res.status}).`,
      };
    }

    if (!res.ok) {
      const errRead = await readResponseTextLimited(res, 16 * 1024);
      const errMsg = errRead.ok
        ? sanitizeUpstreamError(res.status, errRead.text)
        : `Model discovery endpoint returned HTTP ${res.status}.`;
      return {
        ok: false,
        authRejected: false,
        statusCode: res.status,
        latencyMs,
        discoveredModels: [],
        errorMessage: errMsg,
      };
    }

    const bodyRead = await readResponseTextLimited(res, 2 * 1024 * 1024);
    if (!bodyRead.ok) {
      return {
        ok: false,
        authRejected: false,
        statusCode: res.status,
        latencyMs,
        discoveredModels: [],
        errorMessage: bodyRead.error,
      };
    }

    const payload = JSON.parse(bodyRead.text) as { data?: Array<{ id?: string }> };
    const discoveredModels = Array.isArray(payload?.data)
      ? payload.data
          .map((item) => (typeof item?.id === 'string' ? item.id.trim() : ''))
          .filter((id) => id.length > 0 && id.length <= 200 && !containsControlChars(id))
          .slice(0, 250)
      : [];

    return {
      ok: true,
      authRejected: false,
      statusCode: res.status,
      latencyMs,
      discoveredModels,
      errorMessage: null,
    };
  } catch (err) {
    const rawMsg =
      err instanceof Error ? err.message : 'Unable to reach upstream /models endpoint.';
    return {
      ok: false,
      authRejected: false,
      statusCode: null,
      latencyMs: Date.now() - startedAt,
      discoveredModels: [],
      errorMessage: sanitizeUpstreamError(502, rawMsg),
    };
  }
}

export async function getVaultStateForUser(
  user: VerifiedUser | null
): Promise<VaultPayload> {
  const [providers, stats, logs] = await Promise.all([
    user ? listProvidersForOwner(user.uid) : Promise.resolve([]),
    getPoolStats(),
    listRecentLogs(20),
  ]);

  return {
    providers,
    stats,
    logs,
    encryptionPersistent: isPersistentEncryptionKeyConfigured(),
  };
}

export async function createVaultProvider(
  user: VerifiedUser | null,
  clientIp: string,
  input: CreateVaultProviderInput
): Promise<VaultServiceResult<{ provider: OwnerProviderView }>> {
  if (!user) {
    return {
      ok: false,
      status: 401,
      error: 'Google authentication is required to contribute an API key.',
    };
  }
  if (!user.emailVerified || !user.email) {
    return {
      ok: false,
      status: 403,
      error: 'A verified Google email account is required.',
    };
  }

  const rate = checkRateLimit('providers-write', `${user.uid}:${clientIp}`, 30, 60_000);
  if (!rate.allowed) {
    return {
      ok: false,
      status: 429,
      error: 'Too many vault modifications. Please retry shortly.',
    };
  }

  if (input?.tosAccepted !== true) {
    return {
      ok: false,
      status: 400,
      error: 'You must accept the Terms of Service & Trust Guarantees before sharing an API key.',
    };
  }

  const label = typeof input.label === 'string' ? input.label.trim() : '';
  if (label.length < 2 || label.length > 80 || containsControlChars(label)) {
    return {
      ok: false,
      status: 400,
      error: 'Provider label must be between 2 and 80 printable characters.',
    };
  }

  const providerType: ProviderType = input.providerType === 'code' ? 'code' : 'openai';
  const manualModels = Array.isArray(input.models)
    ? input.models
        .filter((m): m is string => typeof m === 'string')
        .map((m) => m.trim())
        .filter((m) => m.length > 0 && m.length <= 200 && !containsControlChars(m))
        .slice(0, 250)
    : [];

  const rateConfig = validateRateLimitInput(input.rateLimitCount, input.rateLimitUnit);
  if (!rateConfig.ok) {
    return { ok: false, status: 400, error: rateConfig.error };
  }

  if (providerType === 'code') {
    const codeCheck = validateCodeAdapterSource(input.adapterCode);
    if (!codeCheck.ok) {
      return { ok: false, status: 400, error: codeCheck.error };
    }

    if (manualModels.length === 0) {
      return {
        ok: false,
        status: 400,
        error: 'Provide at least one supported model ID for code adapter providers.',
      };
    }

    const rawBaseUrl = typeof input.baseUrl === 'string' ? input.baseUrl.trim() : '';
    let resolvedBaseUrl = CODE_DEFAULT_BASE_URL;
    if (rawBaseUrl) {
      const urlValidation = await assertSafeOutboundUrl(rawBaseUrl);
      if (!urlValidation.ok) {
        return { ok: false, status: 400, error: urlValidation.error };
      }
      resolvedBaseUrl = urlValidation.baseUrl;
    }

    const rawKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
    let storedApiKey = CODE_NO_KEY_SENTINEL;
    if (rawKey.length > 0) {
      if (rawKey.length < 6 || rawKey.length > 512 || containsControlChars(rawKey)) {
        return {
          ok: false,
          status: 400,
          error: 'API key must be between 6 and 512 valid characters (or left empty).',
        };
      }
      storedApiKey = rawKey;
    }

    try {
      const created = await createProvider({
        ownerUid: user.uid,
        ownerEmail: user.email,
        label,
        baseUrl: resolvedBaseUrl,
        providerType: 'code',
        apiKey: storedApiKey,
        adapterCode: codeCheck.normalizedCode,
        codePackages: codeCheck.packages,
        models: manualModels,
        initialStatus: 'healthy',
        initialLatencyMs: 220,
        lastError: null,
        tosVersion: CURRENT_TOS_VERSION,
        rateLimitCount: rateConfig.provided ? rateConfig.rateLimitCount : null,
        rateLimitUnit: rateConfig.provided ? rateConfig.rateLimitUnit : null,
      });

      return { ok: true, status: 201, provider: created };
    } catch {
      return {
        ok: false,
        status: 503,
        error: 'Database error while saving code adapter provider. Please try again shortly.',
      };
    }
  }

  const rawBaseUrl = typeof input.baseUrl === 'string' ? input.baseUrl.trim() : '';
  const urlValidation = await assertSafeOutboundUrl(rawBaseUrl);
  if (!urlValidation.ok) {
    return { ok: false, status: 400, error: urlValidation.error };
  }

  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
  if (apiKey.length < 6 || apiKey.length > 512 || containsControlChars(apiKey)) {
    return {
      ok: false,
      status: 400,
      error: 'API key must be between 6 and 512 valid characters.',
    };
  }

  const autoDiscover = input.autoDiscover !== false;

  let mergedModels = [...manualModels];
  let initialStatus: 'healthy' | 'degraded' = 'healthy';
  let initialLatencyMs = 220;
  let lastError: string | null = null;

  if (autoDiscover) {
    const probe = await probeUpstreamModels(urlValidation.baseUrl, apiKey);
    if (probe.authRejected) {
      return {
        ok: false,
        status: 400,
        error: probe.errorMessage || 'Upstream rejected API key.',
      };
    }

    initialLatencyMs = Math.max(40, probe.latencyMs);
    if (probe.ok) {
      const combined = new Set([...manualModels, ...probe.discoveredModels]);
      mergedModels = Array.from(combined).slice(0, 250);
    } else if (manualModels.length === 0) {
      return {
        ok: false,
        status: 400,
        error:
          probe.errorMessage ||
          'Could not auto-discover models from /models. Provide at least one supported model ID manually.',
      };
    } else {
      initialStatus = 'degraded';
      lastError = probe.errorMessage;
    }
  } else if (mergedModels.length === 0) {
    return {
      ok: false,
      status: 400,
      error: 'Provide at least one supported model ID or enable /models auto-discovery.',
    };
  }

  try {
    const created = await createProvider({
      ownerUid: user.uid,
      ownerEmail: user.email,
      label,
      baseUrl: urlValidation.baseUrl,
      providerType: 'openai',
      apiKey,
      models: mergedModels,
      initialStatus,
      initialLatencyMs,
      lastError,
      tosVersion: CURRENT_TOS_VERSION,
      rateLimitCount: rateConfig.provided ? rateConfig.rateLimitCount : null,
      rateLimitUnit: rateConfig.provided ? rateConfig.rateLimitUnit : null,
    });

    return { ok: true, status: 201, provider: created };
  } catch {
    return {
      ok: false,
      status: 503,
      error: 'Database error while saving provider. Please try again shortly.',
    };
  }
}

export async function updateVaultProvider(
  user: VerifiedUser | null,
  clientIp: string,
  providerId: string,
  input: UpdateVaultProviderInput
): Promise<VaultServiceResult<{ provider: OwnerProviderView }>> {
  if (!user) {
    return {
      ok: false,
      status: 401,
      error: 'Google authentication is required to modify providers.',
    };
  }
  if (!user.emailVerified) {
    return {
      ok: false,
      status: 403,
      error: 'A verified Google email account is required.',
    };
  }

  const rate = checkRateLimit('providers-write', `${user.uid}:${clientIp}`, 30, 60_000);
  if (!rate.allowed) {
    return {
      ok: false,
      status: 429,
      error: 'Too many vault modifications. Please retry shortly.',
    };
  }

  if (!isValidProviderId(providerId)) {
    return { ok: false, status: 400, error: 'Invalid provider identifier.' };
  }

  let existing: { id: string; ownerUid: string } | null = null;
  try {
    existing = await getProviderOwnerMetadata(providerId);
  } catch {
    return { ok: false, status: 503, error: 'Database temporarily unavailable. Please retry.' };
  }
  if (!existing) {
    return { ok: false, status: 404, error: 'Provider not found.' };
  }
  if (existing.ownerUid !== user.uid) {
    return {
      ok: false,
      status: 403,
      error: 'You can only modify providers that you contributed.',
    };
  }

  const patch: {
    label?: string;
    baseUrl?: string;
    apiKey?: string;
    adapterCode?: string;
    codePackages?: string[];
    models?: string[];
    status?: ProviderStatus;
    rateLimitCount?: number | null;
    rateLimitUnit?: RateLimitUnit | null;
  } = {};

  if (input.label !== undefined) {
    if (
      typeof input.label !== 'string' ||
      input.label.trim().length < 2 ||
      input.label.trim().length > 80 ||
      containsControlChars(input.label.trim())
    ) {
      return { ok: false, status: 400, error: 'Label must be 2–80 printable characters.' };
    }
    patch.label = input.label.trim();
  }

  if (input.baseUrl !== undefined) {
    if (typeof input.baseUrl !== 'string') {
      return { ok: false, status: 400, error: 'Invalid baseUrl.' };
    }
    const urlCheck = await assertSafeOutboundUrl(input.baseUrl);
    if (!urlCheck.ok) {
      return { ok: false, status: 400, error: urlCheck.error };
    }
    patch.baseUrl = urlCheck.baseUrl;
  }

  if (input.apiKey !== undefined && typeof input.apiKey === 'string' && input.apiKey.trim().length > 0) {
    const trimmedKey = input.apiKey.trim();
    if (trimmedKey.length < 6 || trimmedKey.length > 512 || containsControlChars(trimmedKey)) {
      return { ok: false, status: 400, error: 'API key must be 6–512 valid characters.' };
    }
    patch.apiKey = trimmedKey;
  }

  if (input.adapterCode !== undefined && typeof input.adapterCode === 'string' && input.adapterCode.trim().length > 0) {
    const codeCheck = validateCodeAdapterSource(input.adapterCode);
    if (!codeCheck.ok) {
      return { ok: false, status: 400, error: codeCheck.error };
    }
    patch.adapterCode = codeCheck.normalizedCode;
    patch.codePackages = codeCheck.packages;
  }

  if (input.models !== undefined) {
    if (!Array.isArray(input.models)) {
      return { ok: false, status: 400, error: 'models must be an array of strings.' };
    }
    patch.models = input.models
      .filter((m): m is string => typeof m === 'string')
      .map((m) => m.trim())
      .filter((m) => m.length > 0 && m.length <= 200 && !containsControlChars(m))
      .slice(0, 250);
  }

  if (input.status !== undefined) {
    if (input.status !== 'healthy' && input.status !== 'disabled') {
      return { ok: false, status: 400, error: 'Status can only be set to healthy or disabled.' };
    }
    patch.status = input.status;
  }

  const rateConfig = validateRateLimitInput(input.rateLimitCount, input.rateLimitUnit);
  if (!rateConfig.ok) {
    return { ok: false, status: 400, error: rateConfig.error };
  }
  if (rateConfig.provided) {
    patch.rateLimitCount = rateConfig.rateLimitCount;
    patch.rateLimitUnit = rateConfig.rateLimitUnit;
  }

  try {
    const updated = await updateProvider(providerId, user.uid, patch);
    if (!updated) {
      return { ok: false, status: 404, error: 'Update failed.' };
    }

    return { ok: true, status: 200, provider: updated };
  } catch {
    return { ok: false, status: 503, error: 'Database error while updating provider.' };
  }
}

export async function deleteVaultProvider(
  user: VerifiedUser | null,
  clientIp: string,
  providerId: string
): Promise<VaultServiceResult<{ deleted: true; id: string }>> {
  if (!user) {
    return {
      ok: false,
      status: 401,
      error: 'Google authentication is required to delete providers.',
    };
  }
  if (!user.emailVerified) {
    return {
      ok: false,
      status: 403,
      error: 'A verified Google email account is required.',
    };
  }

  const rate = checkRateLimit('providers-write', `${user.uid}:${clientIp}`, 30, 60_000);
  if (!rate.allowed) {
    return {
      ok: false,
      status: 429,
      error: 'Too many vault modifications. Please retry shortly.',
    };
  }

  if (!isValidProviderId(providerId)) {
    return { ok: false, status: 400, error: 'Invalid provider identifier.' };
  }

  try {
    const existing = await getProviderOwnerMetadata(providerId);
    if (!existing) {
      return { ok: false, status: 404, error: 'Provider not found.' };
    }
    if (existing.ownerUid !== user.uid) {
      return {
        ok: false,
        status: 403,
        error: 'You can only delete providers that you contributed.',
      };
    }

    await deleteProvider(providerId, user.uid);
    return { ok: true, status: 200, deleted: true, id: providerId };
  } catch {
    return { ok: false, status: 503, error: 'Database error while deleting provider.' };
  }
}

export async function probeVaultProvider(
  user: VerifiedUser | null,
  clientIp: string,
  providerId: string
): Promise<
  VaultServiceResult<{
    probeOk: boolean;
    latencyMs: number;
    statusCode: number | null;
    discoveredCount?: number;
    errorMessage?: string;
    provider: OwnerProviderView | null;
  }>
> {
  if (!user) {
    return {
      ok: false,
      status: 401,
      error: 'Google authentication is required to probe provider health.',
    };
  }
  if (!user.emailVerified) {
    return {
      ok: false,
      status: 403,
      error: 'A verified Google email account is required.',
    };
  }

  const rate = checkRateLimit('providers-probe', `${user.uid}:${clientIp}`, 20, 60_000);
  if (!rate.allowed) {
    return {
      ok: false,
      status: 429,
      error: 'Too many health probe requests. Please wait before retrying.',
    };
  }

  if (!isValidProviderId(providerId)) {
    return { ok: false, status: 400, error: 'Invalid provider identifier.' };
  }

  let provider: Awaited<ReturnType<typeof getProviderOwnerAndSecret>> = null;
  try {
    provider = await getProviderOwnerAndSecret(providerId);
  } catch {
    return { ok: false, status: 503, error: 'Database error while loading provider.' };
  }
  if (!provider) {
    return { ok: false, status: 404, error: 'Provider not found.' };
  }
  if (provider.ownerUid !== user.uid) {
    return {
      ok: false,
      status: 403,
      error: 'You can only probe providers that you contributed.',
    };
  }

  const startedAt = Date.now();
  if (provider.providerType === 'code') {
    const codeCheck = validateCodeAdapterSource(provider.adapterCode ?? '');
    const latencyMs = Math.max(1, Date.now() - startedAt);
    if (!codeCheck.ok) {
      await recordProviderFailure(providerId, 400, codeCheck.error);
      const updated = await getProviderForOwner(providerId, user.uid);
      return {
        ok: true,
        status: 200,
        probeOk: false,
        latencyMs,
        statusCode: 400,
        errorMessage: codeCheck.error,
        provider: updated,
      };
    }
    await recordProviderSuccess(providerId, latencyMs);
    const updated = await getProviderForOwner(providerId, user.uid);
    return {
      ok: true,
      status: 200,
      probeOk: true,
      latencyMs,
      statusCode: 200,
      discoveredCount: provider.models.length,
      provider: updated,
    };
  }

  const safeCheck = await assertSafeOutboundUrl(provider.baseUrl);
  if (!safeCheck.ok) {
    await recordProviderFailure(providerId, 400, safeCheck.error);
    const updated = await getProviderForOwner(providerId, user.uid);
    return {
      ok: true,
      status: 200,
      probeOk: false,
      latencyMs: Date.now() - startedAt,
      statusCode: 400,
      errorMessage: safeCheck.error,
      provider: updated,
    };
  }

  const modelsUrl = buildUpstreamEndpoint(safeCheck.baseUrl, '/models');

  try {
    const res = await fetch(modelsUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        Authorization: `Bearer ${provider.apiKey}`,
      },
      signal: AbortSignal.timeout(10000),
    });

    const latencyMs = Date.now() - startedAt;

    if (res.status >= 300 && res.status < 400) {
      const redirectMsg = 'Upstream /models returned a redirect, which is blocked for credential safety.';
      await recordProviderFailure(providerId, res.status, redirectMsg);
      const updated = await getProviderForOwner(providerId, user.uid);
      return {
        ok: true,
        status: 200,
        probeOk: false,
        latencyMs,
        statusCode: res.status,
        errorMessage: redirectMsg,
        provider: updated,
      };
    }

    if (!res.ok) {
      const retryAfterSec = parseRetryAfterSeconds(res.headers.get('retry-after'));
      const errRead = await readResponseTextLimited(res, 16 * 1024);
      const safeMsg = errRead.ok ? sanitizeUpstreamError(res.status, errRead.text) : `HTTP ${res.status}`;
      await recordProviderFailure(providerId, res.status, safeMsg, retryAfterSec);
      const updated = await getProviderForOwner(providerId, user.uid);
      return {
        ok: true,
        status: 200,
        probeOk: false,
        latencyMs,
        statusCode: res.status,
        errorMessage: safeMsg,
        provider: updated,
      };
    }

    const bodyRead = await readResponseTextLimited(res, 2 * 1024 * 1024);
    if (!bodyRead.ok) {
      await recordProviderFailure(providerId, 502, bodyRead.error);
      const updated = await getProviderForOwner(providerId, user.uid);
      return {
        ok: true,
        status: 200,
        probeOk: false,
        latencyMs,
        statusCode: 502,
        errorMessage: bodyRead.error,
        provider: updated,
      };
    }

    const payload = JSON.parse(bodyRead.text) as { data?: Array<{ id?: string }> };
    const discoveredModels = Array.isArray(payload?.data)
      ? payload.data
          .map((item) => (typeof item?.id === 'string' ? item.id.trim() : ''))
          .filter((m) => m.length > 0 && m.length <= 200 && !containsControlChars(m))
          .slice(0, 250)
      : undefined;

    const mergedModels =
      discoveredModels && discoveredModels.length > 0
        ? Array.from(new Set([...provider.models, ...discoveredModels])).slice(0, 250)
        : undefined;

    await recordProviderSuccess(providerId, latencyMs, mergedModels);
    const updated = await getProviderForOwner(providerId, user.uid);
    return {
      ok: true,
      status: 200,
      probeOk: true,
      latencyMs,
      statusCode: res.status,
      discoveredCount: discoveredModels?.length ?? 0,
      provider: updated,
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const msg = sanitizeUpstreamError(502, err instanceof Error ? err.message : 'Network error');
    await recordProviderFailure(providerId, 502, msg);
    const updated = await getProviderForOwner(providerId, user.uid);
    return {
      ok: true,
      status: 200,
      probeOk: false,
      latencyMs,
      statusCode: 502,
      errorMessage: msg,
      provider: updated,
    };
  }
}
