import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  Settings,
  ChevronLeft,
  ChevronRight,
  Check,
  Camera,
  RotateCcw,
  RotateCw,
  PictureInPicture2,
  FlipHorizontal,
  Monitor,
  Ratio,
  Gauge,
  SlidersHorizontal,
  RefreshCw,
  AlertCircle,
  Zap,
  X,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { useResolvedMediaUrl } from "../lib/firestoreMedia.js";
import type { VideoRendition } from "../types.js";

export type VideoDisplayMode = "default" | "theater" | "compact";
export type VideoAspectMode = "default" | "16:9" | "4:3" | "21:9" | "fit" | "fill";
export type VideoFlipMode = "normal" | "horizontal" | "vertical" | "rotate90" | "rotate180";

export interface VideoPlayerProps {
  src: string;
  poster?: string;
  title?: string;
  renditions?: VideoRendition[];
  videoUrls?: string[];
  resolutionHint?: string;
  displayMode?: VideoDisplayMode;
  onDisplayModeChange?: (mode: VideoDisplayMode) => void;
  onToast?: (title: string, message: string, type: "success" | "error" | "info") => void;
  onMobileClose?: () => void;
  isMobile?: boolean;
  className?: string;
  autoPlay?: boolean;
}

const SPEED_OPTIONS = [
  { label: "0.25x", value: 0.25 },
  { label: "0.5x", value: 0.5 },
  { label: "0.75x", value: 0.75 },
  { label: "1x Normal", value: 1 },
  { label: "1.25x", value: 1.25 },
  { label: "1.5x", value: 1.5 },
  { label: "1.75x", value: 1.75 },
  { label: "2x", value: 2 },
];

const ASPECT_OPTIONS: { id: VideoAspectMode; label: string }[] = [
  { id: "default", label: "Default" },
  { id: "16:9", label: "16:9" },
  { id: "4:3", label: "4:3" },
  { id: "21:9", label: "21:9" },
  { id: "fit", label: "Fit" },
  { id: "fill", label: "Fill" },
];

const FLIP_OPTIONS: { id: VideoFlipMode; label: string }[] = [
  { id: "normal", label: "Normal" },
  { id: "horizontal", label: "Horizontal Flip" },
  { id: "vertical", label: "Vertical Flip" },
  { id: "rotate90", label: "Rotate 90°" },
  { id: "rotate180", label: "Rotate 180°" },
];

const DISPLAY_OPTIONS: { id: VideoDisplayMode; label: string }[] = [
  { id: "default", label: "Default" },
  { id: "theater", label: "Theater Mode" },
  { id: "compact", label: "Compact Mode" },
];

