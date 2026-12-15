export interface VideoWatchProgressEntry {
  cacheKey: string;
  materialId?: number;
  contentUrl: string;
  currentTime: number;
  duration: number;
  maxReachedSeconds: number;
  watchedPercent: number;
  updatedAt: string;
}

const VIDEO_CACHE_PREFIX = "mv_lms_video_progress_v1::";

function hashUrlKey(url: string): string {
  let hash = 0;
  for (let i = 0; i < url.length; i += 1) {
    hash = (hash * 31 + url.charCodeAt(i)) >>> 0;
  }
  return hash.toString(36);
}

export function buildVideoProgressCacheKey(params: {
  userId?: string | null;
  materialId?: number | null;
  contentUrl: string;
}): string {
  const uid = (params.userId || "guest").trim() || "guest";
  const matPart =
    params.materialId && Number.isFinite(params.materialId)
      ? `mat-${params.materialId}`
      : `url-${hashUrlKey(params.contentUrl)}`;
  return `${VIDEO_CACHE_PREFIX}${uid}::${matPart}`;
}

export function loadVideoProgressCache(params: {
  userId?: string | null;
  materialId?: number | null;
  contentUrl: string;
}): VideoWatchProgressEntry | null {
  if (typeof window === "undefined") return null;
  try {
    const key = buildVideoProgressCacheKey(params);
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<VideoWatchProgressEntry>;
    if (!parsed || typeof parsed.currentTime !== "number") return null;
    if (parsed.contentUrl && parsed.contentUrl !== params.contentUrl) return null;
    return {
      cacheKey: key,
      materialId: parsed.materialId,
      contentUrl: parsed.contentUrl || params.contentUrl,
      currentTime: Math.max(0, parsed.currentTime),
      duration: Math.max(0, Number(parsed.duration || 0)),
      maxReachedSeconds: Math.max(
        Math.max(0, parsed.currentTime),
        Number(parsed.maxReachedSeconds || 0)
      ),
      watchedPercent: Math.min(100, Math.max(0, Math.round(Number(parsed.watchedPercent || 0)))),
      updatedAt: String(parsed.updatedAt || ""),
    };
  } catch {
    return null;
  }
}

export function saveVideoProgressCache(params: {
  userId?: string | null;
  materialId?: number | null;
  contentUrl: string;
  currentTime: number;
  duration: number;
}): VideoWatchProgressEntry | null {
  if (typeof window === "undefined") return null;
  const cleanTime = Math.max(0, Number.isFinite(params.currentTime) ? params.currentTime : 0);
  const cleanDur = Math.max(0, Number.isFinite(params.duration) ? params.duration : 0);
  const existing = loadVideoProgressCache(params);
  const maxReached = Math.max(existing?.maxReachedSeconds || 0, cleanTime);
  const watchedPercent =
    cleanDur > 0
      ? Math.min(100, Math.round((Math.max(cleanTime, maxReached) / cleanDur) * 100))
      : existing?.watchedPercent || 0;

  const entry: VideoWatchProgressEntry = {
    cacheKey: buildVideoProgressCacheKey(params),
    materialId: params.materialId || undefined,
    contentUrl: params.contentUrl,
    currentTime: Number(cleanTime.toFixed(1)),
    duration: Number(cleanDur.toFixed(1)),
    maxReachedSeconds: Number(maxReached.toFixed(1)),
    watchedPercent,
    updatedAt: new Date().toISOString(),
  };

  try {
    window.localStorage.setItem(entry.cacheKey, JSON.stringify(entry));
  } catch {
    // Ignore storage quota errors
  }
  return entry;
}

export function clearVideoProgressCache(params: {
  userId?: string | null;
  materialId?: number | null;
  contentUrl: string;
}): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(buildVideoProgressCacheKey(params));
  } catch {
    // Ignore
  }
}

