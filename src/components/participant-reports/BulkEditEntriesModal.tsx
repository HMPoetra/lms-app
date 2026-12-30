"use client";

import React, { useEffect, useState } from "react";
import { Pencil, Save, X } from "lucide-react";
import { ModalPortal } from "@/components/ui/ModalPortal";
import { ActionLoading } from "@/components/loading";

interface BulkEditEntriesModalProps {
  open: boolean;
  selectedCount: number;
  saving?: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    notes: string;
    patch: {
      applyJobLevel: boolean;
      jobLevel: string;
      applySoName: boolean;
      soName: string;
      applyTrainerNotes: boolean;
      trainerNotes: string;
      applyShowQr: boolean;
      certificateShowQr: boolean;
      applyIssuedAt: boolean;
      certificateIssuedAt: string;
    };
  }) => Promise<void>;
}

export const BulkEditEntriesModal: React.FC<BulkEditEntriesModalProps> = ({
  open,
  selectedCount,
  saving = false,
  onClose,
  onSubmit,
}) => {
  const [applyJobLevel, setApplyJobLevel] = useState(false);
  const [jobLevel, setJobLevel] = useState("");
  const [applySoName, setApplySoName] = useState(false);
  const [soName, setSoName] = useState("");
  const [applyTrainerNotes, setApplyTrainerNotes] = useState(false);
  const [trainerNotes, setTrainerNotes] = useState("");
  const [applyShowQr, setApplyShowQr] = useState(false);
  const [certificateShowQr, setCertificateShowQr] = useState(true);
  const [applyIssuedAt, setApplyIssuedAt] = useState(false);
  const [certificateIssuedAt, setCertificateIssuedAt] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (!open) return;
    setApplyJobLevel(false);
    setJobLevel("");
    setApplySoName(false);
    setSoName("");
    setApplyTrainerNotes(false);
    setTrainerNotes("");
    setApplyShowQr(false);
    setCertificateShowQr(true);
    setApplyIssuedAt(false);
    setCertificateIssuedAt(new Date().toISOString().slice(0, 10));
    setNotes("");
  }, [open]);

  if (!open) return null;

  const hasAnyField =
    applyJobLevel ||
    applySoName ||
    applyTrainerNotes ||
    applyShowQr ||
    applyIssuedAt;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasAnyField) return;
    await onSubmit({
      notes: notes.trim(),
      patch: {
        applyJobLevel,
        jobLevel: jobLevel.trim(),
        applySoName,
        soName: soName.trim(),
        applyTrainerNotes,
        trainerNotes: trainerNotes.trim(),
        applyShowQr,
        certificateShowQr,
        applyIssuedAt,
        certificateIssuedAt: certificateIssuedAt.trim(),
      },
    });
  };

  return (
    <ModalPortal onClick={onClose} role="dialog" aria-modal="true" zIndex={120}>
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[calc(100dvh-2rem)]"
      >
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center">
              <Pencil className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                Edit Massal ({selectedCount} Peserta Dipilih)
              </h2>
              <p className="text-[11px] text-slate-500">
                Centang kolom yang ingin diubah secara serentak. Perubahan otomatis disimpan sebagai batch bulk di database.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-slate-200/70 text-slate-500"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-4 text-xs">
          <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2">
            <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={applyJobLevel}
                onChange={(e) => setApplyJobLevel(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-600"
              />
              <span>Ubah Job Level / Posisi</span>
            </label>
            {applyJobLevel && (
              <input
                type="text"
                value={jobLevel}
                onChange={(e) => setJobLevel(e.target.value)}
                placeholder="Contoh: Teknisi SC"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
              />
            )}
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2">
            <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={applySoName}
                onChange={(e) => setApplySoName(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-600"
              />
              <span>Ubah System Operasi (SO)</span>
            </label>
            {applySoName && (
              <input
                type="text"
                value={soName}
                onChange={(e) => setSoName(e.target.value)}
                placeholder="Contoh: Bandung / Bogor / HQ"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
              />
            )}
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2">
            <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={applyIssuedAt}
                onChange={(e) => setApplyIssuedAt(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-600"
              />
              <span>Ubah Tanggal Terbit Sertifikat</span>
            </label>
            {applyIssuedAt && (
              <input
                type="date"
                value={certificateIssuedAt}
                onChange={(e) => setCertificateIssuedAt(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
              />
            )}
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2">
            <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={applyShowQr}
                onChange={(e) => setApplyShowQr(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-600"
              />
              <span>Ubah Tampilan QR Code Sertifikat</span>
            </label>
            {applyShowQr && (
              <select
                value={certificateShowQr ? "on" : "off"}
                onChange={(e) => setCertificateShowQr(e.target.value === "on")}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
              >
                <option value="on">Tampilkan QR Code (ON)</option>
                <option value="off">Sembunyikan QR Code (OFF)</option>
              </select>
            )}
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2">
            <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={applyTrainerNotes}
                onChange={(e) => setApplyTrainerNotes(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-600"
              />
              <span>Perbarui Catatan Trainer / Evaluasi</span>
            </label>
            {applyTrainerNotes && (
              <textarea
                rows={3}
                value={trainerNotes}
                onChange={(e) => setTrainerNotes(e.target.value)}
                placeholder="Catatan evaluasi serentak untuk peserta terpilih..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
              />
            )}
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Keterangan Batch (Opsional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Contoh: Penyesuaian SO peserta gelombang 2"
              className="w-full px-3 py-2 rounded-xl border border-slate-200"
            />
          </div>
        </div>

        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={saving || !hasAnyField}
            className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
          >
            {saving ? (
              <ActionLoading inline tone="dark" label="Menyimpan..." />
            ) : (
              <>
                <Save className="w-3.5 h-3.5" />
                <span>Terapkan ke {selectedCount} Peserta</span>
              </>
            )}
          </button>
        </div>
      </form>
    </ModalPortal>
  );
};
