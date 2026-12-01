"use client";

import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Award,
  BarChart3,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Eye,
  Link2,
  Plus,
  RotateCcw,
  Scale,
  Send,
  SlidersHorizontal,
  SquarePen,
  Timer,
  Trash2,
  Users,
} from "lucide-react";

import React, { useState, useEffect, useMemo, useRef } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  useLMS,
  ModuleQuizPackage,
  AssessmentSubmissionRecord,
  AssessmentSubmissionAnswerItem,
  DEFAULT_MODULE_WEIGHT_CONFIG,
  distributeWeightsTo100,
} from "@/context/LMSContext";
import {
  QUIZ_CATEGORY_META,
  createScrambledSteps,
  RespondentFormState,
  RespondentIdentityPicker,
  RemedialOptionState,
  SameLinkRemedialControl,
  TrainerManualGradePanel,
  QuizParticipantScoreTable,
  QuizQuestionBankTable,
  SubmissionDetailModal,
  analyzeSubmissionAnswers,
} from "@/components/QuizCardHelpers";
import {
  buildQuizQuestionAnalytics,
} from "@/lib/lms-engine";
import { dispatchNavigationStart } from "@/components/LoadingIndicators";
import { MaterialFileDropzone } from "@/components/MaterialFileDropzone";
import { InAppResourceModal } from "@/components/InAppMaterialViewer";

type WorkspaceTab = "all" | "form" | "manual" | "builder" | "submissions";

