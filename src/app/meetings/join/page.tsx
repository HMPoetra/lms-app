"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  KeyRound,
  Link2,
  Lock,
  ShieldCheck,
  Users,
  Video,
} from "lucide-react";
import {
  extractRoomCodeFromInput,
  VirtualRoomDTO,
} from "@/lib/meeting-types";
import { useFeedback } from "@/context/FeedbackContext";

export default function JoinVirtualMeetingPage() {
  const router = useRouter();
  const { notify } = useFeedback();
  const [input, setInput] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewRoom, setPreviewRoom] = useState<VirtualRoomDTO | null>(null);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = extractRoomCodeFromInput(input);
    if (!code) {
      const msg = "Masukkan Room ID (contoh: MV-ABCD-1234) atau tempel tautan meeting yang valid.";
      setError(msg);
      notify({ type: "warning", title: "Kode Kelas Tidak Valid", message: msg, category: "Kelas Online" });
      setPreviewRoom(null);
      return;
    }

    setChecking(true);
    setError(null);
    setPreviewRoom(null);
    try {
      const res = await fetch(`/api/meetings/${encodeURIComponent(code)}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        const msg = data.error || "Ruang Kelas Online tidak ditemukan.";
        setError(msg);
        notify({ type: "error", title: "Ruang Tidak Ditemukan", message: msg, category: "Kelas Online" });
        return;
      }
      setPreviewRoom(data.room);
    } catch {
      const msg = "Gagal memeriksa ruang Kelas Online. Periksa koneksi jaringan Anda.";
      setError(msg);
      notify({ type: "error", title: "Gagal Memeriksa Ruang", message: msg, category: "Kelas Online" });
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="w-full max-w-none space-y-6">
      <Link
        href="/meetings"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-blue-600 transition"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Kembali ke Kelas Online</span>
      </Link>

      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-6 sm:p-8 space-y-6">
        <div className="space-y-1.5">
          <div className="w-11 h-11 rounded-2xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center mb-3">
            <Link2 className="w-5 h-5" />
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            Gabung ke Kelas Online
          </h1>
          <p className="text-xs text-slate-500 leading-relaxed">
            Masukkan Room ID unik atau tempel tautan undangan Kelas Online untuk memeriksa status ruang
            sebelum masuk ke Pre-Join Lobby.
          </p>
        </div>

        <form onSubmit={handleLookup} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Room ID atau Meeting Link
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="MV-XXXX-XXXX atau https://.../meetings/MV-XXXX-XXXX"
                className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-blue-500 focus:outline-none text-sm font-mono"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={checking}
            className="w-full py-3 rounded-xl bg-slate-900 hover:bg-blue-600 disabled:opacity-50 text-white text-sm font-semibold transition"
          >
            {checking ? "Memeriksa Ruangan..." : "Cari & Verifikasi Ruangan"}
          </button>
        </form>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 flex items-start gap-2.5 text-xs text-rose-700">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {previewRoom && (
          <div className="rounded-2xl border border-blue-200 bg-blue-50/40 p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[11px] font-mono font-bold text-blue-700">
                  {previewRoom.roomCode}
                </div>
                <h2 className="text-base font-bold text-slate-900 mt-0.5">
                  {previewRoom.roomName}
                </h2>
                {previewRoom.roomDescription && (
                  <p className="text-xs text-slate-600 mt-1">{previewRoom.roomDescription}</p>
                )}
              </div>
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0 ${
                  previewRoom.roomStatus === "active"
                    ? "bg-emerald-100 text-emerald-700"
                    : previewRoom.roomStatus === "ended"
                      ? "bg-slate-200 text-slate-600"
                      : "bg-blue-100 text-blue-700"
                }`}
              >
                {previewRoom.roomStatus === "active"
                  ? "Live Aktif"
                  : previewRoom.roomStatus === "ended"
                    ? "Berakhir"
                    : "Terjadwal"}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1">
                <Users className="w-3.5 h-3.5" />
                {previewRoom.activeParticipantCount}/{previewRoom.maxParticipants} peserta
              </span>
              <span>Host: {previewRoom.hostName}</span>
              {previewRoom.hasPassword && (
                <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                  <KeyRound className="w-3 h-3" /> Memerlukan Password
                </span>
              )}
              {previewRoom.waitingRoomEnabled && (
                <span className="inline-flex items-center gap-1 text-blue-700 font-medium">
                  <ShieldCheck className="w-3 h-3" /> Waiting Room
                </span>
              )}
              {previewRoom.isLocked && (
                <span className="inline-flex items-center gap-1 text-rose-700 font-medium">
                  <Lock className="w-3 h-3" /> Ruangan Terkunci
                </span>
              )}
            </div>

            {previewRoom.roomStatus === "ended" ||
            (previewRoom.isLocked && !previewRoom.canModerate) ? (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-700 font-medium flex items-center gap-2">
                <Lock className="w-4 h-4 shrink-0" />
                <span>
                  {previewRoom.roomStatus === "ended"
                    ? "Sesi kelas telah diakhiri oleh Trainer/Host dan otomatis terkunci. Tidak dapat mengikuti ulang."
                    : "Ruangan sedang dikunci oleh Trainer/Host."}
                </span>
              </div>
            ) : (
              <a
                href={`/meetings/${encodeURIComponent(previewRoom.roomCode)}?tab=meeting`}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition"
              >
                <Video className="w-4 h-4" />
                <span>Lanjut ke Pre-Join Lobby</span>
                <ArrowRight className="w-4 h-4" />
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
