import { NextResponse } from 'next/server';
import { getProviderCandidateMetadata } from '@/lib/db';
import { buildLiveModelsList } from '@/lib/models-list';
import { PUBLIC_PROXY_CORS_HEADERS, createCorsPreflightResponse } from '@/lib/proxy-handler';

export const dynamic = 'force-dynamic';

export async function OPTIONS() {
  return createCorsPreflightResponse();
}

export async function GET() {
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
      { status: 503, headers: PUBLIC_PROXY_CORS_HEADERS }
    );
  }

  const liveModels = buildLiveModelsList(candidates, now);

  return NextResponse.json(
    {
      object: 'list',
      data: liveModels,
    },
    { headers: PUBLIC_PROXY_CORS_HEADERS }
  );
}
