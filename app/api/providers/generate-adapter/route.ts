import { NextRequest, NextResponse } from 'next/server';
import { verifyFirebaseIdToken } from '@/lib/firebase-admin';
import { generateProviderAdapterWithGemini } from '@/lib/provider-adapter-generator';
import { readJsonBodyLimited } from '@/lib/security';

export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 16 * 1024;

export async function POST(req: NextRequest): Promise<NextResponse> {
  const authHeader = req.headers.get('authorization') ?? '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const idToken = match?.[1]?.trim() ?? '';

  const user = idToken ? await verifyFirebaseIdToken(idToken) : null;
  if (!user) {
    return NextResponse.json(
      { ok: false, error: 'Sign in with Google to generate a provider adapter.' },
      { status: 401 }
    );
  }

  const bodyRead = await readJsonBodyLimited(req, MAX_BODY_BYTES);
  if (!bodyRead.ok) {
    return NextResponse.json({ ok: false, error: bodyRead.error }, { status: bodyRead.status });
  }

  const providerDescription =
    typeof bodyRead.data.providerDescription === 'string'
      ? bodyRead.data.providerDescription
      : '';
  const baseUrl =
    typeof bodyRead.data.baseUrl === 'string' ? bodyRead.data.baseUrl : undefined;
  const models = Array.isArray(bodyRead.data.models)
    ? bodyRead.data.models.filter((m): m is string => typeof m === 'string').slice(0, 20)
    : undefined;

  const result = await generateProviderAdapterWithGemini({
    providerDescription,
    baseUrl,
    models,
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: result.statusCode }
    );
  }

  return NextResponse.json(result, { status: 200 });
}
