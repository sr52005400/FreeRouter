'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  getFirebaseClient,
  handleFirestoreError,
  OperationType,
  testFirestoreConnection,
} from '@/lib/firebase-client';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  signingIn: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  getIdToken: (forceRefresh?: boolean) => Promise<string | null>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const syncInFlight = new Map<string, Promise<void>>();
let activeSignInPromise: Promise<void> | null = null;

function formatAuthError(err: unknown): string | null {
  const code = (err as { code?: string })?.code;
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return null;
  }
  if (code === 'auth/popup-blocked') {
    return 'Popup was blocked by your browser. Please allow popups for this site and try again.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This domain is not authorized for Google Sign-In in your Firebase project settings.';
  }
  if (code === 'auth/web-storage-unsupported') {
    return 'Browser storage is disabled or blocked in this iframe. Enable cookies/storage and try again.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while contacting Google Sign-In. Check your connection and try again.';
  }
  return err instanceof Error ? err.message : 'Google sign-in failed.';
}

function syncUserProfileDocument(user: User): Promise<void> {
  if (!user.emailVerified || !user.email) {
    return Promise.resolve();
  }

  const existingPromise = syncInFlight.get(user.uid);
  if (existingPromise) {
    return existingPromise;
  }

  const run = (async () => {
    const userPath = `users/${user.uid}`;
    const displayName = (user.displayName || user.email!.split('@')[0] || 'Contributor').slice(0, 120);
    const photoURL = user.photoURL ? user.photoURL.slice(0, 512) : undefined;

    try {
      const { db } = await getFirebaseClient();
      const ref = doc(db, 'users', user.uid);
      const snap = await getDocFromServer(ref);
      if (!snap.exists()) {
        await setDoc(ref, {
          uid: user.uid,
          displayName,
          email: user.email,
          ...(photoURL ? { photoURL } : {}),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(ref, {
          displayName,
          email: user.email,
          ...(photoURL ? { photoURL } : {}),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(err, OperationType.WRITE, userPath);
      }
      console.warn('Profile sync warning:', err);
    } finally {
      syncInFlight.delete(user.uid);
    }
  })();

  syncInFlight.set(user.uid, run);
  return run;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;

    void getFirebaseClient()
      .then(({ auth }) => {
        if (!active) return;
        void testFirestoreConnection();
        unsubscribe = onAuthStateChanged(auth, (nextUser) => {
          setUser(nextUser);
          setLoading(false);
          if (nextUser) {
            void syncUserProfileDocument(nextUser).catch((err) => {
              console.error('Failed to sync user profile:', err);
            });
          }
        });
      })
      .catch((err) => {
        if (!active) return;
        console.error('Failed to initialize auth:', err);
        setLoading(false);
      });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  const signInWithGoogle = useCallback(() => {
    if (activeSignInPromise) {
      return activeSignInPromise;
    }

    setAuthError(null);
    setSigningIn(true);

    const run = (async () => {
      try {
        const { auth, googleProvider } = await getFirebaseClient();
        const result = await signInWithPopup(auth, googleProvider);
        if (result.user) {
          await syncUserProfileDocument(result.user);
        }
      } catch (err) {
        const message = formatAuthError(err);
        if (message) {
          setAuthError(message);
        }
      } finally {
        activeSignInPromise = null;
        setSigningIn(false);
      }
    })();

    activeSignInPromise = run;
    return run;
  }, []);

  const signOut = useCallback(async () => {
    setAuthError(null);
    const { auth } = await getFirebaseClient();
    await firebaseSignOut(auth);
  }, []);

  const getIdToken = useCallback(
    async (forceRefresh = false): Promise<string | null> => {
      const { auth } = await getFirebaseClient();
      if (!auth.currentUser) return null;
      return auth.currentUser.getIdToken(forceRefresh);
    },
    []
  );

  const clearAuthError = useCallback(() => setAuthError(null), []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        signingIn,
        authError,
        signInWithGoogle,
        signOut,
        getIdToken,
        clearAuthError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
