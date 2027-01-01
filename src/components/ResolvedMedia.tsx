import React, { useEffect, useMemo, useState } from "react";
import { ImageOff, Loader2, RefreshCw } from "lucide-react";
import {
  extractFirestoreMediaId,
  evictFirestoreMediaCache,
  useResolvedMediaUrl,
} from "../lib/firestoreMedia.js";

interface ResolvedImgProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, "src"> {
  src?: string | null;
  fallbackSrcs?: Array<string | null | undefined>;
  showRetry?: boolean;
  retryLabel?: string;
  fallbackText?: string;
  placeholderClassName?: string;
}

export const ResolvedImg: React.FC<ResolvedImgProps> = ({
  src,
  fallbackSrcs,
  showRetry = false,
  retryLabel = "Coba Lagi",
  fallbackText = "Gambar tidak dapat dimuat",
  placeholderClassName,
  className,
  alt = "",
  onError,
  onLoad,
  ...rest
}) => {
  const candidates = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const raw of [src, ...(fallbackSrcs || [])]) {
      if (typeof raw !== "string") continue;
      const trimmed = raw.trim();
      if (!trimmed || trimmed === "undefined" || trimmed === "null") continue;
      if (!seen.has(trimmed)) {
        seen.add(trimmed);
        list.push(trimmed);
      }
    }
    return list;
  }, [src, fallbackSrcs?.join("\n")]);

  const candidatesKey = candidates.join("\n");
  const [candidateIndex, setCandidateIndex] = useState(0);
  const [allFailed, setAllFailed] = useState(false);
  const [retryVersion, setRetryVersion] = useState(0);

  useEffect(() => {
    setCandidateIndex(0);
    setAllFailed(false);
  }, [candidatesKey]);

  const activeSource = candidates[candidateIndex] || "";
  const { resolvedUrl, loading, error, retry } = useResolvedMediaUrl(activeSource || undefined);

  const advanceOrFail = (failedSource?: string) => {
    if (failedSource) {
      const id = extractFirestoreMediaId(failedSource);
      if (id) evictFirestoreMediaCache(id);
    }
    if (candidateIndex + 1 < candidates.length) {
      setCandidateIndex((idx) => idx + 1);
    } else {
      setAllFailed(true);
    }
  };

  useEffect(() => {
    if (!activeSource) return;
    if (!loading && error) {
      advanceOrFail(activeSource);
    }
  }, [loading, error, activeSource, candidateIndex, candidates.length]);

  const handleRetry = (e: React.MouseEvent) => {
    e.stopPropagation();
    setAllFailed(false);
    setRetryVersion((v) => v + 1);
    const id = extractFirestoreMediaId(candidates[0]);
    if (id) evictFirestoreMediaCache(id);
    if (candidateIndex === 0) {
      retry();
    } else {
      setCandidateIndex(0);
    }
  };

  if (candidates.length === 0 || allFailed) {
    return (
      <div
        role="img"
        aria-label={alt || fallbackText}
        className={
          placeholderClassName ||
          "w-full h-full min-h-[180px] flex flex-col items-center justify-center gap-3 bg-slate-950 text-slate-400 p-4 text-center select-none"
        }
      >
        <div className="w-12 h-12 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-500">
          <ImageOff className="w-6 h-6" />
        </div>
        <div className="space-y-1 max-w-[260px]">
          <p className="text-xs font-semibold text-slate-200 line-clamp-2">
            {alt || fallbackText}
          </p>
          <p className="text-[11px] text-slate-500">
            {fallbackText}
          </p>
        </div>
        {showRetry && candidates.length > 0 && (
          <button
            type="button"
            onClick={handleRetry}
            className="mt-1 px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer relative z-40"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {retryLabel}
          </button>
        )}
      </div>
    );
  }

  if (loading || !resolvedUrl) {
    return (
      <div
        className={
          placeholderClassName ||
          "w-full h-full min-h-[140px] flex items-center justify-center bg-slate-950 text-slate-500"
        }
        aria-label={alt || "Memuat gambar"}
      >
        <Loader2 className="w-6 h-6 animate-spin text-purple-400/80" />
      </div>
    );
  }

  return (
    <img
      key={`${activeSource}::${resolvedUrl}::${retryVersion}`}
      src={resolvedUrl}
      alt={alt}
      className={className}
      onLoad={onLoad}
      onError={(e) => {
        onError?.(e);
        advanceOrFail(activeSource);
      }}
      {...rest}
    />
  );
};

interface ResolvedVideoThumbProps extends Omit<React.VideoHTMLAttributes<HTMLVideoElement>, "src"> {
  src?: string | null;
}

export const ResolvedVideoThumb: React.FC<ResolvedVideoThumbProps> = ({
  src,
  className,
  muted = true,
  playsInline = true,
  preload = "metadata",
  onError,
  ...rest
}) => {
  const { resolvedUrl, loading, error } = useResolvedMediaUrl(src);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src, resolvedUrl]);

  if (!src || failed || (!loading && error)) {
    return (
      <div
        className="w-full h-full min-h-[120px] flex items-center justify-center bg-slate-950 text-slate-600"
        aria-hidden="true"
      >
        <ImageOff className="w-5 h-5" />
      </div>
    );
  }

  if (loading || !resolvedUrl) {
    return (
      <div
        className="w-full h-full min-h-[120px] flex items-center justify-center bg-slate-950"
        aria-hidden="true"
      >
        <Loader2 className="w-5 h-5 animate-spin text-purple-400/70" />
      </div>
    );
  }

  return (
    <video
      src={resolvedUrl}
      muted={muted}
      playsInline={playsInline}
      preload={preload}
      className={className}
      onError={(e) => {
        onError?.(e);
        setFailed(true);
      }}
      {...rest}
    />
  );
};
