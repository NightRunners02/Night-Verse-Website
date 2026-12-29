import { useEffect, useState } from "react";
import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { auth, firestoreDb } from "./firebase.js";
import { COLLECTIONS } from "./firestore.js";

export const FIRESTORE_MEDIA_PREFIX = "firestore-media://";
export const FIRESTORE_STORAGE_PATH_PREFIX = "firestore://media_assets/";

// 512 KiB raw binary Bytes per chunk document (safely below Firestore's 1 MiB doc limit)
export const FIRESTORE_CHUNK_SIZE = 512 * 1024;
export const MAX_FIRESTORE_VIDEO_MB = 25;
export const MAX_FIRESTORE_IMAGE_MB = 5;
export const HARD_MAX_FIRESTORE_VIDEO_MB = 30;
export const HARD_MAX_FIRESTORE_IMAGE_MB = 15;
export const MAX_FIRESTORE_CHUNKS = 64;

interface CachedEntry {
  objectUrl: string;
  mimeType: string;
  size: number;
}

const resolvedUrlCache = new Map<string, CachedEntry>();
const inflightResolvers = new Map<string, Promise<string>>();

export function isFirestoreMediaUrl(url?: string | null): boolean {
  return typeof url === "string" && url.startsWith(FIRESTORE_MEDIA_PREFIX);
}

