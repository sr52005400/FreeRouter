import { NextResponse } from 'next/server';
import { sanitizeHeaderValue } from './security';

export type ProxyProtocolMode =
  | 'chat'
  | 'completions'
  | 'embeddings'
  | 'responses'
  | 'anthropic'
  | 'images';

export const PUBLIC_PROXY_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Authorization, X-Title, HTTP-Referer, x-api-key, anthropic-version, anthropic-beta, OpenAI-Beta',
  'Access-Control-Expose-Headers':
    'X-FreeRouter-Provider, X-FreeRouter-Resolved-Model, X-FreeRouter-Similarity, X-FreeRouter-Latency-Ms, X-FreeRouter-Protocol, X-FreeRouter-Tool-Fallback, X-RateLimit-Limit, X-RateLimit-Remaining, Retry-After',
  'X-Content-Type-Options': 'nosniff',
};

export const MAX_UPSTREAM_ERROR_BYTES = 16 * 1024;

export function createCorsPreflightResponse(): NextResponse {
  return new NextResponse(null, { status: 204, headers: PUBLIC_PROXY_CORS_HEADERS });
}

export function isRetryableHealthStatus(status: number): boolean {
  return (
    status === 401 ||
    status === 403 ||
    status === 429 ||
    status >= 500 ||
    (status >= 300 && status < 400)
  );
}

export function deferWork(fn: () => void | Promise<void>): void {
  setImmediate(() => {
    Promise.resolve()
      .then(fn)
      .catch(() => {
        // telemetry failures must never impact proxy responses
      });
  });
}

export function formatProtocolError(
  protocol: ProxyProtocolMode,
  status: number,
  message: string,
  code: string,
  extra?: Record<string, unknown>,
  extraHeaders?: Record<string, string>
): NextResponse {
  const headers = extraHeaders
    ? { ...PUBLIC_PROXY_CORS_HEADERS, ...extraHeaders }
    : PUBLIC_PROXY_CORS_HEADERS;

  if (protocol === 'anthropic') {
    const errType =
      status === 404
        ? 'not_found_error'
        : status === 429
          ? 'rate_limit_error'
          : status >= 500
            ? 'api_error'
            : 'invalid_request_error';
    return NextResponse.json(
      {
        type: 'error',
        error: {
          type: errType,
          message,
          ...extra,
        },
      },
      { status, headers }
    );
  }

  return NextResponse.json(
    {
      error: {
        message,
        type: status >= 500 ? 'upstream_error' : 'invalid_request_error',
        code,
        ...extra,
      },
    },
    { status, headers }
  );
}

export function buildSuccessRoutingHeaders(options: {
  protocol: ProxyProtocolMode;
  effectiveModel: string;
  effectiveScore: number;
  latencyMs: number;
  rateHeaders: Record<string, string>;
  contentType?: string;
}): Record<string, string> {
  return {
    ...PUBLIC_PROXY_CORS_HEADERS,
    ...options.rateHeaders,
    ...(options.contentType ? { 'Content-Type': options.contentType } : {}),
    'X-FreeRouter-Provider': 'Healthy Pool Route',
    'X-FreeRouter-Resolved-Model': sanitizeHeaderValue(options.effectiveModel),
    'X-FreeRouter-Similarity': String(options.effectiveScore),
    'X-FreeRouter-Latency-Ms': String(options.latencyMs),
    'X-FreeRouter-Protocol': options.protocol,
  };
}
