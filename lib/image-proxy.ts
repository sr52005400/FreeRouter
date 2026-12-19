import { NextRequest, NextResponse } from 'next/server';
import {
  decryptProviderKeyById,
  getProviderCandidateMetadata,
  recordProviderFailure,
  recordProviderSuccess,
  recordRequestLog,
} from './db';
import { matchModelUnified, parseModelId, serializeModelId } from './model-recognizer';
import {
  adaptUpstreamPayload,
  isModelNotFoundError,
  stripUnsupportedParamsFromError,
} from './payload-adapter';
import { APP_VERSION } from './changelog';
import { PUBLIC_PROXY_CORS_HEADERS } from './proxy-handler';
import { createConnectAbortSignal } from './proxy-stream';
import { parseRetryAfterSeconds, selectProviderCandidates } from './router-selector';
import {
  buildRateLimitHeaders,
  checkProviderRateLimit,
  containsControlChars,
  readResponseTextLimited,
  sanitizeHeaderValue,
  sanitizeUpstreamError,
} from './security';
import { assertSafeOutboundUrl, buildUpstreamEndpoint } from './url-safety';

export type ImageProxyMode = 'auto' | 'generations' | 'edits';

const IMAGE_CONNECT_TIMEOUT_MS = 300_000;
const MAX_IMAGE_REQUEST_BYTES = 32 * 1024 * 1024;
const MAX_IMAGE_RESPONSE_BYTES = 32 * 1024 * 1024;
const MAX_UPSTREAM_ERROR_BYTES = 16 * 1024;

function deferWork(fn: () => void | Promise<void>) {
  setImmediate(() => {
    Promise.resolve()
      .then(fn)
      .catch(() => {
        // telemetry failures must never impact proxy responses
      });
  });
}

function isRetryableHealthStatus(status: number): boolean {
  return (
    status === 401 ||
    status === 403 ||
    status === 429 ||
    status >= 500 ||
    (status >= 300 && status < 400)
  );
}

function imageErrorResponse(
  status: number,
  message: string,
  code: string,
  extra?: Record<string, unknown>,
  extraHeaders?: Record<string, string>
): NextResponse {
  const headers = extraHeaders
    ? { ...PUBLIC_PROXY_CORS_HEADERS, ...extraHeaders }
    : PUBLIC_PROXY_CORS_HEADERS;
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

async function readBodyBytesLimited(
  req: Request,
  maxBytes: number
): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; status: number; error: string }> {
  const contentLengthHeader = req.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return {
        ok: false,
        status: 413,
        error: `Request payload exceeds maximum allowed size of ${Math.round(maxBytes / (1024 * 1024))} MB.`,
      };
    }
  }

  if (!req.body) {
    return { ok: false, status: 400, error: 'Request body is required.' };
  }

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        void reader.cancel().catch(() => {});
        return {
          ok: false,
          status: 413,
          error: `Request payload exceeds maximum allowed size of ${Math.round(maxBytes / (1024 * 1024))} MB.`,
        };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, status: 400, error: 'Unable to read request body.' };
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes: merged };
}

async function readResponseBytesLimited(
  res: Response,
  maxBytes: number
): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; error: string }> {
  const contentLengthHeader = res.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return {
        ok: false,
        error: `Upstream response exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`,
      };
    }
  }

  if (!res.body) {
    return { ok: true, bytes: new Uint8Array(0) };
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        void reader.cancel().catch(() => {});
        return {
          ok: false,
          error: `Upstream response exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`,
        };
      }
      chunks.push(value);
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed reading upstream response stream.',
    };
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes: merged };
}

function cloneFormDataWithModel(source: FormData, effectiveModel: string): FormData {
  const out = new FormData();
  for (const [key, value] of source.entries()) {
    if (key === 'model') continue;
    if (typeof value === 'string') {
      out.append(key, value);
    } else {
      out.append(key, value, value.name);
    }
  }
  out.set('model', effectiveModel);
  return out;
}

