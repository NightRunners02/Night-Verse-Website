import React, { useEffect, useState } from "react";
import {
  Image as ImageIcon,
  Video,
  Save,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  Clock,
  User as UserIcon,
  Loader2,
  Info,
  X,
} from "lucide-react";
import type { SystemSettings } from "../types.js";
import {
  DEFAULT_MAX_PHOTO_SIZE_MB,
  DEFAULT_MAX_VIDEO_SIZE_MB,
  ADMIN_MAX_CONFIGURABLE_PHOTO_MB,
  ADMIN_MAX_CONFIGURABLE_VIDEO_MB,
  FIRESTORE_BINARY_CEILING_MB,
  MAX_FIRESTORE_CHUNKS,
  formatUploadLimitMB,
  splitMBToDisplay,
  toMBFromUnit,
  type UploadSizeUnit,
} from "../lib/firestoreMedia.js";

interface UploadLimitsSettingsCardProps {
  systemSettings: SystemSettings;
  isAdmin: boolean;
  onSaveLimits: (updates: Partial<SystemSettings>) => Promise<boolean>;
}

type ConfirmAction =
  | { kind: "photo-save"; targetMB: number }
  | { kind: "photo-reset"; targetMB: number }
  | { kind: "video-save"; targetMB: number }
  | { kind: "video-reset"; targetMB: number }
  | null;

const PHOTO_PRESETS: Array<{ label: string; mb: number }> = [
  { label: "5 MB", mb: 5 },
  { label: "10 MB", mb: 10 },
  { label: "50 MB", mb: 50 },
  { label: "100 MB", mb: 100 },
  { label: "500 MB", mb: 500 },
  { label: "1 GB", mb: 1024 },
];

const VIDEO_PRESETS: Array<{ label: string; mb: number }> = [
  { label: "25 MB", mb: 25 },
  { label: "100 MB", mb: 100 },
  { label: "500 MB", mb: 500 },
  { label: "1 GB", mb: 1024 },
  { label: "2 GB", mb: 2048 },
];

function formatUpdatedAt(iso?: string): string {
  if (!iso) return "Belum pernah diubah";
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "Belum pernah diubah";
    return d.toLocaleString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "Belum pernah diubah";
  }
}

