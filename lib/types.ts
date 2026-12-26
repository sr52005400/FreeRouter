export type ActiveView = 'overview' | 'playground' | 'vault' | 'docs' | 'changelog' | 'tos';

export type ProviderStatus = 'healthy' | 'degraded' | 'cooldown' | 'disabled';

export type RateLimitUnit = 'second' | 'minute' | 'day';

export type ProviderType = 'openai' | 'code';

export interface OwnerProviderView {
  id: string;
  label: string;
  baseUrl: string;
  providerType?: ProviderType;
  hasCode?: boolean;
  codePackages?: string[];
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
  rateLimitCount: number | null;
  rateLimitUnit: RateLimitUnit | null;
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
  rawModels?: number;
  metaModels?: number;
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
  meta_model?: {
    id: string;
    is_meta_model: boolean;
    merged_models: string[];
    healthy_providers: number;
  } | null;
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

export interface GroundedSource {
  url: string;
  title?: string;
}

export type ContainerBackend = 'docker' | 'sandbox';

export interface AgentSessionInfo {
  sessionId: string;
  backend: ContainerBackend;
  containerName: string;
  image: string | null;
  createdAt: number;
  lastActiveAt: number;
  fileCount: number;
}

export interface WorkspaceFileEntry {
  path: string;
  name: string;
  type: 'file' | 'directory';
  size: number;
  modifiedAt: number;
}

export interface PublishedAppRecord {
  domain: string;
  url: string;
  publishedAt: number;
  fileCount: number;
  totalBytes: number;
  hasIndexHtml: boolean;
  sourceSessionId: string;
  entryFile: string;
}

export interface AgentToolActivity {
  id: string;
  tool: 'fs_list' | 'fs_read' | 'fs_write' | 'fs_delete' | 'terminal_exec' | 'web_search';
  summary: string;
  inputPreview: string;
  outputPreview: string;
  status: 'ok' | 'error';
  timestamp: number;
}
