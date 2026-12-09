"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import type { Track } from "livekit-client";
import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  Maximize2,
  MonitorUp,
  Users,
} from "lucide-react";
import { ParticipantTile } from "./ParticipantTile";
import type { FloatingReactionItem, LiveParticipantView } from "./types";

interface VideoStageProps {
  participants: LiveParticipantView[];
  layoutMode: "grid" | "spotlight";
  pinnedIdentity: string | null;
  speakerDeviceId?: string;
  reactions: FloatingReactionItem[];
  onTogglePin: (identity: string) => void;
}

interface SharedScreenViewportProps {
  presenterName: string;
  isLocalPresenter: boolean;
  videoTrack?: Track;
  audioTrack?: Track;
  speakerDeviceId?: string;
  onSwitchToCamera: () => void;
}

const PAGE_SIZE = 9;

/**
 * Isolated memoized screen share renderer with GPU compositing so incoming chat,
 * reactions, or active-speaker highlights never trigger DOM re-renders on the shared video.
 */
const SharedScreenViewport: React.FC<SharedScreenViewportProps> = React.memo(
  ({
    presenterName,
    isLocalPresenter,
    videoTrack,
    audioTrack,
    speakerDeviceId,
    onSwitchToCamera,
  }) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const [resolutionLabel, setResolutionLabel] = useState<string | null>(null);

    useEffect(() => {
      const el = videoRef.current;
      if (!el || !videoTrack) {
        if (el) el.srcObject = null;
        setResolutionLabel(null);
        return;
      }
      videoTrack.attach(el);
      const updateMeta = () => {
        if (el.videoWidth > 0 && el.videoHeight > 0) {
          setResolutionLabel(`${el.videoWidth}×${el.videoHeight}`);
        }
      };
      el.addEventListener("loadedmetadata", updateMeta);
      el.addEventListener("resize", updateMeta);
      updateMeta();
      return () => {
        el.removeEventListener("loadedmetadata", updateMeta);
        el.removeEventListener("resize", updateMeta);
        videoTrack.detach(el);
      };
    }, [videoTrack]);

    useEffect(() => {
      const el = audioRef.current;
      if (!el || !audioTrack || isLocalPresenter) return;
      audioTrack.attach(el);
      return () => {
        audioTrack.detach(el);
      };
    }, [audioTrack, isLocalPresenter]);

    useEffect(() => {
      if (!speakerDeviceId || isLocalPresenter) return;
      const el = audioRef.current as
        | (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> })
        | null;
      if (el && typeof el.setSinkId === "function") {
        el.setSinkId(speakerDeviceId).catch(() => undefined);
      }
    }, [speakerDeviceId, isLocalPresenter]);

    return (
      <div
        ref={containerRef}
        className="relative flex-1 min-h-[240px] rounded-2xl overflow-hidden bg-black border border-blue-500/50 shadow-2xl flex items-center justify-center"
      >
        {!isLocalPresenter && <audio ref={audioRef} autoPlay playsInline />}
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          disablePictureInPicture
          className="w-full h-full object-contain bg-black will-change-transform [transform:translateZ(0)]"
        />

        {/* Presenter Banner */}
        <div className="absolute top-3 left-3 flex flex-wrap items-center gap-2 z-10">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600/95 text-white text-xs font-semibold shadow-lg">
            <MonitorUp className="w-3.5 h-3.5" />
            <span>
              {isLocalPresenter
                ? "Anda sedang membagikan layar"
                : `${presenterName} sedang membagikan layar`}
            </span>
          </span>
          {resolutionLabel && (
            <span className="px-2 py-1 rounded-lg bg-slate-900/80 border border-white/10 text-[10px] font-mono text-slate-200">
              {resolutionLabel}
            </span>
          )}
        </div>

        {/* Screen Controls: Switch to Camera View & Fullscreen */}
        <div className="absolute top-3 right-3 flex items-center gap-1.5 z-10">
          <button
            type="button"
            onClick={onSwitchToCamera}
            className="px-2.5 py-1.5 rounded-xl bg-slate-900/85 hover:bg-slate-800 border border-white/15 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 backdrop-blur-md transition"
            title="Beralih ke tampilan kamera peserta"
          >
            <Columns2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Tampilan Kamera</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const node = containerRef.current;
              if (!node) return;
              if (document.fullscreenElement === node) {
                document.exitFullscreen().catch(() => undefined);
              } else {
                node.requestFullscreen?.().catch(() => undefined);
              }
            }}
            className="p-1.5 rounded-xl bg-slate-900/85 hover:bg-slate-800 border border-white/15 text-white backdrop-blur-md transition"
            title="Layar Penuh Screen Share"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }
);

