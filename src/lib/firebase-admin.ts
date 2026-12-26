import { cert, getApp, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json';

function initAdminApp() {
  if (getApps().length > 0) return getApp();

  const rawServiceAccount = process.env['FIREBASE_SERVICE_ACCOUNT_JSON']?.trim();
  const projectId =
    process.env['FIREBASE_PROJECT_ID']?.trim() || firebaseConfig.projectId;

  if (rawServiceAccount) {
    try {
      const parsed = JSON.parse(rawServiceAccount) as ServiceAccount;
      return initializeApp({
        credential: cert(parsed),
        projectId: parsed.projectId ?? projectId,
      });
    } catch {
      console.error(
        '[Amaanat] FIREBASE_SERVICE_ACCOUNT_JSON is invalid JSON; falling back to default credentials.'
      );
    }
  }

  return initializeApp({ projectId });
}

const adminApp = initAdminApp();

export const adminAuth = getAuth(adminApp);