async function sendImageUpstreamRequest(
  upstreamUrl: string,
  apiKey: string,
  body: Record<string, unknown> | FormData,
  clientSignal?: AbortSignal
): Promise<{ response: Response; cleanupAbort: () => void }> {
  const { signal, clearConnectTimeout, cleanup } = createConnectAbortSignal(
    IMAGE_CONNECT_TIMEOUT_MS,
    clientSignal
  );

  try {
    const isMultipart = body instanceof FormData;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
      'X-Title': 'FreeRouter',
    };
    if (!isMultipart) {
      headers['Content-Type'] = 'application/json';
    }

    const response = await fetch(upstreamUrl, {
      method: 'POST',
      redirect: 'manual',
      headers,
      body: isMultipart ? body : JSON.stringify(body),
      signal,
    });

    clearConnectTimeout();
    return { response, cleanupAbort: cleanup };
  } catch (err) {
    cleanup();
    throw err;
  }
}

export function buildImageInfoResponse(): NextResponse {
  return NextResponse.json(
    {
      service: 'FreeRouter Image Generation & Editing Gateway',
      version: APP_VERSION,
      endpoints: {
        auto_dispatch: '/api/v1/images',
        generations: '/api/v1/images/generations',
        edits: '/api/v1/images/edits',
      },
      content_types: ['application/json', 'multipart/form-data'],
      api_key_required: false,
      rate_limit: {
        global_limit: null,
        mode: 'per_provider_optional_or_native_exponential_backoff',
        units: ['second', 'minute', 'day'],
        zero_means_unlimited: true,
      },
    },
    { headers: PUBLIC_PROXY_CORS_HEADERS }
  );
}

