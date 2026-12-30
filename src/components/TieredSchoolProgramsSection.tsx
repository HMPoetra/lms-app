"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookOpen,
  Briefcase,
  CalendarClock,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Gamepad2,
  GraduationCap,
  Layers,
  Lock,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  SquarePen,
  Trash2,
  Unlock,
  UserPlus,
  Users,
  XCircle,
} from "lucide-react";
import { dispatchNavigationStart } from "@/components/LoadingIndicators";
import { formatInvitationSummary, formatOptionalMinutes } from "@/lib/lms-audience";
import {
  getApprovalBadgeMeta,
  resolveProgramApprovalStatus,
} from "@/lib/lms-approval";
import { useFeedback } from "@/context/FeedbackContext";
import {
  computeTieredProgramStats,
  ModuleQuizPackage,
  QuizCategory,
  TieredProgramSession,
  TieredSchoolProgram,
  TieredSessionCaseStudy,
  TieredSessionUnlockRule,
  useLMS,
} from "@/context/LMSContext";
import { ModalPortal } from "@/components/ui/ModalPortal";
import { DuplicateQuizModal } from "@/components/DuplicateQuizModal";

interface TieredSchoolProgramsSectionProps {
  canManage: boolean;
  onFeedback?: (type: "success" | "error", text: string) => void;
}

const UNLOCK_RULE_META: Record<
  TieredSessionUnlockRule,
  { label: string; badgeClass: string; desc: string }
> = {
  open: {
    label: "Terbuka Langsung",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
    desc: "Sesi langsung dapat diakses peserta tanpa prasyarat sesi sebelumnya.",
  },
  previous_session_completed: {
    label: "Berjenjang (Wajib Lulus Sesi Sebelumnya)",
    badgeClass: "bg-blue-50 text-blue-700 border-blue-200",
    desc: "Peserta harus menuntaskan sesi sebelumnya sesuai ketentuan Trainer sebelum masuk ke sesi berikutnya.",
  },
  scheduled_release: {
    label: "Rilis Berkala Terjadwal Trainer",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    desc: "Sesi dibuka bertahap sesuai jadwal periode rilis yang ditentukan Trainer.",
  },
};

export const TieredSchoolProgramsSection: React.FC<
  TieredSchoolProgramsSectionProps
