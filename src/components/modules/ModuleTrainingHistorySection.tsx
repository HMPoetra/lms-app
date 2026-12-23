"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { OpenBookAnimation } from "@/components/loading";
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  Eye,
  FileText,
  Gamepad2,
  History,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
  Video,
  X,
} from "lucide-react";
import { InAppResourceModal } from "@/components/InAppMaterialViewer";
import { useFeedback } from "@/context/FeedbackContext";
import { useLanguage } from "@/context/LanguageContext";
import type { ModuleItem } from "@/lib/lms-types";
import type {
  HistoryResourceSnapshot,
  ModuleTrainingHistoryRecord,
} from "@/lib/module-history-types";
import { withCsrfHeaders } from "@/lib/client-csrf";
import { ModalPortal } from "@/components/ui/ModalPortal";

export interface ModuleTrainingHistorySectionProps {
  histories: ModuleTrainingHistoryRecord[];
  modules: ModuleItem[];
  fixedModuleId?: number | null;
  loading: boolean;
  canManage: boolean;
  currentUserId?: string;
  onRefresh: () => void;
  onCreateClick: () => void;
  onEditClick: (record: ModuleTrainingHistoryRecord) => void;
  onDeleted: (deletedId: number) => void;
}

function formatDateTimeShort(raw: string | null | undefined): string {
  if (!raw) return "-";
  return raw.replace("T", " ").slice(0, 16);
}

