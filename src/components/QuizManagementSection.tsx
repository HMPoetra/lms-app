"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import Link from "next/link";
import {
  Award,
  AlertCircle,
  BarChart3,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  Filter,
  FolderOpen,
  Gamepad2,
  Hourglass,
  Inbox,
  Layers,
  Link2,
  Plus,
  QrCode,
  Radio,
  Copy,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  TrendingUp,
  Users,
  X,
  XCircle,
} from "lucide-react";
import {
  useLMS,
  QuizCategory,
  QUIZ_CATEGORIES,
  ModuleQuizPackage,
  AssessmentSubmissionRecord,
  UserTrainingEnrollment,
} from "@/context/LMSContext";
import { useFeedback } from "@/context/FeedbackContext";
import {
  getApprovalBadgeMeta,
  resolveQuizPackageApprovalStatus,
} from "@/lib/lms-approval";
import {
  QUIZ_CATEGORY_META,
  SubmissionDetailModal,
  TrainerSubmissionInboxPanel,
} from "@/components/QuizCardHelpers";
import { InAppResourceModal } from "@/components/InAppMaterialViewer";
import { QuizShareModal } from "@/components/QuizShareModal";
import { DuplicateQuizModal } from "@/components/DuplicateQuizModal";
import { QuizAttemptLimitField } from "@/components/QuizAttemptLimitField";
import { OptionalDurationField } from "@/components/OptionalDurationField";
import { formatOptionalMinutes } from "@/lib/lms-audience";
import { deriveQuizShareCode } from "@/lib/lms-engine";
import { ModalPortal } from "@/components/ui/ModalPortal";

export interface QuizManagementSectionProps {
  initialModuleId?: number;
  initialQuizId?: string;
  initialTab?: "packages" | "scores" | "grading";
}

