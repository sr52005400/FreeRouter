import { NextRequest } from 'next/server';
import { handleImagePassthrough } from '@/lib/image-proxy';
import { createCorsPreflightResponse } from '@/lib/proxy-handler';

export const dynamic = 'force-dynamic';

export async function OPTIONS() {
  return createCorsPreflightResponse();
}

export async function POST(req: NextRequest) {
  return handleImagePassthrough(req, 'generations');
}
