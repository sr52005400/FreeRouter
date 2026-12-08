import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import firebaseConfig from '../firebase-applet-config.json';

export interface VerifiedUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
}

function getAdminAuth() {
  if (!firebaseConfig.projectId || firebaseConfig.projectId === 'remixed-project-id') {
    throw new Error('Firebase projectId is not configured.');
  }
  const app = getApps().length
    ? getApp()
    : initializeApp({ projectId: firebaseConfig.projectId });
  return getAuth(app);
}

export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedUser | null> {
  const trimmed = typeof idToken === 'string' ? idToken.trim() : '';
  if (!trimmed) {
    return null;
  }

  try {
    const decoded = await getAdminAuth().verifyIdToken(trimmed);
    if (decoded.firebase?.sign_in_provider === 'anonymous') {
      return null;
    }
    return {
      uid: decoded.uid,
      email: decoded.email ?? null,
      emailVerified: Boolean(decoded.email_verified),
      name: typeof decoded.name === 'string' ? decoded.name : null,
    };
  } catch {
    return null;
  }
}

export async function verifyBearerToken(req: Request): Promise<VerifiedUser | null> {
  const authHeader = req.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }

  return verifyFirebaseIdToken(authHeader.slice('Bearer '.length));
}
