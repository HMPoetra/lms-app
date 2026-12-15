"use client";

import React, { useEffect, useRef } from "react";
import {
  Crown,
  Hand,
  ImagePlus,
  Maximize2,
  Mic,
  MicOff,
  MonitorUp,
  Pin,
  PinOff,
  Shield,
  Sparkles,
  Wifi,
} from "lucide-react";
import { getAvatarGradient, getInitials } from "@/lib/meeting-types";
import type { LocalFloatingReaction, LocalLiveParticipant } from "@/lib/use-local-webrtc-room";
import {
  CAMERA_BACKGROUND_PRESETS,
  CameraBackgroundPresetId,
  VirtualBackgroundSelection,
} from "@/lib/virtual-camera-background";

interface LocalParticipantTileProps {
  participant: LocalLiveParticipant;
  isPinned: boolean;
  compact?: boolean;
  speakerDeviceId?: string;
  reactions: LocalFloatingReaction[];
  onTogglePin: (identity: string) => void;
}

export const LocalParticipantTile: React.FC<LocalParticipantTileProps> = React.memo(
  ({
    participant,
    isPinned,
    compact = false,
    speakerDeviceId,
    reactions,
    onTogglePin,
  }) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const audioRef = useRef<HTMLAudioElement | null>(null);

    useEffect(() => {
      const el = videoRef.current;
      if (!el) return;
      if (!participant.isCameraEnabled || !participant.cameraStream) {
        el.srcObject = null;
        return;
      }
      el.srcObject = participant.cameraStream;
      el.play().catch(() => undefined);
      return () => {
        el.srcObject = null;
      };
    }, [participant.cameraStream, participant.isCameraEnabled]);

    useEffect(() => {
      const el = audioRef.current;
      if (!el || participant.isLocal) return;
      if (!participant.audioStream) {
        el.srcObject = null;
        return;
      }
      el.srcObject = participant.audioStream;
      el.play().catch(() => undefined);
      return () => {
        el.srcObject = null;
      };
    }, [participant.audioStream, participant.isLocal]);

    useEffect(() => {
      if (participant.isLocal || !speakerDeviceId) return;
      const el = audioRef.current as
        | (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> })
        | null;
      if (el && typeof el.setSinkId === "function") {
        el.setSinkId(speakerDeviceId).catch(() => undefined);
      }
    }, [participant.isLocal, speakerDeviceId]);

    const tileReactions = reactions.filter((r) => r.senderId === participant.identity);

    const handleFullscreen = () => {
      const node = containerRef.current;
      if (!node) return;
      if (document.fullscreenElement === node) {
        document.exitFullscreen().catch(() => undefined);
      } else {
        node.requestFullscreen?.().catch(() => undefined);
      }
    };

    return (
      <div
        ref={containerRef}
        className={`group relative w-full h-full overflow-hidden rounded-2xl bg-slate-900 border transition-all flex items-center justify-center select-none ${
          participant.isSpeaking
            ? "border-blue-500 ring-2 ring-blue-500/45 shadow-lg shadow-blue-950/40"
            : participant.isHandRaised
              ? "border-amber-400/80 ring-1 ring-amber-400/35"
              : "border-slate-800 hover:border-slate-700"
        } ${compact ? "min-h-[112px]" : "min-h-[180px]"}`}
      >
        {participant.isCameraEnabled && participant.cameraStream ? (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`w-full h-full object-cover ${
              participant.isLocal ? "-scale-x-100" : ""
            }`}
          />
        ) : (
          <div className="flex flex-col items-center justify-center gap-2 p-4 text-center">
            <div
              className={`${
                compact ? "w-12 h-12 text-base" : "w-16 h-16 sm:w-20 sm:h-20 text-xl sm:text-2xl"
              } rounded-full bg-gradient-to-br ${getAvatarGradient(
                participant.identity
              )} text-white font-bold flex items-center justify-center shadow-lg ${
                participant.isSpeaking ? "scale-105 ring-4 ring-blue-500/35 transition" : ""
              }`}
            >
              {getInitials(participant.displayName)}
            </div>
            {!compact && (
              <p className="text-xs text-slate-400 font-medium">Kamera mati</p>
            )}
          </div>
        )}

        {/* Remote audio receiver */}
        {!participant.isLocal && <audio ref={audioRef} autoPlay playsInline />}

        {/* Top badges */}
        <div className="absolute top-2.5 left-2.5 right-2.5 flex items-start justify-between gap-2 pointer-events-none">
          <div className="flex flex-wrap items-center gap-1.5">
            {participant.isHandRaised && (
              <span className="px-2 py-0.5 rounded-full bg-amber-500 text-slate-950 text-[11px] font-bold inline-flex items-center gap-1 shadow">
                <Hand className="w-3 h-3" />
                <span>Angkat Tangan</span>
              </span>
            )}
            {participant.isScreenSharing && (
              <span className="px-2 py-0.5 rounded-full bg-blue-600 text-white text-[11px] font-semibold inline-flex items-center gap-1 shadow">
                <MonitorUp className="w-3 h-3" />
                <span>Share Screen</span>
              </span>
            )}
            {participant.isCameraEnabled && participant.bgPreset !== "none" && (
              <span className="px-2 py-0.5 rounded-full bg-slate-950/75 text-sky-300 border border-sky-400/30 text-[10px] font-semibold inline-flex items-center gap-1">
                <Sparkles className="w-2.5 h-2.5" />
                <span>BG</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 pointer-events-auto opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
            <button
              type="button"
              onClick={() => onTogglePin(participant.identity)}
              title={isPinned ? "Lepas Sematan" : "Sematkan ke Layar Utama"}
              className={`p-1.5 rounded-lg backdrop-blur-md border transition ${
                isPinned
                  ? "bg-blue-600 border-blue-400 text-white"
                  : "bg-slate-950/75 border-slate-700 text-slate-200 hover:bg-slate-800"
              }`}
            >
              {isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={handleFullscreen}
              title="Layar Penuh"
              className="p-1.5 rounded-lg bg-slate-950/75 border border-slate-700 text-slate-200 hover:bg-slate-800 backdrop-blur-md transition"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Floating tile reactions */}
        {tileReactions.length > 0 && (
          <div className="absolute bottom-12 right-3 flex flex-col items-end gap-1 pointer-events-none">
            {tileReactions.slice(-3).map((r) => (
              <div
                key={r.id}
                className="px-2.5 py-1 rounded-full bg-slate-950/85 border border-slate-700 text-sm shadow-lg animate-bounce"
              >
                {r.emoji}
              </div>
            ))}
          </div>
        )}

        {/* Bottom identity & mic bar */}
        <div className="absolute bottom-0 inset-x-0 px-3 py-2 bg-gradient-to-t from-slate-950/90 via-slate-950/55 to-transparent flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            {participant.participantRole === "host" && (
              <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            )}
            {participant.participantRole === "moderator" && (
              <Shield className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            )}
            <span className="text-xs font-semibold text-white truncate">
              {participant.displayName}
              {participant.isLocal ? " (Anda)" : ""}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!participant.isLocal && (
              <Wifi
                className={`w-3 h-3 ${
                  participant.connectionStatus === "connected"
                    ? "text-emerald-400"
                    : "text-amber-400 animate-pulse"
                }`}
              />
            )}
            <span
              className={`w-6 h-6 rounded-full flex items-center justify-center ${
                participant.isMicEnabled
                  ? participant.isSpeaking
                    ? "bg-blue-600 text-white"
                    : "bg-slate-800/90 text-emerald-400"
                  : "bg-rose-600/90 text-white"
              }`}
              title={participant.isMicEnabled ? "Mikrofon Aktif" : "Mikrofon Dibisukan"}
            >
              {participant.isMicEnabled ? (
                <Mic className="w-3 h-3" />
              ) : (
                <MicOff className="w-3 h-3" />
              )}
            </span>
          </div>
        </div>
      </div>
    );
  }
);
LocalParticipantTile.displayName = "LocalParticipantTile";

