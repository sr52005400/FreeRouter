import { NextRequest, NextResponse } from 'next/server';
import { APP_VERSION } from '@/lib/changelog';
import { verifyBearerToken } from '@/lib/firebase-admin';
import { runAutonomousUpdateAgent } from '@/lib/github-update-agent';
import { checkRateLimit, getClientIp, readJsonBodyLimited } from '@/lib/security';
import {
  GITHUB_OWNER,
  GITHUB_REPO,
  MAX_SUGGESTION_CHARS,
  UPDATE_MODEL_ID,
  isCreatorAccount,
  normalizeSuggestionText,
} from '@/lib/update-suggester';

export const dynamic = 'force-dynamic';

const MAX_BODY_BYTES = 32 * 1024;
const TEN_MINUTES_MS = 10 * 60 * 1000;

export async function POST(req: NextRequest) {
  const user = await verifyBearerToken(req);
  const creator = isCreatorAccount(user);
  const clientIp = getClientIp(req);

  const limit = checkRateLimit(
    'suggest-update',
    creator ? `creator:${user?.uid}` : clientIp,
    creator ? 30 : 5,
    TEN_MINUTES_MS
  );
  if (!limit.allowed) {
    return NextResponse.json(
      {
        status: 'unavailable',
        version: APP_VERSION,
        model: UPDATE_MODEL_ID,
        repository: `${GITHUB_OWNER}/${GITHUB_REPO}`,
        bypassCreator: creator,
        summary: 'Too many update suggestions submitted recently.',
        error: `Please wait ${limit.retryAfterSeconds} seconds before submitting another update suggestion.`,
      },
      {
        status: 429,
        headers: {
          'Retry-After': String(limit.retryAfterSeconds),
          'Cache-Control': 'no-store',
        },
      }
    );
  }

  const bodyResult = await readJsonBodyLimited(req, MAX_BODY_BYTES);
  if (!bodyResult.ok) {
    return NextResponse.json(
      {
        status: 'unavailable',
        version: APP_VERSION,
        model: UPDATE_MODEL_ID,
        repository: `${GITHUB_OWNER}/${GITHUB_REPO}`,
        bypassCreator: creator,
        summary: 'Invalid request body.',
        error: bodyResult.error,
      },
      { status: bodyResult.status, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const rawSuggestion =
    typeof bodyResult.data.suggestion === 'string' ? bodyResult.data.suggestion : '';
  const suggestion = normalizeSuggestionText(rawSuggestion).slice(0, MAX_SUGGESTION_CHARS + 10);

  const requesterLabel = creator
    ? 'Verified Creator'
    : user?.name
      ? user.name
      : user?.email
        ? 'Signed-in Contributor'
        : 'Community Contributor';

  const result = await runAutonomousUpdateAgent({
    suggestion,
    isCreator: creator,
    requesterLabel,
  });

  const httpStatus =
    result.status === 'pr_created'
      ? 200
      : result.status === 'rejected_rules'
        ? 422
        : result.status === 'no_changes'
          ? 200
          : 503;

  return NextResponse.json(result, {
    status: httpStatus,
    headers: { 'Cache-Control': 'no-store' },
  });
}