SharedScreenViewport.displayName = "SharedScreenViewport";

export const VideoStage: React.FC<VideoStageProps> = ({
  participants,
  layoutMode,
  pinnedIdentity,
  speakerDeviceId,
  reactions,
  onTogglePin,
}) => {
  const [preferCameraOverScreen, setPreferCameraOverScreen] = useState(false);
  const [gridPage, setGridPage] = useState(0);

  // Detect active screen sharer
  const screenSharer = useMemo(
    () =>
      participants.find((p) => p.isScreenSharing && p.screenShareTrack) || null,
    [participants]
  );

  // Reset camera preference whenever screen share starts/stops
  useEffect(() => {
    if (!screenSharer) {
      setPreferCameraOverScreen(false);
    }
  }, [screenSharer]);

  // Prioritize pinned, active speaker, hand raised, then others
  const orderedParticipants = useMemo(() => {
    return [...participants].sort((a, b) => {
      if (pinnedIdentity) {
        if (a.identity === pinnedIdentity) return -1;
        if (b.identity === pinnedIdentity) return 1;
      }
      if (a.isSpeaking !== b.isSpeaking) return a.isSpeaking ? -1 : 1;
      if (a.isScreenSharing !== b.isScreenSharing) return a.isScreenSharing ? -1 : 1;
      if (a.isHandRaised !== b.isHandRaised) return a.isHandRaised ? -1 : 1;
      if (a.isLocal !== b.isLocal) return a.isLocal ? 1 : -1;
      return a.displayName.localeCompare(b.displayName);
    });
  }, [participants, pinnedIdentity]);

  const reactionsByUser = useMemo(() => {
    const map = new Map<string, FloatingReactionItem[]>();
    for (const r of reactions) {
      const list = map.get(r.senderId) || [];
      list.push(r);
      map.set(r.senderId, list);
    }
    return map;
  }, [reactions]);

  const totalPages = Math.max(1, Math.ceil(orderedParticipants.length / PAGE_SIZE));
  useEffect(() => {
    if (gridPage >= totalPages) setGridPage(Math.max(0, totalPages - 1));
  }, [gridPage, totalPages]);

  // Mode 1: Screen Sharing Main Stage + Participant Filmstrip
  if (screenSharer && !preferCameraOverScreen) {
    return (
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-3 p-3 sm:p-4 overflow-hidden">
        <SharedScreenViewport
          presenterName={screenSharer.displayName}
          isLocalPresenter={screenSharer.isLocal}
          videoTrack={screenSharer.screenShareTrack}
          audioTrack={screenSharer.screenShareAudioTrack}
          speakerDeviceId={speakerDeviceId}
          onSwitchToCamera={() => setPreferCameraOverScreen(true)}
        />

        {/* Participant Filmstrip */}
        <div className="lg:w-64 xl:w-72 shrink-0 flex lg:flex-col gap-2.5 overflow-x-auto lg:overflow-y-auto lg:overflow-x-hidden pb-1 lg:pb-0 lg:pr-1">
          {orderedParticipants.map((p) => (
            <div
              key={p.identity}
              className="w-44 h-28 sm:w-48 sm:h-32 lg:w-full lg:h-40 shrink-0"
            >
              <ParticipantTile
                participant={p}
                isPinned={pinnedIdentity === p.identity}
                compact
                speakerDeviceId={speakerDeviceId}
                reactions={reactionsByUser.get(p.identity) || []}
                onTogglePin={onTogglePin}
              />
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Mode 2: Spotlight or Pinned Participant
  const spotlightTarget =
    layoutMode === "spotlight" || pinnedIdentity
      ? orderedParticipants.find((p) => p.identity === pinnedIdentity) ||
        orderedParticipants[0]
      : null;

  if (spotlightTarget && orderedParticipants.length > 1) {
    const others = orderedParticipants.filter(
      (p) => p.identity !== spotlightTarget.identity
    );
    return (
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-3 p-3 sm:p-4 overflow-hidden">
        <div className="relative flex-1 min-h-[240px]">
          {screenSharer && preferCameraOverScreen && (
            <button
              type="button"
              onClick={() => setPreferCameraOverScreen(false)}
              className="absolute top-3 left-1/2 -translate-x-1/2 z-20 px-3 py-1.5 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-lg inline-flex items-center gap-1.5"
            >
              <MonitorUp className="w-3.5 h-3.5" />
              <span>Kembali ke Layar {screenSharer.displayName}</span>
            </button>
          )}
          <ParticipantTile
            participant={spotlightTarget}
            isPinned={pinnedIdentity === spotlightTarget.identity}
            speakerDeviceId={speakerDeviceId}
            reactions={reactionsByUser.get(spotlightTarget.identity) || []}
            onTogglePin={onTogglePin}
          />
        </div>

        <div className="lg:w-64 xl:w-72 shrink-0 flex lg:flex-col gap-2.5 overflow-x-auto lg:overflow-y-auto lg:overflow-x-hidden pb-1 lg:pb-0 lg:pr-1">
          {others.map((p) => (
            <div
              key={p.identity}
              className="w-44 h-28 sm:w-48 sm:h-32 lg:w-full lg:h-40 shrink-0"
            >
              <ParticipantTile
                participant={p}
                isPinned={pinnedIdentity === p.identity}
                compact
                speakerDeviceId={speakerDeviceId}
                reactions={reactionsByUser.get(p.identity) || []}
                onTogglePin={onTogglePin}
              />
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Mode 3: Responsive Adaptive Grid (with lazy pagination for 10+ participants)
  const visibleParticipants = orderedParticipants.slice(
    gridPage * PAGE_SIZE,
    (gridPage + 1) * PAGE_SIZE
  );
  const count = visibleParticipants.length;

  const gridClass =
    count <= 1
      ? "grid-cols-1 max-w-4xl mx-auto w-full"
      : count === 2
        ? "grid-cols-1 md:grid-cols-2"
        : count <= 4
          ? "grid-cols-1 sm:grid-cols-2"
          : count <= 6
            ? "grid-cols-2 lg:grid-cols-3"
            : "grid-cols-2 sm:grid-cols-3";

  return (
    <div className="flex-1 min-h-0 flex flex-col p-3 sm:p-4 gap-3 overflow-hidden relative">
      {screenSharer && preferCameraOverScreen && (
        <div className="flex justify-center shrink-0">
          <button
            type="button"
            onClick={() => setPreferCameraOverScreen(false)}
            className="px-3.5 py-1.5 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-lg inline-flex items-center gap-1.5"
          >
            <MonitorUp className="w-3.5 h-3.5" />
            <span>Kembali ke Layar Dibagikan ({screenSharer.displayName})</span>
          </button>
        </div>
      )}

      {count === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-slate-400 gap-2">
          <Users className="w-8 h-8 opacity-50" />
          <span className="text-xs">Menunggu peserta bergabung...</span>
        </div>
      ) : (
        <div className={`flex-1 min-h-0 grid ${gridClass} gap-3 auto-rows-fr`}>
          {visibleParticipants.map((p) => (
            <ParticipantTile
              key={p.identity}
              participant={p}
              isPinned={pinnedIdentity === p.identity}
              compact={count >= 7}
              speakerDeviceId={speakerDeviceId}
              reactions={reactionsByUser.get(p.identity) || []}
              onTogglePin={onTogglePin}
            />
          ))}
        </div>
      )}

      {/* Lazy Pagination Controls for Large Meetings */}
      {totalPages > 1 && (
        <div className="shrink-0 flex items-center justify-center gap-3 pt-1">
          <button
            type="button"
            disabled={gridPage === 0}
            onClick={() => setGridPage((p) => Math.max(0, p - 1))}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white transition"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-xs font-semibold text-slate-300 tabular-nums">
            Halaman {gridPage + 1} / {totalPages} ({orderedParticipants.length} peserta)
          </span>
          <button
            type="button"
            disabled={gridPage >= totalPages - 1}
            onClick={() => setGridPage((p) => Math.min(totalPages - 1, p + 1))}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white transition"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};
