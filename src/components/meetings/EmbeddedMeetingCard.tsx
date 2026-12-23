"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { OpenBookAnimation } from "@/components/loading";
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  Copy,
  ExternalLink,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldCheck,
  Users,
  Video,
} from "lucide-react";
import { useFeedback } from "@/context/FeedbackContext";
import {
  extractRoomCodeFromInput,
  VirtualRoomDTO,
} from "@/lib/meeting-types";
import { buildMeetingInviteUrl } from "@/lib/meeting-client-prefs";

interface EmbeddedMeetingCardProps {
  url: string;
  title?: string;
}

export function detectInternalMeetingCode(url: string): string | null {
  const trimmed = (url || "").trim();
  if (!trimmed) return null;
  if (/\/meetings\/([A-Za-z0-9-]+)(?:\/live)?/i.test(trimmed)) {
    const code = extractRoomCodeFromInput(trimmed);
    return code || null;
  }
  if (/^MV-[A-Z0-9]{4}-[A-Z0-9]{4}$/i.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  return null;
}

export const EmbeddedMeetingCard: React.FC<EmbeddedMeetingCardProps> = ({
  url,
  title = "Sesi Kelas Online",
}) => {
  const { notify } = useFeedback();
  const roomCode = detectInternalMeetingCode(url);

  const [room, setRoom] = useState<VirtualRoomDTO | null>(null);
  const [loading, setLoading] = useState(Boolean(roomCode));
  const [error, setError] = useState<string | null>(null);

  const loadRoom = useCallback(async () => {
    if (!roomCode) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/meetings/${encodeURIComponent(roomCode)}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setRoom(null);
        setError(data.error || "Ruang Kelas Online tidak ditemukan atau tidak tersedia.");
        return;
      }
      setRoom(data.room);
    } catch {
      setError("Gagal memuat status ruang Kelas Online.");
    } finally {
      setLoading(false);
    }
  }, [roomCode]);

  useEffect(() => {
    loadRoom();
  }, [loadRoom]);

  const handleCopy = async () => {
    if (!roomCode) return;
    try {
      await navigator.clipboard.writeText(buildMeetingInviteUrl(roomCode));
      notify({
        type: "success",
        title: "Tautan Disalin",
        message: `Link meeting ${roomCode} berhasil disalin.`,
        category: "Meeting",
      });
    } catch {
      notify({
        type: "warning",
        title: "Salin Manual",
        message: `Kode ruangan: ${roomCode}`,
        category: "Meeting",
      });
    }
  };

  // External meeting URL fallback (e.g. Zoom / Google Meet link if trainer pastes external URL)
  if (!roomCode) {
    const cleanExternal = (url || "").trim();
    const isHttp = /^https?:\/\//i.test(cleanExternal);
    return (
      <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-sm">
            <Video className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-bold">
              Sesi Kelas Online
            </span>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">{title}</h3>
            {cleanExternal && (
              <p className="text-[11px] font-mono text-slate-500 break-all">
                {cleanExternal}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isHttp ? (
            <a
              href={cleanExternal}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Buka Tautan Kelas Online</span>
            </a>
          ) : (
            <Link
              href="/meetings"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm transition"
            >
              <Video className="w-3.5 h-3.5" />
              <span>Buka Daftar Kelas Online</span>
            </Link>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900 text-white p-5 sm:p-6 space-y-4 shadow-md">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 flex items-center justify-center shrink-0">
            <Video className="w-5 h-5" />
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-lg bg-blue-500/20 border border-blue-400/40 text-blue-200">
                {roomCode}
              </span>
              {room ? (
                room.roomStatus === "active" ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-[10px] font-bold">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    Sedang Live
                  </span>
                ) : room.roomStatus === "scheduled" ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-sky-500/20 border border-sky-400/40 text-sky-200 text-[10px] font-bold">
                    <CalendarClock className="w-3 h-3" />
                    Terjadwal / Siap Dimulai
                  </span>
                ) : (
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-slate-700 text-slate-300 text-[10px] font-bold">
                    Sesi Berakhir
                  </span>
                )
              ) : null}
            </div>

            <h3 className="text-base sm:text-lg font-bold text-white leading-snug">
              {room?.roomName || title}
            </h3>
            {room?.roomDescription && (
              <p className="text-xs text-slate-300 leading-relaxed">
                {room.roomDescription}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={loadRoom}
          disabled={loading}
          title="Perbarui status ruang"
          className="p-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-slate-200 transition disabled:opacity-50"
        >
          {loading ? (
            <OpenBookAnimation size="xs" tone="dark" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" />
          )}
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-amber-400/40 bg-amber-500/15 px-3.5 py-2.5 text-xs text-amber-200 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
          <span>{error}</span>
        </div>
      )}

      {room && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-slate-300 pt-1 border-t border-white/10">
          <span className="inline-flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-blue-400" />
            <span>
              <strong className="text-white tabular-nums">{room.activeParticipantCount}</strong>/
              {room.maxParticipants} peserta online
            </span>
          </span>
          <span>
            Host: <strong className="text-white">{room.hostName}</strong>
          </span>
          {room.hasPassword && (
            <span className="inline-flex items-center gap-1 text-amber-300 font-medium">
              <KeyRound className="w-3 h-3" /> Berpassword
            </span>
          )}
          {room.waitingRoomEnabled && (
            <span className="inline-flex items-center gap-1 text-sky-300 font-medium">
              <ShieldCheck className="w-3 h-3" /> Waiting Room
            </span>
          )}
          {room.isLocked && (
            <span className="inline-flex items-center gap-1 text-rose-300 font-medium">
              <Lock className="w-3 h-3" /> Terkunci
            </span>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2.5 pt-1">
        {room?.roomStatus === "ended" || (room?.isLocked && !room?.canModerate) ? (
          <span className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-rose-300 text-xs font-semibold">
            <Lock className="w-3.5 h-3.5" />
            {room?.roomStatus === "ended"
              ? "Sesi Kelas Online telah berakhir & terkunci"
              : "Sesi Kelas Online sedang terkunci"}
          </span>
        ) : (
          <a
            href={
              roomCode.startsWith("LCL-")
                ? `/kelas-online-local/${encodeURIComponent(roomCode)}?tab=meeting`
                : `/meetings/${encodeURIComponent(roomCode)}?tab=meeting`
            }
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs sm:text-sm font-bold shadow-lg shadow-emerald-950/40 transition"
          >
            <Video className="w-4 h-4" />
            <span>Masuk Pre-Join Lobby &amp; Gabung Sesi</span>
            <ArrowRight className="w-4 h-4" />
          </a>
        )}

        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-semibold transition"
        >
          <Copy className="w-3.5 h-3.5" />
          <span>Salin Link</span>
        </button>
      </div>
    </div>
  );
};
