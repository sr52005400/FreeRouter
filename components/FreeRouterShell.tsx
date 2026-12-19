'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { AnimatePresence, MotionConfig, motion, useScroll, useSpring } from 'motion/react';
import { LogOut, Menu, UserCheck, Waypoints, X } from 'lucide-react';
import { AuthProvider, useAuth } from './AuthContext';
import { ErrorBoundary } from './ErrorBoundary';
import OverviewView from './OverviewView';
import ChangelogView from './ChangelogView';
import TosView from './TosView';
import SuggestUpdateDialog from './SuggestUpdateDialog';
import { getVaultStateAction } from '@/app/actions/vault';
import { APP_VERSION } from '@/lib/changelog';
import type { ActiveView, VaultPayload } from '@/lib/types';

function ViewLoadingFallback() {
  return (
    <div className="bg-white border border-slate-200/80 rounded-2xl p-8 text-sm text-slate-500 animate-pulse">
      Loading view...
    </div>
  );
}

function isChunkLoadError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return err.name === 'ChunkLoadError' || /Loading chunk .* failed/i.test(err.message);
}

function loadWithRetry<T>(loader: () => Promise<T>): () => Promise<T> {
  return async () => {
    try {
      return await loader();
    } catch (err) {
      if (!isChunkLoadError(err)) throw err;
      await new Promise((resolve) => setTimeout(resolve, 400));
      return loader();
    }
  };
}

const PlaygroundView = dynamic(loadWithRetry(() => import('./PlaygroundView')), {
  loading: ViewLoadingFallback,
});
const KeyVaultView = dynamic(loadWithRetry(() => import('./KeyVaultView')), {
  loading: ViewLoadingFallback,
});
const DocsView = dynamic(loadWithRetry(() => import('./DocsView')), {
  loading: ViewLoadingFallback,
});

const EMPTY_VAULT: VaultPayload = {
  providers: [],
  stats: {
    totalProviders: 0,
    healthyProviders: 0,
    degradedProviders: 0,
    cooldownProviders: 0,
    totalModels: 0,
    totalRequests: 0,
    avgLatencyMs: 0,
  },
  logs: [],
  encryptionPersistent: false,
};

