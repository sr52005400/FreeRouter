import {
  computeCoreSignature,
  extractNumericBillions,
  parseModelId,
  serializeModelId,
  type ParsedModelInfo,
} from './model-recognizer';

export interface MetaModelProviderInput {
  id: string;
  models: string[];
  status: string;
  cooldownUntil: number | null;
}

export interface MetaModelGroup {
  id: string;
  isMetaModel: boolean;
  mergedModels: string[];
  healthyProviders: number;
  providerIds: string[];
  parsed: ParsedModelInfo;
}

export interface MetaModelCollectionResult {
  groups: MetaModelGroup[];
  rawModelCount: number;
  deduplicatedModelCount: number;
  metaModelCount: number;
}

export function compareSmallestModelId(a: string, b: string): number {
  if (a.length !== b.length) {
    return a.length - b.length;
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

function isCodeSpecialtySlug(normalizedSlug: string): boolean {
  return /(?:^|-)(?:coder|codestral|devstral|code|coding)(?:-|$)/.test(normalizedSlug);
}

function isVisionSpecialtySlug(normalizedSlug: string): boolean {
  return /(?:^|-)(?:vl|vision)(?:-|$)/.test(normalizedSlug);
}

export function computeLosslessMetaGroupKey(rawModelId: string): string {
  const parsed = parseModelId(rawModelId);
  const coreSig = computeCoreSignature(parsed.normalizedSlug);
  const billions = extractNumericBillions(parsed.parameterScale);
  const hasReasoning = parsed.capabilities.includes('reasoning');
  const isCodeSpecialty = isCodeSpecialtySlug(parsed.normalizedSlug);
  const isVisionSpecialty = isVisionSpecialtySlug(parsed.normalizedSlug);

  // Use canonical catalog identity for known models; otherwise flavor-neutral core signature
  const identityBase =
    parsed.confidence >= 0.9
      ? `canon:${parsed.canonicalId}`
      : `core:${coreSig || parsed.normalizedSlug || parsed.trimmed.toLowerCase()}`;

  return [
    identityBase,
    parsed.modality,
    parsed.tier,
    billions !== null ? String(billions) : 'na',
    hasReasoning ? 'r' : 'nr',
    isCodeSpecialty ? 'c' : 'nc',
    isVisionSpecialty ? 'v' : 'nv',
  ].join('|');
}

export function buildMetaModels(
  providers: MetaModelProviderInput[],
  now: number = Date.now()
): MetaModelCollectionResult {
  const activeProviders = providers.filter(
    (p) => p.status !== 'disabled' && (!p.cooldownUntil || p.cooldownUntil <= now)
  );

  const rawProviderMap = new Map<string, Set<string>>();
  for (const provider of activeProviders) {
    for (const rawModel of provider.models) {
      const modelId = rawModel.trim();
      if (!modelId) continue;
      let set = rawProviderMap.get(modelId);
      if (!set) {
        set = new Set<string>();
        rawProviderMap.set(modelId, set);
      }
      set.add(provider.id);
    }
  }

  const buckets = new Map<
    string,
    {
      members: string[];
      providerIds: Set<string>;
      parsedSamples: ParsedModelInfo[];
    }
  >();

  for (const [modelId, pIds] of rawProviderMap.entries()) {
    const key = computeLosslessMetaGroupKey(modelId);
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        members: [],
        providerIds: new Set<string>(),
        parsedSamples: [],
      };
      buckets.set(key, bucket);
    }
    bucket.members.push(modelId);
    for (const pid of pIds) {
      bucket.providerIds.add(pid);
    }
    bucket.parsedSamples.push(parseModelId(modelId));
  }

  const groups: MetaModelGroup[] = [];
  for (const bucket of buckets.values()) {
    const sortedMembers = bucket.members.slice().sort(compareSmallestModelId);
    const id = sortedMembers[0];
    const baseParsed = parseModelId(id);

    // Preserve richest metadata across merged variants (e.g., contextWindow / capabilities)
    const bestSample =
      bucket.parsedSamples.find((s) => s.contextWindow !== null) ?? baseParsed;

    const mergedCaps = Array.from(
      new Set(bucket.parsedSamples.flatMap((s) => s.capabilities))
    );

    const parsed: ParsedModelInfo = {
      ...baseParsed,
      contextWindow: baseParsed.contextWindow ?? bestSample.contextWindow,
      parameterScale: baseParsed.parameterScale ?? bestSample.parameterScale,
      capabilities: mergedCaps.length > 0 ? mergedCaps : baseParsed.capabilities,
      vendor: baseParsed.vendor !== 'Custom' ? baseParsed.vendor : bestSample.vendor,
      family: baseParsed.family || bestSample.family,
    };

    groups.push({
      id,
      isMetaModel: sortedMembers.length >= 2,
      mergedModels: sortedMembers,
      healthyProviders: bucket.providerIds.size,
      providerIds: Array.from(bucket.providerIds),
      parsed,
    });
  }

  groups.sort((a, b) => {
    if (b.healthyProviders !== a.healthyProviders) {
      return b.healthyProviders - a.healthyProviders;
    }
    if (a.isMetaModel !== b.isMetaModel) {
      return a.isMetaModel ? -1 : 1;
    }
    return a.id.localeCompare(b.id);
  });

  const metaModelCount = groups.filter((g) => g.isMetaModel).length;

  return {
    groups,
    rawModelCount: rawProviderMap.size,
    deduplicatedModelCount: groups.length,
    metaModelCount,
  };
}

export function findMetaModelGroup(
  requestedModel: string,
  groups: MetaModelGroup[]
): MetaModelGroup | null {
  const target = serializeModelId(requestedModel);
  if (!target) return null;

  for (const group of groups) {
    if (serializeModelId(group.id) === target) {
      return group;
    }
    if (group.mergedModels.some((m) => serializeModelId(m) === target)) {
      return group;
    }
  }
  return null;
}
