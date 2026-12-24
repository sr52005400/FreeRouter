import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createOrResumeSession } from '@/lib/agent-container';
import { sanitizeSessionId } from '@/lib/agent-validation';
import { runFreeAgentTurn } from '@/lib/freeagent-harness';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const chatSchema = z.object({
  sessionId: z.string().min(8).max(80).optional().nullable(),
  model: z.string().min(1).max(160),
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().min(1).max(16_000),
      })
    )
    .min(1)
    .max(40),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const parsed = chatSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid agent chat request.' },
        { status: 400 }
      );
    }

    if (parsed.data.sessionId && !sanitizeSessionId(parsed.data.sessionId)) {
      return NextResponse.json({ error: 'Malformed session ID.' }, { status: 400 });
    }

    const session = await createOrResumeSession(parsed.data.sessionId ?? null);
    const turn = await runFreeAgentTurn({
      sessionId: session.sessionId,
      model: parsed.data.model,
      backend: session.backend,
      messages: parsed.data.messages,
    });

    if (!turn.ok) {
      return NextResponse.json(
        {
          ...turn,
          sessionId: session.sessionId,
          error: turn.error || 'Agent run failed.',
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ...turn,
      sessionId: session.sessionId,
      session,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to run FreeAgent turn.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
