export interface MediaOptimizationResult {
  file: File;
  width?: number;
  height?: number;
  resolution?: string;
  aspectRatio?: string;
  duration?: number;
  originalSize: number;
  optimizedSize: number;
  didCompress: boolean;
}

export interface AutoThumbnailResult {
  file: File;
  dataUrl: string;
  width: number;
  height: number;
  resolution: string;
  aspectRatio: string;
  duration?: number;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

export function computeAspectRatioLabel(width: number, height: number): string {
  if (!width || !height) return "16:9";
  const r = width / height;
  if (Math.abs(r - 16 / 9) < 0.08) return "16:9";
  if (Math.abs(r - 9 / 16) < 0.06) return "9:16";
  if (Math.abs(r - 1) < 0.06) return "1:1";
  if (Math.abs(r - 4 / 5) < 0.06) return "4:5";
  if (Math.abs(r - 21 / 9) < 0.15) return "21:9";
  if (Math.abs(r - 4 / 3) < 0.08) return "4:3";
  const d = gcd(width, height);
  return `${Math.round(width / d)}:${Math.round(height / d)}`;
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), mimeType, quality);
    } catch {
      resolve(null);
    }
  });
}

function loadImageElement(file: File): Promise<{ img: HTMLImageElement; objectUrl: string }> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve({ img, objectUrl });
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Gagal membaca dimensi gambar."));
    };
    img.src = objectUrl;
  });
}

/**
 * Lightweight client-side image optimization:
 * - Preserves animated GIFs untouched.
 * - Skips re-encoding tiny images (< 150 KB) that already fit within maxEdge.
 * - Uses WebP (fallback JPEG) only when the compressed output is meaningfully smaller.
 */
