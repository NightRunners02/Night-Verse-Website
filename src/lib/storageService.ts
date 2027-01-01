import {
  Bytes,
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  collection,
  query,
  where,
  getDocs,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { firestoreDb, auth, isFirebaseConfigured, handleFirestoreError, OperationType } from "./firebase.js";
import { COLLECTIONS, sanitizeForFirestore } from "./firestore.js";
import {
  FIRESTORE_CHUNK_SIZE,
  FIRESTORE_BINARY_CEILING_MB,
  DEFAULT_MAX_VIDEO_SIZE_MB,
  DEFAULT_MAX_PHOTO_SIZE_MB,
  ADMIN_MAX_CONFIGURABLE_VIDEO_MB,
  ADMIN_MAX_CONFIGURABLE_PHOTO_MB,
  MAX_FIRESTORE_CHUNKS,
  formatUploadLimitMB,
  buildPhotoLimitExceededMessage,
  buildVideoLimitExceededMessage,
  buildFirestoreMediaUrl,
  buildFirestoreStoragePath,
  extractFirestoreMediaId,
  evictFirestoreMediaCache,
  formatChunkDocId,
  isFirestoreMediaUrl,
} from "./firestoreMedia.js";
import type { MediaAsset, MediaAssetType, Video, VideoProcessingStatus, User, SystemSettings } from "../types.js";

export const ALLOWED_VIDEO_MIMES = [
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/x-m4v",
  "video/ogg",
  "video/x-matroska",
  "video/x-msvideo",
];

export const ALLOWED_VIDEO_EXTS = ["mp4", "webm", "mov", "m4v", "ogv", "mkv", "avi"];

export const ALLOWED_IMAGE_MIMES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
];

export const ALLOWED_IMAGE_EXTS = ["jpg", "jpeg", "png", "webp", "gif"];

/**
 * Unified cancellation handle for chunked Firestore uploads.
 */
export interface UploadHandle {
  cancel: () => void;
}

export interface VideoDbStatus {
  configured: boolean;
  engine: "firestore-chunked-bytes";
  maxVideoSizeMB: number;
  maxImageSizeMB: number;
  message: string;
}

export function sanitizeFileName(name: string): string {
  const cleaned = String(name || "file")
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/_+/g, "_")
    .slice(0, 100);
  return cleaned || "file";
}

