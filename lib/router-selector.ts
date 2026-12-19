import { buildMetaModels, compareSmallestModelId, findMetaModelGroup } from './meta-models';
import {
  matchModelUnified,
  searchCompatibleProviderModels,
  serializeModelId,
  type UnifiedMatchOptions,
  type UnifiedModelMatchResult,
} from './model-recognizer';

import type { RateLimitUnit } from './types';

export type ProviderStatus = 'healthy' | 'degraded' | 'cooldown' | 'disabled';

export interface ProviderCandidateInput {
  id: string;
  label: string;
  baseUrl: string;
  models: string[];
  status: ProviderStatus;
  healthScore: number;
  avgLatencyMs: number;
  lastUsedAt: number | null;
  cooldownUntil: number | null;
  consecutiveFailures: number;
  rateLimitCount?: number | null;
  rateLimitUnit?: RateLimitUnit | null;
  providerType?: 'openai' | 'code';
}

export interface RankedProviderCandidate {
  provider: ProviderCandidateInput;
  match: UnifiedModelMatchResult;
  compositeScore: number;
}

export function selectProviderCandidates(
  providers: ProviderCandidateInput[],
  requestedModel: string,
  now: number = Date.now(),
  matchOptions?: UnifiedMatchOptions
): RankedProviderCandidate[] {
  const activeProviders = providers.filter(
    (p) => p.status !== 'disabled' && (p.cooldownUntil === null || p.cooldownUntil <= now)
  );

  const serializedModel = serializeModelId(requestedModel);
  const metaCollection = buildMetaModels(activeProviders, now);
  const metaGroup = findMetaModelGroup(serializedModel, metaCollection.groups);
  const metaMemberSet =
    metaGroup &&
    metaGroup.isMetaModel &&
    (!matchOptions?.preferredModality || metaGroup.parsed.modality === matchOptions.preferredModality)
      ? new Set(metaGroup.mergedModels.map((m) => serializeModelId(m)))
      : null;

  const excludedSet = new Set((matchOptions?.excludeModelIds ?? []).map((m) => serializeModelId(m)));
  const ranked: RankedProviderCandidate[] = [];

  for (const provider of activeProviders) {
    let match: UnifiedModelMatchResult | null = null;

    if (metaMemberSet && metaGroup) {
      const matchingMemberModels = provider.models
        .map((m) => m.trim())
        .filter((m) => {
          const serializedCandidate = serializeModelId(m);
          return (
            serializedCandidate.length > 0 &&
            !excludedSet.has(serializedCandidate) &&
            metaMemberSet.has(serializedCandidate)
          );
        });

      if (matchingMemberModels.length > 0) {
        matchingMemberModels.sort((a, b) => {
          const aExact = serializeModelId(a) === serializedModel ? 0 : 1;
          const bExact = serializeModelId(b) === serializedModel ? 0 : 1;
          if (aExact !== bExact) return aExact - bExact;
          return compareSmallestModelId(a, b);
        });

        const primaryModelId = matchingMemberModels[0];
        const fallbackRanked = searchCompatibleProviderModels(serializedModel, provider.models, {
          ...matchOptions,
          excludeModelIds: [...(matchOptions?.excludeModelIds ?? []), primaryModelId],
        });

        const altIds: Array<{ modelId: string; score: number }> = [
          { modelId: primaryModelId, score: 100 },
          ...matchingMemberModels.slice(1).map((m) => ({ modelId: m, score: 99 })),
          ...fallbackRanked.map((r) => ({ modelId: r.upstreamModelId, score: r.score })),
        ];

        const dedupedAlts: Array<{ modelId: string; score: number }> = [];
        const seenAlts = new Set<string>();
        for (const alt of altIds) {
          const key = serializeModelId(alt.modelId);
          if (seenAlts.has(key)) continue;
          seenAlts.add(key);
          dedupedAlts.push(alt);
          if (dedupedAlts.length >= 3) break;
        }

        match = {
          matched: true,
          upstreamModelId: primaryModelId,
          score: 100,
          reason:
            serializeModelId(primaryModelId) === serializedModel
              ? `Meta-model exact route (${primaryModelId})`
              : `Meta-model route (${serializedModel} → ${primaryModelId} via ${metaGroup.id})`,
          topAlternatives: dedupedAlts,
        };
      }
    }

    if (!match) {
      match = matchModelUnified(serializedModel, provider.models, matchOptions);
    }

    if (!match.matched) {
      continue;
    }

    // Health and latency act as tie-breakers/modifiers while preserving strong similarity precedence
    const healthTierBonus = provider.status === 'healthy' ? 12 : provider.status === 'degraded' ? 2 : 0;
    const healthScoreBonus = Math.max(0, Math.min(100, provider.healthScore)) * 0.15;
    const latencyPenalty = Math.min(Math.max(0, provider.avgLatencyMs), 5000) / 300;
    const failurePenalty = provider.consecutiveFailures * 6;

    // Slight fairness bonus for least-recently-used providers
    const idleMinutes = provider.lastUsedAt ? Math.min(60, (now - provider.lastUsedAt) / 60000) : 60;
    const fairnessBonus = idleMinutes * 0.05;

    const compositeScore =
      match.score + healthTierBonus + healthScoreBonus + fairnessBonus - latencyPenalty - failurePenalty;

    ranked.push({
      provider,
      match,
      compositeScore: Number(compositeScore.toFixed(2)),
    });
  }

  ranked.sort((a, b) => {
    if (b.compositeScore !== a.compositeScore) {
      return b.compositeScore - a.compositeScore;
    }
    return (a.provider.lastUsedAt ?? 0) - (b.provider.lastUsedAt ?? 0);
  });

  return ranked;
}

