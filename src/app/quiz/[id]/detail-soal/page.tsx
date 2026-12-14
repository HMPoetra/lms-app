"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  BarChart3,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  Filter,
  Grid3X3,
  HelpCircle,
  LayoutDashboard,
  ListChecks,
  Printer,
  Search,
  Sparkles,
  Trophy,
  Users,
  XCircle,
} from "lucide-react";
import {
  AssessmentSubmissionRecord,
  useLMS,
} from "@/context/LMSContext";
import {
  QUIZ_CATEGORY_META,
  SubmissionDetailModal,
} from "@/components/QuizCardHelpers";
import {
  QuizAnalyticsRespondentRef,
  QuizAnalyticsSubmissionScope,
  buildQuizParticipantQuestionMatrix,
  buildQuizQuestionAnalytics,
  filterSubmissionsForQuizPackage,
  formatQuizReportCsv,
} from "@/lib/lms-engine";
import { dispatchNavigationStart } from "@/components/LoadingIndicators";
import { InAppResourceModal } from "@/components/InAppMaterialViewer";
import { useFeedback } from "@/context/FeedbackContext";

type ReportTab = "overview" | "participants" | "questions" | "matrix";

function formatDurationShort(sec?: number | null): string {
  if (sec === undefined || sec === null || !Number.isFinite(sec) || sec <= 0) {
    return "-";
  }
  const mins = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  return mins > 0 ? `${mins}m ${rem}d` : `${rem} dtk`;
}

