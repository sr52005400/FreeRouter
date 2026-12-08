import { NextRequest } from 'next/server';
import { buildImageInfoResponse, handleImagePassthrough } from '@/lib/image-proxy';
import { createCorsPreflightResponse } from '@/lib/proxy-handler';

export const dynamic = 'force-dynamic';

export async function OPTIONS() {
  return createCorsPreflightResponse();
}

export async function GET() {
  return buildImageInfoResponse();
}

export async function POST(req: NextRequest) {
  return handleImagePassthrough(req, 'auto');
}
