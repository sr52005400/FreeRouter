import { NextRequest, NextResponse } from 'next/server';
import { getPoolStats } from '@/lib/db';
import { PUBLIC_PROXY_CORS_HEADERS, createCorsPreflightResponse } from '@/lib/proxy-handler';
import {
  PROXY_RATE_LIMIT_MAX_REQUESTS,
  PROXY_RATE_LIMIT_WINDOW_MS,
  buildRateLimitHeaders,
  checkRateLimit,
  getClientIp,
} from '@/lib/security';

export async function OPTIONS() {
  return createCorsPreflightResponse();
}

export async function GET(req: NextRequest) {
  const rate = checkRateLimit(
    'v1-info',
    getClientIp(req),
    PROXY_RATE_LIMIT_MAX_REQUESTS,
    PROXY_RATE_LIMIT_WINDOW_MS
  );
  const rateHeaders = buildRateLimitHeaders(rate);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: {
          message: `Rate limit exceeded (${PROXY_RATE_LIMIT_MAX_REQUESTS} requests/second). Retry shortly.`,
          type: 'rate_limit_error',
          code: 'rate_limit_exceeded',
        },
      },
      { status: 429, headers: { ...PUBLIC_PROXY_CORS_HEADERS, ...rateHeaders } }
    );
  }

  let stats;
  try {
    stats = await getPoolStats();
  } catch {
    return NextResponse.json(
      {
        error: {
          message: 'Database is temporarily unavailable. Retry shortly.',
          type: 'api_error',
          code: 'database_unavailable',
        },
      },
      { status: 503, headers: { ...PUBLIC_PROXY_CORS_HEADERS, ...rateHeaders } }
    );
  }
  return NextResponse.json(
    {
      service: 'FreeRouter',
      api_version: 'v1',
      openai_compatible: true,
      responses_api_compatible: true,
      anthropic_compatible: true,
      images_compatible: true,
      api_key_required: false,
      rate_limit: {
        requests_per_second: PROXY_RATE_LIMIT_MAX_REQUESTS,
        window_ms: PROXY_RATE_LIMIT_WINDOW_MS,
      },
      agentic_capabilities: {
        streaming_idle_timeout_ms: null,
        streaming_max_duration_sec: null,
        sse_keepalive_interval_ms: 15000,
        max_request_bytes: 33554432,
        parallel_tool_calls: true,
      },
      endpoints: {
        models: '/api/v1/models',
        resolve_model: '/api/v1/models/resolve',
        chat_completions: '/api/v1/chat/completions',
        responses: '/api/v1/responses',
        anthropic_messages: '/api/v1/messages',
        completions: '/api/v1/completions',
        embeddings: '/api/v1/embeddings',
        images: '/api/v1/images',
        images_generations: '/api/v1/images/generations',
        images_edits: '/api/v1/images/edits',
      },
      pool_health: {
        healthy_providers: stats.healthyProviders,
        degraded_providers: stats.degradedProviders,
        total_models: stats.totalModels,
        avg_latency_ms: stats.avgLatencyMs,
      },
    },
    { headers: { ...PUBLIC_PROXY_CORS_HEADERS, ...rateHeaders } }
  );
}
