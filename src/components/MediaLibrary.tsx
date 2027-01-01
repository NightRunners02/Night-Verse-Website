import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Search,
  Film,
  Image as ImageIcon,
  Trash2,
  X,
  Check,
  Eye,
  AlertTriangle,
  HardDrive,
  User as UserIcon,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Loader2,
  FolderOpen,
  MoreVertical,
  RefreshCw,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useAppState } from "../context/AppState.js";
import { auth } from "../lib/firebase.js";
import { db } from "../lib/db.js";
import {
  formatBytes,
  findMediaAssetReferences,
  deleteMediaAssetPermanently,
} from "../lib/storageService.js";
import { useResolvedMediaUrl } from "../lib/firestoreMedia.js";
import { VideoPlayer } from "./VideoPlayer.js";
import type { MediaAsset, MediaAssetType } from "../types.js";

const ResolvedMediaThumb: React.FC<{ asset: MediaAsset }> = ({ asset }) => {
  const isVideo = asset.mediaType === "video";
  const thumbSource = isVideo ? asset.thumbnailURL || asset.downloadURL : asset.downloadURL;
  const { resolvedUrl, loading, error, retry } = useResolvedMediaUrl(thumbSource, asset.mimeType);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [resolvedUrl]);

  if (loading) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-slate-950 text-slate-600">
        <Loader2 className="w-5 h-5 animate-spin text-purple-400/70" />
      </div>
    );
  }

  if (error || !resolvedUrl || imgFailed) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 bg-slate-950 text-slate-500 p-3 text-center">
        {isVideo ? (
          <Film className="w-6 h-6 text-slate-600" />
        ) : (
          <ImageIcon className="w-6 h-6 text-slate-600" />
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setImgFailed(false);
            retry();
          }}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-900 border border-slate-800 hover:border-purple-500/40 text-[10px] text-slate-300 hover:text-white transition-colors cursor-pointer"
        >
          <RefreshCw className="w-2.5 h-2.5" />
          Muat Ulang
        </button>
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
      onError={() => setImgFailed(true)}
    />
  );
};

