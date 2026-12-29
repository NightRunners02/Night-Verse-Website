import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Search,
  Upload,
  Film,
  Image as ImageIcon,
  Trash2,
  X,
  Check,
  Eye,
  RotateCw,
  AlertTriangle,
  HardDrive,
  User as UserIcon,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Loader2,
  FolderOpen,
} from "lucide-react";
import { useAppState } from "../context/AppState.js";
import { db } from "../lib/db.js";
import {
  startResumableMediaUpload,
  validateVideoFile,
  validateImageFile,
  formatBytes,
  findDuplicateMediaAsset,
  findMediaAssetReferences,
  deleteMediaAssetPermanently,
  getEffectiveUploadLimits,
  computeFileFingerprint,
  uploadThumbnailToFirestore,
  updateMediaAssetThumbnail,
  type UploadHandle,
} from "../lib/storageService.js";
import {
  optimizeImageForUpload,
  generateImageThumbnail,
  extractVideoMetadataAndThumbnailFile,
} from "../lib/mediaOptimizer.js";
import { useResolvedMediaUrl } from "../lib/firestoreMedia.js";
import { VideoPlayer } from "./VideoPlayer.js";
import { DeleteConfirmationModal } from "./DeleteConfirmationModal.js";
import type { MediaAsset, MediaAssetType, VideoProcessingStatus } from "../types.js";

const ResolvedMediaThumb: React.FC<{ asset: MediaAsset }> = ({ asset }) => {
  const isVideo = asset.mediaType === "video";
  const thumbSource = isVideo ? asset.thumbnailURL || asset.downloadURL : asset.downloadURL;
  const { resolvedUrl, loading } = useResolvedMediaUrl(thumbSource, asset.mimeType);

  if (loading || !resolvedUrl) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-slate-950 text-slate-600">
        <Loader2 className="w-5 h-5 animate-spin text-purple-400/70" />
      </div>
    );
  }

  if (isVideo && !asset.thumbnailURL) {
    return (
      <video
        src={resolvedUrl}
        preload="metadata"
        muted
        playsInline
        className="w-full h-full object-cover"
      />
    );
  }

  return (
    <img
      src={resolvedUrl}
      alt={asset.fileName}
      className="w-full h-full object-cover"
      loading="lazy"
    />
  );
};

const ResolvedPreviewImage: React.FC<{ asset: MediaAsset }> = ({ asset }) => {
  const { resolvedUrl, loading } = useResolvedMediaUrl(asset.downloadURL, asset.mimeType);
  if (loading || !resolvedUrl) {
    return <Loader2 className="w-8 h-8 animate-spin text-purple-400" />;
  }
  return (
    <img
      src={resolvedUrl}
      alt={asset.fileName}
      className="max-w-full max-h-full object-contain"
    />
  );
};

export interface MediaLibraryProps {
  mode?: "page" | "picker";
  filterType?: "all" | MediaAssetType;
  onSelect?: (asset: MediaAsset) => void;
  onClose?: () => void;
  title?: string;
}

interface UploadQueueItem {
  localId: string;
  file: File;
  mediaType: MediaAssetType;
  stage: VideoProcessingStatus;
  progress: number;
  error?: string;
  task?: UploadHandle;
  duplicateWarning?: string;
}

const ITEMS_PER_PAGE = 12;

const formatDate = (iso?: string) => {
  if (!iso) return "-";
  try {
    return new Date(iso).toLocaleDateString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return "-";
  }
};

