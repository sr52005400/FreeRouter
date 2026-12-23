import { NextRequest, NextResponse } from 'next/server';
import {
  decryptProviderCredentialsById,
  getProviderCandidateMetadata,
  recordProviderFailure,
  recordProviderSuccess,
  recordRequestLog,
} from './db';
import {
  CODE_DEFAULT_BASE_URL,
  executeCodeAdapterToResponse,
} from './code-adapter';
import { matchModelUnified, parseModelId, serializeModelId } from './model-recognizer';
import {
  adaptUpstreamPayload,
  isModelNotFoundError,
  stripUnsupportedParamsFromError,
} from './payload-adapter';
import {
  createChatSseToAnthropicSseStream,
  createChatSseToResponsesSseStream,
  translateAnthropicRequestToChat,
  translateChatJsonToAnthropic,
  translateChatJsonToResponses,
  translateResponsesRequestToChat,
} from './protocol-translator';
import {
  MAX_UPSTREAM_ERROR_BYTES,
  PUBLIC_PROXY_CORS_HEADERS,
  type ProxyProtocolMode,
  buildSuccessRoutingHeaders,
  createCorsPreflightResponse,
  deferWork,
  formatProtocolError,
  isRetryableHealthStatus,
} from './proxy-shared';
import { createConnectAbortSignal, createIdleProtectedStream } from './proxy-stream';
import { parseRetryAfterSeconds, selectProviderCandidates } from './router-selector';
import {
  buildRateLimitHeaders,
  checkProviderRateLimit,
  containsControlChars,
  readJsonBodyLimited,
  readResponseTextLimited,
  sanitizeUpstreamError,
} from './security';
import {
  buildChatCompletionFromToolFallback,
  buildChatSseStreamFromCompletion,
  buildToolCallFallbackPayload,
  extractAssistantTextFromChatJson,
  extractFunctionTools,
  parseToolCallFallbackDecision,
  shouldTriggerToolCallFallback,
} from './tool-call-fallback';
import { assertSafeOutboundUrl, buildUpstreamEndpoint } from './url-safety';

export { PUBLIC_PROXY_CORS_HEADERS, createCorsPreflightResponse, type ProxyProtocolMode };

const CONNECT_TIMEOUT_STREAM_MS = 180_000;
const CONNECT_TIMEOUT_JSON_MS = 300_000;
const STREAM_IDLE_TIMEOUT_MS = 0; // Unlimited stream duration & zero idle cutoff for agentic loops
const STREAM_HEARTBEAT_MS = 15_000; // Non-intrusive SSE comment keepalive prevents proxy drops
const MAX_REQUEST_BYTES = 32 * 1024 * 1024;
const MAX_UPSTREAM_JSON_BYTES = 32 * 1024 * 1024;

async function sendUpstreamRequest(
  upstreamUrl: string,
  apiKey: string,
  payload: Record<string, unknown>,
  connectTimeoutMs: number,
  clientSignal?: AbortSignal
): Promise<{ response: Response; cleanupAbort: () => void }> {
  const { signal, clearConnectTimeout, cleanup } = createConnectAbortSignal(
    connectTimeoutMs,
    clientSignal
  );

  try {
    const response = await fetch(upstreamUrl, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'X-Title': 'FreeRouter',
      },
      body: JSON.stringify(payload),
      signal,
    });

    // Headers received — never kill an active stream with the connection timeout
    clearConnectTimeout();
    return { response, cleanupAbort: cleanup };
  } catch (err) {
    cleanup();
    throw err;
  }
}

