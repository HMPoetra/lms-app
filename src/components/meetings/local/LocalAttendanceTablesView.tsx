"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ContentLoading, OpenBookAnimation } from "@/components/loading";
import {
  Activity,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Crown,
  Download,
  History,
  LogIn,
  LogOut,
  Radio,
  RefreshCw,
  Search,
  Shield,
  Users,
  Video,
} from "lucide-react";
import {
  formatDurationCompact,
  formatDurationHuman,
  MeetingSessionDetailDTO,
} from "@/lib/meeting-types";

interface LocalAttendanceTablesViewProps {
  roomCode: string;
  embedded?: boolean;
}

function formatDateTimeId(iso: string | null): string {
  if (!iso) return "-";
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatTimeOnlyId(iso: string | null): string {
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

function translateStatusLabel(status: string, isInside: boolean): string {
  if (isInside) return "Di Dalam Kelas";
  if (status === "removed") return "Dikeluarkan Host/Mod";
  if (status === "left") return "Sudah Keluar";
  if (status === "waiting") return "Waiting Room";
  return status || "Keluar";
}

function csvEscapeCell(value: unknown): string {
  const s = String(value ?? "");
  return `"${s.replace(/"/g, '""')}"`;
}

export const LocalAttendanceTablesView: React.FC<LocalAttendanceTablesViewProps> = ({
  roomCode,
  embedded = false,
}) => {
  const [detail, setDetail] = useState<MeetingSessionDetailDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "inside" | "left" | "removed">("all");
  const [intervalFilterUser, setIntervalFilterUser] = useState<string>("all");

  const loadDetail = useCallback(async () => {
    if (!roomCode) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/meetings/${encodeURIComponent(roomCode)}/attendance`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "Gagal memuat data absensi Kelas Online Local.");
        return;
      }
      setDetail(data.detail as MeetingSessionDetailDTO);
    } catch {
      setError("Kesalahan jaringan saat memuat data absensi otomatis.");
    } finally {
      setLoading(false);
    }
  }, [roomCode]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const filteredAttendance = useMemo(() => {
    if (!detail) return [];
    const q = searchQuery.trim().toLowerCase();
    return detail.attendance.filter((row) => {
      if (statusFilter === "inside" && !row.isCurrentlyInside) return false;
      if (statusFilter === "left" && (row.isCurrentlyInside || row.currentStatus === "removed")) {
        return false;
      }
      if (statusFilter === "removed" && row.currentStatus !== "removed") return false;
      if (!q) return true;
      return (
        row.fullName.toLowerCase().includes(q) ||
        row.displayName.toLowerCase().includes(q) ||
        row.email.toLowerCase().includes(q) ||
        (row.department || "").toLowerCase().includes(q) ||
        (row.jobLevelName || "").toLowerCase().includes(q)
      );
    });
  }, [detail, searchQuery, statusFilter]);

  const flattenedIntervals = useMemo(() => {
    if (!detail) return [];
    const rows: Array<{
      userId: string;
      fullName: string;
      displayName: string;
      email: string;
      department?: string;
      participantRole: string;
      intervalIndex: number;
      joinedAt: string;
      leftAt: string | null;
      durationSeconds: number;
      isOngoing: boolean;
      endedByRoomClose?: boolean;
      wasRemoved?: boolean;
    }> = [];

    for (const p of detail.attendance) {
      if (intervalFilterUser !== "all" && p.userId !== intervalFilterUser) continue;
      p.sessions.forEach((iv, idx) => {
        rows.push({
          userId: p.userId,
          fullName: p.fullName,
          displayName: p.displayName,
          email: p.email,
          department: p.department,
          participantRole: p.participantRole,
          intervalIndex: idx + 1,
          joinedAt: iv.joinedAt,
          leftAt: iv.leftAt,
          durationSeconds: iv.durationSeconds,
          isOngoing: iv.isOngoing,
          endedByRoomClose: iv.endedByRoomClose,
          wasRemoved: iv.wasRemoved,
        });
      });
    }

    return rows.sort((a, b) => a.joinedAt.localeCompare(b.joinedAt));
  }, [detail, intervalFilterUser]);

  const handleExportCsv = () => {
    if (!detail) return;
    const header = [
      "Kode Ruangan",
      "Nama Kelas",
      "Nama Lengkap",
      "Nama Tampilan",
      "Email",
      "Department",
      "Job Level",
      "Peran",
      "Status",
      "Pertama Masuk",
      "Keluar Terakhir",
      "Keterlambatan (Detik)",
      "Frekuensi Masuk",
      "Total Durasi (Detik)",
      "Total Durasi (Format)",
      "Persentase Kehadiran (%)",
    ];
    const lines = [
      header.map(csvEscapeCell).join(","),
      ...detail.attendance.map((row) =>
        [
          detail.room.roomCode,
          detail.room.roomName,
          row.fullName,
          row.displayName,
          row.email,
          row.department || "-",
          row.jobLevelName || "-",
          row.participantRole,
          translateStatusLabel(row.currentStatus, row.isCurrentlyInside),
          formatDateTimeId(row.firstJoinedAt),
          row.isCurrentlyInside ? "Masih Online" : formatDateTimeId(row.lastLeftAt),
          row.lateSecondsFromStart ?? 0,
          row.joinCount,
          row.totalDurationSeconds,
          formatDurationCompact(row.totalDurationSeconds),
          `${row.attendancePercent}%`,
        ]
          .map(csvEscapeCell)
          .join(",")
      ),
    ];
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `absensi-${detail.room.roomCode}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (loading && !detail) {
    return (
      <ContentLoading
        size="md"
        title="Menghitung Rekap Absensi Otomatis..."
        subtitle="Menghitung durasi hadir dan status peserta secara akurat..."
        statusText="Memuat data absensi..."
      />
    );
  }

  if (error || !detail) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-6 text-center space-y-3">
        <p className="text-sm font-semibold text-rose-700">
          {error || "Data absensi tidak tersedia."}
        </p>
        <div className="flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => void loadDetail()}
            className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
          >
            Coba Lagi
          </button>
          {!embedded && (
            <Link
              href="/kelas-online-local/attendance"
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Daftar Absensi
            </Link>
          )}
        </div>
      </div>
    );
  }

  const { room, timing, summary, timeline } = detail;

  return (
    <div className="space-y-5">
      {/* Header card */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              {!embedded && (
                <Link
                  href="/kelas-online-local/attendance"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-blue-600 mr-2"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Semua Sesi</span>
                </Link>
              )}
              <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded-lg bg-slate-100 text-slate-800 border border-slate-200">
                {room.roomCode}
              </span>
              {room.roomStatus === "active" ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold">
                  <Radio className="w-3 h-3 animate-pulse" />
                  <span>Sedang Live</span>
                </span>
              ) : room.roomStatus === "ended" ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-bold">
                  <CheckCircle2 className="w-3 h-3" />
                  <span>Sesi Selesai</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-sky-700 text-[11px] font-bold">
                  <CalendarClock className="w-3 h-3" />
                  <span>Terjadwal</span>
                </span>
              )}
            </div>

            <h2 className="text-lg sm:text-xl font-bold text-slate-900">
              Data Absensi Otomatis • {room.roomName}
            </h2>
            <p className="text-xs text-slate-500">
              Host: <strong className="text-slate-700">{room.hostName}</strong> • Diperbarui{" "}
              {formatDateTimeId(detail.generatedAt)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {room.roomStatus !== "ended" && (
              <a
                href={`/kelas-online-local/${encodeURIComponent(room.roomCode)}?tab=meeting`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition"
              >
                <Video className="w-3.5 h-3.5" />
                <span>Gabung Kelas (Tab Baru)</span>
              </a>
            )}
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition"
            >
              <Download className="w-3.5 h-3.5 text-emerald-600" />
              <span>Ekspor CSV</span>
            </button>
            <button
              type="button"
              onClick={() => void loadDetail()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition"
            >
              {loading ? (
                <OpenBookAnimation size="xs" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>Segarkan</span>
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-2 border-t border-slate-100">
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
            <div className="text-[11px] text-slate-500 font-medium">Total Masuk</div>
            <div className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
              {summary.totalParticipantsEntered} Orang
            </div>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2.5">
            <div className="text-[11px] text-emerald-700 font-medium">Masih Di Dalam</div>
            <div className="text-lg font-bold text-emerald-800 tabular-nums mt-0.5">
              {summary.currentlyInsideCount}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
            <div className="text-[11px] text-slate-500 font-medium">Durasi Sesi Kelas</div>
            <div className="text-sm font-bold text-slate-900 tabular-nums mt-1">
              {formatDurationHuman(timing.classDurationSeconds)}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
            <div className="text-[11px] text-slate-500 font-medium">Rata-Rata Hadir</div>
            <div className="text-sm font-bold text-slate-900 tabular-nums mt-1">
              {formatDurationCompact(summary.averageDurationSeconds)}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
            <div className="text-[11px] text-slate-500 font-medium">Terlama Menetap</div>
            <div className="text-sm font-bold text-slate-900 tabular-nums mt-1">
              {formatDurationCompact(summary.longestDurationSeconds)}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
            <div className="text-[11px] text-slate-500 font-medium">Log Masuk / Keluar</div>
            <div className="text-sm font-bold text-slate-900 tabular-nums mt-1">
              {summary.totalJoinEvents} / {summary.totalLeaveEvents}
            </div>
          </div>
        </div>
      </div>

      {/* TABEL 1: Perhitungan Waktu Sesi Kelas */}
      <section className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center gap-2">
          <Clock className="w-4 h-4 text-blue-600" />
          <h3 className="text-sm font-bold text-slate-900">
            Tabel 1 • Perhitungan Waktu Sesi &amp; Durasi Kelas Online Local
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px] tracking-wider">
                <th className="py-3 px-4 font-semibold">Jadwal Pelaksanaan</th>
                <th className="py-3 px-4 font-semibold">Jam Mulai Kelas</th>
                <th className="py-3 px-4 font-semibold">Jam Selesai Kelas</th>
                <th className="py-3 px-4 font-semibold">Total Durasi Kelas</th>
                <th className="py-3 px-4 font-semibold">Status Sesi</th>
                <th className="py-3 px-4 font-semibold">Ketepatan Waktu Mulai</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              <tr className="hover:bg-slate-50/70">
                <td className="py-3 px-4 font-medium">
                  {timing.scheduledFor ? formatDateTimeId(timing.scheduledFor) : "Langsung (Ad-Hoc)"}
                </td>
                <td className="py-3 px-4 font-mono">{formatDateTimeId(timing.classStartAt)}</td>
                <td className="py-3 px-4 font-mono">
                  {timing.isOngoing ? (
                    <span className="text-emerald-700 font-semibold">Sedang Berlangsung</span>
                  ) : (
                    formatDateTimeId(timing.classEndAt)
                  )}
                </td>
                <td className="py-3 px-4 font-bold text-slate-900 tabular-nums">
                  {formatDurationHuman(timing.classDurationSeconds)}
                </td>
                <td className="py-3 px-4">
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                      timing.isOngoing
                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                        : "bg-slate-100 text-slate-700 border border-slate-200"
                    }`}
                  >
                    {timing.isOngoing ? "Aktif / Live" : "Selesai"}
                  </span>
                </td>
                <td className="py-3 px-4">
                  {timing.startedRelativeToScheduleSeconds === null
                    ? "-"
                    : timing.startedRelativeToScheduleSeconds <= 60
                      ? "Tepat Waktu"
                      : `Terlambat ${formatDurationCompact(timing.startedRelativeToScheduleSeconds)}`}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* TABEL 2: Rekap Absensi Kehadiran Peserta */}
      <section className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="w-4 h-4 text-blue-600" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Tabel 2 • Rekapitulasi Kehadiran &amp; Durasi Menetap Peserta
              </h3>
              <p className="text-[11px] text-slate-500">
                {detail.canViewFullRoster
                  ? "Menampilkan seluruh peserta yang masuk ke sesi kelas ini."
                  : "Menampilkan catatan kehadiran pribadi Anda."}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama, email, dept..."
                className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500 w-48"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as "all" | "inside" | "left" | "removed")
              }
              className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 bg-white focus:outline-none focus:border-blue-500"
            >
              <option value="all">Semua Status ({detail.attendance.length})</option>
              <option value="inside">Di Dalam Kelas</option>
              <option value="left">Sudah Keluar</option>
              <option value="removed">Dikeluarkan</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px] tracking-wider">
                <th className="py-3 px-4 font-semibold w-10">No</th>
                <th className="py-3 px-4 font-semibold">Peserta</th>
                <th className="py-3 px-4 font-semibold">Department / Level</th>
                <th className="py-3 px-4 font-semibold">Peran</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold">Jam Pertama Masuk</th>
                <th className="py-3 px-4 font-semibold">Jam Keluar Terakhir</th>
                <th className="py-3 px-4 font-semibold">Terlambat</th>
                <th className="py-3 px-4 font-semibold text-center">Frekuensi</th>
                <th className="py-3 px-4 font-semibold">Total Durasi</th>
                <th className="py-3 px-4 font-semibold text-right">% Hadir</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {filteredAttendance.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-10 text-center text-slate-500">
                    <Users className="w-7 h-7 text-slate-300 mx-auto mb-1.5" />
                    Belum ada data kehadiran peserta yang sesuai filter.
                  </td>
                </tr>
              ) : (
                filteredAttendance.map((row, idx) => (
                  <tr
                    key={row.userId}
                    onClick={() =>
                      setIntervalFilterUser((cur) => (cur === row.userId ? "all" : row.userId))
                    }
                    title="Klik baris untuk memfilter Tabel 3 (Interval Keluar-Masuk)"
                    className={`hover:bg-blue-50/40 cursor-pointer transition ${
                      intervalFilterUser === row.userId ? "bg-blue-50/70" : ""
                    }`}
                  >
                    <td className="py-3 px-4 text-slate-400 tabular-nums">{idx + 1}</td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{row.fullName}</div>
                      <div className="text-[11px] text-slate-500">
                        {row.displayName !== row.fullName ? `${row.displayName} • ` : ""}
                        {row.email || row.userId}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-slate-800">{row.department || "-"}</div>
                      <div className="text-[11px] text-slate-500">{row.jobLevelName || row.lmsRole}</div>
                    </td>
                    <td className="py-3 px-4">
                      {row.participantRole === "host" ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold">
                          <Crown className="w-3 h-3" /> Host
                        </span>
                      ) : row.participantRole === "moderator" ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-sky-800 text-[10px] font-bold">
                          <Shield className="w-3 h-3" /> Moderator
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-semibold">
                          Peserta
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          row.isCurrentlyInside
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            : row.currentStatus === "removed"
                              ? "bg-rose-50 text-rose-700 border border-rose-200"
                              : "bg-slate-100 text-slate-700 border border-slate-200"
                        }`}
                      >
                        {row.isCurrentlyInside && (
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                        )}
                        {translateStatusLabel(row.currentStatus, row.isCurrentlyInside)}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono whitespace-nowrap">
                      {formatTimeOnlyId(row.firstJoinedAt)}
                    </td>
                    <td className="py-3 px-4 font-mono whitespace-nowrap">
                      {row.isCurrentlyInside ? (
                        <span className="text-emerald-700 font-semibold">Masih Aktif</span>
                      ) : (
                        formatTimeOnlyId(row.lastLeftAt)
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {row.lateSecondsFromStart === null || row.lateSecondsFromStart <= 0 ? (
                        <span className="text-emerald-700 font-medium">Tepat Waktu</span>
                      ) : (
                        <span className="text-amber-700 font-medium">
                          +{formatDurationCompact(row.lateSecondsFromStart)}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-center tabular-nums font-semibold">
                      {row.joinCount}x
                    </td>
                    <td className="py-3 px-4 font-bold text-slate-900 whitespace-nowrap tabular-nums">
                      {formatDurationCompact(row.totalDurationSeconds)}
                    </td>
                    <td className="py-3 px-4 text-right font-bold tabular-nums">
                      <span
                        className={
                          row.attendancePercent >= 75
                            ? "text-emerald-700"
                            : row.attendancePercent >= 40
                              ? "text-amber-700"
                              : "text-rose-700"
                        }
                      >
                        {row.attendancePercent}%
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* TABEL 3: Detail Interval Keluar-Masuk */}
      <section className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-blue-600" />
            <h3 className="text-sm font-bold text-slate-900">
              Tabel 3 • Rincian Interval Masuk &amp; Keluar Per Peserta
            </h3>
          </div>
          {intervalFilterUser !== "all" && (
            <button
              type="button"
              onClick={() => setIntervalFilterUser("all")}
              className="text-xs font-semibold text-blue-600 hover:text-blue-700"
            >
              Tampilkan Semua Peserta
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px] tracking-wider">
                <th className="py-3 px-4 font-semibold w-10">No</th>
                <th className="py-3 px-4 font-semibold">Nama Peserta</th>
                <th className="py-3 px-4 font-semibold">Department</th>
                <th className="py-3 px-4 font-semibold text-center">Sesi Masuk Ke-</th>
                <th className="py-3 px-4 font-semibold">Jam Masuk</th>
                <th className="py-3 px-4 font-semibold">Jam Keluar</th>
                <th className="py-3 px-4 font-semibold">Durasi Interval</th>
                <th className="py-3 px-4 font-semibold">Keterangan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {flattenedIntervals.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500">
                    Belum ada interval masuk/keluar tercatat.
                  </td>
                </tr>
              ) : (
                flattenedIntervals.map((iv, idx) => (
                  <tr key={`${iv.userId}-${iv.intervalIndex}-${idx}`} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 text-slate-400 tabular-nums">{idx + 1}</td>
                    <td className="py-2.5 px-4 font-semibold text-slate-900">{iv.fullName}</td>
                    <td className="py-2.5 px-4 text-slate-600">{iv.department || "-"}</td>
                    <td className="py-2.5 px-4 text-center tabular-nums">#{iv.intervalIndex}</td>
                    <td className="py-2.5 px-4 font-mono whitespace-nowrap">
                      <span className="inline-flex items-center gap-1 text-emerald-700">
                        <LogIn className="w-3 h-3" />
                        {formatDateTimeId(iv.joinedAt)}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-mono whitespace-nowrap">
                      {iv.isOngoing ? (
                        <span className="text-emerald-700 font-semibold">Masih Berlangsung</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-slate-700">
                          <LogOut className="w-3 h-3 text-slate-400" />
                          {formatDateTimeId(iv.leftAt)}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 font-bold text-slate-900 tabular-nums">
                      {formatDurationCompact(iv.durationSeconds)}
                    </td>
                    <td className="py-2.5 px-4">
                      {iv.isOngoing ? (
                        <span className="text-emerald-700 font-semibold">Sedang di Kelas</span>
                      ) : iv.wasRemoved ? (
                        <span className="text-rose-700 font-medium">Dikeluarkan Host/Mod</span>
                      ) : iv.endedByRoomClose ? (
                        <span className="text-slate-600">Sesi Ditutup Host</span>
                      ) : (
                        <span className="text-slate-600">Keluar Mandiri / Tutup Tab</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* TABEL 4: Log Kronologi Aktivitas Ruang */}
      <section className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-blue-600" />
            <h3 className="text-sm font-bold text-slate-900">
              Tabel 4 • Log Aktivitas Keluar-Masuk, Moderasi &amp; Rekaman
            </h3>
          </div>
          <span className="text-xs text-slate-500 tabular-nums">{timeline.length} event</span>
        </div>
        <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 z-10">
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px] tracking-wider">
                <th className="py-3 px-4 font-semibold w-10">No</th>
                <th className="py-3 px-4 font-semibold">Waktu</th>
                <th className="py-3 px-4 font-semibold">Aktivitas</th>
                <th className="py-3 px-4 font-semibold">Pelaku</th>
                <th className="py-3 px-4 font-semibold">Target</th>
                <th className="py-3 px-4 font-semibold">Keterangan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {timeline.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    Belum ada log aktivitas ruangan.
                  </td>
                </tr>
              ) : (
                timeline.map((ev, idx) => (
                  <tr key={ev.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 text-slate-400 tabular-nums">{idx + 1}</td>
                    <td className="py-2.5 px-4 font-mono whitespace-nowrap">
                      {formatDateTimeId(ev.createdAt)}
                    </td>
                    <td className="py-2.5 px-4 font-semibold text-slate-900">{ev.label}</td>
                    <td className="py-2.5 px-4">{ev.actorName || "-"}</td>
                    <td className="py-2.5 px-4">{ev.targetName || "-"}</td>
                    <td className="py-2.5 px-4 text-slate-600">{ev.detail || "-"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
