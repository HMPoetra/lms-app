"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { ActionLoading } from "@/components/loading";
import {
  Award,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  ExternalLink,
  FileText,
  Gamepad2,
  History,
  Layers,
  Plus,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { withCsrfHeaders } from "@/lib/client-csrf";
import { useLMS, QUIZ_CATEGORIES } from "@/context/LMSContext";
import { useFeedback } from "@/context/FeedbackContext";
import {
  getApprovalBadgeMeta,
  resolveQuizPackageApprovalStatus,
} from "@/lib/lms-approval";
import { formatInvitationSummary, formatOptionalMinutes } from "@/lib/lms-audience";
import type {
  AssessmentDifficulty,
  AssessmentDistributionSnapshot,
  AssessmentSubmissionRecord,
  LearningActivityBucketItem,
  LearningActivityPair,
  LearningActivityType,
  ModuleQuizPackage,
  ParticipantInvitationRule,
  QuizCategory,
  RubricCriterion,
} from "@/lib/lms-types";
import { AudienceInvitationPanel } from "@/components/AudienceInvitationPanel";
import { MaterialFileDropzone } from "@/components/MaterialFileDropzone";
import { GamesActivityPlayer } from "@/components/GamesActivityPlayer";
import { ModalPortal } from "@/components/ui/ModalPortal";

const QuizManagementSection = dynamic(
  () =>
    import("@/components/QuizManagementSection").then(
      (m) => m.QuizManagementSection
    ),
  { ssr: false }
);

interface EvaluationRosterRow {
  enrollmentId: number;
  traineeId: string;
  traineeName: string;
  department: string;
  jobPosition: string;
  jobLevelId: number;
  jobLevel: string;
  company: string;
  moduleId: number;
  moduleCode: string;
  moduleTitle: string;
  trainingTitle: string;
  theoryScore: number;
  practiceScore: number;
  ttsScore: number;
  gamesScore: number;
  attendanceRate: number;
  presentCount: number;
  totalSessions: number;
  finalGrade: number;
  isPassed: boolean;
  status: string;
  trainerFeedback: string;
}

const ACTIVITY_TYPE_OPTIONS: Array<{ value: LearningActivityType; label: string; desc: string }> = [
  { value: "sop_ordering", label: "Urutan SOP Standar", desc: "Menyusun langkah SOP sesuai urutan baku." },
  { value: "matching", label: "Matching Games", desc: "Memasangkan istilah/konsep dengan penjelasan tepat." },
  { value: "drag_drop", label: "Drag & Drop Kategori", desc: "Mengelompokkan item ke dalam kategori kerja." },
  { value: "quiz_challenge", label: "Quiz Challenge", desc: "Tantangan cepat pencocokan konsep & istilah." },
  { value: "memory", label: "Memory Games", desc: "Permainan membalik kartu berpasangan berbasis ingatan." },
  { value: "scenario_case", label: "Scenario-Based Learning / Case Study", desc: "Analisis studi kasus skenario operasional." },
  { value: "problem_solving", label: "Problem Solving", desc: "Pemecahan masalah teknis & langkah korektif." },
];

export default function AssessmentsCenterPage() {
  const {
    currentUser,
    can,
    modules,
    jobLevels,
    jobPositions,
    quizPackages,
    assessmentSubmissions,
    assessmentDistributions,
    createQuizPackage,
    updateQuizPackageModules,
    submitForApproval,
    decideApproval,
    refreshStateFromServer,
  } = useLMS();
  const { notify } = useFeedback();

  const [activeTab, setActiveTab] = useState<
    "catalog" | "tts" | "games" | "distribution" | "evaluation" | "legacy_full"
  >("catalog");
  const [roster, setRoster] = useState<EvaluationRosterRow[]>([]);
  const [distributions, setDistributions] = useState<AssessmentDistributionSnapshot[]>([]);
  const [loadingApi, setLoadingApi] = useState(false);

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [catFilter, setCatFilter] = useState<string>("ALL");
  const [diffFilter, setDiffFilter] = useState<string>("ALL");

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newCategory, setNewCategory] = useState<QuizCategory>("Pilihan Ganda");
  const [newActivityType, setNewActivityType] = useState<LearningActivityType>("matching");
  const [newDifficulty, setNewDifficulty] = useState<AssessmentDifficulty>("Sedang");
  const [newQuestionCount, setNewQuestionCount] = useState<number>(10);
  const [newMinutes, setNewMinutes] = useState<number>(30);
  const [newKkm, setNewKkm] = useState<number>(75);
  const [newAttemptLimit, setNewAttemptLimit] = useState<number>(0);
  const [newStartAt, setNewStartAt] = useState("");
  const [newEndAt, setNewEndAt] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newLinkedModIds, setNewLinkedModIds] = useState<number[]>([]);
  const [newSubmitApproval, setNewSubmitApproval] = useState(false);

  // TTS editor state
  const ttsPackages = useMemo(
    () =>
      quizPackages.filter(
        (q) => q.category === "Tugas" || q.category === "Esay" || q.category === "Teka Teki Silang"
      ),
    [quizPackages]
  );
  const [selectedTtsId, setSelectedTtsId] = useState<string>("");
  const selectedTtsPkg = useMemo(
    () => ttsPackages.find((p) => p.id === selectedTtsId) || ttsPackages[0] || null,
    [ttsPackages, selectedTtsId]
  );
  const [ttsInstructions, setTtsInstructions] = useState("");
  const [ttsAttachmentUrl, setTtsAttachmentUrl] = useState("");
  const [ttsFormat, setTtsFormat] = useState<NonNullable<ModuleQuizPackage["submissionFormat"]>>("mixed");
  const [ttsDueAt, setTtsDueAt] = useState("");
  const [ttsRubric, setTtsRubric] = useState<RubricCriterion[]>([]);

  // Grade TTS submission modal
  const [gradingSub, setGradingSub] = useState<AssessmentSubmissionRecord | null>(null);
  const [rubricScoresInput, setRubricScoresInput] = useState<Record<string, number>>({});
  const [manualGradeScore, setManualGradeScore] = useState<number>(80);
  const [gradingNote, setGradingNote] = useState("");

  // Games editor state
  const gamesPackages = useMemo(
    () => quizPackages.filter((q) => q.category === "Games"),
    [quizPackages]
  );
  const [selectedGameId, setSelectedGameId] = useState<string>("");
  const selectedGamePkg = useMemo(
    () => gamesPackages.find((p) => p.id === selectedGameId) || gamesPackages[0] || null,
    [gamesPackages, selectedGameId]
  );
  const [gameActType, setGameActType] = useState<LearningActivityType>("matching");
  const [gameDiff, setGameDiff] = useState<AssessmentDifficulty>("Sedang");
  const [gameMinutes, setGameMinutes] = useState<number>(20);
  const [gameKkm, setGameKkm] = useState<number>(75);
  const [gameInstr, setGameInstr] = useState("");
  const [gameScenario, setGameScenario] = useState("");
  const [gameSolutionGuide, setGameSolutionGuide] = useState("");
  const [gamePairs, setGamePairs] = useState<LearningActivityPair[]>([]);
  const [gameBucketsText, setGameBucketsText] = useState("");
  const [gameBucketItems, setGameBucketItems] = useState<LearningActivityBucketItem[]>([]);
  const [previewingGame, setPreviewingGame] = useState(false);

  // Distribution tab state
  const [distPkgId, setDistPkgId] = useState<string>("");
  const selectedDistPkg = useMemo(
    () => quizPackages.find((q) => q.id === distPkgId) || quizPackages[0] || null,
    [quizPackages, distPkgId]
  );
  const [serverAudiencePreview, setServerAudiencePreview] = useState<{
    matchedCount: number;
    preview: Array<{
      userId: string;
      fullName: string;
      department: string;
      jobLevel: string;
      reasons: string[];
    }>;
  } | null>(null);

  // Evaluation tab filters & modal
  const [evalDeptFilter, setEvalDeptFilter] = useState("ALL");
  const [evalLevelFilter, setEvalLevelFilter] = useState("ALL");
  const [evalModFilter, setEvalModFilter] = useState("ALL");
  const [evalSearch, setEvalSearch] = useState("");
  const [evalModalRow, setEvalModalRow] = useState<EvaluationRosterRow | null>(null);
  const [evalTheoryInput, setEvalTheoryInput] = useState<number>(0);
  const [evalPracticeInput, setEvalPracticeInput] = useState<number>(0);
  const [evalFeedbackInput, setEvalFeedbackInput] = useState("");
  const [savingApi, setSavingApi] = useState(false);

  const loadAssessmentApi = useCallback(async () => {
    setLoadingApi(true);
    try {
      const res = await fetch("/api/assessments", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        distributions?: AssessmentDistributionSnapshot[];
        evaluationRoster?: EvaluationRosterRow[];
      };
      if (res.ok && json.ok) {
        setDistributions(json.distributions || []);
        setRoster(json.evaluationRoster || []);
      }
    } finally {
      setLoadingApi(false);
    }
  }, []);

  useEffect(() => {
    void loadAssessmentApi();
  }, [loadAssessmentApi]);

  // Hydrate TTS form when selection changes
  useEffect(() => {
    if (!selectedTtsPkg) return;
    setTtsInstructions(selectedTtsPkg.instructions || "");
    setTtsAttachmentUrl(selectedTtsPkg.attachmentUrl || "");
    setTtsFormat(selectedTtsPkg.submissionFormat || "mixed");
    setTtsDueAt(selectedTtsPkg.dueAt || "");
    setTtsRubric(
      selectedTtsPkg.rubricCriteria && selectedTtsPkg.rubricCriteria.length > 0
        ? selectedTtsPkg.rubricCriteria
        : [
          { id: "rc-1", title: "Ketepatan Analisis & Isi", maxPoints: 50, weight: 50 },
          { id: "rc-2", title: "Kelengkapan Langkah & Format", maxPoints: 50, weight: 50 },
        ]
    );
  }, [selectedTtsPkg]);

  // Hydrate Games form when selection changes
  useEffect(() => {
    if (!selectedGamePkg) return;
    const cfg = selectedGamePkg.gamesConfig;
    setGameActType(selectedGamePkg.activityType || cfg?.activityType || "matching");
    setGameDiff(selectedGamePkg.difficulty || "Sedang");
    setGameMinutes(selectedGamePkg.estimatedMinutes ?? 20);
    setGameKkm(selectedGamePkg.passingGrade ?? 75);
    setGameInstr(cfg?.instructions || selectedGamePkg.instructions || "");
    setGameScenario(cfg?.prompt || "");
    setGameSolutionGuide(cfg?.expectedApproach || "");
    setGamePairs(
      cfg?.pairs && cfg.pairs.length > 0
        ? cfg.pairs
        : [
          { id: "pair-1", left: "ONT / Modem Merah (LOS)", right: "Cek putus fiber / konektor ODP" },
          { id: "pair-2", left: "Redaman Optik -28 dBm", right: "Bersihkan patchcord & periksa splice" },
        ]
    );
    setGameBucketsText((cfg?.categories || ["Layer Fisik", "Layer Layanan"]).join(", "));
    setGameBucketItems(
      cfg?.bucketItems && cfg.bucketItems.length > 0
        ? cfg.bucketItems
        : [
          { id: "bi-1", label: "Sambungan Dropcore ODP", category: "Layer Fisik" },
          { id: "bi-2", label: "Konfigurasi PPPoE / VLAN", category: "Layer Layanan" },
        ]
    );
  }, [selectedGamePkg]);

  const postAssessmentAction = async (
    action: string,
    payload: Record<string, unknown>
  ): Promise<{ ok: boolean; error?: string; data?: Record<string, unknown> }> => {
    setSavingApi(true);
    try {
      const res = await fetch("/api/assessments", {
        method: "POST", credentials: "same-origin", headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ action, payload }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        data?: Record<string, unknown>;
      };
      if (!res.ok || !json.ok) {
        return { ok: false, error: json.error || "Gagal menyimpan perubahan assessment." };
      }
      await Promise.all([refreshStateFromServer({ silent: true }), loadAssessmentApi()]);
      return { ok: true, data: json.data };
    } finally {
      setSavingApi(false);
    }
  };

  const handleCreatePackage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    const created = createQuizPackage({
      title: newTitle.trim(),
      category: newCategory,
      linkedModuleIds: newLinkedModIds,
      estimatedMinutes: newMinutes,
      passingGrade: newKkm,
      attemptLimit: newAttemptLimit,
      description: newDescription.trim() || undefined,
      difficulty: newDifficulty,
      questionCount: newQuestionCount,
      startAt: newStartAt || undefined,
      endAt: newEndAt || undefined,
      submitForApproval: newSubmitApproval,
      activityType: newCategory === "Games" ? newActivityType : undefined,
    });
    notify({
      type: "success",
      title: "Paket Assessment Dibuat",
      message: `"${created.title}" tersimpan dengan status ${newSubmitApproval ? "Pending Approval" : "Draft"}.`,
    });
    setCreateOpen(false);
    setNewTitle("");
    setNewDescription("");
    setNewLinkedModIds([]);
    await loadAssessmentApi();
  };

  const handleSaveTtsConfig = async () => {
    if (!selectedTtsPkg) return;
    const res = await postAssessmentAction("UPSERT_TTS_CONFIG", {
      quizPackageId: selectedTtsPkg.id,
      instructions: ttsInstructions,
      attachmentUrl: ttsAttachmentUrl,
      submissionFormat: ttsFormat,
      dueAt: ttsDueAt,
      rubricCriteria: ttsRubric,
    });
    if (!res.ok) {
      notify({ type: "error", message: res.error || "Gagal menyimpan konfigurasi TTS." });
      return;
    }
    notify({ type: "success", message: `Konfigurasi TTS "${selectedTtsPkg.title}" berhasil diperbarui.` });
  };

  const handleSaveGamesConfig = async () => {
    if (!selectedGamePkg) return;
    const buckets = gameBucketsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await postAssessmentAction("UPSERT_GAMES_ACTIVITY_CONFIG", {
      quizPackageId: selectedGamePkg.id,
      activityType: gameActType,
      difficulty: gameDiff,
      estimatedMinutes: gameMinutes,
      passingGrade: gameKkm,
      gamesConfig: {
        activityType: gameActType,
        difficulty: gameDiff,
        instructions: gameInstr,
        prompt: gameScenario || undefined,
        expectedApproach: gameSolutionGuide || undefined,
        pairs: gamePairs,
        categories: buckets,
        bucketItems: gameBucketItems,
      },
    });
    if (!res.ok) {
      notify({ type: "error", message: res.error || "Gagal menyimpan konfigurasi aktivitas." });
      return;
    }
    notify({ type: "success", message: `Aktivitas "${selectedGamePkg.title}" berhasil disimpan.` });
  };

  const handleGradeWithRubric = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gradingSub) return;
    const res = await postAssessmentAction("GRADE_SUBMISSION_WITH_RUBRIC", {
      submissionId: gradingSub.id,
      rubricScores: rubricScoresInput,
      score: manualGradeScore,
      trainerNote: gradingNote,
    });
    if (!res.ok) {
      notify({ type: "error", message: res.error || "Gagal menyimpan nilai rubrik." });
      return;
    }
    notify({ type: "success", message: `Penilaian ${gradingSub.participantName} tersimpan.` });
    setGradingSub(null);
  };

  const handlePublishDistribution = async (
    rule: ParticipantInvitationRule
  ): Promise<{ ok: boolean; enrolledCount?: number; error?: string }> => {
    if (!selectedDistPkg) return { ok: false, error: "Pilih paket assessment terlebih dahulu." };
    const res = await postAssessmentAction("PUBLISH_ASSESSMENT_DISTRIBUTION", {
      quizPackageId: selectedDistPkg.id,
      targetConfig: rule,
      autoEnrollLinkedModules: true,
    });
    if (!res.ok) return { ok: false, error: res.error };
    const enrolledCount = Number(res.data?.enrolledCount || 0);
    return { ok: true, enrolledCount };
  };

  const handleServerPreviewAudience = async (rule: ParticipantInvitationRule) => {
    const res = await fetch("/api/assessments/preview-audience", {
      method: "POST", credentials: "same-origin", headers: withCsrfHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ targetConfig: rule }),
    });
    const json = await res.json();
    if (json.ok) {
      setServerAudiencePreview({
        matchedCount: json.matchedCount || 0,
        preview: json.preview || [],
      });
    }
  };

  const handleSaveEvaluationModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evalModalRow) return;
    const res = await postAssessmentAction("SAVE_PARTICIPANT_COMPETENCE_EVALUATION", {
      enrollmentId: evalModalRow.enrollmentId,
      theoryScore: evalTheoryInput,
      practiceScore: evalPracticeInput,
      trainerFeedback: evalFeedbackInput,
    });
    if (!res.ok) {
      notify({ type: "error", message: res.error || "Gagal menyimpan evaluasi peserta." });
      return;
    }
    notify({ type: "success", message: `Evaluasi ${evalModalRow.traineeName} berhasil diperbarui.` });
    setEvalModalRow(null);
  };

  const filteredPackages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return quizPackages.filter((p) => {
      if (catFilter !== "ALL" && p.category !== catFilter) return false;
      if (diffFilter !== "ALL" && (p.difficulty || "") !== diffFilter) return false;
      if (q && !`${p.title} ${p.description || ""} ${p.category}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [quizPackages, catFilter, diffFilter, searchQuery]);

  const ttsSubmissions = useMemo(() => {
    return assessmentSubmissions
      .filter((s) =>
        selectedTtsPkg
          ? s.quizPackageId === selectedTtsPkg.id
          : s.category === "Tugas" || s.category === "Esay" || s.category === "Teka Teki Silang"
      )
      .sort((a, b) => b.id - a.id);
  }, [assessmentSubmissions, selectedTtsPkg]);

  const distinctDepartments = useMemo(
    () =>
      Array.from(
        new Set(
          jobPositions
            .map((p) => p.department)
            .concat(roster.map((r) => r.department))
            .filter((d) => Boolean(d && d !== "-"))
        )
      ).sort(),
    [jobPositions, roster]
  );

  const filteredRoster = useMemo(() => {
    const q = evalSearch.trim().toLowerCase();
    return roster.filter((r) => {
      if (evalDeptFilter !== "ALL" && r.department !== evalDeptFilter) return false;
      if (evalLevelFilter !== "ALL" && String(r.jobLevelId) !== evalLevelFilter) return false;
      if (evalModFilter !== "ALL" && String(r.moduleId) !== evalModFilter) return false;
      if (
        q &&
        !`${r.traineeName} ${r.department} ${r.jobLevel} ${r.moduleTitle} ${r.trainingTitle}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [roster, evalDeptFilter, evalLevelFilter, evalModFilter, evalSearch]);

  const displayedDistributions =
    distributions.length > 0 ? distributions : assessmentDistributions;

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center shrink-0">
            <ClipboardCheck className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">
              Manajemen Assessment, Distribusi &amp; Evaluasi Peserta
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Kelola Quiz, TTS (Tugas/Tes Tertulis &amp; Teka-Teki Silang), Games &amp; Learning Activities, distribusi dinamis multi-kriteria dengan snapshot, dan evaluasi kompetensi.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadAssessmentApi()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
          >
            {loadingApi ? (
              <ActionLoading inline label="Menyegarkan Data..." />
            ) : (
              <>
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Segarkan Data</span>
              </>
            )}
          </button>
          {can("manage_quiz") && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
            >
              <Plus className="w-4 h-4" />
              Buat Assessment Baru
            </button>
          )}
        </div>
      </div>

      {/* Sub-Navigation Tabs */}
      <div className="bg-white rounded-2xl border border-slate-200 p-2 flex flex-wrap gap-1.5">
        {(
          [
            { id: "catalog", label: `Quiz & Katalog (${quizPackages.length})`, Icon: ClipboardCheck },
            { id: "tts", label: `TTS Manajemen (${ttsPackages.length})`, Icon: FileText },
            { id: "games", label: `Games & Aktivitas (${gamesPackages.length})`, Icon: Gamepad2 },
            { id: "distribution", label: `Distribusi & Snapshot (${displayedDistributions.length})`, Icon: Users },
            { id: "evaluation", label: `Evaluasi Peserta (${roster.length})`, Icon: UserCheck },
            { id: "legacy_full", label: "Bank Soal & Monitor Lengkap", Icon: SlidersHorizontal },
          ] as const
        ).map((tab) => {
          const Icon = tab.Icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition ${activeTab === tab.id
                ? "bg-blue-600 text-white"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: QUIZ & CATALOG */}
      {activeTab === "catalog" && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari judul assessment, kategori..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs"
              />
            </div>
            <select
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value)}
              aria-label="Filter kategori assessment"
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium"
            >
              <option value="ALL">Semua Kategori</option>
              {QUIZ_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={diffFilter}
              onChange={(e) => setDiffFilter(e.target.value)}
              aria-label="Filter tingkat kesulitan"
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium"
            >
              <option value="ALL">Semua Kesulitan</option>
              <option value="Basic">Basic</option>
              <option value="Intermediate">Intermediate</option>
              <option value="Advanced">Advanced</option>
            </select>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredPackages.map((pkg) => {
              const apSt = resolveQuizPackageApprovalStatus(pkg);
              const apMeta = getApprovalBadgeMeta(apSt);
              return (
                <div
                  key={pkg.id}
                  className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between space-y-4"
                >
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                        {pkg.category}
                      </span>
                      {pkg.difficulty && (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                          {pkg.difficulty}
                        </span>
                      )}
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${apMeta.badgeClass}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${apMeta.dotClass}`} />
                        {apMeta.label}
                      </span>
                    </div>

                    <div>
                      <h3 className="text-sm font-bold text-slate-900">{pkg.title}</h3>
                      <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">
                        {pkg.description || "Tidak ada deskripsi tambahan."}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2 text-[11px] text-slate-600">
                      <span className="px-2 py-0.5 rounded bg-slate-50 border border-slate-200">
                        KKM {pkg.passingGrade}%
                      </span>
                      {formatOptionalMinutes(pkg.estimatedMinutes, "compact") && (
                        <span className="px-2 py-0.5 rounded bg-slate-50 border border-slate-200 inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {formatOptionalMinutes(pkg.estimatedMinutes, "compact")}
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded bg-slate-50 border border-slate-200">
                        Percobaan: {pkg.attemptLimit ? `${pkg.attemptLimit}x` : "Tak Terbatas"}
                      </span>
                    </div>

                    {pkg.rejectionReason && (
                      <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                        Catatan: {pkg.rejectionReason}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-3 border-t border-slate-100">
                    <Link
                      href={`/quiz/${encodeURIComponent(pkg.id)}/detail-soal`}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1"
                    >
                      Detail Soal
                      <ExternalLink className="w-3 h-3" />
                    </Link>
                    {(apSt === "Draft" || apSt === "Revision Required" || apSt === "Rejected") && (
                      <button
                        type="button"
                        onClick={async () => {
                          const r = await submitForApproval({
                            entityType: "quiz",
                            entityId: pkg.id,
                          });
                          if (r.ok) notify({ type: "success", message: `"${pkg.title}" diajukan ke Head Admin.` });
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                      >
                        <Send className="w-3 h-3" />
                        Ajukan Approval
                      </button>
                    )}
                    {currentUser?.role === "kepala_admin" && apSt !== "Approved" && (
                      <button
                        type="button"
                        onClick={async () => {
                          const r = await decideApproval({
                            entityType: "quiz",
                            entityId: pkg.id,
                            toStatus: "Approved",
                          });
                          if (r.ok) notify({ type: "success", message: `"${pkg.title}" disetujui.` });
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        Approve
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setDistPkgId(pkg.id);
                        setActiveTab("distribution");
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[11px] font-semibold"
                    >
                      Distribusi
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: TTS MANAGEMENT & RUBRIC GRADING */}
      {activeTab === "tts" && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
            {/* Package selector + config */}
            <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <h2 className="text-base font-bold text-slate-900">
                  Konfigurasi TTS (Tugas / Tes Tertulis &amp; Teka-Teki Silang)
                </h2>
                <select
                  value={selectedTtsPkg?.id || ""}
                  onChange={(e) => setSelectedTtsId(e.target.value)}
                  aria-label="Pilih paket TTS"
                  className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold"
                >
                  {ttsPackages.map((p) => (
                    <option key={p.id} value={p.id}>
                      [{p.category}] {p.title}
                    </option>
                  ))}
                </select>
              </div>

              {selectedTtsPkg ? (
                <div className="space-y-4 text-xs">
                  {selectedTtsPkg.category === "Teka Teki Silang" && (
                    <div className="rounded-xl bg-blue-50 border border-blue-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-blue-900">
                      <span>Paket ini menggunakan editor kotak Teka-Teki Silang 2D.</span>
                      <Link
                        href={`/quiz/${encodeURIComponent(selectedTtsPkg.id)}/detail-soal`}
                        className="font-bold underline"
                      >
                        Buka Editor Clue Crossword ↗
                      </Link>
                    </div>
                  )}

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Instruksi Tugas / Tes Tertulis
                    </label>
                    <textarea
                      rows={3}
                      value={ttsInstructions}
                      onChange={(e) => setTtsInstructions(e.target.value)}
                      placeholder="Tuliskan instruksi lengkap pengumpulan dan standar penulisan jawaban..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Format Pengumpulan Peserta
                      </label>
                      <select
                        value={ttsFormat}
                        onChange={(e) =>
                          setTtsFormat(
                            e.target.value as NonNullable<ModuleQuizPackage["submissionFormat"]>
                          )
                        }
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                      >
                        <option value="mixed">Teks, File, &amp; Link Bebas (Mixed)</option>
                        <option value="text">Esai / Teks Tertulis Saja</option>
                        <option value="file">Unggah Dokumen / PDF Saja</option>
                        <option value="url">Tautan Google Drive / Repositori</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Batas Waktu (Deadline)
                      </label>
                      <input
                        type="datetime-local"
                        value={ttsDueAt}
                        onChange={(e) => setTtsDueAt(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="block font-semibold text-slate-700">
                      File Pendukung TTS (PDF / DOCX / PPTX / TXT / MD / Gambar)
                    </label>
                    <MaterialFileDropzone
                      mode="quiz_attachment"
                      currentUrl={ttsAttachmentUrl}
                      onUploaded={(info) => setTtsAttachmentUrl(info.url)}
                      compact
                    />
                  </div>

                  {/* Rubric Criteria Builder */}
                  <div className="space-y-2 pt-2 border-t border-slate-100">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-800">
                        Rubrik Penilaian &amp; Bobot Nilai
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setTtsRubric((prev) => [
                            ...prev,
                            {
                              id: `rc-${Date.now()}`,
                              title: "Kriteria Baru",
                              maxPoints: 25,
                              weight: 25,
                            },
                          ])
                        }
                        className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold"
                      >
                        + Tambah Kriteria Rubrik
                      </button>
                    </div>
                    <div className="space-y-2">
                      {ttsRubric.map((rc, idx) => (
                        <div
                          key={rc.id}
                          className="grid grid-cols-12 gap-2 items-center bg-slate-50 border border-slate-200 rounded-xl p-2"
                        >
                          <input
                            type="text"
                            value={rc.title}
                            onChange={(e) =>
                              setTtsRubric((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x))
                              )
                            }
                            placeholder="Nama Kriteria"
                            className="col-span-6 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                          />
                          <div className="col-span-2">
                            <input
                              type="number"
                              min={1}
                              value={rc.maxPoints}
                              onChange={(e) =>
                                setTtsRubric((prev) =>
                                  prev.map((x, i) =>
                                    i === idx ? { ...x, maxPoints: Number(e.target.value || 10) } : x
                                  )
                                )
                              }
                              title="Skor Maks"
                              className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white"
                            />
                          </div>
                          <div className="col-span-3 flex items-center gap-1">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={rc.weight ?? 0}
                              onChange={(e) =>
                                setTtsRubric((prev) =>
                                  prev.map((x, i) =>
                                    i === idx
                                      ? { ...x, weight: Number(e.target.value || 0) }
                                      : x
                                  )
                                )
                              }
                              title="Bobot (%)"
                              className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white"
                            />
                            <span className="text-slate-500">%</span>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setTtsRubric((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="col-span-1 p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={savingApi}
                      onClick={() => void handleSaveTtsConfig()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" />
                      Simpan Pengaturan TTS
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  Belum ada paket bertipe Tugas, Esay, atau Teka Teki Silang. Klik &ldquo;Buat Assessment Baru&rdquo;.
                </p>
              )}
            </div>

            {/* Grading Queue for TTS */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">
                Antrean Penilaian Trainer ({ttsSubmissions.length})
              </h3>
              <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-1">
                {ttsSubmissions.length === 0 ? (
                  <p className="text-xs text-slate-500">Belum ada pengumpulan peserta.</p>
                ) : (
                  ttsSubmissions.map((sub) => (
                    <div
                      key={sub.id}
                      className="rounded-xl border border-slate-200 p-3 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-slate-900 truncate">{sub.participantName}</strong>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${sub.reviewStatus === "pending_review"
                            ? "bg-amber-50 text-amber-800 border-amber-200"
                            : "bg-emerald-50 text-emerald-700 border-emerald-200"
                            }`}
                        >
                          {sub.reviewStatus === "pending_review"
                            ? "Butuh Penilaian"
                            : `Nilai: ${sub.score}`}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        {sub.category} · Dikirim {sub.submittedAt}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setGradingSub(sub);
                          setManualGradeScore(sub.score || 80);
                          setGradingNote(sub.trainerNote || "");
                          const initMap: Record<string, number> = {};
                          for (const rc of ttsRubric) {
                            initMap[rc.id] = Math.round((rc.maxPoints * (sub.score || 80)) / 100);
                          }
                          setRubricScoresInput(initMap);
                        }}
                        className="w-full py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold"
                      >
                        Nilai dengan Rubrik
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: GAMES & LEARNING ACTIVITIES */}
      {activeTab === "games" && (
        <div className="space-y-5">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Games &amp; Learning Activities Configurator
                </h2>
                <p className="text-xs text-slate-500">
                  Mendukung Urutan SOP, Matching Games, Drag &amp; Drop, Quiz Challenge, Memory Games, Scenario Case Study, dan Problem Solving.
                </p>
              </div>
              <select
                value={selectedGamePkg?.id || ""}
                onChange={(e) => setSelectedGameId(e.target.value)}
                aria-label="Pilih paket games"
                className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold"
              >
                {gamesPackages.map((g) => (
                  <option key={g.id} value={g.id}>
                    [{g.category}] {g.title}
                  </option>
                ))}
              </select>
            </div>

            {selectedGamePkg ? (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-slate-700 mb-1">
                      Mode Aktivitas Interaktif
                    </label>
                    <select
                      value={gameActType}
                      onChange={(e) => setGameActType(e.target.value as LearningActivityType)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                    >
                      {ACTIVITY_TYPE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Tingkat Kesulitan
                    </label>
                    <select
                      value={gameDiff}
                      onChange={(e) => setGameDiff(e.target.value as AssessmentDifficulty)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                    >
                      <option value="Mudah">Mudah</option>
                      <option value="Sedang">Sedang</option>
                      <option value="Sulit">Sulit</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Durasi (Menit) / KKM (%)
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="number"
                        min={0}
                        value={gameMinutes}
                        onChange={(e) => setGameMinutes(Number(e.target.value || 0))}
                        className="px-2.5 py-2 rounded-xl border border-slate-200"
                      />
                      <input
                        type="number"
                        min={40}
                        max={100}
                        value={gameKkm}
                        onChange={(e) => setGameKkm(Number(e.target.value || 75))}
                        className="px-2.5 py-2 rounded-xl border border-slate-200"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Instruksi Aktivitas
                  </label>
                  <textarea
                    rows={2}
                    value={gameInstr}
                    onChange={(e) => setGameInstr(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>

                {(gameActType === "matching" ||
                  gameActType === "quiz_challenge" ||
                  gameActType === "memory") && (
                    <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-800">
                          Pasangan Konsep / Kartu ({gamePairs.length})
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setGamePairs((prev) => [
                              ...prev,
                              { id: `p-${Date.now()}`, left: "", right: "" },
                            ])
                          }
                          className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 font-semibold text-slate-700"
                        >
                          + Tambah Pasangan
                        </button>
                      </div>
                      {gamePairs.map((pair, idx) => (
                        <div key={pair.id} className="grid grid-cols-11 gap-2 items-center">
                          <input
                            type="text"
                            value={pair.left}
                            placeholder="Istilah / Sisi Kiri"
                            onChange={(e) =>
                              setGamePairs((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, left: e.target.value } : x
                                )
                              )
                            }
                            className="col-span-5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                          />
                          <input
                            type="text"
                            value={pair.right}
                            placeholder="Pasangan Tepat / Sisi Kanan"
                            onChange={(e) =>
                              setGamePairs((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, right: e.target.value } : x
                                )
                              )
                            }
                            className="col-span-5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                          />
                          <button
                            type="button"
                            onClick={() => setGamePairs((prev) => prev.filter((_, i) => i !== idx))}
                            className="col-span-1 p-1.5 text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                {gameActType === "drag_drop" && (
                  <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                    <div>
                      <label className="block font-bold text-slate-800 mb-1">
                        Nama Kategori / Bucket (pisahkan dengan koma)
                      </label>
                      <input
                        type="text"
                        value={gameBucketsText}
                        onChange={(e) => setGameBucketsText(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-800">
                        Item Pengelompokan ({gameBucketItems.length})
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setGameBucketItems((prev) => [
                            ...prev,
                            { id: `bi-${Date.now()}`, label: "", category: "" },
                          ])
                        }
                        className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 font-semibold"
                      >
                        + Tambah Item
                      </button>
                    </div>
                    {gameBucketItems.map((it, idx) => (
                      <div key={it.id} className="grid grid-cols-11 gap-2 items-center">
                        <input
                          type="text"
                          value={it.label}
                          placeholder="Teks Item"
                          onChange={(e) =>
                            setGameBucketItems((prev) =>
                              prev.map((x, i) =>
                                i === idx ? { ...x, label: e.target.value } : x
                              )
                            )
                          }
                          className="col-span-6 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                        />
                        <input
                          type="text"
                          value={it.category}
                          placeholder="Nama Bucket Target"
                          onChange={(e) =>
                            setGameBucketItems((prev) =>
                              prev.map((x, i) =>
                                i === idx ? { ...x, category: e.target.value } : x
                              )
                            )
                          }
                          className="col-span-4 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setGameBucketItems((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="col-span-1 p-1.5 text-rose-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {(gameActType === "scenario_case" || gameActType === "problem_solving") && (
                  <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                    <div>
                      <label className="block font-bold text-slate-800 mb-1">
                        Skenario Kasus / Pernyataan Masalah
                      </label>
                      <textarea
                        rows={3}
                        value={gameScenario}
                        onChange={(e) => setGameScenario(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-800 mb-1">
                        Panduan Kunci Penyelesaian (Internal Trainer)
                      </label>
                      <textarea
                        rows={2}
                        value={gameSolutionGuide}
                        onChange={(e) => setGameSolutionGuide(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
                      />
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPreviewingGame((v) => !v)}
                      className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 font-semibold text-slate-700"
                    >
                      {previewingGame ? "Tutup Uji Coba Player" : "Uji Coba Interaktif"}
                    </button>
                    <Link
                      href={`/quiz/${encodeURIComponent(selectedGamePkg.id)}/detail-soal`}
                      className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 font-semibold text-slate-700"
                    >
                      Editor Urutan SOP ↗
                    </Link>
                  </div>
                  <button
                    type="button"
                    disabled={savingApi}
                    onClick={() => void handleSaveGamesConfig()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Simpan Aktivitas Games
                  </button>
                </div>

                {previewingGame && (
                  <GamesActivityPlayer
                    pkg={{
                      ...selectedGamePkg,
                      activityType: gameActType,
                      difficulty: gameDiff,
                      passingGrade: gameKkm,
                      gamesConfig: {
                        activityType: gameActType,
                        difficulty: gameDiff,
                        instructions: gameInstr,
                        prompt: gameScenario || undefined,
                        pairs: gamePairs,
                        categories: gameBucketsText
                          .split(",")
                          .map((s) => s.trim())
                          .filter(Boolean),
                        bucketItems: gameBucketItems,
                      },
                    }}
                  />
                )}
              </div>
            ) : (
              <p className="text-slate-500">
                Belum ada paket kategori Games atau Case Study. Klik &ldquo;Buat Assessment Baru&rdquo;.
              </p>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: DYNAMIC DISTRIBUTION & SNAPSHOTS */}
      {activeTab === "distribution" && (
        <div className="space-y-5">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Konfigurasi Distribusi Assessment Dinamis &amp; Snapshot
                </h2>
                <p className="text-xs text-slate-500">
                  Pilih assessment berstatus Approved, kombinasikan target peserta, periksa preview server, lalu kunci snapshot distribusi.
                </p>
              </div>
              <select
                value={selectedDistPkg?.id || ""}
                onChange={(e) => {
                  setDistPkgId(e.target.value);
                  setServerAudiencePreview(null);
                }}
                aria-label="Pilih paket assessment untuk distribusi"
                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold"
              >
                {quizPackages.map((p) => (
                  <option key={p.id} value={p.id}>
                    [{resolveQuizPackageApprovalStatus(p)}] {p.title} ({p.category})
                  </option>
                ))}
              </select>
            </div>

            {selectedDistPkg && (
              <>
                {resolveQuizPackageApprovalStatus(selectedDistPkg) !== "Approved" && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 shrink-0 text-amber-600" />
                    <span>
                      Status assessment saat ini adalah{" "}
                      <strong>{resolveQuizPackageApprovalStatus(selectedDistPkg)}</strong>. Harus disetujui Head Admin (Approved) terlebih dahulu sebelum snapshot distribusi dikunci.
                    </span>
                  </div>
                )}

                <AudienceInvitationPanel
                  title={`Target Peserta: ${selectedDistPkg.title}`}
                  subtitle="Dapat memadukan Job Level, Department, Jabatan, Perusahaan, Program Pelatihan, Kelas/Batch, dan Perorangan."
                  initialRule={selectedDistPkg.invitedAudience}
                  saveLabel="Publikasikan & Kunci Snapshot Target"
                  autoEnrollLabel="Otomatis daftarkan peserta cocok ke modul terkait (deduplikasi)"
                  onSave={async (rule) => {
                    await handleServerPreviewAudience(rule);
                    return handlePublishDistribution(rule);
                  }}
                />

                {selectedDistPkg.invitedAudience && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 bg-slate-50 rounded-xl border border-slate-200 px-4 py-2.5">
                    <span>
                      Target Tersimpan: <strong>{formatInvitationSummary(selectedDistPkg.invitedAudience, jobLevels)}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void handleServerPreviewAudience(selectedDistPkg.invitedAudience!)
                      }
                      className="text-blue-600 font-semibold hover:underline"
                    >
                      Verifikasi Hitungan Server
                    </button>
                  </div>
                )}

                {serverAudiencePreview && (
                  <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-4 text-xs space-y-2">
                    <p className="font-bold text-blue-900">
                      Verifikasi Server: {serverAudiencePreview.matchedCount} Peserta Terpilih
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {serverAudiencePreview.preview.slice(0, 12).map((u) => (
                        <span
                          key={u.userId}
                          className="px-2 py-0.5 rounded-full bg-white border border-blue-200 text-[11px] font-medium text-slate-700"
                        >
                          {u.fullName} ({u.department} · {u.jobLevel})
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Snapshot Distribution History */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
              <History className="w-4 h-4 text-blue-600" />
              <h3 className="text-sm font-bold text-slate-900">
                Riwayat Snapshot Distribusi ({displayedDistributions.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                    <th className="py-3 px-4">Waktu Publikasi</th>
                    <th className="py-3 px-4">Assessment</th>
                    <th className="py-3 px-4">Ringkasan Kriteria Target</th>
                    <th className="py-3 px-4">Jumlah Peserta</th>
                    <th className="py-3 px-4">Status Snapshot</th>
                    <th className="py-3 px-4">Penerbit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {displayedDistributions.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        Belum ada snapshot distribusi assessment yang dikunci.
                      </td>
                    </tr>
                  ) : (
                    displayedDistributions.map((d) => (
                      <tr key={d.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 text-slate-500 tabular-nums whitespace-nowrap">
                          {d.publishedAt.slice(0, 16).replace("T", " ")}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{d.title}</div>
                          <div className="text-[11px] text-slate-500">{d.category}</div>
                        </td>
                        <td className="py-3 px-4 text-slate-700 max-w-xs">
                          {formatInvitationSummary(d.targetConfig, jobLevels)}
                        </td>
                        <td className="py-3 px-4 font-bold text-blue-700 tabular-nums">
                          {d.matchedCount} peserta
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${d.status === "published"
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : "bg-slate-100 text-slate-600 border-slate-200"
                              }`}
                          >
                            {d.status === "published" ? "Aktif (Snapshot)" : "Digantikan"}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-slate-700">{d.publishedByName}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: PARTICIPANT COMPETENCE EVALUATION */}
      {activeTab === "evaluation" && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <input
              type="text"
              value={evalSearch}
              onChange={(e) => setEvalSearch(e.target.value)}
              placeholder="Cari nama peserta, program, modul..."
              className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"
            />
            <select
              value={evalDeptFilter}
              onChange={(e) => setEvalDeptFilter(e.target.value)}
              aria-label="Filter Department Evaluasi"
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white"
            >
              <option value="ALL">Semua Department</option>
              {distinctDepartments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <select
              value={evalLevelFilter}
              onChange={(e) => setEvalLevelFilter(e.target.value)}
              aria-label="Filter Job Level Evaluasi"
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white"
            >
              <option value="ALL">Semua Job Level</option>
              {jobLevels.map((l) => (
                <option key={l.id} value={String(l.id)}>
                  {l.levelName}
                </option>
              ))}
            </select>
            <select
              value={evalModFilter}
              onChange={(e) => setEvalModFilter(e.target.value)}
              aria-label="Filter Modul Evaluasi"
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white"
            >
              <option value="ALL">Semua Modul Pelatihan</option>
              {modules.map((m) => (
                <option key={m.id} value={String(m.id)}>
                  {m.moduleCode} — {m.moduleTitle}
                </option>
              ))}
            </select>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                    <th className="py-3 px-4">Peserta &amp; Posisi</th>
                    <th className="py-3 px-4">Department / Job Level</th>
                    <th className="py-3 px-4">Program / Modul</th>
                    <th className="py-3 px-4 text-right">Teori</th>
                    <th className="py-3 px-4 text-right">Praktik</th>
                    <th className="py-3 px-4 text-right">Kehadiran</th>
                    <th className="py-3 px-4 text-right">Nilai Akhir</th>
                    <th className="py-3 px-4">Hasil</th>
                    <th className="py-3 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRoster.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-500">
                        Tidak ada data peserta sesuai kriteria filter evaluasi.
                      </td>
                    </tr>
                  ) : (
                    filteredRoster.map((row) => (
                      <tr key={row.enrollmentId} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{row.traineeName}</div>
                          <div className="text-[11px] text-slate-500">{row.jobPosition}</div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="text-slate-800">{row.department}</div>
                          <div className="text-[11px] text-slate-500">{row.jobLevel}</div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{row.moduleTitle}</div>
                          <div className="text-[11px] text-slate-500">{row.trainingTitle}</div>
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums">{row.theoryScore}</td>
                        <td className="py-3 px-4 text-right tabular-nums">{row.practiceScore}</td>
                        <td className="py-3 px-4 text-right tabular-nums">{row.attendanceRate}%</td>
                        <td className="py-3 px-4 text-right font-bold text-slate-900 tabular-nums">
                          {row.finalGrade.toFixed(1)}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${row.isPassed
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : "bg-amber-50 text-amber-800 border-amber-200"
                              }`}
                          >
                            {row.isPassed ? "Lulus" : row.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setEvalModalRow(row);
                              setEvalTheoryInput(row.theoryScore);
                              setEvalPracticeInput(row.practiceScore);
                              setEvalFeedbackInput(row.trainerFeedback);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold"
                          >
                            Evaluasi
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: LEGACY FULL QUIZ MANAGEMENT */}
      {activeTab === "legacy_full" && <QuizManagementSection />}

      {/* Create Assessment Modal */}
      {createOpen && (
        <ModalPortal onClick={() => setCreateOpen(false)} zIndex={140}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
          >
            <form onSubmit={handleCreatePackage} className="flex flex-col overflow-hidden">
              <div className="p-5 border-b border-slate-200 flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900">
                  Buat Assessment / Aktivitas Baru
                </h2>
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 space-y-3.5 text-xs overflow-y-auto">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Judul *</label>
                  <input
                    type="text"
                    required
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Contoh: Evaluasi Teknis FTTH Level 1"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Kategori</label>
                    <select
                      value={newCategory}
                      onChange={(e) => setNewCategory(e.target.value as QuizCategory)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                    >
                      {QUIZ_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Kesulitan</label>
                    <select
                      value={newDifficulty}
                      onChange={(e) => setNewDifficulty(e.target.value as AssessmentDifficulty)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                    >
                      <option value="Mudah">Mudah</option>
                      <option value="Sedang">Sedang</option>
                      <option value="Sulit">Sulit</option>
                    </select>
                  </div>
                </div>
                {newCategory === "Games" && (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Mode Aktivitas Pembelajaran
                    </label>
                    <select
                      value={newActivityType}
                      onChange={(e) => setNewActivityType(e.target.value as LearningActivityType)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                    >
                      {ACTIVITY_TYPE_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Jumlah Soal</label>
                    <input
                      type="number"
                      min={1}
                      value={newQuestionCount}
                      onChange={(e) => setNewQuestionCount(Number(e.target.value || 1))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Durasi (Mnt)</label>
                    <input
                      type="number"
                      min={0}
                      value={newMinutes}
                      onChange={(e) => setNewMinutes(Number(e.target.value || 0))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">KKM (%)</label>
                    <input
                      type="number"
                      min={40}
                      max={100}
                      value={newKkm}
                      onChange={(e) => setNewKkm(Number(e.target.value || 75))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Jadwal Mulai</label>
                    <input
                      type="datetime-local"
                      value={newStartAt}
                      onChange={(e) => setNewStartAt(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Jadwal Berakhir</label>
                    <input
                      type="datetime-local"
                      value={newEndAt}
                      onChange={(e) => setNewEndAt(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Batas Percobaan (0 = Tanpa Batas)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={newAttemptLimit}
                    onChange={(e) => setNewAttemptLimit(Number(e.target.value || 0))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Deskripsi</label>
                  <textarea
                    rows={2}
                    value={newDescription}
                    onChange={(e) => setNewDescription(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={newSubmitApproval}
                    onChange={(e) => setNewSubmitApproval(e.target.checked)}
                    className="accent-blue-600"
                  />
                  <span>Langsung ajukan untuk persetujuan Head Admin</span>
                </label>
              </div>
              <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                >
                  Simpan Assessment
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}

      {/* Rubric Grading Modal */}
      {gradingSub && (
        <ModalPortal onClick={() => setGradingSub(null)} zIndex={140}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
          >
            <form onSubmit={handleGradeWithRubric}>
              <div className="p-5 border-b border-slate-200">
                <h2 className="text-base font-bold text-slate-900">
                  Penilaian Rubrik — {gradingSub.participantName}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">{gradingSub.category}</p>
              </div>
              <div className="p-5 space-y-3 text-xs">
                {ttsRubric.map((rc) => (
                  <div key={rc.id} className="flex items-center justify-between gap-3">
                    <span className="font-medium text-slate-700">
                      {rc.title} (Maks {rc.maxPoints} · Bobot {rc.weight ?? 0}%)
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={rc.maxPoints}
                      value={rubricScoresInput[rc.id] ?? 0}
                      onChange={(e) =>
                        setRubricScoresInput((prev) => ({
                          ...prev,
                          [rc.id]: Math.min(rc.maxPoints, Math.max(0, Number(e.target.value || 0))),
                        }))
                      }
                      className="w-20 px-2.5 py-1.5 rounded-lg border border-slate-200 text-right"
                    />
                  </div>
                ))}
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Catatan Evaluasi Trainer
                  </label>
                  <textarea
                    rows={3}
                    value={gradingNote}
                    onChange={(e) => setGradingNote(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
              </div>
              <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setGradingSub(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingApi}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                >
                  Simpan Nilai Rubrik
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}

      {/* Competence Evaluation Modal */}
      {evalModalRow && (
        <ModalPortal onClick={() => setEvalModalRow(null)} zIndex={140}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
          >
            <form onSubmit={handleSaveEvaluationModal}>
              <div className="p-5 border-b border-slate-200">
                <h2 className="text-base font-bold text-slate-900">
                  Evaluasi Kompetensi Peserta
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {evalModalRow.traineeName} · {evalModalRow.department} ({evalModalRow.jobLevel})
                </p>
              </div>
              <div className="p-5 space-y-3.5 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Nilai Teori (0-100)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={evalTheoryInput}
                      onChange={(e) => setEvalTheoryInput(Number(e.target.value || 0))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Nilai Praktik (0-100)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={evalPracticeInput}
                      onChange={(e) => setEvalPracticeInput(Number(e.target.value || 0))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200"
                    />
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-slate-600">
                  Tingkat Kehadiran Tercatat:{" "}
                  <strong className="text-slate-900">
                    {evalModalRow.attendanceRate}% ({evalModalRow.presentCount}/{evalModalRow.totalSessions} sesi)
                  </strong>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Catatan Kompetensi &amp; Rekomendasi
                  </label>
                  <textarea
                    rows={3}
                    value={evalFeedbackInput}
                    onChange={(e) => setEvalFeedbackInput(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
              </div>
              <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEvalModalRow(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingApi}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                >
                  Simpan Evaluasi
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}
