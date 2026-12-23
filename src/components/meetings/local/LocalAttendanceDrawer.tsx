"use client";

import React, { useCallback, useEffect, useState } from "react";
import { OpenBookAnimation } from "@/components/loading";
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  LogIn,
  LogOut,
  Radio,
  RefreshCw,
  UserCheck,
} from "lucide-react";
import {
  formatDurationCompact,
  formatDurationHuman,
  MeetingParticipantAttendanceDTO,
  MeetingSessionDetailDTO,
} from "@/lib/meeting-types";

interface LocalAttendanceDrawerProps {
  roomCode: string;
  compact?: boolean;
  dark?: boolean;
}

function fmtClock(iso: string | null): string {
  if (!iso) return "-";
  try {
    return new Intl.DateTimeFormat("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function fmtFull(iso: string | null): string {
  if (!iso) return "-";
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export const LocalAttendanceDrawer: React.FC<LocalAttendanceDrawerProps> = ({
  roomCode,
  compact = false,
  dark = false,
}) => {
  const [detail, setDetail] = useState<MeetingSessionDetailDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<"attendance" | "logs">("attendance");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());

  const fetchAttendance = useCallback(async () => {
    if (!roomCode) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/meetings/${encodeURIComponent(roomCode)}/attendance`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "Gagal memuat data absensi.");
        return;
      }
      setDetail(data.detail as MeetingSessionDetailDTO);
      setNowMs(Date.now());
    } catch {
      setError("Kesalahan jaringan memuat absensi.");
    } finally {
      setLoading(false);
    }
  }, [roomCode]);

  useEffect(() => {
    void fetchAttendance();
  }, [fetchAttendance]);

  useEffect(() => {
    if (!detail?.timing.isOngoing) return;
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    const p = window.setInterval(() => {
      void fetchAttendance();
    }, 15_000);
    return () => {
      window.clearInterval(t);
      window.clearInterval(p);
    };
  }, [detail?.timing.isOngoing, fetchAttendance]);

  const liveClassSeconds = (() => {
    if (!detail?.timing.classStartAt) return 0;
    if (!detail.timing.isOngoing) return detail.timing.classDurationSeconds;
    const s = Date.parse(detail.timing.classStartAt);
    return Number.isFinite(s) ? Math.max(0, Math.round((nowMs - s) / 1000)) : 0;
  })();

  const liveUserSeconds = (p: MeetingParticipantAttendanceDTO) => {
    if (!detail?.timing.isOngoing || !p.isCurrentlyInside) return p.totalDurationSeconds;
    const genMs = Date.parse(detail.generatedAt);
    const extra = Number.isFinite(genMs) ? Math.max(0, Math.round((nowMs - genMs) / 1000)) : 0;
    return p.totalDurationSeconds + extra;
  };

  const handleExportCsv = () => {
    if (!detail) return;
    const esc = (v: string | number | null | undefined) => {
      const s = String(v ?? "");
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const headers = [
      "Kode Kelas",
      "Nama Kelas",
      "Jam Mulai Kelas",
      "Jam Selesai Kelas",
      "Nama Peserta",
      "Peran",
      "Status",
      "Jam Pertama Masuk",
      "Jam Keluar Terakhir",
      "Keterlambatan (Detik)",
      "Total Sesi",
      "Total Durasi",
      "Total Detik",
      "Kehadiran %",
    ];
    const rows = detail.attendance.map((p) => {
      const sec = liveUserSeconds(p);
      const pct = liveClassSeconds > 0 ? Math.min(100, Math.round((sec / liveClassSeconds) * 100)) : p.attendancePercent;
      return [
        detail.room.roomCode,
        detail.room.roomName,
        fmtFull(detail.timing.classStartAt),
        detail.timing.isOngoing ? "Sedang Berlangsung" : fmtFull(detail.timing.classEndAt),
        p.fullName,
        p.participantRole,
        p.isCurrentlyInside ? "Masih di kelas" : "Sudah keluar",
        fmtFull(p.firstJoinedAt),
        p.isCurrentlyInside ? "Masih di kelas" : fmtFull(p.lastLeftAt),
        p.lateSecondsFromStart ?? 0,
        p.joinCount,
        formatDurationHuman(sec),
        sec,
        `${pct}%`,
      ]
        .map(esc)
        .join(",");
    });
    const csv = "\uFEFF" + [headers.map(esc).join(","), ...rows].join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `absen-kelas-local-${detail.room.roomCode}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  if (loading && !detail) {
    return (
      <div className={`p-6 text-center text-xs ${dark ? "text-slate-400" : "text-slate-500"}`}>
        Memuat data absensi otomatis & log keluar/masuk...
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className={`p-4 text-xs ${dark ? "text-rose-300" : "text-rose-600"} space-y-2`}>
        <p>{error || "Data absensi belum tersedia."}</p>
        <button
          type="button"
          onClick={() => void fetchAttendance()}
          className="px-3 py-1.5 rounded-lg bg-blue-600 text-white font-semibold"
        >
          Coba Lagi
        </button>
      </div>
    );
  }

  const cardBg = dark ? "bg-[#071516]/85 border-[#173a3d] text-teal-50" : "bg-slate-50 border-slate-200 text-slate-900";
  const muted = dark ? "text-teal-200/70" : "text-slate-500";

  return (
    <div className="space-y-3">
      {/* Header bar with timing & CSV */}
      <div className={`rounded-xl border p-3 space-y-2 ${cardBg}`}>
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className={`text-[10px] font-bold uppercase tracking-wider ${muted}`}>
              Absensi & Lama Sesi Otomatis
            </p>
            <p className="text-sm font-extrabold tabular-nums">
              {detail.timing.classStartAt ? formatDurationHuman(liveClassSeconds) : "Belum dimulai"}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void fetchAttendance()}
              title="Segarkan Absen"
              className={`p-1.5 rounded-lg border transition ${
                dark
                  ? "border-slate-700 hover:bg-slate-800 text-slate-300"
                  : "border-slate-200 hover:bg-white text-slate-600"
              }`}
            >
              {loading ? (
                <OpenBookAnimation size="xs" tone={dark ? "dark" : "light"} />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
            </button>
            {detail.attendance.length > 0 && (
              <button
                type="button"
                onClick={handleExportCsv}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center gap-1"
              >
                <Download className="w-3 h-3" />
                <span>CSV</span>
              </button>
            )}
          </div>
        </div>

        <div className={`grid grid-cols-2 gap-2 text-[11px] pt-2 border-t ${dark ? "border-[#173a3d]" : "border-slate-200"}`}>
          <div>
            <span className={muted}>Mulai: </span>
            <strong className="tabular-nums">{fmtClock(detail.timing.classStartAt)}</strong>
          </div>
          <div>
            <span className={muted}>Peserta Hadir: </span>
            <strong className="tabular-nums">{detail.summary.totalParticipantsEntered} org</strong>
          </div>
        </div>
      </div>

      {/* Sub-tabs: Daftar Absen vs Log Keluar/Masuk */}
      <div
        className={`grid grid-cols-2 gap-1 p-1 rounded-xl border ${
          dark ? "bg-[#071314] border-[#173a3d]" : "bg-slate-100 border-slate-200"
        }`}
      >
        <button
          type="button"
          onClick={() => setSubTab("attendance")}
          className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition ${
            subTab === "attendance"
              ? "bg-teal-600 text-white"
              : dark
                ? "text-teal-200/70 hover:text-white"
                : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <UserCheck className="w-3.5 h-3.5" />
          <span>Absensi ({detail.attendance.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab("logs")}
          className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition ${
            subTab === "logs"
              ? "bg-teal-600 text-white"
              : dark
                ? "text-teal-200/70 hover:text-white"
                : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <Activity className="w-3.5 h-3.5" />
          <span>Log Keluar/Masuk ({detail.timeline.length})</span>
        </button>
      </div>

      {subTab === "attendance" ? (
        detail.attendance.length === 0 ? (
          <div className={`rounded-xl border border-dashed p-6 text-center text-xs ${cardBg}`}>
            Belum ada peserta yang tercatat masuk di sesi ini.
          </div>
        ) : (
          <div className={`space-y-2 ${compact ? "max-h-[380px] overflow-y-auto pr-1" : ""}`}>
            {detail.attendance.map((p) => {
              const sec = liveUserSeconds(p);
              const pct =
                liveClassSeconds > 0
                  ? Math.min(100, Math.round((sec / liveClassSeconds) * 100))
                  : p.attendancePercent;
              const isExp = Boolean(expanded[p.userId]);
              return (
                <div key={p.userId} className={`rounded-xl border p-2.5 space-y-2 text-xs ${cardBg}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold truncate">{p.fullName}</p>
                      <div className={`flex flex-wrap items-center gap-2 text-[11px] ${muted}`}>
                        <span className="tabular-nums">Masuk: {fmtClock(p.firstJoinedAt)}</span>
                        <span>•</span>
                        <span>
                          {p.isCurrentlyInside ? (
                            <span className="text-emerald-500 font-semibold inline-flex items-center gap-1">
                              <Radio className="w-2.5 h-2.5 animate-pulse" /> Aktif
                            </span>
                          ) : (
                            `Keluar: ${fmtClock(p.lastLeftAt)}`
                          )}
                        </span>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="font-bold tabular-nums">{formatDurationCompact(sec)}</p>
                      <p className={`text-[10px] tabular-nums ${muted}`}>
                        {pct}% • {p.joinCount}x masuk
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                        p.lateSecondsFromStart === 0
                          ? "bg-emerald-500/15 text-emerald-500"
                          : "bg-amber-500/15 text-amber-500"
                      }`}
                    >
                      {p.lateSecondsFromStart === 0
                        ? "Tepat waktu"
                        : `Terlambat ${formatDurationCompact(p.lateSecondsFromStart || 0)}`}
                    </span>

                    <button
                      type="button"
                      onClick={() =>
                        setExpanded((prev) => ({ ...prev, [p.userId]: !prev[p.userId] }))
                      }
                      className={`text-[11px] font-semibold inline-flex items-center gap-1 ${muted} hover:text-blue-500`}
                    >
                      <span>Rincian</span>
                      {isExp ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                    </button>
                  </div>

                  {isExp && (
                    <div className={`pt-2 border-t space-y-1 text-[11px] ${dark ? "border-slate-800" : "border-slate-200"}`}>
                      {p.sessions.map((iv, idx) => (
                        <div key={idx} className="flex items-center justify-between gap-2 tabular-nums">
                          <span className={muted}>
                            #{idx + 1}: {fmtClock(iv.joinedAt)} → {iv.leftAt ? fmtClock(iv.leftAt) : "Sekarang"}
                          </span>
                          <span className="font-semibold">{formatDurationCompact(iv.durationSeconds)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : (
        <div className={`space-y-1.5 ${compact ? "max-h-[380px] overflow-y-auto pr-1" : ""}`}>
          {detail.timeline.length === 0 ? (
            <div className={`rounded-xl border border-dashed p-6 text-center text-xs ${cardBg}`}>
              <Clock className="w-6 h-6 mx-auto mb-1 opacity-40" />
              Belum ada log aktivitas keluar/masuk.
            </div>
          ) : (
            detail.timeline.map((ev) => {
              const isJoin = ev.eventType === "participant_joined";
              const isLeave =
                ev.eventType === "participant_left" || ev.eventType === "participant_removed";
              return (
                <div key={ev.id} className={`rounded-xl border px-3 py-2 text-xs flex items-start justify-between gap-2 ${cardBg}`}>
                  <div className="flex items-start gap-2 min-w-0">
                    <span
                      className={`mt-0.5 w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                        isJoin
                          ? "bg-emerald-500/15 text-emerald-500"
                          : isLeave
                            ? "bg-rose-500/15 text-rose-500"
                            : "bg-blue-500/15 text-blue-500"
                      }`}
                    >
                      {isJoin ? (
                        <LogIn className="w-3 h-3" />
                      ) : isLeave ? (
                        <LogOut className="w-3 h-3" />
                      ) : (
                        <Activity className="w-3 h-3" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="font-semibold">{ev.label}</p>
                      <p className={`text-[11px] ${muted}`}>{ev.detail}</p>
                    </div>
                  </div>
                  <span className={`text-[10px] tabular-nums shrink-0 ${muted}`}>
                    {fmtClock(ev.createdAt)}
                  </span>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
