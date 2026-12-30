"use client";

import React, { useEffect, useState } from "react";
import { Save, UserPlus, X } from "lucide-react";
import { ModalPortal } from "@/components/ui/ModalPortal";
import { ActionLoading } from "@/components/loading";
import type { ParticipantReportEntry } from "@/lib/participant-reports-types";

export interface LmsUserOption {
  id: string;
  fullName: string;
  role: string;
  division?: string;
  placementName?: string;
  jobLevelName?: string;
}

interface ParticipantEntryModalProps {
  open: boolean;
  entry?: ParticipantReportEntry | null;
  lmsUsers: LmsUserOption[];
  saving?: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    entryId?: string;
    userId?: string;
    fullName: string;
    jobLevel: string;
    soName: string;
    trainerNotes: string;
    certificateNumber?: string;
    certificateIssuedAt?: string;
    certificateShowQr?: boolean;
  }) => Promise<void>;
}

export const ParticipantEntryModal: React.FC<ParticipantEntryModalProps> = ({
  open,
  entry,
  lmsUsers,
  saving = false,
  onClose,
  onSubmit,
}) => {
  const [userId, setUserId] = useState("");
  const [fullName, setFullName] = useState("");
  const [jobLevel, setJobLevel] = useState("");
  const [soName, setSoName] = useState("");
  const [trainerNotes, setTrainerNotes] = useState("");
  const [certificateNumber, setCertificateNumber] = useState("");
  const [certificateIssuedAt, setCertificateIssuedAt] = useState("");
  const [certificateShowQr, setCertificateShowQr] = useState(true);

  useEffect(() => {
    if (!open) return;
    if (entry) {
      setUserId(entry.userId || "");
      setFullName(entry.fullName || "");
      setJobLevel(entry.jobLevel || "");
      setSoName(entry.soName || "");
      setTrainerNotes(entry.trainerNotes || "");
      setCertificateNumber(entry.certificateNumber || "");
      setCertificateIssuedAt(entry.certificateIssuedAt || "");
      setCertificateShowQr(Boolean(entry.certificateShowQr));
    } else {
      setUserId("");
      setFullName("");
      setJobLevel("");
      setSoName("");
      setTrainerNotes("");
      setCertificateNumber("");
      setCertificateIssuedAt("");
      setCertificateShowQr(true);
    }
  }, [open, entry]);

  if (!open) return null;

  const handleSelectUser = (selectedId: string) => {
    setUserId(selectedId);
    const matched = lmsUsers.find((u) => u.id === selectedId);
    if (matched) {
      setFullName(matched.fullName);
      if (matched.jobLevelName) setJobLevel(matched.jobLevelName);
      if (matched.placementName) setSoName(matched.placementName);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) return;
    await onSubmit({
      entryId: entry?.id,
      userId: userId || undefined,
      fullName: fullName.trim(),
      jobLevel: jobLevel.trim(),
      soName: soName.trim(),
      trainerNotes: trainerNotes.trim(),
      certificateNumber: entry ? certificateNumber.trim() : undefined,
      certificateIssuedAt: entry ? certificateIssuedAt.trim() : undefined,
      certificateShowQr: entry ? certificateShowQr : true,
    });
  };

  return (
    <ModalPortal onClick={onClose} role="dialog" aria-modal="true" zIndex={115}>
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col"
      >
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center">
              <UserPlus className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                {entry ? "Edit Data Peserta" : "Tambah Peserta Program"}
              </h2>
              <p className="text-[11px] text-slate-500">
                Tautkan ke akun Trainee LMS agar peserta dapat melihat rapor &amp; sertifikatnya sendiri.
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-xl hover:bg-slate-200/70 text-slate-500">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 text-xs">
          {lmsUsers.length > 0 && (
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Tautkan Akun Trainee LMS (Opsional)
              </label>
              <select
                value={userId}
                onChange={(e) => handleSelectUser(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
              >
                <option value="">-- Tidak tertaut / Input manual --</option>
                {lmsUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName}
                    {u.placementName ? ` — ${u.placementName}` : ""}
                    {u.jobLevelName ? ` (${u.jobLevelName})` : ""}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Nama Lengkap *</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Contoh: Farhan Maulana Putra"
              className="w-full px-3 py-2 rounded-xl border border-slate-200"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Job Level / Posisi</label>
              <input
                type="text"
                value={jobLevel}
                onChange={(e) => setJobLevel(e.target.value)}
                placeholder="Contoh: Teknisi SC"
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">System Operasi (SO)</label>
              <input
                type="text"
                value={soName}
                onChange={(e) => setSoName(e.target.value)}
                placeholder="Contoh: Bandung / Bogor / HQ"
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">Catatan Trainer / Evaluasi</label>
            <textarea
              rows={3}
              value={trainerNotes}
              onChange={(e) => setTrainerNotes(e.target.value)}
              placeholder="Catatan perkembangan atau rekomendasi tindak lanjut..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200"
            />
          </div>

          {entry && (
            <div className="pt-3 border-t border-slate-200 space-y-3">
              <div className="font-bold text-slate-800 text-[11px] uppercase tracking-wider">
                Pengaturan Sertifikat Peserta
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Nomor Sertifikat</label>
                  <input
                    type="text"
                    value={certificateNumber}
                    onChange={(e) => setCertificateNumber(e.target.value)}
                    placeholder="Kosongkan / otomatis saat diterbitkan"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Tanggal Terbit</label>
                  <input
                    type="date"
                    value={certificateIssuedAt}
                    onChange={(e) => setCertificateIssuedAt(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={certificateShowQr}
                  onChange={(e) => setCertificateShowQr(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-blue-600"
                />
                <span>Tampilkan QR Code Verifikasi pada Sertifikat</span>
              </label>
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2.5">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700">
            Batal
          </button>
          <button
            type="submit"
            disabled={saving || !fullName.trim()}
            className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
          >
            {saving ? (
              <ActionLoading inline tone="dark" label="Menyimpan..." />
            ) : (
              <>
                <Save className="w-3.5 h-3.5" />
                <span>Simpan Peserta</span>
              </>
            )}
          </button>
        </div>
      </form>
    </ModalPortal>
  );
};
