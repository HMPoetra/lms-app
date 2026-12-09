"use client";

import React, { useEffect, useState } from "react";
import { ConnectionState } from "livekit-client";
import {
  Clock,
  Copy,
  Lock,
  ShieldCheck,
  Users,
  Wifi,
  WifiOff,
} from "lucide-react";
import type { VirtualRoomDTO } from "@/lib/meeting-types";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";

interface MeetingHeaderProps {
  room: VirtualRoomDTO;
  connectionState: ConnectionState;
  isBrowserOffline: boolean;
  liveParticipantCount: number;
  waitingCount: number;
  onCopyInvite: () => void;
  onOpenWaitingRoom: () => void;
}

function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const mm = String(mins).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");
  return hrs > 0 ? `${String(hrs).padStart(2, "0")}:${mm}:${ss}` : `${mm}:${ss}`;
}

export const MeetingHeader: React.FC<MeetingHeaderProps> = ({
  room,
  connectionState,
  isBrowserOffline,
  liveParticipantCount,
  waitingCount,
  onCopyInvite,
  onOpenWaitingRoom,
}) => {
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    const baseMs = room.startedAt ? Date.parse(room.startedAt) : Date.now();
    const update = () => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - baseMs) / 1000)));
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [room.startedAt]);

  const statusMeta = isBrowserOffline
    ? {
        label: "Offline",
        className: "bg-rose-500/20 border-rose-500/40 text-rose-300",
        icon: <WifiOff className="w-3.5 h-3.5" />,
      }
    : connectionState === ConnectionState.Connected
      ? {
          label: "Terhubung",
          className: "bg-emerald-500/15 border-emerald-500/35 text-emerald-300",
          icon: <Wifi className="w-3.5 h-3.5" />,
        }
      : connectionState === ConnectionState.Reconnecting ||
          connectionState === ConnectionState.SignalReconnecting
        ? {
            label: "Menghubungkan ulang...",
            className: "bg-amber-500/20 border-amber-500/40 text-amber-300 animate-pulse",
            icon: <Wifi className="w-3.5 h-3.5" />,
          }
        : connectionState === ConnectionState.Connecting
          ? {
              label: "Menghubungkan...",
              className: "bg-blue-500/20 border-blue-500/40 text-blue-300",
              icon: <Wifi className="w-3.5 h-3.5" />,
            }
          : {
              label: "Terputus",
              className: "bg-rose-500/20 border-rose-500/40 text-rose-300",
              icon: <WifiOff className="w-3.5 h-3.5" />,
            };

  return (
    <header className="shrink-0 h-14 px-3 sm:px-5 bg-slate-950/90 backdrop-blur-md border-b border-slate-800/90 flex items-center justify-between gap-3 z-20">
      {/* Left: Room Name & Code */}
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-8 h-8 rounded-xl bg-blue-600/20 border border-blue-500/40 p-1 flex items-center justify-center shrink-0">
          <img
            src="/logo.png"
            alt="MEGAVISION"
            className="w-full h-full object-contain"
          />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-xs sm:text-sm font-bold text-white truncate max-w-[160px] sm:max-w-[280px] md:max-w-md">
              {room.roomName}
            </h1>
            {room.isLocked && (
              <span
                title="Ruangan Terkunci"
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-300 text-[10px] font-semibold shrink-0"
              >
                <Lock className="w-2.5 h-2.5" />
                <span className="hidden md:inline">Terkunci</span>
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 text-[11px] text-slate-400">
            <button
              type="button"
              onClick={onCopyInvite}
              className="inline-flex items-center gap-1 font-mono text-slate-300 hover:text-blue-400 transition"
              title="Salin Link Meeting"
            >
              <span>{room.roomCode}</span>
              <Copy className="w-3 h-3" />
            </button>
            <span className="hidden sm:inline text-slate-600">•</span>
            <span className="hidden sm:inline-flex items-center gap-1 tabular-nums text-slate-300">
              <Clock className="w-3 h-3 text-slate-400" />
              {formatDuration(elapsedSec)}
            </span>
          </div>
        </div>
      </div>

      {/* Right: Language Switcher, Waiting Alert, Connection Status, Participant Count */}
      <div className="flex items-center gap-2 shrink-0">
        <LanguageSwitcher compact dark />
        {room.canModerate && waitingCount > 0 && (
          <button
            type="button"
            onClick={onOpenWaitingRoom}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-bold shadow animate-pulse transition"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{waitingCount} Menunggu</span>
          </button>
        )}

        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-semibold ${statusMeta.className}`}
        >
          {statusMeta.icon}
          <span className="hidden sm:inline">{statusMeta.label}</span>
        </span>

        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-800/90 border border-slate-700 text-slate-200 text-[11px] font-semibold tabular-nums">
          <Users className="w-3.5 h-3.5 text-blue-400" />
          <span>{liveParticipantCount}</span>
        </span>
      </div>
    </header>
  );
};
