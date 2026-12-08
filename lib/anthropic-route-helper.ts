import { NextRequest, NextResponse } from 'next/server';
import {
  PUBLIC_PROXY_CORS_HEADERS,
  handleOpenAiPassthrough,
} from './proxy-handler';
import {
  PROXY_RATE_LIMIT_MAX_REQUESTS,
  PROXY_RATE_LIMIT_WINDOW_MS,
  buildRateLimitHeaders,
  checkRateLimit,
  getClientIp,
  readJsonBodyLimited,
} from './security';

export function buildAnthropicInfoResponse(): NextResponse {
  return NextResponse.json(
    {
      service: 'FreeRouter Anthropic-Compatible Gateway',
      anthropic_sdk_base_url: '/api',
      direct_endpoints: [
        '/api/v1/messages',
        '/api/v1/messages/count_tokens',
        '/api/v1/messages/v1/messages',
      ],
      api_key_required: false,
      rate_limit: {
        requests_per_second: PROXY_RATE_LIMIT_MAX_REQUESTS,
        window_ms: PROXY_RATE_LIMIT_WINDOW_MS,
      },
    },
    { headers: PUBLIC_PROXY_CORS_HEADERS }
  );
}

export async function handleAnthropicSubpath(
  req: NextRequest,
  slugParts: string[]
): Promise<NextResponse> {
  const joined = slugParts.join('/').toLowerCase();

  if (joined === 'messages' || joined === 'v1/messages') {
    return handleOpenAiPassthrough(req, '/api/v1/messages');
  }

  if (
    joined === 'count_tokens' ||
    joined === 'messages/count_tokens' ||
    joined === 'v1/messages/count_tokens'
  ) {
    const rate = checkRateLimit(
      'v1-proxy',
      getClientIp(req),
      PROXY_RATE_LIMIT_MAX_REQUESTS,
      PROXY_RATE_LIMIT_WINDOW_MS
    );
    const rateHeaders = buildRateLimitHeaders(rate);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          type: 'error',
          error: {
            type: 'rate_limit_error',
            message: `Rate limit exceeded (${PROXY_RATE_LIMIT_MAX_REQUESTS} requests/second). Retry shortly.`,
          },
        },
        { status: 429, headers: { ...PUBLIC_PROXY_CORS_HEADERS, ...rateHeaders } }
      );
    }

    const bodyRead = await readJsonBodyLimited(req, 32 * 1024 * 1024);
    if (!bodyRead.ok) {
      return NextResponse.json(
        { type: 'error', error: { type: 'invalid_request_error', message: bodyRead.error } },
        { status: bodyRead.status, headers: { ...PUBLIC_PROXY_CORS_HEADERS, ...rateHeaders } }
      );
    }
    const rawSize = JSON.stringify(bodyRead.data).length;
    const estimatedTokens = Math.max(1, Math.ceil(rawSize / 4));
    return NextResponse.json(
      { input_tokens: estimatedTokens },
      { headers: { ...PUBLIC_PROXY_CORS_HEADERS, ...rateHeaders } }
    );
  }

  return NextResponse.json(
    {
      type: 'error',
      error: {
        type: 'not_found_error',
        message: 'Unknown Anthropic-compatible route. Use /api/v1/messages or /api/v1/messages/count_tokens.',
      },
    },
    { status: 404, headers: PUBLIC_PROXY_CORS_HEADERS }
  );
}
