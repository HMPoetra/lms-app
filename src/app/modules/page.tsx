"use client";

import {
  AlertTriangle,
  Archive,
  ArrowRight,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Gamepad2,
  GraduationCap,
  History,
  Layers,
  Plus,
  Send,
  ShieldCheck,
  SquarePen,
  Trash2,
  Users,
  XCircle,
} from "lucide-react";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ActionLoading, DataLoading } from "@/components/loading";
import { useFeedback } from "@/context/FeedbackContext";
import { MasterTrainingProgramCard } from "@/components/MasterTrainingProgramCard";
import type {
  ModuleHistorySourcesPayload,
  ModuleTrainingHistoryRecord,
} from "@/lib/module-history-types";

const TieredSchoolProgramsSection = dynamic(
  () =>
    import("@/components/TieredSchoolProgramsSection").then(
      (m) => m.TieredSchoolProgramsSection
    ),
  {
    loading: () => (
      <DataLoading label="Memuat Program Megavision Future Leader..." variant="list" rows={3} />
    ),
  }
);

const QuizManagementSection = dynamic(
  () =>
    import("@/components/QuizManagementSection").then(
      (m) => m.QuizManagementSection
    ),
  {
    loading: () => (
      <DataLoading label="Memuat Manajemen Quiz & TTS..." variant="list" rows={3} />
    ),
  }
);

const ModuleTrainingHistorySection = dynamic(
  () =>
    import("@/components/modules/ModuleTrainingHistorySection").then(
      (m) => m.ModuleTrainingHistorySection
    ),
  {
    loading: () => (
      <DataLoading label="Memuat Riwayat Pelatihan..." variant="table" rows={3} />
    ),
  }
);

const ModuleTrainingHistoryModal = dynamic(
  () =>
    import("@/components/modules/ModuleTrainingHistoryModal").then(
      (m) => m.ModuleTrainingHistoryModal
    ),
  { ssr: false }
);
import {
  useLMS,
  ApprovalStatus,
  buildUnifiedModuleQueue,
  ModuleItem,
  TrainingMethod,
} from "@/context/LMSContext";
import { dispatchNavigationStart } from "@/components/LoadingIndicators";
import { ModalPortal } from "@/components/ui/ModalPortal";
import { formatInvitationSummary } from "@/lib/lms-audience";
import {
  getApprovalBadgeMeta,
  normalizeApprovalStatus,
  resolveModuleApprovalStatus,
} from "@/lib/lms-approval";

type ModulePageSection = "modules" | "quiz" | "programs" | "training_names" | "history";

function ModulesUrlSectionSync({
  onSectionSync,
}: {
  onSectionSync: (section: ModulePageSection) => void;
}) {
  const searchParams = useSearchParams();
  const sec = searchParams.get("section") || searchParams.get("tab");

  useEffect(() => {
    if (sec === "quiz" || sec === "evaluations") onSectionSync("quiz");
    else if (sec === "programs") onSectionSync("programs");
    else if (sec === "training-programs" || sec === "training_names") {
      onSectionSync("training_names");
    } else if (sec === "history") onSectionSync("history");
    else onSectionSync("modules");
  }, [sec, onSectionSync]);

  return null;
}

