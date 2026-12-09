"use client";

import React, { useEffect, useRef } from "react";
import { ConnectionQuality } from "livekit-client";
import {
  Crown,
  Hand,
  Maximize2,
  Mic,
  MicOff,
  MonitorUp,
  Pin,
  PinOff,
  Shield,
  Signal,
  SignalHigh,
  SignalLow,
  SignalZero,
} from "lucide-react";
import { getAvatarGradient, getInitials } from "@/lib/meeting-types";
import type { FloatingReactionItem, LiveParticipantView } from "./types";

interface ParticipantTileProps {
  participant: LiveParticipantView;
  isPinned: boolean;
  compact?: boolean;
  speakerDeviceId?: string;
  reactions: FloatingReactionItem[];
  onTogglePin: (identity: string) => void;
}

function renderQualityIcon(quality: ConnectionQuality) {
  if (quality === ConnectionQuality.Excellent) {
    return (
      <span title="Koneksi Sangat Baik" className="text-emerald-400">
        <SignalHigh className="w-3.5 h-3.5" />
      </span>
    );
  }
  if (quality === ConnectionQuality.Good) {
    return (
      <span title="Koneksi Baik" className="text-sky-400">
        <Signal className="w-3.5 h-3.5" />
      </span>
    );
  }
  if (quality === ConnectionQuality.Poor) {
    return (
      <span title="Koneksi Lemah" className="text-amber-400">
        <SignalLow className="w-3.5 h-3.5" />
      </span>
    );
  }
  if (quality === ConnectionQuality.Lost) {
    return (
      <span title="Koneksi Terputus" className="text-rose-400">
        <SignalZero className="w-3.5 h-3.5" />
      </span>
    );
  }
  return null;
}