const ResolvedPreviewImage: React.FC<{ asset: MediaAsset }> = ({ asset }) => {
  const { resolvedUrl, loading, error, retry } = useResolvedMediaUrl(asset.downloadURL, asset.mimeType);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [resolvedUrl]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 text-slate-400 p-10">
        <Loader2 className="w-8 h-8 animate-spin text-purple-400" />
        <span className="text-xs font-mono">Memuat preview...</span>
      </div>
    );
  }

  if (error || !resolvedUrl || imgFailed) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 text-slate-400 p-10 text-center">
        <ImageIcon className="w-10 h-10 text-slate-600" />
        <p className="text-xs text-slate-300 max-w-sm">
          {error || "Gagal memuat gambar untuk preview."}
        </p>
        <button
          type="button"
          onClick={() => {
            setImgFailed(false);
            retry();
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold transition-colors cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Coba Lagi
        </button>
      </div>
    );
  }

  return (
    <img
      src={resolvedUrl}
      alt={asset.fileName}
      onError={() => setImgFailed(true)}
      className="max-w-full max-h-[68vh] w-auto h-auto object-contain select-none"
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
  const { user, isAdmin, triggerToast, dbActionCount, triggerDBSync } = useAppState();
  const currentUid = auth.currentUser?.uid || user?.id || "";

  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | MediaAssetType>(filterType);
  const [sortBy, setSortBy] = useState<"newest" | "oldest" | "largest">("newest");
  const [currentPage, setCurrentPage] = useState(1);

  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [previewAsset, setPreviewAsset] = useState<MediaAsset | null>(null);
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);

  // Delete confirmation dialog state
  const [deleteTarget, setDeleteTarget] = useState<MediaAsset | null>(null);
  const [deleteRefs, setDeleteRefs] = useState<{ type: string; id: string; title: string }[]>([]);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  const loadAssets = () => {
    const all = db.mediaAssets.getAll();
    const visible = isAdmin
      ? all
      : all.filter((a) => a.ownerId === currentUid || a.visibility === "public");
    setAssets(visible.filter((a) => a.uploadStatus !== "DELETING"));
  };

  useEffect(() => {
    loadAssets();
  }, [dbActionCount, currentUid, isAdmin]);

  useEffect(() => {
    setTypeFilter(filterType);
  }, [filterType]);

  // Close open 3-dot dropdown on outside click or Escape key
  useEffect(() => {
    if (!openMenuId) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setOpenMenuId(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenMenuId(null);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openMenuId]);

  // Close Preview or Delete modal on Escape key
  useEffect(() => {
    if (!previewAsset && !deleteTarget) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (previewAsset) setPreviewAsset(null);
        else if (deleteTarget && !isDeleting) setDeleteTarget(null);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [previewAsset, deleteTarget, isDeleting]);

  const ownerAvatarMap = useMemo(() => {
    const map = new Map<string, string>();
    try {
      const users = db.users.getAll();
      for (const u of users) {
        if (u.id && u.profile?.avatarUrl) {
          map.set(u.id, u.profile.avatarUrl);
        }
      }
    } catch {
      // Ignore if users cache not ready
    }
    return map;
  }, [dbActionCount]);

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
  const safeCurrentPage = Math.min(currentPage, totalPages);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const pagedAssets = useMemo(() => {
    const start = (safeCurrentPage - 1) * ITEMS_PER_PAGE;
    return filteredAssets.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredAssets, safeCurrentPage]);

  const isOwnedByCurrentUser = (asset: MediaAsset): boolean => {
    const uid = auth.currentUser?.uid || user?.id;
    return Boolean(uid && asset.ownerId && asset.ownerId === uid);
  };

  const openDeleteDialog = async (asset: MediaAsset) => {
    if (!isOwnedByCurrentUser(asset)) {
      triggerToast(
        "Akses Ditolak",
        "Anda hanya dapat menghapus media milik Anda sendiri.",
        "error"
      );
      return;
    }
    setOpenMenuId(null);
    setDeleteError("");
    const refs = await findMediaAssetReferences(asset, {
      videos: db.videos.getAll(),
      photos: db.photos.getAll(),
      blogs: db.blogs.getAll(),
    });
    setDeleteRefs(refs);
    setDeleteTarget(asset);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !user) return;
    if (!isOwnedByCurrentUser(deleteTarget)) {
      setDeleteError("Akses ditolak: hanya pemilik file yang dapat menghapus media ini.");
      return;
    }

    setIsDeleting(true);
    setDeleteError("");
    try {
      const res = await deleteMediaAssetPermanently({
        asset: deleteTarget,
        currentUser: user,
      });
      if (!res.ok) {
        const msg = res.error || "Gagal menghapus media dari penyimpanan.";
        setDeleteError(msg);
        triggerToast("Gagal Menghapus Media", msg, "error");
        return;
      }

      const deletedName = deleteTarget.fileName;
      const deletedId = deleteTarget.id;

      // Immediately update local cache and UI state (real-time listener keeps other tabs/users synced)
      db.mediaAssets.delete(deletedId);
      setAssets((prev) => prev.filter((a) => a.id !== deletedId));
      if (previewAsset?.id === deletedId) setPreviewAsset(null);
      if (selectedAssetId === deletedId) setSelectedAssetId(null);
      setDeleteTarget(null);
      triggerDBSync();
      triggerToast(
        "Media Dihapus",
        `${deletedName} berhasil dihapus permanen.`,
        "success"
      );
    } catch (err: any) {
      const msg = err?.message || "Terjadi kesalahan saat menghapus media.";
      setDeleteError(msg);
      triggerToast("Gagal Menghapus Media", msg, "error");
    } finally {
      setIsDeleting(false);
    }
  };

  const content = (
    <div className="space-y-5 overflow-x-hidden">
      {/* Header (Upload button intentionally removed from top-right corner) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-black font-space text-white tracking-tight flex items-center gap-2">
            <HardDrive className="w-5 h-5 text-purple-400 shrink-0" />
            <span className="truncate">{title}</span>
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            {mode === "picker"
              ? "Pilih media yang sudah tersimpan di Cloud Firestore tanpa unggah ulang."
              : `Kelola dan lihat file video, gambar, dan thumbnail (${filteredAssets.length} file).`}
          </p>
        </div>
        {mode === "picker" && onClose && (
          <div className="flex items-center justify-end shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer"
              aria-label="Tutup"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Search & Filters */}
      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1 min-w-0">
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
            onChange={(e) => setSortBy(e.target.value as "newest" | "oldest" | "largest")}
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
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto px-4">
            Media yang diunggah melalui halaman Create Content atau Blog akan tampil otomatis di sini.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {pagedAssets.map((asset) => {
            const isSelected = selectedAssetId === asset.id;
            const canDelete = isOwnedByCurrentUser(asset);
            const isVideo = asset.mediaType === "video";
            const isMenuOpen = openMenuId === asset.id;
            const ownerAvatar = ownerAvatarMap.get(asset.ownerId);

            return (
              <div
                key={asset.id}
                onClick={() => {
                  if (mode === "picker") setSelectedAssetId(asset.id);
                }}
                className={`group relative rounded-2xl border bg-slate-900 transition-all overflow-visible ${
                  isSelected
                    ? "border-purple-500 ring-2 ring-purple-500/30"
                    : "border-slate-800 hover:border-purple-500/40"
                } ${isMenuOpen ? "z-30" : "z-0"} ${mode === "picker" ? "cursor-pointer" : ""}`}
              >
                {/* Preview thumbnail */}
                <div
                  onClick={(e) => {
                    if (mode !== "picker") {
                      e.stopPropagation();
                      setOpenMenuId(null);
                      setPreviewAsset(asset);
                    }
                  }}
                  className="relative aspect-video bg-slate-950 flex items-center justify-center overflow-hidden rounded-t-2xl cursor-pointer"
                >
                  <ResolvedMediaThumb asset={asset} />

                  <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-slate-950/85 border border-white/10 text-[9px] font-mono uppercase text-slate-200 flex items-center gap-1">
                    {isVideo ? (
                      <Film className="w-3 h-3 text-purple-400" />
                    ) : (
                      <ImageIcon className="w-3 h-3 text-cyan-400" />
                    )}
                    {asset.mediaType}
                  </span>
                </div>

                {/* Metadata + 3-Dot Action Menu */}
                <div className="p-3 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <p
                      className="text-xs font-semibold text-slate-100 truncate flex-1 min-w-0 pt-0.5"
                      title={asset.fileName}
                    >
                      {asset.fileName}
                    </p>

                    {/* Three-dot action button */}
                    <div
                      className="relative shrink-0"
                      ref={isMenuOpen ? menuContainerRef : null}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        aria-label={`Tindakan untuk ${asset.fileName}`}
                        aria-haspopup="menu"
                        aria-expanded={isMenuOpen}
                        onClick={() => setOpenMenuId(isMenuOpen ? null : asset.id)}
                        className={`p-1 rounded-lg transition-colors cursor-pointer ${
                          isMenuOpen
                            ? "bg-purple-600/25 text-purple-200"
                            : "text-slate-400 hover:text-white hover:bg-slate-800"
                        }`}
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>

                      <AnimatePresence>
                        {isMenuOpen && (
                          <motion.div
                            role="menu"
                            initial={{ opacity: 0, scale: 0.94, y: -4 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.94, y: -4 }}
                            transition={{ duration: 0.14, ease: "easeOut" }}
                            className="absolute right-0 top-full mt-1.5 w-48 rounded-xl bg-slate-900 border border-slate-700/90 shadow-2xl shadow-black/60 py-1.5 z-50"
                          >
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenMenuId(null);
                                setPreviewAsset(asset);
                              }}
                              className="w-full px-3 py-2 text-left text-xs font-medium text-slate-200 hover:bg-purple-600/20 hover:text-white flex items-center gap-2 transition-colors cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                              <span>Preview / Lihat Media</span>
                            </button>

                            {canDelete && (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => void openDeleteDialog(asset)}
                                className="w-full px-3 py-2 text-left text-xs font-medium text-rose-300 hover:bg-rose-500/15 hover:text-rose-200 flex items-center gap-2 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                                <span>Hapus Media</span>
                              </button>
                            )}
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-slate-400">
                    <span className="shrink-0">{formatBytes(asset.fileSize)}</span>
                    <span className="truncate text-right" title={asset.mimeType}>
                      {asset.mimeType}
                    </span>
                  </div>

                  {asset.resolution && (
                    <div className="text-[10px] font-mono text-slate-500 truncate">
                      Resolusi: <span className="text-slate-300">{asset.resolution}</span>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500 pt-1.5 border-t border-slate-800/80">
                    <span className="flex items-center gap-1.5 min-w-0 truncate">
                      {ownerAvatar ? (
                        <img
                          src={ownerAvatar}
                          alt={asset.ownerUsername}
                          className="w-4 h-4 rounded-full object-cover shrink-0 border border-slate-700"
                        />
                      ) : (
                        <UserIcon className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                      )}
                      <span className="truncate">{asset.ownerUsername}</span>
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
            Halaman {safeCurrentPage} dari {totalPages} ({filteredAssets.length} file)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safeCurrentPage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="p-2 rounded-lg bg-slate-900 border border-slate-800 disabled:opacity-40 cursor-pointer"
              aria-label="Halaman sebelumnya"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={safeCurrentPage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="p-2 rounded-lg bg-slate-900 border border-slate-800 disabled:opacity-40 cursor-pointer"
              aria-label="Halaman berikutnya"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Preview Lightbox Modal */}
      <AnimatePresence>
        {previewAsset && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-[115] bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-3 sm:p-6"
            role="dialog"
            aria-modal="true"
            aria-label={`Preview ${previewAsset.fileName}`}
            onClick={() => setPreviewAsset(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.2, ease: "easeOut" }}
              className="w-full max-w-4xl max-h-[92vh] flex flex-col bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3 p-4 border-b border-slate-800 shrink-0">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="px-2 py-0.5 rounded-md bg-purple-600/20 border border-purple-500/30 text-[9px] font-mono uppercase font-bold text-purple-200 shrink-0">
                      {previewAsset.mediaType}
                    </span>
                    <h3 className="text-sm font-bold text-white truncate">
                      {previewAsset.fileName}
                    </h3>
                  </div>
                  <p className="text-[11px] font-mono text-slate-400 break-words">
                    {formatBytes(previewAsset.fileSize)} • {previewAsset.mimeType}
                    {previewAsset.resolution ? ` • ${previewAsset.resolution}` : ""}
                    {" • "}Pemilik: {previewAsset.ownerUsername}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewAsset(null)}
                  className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors shrink-0 cursor-pointer"
                  aria-label="Tutup preview"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div
                className={`bg-black flex items-center justify-center flex-1 overflow-auto ${
                  previewAsset.mediaType === "video" ? "aspect-video w-full" : "min-h-[260px] p-4"
                }`}
              >
                {previewAsset.mediaType === "video" ? (
                  <VideoPlayer
                    src={previewAsset.downloadURL}
                    poster={previewAsset.thumbnailURL}
                    title={previewAsset.fileName}
                    resolutionHint={previewAsset.resolution}
                    onToast={triggerToast}
                    className="rounded-none border-0 w-full h-full"
                  />
                ) : (
                  <ResolvedPreviewImage asset={previewAsset} />
                )}
              </div>

              {mode === "picker" && onSelect && (
                <div className="p-4 border-t border-slate-800 flex justify-end gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPreviewAsset(null)}
                    className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer"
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
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Delete Confirmation Modal */}
      <AnimatePresence>
        {deleteTarget && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="media-delete-dialog-title"
            onClick={() => {
              if (!isDeleting) setDeleteTarget(null);
            }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 6 }}
              transition={{ duration: 0.18, ease: "easeOut" }}
              className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl p-5 shadow-2xl space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center shrink-0">
                    <Trash2 className="w-4 h-4" />
                  </div>
                  <h3 id="media-delete-dialog-title" className="text-base font-bold font-space text-white">
                    Hapus Media?
                  </h3>
                </div>
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => setDeleteTarget(null)}
                  className="p-1.5 text-slate-400 hover:text-white rounded-lg cursor-pointer disabled:opacity-40"
                  aria-label="Tutup dialog"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-xs text-slate-300 leading-relaxed">
                Apakah kamu yakin ingin menghapus file ini? File yang dihapus tidak dapat dipulihkan.
              </p>

              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                <p className="text-xs font-semibold text-white truncate">{deleteTarget.fileName}</p>
                <p className="text-[10px] font-mono text-slate-400">
                  {deleteTarget.mediaType.toUpperCase()} • {formatBytes(deleteTarget.fileSize)} • {deleteTarget.mimeType}
                </p>
              </div>

              {deleteRefs.length > 0 && (
                <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-950/35 border border-amber-500/30 text-[11px] text-amber-200">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    File ini sedang digunakan oleh <strong>{deleteRefs.length}</strong> konten aktif ({deleteRefs
                      .slice(0, 3)
                      .map((r) => r.title)
                      .join(", ")}).
                  </span>
                </div>
              )}

              {deleteError && (
                <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/35 text-xs text-rose-200">
                  {deleteError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => setDeleteTarget(null)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition-colors cursor-pointer disabled:opacity-40"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => void handleConfirmDelete()}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isDeleting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Menghapus...</span>
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus Media</span>
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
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