> = ({ canManage, onFeedback }) => {
  const {
    currentUser,
    users,
    trainers,
    modules,
    quizPackages,
    caseTasks,
    tieredPrograms,
    jobLevels,
    addTieredProgram,
    updateTieredProgram,
    deleteTieredProgram,
    addTieredProgramSession,
    updateTieredProgramSession,
    deleteTieredProgramSession,
    reorderTieredProgramSessions,
    getUserName,
    submitForApproval,
    decideApproval,
  } = useLMS();
  const router = useRouter();
  const { notify: pushToast, confirm } = useFeedback();

  const navigateToProgramSettings = (
    programId: number,
    options?: { action?: "add-session"; sessionId?: string; hash?: string }
  ) => {
    const query = new URLSearchParams();
    if (options?.action) query.set("action", options.action);
    if (options?.sessionId) query.set("session", options.sessionId);
    const qs = query.toString();
    const hash = options?.hash ? `#${options.hash}` : "";
    const href = `/modules/future-leader/${programId}${qs ? `?${qs}` : ""}${hash}`;
    dispatchNavigationStart(href);
    router.push(href);
  };

  const emitNotice = (type: "success" | "error", text: string) => {
    if (onFeedback) {
      onFeedback(type, text);
    } else {
      pushToast({
        type,
        title: type === "error" ? "Operasi Gagal" : "Megavision Future Leader",
        message: text,
        category: "Megavision Future Leader",
      });
    }
  };

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [selectedProgramId, setSelectedProgramId] = useState<number | null>(null);

  // Program Create / Edit Modal State
  const [programModalOpen, setProgramModalOpen] = useState(false);
  const [editingProgramId, setEditingProgramId] = useState<number | null>(null);
  const [progCode, setProgCode] = useState("");
  const [progTitle, setProgTitle] = useState("");
  const [progDescription, setProgDescription] = useState("");
  const [progCategory, setProgCategory] = useState("Field Operations & Teknis");
  const [progTargetLevel, setProgTargetLevel] = useState("Berjenjang L1 → L3");
  const [progOwnerId, setProgOwnerId] = useState("");
  const [progStatus, setProgStatus] = useState<"Draft" | "Active" | "Archived">(
    "Active"
  );
  const [progAllowPeriodic, setProgAllowPeriodic] = useState(true);

  // Session Create / Edit Modal State
  const [sessionModalOpen, setSessionModalOpen] = useState(false);
  const [sessionTargetProgramId, setSessionTargetProgramId] = useState<number | null>(
    null
  );
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [sesTitle, setSesTitle] = useState("");
  const [sesDescription, setSesDescription] = useState("");
  const [sesPeriodLabel, setSesPeriodLabel] = useState("");
  const [sesEstimatedHours, setSesEstimatedHours] = useState<number>(16);
  const [sesStatus, setSesStatus] = useState<"Draft" | "Published" | "Archived">(
    "Published"
  );
  const [sesReleasedAt, setSesReleasedAt] = useState("");

  // Ketentuan dari Trainer
  const [provRequireModules, setProvRequireModules] = useState(true);
  const [provRequireQuizOrGames, setProvRequireQuizOrGames] = useState(true);
  const [provRequireCaseStudies, setProvRequireCaseStudies] = useState(true);
  const [provUnlockRule, setProvUnlockRule] =
    useState<TieredSessionUnlockRule>("previous_session_completed");
  const [provMinScore, setProvMinScore] = useState<string>("75");
  const [provNotes, setProvNotes] = useState("");

  // Selected items inside Session Modal
  const [sesModuleIds, setSesModuleIds] = useState<number[]>([]);
  const [sesQuizPkgIds, setSesQuizPkgIds] = useState<string[]>([]);
  const [sesCaseStudies, setSesCaseStudies] = useState<TieredSessionCaseStudy[]>([]);
  const [quizPickerFilter, setQuizPickerFilter] = useState<"ALL" | QuizCategory>(
    "ALL"
  );
  const [duplicateQuizSource, setDuplicateQuizSource] =
    useState<ModuleQuizPackage | null>(null);

  // Inline custom Case Study draft inside Session Modal
  const [csDraftTitle, setCsDraftTitle] = useState("");
  const [csDraftScenario, setCsDraftScenario] = useState("");
  const [csDraftDeliverables, setCsDraftDeliverables] = useState("");
  const [csDraftMandatory, setCsDraftMandatory] = useState(true);
  const [csDraftMinScore, setCsDraftMinScore] = useState<string>("75");

  const filteredPrograms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tieredPrograms.filter((prog) => {
      if (statusFilter !== "ALL" && prog.status !== statusFilter) return false;
      if (!q) return true;
      return (
        prog.programCode.toLowerCase().includes(q) ||
        prog.title.toLowerCase().includes(q) ||
        (prog.category || "").toLowerCase().includes(q) ||
        (prog.targetLevel || "").toLowerCase().includes(q)
      );
    });
  }, [tieredPrograms, searchQuery, statusFilter]);

  const activeProgram: TieredSchoolProgram | null = useMemo(() => {
    if (filteredPrograms.length === 0) return null;
    if (selectedProgramId !== null) {
      const found = filteredPrograms.find((p) => p.id === selectedProgramId);
      if (found) return found;
    }
    return filteredPrograms[0];
  }, [filteredPrograms, selectedProgramId]);

  const picUsers = useMemo(() => {
    const rank = (role: string) =>
      role === "kepala_admin" ? 0 : role === "admin" ? 1 : role === "trainer" ? 2 : 9;
    return users
      .filter(
        (u) =>
          (u.isActive !== false &&
            (u.role === "kepala_admin" || u.role === "admin" || u.role === "trainer")) ||
          (progOwnerId && u.id === progOwnerId)
      )
      .sort((a, b) => rank(a.role) - rank(b.role) || a.fullName.localeCompare(b.fullName, "id"));
  }, [users, progOwnerId]);

  const openCreateProgramModal = () => {
    const nextIdx = tieredPrograms.length + 1;
    setEditingProgramId(null);
    setProgCode(`PSB-OPS-0${nextIdx}`);
    setProgTitle("");
    setProgDescription("");
    setProgCategory("Field Operations & Teknis");
    setProgTargetLevel("Berjenjang L1 â†’ L3");
    setProgOwnerId(currentUser.id || trainers[0]?.id || "");
    setProgStatus("Active");
    setProgAllowPeriodic(true);
    setProgramModalOpen(true);
  };

  const openEditProgramModal = (prog: TieredSchoolProgram) => {
    setEditingProgramId(prog.id);
    setProgCode(prog.programCode);
    setProgTitle(prog.title);
    setProgDescription(prog.description);
    setProgCategory(prog.category || "Field Operations & Teknis");
    setProgTargetLevel(prog.targetLevel || "Berjenjang L1 â†’ L3");
    setProgOwnerId(prog.ownerTrainerId);
    setProgStatus(prog.status);
    setProgAllowPeriodic(prog.allowPeriodicSessionAdd !== false);
    setProgramModalOpen(true);
  };

  const handleSaveProgram = (e: React.FormEvent) => {
    e.preventDefault();
    if (editingProgramId !== null) {
      const res = updateTieredProgram(editingProgramId, {
        programCode: progCode,
        title: progTitle,
        description: progDescription,
        category: progCategory,
        targetLevel: progTargetLevel,
        ownerTrainerId: progOwnerId,
        status: progStatus,
        allowPeriodicSessionAdd: progAllowPeriodic,
      });
      if (res.ok) {
        setProgramModalOpen(false);
        emitNotice("success", "Informasi Megavision Future Leader berhasil diperbarui.");
      } else if (res.error) {
        emitNotice("error", res.error);
      }
      return;
    }

    const res = addTieredProgram({
      programCode: progCode,
      title: progTitle,
      description: progDescription,
      category: progCategory,
      targetLevel: progTargetLevel,
      ownerTrainerId: progOwnerId || currentUser.id,
      status: progStatus,
      allowPeriodicSessionAdd: progAllowPeriodic,
      sessions: [],
      createdBy: currentUser.id,
    });
    if (res.ok && res.data) {
      setProgramModalOpen(false);
      setSelectedProgramId(res.data.id);
      emitNotice(
        "success",
        `Program "${res.data.title}" dibuat. Mengalihkan ke halaman manajemen sesi & silabus...`
      );
      navigateToProgramSettings(res.data.id, { action: "add-session" });
    } else if (res.error) {
      emitNotice("error", res.error);
    }
  };

  const handleDeleteProgram = async (prog: TieredSchoolProgram) => {
    const ok = await confirm({
      title: `Hapus Program ${prog.programCode}?`,
      message: `Program "${prog.title}" beserta ${prog.sessions.length} sesinya akan dihapus dari daftar.`,
      confirmLabel: "Ya, Hapus Program",
      variant: "danger",
    });
    if (!ok) return;
    const res = deleteTieredProgram(prog.id);
    if (res.ok) {
      if (selectedProgramId === prog.id) setSelectedProgramId(null);
      emitNotice("success", `Program ${prog.programCode} berhasil dihapus.`);
    } else if (res.error) {
      emitNotice("error", res.error);
    }
  };

  const resetCaseDraft = () => {
    setCsDraftTitle("");
    setCsDraftScenario("");
    setCsDraftDeliverables("");
    setCsDraftMandatory(true);
    setCsDraftMinScore("75");
  };

  const openAddSessionModal = (prog: TieredSchoolProgram) => {
    const nextNumber = (prog.sessions?.length || 0) + 1;
    setSessionTargetProgramId(prog.id);
    setEditingSessionId(null);
    setSesTitle(`Sesi ${nextNumber}: `);
    setSesDescription("");
    setSesPeriodLabel(`Periode ${nextNumber} • Rilis Berkala`);
    setSesEstimatedHours(16);
    setSesStatus("Published");
    setSesReleasedAt(new Date().toISOString().slice(0, 10));
    setProvRequireModules(true);
    setProvRequireQuizOrGames(true);
    setProvRequireCaseStudies(true);
    setProvUnlockRule(nextNumber === 1 ? "open" : "previous_session_completed");
    setProvMinScore("75");
    setProvNotes("");
    setSesModuleIds([]);
    setSesQuizPkgIds([]);
    setSesCaseStudies([]);
    setQuizPickerFilter("ALL");
    resetCaseDraft();
    setSessionModalOpen(true);
  };

  const openEditSessionModal = (
    prog: TieredSchoolProgram,
    ses: TieredProgramSession
  ) => {
    setSessionTargetProgramId(prog.id);
    setEditingSessionId(ses.id);
    setSesTitle(ses.title);
    setSesDescription(ses.description || "");
    setSesPeriodLabel(ses.provisions?.releasePeriodLabel || "");
    setSesEstimatedHours(ses.estimatedHours || 16);
    setSesStatus(ses.status);
    setSesReleasedAt(ses.releasedAt || new Date().toISOString().slice(0, 10));
    setProvRequireModules(ses.provisions?.requireModules ?? true);
    setProvRequireQuizOrGames(ses.provisions?.requireQuizOrGames ?? true);
    setProvRequireCaseStudies(ses.provisions?.requireCaseStudies ?? true);
    setProvUnlockRule(ses.provisions?.unlockRule || "open");
    setProvMinScore(
      ses.provisions?.minimumScore !== undefined
        ? String(ses.provisions.minimumScore)
        : "75"
    );
    setProvNotes(ses.provisions?.trainerNotes || "");
    setSesModuleIds(ses.moduleIds || []);
    setSesQuizPkgIds(ses.quizPackageIds || []);
    setSesCaseStudies(ses.caseStudies || []);
    setQuizPickerFilter("ALL");
    resetCaseDraft();
    setSessionModalOpen(true);
  };

  const toggleSessionModule = (modId: number) => {
    setSesModuleIds((prev) =>
      prev.includes(modId) ? prev.filter((id) => id !== modId) : [...prev, modId]
    );
  };

  const toggleSessionQuizPkg = (pkgId: string) => {
    setSesQuizPkgIds((prev) =>
      prev.includes(pkgId) ? prev.filter((id) => id !== pkgId) : [...prev, pkgId]
    );
  };

  const handleAttachBankCaseTask = (taskId: number) => {
    const task = caseTasks.find((t) => t.id === taskId);
    if (!task) return;
    if (sesCaseStudies.some((cs) => cs.sourceCaseTaskId === task.id)) {
      emitNotice("error", `Studi kasus "${task.title}" sudah ada di sesi ini.`);
      return;
    }
    setSesCaseStudies((prev) => [
      ...prev,
      {
        id: `cs-bank-${task.id}-${Date.now()}`,
        sourceCaseTaskId: task.id,
        title: task.title,
        scenario: task.scenario,
        deliverables: [...(task.deliverables || [])],
        isMandatory: true,
        passingScore: Number(provMinScore) || 75,
      },
    ]);
  };

  const handleAddCustomCaseStudy = () => {
    if (!csDraftTitle.trim() || !csDraftScenario.trim()) {
      emitNotice("error", "Judul dan skenario studi kasus wajib diisi.");
      return;
    }
    const deliverablesList = csDraftDeliverables
      .split(/\n|;/)
      .map((line) => line.trim())
      .filter(Boolean);
    setSesCaseStudies((prev) => [
      ...prev,
      {
        id: `cs-custom-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        title: csDraftTitle.trim(),
        scenario: csDraftScenario.trim(),
        deliverables: deliverablesList,
        isMandatory: csDraftMandatory,
        passingScore: csDraftMinScore ? Number(csDraftMinScore) : undefined,
      },
    ]);
    resetCaseDraft();
  };

  const handleSaveSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sessionTargetProgramId === null) return;

    const payload = {
      title: sesTitle,
      description: sesDescription.trim() || undefined,
      estimatedHours: Math.max(1, Number(sesEstimatedHours) || 8),
      status: sesStatus,
      releasedAt: sesReleasedAt || undefined,
      moduleIds: sesModuleIds,
      quizPackageIds: sesQuizPkgIds,
      caseStudies: sesCaseStudies,
      provisions: {
        requireModules: provRequireModules,
        requireQuizOrGames: provRequireQuizOrGames,
        requireCaseStudies: provRequireCaseStudies,
        unlockRule: provUnlockRule,
        minimumScore: provMinScore.trim() ? Number(provMinScore) : undefined,
        releasePeriodLabel: sesPeriodLabel.trim() || undefined,
        trainerNotes: provNotes.trim() || undefined,
      },
    };

    if (editingSessionId) {
      const res = updateTieredProgramSession(
        sessionTargetProgramId,
        editingSessionId,
        payload
      );
      if (res.ok) {
        setSessionModalOpen(false);
        emitNotice("success", `Perubahan pada "${sesTitle}" berhasil disimpan.`);
      } else if (res.error) {
        emitNotice("error", res.error);
      }
      return;
    }

    const res = addTieredProgramSession(sessionTargetProgramId, payload);
    if (res.ok && res.data) {
      setSessionModalOpen(false);
      setSelectedProgramId(sessionTargetProgramId);
      emitNotice(
        "success",
        `Sesi #${res.data.sessionNumber} "${res.data.title}" berhasil ditambahkan secara berkala.`
      );
    } else if (res.error) {
      emitNotice("error", res.error);
    }
  };

  const handleDeleteSession = async (
    prog: TieredSchoolProgram,
    ses: TieredProgramSession
  ) => {
    const ok = await confirm({
      title: `Hapus Sesi #${ses.sessionNumber}?`,
      message: `Sesi "${ses.title}" akan dihapus dari program "${prog.title}". Urutan sesi berikutnya akan dirapikan otomatis.`,
      confirmLabel: "Ya, Hapus Sesi",
      variant: "danger",
    });
    if (!ok) return;
    const res = deleteTieredProgramSession(prog.id, ses.id);
    if (res.ok) {
      emitNotice("success", `Sesi "${ses.title}" dihapus.`);
    } else if (res.error) {
      emitNotice("error", res.error);
    }
  };

  const handleMoveSession = (
    prog: TieredSchoolProgram,
    index: number,
    direction: "up" | "down"
  ) => {
    const list = [...prog.sessions];
    const targetIdx = direction === "up" ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    const temp = list[index];
    list[index] = list[targetIdx];
    list[targetIdx] = temp;
    reorderTieredProgramSessions(
      prog.id,
      list.map((s) => s.id)
    );
  };

  // Sort quiz packages in session modal: packages linked to chosen modules first
  const sortedFilteredQuizPackages = useMemo(() => {
    const selectedSet = new Set(sesModuleIds);
    return [...quizPackages]
      .filter((pkg) => quizPickerFilter === "ALL" || pkg.category === quizPickerFilter)
      .sort((a, b) => {
        const aMatch = (a.linkedModuleIds || [a.moduleId]).some((id) =>
          selectedSet.has(id)
        )
          ? 0
          : 1;
        const bMatch = (b.linkedModuleIds || [b.moduleId]).some((id) =>
          selectedSet.has(id)
        )
          ? 0
          : 1;
        if (aMatch !== bMatch) return aMatch - bMatch;
        return a.title.localeCompare(b.title);
      });
  }, [quizPackages, quizPickerFilter, sesModuleIds]);

  const programBadge = (st: TieredSchoolProgram["status"]) => {
    if (st === "Active") return "bg-emerald-50 text-emerald-700 border-emerald-200";
    if (st === "Draft") return "bg-amber-50 text-amber-800 border-amber-200";
    return "bg-slate-100 text-slate-600 border-slate-200";
  };

  const sessionStatusBadge = (st: TieredProgramSession["status"]) => {
    if (st === "Published") return "bg-emerald-50 text-emerald-700 border-emerald-200";
    if (st === "Draft") return "bg-amber-50 text-amber-800 border-amber-200";
    return "bg-slate-100 text-slate-600 border-slate-200";
  };

  const quizCategoryBadge = (cat: QuizCategory) => {
    if (cat === "Games") return "bg-purple-50 text-purple-700 border-purple-200";
    if (cat === "Teka Teki Silang") return "bg-indigo-50 text-indigo-700 border-indigo-200";
    if (cat === "Tugas") return "bg-amber-50 text-amber-800 border-amber-200";
    if (cat === "Esay") return "bg-teal-50 text-teal-700 border-teal-200";
    return "bg-blue-50 text-blue-700 border-blue-200";
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
        <div className="space-y-1 min-w-0">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[11px] font-semibold">
            <GraduationCap className="w-3.5 h-3.5" />
            <span>Kurikulum Multi-Sesi &amp; Penambahan Berkala</span>
          </div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900">
            Megavision Future Leader
          </h2>
          <p className="text-xs text-slate-500 max-w-2xl">
            Susun kurikulum bertahap lebih dari 1 sesi yang bisa ditambahkan secara berkala. Setiap sesi dapat memuat{" "}
            <strong className="text-slate-700">Modul, Quiz/Games, dan Studi Kasus</strong> sesuai ketentuan Trainer.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari program..."
              className="pl-8 pr-3 py-2 rounded-xl border border-slate-200 text-xs bg-white w-44 sm:w-52 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium bg-white"
          >
            <option value="ALL">Semua Status ({tieredPrograms.length})</option>
            <option value="Active">Active</option>
            <option value="Draft">Draft</option>
            <option value="Archived">Archived</option>
          </select>

          {canManage && (
            <button
              type="button"
              onClick={openCreateProgramModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs transition"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Buat Program Megavision Future Leader</span>
            </button>
          )}
        </div>
      </div>

      {/* Program List Cards */}
      {filteredPrograms.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center space-y-3">
          <GraduationCap className="w-8 h-8 mx-auto text-slate-400" />
          <div className="text-sm font-bold text-slate-800">
            Belum Ada Program Megavision Future Leader
          </div>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Buat program Megavision Future Leader pertama untuk menyusun kurikulum multi-sesi beserta Modul, Quiz/Games, dan Studi Kasus per sesi.
          </p>
          {canManage && (
            <button
              type="button"
              onClick={openCreateProgramModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Buat Program Sekarang</span>
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredPrograms.map((prog) => {
              const stats = computeTieredProgramStats(prog, modules, quizPackages);
              const isSelected = activeProgram?.id === prog.id;

              return (
                <div
                  key={prog.id}
                  onClick={() => setSelectedProgramId(prog.id)}
                  className={`bg-white rounded-2xl border p-5 cursor-pointer transition flex flex-col justify-between space-y-4 ${isSelected
                    ? "border-blue-500 ring-2 ring-blue-500/15 shadow-sm"
                    : "border-slate-200/90 hover:border-slate-300 shadow-xs"
                    }`}
                >
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                          {prog.programCode}
                        </span>
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${getApprovalBadgeMeta(resolveProgramApprovalStatus(prog)).badgeClass
                            }`}
                        >
                          {getApprovalBadgeMeta(resolveProgramApprovalStatus(prog)).label}
                        </span>
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${programBadge(
                            prog.status
                          )}`}
                        >
                          {prog.status}
                        </span>
                        {prog.allowPeriodicSessionAdd && (
                          <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 inline-flex items-center gap-1">
                            <CalendarClock className="w-3 h-3 text-blue-600" />
                            Berkala Aktif
                          </span>
                        )}
                      </div>

                      {canManage && (
                        <div
                          className="flex items-center gap-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => openEditProgramModal(prog)}
                            className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-blue-50 text-slate-600 hover:text-blue-600"
                            title="Edit Info Program"
                          >
                            <SquarePen className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteProgram(prog)}
                            className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 text-slate-600 hover:text-rose-600"
                            title="Hapus Program"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    <div>
                      <h3 className="text-base font-bold text-slate-900 leading-snug">
                        {prog.title}
                      </h3>
                      <p className="text-xs text-slate-500 mt-1 line-clamp-2 leading-relaxed">
                        {prog.description}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                      <span>PIC: <strong className="text-slate-800">{getUserName(prog.ownerTrainerId)}</strong></span>
                      {prog.targetLevel && (
                        <span className="text-slate-400">• Target: {prog.targetLevel}</span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-indigo-700 bg-indigo-50/70 border border-indigo-200/70 rounded-lg px-2.5 py-1">
                      <Users className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate font-medium">
                        {formatInvitationSummary(prog.invitedAudience, jobLevels)}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-3 pt-2 border-t border-slate-100">
                    <div className="grid grid-cols-4 gap-2 text-center text-[11px]">
                      <div className="p-2 rounded-xl bg-slate-50 border border-slate-200/70">
                        <div className="text-slate-500 text-[10px]">Total Sesi</div>
                        <div className="font-bold text-slate-900 mt-0.5 tabular-nums">
                          {stats.sessionCount}
                        </div>
                      </div>
                      <div className="p-2 rounded-xl bg-slate-50 border border-slate-200/70">
                        <div className="text-slate-500 text-[10px]">Modul</div>
                        <div className="font-bold text-blue-700 mt-0.5 tabular-nums">
                          {stats.uniqueModuleIds.length}
                        </div>
                      </div>
                      <div className="p-2 rounded-xl bg-slate-50 border border-slate-200/70">
                        <div className="text-slate-500 text-[10px]">Quiz/Games</div>
                        <div className="font-bold text-purple-700 mt-0.5 tabular-nums">
                          {stats.totalQuizCount + stats.totalGamesCount}
                        </div>
                      </div>
                      <div className="p-2 rounded-xl bg-slate-50 border border-slate-200/70">
                        <div className="text-slate-500 text-[10px]">Studi Kasus</div>
                        <div className="font-bold text-amber-700 mt-0.5 tabular-nums">
                          {stats.totalCaseStudyCount}
                        </div>
                      </div>
                    </div>

                    <div
                      className="flex flex-wrap items-center justify-between gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Link
                        href={`/modules/future-leader/${prog.id}`}
                        onClick={() =>
                          dispatchNavigationStart(`/modules/future-leader/${prog.id}`)
                        }
                        className="flex-1 min-w-[140px] py-2 px-3 rounded-xl bg-slate-900 hover:bg-blue-600 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition"
                      >
                        <Settings2 className="w-3.5 h-3.5" />
                        <span>Pengaturan &amp; Silabus</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                      {canManage && prog.allowPeriodicSessionAdd && (
                        <button
                          type="button"
                          onClick={() =>
                            navigateToProgramSettings(prog.id, { action: "add-session" })
                          }
                          className="inline-flex items-center gap-1 py-2 px-3 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-semibold transition"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Tambah Sesi</span>
                        </button>
                      )}
                      {canManage && (
                        <Link
                          href={`/modules/future-leader/${prog.id}#mfl-audience-invite`}
                          onClick={() =>
                            dispatchNavigationStart(
                              `/modules/future-leader/${prog.id}#mfl-audience-invite`
                            )
                          }
                          className="inline-flex items-center gap-1 py-2 px-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-semibold transition"
                          title="Undang Peserta (Department / Job Level / Perorangan)"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>Undang</span>
                        </Link>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Active Selected Program Timeline & Sessions Builder */}
          {activeProgram && (
            <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-5 sm:p-6 space-y-6">
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 border-b border-slate-100 pb-5">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded-full bg-blue-600 text-white">
                      {activeProgram.programCode}
                    </span>
                    {(() => {
                      const apSt = resolveProgramApprovalStatus(activeProgram);
                      const apMeta = getApprovalBadgeMeta(apSt);
                      return (
                        <span
                          className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${apMeta.badgeClass}`}
                        >
                          {apMeta.label}
                        </span>
                      );
                    })()}
                    <span
                      className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${programBadge(
                        activeProgram.status
                      )}`}
                    >
                      {activeProgram.status}
                    </span>
                    <span className="text-xs text-slate-500">
                      Diperbarui: {activeProgram.updatedAt}
                    </span>
                  </div>
                  <h3 className="text-lg sm:text-xl font-bold text-slate-900">
                    {activeProgram.title}
                  </h3>
                  <p className="text-xs text-slate-600 max-w-3xl leading-relaxed">
                    {activeProgram.description}
                  </p>
                  {activeProgram.rejectionReason && (
                    <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                      <span className="font-semibold">Catatan Head Admin: </span>
                      {activeProgram.rejectionReason}
                    </div>
                  )}
                </div>

                {canManage && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {(resolveProgramApprovalStatus(activeProgram) === "Draft" ||
                      resolveProgramApprovalStatus(activeProgram) === "Revision Required" ||
                      resolveProgramApprovalStatus(activeProgram) === "Rejected") && (
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await submitForApproval({
                              entityType: "program",
                              entityId: activeProgram.id,
                            });
                            if (!res.ok) {
                              emitNotice("error", res.error || "Gagal mengajukan program ke Head Admin.");
                              return;
                            }
                            emitNotice("success", `Program "${activeProgram.title}" diajukan ke Head Admin.`);
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold transition"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>Ajukan Approval</span>
                        </button>
                      )}
                    {currentUser?.role === "kepala_admin" &&
                      resolveProgramApprovalStatus(activeProgram) !== "Approved" && (
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await decideApproval({
                              entityType: "program",
                              entityId: activeProgram.id,
                              toStatus: "Approved",
                            });
                            if (!res.ok) {
                              emitNotice("error", res.error || "Gagal menyetujui program.");
                              return;
                            }
                            emitNotice("success", `Program "${activeProgram.title}" disetujui (Approved).`);
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Approve Program</span>
                        </button>
                      )}
                    <Link
                      href={`/modules/future-leader/${activeProgram.id}#mfl-audience-invite`}
                      onClick={() =>
                        dispatchNavigationStart(
                          `/modules/future-leader/${activeProgram.id}#mfl-audience-invite`
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold transition"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Undang Peserta</span>
                    </Link>
                    <Link
                      href={`/modules/future-leader/${activeProgram.id}`}
                      onClick={() =>
                        dispatchNavigationStart(`/modules/future-leader/${activeProgram.id}`)
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition"
                    >
                      <Settings2 className="w-3.5 h-3.5" />
                      <span>Halaman Pengaturan Lengkap</span>
                    </Link>
                    <button
                      type="button"
                      onClick={() => openEditProgramModal(activeProgram)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition"
                    >
                      <SquarePen className="w-3.5 h-3.5" />
                      <span>Edit Info</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        navigateToProgramSettings(activeProgram.id, { action: "add-session" })
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs transition"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>
                        Tambah Sesi Berkala (Sesi #{activeProgram.sessions.length + 1})
                      </span>
                    </button>
                  </div>
                )}
              </div>

              {/* Sessions Timeline */}
              {activeProgram.sessions.length === 0 ? (
                <div className="p-8 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-center space-y-2.5">
                  <Layers className="w-7 h-7 mx-auto text-slate-400" />
                  <div className="text-sm font-bold text-slate-800">
                    Belum Ada Sesi di Program Ini
                  </div>
                  <p className="text-xs text-slate-500">
                    Buka halaman pengaturan sesi &amp; silabus untuk menambahkan Sesi #1 beserta daftar Modul, Quiz/Games, Audio/VN, Studi Kasus, dan jadwal otomatis.
                  </p>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() =>
                        navigateToProgramSettings(activeProgram.id, { action: "add-session" })
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Buat Sesi #1</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  {activeProgram.sessions.map((ses, idx) => {
                    const unlockMeta =
                      UNLOCK_RULE_META[ses.provisions?.unlockRule || "open"];
                    const sesModules = (ses.moduleIds || [])
                      .map((mid) => modules.find((m) => m.id === mid))
                      .filter((m): m is NonNullable<typeof m> => Boolean(m));
                    const sesPackages = (ses.quizPackageIds || [])
                      .map((pid) => quizPackages.find((p) => p.id === pid))
                      .filter((p): p is NonNullable<typeof p> => Boolean(p));
                    const sesCases = ses.caseStudies || [];

                    return (
                      <div
                        key={ses.id}
                        className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4 sm:p-5 space-y-4"
                      >
                        {/* Session Header */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200/80 pb-3.5">
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="px-2.5 py-0.5 rounded-full bg-slate-900 text-white text-[11px] font-bold tabular-nums">
                                Sesi #{ses.sessionNumber}
                              </span>
                              <span
                                className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${sessionStatusBadge(
                                  ses.status
                                )}`}
                              >
                                {ses.status}
                              </span>
                              {ses.provisions?.releasePeriodLabel && (
                                <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600">
                                  {ses.provisions.releasePeriodLabel}
                                </span>
                              )}
                              <span className="text-[11px] text-slate-500 inline-flex items-center gap-1 tabular-nums">
                                <Clock className="w-3 h-3" />
                                {ses.estimatedHours} Jam
                              </span>
                            </div>
                            <h4 className="text-sm sm:text-base font-bold text-slate-900">
                              {ses.title}
                            </h4>
                            {ses.description && (
                              <p className="text-xs text-slate-600 leading-relaxed">
                                {ses.description}
                              </p>
                            )}
                          </div>

                          {canManage && (
                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => handleMoveSession(activeProgram, idx, "up")}
                                className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-35 text-slate-600"
                                title="Geser Naik"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === activeProgram.sessions.length - 1}
                                onClick={() => handleMoveSession(activeProgram, idx, "down")}
                                className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-35 text-slate-600"
                                title="Geser Turun"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const nextSt =
                                    ses.status === "Published" ? "Draft" : "Published";
                                  const res = updateTieredProgramSession(
                                    activeProgram.id,
                                    ses.id,
                                    { status: nextSt }
                                  );
                                  if (!res.ok) {
                                    emitNotice(
                                      "error",
                                      res.error ||
                                      "Pastikan modul tertaut sudah berstatus Approved sebelum Publish."
                                    );
                                    return;
                                  }
                                  emitNotice(
                                    "success",
                                    `Sesi "${ses.title}" berhasil diubah menjadi ${nextSt}.`
                                  );
                                }}
                                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition ${ses.status === "Published"
                                  ? "bg-white border-slate-200 text-slate-700 hover:bg-slate-100"
                                  : "bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700"
                                  }`}
                              >
                                {ses.status === "Published" ? "Set Draft" : "Publish Sesi"}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  navigateToProgramSettings(activeProgram.id, {
                                    sessionId: ses.id,
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[11px] font-semibold transition"
                              >
                                <SquarePen className="w-3 h-3" />
                                <span>Atur Sesi &amp; Silabus</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteSession(activeProgram, ses)}
                                className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 text-slate-600 hover:text-rose-600"
                                title="Hapus Sesi"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Ketentuan Trainer Strip */}
                        <div className="bg-white rounded-xl p-3.5 border border-slate-200/80 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-slate-700 inline-flex items-center gap-1">
                                <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
                                Ketentuan Trainer:
                              </span>
                              <span
                                className={`text-[11px] font-medium px-2.5 py-0.5 rounded-full border inline-flex items-center gap-1 ${unlockMeta.badgeClass}`}
                              >
                                {ses.provisions?.unlockRule === "open" ? (
                                  <Unlock className="w-3 h-3" />
                                ) : (
                                  <Lock className="w-3 h-3" />
                                )}
                                {unlockMeta.label}
                              </span>
                              {ses.provisions?.minimumScore !== undefined && (
                                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 tabular-nums">
                                  Min. Skor Sesi: {ses.provisions.minimumScore}
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              <span
                                className={`px-2 py-0.5 rounded-md border font-medium ${ses.provisions?.requireModules !== false
                                  ? "bg-blue-50 border-blue-200 text-blue-700"
                                  : "bg-slate-100 border-slate-200 text-slate-400 line-through"
                                  }`}
                              >
                                Modul
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-md border font-medium ${ses.provisions?.requireQuizOrGames !== false
                                  ? "bg-purple-50 border-purple-200 text-purple-700"
                                  : "bg-slate-100 border-slate-200 text-slate-400 line-through"
                                  }`}
                              >
                                Quiz/Games
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-md border font-medium ${ses.provisions?.requireCaseStudies !== false
                                  ? "bg-amber-50 border-amber-200 text-amber-800"
                                  : "bg-slate-100 border-slate-200 text-slate-400 line-through"
                                  }`}
                              >
                                Studi Kasus
                              </span>
                            </div>
                          </div>

                          {ses.provisions?.trainerNotes && (
                            <p className="text-xs text-slate-600 bg-slate-50 rounded-lg px-3 py-2 border border-slate-200/70">
                              <strong className="text-slate-800">Catatan Ketentuan:</strong>{" "}
                              {ses.provisions.trainerNotes}
                            </p>
                          )}
                        </div>

                        {/* 3 Pillars Inside Each Session */}
                        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5 text-xs">
                          {/* Column 1: Modul */}
                          <div className="bg-white rounded-xl p-3.5 border border-slate-200/90 space-y-2.5">
                            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                              <span className="font-bold text-slate-800 inline-flex items-center gap-1.5">
                                <BookOpen className="w-3.5 h-3.5 text-blue-600" />
                                <span>Modul Sesi</span>
                              </span>
                              <span className="text-[11px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full tabular-nums">
                                {ses.provisions?.requireModules === false
                                  ? "Nonaktif"
                                  : `${sesModules.length} Modul`}
                              </span>
                            </div>

                            {ses.provisions?.requireModules === false ? (
                              <p className="text-[11px] text-slate-400 italic py-2">
                                Komponen Modul dinonaktifkan sesuai ketentuan Trainer pada sesi ini.
                              </p>
                            ) : sesModules.length === 0 ? (
                              <p className="text-[11px] text-slate-400 py-2">
                                Belum ada modul ditautkan.
                              </p>
                            ) : (
                              <div className="space-y-2">
                                {sesModules.map((mod) => (
                                  <Link
                                    key={mod.id}
                                    href={`/modules/${mod.id}`}
                                    className="block p-2.5 rounded-xl bg-slate-50/80 hover:bg-blue-50/70 border border-slate-200/80 hover:border-blue-200 transition group"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="font-mono text-[10px] font-bold text-blue-700">
                                        {mod.moduleCode}
                                      </span>
                                      <ExternalLink className="w-3 h-3 text-slate-400 group-hover:text-blue-600" />
                                    </div>
                                    <div className="font-semibold text-slate-900 mt-0.5 line-clamp-2">
                                      {mod.moduleTitle}
                                    </div>
                                    <div className="text-[10px] text-slate-500 mt-1">
                                      {mod.totalMaterials} Item • KKM {mod.passingGrade} •{" "}
                                      {mod.standardHours} Jam
                                    </div>
                                  </Link>
                                ))}
                              </div>
                            )}
                          </div>

                          {/* Column 2: Quiz & Games */}
                          <div className="bg-white rounded-xl p-3.5 border border-slate-200/90 space-y-2.5">
                            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                              <span className="font-bold text-slate-800 inline-flex items-center gap-1.5">
                                <Gamepad2 className="w-3.5 h-3.5 text-purple-600" />
                                <span>Quiz &amp; Games</span>
                              </span>
                              <span className="text-[11px] font-semibold text-purple-700 bg-purple-50 px-2 py-0.5 rounded-full tabular-nums">
                                {ses.provisions?.requireQuizOrGames === false
                                  ? "Nonaktif"
                                  : `${sesPackages.length} Paket`}
                              </span>
                            </div>

                            {ses.provisions?.requireQuizOrGames === false ? (
                              <p className="text-[11px] text-slate-400 italic py-2">
                                Quiz / Games dinonaktifkan sesuai ketentuan Trainer pada sesi ini.
                              </p>
                            ) : sesPackages.length === 0 ? (
                              <p className="text-[11px] text-slate-400 py-2">
                                Belum ada Quiz / Games dipilih.
                              </p>
                            ) : (
                              <div className="space-y-2">
                                {sesPackages.map((pkg) => (
                                  <div
                                    key={pkg.id}
                                    className="p-2.5 rounded-xl bg-slate-50/80 hover:bg-purple-50/60 border border-slate-200/80 hover:border-purple-200 transition group space-y-1.5"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span
                                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${quizCategoryBadge(
                                          pkg.category
                                        )}`}
                                      >
                                        {pkg.category}
                                      </span>
                                      <div className="inline-flex items-center gap-1">
                                        {canManage && (
                                          <button
                                            type="button"
                                            onClick={() => setDuplicateQuizSource(pkg)}
                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-[10px] font-bold text-indigo-700 transition"
                                            title="Duplikat kuis ini untuk dipakai pada sesi atau program berbeda"
                                          >
                                            <Copy className="w-2.5 h-2.5" />
                                            <span>Duplikat</span>
                                          </button>
                                        )}
                                        <Link
                                          href={`/quiz/${pkg.id}`}
                                          className="p-1 rounded-md text-slate-400 hover:text-purple-600"
                                          title="Buka Kelola Quiz"
                                        >
                                          <ExternalLink className="w-3 h-3" />
                                        </Link>
                                      </div>
                                    </div>
                                    <Link href={`/quiz/${pkg.id}`} className="block">
                                      <div className="font-semibold text-slate-900 line-clamp-2 group-hover:text-purple-800">
                                        {pkg.title}
                                      </div>
                                      <div className="text-[10px] text-slate-500 mt-0.5">
                                        {[
                                          `KKM ${pkg.passingGrade}%`,
                                          formatOptionalMinutes(pkg.estimatedMinutes, "lower"),
                                        ]
                                          .filter(Boolean)
                                          .join(" • ")}
                                      </div>
                                    </Link>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>

                          {/* Column 3: Studi Kasus */}
                          <div className="bg-white rounded-xl p-3.5 border border-slate-200/90 space-y-2.5">
                            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                              <span className="font-bold text-slate-800 inline-flex items-center gap-1.5">
                                <Briefcase className="w-3.5 h-3.5 text-amber-600" />
                                <span>Studi Kasus Sesi</span>
                              </span>
                              <span className="text-[11px] font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-full tabular-nums">
                                {ses.provisions?.requireCaseStudies === false
                                  ? "Nonaktif"
                                  : `${sesCases.length} Kasus`}
                              </span>
                            </div>

                            {ses.provisions?.requireCaseStudies === false ? (
                              <p className="text-[11px] text-slate-400 italic py-2">
                                Studi Kasus dinonaktifkan sesuai ketentuan Trainer pada sesi ini.
                              </p>
                            ) : sesCases.length === 0 ? (
                              <p className="text-[11px] text-slate-400 py-2">
                                Belum ada Studi Kasus dilampirkan.
                              </p>
                            ) : (
                              <div className="space-y-2">
                                {sesCases.map((cs) => (
                                  <div
                                    key={cs.id}
                                    className="p-2.5 rounded-xl bg-amber-50/40 border border-amber-200/70 space-y-1.5"
                                  >
                                    <div className="flex items-center justify-between gap-1.5">
                                      <span
                                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${cs.isMandatory
                                          ? "bg-amber-100 text-amber-900 border-amber-200"
                                          : "bg-slate-100 text-slate-600 border-slate-200"
                                          }`}
                                      >
                                        {cs.isMandatory ? "Wajib" : "Opsional"}
                                      </span>
                                      {cs.passingScore !== undefined && (
                                        <span className="text-[10px] font-semibold text-slate-500">
                                          Min {cs.passingScore}
                                        </span>
                                      )}
                                    </div>
                                    <div className="font-semibold text-slate-900 leading-snug">
                                      {cs.title}
                                    </div>
                                    <p className="text-[11px] text-slate-600 line-clamp-2 leading-relaxed">
                                      {cs.scenario}
                                    </p>
                                    {cs.deliverables && cs.deliverables.length > 0 && (
                                      <div className="text-[10px] text-slate-500">
                                        Output: {cs.deliverables.length} deliverables
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {/* Periodic Session Add Dropzone */}
                  {canManage && activeProgram.allowPeriodicSessionAdd && (
                    <button
                      type="button"
                      onClick={() =>
                        navigateToProgramSettings(activeProgram.id, { action: "add-session" })
                      }
                      className="w-full p-4 rounded-2xl border-2 border-dashed border-blue-200 hover:border-blue-400 bg-blue-50/40 hover:bg-blue-50/80 text-blue-700 text-xs font-semibold flex items-center justify-center gap-2 transition"
                    >
                      <Plus className="w-4 h-4" />
                      <span>
                        Tambahkan Sesi Baru Secara Berkala (Sesi #{activeProgram.sessions.length + 1})
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Modal Create / Edit Megavision Future Leader */}
      {programModalOpen && (
        <ModalPortal
          scrollInContent
          onClose={() => setProgramModalOpen(false)}
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl max-w-xl w-full max-h-[90dvh] overflow-y-auto p-5 sm:p-6 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base sm:text-lg font-bold text-slate-900">
                {editingProgramId !== null
                  ? "Edit Program Megavision Future Leader"
                  : "Buat Program Megavision Future Leader"}
              </h3>
              <button
                type="button"
                onClick={() => setProgramModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProgram} className="space-y-4 mt-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Kode Program
                  </label>
                  <input
                    type="text"
                    required
                    value={progCode}
                    onChange={(e) => setProgCode(e.target.value)}
                    placeholder="Contoh: PSB-FTTH-2026"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-mono bg-slate-50 focus:bg-white focus:border-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Status Program
                  </label>
                  <select
                    value={progStatus}
                    onChange={(e) =>
                      setProgStatus(
                        e.target.value as "Draft" | "Active" | "Archived"
                      )
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white"
                  >
                    <option value="Active">Active</option>
                    <option value="Draft">Draft</option>
                    <option value="Archived">Archived</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nama Program Megavision Future Leader
                </label>
                <input
                  type="text"
                  required
                  value={progTitle}
                  onChange={(e) => setProgTitle(e.target.value)}
                  placeholder="Contoh: Megavision Future Leader Teknisi FTTH Level 1 - Level 3"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-blue-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Deskripsi &amp; Tujuan Penjenjangan
                </label>
                <textarea
                  rows={3}
                  value={progDescription}
                  onChange={(e) => setProgDescription(e.target.value)}
                  placeholder="Jelaskan alur tahap pembelajaran bertingkat dan bagaimana sesi ditambahkan secara berkala..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-blue-500 outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Kategori
                  </label>
                  <input
                    type="text"
                    value={progCategory}
                    onChange={(e) => setProgCategory(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Target Jenjang
                  </label>
                  <input
                    type="text"
                    value={progTargetLevel}
                    onChange={(e) => setProgTargetLevel(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    PIC
                  </label>
                  <select
                    value={progOwnerId}
                    onChange={(e) => setProgOwnerId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white"
                  >
                    {picUsers.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.fullName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-blue-50/70 border border-blue-200/80 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={progAllowPeriodic}
                  onChange={(e) => setProgAllowPeriodic(e.target.checked)}
                  className="mt-0.5 rounded"
                />
                <span>
                  <strong className="text-slate-900 block">
                    Izinkan Penambahan Sesi Berkala
                  </strong>
                  Trainer dapat terus menambahkan Sesi baru (Sesi #2, #3, dst.) seiring perkembangan batch berjalan.
                </span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setProgramModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                >
                  {editingProgramId !== null ? "Simpan Program" : "Buat & Lanjut Tambah Sesi"}
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}

      {/* Modal Create / Edit Session Builder */}
      {sessionModalOpen && (
        <ModalPortal
          scrollInContent
          onClose={() => setSessionModalOpen(false)}
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[90dvh] overflow-y-auto p-5 sm:p-6 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900">
                  {editingSessionId
                    ? "Atur Sesi, Komponen & Ketentuan Trainer"
                    : "Tambah Sesi Baru Secara Berkala"}
                </h3>
                <p className="text-xs text-slate-500">
                  Tentukan ketentuan Trainer serta pilih Modul, Quiz/Games, dan Studi Kasus untuk sesi ini.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSessionModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveSession} className="space-y-5 mt-4">
              {/* 1. Identitas Sesi */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-3.5">
                <div className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                  1. Informasi &amp; Periode Sesi
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Judul Sesi
                    </label>
                    <input
                      type="text"
                      required
                      value={sesTitle}
                      onChange={(e) => setSesTitle(e.target.value)}
                      placeholder="Contoh: Sesi 2: Provisioning ONT & Digital FAB"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:border-blue-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Label Periode / Rilis Berkala
                    </label>
                    <input
                      type="text"
                      value={sesPeriodLabel}
                      onChange={(e) => setSesPeriodLabel(e.target.value)}
                      placeholder="Contoh: Periode 2 • Minggu Ke-3"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:border-blue-500 outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Status Rilis Sesi
                    </label>
                    <select
                      value={sesStatus}
                      onChange={(e) =>
                        setSesStatus(
                          e.target.value as "Draft" | "Published" | "Archived"
                        )
                      }
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white"
                    >
                      <option value="Published">Published (Aktif)</option>
                      <option value="Draft">Draft (Disiapkan Berkala)</option>
                      <option value="Archived">Archived</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Estimasi Durasi (Jam)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={sesEstimatedHours}
                      onChange={(e) => setSesEstimatedHours(Number(e.target.value))}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Tanggal Rilis Sesi
                    </label>
                    <input
                      type="date"
                      value={sesReleasedAt}
                      onChange={(e) => setSesReleasedAt(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Deskripsi Target Pembelajaran Sesi
                  </label>
                  <textarea
                    rows={2}
                    value={sesDescription}
                    onChange={(e) => setSesDescription(e.target.value)}
                    placeholder="Target kompetensi khusus yang dicapai peserta pada tahap sesi ini..."
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:border-blue-500 outline-none"
                  />
                </div>
              </div>

              {/* 2. Ketentuan dari Trainer */}
              <div className="p-4 rounded-xl bg-blue-50/50 border border-blue-200/80 space-y-3.5">
                <div className="text-xs font-bold text-slate-800 uppercase tracking-wide flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-blue-600" />
                  <span>2. Ketentuan dari Trainer Untuk Sesi Ini</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                  <label className="flex items-center gap-2 p-2.5 rounded-xl bg-white border border-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={provRequireModules}
                      onChange={(e) => setProvRequireModules(e.target.checked)}
                    />
                    <span className="font-semibold text-slate-800">
                      Sertakan Modul
                    </span>
                  </label>
                  <label className="flex items-center gap-2 p-2.5 rounded-xl bg-white border border-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={provRequireQuizOrGames}
                      onChange={(e) => setProvRequireQuizOrGames(e.target.checked)}
                    />
                    <span className="font-semibold text-slate-800">
                      Sertakan Quiz / Games
                    </span>
                  </label>
                  <label className="flex items-center gap-2 p-2.5 rounded-xl bg-white border border-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={provRequireCaseStudies}
                      onChange={(e) => setProvRequireCaseStudies(e.target.checked)}
                    />
                    <span className="font-semibold text-slate-800">
                      Sertakan Studi Kasus
                    </span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Aturan Akses Penjenjangan
                    </label>
                    <select
                      value={provUnlockRule}
                      onChange={(e) =>
                        setProvUnlockRule(e.target.value as TieredSessionUnlockRule)
                      }
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white"
                    >
                      <option value="open">Terbuka Langsung</option>
                      <option value="previous_session_completed">
                        Wajib Lulus Sesi Sebelumnya
                      </option>
                      <option value="scheduled_release">
                        Rilis Berkala Terjadwal Trainer
                      </option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      KKM / Skor Minimal Sesi (Opsional)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={provMinScore}
                      onChange={(e) => setProvMinScore(e.target.value)}
                      placeholder="75"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Ketentuan / Instruksi Khusus Trainer
                  </label>
                  <textarea
                    rows={2}
                    value={provNotes}
                    onChange={(e) => setProvNotes(e.target.value)}
                    placeholder="Contoh: Peserta wajib mengerjakan studi kasus berpasangan dan mencapai minimal skor Games 80."
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:border-blue-500 outline-none"
                  />
                </div>
              </div>

              {/* 3. Pilih Modul Sesi */}
              {provRequireModules && (
                <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <BookOpen className="w-4 h-4 text-blue-600" />
                      <span>3. Pilih Modul Dalam Sesi Ini ({sesModuleIds.length} dipilih)</span>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                    {modules
                      .filter((m) => m.verificationStatus !== "Archived")
                      .map((m) => {
                        const checked = sesModuleIds.includes(m.id);
                        return (
                          <button
                            type="button"
                            key={m.id}
                            onClick={() => toggleSessionModule(m.id)}
                            className={`text-left p-2.5 rounded-xl border text-xs transition flex items-start gap-2 ${checked
                              ? "bg-blue-50 border-blue-500 text-slate-900"
                              : "bg-slate-50/70 border-slate-200 text-slate-700 hover:bg-slate-100"
                              }`}
                          >
                            <CheckCircle2
                              className={`w-4 h-4 shrink-0 mt-0.5 ${checked ? "text-blue-600" : "text-slate-300"
                                }`}
                            />
                            <div className="min-w-0">
                              <div className="font-mono text-[10px] font-bold text-blue-700">
                                {m.moduleCode} â€¢ {m.standardHours} Jam
                              </div>
                              <div className="font-semibold line-clamp-1">
                                {m.moduleTitle}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                  </div>
                </div>
              )}

              {/* 4. Pilih Quiz / Games Sesi */}
              {provRequireQuizOrGames && (
                <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <Gamepad2 className="w-4 h-4 text-purple-600" />
                      <span>
                        4. Pilih Quiz / Games Sesi ({sesQuizPkgIds.length} dipilih)
                      </span>
                    </div>
                    <select
                      value={quizPickerFilter}
                      onChange={(e) =>
                        setQuizPickerFilter(e.target.value as "ALL" | QuizCategory)
                      }
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] bg-slate-50"
                    >
                      <option value="ALL">Semua Kategori</option>
                      <option value="Pilihan Ganda">Pilihan Ganda</option>
                      <option value="Games">Games</option>
                      <option value="Teka Teki Silang">Teka Teki Silang</option>
                      <option value="Esay">Esay</option>
                      <option value="Tugas">Tugas</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                    {sortedFilteredQuizPackages.map((pkg) => {
                      const checked = sesQuizPkgIds.includes(pkg.id);
                      return (
                        <button
                          type="button"
                          key={pkg.id}
                          onClick={() => toggleSessionQuizPkg(pkg.id)}
                          className={`text-left p-2.5 rounded-xl border text-xs transition flex items-start gap-2 ${checked
                            ? "bg-purple-50 border-purple-500 text-slate-900"
                            : "bg-slate-50/70 border-slate-200 text-slate-700 hover:bg-slate-100"
                            }`}
                        >
                          <CheckCircle2
                            className={`w-4 h-4 shrink-0 mt-0.5 ${checked ? "text-purple-600" : "text-slate-300"
                              }`}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-1">
                              <span
                                className={`text-[10px] font-semibold px-1.5 py-0.2 rounded-full border ${quizCategoryBadge(
                                  pkg.category
                                )}`}
                              >
                                {pkg.category}
                              </span>
                              <span className="text-[10px] text-slate-500">
                                KKM {pkg.passingGrade}
                              </span>
                            </div>
                            <div className="font-semibold line-clamp-1 mt-0.5">
                              {pkg.title}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 5. Studi Kasus Sesi */}
              {provRequireCaseStudies && (
                <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <Briefcase className="w-4 h-4 text-amber-600" />
                      <span>
                        5. Studi Kasus Dalam Sesi ({sesCaseStudies.length} kasus)
                      </span>
                    </div>
                  </div>

                  {/* Quick attach from CaseStudyTask bank */}
                  {caseTasks.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-semibold text-slate-600">
                        Ambil Cepat dari Bank Studi Kasus:
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {caseTasks.map((task) => (
                          <button
                            type="button"
                            key={task.id}
                            onClick={() => handleAttachBankCaseTask(task.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-[11px] font-medium transition"
                          >
                            <Plus className="w-3 h-3" />
                            <span className="truncate max-w-[240px]">{task.title}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Inline custom case study builder */}
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2.5 text-xs">
                    <div className="font-semibold text-slate-800">
                      + Tambah Studi Kasus Khusus Sesi Ini
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <input
                        type="text"
                        value={csDraftTitle}
                        onChange={(e) => setCsDraftTitle(e.target.value)}
                        placeholder="Judul Studi Kasus..."
                        className="sm:col-span-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={csDraftMinScore}
                          onChange={(e) => setCsDraftMinScore(e.target.value)}
                          placeholder="KKM"
                          className="w-20 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
                        />
                        <label className="inline-flex items-center gap-1 text-[11px] text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={csDraftMandatory}
                            onChange={(e) => setCsDraftMandatory(e.target.checked)}
                          />
                          Wajib
                        </label>
                      </div>
                    </div>
                    <textarea
                      rows={2}
                      value={csDraftScenario}
                      onChange={(e) => setCsDraftScenario(e.target.value)}
                      placeholder="Skenario / studi kasus lapangan yang harus dianalisa peserta..."
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={csDraftDeliverables}
                        onChange={(e) => setCsDraftDeliverables(e.target.value)}
                        placeholder="Output / Deliverables (pisahkan dengan ; )"
                        className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={handleAddCustomCaseStudy}
                        className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1 shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Masukkan ke Sesi</span>
                      </button>
                    </div>
                  </div>

                  {/* Attached list */}
                  {sesCaseStudies.length > 0 && (
                    <div className="space-y-2">
                      {sesCaseStudies.map((cs) => (
                        <div
                          key={cs.id}
                          className="p-2.5 rounded-xl bg-amber-50/50 border border-amber-200 flex items-start justify-between gap-2.5 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900">
                              {cs.title}{" "}
                              <span className="text-[10px] font-normal text-slate-500">
                                ({cs.isMandatory ? "Wajib" : "Opsional"})
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-600 line-clamp-2">
                              {cs.scenario}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setSesCaseStudies((prev) =>
                                prev.filter((item) => item.id !== cs.id)
                              )
                            }
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-100 shrink-0"
                            title="Hapus Studi Kasus"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setSessionModalOpen(false)}
                  className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                >
                  {editingSessionId ? "Simpan Perubahan Sesi" : "Tambahkan Sesi ke Program"}
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}

      {duplicateQuizSource && (
        <DuplicateQuizModal
          sourcePackage={duplicateQuizSource}
          navigateAfterDuplicate={false}
          onClose={() => setDuplicateQuizSource(null)}
        />
      )}
    </div>
  );
};