export function formatMediaDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (hrs > 0) return `${hrs}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
}

export type ResolvedResourceKind =
  | "video_native"
  | "video_youtube"
  | "audio_native"
  | "pdf"
  | "office_local"
  | "office_external"
  | "image"
  | "embed"
  | "anchor";

export interface ResolvedMaterialResource {
  kind: ResolvedResourceKind;
  originalUrl: string;
  embedUrl: string;
  extension: string;
  isLocalUpload: boolean;
  youtubeId?: string;
}

export function extractYouTubeVideoId(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();
    if (host === "youtu.be") {
      const id = parsed.pathname.split("/").filter(Boolean)[0];
      return id || null;
    }
    if (host === "youtube.com" || host === "m.youtube.com" || host === "youtube-nocookie.com") {
      if (parsed.pathname === "/watch") {
        return parsed.searchParams.get("v");
      }
      const embedMatch = parsed.pathname.match(/^\/(?:embed|shorts|live)\/([^/?#]+)/);
      if (embedMatch) return embedMatch[1];
    }
  } catch {
    return null;
  }
  return null;
}

function getFileExtensionFromUrl(url: string): string {
  try {
    const cleanPath = url.startsWith("/")
      ? url.split("?")[0].split("#")[0]
      : new URL(url).pathname;
    const match = cleanPath.match(/(\.[a-z0-9]+)$/i);
    return match ? match[1].toLowerCase() : "";
  } catch {
    const match = url.split("?")[0].match(/(\.[a-z0-9]+)$/i);
    return match ? match[1].toLowerCase() : "";
  }
}

export function resolveMaterialResource(
  rawUrl: string,
  hintContentType?: string,
  youtubeStartSeconds = 0
): ResolvedMaterialResource {
  const url = (rawUrl || "").trim();
  const ext = getFileExtensionFromUrl(url);
  const isLocalUpload = url.startsWith("/api/materials/file/");

  if (!url || url.startsWith("#")) {
    return { kind: "anchor", originalUrl: url, embedUrl: url, extension: ext, isLocalUpload: false };
  }

  const ytId = extractYouTubeVideoId(url);
  if (ytId) {
    const startParam = youtubeStartSeconds >= 2 ? `&start=${Math.floor(youtubeStartSeconds)}` : "";
    return {
      kind: "video_youtube",
      originalUrl: url,
      embedUrl: `https://www.youtube.com/embed/${encodeURIComponent(ytId)}?enablejsapi=1&controls=0&disablekb=1&rel=0&modestbranding=1&playsinline=1${startParam}`,
      extension: ext,
      isLocalUpload: false,
      youtubeId: ytId,
    };
  }

  if ([".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".svg"].includes(ext)) {
    return { kind: "image", originalUrl: url, embedUrl: url, extension: ext, isLocalUpload };
  }

  if (
    [".mp3", ".wav", ".m4a", ".aac", ".opus", ".weba", ".flac"].includes(ext) ||
    (hintContentType === "Audio" && ([".ogg", ".webm"].includes(ext) || isLocalUpload))
  ) {
    return { kind: "audio_native", originalUrl: url, embedUrl: url, extension: ext, isLocalUpload };
  }

  if ([".mp4", ".webm", ".ogg", ".m4v", ".mov"].includes(ext)) {
    return { kind: "video_native", originalUrl: url, embedUrl: url, extension: ext, isLocalUpload };
  }

  if (ext === ".pdf" || (hintContentType === "PDF" && isLocalUpload)) {
    return { kind: "pdf", originalUrl: url, embedUrl: url, extension: ext || ".pdf", isLocalUpload };
  }

  if ([".doc", ".docx", ".ppt", ".pptx", ".xls", ".xlsx"].includes(ext)) {
    if (isLocalUpload) {
      return { kind: "office_local", originalUrl: url, embedUrl: url, extension: ext, isLocalUpload: true };
    }
    return {
      kind: "office_external",
      originalUrl: url,
      embedUrl: `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(url)}`,
      extension: ext,
      isLocalUpload: false,
    };
  }

  // Google Drive / Google Docs smart embed normalization
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if (host.includes("drive.google.com")) {
      const driveMatch = parsed.pathname.match(/\/file\/d\/([^/]+)/);
      if (driveMatch) {
        return {
          kind: "embed",
          originalUrl: url,
          embedUrl: `https://drive.google.com/file/d/${driveMatch[1]}/preview`,
          extension: ext,
          isLocalUpload: false,
        };
      }
    }
    if (host.includes("docs.google.com")) {
      const normalized = url.replace(/\/(edit|view)(\?.*)?$/i, "/preview");
      return {
        kind: "embed",
        originalUrl: url,
        embedUrl: normalized,
        extension: ext,
        isLocalUpload: false,
      };
    }
    if (host.includes("vimeo.com")) {
      const vimMatch = parsed.pathname.match(/\/(\d+)/);
      if (vimMatch) {
        return {
          kind: "embed",
          originalUrl: url,
          embedUrl: `https://player.vimeo.com/video/${vimMatch[1]}`,
          extension: ext,
          isLocalUpload: false,
        };
      }
    }
  } catch {
    // Fall through cleanly
  }

  if (hintContentType === "PDF") {
    return { kind: "pdf", originalUrl: url, embedUrl: url, extension: ext || ".pdf", isLocalUpload };
  }
  if (hintContentType === "Video") {
    return { kind: "embed", originalUrl: url, embedUrl: url, extension: ext, isLocalUpload };
  }

  return { kind: "embed", originalUrl: url, embedUrl: url, extension: ext, isLocalUpload };
}

export interface VideoSeekGuardResult {
  allowed: boolean;
  clampedTime: number;
  reason?: string;
}

/**
 * Prevents trainees from skipping forward beyond their verified watched boundary (`maxReachedSeconds`)
 * while allowing backward seek / rewatching previously viewed segments.
 */
export function evaluateVideoSeekGuard(params: {
  targetTime: number;
  maxReachedSeconds: number;
  toleranceSeconds?: number;
}): VideoSeekGuardResult {
  const tolerance = params.toleranceSeconds ?? 1.5;
  const target = Math.max(0, Number.isFinite(params.targetTime) ? params.targetTime : 0);
  const maxReached = Math.max(
    0,
    Number.isFinite(params.maxReachedSeconds) ? params.maxReachedSeconds : 0
  );

  if (target > maxReached + tolerance) {
    return {
      allowed: false,
      clampedTime: maxReached,
      reason: `Tidak dapat skip maju melewati ${formatMediaDuration(maxReached)}. Tonton video secara berurutan.`,
    };
  }

  return { allowed: true, clampedTime: target };
}

export function normalizeLockedPlaybackRate(rate: number): {
  allowed: boolean;
  enforcedRate: 1;
} {
  const numericRate = Number(rate);
  return {
    allowed: Number.isFinite(numericRate) && Math.abs(numericRate - 1) <= 0.01,
    enforcedRate: 1,
  };
}
