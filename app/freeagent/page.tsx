import type { Metadata, Viewport } from 'next';
import React, { Suspense } from 'react';
import FreeAgentWorkspace from '@/components/freeagent/FreeAgentWorkspace';

export const metadata: Metadata = {
  title: 'FreeAgent — Containerized AI Workspace · FreeRouter',
  description:
    'Autonomous coding and research workspace powered by the Vercel AI SDK harness, isolated session containers, DuckDuckGo web search, and instant /apps/public publishing.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
};

export default function FreeAgentPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center text-sm text-slate-500">
          Loading FreeAgent workspace...
        </div>
      }
    >
      <FreeAgentWorkspace />
    </Suspense>
  );
}
