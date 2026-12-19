import crypto from 'node:crypto';
import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import { providers, requestLogs, type ProviderRecord } from '../src/db/schema.ts';
import { getOrCreateUser } from '../src/db/users.ts';
import { decryptApiKey, encryptApiKey } from './crypto';
import { buildMetaModels } from './meta-models';
import {
  computeNextFailureState,
  type ProviderCandidateInput,
  type ProviderStatus,
} from './router-selector';
import { redactSensitiveTokens, sanitizeUpstreamError } from './security';
import type {
  OwnerProviderView,
  PoolStats,
  ProviderType,
  RateLimitUnit,
  RequestLogView,
} from './types';

export type { OwnerProviderView, PoolStats, ProviderType, RateLimitUnit, RequestLogView };
export type PublicProviderView = OwnerProviderView;

export interface DecryptedProviderCandidate extends ProviderCandidateInput {
  apiKey: string;
}

const CANDIDATE_CACHE_TTL_MS = 5_000;

interface MemoryLogRecord {
  id: string;
  requestedModel: string;
  resolvedModel: string;
  providerId: string | null;
  statusCode: number;
  latencyMs: number;
  streaming: boolean;
  createdAt: number;
}

interface MemoryStoreState {
  providers: Map<string, ProviderRecord>;
  logs: MemoryLogRecord[];
}

declare global {
  var __freeRouterCandidateCache: ProviderCandidateInput[] | undefined;
  var __freeRouterCandidateCacheAt: number | undefined;
  var __freeRouterLogInsertCount: number | undefined;
  var __freeRouterMemoryStore: MemoryStoreState | undefined;
}

function isMemoryStoreEnabled(): boolean {
  return process.env.FREEROUTER_USE_MEMORY_DB === '1';
}

function getMemoryStore(): MemoryStoreState {
  if (!globalThis.__freeRouterMemoryStore) {
    globalThis.__freeRouterMemoryStore = {
      providers: new Map<string, ProviderRecord>(),
      logs: [],
    };
  }
  return globalThis.__freeRouterMemoryStore;
}

export function resetMemoryStoreForTests(): void {
  globalThis.__freeRouterMemoryStore = {
    providers: new Map<string, ProviderRecord>(),
    logs: [],
  };
  invalidateCandidateCache();
}

function invalidateCandidateCache() {
  globalThis.__freeRouterCandidateCache = undefined;
  globalThis.__freeRouterCandidateCacheAt = undefined;
}

function safeParseModels(jsonStr: string): string[] {
  try {
    const parsed = JSON.parse(jsonStr);
    if (Array.isArray(parsed)) {
      return parsed.filter(
        (item): item is string => typeof item === 'string' && item.trim().length > 0
      );
    }
  } catch {
    // ignore malformed json
  }
  return [];
}

function normalizeStatus(raw: string): ProviderStatus {
  if (raw === 'healthy' || raw === 'degraded' || raw === 'cooldown' || raw === 'disabled') {
    return raw;
  }
  return 'healthy';
}

function normalizeRateLimitUnit(raw: string | null | undefined): RateLimitUnit | null {
  if (raw === 'second' || raw === 'minute' || raw === 'day') {
    return raw;
  }
  return null;
}

function normalizeProviderType(raw: string | null | undefined): ProviderType {
  return raw === 'code' ? 'code' : 'openai';
}

function safeParseCodePackages(jsonStr: string | null | undefined): string[] {
  if (!jsonStr) return [];
  try {
    const parsed = JSON.parse(jsonStr);
    if (Array.isArray(parsed)) {
      return parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
    }
  } catch {
    // ignore malformed json
  }
  return [];
}