export async function handleOpenAiPassthrough(
  req: NextRequest,
  endpointPath: '/chat/completions' | '/completions' | '/embeddings' | '/responses' | '/api/v1/messages'
): Promise<NextResponse> {
  const protocol: ProxyProtocolMode =
    endpointPath === '/responses'
      ? 'responses'
      : endpointPath === '/api/v1/messages'
        ? 'anthropic'
        : endpointPath === '/embeddings'
          ? 'embeddings'
          : endpointPath === '/completions'
            ? 'completions'
            : 'chat';

  const replyError = (
    status: number,
    message: string,
    code: string,
    extra?: Record<string, unknown>,
    extraHeaders?: Record<string, string>
  ) => formatProtocolError(protocol, status, message, code, extra, extraHeaders);

  const bodyRead = await readJsonBodyLimited(req, MAX_REQUEST_BYTES);
  if (!bodyRead.ok) {
    return replyError(bodyRead.status, bodyRead.error, 'invalid_json');
  }
  const body = bodyRead.data;

  const rawRequestedModel = typeof body.model === 'string' ? body.model.trim() : '';
  if (!rawRequestedModel || rawRequestedModel.length > 200 || containsControlChars(rawRequestedModel)) {
    return replyError(400, 'Missing or invalid "model" string in request body.', 'missing_model');
  }
  const requestedModel = serializeModelId(rawRequestedModel);

  const preferredModality: 'chat' | 'embeddings' =
    protocol === 'embeddings' ? 'embeddings' : 'chat';
  const isStreaming = body.stream === true && protocol !== 'embeddings';
  const connectTimeoutMs = isStreaming ? CONNECT_TIMEOUT_STREAM_MS : CONNECT_TIMEOUT_JSON_MS;

  // Normalize Responses / Anthropic requests to OpenAI Chat Completions wire payload
  const normalizedChatBody =
    protocol === 'responses'
      ? translateResponsesRequestToChat(body)
      : protocol === 'anthropic'
        ? translateAnthropicRequestToChat(body)
        : body;

  const upstreamEndpointPath: '/chat/completions' | '/completions' | '/embeddings' =
    protocol === 'embeddings'
      ? '/embeddings'
      : protocol === 'completions'
        ? '/completions'
        : '/chat/completions';

  let candidates: Awaited<ReturnType<typeof getProviderCandidateMetadata>>;
  try {
    candidates = await getProviderCandidateMetadata();
  } catch {
    return replyError(503, 'Database is temporarily unavailable. Retry shortly.', 'database_unavailable');
  }
  const ranked = selectProviderCandidates(candidates, requestedModel, Date.now(), {
    preferredModality,
  });

  if (ranked.length === 0) {
    const parsedModel = parseModelId(requestedModel);
    return replyError(
      404,
      `No healthy upstream provider found for model "${requestedModel}". Add a compatible API key and Base URL in Key Vault.`,
      'no_healthy_provider',
      {
        parsed_model: {
          normalized_slug: parsedModel.normalizedSlug,
          vendor: parsedModel.vendor,
          family: parsedModel.family,
          modality: parsedModel.modality,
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
  let lastErrorText = 'All upstream providers failed.';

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
    const isCodeProvider = candidate.provider.providerType === 'code';
    let apiKey: string | null = null;
    let adapterCode: string | null = null;

    let safeBaseUrl = candidate.provider.baseUrl;
    if (!isCodeProvider || (safeBaseUrl && safeBaseUrl !== CODE_DEFAULT_BASE_URL)) {
      const urlSafety = await assertSafeOutboundUrl(safeBaseUrl);
      if (!urlSafety.ok) {
        deferWork(() => recordProviderFailure(candidate.provider.id, 400, urlSafety.error));
        continue;
      }
      safeBaseUrl = urlSafety.baseUrl;
    }

    try {
      const creds = await decryptProviderCredentialsById(candidate.provider.id);
      apiKey = creds?.apiKey ?? null;
      adapterCode = creds?.adapterCode ?? null;
    } catch {
      deferWork(() => recordProviderFailure(candidate.provider.id, 500, 'Server decryption key mismatch'));
      continue;
    }

    if (!apiKey) {
      continue;
    }

    if (isCodeProvider && !adapterCode) {
      deferWork(() => recordProviderFailure(candidate.provider.id, 500, 'Missing code adapter source'));
      continue;
    }

    const upstreamUrl = isCodeProvider
      ? ''
      : buildUpstreamEndpoint(safeBaseUrl, upstreamEndpointPath);
    let effectiveModel = candidate.match.upstreamModelId;
    let effectiveScore = candidate.match.score;
    let upstreamPayload = adaptUpstreamPayload(
      normalizedChatBody,
      effectiveModel,
      upstreamEndpointPath
    );
    let activeCleanup: (() => void) | null = null;

    try {
      let attempt: { response: Response; cleanupAbort: () => void };
      if (isCodeProvider && adapterCode) {
        const codeRes = await executeCodeAdapterToResponse({
          code: adapterCode,
          apiKey,
          baseUrl: safeBaseUrl,
          model: effectiveModel,
          body: upstreamPayload,
          endpointPath: upstreamEndpointPath,
          isStreaming,
          clientSignal: req.signal,
        });
        attempt = { response: codeRes, cleanupAbort: () => {} };
      } else {
        attempt = await sendUpstreamRequest(
          upstreamUrl,
          apiKey,
          upstreamPayload,
          connectTimeoutMs,
          req.signal
        );
      }
      let upstreamRes = attempt.response;
      activeCleanup = attempt.cleanupAbort;
      let usedToolCallFallback = false;

      // If upstream returned non-retryable 4xx, try model fallback, JSON-schema tool-call fallback, or parameter repair
      if (!upstreamRes.ok && !isRetryableHealthStatus(upstreamRes.status)) {
        const errRead1 = await readResponseTextLimited(upstreamRes, MAX_UPSTREAM_ERROR_BYTES);
        let errContent = errRead1.ok ? errRead1.text : `Upstream returned HTTP ${upstreamRes.status}.`;
        activeCleanup();
        activeCleanup = null;

        if (!isCodeProvider && isModelNotFoundError(upstreamRes.status, errContent)) {
          const preRankedAlt = candidate.match.topAlternatives.find(
            (alt) => alt.modelId !== effectiveModel
          );
          const nextAlt = preRankedAlt
            ? { matched: true, upstreamModelId: preRankedAlt.modelId, score: preRankedAlt.score }
            : matchModelUnified(requestedModel, candidate.provider.models, {
                preferredModality,
                excludeModelIds: [effectiveModel],
              });

          if (nextAlt.matched && nextAlt.upstreamModelId !== effectiveModel) {
            effectiveModel = nextAlt.upstreamModelId;
            effectiveScore = nextAlt.score;
            upstreamPayload = adaptUpstreamPayload(
              normalizedChatBody,
              effectiveModel,
              upstreamEndpointPath
            );
            attempt = await sendUpstreamRequest(
              upstreamUrl,
              apiKey,
              upstreamPayload,
              connectTimeoutMs,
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

        // Fallback for HTTP 400 on tool/function calling: internally run JSON schema with output + function_call (enum + "skip")
        if (
          !upstreamRes.ok &&
          upstreamRes.status === 400 &&
          protocol !== 'embeddings' &&
          shouldTriggerToolCallFallback(upstreamRes.status, upstreamPayload, errContent)
        ) {
          const fallbackTools = extractFunctionTools(upstreamPayload);
          const allowedToolNames = fallbackTools.map((t) => t.name);

          const executeFallbackMode = async (mode: 'json_schema' | 'json_object') => {
            const fbPayload = buildToolCallFallbackPayload(upstreamPayload, fallbackTools, mode);
            if (isCodeProvider && adapterCode) {
              const fbRes = await executeCodeAdapterToResponse({
                code: adapterCode,
                apiKey: apiKey!,
                baseUrl: safeBaseUrl,
                model: effectiveModel,
                body: fbPayload,
                endpointPath: upstreamEndpointPath,
                isStreaming: false,
                clientSignal: req.signal,
              });
              return { response: fbRes, cleanupAbort: () => {} };
            }
            return sendUpstreamRequest(
              upstreamUrl,
              apiKey!,
              fbPayload,
              connectTimeoutMs,
              req.signal
            );
          };

          let fbAttempt = await executeFallbackMode('json_schema');
          let fbRes = fbAttempt.response;
          if (!fbRes.ok && fbRes.status === 400) {
            fbAttempt.cleanupAbort();
            fbAttempt = await executeFallbackMode('json_object');
            fbRes = fbAttempt.response;
          }

          if (fbRes.ok) {
            const fbBodyRead = await readResponseTextLimited(fbRes, MAX_UPSTREAM_JSON_BYTES);
            fbAttempt.cleanupAbort();
            if (fbBodyRead.ok) {
              try {
                const fbJson = JSON.parse(fbBodyRead.text) as Record<string, unknown>;
                const assistantText = extractAssistantTextFromChatJson(fbJson);
                const decision = parseToolCallFallbackDecision(assistantText, allowedToolNames);
                const syntheticCompletion = buildChatCompletionFromToolFallback(
                  decision,
                  effectiveModel,
                  fbJson
                );
                usedToolCallFallback = true;
                upstreamRes = new Response(JSON.stringify(syntheticCompletion), {
                  status: 200,
                  headers: { 'Content-Type': 'application/json; charset=utf-8' },
                });
                activeCleanup = () => {};
              } catch {
                // fall through to normal error handling if fallback JSON was malformed
              }
            }
          } else {
            const fbErrRead = await readResponseTextLimited(fbRes, MAX_UPSTREAM_ERROR_BYTES);
            fbAttempt.cleanupAbort();
            if (fbErrRead.ok) {
              errContent = fbErrRead.text;
            }
          }
        }

        if (!isCodeProvider && !upstreamRes.ok && !isRetryableHealthStatus(upstreamRes.status)) {
          const repair = stripUnsupportedParamsFromError(upstreamPayload, errContent);
          if (repair) {
            upstreamPayload = repair.repairedPayload;
            attempt = await sendUpstreamRequest(
              upstreamUrl,
              apiKey,
              upstreamPayload,
              connectTimeoutMs,
              req.signal
            );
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

        // Still a 4xx after self-healing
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
              streaming: isStreaming,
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

      // Failover on auth, rate-limit, redirect, or upstream 5xx errors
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
            streaming: isStreaming,
          });
        });
        continue;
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
          streaming: isStreaming,
        });
      });

      const responseHeaders = buildSuccessRoutingHeaders({
        protocol,
        effectiveModel,
        effectiveScore,
        latencyMs: ttfbMs,
        rateHeaders,
      });
      if (usedToolCallFallback) {
        responseHeaders['X-FreeRouter-Tool-Fallback'] = 'json-schema';
      }

      if (isStreaming && usedToolCallFallback) {
        const fbJsonRead = await readResponseTextLimited(upstreamRes, MAX_UPSTREAM_JSON_BYTES);
        activeCleanup?.();
        if (!fbJsonRead.ok) {
          return replyError(502, fbJsonRead.error, 'upstream_response_too_large');
        }
        let parsedFb: Record<string, unknown>;
        try {
          parsedFb = JSON.parse(fbJsonRead.text) as Record<string, unknown>;
        } catch {
          return replyError(502, 'Upstream returned malformed JSON.', 'invalid_upstream_json');
        }
        const syntheticSse = buildChatSseStreamFromCompletion(parsedFb);
        responseHeaders['Content-Type'] = 'text/event-stream; charset=utf-8';
        responseHeaders['Cache-Control'] = 'no-cache, no-transform';
        responseHeaders['X-Accel-Buffering'] = 'no';

        const translatedStream =
          protocol === 'anthropic'
            ? createChatSseToAnthropicSseStream(syntheticSse, effectiveModel)
            : protocol === 'responses'
              ? createChatSseToResponsesSseStream(syntheticSse, effectiveModel, body)
              : syntheticSse;

        return new NextResponse(translatedStream, {
          status: 200,
          headers: responseHeaders,
        });
      }

      if (isStreaming && upstreamRes.body) {
        responseHeaders['Content-Type'] = 'text/event-stream; charset=utf-8';
        responseHeaders['Cache-Control'] = 'no-cache, no-transform';
        responseHeaders['X-Accel-Buffering'] = 'no';

        const cleanupRef = activeCleanup;
        const idleProtected = createIdleProtectedStream(upstreamRes.body, {
          idleTimeoutMs: STREAM_IDLE_TIMEOUT_MS,
          heartbeatIntervalMs: protocol === 'chat' ? STREAM_HEARTBEAT_MS : 0,
          onIdleTimeout: () => cleanupRef?.(),
          onClientCancel: () => cleanupRef?.(),
        });

        const translatedStream =
          protocol === 'anthropic'
            ? createChatSseToAnthropicSseStream(idleProtected, effectiveModel)
            : protocol === 'responses'
              ? createChatSseToResponsesSseStream(idleProtected, effectiveModel, body)
              : null;

        const finalStream = translatedStream
          ? createIdleProtectedStream(translatedStream, {
              idleTimeoutMs: 0,
              heartbeatIntervalMs: STREAM_HEARTBEAT_MS,
            })
          : idleProtected;

        return new NextResponse(finalStream, {
          status: upstreamRes.status,
          headers: responseHeaders,
        });
      }

      const jsonRead = await readResponseTextLimited(upstreamRes, MAX_UPSTREAM_JSON_BYTES);
      activeCleanup?.();
      if (!jsonRead.ok) {
        return replyError(502, jsonRead.error, 'upstream_response_too_large');
      }

      if (protocol === 'anthropic' || protocol === 'responses') {
        let parsedJson: Record<string, unknown>;
        try {
          parsedJson = JSON.parse(jsonRead.text) as Record<string, unknown>;
        } catch {
          return replyError(502, 'Upstream returned malformed JSON.', 'invalid_upstream_json');
        }

        const translated =
          protocol === 'anthropic'
            ? translateChatJsonToAnthropic(parsedJson, effectiveModel)
            : translateChatJsonToResponses(parsedJson, effectiveModel, body);

        responseHeaders['Content-Type'] = 'application/json; charset=utf-8';
        return new NextResponse(JSON.stringify(translated), {
          status: upstreamRes.status,
          headers: responseHeaders,
        });
      }

      responseHeaders['Content-Type'] = 'application/json; charset=utf-8';
      return new NextResponse(jsonRead.text, {
        status: upstreamRes.status,
        headers: responseHeaders,
      });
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
          streaming: isStreaming,
        });
      });
    }
  }

  if (upstreamAttempts === 0 && locallyRateLimitedCount > 0) {
    return replyError(
      429,
      'All matching providers have reached their configured rate limits. Retry shortly.',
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