export default function QuizDetailPage() {
  const params = useParams();
  const router = useRouter();
  const rawIdParam = Array.isArray(params?.id) ? params.id[0] : params?.id;
  const quizIdParam = rawIdParam ? decodeURIComponent(String(rawIdParam)) : "";

  const {
    currentUser,
    can,
    modules,
    moduleWeightModes,
    enrollments,
    quizPackages,
    mcQuestions,
    essayPrompts,
    caseTasks,
    crosswordClues,
    sopGames,
    assessmentSubmissions,
    updateQuizPackageModules,
    setModuleWeightMode,
    addMcQuestion,
    deleteMcQuestion,
    updateMcQuestionWeight,
    equalizeMcQuestionWeights,
    addEssayPrompt,
    deleteEssayPrompt,
    addCaseTask,
    deleteCaseTask,
    addCrosswordClue,
    deleteCrosswordClue,
    updateCrosswordClueWeight,
    equalizeCrosswordClueWeights,
    cloneCrosswordCluesToModule,
    createSopGameChallenge,
    cloneSopGameToModule,
    updateSopGameStepWeight,
    addSopGameStep,
    deleteSopGameStep,
    equalizeSopGameWeights,
    updateEnrollmentQuizScore,
    recordAssessmentSubmission,
    updateAssessmentSubmissionScore,
    deleteAssessmentSubmission,
    getPlacementName,
    getCompanyName,
  } = useLMS();

  const activeQuizPackage = useMemo(
    () => quizPackages.find((p) => p.id === quizIdParam) || null,
    [quizPackages, quizIdParam]
  );

  const [selectedModuleId, setSelectedModuleId] = useState<number>(
    () => activeQuizPackage?.linkedModuleIds[0] ?? activeQuizPackage?.moduleId ?? 1
  );
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>("all");
  const [copiedSameLink, setCopiedSameLink] = useState(false);
  const [inspectedSubmission, setInspectedSubmission] =
    useState<AssessmentSubmissionRecord | null>(null);
  const [previewTaskResource, setPreviewTaskResource] = useState<{
    url: string;
    title?: string;
  } | null>(null);
  const [pageNotice, setPageNotice] = useState<string | null>(null);

  // Atur Modul Terkait & Detail Quiz Modal state
  const [editingModulesPkg, setEditingModulesPkg] = useState<ModuleQuizPackage | null>(null);
  const [draftLinkedModIds, setDraftLinkedModIds] = useState<number[]>([]);
  const [draftEditTitle, setDraftEditTitle] = useState("");
  const [draftEditMinutes, setDraftEditMinutes] = useState<number>(25);
  const [draftEditKkm, setDraftEditKkm] = useState<number>(75);

  // Sync optional ?moduleId=... & ?tab=... on mount / package change
  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const modParam = Number(sp.get("moduleId"));
    const tabParam = sp.get("tab");
    if (
      tabParam === "all" ||
      tabParam === "form" ||
      tabParam === "manual" ||
      tabParam === "builder" ||
      tabParam === "submissions"
    ) {
      setWorkspaceTab(tabParam);
    }
    if (
      modParam &&
      modules.some((m) => m.id === modParam) &&
      (!activeQuizPackage || activeQuizPackage.linkedModuleIds.includes(modParam))
    ) {
      setSelectedModuleId(modParam);
    } else if (
      activeQuizPackage &&
      !activeQuizPackage.linkedModuleIds.includes(selectedModuleId)
    ) {
      setSelectedModuleId(
        activeQuizPackage.linkedModuleIds[0] ?? activeQuizPackage.moduleId
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeQuizPackage?.id]);

  // Escape key closes topmost modal cleanly
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (inspectedSubmission) {
        setInspectedSubmission(null);
      } else if (editingModulesPkg) {
        setEditingModulesPkg(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [inspectedSubmission, editingModulesPkg]);

  const selectedModule = useMemo(
    () => modules.find((m) => m.id === selectedModuleId),
    [modules, selectedModuleId]
  );

  // Weight Modes for Builder inside Detail Workspace
  const activeWeightConfig = useMemo(
    () => moduleWeightModes[selectedModuleId] || DEFAULT_MODULE_WEIGHT_CONFIG,
    [moduleWeightModes, selectedModuleId]
  );
  const quizMode = activeWeightConfig.quizMode;
  const ttsMode = activeWeightConfig.ttsMode;
  const gamesMode = activeWeightConfig.gamesMode;

  const moduleEnrollments = useMemo(
    () => enrollments.filter((e) => e.moduleId === selectedModuleId),
    [enrollments, selectedModuleId]
  );

  const enrollmentsRef = useRef(enrollments);
  enrollmentsRef.current = enrollments;

  const activeEnrollment = moduleEnrollments[0] || enrollments[0];
  const defaultEnrId = activeEnrollment?.id || enrollments[0]?.id || 1;

  const [quizRespondent, setQuizRespondent] = useState<RespondentFormState>({
    mode: "enrolled",
    enrollmentId: defaultEnrId,
    manualName: "",
    manualUnit: "",
  });
  const [ttsRespondent, setTtsRespondent] = useState<RespondentFormState>({
    mode: "enrolled",
    enrollmentId: defaultEnrId,
    manualName: "",
    manualUnit: "",
  });
  const [gamesRespondent, setGamesRespondent] = useState<RespondentFormState>({
    mode: "enrolled",
    enrollmentId: defaultEnrId,
    manualName: "",
    manualUnit: "",
  });
  const [essayRespondent, setEssayRespondent] = useState<RespondentFormState>({
    mode: "enrolled",
    enrollmentId: defaultEnrId,
    manualName: "",
    manualUnit: "",
  });
  const [taskRespondent, setTaskRespondent] = useState<RespondentFormState>({
    mode: "enrolled",
    enrollmentId: defaultEnrId,
    manualName: "",
    manualUnit: "",
  });

  const [mcRemedial, setMcRemedial] = useState<RemedialOptionState>({
    isRemedial: false,
    scoreBefore: "",
  });
  const [ttsRemedial, setTtsRemedial] = useState<RemedialOptionState>({
    isRemedial: false,
    scoreBefore: "",
  });
  const [gamesRemedial, setGamesRemedial] = useState<RemedialOptionState>({
    isRemedial: false,
    scoreBefore: "",
  });
  const [essayRemedial, setEssayRemedial] = useState<RemedialOptionState>({
    isRemedial: false,
    scoreBefore: "",
  });
  const [taskRemedial, setTaskRemedial] = useState<RemedialOptionState>({
    isRemedial: false,
    scoreBefore: "",
  });

  const handleCopySameLink = async () => {
    if (typeof window === "undefined") return;
    const shareUrl = `${window.location.origin}/quiz/${encodeURIComponent(
      quizIdParam
    )}?moduleId=${selectedModuleId}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedSameLink(true);
      setTimeout(() => setCopiedSameLink(false), 2200);
    } catch {
      setPageNotice(`Link Quiz / Remedial (Link Sama): ${shareUrl}`);
    }
  };

  const getRespondentStateForCategory = (cat: ModuleQuizPackage["category"]) => {
    if (cat === "Pilihan Ganda") return { value: quizRespondent, setter: setQuizRespondent };
    if (cat === "Teka Teki Silang") return { value: ttsRespondent, setter: setTtsRespondent };
    if (cat === "Games") return { value: gamesRespondent, setter: setGamesRespondent };
    if (cat === "Esay") return { value: essayRespondent, setter: setEssayRespondent };
    return { value: taskRespondent, setter: setTaskRespondent };
  };

  const handleSaveTrainerManualGrade = (payload: {
    score: number;
    isRemedial: boolean;
    scoreBefore?: number;
    trainerNote: string;
  }) => {
    if (!activeQuizPackage) return;
    const { value: respState } = getRespondentStateForCategory(activeQuizPackage.category);
    const respondent = resolveRespondentMeta(respState);

    const summaryText = payload.isRemedial
      ? `Input Nilai Manual Trainer (Remedial: ${payload.scoreBefore ?? "-"} → ${payload.score})`
      : `Input Nilai Manual Trainer (${activeQuizPackage.category})`;

    const saved = recordAssessmentSubmission({
      moduleId: selectedModuleId,
      quizPackageId: activeQuizPackage.id,
      category: activeQuizPackage.category,
      enrollmentId: respondent.enrollmentId,
      participantName: respondent.participantName,
      participantUnit: respondent.participantUnit,
      score: payload.score,
      weightingMode: "manual",
      detailSummary: summaryText,
      entrySource: "manual_trainer",
      isRemedial: payload.isRemedial,
      scoreBefore: payload.isRemedial ? payload.scoreBefore : undefined,
      scoreAfter: payload.isRemedial ? payload.score : undefined,
      trainerNote: payload.trainerNote || undefined,
    });

    if (respondent.enrollmentId) {
      updateEnrollmentQuizScore(
        respondent.enrollmentId,
        activeQuizPackage.category,
        payload.score,
        payload.trainerNote ? { trainerFeedback: payload.trainerNote } : undefined
      );
    }

    setPageNotice(
      saved.isRemedial
        ? `Nilai remedial manual untuk ${respondent.participantName} tersimpan (Sebelum: ${
            saved.scoreBefore ?? "-"
          } → Sesudah: ${saved.score}/100) pada tabel pengisi.`
        : `Nilai manual Trainer (${saved.score}/100) untuk ${respondent.participantName} berhasil dicatat ke tabel pengisi.`
    );
  };

  const resolveRespondentMeta = (state: RespondentFormState) => {
    if (state.mode === "enrolled") {
      const enr =
        moduleEnrollments.find((e) => e.id === state.enrollmentId) ||
        enrollments.find((e) => e.id === state.enrollmentId) ||
        moduleEnrollments[0];
      return {
        enrollmentId: enr?.id,
        participantName: enr?.fullName || "Peserta Terdaftar",
        participantUnit: enr
          ? `${getPlacementName(enr.placementId)} • ${getCompanyName(enr.companyId)}`
          : "Megavision TC",
      };
    }
    return {
      enrollmentId: undefined,
      participantName: state.manualName.trim() || "Peserta Mandiri",
      participantUnit: state.manualUnit.trim() || "Peserta Eksternal / Umum",
    };
  };

  const openEditModulesModal = (pkg: ModuleQuizPackage) => {
    setEditingModulesPkg(pkg);
    setDraftLinkedModIds([...pkg.linkedModuleIds]);
    setDraftEditTitle(pkg.title);
    setDraftEditMinutes(pkg.estimatedMinutes);
    setDraftEditKkm(pkg.passingGrade);
  };

  const toggleLinkedModInList = (
    list: number[],
    setList: React.Dispatch<React.SetStateAction<number[]>>,
    modId: number
  ) => {
    if (list.includes(modId)) {
      if (list.length <= 1) return;
      setList(list.filter((id) => id !== modId));
    } else {
      setList([...list, modId]);
    }
  };

  const handleSaveEditedModules = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingModulesPkg || draftLinkedModIds.length === 0) return;
    updateQuizPackageModules(editingModulesPkg.id, draftLinkedModIds, {
      title: draftEditTitle.trim() || editingModulesPkg.title,
      estimatedMinutes: Math.max(5, Number(draftEditMinutes) || 25),
      passingGrade: Math.min(100, Math.max(1, Number(draftEditKkm) || 75)),
    });
    if (!draftLinkedModIds.includes(selectedModuleId)) {
      setSelectedModuleId(draftLinkedModIds[0]);
    }
    setPageNotice(
      `Pengaturan modul terkait untuk "${draftEditTitle.trim() || editingModulesPkg.title}" berhasil diperbarui (${draftLinkedModIds.length} modul terkait).`
    );
    setEditingModulesPkg(null);
  };

  const countSubmissionsForPackage = (pkg: ModuleQuizPackage): number =>
    assessmentSubmissions.filter(
      (s) =>
        s.category === pkg.category &&
        (s.quizPackageId ? s.quizPackageId === pkg.id : s.moduleId === pkg.moduleId)
    ).length;

  // ---------------------------------------------------------------------------
  // 1. WORKSPACE: PILIHAN GANDA
  // ---------------------------------------------------------------------------
  const pkgQuestions = useMemo(() => {
    if (!activeQuizPackage || activeQuizPackage.category !== "Pilihan Ganda") return [];
    return mcQuestions.filter((q) =>
      q.quizPackageId
        ? q.quizPackageId === activeQuizPackage.id
        : q.moduleId === activeQuizPackage.moduleId
    );
  }, [mcQuestions, activeQuizPackage]);

  const [mcAnswers, setMcAnswers] = useState<Record<number, number>>({});
  const [activeMcQuestionIdx, setActiveMcQuestionIdx] = useState<number>(0);
  const [mcFormViewMode, setMcFormViewMode] = useState<"all" | "single">("all");
  const [mcSubmittedScore, setMcSubmittedScore] = useState<number | null>(null);
  const [mcScoreDetail, setMcScoreDetail] = useState<string | null>(null);
  const [mcLastSubmitBanner, setMcLastSubmitBanner] = useState<string | null>(null);
  const [lastMcSubmission, setLastMcSubmission] =
    useState<AssessmentSubmissionRecord | null>(null);
  const [mcEvalStatusMap, setMcEvalStatusMap] = useState<
    Record<number, { isCorrect: boolean; correctAnswer: string }>
  >({});

  const [newQText, setNewQText] = useState("");
  const [newOptA, setNewOptA] = useState("A. ");
  const [newOptB, setNewOptB] = useState("B. ");
  const [newOptC, setNewOptC] = useState("C. ");
  const [newOptD, setNewOptD] = useState("D. ");
  const [newOptE, setNewOptE] = useState("E. ");
  const [newCorrectIdx, setNewCorrectIdx] = useState<number>(0);
  const [newQuestionWeight, setNewQuestionWeight] = useState<number>(20);

  const mcAutoPerQuestionPct =
    pkgQuestions.length > 0 ? Number((100 / pkgQuestions.length).toFixed(1)) : 0;
  const mcManualTotalWeight = pkgQuestions.reduce(
    (sum, q) => sum + Math.max(0, Number(q.weight ?? 0)),
    0
  );

  const handleSubmitQuizForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeQuizPackage || pkgQuestions.length === 0) return;

    const respondent = resolveRespondentMeta(quizRespondent);
    const manualSum = pkgQuestions.reduce(
      (sum, q) => sum + Math.max(0, Number(q.weight ?? 0)),
      0
    );
    const useManualWeights = quizMode === "manual" && manualSum > 0;

    let correctCount = 0;
    let earnedWeight = 0;
    let totalWeight = 0;
    const evalStatusByQId: Record<number, { isCorrect: boolean; correctAnswer: string }> = {};

    const answersBreakdown: AssessmentSubmissionAnswerItem[] = pkgQuestions.map(
      (q, idx) => {
        const w = useManualWeights ? Math.max(0, Number(q.weight ?? 0)) : 1;
        totalWeight += w;
        const pickedIdx = mcAnswers[q.id];
        const isCorrect = pickedIdx === q.correctIndex;
        if (isCorrect) {
          correctCount += 1;
          earnedWeight += w;
        }
        evalStatusByQId[q.id] = {
          isCorrect,
          correctAnswer: q.options[q.correctIndex],
        };
        return {
          itemNumber: idx + 1,
          label: `Soal #${idx + 1}: ${q.question}`,
          userAnswer:
            pickedIdx !== undefined ? q.options[pickedIdx] : "(Belum dijawab)",
          correctAnswer: q.options[q.correctIndex],
          isCorrect,
        };
      }
    );

    const score = totalWeight > 0 ? Math.round((earnedWeight / totalWeight) * 100) : 0;
    const summaryText = useManualWeights
      ? `Benar ${correctCount}/${pkgQuestions.length} soal • Bobot Manual ${earnedWeight}/${totalWeight}`
      : `Benar ${correctCount}/${pkgQuestions.length} soal • Bobot Otomatis (@ ${mcAutoPerQuestionPct}%)`;

    setMcSubmittedScore(score);
    setMcScoreDetail(summaryText);
    setMcEvalStatusMap(evalStatusByQId);

    const parsedBefore =
      mcRemedial.scoreBefore.trim() !== ""
        ? Math.min(100, Math.max(0, Math.round(Number(mcRemedial.scoreBefore) || 0)))
        : undefined;

    const saved = recordAssessmentSubmission({
      moduleId: selectedModuleId,
      quizPackageId: activeQuizPackage.id,
      category: "Pilihan Ganda",
      enrollmentId: respondent.enrollmentId,
      participantName: respondent.participantName,
      participantUnit: respondent.participantUnit,
      score,
      weightingMode: quizMode,
      detailSummary: summaryText,
      answers: answersBreakdown,
      entrySource: "form",
      isRemedial: mcRemedial.isRemedial ? true : undefined,
      scoreBefore: mcRemedial.isRemedial ? parsedBefore : undefined,
      scoreAfter: mcRemedial.isRemedial ? score : undefined,
    });
    setLastMcSubmission(saved);

    if (respondent.enrollmentId) {
      updateEnrollmentQuizScore(respondent.enrollmentId, "Pilihan Ganda", score);
    }

    setMcLastSubmitBanner(
      saved.isRemedial
        ? `Remedial "${activeQuizPackage.title}" tersimpan untuk ${respondent.participantName} (Sebelum: ${
            saved.scoreBefore ?? "-"
          } → Sesudah: ${score}/100).`
        : `Form "${activeQuizPackage.title}" berhasil disimpan untuk ${respondent.participantName} dengan skor ${score}/100.`
    );
  };

  const handleCreateQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeQuizPackage || !newQText.trim()) return;
    addMcQuestion({
      moduleId: selectedModuleId,
      quizPackageId: activeQuizPackage.id,
      question: newQText.trim(),
      options: [newOptA, newOptB, newOptC, newOptD, newOptE],
      correctIndex: newCorrectIdx,
      weight:
        quizMode === "manual" ? Math.max(0, Number(newQuestionWeight) || 0) : undefined,
    });
    setNewQText("");
  };

  // ---------------------------------------------------------------------------
  // 2. WORKSPACE: TEKA-TEKI SILANG (TTS)
  // ---------------------------------------------------------------------------
  const pkgClues = useMemo(() => {
    if (!activeQuizPackage || activeQuizPackage.category !== "Teka Teki Silang") return [];
    return crosswordClues.filter((c) =>
      c.quizPackageId
        ? c.quizPackageId === activeQuizPackage.id
        : c.moduleId === activeQuizPackage.moduleId
    );
  }, [crosswordClues, activeQuizPackage]);

  const GRID_ROWS = 9;
  const GRID_COLS = 9;

  const ttsCellMap = useMemo(() => {
    const map: Record<string, { char: string; num?: number }> = {};
    pkgClues.forEach((clue) => {
      const chars = clue.word.toUpperCase().split("");
      chars.forEach((ch, idx) => {
        const r = clue.direction === "ACROSS" ? clue.row : clue.row + idx;
        const c = clue.direction === "ACROSS" ? clue.col + idx : clue.col;
        if (r < GRID_ROWS && c < GRID_COLS) {
          const key = `${r}-${c}`;
          map[key] = {
            char: ch,
            num: idx === 0 ? clue.number : map[key]?.num,
          };
        }
      });
    });
    return map;
  }, [pkgClues]);

  const [ttsInputs, setTtsInputs] = useState<Record<string, string>>({});
  const [ttsScoreResult, setTtsScoreResult] = useState<number | null>(null);
  const [ttsScoreDetail, setTtsScoreDetail] = useState<string | null>(null);
  const [ttsLastSubmitBanner, setTtsLastSubmitBanner] = useState<string | null>(null);
  const [lastTtsSubmission, setLastTtsSubmission] =
    useState<AssessmentSubmissionRecord | null>(null);

  const [newClueWord, setNewClueWord] = useState("");
  const [newClueText, setNewClueText] = useState("");
  const [newClueDir, setNewClueDir] = useState<"ACROSS" | "DOWN">("ACROSS");
  const [newClueRow, setNewClueRow] = useState<number>(0);
  const [newClueCol, setNewClueCol] = useState<number>(0);
  const [newClueWeight, setNewClueWeight] = useState<number>(20);

  const ttsAutoPerCluePct =
    pkgClues.length > 0 ? Number((100 / pkgClues.length).toFixed(1)) : 0;
  const ttsManualTotalWeight = pkgClues.reduce(
    (sum, c) => sum + Math.max(0, Number(c.weight ?? 0)),
    0
  );

  const handleTtsCharChange = (key: string, val: string) => {
    const char = val.slice(-1).toUpperCase();
    setTtsInputs((prev) => ({ ...prev, [key]: char }));
  };

  const handleSubmitTtsForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeQuizPackage || pkgClues.length === 0) return;

    const respondent = resolveRespondentMeta(ttsRespondent);
    const manualSum = pkgClues.reduce(
      (sum, c) => sum + Math.max(0, Number(c.weight ?? 0)),
      0
    );
    const useManualWeights = ttsMode === "manual" && manualSum > 0;

    let earnedWeight = 0;
    let totalWeight = 0;
    let completedWords = 0;
    const answersBreakdown: AssessmentSubmissionAnswerItem[] = [];

    pkgClues.forEach((clue) => {
      const chars = clue.word.toUpperCase().split("");
      const validCells: Array<{ key: string; expected: string }> = [];
      chars.forEach((ch, idx) => {
        const r = clue.direction === "ACROSS" ? clue.row : clue.row + idx;
        const c = clue.direction === "ACROSS" ? clue.col + idx : clue.col;
        if (r >= 0 && r < GRID_ROWS && c >= 0 && c < GRID_COLS) {
          validCells.push({ key: `${r}-${c}`, expected: ch });
        }
      });
      if (validCells.length === 0) return;

      let matched = 0;
      const typedChars = validCells
        .map(({ key, expected }) => {
          const ch = (ttsInputs[key] || "").toUpperCase();
          if (ch === expected) matched += 1;
          return ch || "_";
        })
        .join("");

      const wordDone = matched === validCells.length;
      if (wordDone) completedWords += 1;

      const ratio = matched / validCells.length;
      const w = useManualWeights ? Math.max(0, Number(clue.weight ?? 0)) : 1;
      totalWeight += w;
      earnedWeight += ratio * w;

      answersBreakdown.push({
        itemNumber: clue.number,
        label: `#${clue.number} ${clue.direction === "ACROSS" ? "MENDATAR" : "MENURUN"} (${clue.clue})`,
        userAnswer: typedChars,
        correctAnswer: clue.word.toUpperCase(),
        isCorrect: wordDone,
      });
    });

    const computedScore =
      totalWeight > 0 ? Math.round((earnedWeight / totalWeight) * 100) : 0;
    const summaryText = useManualWeights
      ? `${completedWords}/${pkgClues.length} kata lengkap • Bobot Manual ${earnedWeight.toFixed(1)}/${totalWeight}`
      : `${completedWords}/${pkgClues.length} kata lengkap • Bobot Otomatis (@ ${ttsAutoPerCluePct}% / clue)`;

    setTtsScoreResult(computedScore);
    setTtsScoreDetail(summaryText);

    const parsedBefore =
      ttsRemedial.scoreBefore.trim() !== ""
        ? Math.min(100, Math.max(0, Math.round(Number(ttsRemedial.scoreBefore) || 0)))
        : undefined;

    const saved = recordAssessmentSubmission({
      moduleId: selectedModuleId,
      quizPackageId: activeQuizPackage.id,
      category: "Teka Teki Silang",
      enrollmentId: respondent.enrollmentId,
      participantName: respondent.participantName,
      participantUnit: respondent.participantUnit,
      score: computedScore,
      weightingMode: ttsMode,
      detailSummary: summaryText,
      answers: answersBreakdown,
      entrySource: "form",
      isRemedial: ttsRemedial.isRemedial ? true : undefined,
      scoreBefore: ttsRemedial.isRemedial ? parsedBefore : undefined,
      scoreAfter: ttsRemedial.isRemedial ? computedScore : undefined,
    });
    setLastTtsSubmission(saved);

    if (respondent.enrollmentId) {
      updateEnrollmentQuizScore(
        respondent.enrollmentId,
        "Teka Teki Silang",
        computedScore
      );
    }

    setTtsLastSubmitBanner(
      saved.isRemedial
        ? `Remedial TTS tersimpan atas nama ${respondent.participantName} (Sebelum: ${
            saved.scoreBefore ?? "-"
          } → Sesudah: ${computedScore}/100).`
        : `Form TTS berhasil dikirim atas nama ${respondent.participantName} (Skor: ${computedScore}/100).`
    );
  };

  const handleAutofillTtsDemo = () => {
    const filled: Record<string, string> = {};
    Object.keys(ttsCellMap).forEach((k) => {
      filled[k] = ttsCellMap[k].char;
    });
    setTtsInputs(filled);
  };

  const handleAddClue = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeQuizPackage || !newClueWord.trim() || !newClueText.trim()) return;
    const nextNumber =
      pkgClues.length > 0 ? Math.max(...pkgClues.map((c) => c.number)) + 1 : 1;
    addCrosswordClue({
      moduleId: selectedModuleId,
      quizPackageId: activeQuizPackage.id,
      number: nextNumber,
      direction: newClueDir,
      word: newClueWord.trim().toUpperCase(),
      clue: newClueText.trim(),
      row: newClueRow,
      col: newClueCol,
      weight:
        ttsMode === "manual" ? Math.max(0, Number(newClueWeight) || 0) : undefined,
    });
    setNewClueWord("");
    setNewClueText("");
  };

  // ---------------------------------------------------------------------------
  // 3. WORKSPACE: GAMES URUTAN SOP
  // ---------------------------------------------------------------------------
  const pkgGame = useMemo(() => {
    if (!activeQuizPackage || activeQuizPackage.category !== "Games") return undefined;
    return sopGames.find((g) =>
      g.quizPackageId
        ? g.quizPackageId === activeQuizPackage.id
        : g.moduleId === activeQuizPackage.moduleId
    );
  }, [sopGames, activeQuizPackage]);

  const orderedStepsSerialized = pkgGame
    ? `${pkgGame.id}::${pkgGame.orderedSteps.join("\u0001")}`
    : "";

  const [gameSteps, setGameSteps] = useState<string[]>(() =>
    pkgGame ? createScrambledSteps(pkgGame.orderedSteps) : []
  );
  const [gameSeconds, setGameSeconds] = useState<number>(0);
  const [gameRunning, setGameRunning] = useState<boolean>(false);
  const [gameResultScore, setGameResultScore] = useState<number | null>(null);
  const [gameResultDetail, setGameResultDetail] = useState<string | null>(null);
  const [gameLastSubmitBanner, setGameLastSubmitBanner] = useState<string | null>(null);
  const [lastGameSubmission, setLastGameSubmission] =
    useState<AssessmentSubmissionRecord | null>(null);

  const [newSopStepText, setNewSopStepText] = useState("");
  const [newSopStepWeight, setNewSopStepWeight] = useState<number>(20);
  const [newGameTitle, setNewGameTitle] = useState("");
  const [newGameDesc, setNewGameDesc] = useState(
    "Susun tahapan prosedur operasional standar (SOP) secara berurutan."
  );
  const [newGameInitStep1, setNewGameInitStep1] = useState("");
  const [newGameInitStep2, setNewGameInitStep2] = useState("");

  useEffect(() => {
    const raw = orderedStepsSerialized.includes("::")
      ? orderedStepsSerialized.split("::")[1]
      : "";
    const steps = raw ? raw.split("\u0001") : [];
    setGameSteps(createScrambledSteps(steps));
    setGameSeconds(0);
    setGameRunning(false);
    setGameResultScore(null);
    setGameResultDetail(null);
  }, [orderedStepsSerialized]);

  useEffect(() => {
    if (!gameRunning) return;
    const timer = setInterval(() => {
      setGameSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [gameRunning]);

  const resolvedStepWeights = useMemo(() => {
    if (!pkgGame) return [];
    const len = pkgGame.orderedSteps.length;
    if (pkgGame.stepWeights && pkgGame.stepWeights.length === len) {
      return pkgGame.stepWeights;
    }
    return distributeWeightsTo100(Array(len).fill(1));
  }, [pkgGame]);

  const gamesAutoPerStepPct =
    pkgGame && pkgGame.orderedSteps.length > 0
      ? Number((100 / pkgGame.orderedSteps.length).toFixed(1))
      : 0;
  const gamesManualTotalWeight = resolvedStepWeights.reduce(
    (sum, w) => sum + Math.max(0, Number(w || 0)),
    0
  );

  const getStepDisplayPct = (stepText: string): string => {
    if (!pkgGame) return "0";
    if (gamesMode === "auto") return String(gamesAutoPerStepPct);
    const targetIdx = pkgGame.orderedSteps.indexOf(stepText);
    if (targetIdx < 0) return "0";
    return String(resolvedStepWeights[targetIdx] ?? 0);
  };

  const moveStep = (index: number, direction: -1 | 1) => {
    if (!gameRunning) setGameRunning(true);
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= gameSteps.length) return;
    const copy = [...gameSteps];
    const temp = copy[index];
    copy[index] = copy[targetIndex];
    copy[targetIndex] = temp;
    setGameSteps(copy);
  };

  const resetSopGame = () => {
    if (!pkgGame) return;
    setGameSteps(createScrambledSteps(pkgGame.orderedSteps));
    setGameSeconds(0);
    setGameRunning(true);
    setGameResultScore(null);
    setGameResultDetail(null);
    setLastGameSubmission(null);
    setGameLastSubmitBanner(null);
  };

  const handleSubmitGamesForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeQuizPackage || !pkgGame || pkgGame.orderedSteps.length === 0) return;
    setGameRunning(false);

    const respondent = resolveRespondentMeta(gamesRespondent);
    const len = pkgGame.orderedSteps.length;
    const manualSum = resolvedStepWeights.reduce(
      (acc, w) => acc + Math.max(0, Number(w || 0)),
      0
    );
    const useManualWeights = gamesMode === "manual" && manualSum > 0;

    let correctPositions = 0;
    let earnedWeight = 0;
    let totalWeight = 0;

    const answersBreakdown: AssessmentSubmissionAnswerItem[] =
      pkgGame.orderedSteps.map((expectedStep, idx) => {
        const w = useManualWeights
          ? Math.max(0, Number(resolvedStepWeights[idx] ?? 0))
          : 1;
        totalWeight += w;
        const isCorrect = gameSteps[idx] === expectedStep;
        if (isCorrect) {
          correctPositions += 1;
          earnedWeight += w;
        }
        return {
          itemNumber: idx + 1,
          label: `Urutan Posisi #${idx + 1}`,
          userAnswer: gameSteps[idx] || "-",
          correctAnswer: expectedStep,
          isCorrect,
        };
      });

    const accuracyScore =
      totalWeight > 0 ? Math.round((earnedWeight / totalWeight) * 100) : 0;
    const summaryText = useManualWeights
      ? `${correctPositions}/${len} posisi tepat • Bobot Manual ${earnedWeight}/${totalWeight}`
      : `${correctPositions}/${len} posisi tepat • Bobot Otomatis (@ ${gamesAutoPerStepPct}%)`;

    setGameResultScore(accuracyScore);
    setGameResultDetail(summaryText);

    const parsedBefore =
      gamesRemedial.scoreBefore.trim() !== ""
        ? Math.min(100, Math.max(0, Math.round(Number(gamesRemedial.scoreBefore) || 0)))
        : undefined;

    const saved = recordAssessmentSubmission({
      moduleId: selectedModuleId,
      quizPackageId: activeQuizPackage.id,
      category: "Games",
      enrollmentId: respondent.enrollmentId,
      participantName: respondent.participantName,
      participantUnit: respondent.participantUnit,
      score: accuracyScore,
      weightingMode: gamesMode,
      detailSummary: summaryText,
      durationSeconds: gameSeconds,
      answers: answersBreakdown,
      entrySource: "form",
      isRemedial: gamesRemedial.isRemedial ? true : undefined,
      scoreBefore: gamesRemedial.isRemedial ? parsedBefore : undefined,
      scoreAfter: gamesRemedial.isRemedial ? accuracyScore : undefined,
    });
    setLastGameSubmission(saved);

    if (respondent.enrollmentId) {
      updateEnrollmentQuizScore(respondent.enrollmentId, "Games", accuracyScore);
    }

    setGameLastSubmitBanner(
      saved.isRemedial
        ? `Remedial Games SOP tersimpan atas nama ${respondent.participantName} (Sebelum: ${
            saved.scoreBefore ?? "-"
          } → Sesudah: ${accuracyScore}/100, waktu ${gameSeconds} dtk).`
        : `Form Games SOP tersimpan atas nama ${respondent.participantName} (Skor: ${accuracyScore}/100, waktu ${gameSeconds} dtk).`
    );
  };

  const handleAddSopStep = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeQuizPackage || !pkgGame || !newSopStepText.trim()) return;
    addSopGameStep(
      pkgGame.id,
      newSopStepText.trim(),
      gamesMode === "manual" ? Math.max(0, Number(newSopStepWeight) || 0) : undefined,
      selectedModuleId,
      activeQuizPackage.id
    );
    setNewSopStepText("");
  };

  const handleCreateGameChallenge = (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !activeQuizPackage ||
      !newGameTitle.trim() ||
      !newGameInitStep1.trim() ||
      !newGameInitStep2.trim()
    ) {
      return;
    }
    createSopGameChallenge({
      moduleId: selectedModuleId,
      quizPackageId: activeQuizPackage.id,
      title: newGameTitle.trim(),
      description: newGameDesc.trim() || "Susun urutan SOP secara berurutan.",
      orderedSteps: [newGameInitStep1.trim(), newGameInitStep2.trim()],
    });
    setNewGameTitle("");
    setNewGameInitStep1("");
    setNewGameInitStep2("");
  };

  // ---------------------------------------------------------------------------
  // 4. WORKSPACE: ESAY & TUGAS
  // ---------------------------------------------------------------------------
  const pkgEssays = useMemo(() => {
    if (!activeQuizPackage || activeQuizPackage.category !== "Esay") return [];
    return essayPrompts.filter((p) =>
      p.quizPackageId
        ? p.quizPackageId === activeQuizPackage.id
        : p.moduleId === activeQuizPackage.moduleId
    );
  }, [essayPrompts, activeQuizPackage]);

  const [selectedEssayId, setSelectedEssayId] = useState<number | null>(null);
  const activeEssayPrompt = useMemo(
    () => pkgEssays.find((p) => p.id === selectedEssayId) || pkgEssays[0],
    [pkgEssays, selectedEssayId]
  );

  const [essayAnswer, setEssayAnswer] = useState(
    activeEnrollment?.essayAnswerText ||
      "Pengukuran redaman dimulai dari port splitter ODP menggunakan OPM (-17.5 dBm), dilanjutkan pengecekan makro-bending kabel dropcore dengan VFL serta pembersihan ferule fast connector menggunakan one-click cleaner hingga redaman <= -22 dBm."
  );
  const [essayScoreInput, setEssayScoreInput] = useState<number>(
    activeEnrollment?.quizScores["Esay"] || 85
  );
  const [essayBanner, setEssayBanner] = useState<string | null>(null);
  const [lastEssaySubmission, setLastEssaySubmission] =
    useState<AssessmentSubmissionRecord | null>(null);

  const [newEssayTitle, setNewEssayTitle] = useState("");
  const [newEssayPromptBody, setNewEssayPromptBody] = useState("");
  const [newEssayKeywordsInput, setNewEssayKeywordsInput] = useState(
    "OPM, K3, SOP, Verifikasi"
  );

  const matchedKeywords = useMemo(() => {
    if (!activeEssayPrompt) return [];
    return activeEssayPrompt.rubricKeywords.filter((kw) =>
      essayAnswer.toLowerCase().includes(kw.toLowerCase())
    );
  }, [activeEssayPrompt, essayAnswer]);

  const handleCreateEssayPrompt = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeQuizPackage || !newEssayTitle.trim() || !newEssayPromptBody.trim()) return;
    const keywords = newEssayKeywordsInput
      .split(",")
      .map((k) => k.trim())
      .filter(Boolean);
    const created = addEssayPrompt({
      moduleId: selectedModuleId,
      quizPackageId: activeQuizPackage.id,
      title: newEssayTitle.trim(),
      prompt: newEssayPromptBody.trim(),
      rubricKeywords: keywords.length > 0 ? keywords : ["SOP", "Analisis"],
    });
    setSelectedEssayId(created.id);
    setNewEssayTitle("");
    setNewEssayPromptBody("");
  };

  const handleSaveEssayForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeQuizPackage || !activeEssayPrompt) return;
    const respondent = resolveRespondentMeta(essayRespondent);
    const cleanScore = Math.min(100, Math.max(0, Number(essayScoreInput) || 0));

    const parsedBefore =
      essayRemedial.scoreBefore.trim() !== ""
        ? Math.min(100, Math.max(0, Math.round(Number(essayRemedial.scoreBefore) || 0)))
        : undefined;

    const saved = recordAssessmentSubmission({
      moduleId: selectedModuleId,
      quizPackageId: activeQuizPackage.id,
      category: "Esay",
      enrollmentId: respondent.enrollmentId,
      participantName: respondent.participantName,
      participantUnit: respondent.participantUnit,
      score: cleanScore,
      weightingMode: "manual",
      detailSummary: `Kata kunci rubrik cocok: ${matchedKeywords.length}/${activeEssayPrompt.rubricKeywords.length}`,
      answers: [
        {
          itemNumber: 1,
          label: `Soal #1: ${activeEssayPrompt.title}`,
          userAnswer: essayAnswer,
          isCorrect: cleanScore >= activeQuizPackage.passingGrade,
        },
      ],
      entrySource: "form",
      reviewStatus: can("grade_manual") ? "graded" : "pending_review",
      isRemedial: essayRemedial.isRemedial ? true : undefined,
      scoreBefore: essayRemedial.isRemedial ? parsedBefore : undefined,
      scoreAfter: essayRemedial.isRemedial ? cleanScore : undefined,
    });
    setLastEssaySubmission(saved);

    if (respondent.enrollmentId) {
      updateEnrollmentQuizScore(respondent.enrollmentId, "Esay", cleanScore, {
        essayAnswerText: essayAnswer,
      });
    }
    setEssayBanner(
      saved.isRemedial
        ? `Remedial Esay tersimpan atas nama ${respondent.participantName} (Sebelum: ${
            saved.scoreBefore ?? "-"
          } → Sesudah: ${cleanScore}/100).`
        : `Nilai Esay tersimpan atas nama ${respondent.participantName} (Skor: ${cleanScore}/100).`
    );
  };

  const pkgTasks = useMemo(() => {
    if (!activeQuizPackage || activeQuizPackage.category !== "Tugas") return [];
    return caseTasks.filter((t) =>
      t.quizPackageId
        ? t.quizPackageId === activeQuizPackage.id
        : t.moduleId === activeQuizPackage.moduleId
    );
  }, [caseTasks, activeQuizPackage]);

  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(null);
  const activeCaseTask = useMemo(
    () => pkgTasks.find((t) => t.id === selectedTaskId) || pkgTasks[0],
    [pkgTasks, selectedTaskId]
  );

  const [taskUrl, setTaskUrl] = useState(
    activeEnrollment?.taskSubmissionUrl ||
      "https://lms-ops.id/submissions/praktik-lapangan-opm-fab.pdf"
  );
  const [taskScoreInput, setTaskScoreInput] = useState<number>(
    activeEnrollment?.quizScores["Tugas"] || 88
  );
  const [taskFeedbackInput, setTaskFeedbackInput] = useState(
    activeEnrollment?.trainerFeedback ||
      "Dokumentasi instalasi dropcore, sudut cleaving < 0.5°, dan form FAB telah sesuai SOP."
  );
  const [taskBanner, setTaskBanner] = useState<string | null>(null);
  const [lastTaskSubmission, setLastTaskSubmission] =
    useState<AssessmentSubmissionRecord | null>(null);

  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [newTaskScenario, setNewTaskScenario] = useState("");
  const [newTaskDeliverablesInput, setNewTaskDeliverablesInput] = useState(
    "Foto dokumentasi praktik\nForm verifikasi checklist SOP"
  );

  const handleCreateTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeQuizPackage || !newTaskTitle.trim() || !newTaskScenario.trim()) return;
    const deliverables = newTaskDeliverablesInput
      .split("\n")
      .map((d) => d.trim())
      .filter(Boolean);
    const created = addCaseTask({
      moduleId: selectedModuleId,
      quizPackageId: activeQuizPackage.id,
      title: newTaskTitle.trim(),
      scenario: newTaskScenario.trim(),
      deliverables:
        deliverables.length > 0 ? deliverables : ["Laporan & Eviden Tugas Lapangan"],
    });
    setSelectedTaskId(created.id);
    setNewTaskTitle("");
    setNewTaskScenario("");
  };

  const handleSaveTaskForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeQuizPackage || !activeCaseTask) return;
    const respondent = resolveRespondentMeta(taskRespondent);
    const cleanScore = Math.min(100, Math.max(0, Number(taskScoreInput) || 0));

    const parsedBefore =
      taskRemedial.scoreBefore.trim() !== ""
        ? Math.min(100, Math.max(0, Math.round(Number(taskRemedial.scoreBefore) || 0)))
        : undefined;

    const saved = recordAssessmentSubmission({
      moduleId: selectedModuleId,
      quizPackageId: activeQuizPackage.id,
      category: "Tugas",
      enrollmentId: respondent.enrollmentId,
      participantName: respondent.participantName,
      participantUnit: respondent.participantUnit,
      score: cleanScore,
      weightingMode: "manual",
      detailSummary: `Eviden: ${taskUrl}`,
      answers: [
        {
          itemNumber: 1,
          label: `Tugas #1: ${activeCaseTask.title}`,
          userAnswer: taskUrl,
          isCorrect: cleanScore >= activeQuizPackage.passingGrade,
        },
      ],
      entrySource: "form",
      reviewStatus: can("grade_manual") ? "graded" : "pending_review",
      isRemedial: taskRemedial.isRemedial ? true : undefined,
      scoreBefore: taskRemedial.isRemedial ? parsedBefore : undefined,
      scoreAfter: taskRemedial.isRemedial ? cleanScore : undefined,
      trainerNote: taskFeedbackInput || undefined,
    });
    setLastTaskSubmission(saved);

    if (respondent.enrollmentId) {
      updateEnrollmentQuizScore(respondent.enrollmentId, "Tugas", cleanScore, {
        taskSubmissionUrl: taskUrl,
        trainerFeedback: taskFeedbackInput,
      });
    }
    setTaskBanner(
      saved.isRemedial
        ? `Remedial Tugas tersimpan atas nama ${respondent.participantName} (Sebelum: ${
            saved.scoreBefore ?? "-"
          } → Sesudah: ${cleanScore}/100).`
        : `Tugas Studi Kasus & nilai tersimpan atas nama ${respondent.participantName} (Skor: ${cleanScore}/100).`
    );
  };

  // Sync respondent enrollment defaults when switching selectedModuleId
  const prevModuleIdRef = useRef(selectedModuleId);
  useEffect(() => {
    if (prevModuleIdRef.current === selectedModuleId) return;
    prevModuleIdRef.current = selectedModuleId;

    const currentEnrs = enrollmentsRef.current;
    const modEnrs = currentEnrs.filter((e) => e.moduleId === selectedModuleId);
    const modFirstEnr = modEnrs[0]?.id || currentEnrs[0]?.id || 1;
    const firstEnrObj = currentEnrs.find((e) => e.id === modFirstEnr);

    setQuizRespondent((prev) => ({ ...prev, enrollmentId: modFirstEnr }));
    setTtsRespondent((prev) => ({ ...prev, enrollmentId: modFirstEnr }));
    setGamesRespondent((prev) => ({ ...prev, enrollmentId: modFirstEnr }));
    setEssayRespondent((prev) => ({ ...prev, enrollmentId: modFirstEnr }));
    setTaskRespondent((prev) => ({ ...prev, enrollmentId: modFirstEnr }));

    if (firstEnrObj) {
      if (firstEnrObj.essayAnswerText) setEssayAnswer(firstEnrObj.essayAnswerText);
      setEssayScoreInput(firstEnrObj.quizScores["Esay"] ?? 85);
      if (firstEnrObj.taskSubmissionUrl) setTaskUrl(firstEnrObj.taskSubmissionUrl);
      setTaskScoreInput(firstEnrObj.quizScores["Tugas"] ?? 88);
      if (firstEnrObj.trainerFeedback) setTaskFeedbackInput(firstEnrObj.trainerFeedback);
    }
  }, [selectedModuleId]);

  // Reset transient attempt states when navigating to a different quizIdParam
  const prevPkgIdRef = useRef(quizIdParam);
  useEffect(() => {
    if (prevPkgIdRef.current === quizIdParam) return;
    prevPkgIdRef.current = quizIdParam;

    setSelectedEssayId(null);
    setSelectedTaskId(null);

    setMcAnswers({});
    setMcSubmittedScore(null);
    setMcScoreDetail(null);
    setMcLastSubmitBanner(null);
    setLastMcSubmission(null);
    setMcEvalStatusMap({});

    setTtsInputs({});
    setTtsScoreResult(null);
    setTtsScoreDetail(null);
    setTtsLastSubmitBanner(null);
    setLastTtsSubmission(null);

    setGameLastSubmitBanner(null);
    setLastGameSubmission(null);
    setEssayBanner(null);
    setLastEssaySubmission(null);
    setTaskBanner(null);
    setLastTaskSubmission(null);
  }, [quizIdParam]);

  // Sync Essay & Tugas inputs when switching registered respondent
  const prevEssayEnrRef = useRef(essayRespondent.enrollmentId);
  useEffect(() => {
    if (essayRespondent.mode !== "enrolled") return;
    if (prevEssayEnrRef.current === essayRespondent.enrollmentId) return;
    prevEssayEnrRef.current = essayRespondent.enrollmentId;
    const target = enrollmentsRef.current.find(
      (e) => e.id === essayRespondent.enrollmentId
    );
    if (target) {
      if (target.essayAnswerText) setEssayAnswer(target.essayAnswerText);
      setEssayScoreInput(target.quizScores["Esay"] ?? 85);
      setEssayBanner(null);
    }
  }, [essayRespondent.mode, essayRespondent.enrollmentId]);

  const prevTaskEnrRef = useRef(taskRespondent.enrollmentId);
  useEffect(() => {
    if (taskRespondent.mode !== "enrolled") return;
    if (prevTaskEnrRef.current === taskRespondent.enrollmentId) return;
    prevTaskEnrRef.current = taskRespondent.enrollmentId;
    const target = enrollmentsRef.current.find(
      (e) => e.id === taskRespondent.enrollmentId
    );
    if (target) {
      if (target.taskSubmissionUrl) setTaskUrl(target.taskSubmissionUrl);
      setTaskScoreInput(target.quizScores["Tugas"] ?? 88);
      if (target.trainerFeedback) setTaskFeedbackInput(target.trainerFeedback);
      setTaskBanner(null);
    }
  }, [taskRespondent.mode, taskRespondent.enrollmentId]);

  const pkgAnalytics = useMemo(() => {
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
      moduleIdFilter: "all",
      submissionScope: "latest_per_participant",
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
  ]);

  if (!activeQuizPackage) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 sm:p-10 text-center max-w-xl mx-auto my-8 space-y-4 shadow-sm">
        <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <h1 className="text-lg font-extrabold text-slate-900">
          Paket Quiz Tidak Ditemukan
        </h1>
        <p className="text-xs text-slate-500 leading-relaxed">
          Paket Quiz dengan ID{" "}
          <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded">
            {quizIdParam || "(kosong)"}
          </code>{" "}
          tidak tersedia atau telah dihapus dari sistem.
        </p>
        <Link
          href="/quiz"
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition shadow-sm"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Kembali ke Daftar Quiz</span>
        </Link>
      </div>
    );
  }

  const meta = QUIZ_CATEGORY_META[activeQuizPackage.category];

  const detailSoalHref = activeQuizPackage
    ? `/quiz/${encodeURIComponent(activeQuizPackage.id)}/detail-soal?moduleId=${selectedModuleId}`
    : "/quiz";

  const handleCreateManualScoreFromTable = (params: {
    enrollment?: (typeof enrollments)[number];
    participantName: string;
    participantUnit: string;
    moduleId: number;
    score: number;
    trainerNote?: string;
    isRemedial: boolean;
    scoreBefore?: number;
  }) => {
    if (!activeQuizPackage) return;
    const summaryText = params.isRemedial
      ? `Input Nilai Manual Trainer (Remedial: ${params.scoreBefore ?? "-"} → ${params.score})`
      : `Input Nilai Manual Trainer (${activeQuizPackage.category})`;

    const saved = recordAssessmentSubmission({
      moduleId: params.moduleId || selectedModuleId,
      quizPackageId: activeQuizPackage.id,
      category: activeQuizPackage.category,
      enrollmentId: params.enrollment?.id,
      participantName: params.participantName,
      participantUnit: params.participantUnit,
      score: params.score,
      weightingMode: "manual",
      detailSummary: summaryText,
      entrySource: "manual_trainer",
      isRemedial: params.isRemedial,
      scoreBefore: params.isRemedial ? params.scoreBefore : undefined,
      scoreAfter: params.isRemedial ? params.score : undefined,
      trainerNote: params.trainerNote || undefined,
    });

    if (params.enrollment?.id) {
      updateEnrollmentQuizScore(
        params.enrollment.id,
        activeQuizPackage.category,
        params.score,
        params.trainerNote ? { trainerFeedback: params.trainerNote } : undefined
      );
    }

    setPageNotice(
      `Nilai manual (${saved.score}/100) untuk ${params.participantName} berhasil dicatat ke tabel peserta.`
    );
  };

  const scrollToBuilderForm = () => {
    if (workspaceTab !== "all" && workspaceTab !== "builder") {
      setWorkspaceTab("builder");
    }
    setTimeout(() => {
      document
        .getElementById("kelola-soal-builder-anchor")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
  };

  const pengisiCount = countSubmissionsForPackage(activeQuizPackage);

  return (
    <div className="space-y-6">
      {/* TOP PAGE CONTAINER + HEADER WORKSPACE */}
      <div
        className={`bg-white rounded-2xl border ${meta.cardBorder} border-t-4 ${meta.topAccent} shadow-sm overflow-hidden`}
      >
        {/* Top Action Navigation Strip */}
        <div className="px-4 sm:px-6 py-3 border-b border-slate-200 bg-slate-50/80 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/quiz?moduleId=${selectedModuleId}`}
              className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 hover:text-blue-700 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:border-blue-200 transition shadow-2xs"
            >
              <ArrowLeft className="w-3 h-3" />
              <span>Kembali ke Daftar Quiz</span>
            </Link>

            <Link
              href={detailSoalHref}
              className="inline-flex items-center gap-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 px-3.5 py-1.5 rounded-xl transition shadow-xs"
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Laporan Detail Quiz (Wayground)</span>
            </Link>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto min-w-0">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 shrink-0">
              Pindah Paket Quiz:
            </span>
            <select
              value={activeQuizPackage.id}
              onChange={(e) => {
                const targetUrl = `/quiz/${encodeURIComponent(e.target.value)}?moduleId=${selectedModuleId}`;
                dispatchNavigationStart(targetUrl);
                router.push(targetUrl);
              }}
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 w-full sm:w-auto sm:max-w-xs min-w-0 truncate"
            >
              {quizPackages.map((p) => (
                <option key={p.id} value={p.id}>
                  [{QUIZ_CATEGORY_META[p.category].shortBadge}] {p.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Quiz Detail Header */}
        <div
          className={`px-4 sm:px-6 py-4 sm:py-5 ${meta.headerBg} border-b border-slate-200 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4`}
        >
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider ${meta.badgeBg}`}
              >
                {meta.shortBadge}
              </span>
              <span className="font-mono text-xs font-bold text-slate-700 bg-white px-2.5 py-0.5 rounded-lg border border-slate-200">
                {selectedModule?.moduleCode || `MOD-${selectedModuleId}`}
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-slate-800 text-[11px] font-bold inline-flex items-center gap-1">
                <Clock className="w-2.5 h-2.5 text-slate-500" />
                {activeQuizPackage.estimatedMinutes} Menit
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold inline-flex items-center gap-1">
                <Award className="w-2.5 h-2.5 text-emerald-600" />
                KKM {activeQuizPackage.passingGrade}%
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1">
                <Users className={`w-3 h-3 ${meta.iconText}`} />
                {pengisiCount} Pengisi
              </span>
              <button
                type="button"
                onClick={() => openEditModulesModal(activeQuizPackage)}
                className="px-2.5 py-0.5 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold inline-flex items-center gap-1 transition"
              >
                <SlidersHorizontal className="w-2.5 h-2.5" />
                <span>
                  Atur Modul ({activeQuizPackage.linkedModuleIds.length})
                </span>
              </button>
              <button
                type="button"
                onClick={handleCopySameLink}
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold inline-flex items-center gap-1 border transition ${
                  copiedSameLink
                    ? "bg-emerald-600 text-white border-emerald-600"
                    : "bg-white hover:bg-purple-50 text-purple-800 border-purple-200"
                }`}
                title="Salin link yang sama untuk pengerjaan awal maupun remedial"
              >
                {copiedSameLink ? <CheckCircle2 className="w-2.5 h-2.5" /> : <Copy className="w-2.5 h-2.5" />}
                <span>
                  {copiedSameLink
                    ? "Link Quiz & Remedial Tersalin!"
                    : "Salin Link (Sama u/ Remedial)"}
                </span>
              </button>
            </div>

            <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 flex items-start sm:items-center gap-2.5 leading-snug">
              <meta.icon className={`w-5 h-5 shrink-0 mt-0.5 sm:mt-0 ${meta.iconText}`} />
              <span>{activeQuizPackage.title}</span>
            </h1>

            <p className="text-xs text-slate-600 leading-relaxed">
              {activeQuizPackage.description || meta.modalHeading}
            </p>

            {/* Linked Module Switcher Strip */}
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 inline-flex items-center gap-1 mr-1">
                <Link2 className="w-2.5 h-2.5 text-blue-600" />
                Konteks Modul Terkait:
              </span>
              {activeQuizPackage.linkedModuleIds.map((mid) => {
                const mod = modules.find((m) => m.id === mid);
                const isSelected = mid === selectedModuleId;
                return (
                  <button
                    key={mid}
                    type="button"
                    onClick={() => setSelectedModuleId(mid)}
                    className={`font-mono text-[10px] font-bold px-2 py-0.5 rounded-md border transition ${
                      isSelected
                        ? "bg-blue-600 text-white border-blue-600 shadow-2xs"
                        : "bg-white text-slate-700 border-slate-200 hover:border-blue-200"
                    }`}
                    title={mod?.moduleTitle || `Modul #${mid}`}
                  >
                    {mod?.moduleCode || `MOD-${mid}`}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Section Filter Tabs */}
          <div className="flex flex-wrap items-center gap-2 shrink-0 self-start xl:self-center">
            <div className="inline-flex flex-wrap rounded-xl bg-white/95 p-1 border border-slate-200 shadow-2xs">
              {(
                [
                  { id: "all", label: "Utama (Tabel & Form)" },
                  { id: "builder", label: "Tabel & Builder Soal" },
                  { id: "submissions", label: `Nilai & Peserta (${pengisiCount})` },
                  { id: "form", label: "Simulasi Form" },
                  { id: "manual", label: "Input Nilai Manual" },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setWorkspaceTab(t.id)}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition whitespace-nowrap ${
                    workspaceTab === t.id
                      ? t.id === "manual"
                        ? "bg-amber-600 text-white shadow-sm"
                        : "bg-slate-900 text-white shadow-sm"
                      : t.id === "manual"
                      ? "text-amber-800 hover:bg-amber-50"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Workspace Page Content */}
        <div className="p-4 sm:p-6 space-y-6">
          {pageNotice && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{pageNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setPageNotice(null)}
                className="text-emerald-700 hover:text-emerald-900 font-bold text-xs px-2 py-0.5"
              >
                ×
              </button>
            </div>
          )}

          {/* UNIFIED TAB: INPUT NILAI MANUAL TRAINER (SEMUA 5 KATEGORI) */}
          {workspaceTab === "manual" && (
            <div className="space-y-6">
              <TrainerManualGradePanel
                category={activeQuizPackage.category}
                accentColor={
                  activeQuizPackage.category === "Pilihan Ganda"
                    ? "blue"
                    : activeQuizPackage.category === "Teka Teki Silang"
                    ? "emerald"
                    : activeQuizPackage.category === "Games"
                    ? "indigo"
                    : activeQuizPackage.category === "Esay"
                    ? "sky"
                    : "amber"
                }
                quizTitle={activeQuizPackage.title}
                passingGrade={activeQuizPackage.passingGrade}
                selectedModuleId={selectedModuleId}
                quizPackageId={activeQuizPackage.id}
                respondent={getRespondentStateForCategory(activeQuizPackage.category).value}
                onRespondentChange={getRespondentStateForCategory(activeQuizPackage.category).setter}
                enrollments={enrollments}
                submissions={assessmentSubmissions}
                getPlacementName={getPlacementName}
                getCompanyName={getCompanyName}
                onSaveManualGrade={handleSaveTrainerManualGrade}
              />

              <QuizParticipantScoreTable
                quizPackage={activeQuizPackage}
                enrollments={enrollments}
                submissions={assessmentSubmissions}
                modules={modules}
                selectedModuleId={selectedModuleId}
                getCompanyName={getCompanyName}
                getPlacementName={getPlacementName}
                onInspect={setInspectedSubmission}
                onEditScore={updateAssessmentSubmissionScore}
                onCreateManualScore={handleCreateManualScoreFromTable}
                onDeleteSubmission={deleteAssessmentSubmission}
                detailSoalHref={detailSoalHref}
              />
            </div>
          )}

          {/* UNIFIED QUESTION & CONTENT TABLE (UTAMA / ATAS UNTUK SEMUA 5 KATEGORI) */}
          {(workspaceTab === "all" || workspaceTab === "builder") && (
            <QuizQuestionBankTable
              quizPackage={activeQuizPackage}
              analytics={pkgAnalytics}
              mcQuestions={pkgQuestions}
              crosswordClues={pkgClues}
              sopGame={pkgGame || null}
              essayPrompts={pkgEssays}
              caseTasks={pkgTasks}
              weightModeConfig={{ quizMode, ttsMode, gamesMode }}
              onChangeWeightMode={(patch) =>
                setModuleWeightMode(selectedModuleId, patch)
              }
              onUpdateMcWeight={updateMcQuestionWeight}
              onEqualizeMcWeights={(mode) =>
                equalizeMcQuestionWeights(
                  activeQuizPackage.moduleId,
                  mode,
                  activeQuizPackage.id
                )
              }
              onDeleteMcQuestion={deleteMcQuestion}
              onUpdateTtsWeight={updateCrosswordClueWeight}
              onEqualizeTtsWeights={(mode) =>
                equalizeCrosswordClueWeights(
                  activeQuizPackage.moduleId,
                  mode,
                  activeQuizPackage.id
                )
              }
              onDeleteTtsClue={deleteCrosswordClue}
              onUpdateGameStepWeight={updateSopGameStepWeight}
              onEqualizeGameWeights={equalizeSopGameWeights}
              onDeleteGameStep={deleteSopGameStep}
              onDeleteEssayPrompt={deleteEssayPrompt}
              onDeleteCaseTask={deleteCaseTask}
              detailSoalHref={detailSoalHref}
              onJumpToBuilder={scrollToBuilderForm}
            />
          )}

          {/* UNIFIED PARTICIPANT SCORE & ANSWERS TABLE (SEMUA BAGIAN & TAB NILAI/PESERTA) */}
          {(workspaceTab === "all" || workspaceTab === "submissions") && (
            <QuizParticipantScoreTable
              quizPackage={activeQuizPackage}
              enrollments={enrollments}
              submissions={assessmentSubmissions}
              modules={modules}
              selectedModuleId={selectedModuleId}
              getCompanyName={getCompanyName}
              getPlacementName={getPlacementName}
              onInspect={setInspectedSubmission}
              onEditScore={updateAssessmentSubmissionScore}
              onCreateManualScore={handleCreateManualScoreFromTable}
              onDeleteSubmission={deleteAssessmentSubmission}
              detailSoalHref={detailSoalHref}
            />
          )}

          {/* -------------------- WORKSPACE 1: PILIHAN GANDA -------------------- */}
          {activeQuizPackage.category === "Pilihan Ganda" && (
            <>
              {(workspaceTab === "all" ||
                workspaceTab === "form" ||
                workspaceTab === "builder") && (
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                  {(workspaceTab === "all" || workspaceTab === "form") && (
                    <form
                      onSubmit={handleSubmitQuizForm}
                      className={`${
                        workspaceTab === "form" ? "xl:col-span-12" : "xl:col-span-7"
                      } space-y-4 min-w-0`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-base font-bold text-slate-900">
                          Form Pengerjaan Quiz Pilihan Ganda
                        </h2>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setWorkspaceTab("manual")}
                            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-[11px] font-bold transition"
                          >
                            <SquarePen className="w-3 h-3" />
                            <span>Input Nilai Manual Trainer</span>
                          </button>
                          {mcSubmittedScore !== null && (
                            <span className="px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-extrabold">
                              Skor Terakhir: {mcSubmittedScore} / 100
                            </span>
                          )}
                        </div>
                      </div>

                      <RespondentIdentityPicker
                        idPrefix="quiz"
                        accentColor="blue"
                        value={quizRespondent}
                        onChange={setQuizRespondent}
                        enrollments={enrollments}
                        selectedModuleId={selectedModuleId}
                        getPlacementName={getPlacementName}
                        getCompanyName={getCompanyName}
                      />

                      <SameLinkRemedialControl
                        category="Pilihan Ganda"
                        moduleId={selectedModuleId}
                        quizPackageId={activeQuizPackage.id}
                        passingGrade={activeQuizPackage.passingGrade}
                        respondent={quizRespondent}
                        enrollments={enrollments}
                        submissions={assessmentSubmissions}
                        value={mcRemedial}
                        onChange={setMcRemedial}
                      />

                      {/* Per-Question Weight Mode Bar */}
                      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                            <Scale className="w-3.5 h-3.5 text-blue-600" />
                            Bobot per Soal Quiz:
                          </span>
                          <div className="inline-flex flex-wrap rounded-lg bg-slate-200/70 p-0.5 border border-slate-200 max-w-full">
                            <button
                              type="button"
                              onClick={() =>
                                setModuleWeightMode(selectedModuleId, {
                                  quizMode: "auto",
                                })
                              }
                              className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition whitespace-nowrap ${
                                quizMode === "auto"
                                  ? "bg-blue-600 text-white shadow-sm"
                                  : "text-slate-600 hover:text-slate-900"
                              }`}
                            >
                              Otomatis ({pkgQuestions.length} Soal)
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setModuleWeightMode(selectedModuleId, {
                                  quizMode: "manual",
                                })
                              }
                              className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition whitespace-nowrap ${
                                quizMode === "manual"
                                  ? "bg-white text-slate-900 shadow-sm"
                                  : "text-slate-600 hover:text-slate-900"
                              }`}
                            >
                              Manual per Soal
                            </button>
                          </div>
                        </div>

                        {quizMode === "auto" ? (
                          <span className="text-[11px] font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-lg">
                            @ {mcAutoPerQuestionPct}% / soal (Total{" "}
                            {pkgQuestions.length > 0 ? "100%" : "0%"})
                          </span>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`text-[11px] font-extrabold px-2.5 py-1 rounded-lg border ${
                                mcManualTotalWeight === 100
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                  : "bg-amber-50 text-amber-800 border-amber-200"
                              }`}
                            >
                              Total: {mcManualTotalWeight}% / 100%
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                equalizeMcQuestionWeights(
                                  activeQuizPackage.moduleId,
                                  "equal",
                                  activeQuizPackage.id
                                )
                              }
                              className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold text-slate-700"
                            >
                              Samakan Rata (100%)
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                equalizeMcQuestionWeights(
                                  activeQuizPackage.moduleId,
                                  "normalize",
                                  activeQuizPackage.id
                                )
                              }
                              className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold text-slate-700"
                            >
                              Normalisasi 100%
                            </button>
                          </div>
                        )}
                      </div>

                      {pkgQuestions.length === 0 ? (
                        <p className="text-xs text-slate-500 p-4 rounded-2xl border border-dashed border-slate-300">
                          Belum ada soal pada Quiz ini. Gunakan{" "}
                          <strong>Form Builder Soal Pilihan Ganda</strong> untuk menambahkan
                          soal.
                        </p>
                      ) : (() => {
                        const safeIdx = Math.min(activeMcQuestionIdx, Math.max(0, pkgQuestions.length - 1));
                        const answeredMcCount = pkgQuestions.filter(
                          (item) => mcAnswers[item.id] !== undefined
                        ).length;
                        const visibleMcList =
                          mcFormViewMode === "all"
                            ? pkgQuestions.map((q, qIdx) => ({ q, qIdx }))
                            : [{ q: pkgQuestions[safeIdx], qIdx: safeIdx }];
                        const isFirstQ = safeIdx === 0;
                        const isLastQ = safeIdx >= pkgQuestions.length - 1;

                        return (
                          <div className="space-y-3">
                            {/* Question Mode Bar + Number Pills */}
                            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-bold text-slate-900">
                                    {mcFormViewMode === "all"
                                      ? `Menampilkan Semua Soal (${pkgQuestions.length} Butir)`
                                      : `Soal ${safeIdx + 1} dari ${pkgQuestions.length}`}
                                  </span>
                                  <div className="inline-flex rounded-lg bg-slate-200/70 p-0.5 border border-slate-200 text-[11px] font-bold">
                                    <button
                                      type="button"
                                      onClick={() => setMcFormViewMode("all")}
                                      className={`px-2.5 py-0.5 rounded-md transition ${
                                        mcFormViewMode === "all"
                                          ? "bg-white text-slate-900 shadow-2xs"
                                          : "text-slate-600 hover:text-slate-900"
                                      }`}
                                    >
                                      Semua Soal ({pkgQuestions.length})
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setMcFormViewMode("single")}
                                      className={`px-2.5 py-0.5 rounded-md transition ${
                                        mcFormViewMode === "single"
                                          ? "bg-white text-slate-900 shadow-2xs"
                                          : "text-slate-600 hover:text-slate-900"
                                      }`}
                                    >
                                      1 Soal / Layar
                                    </button>
                                  </div>
                                </div>
                                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700 tabular-nums">
                                  Terjawab {answeredMcCount}/{pkgQuestions.length}
                                </span>
                              </div>

                              {mcFormViewMode === "single" && (
                                <div className="flex flex-wrap gap-1.5">
                                  {pkgQuestions.map((item, qIdx) => {
                                    const isActive = qIdx === safeIdx;
                                    const isAnswered = mcAnswers[item.id] !== undefined;
                                    const qEval = mcEvalStatusMap[item.id];
                                    return (
                                      <button
                                        key={item.id}
                                        type="button"
                                        onClick={() => setActiveMcQuestionIdx(qIdx)}
                                        className={`px-2.5 h-8 rounded-lg text-xs font-bold border transition tabular-nums flex items-center gap-1 ${
                                          isActive
                                            ? "bg-blue-600 text-white border-blue-600 ring-2 ring-blue-500/25 shadow-2xs"
                                            : qEval
                                              ? qEval.isCorrect
                                                ? "bg-emerald-50 text-emerald-700 border-emerald-300"
                                                : "bg-rose-50 text-rose-700 border-rose-300"
                                              : isAnswered
                                                ? "bg-emerald-50 text-emerald-700 border-emerald-300"
                                                : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100"
                                        }`}
                                        title={`Soal #${qIdx + 1}`}
                                      >
                                        <span>{qIdx + 1}</span>
                                        {quizMode === "manual" && (
                                          <span className="text-[10px] opacity-80">
                                            ({item.weight ?? 0}%)
                                          </span>
                                        )}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>

                            {mcFormViewMode === "all" ? (
                              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                                <table className="w-full text-left border-collapse text-xs">
                                  <thead>
                                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[11px] font-bold uppercase tracking-wide">
                                      <th className="py-2.5 px-3 text-center w-10">No</th>
                                      <th className="py-2.5 px-3 min-w-[200px]">Pertanyaan</th>
                                      <th className="py-2.5 px-3 min-w-[250px]">Pilih Jawaban (A–E)</th>
                                      <th className="py-2.5 px-3 text-center w-28">Bobot</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {visibleMcList.map(({ q, qIdx }) => {
                                      const evalStatus = mcEvalStatusMap[q.id];
                                      return (
                                        <tr
                                          key={q.id}
                                          className={`align-top transition ${
                                            evalStatus
                                              ? evalStatus.isCorrect
                                                ? "bg-emerald-50/40"
                                                : "bg-rose-50/50"
                                              : "hover:bg-slate-50/70"
                                          }`}
                                        >
                                          <td className="py-3 px-3 text-center font-mono font-bold text-slate-600">
                                            {qIdx + 1}
                                          </td>
                                          <td className="py-3 px-3 space-y-1.5">
                                            <div className="font-bold text-slate-900 leading-snug">
                                              {q.question}
                                            </div>
                                            {evalStatus && (
                                              <div className="flex flex-wrap items-center gap-1.5">
                                                <span
                                                  className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                                                    evalStatus.isCorrect
                                                      ? "bg-emerald-600 text-white"
                                                      : "bg-rose-600 text-white"
                                                  }`}
                                                >
                                                  {evalStatus.isCorrect ? "Tepat" : "Salah"}
                                                </span>
                                                {!evalStatus.isCorrect && (
                                                  <span className="text-[11px] text-emerald-800 font-semibold">
                                                    Kunci: {evalStatus.correctAnswer}
                                                  </span>
                                                )}
                                              </div>
                                            )}
                                          </td>
                                          <td className="py-3 px-3">
                                            <div className="space-y-1">
                                              {q.options.map((opt, oIdx) => (
                                                <label
                                                  key={oIdx}
                                                  className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer transition ${
                                                    mcAnswers[q.id] === oIdx
                                                      ? "bg-blue-50 border-blue-200 font-semibold text-blue-900"
                                                      : "bg-white border-slate-200 hover:bg-slate-50"
                                                  }`}
                                                >
                                                  <input
                                                    type="radio"
                                                    name={`mc-${q.id}`}
                                                    checked={mcAnswers[q.id] === oIdx}
                                                    onChange={() =>
                                                      setMcAnswers((prev) => ({
                                                        ...prev,
                                                        [q.id]: oIdx,
                                                      }))
                                                    }
                                                  />
                                                  <span>{opt}</span>
                                                </label>
                                              ))}
                                            </div>
                                          </td>
                                          <td className="py-3 px-3 text-center whitespace-nowrap">
                                            {quizMode === "auto" ? (
                                              <span className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-[11px] font-bold text-blue-700">
                                                {mcAutoPerQuestionPct}%
                                              </span>
                                            ) : (
                                              <span className="font-mono font-bold text-slate-700">
                                                {q.weight ?? 0}%
                                              </span>
                                            )}
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            ) : (
                              visibleMcList.map(({ q, qIdx }) => {
                                const evalStatus = mcEvalStatusMap[q.id];
                                return (
                                  <div
                                    key={q.id}
                                    className={`p-3.5 sm:p-4 rounded-xl border space-y-2.5 transition ${
                                      evalStatus
                                        ? evalStatus.isCorrect
                                          ? "border-emerald-200 bg-emerald-50/40"
                                          : "border-rose-200 bg-rose-50/50"
                                        : "border-slate-200 bg-slate-50/60"
                                    }`}
                                  >
                                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2.5">
                                      <div className="text-sm font-bold text-slate-900 min-w-0 flex flex-wrap items-center gap-2">
                                        <span>
                                          {qIdx + 1}. {q.question}
                                        </span>
                                        {evalStatus && (
                                          <span
                                            className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                                              evalStatus.isCorrect
                                                ? "bg-emerald-600 text-white"
                                                : "bg-rose-600 text-white"
                                            }`}
                                          >
                                            {evalStatus.isCorrect
                                              ? `No. ${qIdx + 1} Tepat`
                                              : `No. ${qIdx + 1} Salah`}
                                          </span>
                                        )}
                                      </div>
                                      <div className="flex items-center gap-2 shrink-0 self-start">
                                        {quizMode === "auto" ? (
                                          <span className="px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-200 text-[11px] font-bold text-blue-700 whitespace-nowrap">
                                            Auto: {mcAutoPerQuestionPct}%
                                          </span>
                                        ) : (
                                          <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg px-2 py-1">
                                            <span className="text-[10px] font-semibold text-slate-500">
                                              Bobot:
                                            </span>
                                            <input
                                              type="number"
                                              min={0}
                                              max={1000}
                                              value={q.weight ?? 0}
                                              onChange={(e) =>
                                                updateMcQuestionWeight(
                                                  q.id,
                                                  Number(e.target.value)
                                                )
                                              }
                                              className="w-14 min-w-[3.25rem] text-xs font-extrabold text-slate-900 text-right focus:outline-none bg-transparent"
                                            />
                                            <span className="text-[11px] font-bold text-slate-400">
                                              %
                                            </span>
                                          </div>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() => deleteMcQuestion(q.id)}
                                          className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 transition"
                                          title="Hapus Soal"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    </div>

                                    <div className="space-y-1.5">
                                      {q.options.map((opt, oIdx) => (
                                        <label
                                          key={oIdx}
                                          className={`flex items-center gap-2.5 p-2.5 rounded-lg border text-xs cursor-pointer transition ${
                                            mcAnswers[q.id] === oIdx
                                              ? "bg-blue-50 border-blue-200 font-semibold text-blue-900"
                                              : "bg-white border-slate-200 hover:bg-slate-50"
                                          }`}
                                        >
                                          <input
                                            type="radio"
                                            name={`mc-${q.id}`}
                                            checked={mcAnswers[q.id] === oIdx}
                                            onChange={() =>
                                              setMcAnswers((prev) => ({
                                                ...prev,
                                                [q.id]: oIdx,
                                              }))
                                            }
                                          />
                                          <span>{opt}</span>
                                        </label>
                                      ))}
                                    </div>

                                    {evalStatus && !evalStatus.isCorrect && (
                                      <div className="text-[11px] font-semibold text-emerald-800 bg-white/90 px-2.5 py-1.5 rounded-lg border border-rose-200">
                                        Kunci Seharusnya: <strong>{evalStatus.correctAnswer}</strong>
                                      </div>
                                    )}
                                  </div>
                                );
                              })
                            )}

                            {/* Prev / Next Navigation Buttons in Single-Question Preview Mode */}
                            {mcFormViewMode === "single" && (
                              <div className="flex items-center justify-between gap-2">
                                <button
                                  type="button"
                                  disabled={isFirstQ}
                                  onClick={() =>
                                    setActiveMcQuestionIdx((i) => Math.max(0, i - 1))
                                  }
                                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold text-slate-700 transition"
                                >
                                  <ChevronLeft className="w-3.5 h-3.5" />
                                  <span>Soal Sebelumnya</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isLastQ}
                                  onClick={() =>
                                    setActiveMcQuestionIdx((i) =>
                                      Math.min(pkgQuestions.length - 1, i + 1)
                                    )
                                  }
                                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-blue-600 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-semibold transition"
                                >
                                  <span>Soal Berikutnya</span>
                                  <ChevronRight className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {mcLastSubmitBanner && (
                        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          <span>{mcLastSubmitBanner}</span>
                        </div>
                      )}

                      {lastMcSubmission && (() => {
                        const mcAnalysis = analyzeSubmissionAnswers(lastMcSubmission.answers);
                        return (
                          <div
                            className={`p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                              mcAnalysis.wrongEntries.length > 0
                                ? "bg-rose-50 border-rose-200 text-rose-900"
                                : "bg-emerald-50 border-emerald-200 text-emerald-900"
                            }`}
                          >
                            <div className="flex items-center gap-2 font-bold">
                              {mcAnalysis.wrongEntries.length > 0 ? <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> : <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                              <span>
                                {mcAnalysis.wrongEntries.length > 0
                                  ? `Kesalahan ada di nomor: ${mcAnalysis.wrongEntries
                                      .map((w) => w.numberLabel)
                                      .join(", ")}`
                                  : "Semua nomor dijawab tepat (0 kesalahan)"}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setInspectedSubmission(lastMcSubmission)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-blue-200 text-slate-800 font-bold text-[11px] transition"
                            >
                              <Eye className="w-3 h-3 text-blue-600" />
                              <span>Lihat Detail Jawaban</span>
                            </button>
                          </div>
                        );
                      })()}

                      <div className="flex flex-wrap items-center gap-3">
                        <button
                          type="submit"
                          disabled={pkgQuestions.length === 0}
                          className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-bold px-5 py-2.5 rounded-xl shadow-sm transition"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>Submit Jawaban Form Quiz &amp; Catat Pengisi</span>
                        </button>
                        {mcScoreDetail && (
                          <span className="text-xs font-semibold text-slate-600">
                            {mcScoreDetail}
                          </span>
                        )}
                      </div>
                    </form>
                  )}

                  {(workspaceTab === "all" || workspaceTab === "builder") && (
                    <div
                      id="kelola-soal-builder-anchor"
                      className={`${
                        workspaceTab === "builder" ? "xl:col-span-12" : "xl:col-span-5"
                      } bg-slate-50 p-4 sm:p-5 rounded-xl border border-slate-200 min-w-0 h-fit`}
                    >
                      <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5 mb-3">
                        <Plus className="w-3.5 h-3.5 text-blue-600" />
                        Form Builder Soal Pilihan Ganda (Tabel Input Trainer)
                      </h2>
                      <form onSubmit={handleCreateQuestion} className="space-y-3 text-xs">
                        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                          <table className="w-full text-left border-collapse text-xs">
                            <tbody className="divide-y divide-slate-100">
                              <tr>
                                <th className="py-2.5 px-3 bg-slate-50/80 text-slate-700 font-semibold w-32 align-top">
                                  Pertanyaan Teknis
                                </th>
                                <td className="py-2 px-3">
                                  <textarea
                                    rows={2}
                                    value={newQText}
                                    onChange={(e) => setNewQText(e.target.value)}
                                    placeholder="Masukkan soal pilihan ganda..."
                                    className="w-full rounded-lg border border-slate-200 p-2 bg-white"
                                    required
                                  />
                                </td>
                              </tr>
                              {[
                                { label: "Opsi A", val: newOptA, set: setNewOptA },
                                { label: "Opsi B", val: newOptB, set: setNewOptB },
                                { label: "Opsi C", val: newOptC, set: setNewOptC },
                                { label: "Opsi D", val: newOptD, set: setNewOptD },
                                { label: "Opsi E", val: newOptE, set: setNewOptE },
                              ].map((item, idx) => (
                                <tr key={idx}>
                                  <th className="py-2 px-3 bg-slate-50/80 text-slate-700 font-semibold">
                                    {item.label}
                                  </th>
                                  <td className="py-2 px-3">
                                    <div className="flex items-center gap-2">
                                      <input
                                        type="text"
                                        value={item.val}
                                        onChange={(e) => item.set(e.target.value)}
                                        className="flex-1 min-w-0 rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white"
                                        required
                                      />
                                      <label className="flex items-center gap-1 text-[11px] font-semibold text-emerald-700 shrink-0">
                                        <input
                                          type="radio"
                                          name="correctOpt"
                                          checked={newCorrectIdx === idx}
                                          onChange={() => setNewCorrectIdx(idx)}
                                        />
                                        Kunci
                                      </label>
                                    </div>
                                  </td>
                                </tr>
                              ))}
                              <tr>
                                <th className="py-2.5 px-3 bg-slate-50/80 text-slate-700 font-semibold">
                                  Bobot Soal
                                </th>
                                <td className="py-2 px-3">
                                  {quizMode === "manual" ? (
                                    <input
                                      type="number"
                                      min={0}
                                      max={1000}
                                      value={newQuestionWeight}
                                      onChange={(e) =>
                                        setNewQuestionWeight(Number(e.target.value))
                                      }
                                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white font-bold"
                                    />
                                  ) : (
                                    <span className="text-[11px] font-semibold text-blue-700">
                                      Mode Otomatis aktif (dibagi rata {pkgQuestions.length + 1} soal)
                                    </span>
                                  )}
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>

                        <button
                          type="submit"
                          className="w-full bg-slate-900 hover:bg-slate-800 text-white font-semibold py-2 rounded-lg"
                        >
                          + Tambahkan Soal ke Form Quiz
                        </button>
                      </form>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {/* -------------------- WORKSPACE 2: TEKA-TEKI SILANG -------------------- */}
          {activeQuizPackage.category === "Teka Teki Silang" && (
            <>
              {(workspaceTab === "all" ||
                workspaceTab === "form" ||
                workspaceTab === "builder") && (
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                  {(workspaceTab === "all" || workspaceTab === "form") && (
                    <form
                      onSubmit={handleSubmitTtsForm}
                      className={`${
                        workspaceTab === "form" ? "xl:col-span-12" : "xl:col-span-7"
                      } space-y-4 min-w-0`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h2 className="text-base font-bold text-slate-900">
                            Form Pengerjaan Teka-Teki Silang (TTS) 2D
                          </h2>
                          <p className="text-xs text-slate-500">
                            Ketik huruf di kotak putih (kotak hijau = huruf tepat).
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {can("manage_quiz") && (
                            <button
                              type="button"
                              disabled={pkgClues.length === 0}
                              onClick={handleAutofillTtsDemo}
                              className="px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 disabled:opacity-40 text-blue-700 text-xs font-semibold hover:bg-blue-100"
                            >
                              Simulasi Kunci Jawaban (Trainer Preview)
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setTtsInputs({});
                              setTtsScoreResult(null);
                              setTtsScoreDetail(null);
                              setTtsLastSubmitBanner(null);
                              setLastTtsSubmission(null);
                            }}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-600 text-xs font-semibold hover:bg-slate-100"
                          >
                            Reset Kotak
                          </button>
                        </div>
                      </div>

                      <RespondentIdentityPicker
                        idPrefix="tts"
                        accentColor="emerald"
                        value={ttsRespondent}
                        onChange={setTtsRespondent}
                        enrollments={enrollments}
                        selectedModuleId={selectedModuleId}
                        getPlacementName={getPlacementName}
                        getCompanyName={getCompanyName}
                      />

                      <SameLinkRemedialControl
                        category="Teka Teki Silang"
                        moduleId={selectedModuleId}
                        quizPackageId={activeQuizPackage.id}
                        passingGrade={activeQuizPackage.passingGrade}
                        respondent={ttsRespondent}
                        enrollments={enrollments}
                        submissions={assessmentSubmissions}
                        value={ttsRemedial}
                        onChange={setTtsRemedial}
                      />

                      {/* Per-Clue Weight Mode Bar */}
                      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                            <Scale className="w-3.5 h-3.5 text-emerald-600" />
                            Bobot per Soal TTS:
                          </span>
                          <div className="inline-flex flex-wrap rounded-lg bg-slate-200/70 p-0.5 border border-slate-200 max-w-full">
                            <button
                              type="button"
                              onClick={() =>
                                setModuleWeightMode(selectedModuleId, {
                                  ttsMode: "auto",
                                })
                              }
                              className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition whitespace-nowrap ${
                                ttsMode === "auto"
                                  ? "bg-emerald-600 text-white shadow-sm"
                                  : "text-slate-600 hover:text-slate-900"
                              }`}
                            >
                              Otomatis ({pkgClues.length} Clue)
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setModuleWeightMode(selectedModuleId, {
                                  ttsMode: "manual",
                                })
                              }
                              className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition whitespace-nowrap ${
                                ttsMode === "manual"
                                  ? "bg-white text-slate-900 shadow-sm"
                                  : "text-slate-600 hover:text-slate-900"
                              }`}
                            >
                              Manual per Clue
                            </button>
                          </div>
                        </div>

                        {ttsMode === "auto" ? (
                          <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
                            @ {ttsAutoPerCluePct}% / clue (Total{" "}
                            {pkgClues.length > 0 ? "100%" : "0%"})
                          </span>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`text-[11px] font-extrabold px-2.5 py-1 rounded-lg border ${
                                ttsManualTotalWeight === 100
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                  : "bg-amber-50 text-amber-800 border-amber-200"
                              }`}
                            >
                              Total: {ttsManualTotalWeight}% / 100%
                            </span>
                            {pkgClues.length > 0 && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    equalizeCrosswordClueWeights(
                                      activeQuizPackage.moduleId,
                                      "equal",
                                      activeQuizPackage.id
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold text-slate-700"
                                >
                                  Samakan Rata (100%)
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    equalizeCrosswordClueWeights(
                                      activeQuizPackage.moduleId,
                                      "normalize",
                                      activeQuizPackage.id
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold text-slate-700"
                                >
                                  Normalisasi 100%
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>

                      {pkgClues.length === 0 ? (
                        <div className="p-5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-3">
                          <div className="font-bold">
                            Belum ada kata/clue pada grid TTS ini.
                          </div>
                          <p className="text-amber-800 leading-relaxed">
                            Tambahkan kata &amp; clue melalui{" "}
                            <strong>Form Builder Kata &amp; Clue TTS Baru</strong>, atau salin
                            template grid 9×9 siap pakai dari modul contoh:
                          </p>
                          <button
                            type="button"
                            onClick={() =>
                              cloneCrosswordCluesToModule(
                                selectedModuleId,
                                1,
                                activeQuizPackage.id
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold"
                          >
                            <Copy className="w-3 h-3" />
                            Salin Template Grid MOD-FTTH-101 ke TTS Ini
                          </button>
                        </div>
                      ) : (
                        <div className="max-w-full overflow-x-auto pb-1">
                          <div className="inline-block p-2.5 sm:p-4 rounded-2xl bg-slate-900 shadow-inner">
                            <div className="grid grid-cols-9 gap-1 sm:gap-1.5">
                              {Array.from({ length: GRID_ROWS }).map((_, rIdx) =>
                                Array.from({ length: GRID_COLS }).map((__, cIdx) => {
                                  const key = `${rIdx}-${cIdx}`;
                                  const cellMeta = ttsCellMap[key];
                                  if (!cellMeta) {
                                    return (
                                      <div
                                        key={key}
                                        className="w-7 h-7 sm:w-9 sm:h-9 rounded-md bg-slate-800/90 border border-slate-700/50"
                                      />
                                    );
                                  }
                                  const typed = (ttsInputs[key] || "").toUpperCase();
                                  const isCorrect = typed && typed === cellMeta.char;
                                  const isWrong = typed && typed !== cellMeta.char;

                                  return (
                                    <div
                                      key={key}
                                      className="relative w-7 h-7 sm:w-9 sm:h-9"
                                    >
                                      {cellMeta.num !== undefined && (
                                        <span className="absolute top-0.5 left-1 text-[8px] sm:text-[9px] font-extrabold text-slate-500 pointer-events-none">
                                          {cellMeta.num}
                                        </span>
                                      )}
                                      <input
                                        type="text"
                                        maxLength={1}
                                        value={typed}
                                        onChange={(e) =>
                                          handleTtsCharChange(key, e.target.value)
                                        }
                                        className={`w-full h-full rounded-md text-center font-extrabold text-xs sm:text-sm uppercase focus:outline-none focus:ring-2 focus:ring-blue-500 transition ${
                                          isCorrect
                                            ? "bg-emerald-100 text-emerald-900 border-2 border-emerald-500"
                                            : isWrong
                                            ? "bg-rose-100 text-rose-900 border-2 border-rose-500"
                                            : "bg-white text-slate-900 border border-slate-200"
                                        }`}
                                      />
                                    </div>
                                  );
                                })
                              )}
                            </div>
                          </div>
                        </div>
                      )}

                      {ttsLastSubmitBanner && (
                        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          <span>{ttsLastSubmitBanner}</span>
                        </div>
                      )}

                      {lastTtsSubmission && (() => {
                        const ttsAnalysis = analyzeSubmissionAnswers(lastTtsSubmission.answers);
                        return (
                          <div
                            className={`p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                              ttsAnalysis.wrongEntries.length > 0
                                ? "bg-rose-50 border-rose-200 text-rose-900"
                                : "bg-emerald-50 border-emerald-200 text-emerald-900"
                            }`}
                          >
                            <div className="flex items-center gap-2 font-bold">
                              {ttsAnalysis.wrongEntries.length > 0 ? <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> : <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                              <span>
                                {ttsAnalysis.wrongEntries.length > 0
                                  ? `Kesalahan ada di nomor: ${ttsAnalysis.wrongEntries
                                      .map((w) => w.numberLabel)
                                      .join(", ")}`
                                  : "Semua nomor TTS dijawab tepat (0 kesalahan)"}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setInspectedSubmission(lastTtsSubmission)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-blue-200 text-slate-800 font-bold text-[11px] transition"
                            >
                              <Eye className="w-3 h-3 text-blue-600" />
                              <span>Lihat Detail TTS</span>
                            </button>
                          </div>
                        );
                      })()}

                      <div className="flex flex-wrap items-center gap-4">
                        <button
                          type="submit"
                          disabled={pkgClues.length === 0}
                          className="inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold px-5 py-2.5 rounded-xl shadow-sm transition"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>Submit Jawaban Form TTS &amp; Catat Pengisi</span>
                        </button>
                        {ttsScoreResult !== null && (
                          <div>
                            <div className="text-sm font-extrabold text-emerald-700">
                              Skor TTS Tersimpan: {ttsScoreResult} / 100
                            </div>
                            {ttsScoreDetail && (
                              <div className="text-[11px] font-medium text-slate-600">
                                {ttsScoreDetail}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </form>
                  )}

                  {(workspaceTab === "all" || workspaceTab === "builder") && (
                    <div
                      id="kelola-soal-builder-anchor"
                      className={`${
                        workspaceTab === "builder" ? "xl:col-span-12" : "xl:col-span-5"
                      } space-y-4 min-w-0`}
                    >
                      {/* Form Builder Kata & Clue TTS untuk Trainer */}
                      <form
                        onSubmit={handleAddClue}
                        className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3 text-xs"
                      >
                        <div className="font-bold text-slate-900 uppercase flex items-center gap-1.5">
                          <Plus className="w-3.5 h-3.5 text-emerald-600" />
                          Form Builder Kata &amp; Clue TTS Baru (Tabel Input Trainer)
                        </div>
                        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                          <table className="w-full text-left border-collapse text-xs">
                            <tbody className="divide-y divide-slate-100">
                              <tr>
                                <th className="py-2 px-3 bg-slate-50/80 text-slate-700 font-semibold w-36">
                                  Kata Kunci (Huruf)
                                </th>
                                <td className="py-2 px-3">
                                  <input
                                    type="text"
                                    placeholder="Misal: GPON"
                                    value={newClueWord}
                                    onChange={(e) => setNewClueWord(e.target.value)}
                                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white uppercase font-mono"
                                    required
                                  />
                                </td>
                              </tr>
                              <tr>
                                <th className="py-2 px-3 bg-slate-50/80 text-slate-700 font-semibold">
                                  Arah Kotak
                                </th>
                                <td className="py-2 px-3">
                                  <select
                                    value={newClueDir}
                                    onChange={(e) =>
                                      setNewClueDir(e.target.value as "ACROSS" | "DOWN")
                                    }
                                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white"
                                  >
                                    <option value="ACROSS">Mendatar (ACROSS)</option>
                                    <option value="DOWN">Menurun (DOWN)</option>
                                  </select>
                                </td>
                              </tr>
                              <tr>
                                <th className="py-2 px-3 bg-slate-50/80 text-slate-700 font-semibold">
                                  Koordinat Awal
                                </th>
                                <td className="py-2 px-3">
                                  <div className="grid grid-cols-2 gap-2">
                                    <input
                                      type="number"
                                      min={0}
                                      max={8}
                                      placeholder="Baris (0-8)"
                                      value={newClueRow}
                                      onChange={(e) => setNewClueRow(Number(e.target.value))}
                                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white"
                                    />
                                    <input
                                      type="number"
                                      min={0}
                                      max={8}
                                      placeholder="Kolom (0-8)"
                                      value={newClueCol}
                                      onChange={(e) => setNewClueCol(Number(e.target.value))}
                                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white"
                                    />
                                  </div>
                                </td>
                              </tr>
                              <tr>
                                <th className="py-2 px-3 bg-slate-50/80 text-slate-700 font-semibold">
                                  Clue / Petunjuk Soal
                                </th>
                                <td className="py-2 px-3">
                                  <input
                                    type="text"
                                    placeholder="Masukkan deskripsi petunjuk kata..."
                                    value={newClueText}
                                    onChange={(e) => setNewClueText(e.target.value)}
                                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white"
                                    required
                                  />
                                </td>
                              </tr>
                              <tr>
                                <th className="py-2 px-3 bg-slate-50/80 text-slate-700 font-semibold">
                                  Bobot Clue
                                </th>
                                <td className="py-2 px-3">
                                  {ttsMode === "manual" ? (
                                    <input
                                      type="number"
                                      min={0}
                                      max={1000}
                                      value={newClueWeight}
                                      onChange={(e) =>
                                        setNewClueWeight(Number(e.target.value))
                                      }
                                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white font-bold"
                                    />
                                  ) : (
                                    <span className="text-[11px] font-semibold text-emerald-700">
                                      Mode Otomatis aktif (dibagi rata {pkgClues.length + 1} clue)
                                    </span>
                                  )}
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                        <button
                          type="submit"
                          className="w-full bg-slate-900 hover:bg-slate-800 text-white font-semibold py-2 rounded-lg"
                        >
                          + Tambahkan ke Grid TTS
                        </button>
                      </form>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {/* -------------------- WORKSPACE 3: GAMES URUTAN SOP -------------------- */}
          {activeQuizPackage.category === "Games" && (
            <>
              {!pkgGame ? (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <div className="lg:col-span-5 p-5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-3 h-fit">
                    <div className="text-sm font-extrabold">
                      Belum Ada Challenge Games SOP pada Quiz Ini
                    </div>
                    <p className="leading-relaxed">
                      Anda bisa membuat Challenge SOP khusus{" "}
                      <strong>{activeQuizPackage.title}</strong> lewat form di samping, atau
                      langsung menyalin template dari <strong>MOD-FTTH-101</strong>:
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        cloneSopGameToModule(selectedModuleId, 1, activeQuizPackage.id)
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Salin Template Games SOP MOD-FTTH-101</span>
                    </button>
                  </div>

                  <form
                    onSubmit={handleCreateGameChallenge}
                    className="lg:col-span-7 p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 text-xs"
                  >
                    <div className="font-bold text-slate-900 uppercase flex items-center gap-1.5">
                      <Plus className="w-3.5 h-3.5 text-indigo-600" />
                      Buat Challenge Games Urutan SOP Baru (Trainer)
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Judul Challenge Games
                      </label>
                      <input
                        type="text"
                        value={newGameTitle}
                        onChange={(e) => setNewGameTitle(e.target.value)}
                        placeholder="Contoh: Urutan SOP Terminasi ODP & Patchcord"
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white"
                        required
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Deskripsi Singkat
                      </label>
                      <input
                        type="text"
                        value={newGameDesc}
                        onChange={(e) => setNewGameDesc(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          Langkah #1 (Urutan Benar)
                        </label>
                        <input
                          type="text"
                          value={newGameInitStep1}
                          onChange={(e) => setNewGameInitStep1(e.target.value)}
                          placeholder="1. Persiapan APD & alat ukur..."
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white"
                          required
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          Langkah #2 (Urutan Benar)
                        </label>
                        <input
                          type="text"
                          value={newGameInitStep2}
                          onChange={(e) => setNewGameInitStep2(e.target.value)}
                          placeholder="2. Eksekusi pekerjaan & uji redaman..."
                          className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white"
                          required
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold px-5 py-2.5 rounded-xl"
                    >
                      Simpan &amp; Aktifkan Form Games SOP
                    </button>
                  </form>
                </div>
              ) : (
                <>
                  {(workspaceTab === "all" ||
                    workspaceTab === "form" ||
                    workspaceTab === "builder") && (
                    <div className="space-y-5">
                      <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900 text-white p-4 sm:p-5 rounded-2xl">
                        <div className="min-w-0">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                            Mini-Game Teknis Interaktif
                          </span>
                          <h2 className="text-base sm:text-lg font-bold mt-0.5">
                            {pkgGame.title}
                          </h2>
                          <p className="text-xs text-slate-300 mt-0.5">
                            {pkgGame.description}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                          <div className="px-3.5 py-2 rounded-xl bg-white/10 border border-white/15 flex items-center gap-2">
                            <Timer className="w-4 h-4 text-amber-400" />
                            <span className="font-mono text-xs sm:text-sm font-bold whitespace-nowrap">
                              {gameSeconds} Detik
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={resetSopGame}
                            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold whitespace-nowrap"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Acak Ulang
                          </button>
                        </div>
                      </div>

                      {/* Per-Step Weight Mode Bar */}
                      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                            <Scale className="w-3.5 h-3.5 text-indigo-600" />
                            Bobot per Langkah Games:
                          </span>
                          <div className="inline-flex flex-wrap rounded-lg bg-slate-200/70 p-0.5 border border-slate-200 max-w-full">
                            <button
                              type="button"
                              onClick={() =>
                                setModuleWeightMode(selectedModuleId, {
                                  gamesMode: "auto",
                                })
                              }
                              className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition whitespace-nowrap ${
                                gamesMode === "auto"
                                  ? "bg-indigo-600 text-white shadow-sm"
                                  : "text-slate-600 hover:text-slate-900"
                              }`}
                            >
                              Otomatis ({pkgGame.orderedSteps.length} Langkah)
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setModuleWeightMode(selectedModuleId, {
                                  gamesMode: "manual",
                                })
                              }
                              className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition whitespace-nowrap ${
                                gamesMode === "manual"
                                  ? "bg-white text-slate-900 shadow-sm"
                                  : "text-slate-600 hover:text-slate-900"
                              }`}
                            >
                              Manual per Langkah
                            </button>
                          </div>
                        </div>

                        {gamesMode === "auto" ? (
                          <span className="text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-lg">
                            @ {gamesAutoPerStepPct}% / langkah (Total 100%)
                          </span>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`text-[11px] font-extrabold px-2.5 py-1 rounded-lg border ${
                                gamesManualTotalWeight === 100
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                  : "bg-amber-50 text-amber-800 border-amber-200"
                              }`}
                            >
                              Total: {gamesManualTotalWeight}% / 100%
                            </span>
                            <button
                              type="button"
                              onClick={() => equalizeSopGameWeights(pkgGame.id, "equal")}
                              className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold text-slate-700"
                            >
                              Samakan Rata (100%)
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                equalizeSopGameWeights(pkgGame.id, "normalize")
                              }
                              className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold text-slate-700"
                            >
                              Normalisasi 100%
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                        {(workspaceTab === "all" || workspaceTab === "form") && (
                          <form
                            onSubmit={handleSubmitGamesForm}
                            className={`${
                              workspaceTab === "form" ? "xl:col-span-12" : "xl:col-span-7"
                            } space-y-4 min-w-0`}
                          >
                            <h3 className="text-base font-bold text-slate-900">
                              Form Pengerjaan Games Urutan SOP
                            </h3>

                            <RespondentIdentityPicker
                              idPrefix="games"
                              accentColor="indigo"
                              value={gamesRespondent}
                              onChange={setGamesRespondent}
                              enrollments={enrollments}
                              selectedModuleId={selectedModuleId}
                              getPlacementName={getPlacementName}
                              getCompanyName={getCompanyName}
                            />

                            <SameLinkRemedialControl
                              category="Games"
                              moduleId={selectedModuleId}
                              quizPackageId={activeQuizPackage.id}
                              passingGrade={activeQuizPackage.passingGrade}
                              respondent={gamesRespondent}
                              enrollments={enrollments}
                              submissions={assessmentSubmissions}
                              value={gamesRemedial}
                              onChange={setGamesRemedial}
                            />

                            <div className="space-y-2.5">
                              {gameSteps.map((step, index) => {
                                const isCorrectSpot =
                                  gameResultScore !== null &&
                                  step === pkgGame.orderedSteps[index];
                                return (
                                  <div
                                    key={`${step}-${index}`}
                                    className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 transition ${
                                      gameResultScore === null
                                        ? "bg-white border-slate-200 hover:border-blue-200"
                                        : isCorrectSpot
                                        ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                                        : "bg-rose-50 border-rose-200 text-rose-900"
                                    }`}
                                  >
                                    <div className="flex items-start sm:items-center gap-3 min-w-0">
                                      <span className="w-7 h-7 rounded-lg bg-slate-900 text-white text-xs font-bold flex items-center justify-center shrink-0">
                                        #{index + 1}
                                      </span>
                                      <span className="text-xs sm:text-sm font-semibold leading-snug">
                                        {step}
                                      </span>
                                    </div>

                                    <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                                      <span className="px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-[10px] font-bold text-indigo-700 whitespace-nowrap">
                                        Bobot: {getStepDisplayPct(step)}%
                                      </span>
                                      <div className="flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => moveStep(index, -1)}
                                          disabled={index === 0}
                                          className="p-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50 disabled:opacity-30"
                                          title="Geser Naik"
                                        >
                                          <ArrowUp className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => moveStep(index, 1)}
                                          disabled={index === gameSteps.length - 1}
                                          className="p-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50 disabled:opacity-30"
                                          title="Geser Turun"
                                        >
                                          <ArrowDown className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>

                            {gameLastSubmitBanner && (
                              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 flex items-center gap-2">
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                <span>{gameLastSubmitBanner}</span>
                              </div>
                            )}

                            {lastGameSubmission && (() => {
                              const gameAnalysis = analyzeSubmissionAnswers(
                                lastGameSubmission.answers
                              );
                              return (
                                <div
                                  className={`p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                                    gameAnalysis.wrongEntries.length > 0
                                      ? "bg-rose-50 border-rose-200 text-rose-900"
                                      : "bg-emerald-50 border-emerald-200 text-emerald-900"
                                  }`}
                                >
                                  <div className="flex items-center gap-2 font-bold">
                                    {gameAnalysis.wrongEntries.length > 0 ? <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> : <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                                    <span>
                                      {gameAnalysis.wrongEntries.length > 0
                                        ? `Kesalahan urutan di nomor: ${gameAnalysis.wrongEntries
                                            .map((w) => w.numberLabel)
                                            .join(", ")}`
                                        : "Semua urutan langkah tepat (0 kesalahan)"}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => setInspectedSubmission(lastGameSubmission)}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-blue-200 text-slate-800 font-bold text-[11px] transition"
                                  >
                                    <Eye className="w-3 h-3 text-blue-600" />
                                    <span>Lihat Detail Games</span>
                                  </button>
                                </div>
                              );
                            })()}

                            <div className="flex flex-wrap items-center gap-3 pt-1">
                              <button
                                type="submit"
                                className="inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold px-5 py-2.5 rounded-xl shadow-sm transition"
                              >
                                <Send className="w-3.5 h-3.5" />
                                <span>Submit Jawaban Form Games &amp; Catat Pengisi</span>
                              </button>
                              {can("manage_quiz") && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setGameSteps([...pkgGame.orderedSteps]);
                                  }}
                                  className="px-4 py-2.5 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-semibold"
                                >
                                  Simulasi Urutan Kunci (Trainer Preview)
                                </button>
                              )}
                              {gameResultScore !== null && (
                                <div>
                                  <div className="text-sm font-extrabold text-indigo-700">
                                    Skor Games Tersimpan: {gameResultScore} / 100
                                  </div>
                                  {gameResultDetail && (
                                    <div className="text-[11px] text-slate-600 font-medium">
                                      {gameResultDetail}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          </form>
                        )}

                        {(workspaceTab === "all" || workspaceTab === "builder") && (
                          <div
                            id="kelola-soal-builder-anchor"
                            className={`${
                              workspaceTab === "builder"
                                ? "xl:col-span-12"
                                : "xl:col-span-5"
                            } space-y-4 min-w-0`}
                          >
                            <form
                              onSubmit={handleAddSopStep}
                              className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3 text-xs"
                            >
                              <div className="font-bold text-slate-900 uppercase flex items-center gap-1.5">
                                <Plus className="w-3.5 h-3.5 text-indigo-600" />
                                Form Builder Langkah SOP Baru (Tabel Input Trainer)
                              </div>
                              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                                <table className="w-full text-left border-collapse text-xs">
                                  <tbody className="divide-y divide-slate-100">
                                    <tr>
                                      <th className="py-2.5 px-3 bg-slate-50/80 text-slate-700 font-semibold w-40 align-top">
                                        Deskripsi Langkah SOP
                                      </th>
                                      <td className="py-2 px-3">
                                        <textarea
                                          rows={3}
                                          value={newSopStepText}
                                          onChange={(e) => setNewSopStepText(e.target.value)}
                                          placeholder="Contoh: 6. Dokumentasi foto geotagging roset & tutup tiket..."
                                          className="w-full rounded-lg border border-slate-200 p-2 bg-white"
                                          required
                                        />
                                      </td>
                                    </tr>
                                    <tr>
                                      <th className="py-2.5 px-3 bg-slate-50/80 text-slate-700 font-semibold">
                                        Bobot Langkah
                                      </th>
                                      <td className="py-2 px-3">
                                        {gamesMode === "manual" ? (
                                          <input
                                            type="number"
                                            min={0}
                                            max={1000}
                                            value={newSopStepWeight}
                                            onChange={(e) =>
                                              setNewSopStepWeight(Number(e.target.value))
                                            }
                                            className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white font-bold"
                                          />
                                        ) : (
                                          <span className="text-[11px] font-semibold text-indigo-700">
                                            Mode Otomatis aktif (dibagi rata{" "}
                                            {pkgGame.orderedSteps.length + 1} langkah)
                                          </span>
                                        )}
                                      </td>
                                    </tr>
                                  </tbody>
                                </table>
                              </div>
                              <button
                                type="submit"
                                className="w-full bg-slate-900 hover:bg-slate-800 text-white font-semibold py-2 rounded-lg"
                              >
                                + Tambahkan Langkah ke Game SOP
                              </button>
                            </form>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {/* -------------------- WORKSPACE 4: ESAY & RUBRIK -------------------- */}
          {activeQuizPackage.category === "Esay" && (
            <>
              {(workspaceTab === "all" ||
                workspaceTab === "form" ||
                workspaceTab === "builder") && (
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                  {(workspaceTab === "all" || workspaceTab === "form") && (
                    <form
                      onSubmit={handleSaveEssayForm}
                      className={`${
                        workspaceTab === "form" ? "xl:col-span-12" : "xl:col-span-7"
                      } space-y-4 min-w-0`}
                    >
                      <RespondentIdentityPicker
                        idPrefix="essay"
                        accentColor="sky"
                        value={essayRespondent}
                        onChange={setEssayRespondent}
                        enrollments={enrollments}
                        selectedModuleId={selectedModuleId}
                        getPlacementName={getPlacementName}
                        getCompanyName={getCompanyName}
                      />

                      <SameLinkRemedialControl
                        category="Esay"
                        moduleId={selectedModuleId}
                        quizPackageId={activeQuizPackage.id}
                        passingGrade={activeQuizPackage.passingGrade}
                        respondent={essayRespondent}
                        enrollments={enrollments}
                        submissions={assessmentSubmissions}
                        value={essayRemedial}
                        onChange={setEssayRemedial}
                      />

                      {pkgEssays.length > 1 && (
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            Pilih Soal Esay pada Quiz Ini:
                          </label>
                          <select
                            value={activeEssayPrompt?.id || ""}
                            onChange={(e) => setSelectedEssayId(Number(e.target.value))}
                            className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold bg-white"
                          >
                            {pkgEssays.map((p, idx) => (
                              <option key={p.id} value={p.id}>
                                Soal #{idx + 1}: {p.title}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {!activeEssayPrompt ? (
                        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                          Belum ada soal esay pada Quiz ini. Gunakan{" "}
                          <strong>Form Builder Soal Esay (Trainer)</strong> untuk
                          menambahkan soal uraian &amp; kata kunci rubrik.
                        </div>
                      ) : (
                        <>
                          <div className="p-4 rounded-xl bg-blue-50 border border-blue-200">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="text-xs font-bold uppercase text-blue-700">
                                  Soal Uraian Analitis
                                </div>
                                <h2 className="text-base font-bold text-slate-900 mt-1">
                                  {activeEssayPrompt.title}
                                </h2>
                              </div>
                              <button
                                type="button"
                                onClick={() => deleteEssayPrompt(activeEssayPrompt.id)}
                                className="p-1.5 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-rose-600 shrink-0"
                                title="Hapus Soal Esay Ini"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <p className="text-xs text-slate-700 mt-1.5 leading-relaxed">
                              {activeEssayPrompt.prompt}
                            </p>
                          </div>

                          <div>
                            <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                              Form Jawaban Analitis
                            </label>
                            <textarea
                              rows={5}
                              value={essayAnswer}
                              onChange={(e) => setEssayAnswer(e.target.value)}
                              required
                              className="w-full rounded-xl border border-slate-200 p-3 text-xs leading-relaxed"
                            />
                          </div>

                          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                            <div className="text-xs text-slate-600">
                              Deteksi Kata Kunci Teknis Otomatis ({matchedKeywords.length}
                              /{activeEssayPrompt.rubricKeywords.length}):
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {activeEssayPrompt.rubricKeywords.map((kw) => {
                                const hit = matchedKeywords.includes(kw);
                                return (
                                  <span
                                    key={kw}
                                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                                      hit
                                        ? "bg-emerald-100 text-emerald-800 border border-emerald-200"
                                        : "bg-slate-200 text-slate-600"
                                    }`}
                                  >
                                    {hit ? "✓ " : ""}
                                    {kw}
                                  </span>
                                );
                              })}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end pt-1">
                              <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1">
                                  Input Skor Esay (0 - 100)
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  max={100}
                                  value={essayScoreInput}
                                  onChange={(e) =>
                                    setEssayScoreInput(Number(e.target.value))
                                  }
                                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-base font-extrabold bg-white"
                                  required
                                />
                              </div>
                              <button
                                type="submit"
                                className="w-full bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold py-2.5 px-4 rounded-xl shadow-sm transition inline-flex items-center justify-center gap-2"
                              >
                                <Send className="w-3.5 h-3.5" />
                                <span>Submit Form Esay &amp; Catat Pengisi</span>
                              </button>
                            </div>
                          </div>

                          {essayBanner && (
                            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                <span>{essayBanner}</span>
                              </div>
                              {lastEssaySubmission && (
                                <button
                                  type="button"
                                  onClick={() => setInspectedSubmission(lastEssaySubmission)}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-sky-400 text-slate-800 font-bold text-[11px] transition"
                                >
                                  <Eye className="w-3 h-3 text-sky-600" />
                                  <span>Lihat Detail Esay</span>
                                </button>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </form>
                  )}

                  {(workspaceTab === "all" || workspaceTab === "builder") && (
                    <form
                      id="kelola-soal-builder-anchor"
                      onSubmit={handleCreateEssayPrompt}
                      className={`${
                        workspaceTab === "builder" ? "xl:col-span-12" : "xl:col-span-5"
                      } bg-slate-50 p-4 sm:p-5 rounded-xl border border-slate-200 space-y-3 text-xs h-fit`}
                    >
                      <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                        <Plus className="w-3.5 h-3.5 text-sky-600" />
                        Form Builder Soal Esay (Tabel Input Trainer)
                      </h2>
                      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                        <table className="w-full text-left border-collapse text-xs">
                          <tbody className="divide-y divide-slate-100">
                            <tr>
                              <th className="py-2.5 px-3 bg-slate-50/80 text-slate-700 font-semibold w-36">
                                Judul Soal Esay
                              </th>
                              <td className="py-2 px-3">
                                <input
                                  type="text"
                                  value={newEssayTitle}
                                  onChange={(e) => setNewEssayTitle(e.target.value)}
                                  placeholder="Contoh: Analisa Redaman Tinggi Jalur ODP"
                                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white"
                                  required
                                />
                              </td>
                            </tr>
                            <tr>
                              <th className="py-2.5 px-3 bg-slate-50/80 text-slate-700 font-semibold align-top">
                                Pertanyaan / Skenario
                              </th>
                              <td className="py-2 px-3">
                                <textarea
                                  rows={3}
                                  value={newEssayPromptBody}
                                  onChange={(e) => setNewEssayPromptBody(e.target.value)}
                                  placeholder="Tuliskan instruksi soal uraian..."
                                  className="w-full rounded-lg border border-slate-200 p-2 bg-white"
                                  required
                                />
                              </td>
                            </tr>
                            <tr>
                              <th className="py-2.5 px-3 bg-slate-50/80 text-slate-700 font-semibold">
                                Kata Kunci Rubrik
                              </th>
                              <td className="py-2 px-3">
                                <input
                                  type="text"
                                  value={newEssayKeywordsInput}
                                  onChange={(e) => setNewEssayKeywordsInput(e.target.value)}
                                  placeholder="OPM, VFL, fast connector, -22 dBm"
                                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white"
                                />
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                      <button
                        type="submit"
                        className="w-full bg-slate-900 hover:bg-slate-800 text-white font-semibold py-2 rounded-lg"
                      >
                        + Tambahkan Soal Esay ke Quiz Ini
                      </button>
                    </form>
                  )}
                </div>
              )}
            </>
          )}

          {/* -------------------- WORKSPACE 5: TUGAS STUDI KASUS -------------------- */}
          {activeQuizPackage.category === "Tugas" && (
            <>
              {(workspaceTab === "all" ||
                workspaceTab === "form" ||
                workspaceTab === "builder") && (
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                  {(workspaceTab === "all" || workspaceTab === "form") && (
                    <form
                      onSubmit={handleSaveTaskForm}
                      className={`${
                        workspaceTab === "form" ? "xl:col-span-12" : "xl:col-span-7"
                      } space-y-4 min-w-0`}
                    >
                      <RespondentIdentityPicker
                        idPrefix="task"
                        accentColor="amber"
                        value={taskRespondent}
                        onChange={setTaskRespondent}
                        enrollments={enrollments}
                        selectedModuleId={selectedModuleId}
                        getPlacementName={getPlacementName}
                        getCompanyName={getCompanyName}
                      />

                      <SameLinkRemedialControl
                        category="Tugas"
                        moduleId={selectedModuleId}
                        quizPackageId={activeQuizPackage.id}
                        passingGrade={activeQuizPackage.passingGrade}
                        respondent={taskRespondent}
                        enrollments={enrollments}
                        submissions={assessmentSubmissions}
                        value={taskRemedial}
                        onChange={setTaskRemedial}
                      />

                      {pkgTasks.length > 1 && (
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            Pilih Tugas Studi Kasus pada Quiz Ini:
                          </label>
                          <select
                            value={activeCaseTask?.id || ""}
                            onChange={(e) => setSelectedTaskId(Number(e.target.value))}
                            className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold bg-white"
                          >
                            {pkgTasks.map((t, idx) => (
                              <option key={t.id} value={t.id}>
                                Tugas #{idx + 1}: {t.title}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {!activeCaseTask ? (
                        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                          Belum ada tugas studi kasus pada Quiz ini. Gunakan{" "}
                          <strong>Form Builder Tugas Studi Kasus (Trainer)</strong> untuk
                          menambahkan instruksi tugas &amp; deliverables.
                        </div>
                      ) : (
                        <>
                          <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <span className="text-xs font-bold uppercase text-amber-800">
                                  Instruksi Tugas Lapangan / Studi Kasus
                                </span>
                                <h2 className="text-base font-bold text-slate-900 mt-0.5">
                                  {activeCaseTask.title}
                                </h2>
                              </div>
                              <button
                                type="button"
                                onClick={() => deleteCaseTask(activeCaseTask.id)}
                                className="p-1.5 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-rose-600 shrink-0"
                                title="Hapus Tugas Ini"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <p className="text-xs text-slate-700">
                              {activeCaseTask.scenario}
                            </p>
                            <div className="pt-1">
                              <div className="text-xs font-bold text-slate-800 mb-1">
                                Deliverables Wajib:
                              </div>
                              <ul className="list-disc list-inside text-xs text-slate-700 space-y-1">
                                {activeCaseTask.deliverables.map((d, i) => (
                                  <li key={i}>{d}</li>
                                ))}
                              </ul>
                            </div>
                          </div>

                          <div className="space-y-2.5">
                            <MaterialFileDropzone
                              mode="quiz_attachment"
                              compact
                              currentUrl={taskUrl}
                              onUploaded={(info) => setTaskUrl(info.url)}
                            />
                            <div>
                              <div className="flex items-center justify-between gap-2 mb-1">
                                <label className="block text-xs font-bold text-slate-700 uppercase">
                                  Tautan Dokumen / Eviden Pengumpulan Tugas
                                </label>
                                {taskUrl.trim() && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPreviewTaskResource({
                                        url: taskUrl.trim(),
                                        title: `Lampiran Tugas — ${activeCaseTask.title}`,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:underline"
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
                                required
                                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                              />
                            </div>
                          </div>

                          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1">
                                  Nilai Tugas Praktik (0 - 100)
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  max={100}
                                  value={taskScoreInput}
                                  onChange={(e) =>
                                    setTaskScoreInput(Number(e.target.value))
                                  }
                                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-base font-extrabold bg-white"
                                  required
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1">
                                  Catatan Feedback Trainer
                                </label>
                                <input
                                  type="text"
                                  value={taskFeedbackInput}
                                  onChange={(e) => setTaskFeedbackInput(e.target.value)}
                                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white"
                                />
                              </div>
                            </div>
                            <button
                              type="submit"
                              className="w-full bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold py-2.5 rounded-xl shadow-sm transition inline-flex items-center justify-center gap-2"
                            >
                              <Send className="w-3.5 h-3.5" />
                              <span>Submit Form Tugas &amp; Catat Data Pengisi</span>
                            </button>
                          </div>

                          {taskBanner && (
                            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                <span>{taskBanner}</span>
                              </div>
                              {lastTaskSubmission && (
                                <button
                                  type="button"
                                  onClick={() => setInspectedSubmission(lastTaskSubmission)}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-amber-200 text-slate-800 font-bold text-[11px] transition"
                                >
                                  <Eye className="w-3 h-3 text-amber-600" />
                                  <span>Lihat Detail Tugas</span>
                                </button>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </form>
                  )}

                  {(workspaceTab === "all" || workspaceTab === "builder") && (
                    <form
                      id="kelola-soal-builder-anchor"
                      onSubmit={handleCreateTask}
                      className={`${
                        workspaceTab === "builder" ? "xl:col-span-12" : "xl:col-span-5"
                      } bg-slate-50 p-4 sm:p-5 rounded-xl border border-slate-200 space-y-3 text-xs h-fit`}
                    >
                      <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                        <Plus className="w-3.5 h-3.5 text-amber-600" />
                        Form Builder Tugas Studi Kasus (Tabel Input Trainer)
                      </h2>
                      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                        <table className="w-full text-left border-collapse text-xs">
                          <tbody className="divide-y divide-slate-100">
                            <tr>
                              <th className="py-2.5 px-3 bg-slate-50/80 text-slate-700 font-semibold w-36">
                                Judul Tugas Praktik
                              </th>
                              <td className="py-2 px-3">
                                <input
                                  type="text"
                                  value={newTaskTitle}
                                  onChange={(e) => setNewTaskTitle(e.target.value)}
                                  placeholder="Contoh: Praktik Uji Redaman & Eviden Geotagging"
                                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white"
                                  required
                                />
                              </td>
                            </tr>
                            <tr>
                              <th className="py-2.5 px-3 bg-slate-50/80 text-slate-700 font-semibold align-top">
                                Skenario &amp; Instruksi
                              </th>
                              <td className="py-2 px-3">
                                <textarea
                                  rows={3}
                                  value={newTaskScenario}
                                  onChange={(e) => setNewTaskScenario(e.target.value)}
                                  placeholder="Jelaskan tugas lapangan/studi kasus..."
                                  className="w-full rounded-lg border border-slate-200 p-2 bg-white"
                                  required
                                />
                              </td>
                            </tr>
                            <tr>
                              <th className="py-2.5 px-3 bg-slate-50/80 text-slate-700 font-semibold align-top">
                                Deliverables Wajib
                              </th>
                              <td className="py-2 px-3">
                                <textarea
                                  rows={3}
                                  value={newTaskDeliverablesInput}
                                  onChange={(e) =>
                                    setNewTaskDeliverablesInput(e.target.value)
                                  }
                                  className="w-full rounded-lg border border-slate-200 p-2 bg-white"
                                />
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                      <button
                        type="submit"
                        className="w-full bg-slate-900 hover:bg-slate-800 text-white font-semibold py-2 rounded-lg"
                      >
                        + Tambahkan Tugas ke Quiz Ini
                      </button>
                    </form>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* =====================================================================
          MODAL ATUR MODUL TERKAIT & DETAIL QUIZ
         ===================================================================== */}
      {editingModulesPkg && (
        <div
          className="fixed inset-0 z-[55] bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingModulesPkg(null);
          }}
        >
          <form
            onSubmit={handleSaveEditedModules}
            className="bg-white rounded-2xl max-w-xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl border border-slate-200 text-xs"
          >
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-blue-300">
                  Pengaturan Modul Terkait
                </div>
                <h3 className="text-sm sm:text-base font-extrabold mt-0.5">
                  Tentukan Modul Terkait untuk Quiz Ini
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingModulesPkg(null)}
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-bold"
              >
                Tutup
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Judul Quiz</label>
                <input
                  type="text"
                  value={draftEditTitle}
                  onChange={(e) => setDraftEditTitle(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 font-semibold bg-white"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Durasi (Menit)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={180}
                    value={draftEditMinutes}
                    onChange={(e) => setDraftEditMinutes(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-bold bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">KKM (%)</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={draftEditKkm}
                    onChange={(e) => setDraftEditKkm(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-bold bg-white"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-slate-700 uppercase text-[11px]">
                    Pilih Modul Terkait (Min. 1 Modul):
                  </label>
                  <span className="text-[11px] font-bold text-blue-700">
                    {draftLinkedModIds.length} Modul Terpilih
                  </span>
                </div>
                <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                  {modules.map((m) => {
                    const checked = draftLinkedModIds.includes(m.id);
                    return (
                      <label
                        key={m.id}
                        className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition ${
                          checked
                            ? "bg-blue-50 border-blue-200"
                            : "bg-slate-50 border-slate-200 hover:bg-white"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            toggleLinkedModInList(
                              draftLinkedModIds,
                              setDraftLinkedModIds,
                              m.id
                            )
                          }
                          className="mt-0.5"
                        />
                        <div className="min-w-0">
                          <span className="font-mono text-[10px] font-black text-blue-700 mr-1.5">
                            {m.moduleCode}
                          </span>
                          <span className="font-semibold text-slate-900">
                            {m.moduleTitle}
                          </span>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setEditingModulesPkg(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 font-bold"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold shadow-sm"
              >
                Simpan Modul Terkait
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL INSPEKSI RINCIAN JAWABAN & LETAK KESALAHAN PENGISI */}
      <SubmissionDetailModal
        submission={inspectedSubmission}
        modules={modules}
        mcQuestions={mcQuestions}
        quizPackage={activeQuizPackage}
        passingGradeOverride={activeQuizPackage.passingGrade}
        detailSoalHref={detailSoalHref}
        onClose={() => setInspectedSubmission(null)}
      />

      <InAppResourceModal
        resource={previewTaskResource}
        userId={currentUser?.id}
        onClose={() => setPreviewTaskResource(null)}
      />
    </div>
  );
}

