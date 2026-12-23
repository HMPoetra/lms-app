"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  Globe,
  KeyRound,
  Lock,
  MonitorUp,
  MessageSquare,
  Search,
  ShieldCheck,
  Users,
  Video,
} from "lucide-react";
import { useFeedback } from "@/context/FeedbackContext";
import type { VirtualRoomDTO, VirtualRoomVisibility } from "@/lib/meeting-types";
import { buildMeetingInviteUrl } from "@/lib/meeting-client-prefs";
import { withCsrfHeaders } from "@/lib/client-csrf";

interface InvitableUser {
  id: string;
  fullName: string;
  email: string;
  role: string;
}

export default function CreateVirtualMeetingPage() {
  const { notify } = useFeedback();

  const [roomName, setRoomName] = useState("");
  const [roomDescription, setRoomDescription] = useState("");
  const [roomVisibility, setRoomVisibility] = useState<VirtualRoomVisibility>("public");
  const [passcode, setPasscode] = useState("");
  const [maxParticipants, setMaxParticipants] = useState(50);
  const [waitingRoomEnabled, setWaitingRoomEnabled] = useState(false);
  const [allowParticipantScreenShare, setAllowParticipantScreenShare] = useState(true);
  const [allowParticipantChat, setAllowParticipantChat] = useState(true);
  const [startImmediately, setStartImmediately] = useState(true);
  const [scheduledFor, setScheduledFor] = useState("");

  const [invitableUsers, setInvitableUsers] = useState<InvitableUser[]>([]);
  const [allowedUserIds, setAllowedUserIds] = useState<string[]>([]);
  const [userSearch, setUserSearch] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdRoom, setCreatedRoom] = useState<VirtualRoomDTO | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/meetings", { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        if (Array.isArray(data.invitableUsers)) {
          setInvitableUsers(data.invitableUsers);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const filteredInvitable = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return invitableUsers.slice(0, 40);
    return invitableUsers
      .filter(
        (u) =>
          u.fullName.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          u.role.toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [invitableUsers, userSearch]);

  const toggleAllowedUser = (uid: string) => {
    setAllowedUserIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    if (roomName.trim().length < 3) {
      setError("Judul ruang Kelas Online minimal 3 karakter.");
      return;
    }
    if (passcode.trim() && passcode.trim().length < 4) {
      setError("Password opsional minimal 4 karakter.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/meetings", {
        method: "POST", headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          roomName: roomName.trim(),
          roomDescription: roomDescription.trim(),
          roomVisibility,
          passcode: passcode.trim() || undefined,
          allowedUserIds: roomVisibility === "private" ? allowedUserIds : [],
          maxParticipants,
          waitingRoomEnabled,
          allowParticipantScreenShare,
          allowParticipantChat,
          startImmediately,
          scheduledFor: !startImmediately && scheduledFor ? scheduledFor : null,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "Gagal membuat ruang Kelas Online.");
        return;
      }
      setCreatedRoom(data.room);
      notify({
        type: "success",
        title: "Ruang Virtual Dibuat",
        message: `Room ${data.room.roomCode} siap digunakan.`,
        category: "Meeting",
      });
    } catch {
      setError("Gagal terhubung ke server. Periksa koneksi internet Anda.");
    } finally {
      setSubmitting(false);
    }
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify({
        type: "success",
        title: `${label} Disalin`,
        message: text,
        category: "Meeting",
      });
    } catch {
      notify({
        type: "warning",
        title: "Salin Manual",
        message: "Clipboard tidak diizinkan browser, silakan salin teks secara manual.",
        category: "Meeting",
      });
    }
  };

  if (createdRoom) {
    const inviteUrl = buildMeetingInviteUrl(createdRoom.roomCode);
    return (
      <div className="w-full max-w-none space-y-6">
        <div className="bg-white rounded-2xl border border-emerald-200 shadow-sm p-6 sm:p-8 space-y-6">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <span className="text-[11px] font-semibold text-emerald-700 uppercase tracking-wide">
                Ruang Virtual Siap
              </span>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
                {createdRoom.roomName}
              </h1>
              {createdRoom.roomDescription && (
                <p className="text-xs text-slate-500">{createdRoom.roomDescription}</p>
              )}
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[11px] text-slate-500">Room ID Unik</div>
                <div className="text-lg font-mono font-bold text-blue-700">
                  {createdRoom.roomCode}
                </div>
              </div>
              <button
                type="button"
                onClick={() => copyText(createdRoom.roomCode, "Room ID")}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700"
              >
                <Copy className="w-3.5 h-3.5" />
                Salin Kode
              </button>
            </div>

            <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] text-slate-500">Meeting Link</div>
                <div className="text-xs font-mono text-slate-800 truncate">{inviteUrl}</div>
              </div>
              <button
                type="button"
                onClick={() => copyText(inviteUrl, "Tautan Meeting")}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-blue-50 border border-blue-200 hover:bg-blue-100 text-xs font-semibold text-blue-700 shrink-0"
              >
                <Copy className="w-3.5 h-3.5" />
                Salin Link
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div className="rounded-xl border border-slate-200 p-3">
              <div className="text-[10px] text-slate-400 uppercase font-semibold">Akses</div>
              <div className="font-semibold text-slate-800 capitalize mt-0.5">
                {createdRoom.roomVisibility}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 p-3">
              <div className="text-[10px] text-slate-400 uppercase font-semibold">Kapasitas</div>
              <div className="font-semibold text-slate-800 mt-0.5">
                {createdRoom.maxParticipants} Peserta
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 p-3">
              <div className="text-[10px] text-slate-400 uppercase font-semibold">Waiting Room</div>
              <div className="font-semibold text-slate-800 mt-0.5">
                {createdRoom.waitingRoomEnabled ? "Aktif" : "Langsung Masuk"}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 p-3">
              <div className="text-[10px] text-slate-400 uppercase font-semibold">Password</div>
              <div className="font-semibold text-slate-800 mt-0.5">
                {createdRoom.hasPassword ? "Diproteksi" : "Tanpa Password"}
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-3 pt-2">
            <a
              href={`/meetings/${encodeURIComponent(createdRoom.roomCode)}?tab=meeting`}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full sm:flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm transition"
            >
              <Video className="w-4 h-4" />
              <span>Masuk Pre-Join Lobby</span>
              <ArrowRight className="w-4 h-4" />
            </a>
            <Link
              href="/meetings"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-semibold transition"
            >
              Kembali ke Daftar
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-none space-y-6">
      <div className="flex items-center justify-between gap-3">
        <Link
          href="/meetings"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-blue-600 transition"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Kembali ke Kelas Online</span>
        </Link>
      </div>

      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-6 sm:p-8 space-y-6"
      >
        <div className="space-y-1 border-b border-slate-100 pb-4">
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            Buat Ruang Kelas Online
          </h1>
          <p className="text-xs text-slate-500">
            Atur identitas ruang, privasi, kapasitas peserta, dan kebijakan moderasi sebelum sesi
            dimulai.
          </p>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 font-medium">
            {error}
          </div>
        )}

        {/* Basic Info */}
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Nama Ruang Kelas Online <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              minLength={3}
              maxLength={150}
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              placeholder="Contoh: Kelas Online Fiber Optic Batch 12 / Briefing Mingguan TC"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Deskripsi / Agenda Meeting
            </label>
            <textarea
              rows={3}
              maxLength={500}
              value={roomDescription}
              onChange={(e) => setRoomDescription(e.target.value)}
              placeholder="Tuliskan agenda, topik materi, atau instruksi singkat bagi peserta..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        {/* Visibility & Access */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Visibilitas Ruangan
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setRoomVisibility("public")}
                className={`p-3 rounded-xl border text-left transition ${
                  roomVisibility === "public"
                    ? "border-blue-500 bg-blue-50/70 text-blue-900"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-bold">
                  <Globe className="w-3.5 h-3.5" /> Public
                </div>
                <div className="text-[11px] opacity-80 mt-0.5">
                  Semua user LMS dapat bergabung via link/kode
                </div>
              </button>
              <button
                type="button"
                onClick={() => setRoomVisibility("private")}
                className={`p-3 rounded-xl border text-left transition ${
                  roomVisibility === "private"
                    ? "border-purple-500 bg-purple-50/70 text-purple-900"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-bold">
                  <Lock className="w-3.5 h-3.5" /> Private
                </div>
                <div className="text-[11px] opacity-80 mt-0.5">
                  Hanya peserta terundang yang diizinkan
                </div>
              </button>
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Password Ruangan (Opsional)
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  maxLength={32}
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Kosongkan jika tanpa password"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
                />
              </div>
              <p className="text-[10px] text-slate-400 mt-1">
                Disimpan sebagai hash kriptografi (scrypt), bukan plaintext.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Maksimum Peserta
              </label>
              <div className="relative">
                <Users className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="number"
                  min={2}
                  max={200}
                  value={maxParticipants}
                  onChange={(e) => setMaxParticipants(Number(e.target.value) || 50)}
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Private Room Invitees */}
        {roomVisibility === "private" && (
          <div className="rounded-xl border border-purple-200 bg-purple-50/40 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-purple-900">
                  Pilih Peserta yang Diizinkan (Private Room)
                </div>
                <div className="text-[11px] text-purple-700">
                  {allowedUserIds.length} pengguna dipilih (Host otomatis diizinkan)
                </div>
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Cari nama atau email..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-purple-200 bg-white text-xs focus:outline-none focus:border-purple-500"
                />
              </div>
            </div>

            <div className="max-h-48 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 pr-1">
              {filteredInvitable.map((u) => {
                const selected = allowedUserIds.includes(u.id);
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => toggleAllowedUser(u.id)}
                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left text-xs transition ${
                      selected
                        ? "bg-purple-600 text-white border-purple-600"
                        : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{u.fullName}</div>
                      <div
                        className={`text-[10px] truncate ${
                          selected ? "text-purple-100" : "text-slate-400"
                        }`}
                      >
                        {u.email} • {u.role}
                      </div>
                    </div>
                    {selected && <Check className="w-4 h-4 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Schedule & Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
          <div className="space-y-2.5">
            <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
              <CalendarClock className="w-4 h-4 text-blue-600" />
              Waktu Mulai
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setStartImmediately(true)}
                className={`flex-1 py-2 px-3 rounded-xl border text-xs font-semibold transition ${
                  startImmediately
                    ? "bg-blue-600 text-white border-blue-600"
                    : "bg-slate-50 text-slate-600 border-slate-200"
                }`}
              >
                Aktifkan Sekarang
              </button>
              <button
                type="button"
                onClick={() => setStartImmediately(false)}
                className={`flex-1 py-2 px-3 rounded-xl border text-xs font-semibold transition ${
                  !startImmediately
                    ? "bg-blue-600 text-white border-blue-600"
                    : "bg-slate-50 text-slate-600 border-slate-200"
                }`}
              >
                Jadwalkan
              </button>
            </div>
            {!startImmediately && (
              <input
                type="datetime-local"
                value={scheduledFor}
                onChange={(e) => setScheduledFor(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-500"
              />
            )}
          </div>

          <div className="space-y-2.5">
            <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-blue-600" />
              Kebijakan Ruangan
            </div>

            <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-slate-200 cursor-pointer hover:bg-slate-50">
              <span className="text-xs text-slate-700 font-medium">
                Aktifkan Waiting Room (Persetujuan Host)
              </span>
              <input
                type="checkbox"
                checked={waitingRoomEnabled}
                onChange={(e) => setWaitingRoomEnabled(e.target.checked)}
                className="w-4 h-4 accent-blue-600"
              />
            </label>

            <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-slate-200 cursor-pointer hover:bg-slate-50">
              <span className="text-xs text-slate-700 font-medium inline-flex items-center gap-1.5">
                <MonitorUp className="w-3.5 h-3.5 text-slate-400" />
                Izinkan Peserta Screen Sharing
              </span>
              <input
                type="checkbox"
                checked={allowParticipantScreenShare}
                onChange={(e) => setAllowParticipantScreenShare(e.target.checked)}
                className="w-4 h-4 accent-blue-600"
              />
            </label>

            <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-slate-200 cursor-pointer hover:bg-slate-50">
              <span className="text-xs text-slate-700 font-medium inline-flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5 text-slate-400" />
                Izinkan Live Chat Peserta
              </span>
              <input
                type="checkbox"
                checked={allowParticipantChat}
                onChange={(e) => setAllowParticipantChat(e.target.checked)}
                className="w-4 h-4 accent-blue-600"
              />
            </label>
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
          <Link
            href="/meetings"
            className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            Batal
          </Link>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold shadow-sm transition"
          >
            <Video className="w-4 h-4" />
            <span>{submitting ? "Membuat Ruangan..." : "Buat Ruang Virtual"}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
