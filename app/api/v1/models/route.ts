import { NextRequest, NextResponse } from 'next/server';
import { getProviderCandidateMetadata } from '@/lib/db';
import { buildLiveModelsList } from '@/lib/models-list';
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
    'v1-models',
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
      {
        status: 429,
        headers: {
          ...PUBLIC_PROXY_CORS_HEADERS,
          ...rateHeaders,
        },
      }
    );
  }

  const now = Date.now();
  let candidates;
  try {
    candidates = await getProviderCandidateMetadata();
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

  const liveModels = buildLiveModelsList(candidates, now);

  return NextResponse.json(
    {
      object: 'list',
      data: liveModels,
    },
    { headers: { ...PUBLIC_PROXY_CORS_HEADERS, ...rateHeaders } }
  );
}
