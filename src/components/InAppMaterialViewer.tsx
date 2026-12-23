"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Eye,
  FileImage,
  FileText,
  Lock,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Presentation,
  RotateCcw,
  RotateCw,
  ShieldAlert,
  Video,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import {
  clearVideoProgressCache,
  evaluateVideoSeekGuard,
  formatMediaDuration,
  loadVideoProgressCache,
  normalizeLockedPlaybackRate,
  resolveMaterialResource,
  saveVideoProgressCache,
  VideoWatchProgressEntry,
} from "@/lib/video-progress-cache";
import type { ExtractedSlide } from "@/lib/office-preview";
import {
  detectInternalMeetingCode,
  EmbeddedMeetingCard,
} from "@/components/meetings/EmbeddedMeetingCard";
import { ModalPortal } from "@/components/ui/ModalPortal";

interface OfficePreviewApiResponse {
  ok: boolean;
  kind?: "docx" | "doc" | "pptx";
  fileName?: string;
  fileUrl?: string;
  paragraphs?: string[];
  slides?: ExtractedSlide[];
  error?: string;
}

export interface InAppMaterialViewerProps {
  url: string;
  title?: string;
  contentType?: string;
  materialId?: number | null;
  userId?: string | null;
  compact?: boolean;
  hideSource?: boolean;
  onVideoCompleted?: () => void;
  onMediaHeartbeat?: (watchedSeconds: number, durationSeconds: number, progressPercent: number) => void;
}

