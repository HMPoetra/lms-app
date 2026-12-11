"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  Briefcase,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardList,
  FileText,
  Gamepad2,
  History,
  Link2,
  Loader2,
  Plus,
  Search,
  Trash2,
  Users,
  Video,
  X,
} from "lucide-react";
import { MaterialFileDropzone } from "@/components/MaterialFileDropzone";
import { useFeedback } from "@/context/FeedbackContext";
import { useLanguage } from "@/context/LanguageContext";
import type { ModuleItem } from "@/lib/lms-types";
import type {
  HistoryMeetingSnapshot,
  HistoryQuizSnapshot,
  HistoryResourceCategory,
  HistoryResourceSnapshot,
  ModuleHistorySourcesPayload,
  ModuleTrainingHistoryRecord,
} from "@/lib/module-history-types";

export interface ModuleTrainingHistoryModalProps {
  open: boolean;
  mode: "create" | "edit";
  initialRecord?: ModuleTrainingHistoryRecord | null;
  modules: ModuleItem[];
  fixedModuleId?: number | null;
  defaultInstructorName: string;
  sources: ModuleHistorySourcesPayload | null;
  loadingSources: boolean;
  onRefreshSources: () => void;
  onClose: () => void;
  onSaved: (record: ModuleTrainingHistoryRecord) => void;
}

function formatIsoShort(raw: string | null | undefined): string {
  if (!raw) return "-";
  const cleaned = raw.replace("T", " ").slice(0, 16);
  return cleaned;
}

function resourceBadgeLabel(cat: HistoryResourceCategory): string {
  switch (cat) {
    case "video":
      return "Video";
    case "pdf":
      return "PDF";
    case "modul_kerja":
      return "Modul Kerja";
    case "tutorial":
      return "Tutorial";
    case "slide":
      return "Slide";
    case "praktik":
      return "Praktik";
    case "text":
      return "Artikel";
    default:
      return "Materi";
  }
}

