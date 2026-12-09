"use client";

import React, { useMemo, useState } from "react";
import { BookOpen, Plus, Search, SquarePen, Trash2, X } from "lucide-react";
import {
  MasterTrainingName,
  TrainingMethod,
  useLMS,
} from "@/context/LMSContext";
import { useFeedback } from "@/context/FeedbackContext";

interface MasterTrainingProgramCardProps {
  canManage: boolean;
  onFeedback?: (type: "success" | "error", text: string) => void;
  onCreated?: (program: MasterTrainingName) => void;
}

/**
 * Shared CRUD card for Master Program Pelatihan (`trainingNames`),
 * usable in both /modules (for Trainer & Kepala Admin) and /settings.
 */
export const MasterTrainingProgramCard: React.FC<
  MasterTrainingProgramCardProps
> = ({ canManage, onFeedback, onCreated }) => {
  const {
    can,
    trainingNames,
    modules,
    schedules,
    enrollments,
    addMasterTrainingName,
    updateMasterTrainingName,
    toggleMasterTrainingNameStatus,
    deleteMasterItem,
  } = useLMS();
  const { confirm } = useFeedback();

  const canDeleteMaster = canManage && can("delete_master_data");

  const [search, setSearch] = useState("");
  const [trnCode, setTrnCode] = useState("");
  const [trnTitle, setTrnTitle] = useState("");
  const [trnMethod, setTrnMethod] = useState<TrainingMethod>("Offline");

  const [editing, setEditing] = useState<{
    id: number;
    code: string;
    title: string;
    method: TrainingMethod;
  } | null>(null);

  const [deletingProgram, setDeletingProgram] = useState<{
    id: number;
    code: string;
    title: string;
    refCount: number;
    reassignToId: number;
  } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const activeCount = useMemo(
    () => trainingNames.filter((t) => t.isActive).length,
    [trainingNames]
  );

  const visiblePrograms = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return trainingNames;
    return trainingNames.filter(
      (t) =>
        t.trainingCode.toLowerCase().includes(q) ||
        t.trainingTitle.toLowerCase().includes(q)
    );
  }, [trainingNames, search]);

  const handleAddProgram = (e: React.FormEvent) => {
    e.preventDefault();
    const res = addMasterTrainingName(
      trnCode.trim() || `TRN-${String(trainingNames.length + 1).padStart(2, "0")}`,
      trnTitle.trim(),
      trnMethod
    );
    if (res.ok && res.data) {
      setTrnCode("");
      setTrnTitle("");
      onCreated?.(res.data);
      onFeedback?.("success", `Program pelatihan "${res.data.trainingCode} — ${res.data.trainingTitle}" berhasil ditambahkan.`);
    } else {
      onFeedback?.("error", res.error || "Gagal menambah program pelatihan.");
    }
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const res = updateMasterTrainingName(editing.id, {
      trainingCode: editing.code,
      trainingTitle: editing.title,
      defaultMethod: editing.method,
    });
    if (res.ok) {
      onFeedback?.("success", `Program ${editing.code.toUpperCase()} diperbarui.`);
      setEditing(null);
    } else {
      onFeedback?.("error", res.error || "Gagal memperbarui program pelatihan.");
    }
  };

  const handleRequestDeleteProgram = async (prog: MasterTrainingName) => {
    if (!canDeleteMaster) return;
    const alternatives = trainingNames.filter((t) => t.id !== prog.id);
    if (alternatives.length === 0) {
      onFeedback?.("error", "Minimal harus tersisa 1 Master Program Pelatihan aktif.");
      return;
    }
    const refCount =
      modules.filter((m) => m.trainingNameId === prog.id).length +
      schedules.filter((s) => s.trainingNameId === prog.id).length +
      enrollments.filter((e) => e.trainingNameId === prog.id).length;

    if (refCount === 0) {
      const ok = await confirm({
        title: `Hapus Permanen Program ${prog.trainingCode}?`,
        message: `"${prog.trainingTitle}" belum dipakai modul/jadwal/peserta dan akan dihapus permanen.`,
        confirmLabel: "Ya, Hapus Permanen",
        variant: "danger",
      });
      if (!ok) return;
      setDeleteBusy(true);
      try {
        const res = await deleteMasterItem("programs", prog.id);
        if (res.ok) {
          onFeedback?.("success", `Program ${prog.trainingCode} berhasil dihapus permanen.`);
        } else {
          onFeedback?.("error", res.error || "Gagal menghapus program.");
        }
      } finally {
        setDeleteBusy(false);
      }
      return;
    }

    const fallbackAlt = alternatives.find((a) => a.isActive) || alternatives[0];
    setDeletingProgram({
      id: prog.id,
      code: prog.trainingCode,
      title: prog.trainingTitle,
      refCount,
      reassignToId: fallbackAlt.id,
    });
  };

  const handleConfirmDeleteReassign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deletingProgram) return;
    setDeleteBusy(true);
    try {
      const res = await deleteMasterItem(
        "programs",
        deletingProgram.id,
        deletingProgram.reassignToId
      );
      if (res.ok) {
        onFeedback?.(
          "success",
          `Program ${deletingProgram.code} dihapus & ${deletingProgram.refCount} relasi dialihkan.`
        );
        setDeletingProgram(null);
      } else {
        onFeedback?.("error", res.error || "Gagal menghapus program pelatihan.");
      }
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm flex flex-col justify-between space-y-4">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-purple-600 shrink-0" />
              <span>
                Master Program Pelatihan ({activeCount}/{trainingNames.length} Aktif)
              </span>
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Program training resmi yang muncul di pilihan Modul &amp; Silabus, Penjadwalan Batch, dan Data Peserta.
            </p>
          </div>
          <div className="relative w-full sm:w-56">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari kode / judul program..."
              className="w-full pl-8 pr-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs outline-none focus:border-purple-500"
            />
          </div>
        </div>

        {editing && (
          <form
            onSubmit={handleSaveEdit}
            className="p-3.5 rounded-xl bg-purple-50/80 border border-purple-200 space-y-2.5 text-xs"
          >
            <div className="flex items-center justify-between">
              <span className="font-bold text-purple-900">
                Edit Master Program #{editing.id}
              </span>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="p-1 rounded-lg text-purple-700 hover:bg-purple-100"
                aria-label="Tutup Edit Program"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                required
                value={editing.code}
                onChange={(e) => setEditing({ ...editing, code: e.target.value })}
                placeholder="Kode (TRN-XX)"
                className="w-28 rounded-lg border border-purple-200 bg-white px-2.5 py-1.5 font-mono font-semibold"
              />
              <input
                type="text"
                required
                value={editing.title}
                onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                placeholder="Judul Program Training"
                className="flex-1 min-w-[200px] rounded-lg border border-purple-200 bg-white px-2.5 py-1.5 font-medium"
              />
              <select
                value={editing.method}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    method: e.target.value as TrainingMethod,
                  })
                }
                className="rounded-lg border border-purple-200 bg-white px-2.5 py-1.5 font-medium"
              >
                <option value="Offline">Offline</option>
                <option value="Online">Online</option>
                <option value="Hybrid">Hybrid</option>
              </select>
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white font-semibold"
              >
                Simpan
              </button>
            </div>
          </form>
        )}

        {deletingProgram && (
          <form
            onSubmit={handleConfirmDeleteReassign}
            className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 space-y-2.5 text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-rose-900">
                Hapus {deletingProgram.code} ({deletingProgram.refCount} relasi aktif)?
              </span>
              <button
                type="button"
                onClick={() => setDeletingProgram(null)}
                className="p-1 rounded-lg text-rose-700 hover:bg-rose-100"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={deletingProgram.reassignToId}
                onChange={(e) =>
                  setDeletingProgram({
                    ...deletingProgram,
                    reassignToId: Number(e.target.value),
                  })
                }
                className="flex-1 min-w-[200px] rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 font-medium"
              >
                {trainingNames
                  .filter((t) => t.id !== deletingProgram.id)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      Alihkan ke: {t.trainingCode} — {t.trainingTitle}
                    </option>
                  ))}
              </select>
              <button
                type="submit"
                disabled={deleteBusy}
                className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold disabled:opacity-50"
              >
                {deleteBusy ? "Menghapus..." : "Hapus & Alihkan"}
              </button>
            </div>
          </form>
        )}

        <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1 text-xs">
          {visiblePrograms.length === 0 ? (
            <div className="p-6 rounded-xl border border-dashed border-slate-200 text-center text-slate-500">
              Tidak ada Program Training yang cocok dengan pencarian &ldquo;{search}&rdquo;.
            </div>
          ) : (
            visiblePrograms.map((t) => (
              <div
                key={t.id}
                className={`p-2.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${t.isActive
                  ? "bg-slate-50/80 border-slate-200"
                  : "bg-slate-100/70 border-slate-200 opacity-70"
                  }`}
              >
                <div className="min-w-0 flex-1">
                  <span className="font-mono text-purple-700 font-bold mr-2">
                    {t.trainingCode}
                  </span>
                  <span className="font-semibold text-slate-800">
                    {t.trainingTitle}
                  </span>
                  {!t.isActive && (
                    <span className="ml-2 px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 text-[10px] font-bold">
                      Arsip
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="px-2 py-0.5 rounded-md bg-slate-200/80 text-slate-700 text-[10px] font-bold">
                    {t.defaultMethod}
                  </span>
                  {canManage && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setEditing({
                            id: t.id,
                            code: t.trainingCode,
                            title: t.trainingTitle,
                            method: t.defaultMethod,
                          })
                        }
                        className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-blue-700 hover:bg-blue-50 font-semibold transition"
                        title="Edit Program"
                      >
                        <SquarePen className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const r = toggleMasterTrainingNameStatus(t.id);
                          if (r.ok) {
                            onFeedback?.(
                              "success",
                              t.isActive
                                ? `Program ${t.trainingCode} diarsipkan.`
                                : `Program ${t.trainingCode} diaktifkan kembali.`
                            );
                          } else if (r.error) {
                            onFeedback?.("error", r.error);
                          }
                        }}
                        className={`px-2 py-1 rounded-lg border text-[10px] font-bold transition ${t.isActive
                          ? "bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100"
                          : "bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100"
                          }`}
                      >
                        {t.isActive ? "Arsip" : "Aktifkan"}
                      </button>
                      {canDeleteMaster && (
                        <button
                          type="button"
                          disabled={deleteBusy}
                          onClick={() => handleRequestDeleteProgram(t)}
                          className="px-2 py-1 rounded-lg bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 font-semibold transition disabled:opacity-50"
                          title="Hapus Permanen Program"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {canManage && (
        <form
          onSubmit={handleAddProgram}
          className="pt-3 border-t border-slate-200 space-y-2 text-xs"
        >
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              placeholder="Kode (TRN-XX)"
              value={trnCode}
              onChange={(e) => setTrnCode(e.target.value)}
              className="w-28 rounded-xl border border-slate-200 px-2.5 py-2 font-mono focus:outline-none focus:border-purple-500"
            />
            <input
              type="text"
              placeholder="Judul Program Training baru..."
              value={trnTitle}
              onChange={(e) => setTrnTitle(e.target.value)}
              className="flex-1 min-w-[200px] rounded-xl border border-slate-200 px-3 py-2 focus:outline-none focus:border-purple-500"
              required
            />
            <select
              value={trnMethod}
              onChange={(e) => setTrnMethod(e.target.value as TrainingMethod)}
              className="rounded-xl border border-slate-200 px-2.5 py-2 bg-white focus:outline-none focus:border-purple-500"
            >
              <option value="Offline">Offline</option>
              <option value="Online">Online</option>
              <option value="Hybrid">Hybrid</option>
            </select>
            <button
              type="submit"
              className="bg-purple-600 hover:bg-purple-700 text-white font-semibold px-4 py-2 rounded-xl flex items-center gap-1.5 transition shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Program</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
