import { NextRequest, NextResponse } from 'next/server';
import { readPublishedAppAsset } from '@/lib/agent-container';
import { normalizePublishDomain } from '@/lib/agent-validation';
import {
  buildHostedAssetHeaders,
  buildHostedPreflightHeaders,
  rewriteHostedCss,
  rewriteHostedHtml,
} from '@/lib/public-hosting';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function safeDecodeSegments(segments?: string[]): string | null {
  if (!Array.isArray(segments) || segments.length === 0) return '';
  try {
    return segments.map((s) => decodeURIComponent(s)).join('/');
  } catch {
    return null;
  }
}

async function handleAssetRequest(
  context: { params: Promise<{ domain: string; asset?: string[] }> },
  method: 'GET' | 'HEAD'
) {
  const { domain: rawDomain, asset } = await context.params;
  const normalized = normalizePublishDomain(rawDomain);
  if (!normalized.ok) {
    return new NextResponse('Invalid domain.', { status: 400 });
  }

  const assetPath = safeDecodeSegments(asset);
  if (assetPath === null) {
    return new NextResponse('Malformed asset path.', { status: 400 });
  }

  const result = await readPublishedAppAsset(normalized.domain, assetPath);
  if (!result.ok) {
    return new NextResponse(
      result.status === 404
        ? `No app is published at /apps/public/${normalized.domain}.`
        : 'Unable to serve published asset.',
      { status: result.status }
    );
  }

  const headers = buildHostedAssetHeaders(result.contentType);
  if (method === 'HEAD') {
    return new NextResponse(null, { status: 200, headers });
  }

  const rootPrefix = `/apps/public/${normalized.domain}`;
  if (result.contentType.startsWith('text/html')) {
    const html = rewriteHostedHtml(
      result.data.toString('utf8'),
      rootPrefix,
      result.resolvedPath
    );
    return new NextResponse(html, { status: 200, headers });
  }

  if (result.contentType.startsWith('text/css')) {
    const css = rewriteHostedCss(result.data.toString('utf8'), rootPrefix);
    return new NextResponse(css, { status: 200, headers });
  }

  return new NextResponse(new Uint8Array(result.data), { status: 200, headers });
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ domain: string; asset?: string[] }> }
) {
  return handleAssetRequest(context, 'GET');
}

export async function HEAD(
  _req: NextRequest,
  context: { params: Promise<{ domain: string; asset?: string[] }> }
) {
  return handleAssetRequest(context, 'HEAD');
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: buildHostedPreflightHeaders() });
}
