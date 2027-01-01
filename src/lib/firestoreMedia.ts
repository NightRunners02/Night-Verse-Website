import { useEffect, useState } from "react";
import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { auth, firestoreDb } from "./firebase.js";
import { COLLECTIONS } from "./firestore.js";

export const FIRESTORE_MEDIA_PREFIX = "firestore-media://";
export const FIRESTORE_STORAGE_PATH_PREFIX = "firestore://media_assets/";

// 512 KiB raw binary Bytes per chunk document (safely below Firestore's 1 MiB doc limit)
export const FIRESTORE_CHUNK_SIZE = 512 * 1024;
export const MAX_FIRESTORE_CHUNKS = 64;
export const FIRESTORE_BINARY_CEILING_MB = Math.floor((MAX_FIRESTORE_CHUNKS * FIRESTORE_CHUNK_SIZE) / (1024 * 1024)); // 32 MB

// Default upload limits (aligned with Firestore chunked binary storage capacity)
export const DEFAULT_MAX_PHOTO_SIZE_MB = 5;
export const DEFAULT_MAX_VIDEO_SIZE_MB = 25;
export const MAX_FIRESTORE_IMAGE_MB = DEFAULT_MAX_PHOTO_SIZE_MB;
export const MAX_FIRESTORE_VIDEO_MB = DEFAULT_MAX_VIDEO_SIZE_MB;

// Maximum policy values an Admin can configure in System Settings (stored in MB; 1 GB = 1024 MB)
export const ADMIN_MAX_CONFIGURABLE_PHOTO_MB = 2048; // 2 GB
export const ADMIN_MAX_CONFIGURABLE_VIDEO_MB = 10240; // 10 GB

export type UploadSizeUnit = "MB" | "GB";

export function formatUploadLimitMB(mb: number): string {
  const safe = Number.isFinite(mb) && mb > 0 ? mb : 1;
  if (safe >= 1024) {
    const gb = safe / 1024;
    const formatted = Number.isInteger(gb) ? String(gb) : gb.toFixed(gb % 0.5 === 0 ? 1 : 2).replace(/\.?0+$/, "");
    return `${formatted} GB`;
  }
  const rounded = Number.isInteger(safe) ? String(safe) : safe.toFixed(1).replace(/\.0$/, "");
  return `${rounded} MB`;
}

export function splitMBToDisplay(mb: number): { value: number; unit: UploadSizeUnit } {
  const safe = Number.isFinite(mb) && mb > 0 ? mb : 1;
  if (safe >= 1024 && safe % 1024 === 0) {
    return { value: safe / 1024, unit: "GB" };
  }
  if (safe >= 1024 && safe % 256 === 0) {
    return { value: Number((safe / 1024).toFixed(2)), unit: "GB" };
  }
  return { value: Math.round(safe), unit: "MB" };
}

export function toMBFromUnit(value: number, unit: UploadSizeUnit): number {
  const raw = Number(value);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return Math.round(unit === "GB" ? raw * 1024 : raw);
}

export function buildPhotoLimitExceededMessage(maxMB: number): string {
  return `Upload gagal. Ukuran file foto melebihi batas maksimal ${formatUploadLimitMB(maxMB)} yang ditetapkan oleh Admin.`;
}

export function buildVideoLimitExceededMessage(maxMB: number): string {
  return `Upload gagal. Ukuran file video melebihi batas maksimal ${formatUploadLimitMB(maxMB)} yang ditetapkan oleh Admin.`;
}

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
 * Unified media field priority shared by LandingPage, ExploreFeed, and ContentLightbox
 * so cards and lightboxes always resolve the exact same persistent source order.
 */