export const ModuleTrainingHistoryModal: React.FC<ModuleTrainingHistoryModalProps> = ({
  open,
  mode,
  initialRecord,
  modules,
  fixedModuleId,
  defaultInstructorName,
  sources,
  loadingSources,
  onRefreshSources,
  onClose,
  onSaved,
}) => {
  const { tr } = useLanguage();
  const { notify } = useFeedback();

  const [moduleId, setModuleId] = useState<number>(
    fixedModuleId || initialRecord?.moduleId || modules[0]?.id || 0
  );
  const [sessionTitle, setSessionTitle] = useState("");
  const [trainingDate, setTrainingDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [scheduleId, setScheduleId] = useState<string>("");
  const [instructorName, setInstructorName] = useState(defaultInstructorName);
  const [participantCountText, setParticipantCountText] = useState("");
  const [summaryNotes, setSummaryNotes] = useState("");

  const [selectedMeetings, setSelectedMeetings] = useState<HistoryMeetingSnapshot[]>([]);
  const [selectedQuizzes, setSelectedQuizzes] = useState<HistoryQuizSnapshot[]>([]);
  const [selectedResources, setSelectedResources] = useState<HistoryResourceSnapshot[]>([]);

  const [showAllMeetings, setShowAllMeetings] = useState(false);
  const [quizFilter, setQuizFilter] = useState<"used" | "module" | "all">("all");
  const [resourceTab, setResourceTab] = useState<"library" | "materials" | "custom">("library");
  const [resourceSearch, setResourceSearch] = useState("");
  const [onlyUsedResources, setOnlyUsedResources] = useState(false);

  // Custom resource fields
  const [customTitle, setCustomTitle] = useState("");
  const [customCategory, setCustomCategory] = useState<HistoryResourceCategory>("video");
  const [customUrl, setCustomUrl] = useState("");
  const [customFileName, setCustomFileName] = useState<string | null>(null);
  const [customBody, setCustomBody] = useState("");

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setSaving(false);
    setResourceSearch("");
    setCustomTitle("");
    setCustomUrl("");
    setCustomFileName(null);
    setCustomBody("");

    if (mode === "edit" && initialRecord) {
      setModuleId(initialRecord.moduleId);
      setSessionTitle(initialRecord.sessionTitle);
      setTrainingDate(initialRecord.trainingDate || new Date().toISOString().slice(0, 10));
      setScheduleId(initialRecord.scheduleId ? String(initialRecord.scheduleId) : "");
      setInstructorName(initialRecord.instructorName || defaultInstructorName);
      setParticipantCountText(
        initialRecord.participantCount > 0 ? String(initialRecord.participantCount) : ""
      );
      setSummaryNotes(initialRecord.summaryNotes || "");
      setSelectedMeetings(initialRecord.meetings || []);
      setSelectedQuizzes(initialRecord.quizzes || []);
      setSelectedResources(initialRecord.resources || []);
    } else {
      const targetMod = fixedModuleId || modules[0]?.id || 0;
      setModuleId(targetMod);
      setSessionTitle("");
      setTrainingDate(new Date().toISOString().slice(0, 10));
      setScheduleId("");
      setInstructorName(defaultInstructorName);
      setParticipantCountText("");
      setSummaryNotes("");
      setSelectedMeetings([]);
      setSelectedQuizzes([]);
      setSelectedResources([]);
    }
  }, [open, mode, initialRecord, fixedModuleId, modules, defaultInstructorName]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, saving, onClose]);

  const moduleSchedules = useMemo(
    () => (sources?.schedules || []).filter((s) => s.moduleId === moduleId),
    [sources?.schedules, moduleId]
  );

  const visibleMeetings = useMemo(() => {
    const all = sources?.meetings || [];
    if (showAllMeetings) return all;
    const ended = all.filter((m) => m.roomStatus === "ended");
    return ended;
  }, [sources?.meetings, showAllMeetings]);

  const endedMeetingCount = useMemo(
    () => (sources?.meetings || []).filter((m) => m.roomStatus === "ended").length,
    [sources?.meetings]
  );

  const visibleQuizzes = useMemo(() => {
    const all = sources?.quizzes || [];
    if (quizFilter === "used") return all.filter((q) => q.isUsed);
    if (quizFilter === "module") {
      return all.filter((q) => q.linkedModuleIds.includes(moduleId));
    }
    return all;
  }, [sources?.quizzes, quizFilter, moduleId]);

  const visibleLibraryResources = useMemo(() => {
    const q = resourceSearch.trim().toLowerCase();
    return (sources?.libraryResources || []).filter((item) => {
      if (onlyUsedResources && !item.isUsed) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.parentTitle.toLowerCase().includes(q) ||
        item.division.toLowerCase().includes(q)
      );
    });
  }, [sources?.libraryResources, resourceSearch, onlyUsedResources]);

  const visibleModuleMaterials = useMemo(() => {
    const q = resourceSearch.trim().toLowerCase();
    return (sources?.materials || [])
      .filter((item) => {
        if (onlyUsedResources && !item.isUsed) return false;
        if (!q) return true;
        return (
          item.title.toLowerCase().includes(q) ||
          item.moduleCode.toLowerCase().includes(q) ||
          item.moduleTitle.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (a.moduleId === moduleId ? 0 : 1) - (b.moduleId === moduleId ? 0 : 1));
  }, [sources?.materials, resourceSearch, onlyUsedResources, moduleId]);

  if (!open) return null;

  const isMeetingSelected = (roomCode: string) =>
    selectedMeetings.some((m) => m.roomCode === roomCode);

  const toggleMeeting = (item: HistoryMeetingSnapshot) => {
    if (isMeetingSelected(item.roomCode)) {
      setSelectedMeetings((prev) => prev.filter((m) => m.roomCode !== item.roomCode));
      return;
    }
    setSelectedMeetings((prev) => [...prev, item]);
    if (!sessionTitle.trim()) {
      setSessionTitle(`Riwayat Pelatihan: ${item.roomName}`);
    }
    if (item.endedAt && /^\d{4}-\d{2}-\d{2}/.test(item.endedAt)) {
      setTrainingDate(item.endedAt.slice(0, 10));
    }
    if (!participantCountText && item.joinedParticipantCount > 0) {
      setParticipantCountText(String(item.joinedParticipantCount));
    }
  };

  const isQuizSelected = (quizPackageId: string) =>
    selectedQuizzes.some((q) => q.quizPackageId === quizPackageId);

  const toggleQuiz = (item: HistoryQuizSnapshot) => {
    if (isQuizSelected(item.quizPackageId)) {
      setSelectedQuizzes((prev) =>
        prev.filter((q) => q.quizPackageId !== item.quizPackageId)
      );
      return;
    }
    setSelectedQuizzes((prev) => [...prev, item]);
  };

  const isResourceSelected = (id: string) =>
    selectedResources.some((r) => r.id === id);

  const toggleResource = (item: HistoryResourceSnapshot) => {
    if (isResourceSelected(item.id)) {
      setSelectedResources((prev) => prev.filter((r) => r.id !== item.id));
      return;
    }
    setSelectedResources((prev) => [...prev, item]);
  };

  const handleAddCustomResource = () => {
    const title = customTitle.trim();
    if (!title) {
      setErrorMsg(tr("Isi judul Video/PDF/Tutorial terlebih dahulu.", "Enter a resource title first."));
      return;
    }
    if (!customUrl.trim() && !customBody.trim()) {
      setErrorMsg(
        tr(
          "Isi URL materi, upload berkas, atau catatan isi tutorial terlebih dahulu.",
          "Provide a URL, uploaded file, or tutorial note."
        )
      );
      return;
    }
    const nextItem: HistoryResourceSnapshot = {
      id: `custom-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      sourceType: "custom",
      category: customCategory,
      title,
      contentUrl: customUrl.trim(),
      fileName: customFileName,
      contentBody: customBody.trim(),
    };
    setSelectedResources((prev) => [...prev, nextItem]);
    setCustomTitle("");
    setCustomUrl("");
    setCustomFileName(null);
    setCustomBody("");
    setErrorMsg(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setErrorMsg(null);

    if (!moduleId) {
      setErrorMsg(tr("Pilih modul tujuan terlebih dahulu.", "Select a target module first."));
      return;
    }
    if (sessionTitle.trim().length < 3) {
      setErrorMsg(
        tr("Judul sesi pelatihan minimal 3 karakter.", "Session title must be at least 3 characters.")
      );
      return;
    }
    if (
      selectedMeetings.length === 0 &&
      selectedQuizzes.length === 0 &&
      selectedResources.length === 0 &&
      summaryNotes.trim().length < 5
    ) {
      setErrorMsg(
        tr(
          "Pilih minimal 1 Virtual Meeting, Quiz, atau Video/PDF/Tutorial (atau isi ringkasan minimal 5 karakter).",
          "Select at least 1 Virtual Meeting, Quiz, or Video/PDF/Tutorial (or enter summary notes)."
        )
      );
      return;
    }

    setSaving(true);
    try {
      const endpoint =
        mode === "edit" && initialRecord
          ? `/api/module-history/${initialRecord.id}`
          : "/api/module-history";
      const method = mode === "edit" && initialRecord ? "PATCH" : "POST";
      const res = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          moduleId,
          sessionTitle: sessionTitle.trim(),
          trainingDate,
          scheduleId: scheduleId ? Number(scheduleId) : null,
          instructorName: instructorName.trim(),
          participantCount: participantCountText ? Number(participantCountText) : undefined,
          summaryNotes: summaryNotes.trim(),
          meetings: selectedMeetings,
          quizzes: selectedQuizzes,
          resources: selectedResources,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok || !data.history) {
        setErrorMsg(
          data.error ||
            tr("Gagal menyimpan History Pelatihan ke server.", "Failed to save training history.")
        );
        return;
      }

      notify({
        type: "success",
        title:
          mode === "edit"
            ? tr("History Pelatihan Diperbarui", "Training History Updated")
            : tr("Ditambahkan ke History Modul", "Added to Module History"),
        message: `"${data.history.sessionTitle}" berhasil disimpan ke history modul.`,
        category: "History Pelatihan",
      });
      onSaved(data.history as ModuleTrainingHistoryRecord);
      onClose();
    } catch {
      setErrorMsg(tr("Terjadi kesalahan jaringan saat menyimpan.", "Network error while saving."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/15 backdrop-blur-[1px] flex items-start justify-center p-3 sm:p-5 pt-14 sm:pt-10"
      onClick={() => !saving && onClose()}
    >
      <div
        className="w-full max-w-none bg-white/95 backdrop-blur-sm rounded-3xl border border-slate-200/80 shadow-[0_24px_80px_-28px_rgba(15,23,42,0.45)] overflow-hidden flex flex-col max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2.5rem)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
              <History className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                {mode === "edit"
                  ? tr("Edit History Pelatihan Modul", "Edit Module Training History")
                  : tr(
                      "Catat ke History Pelatihan Modul",
                      "Add Completed Session to Module History"
                    )}
              </h2>
              <p className="text-[11px] text-slate-500 truncate">
                {tr(
                  "Arsipkan Virtual Meeting yang sudah selesai bersama Quiz, Tutorial, Video, dan PDF yang telah digunakan.",
                  "Archive completed Virtual Meetings along with used Quizzes, Tutorials, Videos, and PDFs."
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition shrink-0"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-5">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Metadata Sesi */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                {tr("Modul Tujuan", "Target Module")} <span className="text-rose-500">*</span>
              </label>
              <select
                value={moduleId}
                disabled={Boolean(fixedModuleId)}
                onChange={(e) => {
                  setModuleId(Number(e.target.value));
                  setScheduleId("");
                }}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold bg-white text-slate-900 disabled:bg-slate-100 disabled:text-slate-700 focus:outline-none focus:border-blue-500"
              >
                {modules.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.moduleCode} â€” {m.moduleTitle} ({m.verificationStatus})
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                {tr("Judul Sesi Pelatihan", "Training Session Title")}{" "}
                <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                minLength={3}
                maxLength={180}
                placeholder="Contoh: Pelatihan Onboarding Admin System & Simulasi MIS"
                value={sessionTitle}
                onChange={(e) => setSessionTitle(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                {tr("Tanggal Pelaksanaan", "Training Date")} <span className="text-rose-500">*</span>
              </label>
              <input
                type="date"
                required
                value={trainingDate}
                onChange={(e) => setTrainingDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                {tr("Instruktur / Host Pelatihan", "Instructor / Host")}
              </label>
              <input
                type="text"
                maxLength={120}
                placeholder="Nama trainer atau host"
                value={instructorName}
                onChange={(e) => setInstructorName(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                {tr("Batch / Jadwal Terkait (Opsional)", "Related Schedule Batch (Optional)")}
              </label>
              <select
                value={scheduleId}
                onChange={(e) => setScheduleId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white focus:outline-none focus:border-blue-500"
              >
                <option value="">-- Tidak terikat batch tertentu --</option>
                {moduleSchedules.map((sc) => (
                  <option key={sc.id} value={sc.id}>
                    {sc.batchCode} ({sc.startDate} â€¢ {sc.method} â€¢ {sc.participantCount} Peserta)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                {tr("Jumlah Peserta Hadir (Opsional)", "Participants Attended (Optional)")}
              </label>
              <input
                type="number"
                min={0}
                max={5000}
                placeholder="Otomatis dari meeting/quiz jika dikosongkan"
                value={participantCountText}
                onChange={(e) => setParticipantCountText(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {/* 1. Virtual Meeting yang Sudah Selesai */}
          <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/40 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Video className="w-4 h-4 text-emerald-700" />
                <span className="text-xs font-extrabold text-emerald-950 uppercase">
                  1. {tr("Virtual Meeting yang Sudah Selesai", "Completed Virtual Meetings")}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                  {selectedMeetings.length} dipilih
                </span>
              </div>
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showAllMeetings}
                    onChange={(e) => setShowAllMeetings(e.target.checked)}
                    className="rounded border-emerald-300 text-emerald-600"
                  />
                  <span>
                    {tr(
                      `Tampilkan semua status (${sources?.meetings.length || 0})`,
                      `Show all statuses (${sources?.meetings.length || 0})`
                    )}
                  </span>
                </label>
                <button
                  type="button"
                  onClick={onRefreshSources}
                  disabled={loadingSources}
                  className="text-[11px] font-bold px-2 py-1 rounded-lg bg-white border border-emerald-200 text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                >
                  {loadingSources ? "Memuat..." : "Muat Ulang"}
                </button>
              </div>
            </div>

            {loadingSources && !sources ? (
              <div className="p-4 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                <span>Memuat daftar Virtual Meeting dari Supabase...</span>
              </div>
            ) : visibleMeetings.length === 0 ? (
              <div className="p-3.5 rounded-xl bg-white border border-dashed border-emerald-300 text-xs text-slate-600 text-center space-y-1">
                <p className="font-semibold">
                  {endedMeetingCount === 0
                    ? "Belum ada Virtual Meeting berstatus Selesai (Ended)."
                    : "Tidak ada Virtual Meeting yang cocok."}
                </p>
                <p className="text-[11px] text-slate-500">
                  Setelah Anda membuat Virtual Meeting dan menekan Akhiri Meeting, ruang tersebut otomatis muncul di sini â€” atau centang &ldquo;Tampilkan semua status&rdquo;.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-52 overflow-y-auto pr-1">
                {visibleMeetings.map((rm) => {
                  const active = isMeetingSelected(rm.roomCode);
                  return (
                    <button
                      key={rm.roomCode}
                      type="button"
                      onClick={() =>
                        toggleMeeting({
                          roomCode: rm.roomCode,
                          roomName: rm.roomName,
                          roomStatus: rm.roomStatus,
                          hostName: rm.hostName,
                          startedAt: rm.startedAt,
                          endedAt: rm.endedAt,
                          joinedParticipantCount: rm.joinedParticipantCount,
                          participantNames: rm.participantNames,
                          messageCount: rm.messageCount,
                        })
                      }
                      className={`p-3 rounded-xl border text-left transition flex items-start gap-2.5 ${
                        active
                          ? "bg-white border-emerald-600 ring-2 ring-emerald-500/20"
                          : "bg-white/85 border-emerald-200 hover:border-emerald-400"
                      }`}
                    >
                      <div
                        className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                          active
                            ? "bg-emerald-600 border-emerald-600 text-white"
                            : "border-slate-300 bg-white"
                        }`}
                      >
                        {active && <Check className="w-3 h-3" />}
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-1.5 flex-wrap">
                          <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                            {rm.roomCode}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                              rm.roomStatus === "ended"
                                ? "bg-slate-800 text-white"
                                : rm.roomStatus === "active"
                                  ? "bg-emerald-600 text-white"
                                  : "bg-amber-100 text-amber-800"
                            }`}
                          >
                            {rm.roomStatus === "ended"
                              ? "Selesai Digunakan"
                              : rm.roomStatus === "active"
                                ? "Live Aktif"
                                : "Terjadwal"}
                          </span>
                        </div>
                        <div className="text-xs font-bold text-slate-900 line-clamp-1">
                          {rm.roomName}
                        </div>
                        <div className="text-[10px] text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span>Host: {rm.hostName}</span>
                          <span>â€¢ {rm.joinedParticipantCount} Peserta</span>
                          <span>â€¢ {rm.messageCount} Chat</span>
                        </div>
                        {rm.endedAt && (
                          <div className="text-[10px] text-slate-400">
                            Selesai: {formatIsoShort(rm.endedAt)}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 2. Quiz & Evaluasi yang Sudah Digunakan */}
          <div className="p-4 rounded-xl border border-purple-200 bg-purple-50/40 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Gamepad2 className="w-4 h-4 text-purple-700" />
                <span className="text-xs font-extrabold text-purple-950 uppercase">
                  2. {tr("Quiz / Evaluasi yang Sudah Digunakan", "Used Quizzes & Evaluations")}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 text-[10px] font-bold">
                  {selectedQuizzes.length} dipilih
                </span>
              </div>
              <div className="inline-flex rounded-lg bg-white border border-purple-200 p-0.5 text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => setQuizFilter("all")}
                  className={`px-2 py-1 rounded-md ${
                    quizFilter === "all" ? "bg-purple-600 text-white" : "text-slate-600"
                  }`}
                >
                  Semua ({sources?.quizzes.length || 0})
                </button>
                <button
                  type="button"
                  onClick={() => setQuizFilter("used")}
                  className={`px-2 py-1 rounded-md ${
                    quizFilter === "used" ? "bg-purple-600 text-white" : "text-slate-600"
                  }`}
                >
                  Sudah Ada Nilai ({(sources?.quizzes || []).filter((q) => q.isUsed).length})
                </button>
                <button
                  type="button"
                  onClick={() => setQuizFilter("module")}
                  className={`px-2 py-1 rounded-md ${
                    quizFilter === "module" ? "bg-purple-600 text-white" : "text-slate-600"
                  }`}
                >
                  Terkait Modul
                </button>
              </div>
            </div>

            {visibleQuizzes.length === 0 ? (
              <div className="p-3 rounded-xl bg-white border border-dashed border-purple-200 text-xs text-slate-500 text-center">
                Tidak ada paket Quiz untuk filter ini.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                {visibleQuizzes.map((qz) => {
                  const active = isQuizSelected(qz.quizPackageId);
                  return (
                    <button
                      key={qz.quizPackageId}
                      type="button"
                      onClick={() =>
                        toggleQuiz({
                          quizPackageId: qz.quizPackageId,
                          title: qz.title,
                          category: qz.category,
                          passingGrade: qz.passingGrade,
                          submissionCount: qz.submissionCount,
                          uniqueParticipantCount: qz.uniqueParticipantCount,
                          averageScore: qz.averageScore,
                        })
                      }
                      className={`p-3 rounded-xl border text-left transition flex items-start gap-2.5 ${
                        active
                          ? "bg-white border-purple-600 ring-2 ring-purple-500/20"
                          : "bg-white/85 border-purple-200 hover:border-purple-400"
                      }`}
                    >
                      <div
                        className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                          active
                            ? "bg-purple-600 border-purple-600 text-white"
                            : "border-slate-300 bg-white"
                        }`}
                      >
                        {active && <Check className="w-3 h-3" />}
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-1.5 flex-wrap">
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-purple-100 text-purple-800">
                            {qz.category}
                          </span>
                          {qz.isUsed ? (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                              Dipakai â€¢ {qz.submissionCount} Jawaban
                            </span>
                          ) : (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600">
                              Siap Pakai (KKM {qz.passingGrade}%)
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-bold text-slate-900 line-clamp-1">
                          {qz.title}
                        </div>
                        {qz.averageScore !== null && (
                          <div className="text-[10px] text-slate-500">
                            {qz.uniqueParticipantCount} Peserta â€¢ Rata-rata skor:{" "}
                            <strong className="text-slate-800">{qz.averageScore}</strong>
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 3. Tutorial, Video, PDF & Modul Kerja */}
          <div className="p-4 rounded-xl border border-blue-200 bg-blue-50/35 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-blue-700" />
                <span className="text-xs font-extrabold text-blue-950 uppercase">
                  3. {tr("Tutorial, Video, PDF & Bahan Ajar Digunakan", "Used Tutorials, Videos & PDFs")}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 text-[10px] font-bold">
                  {selectedResources.length} dipilih
                </span>
              </div>

              <div className="inline-flex rounded-lg bg-white border border-blue-200 p-0.5 text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => setResourceTab("library")}
                  className={`px-2.5 py-1 rounded-md ${
                    resourceTab === "library" ? "bg-blue-600 text-white" : "text-slate-600"
                  }`}
                >
                  Pustaka Kerja ({sources?.libraryResources.length || 0})
                </button>
                <button
                  type="button"
                  onClick={() => setResourceTab("materials")}
                  className={`px-2.5 py-1 rounded-md ${
                    resourceTab === "materials" ? "bg-blue-600 text-white" : "text-slate-600"
                  }`}
                >
                  Materi Modul ({sources?.materials.length || 0})
                </button>
                <button
                  type="button"
                  onClick={() => setResourceTab("custom")}
                  className={`px-2.5 py-1 rounded-md ${
                    resourceTab === "custom" ? "bg-blue-600 text-white" : "text-slate-600"
                  }`}
                >
                  + Link / Upload Baru
                </button>
              </div>
            </div>

            {resourceTab !== "custom" && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    placeholder="Cari judul tutorial, video, PDF, atau topik..."
                    value={resourceSearch}
                    onChange={(e) => setResourceSearch(e.target.value)}
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-blue-200 bg-white text-xs focus:outline-none focus:border-blue-500"
                  />
                </div>
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={onlyUsedResources}
                    onChange={(e) => setOnlyUsedResources(e.target.checked)}
                    className="rounded border-blue-300 text-blue-600"
                  />
                  <span>Hanya yang pernah dibuka/diselesaikan</span>
                </label>
              </div>
            )}

            {resourceTab === "library" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
                {visibleLibraryResources.length === 0 ? (
                  <div className="sm:col-span-2 p-3 rounded-xl bg-white border border-dashed border-blue-200 text-xs text-slate-500 text-center">
                    Tidak ada item Pustaka Kerja yang cocok dengan filter.
                  </div>
                ) : (
                  visibleLibraryResources.map((lib) => {
                    const active = isResourceSelected(lib.id);
                    return (
                      <button
                        key={lib.id}
                        type="button"
                        onClick={() =>
                          toggleResource({
                            id: lib.id,
                            sourceType: "library",
                            libraryItemId: lib.libraryItemId,
                            resourceId: lib.resourceId,
                            category: lib.category,
                            title: lib.title,
                            parentTitle: lib.parentTitle,
                            division: lib.division,
                            contentUrl: lib.contentUrl,
                            fileName: lib.fileName,
                            contentBody: lib.contentBody,
                            usageCount: lib.viewCount,
                          })
                        }
                        className={`p-2.5 rounded-xl border text-left transition flex items-start gap-2.5 ${
                          active
                            ? "bg-white border-blue-600 ring-2 ring-blue-500/20"
                            : "bg-white/85 border-blue-200 hover:border-blue-400"
                        }`}
                      >
                        <div
                          className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                            active
                              ? "bg-blue-600 border-blue-600 text-white"
                              : "border-slate-300 bg-white"
                          }`}
                        >
                          {active && <Check className="w-3 h-3" />}
                        </div>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center justify-between gap-1 flex-wrap">
                            <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-blue-100 text-blue-800">
                              {resourceBadgeLabel(lib.category)}
                            </span>
                            {lib.viewCount > 0 && (
                              <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-emerald-100 text-emerald-800">
                                Dibuka {lib.viewCount}Ã—
                              </span>
                            )}
                          </div>
                          <div className="text-xs font-bold text-slate-900 line-clamp-1">
                            {lib.title}
                          </div>
                          <div className="text-[10px] text-slate-500 truncate">
                            {lib.parentTitle} â€¢ {lib.division}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            )}

            {resourceTab === "materials" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
                {visibleModuleMaterials.length === 0 ? (
                  <div className="sm:col-span-2 p-3 rounded-xl bg-white border border-dashed border-blue-200 text-xs text-slate-500 text-center">
                    Belum ada sub-materi PDF/Video/Slide/Praktik pada modul.
                  </div>
                ) : (
                  visibleModuleMaterials.map((mat) => {
                    const active = isResourceSelected(mat.id);
                    return (
                      <button
                        key={mat.id}
                        type="button"
                        onClick={() =>
                          toggleResource({
                            id: mat.id,
                            sourceType: "material",
                            materialId: mat.materialId,
                            category: mat.category,
                            title: mat.title,
                            parentTitle: `${mat.moduleCode} â€” ${mat.moduleTitle}`,
                            contentUrl: mat.contentUrl,
                            fileName: null,
                            contentBody: mat.contentBody,
                            usageCount: mat.completedByCount,
                          })
                        }
                        className={`p-2.5 rounded-xl border text-left transition flex items-start gap-2.5 ${
                          active
                            ? "bg-white border-blue-600 ring-2 ring-blue-500/20"
                            : "bg-white/85 border-blue-200 hover:border-blue-400"
                        }`}
                      >
                        <div
                          className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                            active
                              ? "bg-blue-600 border-blue-600 text-white"
                              : "border-slate-300 bg-white"
                          }`}
                        >
                          {active && <Check className="w-3 h-3" />}
                        </div>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center justify-between gap-1 flex-wrap">
                            <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-slate-100 text-slate-700">
                              {mat.contentType}
                            </span>
                            {mat.completedByCount > 0 && (
                              <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-emerald-100 text-emerald-800">
                                Tuntas {mat.completedByCount} peserta
                              </span>
                            )}
                          </div>
                          <div className="text-xs font-bold text-slate-900 line-clamp-1">
                            {mat.title}
                          </div>
                          <div className="text-[10px] text-slate-500 truncate">
                            {mat.moduleCode} â€” {mat.moduleTitle}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            )}

            {resourceTab === "custom" && (
              <div className="p-3.5 rounded-xl bg-white border border-blue-200 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="sm:col-span-2">
                    <label className="block text-[10px] font-bold text-slate-600 mb-1">
                      Judul Video / PDF / Tutorial
                    </label>
                    <input
                      type="text"
                      placeholder="Contoh: Rekaman Meeting / PDF SOP Baru"
                      value={customTitle}
                      onChange={(e) => setCustomTitle(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-1">
                      Jenis Bahan
                    </label>
                    <select
                      value={customCategory}
                      onChange={(e) =>
                        setCustomCategory(e.target.value as HistoryResourceCategory)
                      }
                      className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs bg-white focus:outline-none focus:border-blue-500"
                    >
                      <option value="video">Video</option>
                      <option value="pdf">PDF / Gambar</option>
                      <option value="tutorial">Tutorial</option>
                      <option value="modul_kerja">Modul Kerja</option>
                      <option value="slide">Slide</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-1">
                    URL Video / PDF / Google Drive (atau upload di bawah)
                  </label>
                  <input
                    type="text"
                    placeholder="https://drive.google.com/... atau https://youtube.com/..."
                    value={customUrl}
                    onChange={(e) => setCustomUrl(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs focus:outline-none focus:border-blue-500"
                  />
                </div>

                {customCategory !== "video" && (
                  <MaterialFileDropzone
                    compact
                    mode="material"
                    currentUrl={customUrl}
                    onUploaded={(info) => {
                      setCustomUrl(info.url);
                      setCustomFileName(info.originalName);
                      if (!customTitle.trim()) {
                        setCustomTitle(info.originalName.replace(/\.[^.]+$/, ""));
                      }
                    }}
                  />
                )}

                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-1">
                    Ringkasan Langkah / Catatan Materi (Opsional)
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Catatan singkat materi tutorial yang dibahas..."
                    value={customBody}
                    onChange={(e) => setCustomBody(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs focus:outline-none focus:border-blue-500"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleAddCustomResource}
                  className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Tambahkan ke Daftar Pilihan</span>
                </button>
              </div>
            )}

            {/* Selected resource chips */}
            {selectedResources.length > 0 && (
              <div className="pt-1 flex flex-wrap gap-1.5">
                {selectedResources.map((r) => (
                  <span
                    key={r.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-blue-300 text-[11px] font-semibold text-blue-900"
                  >
                    <span className="text-[10px] font-bold text-blue-600">
                      [{resourceBadgeLabel(r.category)}]
                    </span>
                    <span className="max-w-[180px] truncate">{r.title}</span>
                    <button
                      type="button"
                      onClick={() => toggleResource(r)}
                      className="text-slate-400 hover:text-rose-600"
                      title="Hapus dari pilihan"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Summary notes */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 mb-1">
              {tr("Catatan & Hasil Pelaksanaan Pelatihan", "Training Execution Notes & Outcomes")}
            </label>
            <textarea
              rows={3}
              maxLength={8000}
              placeholder="Catat hasil diskusi sesi meeting, capaian evaluasi peserta, atau tindak lanjut pelatihan..."
              value={summaryNotes}
              onChange={(e) => setSummaryNotes(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white focus:outline-none focus:border-blue-500"
            />
          </div>

          {/* Footer Submit */}
          <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {tr("Batal", "Cancel")}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5" />
              )}
              <span>
                {saving
                  ? tr("Menyimpan...", "Saving...")
                  : mode === "edit"
                    ? tr("Simpan Perubahan History", "Save History Changes")
                    : tr("Tambahkan ke History Modul", "Add to Module History")}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

