'use client';

import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  isChunkError: boolean;
}

const CHUNK_RELOAD_KEY = 'freerouter_chunk_reload_at';
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;

function isChunkLoadError(error: Error): boolean {
  return error.name === 'ChunkLoadError' || /Loading chunk .* failed/i.test(error.message || '');
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '', isChunkError: false };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const chunkError = isChunkLoadError(error);
    return {
      hasError: true,
      isChunkError: chunkError,
      message: chunkError
        ? 'A newer version of the app was loaded while this tab was open. Reload to continue.'
        : error.message || 'An unexpected interface error occurred.',
    };
  }

  componentDidCatch(error: Error) {
    if (!isChunkLoadError(error) || typeof window === 'undefined') {
      return;
    }
    try {
      const lastAttempt = Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY) || '0');
      const now = Date.now();
      if (!Number.isFinite(lastAttempt) || now - lastAttempt > CHUNK_RELOAD_COOLDOWN_MS) {
        window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
        window.location.reload();
      }
    } catch {
      // Fall back to the manual Reload App button when storage is unavailable.
    }
  }

  handleRecover = () => {
    if (this.state.isChunkError) {
      try {
        window.sessionStorage.removeItem(CHUNK_RELOAD_KEY);
      } catch {
        // ignore storage errors
      }
      window.location.reload();
      return;
    }
    this.setState({ hasError: false, message: '', isChunkError: false });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#FAFAFB] p-6">
          <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-3 text-red-700">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h2 className="text-base font-semibold">
                {this.state.isChunkError ? 'App Update Available' : 'Application Error'}
              </h2>
            </div>
            <p className="text-sm text-slate-600 break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={this.handleRecover}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              {this.state.isChunkError ? 'Reload App' : 'Reload View'}
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
