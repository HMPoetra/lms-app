"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { DataLoading, OpenBookAnimation } from "@/components/loading";
import {
  ArrowLeft,
  CalendarClock,
  Check,
  ClipboardList,
  Copy,
  Edit3,
  Globe,
  KeyRound,
  Lock,
  MessageSquare,
  MonitorUp,
  Plus,
  Power,
  RefreshCw,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  Users,
  Video,
  X,
} from "lucide-react";
import { useFeedback } from "@/context/FeedbackContext";
import {
  formatDurationCompact,
  VirtualRoomDTO,
  VirtualRoomStatus,
  VirtualRoomVisibility,
} from "@/lib/meeting-types";
import { withCsrfHeaders } from "@/lib/client-csrf";
import { buildMeetingInviteUrl } from "@/lib/meeting-client-prefs";
import { ModalPortal } from "@/components/ui/ModalPortal";

interface InvitableUser {
  id: string;
  fullName: string;
  email: string;
  role: string;
}

function formatDateTimeShort(iso: string | null): string {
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

export default function ManageVirtualMeetingsPage() {
  const { notify, confirm } = useFeedback();

  const [rooms, setRooms] = useState<VirtualRoomDTO[]>([]);
  const [invitableUsers, setInvitableUsers] = useState<InvitableUser[]>([]);
  const [canCreate, setCanCreate] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  // Filter & Selection
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | VirtualRoomStatus>("all");
  const [visibilityFilter, setVisibilityFilter] = useState<"all" | VirtualRoomVisibility>("all");
  const [sortBy, setSortBy] = useState<"newest" | "participants" | "name">("newest");
  const [selectedCodes, setSelectedCodes] = useState<string[]>([]);

  // Edit Modal State
  const [editingRoom, setEditingRoom] = useState<VirtualRoomDTO | null>(null);
  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editVisibility, setEditVisibility] = useState<VirtualRoomVisibility>("public");
  const [editMaxParticipants, setEditMaxParticipants] = useState(50);
  const [editPasscode, setEditPasscode] = useState("");
  const [editClearPasscode, setEditClearPasscode] = useState(false);
  const [editWaitingRoom, setEditWaitingRoom] = useState(false);
  const [editLocked, setEditLocked] = useState(false);
  const [editAllowScreenShare, setEditAllowScreenShare] = useState(true);
  const [editAllowChat, setEditAllowChat] = useState(true);
  const [editAllowedUsers, setEditAllowedUsers] = useState<string[]>([]);
  const [editUserSearch, setEditUserSearch] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const fetchRooms = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/meetings?engine=livekit", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "Gagal memuat daftar Kelas Online.");
        return;
      }
      const list: VirtualRoomDTO[] = Array.isArray(data.rooms) ? data.rooms : [];
      setRooms(list);
      setCanCreate(Boolean(data.canCreate));
      setInvitableUsers(Array.isArray(data.invitableUsers) ? data.invitableUsers : []);
      setSelectedCodes((prev) =>
        prev.filter((code) => list.some((r) => r.roomCode === code && r.canDelete))
      );
    } catch {
      setError("Gagal terhubung ke server. Periksa jaringan Anda.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRooms();
  }, [fetchRooms]);

  const manageableRooms = useMemo(() => {
    return rooms.filter((r) => r.canModerate || r.canDelete);
  }, [rooms]);

  const filteredRooms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = manageableRooms.filter((r) => {
      if (statusFilter !== "all" && r.roomStatus !== statusFilter) return false;
      if (visibilityFilter !== "all" && r.roomVisibility !== visibilityFilter) return false;
      if (!q) return true;
      return (
        r.roomName.toLowerCase().includes(q) ||
        r.roomCode.toLowerCase().includes(q) ||
        r.hostName.toLowerCase().includes(q) ||
        r.roomDescription.toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      if (sortBy === "participants") {
        return b.activeParticipantCount - a.activeParticipantCount;
      }
      if (sortBy === "name") {
        return a.roomName.localeCompare(b.roomName);
      }
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [manageableRooms, searchQuery, statusFilter, visibilityFilter, sortBy]);

  const deletableVisibleCodes = useMemo(
    () => filteredRooms.filter((r) => r.canDelete).map((r) => r.roomCode),
    [filteredRooms]
  );

  const endedDeletableCodes = useMemo(
    () =>
      manageableRooms
        .filter((r) => r.roomStatus === "ended" && r.canDelete)
        .map((r) => r.roomCode),
    [manageableRooms]
  );

  const stats = useMemo(() => {
    return {
      total: manageableRooms.length,
      active: manageableRooms.filter((r) => r.roomStatus === "active").length,
      scheduled: manageableRooms.filter((r) => r.roomStatus === "scheduled").length,
      ended: manageableRooms.filter((r) => r.roomStatus === "ended").length,
      participants: manageableRooms.reduce((acc, r) => acc + r.activeParticipantCount, 0),
      messages: manageableRooms.reduce((acc, r) => acc + (r.messageCount || 0), 0),
    };
  }, [manageableRooms]);

  const filteredEditUsers = useMemo(() => {
    const q = editUserSearch.trim().toLowerCase();
    if (!q) return invitableUsers.slice(0, 30);
    return invitableUsers
      .filter(
        (u) =>
          u.fullName.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          u.role.toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [invitableUsers, editUserSearch]);

  const openEditModal = (room: VirtualRoomDTO) => {
    setEditingRoom(room);
    setEditName(room.roomName);
    setEditDesc(room.roomDescription || "");
    setEditVisibility(room.roomVisibility);
    setEditMaxParticipants(room.maxParticipants);
    setEditPasscode("");
    setEditClearPasscode(false);
    setEditWaitingRoom(room.waitingRoomEnabled);
    setEditLocked(room.isLocked);
    setEditAllowScreenShare(room.allowParticipantScreenShare);
    setEditAllowChat(room.allowParticipantChat);
    setEditAllowedUsers(room.allowedUserIds || []);
    setEditUserSearch("");
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRoom || savingEdit) return;
    if (editName.trim().length < 3) {
      notify({
        type: "warning",
        title: "Nama Terlalu Pendek",
        message: "Nama ruang Kelas Online minimal 3 karakter.",
        category: "Meeting",
      });
      return;
    }
    if (!editClearPasscode && editPasscode.trim() && editPasscode.trim().length < 4) {
      notify({
        type: "warning",
        title: "Password Terlalu Pendek",
        message: "Password baru minimal 4 karakter.",
        category: "Meeting",
      });
      return;
    }

    setSavingEdit(true);
    try {
      const res = await fetch(
        `/api/meetings/${encodeURIComponent(editingRoom.roomCode)}`,
        {
          method: "PATCH", headers: withCsrfHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            roomName: editName.trim(),
            roomDescription: editDesc.trim(),
            roomVisibility: editVisibility,
            maxParticipants: editMaxParticipants,
            passcode: !editClearPasscode && editPasscode.trim() ? editPasscode.trim() : undefined,
            clearPasscode: editClearPasscode,
            waitingRoomEnabled: editWaitingRoom,
            isLocked: editLocked,
            allowParticipantScreenShare: editAllowScreenShare,
            allowParticipantChat: editAllowChat,
            allowedUserIds: editVisibility === "private" ? editAllowedUsers : undefined,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        notify({
          type: "error",
          title: "Gagal Menyimpan",
          message: data.error || "Gagal memperbarui pengaturan ruang.",
          category: "Meeting",
        });
        return;
      }
      setEditingRoom(null);
      notify({
        type: "success",
        title: "Pengaturan Disimpan",
        message: `Ruang ${editingRoom.roomCode} berhasil diperbarui.`,
        category: "Meeting",
      });
      await fetchRooms();
    } catch {
      notify({
        type: "error",
        title: "Koneksi Gagal",
        message: "Tidak dapat menyimpan perubahan ke server.",
        category: "Meeting",
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleLock = async (room: VirtualRoomDTO) => {
    setBusyCode(room.roomCode);
    try {
      const res = await fetch(`/api/meetings/${encodeURIComponent(room.roomCode)}`, {
        method: "PATCH", headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ isLocked: !room.isLocked }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        notify({
          type: "error",
          title: "Gagal Mengubah Kunci",
          message: data.error || "Anda tidak memiliki izin.",
          category: "Meeting",
        });
        return;
      }
      notify({
        type: "success",
        title: !room.isLocked ? "Ruang Dikunci" : "Kunci Ruang Dibuka",
        message: `Status kunci ruang ${room.roomCode} diperbarui.`,
        category: "Meeting",
      });
      await fetchRooms();
    } finally {
      setBusyCode(null);
    }
  };

  const handleEndRoom = async (room: VirtualRoomDTO) => {
    const ok = await confirm({
      title: `Akhiri Kelas Online "${room.roomName}"?`,
      message:
        "Seluruh peserta yang sedang terhubung akan langsung diputus dan status ruang berubah menjadi Berakhir.",
      confirmLabel: "Ya, Akhiri Kelas Online",
      variant: "warning",
    });
    if (!ok) return;

    setBusyCode(room.roomCode);
    try {
      const res = await fetch(`/api/meetings/${encodeURIComponent(room.roomCode)}/end`, {
        method: "POST",
        credentials: "same-origin",
        headers: withCsrfHeaders(),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        notify({
          type: "error",
          title: "Gagal Mengakhiri Kelas Online",
          message: data.error || "Tidak dapat mengakhiri sesi.",
          category: "Meeting",
        });
        return;
      }
      notify({
        type: "success",
        title: "Kelas Online Diakhiri",
        message: `Sesi ${room.roomCode} telah dihentikan untuk semua peserta.`,
        category: "Meeting",
      });
      await fetchRooms();
    } finally {
      setBusyCode(null);
    }
  };

  const handleDeleteRoom = async (room: VirtualRoomDTO) => {
    const ok = await confirm({
      title: `Hapus Permanen "${room.roomName}"?`,
      message:
        room.roomStatus === "active"
          ? `Room ${room.roomCode} sedang AKTIF (${room.activeParticipantCount} peserta). Menghapus room akan langsung memutus semua peserta serta menghapus seluruh riwayat chat dan log sesi ini secara permanen.`
          : `Room ${room.roomCode} beserta riwayat peserta dan pesan chat di dalamnya akan dihapus permanen dari database.`,
      confirmLabel: "Ya, Hapus Room",
      variant: "danger",
    });
    if (!ok) return;

    setBusyCode(room.roomCode);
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
          message: data.error || "Anda tidak memiliki izin menghapus room ini.",
          category: "Meeting",
        });
        return;
      }
      notify({
        type: "success",
        title: "Room Dihapus",
        message: `Ruang "${room.roomName}" (${room.roomCode}) berhasil dihapus.`,
        category: "Meeting",
      });
      await fetchRooms();
    } finally {
      setBusyCode(null);
    }
  };

  const handleBulkDelete = async (codes: string[], label: string) => {
    if (codes.length === 0 || bulkDeleting) return;
    const ok = await confirm({
      title: `Hapus ${codes.length} Ruang Kelas Online?`,
      message: `Anda akan menghapus permanen ${label} (${codes.length} ruang) beserta seluruh riwayat chat dan pesertanya. Tindakan ini tidak dapat dibatalkan.`,
      confirmLabel: `Hapus ${codes.length} Room`,
      variant: "danger",
    });
    if (!ok) return;

    setBulkDeleting(true);
    try {
      const res = await fetch("/api/meetings/bulk-delete", {
        method: "POST",
        headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ roomCodes: codes }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        notify({
          type: "error",
          title: "Penghapusan Massal Gagal",
          message: data.error || "Gagal menghapus room terpilih.",
          category: "Meeting",
        });
        return;
      }
      const deletedCount = Array.isArray(data.deletedCodes) ? data.deletedCodes.length : 0;
      const failedCount = Array.isArray(data.failed) ? data.failed.length : 0;
      notify({
        type: failedCount > 0 ? "warning" : "success",
        title: "Penghapusan Selesai",
        message:
          failedCount > 0
            ? `${deletedCount} room dihapus, ${failedCount} gagal dihapus.`
            : `${deletedCount} ruang Kelas Online berhasil dihapus permanen.`,
        category: "Meeting",
      });
      setSelectedCodes([]);
      await fetchRooms();
    } finally {
      setBulkDeleting(false);
    }
  };

  const toggleSelect = (code: string) => {
    setSelectedCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  const toggleSelectAllVisible = () => {
    if (
      deletableVisibleCodes.length > 0 &&
      deletableVisibleCodes.every((c) => selectedCodes.includes(c))
    ) {
      setSelectedCodes((prev) => prev.filter((c) => !deletableVisibleCodes.includes(c)));
    } else {
      setSelectedCodes(Array.from(new Set([...selectedCodes, ...deletableVisibleCodes])));
    }
  };

  const handleCopyLink = async (roomCode: string) => {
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

  if (!loading && !canCreate && manageableRooms.length === 0) {
    return (
      <div className="max-w-xl mx-auto bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-4">
        <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
        <div className="space-y-1">
          <h1 className="text-lg font-bold text-slate-900">Akses Pengelolaan Dibatasi</h1>
          <p className="text-xs text-slate-500">
            Halaman pengelolaan daftar Kelas Online hanya tersedia untuk Host, Trainer, Admin
            Operasional, dan Kepala Admin.
          </p>
        </div>
        <Link
          href="/meetings"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Kembali ke Kelas Online
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <Link
              href="/meetings"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-blue-600 transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kembali ke Kelas Online</span>
            </Link>
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center shrink-0">
                <Settings2 className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
                  Kelola Daftar Kelas Online
                </h1>
                <p className="text-xs text-slate-500">
                  Pantau, ubah pengaturan, kunci/buka akses, akhiri sesi aktif, atau hapus ruang
                  virtual secara tunggal maupun massal.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {endedDeletableCodes.length > 0 && (
              <button
                type="button"
                disabled={bulkDeleting}
                onClick={() =>
                  handleBulkDelete(endedDeletableCodes, "semua room yang sudah berakhir")
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold transition disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Bersihkan Berakhir ({endedDeletableCodes.length})</span>
              </button>
            )}
            {canCreate && (
              <Link
                href="/meetings/create"
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm transition"
              >
                <Plus className="w-4 h-4" />
                <span>Buat Room Baru</span>
              </Link>
            )}
            <button
              type="button"
              onClick={fetchRooms}
              disabled={loading}
              className="p-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 transition"
              title="Muat Ulang Data"
            >
              {loading ? (
                <OpenBookAnimation size="xs" />
              ) : (
                <RefreshCw className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-2 border-t border-slate-100">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-[11px] text-slate-500 font-medium">Total Room</div>
            <div className="text-xl font-bold text-slate-900 tabular-nums">{stats.total}</div>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
            <div className="text-[11px] text-emerald-700 font-medium">Live Aktif</div>
            <div className="text-xl font-bold text-emerald-700 tabular-nums">{stats.active}</div>
          </div>
          <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3">
            <div className="text-[11px] text-blue-700 font-medium">Terjadwal</div>
            <div className="text-xl font-bold text-blue-700 tabular-nums">{stats.scheduled}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-[11px] text-slate-500 font-medium">Berakhir</div>
            <div className="text-xl font-bold text-slate-700 tabular-nums">{stats.ended}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-[11px] text-slate-500 font-medium">Peserta Online</div>
            <div className="text-xl font-bold text-slate-900 tabular-nums">{stats.participants}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <div className="text-[11px] text-slate-500 font-medium">Riwayat Chat</div>
            <div className="text-xl font-bold text-slate-900 tabular-nums">{stats.messages}</div>
          </div>
        </div>
      </div>

      {/* Filters, Bulk Bar & Management Table */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari judul, kode, atau host..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as "all" | VirtualRoomStatus)}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium text-slate-700 focus:outline-none focus:border-blue-500"
            >
              <option value="all">Semua Status</option>
              <option value="active">Live Aktif</option>
              <option value="scheduled">Terjadwal</option>
              <option value="ended">Berakhir</option>
            </select>

            <select
              value={visibilityFilter}
              onChange={(e) =>
                setVisibilityFilter(e.target.value as "all" | VirtualRoomVisibility)
              }
              className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium text-slate-700 focus:outline-none focus:border-blue-500"
            >
              <option value="all">Semua Visibilitas</option>
              <option value="public">Public</option>
              <option value="private">Private</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) =>
                setSortBy(e.target.value as "newest" | "participants" | "name")
              }
              className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium text-slate-700 focus:outline-none focus:border-blue-500"
            >
              <option value="newest">Urut: Terbaru</option>
              <option value="participants">Urut: Peserta Terbanyak</option>
              <option value="name">Urut: Nama (A-Z)</option>
            </select>
          </div>

          {selectedCodes.length > 0 && (
            <div className="flex items-center gap-2 bg-rose-50 border border-rose-200 px-3 py-1.5 rounded-xl">
              <span className="text-xs font-semibold text-rose-800">
                {selectedCodes.length} room dipilih
              </span>
              <button
                type="button"
                disabled={bulkDeleting}
                onClick={() => handleBulkDelete(selectedCodes, "room yang dipilih")}
                className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Hapus Terpilih
              </button>
              <button
                type="button"
                onClick={() => setSelectedCodes([])}
                className="text-xs font-semibold text-rose-700 hover:underline px-1"
              >
                Batal
              </button>
            </div>
          )}
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700 flex items-center justify-between">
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
          <DataLoading
            label="Memuat daftar Kelas Online..."
            variant="table"
            rows={4}
          />
        ) : filteredRooms.length === 0 ? (
          <div className="py-12 text-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 space-y-2">
            <div className="text-sm font-bold text-slate-800">
              Tidak ada Kelas Online yang cocok dengan filter
            </div>
            <p className="text-xs text-slate-500">
              Ubah kata kunci pencarian atau buat ruang virtual baru.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  <th className="p-3 w-10">
                    <input
                      type="checkbox"
                      aria-label="Pilih semua room"
                      checked={
                        deletableVisibleCodes.length > 0 &&
                        deletableVisibleCodes.every((c) => selectedCodes.includes(c))
                      }
                      onChange={toggleSelectAllVisible}
                      className="w-4 h-4 accent-blue-600 rounded"
                    />
                  </th>
                  <th className="p-3">Kelas Online &amp; Kode</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Keamanan &amp; Kebijakan</th>
                  <th className="p-3">Host &amp; Aktivitas</th>
                  <th className="p-3">Dibuat</th>
                  <th className="p-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRooms.map((room) => {
                  const isBusy = busyCode === room.roomCode;
                  const checked = selectedCodes.includes(room.roomCode);
                  return (
                    <tr
                      key={room.id}
                      className={`hover:bg-slate-50/80 transition ${
                        checked ? "bg-blue-50/40" : ""
                      }`}
                    >
                      <td className="p-3 align-top">
                        <input
                          type="checkbox"
                          disabled={!room.canDelete}
                          checked={checked}
                          onChange={() => toggleSelect(room.roomCode)}
                          aria-label={`Pilih ${room.roomCode}`}
                          className="w-4 h-4 accent-blue-600 rounded disabled:opacity-30"
                        />
                      </td>
                      <td className="p-3 align-top max-w-xs">
                        <div className="font-bold text-slate-900 leading-snug">
                          {room.roomName}
                        </div>
                        {room.roomDescription && (
                          <div className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">
                            {room.roomDescription}
                          </div>
                        )}
                        <div className="mt-1.5 flex items-center gap-1.5">
                          <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200/70">
                            {room.roomCode}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyLink(room.roomCode)}
                            className="p-1 rounded hover:bg-slate-200 text-slate-500"
                            title="Salin Link Meeting"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                        </div>
                      </td>

                      <td className="p-3 align-top whitespace-nowrap">
                        {room.roomStatus === "active" ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                            Live Aktif
                          </span>
                        ) : room.roomStatus === "scheduled" ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                            <CalendarClock className="w-3 h-3" />
                            Terjadwal
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                            Berakhir
                          </span>
                        )}
                      </td>

                      <td className="p-3 align-top">
                        <div className="flex flex-wrap gap-1">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                              room.roomVisibility === "private"
                                ? "bg-purple-50 text-purple-700 border-purple-200"
                                : "bg-slate-100 text-slate-600 border-slate-200"
                            }`}
                          >
                            {room.roomVisibility === "private" ? (
                              <Lock className="w-2.5 h-2.5" />
                            ) : (
                              <Globe className="w-2.5 h-2.5" />
                            )}
                            {room.roomVisibility === "private" ? "Private" : "Public"}
                          </span>
                          {room.hasPassword && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                              <KeyRound className="w-2.5 h-2.5" />
                              Pass
                            </span>
                          )}
                          {room.waitingRoomEnabled && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                              <ShieldCheck className="w-2.5 h-2.5" />
                              Waiting
                            </span>
                          )}
                          {room.isLocked && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                              <Lock className="w-2.5 h-2.5" />
                              Terkunci
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="p-3 align-top">
                        <div className="font-semibold text-slate-800">{room.hostName}</div>
                        <div className="flex items-center gap-3 text-[11px] text-slate-500 mt-1 tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            <Users className="w-3 h-3 text-slate-400" />
                            {room.activeParticipantCount}/{room.maxParticipants}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <MessageSquare className="w-3 h-3 text-slate-400" />
                            {room.messageCount || 0} chat
                          </span>
                        </div>
                      </td>

                      <td className="p-3 align-top whitespace-nowrap text-[11px] text-slate-500">
                        <div>{formatDateTimeShort(room.createdAt)}</div>
                        {room.endedAt && (
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            Selesai: {formatDateTimeShort(room.endedAt)}
                          </div>
                        )}
                        {room.startedAt && room.endedAt && (
                          <div className="text-[10px] text-blue-600 font-semibold mt-0.5 tabular-nums">
                            Durasi:{" "}
                            {formatDurationCompact(
                              Math.max(
                                0,
                                Math.round(
                                  (Date.parse(room.endedAt) - Date.parse(room.startedAt)) / 1000
                                )
                              )
                            )}
                          </div>
                        )}
                      </td>

                      <td className="p-3 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          <Link
                            href={`/meetings/${encodeURIComponent(room.roomCode)}/detail`}
                            title="Detail Sesi & History Absensi"
                            className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-blue-50 hover:border-blue-200 text-slate-700 hover:text-blue-700 transition"
                          >
                            <ClipboardList className="w-3.5 h-3.5" />
                          </Link>
                          {room.roomStatus !== "ended" && (
                            <a
                              href={`/meetings/${encodeURIComponent(room.roomCode)}?tab=meeting`}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Buka Pre-Join Lobby di Tab Baru"
                              className="p-2 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 transition"
                            >
                              <Video className="w-3.5 h-3.5" />
                            </a>
                          )}

                          {room.canModerate && room.roomStatus !== "ended" && (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => openEditModal(room)}
                                title="Edit Pengaturan Room"
                                className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 transition disabled:opacity-40"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>

                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleToggleLock(room)}
                                title={room.isLocked ? "Buka Kunci Room" : "Kunci Room"}
                                className="p-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 transition disabled:opacity-40"
                              >
                                {room.isLocked ? (
                                  <Unlock className="w-3.5 h-3.5 text-emerald-600" />
                                ) : (
                                  <Lock className="w-3.5 h-3.5 text-amber-600" />
                                )}
                              </button>

                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleEndRoom(room)}
                                title="Akhiri Kelas Online untuk Semua"
                                className="p-2 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-700 transition disabled:opacity-40"
                              >
                                <Power className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}

                          {room.canDelete && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDeleteRoom(room)}
                              title="Hapus Room Permanen"
                              className="p-2 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-600 text-rose-600 hover:text-white transition disabled:opacity-40"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Edit Room Settings Modal */}
      {editingRoom && (
        <ModalPortal
          onClose={() => setEditingRoom(null)}
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveEdit}
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Edit Kelas Online ({editingRoom.roomCode})
                </h2>
                <p className="text-[11px] text-slate-500">
                  Perubahan langsung diterapkan ke peserta aktif melalui server LiveKit.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingRoom(null)}
                className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Nama Ruang Kelas Online <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={150}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Deskripsi</label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Visibilitas</label>
                  <select
                    value={editVisibility}
                    onChange={(e) =>
                      setEditVisibility(e.target.value as VirtualRoomVisibility)
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-blue-500"
                  >
                    <option value="public">Public (Semua user LMS)</option>
                    <option value="private">Private (Hanya undangan)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Maksimum Peserta
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={200}
                    value={editMaxParticipants}
                    onChange={(e) => setEditMaxParticipants(Number(e.target.value) || 50)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              {/* Password Management */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800 inline-flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-amber-600" />
                    Password Ruangan ({editingRoom.hasPassword ? "Aktif" : "Tidak Ada"})
                  </span>
                  {editingRoom.hasPassword && (
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-rose-700 font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editClearPasscode}
                        onChange={(e) => setEditClearPasscode(e.target.checked)}
                        className="accent-rose-600"
                      />
                      Hapus Password
                    </label>
                  )}
                </div>
                {!editClearPasscode && (
                  <input
                    type="password"
                    maxLength={32}
                    value={editPasscode}
                    onChange={(e) => setEditPasscode(e.target.value)}
                    placeholder={
                      editingRoom.hasPassword
                        ? "Isi untuk mengganti password (kosongkan jika tetap)"
                        : "Opsional: masukkan password baru (min. 4 karakter)"
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-blue-500"
                  />
                )}
              </div>

              {/* Private Allowlist */}
              {editVisibility === "private" && invitableUsers.length > 0 && (
                <div className="rounded-xl border border-purple-200 bg-purple-50/40 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-purple-900">
                      Daftar Undangan Private ({editAllowedUsers.length} dipilih)
                    </span>
                    <input
                      type="text"
                      value={editUserSearch}
                      onChange={(e) => setEditUserSearch(e.target.value)}
                      placeholder="Cari peserta..."
                      className="px-2.5 py-1 rounded-lg border border-purple-200 bg-white text-[11px] w-44"
                    />
                  </div>
                  <div className="max-h-36 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {filteredEditUsers.map((u) => {
                      const active = editAllowedUsers.includes(u.id);
                      return (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() =>
                            setEditAllowedUsers((prev) =>
                              prev.includes(u.id)
                                ? prev.filter((id) => id !== u.id)
                                : [...prev, u.id]
                            )
                          }
                          className={`px-2.5 py-1.5 rounded-lg border text-left flex items-center justify-between gap-1 ${
                            active
                              ? "bg-purple-600 text-white border-purple-600"
                              : "bg-white text-slate-700 border-slate-200"
                          }`}
                        >
                          <span className="truncate font-medium">{u.fullName}</span>
                          {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Policy Toggles */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 cursor-pointer hover:bg-slate-50">
                  <span className="font-medium text-slate-700 inline-flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-slate-400" />
                    Kunci Ruangan
                  </span>
                  <input
                    type="checkbox"
                    checked={editLocked}
                    onChange={(e) => setEditLocked(e.target.checked)}
                    className="w-4 h-4 accent-blue-600"
                  />
                </label>

                <label className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 cursor-pointer hover:bg-slate-50">
                  <span className="font-medium text-slate-700 inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-slate-400" />
                    Waiting Room
                  </span>
                  <input
                    type="checkbox"
                    checked={editWaitingRoom}
                    onChange={(e) => setEditWaitingRoom(e.target.checked)}
                    className="w-4 h-4 accent-blue-600"
                  />
                </label>

                <label className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 cursor-pointer hover:bg-slate-50">
                  <span className="font-medium text-slate-700 inline-flex items-center gap-1.5">
                    <MonitorUp className="w-3.5 h-3.5 text-slate-400" />
                    Screen Share Peserta
                  </span>
                  <input
                    type="checkbox"
                    checked={editAllowScreenShare}
                    onChange={(e) => setEditAllowScreenShare(e.target.checked)}
                    className="w-4 h-4 accent-blue-600"
                  />
                </label>

                <label className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 cursor-pointer hover:bg-slate-50">
                  <span className="font-medium text-slate-700 inline-flex items-center gap-1.5">
                    <MessageSquare className="w-3.5 h-3.5 text-slate-400" />
                    Live Chat Peserta
                  </span>
                  <input
                    type="checkbox"
                    checked={editAllowChat}
                    onChange={(e) => setEditAllowChat(e.target.checked)}
                    className="w-4 h-4 accent-blue-600"
                  />
                </label>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-100 flex justify-end gap-2 bg-slate-50/70">
              <button
                type="button"
                onClick={() => setEditingRoom(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold"
              >
                {savingEdit ? "Menyimpan..." : "Simpan Perubahan"}
              </button>
            </div>
          </form>
        </ModalPortal>
      )}
    </div>
  );
}