function resourceTypeBadge(category: HistoryResourceSnapshot["category"]): {
  label: string;
  cls: string;
} {
  switch (category) {
    case "video":
      return { label: "Video", cls: "bg-blue-50 text-blue-700 border-blue-200" };
    case "pdf":
      return { label: "PDF", cls: "bg-rose-50 text-rose-700 border-rose-200" };
    case "modul_kerja":
      return { label: "Modul Kerja", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" };
    case "tutorial":
      return { label: "Tutorial", cls: "bg-amber-50 text-amber-800 border-amber-200" };
    case "slide":
      return { label: "Slide", cls: "bg-indigo-50 text-indigo-700 border-indigo-200" };
    case "praktik":
      return { label: "Praktik", cls: "bg-teal-50 text-teal-700 border-teal-200" };
    default:
      return { label: "Materi", cls: "bg-slate-100 text-slate-700 border-slate-200" };
  }
}

export const ModuleTrainingHistorySection: React.FC<ModuleTrainingHistorySectionProps> = ({
  histories,
  modules,
  fixedModuleId,
  loading,
  canManage,
  currentUserId,
  onRefresh,
  onCreateClick,
  onEditClick,
  onDeleted,
}) => {
  const { tr } = useLanguage();
  const { notify, confirm } = useFeedback();

  const [search, setSearch] = useState("");
  const [moduleFilter, setModuleFilter] = useState<string>("ALL");
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [previewUrlResource, setPreviewUrlResource] = useState<{
    url: string;
    title: string;
    contentType: string;
  } | null>(null);
  const [previewTextResource, setPreviewTextResource] = useState<HistoryResourceSnapshot | null>(
    null
  );

  const visibleHistories = useMemo(() => {
    const q = search.trim().toLowerCase();
    return histories.filter((h) => {
      if (fixedModuleId && h.moduleId !== fixedModuleId) return false;
      if (!fixedModuleId && moduleFilter !== "ALL" && String(h.moduleId) !== moduleFilter) {
        return false;
      }
      if (!q) return true;
      const hay = [
        h.sessionTitle,
        h.moduleCode || "",
        h.moduleTitle || "",
        h.instructorName,
        h.batchCode || "",
        h.summaryNotes,
        ...h.meetings.flatMap((m) => [m.roomCode, m.roomName, m.hostName]),
        ...h.quizzes.map((qz) => qz.title),
        ...h.resources.map((r) => r.title),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [histories, fixedModuleId, moduleFilter, search]);

  const stats = useMemo(() => {
    let meetingTotal = 0;
    let quizTotal = 0;
    let resourceTotal = 0;
    for (const h of visibleHistories) {
      meetingTotal += h.meetings.length;
      quizTotal += h.quizzes.length;
      resourceTotal += h.resources.length;
    }
    return {
      sessions: visibleHistories.length,
      meetings: meetingTotal,
      quizzes: quizTotal,
      resources: resourceTotal,
    };
  }, [visibleHistories]);

  const handleDelete = async (record: ModuleTrainingHistoryRecord) => {
    const ok = await confirm({
      title: tr("Hapus History Pelatihan?", "Delete Training History?"),
      message: tr(
        `Catatan history "${record.sessionTitle}" akan dihapus permanen dari modul.`,
        `Training history "${record.sessionTitle}" will be permanently removed.`
      ),
      confirmLabel: tr("Ya, Hapus", "Yes, Delete"),
      cancelLabel: tr("Batal", "Cancel"),
      variant: "danger",
    });
    if (!ok) return;

    setDeletingId(record.id);
    try {
      const res = await fetch(`/api/module-history/${record.id}`, {
        method: "DELETE",
        credentials: "same-origin",
        headers: withCsrfHeaders(),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        notify({
          type: "error",
          title: "Gagal Menghapus",
          message: data.error || "Tidak dapat menghapus history pelatihan.",
        });
        return;
      }
      notify({
        type: "success",
        title: "History Dihapus",
        message: `"${record.sessionTitle}" berhasil dihapus.`,
        category: "History Pelatihan",
      });
      onDeleted(record.id);
    } catch {
      notify({
        type: "error",
        title: "Gagal Menghapus",
        message: "Terjadi kesalahan koneksi ke server.",
      });
    } finally {
      setDeletingId(null);
    }
  };

  const handleOpenResourcePreview = (res: HistoryResourceSnapshot) => {
    if (res.contentUrl) {
      const ct =
        res.category === "video"
          ? "Video"
          : res.category === "slide"
            ? "Slide"
            : res.category === "text" || res.category === "tutorial"
              ? "Text"
              : "PDF";
      setPreviewUrlResource({
        url: res.contentUrl,
        title: res.title,
        contentType: ct,
      });
      return;
    }
    setPreviewTextResource(res);
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      {/* Section Header */}
      <div className="px-4 sm:px-6 py-4 border-b border-slate-200 bg-slate-50/70 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
              <History className="w-4 h-4" />
            </div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              {tr("History Pelatihan Modul", "Module Training History")}
            </h2>
            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
              {stats.sessions} {tr("Sesi Tercatat", "Recorded Sessions")}
            </span>
          </div>
          <p className="text-xs text-slate-500">
            {tr(
              "Arsip sesi Kelas Online yang telah selesai bersama Quiz, Tutorial, Video, dan PDF yang digunakan dalam pelaksanaan pelatihan.",
              "Archive of completed Online Classes along with Quizzes, Tutorials, Videos, and PDFs used during training."
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
          >
            {loading ? (
              <OpenBookAnimation size="xs" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>{tr("Muat Ulang", "Refresh")}</span>
          </button>

          {canManage && modules.length > 0 && (
            <button
              type="button"
              onClick={onCreateClick}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{tr("Catat ke History Pelatihan", "Add Training History")}</span>
            </button>
          )}
        </div>
      </div>

      {/* Stats + Filters */}
      <div className="p-4 sm:p-5 border-b border-slate-100 space-y-3 bg-white">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-[10px] font-bold uppercase text-slate-500">Total History</div>
            <div className="text-lg font-extrabold text-slate-900 mt-0.5">{stats.sessions}</div>
          </div>
          <div className="p-3 rounded-xl bg-emerald-50/60 border border-emerald-200">
            <div className="text-[10px] font-bold uppercase text-emerald-700">Kelas Online</div>
            <div className="text-lg font-extrabold text-emerald-900 mt-0.5">{stats.meetings}</div>
          </div>
          <div className="p-3 rounded-xl bg-purple-50/60 border border-purple-200">
            <div className="text-[10px] font-bold uppercase text-purple-700">Quiz Dipakai</div>
            <div className="text-lg font-extrabold text-purple-900 mt-0.5">{stats.quizzes}</div>
          </div>
          <div className="p-3 rounded-xl bg-blue-50/60 border border-blue-200">
            <div className="text-[10px] font-bold uppercase text-blue-700">
              Video / PDF / Tutorial
            </div>
            <div className="text-lg font-extrabold text-blue-900 mt-0.5">{stats.resources}</div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder={tr(
                "Cari judul sesi, kode room Kelas Online, nama quiz, atau video/PDF...",
                "Search session, room code, quiz, or video/PDF..."
              )}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 text-xs bg-white focus:outline-none focus:border-blue-500"
            />
          </div>
          {!fixedModuleId && (
            <select
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold bg-white text-slate-800 sm:max-w-xs"
            >
              <option value="ALL">Semua Modul ({modules.length})</option>
              {modules.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.moduleCode} — {m.moduleTitle}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* History List */}
      <div className="p-4 sm:p-6 space-y-4">
        {loading && histories.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            Memuat catatan History Pelatihan dari Supabase...
          </div>
        ) : visibleHistories.length === 0 ? (
          <div className="p-8 rounded-2xl border border-dashed border-slate-300 bg-slate-50/60 text-center space-y-2.5">
            <div className="w-11 h-11 rounded-2xl bg-blue-50 border border-blue-100 text-blue-600 mx-auto flex items-center justify-center">
              <History className="w-5 h-5" />
            </div>
            <p className="text-sm font-bold text-slate-800">
              {tr("Belum Ada History Pelatihan Tercatat", "No Training History Recorded Yet")}
            </p>
            <p className="text-xs text-slate-500 max-w-lg mx-auto leading-relaxed">
              {tr(
                "Setelah Kelas Online selesai digunakan dan Quiz, Tutorial, Video, atau PDF sudah dijalankan, klik tombol di bawah untuk mengarsipkannya ke modul ini.",
                "Once an Online Class has ended and Quizzes, Tutorials, Videos, or PDFs have been used, click below to archive them into this module."
              )}
            </p>
            {canManage && modules.length > 0 && (
              <button
                type="button"
                onClick={onCreateClick}
                className="mt-1 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{tr("Catat Sesi Pertama ke History", "Record First Training History")}</span>
              </button>
            )}
          </div>
        ) : (
          visibleHistories.map((record) => (
            <article
              key={record.id}
              className="rounded-2xl border border-slate-200 bg-white hover:border-blue-200 shadow-sm transition overflow-hidden"
            >
              {/* Card Header */}
              <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-slate-50/60 flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-900 text-white text-[10px] font-bold">
                      <Calendar className="w-2.5 h-2.5" />
                      {record.trainingDate}
                    </span>
                    {!fixedModuleId && record.moduleCode && (
                      <Link
                        href={`/modules/${record.moduleId}?section=history`}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold hover:bg-blue-100"
                      >
                        <Layers className="w-2.5 h-2.5" />
                        {record.moduleCode} — {record.moduleTitle}
                      </Link>
                    )}
                    {record.batchCode && (
                      <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 font-mono text-[10px] font-bold">
                        {record.batchCode}
                      </span>
                    )}
                    {record.participantCount > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                        <Users className="w-2.5 h-2.5" />
                        {record.participantCount} Peserta
                      </span>
                    )}
                  </div>
                  <h3 className="text-sm sm:text-base font-bold text-slate-900">
                    {record.sessionTitle}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Pemateri / Host:{" "}
                    <strong className="text-slate-700">{record.instructorName || "-"}</strong> •
                    Dicatat oleh <span className="text-slate-700">{record.createdByName}</span>
                  </p>
                </div>

                {record.canEdit && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onEditClick(record)}
                      className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-blue-50 text-slate-700 hover:text-blue-700 text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      disabled={deletingId === record.id}
                      onClick={() => handleDelete(record)}
                      className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 text-slate-700 hover:text-rose-700 text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>{deletingId === record.id ? "Menghapus..." : "Hapus"}</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Card Body */}
              <div className="p-4 sm:p-5 space-y-4">
                {record.summaryNotes && (
                  <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-xl p-3 whitespace-pre-line leading-relaxed">
                    {record.summaryNotes}
                  </p>
                )}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                  {/* Virtual Meetings Column */}
                  <div className="space-y-2">
                    <div className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-800 flex items-center gap-1.5">
                      <Video className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Kelas Online ({record.meetings.length})</span>
                    </div>
                    {record.meetings.length === 0 ? (
                      <div className="text-[11px] text-slate-400 italic">
                        Tidak ada meeting tertaut
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {record.meetings.map((m) => (
                          <div
                            key={m.roomCode}
                            className="p-2.5 rounded-xl bg-emerald-50/50 border border-emerald-200 space-y-1 text-[11px]"
                          >
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="font-mono font-bold text-emerald-800 bg-white px-1.5 py-0.5 rounded border border-emerald-200 text-[10px]">
                                {m.roomCode}
                              </span>
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-slate-800 text-white">
                                {m.roomStatus === "ended" ? "Selesai" : m.roomStatus}
                              </span>
                            </div>
                            <div className="font-bold text-slate-900">{m.roomName}</div>
                            <div className="text-[10px] text-slate-600">
                              Host: {m.hostName} • {m.joinedParticipantCount} Peserta •{" "}
                              {m.messageCount} Chat
                            </div>
                            {m.endedAt && (
                              <div className="text-[10px] text-slate-500">
                                {formatDateTimeShort(m.startedAt)} → {formatDateTimeShort(m.endedAt)}
                              </div>
                            )}
                            {m.participantNames.length > 0 && (
                              <div className="text-[10px] text-emerald-900 bg-white/80 rounded-lg px-2 py-1 border border-emerald-100 line-clamp-2">
                                Hadir: {m.participantNames.join(", ")}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Quizzes Column */}
                  <div className="space-y-2">
                    <div className="text-[11px] font-extrabold uppercase tracking-wider text-purple-800 flex items-center gap-1.5">
                      <Gamepad2 className="w-3.5 h-3.5 text-purple-600" />
                      <span>Quiz &amp; Evaluasi ({record.quizzes.length})</span>
                    </div>
                    {record.quizzes.length === 0 ? (
                      <div className="text-[11px] text-slate-400 italic">Tidak ada quiz tertaut</div>
                    ) : (
                      <div className="space-y-2">
                        {record.quizzes.map((qz) => (
                          <div
                            key={qz.quizPackageId}
                            className="p-2.5 rounded-xl bg-purple-50/50 border border-purple-200 space-y-1 text-[11px]"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-purple-100 text-purple-800">
                                {qz.category}
                              </span>
                              <span className="text-[10px] font-semibold text-slate-600">
                                KKM {qz.passingGrade}%
                              </span>
                            </div>
                            <div className="font-bold text-slate-900">{qz.title}</div>
                            <div className="text-[10px] text-slate-600">
                              {qz.submissionCount} Pengumpulan ({qz.uniqueParticipantCount} Peserta)
                              {qz.averageScore !== null ? ` • Rata-rata ${qz.averageScore}` : ""}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Tutorial / Video / PDF Column */}
                  <div className="space-y-2">
                    <div className="text-[11px] font-extrabold uppercase tracking-wider text-blue-800 flex items-center gap-1.5">
                      <BookOpen className="w-3.5 h-3.5 text-blue-600" />
                      <span>Video / PDF / Tutorial ({record.resources.length})</span>
                    </div>
                    {record.resources.length === 0 ? (
                      <div className="text-[11px] text-slate-400 italic">
                        Tidak ada bahan ajar tertaut
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {record.resources.map((res) => {
                          const badge = resourceTypeBadge(res.category);
                          return (
                            <div
                              key={res.id}
                              className="p-2.5 rounded-xl bg-blue-50/40 border border-blue-200 space-y-1 text-[11px]"
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <span
                                  className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${badge.cls}`}
                                >
                                  {badge.label}
                                </span>
                                {(res.contentUrl || res.contentBody) && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenResourcePreview(res)}
                                    className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-700 hover:underline"
                                  >
                                    <Eye className="w-3 h-3" />
                                    <span>Preview</span>
                                  </button>
                                )}
                              </div>
                              <div className="font-bold text-slate-900 line-clamp-2">
                                {res.title}
                              </div>
                              {res.parentTitle && (
                                <div className="text-[10px] text-slate-500 truncate">
                                  Sumber: {res.parentTitle}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </article>
          ))
        )}
      </div>

      {/* Preview Modal for URL / Upload File */}
      <InAppResourceModal
        resource={previewUrlResource}
        userId={currentUserId}
        onClose={() => setPreviewUrlResource(null)}
      />

      {/* Preview Modal for Text Tutorial */}
      {previewTextResource && (
        <ModalPortal
          scrollInContent
          onClick={() => setPreviewTextResource(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-900 text-white flex items-center justify-between">
              <div className="min-w-0">
                <div className="text-[10px] font-bold text-blue-300 uppercase">
                  {resourceTypeBadge(previewTextResource.category).label}
                </div>
                <h3 className="text-sm font-bold truncate">{previewTextResource.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewTextResource(null)}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto text-xs text-slate-700 whitespace-pre-line leading-relaxed">
              {previewTextResource.contentBody || "Tidak ada catatan isi tambahan."}
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};