export const InAppMaterialViewer: React.FC<InAppMaterialViewerProps> = ({
  url,
  title = "Sumber Materi",
  contentType,
  materialId,
  userId,
  compact = false,
  hideSource = false,
  onVideoCompleted,
  onMediaHeartbeat,
}) => {
  const [viewerVisible, setViewerVisible] = useState(true);
  const [expandedModal, setExpandedModal] = useState(false);
  const [isLandscapeModal, setIsLandscapeModal] = useState(false);

  // Cached video watch position (loaded post-mount to prevent SSR hydration mismatch)
  const [videoProgress, setVideoProgress] = useState<VideoWatchProgressEntry | null>(null);
  const [resumeBanner, setResumeBanner] = useState<string | null>(null);
  const [lockNotice, setLockNotice] = useState<string | null>(null);
  const [isVideoPlaying, setIsVideoPlaying] = useState(false);
  const [isVideoMuted, setIsVideoMuted] = useState(false);
  const [isVideoFullscreen, setIsVideoFullscreen] = useState(false);
  const [videoCurrentTime, setVideoCurrentTime] = useState(0);
  const [videoDuration, setVideoDuration] = useState(0);
  const [maxReachedDisplay, setMaxReachedDisplay] = useState(0);

  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const youtubeIframeRef = useRef<HTMLIFrameElement | null>(null);
  const lastSaveEpochRef = useRef<number>(0);
  const lastHeartbeatEpochRef = useRef<number>(0);
  const appliedResumeForUrlRef = useRef<string | null>(null);
  const maxReachedRef = useRef<number>(0);
  const lastWallMsRef = useRef<number>(0);
  const lastTickTimeRef = useRef<number>(0);
  const isRevertingSeekRef = useRef<boolean>(false);
  const lockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [youtubeStartSec, setYoutubeStartSec] = useState<number>(0);

  // Local office preview state
  const [officeData, setOfficeData] = useState<OfficePreviewApiResponse | null>(null);
  const [officeLoading, setOfficeLoading] = useState(false);
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);

  const showLockNotice = (msg: string) => {
    setLockNotice(msg);
    if (lockTimerRef.current) clearTimeout(lockTimerRef.current);
    lockTimerRef.current = setTimeout(() => setLockNotice(null), 3500);
  };

  useEffect(() => {
    const fresh = url
      ? loadVideoProgressCache({ userId, materialId, contentUrl: url })
      : null;
    setVideoProgress(fresh);
    const savedMax = fresh?.maxReachedSeconds || fresh?.currentTime || 0;
    const savedCur = fresh?.currentTime || 0;
    maxReachedRef.current = savedMax;
    lastTickTimeRef.current = savedCur;
    lastWallMsRef.current = Date.now();
    setMaxReachedDisplay(savedMax);
    setVideoCurrentTime(savedCur);
    setVideoDuration(fresh?.duration || 0);
    setIsVideoPlaying(false);
    setYoutubeStartSec(Math.floor(savedCur));
    appliedResumeForUrlRef.current = null;
    setLockNotice(null);
    setResumeBanner(
      fresh && fresh.currentTime >= 2
        ? `Progres tontonan tersimpan di cache: ${formatMediaDuration(fresh.currentTime)}${
            fresh.duration > 0 ? ` / ${formatMediaDuration(fresh.duration)} (${fresh.watchedPercent}%)` : ""
          }`
        : null
    );
    setActiveSlideIdx(0);
    return () => {
      if (lockTimerRef.current) clearTimeout(lockTimerRef.current);
    };
  }, [url, userId, materialId]);

  const lockLandscapeOrientation = async () => {
    if (typeof window === "undefined") return;
    try {
      const ori = (
        window.screen as Screen & {
          orientation?: { lock?: (mode: string) => Promise<void> };
        }
      )?.orientation;
      if (ori && typeof ori.lock === "function") {
        await ori.lock("landscape");
      }
    } catch {
      // Ignore when browser or OS restricts programmatic screen orientation locking
    }
  };

  const unlockScreenOrientation = () => {
    if (typeof window === "undefined") return;
    try {
      const ori = (
        window.screen as Screen & {
          orientation?: { unlock?: () => void };
        }
      )?.orientation;
      if (ori && typeof ori.unlock === "function") {
        ori.unlock();
      }
    } catch {
      // Ignore
    }
  };

  useEffect(() => {
    if (typeof document === "undefined") return;
    const handleFsChange = () => {
      const fsEl =
        document.fullscreenElement ||
        (document as Document & { webkitFullscreenElement?: Element | null })
          .webkitFullscreenElement ||
        null;
      const inFs = Boolean(fsEl && fsEl === playerContainerRef.current);
      setIsVideoFullscreen(inFs);
      if (!fsEl) {
        unlockScreenOrientation();
      }
    };
    document.addEventListener("fullscreenchange", handleFsChange);
    document.addEventListener("webkitfullscreenchange", handleFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", handleFsChange);
      document.removeEventListener("webkitfullscreenchange", handleFsChange);
      unlockScreenOrientation();
    };
  }, []);

  const resolved = useMemo(
    () => resolveMaterialResource(url, contentType, youtubeStartSec),
    [url, contentType, youtubeStartSec]
  );

  // Load inline DOCX / DOC / PPTX preview from server API when local uploaded office document
  useEffect(() => {
    if (resolved.kind !== "office_local" || !resolved.originalUrl) {
      setOfficeData(null);
      return;
    }
    let cancelled = false;
    setOfficeLoading(true);
    fetch(`/api/materials/preview?file=${encodeURIComponent(resolved.originalUrl)}`, {
      credentials: "include",
    })
      .then((res) => res.json())
      .then((data: OfficePreviewApiResponse) => {
        if (!cancelled) {
          setOfficeData(data);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setOfficeData({
            ok: false,
            error: "Tidak dapat memuat pratinjau dokumen.",
          });
        }
      })
      .finally(() => {
        if (!cancelled) setOfficeLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [resolved.kind, resolved.originalUrl]);

  const sendYouTubeCommand = (func: string, args: unknown[] = []) => {
    youtubeIframeRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: "command", func, args }),
      "*"
    );
  };

  // Listen for YouTube embed postMessage time/duration/rate events & enforce anti-skip + 1.0x speed
  useEffect(() => {
    if (resolved.kind !== "video_youtube" || typeof window === "undefined") return;

    const handleYtMessage = (event: MessageEvent) => {
      if (
        typeof event.origin !== "string" ||
        (!event.origin.includes("youtube.com") && !event.origin.includes("youtube-nocookie.com"))
      ) {
        return;
      }
      try {
        const msg =
          typeof event.data === "string"
            ? (JSON.parse(event.data) as {
                event?: string;
                info?: {
                  currentTime?: number;
                  duration?: number;
                  playerState?: number;
                  playbackRate?: number;
                };
              })
            : (event.data as {
                event?: string;
                info?: {
                  currentTime?: number;
                  duration?: number;
                  playerState?: number;
                  playbackRate?: number;
                };
              });
        if (!msg || !msg.info) return;

        if (typeof msg.info.playerState === "number") {
          setIsVideoPlaying(msg.info.playerState === 1);
          if (msg.info.playerState === 1) {
            lastWallMsRef.current = Date.now();
          }
          if (msg.info.playerState === 0 && onVideoCompleted) {
            onVideoCompleted();
          }
        }

        if (typeof msg.info.playbackRate === "number") {
          const rateCheck = normalizeLockedPlaybackRate(msg.info.playbackRate);
          if (!rateCheck.allowed) {
            sendYouTubeCommand("setPlaybackRate", [1]);
            showLockNotice("Kecepatan putar video dikunci pada 1.0x normal (tidak dapat dipercepat).");
          }
        }

        const cTime = msg.info.currentTime;
        const dur = msg.info.duration;
        if (typeof dur === "number" && dur > 0) {
          setVideoDuration(dur);
        }

        if (typeof cTime === "number" && cTime >= 0) {
          const guard = evaluateVideoSeekGuard({
            targetTime: cTime,
            maxReachedSeconds: maxReachedRef.current,
            toleranceSeconds: 2.5,
          });
          if (!guard.allowed) {
            sendYouTubeCommand("seekTo", [Math.floor(guard.clampedTime), true]);
            showLockNotice(guard.reason || "Skip maju tidak diizinkan.");
            return;
          }

          const now = Date.now();
          const wallDelta = Math.max(0.05, (now - lastWallMsRef.current) / 1000);
          if (cTime > maxReachedRef.current && cTime - lastTickTimeRef.current <= wallDelta * 1.5 + 2.5) {
            maxReachedRef.current = cTime;
            setMaxReachedDisplay(cTime);
          }
          lastWallMsRef.current = now;
          lastTickTimeRef.current = cTime;
          setVideoCurrentTime(cTime);

          if (cTime > 0 && now - lastSaveEpochRef.current >= 1500) {
            lastSaveEpochRef.current = now;
            const saved = saveVideoProgressCache({
              userId,
              materialId,
              contentUrl: url,
              currentTime: cTime,
              duration: typeof dur === "number" && dur > 0 ? dur : videoProgress?.duration || 0,
            });
            if (saved) setVideoProgress(saved);
          }
        }
      } catch {
        // Ignore unrelated cross-frame postMessages
      }
    };

    window.addEventListener("message", handleYtMessage);
    return () => window.removeEventListener("message", handleYtMessage);
  }, [resolved.kind, url, userId, materialId, videoProgress?.duration, onVideoCompleted]);

  const handleNativeVideoLoaded = () => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.playbackRate = 1;
    vid.defaultPlaybackRate = 1;
    if (Number.isFinite(vid.duration) && vid.duration > 0) {
      setVideoDuration(vid.duration);
    }
    const cached = loadVideoProgressCache({ userId, materialId, contentUrl: url });
    if (cached) {
      const savedMax = Math.max(maxReachedRef.current, cached.maxReachedSeconds || cached.currentTime || 0);
      maxReachedRef.current = savedMax;
      setMaxReachedDisplay(savedMax);
    }
    if (
      cached &&
      cached.currentTime >= 2 &&
      appliedResumeForUrlRef.current !== url &&
      (!vid.duration || cached.currentTime < vid.duration - 2)
    ) {
      appliedResumeForUrlRef.current = url;
      try {
        isRevertingSeekRef.current = true;
        vid.currentTime = cached.currentTime;
        lastTickTimeRef.current = cached.currentTime;
        lastWallMsRef.current = Date.now();
        setVideoCurrentTime(cached.currentTime);
        setResumeBanner(
          `Melanjutkan video otomatis dari ${formatMediaDuration(cached.currentTime)} (${cached.watchedPercent}%)`
        );
        setTimeout(() => {
          isRevertingSeekRef.current = false;
        }, 120);
      } catch {
        isRevertingSeekRef.current = false;
      }
    }
  };

  const enforceNativePlaybackRate = () => {
    const vid = videoRef.current;
    if (!vid) return;
    const rateCheck = normalizeLockedPlaybackRate(vid.playbackRate);
    if (!rateCheck.allowed || vid.defaultPlaybackRate !== 1) {
      vid.playbackRate = 1;
      vid.defaultPlaybackRate = 1;
      showLockNotice("Kecepatan putar video dikunci pada 1.0x normal (tidak dapat dipercepat).");
    }
  };

  const handleNativeSeeking = () => {
    const vid = videoRef.current;
    if (!vid || isRevertingSeekRef.current) return;
    const guard = evaluateVideoSeekGuard({
      targetTime: vid.currentTime,
      maxReachedSeconds: maxReachedRef.current,
      toleranceSeconds: 1.5,
    });
    if (!guard.allowed) {
      isRevertingSeekRef.current = true;
      vid.currentTime = guard.clampedTime;
      lastTickTimeRef.current = guard.clampedTime;
      setVideoCurrentTime(guard.clampedTime);
      showLockNotice(guard.reason || "Skip maju tidak diizinkan.");
      setTimeout(() => {
        isRevertingSeekRef.current = false;
      }, 120);
    }
  };

  const persistNativeVideoState = (force = false) => {
    const vid = videoRef.current;
    if (!vid) return;

    enforceNativePlaybackRate();

    const cur = vid.currentTime || 0;
    const dur = Number.isFinite(vid.duration) ? vid.duration : 0;
    if (dur > 0) setVideoDuration(dur);

    const guard = evaluateVideoSeekGuard({
      targetTime: cur,
      maxReachedSeconds: maxReachedRef.current,
      toleranceSeconds: 1.5,
    });
    if (!guard.allowed) {
      isRevertingSeekRef.current = true;
      vid.currentTime = guard.clampedTime;
      lastTickTimeRef.current = guard.clampedTime;
      setVideoCurrentTime(guard.clampedTime);
      showLockNotice(guard.reason || "Skip maju tidak diizinkan.");
      setTimeout(() => {
        isRevertingSeekRef.current = false;
      }, 120);
      return;
    }

    const now = Date.now();
    const wallDelta = Math.max(0.05, (now - lastWallMsRef.current) / 1000);
    if (cur > maxReachedRef.current && cur - lastTickTimeRef.current <= wallDelta * 1.4 + 1.5) {
      maxReachedRef.current = cur;
      setMaxReachedDisplay(cur);
    }
    lastWallMsRef.current = now;
    lastTickTimeRef.current = cur;
    setVideoCurrentTime(cur);

    if (!force && now - lastSaveEpochRef.current < 1500) return;
    lastSaveEpochRef.current = now;
    const saved = saveVideoProgressCache({
      userId,
      materialId,
      contentUrl: url,
      currentTime: cur,
      duration: dur,
    });
    if (saved) setVideoProgress(saved);
    if (onMediaHeartbeat && (force || now - lastHeartbeatEpochRef.current >= 10000)) {
      lastHeartbeatEpochRef.current = now;
      const pct = dur > 0 ? Math.min(100, Math.round((Math.max(maxReachedRef.current, cur) / dur) * 100)) : 25;
      onMediaHeartbeat(Math.round(Math.max(maxReachedRef.current, cur)), Math.round(dur), pct);
    }
  };

  const togglePlayPause = () => {
    if (resolved.kind === "video_native" && videoRef.current) {
      enforceNativePlaybackRate();
      if (videoRef.current.paused) {
        lastWallMsRef.current = Date.now();
        void videoRef.current.play();
      } else {
        videoRef.current.pause();
      }
      return;
    }
    if (resolved.kind === "video_youtube") {
      if (isVideoPlaying) {
        sendYouTubeCommand("pauseVideo");
        setIsVideoPlaying(false);
      } else {
        lastWallMsRef.current = Date.now();
        sendYouTubeCommand("setPlaybackRate", [1]);
        sendYouTubeCommand("playVideo");
        setIsVideoPlaying(true);
      }
    }
  };

  const toggleMute = () => {
    if (resolved.kind === "video_native" && videoRef.current) {
      const next = !videoRef.current.muted;
      videoRef.current.muted = next;
      setIsVideoMuted(next);
      return;
    }
    if (resolved.kind === "video_youtube") {
      const next = !isVideoMuted;
      sendYouTubeCommand(next ? "mute" : "unMute");
      setIsVideoMuted(next);
    }
  };

  const handleSeekBackward = (deltaSec = 10) => {
    const target = Math.max(0, videoCurrentTime - deltaSec);
    if (resolved.kind === "video_native" && videoRef.current) {
      videoRef.current.currentTime = target;
      lastTickTimeRef.current = target;
      setVideoCurrentTime(target);
      persistNativeVideoState(true);
      return;
    }
    if (resolved.kind === "video_youtube") {
      sendYouTubeCommand("seekTo", [Math.floor(target), true]);
      lastTickTimeRef.current = target;
      setVideoCurrentTime(target);
    }
  };

  const handleTimelineClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (videoDuration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const targetTime = ratio * videoDuration;
    const guard = evaluateVideoSeekGuard({
      targetTime,
      maxReachedSeconds: maxReachedRef.current,
      toleranceSeconds: 0.5,
    });
    if (!guard.allowed) {
      showLockNotice(guard.reason || "Tidak dapat skip maju melewati bagian yang belum ditonton.");
      return;
    }
    if (resolved.kind === "video_native" && videoRef.current) {
      videoRef.current.currentTime = targetTime;
      lastTickTimeRef.current = targetTime;
      setVideoCurrentTime(targetTime);
      persistNativeVideoState(true);
    } else if (resolved.kind === "video_youtube") {
      sendYouTubeCommand("seekTo", [Math.floor(targetTime), true]);
      lastTickTimeRef.current = targetTime;
      setVideoCurrentTime(targetTime);
    }
  };

  const toggleVideoFullscreen = async () => {
    if (typeof document === "undefined") return;
    const container = playerContainerRef.current as
      | (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> | void })
      | null;
    const docAny = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };

    try {
      const currentFs = document.fullscreenElement || docAny.webkitFullscreenElement;
      if (currentFs) {
        unlockScreenOrientation();
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (docAny.webkitExitFullscreen) {
          await docAny.webkitExitFullscreen();
        }
        return;
      }

      if (container) {
        if (container.requestFullscreen) {
          await container.requestFullscreen();
          await lockLandscapeOrientation();
          return;
        }
        if (container.webkitRequestFullscreen) {
          await container.webkitRequestFullscreen();
          await lockLandscapeOrientation();
          return;
        }
      }
      setExpandedModal(true);
      await lockLandscapeOrientation();
    } catch {
      setExpandedModal(true);
      await lockLandscapeOrientation();
    }
  };

  const handleResetVideoProgress = () => {
    clearVideoProgressCache({ userId, materialId, contentUrl: url });
    setVideoProgress(null);
    maxReachedRef.current = 0;
    lastTickTimeRef.current = 0;
    lastWallMsRef.current = Date.now();
    setMaxReachedDisplay(0);
    setVideoCurrentTime(0);
    setResumeBanner("Progres cache video direset ke 00:00.");
    setLockNotice(null);
    setYoutubeStartSec(0);
    if (videoRef.current) {
      videoRef.current.currentTime = 0;
    }
    if (youtubeIframeRef.current && resolved.kind === "video_youtube") {
      sendYouTubeCommand("seekTo", [0, true]);
    }
  };

  const frameHeightClass = expandedModal
    ? "h-[74vh]"
    : compact
      ? "h-[360px]"
      : "h-[460px] sm:h-[520px]";

  const downloadHref = resolved.isLocalUpload
    ? `${resolved.originalUrl}${resolved.originalUrl.includes("?") ? "&" : "?"}download=1`
    : resolved.originalUrl;

  const renderContentBody = () => {
    if (!url || resolved.kind === "anchor") {
      return (
        <div className="p-5 rounded-xl bg-white border border-slate-200 text-xs text-slate-600 flex items-start gap-3">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold text-slate-800">Tautan Sumber Materi Belum Diisi</div>
            <p className="mt-1 text-slate-500">
              Materi ini mengandalkan teks/ringkasan belajar atau belum dilampiri berkas/URL eksternal oleh Trainer.
            </p>
          </div>
        </div>
      );
    }

    const renderLockedPlayerControls = () => {
      const currentPct =
        videoDuration > 0 ? Math.min(100, (videoCurrentTime / videoDuration) * 100) : 0;
      const reachedPct =
        videoDuration > 0 ? Math.min(100, (maxReachedDisplay / videoDuration) * 100) : 0;

      return (
        <div className="bg-slate-900 text-white px-2.5 sm:px-3.5 py-2 space-y-2 border-t border-slate-800">
          {/* Interactive Timeline: clickable backward up to maxReached, blocks forward skip */}
          <div
            role="slider"
            tabIndex={0}
            aria-label="Timeline video (hanya dapat mundur ke bagian yang sudah ditonton)"
            aria-valuemin={0}
            aria-valuemax={Math.round(videoDuration)}
            aria-valuenow={Math.round(videoCurrentTime)}
            onClick={handleTimelineClick}
            className="relative h-2.5 rounded-full bg-slate-700 cursor-pointer overflow-hidden group"
            title="Klik area yang sudah ditonton untuk memutar ulang; skip maju dinonaktifkan"
          >
            <div
              className="absolute inset-y-0 left-0 bg-blue-400/35"
              style={{ width: `${reachedPct}%` }}
            />
            <div
              className="absolute inset-y-0 left-0 bg-blue-500 transition-all duration-150"
              style={{ width: `${currentPct}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={togglePlayPause}
                className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold inline-flex items-center gap-1 transition"
              >
                {isVideoPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                <span>{isVideoPlaying ? "Jeda" : "Putar"}</span>
              </button>
              <button
                type="button"
                onClick={() => handleSeekBackward(10)}
                className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium inline-flex items-center gap-1 transition"
                title="Mundur 10 detik untuk mengulang penjelasan"
              >
                <RotateCcw className="w-3 h-3" />
                <span>-10d</span>
              </button>
              <button
                type="button"
                onClick={toggleMute}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition"
                title={isVideoMuted ? "Nyalakan suara" : "Bisukan suara"}
              >
                {isVideoMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              </button>
              <span className="font-mono text-slate-300 tabular-nums pl-1">
                {formatMediaDuration(videoCurrentTime)}
                {videoDuration > 0 ? ` / ${formatMediaDuration(videoDuration)}` : ""}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <span
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/30 text-amber-200 text-[10px] font-semibold"
                title="Kecepatan putar & skip maju dikunci agar materi ditonton utuh"
              >
                <Lock className="w-2.5 h-2.5 shrink-0" />
                <span className="hidden sm:inline">1.0x Normal • Anti-Skip</span>
                <span className="sm:hidden">1.0x</span>
              </span>
              <button
                type="button"
                onClick={() => void toggleVideoFullscreen()}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-semibold inline-flex items-center gap-1 transition"
                title={isVideoFullscreen ? "Keluar dari layar penuh (Esc)" : "Perbesar video ke layar penuh (Fullscreen)"}
              >
                {isVideoFullscreen ? (
                  <Minimize2 className="w-3.5 h-3.5" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
                <span>{isVideoFullscreen ? "Keluar" : "Fullscreen"}</span>
              </button>
            </div>
          </div>
        </div>
      );
    };

    if (resolved.kind === "video_native") {
      return (
        <div
          className={isLandscapeModal ? "h-full w-full flex flex-col min-h-0" : "space-y-2.5"}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight" || e.key === "l" || e.key === "L" || e.key === ">") {
              e.preventDefault();
              showLockNotice("Pintasan percepat & skip maju dinonaktifkan.");
            }
          }}
        >
          <div
            ref={playerContainerRef}
            className={`bg-slate-950 overflow-hidden flex flex-col justify-between ${
              isVideoFullscreen
                ? "w-screen h-screen rounded-none border-0"
                : isLandscapeModal
                  ? "w-full h-full flex-1 min-h-0 rounded-none border-0"
                  : "rounded-xl border border-slate-800 shadow-inner"
            }`}
            onContextMenu={(e) => e.preventDefault()}
          >
            <div
              className={
                isVideoFullscreen || isLandscapeModal
                  ? "relative flex-1 min-h-0 flex items-center justify-center bg-black"
                  : "relative w-full aspect-video bg-black"
              }
            >
              <video
                ref={videoRef}
                key={resolved.embedUrl}
                src={resolved.embedUrl}
                playsInline
                preload="metadata"
                disablePictureInPicture
                controlsList="nodownload noplaybackrate"
                onClick={togglePlayPause}
                onDoubleClick={() => void toggleVideoFullscreen()}
                onLoadedMetadata={handleNativeVideoLoaded}
                onPlay={() => {
                  enforceNativePlaybackRate();
                  lastWallMsRef.current = Date.now();
                  setIsVideoPlaying(true);
                }}
                onPause={() => {
                  setIsVideoPlaying(false);
                  persistNativeVideoState(true);
                }}
                onRateChange={enforceNativePlaybackRate}
                onSeeking={handleNativeSeeking}
                onTimeUpdate={() => persistNativeVideoState(false)}
                onSeeked={() => persistNativeVideoState(true)}
                onEnded={() => {
                  setIsVideoPlaying(false);
                  persistNativeVideoState(true);
                  onVideoCompleted?.();
                }}
                className="w-full h-full cursor-pointer mx-auto bg-black object-contain"
              >
                Browser Anda tidak mendukung pemutar video HTML5.
              </video>
            </div>
            {renderLockedPlayerControls()}
          </div>
          {lockNotice && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-800 flex items-center gap-2">
              <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span>{lockNotice}</span>
            </div>
          )}
          {!isLandscapeModal && renderVideoCacheBar()}
        </div>
      );
    }

    if (resolved.kind === "video_youtube") {
      return (
        <div
          className={isLandscapeModal ? "h-full w-full flex flex-col min-h-0" : "space-y-2.5"}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight" || e.key === "l" || e.key === "L" || e.key === ">") {
              e.preventDefault();
              showLockNotice("Pintasan percepat & skip maju dinonaktifkan.");
            }
          }}
        >
          <div
            ref={playerContainerRef}
            className={`bg-black overflow-hidden flex flex-col justify-between ${
              isVideoFullscreen
                ? "w-screen h-screen rounded-none border-0"
                : isLandscapeModal
                  ? "w-full h-full flex-1 min-h-0 rounded-none border-0"
                  : "rounded-xl border border-slate-800"
            }`}
            onContextMenu={(e) => e.preventDefault()}
          >
            <div
              className={`relative w-full ${
                isVideoFullscreen || isLandscapeModal ? "flex-1 min-h-0" : "aspect-video"
              }`}
            >
              <iframe
                ref={youtubeIframeRef}
                key={`${resolved.embedUrl}-${videoProgress === null ? "reset" : "active"}`}
                src={resolved.embedUrl}
                title={title}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen; web-share"
                allowFullScreen
                onLoad={() => {
                  youtubeIframeRef.current?.contentWindow?.postMessage(
                    JSON.stringify({ event: "listening", id: materialId || 1 }),
                    "*"
                  );
                  sendYouTubeCommand("setPlaybackRate", [1]);
                }}
                className="w-full h-full border-0"
              />
              {/* Guard overlay strips blocking external YouTube top banner/logo links */}
              <div
                aria-hidden="true"
                onClick={togglePlayPause}
                onDoubleClick={() => void toggleVideoFullscreen()}
                className="absolute inset-x-0 top-0 h-14 bg-transparent cursor-pointer"
              />
              <div
                aria-hidden="true"
                onClick={togglePlayPause}
                onDoubleClick={() => void toggleVideoFullscreen()}
                className="absolute inset-x-0 bottom-0 h-12 bg-transparent cursor-pointer"
              />
            </div>
            {renderLockedPlayerControls()}
          </div>
          {lockNotice && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-800 flex items-center gap-2">
              <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span>{lockNotice}</span>
            </div>
          )}
          {!isLandscapeModal && renderVideoCacheBar()}
        </div>
      );
    }

        if (resolved.kind === "audio_native") {
      return (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-bold text-slate-900 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
                <Volume2 className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <div className="truncate">{title}</div>
                <div className="text-[11px] font-medium text-blue-600">
                  Audio / Voice Note (VN)
                </div>
              </div>
            </div>
          </div>
          <audio
            controls
            preload="metadata"
            controlsList="nodownload"
            src={resolved.embedUrl}
            onEnded={() => {
              onMediaHeartbeat?.(0, 0, 100);
              onVideoCompleted?.();
            }}
            className="w-full"
          >
            Browser Anda tidak mendukung pemutar audio HTML5.
          </audio>
        </div>
      );
    }

    if (resolved.kind === "image") {
      return (
        <div className="rounded-xl bg-slate-900/5 border border-slate-200 p-3 flex flex-col items-center justify-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={resolved.embedUrl}
            alt={title}
            loading="lazy"
            onError={(e) => {
              const el = e.currentTarget as HTMLImageElement;
              if (el.dataset.fallbackTried === "1") {
                el.style.display = "none";
                const parent = el.parentElement;
                if (parent && !parent.querySelector('[data-img-fallback="1"]')) {
                  const msg = document.createElement("div");
                  msg.setAttribute("data-img-fallback", "1");
                  msg.className = "w-full rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 text-xs text-amber-800 text-center";
                  msg.textContent = "Foto/gambar tidak dapat dimuat (file tidak tersedia atau tautan kedaluwarsa). Gunakan tautan di bawah untuk membuka sumber.";
                  parent.appendChild(msg);
                }
                return;
              }
              el.dataset.fallbackTried = "1";
              if (resolved.embedUrl.startsWith("/api/materials/file/")) {
                const sep = resolved.embedUrl.includes("?") ? "&" : "?";
                el.src = resolved.embedUrl + sep + "retry=" + Date.now();
              } else {
                el.style.display = "none";
                const parent = el.parentElement;
                if (parent && !parent.querySelector('[data-img-fallback="1"]')) {
                  const msg = document.createElement("div");
                  msg.setAttribute("data-img-fallback", "1");
                  msg.className = "w-full rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 text-xs text-amber-800 text-center";
                  msg.textContent = "Foto/gambar tidak dapat dimuat (tautan mungkin kedaluwarsa). Minta pengunggah memperbarui tautan gambar.";
                  parent.appendChild(msg);
                }
              }
            }}
            className={`max-w-full ${expandedModal ? "max-h-[74vh]" : compact ? "max-h-[320px]" : "max-h-[480px]"} rounded-lg object-contain shadow-sm bg-white`}
          />
          {!hideSource && (
            <a href={resolved.embedUrl} target="_blank" rel="noreferrer noopener" className="text-[11px] font-semibold text-blue-600 hover:text-blue-700 underline underline-offset-2">
              Buka gambar di tab baru
            </a>
          )}
        </div>
      );
    }

    if (resolved.kind === "pdf") {
      const pdfSrc = resolved.embedUrl.includes("#")
        ? resolved.embedUrl
        : `${resolved.embedUrl}#toolbar=1&navpanes=1`;
      return (
        <div className="rounded-xl overflow-hidden border border-slate-200 bg-white">
          <iframe
            src={pdfSrc}
            title={title}
            className={`w-full ${frameHeightClass} border-0 bg-slate-100`}
          />
        </div>
      );
    }

    if (resolved.kind === "office_local") {
      if (officeLoading) {
        return (
          <div className="p-8 rounded-xl bg-white border border-slate-200 text-center text-xs text-slate-500">
            Memuat pratinjau dokumen {resolved.extension.toUpperCase()} di dalam halaman...
          </div>
        );
      }

      if (officeData?.ok && officeData.kind === "pptx" && officeData.slides && officeData.slides.length > 0) {
        const slides = officeData.slides;
        const currentSlide = slides[Math.min(activeSlideIdx, slides.length - 1)];
        return (
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Presentation className="w-4 h-4 text-amber-400 shrink-0" />
                <span className="font-semibold truncate">{hideSource ? title : (officeData.fileName || title)}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={activeSlideIdx <= 0}
                  onClick={() => setActiveSlideIdx((i) => Math.max(0, i - 1))}
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-35"
                  title="Slide Sebelumnya"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="font-mono font-bold tabular-nums px-2">
                  Slide {activeSlideIdx + 1} / {slides.length}
                </span>
                <button
                  type="button"
                  disabled={activeSlideIdx >= slides.length - 1}
                  onClick={() => setActiveSlideIdx((i) => Math.min(slides.length - 1, i + 1))}
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-35"
                  title="Slide Berikutnya"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div className="p-5 sm:p-7 min-h-[260px] max-h-[440px] overflow-y-auto bg-slate-50 space-y-4">
              <div className="inline-block px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                Slide #{currentSlide.slideNumber}
              </div>
              <h4 className="text-base sm:text-lg font-bold text-slate-900 leading-snug">
                {currentSlide.title}
              </h4>
              {currentSlide.lines.length > 0 ? (
                <ul className="space-y-2 text-xs sm:text-sm text-slate-700 list-disc pl-5 leading-relaxed">
                  {currentSlide.lines.map((line, idx) => (
                    <li key={idx}>{line}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-500 italic">
                  Slide ini tidak berisi teks tambahan (hanya judul/grafis).
                </p>
              )}
            </div>
          </div>
        );
      }

      if (officeData?.ok && officeData.paragraphs && officeData.paragraphs.length > 0) {
        return (
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-4 py-2.5 bg-blue-50 border-b border-blue-200 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 font-bold text-blue-900 min-w-0">
                <FileText className="w-4 h-4 text-blue-600 shrink-0" />
                <span className="truncate">{hideSource ? title : (officeData.fileName || title)}</span>
              </div>
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white border border-blue-200 text-blue-700 shrink-0">
                Pembaca Dokumen In-App ({officeData.kind?.toUpperCase()})
              </span>
            </div>
            <div className="p-5 sm:p-6 max-h-[440px] overflow-y-auto space-y-2.5 text-xs sm:text-sm text-slate-800 leading-relaxed">
              {officeData.paragraphs.map((p, idx) => (
                <p key={idx} className={idx === 0 ? "font-bold text-slate-900 text-sm sm:text-base" : ""}>
                  {p}
                </p>
              ))}
            </div>
          </div>
        );
      }

      return (
        <div className="p-5 rounded-xl bg-white border border-slate-200 space-y-3 text-xs">
          <div className="flex items-center gap-2.5 font-bold text-slate-900">
            <FileText className="w-4 h-4 text-blue-600 shrink-0" />
            <span>Dokumen {resolved.extension.toUpperCase()} Tersimpan di Server</span>
          </div>
          <p className="text-slate-600 leading-relaxed">
            {hideSource
              ? "Dokumen ini berformat biner terkompresi tanpa teks terekstrak untuk pratinjau langsung."
              : "Berkas Word/PowerPoint lokal tidak memiliki konten teks terekstrak atau berformat biner terkompresi. Gunakan tombol unduh di bawah untuk membaca file aslinya."}
          </p>
          {!hideSource && (
            <a
              href={downloadHref}
              download
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Unduh Dokumen ({resolved.extension.toUpperCase()})</span>
            </a>
          )}
        </div>
      );
    }

    if (isExternalVideoEmbed) {
      return (
        <div
          ref={playerContainerRef}
          className={`bg-black overflow-hidden flex flex-col justify-between ${
            isVideoFullscreen
              ? "w-screen h-screen rounded-none border-0"
              : isLandscapeModal
                ? "w-full h-full flex-1 min-h-0 rounded-none border-0"
                : "rounded-xl border border-slate-800"
          }`}
        >
          <div
            className={`relative w-full bg-black ${
              isVideoFullscreen || isLandscapeModal ? "flex-1 min-h-0" : "aspect-video"
            }`}
          >
            <iframe
              src={resolved.embedUrl}
              title={title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen; web-share"
              allowFullScreen
              className="w-full h-full border-0 bg-black"
            />
          </div>
          <div className="bg-slate-900 text-white px-3 py-2 flex items-center justify-between gap-2 text-[11px] border-t border-slate-800">
            <span className="text-slate-300 truncate">
              {isVideoFullscreen
                ? "Mode layar penuh aktif — putar perangkat untuk tampilan lanskap."
                : "Ketuk Layar Penuh untuk menonton lebih lebar."}
            </span>
            <button
              type="button"
              onClick={() => void toggleVideoFullscreen()}
              className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold inline-flex items-center gap-1 shrink-0 transition"
            >
              {isVideoFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
              <span>{isVideoFullscreen ? "Keluar" : "Fullscreen"}</span>
            </button>
          </div>
        </div>
      );
    }

    // External Office / Google Drive / Google Docs / General Web Embed rendered inside the app
    return (
      <div className="space-y-2">
        <div className="rounded-xl overflow-hidden border border-slate-200 bg-white">
          <iframe
            src={resolved.embedUrl}
            title={title}
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-presentation"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
            allowFullScreen
            className={`w-full ${frameHeightClass} border-0 bg-slate-50`}
          />
        </div>
        <div className="text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-2 px-1">
          <span>
            Konten dibuka langsung di dalam LMS tanpa membuka tab baru.
          </span>
          {!hideSource && resolved.isLocalUpload && (
            <a
              href={downloadHref}
              download
              className="inline-flex items-center gap-1 text-blue-600 hover:underline font-semibold"
            >
              <Download className="w-3 h-3" />
              <span>Unduh Salinan</span>
            </a>
          )}
        </div>
      </div>
    );
  };

  function renderVideoCacheBar() {
    const pct = videoProgress?.watchedPercent || 0;
    const cur = videoProgress?.currentTime || 0;
    const dur = videoProgress?.duration || 0;
    return (
      <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <Clock className="w-3.5 h-3.5 text-blue-600 shrink-0" />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-semibold text-slate-700">
                {resumeBanner ||
                  (cur > 0
                    ? `Cache Video: ${formatMediaDuration(cur)}${dur > 0 ? ` / ${formatMediaDuration(dur)}` : ""}`
                    : "Progres menonton video otomatis tersimpan di cache browser")}
              </span>
              {dur > 0 && (
                <span className="font-bold text-blue-700 tabular-nums">{pct}%</span>
              )}
            </div>
            {dur > 0 && (
              <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full bg-blue-600 transition-all duration-300"
                  style={{ width: `${Math.min(100, pct)}%` }}
                />
              </div>
            )}
          </div>
        </div>
        {cur >= 2 && (
          <button
            type="button"
            onClick={handleResetVideoProgress}
            className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 shrink-0"
            title="Hapus cache posisi video & putar ulang dari 00:00"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Ulang 00:00</span>
          </button>
        )}
      </div>
    );
  }

  const isExternalVideoEmbed =
    resolved.kind === "embed" &&
    (contentType === "Video" ||
      /vimeo\.com|dailymotion\.com|loom\.com|streamable\.com/i.test(
        resolved.embedUrl
      ));
  const isVideoContent =
    resolved.kind === "video_native" ||
    resolved.kind === "video_youtube" ||
    isExternalVideoEmbed;

  const isVirtualMeetingResource =
    contentType === "Kelas Online" || contentType === "Virtual Meeting" || Boolean(detectInternalMeetingCode(url));
  if (isVirtualMeetingResource) {
    return <EmbeddedMeetingCard url={url} title={title} />;
  }

  return (
    <div className="space-y-3 w-full min-w-0 max-w-full overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          {resolved.kind === "video_native" ||
          resolved.kind === "video_youtube" ||
          isExternalVideoEmbed ? (
            <Video className="w-4 h-4 text-blue-600 shrink-0" />
          ) : resolved.kind === "audio_native" ? (
            <Volume2 className="w-4 h-4 text-indigo-600 shrink-0" />
          ) : resolved.kind === "image" ? (
            <FileImage className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <FileText className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span className="font-semibold text-slate-700 truncate">
            {hideSource
              ? "Isi Materi"
              : `Sumber Materi (${contentType || resolved.extension.replace(".", "").toUpperCase() || "Tautan"}):`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setViewerVisible((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 font-semibold text-slate-700 hover:bg-slate-100 transition"
          >
            {viewerVisible ? <Minimize2 className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{viewerVisible ? "Sembunyikan Viewer" : "Tampilkan Di Halaman"}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setIsLandscapeModal(false);
              setExpandedModal(true);
              if (isVideoContent) {
                void lockLandscapeOrientation();
              }
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold transition shadow-sm"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>Buka Tampilan Penuh</span>
          </button>
          {!hideSource && resolved.isLocalUpload && (
            <a
              href={downloadHref}
              download
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 font-semibold text-slate-700 hover:bg-slate-100 transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Unduh</span>
            </a>
          )}
        </div>
      </div>

      {viewerVisible && !expandedModal && renderContentBody()}

      {expandedModal && (
        <ModalPortal
          unbounded
          className="bg-slate-950/90 sm:p-5"
          onClick={() => {
            setExpandedModal(false);
            setIsLandscapeModal(false);
            unlockScreenOrientation();
          }}
        >
          <div
            className={
              isLandscapeModal
                ? "fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rotate-90 w-[100dvh] h-[100dvw] bg-white shadow-2xl overflow-hidden flex flex-col"
                : "w-full h-full sm:h-auto sm:max-w-6xl bg-white sm:rounded-2xl border-0 sm:border border-slate-200 shadow-2xl overflow-hidden flex flex-col sm:max-h-[calc(100dvh-2.5rem)] my-auto"
            }
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 sm:px-5 py-3 bg-slate-900 text-white flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <div className="text-[10px] font-semibold text-blue-300 uppercase tracking-wider">
                  {hideSource ? "Isi Materi" : "Penampil Sumber Materi In-App"}
                </div>
                <h3 className="text-sm sm:text-base font-bold truncate">{title}</h3>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {isVideoContent && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = !isLandscapeModal;
                      setIsLandscapeModal(next);
                      if (next) void lockLandscapeOrientation();
                    }}
                    className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition ${
                      isLandscapeModal
                        ? "bg-blue-600 text-white"
                        : "bg-white/10 hover:bg-white/20 text-white"
                    }`}
                    title="Putar tampilan layar video ke mode horizontal/lanskap"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    <span>{isLandscapeModal ? "Normal" : "Putar Layar"}</span>
                  </button>
                )}
                {!hideSource && resolved.isLocalUpload && (
                  <a
                    href={downloadHref}
                    download
                    className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Unduh</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setExpandedModal(false);
                    setIsLandscapeModal(false);
                    unlockScreenOrientation();
                  }}
                  className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white"
                  aria-label="Tutup Penampil Materi"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div
              className={
                isLandscapeModal
                  ? "flex-1 min-h-0 w-full bg-black flex flex-col overflow-hidden"
                  : isVideoContent
                    ? "overflow-y-auto flex-1 min-w-0 p-2 sm:p-4 bg-black flex flex-col justify-center"
                    : "overflow-y-auto flex-1 min-w-0 p-3 sm:p-5 bg-slate-50"
              }
            >
              {renderContentBody()}
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};

export interface InAppResourceModalProps {
  resource: {
    url: string;
    title?: string;
    contentType?: string;
    materialId?: number | null;
  } | null;
  userId?: string | null;
  onClose: () => void;
}

export const InAppResourceModal: React.FC<InAppResourceModalProps> = ({
  resource,
  userId,
  onClose,
}) => {
  if (!resource) return null;

  return (
    <ModalPortal
      scrollInContent
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-5xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Eye className="w-4 h-4 text-blue-300 shrink-0" />
            <div className="min-w-0">
              <div className="text-[10px] font-semibold text-blue-300 uppercase tracking-wider">
                Pratinjau Dalam Halaman (Tanpa Tab Baru)
              </div>
              <h3 className="text-sm font-bold truncate">{resource.title || "Sumber Materi"}</h3>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {resource.url.startsWith("/api/materials/file/") && (
              <a
                href={`${resource.url}${resource.url.includes("?") ? "&" : "?"}download=1`}
                download
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-medium text-slate-200 inline-flex items-center gap-1"
                title="Unduh salinan berkas"
              >
                <Download className="w-3 h-3" />
                <span>Unduh</span>
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white"
              aria-label="Tutup Pratinjau"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div className="p-4 sm:p-5 overflow-y-auto bg-slate-50 flex-1">
          <InAppMaterialViewer
            url={resource.url}
            title={resource.title}
            contentType={resource.contentType}
            materialId={resource.materialId}
            userId={userId}
          />
        </div>
      </div>
    </ModalPortal>
  );
};



