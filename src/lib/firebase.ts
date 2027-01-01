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

// Use official Firebase Auth session persistence (no manual localStorage/sessionStorage tokens)
if (typeof window !== "undefined") {
  setPersistence(auth, browserLocalPersistence).catch((err) => {
    console.warn("[NightVerse Firebase Auth] Persistence notice:", err?.message || err);
  });
}

export const FIRESTORE_UPGRADE_URL =
  firebaseConfig.projectId && firebaseConfig.firestoreDatabaseId
    ? `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/data?openUpgradeDialog=true`
    : "https://console.firebase.google.com/";

let quotaExceeded = false;
let quotaExceededMessage: string | null = null;
const quotaListeners = new Set<(exceeded: boolean, message: string | null) => void>();

export function isQuotaExceededError(error: unknown): boolean {
  const code = typeof (error as any)?.code === "string" ? (error as any).code.toLowerCase() : "";
  const msg = (error instanceof Error ? error.message : String(error || "")).toLowerCase();
  return (
    code === "resource-exhausted" ||
    msg.includes("quota limit exceeded") ||
    msg.includes("quota exceeded") ||
    msg.includes("free daily read units") ||
    msg.includes("free daily write units")
  );
}

export function isFirestoreQuotaExceeded(): boolean {
  return quotaExceeded;
}

export function getFirestoreQuotaMessage(): string | null {
  return quotaExceededMessage;
}

export function markFirestoreQuotaExceeded(message?: string): void {
  const nextMsg =
    message ||
    "Kuota harian Cloud Firestore (free tier) telah tercapai. Kuota akan direset otomatis pukul 00:00 waktu Pasifik.";
  if (quotaExceeded && quotaExceededMessage === nextMsg) return;
  const wasExceeded = quotaExceeded;
  quotaExceeded = true;
  quotaExceededMessage = nextMsg;
  if (!wasExceeded) {
    console.warn("[NightVerse Firestore Quota]", nextMsg, "Detail:", FIRESTORE_UPGRADE_URL);
  }
  quotaListeners.forEach((cb) => {
    try {
      cb(true, quotaExceededMessage);
    } catch {
      // Ignore listener errors
    }
  });
}

export function resetFirestoreQuotaState(): void {
  if (!quotaExceeded) return;
  quotaExceeded = false;
  quotaExceededMessage = null;
  quotaListeners.forEach((cb) => {
    try {
      cb(false, null);
    } catch {
      // Ignore listener errors
    }
  });
}

export function onFirestoreQuotaChange(
  listener: (exceeded: boolean, message: string | null) => void
): () => void {
  quotaListeners.add(listener);
  listener(quotaExceeded, quotaExceededMessage);
  return () => {
    quotaListeners.delete(listener);
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
  rethrow = false
): FirestoreErrorInfo {
  const rawMessage = error instanceof Error ? error.message : String(error);
  const errInfo: FirestoreErrorInfo = {
    error: rawMessage,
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

  if (isQuotaExceededError(error)) {
    const alreadyTripped = quotaExceeded;
    markFirestoreQuotaExceeded(
      "Kuota baca harian Cloud Firestore (free tier) sudah habis. Kuota direset setiap pukul 00:00 waktu Pasifik."
    );
    if (!alreadyTripped) {
      console.warn("[NightVerse Firestore Quota Exceeded]", path || operationType);
    }
  } else {
    console.error("[NightVerse Firestore Error]", JSON.stringify(errInfo));
  }

  if (rethrow) {
    throw new Error(JSON.stringify(errInfo));
  }
  return errInfo;
}

export async function testConnection(): Promise<{
  connected: boolean;
  offline: boolean;
}> {
  if (quotaExceeded) {
    return { connected: false, offline: false };
  }
  try {
    await getDocFromServer(doc(firestoreDb, "site_settings", "global"));
    return { connected: true, offline: false };
  } catch (error) {
    if (isQuotaExceededError(error)) {
      markFirestoreQuotaExceeded(
        "Kuota baca harian Cloud Firestore (free tier) sudah habis. Kuota direset setiap pukul 00:00 waktu Pasifik."
      );
      return { connected: false, offline: false };
    }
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