export const QuizManagementSection: React.FC<QuizManagementSectionProps> = ({
  initialModuleId,
  initialQuizId,
  initialTab = "packages",
}) => {
  const {
    currentUser,
    can,
    modules,
    quizPackages,
    mcQuestions,
    essayPrompts,
    caseTasks,
    crosswordClues,
    sopGames,
    assessmentSubmissions,
    enrollments,
    getQuizPackagesForModule,
    updateQuizPackageModules,
    deleteQuizPackage,
    updateAssessmentSubmissionScore,
    deleteAssessmentSubmissionsBulk,
    recordAssessmentSubmission,
    getCompanyName,
    getPlacementName,
    submitForApproval,
    decideApproval,
  } = useLMS();

  const { confirm, notify } = useFeedback();

  // Navigation tabs
  const [mainView, setMainView] = useState<"packages" | "scores" | "grading">(
    initialTab
  );

  // Module & Quiz filters (-1 = Semua Paket Quiz, 0 = Quiz Mandiri Tanpa Modul, >0 = Modul spesifik)
  const [selectedModuleId, setSelectedModuleId] = useState<number>(
    initialModuleId && initialModuleId > 0 ? initialModuleId : -1
  );
  const [selectedQuizFilterId, setSelectedQuizFilterId] = useState<string>(
    initialQuizId || "ALL"
  );
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");

  // Score Roster specific states
  const [selectedScoreQuizId, setSelectedScoreQuizId] = useState<string>("");
  const [scoreStatusFilter, setScoreStatusFilter] = useState<
    "all" | "passed" | "remedial" | "pending" | "not_taken"
  >("all");
  const [scoreSearchText, setScoreSearchText] = useState<string>("");

  // Inspect answer modal
  const [inspectSubmission, setInspectSubmission] =
    useState<AssessmentSubmissionRecord | null>(null);
  const [previewAttachment, setPreviewAttachment] = useState<{
    url: string;
    title?: string;
  } | null>(null);

  // Edit / Input Score Modal
  const [editingScoreRow, setEditingScoreRow] = useState<{
    submission?: AssessmentSubmissionRecord;
    enrollment?: UserTrainingEnrollment;
    quizPackage: ModuleQuizPackage;
  } | null>(null);
  const [editScoreValue, setEditScoreValue] = useState<string>("80");
  const [editIsRemedial, setEditIsRemedial] = useState<boolean>(false);
  const [editScoreBefore, setEditScoreBefore] = useState<string>("");
  const [editTrainerNote, setEditTrainerNote] = useState<string>("");
  const [deletingSubmissionId, setDeletingSubmissionId] = useState<number | null>(
    null
  );

  // Link Existing Quiz Modal & Edit Modules Modal
  const [isLinkExistingModalOpen, setIsLinkExistingModalOpen] = useState(false);
  const [shareModalPkg, setShareModalPkg] = useState<ModuleQuizPackage | null>(null);
  const [duplicateSourcePkg, setDuplicateSourcePkg] = useState<ModuleQuizPackage | null>(null);
  const [selectedExistingIdsToLink, setSelectedExistingIdsToLink] = useState<
    string[]
  >([]);
  const [editingModulesPkg, setEditingModulesPkg] =
    useState<ModuleQuizPackage | null>(null);
  const [draftLinkedModIds, setDraftLinkedModIds] = useState<number[]>([]);
  const [draftEditTitle, setDraftEditTitle] = useState("");
  const [draftEditMinutes, setDraftEditMinutes] = useState<number>(25);
  const [draftEditKkm, setDraftEditKkm] = useState<number>(75);
  const [draftEditAttemptLimit, setDraftEditAttemptLimit] = useState<number>(0);
  const hasAppliedUrlParamsRef = useRef(false);

  // Sync initial module if explicitly provided via prop
  useEffect(() => {
    if (initialModuleId && initialModuleId > 0 && modules.some((m) => m.id === initialModuleId)) {
      setSelectedModuleId(initialModuleId);
    } else if (selectedModuleId > 0 && modules.length > 0 && !modules.some((m) => m.id === selectedModuleId)) {
      setSelectedModuleId(-1);
    }
  }, [initialModuleId, modules, selectedModuleId]);

  // Read URL search params once so user tab/module changes aren't reset
  useEffect(() => {
    if (hasAppliedUrlParamsRef.current || typeof window === "undefined") return;
    if (modules.length === 0 && quizPackages.length === 0) return;
    hasAppliedUrlParamsRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const rawModParam = params.get("moduleId");
    const modParam = rawModParam !== null ? Number(rawModParam) : NaN;
    const quizParam = params.get("quizId");
    const tabParam = params.get("tab") || params.get("subtab");

    if (rawModParam === "0") {
      setSelectedModuleId(0);
    } else if (rawModParam === "-1") {
      setSelectedModuleId(-1);
    } else if (modParam > 0 && modules.some((m) => m.id === modParam)) {
      setSelectedModuleId(modParam);
    }
    if (quizParam && quizPackages.some((q) => q.id === quizParam)) {
      setSelectedQuizFilterId(quizParam);
      setSelectedScoreQuizId(quizParam);
    }
    if (tabParam === "grading") {
      setMainView("grading");
    } else if (tabParam === "scores" || tabParam === "nilai") {
      setMainView("scores");
    }
  }, [modules, quizPackages]);

  // Current active module
  const selectedModule = useMemo(
    () => (selectedModuleId > 0 ? modules.find((m) => m.id === selectedModuleId) : undefined),
    [modules, selectedModuleId]
  );

  // Standalone quiz packages count (no linked module)
  const standaloneQuizCount = useMemo(
    () =>
      quizPackages.filter(
        (p) => (p.linkedModuleIds?.filter((id) => id > 0).length || 0) === 0 && p.moduleId <= 0
      ).length,
    [quizPackages]
  );

  // Packages linked to the active module (or all / standalone)
  const moduleQuizPackages = useMemo(
    () => getQuizPackagesForModule(selectedModuleId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [quizPackages, selectedModuleId]
  );

  // Unlinked packages (can be linked to this specific module)
  const unlinkedQuizPackages = useMemo(
    () =>
      selectedModuleId > 0
        ? quizPackages.filter(
            (pkg) => !pkg.linkedModuleIds.includes(selectedModuleId)
          )
        : [],
    [quizPackages, selectedModuleId]
  );

  // Automatically select the active quiz for Score Roster when packages change
  useEffect(() => {
    if (moduleQuizPackages.length > 0) {
      if (
        !selectedScoreQuizId ||
        !moduleQuizPackages.some((p) => p.id === selectedScoreQuizId)
      ) {
        setSelectedScoreQuizId(moduleQuizPackages[0].id);
      }
    } else {
      setSelectedScoreQuizId("");
    }
  }, [moduleQuizPackages, selectedScoreQuizId]);

  // Filtered packages for Packages Tab
  const visibleQuizPackages = useMemo(() => {
    return moduleQuizPackages.filter((pkg) => {
      const matchQuiz =
        selectedQuizFilterId === "ALL" || pkg.id === selectedQuizFilterId;
      const matchCat =
        categoryFilter === "ALL" || pkg.category === categoryFilter;
      const matchSearch =
        !searchQuery.trim() ||
        pkg.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        pkg.description?.toLowerCase().includes(searchQuery.toLowerCase());
      return matchQuiz && matchCat && matchSearch;
    });
  }, [moduleQuizPackages, selectedQuizFilterId, categoryFilter, searchQuery]);

  // Manual Grading Queue badge count (Esay & Tugas)
  const pendingReviewSubmissions = useMemo(
    () =>
      assessmentSubmissions
        .filter((s) => s.reviewStatus === "pending_review")
        .sort((a, b) => b.id - a.id),
    [assessmentSubmissions]
  );

  // Helper: item count per QuizPackage
  const getPackageItemCount = (pkg: ModuleQuizPackage): number => {
    if (pkg.category === "Pilihan Ganda") {
      return mcQuestions.filter((q) =>
        q.quizPackageId
          ? q.quizPackageId === pkg.id
          : pkg.moduleId > 0 && q.moduleId === pkg.moduleId
      ).length;
    }
    if (pkg.category === "Esay") {
      return essayPrompts.filter((p) =>
        p.quizPackageId
          ? p.quizPackageId === pkg.id
          : pkg.moduleId > 0 && p.moduleId === pkg.moduleId
      ).length;
    }
    if (pkg.category === "Tugas") {
      return caseTasks.filter((t) =>
        t.quizPackageId
          ? t.quizPackageId === pkg.id
          : pkg.moduleId > 0 && t.moduleId === pkg.moduleId
      ).length;
    }
    if (pkg.category === "Teka Teki Silang") {
      return crosswordClues.filter((c) =>
        c.quizPackageId
          ? c.quizPackageId === pkg.id
          : pkg.moduleId > 0 && c.moduleId === pkg.moduleId
      ).length;
    }
    if (pkg.category === "Games") {
      const g = sopGames.find((game) =>
        game.quizPackageId
          ? game.quizPackageId === pkg.id
          : pkg.moduleId > 0 && game.moduleId === pkg.moduleId
      );
      return g ? g.orderedSteps.length : 0;
    }
    return 0;
  };

  // Helper: count & avg score of submissions for a QuizPackage
  const getPackageSubmissions = (pkg: ModuleQuizPackage) => {
    return assessmentSubmissions.filter(
      (s) =>
        s.category === pkg.category &&
        (s.quizPackageId
          ? s.quizPackageId === pkg.id
          : pkg.moduleId > 0 && s.moduleId === pkg.moduleId)
    );
  };

  const getPackagePengisiCount = (pkg: ModuleQuizPackage): number => {
    return getPackageSubmissions(pkg).length;
  };

  const getPackageAvgScore = (pkg: ModuleQuizPackage): string => {
    const items = getPackageSubmissions(pkg);
    if (items.length === 0) return "-";
    const sum = items.reduce((acc, item) => acc + (item.score || 0), 0);
    return (sum / items.length).toFixed(1);
  };

  // ---------------------------------------------------------------------------
  // DETAIL NILAI PESERTA PER QUIZ DATA ROSTER
  // ---------------------------------------------------------------------------
  const activeScoreQuizPackage = useMemo(
    () => quizPackages.find((p) => p.id === selectedScoreQuizId) || null,
    [quizPackages, selectedScoreQuizId]
  );

  // Enrollments belonging to module(s) linked to this quiz package
  const relevantEnrollments = useMemo(() => {
    if (!activeScoreQuizPackage) return [];
    const targetModIds = activeScoreQuizPackage.linkedModuleIds.length
      ? activeScoreQuizPackage.linkedModuleIds
      : [activeScoreQuizPackage.moduleId];

    return enrollments.filter((e) => targetModIds.includes(e.moduleId));
  }, [enrollments, activeScoreQuizPackage]);

  // Combine enrolled trainees with their submission for this quiz
  const quizParticipantRoster = useMemo(() => {
    if (!activeScoreQuizPackage) return [];

    const pkg = activeScoreQuizPackage;
    const pkgSubmissions = assessmentSubmissions.filter(
      (s) =>
        s.category === pkg.category &&
        (s.quizPackageId
          ? s.quizPackageId === pkg.id
          : pkg.linkedModuleIds.includes(s.moduleId))
    );

    const rosterMap = new Map<
      string,
      {
        key: string;
        enrollment?: UserTrainingEnrollment;
        submission?: AssessmentSubmissionRecord;
        participantName: string;
        unit: string;
        companyName: string;
        placementName: string;
        score: number | null;
        kkm: number;
        isPassed: boolean;
        isRemedial: boolean;
        status: "passed" | "remedial" | "pending" | "not_taken";
        submittedAt: string | null;
        durationSeconds?: number;
        hasAntiCheatViolation: boolean;
        violationSummary?: string;
        answersCount: number;
        trainerNote?: string;
      }
    >();

    // 1. Seed from relevant enrollments
    relevantEnrollments.forEach((enr) => {
      // Find matching submission
      const sub = pkgSubmissions.find(
        (s) =>
          s.enrollmentId === enr.id ||
          s.participantName.trim().toLowerCase() ===
            enr.fullName.trim().toLowerCase()
      );

      const kkm = pkg.passingGrade || 75;
      const score = sub ? sub.score : null;
      const isPending = sub?.reviewStatus === "pending_review";
      const isPassed = sub ? sub.score >= kkm : false;
      const isRemedial = Boolean(sub?.isRemedial) || (sub ? sub.score < kkm : false);

      let status: "passed" | "remedial" | "pending" | "not_taken" = "not_taken";
      if (isPending) status = "pending";
      else if (sub) status = isPassed ? "passed" : "remedial";

      const violations = enr.proctoringViolations || [];
      const hasViolation = violations.length > 0;

      rosterMap.set(`enr-${enr.id}`, {
        key: `enr-${enr.id}`,
        enrollment: enr,
        submission: sub,
        participantName: enr.fullName,
        unit: `${getCompanyName(enr.companyId)} • ${getPlacementName(
          enr.placementId
        )}`,
        companyName: getCompanyName(enr.companyId),
        placementName: getPlacementName(enr.placementId),
        score,
        kkm,
        isPassed,
        isRemedial,
        status,
        submittedAt: sub?.submittedAt || null,
        durationSeconds: sub?.durationSeconds,
        hasAntiCheatViolation: hasViolation,
        violationSummary: hasViolation
          ? `${violations.length}x Pelanggaran Layar / Pindah Tab`
          : undefined,
        answersCount: sub?.answers?.length || 0,
        trainerNote: sub?.trainerNote,
      });
    });

    // 2. Add any submissions that don't match known enrollments (e.g. ad-hoc submissions)
    pkgSubmissions.forEach((sub) => {
      const alreadyIncluded = Array.from(rosterMap.values()).some(
        (r) =>
          r.submission?.id === sub.id ||
          (r.enrollment && r.enrollment.id === sub.enrollmentId)
      );

      if (!alreadyIncluded) {
        const kkm = pkg.passingGrade || 75;
        const isPending = sub.reviewStatus === "pending_review";
        const isPassed = sub.score >= kkm;
        let status: "passed" | "remedial" | "pending" | "not_taken" = isPending
          ? "pending"
          : isPassed
          ? "passed"
          : "remedial";

        rosterMap.set(`sub-${sub.id}`, {
          key: `sub-${sub.id}`,
          submission: sub,
          participantName: sub.participantName,
          unit: sub.participantUnit || "Peserta Eksternal / Ad-hoc",
          companyName: "-",
          placementName: "-",
          score: sub.score,
          kkm,
          isPassed,
          isRemedial: Boolean(sub.isRemedial) || sub.score < kkm,
          status,
          submittedAt: sub.submittedAt,
          durationSeconds: sub.durationSeconds,
          hasAntiCheatViolation: false,
          answersCount: sub.answers?.length || 0,
          trainerNote: sub.trainerNote,
        });
      }
    });

    return Array.from(rosterMap.values());
  }, [
    activeScoreQuizPackage,
    assessmentSubmissions,
    relevantEnrollments,
    getCompanyName,
    getPlacementName,
  ]);

  // Statistics for the selected Quiz
  const quizStatistics = useMemo(() => {
    const total = quizParticipantRoster.length;
    const submitted = quizParticipantRoster.filter((r) => r.submission !== undefined);
    const passed = submitted.filter((r) => r.isPassed);
    const remedial = submitted.filter((r) => !r.isPassed && r.status !== "pending");
    const pending = submitted.filter((r) => r.status === "pending");
    const notTaken = quizParticipantRoster.filter((r) => r.submission === undefined);

    const scores = submitted
      .filter((r) => r.score !== null)
      .map((r) => r.score as number);
    const avgScore =
      scores.length > 0
        ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1)
        : "-";
    const maxScore = scores.length > 0 ? Math.max(...scores) : "-";
    const minScore = scores.length > 0 ? Math.min(...scores) : "-";

    return {
      total,
      submittedCount: submitted.length,
      submittedPercent: total > 0 ? Math.round((submitted.length / total) * 100) : 0,
      passedCount: passed.length,
      passedPercent:
        submitted.length > 0
          ? Math.round((passed.length / submitted.length) * 100)
          : 0,
      remedialCount: remedial.length,
      pendingCount: pending.length,
      notTakenCount: notTaken.length,
      avgScore,
      maxScore,
      minScore,
    };
  }, [quizParticipantRoster]);

  // Filtered participant roster
  const visibleRoster = useMemo(() => {
    return quizParticipantRoster.filter((row) => {
      // Status filter
      if (scoreStatusFilter === "passed" && row.status !== "passed") return false;
      if (scoreStatusFilter === "remedial" && row.status !== "remedial")
        return false;
      if (scoreStatusFilter === "pending" && row.status !== "pending") return false;
      if (scoreStatusFilter === "not_taken" && row.status !== "not_taken")
        return false;

      // Text search
      if (scoreSearchText.trim()) {
        const q = scoreSearchText.toLowerCase();
        const matchName = row.participantName.toLowerCase().includes(q);
        const matchUnit = row.unit.toLowerCase().includes(q);
        if (!matchName && !matchUnit) return false;
      }
      return true;
    });
  }, [quizParticipantRoster, scoreStatusFilter, scoreSearchText]);

  // ---------------------------------------------------------------------------
  // SCORE EDIT / INPUT HANDLERS
  // ---------------------------------------------------------------------------
  const openEditScoreModal = (row: (typeof quizParticipantRoster)[0]) => {
    if (!activeScoreQuizPackage) return;

    setEditingScoreRow({
      submission: row.submission,
      enrollment: row.enrollment,
      quizPackage: activeScoreQuizPackage,
    });

    const currentScore = row.score ?? 80;
    setEditScoreValue(String(currentScore));
    setEditIsRemedial(row.isRemedial);
    setEditScoreBefore(
      row.submission?.scoreBefore !== undefined
        ? String(row.submission.scoreBefore)
        : String(currentScore)
    );
    setEditTrainerNote(row.trainerNote || "");
  };

  const handleSaveScoreModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingScoreRow) return;

    const newScore = Math.min(
      100,
      Math.max(0, Math.round(Number(editScoreValue) || 0))
    );
    const parsedBefore =
      editScoreBefore.trim() !== ""
        ? Math.min(100, Math.max(0, Math.round(Number(editScoreBefore) || 0)))
        : newScore;

    if (editingScoreRow.submission) {
      // Update existing submission
      const updated = updateAssessmentSubmissionScore(
        editingScoreRow.submission.id,
        newScore,
        {
          isRemedial: editIsRemedial,
          scoreBefore: editIsRemedial ? parsedBefore : undefined,
          trainerNote: editTrainerNote.trim() || "Nilai disesuaikan oleh Trainer",
          markAsManualTrainer: true,
        }
      );
      if (updated) {
        notify({
          type: "success",
          message: `Nilai untuk ${editingScoreRow.submission.participantName} berhasil diperbarui: ${newScore}/100.`,
        });
      } else {
        notify({
          type: "error",
          message: "Gagal memperbarui nilai atau izin Trainer tidak memadai.",
        });
      }
    } else if (editingScoreRow.enrollment) {
      // Create manual submission for participant who hasn't taken it online
      const enr = editingScoreRow.enrollment;
      const pkg = editingScoreRow.quizPackage;

      recordAssessmentSubmission({
        moduleId: enr.moduleId,
        quizPackageId: pkg.id,
        category: pkg.category,
        enrollmentId: enr.id,
        participantName: enr.fullName,
        participantUnit: `${getCompanyName(enr.companyId)} • ${getPlacementName(
          enr.placementId
        )}`,
        score: newScore,
        rawScore: newScore,
        weightingMode: "manual",
        detailSummary: `Input Manual Trainer untuk ${pkg.title}`,
        durationSeconds: pkg.estimatedMinutes > 0 ? pkg.estimatedMinutes * 60 : 0,
        entrySource: "manual_trainer",
        reviewStatus: "graded",
        isRemedial: editIsRemedial,
        scoreBefore: editIsRemedial ? parsedBefore : undefined,
        trainerNote:
          editTrainerNote.trim() || "Penilaian manual / observasi oleh Trainer",
      });

      notify({
        type: "success",
        message: `Nilai manual untuk ${enr.fullName} berhasil dicatat: ${newScore}/100.`,
      });
    }

    setEditingScoreRow(null);
  };

  // ---------------------------------------------------------------------------
  // MANUAL GRADING FINALIZE
  // ---------------------------------------------------------------------------
  const handleFinalizeManualGrade = (
    submissionId: number,
    score: number,
    trainerNote: string
  ) => {
    if (!can("grade_manual")) {
      notify({
        type: "warning",
        message: "Anda tidak memiliki izin ACC / koreksi nilai peserta.",
      });
      return;
    }

    const clampedScore = Math.min(100, Math.max(0, Math.round(score)));
    const note = trainerNote.trim() || "Dikoreksi & disetujui oleh Trainer";

    const updated = updateAssessmentSubmissionScore(
      submissionId,
      clampedScore,
      {
        trainerNote: note,
        markAsManualTrainer: true,
      }
    );

    if (updated) {
      notify({
        type: "success",
        message: `Nilai final ${updated.participantName} (${updated.category}) tersimpan: ${clampedScore}/100.`,
      });
    } else {
      notify({
        type: "error",
        message: "Gagal menyimpan koreksi nilai atau izin Trainer tidak memadai.",
      });
    }
  };

  // ---------------------------------------------------------------------------
  // HAPUS DATA PESERTA YANG SUDAH MENGERJAKAN QUIZ
  // ---------------------------------------------------------------------------
  const canDeleteSubmissionData = can("grade_manual") || can("manage_quiz");

  const handleDeleteSubmission = async (sub: AssessmentSubmissionRecord) => {
    if (!canDeleteSubmissionData) {
      notify({
        type: "error",
        message: "Izin menghapus data peserta ditolak.",
      });
      return;
    }
    if (deletingSubmissionId !== null) return;

    const ok = await confirm({
      title: `Hapus Submission ${sub.participantName}?`,
      message: `Skor ${sub.score} (${sub.submittedAt}) akan dihapus permanen dari riwayat pengisian.`,
      confirmLabel: "Ya, Hapus",
      variant: "danger",
    });
    if (!ok) return;

    setDeletingSubmissionId(sub.id);
    try {
      const res = await deleteAssessmentSubmissionsBulk([sub.id]);
      if (!res.ok) {
        notify({
          type: "error",
          message: res.error || "Gagal menghapus data peserta.",
        });
        return;
      }
      if (inspectSubmission?.id === sub.id) setInspectSubmission(null);
      if (editingScoreRow?.submission?.id === sub.id) setEditingScoreRow(null);
      notify({
        type: "success",
        message: `Data pengisian ${sub.participantName} dihapus.`,
      });
    } finally {
      setDeletingSubmissionId(null);
    }
  };

  const handleDeleteAllActiveQuizSubmissions = async () => {
    if (!canDeleteSubmissionData || !activeScoreQuizPackage || deletingSubmissionId !== null) {
      return;
    }
    const targetSubs = assessmentSubmissions.filter(
      (s) =>
        !s.isExam &&
        (s.quizPackageId === activeScoreQuizPackage.id ||
          (!s.quizPackageId &&
            activeScoreQuizPackage.moduleId > 0 &&
            s.moduleId === activeScoreQuizPackage.moduleId &&
            s.category === activeScoreQuizPackage.category))
    );
    if (targetSubs.length === 0) return;

    const ok = await confirm({
      title: `Hapus Seluruh Nilai & Jawaban (${targetSubs.length} Data)?`,
      message: `Seluruh nilai dan jawaban peserta pada kuis "${activeScoreQuizPackage.title}" akan dihapus permanen dari database & Live Score.`,
      confirmLabel: `Ya, Hapus (${targetSubs.length} Data)`,
      variant: "danger",
    });
    if (!ok) return;

    setDeletingSubmissionId(-1);
    try {
      const res = await deleteAssessmentSubmissionsBulk(targetSubs.map((s) => s.id));
      if (!res.ok) {
        notify({
          type: "error",
          title: "Gagal Menghapus Nilai",
          message: res.error || "Terjadi kesalahan saat menghapus daftar nilai peserta.",
          category: "Evaluasi",
        });
        return;
      }
      setInspectSubmission(null);
      setEditingScoreRow(null);
      notify({
        type: "success",
        title: "Seluruh Nilai Peserta Dihapus",
        message: `${targetSubs.length} data nilai & jawaban pada "${activeScoreQuizPackage.title}" berhasil dihapus.`,
        category: "Evaluasi",
      });
    } finally {
      setDeletingSubmissionId(null);
    }
  };

  // ---------------------------------------------------------------------------
  // LINK & UNLINK MODULE MODALS
  // ---------------------------------------------------------------------------
  const openEditModulesModal = (pkg: ModuleQuizPackage) => {
    setEditingModulesPkg(pkg);
    setDraftLinkedModIds([...pkg.linkedModuleIds]);
    setDraftEditTitle(pkg.title);
    setDraftEditMinutes(pkg.estimatedMinutes);
    setDraftEditKkm(pkg.passingGrade);
    setDraftEditAttemptLimit(pkg.attemptLimit || 0);
  };

  const handleSaveEditedModules = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingModulesPkg) return;
    const cleanLinked = draftLinkedModIds.filter(
      (id) => id > 0 && modules.some((m) => m.id === id)
    );

    const res = await updateQuizPackageModules(
      editingModulesPkg.id,
      cleanLinked,
      {
        title: draftEditTitle.trim() || editingModulesPkg.title,
        estimatedMinutes:
          Number(draftEditMinutes) === 0 ? 0 : Math.max(1, Number(draftEditMinutes) || 25),
        passingGrade: Math.min(100, Math.max(1, Number(draftEditKkm) || 75)),
        attemptLimit: Math.max(0, Math.floor(Number(draftEditAttemptLimit) || 0)),
      }
    );

    if (res.ok) {
      notify({
        type: "success",
        message:
          cleanLinked.length === 0
            ? `Quiz "${draftEditTitle.trim() || editingModulesPkg.title}" kini berstatus Mandiri (Tanpa Modul).`
            : `Pengaturan modul terkait untuk "${draftEditTitle.trim() || editingModulesPkg.title}" berhasil diperbarui.`,
      });
      setEditingModulesPkg(null);
    } else if (res.error) {
      notify({ type: "error", message: res.error });
    }
  };

  const handleConfirmLinkExisting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedModuleId <= 0 || selectedExistingIdsToLink.length === 0) return;

    let linkedCount = 0;
    let firstError: string | undefined;
    for (const pkgId of selectedExistingIdsToLink) {
      const target = quizPackages.find((p) => p.id === pkgId);
      if (target && !target.linkedModuleIds.includes(selectedModuleId)) {
        const res = await updateQuizPackageModules(pkgId, [
          ...target.linkedModuleIds,
          selectedModuleId,
        ]);
        if (res.ok) {
          linkedCount += 1;
        } else if (!firstError) {
          firstError = res.error;
        }
      }
    }

    if (firstError && linkedCount === 0) {
      notify({ type: "error", message: firstError });
      return;
    }

    notify({
      type: firstError ? "warning" : "success",
      message: `${linkedCount} Quiz berhasil dikaitkan ke modul ${
        selectedModule?.moduleCode || "terpilih"
      }.${firstError ? ` Sebagian dilewati: ${firstError}` : ""}`,
    });
    setIsLinkExistingModalOpen(false);
  };

  const handleDeletePackage = async (pkg: ModuleQuizPackage) => {
    const isLinkedToMultiple =
      selectedModuleId > 0 &&
      pkg.linkedModuleIds.length > 1 &&
      pkg.linkedModuleIds.includes(selectedModuleId);
    const ok = await confirm({
      title: isLinkedToMultiple
        ? `Lepas Quiz "${pkg.title}" dari modul ini?`
        : `Hapus Quiz "${pkg.title}" permanen?`,
      message: isLinkedToMultiple
        ? `Quiz ini juga terhubung ke modul lain. Menghapus dari sini hanya akan melepas tautan dari ${selectedModule?.moduleCode}.`
        : `Paket Quiz dan seluruh konfigurasi soal di dalamnya akan dihapus.`,
      confirmLabel: isLinkedToMultiple ? "Lepas Tautan" : "Ya, Hapus Permanen",
      variant: "danger",
    });

    if (!ok) return;

    const res = isLinkedToMultiple
      ? deleteQuizPackage(pkg.id, selectedModuleId)
      : deleteQuizPackage(pkg.id);

    if (res.ok) {
      notify({ type: "success", message: `Quiz "${pkg.title}" berhasil dihapus.` });
      if (selectedScoreQuizId === pkg.id) {
        setSelectedScoreQuizId("");
      }
    } else if (res.error) {
      notify({ type: "error", message: res.error });
    }
  };

  return (
    <div className="space-y-6">
      {/* =====================================================================
          1. HEADER FRAME & CASCADING SELECTOR MODUL TERKAIT
         ===================================================================== */}
      <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200 shadow-sm space-y-5">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-purple-100 text-purple-800 border border-purple-200">
                Terintegrasi Modul &amp; Silabus
              </span>
              <span className="text-xs text-slate-400 font-mono">
                {modules.length} Modul Aktif
              </span>
            </div>
            <h2 className="text-lg sm:text-2xl font-bold text-slate-900 mt-1 flex items-center gap-2.5">
              <Gamepad2 className="w-6 h-6 text-purple-600 shrink-0" />
              <span>Manajemen Quiz, TTS, Games &amp; Evaluasi Peserta</span>
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-1 leading-relaxed">
              Atur seluruh paket evaluasi (5 Arena: Pilihan Ganda, Esay, Tugas,
              TTS, Games) dan pantau <strong>detail nilai peserta per kuis</strong>{" "}
              langsung dalam ekosistem Modul &amp; Silabus pembelajaran.
            </p>
          </div>

          {/* Top Main Tab Navigation */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setMainView("packages")}
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold border transition ${
                mainView === "packages"
                  ? "bg-purple-700 text-white border-purple-700 shadow-sm"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Paket Quiz Modul ({moduleQuizPackages.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setMainView("scores")}
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold border transition ${
                mainView === "scores"
                  ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                  : "bg-white text-slate-700 border-slate-200 hover:bg-blue-50"
              }`}
            >
              <Award className="w-3.5 h-3.5 text-amber-500" />
              <span>Detail Nilai Peserta</span>
              {quizParticipantRoster.length > 0 && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                    mainView === "scores"
                      ? "bg-blue-800 text-white"
                      : "bg-blue-100 text-blue-800"
                  }`}
                >
                  {quizStatistics.submittedCount}/{quizStatistics.total}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setMainView("grading")}
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold border transition ${
                mainView === "grading"
                  ? "bg-amber-500 text-slate-950 border-amber-500 shadow-sm"
                  : "bg-white text-slate-800 border-slate-200 hover:bg-amber-50"
              }`}
            >
              <Inbox className="w-3.5 h-3.5" />
              <span>Inbox Koreksi</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                  pendingReviewSubmissions.length > 0
                    ? "bg-rose-600 text-white"
                    : "bg-slate-200 text-slate-700"
                }`}
              >
                {pendingReviewSubmissions.length}
              </span>
            </button>

            <Link
              href={selectedModuleId > 0 ? `/quiz/create?moduleId=${selectedModuleId}` : "/quiz/create"}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-sm transition"
            >
              <Plus className="w-3.5 h-3.5 text-emerald-400" />
              <span>+ Buat Quiz Baru</span>
            </Link>
          </div>
        </div>

        {/* Selector Bar Modul Terkait (Konektor Utama) */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 bg-slate-50 p-4 rounded-xl border border-slate-200 items-center">
          <div className="md:col-span-6 lg:col-span-7 flex flex-col sm:flex-row sm:items-center gap-3">
            <label
              htmlFor="quiz-module-selector"
              className="text-xs font-extrabold uppercase tracking-wider text-slate-700 shrink-0 flex items-center gap-1.5"
            >
              <BookOpen className="w-3.5 h-3.5 text-blue-600" />
              <span>Pilih Modul Pembelajaran:</span>
            </label>
            <select
              id="quiz-module-selector"
              value={selectedModuleId}
              onChange={(e) => {
                const mid = Number(e.target.value);
                setSelectedModuleId(mid);
                setSelectedQuizFilterId("ALL");
              }}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-600"
            >
              <option value={-1}>
                Semua Paket Quiz ({quizPackages.length} Paket)
              </option>
              <option value={0}>
                Quiz Mandiri — Tanpa Modul ({standaloneQuizCount} Paket)
              </option>
              {modules.map((m) => (
                <option key={m.id} value={m.id}>
                  [{m.moduleCode}] {m.moduleTitle} (KKM: {m.passingGrade}%)
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-6 lg:col-span-5 flex flex-wrap items-center justify-between md:justify-end gap-2.5">
            <span className="text-xs text-slate-500">
              {selectedModuleId > 0 ? "Terhubung:" : "Ditampilkan:"}{" "}
              <strong className="text-purple-700 font-bold">
                {moduleQuizPackages.length} Quiz
              </strong>
            </span>
            {selectedModuleId > 0 && selectedModule && (
              <>
                <button
                  type="button"
                  disabled={unlinkedQuizPackages.length === 0}
                  onClick={() => {
                    setSelectedExistingIdsToLink([]);
                    setIsLinkExistingModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-purple-50 border border-slate-200 hover:border-purple-300 disabled:opacity-40 text-slate-700 text-xs font-bold transition"
                >
                  <Link2 className="w-3 h-3 text-purple-600" />
                  <span>Kaitkan Quiz Lain ({unlinkedQuizPackages.length})</span>
                </button>
                <Link
                  href={`/modules/${selectedModuleId}`}
                  className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:text-blue-800 hover:underline"
                  title="Buka silabus lengkap modul ini"
                >
                  <span>Silabus Modul →</span>
                </Link>
              </>
            )}
          </div>
        </div>
      </div>

      {/* =====================================================================
          TAB 1: DAFTAR PAKET QUIZ TERKAIT MODUL
         ===================================================================== */}
      {mainView === "packages" && (
        <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200 shadow-sm space-y-5">
          {/* Sub-header Filter & Search */}
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-4 border-b border-slate-200">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-700">
                Kategori Arena:
              </span>
              <button
                type="button"
                onClick={() => setCategoryFilter("ALL")}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                  categoryFilter === "ALL"
                    ? "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                Semua ({moduleQuizPackages.length})
              </button>
              {QUIZ_CATEGORIES.map((cat) => {
                const count = moduleQuizPackages.filter(
                  (p) => p.category === cat
                ).length;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                      categoryFilter === cat
                        ? "bg-purple-700 text-white shadow-sm"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    <span>{cat}</span>
                    <span className="opacity-75">({count})</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <div className="relative w-full sm:w-60">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Cari judul quiz..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500/20"
                />
              </div>
            </div>
          </div>

          {/* Grid Cards Quiz */}
          {visibleQuizPackages.length === 0 ? (
            <div className="p-10 rounded-2xl border-2 border-dashed border-slate-200 text-center space-y-3 bg-slate-50/50">
              <div className="w-12 h-12 rounded-2xl bg-purple-100 text-purple-700 mx-auto flex items-center justify-center">
                <Layers className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-slate-900">
                  Tidak Ada Quiz yang Cocok
                </h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  {selectedModuleId > 0 && selectedModule ? (
                    <>
                      Belum ada paket evaluasi untuk modul{" "}
                      <strong>{selectedModule.moduleCode}</strong> dengan filter
                      ini. Anda dapat membuat kuis baru atau mengaitkan dari modul
                      lain.
                    </>
                  ) : selectedModuleId === 0 ? (
                    <>
                      Belum ada <strong>Quiz Mandiri (Tanpa Modul)</strong> dengan
                      filter ini. Anda dapat langsung membuat soal tanpa harus
                      membuat modul terlebih dahulu.
                    </>
                  ) : (
                    <>
                      Belum ada paket quiz yang cocok dengan filter ini. Klik
                      tombol di bawah untuk membuat quiz baru — bisa langsung
                      mandiri tanpa modul.
                    </>
                  )}
                </p>
              </div>
              <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
                <Link
                  href={
                    selectedModuleId > 0
                      ? `/quiz/create?moduleId=${selectedModuleId}`
                      : selectedModuleId === 0
                        ? "/quiz/create?moduleId=0"
                        : "/quiz/create"
                  }
                  className="px-4 py-2 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold shadow-sm transition"
                >
                  {selectedModuleId > 0 ? "+ Buat Quiz Modul Ini" : "+ Buat Quiz Baru (Mandiri)"}
                </Link>
                {unlinkedQuizPackages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setIsLinkExistingModalOpen(true)}
                    className="px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold transition"
                  >
                    Kaitkan Quiz yang Sudah Ada
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {visibleQuizPackages.map((pkg) => {
                const meta = QUIZ_CATEGORY_META[pkg.category];
                const itemCount = getPackageItemCount(pkg);
                const pengisiCount = getPackagePengisiCount(pkg);
                const avgScore = getPackageAvgScore(pkg);

                return (
                  <div
                    key={pkg.id}
                    className="rounded-2xl border border-slate-200 bg-white hover:border-purple-200 hover:shadow-md transition p-4 sm:p-5 flex flex-col justify-between space-y-4"
                  >
                    <div className="space-y-3">
                      {/* Top Badges */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${meta.badgeBg} ${meta.cardBorder}`}
                          >
                            <meta.icon className="w-2.5 h-2.5" />
                            {meta.shortBadge}
                          </span>
                          {formatOptionalMinutes(pkg.estimatedMinutes, "compact") && (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-600 inline-flex items-center gap-1">
                              <Clock className="w-2.5 h-2.5" />
                              {formatOptionalMinutes(pkg.estimatedMinutes, "compact")}
                            </span>
                          )}
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1">
                            <Award className="w-2.5 h-2.5 text-emerald-600" />
                            KKM {pkg.passingGrade}%
                          </span>
                          {(() => {
                            const apSt = resolveQuizPackageApprovalStatus(pkg);
                            const apMeta = getApprovalBadgeMeta(apSt);
                            return (
                              <span
                                className={`text-[10px] font-semibold px-2 py-0.5 rounded border inline-flex items-center gap-1 ${apMeta.badgeClass}`}
                              >
                                <span className={`w-1.5 h-1.5 rounded-full ${apMeta.dotClass}`} />
                                {apMeta.label}
                              </span>
                            );
                          })()}
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {(() => {
                            const apSt = resolveQuizPackageApprovalStatus(pkg);
                            if (apSt === "Draft" || apSt === "Revision Required" || apSt === "Rejected") {
                              return (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const res = await submitForApproval({
                                      entityType: "quiz",
                                      entityId: pkg.id,
                                    });
                                    if (!res.ok) return;
                                    notify({ type: "success", message: `"${pkg.title}" diajukan ke Head Admin.` });
                                  }}
                                  className="px-2 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-[10px] font-semibold transition"
                                  title="Ajukan Approval ke Head Admin"
                                >
                                  Ajukan
                                </button>
                              );
                            }
                            if (currentUser.role === "kepala_admin" && apSt !== "Approved") {
                              return (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const res = await decideApproval({
                                      entityType: "quiz",
                                      entityId: pkg.id,
                                      toStatus: "Approved",
                                    });
                                    if (!res.ok) return;
                                    notify({ type: "success", message: `"${pkg.title}" disetujui.` });
                                  }}
                                  className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-semibold transition"
                                >
                                  Approve
                                </button>
                              );
                            }
                            return null;
                          })()}
                          <button
                            type="button"
                            onClick={() => handleDeletePackage(pkg)}
                            className="p-1 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 text-slate-400 hover:text-rose-600 hover:border-rose-200 transition"
                            title="Hapus atau lepas tautan quiz"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Title & Desc */}
                      <div>
                        <h3 className="text-sm font-bold text-slate-900 leading-snug line-clamp-2">
                          {pkg.title}
                        </h3>
                        <p className="text-[11px] text-slate-500 mt-1 line-clamp-2 leading-relaxed">
                          {pkg.description || meta.subtitle}
                        </p>
                      </div>

                      {/* Linked Modules Strip */}
                      <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                        <div className="flex items-center justify-between text-[10px] font-bold text-slate-500">
                          <span className="flex items-center gap-1">
                            <Link2 className="w-2.5 h-2.5 text-blue-600" />
                            Modul Terkait ({pkg.linkedModuleIds.length}):
                          </span>
                          <button
                            type="button"
                            onClick={() => openEditModulesModal(pkg)}
                            className="text-blue-600 hover:underline"
                          >
                            Atur
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {pkg.linkedModuleIds.length === 0 ? (
                            <span className="text-[9px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                              MANDIRI (Tanpa Modul)
                            </span>
                          ) : (
                            pkg.linkedModuleIds.map((mid) => {
                              const modItem = modules.find((m) => m.id === mid);
                              const isCurrent = mid === selectedModuleId;
                              return (
                                <span
                                  key={mid}
                                  className={`font-mono text-[9px] font-bold px-1.5 py-0.5 rounded ${
                                    isCurrent
                                      ? "bg-purple-700 text-white"
                                      : "bg-white text-slate-700 border border-slate-200"
                                  }`}
                                >
                                  {modItem?.moduleCode || `MOD-${mid}`}
                                </span>
                              );
                            })
                          )}
                        </div>
                      </div>

                      {/* Stats Row */}
                      <div className="grid grid-cols-3 gap-2 text-center bg-slate-50/80 p-2 rounded-xl border border-slate-200 text-xs">
                        <div>
                          <div className="text-[9px] text-slate-500 font-semibold uppercase">
                            Konten
                          </div>
                          <div className="font-extrabold text-slate-900">
                            {itemCount} Butir
                          </div>
                        </div>
                        <div>
                          <div className="text-[9px] text-slate-500 font-semibold uppercase">
                            Pengisi
                          </div>
                          <div className="font-extrabold text-blue-700">
                            {pengisiCount} Org
                          </div>
                        </div>
                        <div>
                          <div className="text-[9px] text-slate-500 font-semibold uppercase">
                            Rata-Rata
                          </div>
                          <div className="font-extrabold text-emerald-700">
                            {avgScore}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Dual Action Buttons */}
                    <div className="space-y-2 pt-2 border-t border-slate-100">
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedScoreQuizId(pkg.id);
                            setMainView("scores");
                          }}
                          className="w-full py-2 px-2.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold transition flex items-center justify-center gap-1.5"
                        >
                          <Users className="w-3 h-3 text-blue-600" />
                          <span>Nilai ({pengisiCount})</span>
                        </button>

                        <Link
                          href={
                            selectedModuleId > 0
                              ? `/quiz/${encodeURIComponent(pkg.id)}?moduleId=${selectedModuleId}`
                              : `/quiz/${encodeURIComponent(pkg.id)}`
                          }
                          className="w-full py-2 px-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition shadow-sm flex items-center justify-center gap-1.5"
                        >
                          <Edit3 className="w-3 h-3 text-emerald-400" />
                          <span>Kelola Soal</span>
                        </Link>
                      </div>

                        <Link
                          href={
                            selectedModuleId > 0
                              ? `/quiz/${encodeURIComponent(pkg.id)}/detail-soal?moduleId=${selectedModuleId}`
                              : `/quiz/${encodeURIComponent(pkg.id)}/detail-soal`
                          }
                          className="w-full py-1.5 px-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[11px] font-bold transition flex items-center justify-center gap-1.5"
                        >
                          <BarChart3 className="w-3.5 h-3.5 text-indigo-600" />
                          <span>Detail Soal &amp; Statistik Pilihan</span>
                        </Link>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            onClick={() => setShareModalPkg(pkg)}
                            className="w-full py-1.5 px-2.5 rounded-xl bg-purple-50 hover:bg-purple-100 text-purple-800 border border-purple-200 text-[11px] font-bold transition flex items-center justify-center gap-1.5"
                            title={`Kode Unik: ${deriveQuizShareCode(pkg.id, pkg.shareCode)}`}
                          >
                            <QrCode className="w-3.5 h-3.5 text-purple-700" />
                            <span>Kode/QR</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setDuplicateSourcePkg(pkg);
                              notify({
                                type: "info",
                                title: "Duplikat Kuis",
                                message: `Pilih judul/target sesi untuk menyalin "${pkg.title}" tanpa ketik ulang soal.`,
                                category: "Evaluasi",
                              });
                            }}
                            className="w-full py-1.5 px-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-[11px] font-bold transition flex items-center justify-center gap-1.5"
                            title="Duplikat kuis beserta soal ke sesi/program lain"
                          >
                            <Copy className="w-3.5 h-3.5 text-indigo-700" />
                            <span>Duplikat</span>
                          </button>

                          <Link
                            href={`/quiz/${encodeURIComponent(pkg.id)}/live`}
                            className="w-full py-1.5 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition flex items-center justify-center gap-1.5 shadow-sm"
                            title="Buka halaman Live Score, Pengawasan Alt-Tab, dan Review Ranking"
                          >
                            <Radio className="w-3.5 h-3.5" />
                            <span>Live Score</span>
                          </Link>
                        </div>
                      </div>
                    </div>
                  );
                })}
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          TAB 2: DETAIL NILAI PESERTA PER QUIZ (FITUR UTAMA)
         ===================================================================== */}
      {mainView === "scores" && (
        <div className="space-y-6">
          {/* Header & Quiz Selector */}
          <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200 shadow-sm space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 border border-blue-200 uppercase">
                    Roster Evaluasi Peserta
                  </span>
                  <span className="text-xs font-mono text-slate-500">
                    Modul: {selectedModule?.moduleCode}
                  </span>
                </div>
                <h3 className="text-lg sm:text-xl font-bold text-slate-900 mt-1 flex items-center gap-2">
                  <Award className="w-5 h-5 text-amber-500 shrink-0" />
                  <span>Detail Nilai &amp; Hasil Pengerjaan per Quiz</span>
                </h3>
                <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                  Pilih paket kuis untuk melihat rincian pengerjaan tiap peserta
                  terdaftar, status kelulusan KKM, durasi, dan catatan evaluasi.
                </p>
              </div>

              {/* Dropdown Pemilih Quiz */}
              <div className="w-full lg:w-96 bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-1">
                <label
                  htmlFor="score-quiz-picker"
                  className="block text-[10px] font-extrabold uppercase text-slate-600"
                >
                  Pilih Paket Quiz untuk Dianalisis:
                </label>
                <select
                  id="score-quiz-picker"
                  value={selectedScoreQuizId}
                  onChange={(e) => setSelectedScoreQuizId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                >
                  {moduleQuizPackages.map((p) => (
                    <option key={p.id} value={p.id}>
                      [{p.category}] {p.title} (KKM {p.passingGrade}%)
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Banner Ringkasan Quiz Terpilih */}
            {activeScoreQuizPackage && (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-slate-800 text-white">
                      {activeScoreQuizPackage.category}
                    </span>
                    <h4 className="text-sm sm:text-base font-extrabold text-slate-900">
                      {activeScoreQuizPackage.title}
                    </h4>
                  </div>
                  <p className="text-xs text-slate-600">
                    {activeScoreQuizPackage.description ||
                      "Evaluasi kompetensi peserta sesuai silabus."}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs shrink-0 font-semibold">
                  <div className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 shadow-sm">
                    KKM Kelulusan:{" "}
                    <strong className="text-emerald-700">
                      {activeScoreQuizPackage.passingGrade}%
                    </strong>
                  </div>
                  {formatOptionalMinutes(activeScoreQuizPackage.estimatedMinutes) && (
                    <div className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 shadow-sm">
                      Estimasi:{" "}
                      <strong className="text-blue-700">
                        {formatOptionalMinutes(activeScoreQuizPackage.estimatedMinutes)}
                      </strong>
                    </div>
                  )}
                  <Link
                    href={
                      selectedModuleId > 0
                        ? `/quiz/${encodeURIComponent(activeScoreQuizPackage.id)}/detail-soal?moduleId=${selectedModuleId}`
                        : `/quiz/${encodeURIComponent(activeScoreQuizPackage.id)}/detail-soal`
                    }
                    className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition inline-flex items-center gap-1.5 shadow-sm"
                  >
                    <BarChart3 className="w-3.5 h-3.5" />
                    <span>Detail Soal &amp; Pilihan</span>
                  </Link>
                  <Link
                    href={
                      selectedModuleId > 0
                        ? `/quiz/${encodeURIComponent(activeScoreQuizPackage.id)}?moduleId=${selectedModuleId}`
                        : `/quiz/${encodeURIComponent(activeScoreQuizPackage.id)}`
                    }
                    className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition inline-flex items-center gap-1.5"
                  >
                    <Edit3 className="w-3 h-3 text-emerald-400" />
                    <span>Builder Soal</span>
                  </Link>
                </div>
              </div>
            )}

            {/* Metrik Statistik Ringkas (5 Cards) */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 pt-2">
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 text-center space-y-0.5">
                <div className="text-[10px] uppercase font-bold text-slate-500">
                  Total Peserta Modul
                </div>
                <div className="text-lg sm:text-xl font-black text-slate-900">
                  {quizStatistics.total} Orang
                </div>
                <div className="text-[10px] text-slate-500">Terdaftar di Modul</div>
              </div>

              <div className="bg-blue-50/60 p-3.5 rounded-xl border border-blue-200 text-center space-y-0.5">
                <div className="text-[10px] uppercase font-bold text-blue-700">
                  Sudah Mengerjakan
                </div>
                <div className="text-lg sm:text-xl font-black text-blue-900">
                  {quizStatistics.submittedCount} ({quizStatistics.submittedPercent}%)
                </div>
                <div className="text-[10px] text-blue-600">
                  {quizStatistics.notTakenCount} Belum Mengerjakan
                </div>
              </div>

              <div className="bg-emerald-50/60 p-3.5 rounded-xl border border-emerald-200 text-center space-y-0.5">
                <div className="text-[10px] uppercase font-bold text-emerald-700">
                  Lulus KKM
                </div>
                <div className="text-lg sm:text-xl font-black text-emerald-800">
                  {quizStatistics.passedCount} ({quizStatistics.passedPercent}%)
                </div>
                <div className="text-[10px] text-emerald-600">
                  Skor &ge; {activeScoreQuizPackage?.passingGrade || 75}
                </div>
              </div>

              <div className="bg-rose-50/60 p-3.5 rounded-xl border border-rose-200 text-center space-y-0.5">
                <div className="text-[10px] uppercase font-bold text-rose-700">
                  Di Bawah KKM / Remedi
                </div>
                <div className="text-lg sm:text-xl font-black text-rose-800">
                  {quizStatistics.remedialCount} Orang
                </div>
                <div className="text-[10px] text-rose-600">Perlu Pengayaan</div>
              </div>

              <div className="bg-purple-50/60 p-3.5 rounded-xl border border-purple-200 text-center space-y-0.5 col-span-2 sm:col-span-1">
                <div className="text-[10px] uppercase font-bold text-purple-700">
                  Rata-Rata Nilai
                </div>
                <div className="text-lg sm:text-xl font-black text-purple-900">
                  {quizStatistics.avgScore}
                </div>
                <div className="text-[10px] text-purple-600">
                  Tertinggi: {quizStatistics.maxScore} • Terendah:{" "}
                  {quizStatistics.minScore}
                </div>
              </div>
            </div>
          </div>

          {/* Filter Bar & Participant Roster Table */}
          <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-slate-200">
              {/* Quick Status Filter Pills */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-bold text-slate-700 mr-1 flex items-center gap-1">
                  <Filter className="w-3 h-3 text-slate-400" />
                  Filter:
                </span>
                <button
                  type="button"
                  onClick={() => setScoreStatusFilter("all")}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                    scoreStatusFilter === "all"
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  Semua ({quizParticipantRoster.length})
                </button>
                <button
                  type="button"
                  onClick={() => setScoreStatusFilter("passed")}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                    scoreStatusFilter === "passed"
                      ? "bg-emerald-700 text-white"
                      : "bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100"
                  }`}
                >
                  Lulus KKM ({quizStatistics.passedCount})
                </button>
                <button
                  type="button"
                  onClick={() => setScoreStatusFilter("remedial")}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                    scoreStatusFilter === "remedial"
                      ? "bg-rose-700 text-white"
                      : "bg-rose-50 text-rose-800 border border-rose-200 hover:bg-rose-100"
                  }`}
                >
                  Remedial ({quizStatistics.remedialCount})
                </button>
                {quizStatistics.pendingCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setScoreStatusFilter("pending")}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                      scoreStatusFilter === "pending"
                        ? "bg-amber-600 text-white"
                        : "bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100"
                    }`}
                  >
                    Perlu Koreksi ({quizStatistics.pendingCount})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setScoreStatusFilter("not_taken")}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                    scoreStatusFilter === "not_taken"
                      ? "bg-slate-700 text-white"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  Belum ({quizStatistics.notTakenCount})
                </button>
              </div>

              {/* Search input + Bulk Clear Scores */}
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <div className="relative flex-1 sm:w-60">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    placeholder="Cari nama peserta / unit..."
                    value={scoreSearchText}
                    onChange={(e) => setScoreSearchText(e.target.value)}
                    className="w-full pl-9 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>
                {canDeleteSubmissionData && quizStatistics.submittedCount > 0 && (
                  <button
                    type="button"
                    disabled={deletingSubmissionId !== null}
                    onClick={() => void handleDeleteAllActiveQuizSubmissions()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold transition disabled:opacity-50"
                    title="Hapus seluruh daftar nilai & jawaban peserta pada kuis terpilih"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>
                      {deletingSubmissionId === -1
                        ? "Menghapus..."
                        : `Hapus Semua Nilai (${quizStatistics.submittedCount})`}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {/* Table of Participant Scores */}
            {visibleRoster.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500 space-y-2">
                <Users className="w-8 h-8 text-slate-300 mx-auto" />
                <div className="font-bold text-slate-700">
                  Tidak ada data peserta yang cocok dengan filter.
                </div>
                <p>Coba sesuaikan kata kunci pencarian atau ubah filter status.</p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50/90 border-b border-slate-200 text-[11px] font-extrabold uppercase text-slate-600">
                      <th className="py-3 px-3.5">Peserta</th>
                      <th className="py-3 px-3.5 text-center">Status Hasil</th>
                      <th className="py-3 px-3.5 text-center">Skor Kuis</th>
                      <th className="py-3 px-3.5 text-center">Durasi &amp; Percobaan</th>
                      <th className="py-3 px-3.5 text-center">Waktu Pengerjaan</th>
                      <th className="py-3 px-3.5 text-center">Proctoring</th>
                      <th className="py-3 px-3.5 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleRoster.map((row) => {
                      const initial = row.participantName
                        ? row.participantName
                            .split(" ")
                            .map((p) => p[0])
                            .slice(0, 2)
                            .join("")
                            .toUpperCase()
                        : "P";

                      return (
                        <tr
                          key={row.key}
                          className="hover:bg-slate-50/80 transition"
                        >
                          {/* 1. Peserta */}
                          <td className="py-3 px-3.5">
                            <div className="flex items-center gap-2.5">
                              <div className="w-8 h-8 rounded-full bg-slate-800 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                                {initial}
                              </div>
                              <div className="min-w-0">
                                <div className="font-bold text-slate-900 leading-tight">
                                  {row.participantName}
                                </div>
                                <div className="text-[10px] text-slate-500 mt-0.5 truncate max-w-xs">
                                  {row.unit}
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* 2. Status Hasil */}
                          <td className="py-3 px-3.5 text-center">
                            {row.status === "passed" ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200">
                                <Check className="w-3 h-3 text-emerald-600" />
                                Lulus KKM
                              </span>
                            ) : row.status === "remedial" ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-800 border border-rose-200">
                                <AlertCircle className="w-3 h-3 text-rose-600" />
                                Remedial
                              </span>
                            ) : row.status === "pending" ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-900 border border-amber-200">
                                <Hourglass className="w-3 h-3 text-amber-600" />
                                Menunggu Koreksi
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-500">
                                Belum Mengerjakan
                              </span>
                            )}
                          </td>

                          {/* 3. Skor Kuis */}
                          <td className="py-3 px-3.5 text-center">
                            {row.score !== null ? (
                              <div className="space-y-0.5">
                                <div className="font-mono text-base font-black text-slate-900">
                                  {row.score}
                                  <span className="text-[10px] font-normal text-slate-400">
                                    /100
                                  </span>
                                </div>
                                <div className="text-[9px] font-bold">
                                  {row.score >= row.kkm ? (
                                    <span className="text-emerald-700">
                                      &ge; KKM {row.kkm}%
                                    </span>
                                  ) : (
                                    <span className="text-rose-600">
                                      &lt; KKM {row.kkm}%
                                    </span>
                                  )}
                                </div>
                              </div>
                            ) : (
                              <span className="text-slate-400 font-mono">-</span>
                            )}
                          </td>

                          {/* 4. Durasi & Percobaan */}
                          <td className="py-3 px-3.5 text-center text-slate-600">
                            {row.submission ? (
                              <div className="space-y-0.5 text-[11px]">
                                <div className="font-semibold text-slate-800">
                                  {row.isRemedial
                                    ? `Remedial #${row.submission.remedialNumber || 2}`
                                    : "Percobaan #1"}
                                </div>
                                <div className="text-[10px] text-slate-500 flex items-center justify-center gap-1">
                                  <Clock className="w-2.5 h-2.5" />
                                  <span>
                                    {row.durationSeconds
                                      ? `${Math.floor(row.durationSeconds / 60)}m ${
                                          row.durationSeconds % 60
                                        }s`
                                      : "-"}
                                  </span>
                                </div>
                              </div>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>

                          {/* 5. Waktu Pengerjaan */}
                          <td className="py-3 px-3.5 text-center text-slate-600 text-[11px]">
                            {row.submittedAt ? (
                              <span className="font-mono font-medium">
                                {row.submittedAt}
                              </span>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>

                          {/* 6. Proctoring */}
                          <td className="py-3 px-3.5 text-center">
                            {row.hasAntiCheatViolation ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                                <ShieldAlert className="w-3 h-3 text-amber-600" />
                                Peringatan
                              </span>
                            ) : row.submission ? (
                              <span className="text-[10px] text-slate-500 font-medium">
                                0 Pelanggaran
                              </span>
                            ) : (
                              <span className="text-slate-400">-</span>
                            )}
                          </td>

                          {/* 7. Aksi */}
                          <td className="py-3 px-3.5 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {row.submission && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setInspectSubmission(row.submission || null)
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold transition inline-flex items-center gap-1 border border-blue-200"
                                  title="Lihat rincian lembar jawaban peserta"
                                >
                                  <Eye className="w-3 h-3 text-blue-600" />
                                  <span>Detail Jawaban</span>
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => openEditScoreModal(row)}
                                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition inline-flex items-center gap-1 border border-slate-200"
                                title={
                                  row.submission
                                    ? "Ubah / Koreksi Nilai Peserta"
                                    : "Beri Nilai Manual / Observasi"
                                }
                              >
                                <Edit3 className="w-3 h-3 text-purple-600" />
                                <span>{row.submission ? "Nilai" : "Input"}</span>
                              </button>

                              {row.submission && canDeleteSubmissionData && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleDeleteSubmission(row.submission!)
                                  }
                                  disabled={deletingSubmissionId !== null}
                                  className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold transition inline-flex items-center gap-1 border border-rose-200 disabled:opacity-60 disabled:cursor-not-allowed"
                                  title="Hapus data peserta ini dari daftar nilai & hasil pengerjaan"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>
                                    {deletingSubmissionId === row.submission.id
                                      ? "Menghapus..."
                                      : "Hapus"}
                                  </span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 3: INBOX KOREKSI MANUAL (ESAY & TUGAS)
         ===================================================================== */}
      {mainView === "grading" && (
        <TrainerSubmissionInboxPanel
          submissions={assessmentSubmissions}
          modules={modules}
          quizPackages={quizPackages}
          canGrade={can("grade_manual")}
          defaultStatusFilter="pending"
          title="Inbox Penilaian Manual (Esay & Tugas Mandiri)"
          subtitle="Periksa lampiran atau argumentasi peserta lintas modul, lakukan ACC, dan berikan nilai final serta feedback."
          onFinalizeGrade={handleFinalizeManualGrade}
          onInspectSubmission={(sub) => setInspectSubmission(sub)}
          onPreviewAttachment={(res) => setPreviewAttachment(res)}
        />
      )}

      {/* =====================================================================
          MODAL 1: RINCIAN LEMBAR JAWABAN PESERTA
         ===================================================================== */}
      {inspectSubmission && (
        <SubmissionDetailModal
          submission={inspectSubmission}
          modules={modules}
          mcQuestions={mcQuestions}
          quizPackage={
            quizPackages.find((p) => p.id === inspectSubmission.quizPackageId) ||
            activeScoreQuizPackage
          }
          passingGradeOverride={
            (
              quizPackages.find((p) => p.id === inspectSubmission.quizPackageId) ||
              activeScoreQuizPackage
            )?.passingGrade
          }
          detailSoalHref={
            inspectSubmission.quizPackageId || activeScoreQuizPackage?.id
              ? selectedModuleId > 0
                ? `/quiz/${encodeURIComponent(
                    inspectSubmission.quizPackageId || activeScoreQuizPackage!.id
                  )}/detail-soal?moduleId=${selectedModuleId}`
                : `/quiz/${encodeURIComponent(
                    inspectSubmission.quizPackageId || activeScoreQuizPackage!.id
                  )}/detail-soal`
              : undefined
          }
          onClose={() => setInspectSubmission(null)}
        />
      )}

      {/* =====================================================================
          MODAL 2: EDIT / INPUT SKOR PESERTA MANUAL OLEH TRAINER
         ===================================================================== */}
      {editingScoreRow && (
        <ModalPortal
          onClose={() => setEditingScoreRow(null)}
          zIndex={60}
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {editingScoreRow.submission
                    ? "Ubah / Koreksi Nilai Peserta"
                    : "Input Nilai Manual Peserta"}
                </h3>
                <p className="text-xs text-slate-500">
                  {editingScoreRow.submission?.participantName ||
                    editingScoreRow.enrollment?.fullName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingScoreRow(null)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveScoreModal} className="space-y-4">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1 text-xs">
                <div className="text-slate-500 font-medium">Paket Evaluasi:</div>
                <div className="font-bold text-slate-900">
                  [{editingScoreRow.quizPackage.category}]{" "}
                  {editingScoreRow.quizPackage.title}
                </div>
                <div className="text-[11px] text-purple-700">
                  Standar KKM: {editingScoreRow.quizPackage.passingGrade}%
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Nilai Angka (0 - 100)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={editScoreValue}
                  onChange={(e) => setEditScoreValue(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono font-bold bg-white focus:outline-none focus:ring-2 focus:ring-purple-500/20"
                  required
                />
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="chk-remedial"
                  checked={editIsRemedial}
                  onChange={(e) => setEditIsRemedial(e.target.checked)}
                  className="rounded border-slate-300 text-purple-600 focus:ring-purple-500"
                />
                <label
                  htmlFor="chk-remedial"
                  className="text-xs font-semibold text-slate-800"
                >
                  Tandai sebagai Hasil Remedial
                </label>
              </div>

              {editIsRemedial && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Nilai Sebelum Remedial
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={editScoreBefore}
                    onChange={(e) => setEditScoreBefore(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono bg-slate-50"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Catatan / Feedback Trainer
                </label>
                <textarea
                  rows={2}
                  value={editTrainerNote}
                  placeholder="Beri catatan penilaian untuk peserta..."
                  onChange={(e) => setEditTrainerNote(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-purple-500/20"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingScoreRow(null)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold shadow-sm"
                >
                  Simpan Nilai Peserta
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}

      {/* =====================================================================
          MODAL 3: EDIT MODUL TERKAIT
         ===================================================================== */}
      {editingModulesPkg && (
        <ModalPortal
          onClose={() => setEditingModulesPkg(null)}
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-base font-bold text-slate-900">
                Atur Modul Terkait: {editingModulesPkg.title}
              </h3>
              <button
                type="button"
                onClick={() => setEditingModulesPkg(null)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEditedModules} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Judul Quiz
                </label>
                <input
                  type="text"
                  value={draftEditTitle}
                  onChange={(e) => setDraftEditTitle(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold bg-white"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <OptionalDurationField
                  label="Durasi (Menit)"
                  labelClassName="block text-xs font-bold text-slate-700 uppercase"
                  value={draftEditMinutes}
                  onChange={(v) => setDraftEditMinutes(Number(v))}
                  defaultEnabledValue={25}
                  minWhenEnabled={1}
                  max={180}
                  accentColor="slate"
                  inputClassName="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-mono bg-white"
                />
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Standar KKM (%)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={draftEditKkm}
                    onChange={(e) => setDraftEditKkm(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-mono bg-white"
                  />
                </div>
              </div>

              <div>
                <QuizAttemptLimitField
                  compact
                  value={draftEditAttemptLimit}
                  onChange={setDraftEditAttemptLimit}
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-bold text-slate-700 uppercase">
                    Modul yang Terhubung (Opsional):
                  </label>
                  <span
                    className={`text-[10px] font-bold ${
                      draftLinkedModIds.length === 0 ? "text-emerald-700" : "text-purple-700"
                    }`}
                  >
                    {draftLinkedModIds.length === 0
                      ? "Mandiri (Tanpa Modul)"
                      : `${draftLinkedModIds.length} Modul`}
                  </span>
                </div>
                <div className="space-y-2 max-h-48 overflow-y-auto p-3 rounded-xl border border-slate-200 bg-slate-50">
                  {modules.length === 0 ? (
                    <div className="text-xs text-slate-500 text-center py-3">
                      Belum ada modul pembelajaran. Quiz akan disimpan sebagai{" "}
                      <strong>Mandiri (Tanpa Modul)</strong>.
                    </div>
                  ) : (
                    modules.map((m) => {
                      const isChecked = draftLinkedModIds.includes(m.id);
                      return (
                        <label
                          key={m.id}
                          className="flex items-center gap-2.5 text-xs text-slate-800 cursor-pointer hover:text-purple-700"
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => {
                              if (isChecked) {
                                setDraftLinkedModIds(
                                  draftLinkedModIds.filter((id) => id !== m.id)
                                );
                              } else {
                                setDraftLinkedModIds([...draftLinkedModIds, m.id]);
                              }
                            }}
                            className="rounded border-slate-300 text-purple-600 focus:ring-purple-500"
                          />
                          <span className="font-mono font-bold">[{m.moduleCode}]</span>
                          <span className="truncate">{m.moduleTitle}</span>
                        </label>
                      );
                    })
                  )}
                </div>
                <p className="text-[10px] text-slate-500 mt-1">
                  Opsional: kosongkan semua pilihan jika ingin menjadikan quiz ini Mandiri (Tanpa Modul).
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingModulesPkg(null)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold shadow-sm"
                >
                  Simpan Perubahan
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}

      {/* =====================================================================
          MODAL 4: KAITKAN QUIZ YANG SUDAH ADA
         ===================================================================== */}
      {isLinkExistingModalOpen && (
        <ModalPortal
          onClose={() => setIsLinkExistingModalOpen(false)}
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Kaitkan Quiz ke Modul {selectedModule?.moduleCode}
                </h3>
                <p className="text-xs text-slate-500">
                  Pilih Quiz dari modul lain untuk dibagikan ke modul ini.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsLinkExistingModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmLinkExisting} className="space-y-4">
              <div className="space-y-2 max-h-60 overflow-y-auto p-3 rounded-xl border border-slate-200 bg-slate-50">
                {unlinkedQuizPackages.length === 0 ? (
                  <div className="text-xs text-slate-500 text-center py-4">
                    Semua paket quiz sudah terhubung ke modul ini.
                  </div>
                ) : (
                  unlinkedQuizPackages.map((pkg) => {
                    const isChecked = selectedExistingIdsToLink.includes(pkg.id);
                    return (
                      <label
                        key={pkg.id}
                        className="flex items-start gap-2.5 text-xs text-slate-800 cursor-pointer p-2 rounded-lg hover:bg-white transition"
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => {
                            if (isChecked) {
                              setSelectedExistingIdsToLink(
                                selectedExistingIdsToLink.filter(
                                  (id) => id !== pkg.id
                                )
                              );
                            } else {
                              setSelectedExistingIdsToLink([
                                ...selectedExistingIdsToLink,
                                pkg.id,
                              ]);
                            }
                          }}
                          className="mt-0.5 rounded border-slate-300 text-purple-600 focus:ring-purple-500"
                        />
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 flex items-center gap-1.5">
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-purple-100 text-purple-800 font-semibold">
                              {pkg.category}
                            </span>
                            <span>{pkg.title}</span>
                          </div>
                          <div className="text-[10px] text-slate-500 mt-0.5">
                            {[
                              `KKM ${pkg.passingGrade}%`,
                              formatOptionalMinutes(pkg.estimatedMinutes),
                            ]
                              .filter(Boolean)
                              .join(" • ")}
                          </div>
                        </div>
                      </label>
                    );
                  })
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsLinkExistingModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={selectedExistingIdsToLink.length === 0}
                  className="px-4 py-2 rounded-xl bg-purple-700 hover:bg-purple-800 disabled:opacity-40 text-white text-xs font-bold shadow-sm"
                >
                  Kaitkan ({selectedExistingIdsToLink.length}) Quiz
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}

      <InAppResourceModal
        resource={previewAttachment}
        userId={currentUser?.id}
        onClose={() => setPreviewAttachment(null)}
      />

      <QuizShareModal
        pkg={shareModalPkg}
        onClose={() => setShareModalPkg(null)}
      />

      {duplicateSourcePkg && (
        <DuplicateQuizModal
          sourcePackage={duplicateSourcePkg}
          onClose={() => setDuplicateSourcePkg(null)}
        />
      )}
    </div>
  );
};