export const UploadLimitsSettingsCard: React.FC<UploadLimitsSettingsCardProps> = ({
  systemSettings,
  isAdmin,
  onSaveLimits,
}) => {
  const activePhotoMB = Number(systemSettings?.maxImageSizeMB) || DEFAULT_MAX_PHOTO_SIZE_MB;
  const activeVideoMB = Number(systemSettings?.maxVideoSizeMB) || DEFAULT_MAX_VIDEO_SIZE_MB;

  const [photoInput, setPhotoInput] = useState<string>(() => String(splitMBToDisplay(activePhotoMB).value));
  const [photoUnit, setPhotoUnit] = useState<UploadSizeUnit>(() => splitMBToDisplay(activePhotoMB).unit);
  const [photoError, setPhotoError] = useState<string>("");
  const [isSavingPhoto, setIsSavingPhoto] = useState(false);

  const [videoInput, setVideoInput] = useState<string>(() => String(splitMBToDisplay(activeVideoMB).value));
  const [videoUnit, setVideoUnit] = useState<UploadSizeUnit>(() => splitMBToDisplay(activeVideoMB).unit);
  const [videoError, setVideoError] = useState<string>("");
  const [isSavingVideo, setIsSavingVideo] = useState(false);

  const [saveErrorGlobal, setSaveErrorGlobal] = useState<string>("");
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);

  // Sync draft controls whenever Firestore pushes a new active setting
  useEffect(() => {
    const p = splitMBToDisplay(activePhotoMB);
    setPhotoInput(String(p.value));
    setPhotoUnit(p.unit);
    setPhotoError("");
  }, [activePhotoMB]);

  useEffect(() => {
    const v = splitMBToDisplay(activeVideoMB);
    setVideoInput(String(v.value));
    setVideoUnit(v.unit);
    setVideoError("");
  }, [activeVideoMB]);

  const draftPhotoMB = toMBFromUnit(Number(photoInput), photoUnit);
  const draftVideoMB = toMBFromUnit(Number(videoInput), videoUnit);

  const photoHasChanges = draftPhotoMB > 0 && draftPhotoMB !== activePhotoMB;
  const videoHasChanges = draftVideoMB > 0 && draftVideoMB !== activeVideoMB;

  const validatePhotoDraft = (targetMB: number): string | null => {
    if (!Number.isFinite(targetMB) || targetMB < 1) {
      return "Masukkan ukuran minimal 1 MB untuk batas upload foto.";
    }
    if (targetMB > ADMIN_MAX_CONFIGURABLE_PHOTO_MB) {
      return `Batas upload foto maksimal adalah ${formatUploadLimitMB(ADMIN_MAX_CONFIGURABLE_PHOTO_MB)}.`;
    }
    return null;
  };

  const validateVideoDraft = (targetMB: number): string | null => {
    if (!Number.isFinite(targetMB) || targetMB < 1) {
      return "Masukkan ukuran minimal 1 MB untuk batas upload video.";
    }
    if (targetMB > ADMIN_MAX_CONFIGURABLE_VIDEO_MB) {
      return `Batas upload video maksimal adalah ${formatUploadLimitMB(ADMIN_MAX_CONFIGURABLE_VIDEO_MB)}.`;
    }
    return null;
  };

  const handlePhotoUnitChange = (nextUnit: UploadSizeUnit) => {
    if (nextUnit === photoUnit) return;
    const currentMB = toMBFromUnit(Number(photoInput), photoUnit);
    if (currentMB > 0) {
      if (nextUnit === "GB") {
        const gbVal = currentMB / 1024;
        setPhotoInput(String(Number(gbVal.toFixed(2))));
      } else {
        setPhotoInput(String(Math.round(currentMB)));
      }
    }
    setPhotoUnit(nextUnit);
    setPhotoError("");
  };

  const handleVideoUnitChange = (nextUnit: UploadSizeUnit) => {
    if (nextUnit === videoUnit) return;
    const currentMB = toMBFromUnit(Number(videoInput), videoUnit);
    if (currentMB > 0) {
      if (nextUnit === "GB") {
        const gbVal = currentMB / 1024;
        setVideoInput(String(Number(gbVal.toFixed(2))));
      } else {
        setVideoInput(String(Math.round(currentMB)));
      }
    }
    setVideoUnit(nextUnit);
    setVideoError("");
  };

  const requestSavePhoto = () => {
    setSaveErrorGlobal("");
    const err = validatePhotoDraft(draftPhotoMB);
    if (err) {
      setPhotoError(err);
      return;
    }
    setPhotoError("");
    setConfirmAction({ kind: "photo-save", targetMB: draftPhotoMB });
  };

  const requestResetPhoto = () => {
    setSaveErrorGlobal("");
    setPhotoError("");
    setConfirmAction({ kind: "photo-reset", targetMB: DEFAULT_MAX_PHOTO_SIZE_MB });
  };

  const requestSaveVideo = () => {
    setSaveErrorGlobal("");
    const err = validateVideoDraft(draftVideoMB);
    if (err) {
      setVideoError(err);
      return;
    }
    setVideoError("");
    setConfirmAction({ kind: "video-save", targetMB: draftVideoMB });
  };

  const requestResetVideo = () => {
    setSaveErrorGlobal("");
    setVideoError("");
    setConfirmAction({ kind: "video-reset", targetMB: DEFAULT_MAX_VIDEO_SIZE_MB });
  };

  const executeConfirmedAction = async () => {
    if (!confirmAction) return;
    const action = confirmAction;
    setConfirmAction(null);
    setSaveErrorGlobal("");

    if (action.kind === "photo-save" || action.kind === "photo-reset") {
      setIsSavingPhoto(true);
      try {
        const ok = await onSaveLimits({ maxImageSizeMB: action.targetMB });
        if (!ok) {
          setSaveErrorGlobal("Gagal menyimpan batas upload foto ke Cloud Firestore. Coba kembali.");
        }
      } catch (err: any) {
        setSaveErrorGlobal(err?.message || "Terjadi kesalahan saat menyimpan batas upload foto.");
      } finally {
        setIsSavingPhoto(false);
      }
      return;
    }

    setIsSavingVideo(true);
    try {
      const ok = await onSaveLimits({ maxVideoSizeMB: action.targetMB });
      if (!ok) {
        setSaveErrorGlobal("Gagal menyimpan batas upload video ke Cloud Firestore. Coba kembali.");
      }
    } catch (err: any) {
      setSaveErrorGlobal(err?.message || "Terjadi kesalahan saat menyimpan batas upload video.");
    } finally {
      setIsSavingVideo(false);
    }
  };

  const anySaving = isSavingPhoto || isSavingVideo;
  const anyUnsaved = photoHasChanges || videoHasChanges;
  const exceedsFirestoreCeiling =
    activePhotoMB > FIRESTORE_BINARY_CEILING_MB || activeVideoMB > FIRESTORE_BINARY_CEILING_MB;

  const confirmCopy = (() => {
    if (!confirmAction) return null;
    if (confirmAction.kind === "photo-save") {
      return {
        title: "Simpan Batas Upload Foto?",
        description: `Seluruh fitur upload foto di NightVerse akan otomatis menggunakan batas maksimal ${formatUploadLimitMB(confirmAction.targetMB)} (${confirmAction.targetMB} MB) secara real-time.`,
        confirmLabel: "Simpan Batas Foto",
      };
    }
    if (confirmAction.kind === "photo-reset") {
      return {
        title: "Reset Batas Upload Foto ke Default?",
        description: `Batas upload foto akan dikembalikan ke nilai default ${formatUploadLimitMB(DEFAULT_MAX_PHOTO_SIZE_MB)} dan langsung berlaku di seluruh website.`,
        confirmLabel: "Reset ke Default",
      };
    }
    if (confirmAction.kind === "video-save") {
      return {
        title: "Simpan Batas Upload Video?",
        description: `Seluruh fitur upload video di NightVerse akan otomatis menggunakan batas maksimal ${formatUploadLimitMB(confirmAction.targetMB)} (${confirmAction.targetMB} MB) secara real-time.`,
        confirmLabel: "Simpan Batas Video",
      };
    }
    return {
      title: "Reset Batas Upload Video ke Default?",
      description: `Batas upload video akan dikembalikan ke nilai default ${formatUploadLimitMB(DEFAULT_MAX_VIDEO_SIZE_MB)} dan langsung berlaku di seluruh website.`,
      confirmLabel: "Reset ke Default",
    };
  })();

  return (
    <div className="space-y-4">
      {/* Header & Status Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div>
          <span className="text-[10px] uppercase font-mono tracking-widest text-cyan-400 font-black block border-l-2 border-cyan-400 pl-2">
            Dynamic Upload Size Limits
          </span>
          <p className="text-[11px] text-slate-400 mt-1">
            Atur batas ukuran maksimal foto dan video secara terpisah. Perubahan langsung tersinkron ke Cloud Firestore dan seluruh fitur upload.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {anySaving ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-purple-950/60 border border-purple-500/40 text-purple-300 text-[10px] font-mono font-bold">
              <Loader2 className="w-3 h-3 animate-spin" />
              Menyimpan...
            </span>
          ) : saveErrorGlobal ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-950/60 border border-rose-500/40 text-rose-300 text-[10px] font-mono font-bold">
              <AlertTriangle className="w-3 h-3" />
              Gagal Sinkron
            </span>
          ) : anyUnsaved ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-950/60 border border-amber-500/40 text-amber-300 text-[10px] font-mono font-bold">
              <AlertTriangle className="w-3 h-3" />
              Ada Perubahan Belum Disimpan
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-950/60 border border-emerald-500/40 text-emerald-300 text-[10px] font-mono font-bold">
              <CheckCircle2 className="w-3 h-3" />
              Tersinkron Realtime
            </span>
          )}
        </div>
      </div>

      {saveErrorGlobal && (
        <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-950/40 border border-rose-500/30 text-xs text-rose-200">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span className="flex-1">{saveErrorGlobal}</span>
          <button
            type="button"
            onClick={() => setSaveErrorGlobal("")}
            className="text-rose-300 hover:text-white cursor-pointer"
            aria-label="Tutup pesan error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Two Dedicated Configuration Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Card 1: Photo Upload Configuration */}
        <div
          id="card-photo-upload-config"
          className="bg-slate-900/75 border border-slate-800 hover:border-cyan-500/40 rounded-2xl p-4 sm:p-5 space-y-4 transition-colors"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 flex items-center justify-center shrink-0">
                <ImageIcon className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold font-space text-white truncate">
                  Photo Upload Configuration
                </h3>
                <p className="text-[10.5px] text-slate-400">
                  Maximum Photo Upload Size (MB / GB)
                </p>
              </div>
            </div>
            <div className="text-right shrink-0">
              <span className="text-[9px] uppercase font-mono text-slate-500 block">Aktif</span>
              <span className="text-xs font-mono font-black text-cyan-300">
                {formatUploadLimitMB(activePhotoMB)}
              </span>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-[10.5px] font-mono text-slate-400 block">
              Batas Maksimal File Foto (1 MB – {formatUploadLimitMB(ADMIN_MAX_CONFIGURABLE_PHOTO_MB)})
            </label>
            <div className="flex items-stretch gap-2">
              <input
                type="number"
                min={photoUnit === "GB" ? 0.1 : 1}
                max={photoUnit === "GB" ? ADMIN_MAX_CONFIGURABLE_PHOTO_MB / 1024 : ADMIN_MAX_CONFIGURABLE_PHOTO_MB}
                step={photoUnit === "GB" ? 0.25 : 1}
                disabled={!isAdmin || isSavingPhoto}
                value={photoInput}
                onChange={(e) => {
                  setPhotoInput(e.target.value);
                  setPhotoError("");
                }}
                aria-label="Maximum Photo Upload Size"
                className="flex-1 min-w-0 bg-slate-950 border border-slate-800 rounded-xl py-2.5 px-3.5 text-sm font-mono text-white focus:outline-none focus:border-cyan-400 disabled:opacity-50"
              />
              <div className="inline-flex rounded-xl bg-slate-950 border border-slate-800 p-1 shrink-0">
                {(["MB", "GB"] as UploadSizeUnit[]).map((u) => (
                  <button
                    key={u}
                    type="button"
                    disabled={!isAdmin || isSavingPhoto}
                    onClick={() => handlePhotoUnitChange(u)}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-mono font-bold transition-colors cursor-pointer disabled:cursor-not-allowed ${
                      photoUnit === u
                        ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/40"
                        : "text-slate-400 hover:text-white border border-transparent"
                    }`}
                  >
                    {u}
                  </button>
                ))}
              </div>
            </div>
            {photoError ? (
              <p className="text-[11px] text-rose-400 font-medium">{photoError}</p>
            ) : (
              <p className="text-[10px] font-mono text-slate-500">
                Nilai tersimpan di database: {draftPhotoMB > 0 ? `${draftPhotoMB} MB` : "—"} (1 GB = 1024 MB)
              </p>
            )}
          </div>

          {/* Quick presets */}
          <div className="flex flex-wrap gap-1.5">
            {PHOTO_PRESETS.map((p) => {
              const selected = draftPhotoMB === p.mb;
              return (
                <button
                  key={p.label}
                  type="button"
                  disabled={!isAdmin || isSavingPhoto}
                  onClick={() => {
                    const disp = splitMBToDisplay(p.mb);
                    setPhotoInput(String(disp.value));
                    setPhotoUnit(disp.unit);
                    setPhotoError("");
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold border transition-colors cursor-pointer disabled:opacity-50 ${
                    selected
                      ? "bg-cyan-500/20 border-cyan-400/50 text-cyan-200"
                      : "bg-slate-950 border-slate-800 text-slate-400 hover:text-white hover:border-slate-700"
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800/80">
            <button
              type="button"
              id="btn-save-photo-limit"
              disabled={!isAdmin || isSavingPhoto || !photoHasChanges}
              onClick={requestSavePhoto}
              className="flex-1 min-w-[140px] py-2.5 px-3.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold font-space flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {isSavingPhoto ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>Simpan Pengaturan</span>
            </button>
            <button
              type="button"
              id="btn-reset-photo-limit"
              disabled={!isAdmin || isSavingPhoto || activePhotoMB === DEFAULT_MAX_PHOTO_SIZE_MB}
              onClick={requestResetPhoto}
              className="py-2.5 px-3 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              title={`Reset ke default ${DEFAULT_MAX_PHOTO_SIZE_MB} MB`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset ke Default</span>
            </button>
          </div>
        </div>

        {/* Card 2: Video Upload Configuration */}
        <div
          id="card-video-upload-config"
          className="bg-slate-900/75 border border-slate-800 hover:border-purple-500/40 rounded-2xl p-4 sm:p-5 space-y-4 transition-colors"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-purple-500/15 border border-purple-500/30 text-purple-300 flex items-center justify-center shrink-0">
                <Video className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold font-space text-white truncate">
                  Video Upload Configuration
                </h3>
                <p className="text-[10.5px] text-slate-400">
                  Maximum Video Upload Size (MB / GB)
                </p>
              </div>
            </div>
            <div className="text-right shrink-0">
              <span className="text-[9px] uppercase font-mono text-slate-500 block">Aktif</span>
              <span className="text-xs font-mono font-black text-purple-300">
                {formatUploadLimitMB(activeVideoMB)}
              </span>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-[10.5px] font-mono text-slate-400 block">
              Batas Maksimal File Video (1 MB – {formatUploadLimitMB(ADMIN_MAX_CONFIGURABLE_VIDEO_MB)})
            </label>
            <div className="flex items-stretch gap-2">
              <input
                type="number"
                min={videoUnit === "GB" ? 0.1 : 1}
                max={videoUnit === "GB" ? ADMIN_MAX_CONFIGURABLE_VIDEO_MB / 1024 : ADMIN_MAX_CONFIGURABLE_VIDEO_MB}
                step={videoUnit === "GB" ? 0.25 : 1}
                disabled={!isAdmin || isSavingVideo}
                value={videoInput}
                onChange={(e) => {
                  setVideoInput(e.target.value);
                  setVideoError("");
                }}
                aria-label="Maximum Video Upload Size"
                className="flex-1 min-w-0 bg-slate-950 border border-slate-800 rounded-xl py-2.5 px-3.5 text-sm font-mono text-white focus:outline-none focus:border-purple-400 disabled:opacity-50"
              />
              <div className="inline-flex rounded-xl bg-slate-950 border border-slate-800 p-1 shrink-0">
                {(["MB", "GB"] as UploadSizeUnit[]).map((u) => (
                  <button
                    key={u}
                    type="button"
                    disabled={!isAdmin || isSavingVideo}
                    onClick={() => handleVideoUnitChange(u)}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-mono font-bold transition-colors cursor-pointer disabled:cursor-not-allowed ${
                      videoUnit === u
                        ? "bg-purple-500/20 text-purple-300 border border-purple-500/40"
                        : "text-slate-400 hover:text-white border border-transparent"
                    }`}
                  >
                    {u}
                  </button>
                ))}
              </div>
            </div>
            {videoError ? (
              <p className="text-[11px] text-rose-400 font-medium">{videoError}</p>
            ) : (
              <p className="text-[10px] font-mono text-slate-500">
                Nilai tersimpan di database: {draftVideoMB > 0 ? `${draftVideoMB} MB` : "—"} (1 GB = 1024 MB)
              </p>
            )}
          </div>

          {/* Quick presets */}
          <div className="flex flex-wrap gap-1.5">
            {VIDEO_PRESETS.map((p) => {
              const selected = draftVideoMB === p.mb;
              return (
                <button
                  key={p.label}
                  type="button"
                  disabled={!isAdmin || isSavingVideo}
                  onClick={() => {
                    const disp = splitMBToDisplay(p.mb);
                    setVideoInput(String(disp.value));
                    setVideoUnit(disp.unit);
                    setVideoError("");
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold border transition-colors cursor-pointer disabled:opacity-50 ${
                    selected
                      ? "bg-purple-500/20 border-purple-400/50 text-purple-200"
                      : "bg-slate-950 border-slate-800 text-slate-400 hover:text-white hover:border-slate-700"
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800/80">
            <button
              type="button"
              id="btn-save-video-limit"
              disabled={!isAdmin || isSavingVideo || !videoHasChanges}
              onClick={requestSaveVideo}
              className="flex-1 min-w-[140px] py-2.5 px-3.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold font-space flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {isSavingVideo ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>Simpan Pengaturan</span>
            </button>
            <button
              type="button"
              id="btn-reset-video-limit"
              disabled={!isAdmin || isSavingVideo || activeVideoMB === DEFAULT_MAX_VIDEO_SIZE_MB}
              onClick={requestResetVideo}
              className="py-2.5 px-3 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              title={`Reset ke default ${DEFAULT_MAX_VIDEO_SIZE_MB} MB`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset ke Default</span>
            </button>
          </div>
        </div>
      </div>

      {/* Audit Metadata & Honest Firestore Capacity Note */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-950/80 border border-slate-800/90 text-[10.5px] font-mono text-slate-400">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1.5">
            <Clock className="w-3 h-3 text-slate-500" />
            <span>Terakhir diperbarui:</span>
            <strong className="text-slate-200">{formatUpdatedAt(systemSettings.uploadConfigUpdatedAt)}</strong>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <UserIcon className="w-3 h-3 text-slate-500" />
            <span>Admin:</span>
            <strong className="text-slate-200">{systemSettings.uploadConfigUpdatedBy || "—"}</strong>
          </span>
        </div>
        <span className="text-[10px] text-slate-500">
          Dokumen: site_settings/global
        </span>
      </div>

      <div
        className={`flex items-start gap-2.5 p-3 rounded-xl border text-[11px] leading-relaxed ${
          exceedsFirestoreCeiling
            ? "bg-amber-950/30 border-amber-500/35 text-amber-200"
            : "bg-slate-950/60 border-slate-800/80 text-slate-400"
        }`}
      >
        <Info className={`w-4 h-4 shrink-0 mt-0.5 ${exceedsFirestoreCeiling ? "text-amber-400" : "text-cyan-400"}`} />
        <p>
          Kebijakan batas upload hingga GB disimpan dan divalidasi secara dinamis di seluruh aplikasi serta aturan keamanan Firestore. Karena penyimpanan binary saat ini memakai chunk Cloud Firestore ({MAX_FIRESTORE_CHUNKS} × 512 KiB), unggahan file langsung tetap dibatasi secara teknis hingga{" "}
          <strong className="text-white">{FIRESTORE_BINARY_CEILING_MB} MB per file</strong> demi keamanan kuota database. Untuk file di atas {FIRESTORE_BINARY_CEILING_MB} MB, gunakan tautan URL/Embed eksternal.
        </p>
      </div>

      {/* Styled In-App Confirmation Modal (no window.confirm) */}
      {confirmAction && confirmCopy && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="upload-limit-confirm-title"
          onClick={() => setConfirmAction(null)}
        >
          <div
            className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-purple-500/15 border border-purple-500/30 text-purple-300 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <h4 id="upload-limit-confirm-title" className="text-sm font-bold font-space text-white">
                  {confirmCopy.title}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
                aria-label="Tutup dialog konfirmasi"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              {confirmCopy.description}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={executeConfirmedAction}
                className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                {confirmCopy.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
