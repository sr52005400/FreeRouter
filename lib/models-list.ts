import { parseModelId } from './model-recognizer';
import type { ProviderCandidateInput } from './router-selector';

export interface LiveApiModelEntry {
  id: string;
  object: 'model';
  created: number;
  owned_by: string;
  freerouter: {
    canonical_id: string;
    display_name: string;
    vendor: string;
    family: string;
    modality: string;
    capabilities: string[];
    context_window: number | null;
    healthy_providers: number;
    live_available: boolean;
  };
}

export function buildLiveModelsList(
  candidates: ProviderCandidateInput[],
  now: number = Date.now()
): LiveApiModelEntry[] {
  const activeProviders = candidates.filter(
    (p) => p.status !== 'disabled' && (!p.cooldownUntil || p.cooldownUntil <= now)
  );

  const modelMap = new Map<string, LiveApiModelEntry>();
  const createdSec = Math.floor(now / 1000);

  for (const provider of activeProviders) {
    const seenInProvider = new Set<string>();
    for (const rawModelId of provider.models) {
      const modelId = rawModelId.trim();
      if (!modelId || seenInProvider.has(modelId)) {
        continue;
      }
      seenInProvider.add(modelId);

      const existing = modelMap.get(modelId);
      if (existing) {
        existing.freerouter.healthy_providers += 1;
      } else {
        const parsed = parseModelId(modelId);
        modelMap.set(modelId, {
          id: modelId,
          object: 'model',
          created: createdSec,
          owned_by: parsed.vendor.toLowerCase(),
          freerouter: {
            canonical_id: parsed.canonicalId,
            display_name: parsed.displayName,
            vendor: parsed.vendor,
            family: parsed.family,
            modality: parsed.modality,
            capabilities: parsed.capabilities,
            context_window: parsed.contextWindow,
            healthy_providers: 1,
            live_available: true,
          },
        });
      }
    }
  }

  return Array.from(modelMap.values()).sort((a, b) => {
    if (b.freerouter.healthy_providers !== a.freerouter.healthy_providers) {
      return b.freerouter.healthy_providers - a.freerouter.healthy_providers;
    }
    return a.id.localeCompare(b.id);
  });
}
