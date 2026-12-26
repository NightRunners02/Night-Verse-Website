import {
  collection,
  query,
  limit,
  startAfter,
  getDocs,
  QueryConstraint,
  DocumentSnapshot,
  QueryDocumentSnapshot,
  DocumentData,
} from "firebase/firestore";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { firestoreDb, storage, handleFirestoreError, OperationType } from "./firebase.js";

export const COLLECTIONS = {
  USERS: "users",
  PUBLIC_PROFILES: "public_profiles",
  ADMINS: "admins",
  USER_SETTINGS: "user_settings",
  POSTS: "posts",
  WORKS: "works",
  VIDEOS: "videos",
  COMMENTS: "comments",
  ENGAGEMENTS: "engagements",
  VISIBILITY_SETTINGS: "visibility_settings",
  NOTIFICATIONS: "notifications",
  REPORTS: "reports",
  APPROVALS: "approvals",
  CATEGORIES: "categories",
  TAGS: "tags",
  ACTIVITY_LOGS: "activity_logs",
  SITE_SETTINGS: "site_settings",
  BADGES: "badges",
  BADGE_AWARDS: "badge_awards",
  DOCUMENTATIONS: "documentations",
  DOC_REVISIONS: "doc_revisions",
  CHANGELOGS: "changelogs",
  SUPPORT_TICKETS: "support_tickets",
  TICKET_MESSAGES: "ticket_messages",
} as const;

export const SITE_SETTINGS_DOC_ID = "global";

export function slugify(input: string): string {
  return (input || "item")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 120);
}

/**
 * Recursively strips `undefined` values because Firestore rejects them.
 */
export function sanitizeForFirestore<T>(value: T): T {
  if (value === null || value === undefined) {
    return null as T;
  }
  if (Array.isArray(value)) {
    return value
      .filter((entry) => entry !== undefined)
      .map((entry) => sanitizeForFirestore(entry)) as T;
  }
  if (typeof value === "object") {
    const out: Record<string, any> = {};
    for (const [key, val] of Object.entries(value as Record<string, any>)) {
      if (val !== undefined) {
        out[key] = sanitizeForFirestore(val);
      }
    }
    return out as T;
  }
  return value;
}

/**
 * Guards against storing massive raw base64 blobs inside Firestore documents (> ~900KB).
 */
export function isSafeFirestoreMediaValue(val?: string | null): boolean {
  if (!val) return true;
  if (val.startsWith("data:") && val.length > 750_000) {
    return false;
  }
  return true;
}

export async function fetchPaginatedCollection<T = DocumentData>(
  collectionName: string,
  constraints: QueryConstraint[] = [],
  pageSize = 50,
  cursor?: DocumentSnapshot | null
): Promise<{ items: T[]; lastDoc: QueryDocumentSnapshot | null }> {
  try {
    const colRef = collection(firestoreDb, collectionName);
    const fullConstraints = [
      ...constraints,
      ...(cursor ? [startAfter(cursor)] : []),
      limit(Math.min(Math.max(pageSize, 1), 200)),
    ];
    const snap = await getDocs(query(colRef, ...fullConstraints));
    const items = snap.docs.map((d) => ({ id: d.id, ...(d.data() as T) }));
    const lastDoc = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
    return { items, lastDoc };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, collectionName);
    return { items: [], lastDoc: null };
  }
}

export async function uploadMediaToFirebaseStorage(
  path: string,
  file: Blob | File,
  contentType?: string
): Promise<string> {
  const storageRef = ref(storage, path);
  await uploadBytes(storageRef, file, contentType ? { contentType } : undefined);
  return getDownloadURL(storageRef);
}