export function getMediaImageCandidates(
  item: Record<string, any> | null | undefined,
  contentType?: "photo" | "blog" | "video" | string
): string[] {
  if (!item) return [];
  const kind = String(contentType || item.itemType || item.type || "photo").toLowerCase();
  const extraMediaUrls = Array.isArray(item.mediaUrls) ? item.mediaUrls : [];
  const rawList: Array<unknown> =
    kind === "blog"
      ? [
          item.thumbnailUrl,
          item.thumbnailURL,
          item.thumbnail,
          item.coverUrl,
          item.imageUrl,
          item.url,
          item.downloadURL,
          item.mediaUrl,
          ...extraMediaUrls,
        ]
      : kind === "video"
      ? [
          item.thumbnailUrl,
          item.thumbnailURL,
          item.thumbnail,
          item.coverUrl,
          item.posterUrl,
        ]
      : [
          item.url,
          item.downloadURL,
          item.mediaUrl,
          item.imageUrl,
          item.thumbnailUrl,
          item.thumbnailURL,
          item.thumbnail,
          ...extraMediaUrls,
        ];

  const seen = new Set<string>();
  const persistent: string[] = [];
  const blobs: string[] = [];

  for (const val of rawList) {
    if (typeof val !== "string") continue;
    const trimmed = val.trim();
    if (
      !trimmed ||
      trimmed === "undefined" ||
      trimmed === "null" ||
      trimmed === "about:blank"
    ) {
      continue;
    }
    if (trimmed.startsWith("data:video/")) continue;
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);
    if (trimmed.startsWith("blob:")) {
      blobs.push(trimmed);
    } else {
      persistent.push(trimmed);
    }
  }

  // Prefer persistent URLs (firestore-media://, https://, /, data:image/) over session-scoped blob: URLs
  return persistent.length > 0 ? persistent : blobs;
}

/**
 * React hook that resolves a `firestore-media://` URL to a playable Blob URL.
 * Returns external URLs immediately without any network call.
 * Calling `retry()` evicts any cached Blob URL for that asset and re-fetches from Firestore.
 */
export function useResolvedMediaUrl(
  url?: string | null,
  mimeTypeHint?: string
): { resolvedUrl: string; loading: boolean; error: string | null; retry: () => void } {
  const [retryTick, setRetryTick] = useState(0);
  const isFs = isFirestoreMediaUrl(url);
  const assetId = isFs ? extractFirestoreMediaId(url) : null;
  const cached = assetId && retryTick === 0 ? resolvedUrlCache.get(assetId)?.objectUrl : undefined;

  const [state, setState] = useState<{
    source: string;
    resolvedUrl: string;
    loading: boolean;
    error: string | null;
    tick: number;
  }>(() => ({
    source: url || "",
    resolvedUrl: isFs ? cached || "" : url || "",
    loading: Boolean(isFs && !cached),
    error: null,
    tick: 0,
  }));

  useEffect(() => {
    const src = url || "";
    if (!src) {
      setState({ source: "", resolvedUrl: "", loading: false, error: null, tick: retryTick });
      return;
    }
    if (!isFirestoreMediaUrl(src)) {
      setState({ source: src, resolvedUrl: src, loading: false, error: null, tick: retryTick });
      return;
    }
    const id = extractFirestoreMediaId(src);
    if (retryTick > 0 && id) {
      evictFirestoreMediaCache(id);
    }
    const hit = id && retryTick === 0 ? resolvedUrlCache.get(id)?.objectUrl : undefined;
    if (hit) {
      setState({ source: src, resolvedUrl: hit, loading: false, error: null, tick: retryTick });
      return;
    }

    let cancelled = false;
    setState({ source: src, resolvedUrl: "", loading: true, error: null, tick: retryTick });
    resolveFirestoreMediaUrl(src, mimeTypeHint)
      .then((objectUrl) => {
        if (!cancelled) {
          setState({ source: src, resolvedUrl: objectUrl, loading: false, error: null, tick: retryTick });
        }
      })
      .catch((err: any) => {
        if (!cancelled) {
          setState({
            source: src,
            resolvedUrl: "",
            loading: false,
            error: err?.message || "Gagal memuat media dari Firestore.",
            tick: retryTick,
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [url, mimeTypeHint, retryTick]);

  const retry = () => {
    const id = extractFirestoreMediaId(url);
    if (id) evictFirestoreMediaCache(id);
    setRetryTick((t) => t + 1);
  };

  const isFresh = state.source === (url || "") && state.tick === retryTick;
  return {
    resolvedUrl: isFresh ? state.resolvedUrl : isFs ? cached || "" : url || "",
    loading: isFresh ? state.loading : Boolean(isFs && !cached),
    error: isFresh ? state.error : null,
    retry,
  };
}
