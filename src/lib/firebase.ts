import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type UserCredential,
} from 'firebase/auth';
import defaultFirebaseConfig from '../../firebase-applet-config.json';

const env = import.meta.env as Record<string, string | undefined>;
const firebaseConfig = {
  ...defaultFirebaseConfig,
  ...(env.VITE_FIREBASE_PROJECT_ID ? { projectId: env.VITE_FIREBASE_PROJECT_ID } : {}),
  ...(env.VITE_FIREBASE_APP_ID ? { appId: env.VITE_FIREBASE_APP_ID } : {}),
  ...(env.VITE_FIREBASE_API_KEY ? { apiKey: env.VITE_FIREBASE_API_KEY } : {}),
  ...(env.VITE_FIREBASE_AUTH_DOMAIN ? { authDomain: env.VITE_FIREBASE_AUTH_DOMAIN } : {}),
  ...(env.VITE_FIREBASE_STORAGE_BUCKET ? { storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET } : {}),
  ...(env.VITE_FIREBASE_MESSAGING_SENDER_ID
    ? { messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID }
    : {}),
};

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

export function getFirebaseAuthErrorMessage(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';

  switch (code) {
    case 'auth/unauthorized-domain':
      return "This site's domain must be added in Firebase > Authentication > Settings > Authorized domains.";
    case 'auth/popup-blocked':
      return 'The sign-in popup was blocked by your browser. Redirecting to Google sign-in instead…';
    case 'auth/popup-closed-by-user':
      return 'Sign-in window was closed before completing login. Please try again or use Guest demo mode.';
    case 'auth/cancelled-popup-request':
      return 'Another sign-in attempt was started. Please wait a moment and try again.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Google sign-in. Check your connection and retry, or use Guest demo mode.';
    case 'auth/operation-not-allowed':
      return 'Google sign-in is not enabled in Firebase Authentication > Sign-in method.';
    default:
      return 'Could not complete Google sign-in right now. You can retry or continue in Guest demo mode.';
  }
}

export async function signInWithGoogle(): Promise<{
  mode: 'popup' | 'redirect';
  credential?: UserCredential;
}> {
  try {
    const credential = await signInWithPopup(auth, googleAuthProvider);
    return { mode: 'popup', credential };
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';

    // Never redirect on explicit user close or unauthorized domain (redirect fails identically on unauthorized domain)
    if (
      code === 'auth/popup-closed-by-user' ||
      code === 'auth/unauthorized-domain' ||
      code === 'auth/operation-not-allowed' ||
      code === 'auth/network-request-failed'
    ) {
      throw err;
    }

    // Fall back to full-page redirect when popup is blocked or unsupported in iframe/mobile browsers
    await signInWithRedirect(auth, googleAuthProvider);
    return { mode: 'redirect' };
  }
}

export async function consumeRedirectSignIn(): Promise<{
  credential: UserCredential | null;
  errorMessage: string | null;
}> {
  try {
    const credential = await getRedirectResult(auth);
    return { credential, errorMessage: null };
  } catch (err) {
    return { credential: null, errorMessage: getFirebaseAuthErrorMessage(err) };
  }
}

export const logOut = () => signOut(auth);

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('User must be signed in.');
  }
  const token = await user.getIdToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  headers.set('X-Requested-With', 'Amaanat-Client');
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers, credentials: 'same-origin' });
}

export async function syncSessionCookie(user: { getIdToken: () => Promise<string> }): Promise<void> {
  try {
    const idToken = await user.getIdToken();
    await fetch('/api/session/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
        'X-Requested-With': 'Amaanat-Client',
      },
      body: JSON.stringify({}),
    });
  } catch {
    // Non-fatal in offline/preview contexts; Bearer token continues to authenticate requests
  }
}

export async function clearSessionCookie(): Promise<void> {
  try {
    await fetch('/api/session/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'X-Requested-With': 'Amaanat-Client',
      },
    });
  } catch {
    // Ignore network error during sign-out
  }
}

