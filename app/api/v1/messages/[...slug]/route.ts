import { NextRequest } from 'next/server';
import { handleAnthropicSubpath } from '@/lib/anthropic-route-helper';
import { createCorsPreflightResponse } from '@/lib/proxy-handler';

export const dynamic = 'force-dynamic';

export async function OPTIONS() {
  return createCorsPreflightResponse();
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string[] }> }
) {
  const { slug } = await context.params;
  return handleAnthropicSubpath(req, slug);
}
