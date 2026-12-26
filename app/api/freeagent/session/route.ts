import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createOrResumeSession, destroySession } from '@/lib/agent-container';
import { sanitizeSessionId } from '@/lib/agent-validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const sessionBodySchema = z
  .object({
    sessionId: z.string().max(80).optional().nullable(),
  })
  .optional();

export async function POST(req: NextRequest) {
  try {
    let rawBody: unknown = undefined;
    try {
      const contentLength = Number(req.headers.get('content-length') || '0');
      if (Number.isFinite(contentLength) && contentLength > 8192) {
        return NextResponse.json({ error: 'Request body too large.' }, { status: 413 });
      }
      const text = await req.text();
      if (text.length > 8192) {
        return NextResponse.json({ error: 'Request body too large.' }, { status: 413 });
      }
      if (text.trim()) {
        rawBody = JSON.parse(text);
      }
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }

    const parsed = sessionBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid session request.' }, { status: 400 });
    }

    const requested = parsed.data?.sessionId ?? null;
    if (requested && !sanitizeSessionId(requested)) {
      return NextResponse.json({ error: 'Malformed session ID.' }, { status: 400 });
    }

    const session = await createOrResumeSession(requested);
    return NextResponse.json({ ok: true, session });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to start session container.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const rawId = req.nextUrl.searchParams.get('sessionId');
    const sessionId = sanitizeSessionId(rawId);
    if (!sessionId) {
      return NextResponse.json({ error: 'Valid sessionId is required.' }, { status: 400 });
    }
    const deleted = await destroySession(sessionId);
    return NextResponse.json({ ok: deleted, sessionId });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to destroy session container.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