export async function optimizeImageForUpload(
  file: File,
  options?: { maxEdge?: number; quality?: number }
): Promise<MediaOptimizationResult> {
  const maxEdge = options?.maxEdge ?? 1920;
  const quality = options?.quality ?? 0.84;
  const originalSize = file.size;

  const isGif = file.type === "image/gif" || /\.gif$/i.test(file.name);
  if (isGif) {
    try {
      const { img, objectUrl } = await loadImageElement(file);
      const width = img.naturalWidth || 0;
      const height = img.naturalHeight || 0;
      URL.revokeObjectURL(objectUrl);
      return {
        file,
        width: width || undefined,
        height: height || undefined,
        resolution: width && height ? `${width}x${height}` : undefined,
        aspectRatio: width && height ? computeAspectRatioLabel(width, height) : undefined,
        originalSize,
        optimizedSize: originalSize,
        didCompress: false,
      };
    } catch {
      return { file, originalSize, optimizedSize: originalSize, didCompress: false };
    }
  }

  let objectUrl = "";
  try {
    const loaded = await loadImageElement(file);
    const img = loaded.img;
    objectUrl = loaded.objectUrl;

    const origW = img.naturalWidth || 0;
    const origH = img.naturalHeight || 0;
    if (!origW || !origH) {
      return { file, originalSize, optimizedSize: originalSize, didCompress: false };
    }

    const largestEdge = Math.max(origW, origH);
    const needsResize = largestEdge > maxEdge;
    if (!needsResize && originalSize < 150 * 1024) {
      return {
        file,
        width: origW,
        height: origH,
        resolution: `${origW}x${origH}`,
        aspectRatio: computeAspectRatioLabel(origW, origH),
        originalSize,
        optimizedSize: originalSize,
        didCompress: false,
      };
    }

    const scale = needsResize ? maxEdge / largestEdge : 1;
    const targetW = Math.max(1, Math.round(origW * scale));
    const targetH = Math.max(1, Math.round(origH * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return {
        file,
        width: origW,
        height: origH,
        resolution: `${origW}x${origH}`,
        aspectRatio: computeAspectRatioLabel(origW, origH),
        originalSize,
        optimizedSize: originalSize,
        didCompress: false,
      };
    }
    ctx.drawImage(img, 0, 0, targetW, targetH);

    // Preserve transparency for PNG when using WebP; fall back to JPEG otherwise
    const targetMime = file.type === "image/png" || file.type === "image/webp" ? "image/webp" : "image/jpeg";
    const blob = (await canvasToBlob(canvas, targetMime, quality)) || (await canvasToBlob(canvas, "image/jpeg", quality));
    if (!blob || blob.size >= originalSize * 0.94) {
      return {
        file,
        width: origW,
        height: origH,
        resolution: `${origW}x${origH}`,
        aspectRatio: computeAspectRatioLabel(origW, origH),
        originalSize,
        optimizedSize: originalSize,
        didCompress: false,
      };
    }

    const ext = blob.type === "image/webp" ? "webp" : "jpg";
    const baseName = file.name.replace(/\.[^.]+$/, "") || "image";
    const optimizedFile = new File([blob], `${baseName}.${ext}`, {
      type: blob.type || targetMime,
      lastModified: file.lastModified || Date.now(),
    });

    return {
      file: optimizedFile,
      width: targetW,
      height: targetH,
      resolution: `${targetW}x${targetH}`,
      aspectRatio: computeAspectRatioLabel(targetW, targetH),
      originalSize,
      optimizedSize: optimizedFile.size,
      didCompress: true,
    };
  } catch {
    return { file, originalSize, optimizedSize: originalSize, didCompress: false };
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Generates a compact preview thumbnail (`<= maxEdge` px) from an image File.
 */
export async function generateImageThumbnail(
  file: File,
  maxEdge = 640
): Promise<AutoThumbnailResult | null> {
  let objectUrl = "";
  try {
    const loaded = await loadImageElement(file);
    const img = loaded.img;
    objectUrl = loaded.objectUrl;

    const origW = img.naturalWidth || 0;
    const origH = img.naturalHeight || 0;
    if (!origW || !origH) return null;

    const scale = Math.min(1, maxEdge / Math.max(origW, origH));
    const targetW = Math.max(1, Math.round(origW * scale));
    const targetH = Math.max(1, Math.round(origH * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const blob =
      (await canvasToBlob(canvas, "image/webp", 0.78)) ||
      (await canvasToBlob(canvas, "image/jpeg", 0.78));
    if (!blob) return null;

    const ext = blob.type === "image/webp" ? "webp" : "jpg";
    const baseName = file.name.replace(/\.[^.]+$/, "") || "thumb";
    const thumbFile = new File([blob], `${baseName}_thumb.${ext}`, {
      type: blob.type || "image/jpeg",
    });

    const dataUrl = canvas.toDataURL(blob.type === "image/webp" ? "image/webp" : "image/jpeg", 0.78);
    return {
      file: thumbFile,
      dataUrl,
      width: origW,
      height: origH,
      resolution: `${origW}x${origH}`,
      aspectRatio: computeAspectRatioLabel(origW, origH),
    };
  } catch {
    return null;
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

function isFrameMostlyDark(ctx: CanvasRenderingContext2D, width: number, height: number): boolean {
  try {
    const sampleW = Math.min(32, width);
    const sampleH = Math.min(32, height);
    const pixels = ctx.getImageData(0, 0, sampleW, sampleH).data;
    let total = 0;
    let count = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      total += (pixels[i] + pixels[i + 1] + pixels[i + 2]) / 3;
      count++;
    }
    return count > 0 && total / count < 10;
  } catch {
    return false;
  }
}

/**
 * Extracts real video metadata (duration, resolution, aspectRatio) and captures a
 * representative frame thumbnail as a File for persistent Firestore storage.
 * Includes a timeout guard so corrupted or unsupported codecs never stall uploads.
 */
export function extractVideoMetadataAndThumbnailFile(
  file: File,
  maxEdge = 640
): Promise<AutoThumbnailResult | null> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.crossOrigin = "anonymous";

    let settled = false;
    let fallbackTried = false;

    const cleanup = () => {
      video.pause();
      video.removeAttribute("src");
      try {
        video.load();
      } catch {
        // Ignore cleanup errors
      }
      URL.revokeObjectURL(objectUrl);
    };

    const finish = (result: AutoThumbnailResult | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      cleanup();
      resolve(result);
    };

    const timer = window.setTimeout(() => finish(null), 8000);

    const captureCurrentFrame = async () => {
      try {
        const vw = video.videoWidth || 0;
        const vh = video.videoHeight || 0;
        if (!vw || !vh) {
          finish(null);
          return;
        }
        const scale = Math.min(1, maxEdge / Math.max(vw, vh));
        const targetW = Math.max(1, Math.round(vw * scale));
        const targetH = Math.max(1, Math.round(vh * scale));

        const canvas = document.createElement("canvas");
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          finish(null);
          return;
        }
        ctx.drawImage(video, 0, 0, targetW, targetH);

        // If the first chosen frame is nearly black (fade-in intro), try a later frame once
        if (!fallbackTried && isFrameMostlyDark(ctx, targetW, targetH) && Number.isFinite(video.duration) && video.duration > 2) {
          fallbackTried = true;
          video.currentTime = Math.min(video.duration * 0.35, 4);
          return;
        }

        const blob =
          (await canvasToBlob(canvas, "image/webp", 0.78)) ||
          (await canvasToBlob(canvas, "image/jpeg", 0.78));
        if (!blob) {
          finish(null);
          return;
        }

        const ext = blob.type === "image/webp" ? "webp" : "jpg";
        const baseName = file.name.replace(/\.[^.]+$/, "") || "video";
        const thumbFile = new File([blob], `${baseName}_thumb.${ext}`, {
          type: blob.type || "image/jpeg",
        });
        const dataUrl = canvas.toDataURL(blob.type === "image/webp" ? "image/webp" : "image/jpeg", 0.78);

        finish({
          file: thumbFile,
          dataUrl,
          width: vw,
          height: vh,
          resolution: `${vw}x${vh}`,
          aspectRatio: computeAspectRatioLabel(vw, vh),
          duration: Number.isFinite(video.duration) ? video.duration : undefined,
        });
      } catch {
        finish(null);
      }
    };

    video.onloadedmetadata = () => {
      const dur = Number.isFinite(video.duration) ? video.duration : 0;
      const targetTime = dur > 1.2 ? Math.min(1, dur * 0.2) : dur > 0.2 ? 0.1 : 0;
      if (targetTime > 0) {
        try {
          video.currentTime = targetTime;
        } catch {
          void captureCurrentFrame();
        }
      } else {
        void captureCurrentFrame();
      }
    };

    video.onseeked = () => {
      void captureCurrentFrame();
    };

    video.onerror = () => {
      finish(null);
    };

    video.src = objectUrl;
  });
}