function FreeRouterWorkspace() {
  const { user, loading: authLoading, signingIn, authError, clearAuthError, signInWithGoogle, signOut, getIdToken } =
    useAuth();
  const originUrl = React.useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => 'https://freerouter.local'
  );

  const [activeView, setActiveView] = useState<ActiveView>('overview');
  const [playgroundModel, setPlaygroundModel] = useState<string | undefined>(undefined);
  const [vault, setVault] = useState<VaultPayload>(EMPTY_VAULT);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [suggestDialogOpen, setSuggestDialogOpen] = useState(false);
  const loadedUidRef = useRef<string | null | undefined>(undefined);

  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 240,
    damping: 34,
    restDelta: 0.001,
  });

  useEffect(() => {
    const syncFromHash = () => {
      const hash = window.location.hash.replace('#', '') as ActiveView;
      if (
        hash === 'overview' ||
        hash === 'playground' ||
        hash === 'vault' ||
        hash === 'docs' ||
        hash === 'changelog' ||
        hash === 'tos'
      ) {
        setActiveView(hash);
      }
    };
    const rafId = window.requestAnimationFrame(syncFromHash);
    window.addEventListener('hashchange', syncFromHash);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('hashchange', syncFromHash);
    };
  }, []);

  const fetchVault = useCallback(async () => {
    try {
      const token = await getIdToken();
      const data = await getVaultStateAction(token);
      setVault(data);
    } catch {
      // keep existing vault snapshot on transient action errors
    }
  }, [getIdToken]);

  useEffect(() => {
    const currentKey = user?.uid ?? null;
    if (loadedUidRef.current === currentKey && !authLoading) {
      return;
    }
    if (loadedUidRef.current === null && currentKey === null) {
      return;
    }
    loadedUidRef.current = currentKey;

    let active = true;
    const load = async () => {
      try {
        const token = user ? await getIdToken() : null;
        const data = await getVaultStateAction(token);
        if (active) {
          setVault(data);
        }
      } catch {
        // ignore transient load failures
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [user, authLoading, getIdToken]);

  const navigate = useCallback((view: ActiveView, prefillModel?: string) => {
    setActiveView(view);
    if (prefillModel) {
      setPlaygroundModel(prefillModel);
    }
    setMobileMenuOpen(false);
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `#${view}`);
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  }, []);

  const baseApiUrl = `${originUrl}/api/v1`;

  const primaryNavItems: Array<{ id: ActiveView; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'playground', label: 'Playground' },
    { id: 'vault', label: 'Key Vault' },
    { id: 'docs', label: 'Docs' },
    { id: 'changelog', label: 'Changelog' },
  ];

  const mobileNavItems: Array<{ id: ActiveView; label: string }> = [
    ...primaryNavItems,
    { id: 'tos', label: 'Terms & Trust' },
  ];

  return (
    <div className="relative min-h-screen flex flex-col overflow-x-clip">
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 bg-hero-aura" />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 bg-architectural-grid"
      />

      <header className="sticky top-0 z-30 bg-[#F8FAFC]/88 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => navigate('overview')}
            className="inline-flex items-center gap-2.5 text-lg font-bold tracking-tight text-slate-950 whitespace-nowrap shrink-0 cursor-pointer group"
          >
            <motion.span
              whileHover={{ rotate: 12 }}
              transition={{ type: 'spring', stiffness: 400, damping: 24 }}
              className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-slate-950 text-white shadow-xs group-hover:bg-blue-600 transition-colors"
            >
              <Waypoints className="w-4 h-4" />
            </motion.span>
            <span>FreeRouter</span>
          </button>

          <nav aria-label="Primary Navigation" className="hidden lg:flex items-center gap-7">
            {primaryNavItems.map((item) => {
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id)}
                  className={`relative py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive ? 'text-slate-950' : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <motion.span
                      layoutId="nav-active-underline"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      aria-hidden="true"
                      className="absolute inset-x-0 -bottom-[17px] h-[2px] bg-blue-600"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            {user ? (
              <motion.button
                type="button"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                onClick={signOut}
                title="Signed in with Google (click to sign out)"
                className="hidden sm:inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-200/90 rounded-lg hover:bg-slate-50 hover:border-slate-300 shadow-2xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span className="max-w-[140px] truncate">{user.displayName || 'Google Account'}</span>
                <LogOut className="w-3.5 h-3.5 text-slate-400" />
              </motion.button>
            ) : (
              <motion.button
                type="button"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                onClick={signInWithGoogle}
                disabled={signingIn}
                className="hidden sm:inline-flex items-center px-4 py-2 text-xs font-semibold text-white bg-slate-950 rounded-lg hover:bg-slate-800 shadow-xs disabled:opacity-60 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {signingIn ? 'Signing in...' : 'Sign in with Google'}
              </motion.button>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              className="lg:hidden p-2 text-slate-700 hover:text-slate-950 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        <motion.div
          aria-hidden="true"
          style={{ scaleX }}
          className="h-[2px] w-full bg-blue-600/80 origin-left pointer-events-none"
        />

        <AnimatePresence>
          {mobileMenuOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="lg:hidden overflow-hidden border-t border-slate-200 bg-white/95 backdrop-blur-md"
            >
              <div className="px-4 py-3 space-y-1">
                {mobileNavItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    className={`block w-full text-left px-3 py-2 text-sm font-medium rounded-lg transition-colors ${
                      activeView === item.id
                        ? 'bg-slate-950 text-white'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-950'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setSuggestDialogOpen(true);
                  }}
                  className="block w-full text-left px-3 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50 rounded-lg transition-colors"
                >
                  Suggest Update
                </button>
                <div className="pt-2 mt-2 border-t border-slate-100">
                  {user ? (
                    <button
                      type="button"
                      onClick={signOut}
                      className="w-full text-left px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 rounded-lg"
                    >
                      Sign out
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={signInWithGoogle}
                      disabled={signingIn}
                      className="w-full px-4 py-2.5 text-xs font-semibold text-white bg-slate-950 rounded-lg disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {signingIn ? 'Signing in...' : 'Sign in with Google'}
                    </button>
                  )}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      <AnimatePresence>
        {authError && (activeView !== 'vault' || Boolean(user)) && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.16 }}
            role="alert"
            className="bg-red-50 border-b border-red-200 text-red-800 text-xs"
          >
            <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-between gap-4">
              <span>{authError}</span>
              <button
                type="button"
                onClick={clearAuthError}
                aria-label="Dismiss authentication error"
                className="text-red-700 hover:text-red-900 font-medium shrink-0 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <main
        className={`flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 ${
          activeView === 'playground' ? 'py-4 sm:py-5' : 'py-8 sm:py-10'
        }`}
      >
        <AnimatePresence mode="wait">
          <motion.div
            key={activeView}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          >
            {activeView === 'overview' && (
              <OverviewView
                baseApiUrl={baseApiUrl}
                stats={vault.stats}
                logs={vault.logs}
                onNavigate={navigate}
                onOpenSuggestUpdate={() => setSuggestDialogOpen(true)}
              />
            )}

            {activeView === 'playground' && (
              <PlaygroundView
                key={playgroundModel ?? 'default'}
                baseApiUrl={baseApiUrl}
                providers={vault.providers}
                initialModel={playgroundModel}
                onNavigate={(view) => navigate(view)}
                onRefreshPool={fetchVault}
              />
            )}

            {activeView === 'vault' && (
              <KeyVaultView
                providers={vault.providers}
                encryptionPersistent={vault.encryptionPersistent}
                onRefresh={fetchVault}
                onOpenTos={() => navigate('tos')}
              />
            )}

            {activeView === 'docs' && <DocsView baseApiUrl={baseApiUrl} onNavigate={navigate} />}

            {activeView === 'changelog' && (
              <ChangelogView
                onNavigate={navigate}
                onOpenSuggestUpdate={() => setSuggestDialogOpen(true)}
              />
            )}

            {activeView === 'tos' && <TosView onNavigate={navigate} />}
          </motion.div>
        </AnimatePresence>
      </main>

      <footer className="border-t border-slate-200/80 bg-white/80 backdrop-blur-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <span>
            FreeRouter · <span className="font-mono text-slate-700">{APP_VERSION}</span> ·
            OpenAI-compatible passthrough proxy at /api/v1
          </span>
          <div className="flex flex-wrap items-center justify-center gap-5">
            <button
              type="button"
              onClick={() => setSuggestDialogOpen(true)}
              className="font-medium text-blue-700 hover:text-blue-800 transition-colors whitespace-nowrap cursor-pointer"
            >
              Suggest Update
            </button>
            <button
              type="button"
              onClick={() => navigate('docs')}
              className="hover:text-slate-950 transition-colors whitespace-nowrap cursor-pointer"
            >
              Docs
            </button>
            <button
              type="button"
              onClick={() => navigate('changelog')}
              className="hover:text-slate-950 transition-colors whitespace-nowrap cursor-pointer"
            >
              Changelog
            </button>
            <button
              type="button"
              onClick={() => navigate('playground')}
              className="hover:text-slate-950 transition-colors whitespace-nowrap cursor-pointer"
            >
              Playground
            </button>
            <button
              type="button"
              onClick={() => navigate('vault')}
              className="hover:text-slate-950 transition-colors whitespace-nowrap cursor-pointer"
            >
              Key Vault
            </button>
            <button
              type="button"
              onClick={() => navigate('tos')}
              className="hover:text-slate-950 transition-colors whitespace-nowrap cursor-pointer"
            >
              Terms &amp; Trust
            </button>
          </div>
        </div>
      </footer>

      {suggestDialogOpen && (
        <SuggestUpdateDialog
          open={suggestDialogOpen}
          onClose={() => setSuggestDialogOpen(false)}
          onNavigate={navigate}
        />
      )}
    </div>
  );
}

export default function FreeRouterShell() {
  return (
    <MotionConfig reducedMotion="user">
      <ErrorBoundary>
        <AuthProvider>
          <FreeRouterWorkspace />
        </AuthProvider>
      </ErrorBoundary>
    </MotionConfig>
  );
}
