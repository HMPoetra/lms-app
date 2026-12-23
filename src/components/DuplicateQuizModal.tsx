"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Copy, Layers, X } from "lucide-react";
import { ActionLoading } from "@/components/loading";
import { ModuleQuizPackage, useLMS } from "@/context/LMSContext";
import { useFeedback } from "@/context/FeedbackContext";
import { ModalPortal } from "@/components/ui/ModalPortal";

interface DuplicateQuizModalProps {
  sourcePackage: ModuleQuizPackage;
  onClose: () => void;
  /** Open the new quiz builder page after a successful duplicate */
  navigateAfterDuplicate?: boolean;
}

export const DuplicateQuizModal: React.FC<DuplicateQuizModalProps> = ({
  sourcePackage,
  onClose,
  navigateAfterDuplicate = true,
}) => {
  const router = useRouter();
  const {
    currentUser,
    modules,
    tieredPrograms,
    mcQuestions,
    essayPrompts,
    caseTasks,
    crosswordClues,
    sopGames,
    duplicateQuizPackage,
  } = useLMS();
  const { notify, confirm } = useFeedback();

  const [title, setTitle] = useState(`${sourcePackage.title} (Salinan)`);
  const [linkedModuleIds, setLinkedModuleIds] = useState<number[]>([]);
  const [sessionTargets, setSessionTargets] = useState<string[]>([]);
  const [moduleSearch, setModuleSearch] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const itemCount = useMemo(() => {
    const id = sourcePackage.id;
    return (
      mcQuestions.filter((q) => q.quizPackageId === id).length +
      essayPrompts.filter((e) => e.quizPackageId === id).length +
      caseTasks.filter((t) => t.quizPackageId === id).length +
      crosswordClues.filter((c) => c.quizPackageId === id).length +
      sopGames.filter((g) => g.quizPackageId === id).length
    );
  }, [sourcePackage.id, mcQuestions, essayPrompts, caseTasks, crosswordClues, sopGames]);

  const manageableModules = useMemo(() => {
    const q = moduleSearch.trim().toLowerCase();
    return modules
      .filter(
        (m) =>
          currentUser.role !== "trainer" ||
          m.ownerTrainerId === currentUser.id ||
          m.createdBy === currentUser.id
      )
      .filter(
        (m) =>
          !q ||
          m.moduleTitle.toLowerCase().includes(q) ||
          m.moduleCode.toLowerCase().includes(q)
      );
  }, [modules, currentUser, moduleSearch]);

  const manageableSessions = useMemo(() => {
    const list: Array<{ key: string; programId: number; sessionId: string; label: string }> = [];
    for (const tp of tieredPrograms || []) {
      if (
        currentUser.role === "trainer" &&
        tp.ownerTrainerId !== currentUser.id &&
        tp.createdBy !== currentUser.id
      ) {
        continue;
      }
      for (const s of tp.sessions || []) {
        list.push({
          key: `${tp.id}::${s.id}`,
          programId: tp.id,
          sessionId: s.id,
          label: `[${tp.programCode}] ${tp.title} • Sesi ${s.sessionNumber}: ${s.title}`,
        });
      }
    }
    return list;
  }, [tieredPrograms, currentUser]);

  const toggleModule = (mid: number) =>
    setLinkedModuleIds((prev) =>
      prev.includes(mid) ? prev.filter((x) => x !== mid) : [...prev, mid]
    );
  const toggleSession = (key: string) =>
    setSessionTargets((prev) =>
      prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key]
    );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const cleanTitle = title.trim();
    if (cleanTitle.length < 3) {
      setErrorMsg("Judul kuis salinan minimal 3 karakter.");
      return;
    }
    if (cleanTitle.toLowerCase() === sourcePackage.title.trim().toLowerCase()) {
      const ok = await confirm({
        title: "Judul Sama dengan Kuis Asli",
        message:
          "Judul salinan sama persis dengan kuis asli sehingga bisa membingungkan peserta & trainer. Tetap lanjutkan?",
        confirmLabel: "Tetap Duplikat",
        cancelLabel: "Ubah Judul",
        variant: "warning",
      });
      if (!ok) return;
    }

    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await duplicateQuizPackage({
        sourceQuizPackageId: sourcePackage.id,
        title: cleanTitle,
        linkedModuleIds,
        targetTieredSessions: manageableSessions
          .filter((s) => sessionTargets.includes(s.key))
          .map((s) => ({ programId: s.programId, sessionId: s.sessionId })),
      });
      if (!res.ok || !res.data) {
        setErrorMsg(res.error || "Gagal menduplikat kuis.");
        notify({
          type: "error",
          title: "Duplikat Kuis Gagal",
          message: res.error || "Server menolak permintaan duplikat kuis.",
          category: "Evaluasi",
        });
        return;
      }
      notify({
        type: "success",
        title: "Kuis Berhasil Diduplikat",
        message: `"${res.data.title}" dibuat dengan ${res.data.totalItems} butir soal/konten tanpa perlu diketik ulang. Kode akses baru: ${res.data.shareCode}.`,
        category: "Evaluasi",
      });
      onClose();
      if (navigateAfterDuplicate) {
        const target =
          linkedModuleIds.length > 0
            ? `/quiz/${encodeURIComponent(res.data.id)}?moduleId=${linkedModuleIds[0]}`
            : `/quiz/${encodeURIComponent(res.data.id)}`;
        router.push(target);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalPortal
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
      zIndex={70}
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white rounded-2xl max-w-xl w-full shadow-lg border border-slate-200 overflow-hidden my-auto">
        <div className="px-5 py-4 bg-slate-900 border-b border-slate-800 text-white flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-base font-bold">
              <Copy className="w-4 h-4 text-blue-400" />
              <span>Duplikat Kuis</span>
            </div>
            <p className="text-xs text-slate-300 mt-0.5">
              Salin seluruh soal dari <strong>{sourcePackage.title}</strong> ({itemCount} butir) ke
              sesi / program / modul lain tanpa mengetik ulang. Nilai peserta tidak ikut tersalin.
            </p>
          </div>
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="p-1 rounded-lg hover:bg-white/15"
                aria-label="Tutup"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 space-y-4 max-h-[calc(100dvh-12rem)] sm:max-h-[calc(100dvh-10rem)] overflow-y-auto">
              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800">
                  {errorMsg}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Judul Kuis Salinan <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={title}
                  maxLength={200}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-violet-500/30 focus:border-violet-600"
                  placeholder="Contoh: Quiz FTTH Dasar - Batch 2"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Kategori ({sourcePackage.category}), KKM {sourcePackage.passingGrade}%, durasi &amp;
                  batas percobaan ikut disalin. Kode akses &amp; QR baru dibuat otomatis.
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-700">
                    Kaitkan ke Modul (opsional)
                  </label>
                  <span className="text-[11px] text-slate-500">
                    {linkedModuleIds.length === 0 ? "Mandiri (tanpa modul)" : `${linkedModuleIds.length} dipilih`}
                  </span>
                </div>
                <input
                  type="text"
                  value={moduleSearch}
                  onChange={(e) => setModuleSearch(e.target.value)}
                  placeholder="Cari kode / judul modul..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-violet-500/20"
                />
                <div className="max-h-40 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
                  {manageableModules.length === 0 ? (
                    <div className="p-3 text-[11px] text-slate-500 text-center">
                      Tidak ada modul yang dapat Anda kelola.
                    </div>
                  ) : (
                    manageableModules.map((m) => (
                      <label
                        key={m.id}
                        className="flex items-center gap-2.5 px-3 py-2 text-xs cursor-pointer hover:bg-violet-50/60"
                      >
                        <input
                          type="checkbox"
                          checked={linkedModuleIds.includes(m.id)}
                          onChange={() => toggleModule(m.id)}
                          className="rounded border-slate-300 text-violet-600"
                        />
                        <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200">
                          {m.moduleCode}
                        </span>
                        <span className="text-slate-800 truncate">{m.moduleTitle}</span>
                      </label>
                    ))
                  )}
                </div>
              </div>

              {manageableSessions.length > 0 && (
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-violet-600" />
                    Tambahkan ke Sesi Program Berjenjang (opsional)
                  </label>
                  <div className="max-h-40 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
                    {manageableSessions.map((s) => (
                      <label
                        key={s.key}
                        className="flex items-center gap-2.5 px-3 py-2 text-xs cursor-pointer hover:bg-violet-50/60"
                      >
                        <input
                          type="checkbox"
                          checked={sessionTargets.includes(s.key)}
                          onChange={() => toggleSession(s.key)}
                          className="rounded border-slate-300 text-violet-600"
                        />
                        <span className="text-slate-800">{s.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={submitting}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 shadow-sm"
                >
                  {submitting ? (
                    <ActionLoading inline tone="dark" label="Menduplikat..." />
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Duplikat Kuis Sekarang</span>
                    </>
                  )}
                </button>
              </div>
            </form>
      </div>
    </ModalPortal>
  );
};

