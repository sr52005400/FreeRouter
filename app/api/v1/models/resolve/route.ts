import { NextRequest, NextResponse } from 'next/server';
import { getProviderCandidateMetadata } from '@/lib/db';
import { buildMetaModels, findMetaModelGroup } from '@/lib/meta-models';
import { parseModelId, serializeModelId } from '@/lib/model-recognizer';
import { PUBLIC_PROXY_CORS_HEADERS, createCorsPreflightResponse } from '@/lib/proxy-handler';
import { selectProviderCandidates } from '@/lib/router-selector';
import {
  containsControlChars,
  readJsonBodyLimited,
} from '@/lib/security';

export const dynamic = 'force-dynamic';

export async function OPTIONS() {
  return createCorsPreflightResponse();
}

export async function POST(req: NextRequest) {
  const bodyRead = await readJsonBodyLimited(req, 64 * 1024);
  if (!bodyRead.ok) {
    return NextResponse.json(
      { error: bodyRead.error },
      { status: bodyRead.status, headers: PUBLIC_PROXY_CORS_HEADERS }
    );
  }
  const body = bodyRead.data as {
    model?: unknown;
    models?: unknown;
    modality?: unknown;
  };

  const queries = Array.isArray(body.models)
    ? body.models
        .filter(
          (m): m is string =>
            typeof m === 'string' &&
            m.trim().length > 0 &&
            m.trim().length <= 200 &&
            !containsControlChars(m)
        )
        .slice(0, 20)
    : typeof body.model === 'string' &&
        body.model.trim().length > 0 &&
        body.model.trim().length <= 200 &&
        !containsControlChars(body.model)
      ? [body.model.trim()]
      : [];

  if (queries.length === 0) {
    return NextResponse.json(
      { error: 'Provide a non-empty, valid "model" string or "models" array.' },
      { status: 400, headers: PUBLIC_PROXY_CORS_HEADERS }
    );
  }

  const explicitModality =
    body.modality === 'chat' || body.modality === 'embeddings' || body.modality === 'image'
      ? body.modality
      : undefined;
  let candidates;
  try {
    candidates = await getProviderCandidateMetadata();
  } catch {
    return NextResponse.json(
      { error: 'Database is temporarily unavailable. Retry shortly.' },
      { status: 503, headers: PUBLIC_PROXY_CORS_HEADERS }
    );
  }

  const now = Date.now();
  const metaCollection = buildMetaModels(candidates, now);

  const results = queries.map((query) => {
    const serializedQuery = serializeModelId(query);
    const parsed = parseModelId(serializedQuery);
    const preferredModality: 'chat' | 'embeddings' | 'image' =
      explicitModality ??
      (parsed.modality === 'embeddings'
        ? 'embeddings'
        : parsed.modality === 'image'
          ? 'image'
          : 'chat');
    const ranked = selectProviderCandidates(candidates, serializedQuery, now, {
      preferredModality,
    });
    const metaGroup = findMetaModelGroup(serializedQuery, metaCollection.groups);

    return {
      query: serializedQuery,
      parsed,
      meta_model: metaGroup
        ? {
            id: metaGroup.id,
            is_meta_model: metaGroup.isMetaModel,
            merged_models: metaGroup.mergedModels,
            healthy_providers: metaGroup.healthyProviders,
          }
        : null,
      routable: ranked.length > 0,
      matched_providers: ranked.map((r, index) => ({
        provider_id: `route-${index + 1}`,
        provider_label: `Healthy Pool Route #${index + 1}`,
        upstream_model_id: r.match.upstreamModelId,
        match_score: r.match.score,
        composite_score: r.compositeScore,
        avg_latency_ms: r.provider.avgLatencyMs,
        status: r.provider.status,
        reason: r.match.reason,
        top_alternatives: r.match.topAlternatives,
      })),
    };
  });

  return NextResponse.json(
    queries.length === 1 && !Array.isArray(body.models) ? results[0] : { results },
    { headers: PUBLIC_PROXY_CORS_HEADERS }
  );
}