function formatDuration(sec: number): string {
  if (!sec || !isFinite(sec) || sec < 0) return "00:00";
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  }
  return `${mins.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}

function getTransformClass(flip: VideoFlipMode): string {
  switch (flip) {
    case "horizontal":
      return "-scale-x-100";
    case "vertical":
      return "-scale-y-100";
    case "rotate90":
      return "rotate-90 scale-[0.65]";
    case "rotate180":
      return "rotate-180";
    default:
      return "";
  }
}

function getAspectWrapperStyle(aspect: VideoAspectMode): string {
  switch (aspect) {
    case "16:9":
      return "aspect-video max-h-full max-w-full w-auto h-auto";
    case "4:3":
      return "aspect-[4/3] max-h-full max-w-full w-auto h-auto";
    case "21:9":
      return "aspect-[21/9] max-h-full max-w-full w-auto h-auto";
    default:
      return "w-full h-full";
  }
}

export const VideoPlayer: React.FC<VideoPlayerProps> = ({
  src,
  poster,
  title = "NightVerse Video",
  renditions = [],
  videoUrls = [],
  resolutionHint,
  displayMode: controlledDisplayMode,
  onDisplayModeChange,
  onToast,
  onMobileClose,
  isMobile = false,
  className = "",
  autoPlay = false,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resumeStateRef = useRef<{ time: number; wasPlaying: boolean } | null>(null);

  const [activeSourceIndex, setActiveSourceIndex] = useState(0);
  const [activeUrl, setActiveUrl] = useState(src);
  const [selectedQuality, setSelectedQuality] = useState<string>("Original");
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isSwitchingQuality, setIsSwitchingQuality] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedPercent, setBufferedPercent] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [aspectMode, setAspectMode] = useState<VideoAspectMode>("default");
  const [flipMode, setFlipMode] = useState<VideoFlipMode>("normal");
  const [localDisplayMode, setLocalDisplayMode] = useState<VideoDisplayMode>("default");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsMenu, setSettingsMenu] = useState<
    "main" | "speed" | "quality" | "aspect" | "flip" | "display"
  >("main");
  const [showStats, setShowStats] = useState(false);
  const [detectedSize, setDetectedSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [bufferHealth, setBufferHealth] = useState(0);

  const displayMode = controlledDisplayMode ?? localDisplayMode;

  const { resolvedUrl: resolvedVideoUrl, error: mediaResolveError } = useResolvedMediaUrl(activeUrl);
  const { resolvedUrl: resolvedPosterUrl } = useResolvedMediaUrl(poster);

  useEffect(() => {
    if (mediaResolveError) {
      setErrorMessage(mediaResolveError);
    }
  }, [mediaResolveError]);

  const canUsePiP =
    typeof document !== "undefined" && Boolean((document as any).pictureInPictureEnabled);

  // Sync external src changes
  useEffect(() => {
    setActiveUrl(src);
    setSelectedQuality("Original");
    setErrorMessage(null);
    setCurrentTime(0);
    setBufferedPercent(0);
    setActiveSourceIndex(0);
  }, [src]);

  // Only list REAL renditions backed by actual URLs (never fabricate fake resolutions)
  const realQualities = useMemo(() => {
    const valid = (Array.isArray(renditions) ? renditions : []).filter(
      (r) => r && r.url && !String(r.url).startsWith("blob:")
    );
    const seen = new Set<string>();
    const list: { label: string; meta: string; url: string; rendition?: VideoRendition }[] = [];

    for (const r of valid) {
      const label = r.resolution || "Original";
      if (seen.has(label)) continue;
      seen.add(label);
      const dims = r.width && r.height ? `${r.width}×${r.height}` : "";
      const br = r.bitrate ? `${Math.round(r.bitrate / 1000).toLocaleString()} kbps` : "";
      list.push({
        label,
        meta: [dims, br].filter(Boolean).join(" • ") || "Sumber tersedia",
        url: r.url,
        rendition: r,
      });
    }

    if (list.length === 0) {
      const resLabel =
        detectedSize.w > 0 && detectedSize.h > 0
          ? `${detectedSize.w}×${detectedSize.h}`
          : resolutionHint || "Sumber Asli";
      list.push({
        label: "Original",
        meta: resLabel,
        url: activeUrl || src,
      });
    }

    return list;
  }, [renditions, detectedSize, resolutionHint, activeUrl, src]);

  const activeRendition = useMemo(
    () => realQualities.find((q) => q.label === selectedQuality)?.rendition,
    [realQualities, selectedQuality]
  );

  const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  const resetHideTimer = () => {
    setShowControls(true);
    if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current);
    controlsTimerRef.current = setTimeout(() => {
      if (isPlaying && !showSettings) {
        setShowControls(false);
      }
    }, 3200);
  };

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(document.fullscreenElement === containerRef.current);
    };
    document.addEventListener("fullscreenchange", handleFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", handleFsChange);
      if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current);
    };
  }, []);

  // Keyboard shortcuts when container is hovered/focused (ignore inputs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      if (!videoRef.current) return;

      if (e.code === "Space" && document.activeElement?.closest("[data-nv-player]")) {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "ArrowLeft" && document.activeElement?.closest("[data-nv-player]")) {
        e.preventDefault();
        skipBy(-10);
      } else if (e.key === "ArrowRight" && document.activeElement?.closest("[data-nv-player]")) {
        e.preventDefault();
        skipBy(10);
      } else if (e.key.toLowerCase() === "m" && document.activeElement?.closest("[data-nv-player]")) {
        toggleMute();
      } else if (e.key.toLowerCase() === "f" && document.activeElement?.closest("[data-nv-player]")) {
        toggleFullscreen();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const applyResumeState = () => {
    const video = videoRef.current;
    const saved = resumeStateRef.current;
    if (!video || !saved) return;
    resumeStateRef.current = null;
    try {
      video.currentTime = saved.time;
      video.playbackRate = playbackSpeed;
      video.volume = volume;
      video.muted = isMuted;
      if (saved.wasPlaying) {
        video.play().catch(() => undefined);
      }
    } catch {
      // Ignore seek timing error
    }
    setIsSwitchingQuality(false);
  };

  const togglePlay = () => {
    const video = videoRef.current;
    if (!video) return;
    if (errorMessage) {
      handleRetry();
      return;
    }
    if (video.paused || video.ended) {
      video.play().catch((err) => {
        console.warn("Playback failed:", err);
        setErrorMessage("Video gagal diputar. Periksa koneksi atau format file.");
      });
    } else {
      video.pause();
    }
    resetHideTimer();
  };

  const skipBy = (seconds: number) => {
    const video = videoRef.current;
    if (!video) return;
    const next = Math.min(Math.max(0, video.currentTime + seconds), duration || video.duration || 0);
    video.currentTime = next;
    setCurrentTime(next);
    resetHideTimer();
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const pct = Number(e.target.value);
    const video = videoRef.current;
    const total = duration || video?.duration || 0;
    if (!video || total <= 0) return;
    const nextTime = (pct / 100) * total;
    video.currentTime = nextTime;
    setCurrentTime(nextTime);
    resetHideTimer();
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextVol = Number(e.target.value);
    setVolume(nextVol);
    setIsMuted(nextVol === 0);
    if (videoRef.current) {
      videoRef.current.volume = nextVol;
      videoRef.current.muted = nextVol === 0;
    }
    resetHideTimer();
  };

  const toggleMute = () => {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (videoRef.current) {
      videoRef.current.muted = nextMuted;
      if (!nextMuted && volume === 0) {
        setVolume(0.7);
        videoRef.current.volume = 0.7;
      }
    }
    resetHideTimer();
  };

  const handleSpeedSelect = (rate: number) => {
    setPlaybackSpeed(rate);
    if (videoRef.current) videoRef.current.playbackRate = rate;
    setSettingsMenu("main");
    setShowSettings(false);
  };

  const handleQualitySelect = (label: string) => {
    const option = realQualities.find((q) => q.label === label);
    if (!option) return;
    if (option.url === activeUrl) {
      setSelectedQuality(label);
      setSettingsMenu("main");
      setShowSettings(false);
      return;
    }

    resumeStateRef.current = {
      time: videoRef.current?.currentTime || currentTime,
      wasPlaying: isPlaying,
    };
    setIsSwitchingQuality(true);
    setSelectedQuality(label);
    setActiveUrl(option.url);
    setErrorMessage(null);
    setSettingsMenu("main");
    setShowSettings(false);
  };

  const handleDisplayMode = (mode: VideoDisplayMode) => {
    setLocalDisplayMode(mode);
    onDisplayModeChange?.(mode);
    setSettingsMenu("main");
    setShowSettings(false);
  };

  const handleScreenshot = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      onToast?.("Screenshot Gagal", "Putar video terlebih dahulu agar frame tersedia.", "error");
      return;
    }
    try {
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas unavailable");

      // Respect active flip/mirror state
      if (flipMode === "horizontal") {
        ctx.translate(canvas.width, 0);
        ctx.scale(-1, 1);
      } else if (flipMode === "vertical") {
        ctx.translate(0, canvas.height);
        ctx.scale(1, -1);
      } else if (flipMode === "rotate180") {
        ctx.translate(canvas.width, canvas.height);
        ctx.rotate(Math.PI);
      }
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      const dataUrl = canvas.toDataURL("image/png");
      const a = document.createElement("a");
      const safeTitle = (title || "nightverse").replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 40);
      a.href = dataUrl;
      a.download = `${safeTitle}-${Math.floor(video.currentTime)}s.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      onToast?.("Screenshot Tersimpan", "Frame video berhasil diunduh sebagai PNG.", "success");
    } catch {
      onToast?.(
        "Screenshot Dibatasi CORS",
        "Browser tidak mengizinkan pengambilan frame dari domain sumber eksternal ini.",
        "error"
      );
    }
    setShowSettings(false);
  };

  const togglePiP = async () => {
    const video = videoRef.current;
    if (!video || !canUsePiP) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await video.requestPictureInPicture();
      }
    } catch {
      onToast?.("PiP Tidak Didukung", "Browser gagal membuka Picture-in-Picture.", "error");
    }
    resetHideTimer();
  };

  const toggleFullscreen = async () => {
    if (!containerRef.current) return;
    try {
      if (!document.fullscreenElement) {
        await containerRef.current.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial
    }
    resetHideTimer();
  };

  const handleRetry = () => {
    setErrorMessage(null);
    setIsBuffering(true);
    if (videoRef.current) {
      videoRef.current.load();
      videoRef.current.play().catch(() => setIsBuffering(false));
    }
  };

  const handleSwitchSource = (index: number) => {
    const nextUrl = videoUrls[index];
    if (!nextUrl) return;
    setActiveSourceIndex(index);
    setActiveUrl(nextUrl);
    setErrorMessage(null);
    setCurrentTime(0);
    setBufferedPercent(0);
  };

  const handleTimeUpdate = () => {
    const video = videoRef.current;
    if (!video) return;
    setCurrentTime(video.currentTime);
    if (video.buffered.length > 0 && video.duration > 0) {
      const end = video.buffered.end(video.buffered.length - 1);
      setBufferedPercent(Math.min(100, (end / video.duration) * 100));
      setBufferHealth(Math.max(0, end - video.currentTime));
    }
  };

  const objectFitClass = aspectMode === "fill" ? "object-cover" : "object-contain";

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      data-nv-player="true"
      onMouseMove={resetHideTimer}
      onMouseLeave={() => {
        if (isPlaying && !showSettings) setShowControls(false);
      }}
      onClick={() => {
        resetHideTimer();
        if (showSettings) setShowSettings(false);
      }}
      className={`relative w-full h-full bg-[#050814] border border-slate-800/80 rounded-2xl overflow-hidden flex items-center justify-center select-none outline-none group ${className}`}
    >
      {/* Multi-source bar when multiple direct video URLs exist */}
      {videoUrls.length > 1 && (
        <div
          className="absolute top-3 left-3 z-40 flex items-center gap-1.5 bg-slate-950/85 border border-slate-800 rounded-xl p-1 backdrop-blur-md max-w-[calc(100%-5rem)] overflow-x-auto"
          onClick={(e) => e.stopPropagation()}
        >
          {videoUrls.map((_, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => handleSwitchSource(idx)}
              className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider shrink-0 transition-colors cursor-pointer ${
                activeSourceIndex === idx
                  ? "bg-purple-600 text-white"
                  : "text-slate-400 hover:text-white hover:bg-slate-800"
              }`}
            >
              Source {idx + 1}
            </button>
          ))}
        </div>
      )}

      {/* Mobile back/close button */}
      {isMobile && onMobileClose && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onMobileClose();
          }}
          className="absolute top-3 right-3 z-40 p-2 bg-slate-950/80 hover:bg-slate-800 border border-slate-700 rounded-full text-white cursor-pointer"
          aria-label="Tutup"
        >
          <X className="w-4 h-4" />
        </button>
      )}

      {/* Stats for Nerds HUD */}
      {showStats && (
        <div
          className="absolute top-12 left-3 z-40 p-3 rounded-xl bg-slate-950/92 backdrop-blur-md border border-cyan-500/35 text-[10px] font-mono text-cyan-200 space-y-1 shadow-2xl max-w-[260px]"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between border-b border-cyan-500/20 pb-1 mb-1">
            <span className="font-bold uppercase tracking-wider text-white flex items-center gap-1">
              <Zap className="w-3 h-3 text-cyan-400" /> Stats for Nerds
            </span>
            <button
              type="button"
              onClick={() => setShowStats(false)}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-slate-400">Resolusi Asli</span>
            <span>{detectedSize.w > 0 ? `${detectedSize.w}×${detectedSize.h}` : resolutionHint || "-"}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-slate-400">Kualitas Aktif</span>
            <span>{selectedQuality}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-slate-400">Bitrate</span>
            <span>
              {activeRendition?.bitrate
                ? `${Math.round(activeRendition.bitrate / 1000).toLocaleString()} kbps`
                : "Original"}
            </span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-slate-400">Buffer Health</span>
            <span className="text-emerald-300 tabular-nums">{bufferHealth.toFixed(1)}s</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-slate-400">Timestamp</span>
            <span className="tabular-nums">
              {currentTime.toFixed(1)}s / {duration.toFixed(1)}s
            </span>
          </div>
        </div>
      )}

      {/* Video surface with aspect ratio & flip transforms */}
      <div className={`flex items-center justify-center overflow-hidden ${getAspectWrapperStyle(aspectMode)}`}>
        <video
          ref={videoRef}
          src={resolvedVideoUrl || undefined}
          poster={resolvedPosterUrl || undefined}
          crossOrigin={
            resolvedVideoUrl &&
            (resolvedVideoUrl.startsWith("blob:") ||
              resolvedVideoUrl.startsWith("data:") ||
              resolvedVideoUrl.startsWith("/") ||
              (typeof window !== "undefined" && resolvedVideoUrl.startsWith(window.location.origin)))
              ? "anonymous"
              : undefined
          }
          playsInline
          autoPlay={autoPlay}
          preload="metadata"
          onLoadedMetadata={(e) => {
            const el = e.currentTarget;
            if (isFinite(el.duration)) setDuration(el.duration);
            if (el.videoWidth && el.videoHeight) {
              setDetectedSize({ w: el.videoWidth, h: el.videoHeight });
            }
            el.playbackRate = playbackSpeed;
            el.volume = volume;
            el.muted = isMuted;
            setIsBuffering(false);
          }}
          onCanPlay={() => {
            setIsBuffering(false);
            applyResumeState();
          }}
          onWaiting={() => setIsBuffering(true)}
          onPlaying={() => {
            setIsBuffering(false);
            setIsPlaying(true);
            setErrorMessage(null);
          }}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={() => setIsPlaying(false)}
          onTimeUpdate={handleTimeUpdate}
          onClick={(e) => {
            e.stopPropagation();
            if (showSettings) {
              setShowSettings(false);
              return;
            }
            togglePlay();
          }}
          onError={() => {
            setIsBuffering(false);
            setIsPlaying(false);
            setIsSwitchingQuality(false);
            setErrorMessage(
              "Video tidak dapat diputar. File mungkin sudah dihapus, format tidak didukung browser, atau tautan tidak valid."
            );
          }}
          className={`w-full h-full ${objectFitClass} transition-transform duration-200 cursor-pointer ${getTransformClass(flipMode)}`}
        />
      </div>

      {/* Buffering / quality switch spinner */}
      {(isBuffering || isSwitchingQuality) && !errorMessage && (
        <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none bg-black/25">
          <div className="flex flex-col items-center gap-2 p-3 rounded-2xl bg-slate-950/80 border border-slate-800 backdrop-blur-md">
            <RefreshCw className="w-6 h-6 text-purple-400 animate-spin" />
            <span className="text-[10px] font-mono text-slate-300 uppercase tracking-wider">
              {isSwitchingQuality ? "Mengganti kualitas..." : "Buffering..."}
            </span>
          </div>
        </div>
      )}

      {/* Playback error overlay */}
      {errorMessage && (
        <div
          className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-slate-950/92 p-6 text-center"
          onClick={(e) => e.stopPropagation()}
        >
          <AlertCircle className="w-10 h-10 text-rose-400 mb-3" />
          <p className="text-xs sm:text-sm text-slate-200 max-w-sm leading-relaxed mb-4">
            {errorMessage}
          </p>
          <button
            type="button"
            onClick={handleRetry}
            className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Coba Putar Ulang
          </button>
        </div>
      )}

      {/* Centered Play overlay when paused */}
      {!isPlaying && !isBuffering && !errorMessage && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            togglePlay();
          }}
          aria-label="Putar Video"
          className="absolute inset-0 z-10 flex items-center justify-center bg-black/25 hover:bg-black/35 transition-colors cursor-pointer"
        >
          <span className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-slate-950/80 hover:bg-purple-600 border border-white/20 flex items-center justify-center text-white shadow-2xl transition-all duration-200 hover:scale-105 active:scale-95">
            <Play className="w-7 h-7 sm:w-9 sm:h-9 fill-current ml-1" />
          </span>
        </button>
      )}

      {/* Settings Popover (viewport-safe, mobile-friendly) */}
      <AnimatePresence>
        {showSettings && (
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ duration: 0.14 }}
            onClick={(e) => e.stopPropagation()}
            className="absolute bottom-16 right-2 sm:right-4 z-50 w-64 max-w-[calc(100vw-1.5rem)] max-h-[calc(100%-5rem)] overflow-y-auto custom-scrollbar bg-[#0b1020]/95 backdrop-blur-xl border border-slate-700/80 rounded-2xl shadow-2xl p-2 text-xs text-slate-200"
          >
            {settingsMenu === "main" && (
              <div className="space-y-0.5">
                <div className="px-2.5 py-2 border-b border-slate-800 flex items-center justify-between text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400">
                  <span>Pengaturan Player</span>
                  <Settings className="w-3.5 h-3.5" />
                </div>

                <button
                  type="button"
                  onClick={() => setSettingsMenu("speed")}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl hover:bg-slate-800/80 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Gauge className="w-3.5 h-3.5 text-purple-400" /> Play Speed
                  </span>
                  <span className="flex items-center gap-1 text-[10px] font-mono text-slate-400">
                    {playbackSpeed === 1 ? "Normal" : `${playbackSpeed}x`}
                    <ChevronRight className="w-3.5 h-3.5" />
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setSettingsMenu("quality")}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl hover:bg-slate-800/80 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-400" /> Kualitas Video
                  </span>
                  <span className="flex items-center gap-1 text-[10px] font-mono text-cyan-300">
                    {selectedQuality}
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setSettingsMenu("aspect")}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl hover:bg-slate-800/80 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Ratio className="w-3.5 h-3.5 text-emerald-400" /> Aspect Ratio
                  </span>
                  <span className="flex items-center gap-1 text-[10px] font-mono text-slate-400 capitalize">
                    {aspectMode}
                    <ChevronRight className="w-3.5 h-3.5" />
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setSettingsMenu("flip")}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl hover:bg-slate-800/80 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <FlipHorizontal className="w-3.5 h-3.5 text-amber-400" /> Video Flip
                  </span>
                  <span className="flex items-center gap-1 text-[10px] font-mono text-slate-400">
                    {FLIP_OPTIONS.find((f) => f.id === flipMode)?.label}
                    <ChevronRight className="w-3.5 h-3.5" />
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setSettingsMenu("display")}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl hover:bg-slate-800/80 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Monitor className="w-3.5 h-3.5 text-indigo-400" /> Tampilan
                  </span>
                  <span className="flex items-center gap-1 text-[10px] font-mono text-slate-400">
                    {DISPLAY_OPTIONS.find((d) => d.id === displayMode)?.label}
                    <ChevronRight className="w-3.5 h-3.5" />
                  </span>
                </button>

                <div className="my-1 border-t border-slate-800" />

                <button
                  type="button"
                  onClick={handleScreenshot}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl hover:bg-slate-800/80 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Camera className="w-3.5 h-3.5 text-rose-400" /> Screenshot Frame
                  </span>
                  <span className="text-[10px] font-mono text-slate-500">PNG</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowStats((prev) => !prev);
                    setShowSettings(false);
                  }}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl hover:bg-slate-800/80 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Zap className="w-3.5 h-3.5 text-cyan-400" /> Stats for Nerds
                  </span>
                  <span className={`text-[10px] font-mono ${showStats ? "text-cyan-300" : "text-slate-500"}`}>
                    {showStats ? "ON" : "OFF"}
                  </span>
                </button>
              </div>
            )}

            {settingsMenu === "speed" && (
              <div className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => setSettingsMenu("main")}
                  className="w-full flex items-center gap-1.5 px-2 py-1.5 border-b border-slate-800 text-slate-300 hover:text-white font-semibold cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" /> Play Speed
                </button>
                {SPEED_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => handleSpeedSelect(opt.value)}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl cursor-pointer transition-colors ${
                      playbackSpeed === opt.value
                        ? "bg-purple-600/25 text-purple-200 font-bold"
                        : "hover:bg-slate-800 text-slate-300"
                    }`}
                  >
                    <span>{opt.label}</span>
                    {playbackSpeed === opt.value && <Check className="w-3.5 h-3.5 text-purple-400" />}
                  </button>
                ))}
              </div>
            )}

            {settingsMenu === "quality" && (
              <div className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => setSettingsMenu("main")}
                  className="w-full flex items-center gap-1.5 px-2 py-1.5 border-b border-slate-800 text-slate-300 hover:text-white font-semibold cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" /> Kualitas Video
                </button>
                {realQualities.map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    onClick={() => handleQualitySelect(q.label)}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl cursor-pointer transition-colors text-left ${
                      selectedQuality === q.label
                        ? "bg-cyan-600/25 text-cyan-200 font-bold"
                        : "hover:bg-slate-800 text-slate-300"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate">{q.label}</div>
                      <div className="text-[9px] font-mono text-slate-400 truncate">{q.meta}</div>
                    </div>
                    {selectedQuality === q.label && <Check className="w-3.5 h-3.5 text-cyan-400 shrink-0" />}
                  </button>
                ))}
                {realQualities.length === 1 && (
                  <p className="px-2.5 py-1.5 text-[10px] text-slate-500 leading-snug">
                    Hanya 1 file sumber tersedia untuk video ini.
                  </p>
                )}
              </div>
            )}

            {settingsMenu === "aspect" && (
              <div className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => setSettingsMenu("main")}
                  className="w-full flex items-center gap-1.5 px-2 py-1.5 border-b border-slate-800 text-slate-300 hover:text-white font-semibold cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" /> Aspect Ratio
                </button>
                {ASPECT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setAspectMode(opt.id);
                      setSettingsMenu("main");
                      setShowSettings(false);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl cursor-pointer transition-colors ${
                      aspectMode === opt.id
                        ? "bg-emerald-600/25 text-emerald-200 font-bold"
                        : "hover:bg-slate-800 text-slate-300"
                    }`}
                  >
                    <span>{opt.label}</span>
                    {aspectMode === opt.id && <Check className="w-3.5 h-3.5 text-emerald-400" />}
                  </button>
                ))}
              </div>
            )}

            {settingsMenu === "flip" && (
              <div className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => setSettingsMenu("main")}
                  className="w-full flex items-center gap-1.5 px-2 py-1.5 border-b border-slate-800 text-slate-300 hover:text-white font-semibold cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" /> Video Flip
                </button>
                {FLIP_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setFlipMode(opt.id);
                      setSettingsMenu("main");
                      setShowSettings(false);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl cursor-pointer transition-colors ${
                      flipMode === opt.id
                        ? "bg-amber-600/25 text-amber-200 font-bold"
                        : "hover:bg-slate-800 text-slate-300"
                    }`}
                  >
                    <span>{opt.label}</span>
                    {flipMode === opt.id && <Check className="w-3.5 h-3.5 text-amber-400" />}
                  </button>
                ))}
              </div>
            )}

            {settingsMenu === "display" && (
              <div className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => setSettingsMenu("main")}
                  className="w-full flex items-center gap-1.5 px-2 py-1.5 border-b border-slate-800 text-slate-300 hover:text-white font-semibold cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" /> Tampilan
                </button>
                {DISPLAY_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleDisplayMode(opt.id)}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl cursor-pointer transition-colors ${
                      displayMode === opt.id
                        ? "bg-indigo-600/25 text-indigo-200 font-bold"
                        : "hover:bg-slate-800 text-slate-300"
                    }`}
                  >
                    <span>{opt.label}</span>
                    {displayMode === opt.id && <Check className="w-3.5 h-3.5 text-indigo-400" />}
                  </button>
                ))}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Minimal Bottom Controls Bar */}
      <AnimatePresence>
        {(showControls || !isPlaying || showSettings) && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => e.stopPropagation()}
            className="absolute bottom-0 left-0 right-0 z-40 px-3 sm:px-4 pt-8 pb-2.5 sm:pb-3 bg-gradient-to-t from-[#03060f] via-[#03060f]/85 to-transparent space-y-1.5"
          >
            {/* Timeline Scrubber with buffered indicator */}
            <div className="relative flex items-center h-4 group/bar cursor-pointer">
              <div className="absolute left-0 right-0 h-1 group-hover/bar:h-1.5 rounded-full bg-white/15 overflow-hidden transition-all pointer-events-none">
                <div
                  className="absolute left-0 top-0 bottom-0 bg-white/30"
                  style={{ width: `${bufferedPercent}%` }}
                />
                <div
                  className="absolute left-0 top-0 bottom-0 bg-gradient-to-r from-purple-500 to-cyan-400"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={0.1}
                value={progress}
                onChange={handleSeek}
                aria-label="Timeline video"
                className="relative z-10 w-full h-4 opacity-0 cursor-pointer"
              />
              <div
                className="absolute w-3 h-3 rounded-full bg-white shadow-md pointer-events-none -translate-x-1/2 opacity-0 group-hover/bar:opacity-100 transition-opacity"
                style={{ left: `${progress}%` }}
              />
            </div>

            {/* Bottom Controls Row */}
            <div className="flex items-center justify-between gap-2">
              {/* Left side */}
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={isPlaying ? "Pause" : "Play"}
                  className="p-1.5 sm:p-2 rounded-lg bg-white/10 hover:bg-purple-600 text-white transition-colors cursor-pointer shrink-0"
                >
                  {isPlaying ? (
                    <Pause className="w-4 h-4 fill-current" />
                  ) : (
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => skipBy(-10)}
                  aria-label="Mundur 10 detik"
                  className="hidden sm:inline-flex p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => skipBy(10)}
                  aria-label="Maju 10 detik"
                  className="hidden sm:inline-flex p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>

                {/* Volume & Mute */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={toggleMute}
                    aria-label={isMuted ? "Unmute" : "Mute"}
                    className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    {isMuted || volume === 0 ? (
                      <VolumeX className="w-4 h-4 text-rose-400" />
                    ) : (
                      <Volume2 className="w-4 h-4" />
                    )}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={isMuted ? 0 : volume}
                    onChange={handleVolumeChange}
                    aria-label="Volume"
                    className="hidden md:block w-14 h-1 bg-white/20 rounded-full accent-purple-400 cursor-pointer"
                  />
                </div>

                {/* Time readout */}
                <div className="text-[10px] sm:text-[11px] font-mono text-slate-200 tabular-nums whitespace-nowrap shrink-0 pl-0.5">
                  <span>{formatDuration(currentTime)}</span>
                  <span className="text-slate-500 mx-1">/</span>
                  <span className="text-slate-400">{formatDuration(duration)}</span>
                </div>
              </div>

              {/* Right side */}
              <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleScreenshot}
                  title="Screenshot frame"
                  aria-label="Screenshot"
                  className="hidden sm:inline-flex p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowSettings((prev) => !prev);
                    setSettingsMenu("main");
                  }}
                  title="Pengaturan"
                  aria-label="Pengaturan Player"
                  className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                    showSettings
                      ? "bg-purple-600 text-white"
                      : "text-slate-300 hover:text-white hover:bg-white/10"
                  }`}
                >
                  <Settings className={`w-4 h-4 ${showSettings ? "rotate-45 transition-transform" : ""}`} />
                </button>

                {canUsePiP && (
                  <button
                    type="button"
                    onClick={togglePiP}
                    title="Picture-in-Picture"
                    aria-label="Picture-in-Picture"
                    className="hidden sm:inline-flex p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    <PictureInPicture2 className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={toggleFullscreen}
                  title={isFullscreen ? "Keluar Fullscreen" : "Fullscreen"}
                  aria-label="Fullscreen"
                  className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  {isFullscreen ? (
                    <Minimize2 className="w-4 h-4" />
                  ) : (
                    <Maximize2 className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
