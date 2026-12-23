"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ContentLoading, OpenBookAnimation } from "@/components/loading";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  ClipboardList,
  Copy,
  Globe,
  KeyRound,
  Lock,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Trash2,
  Users,
  Video,
} from "lucide-react";
import { withCsrfHeaders } from "@/lib/client-csrf";
import { useFeedback } from "@/context/FeedbackContext";
import {
  extractRoomCodeFromInput,
  VirtualRoomDTO,
  VirtualRoomStatus,
} from "@/lib/meeting-types";
import { buildMeetingInviteUrl } from "@/lib/meeting-client-prefs";

interface LiveKitPublicStatus {
  configured: boolean;
  wsUrl: string | null;
  missingVars: string[];
}

export default function VirtualMeetingsHubPage() {
  const router = useRouter();
  const { notify, confirm } = useFeedback();

  const [rooms, setRooms] = useState<VirtualRoomDTO[]>([]);
  const [livekit, setLivekit] = useState<LiveKitPublicStatus | null>(null);
  const [canCreate, setCanCreate] = useState(false);
  const [loading, setLoading] = useState(true);
  const [deletingCode, setDeletingCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [quickJoinInput, setQuickJoinInput] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | VirtualRoomStatus>("all");
  const [searchQuery, setSearchQuery] = useState("");

  const fetchRooms = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/meetings?engine=livekit", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "Gagal memuat daftar ruang virtual.");
        return;
      }
      setRooms(Array.isArray(data.rooms) ? data.rooms : []);
      setLivekit(data.livekit || null);
      setCanCreate(Boolean(data.canCreate));
    } catch {
      setError("Koneksi ke server gagal. Periksa jaringan Anda lalu coba lagi.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRooms();
  }, [fetchRooms]);

  const filteredRooms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rooms.filter((r) => {
      if (statusFilter !== "all" && r.roomStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        r.roomName.toLowerCase().includes(q) ||
        r.roomCode.toLowerCase().includes(q) ||
        r.hostName.toLowerCase().includes(q) ||
        r.roomDescription.toLowerCase().includes(q)
      );
    });
  }, [rooms, statusFilter, searchQuery]);

  const stats = useMemo(() => {
    return {
      active: rooms.filter((r) => r.roomStatus === "active").length,
      scheduled: rooms.filter((r) => r.roomStatus === "scheduled").length,
      ended: rooms.filter((r) => r.roomStatus === "ended").length,
      participantsOnline: rooms
        .filter((r) => r.roomStatus === "active")
        .reduce((acc, r) => acc + r.activeParticipantCount, 0),
    };
  }, [rooms]);

  const handleQuickJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const code = extractRoomCodeFromInput(quickJoinInput);
    if (!code) {
      notify({
        type: "warning",
        title: "Kode atau Tautan Kosong",
        message: "Masukkan Room ID (contoh: MV-ABCD-1234) atau tempel tautan meeting.",
        category: "Meeting",
      });
      return;
    }
    if (code.startsWith("LCL-")) {
      notify({
        type: "warning",
        title: "Kode Kelas Online Local",
        message: "Silakan buka menu Kelas Online Local untuk bergabung dengan kode LCL.",
        category: "Kelas Online",
      });
      return;
    }
    const targetUrl = `/meetings/${encodeURIComponent(code)}?tab=meeting`;
    const opened = window.open(targetUrl, "_blank", "noopener,noreferrer");
    if (!opened) {
      router.push(targetUrl);
    }
  };

  const handleCopyLink = async (roomCode: string) => {
    try {
      await navigator.clipboard.writeText(buildMeetingInviteUrl(roomCode));
      notify({
        type: "success",
        title: "Tautan Disalin",
        message: `Tautan ruang ${roomCode} berhasil disalin ke clipboard.`,
        category: "Meeting",
      });
    } catch {
      notify({
        type: "error",
        title: "Gagal Menyalin",
        message: "Browser menolak akses clipboard. Salin kode ruangan secara manual.",
        category: "Meeting",
      });
    }
  };

  const handleQuickDeleteRoom = async (room: VirtualRoomDTO) => {
    const ok = await confirm({
      title: `Hapus Ruang "${room.roomName}"?`,
      message:
        room.roomStatus === "active"
          ? `Ruang ${room.roomCode} sedang aktif. Semua peserta akan diputus dan seluruh riwayat chat akan dihapus permanen.`
          : `Ruang ${room.roomCode} beserta riwayat chat & pesertanya akan dihapus permanen.`,
      confirmLabel: "Ya, Hapus Room",
      variant: "danger",
    });
    if (!ok) return;

    setDeletingCode(room.roomCode);
    try {
      const res = await fetch(`/api/meetings/${encodeURIComponent(room.roomCode)}`, {
        method: "DELETE",
        credentials: "same-origin",
        headers: withCsrfHeaders(),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        notify({
          type: "error",
          title: "Gagal Menghapus Room",
          message: data.error || "Anda tidak memiliki izin menghapus ruang ini.",
          category: "Meeting",
        });
        return;
      }
      notify({
        type: "success",
        title: "Room Dihapus",
        message: `Ruang "${room.roomName}" (${room.roomCode}) telah dihapus.`,
        category: "Meeting",
      });
      await fetchRooms();
    } finally {
      setDeletingCode(null);
    }
  };

  const renderStatusBadge = (status: VirtualRoomStatus) => {
    if (status === "active") {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
          Live Aktif
        </span>
      );
    }
    if (status === "scheduled") {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
          <CalendarClock className="w-3 h-3" />
          Terjadwal
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
        Berakhir
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* Hero & Quick Join */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
              Kelas Online
            </h1>
            <p className="text-sm text-slate-600 max-w-xl leading-relaxed">
              Ikuti kelas atau rapat video langsung dari browser Anda.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {canCreate && (
              <Link
                href="/meetings/create"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm transition whitespace-nowrap"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>Buat Kelas Online</span>
              </Link>
            )}
            {(canCreate || rooms.some((r) => r.canModerate || r.canDelete)) && (
              <Link
                href="/meetings/manage"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold transition whitespace-nowrap"
              >
                <Settings2 className="w-4 h-4 text-slate-600 shrink-0" />
                <span>Kelola Ruang</span>
              </Link>
            )}
            <button
              type="button"
              onClick={fetchRooms}
              disabled={loading}
              aria-label="Muat ulang daftar Kelas Online"
              className="w-10 h-10 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center transition disabled:opacity-50"
              title="Muat ulang"
            >
              {loading ? (
                <OpenBookAnimation size="xs" />
              ) : (
                <RefreshCw className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        {/* Warning only when video service is not configured */}
        {livekit && !livekit.configured && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3 text-sm text-amber-900">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-bold">Layanan video belum aktif</div>
              <p className="text-xs sm:text-sm text-amber-800 leading-relaxed">
                {canCreate
                  ? `Pengaturan LiveKit belum lengkap (${livekit.missingVars.join(", ")}) di .env.local.`
                  : "Hubungi admin jika Anda mengalami kendala saat masuk ke sesi video."}
              </p>
            </div>
          </div>
        )}

        {/* Quick Join Form + Summary Strip */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-3 border-t border-slate-100 items-center">
          <form
            onSubmit={handleQuickJoin}
            className="lg:col-span-7 flex flex-col sm:flex-row gap-2.5"
          >
            <div className="relative flex-1">
              <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                aria-label="Kode atau link meeting"
                value={quickJoinInput}
                onChange={(e) => setQuickJoinInput(e.target.value)}
                placeholder="Tempel link atau ketik kode meeting (MV-...)"
                className="w-full pl-10 pr-3 py-3 rounded-xl border border-slate-300 bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 focus:outline-none text-sm"
              />
            </div>
            <button
              type="submit"
              className="px-5 py-3 rounded-xl bg-slate-900 hover:bg-blue-600 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition shrink-0 whitespace-nowrap"
            >
              <span>Gabung</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          </form>

          <div className="lg:col-span-5 grid grid-cols-3 gap-2.5">
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
              <div className="text-xs text-slate-600 font-medium">Aktif</div>
              <div className="text-xl font-bold text-emerald-600 tabular-nums">{stats.active}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
              <div className="text-xs text-slate-600 font-medium">Terjadwal</div>
              <div className="text-xl font-bold text-blue-600 tabular-nums">{stats.scheduled}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
              <div className="text-xs text-slate-600 font-medium">Online</div>
              <div className="text-xl font-bold text-slate-900 tabular-nums">
                {stats.participantsOnline}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Filter & Room List */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: "all", label: `Semua (${rooms.length})` },
                { key: "active", label: `Live Aktif (${stats.active})` },
                { key: "scheduled", label: `Terjadwal (${stats.scheduled})` },
                { key: "ended", label: `Berakhir (${stats.ended})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition border ${
                  statusFilter === tab.key
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama ruang, kode, atau host..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700 flex items-center justify-between gap-3">
            <span>{error}</span>
            <button
              type="button"
              onClick={fetchRooms}
              className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold"
            >
              Coba Lagi
            </button>
          </div>
        )}

        {loading ? (
          <ContentLoading
            size="md"
            title="Memuat Daftar Kelas Online..."
            subtitle="Mengambil jadwal sesi dan status koneksi kelas..."
            statusText="Memuat ruang Kelas Online..."
          />
        ) : filteredRooms.length === 0 ? (
          <div className="text-center py-12 px-4 rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center mx-auto">
              <Radio className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-slate-900">
                Belum ada ruang virtual pada filter ini
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                {canCreate
                  ? "Buat Kelas Online pertama untuk memulai sesi pelatihan online, briefing, atau kelas interaktif."
                  : "Masukkan Room ID atau tautan undangan dari Trainer/Admin untuk bergabung ke sesi Kelas Online."}
              </p>
            </div>
            {canCreate && (
              <Link
                href="/meetings/create"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition"
              >
                <Plus className="w-3.5 h-3.5" />
                Buat Kelas Online Sekarang
              </Link>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredRooms.map((room) => (
              <div
                key={room.id}
                className="rounded-2xl border border-slate-200/90 hover:border-blue-300 bg-white p-5 flex flex-col justify-between gap-4 transition shadow-sm"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    {renderStatusBadge(room.roomStatus)}
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                      {room.roomVisibility === "private" ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200 font-medium">
                          <Lock className="w-3 h-3" /> Private
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-medium">
                          <Globe className="w-3 h-3" /> Public
                        </span>
                      )}
                      {room.hasPassword && (
                        <span
                          title="Diproteksi Password"
                          className="p-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200"
                        >
                          <KeyRound className="w-3 h-3" />
                        </span>
                      )}
                      {room.waitingRoomEnabled && (
                        <span
                          title="Waiting Room Aktif"
                          className="p-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200"
                        >
                          <ShieldCheck className="w-3 h-3" />
                        </span>
                      )}
                    </div>
                  </div>

                  <div>
                    <h3 className="text-base font-bold text-slate-900 leading-snug line-clamp-1">
                      {room.roomName}
                    </h3>
                    <p className="text-xs text-slate-500 mt-1 line-clamp-2 min-h-[2rem]">
                      {room.roomDescription || "Tidak ada deskripsi tambahan."}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-600">
                    <span className="font-mono font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md">
                      {room.roomCode}
                    </span>
                    <span className="inline-flex items-center gap-1 font-medium tabular-nums">
                      <Users className="w-3.5 h-3.5 text-slate-400" />
                      {room.activeParticipantCount}/{room.maxParticipants} peserta
                    </span>
                  </div>

                  <div className="text-[11px] text-slate-500 flex items-center justify-between gap-2">
                    <span className="truncate">
                      Host: <strong className="text-slate-700">{room.hostName}</strong>
                    </span>
                    {room.isLocked && (
                      <span className="text-rose-600 font-semibold inline-flex items-center gap-1 shrink-0">
                        <Lock className="w-3 h-3" /> Terkunci
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  {room.roomStatus !== "ended" && (!room.isLocked || room.canModerate) ? (
                    <>
                      <a
                        href={`/meetings/${encodeURIComponent(room.roomCode)}?tab=meeting`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition"
                      >
                        <Video className="w-4 h-4 shrink-0" />
                        <span>
                          {!room.canModerate && !room.hasActiveHost
                            ? "Lobby (Menunggu Trainer)"
                            : room.roomStatus === "active"
                              ? "Gabung"
                              : "Masuk"}
                        </span>
                      </a>
                      <Link
                        href={`/meetings/${encodeURIComponent(room.roomCode)}/detail`}
                        aria-label="Detail Sesi & History Absensi"
                        title="Detail Sesi & History Absensi"
                        className="w-10 h-10 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 flex items-center justify-center transition"
                      >
                        <ClipboardList className="w-4 h-4" />
                      </Link>
                    </>
                  ) : (
                    <Link
                      href={`/meetings/${encodeURIComponent(room.roomCode)}/detail`}
                      className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold transition"
                    >
                      <Lock className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                      <span>
                        {room.roomStatus === "ended"
                          ? "Terkunci · Detail & Absensi"
                          : "Terkunci oleh Host · Detail"}
                      </span>
                    </Link>
                  )}

                  <button
                    type="button"
                    onClick={() => handleCopyLink(room.roomCode)}
                    aria-label="Salin Link Meeting"
                    className="w-10 h-10 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 flex items-center justify-center transition"
                    title="Salin Link Meeting"
                  >
                    <Copy className="w-4 h-4" />
                  </button>

                  {room.canDelete && (
                    <button
                      type="button"
                      disabled={deletingCode === room.roomCode}
                      onClick={() => handleQuickDeleteRoom(room)}
                      aria-label="Hapus Meeting"
                      className="w-10 h-10 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-600 text-rose-600 hover:text-white flex items-center justify-center transition disabled:opacity-40"
                      title="Hapus Meeting"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
