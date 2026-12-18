'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { LogOut, Menu, UserCheck, Waypoints, X } from 'lucide-react';
import { AuthProvider, useAuth } from './AuthContext';
import { ErrorBoundary } from './ErrorBoundary';
import OverviewView from './OverviewView';
import PlaygroundView from './PlaygroundView';
import KeyVaultView from './KeyVaultView';
import DocsView from './DocsView';
import ChangelogView from './ChangelogView';
import TosView from './TosView';
import { getVaultStateAction } from '@/app/actions/vault';
import { APP_VERSION } from '@/lib/changelog';
import type { ActiveView, VaultPayload } from '@/lib/types';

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
  const { user, signingIn, authError, clearAuthError, signInWithGoogle, signOut, getIdToken } =
    useAuth();
  const originUrl = React.useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => 'https://freerouter.local'
  );

  const [activeView, setActiveView] = useState<ActiveView>('overview');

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
  const [playgroundModel, setPlaygroundModel] = useState<string | undefined>(undefined);
  const [vault, setVault] = useState<VaultPayload>(EMPTY_VAULT);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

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
  }, [user, getIdToken]);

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

  const navItems: Array<{ id: ActiveView; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'playground', label: 'Playground' },
    { id: 'vault', label: 'Key Vault' },
    { id: 'docs', label: 'Docs' },
    { id: 'changelog', label: 'Changelog' },
    { id: 'tos', label: 'Terms & Trust' },
  ];

  return (
    <div className="relative min-h-screen flex flex-col overflow-x-clip">
      {/* Subtle Architectural Grid & Atmospheric Light */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 bg-hero-aura"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 bg-architectural-grid"
      />

      {/* Top Bar Contract: Zone 1 (Wordmark + Version) — Zone 2 (Single-line links) — Zone 3 (1 primary action) */}
      <header className="sticky top-0 z-30 bg-[#F8FAFC]/88 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          {/* Zone 1: Brand wordmark + version link */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => navigate('overview')}
              className="inline-flex items-center gap-2.5 text-lg font-bold tracking-tight text-slate-950 whitespace-nowrap shrink-0 cursor-pointer group"
            >
              <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-slate-950 text-white shadow-xs group-hover:bg-blue-600 transition-colors">
                <Waypoints className="w-4 h-4" />
              </span>
              <span>FreeRouter</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('changelog')}
              aria-label={`View changelog (${APP_VERSION})`}
              className="hidden sm:inline-flex items-center px-2 py-0.5 text-[11px] font-mono font-medium text-blue-700 bg-blue-50/90 border border-blue-200/80 rounded-md hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {APP_VERSION}
            </button>
          </div>

          {/* Zone 2: Navigation links with shared-element spring underline */}
          <nav aria-label="Primary Navigation" className="hidden lg:flex items-center gap-6">
            {navItems.map((item) => {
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
                      className="absolute inset-x-0 -bottom-[17px] h-[2px] bg-blue-600 rounded-full"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="flex items-center gap-3 shrink-0">
            {user ? (
              <motion.button
                type="button"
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

        {/* Animated Mobile Drawer */}
        <AnimatePresence>
          {mobileMenuOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="lg:hidden overflow-hidden border-t border-slate-200 bg-white/95 backdrop-blur-md"
            >
              <div className="px-4 py-3 space-y-1.5">
                {navItems.map((item) => (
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

      {/* Main Content */}
      <main
        className={`flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 ${
          activeView === 'playground' ? 'py-4 sm:py-5' : 'py-8 sm:py-10'
        }`}
      >
        <AnimatePresence mode="wait">
          <motion.div
            key={activeView}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
            {activeView === 'overview' && (
              <OverviewView
                baseApiUrl={baseApiUrl}
                stats={vault.stats}
                logs={vault.logs}
                onNavigate={navigate}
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

            {activeView === 'changelog' && <ChangelogView onNavigate={navigate} />}

            {activeView === 'tos' && <TosView onNavigate={navigate} />}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Minimal Footer */}
      <footer className="border-t border-slate-200/80 bg-white/80 backdrop-blur-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <span>FreeRouter {APP_VERSION} · OpenAI-compatible passthrough proxy at /api/v1</span>
          <div className="flex flex-wrap items-center gap-5">
            <button
              type="button"
              onClick={() => navigate('docs')}
              className="hover:text-slate-950 transition-colors cursor-pointer"
            >
              API Documentation
            </button>
            <button
              type="button"
              onClick={() => navigate('changelog')}
              className="hover:text-slate-950 transition-colors cursor-pointer"
            >
              Changelog
            </button>
            <button
              type="button"
              onClick={() => navigate('playground')}
              className="hover:text-slate-950 transition-colors cursor-pointer"
            >
              Playground
            </button>
            <button
              type="button"
              onClick={() => navigate('vault')}
              className="hover:text-slate-950 transition-colors cursor-pointer"
            >
              Key Vault
            </button>
            <button
              type="button"
              onClick={() => navigate('tos')}
              className="hover:text-slate-950 transition-colors cursor-pointer"
            >
              Terms &amp; Trust
            </button>
          </div>
        </div>
      </footer>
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
