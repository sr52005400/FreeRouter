import { buildMetaModels } from './meta-models';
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
    is_meta_model: boolean;
    merged_models: string[];
    member_count: number;
  };
}

export function buildLiveModelsList(
  candidates: ProviderCandidateInput[],
  now: number = Date.now()
): LiveApiModelEntry[] {
  const { groups } = buildMetaModels(candidates, now);
  const createdSec = Math.floor(now / 1000);

  return groups.map((group) => ({
    id: group.id,
    object: 'model',
    created: createdSec,
    owned_by: group.parsed.vendor.toLowerCase(),
    freerouter: {
      canonical_id: group.parsed.canonicalId,
      display_name: group.parsed.displayName,
      vendor: group.parsed.vendor,
      family: group.parsed.family,
      modality: group.parsed.modality,
      capabilities: group.parsed.capabilities,
      context_window: group.parsed.contextWindow,
      healthy_providers: group.healthyProviders,
      live_available: true,
      is_meta_model: group.isMetaModel,
      merged_models: group.mergedModels,
      member_count: group.mergedModels.length,
    },
  }));
}
