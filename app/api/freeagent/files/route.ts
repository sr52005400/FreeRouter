import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  deleteWorkspaceEntry,
  listWorkspaceFiles,
  readWorkspaceFile,
  writeWorkspaceFile,
} from '@/lib/agent-container';
import { MAX_WORKSPACE_FILE_BYTES, sanitizeSessionId } from '@/lib/agent-validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const fileActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('write'),
    sessionId: z.string().min(8).max(80),
    path: z.string().min(1).max(300),
    content: z.string().max(MAX_WORKSPACE_FILE_BYTES),
  }),
  z.object({
    action: z.literal('delete'),
    sessionId: z.string().min(8).max(80),
    path: z.string().min(1).max(300),
  }),
]);

export async function GET(req: NextRequest) {
  try {
    const sessionId = sanitizeSessionId(req.nextUrl.searchParams.get('sessionId'));
    if (!sessionId) {
      return NextResponse.json({ error: 'Valid sessionId is required.' }, { status: 400 });
    }

    const filePath = req.nextUrl.searchParams.get('path');
    if (filePath && filePath.trim()) {
      const file = await readWorkspaceFile(sessionId, filePath);
      return NextResponse.json({ ok: true, file });
    }

    const subPath = req.nextUrl.searchParams.get('dir') || '';
    const files = await listWorkspaceFiles(sessionId, subPath);
    return NextResponse.json({ ok: true, files });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to access workspace files.';
    const status = /escapes|outside|invalid/i.test(message) ? 400 : /ENOENT/i.test(message) ? 404 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const parsed = fileActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid file operation.' },
        { status: 400 }
      );
    }

    const sessionId = sanitizeSessionId(parsed.data.sessionId);
    if (!sessionId) {
      return NextResponse.json({ error: 'Valid sessionId is required.' }, { status: 400 });
    }

    if (parsed.data.action === 'write') {
      const saved = await writeWorkspaceFile(sessionId, parsed.data.path, parsed.data.content);
      return NextResponse.json({ ok: true, file: saved });
    }

    const deleted = await deleteWorkspaceEntry(sessionId, parsed.data.path);
    return NextResponse.json({ ok: true, deleted });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'File operation failed.';
    const status = /escapes|outside|invalid|limit|empty/i.test(message) ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
