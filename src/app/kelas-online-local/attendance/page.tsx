"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { OpenBookAnimation } from "@/components/loading";
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  Globe,
  Lock,
  Radio,
  RefreshCw,
  Search,
  Users,
} from "lucide-react";
import {
  formatDurationCompact,
  VirtualRoomDTO,
  VirtualRoomStatus,
} from "@/lib/meeting-types";
import { LocalAttendanceTablesView } from "@/components/meetings/local/LocalAttendanceTablesView";

function formatShortDate(iso: string | null): string {
  if (!iso) return "-";
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export default function KelasOnlineLocalAttendanceHubPage() {
  const [rooms, setRooms] = useState<VirtualRoomDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | VirtualRoomStatus>("all");
  const [selectedCode, setSelectedCode] = useState<string>("");

  const loadRooms = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/meetings?engine=local", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "Gagal memuat daftar sesi Kelas Online Local.");
        return;
      }
      const list = ((data.rooms || []) as VirtualRoomDTO[]).filter(
        (r) => r.roomEngine === "local" || r.roomCode.startsWith("LCL-")
      );
      setRooms(list);
      setSelectedCode((prev) => {
        if (prev && list.some((r) => r.roomCode === prev)) return prev;
        return list[0]?.roomCode || "";
      });
    } catch {
      setError("Kesalahan jaringan saat memuat Data Absensi Otomatis.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRooms();
  }, [loadRooms]);

  const filteredRooms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rooms.filter((r) => {
      if (statusFilter !== "all" && r.roomStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        r.roomName.toLowerCase().includes(q) ||
        r.roomCode.toLowerCase().includes(q) ||
        r.hostName.toLowerCase().includes(q)
      );
    });
  }, [rooms, searchQuery, statusFilter]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <Link
              href="/kelas-online-local"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-blue-600 transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kembali ke Kelas Online Local</span>
            </Link>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              Data Absensi Otomatis • Kelas Online Local
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 max-w-2xl">
              Rekapitulasi kehadiran peserta otomatis berdasarkan durasi menetap di ruangan,
              jam masuk/keluar, keterlambatan, dan log aktivitas setiap sesi Kelas Online Local.
            </p>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadRooms()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold self-start transition"
          >
            {loading ? (
              <OpenBookAnimation size="xs" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>Muat Ulang Data</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-100">
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <div className="text-xs text-slate-500 font-medium">Total Sesi Local</div>
            <div className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
              {rooms.length}
            </div>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5">
            <div className="text-xs text-emerald-700 font-medium">Sedang Live</div>
            <div className="text-lg font-bold text-emerald-800 tabular-nums mt-0.5">
              {rooms.filter((r) => r.roomStatus === "active").length}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <div className="text-xs text-slate-500 font-medium">Sesi Selesai</div>
            <div className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
              {rooms.filter((r) => r.roomStatus === "ended").length}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <div className="text-xs text-slate-500 font-medium">Peserta Online Saat Ini</div>
            <div className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
              {rooms.reduce((sum, r) => sum + (r.activeParticipantCount || 0), 0)}
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
          {error}
        </div>
      )}

      {/* TABEL DAFTAR SESI KELAS ONLINE LOCAL */}
      <section className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="w-4 h-4 text-blue-600" />
            <h2 className="text-sm font-bold text-slate-900">
              Tabel Sesi Kelas Online Local ({filteredRooms.length})
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari kode, nama kelas, host..."
                className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500 w-56"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as "all" | VirtualRoomStatus)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 bg-white focus:outline-none focus:border-blue-500"
            >
              <option value="all">Semua Status</option>
              <option value="active">Live Aktif</option>
              <option value="scheduled">Terjadwal</option>
              <option value="ended">Selesai</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px] tracking-wider">
                <th className="py-3 px-4 font-semibold w-10">No</th>
                <th className="py-3 px-4 font-semibold">Kode Kelas</th>
                <th className="py-3 px-4 font-semibold">Nama Kelas</th>
                <th className="py-3 px-4 font-semibold">Host</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold">Waktu Mulai</th>
                <th className="py-3 px-4 font-semibold">Waktu Selesai</th>
                <th className="py-3 px-4 font-semibold">Durasi Sesi</th>
                <th className="py-3 px-4 font-semibold text-center">Online</th>
                <th className="py-3 px-4 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {loading && rooms.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-slate-500">
                    Memuat daftar sesi Kelas Online Local...
                  </td>
                </tr>
              ) : filteredRooms.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 text-center text-slate-500">
                    Belum ada sesi Kelas Online Local yang sesuai.
                  </td>
                </tr>
              ) : (
                filteredRooms.map((r, idx) => {
                  const isSelected = selectedCode === r.roomCode;
                  const durationSec =
                    r.startedAt && r.endedAt
                      ? Math.max(0, Math.round((Date.parse(r.endedAt) - Date.parse(r.startedAt)) / 1000))
                      : r.startedAt && r.roomStatus === "active"
                        ? Math.max(0, Math.round((Date.now() - Date.parse(r.startedAt)) / 1000))
                        : 0;
                  return (
                    <tr
                      key={r.id}
                      onClick={() => setSelectedCode(r.roomCode)}
                      className={`cursor-pointer transition hover:bg-blue-50/40 ${
                        isSelected ? "bg-blue-50/80" : ""
                      }`}
                    >
                      <td className="py-3 px-4 text-slate-400 tabular-nums">{idx + 1}</td>
                      <td className="py-3 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">
                        {r.roomCode}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{r.roomName}</div>
                        <div className="text-[11px] text-slate-500 inline-flex items-center gap-1 mt-0.5">
                          {r.roomVisibility === "private" ? (
                            <>
                              <Lock className="w-3 h-3 text-amber-600" /> Privat
                            </>
                          ) : (
                            <>
                              <Globe className="w-3 h-3 text-blue-600" /> Publik
                            </>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4">{r.hostName}</td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {r.roomStatus === "active" ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold">
                            <Radio className="w-2.5 h-2.5 animate-pulse" /> Live
                          </span>
                        ) : r.roomStatus === "ended" ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-700 text-[10px] font-bold">
                            <CheckCircle2 className="w-2.5 h-2.5" /> Selesai
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-sky-700 text-[10px] font-bold">
                            <CalendarClock className="w-2.5 h-2.5" /> Terjadwal
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono whitespace-nowrap">
                        {formatShortDate(r.startedAt || r.scheduledFor)}
                      </td>
                      <td className="py-3 px-4 font-mono whitespace-nowrap">
                        {r.endedAt ? formatShortDate(r.endedAt) : r.roomStatus === "active" ? "Aktif" : "-"}
                      </td>
                      <td className="py-3 px-4 font-semibold tabular-nums whitespace-nowrap">
                        {durationSec > 0 ? formatDurationCompact(durationSec) : "-"}
                      </td>
                      <td className="py-3 px-4 text-center tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <Users className="w-3 h-3 text-slate-400" />
                          {r.activeParticipantCount}/{r.maxParticipants}
                        </span>
                      </td>
                      <td
                        className="py-3 px-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Link
                          href={`/kelas-online-local/${encodeURIComponent(r.roomCode)}/attendance`}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold transition"
                        >
                          <span>Detail Tabel</span>
                          <ExternalLink className="w-3 h-3" />
                        </Link>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Tabel Detail Sesi Terpilih */}
      {selectedCode && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 px-1">
            <h2 className="text-sm font-bold text-slate-700">
              Preview Tabel Absensi Sesi Terpilih: <span className="font-mono text-blue-700">{selectedCode}</span>
            </h2>
            <Link
              href={`/kelas-online-local/${encodeURIComponent(selectedCode)}/attendance`}
              className="text-xs font-semibold text-blue-600 hover:text-blue-700 inline-flex items-center gap-1"
            >
              <span>Buka Halaman Penuh Sesi Ini</span>
              <ExternalLink className="w-3 h-3" />
            </Link>
          </div>
          <LocalAttendanceTablesView roomCode={selectedCode} embedded />
        </div>
      )}
    </div>
  );
}