export function extractFirestoreMediaId(url?: string | null): string | null {
  if (!isFirestoreMediaUrl(url)) return null;
  const raw = String(url).slice(FIRESTORE_MEDIA_PREFIX.length).trim();
  const id = raw.split(/[?#]/)[0].trim();
  return id || null;
}

export function buildFirestoreMediaUrl(assetId: string): string {
  return `${FIRESTORE_MEDIA_PREFIX}${assetId}`;
}

export function buildFirestoreStoragePath(assetId: string): string {
  return `${FIRESTORE_STORAGE_PATH_PREFIX}${assetId}/chunks`;
}

export function formatChunkDocId(index: number): string {
  return String(index).padStart(5, "0");
}

/**
 * Revokes and removes a cached Blob URL when its Firestore media asset is deleted.
 */
export function evictFirestoreMediaCache(assetId: string): void {
  const entry = resolvedUrlCache.get(assetId);
  if (entry) {
    try {
      URL.revokeObjectURL(entry.objectUrl);
    } catch {
      // Ignore revoke errors
    }
    resolvedUrlCache.delete(assetId);
  }
  inflightResolvers.delete(assetId);
}

function toUint8Array(raw: unknown): Uint8Array | null {
  if (!raw) return null;
  if (raw instanceof Uint8Array) return raw;
  if (typeof (raw as any).toUint8Array === "function") {
    return (raw as any).toUint8Array() as Uint8Array;
  }
  if (raw instanceof ArrayBuffer) {
    return new Uint8Array(raw);
  }
  return null;
}

/**
 * Reads all binary chunks for `firestore-media://{assetId}` from Cloud Firestore,
 * assembles them into a Blob, and returns a cached `blob:` URL for playback.
 * Non-Firestore URLs (https://, http://, /, data:, blob:) are returned unchanged.
 */
export async function resolveFirestoreMediaUrl(
  url?: string | null,
  mimeTypeHint?: string
): Promise<string> {
  if (!url) return "";
  const assetId = extractFirestoreMediaId(url);
  if (!assetId) return url;

  const cached = resolvedUrlCache.get(assetId);
  if (cached) return cached.objectUrl;

  const inflight = inflightResolvers.get(assetId);
  if (inflight) return inflight;

  const task = (async () => {
    try {
      const parentRef = doc(firestoreDb, COLLECTIONS.MEDIA_ASSETS, assetId);
      const parentSnap = await getDoc(parentRef);
      if (!parentSnap.exists()) {
        throw new Error("File media tidak ditemukan di Firestore (mungkin sudah dihapus).");
      }
      const parentData = parentSnap.data() as Record<string, any>;
      const visibility = parentData.visibility === "private" ? "private" : "public";
      const currentUid = auth.currentUser?.uid;

      const chunksCol = collection(firestoreDb, COLLECTIONS.MEDIA_ASSETS, assetId, "chunks");
      const chunkQuery =
        visibility === "public"
          ? query(chunksCol, where("visibility", "==", "public"))
          : currentUid && parentData.ownerId === currentUid
          ? query(chunksCol, where("ownerId", "==", currentUid))
          : query(chunksCol);

      const snap = await getDocs(chunkQuery);
      if (snap.empty) {
        throw new Error("Data binary media tidak ditemukan di Firestore (mungkin sudah dihapus).");
      }

      const sortedDocs = [...snap.docs].sort(
        (a, b) => Number(a.data().chunkIndex ?? 0) - Number(b.data().chunkIndex ?? 0)
      );

      const parts: BlobPart[] = [];
      let totalSize = 0;
      let resolvedMime = mimeTypeHint || parentData.mimeType || "";

      for (const docSnap of sortedDocs) {
        const data = docSnap.data() as Record<string, any>;
        const bytes = toUint8Array(data.data);
        if (!bytes) continue;
        // Copy into a standard ArrayBuffer-backed Uint8Array for Blob typing compatibility
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        parts.push(copy);
        totalSize += copy.byteLength;
        if (!resolvedMime && typeof data.mimeType === "string" && data.mimeType) {
          resolvedMime = data.mimeType;
        }
      }

      if (parts.length === 0) {
        throw new Error("Data binary media kosong atau rusak.");
      }

      const blob = new Blob(parts, {
        type: resolvedMime || "application/octet-stream",
      });
      const objectUrl = URL.createObjectURL(blob);
      resolvedUrlCache.set(assetId, {
        objectUrl,
        mimeType: blob.type,
        size: totalSize,
      });
      return objectUrl;
    } finally {
      inflightResolvers.delete(assetId);
    }
  })();

  inflightResolvers.set(assetId, task);
  return task;
}

/**
 * React hook that resolves a `firestore-media://` URL to a playable Blob URL.
 * Returns external URLs immediately without any network call.
 */
export function useResolvedMediaUrl(
  url?: string | null,
  mimeTypeHint?: string
): { resolvedUrl: string; loading: boolean; error: string | null } {
  const isFs = isFirestoreMediaUrl(url);
  const assetId = isFs ? extractFirestoreMediaId(url) : null;
  const cached = assetId ? resolvedUrlCache.get(assetId)?.objectUrl : undefined;

  const [state, setState] = useState<{
    source: string;
    resolvedUrl: string;
    loading: boolean;
    error: string | null;
  }>(() => ({
    source: url || "",
    resolvedUrl: isFs ? cached || "" : url || "",
    loading: Boolean(isFs && !cached),
    error: null,
  }));

  useEffect(() => {
    const src = url || "";
    if (!src) {
      setState({ source: "", resolvedUrl: "", loading: false, error: null });
      return;
    }
    if (!isFirestoreMediaUrl(src)) {
      setState({ source: src, resolvedUrl: src, loading: false, error: null });
      return;
    }
    const id = extractFirestoreMediaId(src);
    const hit = id ? resolvedUrlCache.get(id)?.objectUrl : undefined;
    if (hit) {
      setState({ source: src, resolvedUrl: hit, loading: false, error: null });
      return;
    }

    let cancelled = false;
    setState({ source: src, resolvedUrl: "", loading: true, error: null });
    resolveFirestoreMediaUrl(src, mimeTypeHint)
      .then((objectUrl) => {
        if (!cancelled) {
          setState({ source: src, resolvedUrl: objectUrl, loading: false, error: null });
        }
      })
      .catch((err: any) => {
        if (!cancelled) {
          setState({
            source: src,
            resolvedUrl: "",
            loading: false,
            error: err?.message || "Gagal memuat media dari Firestore.",
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [url, mimeTypeHint]);

  return {
    resolvedUrl: state.source === (url || "") ? state.resolvedUrl : isFs ? cached || "" : url || "",
    loading: state.source === (url || "") ? state.loading : Boolean(isFs && !cached),
    error: state.source === (url || "") ? state.error : null,
  };
}
