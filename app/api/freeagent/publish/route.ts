import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { listPublishedApps, publishSessionToDomain } from '@/lib/agent-container';
import { sanitizeSessionId } from '@/lib/agent-validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const publishSchema = z.object({
  sessionId: z.string().min(8).max(80),
  domain: z.string().min(2).max(120),
  sourceSubdir: z.string().max(200).optional(),
});

export async function GET() {
  try {
    const apps = await listPublishedApps();
    return NextResponse.json({ ok: true, apps });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to list published apps.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const parsed = publishSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid publish request.' },
        { status: 400 }
      );
    }

    const sessionId = sanitizeSessionId(parsed.data.sessionId);
    if (!sessionId) {
      return NextResponse.json({ error: 'Valid sessionId is required.' }, { status: 400 });
    }

    const result = await publishSessionToDomain({
      sessionId,
      domain: parsed.data.domain,
      sourceSubdir: parsed.data.sourceSubdir,
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }

    return NextResponse.json({
      ok: true,
      app: result.record,
      republished: result.republished,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Publish failed.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
