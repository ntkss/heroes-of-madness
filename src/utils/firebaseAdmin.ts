import {
  App,
  cert,
  getApps,
  initializeApp,
  ServiceAccount,
} from "firebase-admin/app";
import { Auth, getAuth } from "firebase-admin/auth";
import { Firestore, getFirestore } from "firebase-admin/firestore";

const ADMIN_APP_NAME = "hom-firebase-admin";

let cachedApp: App | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;

function resolveServiceAccount(): ServiceAccount | null {
  const rawJson = (process.env.FIREBASE_SERVICE_ACCOUNT_KEY || "").trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson) as {
        project_id?: string;
        projectId?: string;
        client_email?: string;
        clientEmail?: string;
        private_key?: string;
        privateKey?: string;
      };
      const projectId =
        parsed.project_id ||
        parsed.projectId ||
        process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
      const clientEmail = parsed.client_email || parsed.clientEmail;
      const privateKey = (
        parsed.private_key ||
        parsed.privateKey ||
        ""
      ).replace(/\\n/g, "\n");
      if (projectId && clientEmail && privateKey) {
        return { projectId, clientEmail, privateKey };
      }
    } catch (err) {
      console.warn(
        "[Firebase Admin] Invalid FIREBASE_SERVICE_ACCOUNT_KEY JSON:",
        err,
      );
    }
  }

  const projectId = (
    process.env.FIREBASE_ADMIN_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    ""
  ).trim();
  const clientEmail = (process.env.FIREBASE_ADMIN_CLIENT_EMAIL || "").trim();
  const privateKey = (process.env.FIREBASE_ADMIN_PRIVATE_KEY || "")
    .replace(/\\n/g, "\n")
    .trim();

  if (projectId && clientEmail && privateKey) {
    return { projectId, clientEmail, privateKey };
  }

  return null;
}

/**
 * Returns initialized Firebase Admin SDK instances (`adminApp`, `adminAuth`, `adminDb`),
 * or `null` when service-account credentials are not configured yet.
 */
export function getFirebaseAdmin(): {
  app: App;
  adminAuth: Auth;
  adminDb: Firestore;
} | null {
  if (cachedApp && cachedAuth && cachedDb) {
    return { app: cachedApp, adminAuth: cachedAuth, adminDb: cachedDb };
  }

  const existing = getApps().find((a) => a.name === ADMIN_APP_NAME);
  if (existing) {
    cachedApp = existing;
    cachedAuth = getAuth(existing);
    cachedDb = getFirestore(existing);
    return { app: cachedApp, adminAuth: cachedAuth, adminDb: cachedDb };
  }

  const serviceAccount = resolveServiceAccount();
  if (!serviceAccount) {
    return null;
  }

  try {
    const app = initializeApp(
      {
        credential: cert(serviceAccount),
        projectId: serviceAccount.projectId,
      },
      ADMIN_APP_NAME,
    );
    cachedApp = app;
    cachedAuth = getAuth(app);
    cachedDb = getFirestore(app);
    return { app: cachedApp, adminAuth: cachedAuth, adminDb: cachedDb };
  } catch (err) {
    console.error("[Firebase Admin] Initialization failed:", err);
    return null;
  }
}

export function isFirebaseAdminConfigured(): boolean {
  return getFirebaseAdmin() !== null;
}
