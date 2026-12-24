import { NextRequest, NextResponse } from 'next/server';
import { readWorkspaceRawAsset } from '@/lib/agent-container';
import { sanitizeSessionId } from '@/lib/agent-validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SANDBOX_CSP =
  "sandbox allow-scripts allow-forms allow-pointer-lock allow-modals; default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob: https: http:;";

function injectBaseHref(html: string, baseHref: string): string {
  if (/<base\s/i.test(html)) return html;
  const tag = `<base href="${baseHref}" />`;
  if (/<head[^>]*>/i.test(html)) {
    return html.replace(/<head[^>]*>/i, (match) => `${match}\n  ${tag}`);
  }
  return `${tag}\n${html}`;
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ sessionId: string; asset?: string[] }> }
) {
  const { sessionId: rawSessionId, asset } = await context.params;
  const sessionId = sanitizeSessionId(rawSessionId);
  if (!sessionId) {
    return NextResponse.json({ error: 'Invalid session ID.' }, { status: 400 });
  }

  const assetPath = Array.isArray(asset) && asset.length > 0 ? asset.join('/') : '';
  const result = await readWorkspaceRawAsset(sessionId, assetPath);

  if (!result.ok) {
    return new NextResponse(
      result.status === 404 ? 'File not found in workspace.' : 'Unable to load workspace asset.',
      { status: result.status }
    );
  }

  const headers = new Headers({
    'Content-Type': result.contentType,
    'Content-Security-Policy': SANDBOX_CSP,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  });

  if (result.contentType.startsWith('text/html')) {
    const html = injectBaseHref(
      result.data.toString('utf8'),
      `/api/freeagent/preview/${sessionId}/`
    );
    return new NextResponse(html, { status: 200, headers });
  }

  return new NextResponse(new Uint8Array(result.data), { status: 200, headers });
}