export const ParticipantTile: React.FC<ParticipantTileProps> = React.memo(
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

    // Attach / detach camera video track cleanly
    useEffect(() => {
      const el = videoRef.current;
      const track = participant.cameraTrack;
      if (!el || !track || !participant.isCameraEnabled) {
        if (el) el.srcObject = null;
        return;
      }
      track.attach(el);
      return () => {
        track.detach(el);
      };
    }, [participant.cameraTrack, participant.isCameraEnabled]);

    // Attach / detach remote audio track (never attach local mic to prevent echo)
    useEffect(() => {
      if (participant.isLocal) return;
      const el = audioRef.current;
      const track = participant.microphoneTrack;
      if (!el || !track) return;
      track.attach(el);
      return () => {
        track.detach(el);
      };
    }, [participant.isLocal, participant.microphoneTrack]);

    // Apply speaker output device when browser supports setSinkId
    useEffect(() => {
      if (participant.isLocal || !speakerDeviceId) return;
      const el = audioRef.current as
        | (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> })
        | null;
      if (el && typeof el.setSinkId === "function") {
        el.setSinkId(speakerDeviceId).catch(() => undefined);
      }
    }, [participant.isLocal, speakerDeviceId]);

    const handleFullscreen = () => {
      const node = containerRef.current;
      if (!node) return;
      if (document.fullscreenElement === node) {
        document.exitFullscreen().catch(() => undefined);
      } else {
        node.requestFullscreen?.().catch(() => undefined);
      }
    };

    const showVideo = Boolean(participant.cameraTrack && participant.isCameraEnabled);

    return (
      <div
        ref={containerRef}
        className={`group relative w-full h-full min-h-[140px] rounded-2xl overflow-hidden bg-slate-900 border transition-all duration-200 select-none ${
          participant.isSpeaking
            ? "border-blue-500 ring-2 ring-blue-500/70 shadow-[0_0_24px_rgba(37,99,235,0.28)]"
            : isPinned
              ? "border-sky-400/70 ring-1 ring-sky-400/50"
              : "border-slate-800 hover:border-slate-700"
        }`}
      >
        {/* Remote Audio Sink */}
        {!participant.isLocal && <audio ref={audioRef} autoPlay playsInline />}

        {/* Live Video Stream */}
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`w-full h-full object-cover ${
            participant.isLocal ? "-scale-x-100" : ""
          } ${showVideo ? "block" : "hidden"}`}
        />

        {/* Camera Disabled Placeholder */}
        {!showVideo && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-gradient-to-b from-slate-800/80 to-slate-950 p-3">
            <div
              className={`${
                compact ? "w-12 h-12 text-base" : "w-20 h-20 text-2xl"
              } rounded-full bg-gradient-to-br ${getAvatarGradient(
                participant.identity
              )} text-white font-bold flex items-center justify-center shadow-lg transition-transform ${
                participant.isSpeaking ? "scale-105 ring-4 ring-blue-500/40" : ""
              }`}
            >
              {getInitials(participant.displayName)}
            </div>
            {!compact && (
              <div className="mt-2.5 text-xs font-medium text-slate-300 truncate max-w-[85%]">
                {participant.displayName}
              </div>
            )}
          </div>
        )}

        {/* Floating Reaction Animations */}
        {reactions.length > 0 && (
          <div className="pointer-events-none absolute inset-x-0 bottom-12 flex flex-col items-center gap-1 z-20">
            {reactions.slice(-3).map((rx) => (
              <div
                key={rx.id}
                className="animate-bounce px-3 py-1 rounded-full bg-slate-950/80 backdrop-blur-md border border-white/15 text-white text-sm font-semibold shadow-xl flex items-center gap-1.5"
              >
                <span className="text-xl leading-none">{rx.emoji}</span>
                <span className="text-[11px] text-slate-200">{rx.label}</span>
              </div>
            ))}
          </div>
        )}

        {/* Top-left Status Badges */}
        <div className="absolute top-2.5 left-2.5 flex flex-wrap items-center gap-1.5 z-10">
          {participant.isHandRaised && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500 text-slate-950 text-[10px] font-bold shadow">
              <Hand className="w-3 h-3" />
              {!compact && <span>Angkat Tangan</span>}
            </span>
          )}
          {participant.isScreenSharing && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-600 text-white text-[10px] font-semibold shadow">
              <MonitorUp className="w-3 h-3" />
              {!compact && <span>Berbagi Layar</span>}
            </span>
          )}
        </div>

        {/* Top-right Action Controls (Pin & Fullscreen) */}
        <div className="absolute top-2.5 right-2.5 flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity z-10">
          <button
            type="button"
            onClick={() => onTogglePin(participant.identity)}
            title={isPinned ? "Lepas Pin Peserta" : "Pin Peserta"}
            className={`p-1.5 rounded-lg backdrop-blur-md border transition ${
              isPinned
                ? "bg-blue-600 border-blue-500 text-white"
                : "bg-slate-950/70 hover:bg-slate-900 border-white/10 text-slate-200"
            }`}
          >
            {isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={handleFullscreen}
            title="Layar Penuh"
            className="p-1.5 rounded-lg bg-slate-950/70 hover:bg-slate-900 backdrop-blur-md border border-white/10 text-slate-200 transition"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Bottom Identity & Audio Bar */}
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/90 via-slate-950/50 to-transparent px-2.5 py-2 flex items-center justify-between gap-2 z-10">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className={`p-1 rounded-full shrink-0 ${
                participant.isMicEnabled
                  ? participant.isSpeaking
                    ? "bg-blue-600 text-white"
                    : "bg-slate-900/80 text-emerald-400"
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

            <span className="text-xs font-semibold text-white truncate drop-shadow">
              {participant.displayName}
              {participant.isLocal ? " (Anda)" : ""}
            </span>

            {participant.participantRole === "host" && (
              <span
                title="Host Ruangan"
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-300 text-[9px] font-bold shrink-0"
              >
                <Crown className="w-2.5 h-2.5" />
                {!compact && "Host"}
              </span>
            )}
            {participant.participantRole === "moderator" && (
              <span
                title="Moderator"
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/40 text-sky-300 text-[9px] font-bold shrink-0"
              >
                <Shield className="w-2.5 h-2.5" />
                {!compact && "Mod"}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {renderQualityIcon(participant.connectionQuality)}
          </div>
        </div>
      </div>
    );
  }
);

ParticipantTile.displayName = "ParticipantTile";
