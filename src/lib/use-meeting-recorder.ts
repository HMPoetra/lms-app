"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { startBackgroundTicker } from "@/lib/background-keepalive";
import { getInitials } from "@/lib/meeting-types";

export interface RecordedOutputFile {
  id: string;
  kind: "video_audio" | "audio_only";
  label: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  durationSeconds: number;
  objectUrl: string;
  createdAt: string;
}

export interface LocalRecorderParticipantVisual {
  identity: string;
  displayName: string;
  isLocal: boolean;
  isCameraEnabled: boolean;
  isMicEnabled: boolean;
  isHandRaised: boolean;
  isSpeaking: boolean;
  participantRole: string;
  cameraStream: MediaStream | null;
}

export interface LocalRecorderVisualSnapshot {
  roomName: string;
  roomCode: string;
  elapsedLabel: string;
  presenter: {
    displayName: string;
    stream: MediaStream;
  } | null;
  participants: LocalRecorderParticipantVisual[];
}

function pickSupportedMime(candidates: string[]): { mimeType: string; ext: string } {
  if (typeof MediaRecorder === "undefined") {
    return { mimeType: "", ext: "webm" };
  }
  for (const cand of candidates) {
    if (MediaRecorder.isTypeSupported(cand)) {
      const ext = cand.includes("mp4")
        ? cand.startsWith("audio/")
          ? "m4a"
          : "mp4"
        : cand.includes("ogg")
          ? "ogg"
          : "webm";
      return { mimeType: cand, ext };
    }
  }
  return { mimeType: "", ext: "webm" };
}

export function formatRecordedFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function triggerRecordingDownload(item: RecordedOutputFile): void {
  if (typeof document === "undefined") return;
  const link = document.createElement("a");
  link.href = item.objectUrl;
  link.download = item.fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawContainMedia(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  mirror = false
) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return;
  const scale = Math.min(dw / vw, dh / vh);
  const drawW = vw * scale;
  const drawH = vh * scale;
  const ox = dx + (dw - drawW) / 2;
  const oy = dy + (dh - drawH) / 2;

  ctx.save();
  if (mirror) {
    ctx.translate(ox + drawW / 2, oy + drawH / 2);
    ctx.scale(-1, 1);
    ctx.drawImage(video, -drawW / 2, -drawH / 2, drawW, drawH);
  } else {
    ctx.drawImage(video, ox, oy, drawW, drawH);
  }
  ctx.restore();
}