function toOwnerView(row: ProviderRecord): OwnerProviderView {
  const now = Date.now();
  const baseStatus = normalizeStatus(row.status);
  const effectiveStatus: ProviderStatus =
    baseStatus === 'cooldown' && row.cooldownUntil && row.cooldownUntil <= now
      ? 'healthy'
      : baseStatus;
  const providerType = normalizeProviderType(row.providerType);

  return {
    id: row.id,
    label: row.label,
    baseUrl: row.baseUrl,
    providerType,
    hasCode: Boolean(row.encryptedCode && row.codeIv && row.codeAuthTag),
    codePackages: safeParseCodePackages(row.codePackagesJson),
    models: safeParseModels(row.modelsJson),
    status: effectiveStatus,
    healthScore: Number(row.healthScore.toFixed(1)),
    avgLatencyMs: row.avgLatencyMs,
    totalRequests: row.totalRequests,
    failedRequests: row.failedRequests,
    consecutiveFailures: row.consecutiveFailures,
    lastError: row.lastError ? redactSensitiveTokens(row.lastError) : null,
    lastCheckedAt: row.lastCheckedAt,
    lastUsedAt: row.lastUsedAt,
    cooldownUntil: row.cooldownUntil,
    rateLimitCount: row.rateLimitCount ?? null,
    rateLimitUnit: normalizeRateLimitUnit(row.rateLimitUnit),
    tosAcceptedVersion: row.tosAcceptedVersion || null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function applyCooldownRecovery(items: ProviderCandidateInput[], now: number): ProviderCandidateInput[] {
  return items.map((item) => {
    const recoveredStatus: ProviderStatus =
      item.status === 'cooldown' && item.cooldownUntil && item.cooldownUntil <= now
        ? 'healthy'
        : item.status;
    return {
      ...item,
      status: recoveredStatus,
      cooldownUntil: item.cooldownUntil && item.cooldownUntil > now ? item.cooldownUntil : null,
    };
  });
}

function wrapDbError(context: string, error: unknown): never {
  console.error(`Database error (${context}):`, error);
  throw new Error('Database query failed. Please try again later.', { cause: error });
}

export async function listProvidersForOwner(ownerUid: string): Promise<OwnerProviderView[]> {
  if (!ownerUid) return [];

  if (isMemoryStoreEnabled()) {
    const store = getMemoryStore();
    return Array.from(store.providers.values())
      .filter((row) => row.ownerUid === ownerUid)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((row) => toOwnerView(row));
  }

  try {
    const rows = await db
      .select()
      .from(providers)
      .where(eq(providers.ownerUid, ownerUid))
      .orderBy(desc(providers.createdAt));
    return rows.map((row) => toOwnerView(row));
  } catch (error) {
    wrapDbError('listProvidersForOwner', error);
  }
}

export async function getProviderForOwner(
  id: string,
  ownerUid: string
): Promise<OwnerProviderView | null> {
  if (!id || !ownerUid) return null;

  if (isMemoryStoreEnabled()) {
    const row = getMemoryStore().providers.get(id);
    if (!row || row.ownerUid !== ownerUid) return null;
    return toOwnerView(row);
  }

  try {
    const [row] = await db
      .select()
      .from(providers)
      .where(and(eq(providers.id, id), eq(providers.ownerUid, ownerUid)));
    return row ? toOwnerView(row) : null;
  } catch (error) {
    wrapDbError('getProviderForOwner', error);
  }
}

export async function getProviderOwnerMetadata(id: string): Promise<{
  id: string;
  ownerUid: string;
} | null> {
  if (!id) return null;

  if (isMemoryStoreEnabled()) {
    const row = getMemoryStore().providers.get(id);
    return row ? { id: row.id, ownerUid: row.ownerUid } : null;
  }

  try {
    const [row] = await db
      .select({ id: providers.id, ownerUid: providers.ownerUid })
      .from(providers)
      .where(eq(providers.id, id));
    return row ?? null;
  } catch (error) {
    wrapDbError('getProviderOwnerMetadata', error);
  }
}

export async function getProviderOwnerAndSecret(id: string): Promise<{
  id: string;
  ownerUid: string;
  baseUrl: string;
  providerType: ProviderType;
  label: string;
  models: string[];
  apiKey: string;
  adapterCode: string | null;
} | null> {
  if (!id) return null;

  let row: ProviderRecord | undefined;
  if (isMemoryStoreEnabled()) {
    row = getMemoryStore().providers.get(id);
  } else {
    try {
      const [found] = await db.select().from(providers).where(eq(providers.id, id));
      row = found;
    } catch (error) {
      wrapDbError('getProviderOwnerAndSecret', error);
    }
  }

  if (!row) return null;

  const apiKey = decryptApiKey({
    encryptedKey: row.encryptedApiKey,
    iv: row.iv,
    authTag: row.authTag,
  });

  const adapterCode =
    row.encryptedCode && row.codeIv && row.codeAuthTag
      ? decryptApiKey({
          encryptedKey: row.encryptedCode,
          iv: row.codeIv,
          authTag: row.codeAuthTag,
        })
      : null;

  return {
    id: row.id,
    ownerUid: row.ownerUid,
    baseUrl: row.baseUrl,
    providerType: normalizeProviderType(row.providerType),
    label: row.label,
    models: safeParseModels(row.modelsJson),
    apiKey,
    adapterCode,
  };
}

export async function getProviderCandidateMetadata(): Promise<ProviderCandidateInput[]> {
  const now = Date.now();
  if (
    globalThis.__freeRouterCandidateCache &&
    globalThis.__freeRouterCandidateCacheAt &&
    now - globalThis.__freeRouterCandidateCacheAt < CANDIDATE_CACHE_TTL_MS
  ) {
    return applyCooldownRecovery(globalThis.__freeRouterCandidateCache, now);
  }

  let rows: ProviderRecord[];
  if (isMemoryStoreEnabled()) {
    rows = Array.from(getMemoryStore().providers.values()).filter((r) => r.status !== 'disabled');
  } else {
    try {
      rows = await db.select().from(providers).where(ne(providers.status, 'disabled'));
    } catch (error) {
      wrapDbError('getProviderCandidateMetadata', error);
    }
  }

  const parsed: ProviderCandidateInput[] = rows.map((row) => ({
    id: row.id,
    label: row.label,
    baseUrl: row.baseUrl,
    models: safeParseModels(row.modelsJson),
    status: normalizeStatus(row.status),
    healthScore: row.healthScore,
    avgLatencyMs: row.avgLatencyMs,
    lastUsedAt: row.lastUsedAt,
    cooldownUntil: row.cooldownUntil,
    consecutiveFailures: row.consecutiveFailures,
    rateLimitCount: row.rateLimitCount ?? null,
    rateLimitUnit: normalizeRateLimitUnit(row.rateLimitUnit),
    providerType: normalizeProviderType(row.providerType),
  }));

  globalThis.__freeRouterCandidateCache = parsed;
  globalThis.__freeRouterCandidateCacheAt = now;

  return applyCooldownRecovery(parsed, now);
}

export async function decryptProviderKeyById(id: string): Promise<string | null> {
  if (!id) return null;

  let row: Pick<ProviderRecord, 'encryptedApiKey' | 'iv' | 'authTag'> | undefined;
  if (isMemoryStoreEnabled()) {
    const found = getMemoryStore().providers.get(id);
    if (found) {
      row = {
        encryptedApiKey: found.encryptedApiKey,
        iv: found.iv,
        authTag: found.authTag,
      };
    }
  } else {
    try {
      const [found] = await db
        .select({
          encryptedApiKey: providers.encryptedApiKey,
          iv: providers.iv,
          authTag: providers.authTag,
        })
        .from(providers)
        .where(eq(providers.id, id));
      row = found;
    } catch (error) {
      wrapDbError('decryptProviderKeyById', error);
    }
  }

  if (!row) return null;

  return decryptApiKey({
    encryptedKey: row.encryptedApiKey,
    iv: row.iv,
    authTag: row.authTag,
  });
}

export async function decryptProviderCredentialsById(id: string): Promise<{
  apiKey: string;
  adapterCode: string | null;
  providerType: ProviderType;
} | null> {
  if (!id) return null;

  let row:
    | Pick<
        ProviderRecord,
        | 'encryptedApiKey'
        | 'iv'
        | 'authTag'
        | 'encryptedCode'
        | 'codeIv'
        | 'codeAuthTag'
        | 'providerType'
      >
    | undefined;
  if (isMemoryStoreEnabled()) {
    const found = getMemoryStore().providers.get(id);
    if (found) {
      row = {
        encryptedApiKey: found.encryptedApiKey,
        iv: found.iv,
        authTag: found.authTag,
        encryptedCode: found.encryptedCode,
        codeIv: found.codeIv,
        codeAuthTag: found.codeAuthTag,
        providerType: found.providerType,
      };
    }
  } else {
    try {
      const [found] = await db
        .select({
          encryptedApiKey: providers.encryptedApiKey,
          iv: providers.iv,
          authTag: providers.authTag,
          encryptedCode: providers.encryptedCode,
          codeIv: providers.codeIv,
          codeAuthTag: providers.codeAuthTag,
          providerType: providers.providerType,
        })
        .from(providers)
        .where(eq(providers.id, id));
      row = found;
    } catch (error) {
      wrapDbError('decryptProviderCredentialsById', error);
    }
  }

  if (!row) return null;

  const apiKey = decryptApiKey({
    encryptedKey: row.encryptedApiKey,
    iv: row.iv,
    authTag: row.authTag,
  });
  const adapterCode =
    row.encryptedCode && row.codeIv && row.codeAuthTag
      ? decryptApiKey({
          encryptedKey: row.encryptedCode,
          iv: row.codeIv,
          authTag: row.codeAuthTag,
        })
      : null;

  return {
    apiKey,
    adapterCode,
    providerType: normalizeProviderType(row.providerType),
  };
}

export async function createProvider(input: {
  ownerUid: string;
  ownerEmail?: string;
  label: string;
  baseUrl: string;
  providerType?: ProviderType;
  apiKey: string;
  adapterCode?: string | null;
  codePackages?: string[];
  models: string[];
  initialStatus?: ProviderStatus;
  initialLatencyMs?: number;
  lastError?: string | null;
  tosVersion?: string;
  rateLimitCount?: number | null;
  rateLimitUnit?: RateLimitUnit | null;
}): Promise<OwnerProviderView> {
  const now = Date.now();
  const id = crypto.randomUUID();
  const encrypted = encryptApiKey(input.apiKey);
  const encryptedCode =
    input.adapterCode && input.adapterCode.length > 0 ? encryptApiKey(input.adapterCode) : null;
  const tosVersion = input.tosVersion?.trim() || '';

  const record: ProviderRecord = {
    id,
    ownerUid: input.ownerUid,
    label: input.label,
    baseUrl: input.baseUrl,
    providerType: input.providerType ?? 'openai',
    encryptedApiKey: encrypted.encryptedKey,
    iv: encrypted.iv,
    authTag: encrypted.authTag,
    encryptedCode: encryptedCode ? encryptedCode.encryptedKey : null,
    codeIv: encryptedCode ? encryptedCode.iv : null,
    codeAuthTag: encryptedCode ? encryptedCode.authTag : null,
    codePackagesJson:
      input.providerType === 'code' ? JSON.stringify(input.codePackages ?? []) : null,
    modelsJson: JSON.stringify(input.models),
    allowWildcard: false,
    status: input.initialStatus ?? 'healthy',
    healthScore: input.initialStatus === 'degraded' ? 75 : 100,
    avgLatencyMs: input.initialLatencyMs ?? 240,
    totalRequests: 0,
    failedRequests: 0,
    consecutiveFailures: 0,
    lastError: input.lastError ? redactSensitiveTokens(input.lastError).slice(0, 320) : null,
    lastCheckedAt: now,
    lastUsedAt: null,
    cooldownUntil: null,
    rateLimitCount: input.rateLimitCount ?? null,
    rateLimitUnit: input.rateLimitUnit ?? null,
    tosAcceptedVersion: tosVersion,
    tosAcceptedAt: tosVersion ? now : null,
    createdAt: now,
    updatedAt: now,
  };

  if (isMemoryStoreEnabled()) {
    getMemoryStore().providers.set(id, record);
    invalidateCandidateCache();
    return toOwnerView(record);
  }

  try {
    await getOrCreateUser(input.ownerUid, input.ownerEmail || '');
    const [inserted] = await db.insert(providers).values(record).returning();
    invalidateCandidateCache();
    return toOwnerView(inserted);
  } catch (error) {
    wrapDbError('createProvider', error);
  }
}

export async function updateProvider(
  id: string,
  ownerUid: string,
  patch: {
    label?: string;
    baseUrl?: string;
    apiKey?: string;
    adapterCode?: string;
    codePackages?: string[];
    models?: string[];
    status?: ProviderStatus;
    rateLimitCount?: number | null;
    rateLimitUnit?: RateLimitUnit | null;
  }
): Promise<OwnerProviderView | null> {
  let existing: ProviderRecord | undefined;

  if (isMemoryStoreEnabled()) {
    existing = getMemoryStore().providers.get(id);
  } else {
    try {
      const [found] = await db.select().from(providers).where(eq(providers.id, id));
      existing = found;
    } catch (error) {
      wrapDbError('updateProvider.select', error);
    }
  }

  if (!existing || existing.ownerUid !== ownerUid) {
    return null;
  }

  const now = Date.now();
  let encryptedApiKey = existing.encryptedApiKey;
  let iv = existing.iv;
  let authTag = existing.authTag;

  if (patch.apiKey && patch.apiKey.trim().length > 0) {
    const encrypted = encryptApiKey(patch.apiKey.trim());
    encryptedApiKey = encrypted.encryptedKey;
    iv = encrypted.iv;
    authTag = encrypted.authTag;
  }

  let encryptedCode = existing.encryptedCode;
  let codeIv = existing.codeIv;
  let codeAuthTag = existing.codeAuthTag;
  let codePackagesJson = existing.codePackagesJson;

  if (patch.adapterCode && patch.adapterCode.trim().length > 0) {
    const encCode = encryptApiKey(patch.adapterCode.trim());
    encryptedCode = encCode.encryptedKey;
    codeIv = encCode.iv;
    codeAuthTag = encCode.authTag;
    codePackagesJson = JSON.stringify(patch.codePackages ?? []);
  }

  const nextStatus = patch.status ?? normalizeStatus(existing.status);
  const resetCooldown = nextStatus === 'healthy' ? null : existing.cooldownUntil;

  const updatedFields = {
    label: patch.label ?? existing.label,
    baseUrl: patch.baseUrl ?? existing.baseUrl,
    encryptedApiKey,
    iv,
    authTag,
    encryptedCode,
    codeIv,
    codeAuthTag,
    codePackagesJson,
    modelsJson: patch.models ? JSON.stringify(patch.models) : existing.modelsJson,
    allowWildcard: false,
    status: nextStatus,
    cooldownUntil: resetCooldown,
    rateLimitCount:
      patch.rateLimitCount !== undefined ? patch.rateLimitCount : existing.rateLimitCount,
    rateLimitUnit:
      patch.rateLimitUnit !== undefined ? patch.rateLimitUnit : existing.rateLimitUnit,
    updatedAt: now,
  };

  if (isMemoryStoreEnabled()) {
    const nextRow: ProviderRecord = { ...existing, ...updatedFields };
    getMemoryStore().providers.set(id, nextRow);
    invalidateCandidateCache();
    return toOwnerView(nextRow);
  }

  try {
    const [updated] = await db
      .update(providers)
      .set(updatedFields)
      .where(and(eq(providers.id, id), eq(providers.ownerUid, ownerUid)))
      .returning();
    invalidateCandidateCache();
    return updated ? toOwnerView(updated) : null;
  } catch (error) {
    wrapDbError('updateProvider.update', error);
  }
}

export async function deleteProvider(id: string, ownerUid: string): Promise<boolean> {
  if (isMemoryStoreEnabled()) {
    const store = getMemoryStore();
    const existing = store.providers.get(id);
    if (!existing || existing.ownerUid !== ownerUid) return false;
    store.providers.delete(id);
    invalidateCandidateCache();
    return true;
  }

  try {
    const deleted = await db
      .delete(providers)
      .where(and(eq(providers.id, id), eq(providers.ownerUid, ownerUid)))
      .returning({ id: providers.id });
    if (deleted.length > 0) {
      invalidateCandidateCache();
      return true;
    }
    return false;
  } catch (error) {
    wrapDbError('deleteProvider', error);
  }
}

export async function recordProviderSuccess(
  id: string,
  latencyMs: number,
  discoveredModels?: string[]
): Promise<void> {
  const now = Date.now();

  if (isMemoryStoreEnabled()) {
    const store = getMemoryStore();
    const row = store.providers.get(id);
    if (!row) return;
    store.providers.set(id, {
      ...row,
      status: 'healthy',
      healthScore: Math.min(100, row.healthScore + 8),
      avgLatencyMs: Math.round(row.avgLatencyMs * 0.7 + latencyMs * 0.3),
      totalRequests: row.totalRequests + 1,
      consecutiveFailures: 0,
      lastError: null,
      lastCheckedAt: now,
      lastUsedAt: now,
      cooldownUntil: null,
      modelsJson:
        discoveredModels && discoveredModels.length > 0
          ? JSON.stringify(discoveredModels)
          : row.modelsJson,
      updatedAt: now,
    });
    invalidateCandidateCache();
    return;
  }

  try {
    const [row] = await db.select().from(providers).where(eq(providers.id, id));
    if (!row) return;

    const nextLatency = Math.round(row.avgLatencyMs * 0.7 + latencyMs * 0.3);
    const nextHealthScore = Math.min(100, row.healthScore + 8);

    await db
      .update(providers)
      .set({
        status: 'healthy',
        healthScore: nextHealthScore,
        avgLatencyMs: nextLatency,
        totalRequests: row.totalRequests + 1,
        consecutiveFailures: 0,
        lastError: null,
        lastCheckedAt: now,
        lastUsedAt: now,
        cooldownUntil: null,
        modelsJson:
          discoveredModels && discoveredModels.length > 0
            ? JSON.stringify(discoveredModels)
            : row.modelsJson,
        updatedAt: now,
      })
      .where(eq(providers.id, id));
    invalidateCandidateCache();
  } catch (error) {
    console.error('Database error (recordProviderSuccess):', error);
  }
}

export async function recordProviderFailure(
  id: string,
  statusCode: number | null,
  errorMessage: string,
  retryAfterSeconds?: number | null
): Promise<void> {
  const now = Date.now();

  if (isMemoryStoreEnabled()) {
    const store = getMemoryStore();
    const row = store.providers.get(id);
    if (!row) return;
    const next = computeNextFailureState(row.consecutiveFailures, statusCode, now, {
      retryAfterSeconds,
      rateLimitCount: row.rateLimitCount,
    });
    const nextHealthScore = Math.max(0, row.healthScore + next.healthDelta);
    const sanitizedError = sanitizeUpstreamError(statusCode, errorMessage);
    store.providers.set(id, {
      ...row,
      status: next.status,
      healthScore: nextHealthScore,
      totalRequests: row.totalRequests + 1,
      failedRequests: row.failedRequests + 1,
      consecutiveFailures: row.consecutiveFailures + 1,
      lastError: sanitizedError,
      lastCheckedAt: now,
      lastUsedAt: now,
      cooldownUntil: next.cooldownUntil,
      updatedAt: now,
    });
    invalidateCandidateCache();
    return;
  }

  try {
    const [row] = await db.select().from(providers).where(eq(providers.id, id));
    if (!row) return;

    const next = computeNextFailureState(row.consecutiveFailures, statusCode, now, {
      retryAfterSeconds,
      rateLimitCount: row.rateLimitCount,
    });
    const nextHealthScore = Math.max(0, row.healthScore + next.healthDelta);
    const sanitizedError = sanitizeUpstreamError(statusCode, errorMessage);

    await db
      .update(providers)
      .set({
        status: next.status,
        healthScore: nextHealthScore,
        totalRequests: row.totalRequests + 1,
        failedRequests: row.failedRequests + 1,
        consecutiveFailures: row.consecutiveFailures + 1,
        lastError: sanitizedError,
        lastCheckedAt: now,
        lastUsedAt: now,
        cooldownUntil: next.cooldownUntil,
        updatedAt: now,
      })
      .where(eq(providers.id, id));
    invalidateCandidateCache();
  } catch (error) {
    console.error('Database error (recordProviderFailure):', error);
  }
}

export async function recordRequestLog(entry: {
  requestedModel: string;
  resolvedModel: string;
  providerId: string | null;
  providerLabel: string;
  statusCode: number;
  latencyMs: number;
  streaming: boolean;
}): Promise<void> {
  const now = Date.now();
  const logId = crypto.randomUUID();

  if (isMemoryStoreEnabled()) {
    const store = getMemoryStore();
    store.logs.unshift({
      id: logId,
      requestedModel: entry.requestedModel,
      resolvedModel: entry.resolvedModel,
      providerId: entry.providerId,
      statusCode: entry.statusCode,
      latencyMs: entry.latencyMs,
      streaming: entry.streaming,
      createdAt: now,
    });
    if (store.logs.length > 200) {
      store.logs.length = 200;
    }
    return;
  }

  try {
    await db.insert(requestLogs).values({
      id: logId,
      requestedModel: entry.requestedModel,
      resolvedModel: entry.resolvedModel,
      providerId: entry.providerId,
      statusCode: entry.statusCode,
      latencyMs: entry.latencyMs,
      streaming: entry.streaming,
      createdAt: now,
    });

    const nextCount = (globalThis.__freeRouterLogInsertCount ?? 0) + 1;
    globalThis.__freeRouterLogInsertCount = nextCount;

    if (nextCount % 25 === 0) {
      const stale = await db
        .select({ id: requestLogs.id })
        .from(requestLogs)
        .orderBy(desc(requestLogs.createdAt))
        .offset(200)
        .limit(100);
      if (stale.length > 0) {
        await db.delete(requestLogs).where(
          inArray(
            requestLogs.id,
            stale.map((item) => item.id)
          )
        );
      }
    }
  } catch (error) {
    console.error('Database error (recordRequestLog):', error);
  }
}

export async function listRecentLogs(limit: number = 25): Promise<RequestLogView[]> {
  const safeLimit = Math.max(1, Math.min(100, limit));

  if (isMemoryStoreEnabled()) {
    return getMemoryStore()
      .logs.slice()
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, safeLimit)
      .map((row) => ({
        id: row.id,
        requestedModel: row.requestedModel,
        resolvedModel: row.resolvedModel,
        statusCode: row.statusCode,
        latencyMs: row.latencyMs,
        streaming: row.streaming,
        createdAt: row.createdAt,
      }));
  }

  try {
    const rows = await db
      .select({
        id: requestLogs.id,
        requestedModel: requestLogs.requestedModel,
        resolvedModel: requestLogs.resolvedModel,
        statusCode: requestLogs.statusCode,
        latencyMs: requestLogs.latencyMs,
        streaming: requestLogs.streaming,
        createdAt: requestLogs.createdAt,
      })
      .from(requestLogs)
      .orderBy(desc(requestLogs.createdAt))
      .limit(safeLimit);

    return rows;
  } catch (error) {
    wrapDbError('listRecentLogs', error);
  }
}

export async function getPoolStats(): Promise<PoolStats> {
  const now = Date.now();
  let rows: Array<{
    id: string;
    status: string;
    avgLatencyMs: number;
    totalRequests: number;
    modelsJson: string;
    cooldownUntil: number | null;
  }>;

  if (isMemoryStoreEnabled()) {
    rows = Array.from(getMemoryStore().providers.values());
  } else {
    try {
      rows = await db
        .select({
          id: providers.id,
          status: providers.status,
          avgLatencyMs: providers.avgLatencyMs,
          totalRequests: providers.totalRequests,
          modelsJson: providers.modelsJson,
          cooldownUntil: providers.cooldownUntil,
        })
        .from(providers);
    } catch (error) {
      wrapDbError('getPoolStats', error);
    }
  }

  let healthyProviders = 0;
  let degradedProviders = 0;
  let cooldownProviders = 0;
  let totalRequests = 0;
  let latencySum = 0;
  let latencyCount = 0;
  const metaInputs: Array<{
    id: string;
    models: string[];
    status: string;
    cooldownUntil: number | null;
  }> = [];

  for (const row of rows) {
    const baseStatus = normalizeStatus(row.status);
    const effectiveStatus: ProviderStatus =
      baseStatus === 'cooldown' && row.cooldownUntil && row.cooldownUntil <= now
        ? 'healthy'
        : baseStatus;

    if (effectiveStatus === 'healthy') healthyProviders++;
    else if (effectiveStatus === 'degraded') degradedProviders++;
    else if (effectiveStatus === 'cooldown') cooldownProviders++;

    totalRequests += row.totalRequests;
    if (effectiveStatus !== 'disabled') {
      latencySum += row.avgLatencyMs;
      latencyCount++;
    }
    metaInputs.push({
      id: row.id,
      models: safeParseModels(row.modelsJson),
      status: effectiveStatus,
      cooldownUntil: row.cooldownUntil,
    });
  }

  const metaCollection = buildMetaModels(metaInputs, now);

  return {
    totalProviders: rows.length,
    healthyProviders,
    degradedProviders,
    cooldownProviders,
    totalModels: metaCollection.deduplicatedModelCount,
    rawModels: metaCollection.rawModelCount,
    metaModels: metaCollection.metaModelCount,
    totalRequests,
    avgLatencyMs: latencyCount > 0 ? Math.round(latencySum / latencyCount) : 0,
  };
}