interface LocalScreenShareStageProps {
  presenterName: string;
  isLocalPresenter: boolean;
  stream: MediaStream;
  speakerDeviceId?: string;
}

export const LocalScreenShareStage: React.FC<LocalScreenShareStageProps> = React.memo(
  ({ presenterName, isLocalPresenter, stream, speakerDeviceId }) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const videoRef = useRef<HTMLVideoElement | null>(null);

    useEffect(() => {
      const el = videoRef.current;
      if (!el) return;
      el.srcObject = stream;
      el.play().catch(() => undefined);
      return () => {
        el.srcObject = null;
      };
    }, [stream]);

    useEffect(() => {
      if (isLocalPresenter || !speakerDeviceId) return;
      const el = videoRef.current as
        | (HTMLVideoElement & { setSinkId?: (id: string) => Promise<void> })
        | null;
      if (el && typeof el.setSinkId === "function") {
        el.setSinkId(speakerDeviceId).catch(() => undefined);
      }
    }, [isLocalPresenter, speakerDeviceId]);

    return (
      <div
        ref={containerRef}
        className="relative flex-1 min-h-[260px] rounded-2xl overflow-hidden bg-black border border-blue-500/50 shadow-2xl flex items-center justify-center"
      >
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted={isLocalPresenter}
          className="w-full h-full object-contain bg-black"
        />

        <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2 pointer-events-none">
          <div className="px-3 py-1.5 rounded-xl bg-slate-950/85 border border-slate-700 text-xs font-semibold text-white inline-flex items-center gap-2 backdrop-blur-md">
            <MonitorUp className="w-3.5 h-3.5 text-blue-400" />
            <span>{presenterName} sedang membagikan layar</span>
          </div>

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
            className="pointer-events-auto p-2 rounded-xl bg-slate-950/85 border border-slate-700 text-slate-200 hover:bg-slate-800 backdrop-blur-md transition"
            title="Layar Penuh Share Screen"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }
);
LocalScreenShareStage.displayName = "LocalScreenShareStage";