export default function ModulesPage() {
  const pathname = usePathname();
  const router = useRouter();
  const {
    currentUser,
    modules,
    materials,
    quizPackages,
    getQuizPackagesForModule,
    tieredPrograms,
    trainingNames,
    users,
    trainers,
    jobLevels,
    schedules,
    enrollments,
    addModule,
    updateModule,
    deleteModule,
    verifyModule,
    submitForApproval,
    decideApproval,
    addMasterTrainingName,
    getTrainingTitle,
    getUserName,
  } = useLMS();

  const [activeSection, setActiveSection] = useState<ModulePageSection>("modules");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");

  const [moduleHistories, setModuleHistories] = useState<ModuleTrainingHistoryRecord[]>([]);
  const [loadingHistories, setLoadingHistories] = useState(false);
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [historyModalMode, setHistoryModalMode] = useState<"create" | "edit">("create");
  const [editingHistoryRecord, setEditingHistoryRecord] =
    useState<ModuleTrainingHistoryRecord | null>(null);
  const [historySources, setHistorySources] = useState<ModuleHistorySourcesPayload | null>(null);
  const [loadingHistorySources, setLoadingHistorySources] = useState(false);

  const loadModuleHistories = useCallback(async () => {
    setLoadingHistories(true);
    try {
      const res = await fetch("/api/module-history", { cache: "no-store" });
      const data = await res.json();
      if (res.ok && data.ok && Array.isArray(data.histories)) {
        setModuleHistories(data.histories);
      }
    } catch {
      // ignore background error
    } finally {
      setLoadingHistories(false);
    }
  }, []);

  const loadHistorySources = useCallback(async () => {
    setLoadingHistorySources(true);
    try {
      const res = await fetch("/api/module-history?includeSources=1", { cache: "no-store" });
      const data = await res.json();
      if (res.ok && data.ok) {
        if (Array.isArray(data.histories)) setModuleHistories(data.histories);
        if (data.sources) setHistorySources(data.sources);
      }
    } catch {
      // ignore
    } finally {
      setLoadingHistorySources(false);
    }
  }, []);

  useEffect(() => {
    loadModuleHistories();
  }, [loadModuleHistories]);

  const openCreateHistoryModal = () => {
    setHistoryModalMode("create");
    setEditingHistoryRecord(null);
    setHistoryModalOpen(true);
    loadHistorySources();
  };

  const openEditHistoryModal = (record: ModuleTrainingHistoryRecord) => {
    setHistoryModalMode("edit");
    setEditingHistoryRecord(record);
    setHistoryModalOpen(true);
    loadHistorySources();
  };

  const historyCountByModule = useMemo(() => {
    const counts = new Map<number, number>();
    for (const h of moduleHistories) {
      counts.set(h.moduleId, (counts.get(h.moduleId) || 0) + 1);
    }
    return counts;
  }, [moduleHistories]);

  const handleSectionSync = useCallback((nextSection: ModulePageSection) => {
    setActiveSection(nextSection);
  }, []);

  const switchSection = useCallback(
    (next: ModulePageSection) => {
      setActiveSection(next);
      const url = new URL(
        typeof window !== "undefined" ? window.location.href : "http://localhost/modules"
      );
      if (next === "quiz") url.searchParams.set("section", "quiz");
      else if (next === "programs") url.searchParams.set("section", "programs");
      else if (next === "training_names") url.searchParams.set("section", "training-programs");
      else if (next === "history") url.searchParams.set("section", "history");
      else url.searchParams.delete("section");
      const qs = url.searchParams.toString();
      const targetHref = qs ? `${pathname || "/modules"}?${qs}` : pathname || "/modules";
      router.replace(targetHref, { scroll: false });
    },
    [pathname, router]
  );
  const [navigatingModuleId, setNavigatingModuleId] = useState<number | null>(null);

  useEffect(() => {
    setNavigatingModuleId(null);
  }, [pathname]);

  useEffect(() => {
    const resetNavigating = () => setNavigatingModuleId(null);
    window.addEventListener("pageshow", resetNavigating);
    return () => window.removeEventListener("pageshow", resetNavigating);
  }, []);
  const [pageFeedback, setPageFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Module Modal State
  const [modModalOpen, setModModalOpen] = useState(false);
  const [editingModId, setEditingModId] = useState<number | null>(null);
  const [moduleCode, setModuleCode] = useState("");
  const [trainingNameId, setTrainingNameId] = useState<number>(1);
  const [moduleTitle, setModuleTitle] = useState("");
  const [syllabusSummary, setSyllabusSummary] = useState("");
  const [learningObjectives, setLearningObjectives] = useState("");
  const [category, setCategory] = useState("Teknis Fiber Optik");
  const [level, setLevel] = useState("Intermediate");
  const [ownerTrainerId, setOwnerTrainerId] = useState<string>("");
  const [prerequisiteModuleIds, setPrerequisiteModuleIds] = useState<number[]>([]);
  const [standardHours, setStandardHours] = useState<number>(16);
  const [passingGrade, setPassingGrade] = useState<number>(75);
  const [verificationStatus, setVerificationStatus] =
    useState<ApprovalStatus>("Pending Approval");

  // Rejection Reason Modal
  const [rejectModalMod, setRejectModalMod] = useState<ModuleItem | null>(null);
  const [rejectionNoteInput, setRejectionNoteInput] = useState("");

  // Inline Quick Create Master Program inside Module Modal
  const [inlineTrnOpen, setInlineTrnOpen] = useState(false);
  const [inlineTrnCode, setInlineTrnCode] = useState("");
  const [inlineTrnTitle, setInlineTrnTitle] = useState("");
  const [inlineTrnMethod, setInlineTrnMethod] = useState<TrainingMethod>("Offline");

  const { notify: pushToast, confirm } = useFeedback();

  const showModuleNotice = (type: "success" | "error", text: string) => {
    setPageFeedback({ type, text });
    pushToast({
      type,
      title: type === "error" ? "Operasi Modul Gagal" : "Modul Diperbarui",
      message: text,
      category: "Modul & Silabus",
    });
    setTimeout(() => setPageFeedback(null), 4500);
  };

  const canManageModules =
    currentUser.role === "kepala_admin" || currentUser.role === "admin" || currentUser.role === "trainer";

  const filteredModules = useMemo(
    () =>
      modules.filter(
        (m) => statusFilter === "ALL" || m.verificationStatus === statusFilter
      ),
    [modules, statusFilter]
  );

  const picUsers = useMemo(() => {
    const rank = (role: string) =>
      role === "kepala_admin" ? 0 : role === "admin" ? 1 : role === "trainer" ? 2 : 9;
    return users
      .filter(
        (u) =>
          (u.isActive !== false &&
            (u.role === "kepala_admin" || u.role === "admin" || u.role === "trainer")) ||
          (ownerTrainerId && u.id === ownerTrainerId)
      )
      .sort((a, b) => rank(a.role) - rank(b.role) || a.fullName.localeCompare(b.fullName, "id"));
  }, [users, ownerTrainerId]);

  const openAddModule = () => {
    const nextNum = 100 + modules.length + 1;
    setEditingModId(null);
    setModuleCode(`MOD-OPS-${nextNum}`);
    setTrainingNameId(
      trainingNames.find((t) => t.isActive)?.id || trainingNames[0]?.id || 1
    );
    setModuleTitle("");
    setSyllabusSummary("");
    setLearningObjectives("");
    setCategory("Teknis Operasional");
    setLevel("Intermediate");
    setOwnerTrainerId(currentUser.id || trainers[0]?.id || "");
    setPrerequisiteModuleIds([]);
    setStandardHours(16);
    setPassingGrade(75);
    setVerificationStatus(
      currentUser.role === "kepala_admin" ? "Approved" : "Draft"
    );
    setInlineTrnOpen(false);
    setInlineTrnCode("");
    setInlineTrnTitle("");
    setModModalOpen(true);
  };

  const openEditModule = (mod: ModuleItem) => {
    setEditingModId(mod.id);
    setModuleCode(mod.moduleCode);
    setTrainingNameId(mod.trainingNameId);
    setModuleTitle(mod.moduleTitle);
    setSyllabusSummary(mod.syllabusSummary);
    setLearningObjectives(mod.learningObjectives || "");
    setCategory(mod.category || "Teknis Operasional");
    setLevel(mod.level || "Intermediate");
    setOwnerTrainerId(mod.ownerTrainerId || mod.createdBy);
    setPrerequisiteModuleIds(mod.prerequisiteModuleIds || []);
    setStandardHours(mod.standardHours);
    setPassingGrade(mod.passingGrade);
    setVerificationStatus(mod.verificationStatus);
    setInlineTrnOpen(false);
    setInlineTrnCode("");
    setInlineTrnTitle("");
    setModModalOpen(true);
  };

  const togglePrereqModule = (id: number) => {
    setPrerequisiteModuleIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSaveModule = (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      moduleCode,
      trainingNameId,
      moduleTitle,
      syllabusSummary,
      learningObjectives: learningObjectives.trim() || undefined,
      category: category.trim() || undefined,
      level: level.trim() || undefined,
      ownerTrainerId: ownerTrainerId || currentUser.id,
      prerequisiteModuleIds,
      standardHours,
      passingGrade,
      verificationStatus,
    };
    const res =
      editingModId !== null
        ? updateModule(editingModId, payload)
        : addModule({
          ...payload,
          createdBy: currentUser.id,
        });
    if (res.ok) {
      setModModalOpen(false);
      showModuleNotice(
        "success",
        editingModId !== null
          ? "Perubahan modul & relasi berhasil disimpan."
          : "Modul baru berhasil dibuat dan tersinkronisasi."
      );
    } else {
      showModuleNotice("error", res.error || "Gagal menyimpan modul.");
    }
  };

  const handleDeleteModule = async (mod: ModuleItem) => {
    const ok = await confirm({
      title: `Hapus Modul ${mod.moduleCode}?`,
      message: `Modul "${mod.moduleTitle}" akan dihapus dari katalog. Pastikan tidak ada batch aktif yang masih bergantung pada modul ini.`,
      confirmLabel: "Ya, Hapus Modul",
      variant: "danger",
    });
    if (!ok) return;
    const res = deleteModule(mod.id);
    if (res.ok) {
      showModuleNotice("success", `Modul ${mod.moduleCode} dihapus.`);
    } else if (res.error) {
      showModuleNotice("error", res.error);
    }
  };

  const handleConfirmReject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectModalMod) return;
    const res = verifyModule(
      rejectModalMod.id,
      "Rejected",
      rejectionNoteInput.trim() || "Perlu perbaikan kelengkapan silabus & evaluasi."
    );
    if (res.ok) {
      showModuleNotice("success", `Modul ${rejectModalMod.moduleCode} dikembalikan ke status Rejected.`);
      setRejectModalMod(null);
      setRejectionNoteInput("");
    } else if (res.error) {
      showModuleNotice("error", res.error);
    }
  };

  const badgeStyle = (st: ApprovalStatus) => getApprovalBadgeMeta(st).badgeClass;

  const topAccentStyle = (st: ApprovalStatus) => {
    switch (normalizeApprovalStatus(st)) {
      case "Approved":
        return "border-t-emerald-600";
      case "Done":
        return "border-t-cyan-600";
      case "Pending Approval":
        return "border-t-amber-500";
      case "Under Review":
        return "border-t-blue-600";
      case "Revision Required":
        return "border-t-orange-500";
      case "Draft":
        return "border-t-slate-400";
      case "Rejected":
        return "border-t-rose-600";
      case "Archived":
        return "border-t-slate-600";
    }
  };

  return (
    <div className="space-y-6">
      <Suspense fallback={null}>
        <ModulesUrlSectionSync onSectionSync={handleSectionSync} />
      </Suspense>
      {/* Header - Frame Kotak */}
      <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200 shadow-sm flex flex-col gap-4">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold leading-tight text-slate-900 flex items-start sm:items-center gap-2.5">
            <BookOpen className="text-xl sm:text-2xl text-blue-600 shrink-0 mt-0.5 sm:mt-0" />
            <span>Manajemen Modul, Materi &amp; Silabus Pembelajaran</span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Alur lifecycle <code>Draft → Pending Approval → Under Review → Approved / Revision Required</code>. Hanya modul{" "}
            <span className="font-semibold text-emerald-700">Approved</span> yang dapat diakses oleh Trainee.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center sm:justify-between gap-2.5 pt-3 border-t border-slate-100">
          <div className="grid grid-cols-2 items-stretch gap-1.5 bg-slate-100 border border-slate-200 p-1.5 rounded-xl sm:flex sm:flex-wrap sm:items-center sm:gap-1 sm:p-1">
            <button
              type="button"
              onClick={() => switchSection("modules")}
              className={`min-h-10 w-full min-w-0 justify-start px-2.5 py-2 text-left text-[11px] leading-tight rounded-lg font-semibold transition inline-flex items-center gap-2 sm:min-h-0 sm:w-auto sm:justify-center sm:px-3 sm:py-1.5 sm:text-xs sm:gap-1.5 ${activeSection === "modules"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
                }`}
            >
              <BookOpen className="w-3.5 h-3.5 shrink-0 text-blue-600" />
              <span className="min-w-0">Katalog Modul ({modules.length})</span>
            </button>
            <button
              type="button"
              onClick={() => switchSection("quiz")}
              className={`min-h-10 w-full min-w-0 justify-start px-2.5 py-2 text-left text-[11px] leading-tight rounded-lg font-semibold transition inline-flex items-center gap-2 sm:min-h-0 sm:w-auto sm:justify-center sm:px-3 sm:py-1.5 sm:text-xs sm:gap-1.5 ${activeSection === "quiz"
                ? "bg-white text-purple-700 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
                }`}
            >
              <Gamepad2 className="w-3.5 h-3.5 shrink-0 text-purple-600" />
              <span className="min-w-0">Quiz, TTS &amp; Games ({quizPackages.length})</span>
            </button>
            <button
              type="button"
              onClick={() => switchSection("programs")}
              className={`min-h-10 w-full min-w-0 justify-start px-2.5 py-2 text-left text-[11px] leading-tight rounded-lg font-semibold transition inline-flex items-center gap-2 sm:min-h-0 sm:w-auto sm:justify-center sm:px-3 sm:py-1.5 sm:text-xs sm:gap-1.5 ${activeSection === "programs"
                ? "bg-white text-blue-700 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
                }`}
            >
              <GraduationCap className="w-3.5 h-3.5 shrink-0 text-blue-600" />
              <span className="min-w-0">Megavision Future Leader ({tieredPrograms.length})</span>
            </button>
            <button
              type="button"
              onClick={() => switchSection("training_names")}
              className={`min-h-10 w-full min-w-0 justify-start px-2.5 py-2 text-left text-[11px] leading-tight rounded-lg font-semibold transition inline-flex items-center gap-2 sm:min-h-0 sm:w-auto sm:justify-center sm:px-3 sm:py-1.5 sm:text-xs sm:gap-1.5 ${activeSection === "training_names"
                ? "bg-white text-purple-700 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
                }`}
            >
              <Layers className="w-3.5 h-3.5 shrink-0 text-purple-600" />
              <span className="min-w-0">Master Program ({trainingNames.length})</span>
            </button>
            <button
              type="button"
              onClick={() => switchSection("history")}
              className={`col-span-2 min-h-10 w-full min-w-0 justify-start px-2.5 py-2 text-left text-[11px] leading-tight rounded-lg font-semibold transition inline-flex items-center gap-2 sm:min-h-0 sm:w-auto sm:justify-center sm:px-3 sm:py-1.5 sm:text-xs sm:gap-1.5 ${activeSection === "history"
                ? "bg-white text-blue-700 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
                }`}
            >
              <History className="w-3.5 h-3.5 shrink-0 text-blue-600" />
              <span className="min-w-0">History Pelatihan ({moduleHistories.length})</span>
            </button>
          </div>

          {activeSection === "modules" && (
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="w-full sm:w-auto max-w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              >
                <option value="ALL">Semua Status ({modules.length})</option>
                <option value="Approved">Approved (Tersedia di Sistem)</option>
                <option value="Pending Approval">Pending Approval</option>
                <option value="Under Review">Under Review</option>
                <option value="Revision Required">Revision Required</option>
                <option value="Draft">Draft</option>
                <option value="Rejected">Rejected</option>
                <option value="Archived">Archived</option>
              </select>

              {canManageModules && modules.length > 0 && (
                <button
                  type="button"
                  onClick={openCreateHistoryModal}
                  className="flex items-center justify-center gap-1.5 bg-white hover:bg-blue-50 text-blue-700 border border-blue-200 text-xs font-semibold px-3.5 py-2 rounded-xl transition whitespace-nowrap"
                >
                  <History className="w-3.5 h-3.5" />
                  <span>+ Catat History Pelatihan</span>
                </button>
              )}

              {canManageModules && (
                <button
                  onClick={openAddModule}
                  className="flex items-center justify-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold px-4 py-2.5 rounded-xl shadow-sm transition whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Buat Modul &amp; Silabus Baru
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {pageFeedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${pageFeedback.type === "error"
            ? "bg-rose-50 border-rose-200 text-rose-800"
            : "bg-emerald-50 border-emerald-200 text-emerald-800"
            }`}
        >
          <div className="flex items-center gap-2">
            {pageFeedback.type === "error" ? <AlertTriangle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
            <span>{pageFeedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setPageFeedback(null)}
            className="underline text-[11px]"
          >
            Tutup
          </button>
        </div>
      )}

      {activeSection === "history" ? (
        <ModuleTrainingHistorySection
          histories={moduleHistories}
          modules={modules}
          loading={loadingHistories}
          canManage={canManageModules}
          currentUserId={currentUser?.id}
          onRefresh={loadModuleHistories}
          onCreateClick={openCreateHistoryModal}
          onEditClick={openEditHistoryModal}
          onDeleted={(deletedId) =>
            setModuleHistories((prev) => prev.filter((h) => h.id !== deletedId))
          }
        />
      ) : activeSection === "programs" ? (
        <TieredSchoolProgramsSection
          canManage={canManageModules}
          onFeedback={showModuleNotice}
        />
      ) : activeSection === "training_names" ? (
        <MasterTrainingProgramCard
          canManage={canManageModules}
          onFeedback={showModuleNotice}
        />
      ) : activeSection === "quiz" ? (
        <QuizManagementSection />
      ) : (
        <>
          {/* Grid Kotak Daftar Modul (Full Width) */}
          {filteredModules.length === 0 ? (
            <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-12 text-center space-y-2">
              <p className="text-sm font-bold text-slate-700">
                Tidak ada modul dengan filter status &ldquo;{statusFilter}&rdquo;.
              </p>
              <p className="text-xs text-slate-500">
                Ubah filter verifikasi atau buat modul pembelajaran baru.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
              {filteredModules.map((mod) => {
                const activeBatchCount = schedules.filter(
                  (s) =>
                    s.moduleId === mod.id &&
                    s.scheduleStatus !== "Completed" &&
                    s.scheduleStatus !== "Cancelled"
                ).length;
                const participantCount = enrollments.filter(
                  (e) => e.moduleId === mod.id && e.status !== "Cancelled"
                ).length;

                const unifiedItemCount = buildUnifiedModuleQueue({
                  moduleId: mod.id,
                  materials,
                  quizPackages: getQuizPackagesForModule(mod.id),
                }).length;
                const canonicalModStatus = resolveModuleApprovalStatus(mod);

                return (
                  <div
                    key={mod.id}
                    className={`bg-white rounded-2xl border border-slate-200 border-t-4 ${topAccentStyle(
                      canonicalModStatus
                    )} shadow-sm hover:border-blue-300 hover:shadow-md transition flex flex-col justify-between`}
                  >
                    {/* Top Bar: Kode, Status & Action Buttons */}
                    <div className="px-4 sm:px-5 pt-4 pb-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50/50">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                          {mod.moduleCode}
                        </span>
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${badgeStyle(
                            canonicalModStatus
                          )}`}
                        >
                          {getApprovalBadgeMeta(canonicalModStatus).label}
                        </span>
                        {mod.level && (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                            {mod.level}
                          </span>
                        )}
                      </div>

                      {canManageModules && (
                        <div className="flex items-center gap-1 shrink-0 flex-wrap">
                          {(canonicalModStatus === "Draft" ||
                            canonicalModStatus === "Revision Required" ||
                            canonicalModStatus === "Rejected") && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const res = await submitForApproval({
                                    entityType: "module",
                                    entityId: mod.id,
                                  });
                                  if (res.ok) {
                                    showModuleNotice(
                                      "success",
                                      `${mod.moduleCode} diajukan ke Kepala Admin untuk approval.`
                                    );
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-[10px] font-semibold"
                                title="Ajukan Persetujuan Head Admin"
                              >
                                <Send className="w-2.5 h-2.5" />
                                {canonicalModStatus === "Rejected" || canonicalModStatus === "Revision Required" ? "Ajukan Ulang" : "Ajukan"}
                              </button>
                            )}

                          {currentUser.role === "kepala_admin" &&
                            canonicalModStatus !== "Approved" &&
                            canonicalModStatus !== "Archived" && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const res = await decideApproval({
                                    entityType: "module",
                                    entityId: mod.id,
                                    toStatus: "Approved",
                                  });
                                  if (res.ok) showModuleNotice("success", `${mod.moduleCode} disetujui (Approved).`);
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-semibold"
                                title="Approve Modul"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                Approve
                              </button>
                            )}

                          {currentUser.role === "kepala_admin" &&
                            (mod.verificationStatus === "Pending Verification" ||
                              mod.verificationStatus === "Pending Approval" ||
                              mod.verificationStatus === "Under Review") && (
                              <button
                                type="button"
                                onClick={() => {
                                  setRejectModalMod(mod);
                                  setRejectionNoteInput("");
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-semibold"
                                title="Reject Modul"
                              >
                                <XCircle className="w-3 h-3" />
                                Reject
                              </button>
                            )}

                          {mod.verificationStatus !== "Done" &&
                            mod.verificationStatus !== "Archived" && (
                              <button
                                type="button"
                                onClick={() => {
                                  const res = verifyModule(mod.id, "Done");
                                  if (res.ok) showModuleNotice("success", `${mod.moduleCode} ditandai Done (Selesai).`);
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-[10px] font-semibold"
                                title="Tandai Modul Selesai (Done)"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                Done
                              </button>
                            )}

                          {mod.verificationStatus !== "Archived" ? (
                            <button
                              type="button"
                              onClick={() => {
                                const res = verifyModule(mod.id, "Archived");
                                if (res.ok) showModuleNotice("success", `${mod.moduleCode} diarsipkan.`);
                              }}
                              className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600"
                              title="Arsipkan Modul"
                            >
                              <Archive className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                const res = verifyModule(mod.id, "Draft");
                                if (res.ok) showModuleNotice("success", `${mod.moduleCode} dipulihkan ke Draft.`);
                              }}
                              className="px-2 py-1 rounded-xl border border-blue-200 bg-blue-50 text-blue-700 text-[10px] font-bold"
                            >
                              Pulihkan
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => openEditModule(mod)}
                            className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-blue-50 text-slate-700 hover:text-blue-600 hover:border-blue-200 transition"
                            title="Edit Modul"
                          >
                            <SquarePen className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteModule(mod)}
                            className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 text-slate-700 hover:text-rose-600 hover:border-rose-200 transition"
                            title="Hapus Modul"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Body Box */}
                    <div
                      onClick={() => {
                        const target = `/modules/${mod.id}`;
                        setNavigatingModuleId(mod.id);
                        dispatchNavigationStart(target);
                        router.push(target);
                      }}
                      className="p-5 flex-1 flex flex-col justify-between cursor-pointer group"
                    >
                      <div>
                        <h3 className="text-base font-bold text-slate-900 group-hover:text-blue-700 transition line-clamp-2">
                          {mod.moduleTitle}
                        </h3>
                        <p className="text-xs text-blue-700 font-medium mt-1 line-clamp-1">
                          Program: {getTrainingTitle(mod.trainingNameId)}
                        </p>
                        <p className="text-xs text-slate-600 mt-2.5 leading-relaxed line-clamp-3">
                          {mod.syllabusSummary}
                        </p>
                        {mod.learningObjectives && (
                          <p className="text-[11px] text-slate-500 mt-2 bg-slate-50 border border-slate-200 px-2.5 py-1.5 line-clamp-2">
                            <strong>Target:</strong> {mod.learningObjectives}
                          </p>
                        )}
                        {mod.verificationStatus === "Rejected" && mod.rejectionReason && (
                          <div className="mt-2 p-2 bg-rose-50 border border-rose-200 text-[11px] text-rose-800">
                            <strong>Catatan Penolakan:</strong> {mod.rejectionReason}
                          </div>
                        )}
                      </div>

                      {/* Kotak Statistik Modul (3 Kolom Rapi) */}
                      <div className="grid grid-cols-3 border border-slate-200 bg-slate-50/80 mt-5 divide-x divide-slate-200 text-center">
                        <div className="p-2.5">
                          <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
                            Antrian Belajar
                          </div>
                          <div className="text-xs font-extrabold text-blue-600 mt-0.5">
                            {unifiedItemCount} Item
                          </div>
                        </div>
                        <div className="p-2.5">
                          <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
                            Passing Grade
                          </div>
                          <div className="text-xs font-extrabold text-emerald-700 mt-0.5">
                            {mod.passingGrade}
                          </div>
                        </div>
                        <div className="p-2.5">
                          <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-500">
                            Standar Jam
                          </div>
                          <div className="text-xs font-extrabold text-slate-800 mt-0.5">
                            {mod.standardHours} Jam
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Footer Box */}
                    <div className="px-5 pb-4 pt-3 border-t border-slate-200 bg-white space-y-2.5">
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>
                          PIC: {getUserName(mod.ownerTrainerId || mod.createdBy)}
                        </span>
                        <span className="font-mono text-slate-400">{mod.createdAt}</span>
                      </div>

                      <div className="flex items-center gap-2 text-[11px]">
                        <Link
                          href={`/schedule?moduleId=${mod.id}`}
                          className="flex-1 px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-blue-50 text-slate-700 hover:text-blue-700 font-semibold flex items-center justify-center gap-1 transition"
                        >
                          <CalendarDays className="w-3 h-3" />
                          <span>{activeBatchCount} Batch</span>
                        </Link>
                        <Link
                          href={`/users-data?moduleId=${mod.id}`}
                          className="flex-1 px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-blue-50 text-slate-700 hover:text-blue-700 font-semibold flex items-center justify-center gap-1 transition"
                        >
                          <Users className="w-3 h-3" />
                          <span>{participantCount} Peserta</span>
                        </Link>
                        <Link
                          href={`/modules/${mod.id}#module-audience-invite`}
                          className="flex-1 px-2.5 py-2 rounded-xl border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-700 font-semibold flex items-center justify-center gap-1 transition"
                          title={`Undangan: ${formatInvitationSummary(mod.invitedAudience, jobLevels)}`}
                        >
                          <Users className="w-3 h-3" />
                          <span>Undang Peserta</span>
                        </Link>
                        <Link
                          href={`/modules/${mod.id}?section=history`}
                          className="flex-1 px-2.5 py-2 rounded-xl border border-blue-200 bg-blue-50/70 hover:bg-blue-100 text-blue-700 font-semibold flex items-center justify-center gap-1 transition"
                          title="Lihat atau catat History Pelatihan modul ini"
                        >
                          <History className="w-3 h-3" />
                          <span>{historyCountByModule.get(mod.id) || 0} History</span>
                        </Link>
                      </div>

                      <Link
                        href={`/modules/${mod.id}`}
                        onClick={() => {
                          setNavigatingModuleId(mod.id);
                          dispatchNavigationStart(`/modules/${mod.id}`);
                        }}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-blue-600 text-white text-xs font-bold flex items-center justify-between transition group"
                      >
                        <span className="flex items-center gap-2">
                          {navigatingModuleId === mod.id ? (
                            <ActionLoading inline tone="dark" label="Membuka Halaman Modul..." />
                          ) : (
                            <>
                              <Layers className="w-3.5 h-3.5 text-blue-300 group-hover:text-white" />
                              <span>Manajemen Sub-Materi Dinamis</span>
                            </>
                          )}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition" />
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Modal Form CRUD Modul (Frame Kotak) */}
      {modModalOpen && (
        <ModalPortal
          onClose={() => setModModalOpen(false)}
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl max-h-[90vh] flex flex-col w-full max-w-2xl p-4 sm:p-6 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h2 className="text-lg font-bold text-slate-900">
                {editingModId ? "Edit Modul & Silabus" : "Tambah Modul Pembelajaran Baru"}
              </h2>
              <button
                onClick={() => setModModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveModule} className="mt-4 flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 overflow-y-auto space-y-4 pr-1">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                      Kode Modul
                    </label>
                    <input
                      type="text"
                      value={moduleCode}
                      onChange={(e) => setModuleCode(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                      Status Verifikasi
                    </label>
                    <select
                      value={verificationStatus}
                      onChange={(e) =>
                        setVerificationStatus(e.target.value as ApprovalStatus)
                      }
                      disabled={
                        currentUser.role !== "kepala_admin" &&
                        verificationStatus === "Approved"
                      }
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 disabled:bg-slate-100"
                    >
                      <option value="Draft">Draft</option>
                      <option value="Pending Approval">Pending Approval</option>
                      <option value="Under Review">Under Review</option>
                      <option value="Revision Required">Revision Required</option>
                      {currentUser.role === "kepala_admin" && (
                        <>
                          <option value="Approved">Approved (Kepala Admin)</option>
                          <option value="Rejected">Rejected</option>
                        </>
                      )}
                      <option value="Done">Done</option>
                      <option value="Archived">Archived</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="block text-xs font-bold text-slate-700 uppercase">
                        Program Training (Master Data)
                      </label>
                      {canManageModules && (
                        <button
                          type="button"
                          onClick={() => setInlineTrnOpen((v) => !v)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-purple-700 hover:text-purple-800"
                        >
                          <Plus className="w-3 h-3" />
                          <span>{inlineTrnOpen ? "Tutup Form" : "Buat Program Baru"}</span>
                        </button>
                      )}
                    </div>
                    <select
                      value={trainingNameId}
                      onChange={(e) => setTrainingNameId(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    >
                      {trainingNames
                        .filter((t) => t.isActive || t.id === trainingNameId)
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.trainingCode} - {t.trainingTitle} {!t.isActive ? "(Arsip)" : ""}
                          </option>
                        ))}
                    </select>

                    {canManageModules && inlineTrnOpen && (
                      <div className="mt-2 p-3 rounded-xl bg-purple-50/80 border border-purple-200 space-y-2 text-xs">
                        <div className="font-bold text-purple-900 text-[11px]">
                          Tambah Master Program Pelatihan Baru
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <input
                            type="text"
                            placeholder="Kode (TRN-XX)"
                            value={inlineTrnCode}
                            onChange={(e) => setInlineTrnCode(e.target.value)}
                            className="w-24 rounded-lg border border-purple-200 bg-white px-2 py-1.5 font-mono"
                          />
                          <input
                            type="text"
                            placeholder="Judul program baru..."
                            value={inlineTrnTitle}
                            onChange={(e) => setInlineTrnTitle(e.target.value)}
                            className="flex-1 min-w-[140px] rounded-lg border border-purple-200 bg-white px-2.5 py-1.5"
                          />
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <select
                            value={inlineTrnMethod}
                            onChange={(e) =>
                              setInlineTrnMethod(e.target.value as TrainingMethod)
                            }
                            className="rounded-lg border border-purple-200 bg-white px-2 py-1"
                          >
                            <option value="Offline">Offline</option>
                            <option value="Online">Online</option>
                            <option value="Hybrid">Hybrid</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => {
                              const res = addMasterTrainingName(
                                inlineTrnCode.trim() ||
                                `TRN-${String(trainingNames.length + 1).padStart(2, "0")}`,
                                inlineTrnTitle.trim(),
                                inlineTrnMethod
                              );
                              if (res.ok && res.data) {
                                setTrainingNameId(res.data.id);
                                setInlineTrnCode("");
                                setInlineTrnTitle("");
                                setInlineTrnOpen(false);
                                showModuleNotice(
                                  "success",
                                  `Program "${res.data.trainingCode} — ${res.data.trainingTitle}" ditambahkan & dipilih.`
                                );
                              } else {
                                showModuleNotice(
                                  "error",
                                  res.error || "Gagal menambah Master Program Pelatihan."
                                );
                              }
                            }}
                            className="px-3 py-1 rounded-lg bg-purple-600 hover:bg-purple-700 text-white font-semibold"
                          >
                            Simpan &amp; Pilih
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                      PIC
                    </label>
                    <select
                      value={ownerTrainerId}
                      onChange={(e) => setOwnerTrainerId(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    >
                      {picUsers.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.fullName}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Judul Modul
                  </label>
                  <input
                    type="text"
                    placeholder="Contoh: Modul Standarisasi Instalasi FTTH & Fast Connector"
                    value={moduleTitle}
                    onChange={(e) => setModuleTitle(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Ringkasan Silabus
                  </label>
                  <textarea
                    rows={3}
                    placeholder="Uraikan kompetensi utama, perangkat kerja, dan target teknis modul..."
                    value={syllabusSummary}
                    onChange={(e) => setSyllabusSummary(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Learning Objectives (Tujuan Pembelajaran)
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Kompetensi terukur yang dikuasai peserta setelah menyelesaikan modul..."
                    value={learningObjectives}
                    onChange={(e) => setLearningObjectives(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                      Kategori
                    </label>
                    <input
                      type="text"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                      Level
                    </label>
                    <select
                      value={level}
                      onChange={(e) => setLevel(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs bg-white"
                    >
                      <option value="Basic">Basic</option>
                      <option value="Intermediate">Intermediate</option>
                      <option value="Advanced">Advanced</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                      Passing Grade
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={passingGrade}
                      onChange={(e) => setPassingGrade(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-sm font-bold"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                      Jam Standar
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={standardHours}
                      onChange={(e) => setStandardHours(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-sm font-bold"
                      required
                    />
                  </div>
                </div>

                {modules.filter((m) => m.id !== editingModId).length > 0 && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                      Prasyarat Modul Sebelumnya (Opsional)
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {modules
                        .filter((m) => m.id !== editingModId && m.verificationStatus !== "Archived")
                        .map((m) => {
                          const checked = prerequisiteModuleIds.includes(m.id);
                          return (
                            <button
                              type="button"
                              key={m.id}
                              onClick={() => togglePrereqModule(m.id)}
                              className={`px-2.5 py-1 text-[11px] font-semibold border transition ${checked
                                ? "bg-blue-600 text-white border-blue-600"
                                : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                                }`}
                            >
                              {m.moduleCode}
                            </button>
                          );
                        })}
                    </div>
                  </div>
                )}

                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-600" />
                  Modul dengan status Approved otomatis dapat dipilih pada Penjadwalan Batch, Data Peserta, dan Quiz Arena.
                </div>
              </div>

              <div className="mt-3 flex shrink-0 items-center justify-end gap-2 border-t border-slate-200 pt-3">
                <button
                  type="button"
                  onClick={() => setModModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                >
                  Simpan Modul
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}

      {/* Modal Alasan Reject Modul */}
      {rejectModalMod && (
        <ModalPortal
          onClose={() => setRejectModalMod(null)}
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmReject}
            className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-rose-200 space-y-4"
          >
            <h3 className="text-base font-bold text-rose-900">
              Tolak Modul {rejectModalMod.moduleCode}
            </h3>
            <p className="text-xs text-slate-600">
              Berikan catatan revisi agar Trainer dapat memperbaiki dan mengajukan ulang modul ini.
            </p>
            <textarea
              rows={3}
              required
              value={rejectionNoteInput}
              onChange={(e) => setRejectionNoteInput(e.target.value)}
              placeholder="Contoh: Mohon lengkapi sub-materi praktik dan rubrik evaluasi esai..."
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectModalMod(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
              >
                Konfirmasi Reject
              </button>
            </div>
          </form>
        </ModalPortal>
      )}

      {historyModalOpen && (
        <ModuleTrainingHistoryModal
          open={historyModalOpen}
          mode={historyModalMode}
          initialRecord={editingHistoryRecord}
          modules={modules}
          defaultInstructorName={currentUser?.fullName || currentUser?.email || ""}
          sources={historySources}
          loadingSources={loadingHistorySources}
          onRefreshSources={loadHistorySources}
          onClose={() => setHistoryModalOpen(false)}
          onSaved={(saved) => {
            setModuleHistories((prev) => {
              const exists = prev.some((x) => x.id === saved.id);
              if (exists) return prev.map((x) => (x.id === saved.id ? saved : x));
              return [saved, ...prev];
            });
          }}
        />
      )}
    </div>
  );
}