export async function handleImagePassthrough(
  req: NextRequest,
  mode: ImageProxyMode
): Promise<NextResponse> {
  const replyError = (
    status: number,
    message: string,
    code: string,
    extra?: Record<string, unknown>,
    extraHeaders?: Record<string, string>
  ) => imageErrorResponse(status, message, code, extra, extraHeaders);

  const rawRead = await readBodyBytesLimited(req, MAX_IMAGE_REQUEST_BYTES);
  if (!rawRead.ok) {
    return replyError(rawRead.status, rawRead.error, 'invalid_request_body');
  }

  const contentType = (req.headers.get('content-type') || '').toLowerCase();
  const isMultipart = contentType.includes('multipart/form-data');

  let parsedFormData: FormData | null = null;
  let parsedJsonBody: Record<string, unknown> | null = null;
  let requestedModel = '';
  let upstreamEndpointPath: '/images/generations' | '/images/edits' =
    mode === 'edits' ? '/images/edits' : '/images/generations';

  if (isMultipart) {
    try {
      const syntheticReq = new Request('https://freerouter.internal/upload', {
        method: 'POST',
        headers: { 'content-type': req.headers.get('content-type') || 'multipart/form-data' },
        body: rawRead.bytes.buffer.slice(
          rawRead.bytes.byteOffset,
          rawRead.bytes.byteOffset + rawRead.bytes.byteLength
        ) as ArrayBuffer,
      });
      parsedFormData = await syntheticReq.formData();
    } catch {
      return replyError(400, 'Malformed multipart/form-data request body.', 'invalid_multipart');
    }

    const rawModel = parsedFormData.get('model');
    requestedModel = typeof rawModel === 'string' ? rawModel.trim() : '';
    if (mode === 'auto') {
      upstreamEndpointPath = '/images/edits';
    }
  } else {
    let decoded: unknown;
    try {
      decoded = JSON.parse(new TextDecoder().decode(rawRead.bytes));
    } catch {
      return replyError(400, 'Malformed JSON request body.', 'invalid_json');
    }

    if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded)) {
      return replyError(400, 'Request body must be a JSON object.', 'invalid_json');
    }

    parsedJsonBody = decoded as Record<string, unknown>;
    requestedModel = typeof parsedJsonBody.model === 'string' ? parsedJsonBody.model.trim() : '';
    if (mode === 'auto') {
      const hasImageInput =
        parsedJsonBody.image !== undefined || parsedJsonBody.images !== undefined;
      upstreamEndpointPath = hasImageInput ? '/images/edits' : '/images/generations';
    }
  }

  if (!requestedModel || requestedModel.length > 200 || containsControlChars(requestedModel)) {
    return replyError(400, 'Missing or invalid "model" string in request.', 'missing_model');
  }
  requestedModel = serializeModelId(requestedModel);

  let candidates: Awaited<ReturnType<typeof getProviderCandidateMetadata>>;
  try {
    candidates = await getProviderCandidateMetadata();
  } catch {
    return replyError(503, 'Database is temporarily unavailable. Retry shortly.', 'database_unavailable');
  }

  const ranked = selectProviderCandidates(candidates, requestedModel, Date.now(), {
    preferredModality: 'image',
  });

  if (ranked.length === 0) {
    const parsedModel = parseModelId(requestedModel);
    return replyError(
      404,
      `No healthy image-capable upstream provider found for model "${requestedModel}" (canonical: ${parsedModel.canonicalId}). Add a compatible API key and Base URL in Key Vault.`,
      'no_healthy_provider',
      {
        parsed_model: {
          canonical_id: parsedModel.canonicalId,
          vendor: parsedModel.vendor,
          family: parsedModel.family,
          modality: 'image',
        },
      }
    );
  }

  const maxUpstreamAttempts = 3;
  let upstreamAttempts = 0;
  let locallyRateLimitedCount = 0;
  let minRetryAfterSeconds = 0;
  let lastRateHeaders: Record<string, string> = {};
  let lastStatus = 502;
  let lastErrorText = 'All upstream image providers failed.';

  for (let i = 0; i < ranked.length; i++) {
    if (upstreamAttempts >= maxUpstreamAttempts) break;

    const candidate = ranked[i];
    const providerRate = checkProviderRateLimit(
      candidate.provider.id,
      candidate.provider.rateLimitCount,
      candidate.provider.rateLimitUnit
    );
    const rateHeaders = buildRateLimitHeaders(providerRate);
    if (!providerRate.allowed) {
      locallyRateLimitedCount += 1;
      minRetryAfterSeconds =
        minRetryAfterSeconds === 0
          ? providerRate.retryAfterSeconds
          : Math.min(minRetryAfterSeconds, providerRate.retryAfterSeconds);
      lastRateHeaders = rateHeaders;
      continue;
    }

    upstreamAttempts += 1;
    const startedAt = Date.now();
    let apiKey: string | null = null;

    const urlSafety = await assertSafeOutboundUrl(candidate.provider.baseUrl);
    if (!urlSafety.ok) {
      deferWork(() => recordProviderFailure(candidate.provider.id, 400, urlSafety.error));
      continue;
    }

    try {
      apiKey = await decryptProviderKeyById(candidate.provider.id);
    } catch {
      deferWork(() => recordProviderFailure(candidate.provider.id, 500, 'Server decryption key mismatch'));
      continue;
    }

    if (!apiKey) {
      continue;
    }

    const upstreamUrl = buildUpstreamEndpoint(urlSafety.baseUrl, upstreamEndpointPath);
    let effectiveModel = candidate.match.upstreamModelId;
    let effectiveScore = candidate.match.score;

    let jsonPayload = parsedJsonBody
      ? adaptUpstreamPayload(parsedJsonBody, effectiveModel, upstreamEndpointPath)
      : null;

    let activeCleanup: (() => void) | null = null;

    try {
      const buildAttemptBody = () =>
        parsedFormData
          ? cloneFormDataWithModel(parsedFormData, effectiveModel)
          : (jsonPayload ?? {});

      let attempt = await sendImageUpstreamRequest(
        upstreamUrl,
        apiKey,
        buildAttemptBody(),
        req.signal
      );
      let upstreamRes = attempt.response;
      activeCleanup = attempt.cleanupAbort;

      if (!upstreamRes.ok && !isRetryableHealthStatus(upstreamRes.status)) {
        const errRead1 = await readResponseTextLimited(upstreamRes, MAX_UPSTREAM_ERROR_BYTES);
        let errContent = errRead1.ok ? errRead1.text : `Upstream returned HTTP ${upstreamRes.status}.`;
        activeCleanup();
        activeCleanup = null;

        if (isModelNotFoundError(upstreamRes.status, errContent)) {
          const preRankedAlt = candidate.match.topAlternatives.find(
            (alt) => alt.modelId !== effectiveModel
          );
          const nextAlt = preRankedAlt
            ? { matched: true, upstreamModelId: preRankedAlt.modelId, score: preRankedAlt.score }
            : matchModelUnified(requestedModel, candidate.provider.models, {
                preferredModality: 'image',
                excludeModelIds: [effectiveModel],
              });

          if (nextAlt.matched && nextAlt.upstreamModelId !== effectiveModel) {
            effectiveModel = nextAlt.upstreamModelId;
            effectiveScore = nextAlt.score;
            if (parsedJsonBody) {
              jsonPayload = adaptUpstreamPayload(
                parsedJsonBody,
                effectiveModel,
                upstreamEndpointPath
              );
            }
            attempt = await sendImageUpstreamRequest(
              upstreamUrl,
              apiKey,
              buildAttemptBody(),
              req.signal
            );
            upstreamRes = attempt.response;
            activeCleanup = attempt.cleanupAbort;
            if (!upstreamRes.ok && !isRetryableHealthStatus(upstreamRes.status)) {
              const errRead2 = await readResponseTextLimited(upstreamRes, MAX_UPSTREAM_ERROR_BYTES);
              errContent = errRead2.ok ? errRead2.text : `Upstream returned HTTP ${upstreamRes.status}.`;
              activeCleanup();
              activeCleanup = null;
            }
          }
        }

        if (jsonPayload && !upstreamRes.ok && !isRetryableHealthStatus(upstreamRes.status)) {
          const repair = stripUnsupportedParamsFromError(jsonPayload, errContent);
          if (repair) {
            jsonPayload = repair.repairedPayload;
            attempt = await sendImageUpstreamRequest(upstreamUrl, apiKey, jsonPayload, req.signal);
            upstreamRes = attempt.response;
            activeCleanup = attempt.cleanupAbort;
            if (!upstreamRes.ok && !isRetryableHealthStatus(upstreamRes.status)) {
              const errRead3 = await readResponseTextLimited(upstreamRes, MAX_UPSTREAM_ERROR_BYTES);
              errContent = errRead3.ok ? errRead3.text : `Upstream returned HTTP ${upstreamRes.status}.`;
              activeCleanup();
              activeCleanup = null;
            }
          }
        }

        if (!upstreamRes.ok && !isRetryableHealthStatus(upstreamRes.status)) {
          activeCleanup?.();
          const latencyMs = Date.now() - startedAt;
          const safeErrorMessage = sanitizeUpstreamError(upstreamRes.status, errContent);
          deferWork(() =>
            recordRequestLog({
              requestedModel,
              resolvedModel: effectiveModel,
              providerId: candidate.provider.id,
              providerLabel: '',
              statusCode: upstreamRes.status,
              latencyMs,
              streaming: false,
            })
          );

          if (isModelNotFoundError(upstreamRes.status, errContent) && i < ranked.length - 1 && upstreamAttempts < maxUpstreamAttempts) {
            lastStatus = upstreamRes.status;
            lastErrorText = safeErrorMessage;
            continue;
          }

          return replyError(
            upstreamRes.status,
            safeErrorMessage,
            'upstream_request_error',
            {
              upstream_status: upstreamRes.status,
            },
            rateHeaders
          );
        }
      }

      const ttfbMs = Date.now() - startedAt;

      if (isRetryableHealthStatus(upstreamRes.status)) {
        const retryAfterSeconds = parseRetryAfterSeconds(upstreamRes.headers.get('retry-after'));
        const errRead = await readResponseTextLimited(upstreamRes, MAX_UPSTREAM_ERROR_BYTES).catch(
          () => ({ ok: false as const, error: '' })
        );
        activeCleanup?.();
        const rawSnippet = errRead.ok ? errRead.text : '';
        const sanitized =
          upstreamRes.status >= 300 && upstreamRes.status < 400
            ? 'Upstream returned a redirect, which is blocked for credential safety.'
            : sanitizeUpstreamError(upstreamRes.status, rawSnippet);

        lastStatus = upstreamRes.status >= 300 && upstreamRes.status < 400 ? 502 : upstreamRes.status;
        lastErrorText = sanitized;
        if (retryAfterSeconds) {
          lastRateHeaders = { 'Retry-After': String(retryAfterSeconds) };
        }
        deferWork(() => {
          recordProviderFailure(
            candidate.provider.id,
            upstreamRes.status,
            sanitized,
            retryAfterSeconds
          );
          recordRequestLog({
            requestedModel,
            resolvedModel: effectiveModel,
            providerId: candidate.provider.id,
            providerLabel: '',
            statusCode: upstreamRes.status,
            latencyMs: ttfbMs,
            streaming: false,
          });
        });
        continue;
      }

      const resBytes = await readResponseBytesLimited(upstreamRes, MAX_IMAGE_RESPONSE_BYTES);
      activeCleanup?.();
      if (!resBytes.ok) {
        return replyError(502, resBytes.error, 'upstream_response_too_large');
      }

      deferWork(() => {
        recordProviderSuccess(candidate.provider.id, ttfbMs);
        recordRequestLog({
          requestedModel,
          resolvedModel: effectiveModel,
          providerId: candidate.provider.id,
          providerLabel: '',
          statusCode: upstreamRes.status,
          latencyMs: ttfbMs,
          streaming: false,
        });
      });

      const upstreamContentType = (upstreamRes.headers.get('content-type') || '').toLowerCase();
      const safeResponseContentType = upstreamContentType.startsWith('image/')
        ? sanitizeHeaderValue(upstreamContentType)
        : 'application/json; charset=utf-8';

      const responseHeaders: Record<string, string> = {
        ...PUBLIC_PROXY_CORS_HEADERS,
        ...rateHeaders,
        'Content-Type': safeResponseContentType,
        'X-FreeRouter-Provider': 'Healthy Pool Route',
        'X-FreeRouter-Resolved-Model': sanitizeHeaderValue(effectiveModel),
        'X-FreeRouter-Similarity': String(effectiveScore),
        'X-FreeRouter-Latency-Ms': String(ttfbMs),
        'X-FreeRouter-Protocol': 'images',
      };

      return new NextResponse(
        resBytes.bytes.buffer.slice(
          resBytes.bytes.byteOffset,
          resBytes.bytes.byteOffset + resBytes.bytes.byteLength
        ) as ArrayBuffer,
        {
          status: upstreamRes.status,
          headers: responseHeaders,
        }
      );
    } catch (err) {
      activeCleanup?.();
      if (req.signal.aborted) {
        return replyError(499, 'Client closed the connection.', 'client_aborted');
      }
      const latencyMs = Date.now() - startedAt;
      const msg = sanitizeUpstreamError(
        502,
        err instanceof Error ? err.message : 'Network error reaching upstream provider'
      );
      lastStatus = 502;
      lastErrorText = msg;
      deferWork(() => {
        recordProviderFailure(candidate.provider.id, 502, msg);
        recordRequestLog({
          requestedModel,
          resolvedModel: effectiveModel,
          providerId: candidate.provider.id,
          providerLabel: '',
          statusCode: 502,
          latencyMs,
          streaming: false,
        });
      });
    }
  }

  if (upstreamAttempts === 0 && locallyRateLimitedCount > 0) {
    return replyError(
      429,
      'All matching image providers have reached their configured rate limits. Retry shortly.',
      'rate_limit_exceeded',
      undefined,
      {
        ...lastRateHeaders,
        'Retry-After': String(Math.max(1, minRetryAfterSeconds)),
      }
    );
  }

  return replyError(lastStatus, lastErrorText, 'upstream_failover_exhausted', undefined, lastRateHeaders);
}