export default function QuizDetailReportPage() {
  const params = useParams();
  const router = useRouter();
  const { notify, confirm } = useFeedback();
  const rawIdParam = Array.isArray(params?.id) ? params.id[0] : params?.id;
  const quizIdParam = rawIdParam ? decodeURIComponent(String(rawIdParam)) : "";

  const {
    currentUser,
    can,
    modules,
    enrollments,
    quizPackages,
    mcQuestions,
    essayPrompts,
    caseTasks,
    crosswordClues,
    sopGames,
    assessmentSubmissions,
    deleteAssessmentSubmissionsBulk,
    getCompanyName,
    getPlacementName,
  } = useLMS();

  const activeQuizPackage = useMemo(
    () => quizPackages.find((p) => p.id === quizIdParam) || null,
    [quizPackages, quizIdParam]
  );

  const [activeReportTab, setActiveReportTab] = useState<ReportTab>("overview");
  const [selectedModuleId, setSelectedModuleId] = useState<number | "all">("all");
  const [preferredReturnModId, setPreferredReturnModId] = useState<number>(0);
  const [scope, setScope] =
    useState<QuizAnalyticsSubmissionScope>("latest_per_participant");
  const [itemFilter, setItemFilter] = useState<"all" | "wrong_only">("all");
  const [sortBy, setSortBy] = useState<"number" | "most_wrong" | "highest_acc">(
    "number"
  );
  const [participantStatusFilter, setParticipantStatusFilter] = useState<
    "all" | "passed" | "remedial" | "pending" | "not_taken"
  >("all");
  const [participantSort, setParticipantSort] = useState<
    "rank" | "accuracy" | "name" | "duration"
  >("rank");
  const [searchQuery, setSearchQuery] = useState("");
  const [focusedQuestionId, setFocusedQuestionId] = useState<number | null>(null);
  const [inspectedSubmission, setInspectedSubmission] =
    useState<AssessmentSubmissionRecord | null>(null);
  const [previewResource, setPreviewResource] = useState<{
    url: string;
    title?: string;
  } | null>(null);
  const [deletingReportBusy, setDeletingReportBusy] = useState(false);
  const canDeleteReportSubs = can("grade_manual") || can("manage_quiz");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const modParam = Number(sp.get("moduleId"));
    const qParam = Number(sp.get("questionId"));
    const tabParam = sp.get("tab");

    if (
      tabParam === "overview" ||
      tabParam === "participants" ||
      tabParam === "questions" ||
      tabParam === "matrix"
    ) {
      setActiveReportTab(tabParam);
    }

    if (
      Number.isFinite(modParam) &&
      modParam > 0 &&
      modules.some((m) => m.id === modParam)
    ) {
      setPreferredReturnModId(modParam);
      if (activeQuizPackage?.linkedModuleIds.includes(modParam)) {
        setSelectedModuleId(modParam);
      }
    } else if (activeQuizPackage) {
      setPreferredReturnModId(
        activeQuizPackage.linkedModuleIds[0] ?? activeQuizPackage.moduleId
      );
    }

    if (Number.isFinite(qParam) && qParam > 0) {
      setActiveReportTab("questions");
      setFocusedQuestionId(qParam);
      setTimeout(() => {
        document
          .getElementById(`question-analytics-card-${qParam}`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 150);
    }
  }, [activeQuizPackage, modules]);

  const allPkgSubmissions = useMemo(() => {
    if (!activeQuizPackage) return [];
    return filterSubmissionsForQuizPackage({
      pkg: activeQuizPackage,
      submissions: assessmentSubmissions,
      moduleIdFilter: selectedModuleId,
    });
  }, [activeQuizPackage, assessmentSubmissions, selectedModuleId]);

  const report = useMemo(() => {
    if (!activeQuizPackage) return null;
    return buildQuizQuestionAnalytics({
      pkg: activeQuizPackage,
      mcQuestions,
      crosswordClues,
      sopGames,
      essayPrompts,
      caseTasks,
      submissions: assessmentSubmissions,
      enrollments,
      moduleIdFilter: selectedModuleId,
      submissionScope: scope,
    });
  }, [
    activeQuizPackage,
    mcQuestions,
    crosswordClues,
    sopGames,
    essayPrompts,
    caseTasks,
    assessmentSubmissions,
    enrollments,
    selectedModuleId,
    scope,
  ]);

  const matrix = useMemo(() => {
    if (!activeQuizPackage) return null;
    return buildQuizParticipantQuestionMatrix({
      pkg: activeQuizPackage,
      mcQuestions,
      crosswordClues,
      sopGames,
      essayPrompts,
      caseTasks,
      submissions: assessmentSubmissions,
      enrollments,
      modules,
      getCompanyName,
      getPlacementName,
      moduleIdFilter: selectedModuleId,
      submissionScope: scope,
    });
  }, [
    activeQuizPackage,
    mcQuestions,
    crosswordClues,
    sopGames,
    essayPrompts,
    caseTasks,
    assessmentSubmissions,
    enrollments,
    modules,
    getCompanyName,
    getPlacementName,
    selectedModuleId,
    scope,
  ]);

  const openSubmissionById = (subId: number) => {
    const found = assessmentSubmissions.find((s) => s.id === subId) || null;
    if (found) setInspectedSubmission(found);
  };

  const jumpToQuestionCard = (questionId?: number) => {
    setActiveReportTab("questions");
    if (questionId) {
      setFocusedQuestionId(questionId);
      setTimeout(() => {
        document
          .getElementById(`question-analytics-card-${questionId}`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 80);
    }
  };

  const handleExportCsv = () => {
    if (!activeQuizPackage || !report || !matrix) return;
    const csv = formatQuizReportCsv({
      pkg: activeQuizPackage,
      report,
      matrix,
    });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safeTitle = activeQuizPackage.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, "-")
      .replace(/^-|-$/g, "");
    a.href = url;
    a.download = `laporan-quiz-${safeTitle || activeQuizPackage.id}-${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    notify({
      type: "success",
      title: "Laporan CSV Diunduh",
      message: "File laporan format spreadsheet (kompatibel Excel) siap dibuka.",
      category: "Laporan Quiz",
    });
  };

  const renderRespondentPill = (
    resp: QuizAnalyticsRespondentRef,
    variant: "correct" | "wrong" | "neutral"
  ) => {
    const cls =
      variant === "correct"
        ? "bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border-emerald-200"
        : variant === "wrong"
        ? "bg-rose-50 hover:bg-rose-100 text-rose-900 border-rose-200"
        : "bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-200";
    return (
      <button
        key={`${resp.submissionId}-${resp.participantName}`}
        type="button"
        onClick={() => openSubmissionById(resp.submissionId)}
        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[11px] font-semibold transition ${cls}`}
        title={`Klik untuk lihat seluruh lembar jawaban ${resp.participantName} (Nilai ${resp.score})`}
      >
        <span>{resp.participantName}</span>
        <span className="font-mono text-[10px] opacity-75">({resp.score})</span>
      </button>
    );
  };

  const visibleMcItems = useMemo(() => {
    if (!report) return [];
    const q = searchQuery.trim().toLowerCase();
    let list = [...report.mcItems];
    if (itemFilter === "wrong_only") {
      list = list.filter((i) => i.wrongCount > 0);
    }
    if (q) {
      list = list.filter(
        (i) =>
          i.questionText.toLowerCase().includes(q) ||
          i.optionStats.some((o) => o.optionText.toLowerCase().includes(q)) ||
          i.wrongRespondents.some((r) => r.participantName.toLowerCase().includes(q))
      );
    }
    if (sortBy === "most_wrong") {
      list.sort(
        (a, b) =>
          b.wrongCount - a.wrongCount ||
          b.errorRate - a.errorRate ||
          a.itemNumber - b.itemNumber
      );
    } else if (sortBy === "highest_acc") {
      list.sort(
        (a, b) => b.correctRate - a.correctRate || a.itemNumber - b.itemNumber
      );
    }
    return list;
  }, [report, itemFilter, searchQuery, sortBy]);

  const visibleCrosswordItems = useMemo(() => {
    if (!report) return [];
    const q = searchQuery.trim().toLowerCase();
    let list = [...report.crosswordItems];
    if (itemFilter === "wrong_only") {
      list = list.filter((i) => i.wrongCount > 0);
    }
    if (q) {
      list = list.filter(
        (i) =>
          i.clueText.toLowerCase().includes(q) ||
          i.correctWord.toLowerCase().includes(q) ||
          i.wrongRespondents.some((r) => r.participantName.toLowerCase().includes(q))
      );
    }
    if (sortBy === "most_wrong") {
      list.sort(
        (a, b) =>
          b.wrongCount - a.wrongCount ||
          b.errorRate - a.errorRate ||
          a.number - b.number
      );
    } else if (sortBy === "highest_acc") {
      list.sort((a, b) => b.correctRate - a.correctRate || a.number - b.number);
    }
    return list;
  }, [report, itemFilter, searchQuery, sortBy]);

  const visibleGameStepItems = useMemo(() => {
    if (!report) return [];
    const q = searchQuery.trim().toLowerCase();
    let list = [...report.gameStepItems];
    if (itemFilter === "wrong_only") {
      list = list.filter((i) => i.wrongCount > 0);
    }
    if (q) {
      list = list.filter(
        (i) =>
          i.expectedStep.toLowerCase().includes(q) ||
          i.wrongRespondents.some((r) => r.participantName.toLowerCase().includes(q))
      );
    }
    if (sortBy === "most_wrong") {
      list.sort(
        (a, b) =>
          b.wrongCount - a.wrongCount ||
          b.errorRate - a.errorRate ||
          a.stepNumber - b.stepNumber
      );
    } else if (sortBy === "highest_acc") {
      list.sort(
        (a, b) => b.correctRate - a.correctRate || a.stepNumber - b.stepNumber
      );
    }
    return list;
  }, [report, itemFilter, searchQuery, sortBy]);

  const visibleMatrixRows = useMemo(() => {
    if (!matrix) return [];
    const q = searchQuery.trim().toLowerCase();
    let rows = [...matrix.rows];
    if (participantStatusFilter !== "all") {
      rows = rows.filter((r) => r.status === participantStatusFilter);
    }
    if (q) {
      rows = rows.filter(
        (r) =>
          r.participantName.toLowerCase().includes(q) ||
          r.unit.toLowerCase().includes(q) ||
          r.moduleCode.toLowerCase().includes(q)
      );
    }
    if (participantSort === "accuracy") {
      rows.sort(
        (a, b) =>
          (b.accuracyPct ?? -1) - (a.accuracyPct ?? -1) ||
          (b.score ?? -1) - (a.score ?? -1)
      );
    } else if (participantSort === "name") {
      rows.sort((a, b) => a.participantName.localeCompare(b.participantName));
    } else if (participantSort === "duration") {
      rows.sort(
        (a, b) =>
          (a.durationSeconds ?? Number.MAX_SAFE_INTEGER) -
          (b.durationSeconds ?? Number.MAX_SAFE_INTEGER)
      );
    }
    return rows;
  }, [matrix, participantStatusFilter, searchQuery, participantSort]);

  if (!activeQuizPackage || !report || !matrix) {
    return (
      <div className="bg-white rounded-2xl p-8 border border-slate-200 shadow-sm text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
          <HelpCircle className="w-6 h-6" />
        </div>
        <h1 className="text-lg font-extrabold text-slate-900">
          Laporan Paket Evaluasi Tidak Ditemukan
        </h1>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Paket soal dengan ID <code>{quizIdParam}</code> tidak tersedia atau telah dihapus.
        </p>
        <Link
          href="/quiz"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 transition"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Kembali ke Daftar Quiz</span>
        </Link>
      </div>
    );
  }

  const meta = QUIZ_CATEGORY_META[activeQuizPackage.category];
  const kelolaSoalHref = `/quiz/${encodeURIComponent(
    activeQuizPackage.id
  )}?moduleId=${preferredReturnModId}`;
  const isObjectiveCategory =
    activeQuizPackage.category === "Pilihan Ganda" ||
    activeQuizPackage.category === "Teka Teki Silang" ||
    activeQuizPackage.category === "Games";

  const accuracyPct = report.summary.overallAccuracyPct ?? 0;
  const hasAccuracyData = report.summary.overallAccuracyPct !== null;
  const gaugeRadius = 28;
  const gaugeCircumference = 2 * Math.PI * gaugeRadius;
  const gaugeOffset =
    gaugeCircumference - (Math.min(100, Math.max(0, accuracyPct)) / 100) * gaugeCircumference;
  const gaugeStrokeColor = !hasAccuracyData
    ? "#94a3b8"
    : accuracyPct >= 75
    ? "#10b981"
    : accuracyPct >= 50
    ? "#f59e0b"
    : "#ef4444";

  const gradedScores = matrix.rows
    .filter((r) => r.submission && r.status !== "pending" && r.score !== null)
    .map((r) => r.score as number);
  const maxScore = gradedScores.length > 0 ? Math.max(...gradedScores) : "-";
  const minScore = gradedScores.length > 0 ? Math.min(...gradedScores) : "-";

  const hardestMcItems =
    activeQuizPackage.category === "Pilihan Ganda"
      ? [...report.mcItems]
          .filter((i) => i.totalResponses > 0)
          .sort((a, b) => b.errorRate - a.errorRate || b.wrongCount - a.wrongCount)
          .slice(0, 5)
      : [];

  return (
    <div className="space-y-6">
      {/* =====================================================================
          HEADER & LAPORAN DETAIL QUIZ EXECUTIVE KPI CARD
         ===================================================================== */}
      <div
        className={`bg-white rounded-2xl border ${meta.cardBorder} border-t-4 ${meta.topAccent} shadow-sm overflow-hidden`}
      >
        {/* Top Action Bar */}
        <div className="no-print px-4 sm:px-6 py-3 border-b border-slate-200 bg-slate-50/80 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={kelolaSoalHref}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 hover:text-blue-700 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:border-blue-200 transition shadow-2xs"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kembali ke Kelola Soal</span>
            </Link>
            <Link
              href={`/quiz?moduleId=${preferredReturnModId}`}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 px-3 py-1.5 rounded-xl border border-slate-200 bg-white transition"
            >
              <span>Daftar Quiz</span>
            </Link>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
            <select
              value={activeQuizPackage.id}
              onChange={(e) => {
                const url = `/quiz/${encodeURIComponent(
                  e.target.value
                )}/detail-soal?moduleId=${preferredReturnModId}`;
                dispatchNavigationStart(url);
                router.push(url);
              }}
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 sm:max-w-[230px] min-w-0 truncate"
            >
              {quizPackages.map((p) => (
                <option key={p.id} value={p.id}>
                  [{QUIZ_CATEGORY_META[p.category].shortBadge}] {p.title}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-2xs transition"
              title="Unduh Laporan Matriks & Nilai (.CSV untuk Excel)"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Excel/CSV</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-2xs transition"
              title="Cetak Laporan Detail Quiz atau Simpan ke PDF"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Cetak / PDF</span>
            </button>
          </div>
        </div>

        {/* Report Title Banner */}
        <div
          className={`px-4 sm:px-6 py-5 ${meta.headerBg} border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4`}
        >
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-purple-700 text-white">
                Laporan Detail &amp; Analitik Quiz
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider ${meta.badgeBg}`}
              >
                {meta.shortBadge}
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1">
                <Award className="w-3 h-3 text-emerald-600" />
                KKM {activeQuizPackage.passingGrade}%
              </span>
            </div>

            <h1 className="text-lg sm:text-2xl font-black text-slate-900 tracking-tight">
              {activeQuizPackage.title}
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed max-w-3xl">
              {activeQuizPackage.description ||
                "Laporan komprehensif performa peserta, sebaran pilihan jawaban per soal, letak kesalahan terbanyak, serta matriks peserta × soal."}
            </p>
          </div>

          {/* Scope Picker inside Banner */}
          <div className="no-print flex flex-col sm:flex-row lg:flex-col gap-2 shrink-0">
            <div className="inline-flex rounded-xl bg-white p-1 border border-slate-200 text-[11px] font-bold shadow-2xs">
              <button
                type="button"
                onClick={() => setScope("latest_per_participant")}
                className={`px-2.5 py-1 rounded-lg transition ${
                  scope === "latest_per_participant"
                    ? "bg-purple-700 text-white shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Per Orang (Terakhir)
              </button>
              <button
                type="button"
                onClick={() => setScope("all_attempts")}
                className={`px-2.5 py-1 rounded-lg transition ${
                  scope === "all_attempts"
                    ? "bg-purple-700 text-white shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Semua Percobaan ({allPkgSubmissions.length})
              </button>
            </div>

            {activeQuizPackage.linkedModuleIds.length > 1 && (
              <select
                value={selectedModuleId === "all" ? "all" : String(selectedModuleId)}
                onChange={(e) =>
                  setSelectedModuleId(
                    e.target.value === "all" ? "all" : Number(e.target.value)
                  )
                }
                className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                <option value="all">
                  Semua Modul ({activeQuizPackage.linkedModuleIds.length})
                </option>
                {activeQuizPackage.linkedModuleIds.map((mid) => {
                  const mod = modules.find((m) => m.id === mid);
                  return (
                    <option key={mid} value={String(mid)}>
                      {mod?.moduleCode || `MOD-${mid}`}
                    </option>
                  );
                })}
              </select>
            )}
          </div>
        </div>

        {/* 4 Hero Metric Cards */}
        <div className="p-4 sm:p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5 text-xs">
            {/* 1. Class Accuracy Radial Gauge */}
            <div className="p-4 rounded-2xl bg-slate-50/90 border border-slate-200 flex items-center gap-3.5">
              <div className="relative w-16 h-16 shrink-0 flex items-center justify-center">
                <svg className="w-16 h-16 -rotate-90" viewBox="0 0 68 68">
                  <circle
                    cx="34"
                    cy="34"
                    r={gaugeRadius}
                    fill="none"
                    stroke="#e2e8f0"
                    strokeWidth="7"
                  />
                  <circle
                    cx="34"
                    cy="34"
                    r={gaugeRadius}
                    fill="none"
                    stroke={gaugeStrokeColor}
                    strokeWidth="7"
                    strokeLinecap="round"
                    strokeDasharray={gaugeCircumference}
                    strokeDashoffset={hasAccuracyData ? gaugeOffset : gaugeCircumference}
                  />
                </svg>
                <span className="absolute text-xs font-black text-slate-900 tabular-nums">
                  {hasAccuracyData ? `${accuracyPct}%` : "-"}
                </span>
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Akurasi Kelas
                </div>
                <div className="text-base font-black text-slate-900 mt-0.5">
                  {hasAccuracyData
                    ? accuracyPct >= 75
                      ? "Sangat Baik"
                      : accuracyPct >= 50
                      ? "Cukup Baik"
                      : "Perlu Evaluasi"
                    : "Belum Ada Data"}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Dari {report.summary.totalItems} butir soal
                </div>
              </div>
            </div>

            {/* 2. Completion / Participants */}
            <div className="p-4 rounded-2xl bg-blue-50/60 border border-blue-200/80 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-blue-800">
                  Partisipasi
                </span>
                <span className="font-mono text-xs font-black text-blue-900">
                  {matrix.completionRatePct}%
                </span>
              </div>
              <div className="text-2xl font-black text-blue-950 tabular-nums">
                {report.totalScopedSubmissions}{" "}
                <span className="text-xs font-semibold text-blue-700">
                  / {matrix.rows.length} peserta
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-white border border-blue-200 overflow-hidden">
                <div
                  className="h-full bg-blue-600 rounded-full"
                  style={{ width: `${matrix.completionRatePct}%` }}
                />
              </div>
              <div className="text-[11px] font-semibold text-blue-800">
                {report.passedCount} Lulus KKM • {report.remedialCount} Remedial
              </div>
            </div>

            {/* 3. Average Score & Duration */}
            <div className="p-4 rounded-2xl bg-emerald-50/60 border border-emerald-200/80 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                  Skor &amp; Waktu
                </span>
                <Clock className="w-3.5 h-3.5 text-emerald-700" />
              </div>
              <div className="text-2xl font-black text-emerald-950 tabular-nums">
                {report.averageScore ?? "-"}{" "}
                <span className="text-xs font-semibold text-emerald-700">
                  rata-rata
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-emerald-800">
                <span>Tertinggi: {maxScore}</span>
                <span>•</span>
                <span>Terendah: {minScore}</span>
              </div>
              <div className="text-[11px] text-emerald-700">
                Rata-rata durasi:{" "}
                <strong className="font-mono">
                  {formatDurationShort(matrix.averageDurationSeconds)}
                </strong>
              </div>
            </div>

            {/* 4. Hardest Question Highlight */}
            <div className="p-4 rounded-2xl bg-rose-50/70 border border-rose-200/90 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-rose-800">
                  Soal Tersulit
                </span>
                <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
              </div>
              {report.summary.mostMissedItem ? (
                <>
                  <div className="text-lg font-black text-rose-950">
                    Soal #{report.summary.mostMissedItem.itemNumber} (
                    {report.summary.mostMissedItem.errorRate}% Salah)
                  </div>
                  <div className="text-[11px] text-rose-800 line-clamp-2 leading-snug">
                    {report.summary.mostMissedItem.title}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const hardMc = report.mcItems.find(
                        (m) => m.itemNumber === report.summary.mostMissedItem?.itemNumber
                      );
                      jumpToQuestionCard(hardMc?.questionId);
                    }}
                    className="no-print text-[11px] font-extrabold text-rose-700 hover:underline pt-0.5 inline-block"
                  >
                    Lihat sebaran salahnya →
                  </button>
                </>
              ) : (
                <div className="text-sm font-bold text-emerald-700 pt-2">
                  {report.responsesWithItemAnswers > 0
                    ? "Semua soal 100% benar!"
                    : "Menunggu pengisian peserta"}
                </div>
              )}
            </div>
          </div>

          {report.manualEntriesWithoutAnswers > 0 && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                Terdapat <strong>{report.manualEntriesWithoutAnswers}</strong> entri nilai input manual Trainer tanpa rincian butir soal. Matriks &amp; sebaran opsi per soal dihitung dari{" "}
                <strong>{report.responsesWithItemAnswers}</strong> lembar jawaban rinci.
              </span>
            </div>
          )}

          {/* Report Main Tabs */}
          <div className="no-print flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-100">
            <div className="inline-flex flex-wrap rounded-xl bg-slate-100 p-1 border border-slate-200 text-xs font-bold">
              {(
                [
                  { id: "overview", label: "Overview & Peringkat", icon: LayoutDashboard },
                  {
                    id: "participants",
                    label: `Participants (${matrix.rows.length})`,
                    icon: Users,
                  },
                  {
                    id: "questions",
                    label: `Questions & Pilihan (${report.summary.totalItems})`,
                    icon: ListChecks,
                  },
                  { id: "matrix", label: "Matrix Overview (Grid)", icon: Grid3X3 },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeReportTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveReportTab(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg transition whitespace-nowrap ${
                      active
                        ? "bg-purple-700 text-white shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="relative min-w-[220px] flex-1 sm:flex-initial">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari peserta, unit, atau isi soal..."
                className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-purple-500"
              />
            </div>
          </div>
        </div>
      </div>

      {/* =====================================================================
          TAB 1: OVERVIEW (PODIUM TOP 3 + ACCURACY BAR CHART + HARDEST ITEMS)
         ===================================================================== */}
      <div
        className={
          activeReportTab === "overview"
            ? "space-y-6"
            : "hidden print:block space-y-6"
        }
      >
          {/* Top 3 Performers Podium */}
          <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-amber-500" />
                  <span>Papan Peringkat Tertinggi (Leaderboard)</span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Diurutkan berdasarkan skor tertinggi dan kecepatan waktu pengerjaan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveReportTab("participants")}
                className="text-xs font-bold text-purple-700 hover:underline"
              >
                Lihat Semua Peserta ({matrix.rows.length}) →
              </button>
            </div>

            {matrix.topPerformers.length === 0 ? (
              <div className="p-6 rounded-xl border border-dashed border-slate-300 text-center text-xs text-slate-500">
                Belum ada peserta dengan skor terverifikasi untuk ditampilkan di papan peringkat.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                {matrix.topPerformers.map((top, idx) => {
                  const medalMeta =
                    idx === 0
                      ? {
                          bg: "bg-gradient-to-br from-amber-50 to-yellow-50/70 border-amber-300",
                          badge: "bg-amber-500 text-white",
                          label: "Peringkat #1",
                        }
                      : idx === 1
                      ? {
                          bg: "bg-gradient-to-br from-slate-50 to-slate-100/80 border-slate-300",
                          badge: "bg-slate-600 text-white",
                          label: "Peringkat #2",
                        }
                      : {
                          bg: "bg-gradient-to-br from-orange-50/70 to-amber-50/50 border-orange-200",
                          badge: "bg-orange-600 text-white",
                          label: "Peringkat #3",
                        };
                  return (
                    <div
                      key={top.rowKey}
                      className={`p-4 rounded-2xl border ${medalMeta.bg} space-y-3`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${medalMeta.badge}`}
                        >
                          {medalMeta.label}
                        </span>
                        <span className="font-mono text-xl font-black text-slate-900">
                          {top.score ?? 0}
                          <span className="text-[11px] font-semibold text-slate-500">
                            /100
                          </span>
                        </span>
                      </div>

                      <div>
                        <div className="text-sm font-extrabold text-slate-900">
                          {top.participantName}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">{top.unit}</div>
                      </div>

                      <div className="flex items-center justify-between text-[11px] font-bold pt-2 border-t border-slate-200/70">
                        <span className="text-emerald-700">
                          Akurasi {top.accuracyPct ?? 0}% ({top.correctCount}B/{top.wrongCount}S)
                        </span>
                        {top.submission && (
                          <button
                            type="button"
                            onClick={() => setInspectedSubmission(top.submission!)}
                            className="text-blue-700 hover:underline inline-flex items-center gap-1"
                          >
                            <Eye className="w-3 h-3" />
                            <span>Detail</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Accuracy by Question Visual Chart */}
          {matrix.columns.length > 0 && (
            <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-purple-700" />
                    <span>Grafik Akurasi per Soal (Accuracy by Question)</span>
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Klik batang soal manapun untuk langsung memeriksa sebaran pilihan dan letak kesalahan soal tersebut.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveReportTab("matrix")}
                  className="text-xs font-bold text-purple-700 hover:underline"
                >
                  Buka Matriks Grid Penuh →
                </button>
              </div>

              <div className="space-y-2.5">
                {matrix.columns.map((col) => {
                  const barColor =
                    col.totalAttempts === 0
                      ? "bg-slate-300"
                      : col.accuracyPct >= 75
                      ? "bg-emerald-500"
                      : col.accuracyPct >= 50
                      ? "bg-amber-500"
                      : "bg-rose-500";
                  return (
                    <button
                      key={col.key}
                      type="button"
                      onClick={() => jumpToQuestionCard(col.questionId)}
                      className="w-full text-left p-2.5 rounded-xl border border-slate-200 hover:border-purple-300 hover:bg-purple-50/30 transition space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="px-2 py-0.5 rounded bg-slate-900 text-white font-mono font-bold text-[10px] shrink-0">
                            {col.shortLabel}
                          </span>
                          <span className="font-semibold text-slate-800 truncate">
                            {col.title}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 font-mono text-[11px] font-extrabold">
                          <span className="text-emerald-700">{col.correctCount}B</span>
                          <span className="text-rose-700">{col.wrongCount}S</span>
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-900">
                            {col.totalAttempts > 0 ? `${col.accuracyPct}%` : "-"}
                          </span>
                        </div>
                      </div>
                      <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${barColor}`}
                          style={{
                            width: `${col.totalAttempts > 0 ? Math.max(2, col.accuracyPct) : 0}%`,
                          }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Hardest Questions Quick Breakdown */}
          {hardestMcItems.length > 0 && (
            <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600" />
                  <span>Top Soal dengan Kesalahan Tertinggi &amp; Di Mana Salahnya</span>
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setSortBy("most_wrong");
                    setActiveReportTab("questions");
                  }}
                  className="text-xs font-bold text-rose-700 hover:underline"
                >
                  Buka Semua Analisis Soal →
                </button>
              </div>
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[11px] font-bold uppercase">
                      <th className="py-2.5 px-3 w-14 text-center">No</th>
                      <th className="py-2.5 px-3">Pertanyaan</th>
                      <th className="py-2.5 px-3 text-center">Akurasi</th>
                      <th className="py-2.5 px-3">Salahnya di Pilihan Mana Saja</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {hardestMcItems.map((item) => (
                      <tr key={item.questionId} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3 text-center font-mono font-bold">
                          S{item.itemNumber}
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-slate-900">
                          <button
                            type="button"
                            onClick={() => jumpToQuestionCard(item.questionId)}
                            className="text-left hover:text-purple-700 hover:underline"
                          >
                            {item.questionText}
                          </button>
                        </td>
                        <td className="py-2.5 px-3 text-center whitespace-nowrap">
                          <span className="font-mono font-extrabold text-rose-700">
                            {item.correctRate}% ({item.wrongCount} salah)
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          {item.wrongOptionSummary.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {item.wrongOptionSummary.map((w) => (
                                <span
                                  key={w.key}
                                  className="px-2 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-200 text-[10px] font-bold"
                                >
                                  {w.optionLetter ? `Opsi ${w.optionLetter}` : w.label}:{" "}
                                  {w.count} org
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-emerald-700 font-semibold">0 salah</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

      {/* =====================================================================
          TAB 2: PARTICIPANTS PERFORMANCE TABLE
         ===================================================================== */}
      <div
        className={
          activeReportTab === "participants"
            ? "bg-white rounded-2xl p-4 sm:p-6 border border-slate-200 shadow-sm space-y-4"
            : "hidden print:block bg-white rounded-2xl p-4 sm:p-6 border border-slate-200 space-y-4 print:mt-6"
        }
      >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                Laporan Performa Peserta (Participants)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Peringkat, bar akurasi Benar/Salah/Kosong, skor KKM, serta detail letak kesalahan tiap peserta.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={participantStatusFilter}
                onChange={(e) =>
                  setParticipantStatusFilter(
                    e.target.value as
                      | "all"
                      | "passed"
                      | "remedial"
                      | "pending"
                      | "not_taken"
                  )
                }
                className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700"
              >
                <option value="all">Semua Status ({matrix.rows.length})</option>
                <option value="passed">Lulus KKM</option>
                <option value="remedial">Remedial</option>
                <option value="pending">Menunggu Koreksi</option>
                <option value="not_taken">Belum Mengisi</option>
              </select>

              <select
                value={participantSort}
                onChange={(e) =>
                  setParticipantSort(
                    e.target.value as "rank" | "accuracy" | "name" | "duration"
                  )
                }
                className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700"
              >
                <option value="rank">Urut Peringkat &amp; Skor</option>
                <option value="accuracy">Urut Akurasi Tertinggi</option>
                <option value="duration">Urut Durasi Tercepat</option>
                <option value="name">Urut Nama (A–Z)</option>
              </select>

              {canDeleteReportSubs && allPkgSubmissions.length > 0 && (
                <button
                  type="button"
                  disabled={deletingReportBusy}
                  onClick={async () => {
                    const ok = await confirm({
                      title: `Hapus Seluruh Nilai & Jawaban (${allPkgSubmissions.length} Data)?`,
                      message: `Seluruh daftar nilai dan lembar jawaban peserta pada "${activeQuizPackage.title}" akan dihapus permanen.`,
                      confirmLabel: `Ya, Hapus (${allPkgSubmissions.length})`,
                      variant: "danger",
                    });
                    if (!ok) return;
                    setDeletingReportBusy(true);
                    try {
                      const res = await deleteAssessmentSubmissionsBulk(
                        allPkgSubmissions.map((s) => s.id)
                      );
                      if (!res.ok) {
                        notify({
                          type: "error",
                          title: "Gagal Menghapus Nilai",
                          message: res.error || "Gagal menghapus data nilai peserta.",
                          category: "Evaluasi",
                        });
                        return;
                      }
                      setInspectedSubmission(null);
                      notify({
                        type: "success",
                        title: "Daftar Nilai Dihapus",
                        message: `${allPkgSubmissions.length} data nilai & jawaban peserta berhasil dihapus.`,
                        category: "Evaluasi",
                      });
                    } finally {
                      setDeletingReportBusy(false);
                    }
                  }}
                  className="no-print inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-bold transition disabled:opacity-50"
                >
                  <span>
                    {deletingReportBusy
                      ? "Menghapus..."
                      : `Hapus Semua Nilai (${allPkgSubmissions.length})`}
                  </span>
                </button>
              )}
            </div>
          </div>

          {visibleMatrixRows.length === 0 ? (
            <div className="p-8 rounded-xl border border-dashed border-slate-300 text-center text-xs text-slate-500">
              Tidak ada peserta yang cocok dengan filter atau pencarian ini.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-slate-200">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[11px] font-bold uppercase tracking-wide">
                    <th className="py-3 px-3 text-center w-14">Rank</th>
                    <th className="py-3 px-3.5 min-w-[200px]">Peserta &amp; Unit</th>
                    <th className="py-3 px-3 min-w-[180px]">Akurasi (Quizizz Bar)</th>
                    <th className="py-3 px-3 text-center">Skor</th>
                    <th className="py-3 px-3 text-center">Status</th>
                    <th className="py-3 px-3 min-w-[170px]">Salah Di Nomor</th>
                    <th className="py-3 px-3 text-center">Waktu</th>
                    <th className="py-3 px-3.5 text-right">Lembar Jawab</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleMatrixRows.map((row) => {
                    const totalC = row.correctCount + row.wrongCount + row.unansweredCount;
                    const greenW = totalC > 0 ? (row.correctCount / totalC) * 100 : 0;
                    const redW = totalC > 0 ? (row.wrongCount / totalC) * 100 : 0;
                    const grayW = Math.max(0, 100 - greenW - redW);
                    return (
                      <tr key={row.rowKey} className="hover:bg-slate-50/80 transition">
                        <td className="py-3 px-3 text-center font-mono font-black text-slate-700">
                          {row.rank !== null ? `#${row.rank}` : "-"}
                        </td>
                        <td className="py-3 px-3.5">
                          <div className="font-bold text-slate-900">{row.participantName}</div>
                          <div className="text-[11px] text-slate-500">
                            {row.unit} •{" "}
                            <span className="font-mono font-semibold text-blue-700">
                              {row.moduleCode}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          {row.submission && row.accuracyPct !== null ? (
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px] font-bold">
                                <span className="text-slate-900">{row.accuracyPct}%</span>
                                <span className="font-mono text-[10px] text-slate-500">
                                  {row.correctCount}B • {row.wrongCount}S •{" "}
                                  {row.unansweredCount}K
                                </span>
                              </div>
                              <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden flex">
                                {greenW > 0 && (
                                  <div
                                    className="bg-emerald-500 h-full"
                                    style={{ width: `${greenW}%` }}
                                  />
                                )}
                                {redW > 0 && (
                                  <div
                                    className="bg-rose-500 h-full"
                                    style={{ width: `${redW}%` }}
                                  />
                                )}
                                {grayW > 0 && (
                                  <div
                                    className="bg-slate-300 h-full"
                                    style={{ width: `${grayW}%` }}
                                  />
                                )}
                              </div>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400">
                              {row.status === "pending" ? "Menunggu koreksi" : "-"}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-center">
                          {row.score !== null ? (
                            <span
                              className={`text-sm font-black px-2.5 py-1 rounded-lg border ${
                                row.score >= row.kkm
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                  : "bg-rose-50 text-rose-700 border-rose-200"
                              }`}
                            >
                              {row.score}
                            </span>
                          ) : (
                            <span className="text-slate-400 font-mono">-</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-center whitespace-nowrap">
                          {row.status === "passed" ? (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                              Lulus KKM
                            </span>
                          ) : row.status === "remedial" ? (
                            <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-bold">
                              Remedial
                            </span>
                          ) : row.status === "pending" ? (
                            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-bold">
                              Menunggu
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[10px] font-semibold">
                              Belum Mengisi
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          {row.submission ? (
                            row.wrongTags.length > 0 ? (
                              <span className="text-[11px] font-bold text-rose-700">
                                {row.wrongTags.join(", ")}
                              </span>
                            ) : (
                              <span className="text-[11px] font-semibold text-emerald-700">
                                0 Salah
                              </span>
                            )
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-center text-[11px] text-slate-600 whitespace-nowrap">
                          <div>{formatDurationShort(row.durationSeconds)}</div>
                          {row.submittedAt && (
                            <div className="text-[10px] font-mono text-slate-400">
                              {row.submittedAt}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3.5 text-right whitespace-nowrap">
                          {row.submission ? (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setInspectedSubmission(row.submission!)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[11px] font-bold"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Lihat Jawaban</span>
                              </button>
                              {canDeleteReportSubs && (
                                <button
                                  type="button"
                                  disabled={deletingReportBusy}
                                  onClick={async () => {
                                    const sub = row.submission!;
                                    const ok = await confirm({
                                      title: `Hapus Nilai & Jawaban ${row.participantName}?`,
                                      message: `Data nilai (${sub.score}) dan jawaban milik ${row.participantName} akan dihapus permanen.`,
                                      confirmLabel: "Ya, Hapus",
                                      variant: "danger",
                                    });
                                    if (!ok) return;
                                    setDeletingReportBusy(true);
                                    try {
                                      const res = await deleteAssessmentSubmissionsBulk([
                                        sub.id,
                                      ]);
                                      if (!res.ok) {
                                        notify({
                                          type: "error",
                                          title: "Gagal Menghapus Nilai",
                                          message:
                                            res.error || "Gagal menghapus data peserta.",
                                          category: "Evaluasi",
                                        });
                                        return;
                                      }
                                      if (inspectedSubmission?.id === sub.id) {
                                        setInspectedSubmission(null);
                                      }
                                      notify({
                                        type: "success",
                                        title: "Data Nilai Dihapus",
                                        message: `Nilai & jawaban ${row.participantName} berhasil dihapus.`,
                                        category: "Evaluasi",
                                      });
                                    } finally {
                                      setDeletingReportBusy(false);
                                    }
                                  }}
                                  className="no-print inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-bold disabled:opacity-50"
                                >
                                  <span>Hapus</span>
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400">-</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

      {/* =====================================================================
          TAB 3: QUESTIONS (ITEM ANALYSIS & PER-OPTION RESPONDENT COUNTS)
         ===================================================================== */}
      <div
        className={
          activeReportTab === "questions"
            ? "space-y-6"
            : "hidden print:block space-y-6 print:mt-6"
        }
      >
          {isObjectiveCategory && (
            <div className="no-print bg-white rounded-2xl p-3.5 sm:p-4 border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setItemFilter("all")}
                  className={`px-3 py-1 rounded-lg transition ${
                    itemFilter === "all"
                      ? "bg-purple-700 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Semua Soal
                </button>
                <button
                  type="button"
                  onClick={() => setItemFilter("wrong_only")}
                  className={`px-3 py-1 rounded-lg transition inline-flex items-center gap-1 ${
                    itemFilter === "wrong_only"
                      ? "bg-rose-600 text-white"
                      : "text-rose-700 hover:bg-rose-50"
                  }`}
                >
                  <Filter className="w-3 h-3" />
                  <span>Ada yang Salah Saja</span>
                </button>
              </div>

              <select
                value={sortBy}
                onChange={(e) =>
                  setSortBy(e.target.value as "number" | "most_wrong" | "highest_acc")
                }
                className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                <option value="number">Urut Nomor Soal (1 → N)</option>
                <option value="most_wrong">Urut Akurasi Terendah (Banyak Salah)</option>
                <option value="highest_acc">Urut Akurasi Tertinggi</option>
              </select>
            </div>
          )}

          {activeQuizPackage.category === "Pilihan Ganda" && (
            <div className="space-y-4">
              {visibleMcItems.length === 0 ? (
                <div className="bg-white rounded-2xl p-8 border border-dashed border-slate-300 text-center text-xs text-slate-500">
                  Tidak ada soal yang sesuai dengan filter atau pencarian ini.
                </div>
              ) : (
                visibleMcItems.map((item) => {
                  const isHighlighted = focusedQuestionId === item.questionId;
                  const totalR = item.totalResponses;
                  const rightBarW = totalR > 0 ? (item.correctCount / totalR) * 100 : 0;
                  const wrongAnsCount = Math.max(
                    0,
                    item.wrongCount - item.unansweredCount
                  );
                  const wrongBarW = totalR > 0 ? (wrongAnsCount / totalR) * 100 : 0;
                  const emptyBarW =
                    totalR > 0 ? (item.unansweredCount / totalR) * 100 : 0;

                  return (
                    <div
                      key={item.questionId}
                      id={`question-analytics-card-${item.questionId}`}
                      className={`bg-white rounded-2xl p-4 sm:p-6 border shadow-sm space-y-4 transition ${
                        isHighlighted
                          ? "border-purple-600 ring-2 ring-purple-500/20"
                          : item.wrongCount > 0
                          ? "border-rose-200/90"
                          : "border-slate-200"
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3 border-b border-slate-100">
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          <span className="px-2.5 py-1 rounded-xl bg-slate-900 text-white font-mono text-xs font-black shrink-0">
                            Q{item.itemNumber}
                          </span>
                          <div className="space-y-2 min-w-0 flex-1">
                            <h3 className="text-sm sm:text-base font-bold text-slate-900 leading-snug">
                              {item.questionText}
                            </h3>

                            {/* Quizizz Stacked Question Accuracy Bar */}
                            <div className="space-y-1 max-w-md">
                              <div className="flex items-center justify-between text-[11px] font-bold">
                                <span className="text-emerald-700">
                                  Benar: {item.correctCount} org ({item.correctRate}%)
                                </span>
                                <span className="text-rose-700">
                                  Salah: {item.wrongCount} org ({item.errorRate}%)
                                </span>
                              </div>
                              <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden flex">
                                {rightBarW > 0 && (
                                  <div
                                    className="bg-emerald-500 h-full"
                                    style={{ width: `${rightBarW}%` }}
                                  />
                                )}
                                {wrongBarW > 0 && (
                                  <div
                                    className="bg-rose-500 h-full"
                                    style={{ width: `${wrongBarW}%` }}
                                  />
                                )}
                                {emptyBarW > 0 && (
                                  <div
                                    className="bg-slate-300 h-full"
                                    style={{ width: `${emptyBarW}%` }}
                                  />
                                )}
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="shrink-0">
                          {item.totalResponses === 0 ? (
                            <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-500 text-[11px] font-bold">
                              Belum Ada Jawaban
                            </span>
                          ) : item.wrongCount === 0 ? (
                            <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-extrabold">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              100% Akurasi
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-rose-100 text-rose-800 text-[11px] font-extrabold">
                              <XCircle className="w-3.5 h-3.5" />
                              {item.wrongCount} Salah ({item.correctRate}% Akurasi)
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Opsi A-E Bars + Pemilih */}
                      <div className="space-y-2.5">
                        {item.optionStats.map((opt) => {
                          const barWidth =
                            item.totalResponses > 0
                              ? Math.max(opt.count > 0 ? 4 : 0, opt.percentage)
                              : 0;
                          return (
                            <div
                              key={opt.optionLetter}
                              className={`p-3 rounded-xl border space-y-2 ${
                                opt.isCorrect
                                  ? "bg-emerald-50/60 border-emerald-300"
                                  : opt.count > 0
                                  ? "bg-rose-50/40 border-rose-200"
                                  : "bg-slate-50/50 border-slate-200"
                              }`}
                            >
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                                <div className="flex items-start sm:items-center gap-2 min-w-0">
                                  <span
                                    className={`w-6 h-6 rounded-lg font-mono text-xs font-black flex items-center justify-center shrink-0 ${
                                      opt.isCorrect
                                        ? "bg-emerald-600 text-white"
                                        : opt.count > 0
                                        ? "bg-rose-600 text-white"
                                        : "bg-slate-200 text-slate-600"
                                    }`}
                                  >
                                    {opt.optionLetter}
                                  </span>
                                  <span className="font-semibold text-slate-900">
                                    {opt.optionText}
                                  </span>
                                  {opt.isCorrect && (
                                    <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-extrabold shrink-0">
                                      Kunci Jawaban
                                    </span>
                                  )}
                                  {!opt.isCorrect && opt.count > 0 && (
                                    <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-200 text-[10px] font-bold shrink-0">
                                      Salah / Pengecoh
                                    </span>
                                  )}
                                </div>

                                <span
                                  className={`font-mono text-xs font-black shrink-0 ${
                                    opt.isCorrect
                                      ? "text-emerald-800"
                                      : opt.count > 0
                                      ? "text-rose-700"
                                      : "text-slate-400"
                                  }`}
                                >
                                  {opt.count} Orang ({opt.percentage}%)
                                </span>
                              </div>

                              <div className="w-full h-2 rounded-full bg-white border border-slate-200/80 overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    opt.isCorrect ? "bg-emerald-500" : "bg-rose-500"
                                  }`}
                                  style={{ width: `${barWidth}%` }}
                                />
                              </div>

                              {opt.respondents.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                  <span className="text-[10px] font-bold text-slate-500 mr-1">
                                    Dipilih oleh ({opt.respondents.length}):
                                  </span>
                                  {opt.respondents.map((r) =>
                                    renderRespondentPill(
                                      r,
                                      opt.isCorrect ? "correct" : "wrong"
                                    )
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}

                        {item.unansweredRespondents.length > 0 && (
                          <div className="p-3 rounded-xl border border-amber-200 bg-amber-50/70 space-y-2 text-xs">
                            <div className="flex items-center justify-between font-bold text-amber-900">
                              <span>Tidak Dijawab / Kosong (Salah)</span>
                              <span className="font-mono font-black">
                                {item.unansweredRespondents.length} Orang
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {item.unansweredRespondents.map((r) =>
                                renderRespondentPill(r, "wrong")
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                      {item.wrongCount > 0 && (
                        <div className="p-3.5 rounded-xl bg-rose-50/80 border border-rose-200 text-xs space-y-1.5">
                          <div className="font-extrabold text-rose-900 flex items-center gap-1.5">
                            <AlertTriangle className="w-4 h-4 text-rose-600" />
                            <span>
                              Ringkasan Salahnya Di Mana Saja ({item.wrongCount} Orang):
                            </span>
                          </div>
                          <ul className="space-y-1 pl-1">
                            {item.wrongOptionSummary.map((w) => (
                              <li key={w.key} className="text-rose-950">
                                <span className="font-bold">
                                  • {w.label} ({w.count} org / {w.percentage}%):
                                </span>{" "}
                                <span className="text-rose-800">
                                  {w.respondents.map((r) => r.participantName).join(", ")}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}

          {activeQuizPackage.category === "Teka Teki Silang" && (
            <div className="space-y-4">
              {visibleCrosswordItems.map((clue) => (
                <div
                  key={clue.clueId}
                  className={`bg-white rounded-2xl p-4 sm:p-6 border shadow-sm space-y-3 ${
                    clue.wrongCount > 0 ? "border-rose-200" : "border-slate-200"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2.5 py-0.5 rounded-lg bg-slate-900 text-white font-mono text-[11px] font-bold">
                          #{clue.number} {clue.direction === "ACROSS" ? "Mendatar" : "Menurun"}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold">
                          Kunci: <strong className="font-mono">{clue.correctWord}</strong>
                        </span>
                      </div>
                      <h3 className="text-sm font-bold text-slate-900">{clue.clueText}</h3>
                    </div>

                    <div className="text-right text-xs font-bold space-y-0.5">
                      <div className="text-emerald-700">
                        Benar: {clue.correctCount} org ({clue.correctRate}%)
                      </div>
                      <div
                        className={clue.wrongCount > 0 ? "text-rose-700" : "text-slate-400"}
                      >
                        Salah: {clue.wrongCount} org ({clue.errorRate}%)
                      </div>
                    </div>
                  </div>

                  {clue.answerDistribution.map((dist) => (
                    <div
                      key={dist.answerText}
                      className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                        dist.isCorrect
                          ? "bg-emerald-50/70 border-emerald-200"
                          : "bg-rose-50/70 border-rose-200"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-black text-slate-900">
                          {dist.answerText} ({dist.isCorrect ? "Tepat" : "Salah"})
                        </span>
                        <span className="font-mono font-black">
                          {dist.count} Org ({dist.percentage}%)
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {dist.respondents.map((r) =>
                          renderRespondentPill(r, dist.isCorrect ? "correct" : "wrong")
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}

          {activeQuizPackage.category === "Games" && (
            <div className="space-y-4">
              {visibleGameStepItems.map((step) => (
                <div
                  key={step.stepNumber}
                  className={`bg-white rounded-2xl p-4 sm:p-6 border shadow-sm space-y-3 ${
                    step.wrongCount > 0 ? "border-rose-200" : "border-slate-200"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100">
                    <div className="space-y-1">
                      <span className="px-2.5 py-0.5 rounded-lg bg-indigo-900 text-white font-mono text-[11px] font-bold">
                        Urutan #{step.stepNumber}
                      </span>
                      <h3 className="text-sm font-bold text-slate-900">
                        Kunci: {step.expectedStep}
                      </h3>
                    </div>
                    <div className="text-right text-xs font-bold space-y-0.5">
                      <div className="text-emerald-700">
                        Tepat: {step.correctCount} org ({step.correctRate}%)
                      </div>
                      <div
                        className={step.wrongCount > 0 ? "text-rose-700" : "text-slate-400"}
                      >
                        Salah Urutan: {step.wrongCount} org ({step.errorRate}%)
                      </div>
                    </div>
                  </div>
                  {step.placedDistribution.map((dist) => (
                    <div
                      key={dist.stepText}
                      className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                        dist.isCorrect
                          ? "bg-emerald-50/70 border-emerald-200"
                          : "bg-rose-50/70 border-rose-200"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">
                          {dist.stepText}
                        </span>
                        <span className="font-mono font-black shrink-0">
                          {dist.count} Org ({dist.percentage}%)
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {dist.respondents.map((r) =>
                          renderRespondentPill(r, dist.isCorrect ? "correct" : "wrong")
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}

          {(activeQuizPackage.category === "Esay" ||
            activeQuizPackage.category === "Tugas") && (
            <div className="space-y-4">
              {report.subjectiveItems.map((item) => (
                <div
                  key={item.itemNumber}
                  className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200 shadow-sm space-y-4"
                >
                  <div className="pb-3 border-b border-slate-100 space-y-1.5">
                    <span className="px-2.5 py-0.5 rounded-full bg-slate-900 text-white text-[10px] font-bold">
                      Butir #{item.itemNumber} • {activeQuizPackage.category}
                    </span>
                    <h3 className="text-base font-extrabold text-slate-900">{item.title}</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">{item.description}</p>
                  </div>

                  {item.keywordCoverage && item.keywordCoverage.length > 0 && (
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                      <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                        <span>Ketercapaian Kata Kunci Rubrik:</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {item.keywordCoverage.map((kw) => (
                          <div
                            key={kw.keyword}
                            className="p-2.5 rounded-lg bg-white border border-slate-200 text-xs flex items-center justify-between gap-2"
                          >
                            <span className="font-bold text-slate-800">{kw.keyword}</span>
                            <span className="font-mono text-[11px] font-bold">
                              <span className="text-emerald-700">{kw.matchedCount} ada</span>{" "}
                              •{" "}
                              <span className="text-rose-700">{kw.missingCount} kurang</span>
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {item.responses.map((resp) => {
                    const isUrl = /^(https?:\/\/|\/api\/materials\/file\/)/i.test(
                      (resp.answerText || "").trim()
                    );
                    return (
                      <div
                        key={resp.submissionId}
                        className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="font-bold text-slate-900">
                            {resp.participantName}{" "}
                            <span className="font-normal text-slate-500">
                              ({resp.participantUnit})
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                resp.reviewStatus === "pending_review"
                                  ? "bg-amber-100 text-amber-900"
                                  : resp.score >= report.kkm
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-rose-100 text-rose-800"
                              }`}
                            >
                              {resp.reviewStatus === "pending_review"
                                ? "Menunggu Koreksi"
                                : `Nilai ${resp.score}`}
                            </span>
                            <button
                              type="button"
                              onClick={() => openSubmissionById(resp.submissionId)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[11px] font-bold"
                            >
                              <Eye className="w-3 h-3" />
                              <span>Lihat Detail</span>
                            </button>
                          </div>
                        </div>

                        {isUrl ? (
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewResource({
                                url: resp.answerText.trim(),
                                title: `${resp.participantName} — ${item.title}`,
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white hover:bg-blue-50 border border-slate-200 text-blue-700 font-semibold"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Buka Bukti Di Halaman: {resp.answerText}</span>
                          </button>
                        ) : (
                          <div className="p-2.5 rounded-lg bg-white border border-slate-200 text-slate-800 whitespace-pre-wrap leading-relaxed">
                            {resp.answerText}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>

      {/* =====================================================================
          TAB 4: MATRIX OVERVIEW GRID (PARTICIPANT × QUESTION QUIZIZZ GRID)
         ===================================================================== */}
      <div
        className={
          activeReportTab === "matrix"
            ? "bg-white rounded-2xl p-4 sm:p-6 border border-slate-200 shadow-sm space-y-4"
            : "hidden print:block bg-white rounded-2xl p-4 sm:p-6 border border-slate-200 space-y-4 print:mt-6"
        }
      >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                Matriks Overview Peserta × Soal
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Setiap kotak menampilkan opsi jawaban peserta per nomor soal. Klik kotak atau nama peserta untuk membuka rincian lembar jawabnya.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200">
                ■ Benar
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-200">
                ■ Salah
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                ■ Kosong / Belum
              </span>
            </div>
          </div>

          {matrix.columns.length === 0 ? (
            <div className="p-8 rounded-xl border border-dashed border-slate-300 text-center text-xs text-slate-500">
              Belum ada soal pada paket ini untuk ditampilkan di matriks.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-slate-200">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 text-[11px] font-bold">
                    <th className="py-2.5 px-3 text-center w-10 sticky left-0 bg-slate-50 z-10">
                      #
                    </th>
                    <th className="py-2.5 px-3 min-w-[180px] sticky left-10 bg-slate-50 z-10 border-r border-slate-200">
                      Nama Peserta
                    </th>
                    <th className="py-2.5 px-3 text-center">Skor</th>
                    <th className="py-2.5 px-3 text-center border-r border-slate-200">
                      Akurasi
                    </th>
                    {matrix.columns.map((col) => (
                      <th
                        key={col.key}
                        className="py-2.5 px-2.5 text-center min-w-[64px]"
                        title={col.title}
                      >
                        <button
                          type="button"
                          onClick={() => jumpToQuestionCard(col.questionId)}
                          className="hover:text-purple-700 font-mono font-black block w-full"
                        >
                          {col.shortLabel}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleMatrixRows.map((row) => (
                    <tr key={row.rowKey} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-500 sticky left-0 bg-white z-10">
                        {row.rank ?? "-"}
                      </td>
                      <td className="py-2.5 px-3 sticky left-10 bg-white z-10 border-r border-slate-200">
                        {row.submission ? (
                          <button
                            type="button"
                            onClick={() => setInspectedSubmission(row.submission!)}
                            className="font-bold text-slate-900 hover:text-blue-700 hover:underline text-left"
                          >
                            {row.participantName}
                          </button>
                        ) : (
                          <span className="font-semibold text-slate-500">
                            {row.participantName}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono font-black">
                        {row.score !== null ? row.score : "-"}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono font-bold border-r border-slate-200">
                        {row.accuracyPct !== null ? `${row.accuracyPct}%` : "-"}
                      </td>
                      {row.cells.map((cell) => {
                        const cellCls = !row.submission
                          ? "bg-slate-100 text-slate-400 border-slate-200"
                          : cell.state === "correct"
                          ? "bg-emerald-500 text-white border-emerald-600"
                          : cell.state === "wrong"
                          ? "bg-rose-500 text-white border-rose-600"
                          : cell.state === "pending"
                          ? "bg-amber-100 text-amber-900 border-amber-200"
                          : "bg-slate-200 text-slate-600 border-slate-300";
                        return (
                          <td key={cell.colKey} className="py-2 px-1.5 text-center">
                            <button
                              type="button"
                              disabled={!row.submission}
                              onClick={() =>
                                row.submission && setInspectedSubmission(row.submission)
                              }
                              title={
                                row.submission
                                  ? `Jawaban: ${cell.userAnswer}${
                                      cell.correctAnswer
                                        ? ` | Kunci: ${cell.correctAnswer}`
                                        : ""
                                    }`
                                  : "Belum mengisi"
                              }
                              className={`w-full min-w-[44px] py-1 px-1.5 rounded-lg border font-mono text-[11px] font-black transition disabled:opacity-60 ${cellCls}`}
                            >
                              {cell.displayCode}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-100 border-t-2 border-slate-300 font-bold text-slate-800">
                    <td colSpan={4} className="py-2.5 px-3 text-right uppercase text-[11px]">
                      Akurasi Kelas per Soal
                    </td>
                    {matrix.columns.map((col) => (
                      <td
                        key={col.key}
                        className={`py-2.5 px-2 text-center font-mono text-[11px] font-black ${
                          col.totalAttempts === 0
                            ? "text-slate-400"
                            : col.accuracyPct >= 75
                            ? "text-emerald-700"
                            : col.accuracyPct >= 50
                            ? "text-amber-700"
                            : "text-rose-700"
                        }`}
                      >
                        {col.totalAttempts > 0 ? `${col.accuracyPct}%` : "-"}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>

      {/* Modal Detail Jawaban Peserta */}
      <SubmissionDetailModal
        submission={inspectedSubmission}
        modules={modules}
        mcQuestions={mcQuestions}
        quizPackage={activeQuizPackage}
        passingGradeOverride={activeQuizPackage.passingGrade}
        onClose={() => setInspectedSubmission(null)}
      />

      <InAppResourceModal
        resource={previewResource}
        userId={currentUser?.id}
        onClose={() => setPreviewResource(null)}
      />
    </div>
  );
}
