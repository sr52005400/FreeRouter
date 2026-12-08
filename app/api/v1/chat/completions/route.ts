import { NextRequest } from 'next/server';
import { createCorsPreflightResponse, handleOpenAiPassthrough } from '@/lib/proxy-handler';

export const dynamic = 'force-dynamic';

export async function OPTIONS() {
  return createCorsPreflightResponse();
}

export async function POST(req: NextRequest) {
  return handleOpenAiPassthrough(req, '/chat/completions');
}
