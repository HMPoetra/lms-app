"use client";

import React, { useEffect, useState } from "react";
import { Database, Save, X } from "lucide-react";
import { ModalPortal } from "@/components/ui/ModalPortal";
import { ActionLoading } from "@/components/loading";
import type {
  ParticipantReportBulkBatch,
  ParticipantReportEntry,
} from "@/lib/participant-reports-types";

interface EditableBatchRow {
  id: string;
  fullName: string;
  jobLevel: string;
  soName: string;
  certificateNumber: string;
  certificateIssuedAt: string;
  certificateShowQr: boolean;
  trainerNotes: string;
}

interface BulkBatchEditorModalProps {
  open: boolean;
  batch: ParticipantReportBulkBatch | null;
  entries: ParticipantReportEntry[];
  canEdit: boolean;
  saving?: boolean;
  onClose: () => void;
  onSave: (payload: {
    batchId: string;
    notes: string;
    rows: EditableBatchRow[];
  }) => Promise<void>;
}

export const BulkBatchEditorModal: React.FC<BulkBatchEditorModalProps> = ({
  open,
  batch,
  entries,
  canEdit,
  saving = false,
  onClose,
  onSave,
}) => {
  const [notes, setNotes] = useState("");
  const [rows, setRows] = useState<EditableBatchRow[]>([]);

  useEffect(() => {
    if (!open || !batch) return;
    setNotes(batch.notes || "");
    const idSet = new Set(batch.entryIds || []);
    const matched = entries.filter((e) => idSet.has(e.id));
    setRows(
      matched.map((e) => ({
        id: e.id,
        fullName: e.fullName || "",
        jobLevel: e.jobLevel || "",
        soName: e.soName || "",
        certificateNumber: e.certificateNumber || "",
        certificateIssuedAt: e.certificateIssuedAt || "",
        certificateShowQr: Boolean(e.certificateShowQr),
        trainerNotes: e.trainerNotes || "",
      }))
    );
  }, [open, batch, entries]);

  if (!open || !batch) return null;

  const updateRow = (idx: number, patch: Partial<EditableBatchRow>) => {
    setRows((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, ...patch } : row))
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    await onSave({ batchId: batch.id, notes: notes.trim(), rows });
  };

  return (
    <ModalPortal onClick={onClose} role="dialog" aria-modal="true" zIndex={120}>
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-6xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[calc(100dvh-2rem)]"
      >
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center">
              <Database className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                {canEdit ? "Edit Data Batch Bulk" : "Detail Batch Bulk (Read-Only)"} —{" "}
                <span className="font-mono text-blue-700">{batch.batchCode}</span>
              </h2>
              <p className="text-[11px] text-slate-500">
                Jenis: <strong>{batch.batchType}</strong> • {rows.length} baris aktif tertaut • Status:{" "}
                <strong>{batch.status}</strong>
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
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Catatan / Keterangan Batch
            </label>
            <input
              type="text"
              readOnly={!canEdit}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={`w-full px-3 py-2 rounded-xl border border-slate-200 ${
                canEdit ? "bg-white" : "bg-slate-100 text-slate-600"
              }`}
            />
          </div>

          {rows.length === 0 ? (
            <div className="p-6 rounded-xl border border-slate-200 bg-slate-50 text-center text-slate-500">
              Tidak ada baris peserta aktif yang masih tertaut ke batch ini (mungkin sudah dihapus).
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-[11px] border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 font-bold text-left">
                    <th className="px-2.5 py-2 border-b border-r border-slate-200 w-9 text-center">No</th>
                    <th className="px-2.5 py-2 border-b border-r border-slate-200 min-w-[165px]">Nama Lengkap</th>
                    <th className="px-2.5 py-2 border-b border-r border-slate-200 min-w-[125px]">Job Level</th>
                    <th className="px-2.5 py-2 border-b border-r border-slate-200 min-w-[95px]">SO</th>
                    <th className="px-2.5 py-2 border-b border-r border-slate-200 min-w-[155px]">No. Sertifikat</th>
                    <th className="px-2.5 py-2 border-b border-r border-slate-200 min-w-[120px]">Tgl Terbit</th>
                    <th className="px-2.5 py-2 border-b border-r border-slate-200 text-center w-16">QR</th>
                    <th className="px-2.5 py-2 border-b border-slate-200 min-w-[180px]">Catatan Trainer</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, idx) => (
                    <tr key={row.id} className="border-b border-slate-200 hover:bg-slate-50/70">
                      <td className="px-2 py-1.5 border-r border-slate-200 text-center text-slate-500">{idx + 1}</td>
                      <td className="p-1 border-r border-slate-200">
                        <input
                          type="text"
                          readOnly={!canEdit}
                          value={row.fullName}
                          onChange={(e) => updateRow(idx, { fullName: e.target.value })}
                          className="w-full px-2 py-1 rounded-lg border border-transparent focus:border-blue-400 bg-transparent focus:bg-white outline-none font-semibold"
                        />
                      </td>
                      <td className="p-1 border-r border-slate-200">
                        <input
                          type="text"
                          readOnly={!canEdit}
                          value={row.jobLevel}
                          onChange={(e) => updateRow(idx, { jobLevel: e.target.value })}
                          className="w-full px-2 py-1 rounded-lg border border-transparent focus:border-blue-400 bg-transparent focus:bg-white outline-none"
                        />
                      </td>
                      <td className="p-1 border-r border-slate-200">
                        <input
                          type="text"
                          readOnly={!canEdit}
                          value={row.soName}
                          onChange={(e) => updateRow(idx, { soName: e.target.value })}
                          className="w-full px-2 py-1 rounded-lg border border-transparent focus:border-blue-400 bg-transparent focus:bg-white outline-none"
                        />
                      </td>
                      <td className="p-1 border-r border-slate-200">
                        <input
                          type="text"
                          readOnly={!canEdit}
                          value={row.certificateNumber}
                          placeholder="-"
                          onChange={(e) => updateRow(idx, { certificateNumber: e.target.value })}
                          className="w-full px-2 py-1 rounded-lg border border-transparent focus:border-blue-400 bg-transparent focus:bg-white outline-none font-mono"
                        />
                      </td>
                      <td className="p-1 border-r border-slate-200">
                        <input
                          type="date"
                          disabled={!canEdit}
                          value={row.certificateIssuedAt}
                          onChange={(e) => updateRow(idx, { certificateIssuedAt: e.target.value })}
                          className="w-full px-1.5 py-1 rounded-lg border border-transparent focus:border-blue-400 bg-transparent focus:bg-white outline-none"
                        />
                      </td>
                      <td className="p-1 border-r border-slate-200 text-center">
                        <input
                          type="checkbox"
                          disabled={!canEdit}
                          checked={row.certificateShowQr}
                          onChange={(e) => updateRow(idx, { certificateShowQr: e.target.checked })}
                          className="w-4 h-4 rounded border-slate-300 text-blue-600"
                        />
                      </td>
                      <td className="p-1">
                        <input
                          type="text"
                          readOnly={!canEdit}
                          value={row.trainerNotes}
                          placeholder="-"
                          onChange={(e) => updateRow(idx, { trainerNotes: e.target.value })}
                          className="w-full px-2 py-1 rounded-lg border border-transparent focus:border-blue-400 bg-transparent focus:bg-white outline-none"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700"
          >
            {canEdit ? "Batal" : "Tutup"}
          </button>
          {canEdit && (
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              {saving ? (
                <ActionLoading inline tone="dark" label="Menyimpan..." />
              ) : (
                <>
                  <Save className="w-3.5 h-3.5" />
                  <span>Simpan Perubahan Batch</span>
                </>
              )}
            </button>
          )}
        </div>
      </form>
    </ModalPortal>
  );
};