export const MediaLibrary: React.FC<MediaLibraryProps> = ({
  mode = "page",
  filterType = "all",
  onSelect,
  onClose,
  title = "Media Library",
}) => {
  const { user, isAdmin, triggerToast, dbActionCount, triggerDBSync, systemSettings } = useAppState();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadLimits = useMemo(() => getEffectiveUploadLimits(systemSettings), [systemSettings]);

  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | MediaAssetType>(filterType);
  const [sortBy, setSortBy] = useState<"newest" | "oldest" | "largest">("newest");
  const [currentPage, setCurrentPage] = useState(1);

  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([]);
  const [previewAsset, setPreviewAsset] = useState<MediaAsset | null>(null);
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);

  // Delete state with reference inspection
  const [deleteTarget, setDeleteTarget] = useState<MediaAsset | null>(null);
  const [deleteRefs, setDeleteRefs] = useState<{ type: string; id: string; title: string }[]>([]);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteStatus, setDeleteStatus] = useState("");
  const [deleteError, setDeleteError] = useState("");

  const loadAssets = () => {
    const all = db.mediaAssets.getAll();
    const visible = isAdmin
      ? all
      : all.filter((a) => a.ownerId === user?.id);
    setAssets(visible.filter((a) => a.uploadStatus !== "DELETING"));
  };

  useEffect(() => {
    loadAssets();
  }, [dbActionCount, user?.id, isAdmin]);

  useEffect(() => {
    setTypeFilter(filterType);
  }, [filterType]);

  const filteredAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = assets.filter((a) => {
      if (typeFilter !== "all" && a.mediaType !== typeFilter) return false;
      if (q) {
        return (
          a.fileName.toLowerCase().includes(q) ||
          a.ownerUsername.toLowerCase().includes(q) ||
          (a.mimeType || "").toLowerCase().includes(q)
        );
      }
      return true;
    });

    list = [...list].sort((a, b) => {
      if (sortBy === "oldest") {
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      }
      if (sortBy === "largest") {
        return (b.fileSize || 0) - (a.fileSize || 0);
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    return list;
  }, [assets, searchQuery, typeFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredAssets.length / ITEMS_PER_PAGE));
  const pagedAssets = useMemo(() => {
    const safePage = Math.min(currentPage, totalPages);
    const start = (safePage - 1) * ITEMS_PER_PAGE;
    return filteredAssets.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredAssets, currentPage, totalPages]);

  const updateQueueItem = (localId: string, patch: Partial<UploadQueueItem>) => {
    setUploadQueue((prev) =>
      prev.map((item) => (item.localId === localId ? { ...item, ...patch } : item))
    );
  };

  const runUpload = async (item: UploadQueueItem) => {
    if (!user) return;
    try {
      updateQueueItem(item.localId, { error: undefined, stage: "PREPARING", progress: 2 });

      const fingerprintOverride = computeFileFingerprint(item.file);
      const isVideo = item.mediaType === "video";
      const isImage = item.mediaType === "image" || item.mediaType === "thumbnail";

      // Start lightweight compression + auto-thumbnail detection in parallel without blocking UI
      let fileToUpload = item.file;
      let autoMeta: {
        width?: number;
        height?: number;
        resolution?: string;
        aspectRatio?: string;
        duration?: number;
      } = {};

      const thumbPromise = isVideo
        ? extractVideoMetadataAndThumbnailFile(item.file, 640)
        : isImage
        ? generateImageThumbnail(item.file, 640)
        : Promise.resolve(null);

      if (isImage) {
        const opt = await optimizeImageForUpload(item.file, { maxEdge: 1920, quality: 0.84 });
        fileToUpload = opt.file;
        autoMeta = {
          width: opt.width,
          height: opt.height,
          resolution: opt.resolution,
          aspectRatio: opt.aspectRatio,
        };
      }

      const { task, promise } = startResumableMediaUpload({
        file: fileToUpload,
        user,
        mediaType: item.mediaType,
        maxSizeMB: isVideo ? uploadLimits.maxVideoMB : uploadLimits.maxImageMB,
        allowedExts: isVideo ? uploadLimits.allowedVideoExts : uploadLimits.allowedImageExts,
        fingerprintOverride,
        concurrency: 4,
        metadata: autoMeta,
        onProgress: (info) => {
          updateQueueItem(item.localId, {
            stage: info.stage,
            progress: Math.min(92, info.progress),
            error: info.stage === "FAILED" ? item.error : undefined,
          });
        },
      });

      updateQueueItem(item.localId, { task, error: undefined, stage: "UPLOADING", progress: 5 });

      const [res, autoThumb] = await Promise.all([promise, thumbPromise]);

      let finalAsset: MediaAsset = res.asset;
      if (autoThumb) {
        updateQueueItem(item.localId, { stage: "PROCESSING", progress: 96 });
        try {
          const uploadedThumb = await uploadThumbnailToFirestore(
            user,
            res.asset.id,
            autoThumb.file,
            res.asset.visibility || "public"
          );
          await updateMediaAssetThumbnail(
            res.asset.id,
            uploadedThumb.downloadURL,
            uploadedThumb.storagePath,
            {
              width: autoThumb.width || autoMeta.width,
              height: autoThumb.height || autoMeta.height,
              resolution: autoThumb.resolution || autoMeta.resolution,
              aspectRatio: autoThumb.aspectRatio || autoMeta.aspectRatio,
              duration: autoThumb.duration ?? autoMeta.duration,
            }
          );
          finalAsset = {
            ...finalAsset,
            thumbnailURL: uploadedThumb.downloadURL,
            thumbnailStoragePath: uploadedThumb.storagePath,
            width: autoThumb.width || autoMeta.width,
            height: autoThumb.height || autoMeta.height,
            resolution: autoThumb.resolution || autoMeta.resolution,
            aspectRatio: autoThumb.aspectRatio || autoMeta.aspectRatio,
            duration: autoThumb.duration ?? autoMeta.duration,
          };
        } catch {
          // Non-fatal: keep primary uploaded asset usable even if thumbnail write fails
        }
      }

      db.mediaAssets.add(finalAsset);
      loadAssets();
      triggerDBSync();
      const savedMsg =
        fileToUpload.size < item.file.size
          ? `${item.file.name} dioptimalkan (${formatBytes(item.file.size)} → ${formatBytes(fileToUpload.size)}) & tersimpan di Firestore.`
          : `${item.file.name} berhasil disimpan ke Cloud Firestore.`;
      triggerToast("Media Tersimpan", savedMsg, "success");
      setUploadQueue((prev) => prev.filter((q) => q.localId !== item.localId));
    } catch (err: any) {
      updateQueueItem(item.localId, {
        stage: "FAILED",
        progress: 0,
        error: err?.message || "Gagal mengunggah file.",
      });
      triggerToast("Upload Gagal", err?.message || `Gagal mengunggah ${item.file.name}.`, "error");
    }
  };

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    e.target.value = "";
    if (!fileList || !user) return;

    const { maxVideoMB, maxImageMB, allowedVideoExts, allowedImageExts } = uploadLimits;
    const files: File[] = Array.from(fileList);

    for (const file of files) {
      const isVideo = file.type.startsWith("video/") || /\.(mp4|webm|mov|m4v|ogv|mkv|avi)$/i.test(file.name);
      const mediaType: MediaAssetType = isVideo ? "video" : "image";
      const validationError = isVideo
        ? validateVideoFile(file, maxVideoMB, allowedVideoExts)
        : validateImageFile(file, maxImageMB, allowedImageExts);

      if (validationError) {
        triggerToast("File Tidak Valid", validationError, "error");
        continue;
      }

      const duplicate = await findDuplicateMediaAsset(user.id, file);
      if (duplicate) {
        triggerToast(
          "File Sudah Ada di Library",
          `${file.name} sudah pernah diunggah sebelumnya. Gunakan file yang tersedia agar tidak duplikat.`,
          "info"
        );
        continue;
      }

      const queueItem: UploadQueueItem = {
        localId: `q-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        file,
        mediaType,
        stage: "PREPARING",
        progress: 0,
      };
      setUploadQueue((prev) => [queueItem, ...prev]);
      void runUpload(queueItem);
    }
  };

  const handleCancelUpload = (item: UploadQueueItem) => {
    try {
      item.task?.cancel();
    } catch {
      // Ignore already settled
    }
    setUploadQueue((prev) => prev.filter((q) => q.localId !== item.localId));
    triggerToast("Upload Dibatalkan", `${item.file.name} dibatalkan.`, "info");
  };

  const openDeleteDialog = async (asset: MediaAsset) => {
    setDeleteError("");
    setDeleteStatus("");
    const refs = await findMediaAssetReferences(asset, {
      videos: db.videos.getAll(),
      photos: db.photos.getAll(),
      blogs: db.blogs.getAll(),
    });
    setDeleteRefs(refs);
    setDeleteTarget(asset);
  };

  const handleConfirmDelete = async (): Promise<boolean> => {
    if (!deleteTarget || !user) return false;
    setIsDeleting(true);
    setDeleteError("");
    setDeleteStatus("Menghapus file binary dan metadata dari Cloud Firestore...");
    try {
      const res = await deleteMediaAssetPermanently({
        asset: deleteTarget,
        currentUser: user,
        isStaff: isAdmin,
      });
      if (!res.ok) {
        setDeleteError(res.error || "Penghapusan gagal.");
        triggerToast("Gagal Menghapus Media", res.error || "Terjadi kesalahan.", "error");
        return false;
      }
      db.mediaAssets.delete(deleteTarget.id);
      loadAssets();
      triggerDBSync();
      triggerToast("Media Dihapus", `${deleteTarget.fileName} berhasil dihapus permanen.`, "success");
      setDeleteTarget(null);
      return true;
    } finally {
      setIsDeleting(false);
      setDeleteStatus("");
    }
  };

  const content = (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black font-space text-white tracking-tight flex items-center gap-2">
            <HardDrive className="w-5 h-5 text-purple-400" />
            {title}
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            {mode === "picker"
              ? "Pilih media yang sudah tersimpan di Cloud Firestore tanpa unggah ulang."
              : `Kelola file video (maks. ${uploadLimits.maxVideoMB} MB), gambar, dan thumbnail (maks. ${uploadLimits.maxImageMB} MB) sesuai System Settings.`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={
              filterType === "video"
                ? uploadLimits.allowedVideoExts.map((ext) => `.${ext}`).join(",")
                : filterType === "image" || filterType === "thumbnail"
                ? uploadLimits.allowedImageExts.map((ext) => `.${ext}`).join(",")
                : uploadLimits.allowedAllExts.map((ext) => `.${ext}`).join(",")
            }
            onChange={handleFilesSelected}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Upload"
            title="Upload"
            className="p-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold flex items-center justify-center transition-colors cursor-pointer"
          >
            <Upload className="w-4 h-4" />
          </button>
          {mode === "picker" && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer"
              aria-label="Tutup"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Upload Queue */}
      {uploadQueue.length > 0 && (
        <div className="space-y-2 bg-slate-900/70 border border-slate-800 rounded-2xl p-3">
          <p className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold">
            Antrean Upload Cloud Firestore ({uploadQueue.length})
          </p>
          {uploadQueue.map((q) => (
            <div
              key={q.localId}
              className="flex flex-col sm:flex-row sm:items-center gap-3 p-3 rounded-xl bg-slate-950 border border-slate-800"
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-100 truncate">{q.file.name}</span>
                  <span className="text-[10px] font-mono text-slate-400 shrink-0">
                    {formatBytes(q.file.size)}
                  </span>
                </div>
                <div className="mt-1.5 flex items-center gap-2">
                  <div className="flex-1 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all ${
                        q.stage === "FAILED"
                          ? "bg-rose-500"
                          : q.stage === "COMPLETED"
                          ? "bg-emerald-500"
                          : "bg-purple-500"
                      }`}
                      style={{ width: `${q.stage === "FAILED" ? 100 : q.progress}%` }}
                    />
                  </div>
                  <span className="text-[10px] font-mono uppercase text-slate-300 shrink-0 tabular-nums">
                    {q.stage === "FAILED" ? "FAILED" : `${q.stage} ${q.progress}%`}
                  </span>
                </div>
                {q.error && (
                  <p className="mt-1 text-[11px] text-rose-400">{q.error}</p>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {q.stage === "FAILED" ? (
                  <button
                    type="button"
                    onClick={() => runUpload(q)}
                    className="px-2.5 py-1.5 rounded-lg bg-purple-600/20 border border-purple-500/40 text-purple-200 hover:bg-purple-600 hover:text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCw className="w-3 h-3" /> Retry
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleCancelUpload(q)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-600/30 text-slate-300 hover:text-rose-200 text-[10px] font-bold cursor-pointer"
                  >
                    Batal
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Search & Filters */}
      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
            placeholder="Cari nama file, format, atau pemilik..."
            className="w-full bg-slate-900 border border-slate-800 focus:border-purple-500 rounded-xl pl-10 pr-4 py-2.5 text-xs text-slate-100 outline-none"
          />
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {(["all", "video", "image", "thumbnail"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setTypeFilter(t);
                setCurrentPage(1);
              }}
              className={`px-3 py-2 rounded-xl text-[11px] font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
                typeFilter === t
                  ? "bg-purple-600 border-purple-500 text-white"
                  : "bg-slate-900 border-slate-800 text-slate-400 hover:text-white"
              }`}
            >
              {t === "all" ? "Semua" : t}
            </button>
          ))}

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 outline-none"
          >
            <option value="newest">Terbaru</option>
            <option value="oldest">Terlama</option>
            <option value="largest">Ukuran Terbesar</option>
          </select>
        </div>
      </div>

      {/* Grid */}
      {pagedAssets.length === 0 ? (
        <div className="py-16 text-center rounded-2xl border border-dashed border-slate-800 bg-slate-900/30">
          <FolderOpen className="w-10 h-10 text-slate-600 mx-auto mb-3" />
          <p className="text-sm font-semibold text-slate-300">Belum ada media tersimpan</p>
          <p className="text-xs text-slate-500 mt-1">
            Unggah video atau gambar untuk menyimpannya langsung di Cloud Firestore dan menggunakannya ulang.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {pagedAssets.map((asset) => {
            const isSelected = selectedAssetId === asset.id;
            const canDelete = isAdmin || asset.ownerId === user?.id;
            const isVideo = asset.mediaType === "video";

            return (
              <div
                key={asset.id}
                onClick={() => {
                  if (mode === "picker") setSelectedAssetId(asset.id);
                }}
                className={`group rounded-2xl border overflow-hidden bg-slate-900 transition-all ${
                  isSelected
                    ? "border-purple-500 ring-2 ring-purple-500/30"
                    : "border-slate-800 hover:border-slate-700"
                } ${mode === "picker" ? "cursor-pointer" : ""}`}
              >
                {/* Preview thumbnail */}
                <div className="relative aspect-video bg-slate-950 flex items-center justify-center overflow-hidden">
                  <ResolvedMediaThumb asset={asset} />

                  <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-slate-950/85 border border-white/10 text-[9px] font-mono uppercase text-slate-200 flex items-center gap-1">
                    {isVideo ? <Film className="w-3 h-3 text-purple-400" /> : <ImageIcon className="w-3 h-3 text-cyan-400" />}
                    {asset.mediaType}
                  </span>

                  <div className="absolute inset-0 bg-slate-950/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setPreviewAsset(asset);
                      }}
                      className="p-2 rounded-xl bg-slate-900 hover:bg-purple-600 text-white border border-white/10 transition-colors cursor-pointer"
                      title="Preview"
                    >
                      <Eye className="w-4 h-4" />
                    </button>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void openDeleteDialog(asset);
                        }}
                        className="p-2 rounded-xl bg-slate-900 hover:bg-rose-600 text-rose-300 hover:text-white border border-white/10 transition-colors cursor-pointer"
                        title="Hapus permanen"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Metadata */}
                <div className="p-3 space-y-1.5">
                  <p className="text-xs font-semibold text-slate-100 truncate" title={asset.fileName}>
                    {asset.fileName}
                  </p>
                  <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                    <span>{formatBytes(asset.fileSize)}</span>
                    <span className="truncate max-w-[120px]">{asset.resolution || asset.mimeType}</span>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-slate-500 pt-1 border-t border-slate-800/80">
                    <span className="flex items-center gap-1 truncate">
                      <UserIcon className="w-3 h-3 shrink-0" />
                      {asset.ownerUsername}
                    </span>
                    <span className="flex items-center gap-1 shrink-0">
                      <Calendar className="w-3 h-3" />
                      {formatDate(asset.createdAt)}
                    </span>
                  </div>

                  {mode === "picker" && onSelect && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelect(asset);
                      }}
                      className={`mt-2 w-full py-1.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                        isSelected
                          ? "bg-purple-600 text-white"
                          : "bg-slate-800 hover:bg-purple-600 text-slate-200 hover:text-white"
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" /> Gunakan Media Ini
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-2 border-t border-slate-800 text-xs text-slate-400">
          <span className="tabular-nums">
            Halaman {currentPage} dari {totalPages} ({filteredAssets.length} file)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="p-2 rounded-lg bg-slate-900 border border-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="p-2 rounded-lg bg-slate-900 border border-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Preview Modal */}
      {previewAsset && (
        <div
          className="fixed inset-0 z-[115] bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setPreviewAsset(null)}
        >
          <div
            className="w-full max-w-4xl bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between p-4 border-b border-slate-800">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-white truncate">{previewAsset.fileName}</h3>
                <p className="text-[10px] font-mono text-slate-400">
                  {formatBytes(previewAsset.fileSize)} • {previewAsset.mimeType} • {previewAsset.ownerUsername}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewAsset(null)}
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="aspect-video bg-black flex items-center justify-center">
              {previewAsset.mediaType === "video" ? (
                <VideoPlayer
                  src={previewAsset.downloadURL}
                  poster={previewAsset.thumbnailURL}
                  title={previewAsset.fileName}
                  resolutionHint={previewAsset.resolution}
                  onToast={triggerToast}
                  className="rounded-none border-0"
                />
              ) : (
                <ResolvedPreviewImage asset={previewAsset} />
              )}
            </div>

            {mode === "picker" && onSelect && (
              <div className="p-4 border-t border-slate-800 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewAsset(null)}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-200 text-xs font-bold cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSelect(previewAsset);
                    setPreviewAsset(null);
                  }}
                  className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-4 h-4" /> Pilih Media Ini
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal with active-reference guard */}
      <DeleteConfirmationModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => {
          if (!isDeleting) setDeleteTarget(null);
        }}
        onConfirm={handleConfirmDelete}
        title="Hapus Media Permanen"
        isDeleting={isDeleting}
        statusMessage={deleteStatus}
        errorMessage={deleteError}
        skipTypeCheck={deleteRefs.length === 0}
        confirmWord="HAPUS"
        warningText={
          deleteRefs.length > 0
            ? `Media ini sedang digunakan oleh ${deleteRefs.length} konten aktif (${deleteRefs
                .slice(0, 3)
                .map((r) => r.title)
                .join(", ")}). Menghapus file ini akan membuat konten tersebut kehilangan media.`
            : "File binary dan metadata terkait akan dihapus secara permanen dari database."
        }
        itemDetails={
          deleteTarget && (
            <div className="space-y-1 text-xs">
              <p className="font-bold text-white truncate">{deleteTarget.fileName}</p>
              <p className="text-[10px] font-mono text-slate-400">
                {formatBytes(deleteTarget.fileSize)} • {deleteTarget.storagePath}
              </p>
              {deleteRefs.length > 0 && (
                <div className="mt-2 flex items-start gap-1.5 text-[11px] text-amber-300">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>Digunakan oleh {deleteRefs.length} konten aktif.</span>
                </div>
              )}
            </div>
          )
        }
      />
    </div>
  );

  if (mode === "picker") {
    return (
      <div
        className="fixed inset-0 z-[110] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-6"
        onClick={() => onClose?.()}
      >
        <div
          className="w-full max-w-5xl max-h-[90vh] overflow-y-auto custom-scrollbar bg-slate-950 border border-slate-800 rounded-3xl p-5 sm:p-6 shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          {content}
        </div>
      </div>
    );
  }

  return <div className="max-w-7xl mx-auto p-4 sm:p-6 lg:p-8">{content}</div>;
};