interface VirtualBackgroundPickerProps {
  selection: VirtualBackgroundSelection;
  dark?: boolean;
  onChange: (next: VirtualBackgroundSelection) => void;
}

export const VirtualBackgroundPicker: React.FC<VirtualBackgroundPickerProps> = ({
  selection,
  dark = false,
  onChange,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleCustomUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        onChange({ preset: "custom", customImageUrl: reader.result });
      }
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span
          className={`text-xs font-bold inline-flex items-center gap-1.5 ${
            dark ? "text-white" : "text-slate-800"
          }`}
        >
          <Sparkles className="w-3.5 h-3.5 text-blue-500" />
          Background Kamera Virtual
        </span>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 border transition ${
            dark
              ? "border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700"
              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          }`}
        >
          <ImagePlus className="w-3.5 h-3.5 text-blue-500" />
          <span>Upload Gambar</span>
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={handleCustomUpload}
        />
      </div>

      <div className="grid grid-cols-4 sm:grid-cols-4 gap-2">
        {CAMERA_BACKGROUND_PRESETS.map((preset) => {
          const active = selection.preset === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => onChange({ preset: preset.id as CameraBackgroundPresetId })}
              className={`rounded-xl p-1.5 border text-left transition ${
                active
                  ? "border-blue-500 ring-2 ring-blue-500/35 bg-blue-500/15"
                  : dark
                    ? "border-slate-700 bg-slate-900 hover:border-slate-500"
                    : "border-slate-200 bg-slate-50 hover:border-slate-300"
              }`}
            >
              <div className={`w-full h-8 rounded-lg border ${preset.swatchClass}`} />
              <div
                className={`text-[10px] font-semibold mt-1 truncate text-center ${
                  dark ? "text-slate-200" : "text-slate-700"
                }`}
              >
                {preset.label}
              </div>
            </button>
          );
        })}

        {selection.customImageUrl && (
          <button
            type="button"
            onClick={() =>
              onChange({ preset: "custom", customImageUrl: selection.customImageUrl })
            }
            className={`rounded-xl p-1.5 border text-left transition ${
              selection.preset === "custom"
                ? "border-blue-500 ring-2 ring-blue-500/35 bg-blue-500/15"
                : dark
                  ? "border-slate-700 bg-slate-900"
                  : "border-slate-200 bg-slate-50"
            }`}
          >
            <img
              src={selection.customImageUrl}
              alt="Custom BG"
              className="w-full h-8 rounded-lg object-cover border border-slate-500/40"
            />
            <div
              className={`text-[10px] font-semibold mt-1 truncate text-center ${
                dark ? "text-slate-200" : "text-slate-700"
              }`}
            >
              Kustom
            </div>
          </button>
        )}
      </div>
    </div>
  );
};