export function getFileExtension(fileName: string, fallback = "bin"): string {
  const parts = String(fileName || "").split(".");
  if (parts.length < 2) return fallback;
  const ext = (parts.pop() || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return ext || fallback;
}

export function computeFileFingerprint(file: File): string {
  return `${file.name.toLowerCase()}__${file.size}__${file.lastModified || 0}`;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

export interface EffectiveUploadLimits {
  maxImageMB: number;
  maxVideoMB: number;
  maxImageLabel: string;
  maxVideoLabel: string;
  binaryCeilingMB: number;
  allowedImageExts: string[];
  allowedVideoExts: string[];
  allowedAllExts: string[];
}

export function getEffectiveUploadLimits(settings?: Partial<SystemSettings> | null): EffectiveUploadLimits {
  const rawImg = Number(settings?.maxImageSizeMB);
  const rawVid = Number(settings?.maxVideoSizeMB);
  const maxImageMB = Number.isFinite(rawImg) && rawImg > 0
    ? Math.min(ADMIN_MAX_CONFIGURABLE_PHOTO_MB, Math.max(1, rawImg))
    : DEFAULT_MAX_PHOTO_SIZE_MB;
  const maxVideoMB = Number.isFinite(rawVid) && rawVid > 0
    ? Math.min(ADMIN_MAX_CONFIGURABLE_VIDEO_MB, Math.max(1, rawVid))
    : DEFAULT_MAX_VIDEO_SIZE_MB;

  const configured = Array.isArray(settings?.allowedFormats) && settings!.allowedFormats!.length > 0
    ? settings!.allowedFormats!.map((f) => String(f || "").trim().toLowerCase().replace(/^\./, "")).filter(Boolean)
    : [];

  const configuredImages = configured.filter((ext) => ALLOWED_IMAGE_EXTS.includes(ext));
  const configuredVideos = configured.filter((ext) => ALLOWED_VIDEO_EXTS.includes(ext));

  // Normalize jpeg <-> jpg pairing so both extensions work seamlessly
  const expandImg = new Set(configuredImages.length > 0 ? configuredImages : ALLOWED_IMAGE_EXTS);
  if (expandImg.has("jpg")) expandImg.add("jpeg");
  if (expandImg.has("jpeg")) expandImg.add("jpg");

  const allowedImageExts = Array.from(expandImg);
  const allowedVideoExts = configuredVideos.length > 0 ? configuredVideos : [...ALLOWED_VIDEO_EXTS];
  const allowedAllExts = Array.from(new Set([...allowedImageExts, ...allowedVideoExts]));

  return {
    maxImageMB,
    maxVideoMB,
    maxImageLabel: formatUploadLimitMB(maxImageMB),
    maxVideoLabel: formatUploadLimitMB(maxVideoMB),
    binaryCeilingMB: FIRESTORE_BINARY_CEILING_MB,
    allowedImageExts,
    allowedVideoExts,
    allowedAllExts,
  };
}

export function validateVideoFile(
  file: File,
  maxSizeMB = DEFAULT_MAX_VIDEO_SIZE_MB,
  allowedExts: string[] = ALLOWED_VIDEO_EXTS
): string | null {
  const safeMaxMB = Math.min(ADMIN_MAX_CONFIGURABLE_VIDEO_MB, Math.max(1, Number(maxSizeMB) || DEFAULT_MAX_VIDEO_SIZE_MB));
  const ext = getFileExtension(file.name, "");
  const effectiveExts = allowedExts.length > 0 ? allowedExts : ALLOWED_VIDEO_EXTS;
  const isMimeOk =
    Boolean(file.type) &&
    (file.type.startsWith("video/") || ALLOWED_VIDEO_MIMES.includes(file.type));
  const isExtAllowed = ext ? effectiveExts.includes(ext) : isMimeOk;
  if ((!isMimeOk && !isExtAllowed) || (ext && !isExtAllowed)) {
    return `Format video tidak diizinkan oleh System Settings. Gunakan: ${effectiveExts.map((e) => e.toUpperCase()).join(", ")}.`;
  }
  const maxBytes = safeMaxMB * 1024 * 1024;
  if (file.size <= 0) {
    return "File video kosong atau tidak dapat dibaca.";
  }
  if (file.size > maxBytes) {
    return buildVideoLimitExceededMessage(safeMaxMB);
  }
  return null;
}

export function validateImageFile(
  file: File,
  maxSizeMB = DEFAULT_MAX_PHOTO_SIZE_MB,
  allowedExts: string[] = ALLOWED_IMAGE_EXTS
): string | null {
  const safeMaxMB = Math.min(ADMIN_MAX_CONFIGURABLE_PHOTO_MB, Math.max(1, Number(maxSizeMB) || DEFAULT_MAX_PHOTO_SIZE_MB));
  const ext = getFileExtension(file.name, "");
  const effectiveExts = allowedExts.length > 0 ? allowedExts : ALLOWED_IMAGE_EXTS;
  const isMimeOk =
    Boolean(file.type) &&
    (file.type.startsWith("image/") || ALLOWED_IMAGE_MIMES.includes(file.type));
  const isExtAllowed = ext ? effectiveExts.includes(ext) : isMimeOk;
  if ((!isMimeOk && !isExtAllowed) || (ext && !isExtAllowed)) {
    return `Format gambar tidak diizinkan oleh System Settings. Gunakan: ${effectiveExts.map((e) => e.toUpperCase()).join(", ")}.`;
  }
  const maxBytes = safeMaxMB * 1024 * 1024;
  if (file.size <= 0) {
    return "File gambar kosong atau tidak dapat dibaca.";
  }
  if (file.size > maxBytes) {
    return buildPhotoLimitExceededMessage(safeMaxMB);
  }
  return null;
}

export interface UploadProgressPayload {
  stage: VideoProcessingStatus;
  progress: number; // 0..100
  bytesTransferred: number;
  totalBytes: number;
}

export interface UploadVideoResult {
  asset: MediaAsset;
  videoId: string;
  storagePath: string;
  downloadURL: string;
  thumbnailURL?: string;
  thumbnailStoragePath?: string;
}

export async function checkVideoDbStatus(): Promise<VideoDbStatus> {
  const configured = isFirebaseConfigured();
  return {
    configured,
    engine: "firestore-chunked-bytes",
    maxVideoSizeMB: DEFAULT_MAX_VIDEO_SIZE_MB,
    maxImageSizeMB: DEFAULT_MAX_PHOTO_SIZE_MB,
    message: configured
      ? "Cloud Firestore aktif (penyimpanan binary chunked 512 KiB)."
      : "Konfigurasi Firebase Firestore belum tersedia.",
  };
}

/**
 * Checks Cloud Firestore `media_assets` for a duplicate upload owned by this user.
 */
export async function findDuplicateMediaAsset(
  ownerId: string,
  file: File
): Promise<MediaAsset | null> {
  if (!isFirebaseConfigured() || !ownerId) return null;
  try {
    const fingerprint = computeFileFingerprint(file);
    const q = query(
      collection(firestoreDb, COLLECTIONS.MEDIA_ASSETS),
      where("ownerId", "==", ownerId),
      where("fingerprint", "==", fingerprint)
    );
    const snap = await getDocs(q);
    if (snap.empty) return null;
    const validDoc = snap.docs.find((d) => d.data().uploadStatus === "COMPLETED");
    if (!validDoc) return null;
    return { id: validDoc.id, ...(validDoc.data() as any) } as MediaAsset;
  } catch {
    return null;
  }
}

/**
 * Deletes every chunk document under `media_assets/{assetId}/chunks` in safe write batches.
 */
async function deleteMediaChunks(assetId: string): Promise<void> {
  const chunksCol = collection(firestoreDb, COLLECTIONS.MEDIA_ASSETS, assetId, "chunks");
  const snap = await getDocs(chunksCol);
  if (snap.empty) return;

  const docs = snap.docs;
  const BATCH_LIMIT = 400;
  for (let i = 0; i < docs.length; i += BATCH_LIMIT) {
    const batch = writeBatch(firestoreDb);
    const slice = docs.slice(i, i + BATCH_LIMIT);
    for (const d of slice) {
      batch.delete(d.ref);
    }
    await batch.commit();
  }
}

/**
 * Uploads binary media directly into Cloud Firestore as 512 KiB `Bytes` chunks under
 * `media_assets/{assetId}/chunks/{index}`.
 *
 * - Zero Firebase Storage calls, zero PostgreSQL requirement.
 * - Real-time percentage progress updated after each chunk commits.
 * - Supports Cancel (automatically deletes partial chunks + parent doc).
 * - Never reports COMPLETED until ALL chunks and final metadata commit in Firestore.
 */
export function startResumableMediaUpload(params: {
  file: File;
  user: User;
  mediaType: MediaAssetType;
  videoId?: string;
  assetId?: string;
  visibility?: "public" | "private";
  maxSizeMB?: number;
  allowedExts?: string[];
  fingerprintOverride?: string;
  concurrency?: number;
  metadata?: {
    width?: number;
    height?: number;
    resolution?: string;
    aspectRatio?: string;
    duration?: number;
  };
  onProgress?: (info: UploadProgressPayload) => void;
}): {
  task: UploadHandle;
  assetId: string;
  storagePath: string;
  promise: Promise<UploadVideoResult>;
} {
  const { file, user, mediaType, metadata, onProgress } = params;
  const visibility: "public" | "private" = params.visibility || "public";
  const uid = auth.currentUser?.uid || user.id;

  const assetId =
    params.assetId ||
    params.videoId ||
    `${mediaType === "video" ? "vid" : mediaType === "thumbnail" ? "thm" : "med"}-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 8)}`;

  const storagePath = buildFirestoreStoragePath(assetId);
  const downloadURL = buildFirestoreMediaUrl(assetId);
  const resolvedMime =
    file.type ||
    (mediaType === "video"
      ? `video/${getFileExtension(file.name, "mp4")}`
      : `image/${getFileExtension(file.name, "jpg")}`);

  let canceled = false;
  const task: UploadHandle = {
    cancel: () => {
      canceled = true;
    },
  };

  const promise = new Promise<UploadVideoResult>(async (resolve, reject) => {
    const assetDocRef = doc(firestoreDb, COLLECTIONS.MEDIA_ASSETS, assetId);
    let createdParentDoc = false;

    try {
      if (!auth.currentUser?.uid) {
        throw new Error("Silakan login dengan akun Firebase sebelum mengunggah media.");
      }

      const configurableCapMB = mediaType === "video" ? ADMIN_MAX_CONFIGURABLE_VIDEO_MB : ADMIN_MAX_CONFIGURABLE_PHOTO_MB;
      const defaultMaxMB = mediaType === "video" ? DEFAULT_MAX_VIDEO_SIZE_MB : DEFAULT_MAX_PHOTO_SIZE_MB;
      const maxMB = params.maxSizeMB
        ? Math.min(configurableCapMB, Math.max(1, params.maxSizeMB))
        : defaultMaxMB;
      const validationError =
        mediaType === "video"
          ? validateVideoFile(file, maxMB, params.allowedExts)
          : validateImageFile(file, maxMB, params.allowedExts);
      if (validationError) {
        throw new Error(validationError);
      }

      const totalChunks = Math.ceil(file.size / FIRESTORE_CHUNK_SIZE);
      if (totalChunks <= 0 || totalChunks > MAX_FIRESTORE_CHUNKS) {
        throw new Error(
          `Upload gagal. File (${formatBytes(file.size)}) sesuai kebijakan Admin (${formatUploadLimitMB(maxMB)}), namun melebihi kapasitas penyimpanan binary chunked Cloud Firestore (${FIRESTORE_BINARY_CEILING_MB} MB / ${MAX_FIRESTORE_CHUNKS} chunk). Gunakan file ≤ ${FIRESTORE_BINARY_CEILING_MB} MB atau URL/Embed eksternal.`
        );
      }

      onProgress?.({
        stage: "PREPARING",
        progress: 2,
        bytesTransferred: 0,
        totalBytes: file.size,
      });

      const now = new Date().toISOString();
      const baseAsset: MediaAsset & {
        visibility: "public" | "private";
        chunkCount: number;
        chunkSize: number;
      } = {
        id: assetId,
        ownerId: auth.currentUser.uid,
        ownerUsername: user.username || "creator",
        storagePath,
        downloadURL,
        fileName: file.name,
        fileSize: file.size,
        mimeType: resolvedMime,
        mediaType,
        width: metadata?.width,
        height: metadata?.height,
        resolution: metadata?.resolution,
        aspectRatio: metadata?.aspectRatio,
        duration: metadata?.duration,
        fingerprint: params.fingerprintOverride || computeFileFingerprint(file),
        uploadStatus: "PREPARING",
        visibility,
        chunkCount: totalChunks,
        chunkSize: FIRESTORE_CHUNK_SIZE,
        createdAt: now,
        updatedAt: now,
      };

      await setDoc(assetDocRef, sanitizeForFirestore(baseAsset));
      createdParentDoc = true;

      let bytesTransferred = 0;
      let nextChunkIdx = 0;
      let firstError: unknown = null;
      const concurrency = Math.max(1, Math.min(6, params.concurrency ?? 4, totalChunks));

      const uploadWorker = async () => {
        while (true) {
          if (canceled || firstError) {
            return;
          }
          const i = nextChunkIdx++;
          if (i >= totalChunks) {
            return;
          }

          try {
            const start = i * FIRESTORE_CHUNK_SIZE;
            const end = Math.min(file.size, start + FIRESTORE_CHUNK_SIZE);
            const sliceBuffer = await file.slice(start, end).arrayBuffer();
            const bytes = new Uint8Array(sliceBuffer);

            if (canceled || firstError) {
              return;
            }

            const chunkDocRef = doc(
              firestoreDb,
              COLLECTIONS.MEDIA_ASSETS,
              assetId,
              "chunks",
              formatChunkDocId(i)
            );

            await setDoc(chunkDocRef, {
              ownerId: auth.currentUser!.uid,
              visibility,
              chunkIndex: i,
              mimeType: resolvedMime,
              sizeBytes: bytes.byteLength,
              data: Bytes.fromUint8Array(bytes),
            });

            bytesTransferred += bytes.byteLength;
            const pct = Math.min(94, Math.max(4, Math.round((bytesTransferred / file.size) * 100)));
            onProgress?.({
              stage: "UPLOADING",
              progress: pct,
              bytesTransferred,
              totalBytes: file.size,
            });
          } catch (err) {
            if (!firstError) firstError = err;
            return;
          }
        }
      };

      await Promise.all(Array.from({ length: concurrency }, () => uploadWorker()));

      if (firstError) {
        throw firstError;
      }

      if (canceled) {
        throw new Error("Unggahan dibatalkan oleh pengguna.");
      }

      onProgress?.({
        stage: "PROCESSING",
        progress: 96,
        bytesTransferred: file.size,
        totalBytes: file.size,
      });

      const finishedAt = new Date().toISOString();
      await updateDoc(assetDocRef, {
        uploadStatus: "COMPLETED",
        updatedAt: finishedAt,
      });

      const finalAsset: MediaAsset = {
        ...baseAsset,
        uploadStatus: "COMPLETED",
        updatedAt: finishedAt,
      };

      onProgress?.({
        stage: "COMPLETED",
        progress: 100,
        bytesTransferred: file.size,
        totalBytes: file.size,
      });

      resolve({
        asset: finalAsset,
        videoId: assetId,
        storagePath,
        downloadURL,
      });
    } catch (err: any) {
      // Clean up partial chunks + parent doc if upload was canceled or failed mid-way
      if (createdParentDoc) {
        try {
          await deleteMediaChunks(assetId);
        } catch {
          // Best-effort cleanup
        }
        try {
          await deleteDoc(assetDocRef);
        } catch {
          // Best-effort cleanup
        }
        evictFirestoreMediaCache(assetId);
      }

      const rawMsg = err?.message || "Gagal menyimpan file ke Cloud Firestore.";
      if (err?.code === "permission-denied") {
        handleFirestoreError(err, OperationType.WRITE, `${COLLECTIONS.MEDIA_ASSETS}/${assetId}`);
      }

      onProgress?.({
        stage: "FAILED",
        progress: 0,
        bytesTransferred: 0,
        totalBytes: file.size,
      });

      const friendly = rawMsg.includes("Quota exceeded")
        ? "Kuota harian Cloud Firestore telah penuh. Silakan coba kembali besok atau gunakan Online URL/Embed."
        : rawMsg;

      reject(new Error(friendly));
    }
  });

  return { task, assetId, storagePath, promise };
}

/**
 * Converts a data URL into a Blob / File so thumbnails can be persisted in Firestore chunks.
 */
async function dataUrlToFile(dataUrl: string, fileName: string): Promise<File> {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  const ext =
    blob.type === "image/png" ? "png" : blob.type === "image/webp" ? "webp" : "jpg";
  return new File([blob], `${fileName}.${ext}`, { type: blob.type || "image/jpeg" });
}

/**
 * Uploads a video thumbnail directly to Firestore chunked media (`media_assets/{thumbId}/chunks`)
 * so `videos` metadata documents stay slim.
 */
export async function uploadThumbnailToFirestore(
  user: User,
  videoId: string,
  input: File | string,
  visibility: "public" | "private" = "public"
): Promise<{ downloadURL: string; storagePath: string; asset: MediaAsset }> {
  const file =
    typeof input === "string"
      ? await dataUrlToFile(input, `thumb_${videoId}`)
      : input;
  const thumbAssetId = `thm-${videoId}-${Date.now().toString(36).slice(-4)}`;
  const { promise } = startResumableMediaUpload({
    file,
    user,
    mediaType: "thumbnail",
    assetId: thumbAssetId,
    visibility,
    concurrency: 3,
  });
  const res = await promise;
  return { downloadURL: res.downloadURL, storagePath: res.storagePath, asset: res.asset };
}

/**
 * Links an auto-generated thumbnail (stored in Firestore chunks) back to its parent MediaAsset document.
 */
export async function updateMediaAssetThumbnail(
  assetId: string,
  thumbnailURL: string,
  thumbnailStoragePath: string,
  metadata?: {
    width?: number;
    height?: number;
    resolution?: string;
    aspectRatio?: string;
    duration?: number;
  }
): Promise<void> {
  if (!assetId || !thumbnailURL) return;
  try {
    await updateDoc(
      doc(firestoreDb, COLLECTIONS.MEDIA_ASSETS, assetId),
      sanitizeForFirestore({
        thumbnailURL,
        thumbnailStoragePath,
        ...(metadata?.width ? { width: metadata.width } : {}),
        ...(metadata?.height ? { height: metadata.height } : {}),
        ...(metadata?.resolution ? { resolution: metadata.resolution } : {}),
        ...(metadata?.aspectRatio ? { aspectRatio: metadata.aspectRatio } : {}),
        ...(metadata?.duration ? { duration: metadata.duration } : {}),
        updatedAt: new Date().toISOString(),
      })
    );
  } catch {
    // Non-fatal metadata enrichment error
  }
}

function extractAssetIdFromStoragePath(pathOrUrl?: string | null): string | null {
  if (!pathOrUrl) return null;
  const fromUrl = extractFirestoreMediaId(pathOrUrl);
  if (fromUrl) return fromUrl;
  const str = String(pathOrUrl);
  const match = str.match(/media_assets\/([a-zA-Z0-9._-]+)/);
  return match ? match[1] : null;
}

/**
 * Permanently deletes a video from Cloud Firestore including ALL binary chunks in
 * `media_assets/{assetId}/chunks`, thumbnail chunks, and linked metadata documents.
 */
export async function deleteVideoPermanently(params: {
  video: Video;
  currentUser: User;
  isStaff: boolean;
  onStage?: (msg: string) => void;
}): Promise<{ ok: boolean; error?: string; partialErrors?: string[] }> {
  const { video, currentUser, isStaff, onStage } = params;
  const uid = auth.currentUser?.uid || currentUser.id;
  if (!uid) {
    return { ok: false, error: "Sesi login tidak valid. Silakan login kembali." };
  }

  const ownerUid = video.ownerId || video.userId;
  if (ownerUid !== uid && !isStaff) {
    return { ok: false, error: "Anda tidak memiliki izin untuk menghapus video milik pengguna lain." };
  }

  // Collect all Firestore media asset IDs belonging to this video
  const assetIdsToDelete = new Set<string>();
  const addCandidate = (val?: string | null) => {
    const id = extractAssetIdFromStoragePath(val);
    if (id) assetIdsToDelete.add(id);
  };
  if (video.mediaAssetId) assetIdsToDelete.add(video.mediaAssetId);
  addCandidate(video.storagePath);
  addCandidate(video.downloadURL);
  addCandidate(video.url);
  addCandidate(video.thumbnailStoragePath);
  addCandidate(video.thumbnailUrl);

  const partialErrors: string[] = [];

  // Binary chunks in `media_assets` are strictly owner-only for deletion across all roles.
  // Admin moderation removes the video listing metadata while preserving the owner's Media Library asset.
  const canDeleteOwnedAssets = ownerUid === uid;
  if (assetIdsToDelete.size > 0 && canDeleteOwnedAssets) {
    onStage?.("Menghapus file binary video dari Cloud Firestore...");
    for (const assetId of assetIdsToDelete) {
      try {
        const assetRef = doc(firestoreDb, COLLECTIONS.MEDIA_ASSETS, assetId);
        const assetSnap = await getDoc(assetRef);
        if (assetSnap.exists() && assetSnap.data().ownerId === uid) {
          await deleteMediaChunks(assetId);
          await deleteDoc(assetRef);
          evictFirestoreMediaCache(assetId);
        }
      } catch (err: any) {
        partialErrors.push(`${assetId}: ${err?.message || "Gagal menghapus chunk"}`);
      }
    }
  }

  if (partialErrors.length > 0) {
    return {
      ok: false,
      error: `Sebagian data binary gagal dihapus: ${partialErrors.join("; ")}`,
      partialErrors,
    };
  }

  onStage?.("Menghapus metadata video dari Cloud Firestore...");
  const videoDocRef = doc(firestoreDb, COLLECTIONS.VIDEOS, video.id);
  try {
    await updateDoc(videoDocRef, {
      processingStatus: "DELETING",
      uploadStatus: "DELETING",
      updatedAt: new Date().toISOString(),
    }).catch(() => undefined);

    await deleteDoc(videoDocRef);
  } catch (err: any) {
    handleFirestoreError(err, OperationType.DELETE, `${COLLECTIONS.VIDEOS}/${video.id}`);
    return { ok: false, error: err?.message || "Gagal menghapus metadata video dari Firestore." };
  }

  const cleanupTasks: Promise<unknown>[] = [
    deleteDoc(doc(firestoreDb, COLLECTIONS.VISIBILITY_SETTINGS, video.id)).catch(() => undefined),
  ];

  if (isStaff) {
    cleanupTasks.push(
      deleteDoc(doc(firestoreDb, COLLECTIONS.APPROVALS, video.id)).catch(() => undefined)
    );
    cleanupTasks.push(
      getDocs(query(collection(firestoreDb, COLLECTIONS.COMMENTS), where("contentId", "==", video.id)))
        .then((snap) => Promise.all(snap.docs.map((d) => deleteDoc(d.ref).catch(() => undefined))))
        .catch(() => undefined)
    );
  }

  await Promise.all(cleanupTasks);
  return { ok: true };
}

/**
 * Checks whether a MediaAsset is currently referenced by any Video, Photo, or Blog document.
 */
export async function findMediaAssetReferences(
  asset: MediaAsset,
  cachedContent: { videos: any[]; photos: any[]; blogs: any[] }
): Promise<{ type: "video" | "photo" | "blog"; id: string; title: string }[]> {
  const refs: { type: "video" | "photo" | "blog"; id: string; title: string }[] = [];
  const targetUrl = asset.downloadURL;
  const targetPath = asset.storagePath;

  for (const v of cachedContent.videos || []) {
    const matches =
      v.mediaAssetId === asset.id ||
      (targetPath && (v.storagePath === targetPath || v.thumbnailStoragePath === targetPath)) ||
      (targetUrl && (v.url === targetUrl || v.downloadURL === targetUrl || v.thumbnailUrl === targetUrl));
    if (matches) refs.push({ type: "video", id: v.id, title: v.title || v.id });
  }
  for (const p of cachedContent.photos || []) {
    const matches = targetUrl && (p.url === targetUrl || p.thumbnailUrl === targetUrl);
    if (matches) refs.push({ type: "photo", id: p.id, title: p.title || p.id });
  }
  for (const b of cachedContent.blogs || []) {
    const matches =
      targetUrl &&
      (b.thumbnailUrl === targetUrl || (typeof b.content === "string" && b.content.includes(targetUrl)));
    if (matches) refs.push({ type: "blog", id: b.id, title: b.title || b.id });
  }
  return refs;
}

/**
 * Permanently deletes a MediaAsset and all of its binary chunks from Cloud Firestore.
 * Strictly owner-only across all roles: verified against Firebase Auth UID and live Firestore doc.
 */
export async function deleteMediaAssetPermanently(params: {
  asset: MediaAsset;
  currentUser: User;
  isStaff?: boolean;
}): Promise<{ ok: boolean; error?: string }> {
  const { asset } = params;
  const uid = auth.currentUser?.uid;
  if (!uid) {
    return { ok: false, error: "Sesi login Firebase tidak valid. Silakan login kembali." };
  }
  if (!asset.ownerId || asset.ownerId !== uid) {
    return { ok: false, error: "Anda hanya dapat menghapus media milik Anda sendiri." };
  }

  try {
    // Re-validate ownership against live Firestore document before deleting anything
    const parentRef = doc(firestoreDb, COLLECTIONS.MEDIA_ASSETS, asset.id);
    const parentSnap = await getDoc(parentRef);
    if (parentSnap.exists()) {
      const liveOwnerId = parentSnap.data()?.ownerId;
      if (liveOwnerId !== uid) {
        return {
          ok: false,
          error: "Akses ditolak: UID pemilik file pada database tidak sesuai dengan akun Anda.",
        };
      }
    }

    if (
      isFirestoreMediaUrl(asset.downloadURL) ||
      String(asset.storagePath || "").startsWith("firestore://")
    ) {
      await deleteMediaChunks(asset.id);
    }

    if (asset.thumbnailStoragePath) {
      const thumbId = extractAssetIdFromStoragePath(asset.thumbnailStoragePath);
      if (thumbId && thumbId !== asset.id) {
        const thumbRef = doc(firestoreDb, COLLECTIONS.MEDIA_ASSETS, thumbId);
        const thumbSnap = await getDoc(thumbRef);
        if (thumbSnap.exists() && thumbSnap.data()?.ownerId === uid) {
          await deleteMediaChunks(thumbId);
          await deleteDoc(thumbRef);
          evictFirestoreMediaCache(thumbId);
        }
      }
    }

    if (parentSnap.exists()) {
      await deleteDoc(parentRef);
    }
    evictFirestoreMediaCache(asset.id);
    return { ok: true };
  } catch (err: any) {
    if (err?.code === "permission-denied") {
      handleFirestoreError(err, OperationType.DELETE, `${COLLECTIONS.MEDIA_ASSETS}/${asset.id}`);
      return {
        ok: false,
        error: "Akses ditolak oleh database: hanya pemilik file yang dapat menghapus media ini.",
      };
    }
    handleFirestoreError(err, OperationType.DELETE, `${COLLECTIONS.MEDIA_ASSETS}/${asset.id}`);
    return { ok: false, error: err?.message || "Gagal menghapus media dari Cloud Firestore." };
  }
}

export function isCompactThumbnail(input?: string | null): boolean {
  if (!input) return true;
  if (!input.startsWith("data:")) return true;
  return input.length <= 250_000;
}
