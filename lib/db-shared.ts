import type { ProviderRecord } from '../src/db/schema.ts';
import type { ProviderCandidateInput, ProviderStatus } from './router-selector';
import { redactSensitiveTokens } from './security';
import type { OwnerProviderView, ProviderType, RateLimitUnit } from './types';

export const CANDIDATE_CACHE_TTL_MS = 5_000;

export interface MemoryLogRecord {
  id: string;
  requestedModel: string;
  resolvedModel: string;
  providerId: string | null;
  statusCode: number;
  latencyMs: number;
  streaming: boolean;
  createdAt: number;
}

export interface MemoryStoreState {
  providers: Map<string, ProviderRecord>;
  logs: MemoryLogRecord[];
}

declare global {
  var __freeRouterCandidateCache: ProviderCandidateInput[] | undefined;
  var __freeRouterCandidateCacheAt: number | undefined;
  var __freeRouterLogInsertCount: number | undefined;
  var __freeRouterMemoryStore: MemoryStoreState | undefined;
}

export function isMemoryStoreEnabled(): boolean {
  return process.env.FREEROUTER_USE_MEMORY_DB === '1';
}

export function getMemoryStore(): MemoryStoreState {
  if (!globalThis.__freeRouterMemoryStore) {
    globalThis.__freeRouterMemoryStore = {
      providers: new Map<string, ProviderRecord>(),
      logs: [],
    };
  }
  return globalThis.__freeRouterMemoryStore;
}

export function invalidateCandidateCache(): void {
  globalThis.__freeRouterCandidateCache = undefined;
  globalThis.__freeRouterCandidateCacheAt = undefined;
}

export function resetMemoryStoreForTests(): void {
  globalThis.__freeRouterMemoryStore = {
    providers: new Map<string, ProviderRecord>(),
    logs: [],
  };
  invalidateCandidateCache();
}

export function safeParseModels(jsonStr: string): string[] {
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

export function safeParseCodePackages(jsonStr: string | null | undefined): string[] {
  if (!jsonStr) return [];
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

export function normalizeStatus(raw: string): ProviderStatus {
  if (raw === 'healthy' || raw === 'degraded' || raw === 'cooldown' || raw === 'disabled') {
    return raw;
  }
  return 'healthy';
}

export function normalizeRateLimitUnit(raw: string | null | undefined): RateLimitUnit | null {
  if (raw === 'second' || raw === 'minute' || raw === 'day') {
    return raw;
  }
  return null;
}

export function normalizeProviderType(raw: string | null | undefined): ProviderType {
  return raw === 'code' ? 'code' : 'openai';
}

export function toOwnerView(row: ProviderRecord, now: number = Date.now()): OwnerProviderView {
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

export function applyCooldownRecovery(
  items: ProviderCandidateInput[],
  now: number
): ProviderCandidateInput[] {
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

export function wrapDbError(context: string, error: unknown): never {
  console.error(`Database error (${context}):`, error);
  throw new Error('Database query failed. Please try again later.', { cause: error });
}
