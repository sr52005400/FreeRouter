import fs from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

interface FirebaseAppletConfigFile {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket?: string;
  messagingSenderId?: string;
}

let cachedPublicConfig: FirebaseAppletConfigFile | null = null;

export async function GET() {
  try {
    if (!cachedPublicConfig) {
      const configPath = path.join(process.cwd(), 'firebase-applet-config.json');
      const raw = await fs.readFile(configPath, 'utf8');
      const parsed = JSON.parse(raw) as FirebaseAppletConfigFile;
      cachedPublicConfig = {
        projectId: parsed.projectId,
        appId: parsed.appId,
        apiKey: parsed.apiKey,
        authDomain: parsed.authDomain,
        firestoreDatabaseId: parsed.firestoreDatabaseId,
        storageBucket: parsed.storageBucket || '',
        messagingSenderId: parsed.messagingSenderId || '',
      };
    }

    return NextResponse.json(cachedPublicConfig, {
      headers: {
        'Cache-Control': 'public, max-age=300, stale-while-revalidate=600',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return NextResponse.json(
      { error: 'Firebase client configuration unavailable.' },
      { status: 500 }
    );
  }
}