export const NATIVE_429_BASE_BACKOFF_MS = 15_000;
export const NATIVE_429_MAX_BACKOFF_MS = 30 * 60 * 1000;

export function parseRetryAfterSeconds(
  headerValue: string | null | undefined,
  now: number = Date.now()
): number | null {
  if (!headerValue || typeof headerValue !== 'string') return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;

  const numeric = Number(trimmed);
  if (Number.isFinite(numeric)) {
    if (numeric <= 0) return null;
    return Math.min(3600, Math.ceil(numeric));
  }

  const parsedDate = Date.parse(trimmed);
  if (Number.isFinite(parsedDate)) {
    const deltaSeconds = Math.ceil((parsedDate - now) / 1000);
    if (deltaSeconds <= 0) return null;
    return Math.min(3600, deltaSeconds);
  }

  return null;
}

export function computeNextFailureState(
  consecutiveFailures: number,
  statusCode: number | null,
  now: number = Date.now(),
  options?: {
    retryAfterSeconds?: number | null;
    rateLimitCount?: number | null;
  }
): {
  status: ProviderStatus;
  cooldownUntil: number | null;
  healthDelta: number;
} {
  const nextFailures = consecutiveFailures + 1;

  if (statusCode === 401 || statusCode === 403) {
    // Auth failure — place in 5-minute cooldown
    return {
      status: 'cooldown',
      cooldownUntil: now + 5 * 60 * 1000,
      healthDelta: -35,
    };
  }

  if (statusCode === 429) {
    const retryAfterMs =
      options?.retryAfterSeconds && Number.isFinite(options.retryAfterSeconds) && options.retryAfterSeconds > 0
        ? Math.min(3600, options.retryAfterSeconds) * 1000
        : 0;

    // If user explicitly configured 0 ("assumes no rate limits"), avoid long artificial cooldown unless upstream sent Retry-After
    if (options?.rateLimitCount === 0 && retryAfterMs === 0) {
      return {
        status: 'degraded',
        cooldownUntil: null,
        healthDelta: -8,
      };
    }

    // Native rate-limit discovery via exponential backoff: 15s -> 30s -> 60s -> 120s -> 240s ... capped at 30m
    const exponent = Math.max(0, Math.min(consecutiveFailures, 7));
    const backoffMs = Math.min(NATIVE_429_MAX_BACKOFF_MS, NATIVE_429_BASE_BACKOFF_MS * 2 ** exponent);
    return {
      status: 'cooldown',
      cooldownUntil: now + Math.max(backoffMs, retryAfterMs),
      healthDelta: -18,
    };
  }

  if (nextFailures >= 3) {
    return {
      status: 'cooldown',
      cooldownUntil: now + 90 * 1000,
      healthDelta: -25,
    };
  }

  return {
    status: 'degraded',
    cooldownUntil: null,
    healthDelta: -12,
  };
}
