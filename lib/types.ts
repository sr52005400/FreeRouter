export type ActiveView = 'overview' | 'playground' | 'vault' | 'docs' | 'tos';

export type ProviderStatus = 'healthy' | 'degraded' | 'cooldown' | 'disabled';

export interface OwnerProviderView {
  id: string;
  label: string;
  baseUrl: string;
  models: string[];
  status: ProviderStatus;
  healthScore: number;
  avgLatencyMs: number;
  totalRequests: number;
  failedRequests: number;
  consecutiveFailures: number;
  lastError: string | null;
  lastCheckedAt: number | null;
  lastUsedAt: number | null;
  cooldownUntil: number | null;
  tosAcceptedVersion?: string | null;
  createdAt: number;
  updatedAt: number;
}

export type PublicProviderView = OwnerProviderView;

export interface RequestLogView {
  id: string;
  requestedModel: string;
  resolvedModel: string;
  statusCode: number;
  latencyMs: number;
  streaming: boolean;
  createdAt: number;
}

export interface PoolStats {
  totalProviders: number;
  healthyProviders: number;
  degradedProviders: number;
  cooldownProviders: number;
  totalModels: number;
  totalRequests: number;
  avgLatencyMs: number;
}

export interface VaultPayload {
  providers: OwnerProviderView[];
  stats: PoolStats;
  logs: RequestLogView[];
  encryptionPersistent: boolean;
}

export interface ResolveModelResponse {
  query: string;
  parsed: {
    raw: string;
    trimmed: string;
    vendorPrefix: string | null;
    routingTags: string[];
    quantization: string | null;
    versionStamp: string | null;
    normalizedSlug: string;
    canonicalId: string;
    displayName: string;
    vendor: string;
    family: string;
    modality?: string;
    tier?: string;
    contextWindow: number | null;
    parameterScale: string | null;
    capabilities: string[];
    confidence: number;
    matchReason: string;
  };
  routable: boolean;
  matched_providers: Array<{
    provider_id: string;
    provider_label: string;
    upstream_model_id: string;
    match_score: number;
    composite_score: number;
    avg_latency_ms: number;
    status: ProviderStatus;
    reason: string;
    top_alternatives?: Array<{ modelId: string; score: number }>;
  }>;
}
