import { initializeApp, getApps, getApp, FirebaseApp } from "firebase/app";
import {
  getFirestore,
  Firestore,
  doc,
  getDocFromServer,
} from "firebase/firestore";
import {
  getAuth,
  Auth,
  setPersistence,
  browserLocalPersistence,
} from "firebase/auth";
import { getStorage, FirebaseStorage } from "firebase/storage";
import appletConfig from "../../firebase-applet-config.json";

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string;
    email?: string | null;
    emailVerified?: boolean;
    isAnonymous?: boolean;
    tenantId?: string | null;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

const env = typeof import.meta !== "undefined" ? import.meta.env : undefined;

export const firebaseConfig = {
  apiKey: env?.VITE_FIREBASE_API_KEY || appletConfig.apiKey,
  authDomain: env?.VITE_FIREBASE_AUTH_DOMAIN || appletConfig.authDomain,
  projectId: env?.VITE_FIREBASE_PROJECT_ID || appletConfig.projectId,
  storageBucket: env?.VITE_FIREBASE_STORAGE_BUCKET || appletConfig.storageBucket,
  messagingSenderId:
    env?.VITE_FIREBASE_MESSAGING_SENDER_ID || appletConfig.messagingSenderId,
  appId: env?.VITE_FIREBASE_APP_ID || appletConfig.appId,
  firestoreDatabaseId:
    env?.VITE_FIREBASE_DATABASE_ID || appletConfig.firestoreDatabaseId,
};

export const isFirebaseConfigured = (): boolean =>
  Boolean(firebaseConfig.projectId && firebaseConfig.apiKey && firebaseConfig.appId);

export const firebaseApp: FirebaseApp = getApps().length
  ? getApp()
  : initializeApp(firebaseConfig);

// Explicitly target the provisioned Firestore named database ID
export const firestoreDb: Firestore = firebaseConfig.firestoreDatabaseId
  ? getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId)
  : getFirestore(firebaseApp);

export const auth: Auth = getAuth(firebaseApp);
export const storage: FirebaseStorage = getStorage(firebaseApp);

// Use official Firebase Auth session persistence (no manual localStorage/sessionStorage tokens)
if (typeof window !== "undefined") {
  setPersistence(auth, browserLocalPersistence).catch((err) => {
    console.warn("[NightVerse Firebase Auth] Persistence notice:", err?.message || err);
  });
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
  rethrow = false
): FirestoreErrorInfo {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error("[NightVerse Firestore Error]", JSON.stringify(errInfo));
  if (rethrow) {
    throw new Error(JSON.stringify(errInfo));
  }
  return errInfo;
}

export async function testConnection(): Promise<{
  connected: boolean;
  offline: boolean;
}> {
  try {
    await getDocFromServer(doc(firestoreDb, "site_settings", "global"));
    return { connected: true, offline: false };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const offline = message.toLowerCase().includes("the client is offline");
    if (offline) {
      console.error(
        "[NightVerse Firebase] Client appears offline. Check Firebase project configuration and internet connection."
      );
      return { connected: false, offline: true };
    }
    // Any server response (including permission-denied or not-found) confirms connectivity
    return { connected: true, offline: false };
  }
}
