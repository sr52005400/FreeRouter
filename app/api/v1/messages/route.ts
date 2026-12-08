import { NextRequest } from 'next/server';
import { buildAnthropicInfoResponse } from '@/lib/anthropic-route-helper';
import { createCorsPreflightResponse, handleOpenAiPassthrough } from '@/lib/proxy-handler';

export const dynamic = 'force-dynamic';

export async function OPTIONS() {
  return createCorsPreflightResponse();
}

export async function GET() {
  return buildAnthropicInfoResponse();
}

export async function POST(req: NextRequest) {
  return handleOpenAiPassthrough(req, '/api/v1/messages');
}