export function useMeetingRecorder(params: {
  roomCode: string;
  canRecord: boolean;
  captureMode?: "display_media" | "local_canvas";
  getLocalMicStream?: () => MediaStream | null;
  getRemoteAudioStreams?: () => MediaStream[];
  getExtraAudioStreams?: () => MediaStream[];
  getLocalRoomVisualSnapshot?: () => LocalRecorderVisualSnapshot;
  onRecordingStarted?: () => void;
  onRecordingStopped?: (outputs: RecordedOutputFile[]) => void;
  onError?: (msg: string) => void;
}) {
  const {
    roomCode,
    canRecord,
    captureMode = "display_media",
    getLocalMicStream,
    getRemoteAudioStreams,
    getExtraAudioStreams,
    getLocalRoomVisualSnapshot,
    onRecordingStarted,
    onRecordingStopped,
    onError,
  } = params;

  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [savedRecordings, setSavedRecordings] = useState<RecordedOutputFile[]>([]);

  const isRecordingRef = useRef(false);
  const displayStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const videoRecRef = useRef<MediaRecorder | null>(null);
  const audioRecRef = useRef<MediaRecorder | null>(null);
  const startMsRef = useRef<number>(0);
  const timerRef = useRef<(() => void) | null>(null);
  const canvasTickerRef = useRef<(() => void) | null>(null);
  const audioSyncTickerRef = useRef<(() => void) | null>(null);
  const videoElementPoolRef = useRef<Map<string, { el: HTMLVideoElement; streamId: string }>>(
    new Map()
  );
  const createdUrlsRef = useRef<string[]>([]);

  const getVisualSnapshotRef = useRef(getLocalRoomVisualSnapshot);
  getVisualSnapshotRef.current = getLocalRoomVisualSnapshot;
  const getLocalMicRef = useRef(getLocalMicStream);
  getLocalMicRef.current = getLocalMicStream;
  const getRemoteAudioRef = useRef(getRemoteAudioStreams);
  getRemoteAudioRef.current = getRemoteAudioStreams;
  const getExtraAudioRef = useRef(getExtraAudioStreams);
  getExtraAudioRef.current = getExtraAudioStreams;
  const onRecordingStartedRef = useRef(onRecordingStarted);
  onRecordingStartedRef.current = onRecordingStarted;
  const onRecordingStoppedRef = useRef(onRecordingStopped);
  onRecordingStoppedRef.current = onRecordingStopped;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const cleanupRecordingGraph = useCallback(() => {
    if (timerRef.current !== null) {
      timerRef.current();
      timerRef.current = null;
    }
    if (canvasTickerRef.current !== null) {
      canvasTickerRef.current();
      canvasTickerRef.current = null;
    }
    if (audioSyncTickerRef.current !== null) {
      audioSyncTickerRef.current();
      audioSyncTickerRef.current = null;
    }
    videoElementPoolRef.current.forEach(({ el }) => {
      try {
        el.srcObject = null;
      } catch {
        // ignore
      }
    });
    videoElementPoolRef.current.clear();

    displayStreamRef.current?.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch {
        // ignore
      }
    });
    displayStreamRef.current = null;
    if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
      audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
  }, []);

  const stopRecording = useCallback(async () => {
    if (!isRecordingRef.current) return;
    isRecordingRef.current = false;
    setIsRecording(false);

    const stopRec = (rec: MediaRecorder | null) =>
      new Promise<void>((resolve) => {
        if (!rec || rec.state === "inactive") {
          resolve();
          return;
        }
        const prevOnStop = rec.onstop;
        rec.onstop = (ev) => {
          prevOnStop?.call(rec, ev);
          resolve();
        };
        try {
          rec.stop();
        } catch {
          resolve();
        }
      });

    await Promise.all([stopRec(videoRecRef.current), stopRec(audioRecRef.current)]);
    cleanupRecordingGraph();
    videoRecRef.current = null;
    audioRecRef.current = null;
  }, [cleanupRecordingGraph]);

  const startRecording = useCallback(async () => {
    if (!canRecord) {
      onErrorRef.current?.("Hanya Host atau Moderator yang diizinkan merekam sesi kelas.");
      return false;
    }
    if (isRecordingRef.current) return true;
    if (typeof MediaRecorder === "undefined") {
      onErrorRef.current?.("Browser Anda tidak mendukung MediaRecorder.");
      return false;
    }

    try {
      let captureVideoTrack: MediaStreamTrack | null = null;
      let displayStream: MediaStream | null = null;

      // Setup Audio Mixer (captures ONLY classroom audio sources)
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      if (ctx.state === "suspended") {
        await ctx.resume().catch(() => undefined);
      }
      const mixDest = ctx.createMediaStreamDestination();
      const attachedTrackIds = new Set<string>();

      const attachAudioStream = (stream: MediaStream | null | undefined) => {
        if (!stream) return;
        const audTracks = stream.getAudioTracks().filter((t) => t.readyState === "live");
        for (const t of audTracks) {
          if (attachedTrackIds.has(t.id)) continue;
          attachedTrackIds.add(t.id);
          try {
            const src = ctx.createMediaStreamSource(new MediaStream([t]));
            src.connect(mixDest);
          } catch {
            // ignore track connect error
          }
        }
      };

      // Silent floor node ensures Audio-Only & Video+Audio remain continuous even during mute
      const osc = ctx.createOscillator();
      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;
      osc.connect(silentGain);
      silentGain.connect(mixDest);
      osc.start();

      const syncRoomAudioTracks = () => {
        attachAudioStream(getLocalMicRef.current?.());
        (getRemoteAudioRef.current?.() || []).forEach((s) => attachAudioStream(s));
        (getExtraAudioRef.current?.() || []).forEach((s) => attachAudioStream(s));
      };

      if (captureMode === "local_canvas") {
        // Record strictly the in-app Kelas Online Local 1920x1080 stage — NEVER prompt for tabs or desktop
        const recCanvas = document.createElement("canvas");
        recCanvas.width = 1920;
        recCanvas.height = 1080;
        const rctx = recCanvas.getContext("2d");
        if (!rctx) {
          cleanupRecordingGraph();
          onErrorRef.current?.("Gagal membuat kanvas perekam 1920x1080.");
          return false;
        }

        const getOrBindVideo = (slotKey: string, stream: MediaStream): HTMLVideoElement => {
          const existing = videoElementPoolRef.current.get(slotKey);
          if (existing && existing.streamId === stream.id) {
            return existing.el;
          }
          const v = existing?.el || document.createElement("video");
          v.muted = true;
          v.playsInline = true;
          v.srcObject = stream;
          void v.play().catch(() => undefined);
          videoElementPoolRef.current.set(slotKey, { el: v, streamId: stream.id });
          return v;
        };

        const renderCompositeFrame = () => {
          const snap = getVisualSnapshotRef.current?.();
          const W = 1920;
          const H = 1080;

          // Deep Teal-Obsidian Kelas Online Local backdrop
          rctx.fillStyle = "#071314";
          rctx.fillRect(0, 0, W, H);

          // Subtle header strip (72px)
          rctx.fillStyle = "#0a1a1b";
          rctx.fillRect(0, 0, W, 72);
          rctx.fillStyle = "#173638";
          rctx.fillRect(0, 71, W, 2);

          rctx.fillStyle = "#ffffff";
          rctx.font = "700 26px system-ui, -apple-system, sans-serif";
          rctx.fillText(
            snap ? `${snap.roomName}  •  ${snap.roomCode}` : `Kelas Online Local • ${roomCode}`,
            36,
            44
          );

          // Live REC badge + duration
          const recSec = Math.max(0, Math.floor((Date.now() - startMsRef.current) / 1000));
          const rm = String(Math.floor(recSec / 60)).padStart(2, "0");
          const rs = String(recSec % 60).padStart(2, "0");
          rctx.fillStyle = "#dc2626";
          drawRoundedRect(rctx, W - 260, 18, 224, 36, 18);
          rctx.fill();
          rctx.fillStyle = "#ffffff";
          rctx.font = "700 18px system-ui, sans-serif";
          rctx.fillText(`● REC LOCAL  ${rm}:${rs}`, W - 240, 42);

          const padX = 28;
          const topY = 92;
          const stageW = W - padX * 2;
          const stageH = H - topY - 28;

          const drawTile = (
            p: LocalRecorderParticipantVisual,
            tx: number,
            ty: number,
            tw: number,
            th: number
          ) => {
            rctx.save();
            drawRoundedRect(rctx, tx, ty, tw, th, 18);
            rctx.clip();

            rctx.fillStyle = "#0d2224";
            rctx.fillRect(tx, ty, tw, th);

            if (p.isCameraEnabled && p.cameraStream) {
              const vid = getOrBindVideo(`cam_${p.identity}`, p.cameraStream);
              if (vid.readyState >= 2) {
                drawContainMedia(rctx, vid, tx, ty, tw, th, p.isLocal);
              }
            } else {
              // Avatar circle centered in 16:9 tile
              const cx = tx + tw / 2;
              const cy = ty + th / 2 - 10;
              const radius = Math.max(28, Math.min(72, th * 0.2));
              rctx.fillStyle = "#0f766e";
              rctx.beginPath();
              rctx.arc(cx, cy, radius, 0, Math.PI * 2);
              rctx.fill();

              rctx.fillStyle = "#ffffff";
              rctx.textAlign = "center";
              rctx.textBaseline = "middle";
              rctx.font = `700 ${Math.round(radius * 0.72)}px system-ui, sans-serif`;
              rctx.fillText(getInitials(p.displayName), cx, cy + 2);
              rctx.textAlign = "left";
              rctx.textBaseline = "alphabetic";
            }

            // Name & status bottom overlay
            const barH = Math.max(36, Math.min(48, th * 0.14));
            rctx.fillStyle = "rgba(7, 19, 20, 0.82)";
            rctx.fillRect(tx, ty + th - barH, tw, barH);
            rctx.fillStyle = "#ffffff";
            rctx.font = `600 ${Math.max(15, Math.min(20, barH * 0.44))}px system-ui, sans-serif`;
            const nameText = `${p.displayName}${p.isLocal ? " (Anda)" : ""}${
              !p.isMicEnabled ? "  [Mute]" : ""
            }${p.isHandRaised ? "  [Angkat Tangan]" : ""}`;
            rctx.fillText(nameText, tx + 16, ty + th - barH * 0.34);

            rctx.restore();

            // Tile border (speaking emerald glow or subtle teal border)
            rctx.save();
            drawRoundedRect(rctx, tx, ty, tw, th, 18);
            rctx.lineWidth = p.isSpeaking ? 4 : 2;
            rctx.strokeStyle = p.isSpeaking ? "#34d399" : "#1b4447";
            rctx.stroke();
            rctx.restore();
          };

          const participants = snap?.participants || [];
          const presenter = snap?.presenter || null;

          if (presenter && presenter.stream) {
            const shareW = Math.round(stageW * 0.76);
            const stripW = stageW - shareW - 20;
            rctx.save();
            drawRoundedRect(rctx, padX, topY, shareW, stageH, 18);
            rctx.clip();
            rctx.fillStyle = "#040d0e";
            rctx.fillRect(padX, topY, shareW, stageH);
            const shareVid = getOrBindVideo("screen_presenter", presenter.stream);
            if (shareVid.readyState >= 2) {
              drawContainMedia(rctx, shareVid, padX, topY, shareW, stageH, false);
            }
            rctx.fillStyle = "rgba(7, 19, 20, 0.85)";
            rctx.fillRect(padX, topY, shareW, 44);
            rctx.fillStyle = "#5eead4";
            rctx.font = "600 18px system-ui, sans-serif";
            rctx.fillText(`${presenter.displayName} membagikan layar`, padX + 18, topY + 29);
            rctx.restore();

            const thumbGap = 14;
            const maxThumbs = Math.min(participants.length, 4);
            const thumbH = Math.min(210, Math.floor((stageH - thumbGap * Math.max(0, maxThumbs - 1)) / Math.max(1, maxThumbs)));
            participants.slice(0, maxThumbs).forEach((p, idx) => {
              const tw = Math.min(stripW, Math.round((thumbH * 16) / 9));
              const th = Math.round((tw * 9) / 16);
              const tx = padX + shareW + 20 + Math.floor((stripW - tw) / 2);
              const ty = topY + idx * (th + thumbGap);
              drawTile(p, tx, ty, tw, th);
            });
          } else if (participants.length > 0) {
            // Compute optimal 16:9 grid layout inside 1920x1080 stage
            const count = participants.length;
            const gap = 18;
            let bestCols = 1;
            let bestW = 0;
            let bestH = 0;

            for (let cols = 1; cols <= count; cols++) {
              const rows = Math.ceil(count / cols);
              const cellW = (stageW - gap * (cols - 1)) / cols;
              const cellH = (stageH - gap * (rows - 1)) / rows;
              const fw = Math.min(cellW, (cellH * 16) / 9);
              const fh = (fw * 9) / 16;
              if (fw * fh > bestW * bestH) {
                bestCols = cols;
                bestW = fw;
                bestH = fh;
              }
            }

            const totalRows = Math.ceil(count / bestCols);
            const gridTotalH = totalRows * bestH + Math.max(0, totalRows - 1) * gap;
            const startY = topY + Math.max(0, (stageH - gridTotalH) / 2);

            participants.forEach((p, i) => {
              const r = Math.floor(i / bestCols);
              const c = i % bestCols;
              const itemsInRow = r === totalRows - 1 ? count - r * bestCols : bestCols;
              const rowW = itemsInRow * bestW + Math.max(0, itemsInRow - 1) * gap;
              const startX = padX + Math.max(0, (stageW - rowW) / 2);
              drawTile(p, startX + c * (bestW + gap), startY + r * (bestH + gap), bestW, bestH);
            });
          } else {
            rctx.fillStyle = "#5eead4";
            rctx.font = "600 28px system-ui, sans-serif";
            rctx.fillText("Menunggu peserta di Kelas Online Local...", 64, H / 2);
          }
        };

        renderCompositeFrame();
        const canvasStream = recCanvas.captureStream(25);
        displayStream = canvasStream;
        displayStreamRef.current = canvasStream;
        captureVideoTrack = canvasStream.getVideoTracks()[0] || null;
        canvasTickerRef.current = startBackgroundTicker(renderCompositeFrame, 40);
      } else {
        if (typeof navigator === "undefined" || !navigator.mediaDevices?.getDisplayMedia) {
          cleanupRecordingGraph();
          onErrorRef.current?.("Browser Anda tidak mendukung fitur rekam layar (getDisplayMedia).");
          return false;
        }
        displayStream = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: { ideal: 30 } },
          audio: true,
        });
        displayStreamRef.current = displayStream;
        captureVideoTrack = displayStream.getVideoTracks()[0] || null;
        attachAudioStream(displayStream);
      }

      if (!captureVideoTrack) {
        cleanupRecordingGraph();
        onErrorRef.current?.("Track video rekaman tidak tersedia.");
        return false;
      }

      syncRoomAudioTracks();
      audioSyncTickerRef.current = startBackgroundTicker(syncRoomAudioTracks, 1500);

      const mixedAudioTracks = mixDest.stream.getAudioTracks();
      const videoAudioStream = new MediaStream([captureVideoTrack, ...mixedAudioTracks]);
      const audioOnlyStream = new MediaStream(mixedAudioTracks);

      const videoMimeInfo = pickSupportedMime([
        "video/webm;codecs=vp9,opus",
        "video/webm;codecs=vp8,opus",
        "video/webm",
        "video/mp4",
      ]);
      const audioMimeInfo = pickSupportedMime([
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/ogg;codecs=opus",
        "audio/mp4",
      ]);

      const videoChunks: Blob[] = [];
      const audioChunks: Blob[] = [];

      const videoRec = videoMimeInfo.mimeType
        ? new MediaRecorder(videoAudioStream, {
            mimeType: videoMimeInfo.mimeType,
            videoBitsPerSecond: captureMode === "local_canvas" ? 4_000_000 : 2_500_000,
          })
        : new MediaRecorder(videoAudioStream);

      const audioRec = audioMimeInfo.mimeType
        ? new MediaRecorder(audioOnlyStream, {
            mimeType: audioMimeInfo.mimeType,
            audioBitsPerSecond: 128_000,
          })
        : new MediaRecorder(audioOnlyStream);

      videoRec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) videoChunks.push(ev.data);
      };
      audioRec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) audioChunks.push(ev.data);
      };

      let finishedCount = 0;
      const finalizeBoth = () => {
        finishedCount += 1;
        if (finishedCount < 2) return;

        const durSec = Math.max(1, Math.round((Date.now() - startMsRef.current) / 1000));
        const safeCode = (roomCode || "KELAS").replace(/[^A-Za-z0-9_-]/g, "");
        const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
        const createdAt = new Date().toISOString();

        const videoBlob = new Blob(videoChunks, {
          type: videoRec.mimeType || videoMimeInfo.mimeType || "video/webm",
        });
        const audioBlob = new Blob(audioChunks, {
          type: audioRec.mimeType || audioMimeInfo.mimeType || "audio/webm",
        });

        const videoUrl = URL.createObjectURL(videoBlob);
        const audioUrl = URL.createObjectURL(audioBlob);
        createdUrlsRef.current.push(videoUrl, audioUrl);

        const videoItem: RecordedOutputFile = {
          id: `rec_vid_${Date.now()}`,
          kind: "video_audio",
          label: "Video + Audio Kelas (1920x1080)",
          fileName: `rekaman-video-audio-${safeCode}-${stamp}.${videoMimeInfo.ext}`,
          mimeType: videoBlob.type,
          sizeBytes: videoBlob.size,
          durationSeconds: durSec,
          objectUrl: videoUrl,
          createdAt,
        };

        const audioItem: RecordedOutputFile = {
          id: `rec_aud_${Date.now()}`,
          kind: "audio_only",
          label: "Audio Only (Suara Saja)",
          fileName: `rekaman-audio-only-${safeCode}-${stamp}.${audioMimeInfo.ext}`,
          mimeType: audioBlob.type,
          sizeBytes: audioBlob.size,
          durationSeconds: durSec,
          objectUrl: audioUrl,
          createdAt,
        };

        const pair = [videoItem, audioItem];
        setSavedRecordings((prev) => [...pair, ...prev]);

        // Trigger automatic download to Host/Moderator device
        triggerRecordingDownload(videoItem);
        window.setTimeout(() => triggerRecordingDownload(audioItem), 450);

        onRecordingStoppedRef.current?.(pair);
      };

      videoRec.onstop = finalizeBoth;
      audioRec.onstop = finalizeBoth;

      if (captureMode !== "local_canvas") {
        captureVideoTrack.onended = () => {
          void stopRecording();
        };
      }

      videoRecRef.current = videoRec;
      audioRecRef.current = audioRec;
      startMsRef.current = Date.now();
      isRecordingRef.current = true;
      setElapsedSeconds(0);
      setIsRecording(true);

      videoRec.start(1000);
      audioRec.start(1000);

      timerRef.current = startBackgroundTicker(() => {
        setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startMsRef.current) / 1000)));
      }, 1000);

      onRecordingStartedRef.current?.();
      return true;
    } catch {
      cleanupRecordingGraph();
      isRecordingRef.current = false;
      setIsRecording(false);
      return false;
    }
  }, [canRecord, captureMode, cleanupRecordingGraph, roomCode, stopRecording]);

  const clearSavedRecordings = useCallback(() => {
    createdUrlsRef.current.forEach((u) => {
      try {
        URL.revokeObjectURL(u);
      } catch {
        // ignore
      }
    });
    createdUrlsRef.current = [];
    setSavedRecordings([]);
  }, []);

  useEffect(() => {
    return () => {
      if (isRecordingRef.current) {
        void stopRecording();
      }
      cleanupRecordingGraph();
      createdUrlsRef.current.forEach((u) => {
        try {
          URL.revokeObjectURL(u);
        } catch {
          // ignore
        }
      });
    };
  }, [cleanupRecordingGraph, stopRecording]);

  return {
    isRecording,
    elapsedSeconds,
    savedRecordings,
    startRecording,
    stopRecording,
    clearSavedRecordings,
  };
}
