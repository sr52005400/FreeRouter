'use client';

import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';

export interface FirebaseClientConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket?: string;
  messagingSenderId?: string;
}

export interface FirebaseSingleton {
  app: ReturnType<typeof initializeApp>;
  db: ReturnType<typeof getFirestore>;
  auth: ReturnType<typeof getAuth>;
  googleProvider: GoogleAuthProvider;
}

const globalForFirebase = globalThis as typeof globalThis & {
  __freerouterFirebase?: FirebaseSingleton;
  __freerouterFirebasePromise?: Promise<FirebaseSingleton>;
};

async function initFirebaseSingleton(): Promise<FirebaseSingleton> {
  if (typeof window === 'undefined') {
    throw new Error('Firebase Web SDK must run in the browser.');
  }

  const res = await fetch('/api/firebase-config', {
    method: 'GET',
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error('Failed to load Firebase configuration.');
  }

  const cfg = (await res.json()) as FirebaseClientConfig;
  const app = getApps().length
    ? getApp()
    : initializeApp({
        apiKey: cfg.apiKey,
        authDomain: cfg.authDomain,
        projectId: cfg.projectId,
        storageBucket: cfg.storageBucket,
        messagingSenderId: cfg.messagingSenderId,
        appId: cfg.appId,
      });

  const db = getFirestore(app, cfg.firestoreDatabaseId);
  const auth = getAuth(app);
  const googleProvider = new GoogleAuthProvider();
  googleProvider.setCustomParameters({ prompt: 'select_account' });

  const singleton = { app, db, auth, googleProvider };
  globalForFirebase.__freerouterFirebase = singleton;
  return singleton;
}

export async function getFirebaseClient(): Promise<FirebaseSingleton> {
  if (globalForFirebase.__freerouterFirebase) {
    return globalForFirebase.__freerouterFirebase;
  }
  if (!globalForFirebase.__freerouterFirebasePromise) {
    globalForFirebase.__freerouterFirebasePromise = initFirebaseSingleton().catch((err) => {
      globalForFirebase.__freerouterFirebasePromise = undefined;
      throw err;
    });
  }
  return globalForFirebase.__freerouterFirebasePromise;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const currentUser = globalForFirebase.__freerouterFirebase?.auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionChecked = false;
export async function testFirestoreConnection(): Promise<void> {
  if (connectionChecked) return;
  connectionChecked = true;
  try {
    const { db } = await getFirebaseClient();
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
