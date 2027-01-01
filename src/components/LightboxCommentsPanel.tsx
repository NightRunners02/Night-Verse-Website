import React, { useEffect, useState } from "react";
import {
  Check,
  Globe,
  Loader2,
  MessageSquare,
  MessageSquareOff,
  MoreVertical,
  Pencil,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { RoleBadge } from "./RoleBadge.js";
import { db } from "../lib/db.js";
import { auth } from "../lib/firebase.js";
import {
  createFirestoreComment,
  deleteFirestoreComment,
  MAX_COMMENT_LENGTH,
  updateFirestoreComment,
} from "../lib/firestoreService.js";
import type { Comment } from "../types.js";

interface LightboxCommentsPanelProps {
  contentId: string;
  contentType: "blog" | "photo" | "video";
  contentTitle: string;
  contentOwnerId: string;
  comments: Comment[];
  loading: boolean;
  isCommentsMuted: boolean;
  currentUser: any | null;
  hasAuthSession: boolean;
  onViewProfile: (userId: string) => void;
  onNotifyContentOwner?: (commentText: string) => void;
  onToast: (title: string, message: string, type: "success" | "error" | "info") => void;
  compact?: boolean;
}

function formatCommentTime(iso?: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return "Baru saja";
  if (diffMin < 60) return `${diffMin} menit lalu`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} jam lalu`;
  return date.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export const LightboxCommentsPanel: React.FC<LightboxCommentsPanelProps> = ({
  contentId,
  contentType,
  contentOwnerId,
  comments,
  loading,
  isCommentsMuted,
  currentUser,
  hasAuthSession,
  onViewProfile,
  onNotifyContentOwner,
  onToast,
  compact = false,
}) => {
  const [draft, setDraft] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Comment | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const authUid = auth.currentUser?.uid || null;
  const activeOwnerId = authUid || (currentUser?.id ?? null);
  const canPost = Boolean(hasAuthSession && authUid && currentUser && !isCommentsMuted);

  // Close action menu when switching content
  useEffect(() => {
    setOpenMenuId(null);
    setEditingId(null);
    setEditDraft("");
    setDeleteTarget(null);
    setDraft("");
  }, [contentId]);

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isSubmitting) return;
    if (isCommentsMuted) {
      onToast("Komentar Dinonaktifkan", "Pemilik konten menonaktifkan komentar.", "error");
      return;
    }
    if (!auth.currentUser?.uid || !currentUser) {
      onToast("Login Diperlukan", "Silakan masuk dengan akun Firebase Anda untuk berkomentar.", "error");
      return;
    }
    const trimmed = draft.trim();
    if (!trimmed) {
      onToast("Komentar Kosong", "Tuliskan isi komentar terlebih dahulu.", "error");
      return;
    }
    if (trimmed.length > MAX_COMMENT_LENGTH) {
      onToast("Terlalu Panjang", `Komentar maksimal ${MAX_COMMENT_LENGTH} karakter.`, "error");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await createFirestoreComment({
        contentId,
        contentType,
        username: currentUser.username || "Creator",
        userPhoto: currentUser.profile?.avatarUrl || currentUser.avatarUrl || "",
        userRole: currentUser.role || "USER",
        text: trimmed,
      });

      if (!res.ok) {
        onToast("Gagal Mengirim Komentar", res.error || "Terjadi kesalahan saat menyimpan.", "error");
        return;
      }

      setDraft("");
      if (auth.currentUser.uid !== contentOwnerId) {
        onNotifyContentOwner?.(trimmed);
      }
      onToast("Komentar Terkirim", "Komentar Anda berhasil disimpan secara real-time.", "success");
    } finally {
      setIsSubmitting(false);
    }
  };

  const startEdit = (cm: Comment) => {
    setOpenMenuId(null);
    setEditingId(cm.id);
    setEditDraft(cm.commentText || cm.content || "");
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditDraft("");
  };

  const handleSaveEdit = async (cm: Comment) => {
    if (isSavingEdit) return;
    const trimmed = editDraft.trim();
    if (!trimmed) {
      onToast("Komentar Kosong", "Isi komentar tidak boleh kosong.", "error");
      return;
    }
    if (trimmed.length > MAX_COMMENT_LENGTH) {
      onToast("Terlalu Panjang", `Komentar maksimal ${MAX_COMMENT_LENGTH} karakter.`, "error");
      return;
    }
    if (trimmed === (cm.commentText || cm.content || "").trim()) {
      cancelEdit();
      return;
    }

    setIsSavingEdit(true);
    try {
      const res = await updateFirestoreComment({
        commentId: cm.id,
        ownerUserId: cm.userId,
        text: trimmed,
      });
      if (!res.ok) {
        onToast("Gagal Memperbarui", res.error || "Tidak dapat menyimpan perubahan.", "error");
        return;
      }
      cancelEdit();
      onToast("Komentar Diperbarui", "Perubahan komentar berhasil disimpan.", "success");
    } finally {
      setIsSavingEdit(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    try {
      const res = await deleteFirestoreComment({
        commentId: deleteTarget.id,
        ownerUserId: deleteTarget.userId,
      });
      if (!res.ok) {
        onToast("Gagal Menghapus", res.error || "Tidak dapat menghapus komentar.", "error");
        return;
      }
      setDeleteTarget(null);
      onToast("Komentar Dihapus", "Komentar berhasil dihapus secara permanen.", "success");
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-4 w-full min-w-0">
      {/* Composer or status banner */}
      {isCommentsMuted ? (
        <div className="p-3.5 bg-rose-950/25 border border-rose-900/50 rounded-2xl flex items-start gap-3">
          <div className="p-2 rounded-xl bg-rose-950/60 border border-rose-800/60 text-rose-400 shrink-0">
            <MessageSquareOff className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-100 font-space">Komentar Dinonaktifkan</p>
            <p className="text-[11px] text-slate-400 leading-relaxed mt-0.5">
              Pemilik konten menonaktifkan komentar baru. Riwayat komentar lama tetap dapat dibaca.
            </p>
          </div>
        </div>
      ) : hasAuthSession && authUid && currentUser ? (
        <form
          onSubmit={handleSubmit}
          className={`bg-slate-950/50 border border-slate-800/80 rounded-2xl ${
            compact ? "p-3" : "p-3.5"
          } space-y-2.5`}
        >
          <div className="flex items-start gap-2.5">
            <img
              src={
                currentUser.profile?.avatarUrl ||
                currentUser.avatarUrl ||
                `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(currentUser.username || "user")}`
              }
              alt={currentUser.username || "Anda"}
              className="w-8 h-8 rounded-xl border border-slate-700 object-cover shrink-0 bg-slate-900"
            />
            <div className="flex-1 min-w-0">
              <textarea
                placeholder="Tulis komentar..."
                value={draft}
                onChange={(e) => setDraft(e.target.value.slice(0, MAX_COMMENT_LENGTH))}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                    e.preventDefault();
                    handleSubmit();
                  }
                }}
                maxLength={MAX_COMMENT_LENGTH}
                disabled={isSubmitting}
                rows={compact ? 2 : 3}
                className="w-full bg-slate-900/90 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:border-purple-500/70 outline-none transition-colors resize-none font-sans leading-relaxed"
              />
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 pl-10">
            <span className="text-[10px] font-mono text-slate-500 tabular-nums">
              {draft.length}/{MAX_COMMENT_LENGTH}
            </span>
            <button
              type="submit"
              disabled={!canPost || isSubmitting || !draft.trim()}
              className="px-4 py-1.5 bg-purple-600 hover:bg-purple-500 disabled:opacity-45 disabled:bg-slate-800 disabled:text-slate-500 text-white rounded-xl text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Mengirim...
                </>
              ) : (
                <>
                  <Send className="w-3 h-3" />
                  Kirim
                </>
              )}
            </button>
          </div>
        </form>
      ) : (
        <div className="p-4 bg-slate-950/40 border border-dashed border-slate-800 rounded-2xl text-center">
          <Globe className="w-5 h-5 text-slate-600 mx-auto mb-1.5" />
          <p className="text-[11px] text-slate-400 font-medium">
            Silakan login untuk menambahkan komentar.
          </p>
        </div>
      )}

      {/* List header */}
      <div className="flex items-center justify-between px-0.5">
        <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400">
          Komentar ({comments.length})
        </span>
      </div>

      {/* Loading / Empty / Comments List */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-10 gap-2 text-slate-500">
          <Loader2 className="w-5 h-5 animate-spin text-purple-400" />
          <span className="text-[11px] font-mono">Memuat komentar...</span>
        </div>
      ) : comments.length === 0 ? (
        <div className="text-center py-10 px-4 bg-slate-950/30 rounded-2xl border border-dashed border-slate-800">
          <MessageSquare className="w-7 h-7 text-slate-700 mx-auto mb-2" />
          <p className="text-xs font-semibold text-slate-300">Belum ada komentar</p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Jadilah yang pertama memberikan tanggapan pada konten ini.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5 pb-4">
          {comments.map((cm) => {
            const profileUser = db.users.getById(cm.userId);
            const displayUsername = profileUser?.username || cm.username || "Creator";
            const displayAvatar =
              profileUser?.profile?.avatarUrl ||
              cm.userPhoto ||
              cm.avatarUrl ||
              `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(displayUsername)}`;
            const displayRole =
              profileUser?.profile?.activeBadge || cm.userRole || profileUser?.role || "USER";
            // Strict ownership check by userId across ALL roles
            const isCommentOwner = Boolean(activeOwnerId && authUid && cm.userId === authUid);
            const isEditingThis = editingId === cm.id;
            const bodyText = cm.commentText || cm.content || "";

            return (
              <motion.div
                layout="position"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                key={cm.id}
                className="relative bg-slate-950/45 border border-slate-800/75 hover:border-slate-700/80 rounded-2xl p-3.5 transition-colors"
              >
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src={displayAvatar}
                      alt={displayUsername}
                      onClick={() => onViewProfile(cm.userId)}
                      className="w-8 h-8 rounded-xl border border-slate-800 object-cover shrink-0 bg-slate-900 cursor-pointer hover:border-purple-500 transition-colors"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => onViewProfile(cm.userId)}
                          className="text-xs font-bold text-slate-100 hover:text-purple-400 transition-colors truncate max-w-[150px] cursor-pointer"
                        >
                          @{displayUsername}
                        </button>
                        <RoleBadge role={displayRole} size="xs" />
                      </div>
                      <div className="flex items-center gap-1.5 text-[10px] text-slate-500 font-mono mt-0.5 flex-wrap">
                        <span>{formatCommentTime(cm.createdAt)}</span>
                        {cm.isEdited && (
                          <span className="px-1.5 py-0.2 rounded bg-slate-800/90 border border-slate-700/70 text-[9px] text-purple-300 font-sans">
                            Diedit
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Three-dot action menu strictly for comment owner */}
                  {isCommentOwner && !isEditingThis && (
                    <div className="relative shrink-0">
                      <button
                        type="button"
                        aria-label="Opsi komentar"
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpenMenuId((prev) => (prev === cm.id ? null : cm.id));
                        }}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors cursor-pointer"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>

                      <AnimatePresence>
                        {openMenuId === cm.id && (
                          <>
                            <div
                              className="fixed inset-0 z-40"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenMenuId(null);
                              }}
                            />
                            <motion.div
                              initial={{ opacity: 0, scale: 0.95, y: -4 }}
                              animate={{ opacity: 1, scale: 1, y: 0 }}
                              exit={{ opacity: 0, scale: 0.95, y: -4 }}
                              transition={{ duration: 0.12 }}
                              className="absolute right-0 top-8 z-50 w-44 rounded-xl bg-slate-950 border border-slate-800 shadow-2xl py-1 overflow-hidden"
                            >
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  startEdit(cm);
                                }}
                                className="w-full px-3 py-2 text-left text-xs text-slate-200 hover:bg-slate-900 flex items-center gap-2 transition-colors cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5 text-purple-400" />
                                Edit Komentar
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOpenMenuId(null);
                                  setDeleteTarget(cm);
                                }}
                                className="w-full px-3 py-2 text-left text-xs text-rose-400 hover:bg-rose-950/40 flex items-center gap-2 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Hapus Komentar
                              </button>
                            </motion.div>
                          </>
                        )}
                      </AnimatePresence>
                    </div>
                  )}
                </div>

                {/* Comment body or inline edit form */}
                {isEditingThis ? (
                  <div className="space-y-2 mt-2">
                    <textarea
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value.slice(0, MAX_COMMENT_LENGTH))}
                      maxLength={MAX_COMMENT_LENGTH}
                      rows={3}
                      autoFocus
                      disabled={isSavingEdit}
                      className="w-full bg-slate-900 border border-purple-500/60 rounded-xl px-3 py-2 text-xs text-slate-100 outline-none resize-none font-sans leading-relaxed"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-mono text-slate-500 tabular-nums">
                        {editDraft.length}/{MAX_COMMENT_LENGTH}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={cancelEdit}
                          disabled={isSavingEdit}
                          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                          Batal
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(cm)}
                          disabled={isSavingEdit || !editDraft.trim()}
                          className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-[10px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          {isSavingEdit ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Check className="w-3 h-3" />
                          )}
                          Simpan
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-wrap break-words font-sans pl-0.5">
                    {bodyText}
                  </p>
                )}
              </motion.div>
            );
          })}
        </div>
      )}

      {/* Delete confirmation dialog (in-app, no window.confirm) */}
      <AnimatePresence>
        {deleteTarget && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
            onClick={() => !isDeleting && setDeleteTarget(null)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 8 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-2xl space-y-4"
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400 shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-white font-space">Hapus Komentar?</h4>
                  <p className="text-xs text-slate-400 leading-relaxed mt-1">
                    Komentar ini akan dihapus secara permanen dari database dan tidak dapat dikembalikan.
                  </p>
                </div>
              </div>

              <div className="bg-slate-950/70 border border-slate-800/80 rounded-xl p-3 max-h-24 overflow-y-auto">
                <p className="text-xs text-slate-300 whitespace-pre-wrap break-words">
                  {deleteTarget.commentText || deleteTarget.content}
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  disabled={isDeleting}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition-colors cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={confirmDelete}
                  disabled={isDeleting}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  {isDeleting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Menghapus...
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-3.5 h-3.5" />
                      Hapus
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
};
