import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { executeInSession } from '@/lib/agent-container';
import { sanitizeSessionId } from '@/lib/agent-validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const terminalSchema = z.object({
  sessionId: z.string().min(8).max(80),
  command: z.string().min(1).max(2000),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const parsed = terminalSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid terminal request.' },
        { status: 400 }
      );
    }

    const sessionId = sanitizeSessionId(parsed.data.sessionId);
    if (!sessionId) {
      return NextResponse.json({ error: 'Valid sessionId is required.' }, { status: 400 });
    }

    const result = await executeInSession(sessionId, parsed.data.command);
    if (result.blocked) {
      return NextResponse.json({ ...result, error: result.stderr }, { status: 403 });
    }
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terminal execution failed.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
