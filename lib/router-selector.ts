import {
  matchModelUnified,
  type UnifiedMatchOptions,
  type UnifiedModelMatchResult,
} from './model-recognizer';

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
  const ranked: RankedProviderCandidate[] = [];

  for (const provider of providers) {
    if (provider.status === 'disabled') {
      continue;
    }

    if (provider.cooldownUntil !== null && provider.cooldownUntil > now) {
      continue;
    }

    const match = matchModelUnified(requestedModel, provider.models, matchOptions);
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

export function computeNextFailureState(
  consecutiveFailures: number,
  statusCode: number | null,
  now: number = Date.now()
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
    // Rate limited — 60-second cooldown
    return {
      status: 'cooldown',
      cooldownUntil: now + 60 * 1000,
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
