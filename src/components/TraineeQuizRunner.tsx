"use client";

import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Hourglass,
  Maximize2,
  Minimize2,
  RotateCcw,
  Send,
  ShieldCheck,
  X,
  XCircle,
} from "lucide-react";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFeedback } from "@/context/FeedbackContext";
import {
  computeTtsGridLayout,
  ModuleMaterial,
  ModuleQuizPackage,
  PUBLIC_DEFAULT_EXAM_QUESTIONS,
  resolveExamPassingGrade,
  useLMS,
  UserTrainingEnrollment,
} from "@/context/LMSContext";
import { createScrambledSteps } from "@/components/QuizCardHelpers";
import { validateSafeUrl } from "@/lib/lms-validation";
import { MaterialFileDropzone } from "@/components/MaterialFileDropzone";
import { InAppResourceModal } from "@/components/InAppMaterialViewer";

interface TraineeQuizRunnerProps {
  pkg?: ModuleQuizPackage | null;
  examMaterial?: ModuleMaterial | null;
  enrollment: UserTrainingEnrollment;
  onClose: () => void;
  onSubmitted: (message: string) => void;
}

interface RunnerQuestion {
  id: number;
  question: string;
  options: string[];
  weight?: number;
}

export const TraineeQuizRunner: React.FC<TraineeQuizRunnerProps> = ({
  pkg,
  examMaterial,
  enrollment,
  onClose,
  onSubmitted,
}) => {
  const {
    currentUser,
    modules,
    mcQuestions,
    essayPrompts,
    caseTasks,
    crosswordClues,
    sopGames,
    startQuizAttempt,
    submitQuizAttempt,
    submitExamAttempt,
    recordProctoringViolation,
    getParticipantAttemptCount,
  } = useLMS();

  const { notify, confirm } = useFeedback();
  const isExamMode = Boolean(examMaterial);
  const moduleId = examMaterial?.moduleId ?? enrollment.moduleId;
  const activeMod = useMemo(
    () => modules.find((m) => m.id === moduleId),
    [modules, moduleId]
  );

  const attemptLimit = !isExamMode ? pkg?.attemptLimit || 0 : 0;
  const usedAttempts = useMemo(() => {
    if (isExamMode || !pkg) return 0;
    return getParticipantAttemptCount({
      moduleId,
      category: pkg.category,
      quizPackageId: pkg.id,
      enrollmentId: enrollment.id,
      participantName: enrollment.fullName,
      isExam: false,
    });
  }, [
    isExamMode,
    pkg,
    moduleId,
    enrollment.id,
    enrollment.fullName,
    getParticipantAttemptCount,
  ]);
  const isAttemptLimitReached =
    !isExamMode && attemptLimit > 0 && usedAttempts >= attemptLimit;

  const effectiveTitle = isExamMode
    ? examMaterial!.materialTitle
    : pkg?.title || "Evaluasi Modul";
  const effectiveCategoryLabel = isExamMode
    ? "UJIAN AKHIR (EXAM)"
    : pkg?.category || "Pilihan Ganda";
  const durationMinutes = isExamMode
    ? examMaterial!.estimatedMinutes || 60
    : pkg?.estimatedMinutes || 20;
  const totalSeconds = Math.max(60, durationMinutes * 60);
  const kkm = isExamMode
    ? resolveExamPassingGrade(examMaterial!, activeMod?.passingGrade)
    : pkg?.passingGrade || activeMod?.passingGrade || 75;

  const requiresFullscreenProctoring =
    isExamMode || pkg?.category === "Pilihan Ganda";

  const [hasStarted, setHasStarted] = useState<boolean>(!requiresFullscreenProctoring);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [secondsLeft, setSecondsLeft] = useState<number>(totalSeconds);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [proctoringActive] = useState<boolean>(requiresFullscreenProctoring);
  const [violationCount, setViolationCount] = useState<number>(0);
  const [lastViolationWarning, setLastViolationWarning] = useState<string | null>(
    null
  );
  const [attemptSessionId, setAttemptSessionId] = useState<string | undefined>(
    undefined
  );
  const [resultSummary, setResultSummary] = useState<{
    score: number;
    passed: boolean;
    message: string;
    isPendingReview?: boolean;
    autoSubmitted?: boolean;
    canRetryAfterSubmit?: boolean;
  } | null>(null);

  const hasSubmittedRef = useRef<boolean>(false);
  const enteredFullscreenRef = useRef<boolean>(false);
  const startedServerSessionRef = useRef<boolean>(false);

  // Filter items belonging to package (without trusting or needing answer keys)
  const pkgMcQuestions = useMemo<RunnerQuestion[]>(() => {
    if (isExamMode) {
      const linkedPkgId = examMaterial?.quizId ? String(examMaterial.quizId) : "";
      const modQuestions = mcQuestions.filter(
        (q) =>
          (linkedPkgId && q.quizPackageId === linkedPkgId) ||
          (q.moduleId === moduleId && !q.quizPackageId)
      );
      if (modQuestions.length > 0) return modQuestions;
      const anyModMc = mcQuestions.filter((q) => q.moduleId === moduleId);
      if (anyModMc.length > 0) return anyModMc;
      return PUBLIC_DEFAULT_EXAM_QUESTIONS;
    }
    if (!pkg) return [];
    const byPkg = mcQuestions.filter((q) => q.quizPackageId === pkg.id);
    return byPkg.length > 0
      ? byPkg
      : mcQuestions.filter((q) => q.moduleId === moduleId);
  }, [isExamMode, examMaterial?.quizId, mcQuestions, pkg, moduleId]);

  const pkgEssays = useMemo(() => {
    if (!pkg) return [];
    const byPkg = essayPrompts.filter((p) => p.quizPackageId === pkg.id);
    return byPkg.length > 0
      ? byPkg
      : essayPrompts.filter((p) => p.moduleId === moduleId);
  }, [essayPrompts, pkg, moduleId]);

  const pkgTasks = useMemo(() => {
    if (!pkg) return [];
    const byPkg = caseTasks.filter((t) => t.quizPackageId === pkg.id);
    return byPkg.length > 0
      ? byPkg
      : caseTasks.filter((t) => t.moduleId === moduleId);
  }, [caseTasks, pkg, moduleId]);

  const pkgClues = useMemo(() => {
    if (!pkg) return [];
    const byPkg = crosswordClues.filter((c) => c.quizPackageId === pkg.id);
    return byPkg.length > 0
      ? byPkg
      : crosswordClues.filter((c) => c.moduleId === moduleId);
  }, [crosswordClues, pkg, moduleId]);

  const pkgGame = useMemo(() => {
    if (!pkg) return null;
    const byPkg = sopGames.find((g) => g.quizPackageId === pkg.id);
    return byPkg || sopGames.find((g) => g.moduleId === moduleId) || null;
  }, [sopGames, pkg, moduleId]);

  const [mcAnswers, setMcAnswers] = useState<Record<number, number>>({});
  const [currentMcIdx, setCurrentMcIdx] = useState<number>(0);
  const [essayText, setEssayText] = useState(enrollment.essayAnswerText || "");
  const [taskUrl, setTaskUrl] = useState(enrollment.taskSubmissionUrl || "");
  const [taskNotes, setTaskNotes] = useState("");
  const [previewTaskAttachment, setPreviewTaskAttachment] = useState<{
    url: string;
    title?: string;
  } | null>(null);
  const [ttsGridAnswers, setTtsGridAnswers] = useState<Record<string, string>>({});
  const [shuffledSteps, setShuffledSteps] = useState<string[]>([]);

  useEffect(() => {
    if (!isExamMode && pkg?.category === "Games" && pkgGame) {
      const baseSteps = [...(pkgGame.orderedSteps || [])];
      setShuffledSteps(
        currentUser.role === "trainee"
          ? baseSteps
          : createScrambledSteps(baseSteps)
      );
    }
  }, [isExamMode, pkg?.category, pkgGame, currentUser.role]);

  const beginServerSession = useCallback(async () => {
    if (isAttemptLimitReached || startedServerSessionRef.current) return;
    startedServerSessionRef.current = true;
    const res = await startQuizAttempt({
      enrollmentId: enrollment.id,
      moduleId,
      quizPackageId: !isExamMode ? pkg?.id : undefined,
      examMaterialId: isExamMode ? examMaterial?.id : undefined,
      isExam: isExamMode,
    });
    if (res.ok && res.data) {
      setAttemptSessionId(res.data.id);
      const remainingMs = Date.parse(res.data.expiresAt) - Date.now();
      if (Number.isFinite(remainingMs) && remainingMs > 0) {
        setSecondsLeft(Math.min(totalSeconds, Math.ceil(remainingMs / 1000)));
      }
    } else if (!res.ok && res.error) {
      notify({
        type: "error",
        title: "Akses Evaluasi",
        message: res.error,
        category: "Evaluasi",
      });
    }
  }, [
    isAttemptLimitReached,
    startQuizAttempt,
    enrollment.id,
    moduleId,
    isExamMode,
    pkg?.id,
    examMaterial?.id,
    totalSeconds,
    notify,
  ]);

  useEffect(() => {
    if (!requiresFullscreenProctoring && !isAttemptLimitReached) {
      void beginServerSession();
    }
  }, [requiresFullscreenProctoring, isAttemptLimitReached, beginServerSession]);

  const enterFullscreen = useCallback(async () => {
    if (typeof document === "undefined") return;
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
        enteredFullscreenRef.current = true;
        setIsFullscreen(true);
      }
    } catch {
      // ignore browser fullscreen block
    }
  }, []);

  const exitFullscreenIfActive = useCallback(async () => {
    if (typeof document === "undefined") return;
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      // ignore
    }
    setIsFullscreen(false);
  }, []);

  const handleSafeClose = useCallback(() => {
    void exitFullscreenIfActive();
    onClose();
  }, [exitFullscreenIfActive, onClose]);

  const handleStartEvaluation = async () => {
    if (requiresFullscreenProctoring) {
      await enterFullscreen();
    }
    hasSubmittedRef.current = false;
    startedServerSessionRef.current = false;
    setSecondsLeft(totalSeconds);
    await beginServerSession();
    setHasStarted(true);
  };

  useEffect(() => {
    if (!proctoringActive || !hasStarted || resultSummary) return;

    const recordViolation = (label: string) => {
      setViolationCount((c) => c + 1);
      setLastViolationWarning(label);
      recordProctoringViolation(enrollment.id, `${effectiveTitle}: ${label}`);
    };

    const onVisibility = () => {
      if (document.hidden) {
        recordViolation("Berpindah tab / menyembunyikan jendela ujian");
      }
    };
    const onBlur = () => recordViolation("Kehilangan fokus jendela browser");
    const onFullscreenChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      if (!active && enteredFullscreenRef.current && !hasSubmittedRef.current) {
        recordViolation("Keluar dari mode Fullscreen saat ujian berlangsung");
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    document.addEventListener("fullscreenchange", onFullscreenChange);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
    };
  }, [
    proctoringActive,
    hasStarted,
    resultSummary,
    enrollment.id,
    effectiveTitle,
    recordProctoringViolation,
  ]);

  useEffect(() => {
    if (!hasStarted || resultSummary) return;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [hasStarted, resultSummary]);

  // Crossword Grid Layout without requiring plaintext answers in client state
  const ttsLayout = useMemo(() => {
    if (isExamMode || pkg?.category !== "Teka Teki Silang" || pkgClues.length === 0) {
      return { rows: 0, cols: 0, cells: {} as Record<string, { number?: number; active: boolean }> };
    }
    return computeTtsGridLayout(pkgClues);
  }, [isExamMode, pkg?.category, pkgClues]);

  const formatTimer = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  const elapsedSeconds = Math.max(1, totalSeconds - secondsLeft);

  const executeServerSubmit = useCallback(
    async (autoSubmitted = false) => {
      if (hasSubmittedRef.current || submitting) return;

      // Client pre-checks for manual submissions
      if (!isExamMode && pkg?.category === "Esay" && essayText.trim().length < 5 && !autoSubmitted) {
        notify({
          type: "warning",
          title: "Jawaban Esai Terlalu Singkat",
          message: "Tuliskan analisa jawaban Esai minimal 5 karakter.",
          category: "Evaluasi",
        });
        return;
      }
      if (!isExamMode && pkg?.category === "Tugas" && !autoSubmitted) {
        if (taskUrl.trim()) {
          const urlRes = validateSafeUrl(taskUrl.trim());
          if (!urlRes.ok) {
            notify({
              type: "error",
              title: "URL Tidak Valid",
              message: urlRes.error || "URL bukti tugas tidak valid.",
              category: "Evaluasi",
            });
            return;
          }
        } else if (!taskNotes.trim()) {
          notify({
            type: "warning",
            title: "Bukti Tugas Kosong",
            message: "Isi link dokumen/foto bukti atau catatan ringkasan pengerjaan.",
            category: "Evaluasi",
          });
          return;
        }
      }

      hasSubmittedRef.current = true;
      setSubmitting(true);

      try {
        if (isExamMode && examMaterial) {
          const res = await submitExamAttempt({
            attemptSessionId,
            enrollmentId: enrollment.id,
            moduleId,
            examMaterialId: examMaterial.id,
            mcAnswers,
            durationSeconds: elapsedSeconds,
            autoSubmittedOnTimeout: autoSubmitted,
          });
          await exitFullscreenIfActive();
          if (!res.ok || !res.data) {
            hasSubmittedRef.current = false;
            notify({
              type: "error",
              title: "Pengiriman Gagal",
              message: res.error || "Server gagal memproses Ujian Akhir.",
              category: "Evaluasi",
            });
            return;
          }
          const { score, passed, passingGrade } = res.data;
          setResultSummary({
            score,
            passed,
            autoSubmitted,
            canRetryAfterSubmit: true,
            message: autoSubmitted
              ? `Waktu ujian habis! Sistem mengirim otomatis & menilai di server. Skor Ujian Akhir: ${score} (${passed ? "LULUS" : "BELUM MEMENUHI"} KKM ${passingGrade}).`
              : passed
                ? `Selamat! Anda LULUS Ujian Akhir "${examMaterial.materialTitle}" dengan skor ${score} (KKM ${passingGrade}).`
                : `Skor Ujian Akhir Anda ${score} (di bawah KKM ${passingGrade}). Silakan pelajari kembali materi dan ulangi ujian.`,
          });
          onSubmitted(`Hasil Ujian Akhir (${score}/100) diverifikasi & tersimpan di server.`);
          return;
        }

        if (!pkg) return;
        const res = await submitQuizAttempt({
          attemptSessionId,
          enrollmentId: enrollment.id,
          moduleId,
          quizPackageId: pkg.id,
          category: pkg.category,
          mcAnswers,
          gridAnswers: ttsGridAnswers,
          sopOrderedSteps: shuffledSteps,
          essayText: essayText.trim(),
          taskUrl: taskUrl.trim(),
          taskNotes: taskNotes.trim(),
          durationSeconds: elapsedSeconds,
          isRemedial: usedAttempts > 0,
          autoSubmittedOnTimeout: autoSubmitted,
        });
        await exitFullscreenIfActive();
        if (!res.ok || !res.data) {
          hasSubmittedRef.current = false;
          notify({
            type: "error",
            title: "Pengiriman Gagal",
            message: res.error || "Server gagal menilai pengiriman quiz.",
            category: "Evaluasi",
          });
          return;
        }

        const { submission, passed, passingGrade } = res.data;
        const isPendingReview = submission.reviewStatus === "pending_review";
        const canRetryAfter = attemptLimit <= 0 || usedAttempts + 1 < attemptLimit;
        setResultSummary({
          score: submission.score,
          passed,
          isPendingReview,
          autoSubmitted,
          canRetryAfterSubmit: canRetryAfter,
          message: isPendingReview
            ? `Jawaban ${pkg.category} Anda telah disimpan ke Inbox Penilaian Trainer dengan status Menunggu Koreksi Trainer.`
            : passed
              ? `Luar biasa! Skor Anda ${submission.score}/100 memenuhi KKM ${passingGrade} untuk "${pkg.title}".`
              : `Skor Anda ${submission.score}/100 (KKM ${passingGrade}). ${canRetryAfter
                ? "Anda masih dapat mengulang untuk meningkatkan skor."
                : "Batas percobaan paket ini telah habis."
              }`,
        });
        onSubmitted(
          isPendingReview
            ? `Jawaban ${pkg.category} terkirim dan menunggu koreksi Trainer.`
            : `Skor ${pkg.title}: ${submission.score}/100 (${passed ? "Lulus" : "Belum KKM"}).`
        );
      } finally {
        setSubmitting(false);
      }
    },
    [
      submitting,
      isExamMode,
      pkg,
      essayText,
      taskUrl,
      taskNotes,
      notify,
      examMaterial,
      submitExamAttempt,
      attemptSessionId,
      enrollment.id,
      moduleId,
      mcAnswers,
      elapsedSeconds,
      exitFullscreenIfActive,
      onSubmitted,
      submitQuizAttempt,
      ttsGridAnswers,
      shuffledSteps,
      usedAttempts,
      attemptLimit,
    ]
  );

  // Auto-submit once countdown hits 00:00
  useEffect(() => {
    if (hasStarted && !resultSummary && secondsLeft === 0 && !hasSubmittedRef.current) {
      void executeServerSubmit(true);
    }
  }, [hasStarted, resultSummary, secondsLeft, executeServerSubmit]);

  const handleRetry = async () => {
    if (!resultSummary?.canRetryAfterSubmit) return;
    hasSubmittedRef.current = false;
    startedServerSessionRef.current = false;
    setResultSummary(null);
    setMcAnswers({});
    setCurrentMcIdx(0);
    setTtsGridAnswers({});
    setSecondsLeft(totalSeconds);
    if (requiresFullscreenProctoring) {
      await enterFullscreen();
    }
    await beginServerSession();
  };

  const moveStep = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= shuffledSteps.length) return;
    const next = [...shuffledSteps];
    [next[index], next[target]] = [next[target], next[index]];
    setShuffledSteps(next);
  };

  const timerWarningClass =
    secondsLeft <= 60
      ? "bg-rose-600/20 text-rose-200 border-rose-500/40 animate-pulse"
      : secondsLeft <= 300
        ? "bg-amber-500/20 text-amber-200 border-amber-400/40"
        : "bg-slate-800 text-slate-200 border-slate-700";

  if (isAttemptLimitReached && !resultSummary) {
    return (
      <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl max-w-md w-full p-7 text-center border border-slate-200 shadow-2xl space-y-4">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <h3 className="text-lg font-bold text-slate-900">
            Batas Percobaan Tercapai
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            Anda telah mencapai batas maksimum pengerjaan untuk paket{" "}
            <strong>{effectiveTitle}</strong> ({usedAttempts}/{attemptLimit} kali). Hubungi Trainer apabila Anda membutuhkan kesempatan remedial tambahan.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-blue-600 text-white text-xs font-semibold transition-colors"
          >
            Kembali ke Daftar Evaluasi
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-2 sm:p-6 overflow-y-auto">
      <div
        className={`bg-white flex flex-col border border-slate-200 overflow-hidden transition-all ${isFullscreen
          ? "w-full h-full max-w-none max-h-none rounded-none"
          : "rounded-2xl shadow-2xl max-w-4xl w-full max-h-[92vh]"
          }`}
      >
        <div className="px-5 sm:px-6 py-4 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-medium text-blue-300">
              <span>{effectiveCategoryLabel}</span>
              <span>•</span>
              <span>KKM: {kkm}</span>
              <span>•</span>
              <span>{durationMinutes} Menit</span>
              {attemptLimit > 0 && (
                <>
                  <span>•</span>
                  <span>
                    Percobaan {usedAttempts + (resultSummary ? 0 : 1)}/{attemptLimit}
                  </span>
                </>
              )}
            </div>
            <h2 className="text-base sm:text-lg font-bold text-white mt-0.5">
              {effectiveTitle}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {hasStarted && (
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border font-mono text-xs font-semibold ${timerWarningClass}`}
                title="Waktu tersisa — jawaban dikirim otomatis saat 00:00"
              >
                <Clock className="w-3.5 h-3.5" />
                {formatTimer(secondsLeft)}
              </span>
            )}
            {proctoringActive && hasStarted && (
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium ${violationCount > 0
                  ? "bg-rose-600 text-white"
                  : "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                  }`}
              >
                <ShieldCheck className="w-3 h-3" />
                Proctoring ({violationCount} pelanggaran)
              </span>
            )}
            {requiresFullscreenProctoring && hasStarted && !resultSummary && (
              <button
                type="button"
                onClick={() =>
                  isFullscreen ? void exitFullscreenIfActive() : void enterFullscreen()
                }
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition text-xs"
                title={isFullscreen ? "Keluar Fullscreen" : "Masuk Mode Fullscreen"}
              >
                {isFullscreen ? (
                  <Minimize2 className="w-3.5 h-3.5" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
              </button>
            )}
            <button
              onClick={handleSafeClose}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
              aria-label="Tutup"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1">
          {!hasStarted && !resultSummary ? (
            <div className="py-6 sm:py-10 max-w-xl mx-auto text-center space-y-5">
              <div className="w-16 h-16 rounded-2xl bg-blue-50 border border-blue-200 text-blue-600 mx-auto flex items-center justify-center">
                <ShieldCheck className="w-7 h-7" />
              </div>
              <div className="space-y-2.5">
                <span className="inline-block px-3 py-1 rounded-full text-xs font-medium bg-amber-50 text-amber-700 border border-amber-200">
                  {isExamMode ? "Ujian Akhir Tersertifikasi" : "Evaluasi Terawasi Proctoring"}
                </span>
                <h3 className="text-xl font-bold text-slate-900">
                  Siap Memulai {isExamMode ? "Ujian Akhir" : pkg?.category}?
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Untuk menjaga integritas penilaian server, timer diawasi secara server-side dan sistem mengaktifkan{" "}
                  <strong>Mode Fullscreen</strong>.
                </p>
              </div>

              <div className="grid grid-cols-3 gap-3 text-left bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs">
                <div>
                  <div className="text-[11px] font-medium text-slate-500">Durasi</div>
                  <div className="font-bold text-slate-900 mt-0.5">
                    {durationMinutes} Menit
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-medium text-slate-500">Jumlah Soal</div>
                  <div className="font-bold text-slate-900 mt-0.5">
                    {pkgMcQuestions.length} Butir
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-medium text-slate-500">Standar KKM</div>
                  <div className="font-bold text-emerald-700 mt-0.5">{kkm} / 100</div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleSafeClose}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors"
                >
                  Kembali
                </button>
                <button
                  type="button"
                  onClick={() => void handleStartEvaluation()}
                  className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white shadow-xs text-xs font-semibold flex items-center gap-2 transition-colors"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>Mulai Sekarang (Mode Fullscreen)</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {lastViolationWarning && !resultSummary && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-medium">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>
                      Peringatan Proctoring: {lastViolationWarning}. Insiden ini tercatat di log audit peserta.
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {!isFullscreen && (
                      <button
                        type="button"
                        onClick={() => void enterFullscreen()}
                        className="px-3 py-1 rounded-lg bg-rose-600 text-white font-semibold text-xs"
                      >
                        Masuk Fullscreen Lagi
                      </button>
                    )}
                    <button
                      onClick={() => setLastViolationWarning(null)}
                      className="text-rose-700 font-semibold underline"
                    >
                      Tutup
                    </button>
                  </div>
                </div>
              )}

              {resultSummary ? (
                <div className="py-8 text-center space-y-5">
                  <div
                    className={`w-20 h-20 mx-auto rounded-2xl border flex items-center justify-center ${resultSummary.isPendingReview
                      ? "bg-amber-50 border-amber-200 text-amber-600"
                      : resultSummary.passed
                        ? "bg-emerald-50 border-emerald-200 text-emerald-600"
                        : "bg-rose-50 border-rose-200 text-rose-600"
                      }`}
                  >
                    {resultSummary.isPendingReview ? (
                      <Hourglass className="w-9 h-9" />
                    ) : resultSummary.passed ? (
                      <CheckCircle2 className="w-9 h-9" />
                    ) : (
                      <XCircle className="w-9 h-9" />
                    )}
                  </div>
                  <div>
                    <div className="text-xs font-medium text-slate-500">
                      {resultSummary.isPendingReview
                        ? "Status: Menunggu Koreksi Trainer"
                        : isExamMode
                          ? "Hasil Ujian Akhir Tercatat"
                          : "Hasil Evaluasi Tercatat"}
                    </div>
                    {resultSummary.isPendingReview ? (
                      <div className="mt-2 inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-amber-50 border border-amber-200 text-amber-700 font-semibold text-sm">
                        <Hourglass className="w-4 h-4" />
                        <span>Menunggu Koreksi Trainer</span>
                      </div>
                    ) : (
                      <div className="text-5xl font-bold text-slate-900 mt-1 tabular-nums">
                        {resultSummary.score}
                      </div>
                    )}
                    <p className="text-sm text-slate-600 mt-3 max-w-lg mx-auto leading-relaxed">
                      {resultSummary.message}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                    {!resultSummary.isPendingReview && resultSummary.canRetryAfterSubmit && (
                      <button
                        onClick={() => void handleRetry()}
                        className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium text-xs flex items-center gap-2"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Kerjakan Ulang
                      </button>
                    )}
                    <button
                      onClick={handleSafeClose}
                      className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-xs"
                    >
                      Selesai &amp; Kembali ke Portal
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {pkg?.description && (
                    <p className="text-xs text-slate-600 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                      {pkg.description}
                    </p>
                  )}

                  {(isExamMode || pkg?.category === "Pilihan Ganda") && (
                    <div className="space-y-4">
                      {pkgMcQuestions.length === 0 ? (
                        <div className="text-center py-8 text-xs text-slate-500">
                          Belum ada butir soal Pilihan Ganda pada paket ini.
                        </div>
                      ) : (() => {
                        const safeMcIdx = Math.min(currentMcIdx, Math.max(0, pkgMcQuestions.length - 1));
                        const activeQ = pkgMcQuestions[safeMcIdx];
                        const answeredCount = pkgMcQuestions.filter(
                          (q) => mcAnswers[q.id] !== undefined
                        ).length;
                        const isFirstQ = safeMcIdx === 0;
                        const isLastQ = safeMcIdx >= pkgMcQuestions.length - 1;

                        return (
                          <div className="space-y-4">
                            {/* Single-Question Header & Number Navigator */}
                            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <span className="font-bold text-slate-900">
                                  Soal {safeMcIdx + 1} dari {pkgMcQuestions.length}
                                </span>
                                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700 tabular-nums">
                                  Terjawab {answeredCount}/{pkgMcQuestions.length}
                                </span>
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {pkgMcQuestions.map((qItem, qIdx) => {
                                  const isActive = qIdx === safeMcIdx;
                                  const isAnswered = mcAnswers[qItem.id] !== undefined;
                                  return (
                                    <button
                                      key={qItem.id}
                                      type="button"
                                      onClick={() => setCurrentMcIdx(qIdx)}
                                      className={`w-8 h-8 rounded-lg text-xs font-bold border transition tabular-nums ${
                                        isActive
                                          ? "bg-blue-600 text-white border-blue-600 ring-2 ring-blue-500/25 shadow-2xs"
                                          : isAnswered
                                            ? "bg-emerald-50 text-emerald-700 border-emerald-300 hover:bg-emerald-100"
                                            : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100"
                                      }`}
                                      title={`Buka Soal #${qIdx + 1}`}
                                    >
                                      {qIdx + 1}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            {/* Active Single Question & Options */}
                            <div
                              key={activeQ.id}
                              className="p-4 sm:p-5 rounded-xl border border-slate-200 bg-white shadow-2xs space-y-4"
                            >
                              <div className="flex items-start gap-2.5">
                                <span className="px-2 py-0.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-700 font-bold text-xs shrink-0 tabular-nums">
                                  #{safeMcIdx + 1}
                                </span>
                                <div className="font-semibold text-sm sm:text-base text-slate-900 leading-relaxed">
                                  {activeQ.question}
                                </div>
                              </div>

                              <div className="grid grid-cols-1 gap-2.5">
                                {activeQ.options.map((opt, optIdx) => {
                                  const selected = mcAnswers[activeQ.id] === optIdx;
                                  return (
                                    <button
                                      key={optIdx}
                                      type="button"
                                      onClick={() =>
                                        setMcAnswers((prev) => ({
                                          ...prev,
                                          [activeQ.id]: optIdx,
                                        }))
                                      }
                                      className={`text-left px-4 py-3 rounded-xl border text-xs sm:text-sm font-medium transition ${
                                        selected
                                          ? "bg-blue-600 text-white border-blue-600 font-semibold shadow-xs"
                                          : "bg-slate-50/70 hover:bg-blue-50/60 text-slate-800 border-slate-200 hover:border-blue-300"
                                      }`}
                                    >
                                      {opt}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            {/* Prev / Next Stepper Controls */}
                            <div className="flex items-center justify-between gap-2 pt-1">
                              <button
                                type="button"
                                disabled={isFirstQ}
                                onClick={() => setCurrentMcIdx((i) => Math.max(0, i - 1))}
                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold text-slate-700 transition"
                              >
                                <ChevronLeft className="w-3.5 h-3.5" />
                                <span>Soal Sebelumnya</span>
                              </button>

                              {!isLastQ ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCurrentMcIdx((i) =>
                                      Math.min(pkgMcQuestions.length - 1, i + 1)
                                    )
                                  }
                                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-blue-600 text-white text-xs font-semibold transition"
                                >
                                  <span>Soal Berikutnya</span>
                                  <ChevronRight className="w-3.5 h-3.5" />
                                </button>
                              ) : (
                                <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-xl">
                                  Soal terakhir — silakan periksa &amp; kirim jawaban di bawah
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  )}

                  {!isExamMode && pkg?.category === "Esay" && (
                    <div className="space-y-4">
                      <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-medium">
                        Catatan: Setelah dikirim, jawaban Esay berstatus{" "}
                        <strong>Menunggu Koreksi Trainer</strong> hingga Trainer memberikan skor final di Inbox Penilaian.
                      </div>
                      {pkgEssays.map((ep) => (
                        <div
                          key={ep.id}
                          className="p-4 rounded-xl bg-blue-50/50 border border-blue-200 space-y-2"
                        >
                          <div className="font-semibold text-sm text-slate-900">{ep.title}</div>
                          <p className="text-xs text-slate-700 leading-relaxed">{ep.prompt}</p>
                        </div>
                      ))}
                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold text-slate-700 block">
                          Jawaban Analisa Anda:
                        </label>
                        <textarea
                          rows={6}
                          value={essayText}
                          onChange={(e) => setEssayText(e.target.value)}
                          placeholder="Tuliskan analisa teknis dan langkah perbaikan secara sistematis..."
                          className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 outline-none"
                        />
                      </div>
                    </div>
                  )}

                  {!isExamMode && pkg?.category === "Tugas" && (
                    <div className="space-y-4">
                      <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-medium">
                        Catatan: Bukti tugas akan masuk ke antrean{" "}
                        <strong>Menunggu Koreksi Trainer</strong> untuk diperiksa kelengkapannya sebelum nilai final masuk ke rapor.
                      </div>
                      {pkgTasks.map((t) => (
                        <div
                          key={t.id}
                          className="p-4 rounded-xl bg-amber-50/50 border border-amber-200 space-y-2"
                        >
                          <div className="font-semibold text-sm text-slate-900">{t.title}</div>
                          <p className="text-xs text-slate-700">{t.scenario}</p>
                          {t.deliverables.length > 0 && (
                            <ul className="list-disc pl-5 text-xs text-slate-700 space-y-1 pt-1">
                              {t.deliverables.map((d, i) => (
                                <li key={i}>{d}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      ))}
                      <div className="space-y-3">
                        <MaterialFileDropzone
                          mode="quiz_attachment"
                          compact
                          currentUrl={taskUrl}
                          onUploaded={(info) => setTaskUrl(info.url)}
                        />
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <label className="text-xs font-semibold text-slate-700 block">
                              Link Dokumen / Foto Bukti Praktik (URL atau File Terunggah):
                            </label>
                            {taskUrl.trim() && (
                              <button
                                type="button"
                                onClick={() =>
                                  setPreviewTaskAttachment({
                                    url: taskUrl.trim(),
                                    title: `Pratinjau Lampiran Tugas — ${pkg?.title || "Tugas"}`,
                                  })
                                }
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:underline"
                              >
                                <Eye className="w-3 h-3" />
                                <span>Pratinjau Di Halaman</span>
                              </button>
                            )}
                          </div>
                          <input
                            type="text"
                            value={taskUrl}
                            onChange={(e) => setTaskUrl(e.target.value)}
                            placeholder="https://drive.google.com/... atau upload berkas di atas"
                            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 outline-none"
                          />
                        </div>
                        <div>
                          <label className="text-xs font-semibold text-slate-700 block mb-1">
                            Catatan Tambahan untuk Trainer (Opsional):
                          </label>
                          <textarea
                            rows={3}
                            value={taskNotes}
                            onChange={(e) => setTaskNotes(e.target.value)}
                            placeholder="Contoh: Hasil ukur redaman OPM -19.2 dBm."
                            className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 outline-none"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {!isExamMode && pkg?.category === "Teka Teki Silang" && (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                      <div className="overflow-x-auto bg-slate-50 p-4 rounded-xl border border-slate-200 flex justify-center">
                        {ttsLayout.rows === 0 ? (
                          <div className="text-xs text-slate-500">
                            Belum ada clue TTS pada paket ini.
                          </div>
                        ) : (
                          <div
                            className="grid gap-1"
                            style={{
                              gridTemplateColumns: `repeat(${ttsLayout.cols}, minmax(32px, 38px))`,
                            }}
                          >
                            {Array.from({ length: ttsLayout.rows }).map((_, r) =>
                              Array.from({ length: ttsLayout.cols }).map((__, c) => {
                                const key = `${r}-${c}`;
                                const cell = ttsLayout.cells[key];
                                if (!cell || !cell.active) {
                                  return (
                                    <div
                                      key={key}
                                      className="w-8 h-8 sm:w-9 sm:h-9 bg-slate-200/60 rounded-lg"
                                    />
                                  );
                                }
                                return (
                                  <div key={key} className="relative w-8 h-8 sm:w-9 sm:h-9">
                                    {cell.number !== undefined && (
                                      <span className="absolute top-0.5 left-1 text-[8px] font-bold text-blue-600 pointer-events-none">
                                        {cell.number}
                                      </span>
                                    )}
                                    <input
                                      type="text"
                                      maxLength={1}
                                      value={ttsGridAnswers[key] || ""}
                                      onChange={(e) =>
                                        setTtsGridAnswers((prev) => ({
                                          ...prev,
                                          [key]: e.target.value.toUpperCase().slice(0, 1),
                                        }))
                                      }
                                      className="w-full h-full text-center font-mono font-bold text-sm uppercase rounded-lg border border-slate-300 bg-white focus:border-blue-500 focus:bg-blue-50/40 outline-none"
                                    />
                                  </div>
                                );
                              })
                            )}
                          </div>
                        )}
                      </div>

                      <div className="space-y-3 text-xs">
                        <div className="font-semibold text-slate-900">
                          Petunjuk Teka-Teki Silang:
                        </div>
                        <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                          {pkgClues.map((clue) => (
                            <div
                              key={clue.id}
                              className="p-3 rounded-xl bg-slate-50 border border-slate-200"
                            >
                              <span className="font-semibold text-blue-600">
                                {clue.number}. {clue.direction === "ACROSS" ? "Mendatar" : "Menurun"} (
                                {clue.wordLength || clue.word.length || "?"} huruf):
                              </span>{" "}
                              <span className="text-slate-700">{clue.clue}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {!isExamMode && pkg?.category === "Games" && (
                    <div className="space-y-3">
                      {!pkgGame ? (
                        <div className="text-center py-8 text-xs text-slate-500">
                          Belum ada tantangan Game SOP pada paket ini.
                        </div>
                      ) : (
                        <>
                          <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200">
                            <div className="font-semibold text-sm text-slate-900">
                              {pkgGame.title}
                            </div>
                            <p className="text-xs text-slate-600 mt-1">
                              {pkgGame.description}
                            </p>
                          </div>
                          <div className="space-y-2">
                            {shuffledSteps.map((step, idx) => (
                              <div
                                key={`${idx}-${step.slice(0, 16)}`}
                                className="p-3 rounded-xl bg-white border border-slate-200 shadow-xs flex items-center justify-between gap-3"
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <span className="w-7 h-7 rounded-lg bg-blue-50 text-blue-700 font-semibold text-xs flex items-center justify-center shrink-0">
                                    {idx + 1}
                                  </span>
                                  <span className="text-xs font-medium text-slate-800">
                                    {step}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    disabled={idx === 0}
                                    onClick={() => moveStep(idx, -1)}
                                    className="p-2 rounded-lg border border-slate-200 hover:bg-slate-100 disabled:opacity-30 text-slate-700"
                                    title="Naikkan urutan"
                                  >
                                    <ArrowUp className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idx === shuffledSteps.length - 1}
                                    onClick={() => moveStep(idx, 1)}
                                    className="p-2 rounded-lg border border-slate-200 hover:bg-slate-100 disabled:opacity-30 text-slate-700"
                                    title="Turunkan urutan"
                                  >
                                    <ArrowDown className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>

        {hasStarted && !resultSummary && (
          <div className="px-5 sm:px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3 shrink-0">
            <span className="text-xs text-slate-500">
              Peserta: <strong className="text-slate-800">{enrollment.fullName}</strong>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSafeClose}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-medium"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={async () => {
                  const ok = await confirm({
                    title: isExamMode
                      ? "Kirim Jawaban Ujian Akhir?"
                      : `Kirim Jawaban ${effectiveCategoryLabel}?`,
                    message:
                      "Pastikan seluruh jawaban Anda sudah diperiksa. Penilaian dihitung secara aman oleh server.",
                    confirmLabel: "Ya, Kirim Sekarang",
                    cancelLabel: "Periksa Kembali",
                    variant: "default",
                  });
                  if (!ok) return;
                  await executeServerSubmit(false);
                }}
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold shadow-xs flex items-center gap-2"
              >
                <Send className="w-3.5 h-3.5" />
                <span>
                  {submitting
                    ? "Memproses di Server..."
                    : isExamMode
                      ? "Kirim Jawaban Ujian Akhir"
                      : pkg?.category === "Esay" || pkg?.category === "Tugas"
                        ? "Kirim ke Inbox Penilaian Trainer"
                        : "Kirim Jawaban & Hitung Skor"}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>

      <InAppResourceModal
        resource={previewTaskAttachment}
        userId={enrollment.traineeId}
        onClose={() => setPreviewTaskAttachment(null)}
      />
    </div>
  );
};
