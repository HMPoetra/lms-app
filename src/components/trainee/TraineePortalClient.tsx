"use client";

import {
  ArrowRight,
  Award,
  BookOpen,
  Briefcase,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Clock,
  FileText,
  Gamepad2,
  Grid3X3,
  Hourglass,
  Layers,
  ListChecks,
  Lock,
  MapPin,
  Play,
  Plus,
  Presentation,
  Search,
  ShieldCheck,
  SquarePen,
  TrendingUp,
  User,
  UserCheck,
  Users,
  Video,
  Volume2,
  Wrench,
  X,
} from "lucide-react";
import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import {
  formatOptionalMinutes,
  getScheduleSyllabusComponents,
  matchUserAgainstInvitationRule,
} from "@/lib/lms-audience";
import { resolveModuleApprovalStatus } from "@/lib/lms-approval";
import { FutureLeaderTraineeSection } from "@/components/trainee/FutureLeaderTraineeSection";
import type {
  TraineeKindChartDatum,
  TraineeModuleCompareDatum,
  TraineeScoreChartDatum,
} from "@/components/trainee/TraineeOverviewCharts";

const TraineeOverviewCharts = dynamic(
  () =>
    import("@/components/trainee/TraineeOverviewCharts").then(
      (m) => m.TraineeOverviewCharts
    ),
  {
    ssr: false,
    loading: () => (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5">
          <DataLoading variant="chart" heightClass="h-[284px]" label="Memuat ringkasan jenis modul..." />
        </div>
        <div className="lg:col-span-7">
          <DataLoading variant="chart" heightClass="h-[284px]" label="Memuat progres evaluasi..." />
        </div>
      </div>
    ),
  }
);
import { useFeedback } from "@/context/FeedbackContext";
import { DataLoading, dispatchNavigationStart } from "@/components/loading";
import { StaggerContainer, StaggerItem } from "@/components/motion/MotionPrimitives";
import {
  buildTraineeModuleTranscript,
  buildUnifiedModuleQueue,
  getGradeLetterAndPredicate,
  getQueueSubtypeLabel,
  getQueueVisualKind,
  isUnifiedQueueItemCompleted,
  ModuleMaterial,
  QUEUE_VISUAL_KIND_STYLES,
  UnifiedModuleQueueItem,
  useLMS,
  UserTrainingEnrollment,
} from "@/context/LMSContext";
import {
  buildTraineeLessonHref,
  buildTraineePortalHref,
  computeTraineeQueueLockMap,
} from "@/lib/trainee-queue-locks";
import { ModalPortal } from "@/components/ui/ModalPortal";

export type TraineePortalSection = "dashboard" | "learn" | "grades";
type QueueFilter = "all" | "material" | "quiz" | "games" | "exam";

function getMaterialTypeIcon(contentType: ModuleMaterial["contentType"]) {
  switch (contentType) {
    case "Video":
      return Video;
    case "Audio":
      return Volume2;
    case "PDF":
      return FileText;
    case "Slide":
      return Presentation;
    case "Text":
      return BookOpen;
    case "Praktik":
      return Wrench;
    case "Checkpoint":
      return CheckCircle2;
    case "Kelas Online":
    case "Virtual Meeting":
      return Video;
    case "Quiz":
      return Gamepad2;
    case "Exam":
      return ClipboardList;
  }
}

function formatDurationId(totalMinutes: number): string {
  const mins = Math.max(0, Math.round(totalMinutes));
  if (mins === 0) return "0 menit";
  if (mins < 60) return `${mins} menit`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h} jam ${m} mnt` : `${h} jam`;
}

function TraineeUrlParamsSync({
  onParamsSync,
}: {
  onParamsSync: (params: {
    legacyTab: string | null;
    enrollmentId: number | null;
    previewParam: string;
    filterParam: string | null;
  }) => void;
}) {
  const searchParams = useSearchParams();
  const legacyTab = searchParams.get("tab");
  const enrRaw = searchParams.get("enrollment");
  const previewParam = searchParams.get("preview") || "";
  const filterParam = searchParams.get("filter");

  useEffect(() => {
    const parsedEnr = enrRaw ? Number(enrRaw) : NaN;
    onParamsSync({
      legacyTab,
      enrollmentId: Number.isFinite(parsedEnr) && parsedEnr > 0 ? parsedEnr : null,
      previewParam,
      filterParam,
    });
  }, [legacyTab, enrRaw, previewParam, filterParam, onParamsSync]);

  return null;
}

export function TraineePortalClient({
  section,
}: {
  section: TraineePortalSection;
}) {
  const router = useRouter();
  const { notify } = useFeedback();
  const {
    currentUser,
    users,
    modules,
    materials,
    schedules,
    quizPackages,
    enrollments,
    tieredPrograms,
    jobPositions,
    jobLevels,
    moduleWeights,
    moduleEnabledCategories,
    assessmentSubmissions,
    learningAssignments,
    materialProgressLogs,
    getQuizPackagesForModule,
    getModuleActiveCategories,
    evaluateEnrollmentEligibility,
    getMaterialLockState,
    getPlacementName,
    getUserName,
    selfEnrollInModule,
  } = useLMS();

  const [queueFilter, setQueueFilter] = useState<QueueFilter>("all");
  const [previewTraineeId, setPreviewTraineeId] = useState<string>("");
  const [selectedEnrollmentId, setSelectedEnrollmentId] = useState<number | null>(null);
  const [selectedTranscriptEnrollmentId, setSelectedTranscriptEnrollmentId] = useState<
    number | null
  >(null);
  const [modulePickerOpen, setModulePickerOpen] = useState<boolean>(false);
  const [catalogOpen, setCatalogOpen] = useState<boolean>(false);
  const [catalogSearch, setCatalogSearch] = useState<string>("");
  const modulePickerRef = useRef<HTMLDivElement | null>(null);

  // Reactively keep URL query params & legacy ?tab=learn / ?tab=grades redirects in sync with Next.js Router
  const handleUrlParamsSync = useCallback(
    ({
      legacyTab,
      enrollmentId,
      previewParam,
      filterParam,
    }: {
      legacyTab: string | null;
      enrollmentId: number | null;
      previewParam: string;
      filterParam: string | null;
    }) => {
      if (section === "dashboard") {
        if (legacyTab === "learn" || legacyTab === "quiz") {
          router.replace(
            buildTraineePortalHref({
              section: "learn",
              enrollmentId,
              previewTraineeId: previewParam || undefined,
              filter: filterParam || undefined,
            })
          );
          return;
        }
        if (legacyTab === "grades" || legacyTab === "transcript") {
          router.replace(
            buildTraineePortalHref({
              section: "grades",
              previewTraineeId: previewParam || undefined,
            })
          );
          return;
        }
      }

      if (previewParam) {
        setPreviewTraineeId(previewParam);
      }
      if (enrollmentId) {
        setSelectedEnrollmentId(enrollmentId);
      }
      if (
        filterParam === "all" ||
        filterParam === "material" ||
        filterParam === "quiz" ||
        filterParam === "games" ||
        filterParam === "exam"
      ) {
        setQueueFilter(filterParam);
      } else if (section === "learn") {
        setQueueFilter("all");
      }
    },
    [section, router]
  );

  useEffect(() => {
    if (section === "grades") {
      setSelectedTranscriptEnrollmentId(null);
    }
    setModulePickerOpen(false);
  }, [section]);

  useEffect(() => {
    if (!modulePickerOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setModulePickerOpen(false);
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (typeof window !== "undefined" && window.innerWidth < 640) return;
      if (modulePickerRef.current && !modulePickerRef.current.contains(e.target as Node)) {
        setModulePickerOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [modulePickerOpen]);

  const traineeUsers = useMemo(
    () => users.filter((u) => u.role === "trainee" && u.isActive),
    [users]
  );

  const activeTrainee = useMemo(() => {
    if (currentUser.role === "trainee") return currentUser;
    if (previewTraineeId) {
      return (
        traineeUsers.find((u) => u.id === previewTraineeId) ||
        traineeUsers[0] ||
        currentUser
      );
    }
    return traineeUsers[0] || currentUser;
  }, [currentUser, previewTraineeId, traineeUsers]);

  const activePreviewParam =
    currentUser.role === "kepala_admin" && activeTrainee.id !== currentUser.id
      ? activeTrainee.id
      : undefined;

  const myEnrollments = useMemo(
    () =>
      enrollments.filter(
        (e) => e.traineeId === activeTrainee.id && e.status !== "Cancelled"
      ),
    [enrollments, activeTrainee]
  );

  const transcriptSummary = useMemo(
    () =>
      buildTraineeModuleTranscript({
        enrollments: myEnrollments,
        modules,
        materials,
        quizPackages,
        moduleWeights,
        moduleEnabledCategories,
        submissions: assessmentSubmissions,
        schedules,
      }),
    [
      myEnrollments,
      modules,
      materials,
      quizPackages,
      moduleWeights,
      moduleEnabledCategories,
      assessmentSubmissions,
      schedules,
    ]
  );

  const switchableEnrollments = myEnrollments;

  const activeEnrollment: UserTrainingEnrollment | null = useMemo(() => {
    if (switchableEnrollments.length === 0) return null;
    if (selectedEnrollmentId) {
      const found = switchableEnrollments.find((e) => e.id === selectedEnrollmentId);
      if (found) return found;
    }
    return switchableEnrollments[0];
  }, [switchableEnrollments, selectedEnrollmentId]);

  const approvedModules = useMemo(
    () =>
      modules.filter((m) => {
        if (resolveModuleApprovalStatus(m) !== "Approved") return false;
        if (m.invitedAudience?.mode === "targeted") {
          return matchUserAgainstInvitationRule(
            activeTrainee,
            m.invitedAudience,
            jobPositions
          ).matched;
        }
        return true;
      }),
    [modules, activeTrainee, jobPositions]
  );

  const unjoinedApprovedModules = useMemo(
    () =>
      approvedModules.filter(
        (m) => !switchableEnrollments.some((e) => e.moduleId === m.id)
      ),
    [approvedModules, switchableEnrollments]
  );

  const handleJoinOrOpenFutureLeaderModule = useCallback(
    (moduleId: number) => {
      const existing = switchableEnrollments.find((e) => e.moduleId === moduleId);
      if (existing) {
        const href = buildTraineePortalHref({
          section: "learn",
          enrollmentId: existing.id,
          previewTraineeId: activePreviewParam,
        });
        dispatchNavigationStart(href);
        router.push(href);
        return;
      }
      const res = selfEnrollInModule(moduleId, activeTrainee.id);
      if (res.ok && res.data) {
        const href = buildTraineePortalHref({
          section: "learn",
          enrollmentId: res.data.id,
          previewTraineeId: activePreviewParam,
        });
        dispatchNavigationStart(href);
        router.push(href);
      }
    },
    [
      switchableEnrollments,
      activePreviewParam,
      router,
      selfEnrollInModule,
      activeTrainee.id,
    ]
  );

  const enrollmentProgressMap = useMemo(() => {
    const map = new Map<
      number,
      { completed: number; total: number; percent: number; isWorked: boolean }
    >();
    myEnrollments.forEach((enr) => {
      const pkgs = getQuizPackagesForModule(enr.moduleId);
      const q = buildUnifiedModuleQueue({
        moduleId: enr.moduleId,
        materials,
        quizPackages: pkgs,
      });
      const subs = assessmentSubmissions.filter(
        (s) =>
          s.enrollmentId === enr.id ||
          (s.moduleId === enr.moduleId &&
            s.participantName.toLowerCase() === enr.fullName.toLowerCase())
      );
      const doneCount = q.filter((it) =>
        isUnifiedQueueItemCompleted({
          item: it,
          completedMaterialIds: enr.completedMaterialIds || [],
          submissions: subs,
          enrollment: enr,
        })
      ).length;
      const pct = q.length > 0 ? Math.round((doneCount / q.length) * 100) : 0;
      const isWorked = transcriptSummary.workedEntries.some(
        (w) => w.enrollment.id === enr.id
      );
      map.set(enr.id, { completed: doneCount, total: q.length, percent: pct, isWorked });
    });
    return map;
  }, [
    myEnrollments,
    getQuizPackagesForModule,
    materials,
    assessmentSubmissions,
    transcriptSummary.workedEntries,
  ]);

  const activeModule = useMemo(
    () =>
      activeEnrollment
        ? modules.find((m) => m.id === activeEnrollment.moduleId) || null
        : null,
    [activeEnrollment, modules]
  );

  const moduleMaterials = useMemo(() => {
    if (!activeModule) return [];
    return materials
      .filter((m) => m.moduleId === activeModule.id)
      .sort((a, b) => a.sequenceOrder - b.sequenceOrder);
  }, [activeModule, materials]);

  const completedIds = useMemo(
    () => activeEnrollment?.completedMaterialIds || [],
    [activeEnrollment]
  );

  const moduleQuizPackages = useMemo(
    () => (activeModule ? getQuizPackagesForModule(activeModule.id) : []),
    [activeModule, getQuizPackagesForModule]
  );

  const mySubmissions = useMemo(() => {
    if (!activeEnrollment) return [];
    return assessmentSubmissions.filter(
      (s) =>
        s.enrollmentId === activeEnrollment.id ||
        (s.moduleId === activeEnrollment.moduleId &&
          s.participantName.toLowerCase() === activeEnrollment.fullName.toLowerCase())
    );
  }, [assessmentSubmissions, activeEnrollment]);

  const unifiedQueue: UnifiedModuleQueueItem[] = useMemo(() => {
    if (!activeModule) return [];
    return buildUnifiedModuleQueue({
      moduleId: activeModule.id,
      materials,
      quizPackages: moduleQuizPackages,
    });
  }, [activeModule, materials, moduleQuizPackages]);

  const queueLockMap = useMemo(
    () =>
      computeTraineeQueueLockMap({
        unifiedQueue,
        enrollment: activeEnrollment,
        activeModule,
        moduleMaterials,
        completedIds,
        submissions: mySubmissions,
        getMaterialLockState,
      }),
    [
      unifiedQueue,
      activeEnrollment,
      activeModule,
      moduleMaterials,
      completedIds,
      mySubmissions,
      getMaterialLockState,
    ]
  );

  const isQueueItemDone = (item: UnifiedModuleQueueItem): boolean =>
    isUnifiedQueueItemCompleted({
      item,
      completedMaterialIds: completedIds,
      submissions: mySubmissions,
      enrollment: activeEnrollment,
    });

  const totalQueueCount = unifiedQueue.length;
  const completedQueueCount = unifiedQueue.filter((it) => isQueueItemDone(it)).length;
  const lockedQueueCount = unifiedQueue.filter((it) => !isQueueItemDone(it) && Boolean(queueLockMap.get(it.key)?.locked)).length;
  const inProgressQueueCount = Math.max(0, totalQueueCount - completedQueueCount - lockedQueueCount);
  const remainingQueueCount = Math.max(0, totalQueueCount - completedQueueCount);
  const progressPercent =
    totalQueueCount > 0 ? Math.round((completedQueueCount / totalQueueCount) * 100) : 0;

  const myAssignments = useMemo(() => {
    return (learningAssignments || [])
      .filter((a) => a.userId === activeTrainee.id)
      .sort((a, b) => a.sequenceOrder - b.sequenceOrder);
  }, [learningAssignments, activeTrainee.id]);

  const activeAssignment = useMemo(() => {
    if (!activeModule) return null;
    return myAssignments.find((a) => a.moduleId === activeModule.id) || null;
  }, [myAssignments, activeModule]);

  const recentProgressLogs = useMemo(() => {
    const logs = (materialProgressLogs || []).filter(
      (log) =>
        log.userId === activeTrainee.id &&
        (!activeModule || log.moduleId === activeModule.id)
    );
    return [...logs].sort((a, b) => b.id - a.id).slice(0, 6);
  }, [materialProgressLogs, activeTrainee.id, activeModule]);

  const remainingMinutes = unifiedQueue
    .filter((it) => !isQueueItemDone(it))
    .reduce((sum, it) => sum + Number(it.estimatedMinutes || 0), 0);

  const nextActionableItem = useMemo(() => {
    return (
      unifiedQueue.find(
        (it) => !isQueueItemDone(it) && !queueLockMap.get(it.key)?.locked
      ) || null
    );
  }, [unifiedQueue, completedIds, mySubmissions, activeEnrollment, queueLockMap]);

  const pendingReviewCount = useMemo(
    () => mySubmissions.filter((s) => s.reviewStatus === "pending_review").length,
    [mySubmissions]
  );

  const kindBreakdown = useMemo(() => {
    const defs = [
      {
        id: "material" as const,
        label: "Materi",
        Icon: BookOpen,
        tone: "text-sky-700 bg-sky-50 border-sky-200/80",
        bar: "bg-sky-500",
      },
      {
        id: "quiz" as const,
        label: "Kuis",
        Icon: ListChecks,
        tone: "text-violet-700 bg-violet-50 border-violet-200/80",
        bar: "bg-violet-500",
      },
      {
        id: "games" as const,
        label: "Games",
        Icon: Gamepad2,
        tone: "text-orange-700 bg-orange-50 border-orange-200/80",
        bar: "bg-orange-500",
      },
      {
        id: "exam" as const,
        label: "Ujian Akhir",
        Icon: ShieldCheck,
        tone: "text-rose-700 bg-rose-50 border-rose-200/80",
        bar: "bg-rose-500",
      },
    ];
    return defs
      .map((def) => {
        const items = unifiedQueue.filter((i) => getQueueVisualKind(i) === def.id);
        const done = items.filter((i) => isQueueItemDone(i)).length;
        return {
          ...def,
          total: items.length,
          done,
          pct: items.length > 0 ? Math.round((done / items.length) * 100) : 0,
        };
      })
      .filter((entry) => entry.total > 0);
  }, [unifiedQueue, completedIds, mySubmissions, activeEnrollment]);

  const virtualMeetingItems = useMemo(
    () =>
      unifiedQueue.filter(
        (it) => it.material?.contentType === "Kelas Online" || it.material?.contentType === "Virtual Meeting"
      ),
    [unifiedQueue]
  );

  const activeModuleCategories = useMemo(
    () => (activeModule ? getModuleActiveCategories(activeModule.id) : []),
    [activeModule, getModuleActiveCategories]
  );

  const activeModuleWeights = activeModule ? moduleWeights[activeModule.id] : undefined;

  const filteredQueue = useMemo(() => {
    if (queueFilter === "all") return unifiedQueue;
    return unifiedQueue.filter((item) => getQueueVisualKind(item) === queueFilter);
  }, [unifiedQueue, queueFilter]);

  const linkedBatchSchedule = useMemo(() => {
    if (!activeEnrollment) return null;
    return (
      (activeEnrollment.scheduleId
        ? schedules.find((s) => s.id === activeEnrollment.scheduleId)
        : undefined) ||
      schedules.find((s) =>
        (s.participantEnrollmentIds || []).includes(activeEnrollment.id)
      ) ||
      null
    );
  }, [activeEnrollment, schedules]);

  const eligibility = useMemo(
    () => (activeEnrollment ? evaluateEnrollmentEligibility(activeEnrollment.id) : null),
    [activeEnrollment, evaluateEnrollmentEligibility]
  );

  const canPrintCertificate = Boolean(
    activeEnrollment &&
      activeEnrollment.certificateStatus !== "revoked" &&
      eligibility?.isEligibleForCertificate
  );

  const hasSelectedTranscriptRoom = Boolean(
    selectedTranscriptEnrollmentId !== null &&
      switchableEnrollments.some((e) => e.id === selectedTranscriptEnrollmentId)
  );

  const isWaitingForRoomSelection =
    section === "grades" && switchableEnrollments.length > 0 && !hasSelectedTranscriptRoom;

  const handlePickLearningRoom = (nextId: number) => {
    setSelectedEnrollmentId(nextId);
    setSelectedTranscriptEnrollmentId(nextId);
    setQueueFilter("all");
    setModulePickerOpen(false);
    const chosen = switchableEnrollments.find((en) => en.id === nextId);
    const chosenMod = chosen ? modules.find((m) => m.id === chosen.moduleId) : null;
    if (chosenMod) {
      notify({
        type: "success",
        title: "Portal Peserta",
        message: `Ruang belajar dipilih: ${chosenMod.moduleTitle}.`,
        category: "Pembelajaran",
      });
    }
    if (section !== "grades") {
      const nextHref = buildTraineePortalHref({
        section,
        enrollmentId: nextId,
        previewTraineeId: activePreviewParam,
      });
      router.replace(nextHref, { scroll: false });
    }
  };

  const handleFilterChange = (nextFilter: QueueFilter) => {
    setQueueFilter(nextFilter);
    const nextHref = buildTraineePortalHref({
      section: "learn",
      enrollmentId: activeEnrollment?.id,
      previewTraineeId: activePreviewParam,
      filter: nextFilter,
    });
    router.replace(nextHref, { scroll: false });
  };

  const learnPageHref = buildTraineePortalHref({
    section: "learn",
    enrollmentId: activeEnrollment?.id,
    previewTraineeId: activePreviewParam,
  });

  const gradesPageHref = buildTraineePortalHref({
    section: "grades",
    previewTraineeId: activePreviewParam,
  });

  const overviewScoreChartData: TraineeScoreChartDatum[] = useMemo(() => {
    if (!activeEnrollment || !activeModule) return [];
    const shortMap: Record<string, string> = {
      "Pilihan Ganda": "PG",
      Esay: "Esai",
      Tugas: "Tugas",
      "Teka Teki Silang": "TTS",
      Games: "Games",
    };
    const rows: TraineeScoreChartDatum[] = activeModuleCategories.map((cat) => {
      const score = Number(activeEnrollment.quizScores?.[cat] ?? 0);
      const catSubs = mySubmissions.filter((s) => !s.isExam && s.category === cat);
      const latestSub = [...catSubs].sort((a, b) => b.id - a.id)[0];
      const isPending = latestSub?.reviewStatus === "pending_review";
      const hasAttempt = catSubs.length > 0 || score > 0;
      const status: TraineeScoreChartDatum["status"] = isPending
        ? "pending"
        : !hasAttempt
          ? "unattempted"
          : score >= activeModule.passingGrade
            ? "passed"
            : "below";
      return {
        key: `cat-${cat}`,
        shortLabel: shortMap[cat] || cat,
        fullLabel: cat === "Esay" ? "Esai" : cat,
        score: hasAttempt ? score : 0,
        status,
        weight: Number(activeModuleWeights?.[cat] ?? 0),
      };
    });

    if (unifiedQueue.some((it) => it.kind === "exam")) {
      const examScore = activeEnrollment.finalExamScore;
      rows.push({
        key: "final-exam",
        shortLabel: "Ujian",
        fullLabel: "Ujian Akhir",
        score: examScore !== undefined ? Number(examScore) : 0,
        status:
          examScore === undefined
            ? "unattempted"
            : activeEnrollment.finalExamPassed
              ? "passed"
              : "below",
      });
    }
    return rows;
  }, [
    activeEnrollment,
    activeModule,
    activeModuleCategories,
    activeModuleWeights,
    mySubmissions,
    unifiedQueue,
  ]);

  const overviewKindChartData: TraineeKindChartDatum[] = useMemo(() => {
    const colorMap: Record<string, string> = {
      material: "#0EA5E9",
      quiz: "#8B5CF6",
      games: "#F97316",
      exam: "#F43F5E",
    };
    return kindBreakdown.map((k) => ({
      id: k.id,
      label: k.label === "Ujian Akhir" ? "Ujian" : k.label,
      done: k.done,
      total: k.total,
      percent: k.pct,
      color: colorMap[k.id] || "#2563EB",
    }));
  }, [kindBreakdown]);

  const overviewModuleCompareData: TraineeModuleCompareDatum[] = useMemo(() => {
    return switchableEnrollments.map((enr) => {
      const mod = modules.find((m) => m.id === enr.moduleId);
      const prog = enrollmentProgressMap.get(enr.id);
      return {
        code: mod?.moduleCode || `MOD-${enr.moduleId}`,
        title: mod?.moduleTitle || `Modul #${enr.moduleId}`,
        progress: prog?.percent ?? 0,
        grade: Number(enr.finalGrade || 0),
      };
    });
  }, [switchableEnrollments, modules, enrollmentProgressMap]);

  return (
    <div className="space-y-5 sm:space-y-6">
      <Suspense fallback={null}>
        <TraineeUrlParamsSync onParamsSync={handleUrlParamsSync} />
      </Suspense>
      {/* Charts right above Ruang Belajar Aktif (Beranda) */}
      {section === "dashboard" && activeEnrollment && activeModule && (
        <TraineeOverviewCharts
          moduleCode={activeModule.moduleCode}
          passingGrade={activeModule.passingGrade}
          completedCount={completedQueueCount}
          pendingReviewCount={pendingReviewCount}
          totalCount={totalQueueCount}
          progressPercent={progressPercent}
          scoreData={overviewScoreChartData}
          kindData={overviewKindChartData}
          moduleCompareData={overviewModuleCompareData}
        />
      )}

      {/* Active Learning Context Switcher (Mobile-Safe Custom Picker) */}
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-900 whitespace-nowrap">
              <Layers className="w-4 h-4 text-blue-600 shrink-0" />
              <span>Ruang Belajar Aktif</span>
            </span>
            <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-slate-700 tabular-nums whitespace-nowrap">
              {switchableEnrollments.length} Diikuti
            </span>
            {activeEnrollment && !isWaitingForRoomSelection && (
              <span
                className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border tabular-nums whitespace-nowrap ${
                  activeEnrollment.status === "Completed"
                    ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                    : "bg-blue-50 border-blue-200 text-blue-700"
                }`}
              >
                {completedQueueCount}/{totalQueueCount} selesai ({progressPercent}%)
              </span>
            )}
          </div>

          {currentUser.role === "kepala_admin" && (
            <div className="w-full sm:w-auto flex items-center gap-2 rounded-xl bg-slate-50 border border-slate-200 px-3 py-1.5">
              <UserCheck className="w-3.5 h-3.5 text-blue-600 shrink-0" />
              <span className="text-xs font-medium text-slate-600 shrink-0 whitespace-nowrap">
                Preview Peserta:
              </span>
              <select
                value={activeTrainee.id}
                onChange={(e) => {
                  setPreviewTraineeId(e.target.value);
                  setSelectedEnrollmentId(null);
                  setSelectedTranscriptEnrollmentId(null);
                  setModulePickerOpen(false);
                  setQueueFilter("all");
                }}
                className="flex-1 sm:flex-none min-w-0 sm:min-w-[140px] text-xs font-semibold bg-white border border-slate-200 rounded-lg px-2.5 py-1 text-slate-900 outline-none focus:border-blue-500"
              >
                {traineeUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
          {switchableEnrollments.length > 0 && activeEnrollment ? (
            <div ref={modulePickerRef} className="relative flex-1 min-w-0 w-full">
              <button
                type="button"
                role="combobox"
                aria-label="Pilih Ruang Belajar Aktif"
                aria-expanded={modulePickerOpen}
                aria-haspopup="listbox"
                onClick={() => setModulePickerOpen((v) => !v)}
                className={`w-full min-w-0 text-left flex items-center justify-between gap-2.5 rounded-xl border px-3.5 py-3 transition outline-none focus:ring-2 focus:ring-blue-600/20 ${
                  modulePickerOpen
                    ? "bg-white border-blue-600 ring-2 ring-blue-600/15"
                    : isWaitingForRoomSelection
                      ? "bg-blue-50/50 border-blue-400 hover:bg-blue-50/80"
                      : "bg-slate-50 border-slate-300 hover:bg-white hover:border-slate-400"
                }`}
              >
                {isWaitingForRoomSelection ? (
                  <span className="text-sm font-medium text-blue-800 line-clamp-1">
                    Pilih Ruang Belajar Aktif...
                  </span>
                ) : (
                  <div className="min-w-0 flex-1 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2">
                    {activeModule && (
                      <span className="self-start sm:self-auto font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 shrink-0 whitespace-nowrap">
                        {activeModule.moduleCode}
                      </span>
                    )}
                    <span className="text-sm font-semibold text-slate-900 leading-snug line-clamp-2 sm:truncate break-words">
                      {activeModule
                        ? activeModule.moduleTitle
                        : `Modul #${activeEnrollment.moduleId}`}
                    </span>
                  </div>
                )}
                <ChevronDown
                  className={`w-4 h-4 text-slate-500 shrink-0 transition-transform duration-150 ${
                    modulePickerOpen ? "rotate-180 text-blue-600" : ""
                  }`}
                />
              </button>

              {/* Desktop / Tablet inline wrapped popover */}
              {modulePickerOpen && (
                <div
                  role="listbox"
                  aria-label="Daftar Ruang Belajar Aktif"
                  className="hidden sm:block absolute left-0 right-0 top-full mt-2 z-40 max-h-80 overflow-y-auto rounded-2xl bg-white border border-slate-200 shadow-xl p-1.5 space-y-1"
                >
                  {switchableEnrollments.map((enr) => {
                    const mod = modules.find((m) => m.id === enr.moduleId);
                    const prog = enrollmentProgressMap.get(enr.id);
                    const pct = prog?.percent ?? 0;
                    const isPicked =
                      !isWaitingForRoomSelection && activeEnrollment.id === enr.id;
                    const statusText =
                      enr.status === "Completed"
                        ? "Selesai"
                        : prog?.isWorked
                          ? "Berjalan"
                          : "Belum Mulai";
                    return (
                      <button
                        key={enr.id}
                        type="button"
                        role="option"
                        aria-selected={isPicked}
                        onClick={() => handlePickLearningRoom(enr.id)}
                        className={`w-full text-left p-3 rounded-xl border transition flex items-start justify-between gap-3 ${
                          isPicked
                            ? "bg-blue-50 border-blue-300"
                            : "bg-white border-transparent hover:bg-slate-50 hover:border-slate-200"
                        }`}
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 whitespace-nowrap">
                              {mod?.moduleCode || `MOD-${enr.moduleId}`}
                            </span>
                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${
                                enr.status === "Completed"
                                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                  : prog?.isWorked
                                    ? "bg-blue-50 text-blue-700 border border-blue-200"
                                    : "bg-slate-100 text-slate-600"
                              }`}
                            >
                              {pct}% • {statusText}
                            </span>
                          </div>
                          <div className="text-sm font-semibold text-slate-900 leading-snug break-words">
                            {mod?.moduleTitle || `Modul #${enr.moduleId}`}
                          </div>
                        </div>
                        {isPicked && (
                          <span className="w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                            <Check className="w-3.5 h-3.5" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Mobile bottom-sheet picker */}
              {modulePickerOpen && (
                <div
                  className="sm:hidden fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-sm flex items-end"
                  onClick={() => setModulePickerOpen(false)}
                >
                  <div
                    role="listbox"
                    aria-label="Daftar Ruang Belajar Aktif"
                    onClick={(e) => e.stopPropagation()}
                    className="w-full max-w-full bg-white rounded-t-3xl border-t border-slate-200 shadow-2xl p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] max-h-[calc(100dvh-2rem)] flex flex-col gap-3"
                  >
                    <div className="w-10 h-1 rounded-full bg-slate-300 mx-auto shrink-0" />
                    <div className="flex items-center justify-between gap-2 px-1 shrink-0">
                      <div className="min-w-0">
                        <div className="text-base font-bold text-slate-900">
                          Pilih Ruang Belajar Aktif
                        </div>
                        <div className="text-xs text-slate-500">
                          {switchableEnrollments.length} modul diikuti
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setModulePickerOpen(false)}
                        aria-label="Tutup pilihan modul"
                        className="w-9 h-9 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="overflow-y-auto space-y-2 pr-0.5">
                      {switchableEnrollments.map((enr) => {
                        const mod = modules.find((m) => m.id === enr.moduleId);
                        const prog = enrollmentProgressMap.get(enr.id);
                        const pct = prog?.percent ?? 0;
                        const isPicked =
                          !isWaitingForRoomSelection && activeEnrollment.id === enr.id;
                        const statusText =
                          enr.status === "Completed"
                            ? "Selesai"
                            : prog?.isWorked
                              ? "Berjalan"
                              : "Belum Mulai";
                        return (
                          <button
                            key={enr.id}
                            type="button"
                            role="option"
                            aria-selected={isPicked}
                            onClick={() => handlePickLearningRoom(enr.id)}
                            className={`w-full text-left p-3.5 rounded-2xl border transition flex items-start justify-between gap-3 ${
                              isPicked
                                ? "bg-blue-50 border-blue-500 ring-1 ring-blue-500/20"
                                : "bg-slate-50/70 border-slate-200 active:bg-slate-100"
                            }`}
                          >
                            <div className="min-w-0 flex-1 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 whitespace-nowrap">
                                  {mod?.moduleCode || `MOD-${enr.moduleId}`}
                                </span>
                                <span
                                  className={`text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${
                                    enr.status === "Completed"
                                      ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                      : prog?.isWorked
                                        ? "bg-blue-100/80 text-blue-800"
                                        : "bg-slate-200/80 text-slate-700"
                                  }`}
                                >
                                  {pct}% • {statusText}
                                </span>
                              </div>
                              <div className="text-sm font-semibold text-slate-900 leading-snug break-words">
                                {mod?.moduleTitle || `Modul #${enr.moduleId}`}
                              </div>
                              {prog && (
                                <div className="pt-0.5 space-y-1">
                                  <div className="w-full h-1.5 rounded-full bg-slate-200/80 overflow-hidden">
                                    <div
                                      className={`h-full rounded-full ${
                                        enr.status === "Completed"
                                          ? "bg-emerald-500"
                                          : "bg-blue-600"
                                      }`}
                                      style={{ width: `${Math.min(100, pct)}%` }}
                                    />
                                  </div>
                                  <div className="text-xs text-slate-500 tabular-nums">
                                    {prog.completed}/{prog.total} pelajaran selesai
                                  </div>
                                </div>
                              )}
                            </div>
                            {isPicked && (
                              <span className="w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                                <Check className="w-3.5 h-3.5" />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex-1 text-sm text-slate-500 bg-slate-50 border border-dashed border-slate-300 rounded-xl px-3.5 py-3">
              Belum ada modul aktif. Ambil modul dari katalog untuk mulai belajar.
            </div>
          )}

          {activeEnrollment && section === "learn" && (
            <div className="shrink-0">
              <Link
                href={gradesPageHref}
                onClick={() => dispatchNavigationStart(gradesPageHref)}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-sm font-semibold transition whitespace-nowrap"
              >
                <FileText className="w-4 h-4 text-blue-600 shrink-0" />
                <span>Nilai &amp; Sertifikat</span>
              </Link>
            </div>
          )}

          {activeEnrollment && section === "grades" && hasSelectedTranscriptRoom && (
            <div className="shrink-0">
              {enrollmentProgressMap.get(activeEnrollment.id)?.isWorked ? (
                <Link
                  href={`/trainee-portal/transcript/${activeEnrollment.id}`}
                  onClick={() =>
                    dispatchNavigationStart(
                      `/trainee-portal/transcript/${activeEnrollment.id}`
                    )
                  }
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition whitespace-nowrap"
                >
                  <Award className="w-4 h-4 shrink-0" />
                  <span>Buka Dokumen</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </Link>
              ) : (
                <Link
                  href={learnPageHref}
                  onClick={() => dispatchNavigationStart(learnPageHref)}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition whitespace-nowrap"
                >
                  <BookOpen className="w-4 h-4 shrink-0" />
                  <span>Mulai Belajar</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </Link>
              )}
            </div>
          )}
        </div>
      </div>

      {!activeEnrollment || !activeModule ? (
        <div className="space-y-5">
          <div className="bg-white rounded-2xl p-8 sm:p-10 border border-slate-200 shadow-sm text-center space-y-3">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-center">
              <BookOpen className="w-6 h-6 text-slate-400" />
            </div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              {myAssignments.length === 0
                ? "Belum ada modul pembelajaran yang ditugaskan."
                : "Menyiapkan Modul Pembelajaran Anda"}
            </h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
              {myAssignments.length === 0
                ? "Admin atau Trainer belum menetapkan penugasan modul awal untuk akun Anda. Anda dapat menunggu penugasan atau memilih modul yang tersedia di katalog di bawah."
                : "Penugasan modul dari Admin telah tersedia. Buka modul pertama sesuai urutan penugasan di bawah untuk mulai belajar."}
            </p>
            {approvedModules.length > 0 && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setCatalogOpen(true)}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm transition"
                >
                  <Plus className="w-4 h-4" />
                  <span>Lihat Katalog Modul ({approvedModules.length})</span>
                </button>
              </div>
            )}
          </div>

          {myAssignments.length > 0 && (
            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-3">
              <h3 className="text-sm font-bold text-slate-900">
                Daftar Penugasan Pembelajaran ({myAssignments.length})
              </h3>
              <div className="space-y-2">
                {myAssignments.map((assign) => {
                  const mod = modules.find((m) => m.id === assign.moduleId);
                  if (!mod) return null;
                  return (
                    <div
                      key={assign.id}
                      className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="px-2 py-0.5 rounded-md bg-slate-900 text-white font-semibold tabular-nums">
                            Urutan #{assign.sequenceOrder}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 font-semibold capitalize">
                            Prioritas: {assign.priority}
                          </span>
                          {assign.startDate && (
                            <span className="text-slate-600">Mulai: {assign.startDate}</span>
                          )}
                          {assign.dueDate && (
                            <span className="text-amber-700 font-medium">Batas: {assign.dueDate}</span>
                          )}
                        </div>
                        <div className="text-sm font-bold text-slate-900 truncate">
                          {mod.moduleCode} • {mod.moduleTitle}
                        </div>
                        {assign.notes && (
                          <div className="text-xs text-slate-600">{assign.notes}</div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleJoinOrOpenFutureLeaderModule(mod.id)}
                        className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition shrink-0"
                      >
                        Buka Modul
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <FutureLeaderTraineeSection
            activeTrainee={activeTrainee}
            tieredPrograms={tieredPrograms}
            modules={modules}
            quizPackages={quizPackages}
            enrollments={myEnrollments}
            jobPositions={jobPositions}
            jobLevels={jobLevels}
            onJoinOrOpenModule={handleJoinOrOpenFutureLeaderModule}
          />
        </div>
      ) : (
        <>
          {/* PAGE 1: BERANDA (/trainee-portal) */}
          {section === "dashboard" && (() => {
            const gradeMeta = getGradeLetterAndPredicate(activeEnrollment.finalGrade);
            const totalReqCount = eligibility?.requirements.length ?? 0;
            const metReqCount = eligibility
              ? eligibility.requirements.filter((r) => r.met).length
              : 0;
            const hasExamInQueue = unifiedQueue.some((it) => it.kind === "exam");
            const nextItemHref = nextActionableItem
              ? buildTraineeLessonHref({
                  enrollmentId: activeEnrollment.id,
                  itemKey: nextActionableItem.key,
                  previewTraineeId: activePreviewParam,
                })
              : learnPageHref;
            const nextItemKind = nextActionableItem
              ? getQueueVisualKind(nextActionableItem)
              : null;
            const nextItemStyle = nextItemKind
              ? QUEUE_VISUAL_KIND_STYLES[nextItemKind]
              : null;
            const breakdownColsClass =
              kindBreakdown.length === 1
                ? "grid-cols-1"
                : kindBreakdown.length === 2
                  ? "grid-cols-2"
                  : kindBreakdown.length === 3
                    ? "grid-cols-1 sm:grid-cols-3"
                    : "grid-cols-2 lg:grid-cols-4";
            const otherEnrollments = switchableEnrollments.filter(
              (e) => e.id !== activeEnrollment.id
            );

            return (
              <div className="space-y-5">
                {/* 1. HERO MODUL AKTIF + LANGKAH BERIKUTNYA */}
                <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
                  <div className="p-5 sm:p-6 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 whitespace-nowrap">
                          {activeModule.moduleCode}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full border whitespace-nowrap ${
                            activeEnrollment.isPassed
                              ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                              : activeEnrollment.status === "Completed"
                                ? "bg-blue-50 border-blue-200 text-blue-700"
                                : "bg-amber-50 border-amber-200 text-amber-800"
                          }`}
                        >
                          {activeEnrollment.isPassed
                            ? "Lulus"
                            : activeEnrollment.status === "Completed"
                              ? "Selesai"
                              : "Sedang Belajar"}
                        </span>
                        {pendingReviewCount > 0 && (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap">
                            <Hourglass className="w-3 h-3 shrink-0" />
                            <span>{pendingReviewCount} menunggu koreksi</span>
                          </span>
                        )}
                      </div>
                      {activeModule.category && (
                        <span className="text-xs font-medium text-slate-500">
                          {activeModule.category}
                        </span>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight leading-snug break-words">
                        {activeModule.moduleTitle}
                      </h1>
                      {activeModule.syllabusSummary && (
                        <p className="text-sm text-slate-600 max-w-3xl leading-relaxed">
                          {activeModule.syllabusSummary}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs sm:text-sm text-slate-600">
                      <span className="inline-flex items-center gap-1.5">
                        <User className="w-4 h-4 text-slate-400 shrink-0" />
                        <span>
                          Instruktur:{" "}
                          <strong className="text-slate-900">
                            {getUserName(activeEnrollment.trainerId)}
                          </strong>
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="w-4 h-4 text-slate-400 shrink-0" />
                        <span>
                          {activeEnrollment.hours} Jam ({activeEnrollment.method})
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Award className="w-4 h-4 text-slate-400 shrink-0" />
                        <span>
                          Nilai minimal:{" "}
                          <strong className="text-slate-900 tabular-nums">
                            {activeModule.passingGrade}
                          </strong>
                        </span>
                      </span>
                    </div>

                    <div className="space-y-1.5 pt-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
                        <span className="font-semibold text-slate-800 tabular-nums">
                          {completedQueueCount} dari {totalQueueCount} pelajaran selesai
                        </span>
                        <span className="text-slate-600 tabular-nums">
                          <strong className="text-blue-700">{progressPercent}%</strong>
                          {remainingQueueCount > 0 && remainingMinutes > 0
                            ? ` • Sisa sekitar ${formatDurationId(remainingMinutes)}`
                            : ""}
                        </span>
                      </div>
                      <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            progressPercent >= 100 ? "bg-emerald-500" : "bg-blue-600"
                          }`}
                          style={{ width: `${Math.min(100, progressPercent)}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Next Action Strip */}
                  {nextActionableItem ? (
                    <div className="px-5 sm:px-6 py-4 bg-blue-50/70 border-t border-blue-100 flex flex-col md:flex-row md:items-center justify-between gap-3.5">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="font-bold text-blue-700">
                            {completedQueueCount > 0
                              ? "Langkah Berikutnya"
                              : "Mulai dari Sini"}
                          </span>
                          <span className="text-slate-400">•</span>
                          <span className="font-semibold text-slate-700 tabular-nums whitespace-nowrap">
                            Pelajaran #{nextActionableItem.queueOrder}
                          </span>
                          {nextItemStyle && (
                            <span
                              className={`text-[11px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${nextItemStyle.badgeClass}`}
                            >
                              {nextItemStyle.groupLabel}
                            </span>
                          )}
                          {formatOptionalMinutes(nextActionableItem.estimatedMinutes, "lower") && (
                            <span className="text-slate-500 whitespace-nowrap">
                              {formatOptionalMinutes(nextActionableItem.estimatedMinutes, "lower")}
                            </span>
                          )}
                        </div>
                        <div className="text-sm sm:text-base font-bold text-slate-900 leading-snug break-words">
                          {nextActionableItem.title}
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row gap-2 shrink-0">
                        <Link
                          href={nextItemHref}
                          onClick={() => dispatchNavigationStart(nextItemHref)}
                          className="w-full sm:w-auto justify-center px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm inline-flex items-center gap-2 transition whitespace-nowrap"
                        >
                          <Play className="w-4 h-4 shrink-0" />
                          <span>
                            {completedQueueCount > 0
                              ? `Lanjutkan #${nextActionableItem.queueOrder}`
                              : "Mulai Belajar"}
                          </span>
                        </Link>
                        <Link
                          href={learnPageHref}
                          onClick={() => dispatchNavigationStart(learnPageHref)}
                          className="w-full sm:w-auto justify-center px-4 py-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-sm font-semibold inline-flex items-center gap-1.5 transition whitespace-nowrap"
                        >
                          <span>Daftar Pelajaran</span>
                          <ChevronRight className="w-4 h-4 shrink-0" />
                        </Link>
                      </div>
                    </div>
                  ) : canPrintCertificate ? (
                    <div className="px-5 sm:px-6 py-4 bg-emerald-50 border-t border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start sm:items-center gap-2.5 text-emerald-900">
                        <Award className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5 sm:mt-0" />
                        <div className="text-sm">
                          <div className="font-bold">
                            Selamat! Modul selesai dan sertifikat Anda sudah terbit.
                          </div>
                          <div className="text-xs text-emerald-800">
                            Anda dapat melihat, mengunduh, atau mencetak sertifikat resmi kapan saja.
                          </div>
                        </div>
                      </div>
                      <Link
                        href={`/trainee-portal/transcript/${activeEnrollment.id}?section=certificate`}
                        onClick={() =>
                          dispatchNavigationStart(
                            `/trainee-portal/transcript/${activeEnrollment.id}?section=certificate`
                          )
                        }
                        className="w-full sm:w-auto justify-center px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold inline-flex items-center gap-2 transition whitespace-nowrap shrink-0"
                      >
                        <Award className="w-4 h-4 shrink-0" />
                        <span>Lihat Sertifikat</span>
                      </Link>
                    </div>
                  ) : (
                    <div className="px-5 sm:px-6 py-4 bg-slate-50 border-t border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="text-sm text-slate-700">
                        <strong className="text-slate-900">
                          Semua pelajaran telah dikerjakan.
                        </strong>{" "}
                        {pendingReviewCount > 0
                          ? `Saat ini ada ${pendingReviewCount} jawaban yang menunggu koreksi trainer.`
                          : "Periksa rincian nilai dan syarat kelulusan Anda."}
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2 shrink-0">
                        <Link
                          href={gradesPageHref}
                          onClick={() => dispatchNavigationStart(gradesPageHref)}
                          className="w-full sm:w-auto justify-center px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center gap-1.5 transition whitespace-nowrap"
                        >
                          <span>Nilai &amp; Sertifikat</span>
                          <ArrowRight className="w-4 h-4 shrink-0" />
                        </Link>
                        <Link
                          href={learnPageHref}
                          onClick={() => dispatchNavigationStart(learnPageHref)}
                          className="w-full sm:w-auto justify-center px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-sm font-semibold inline-flex items-center transition whitespace-nowrap"
                        >
                          <span>Daftar Pelajaran</span>
                        </Link>
                      </div>
                    </div>
                  )}
                </div>

                {/* 2. RINGKASAN ANGKA UTAMA */}
                <StaggerContainer className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                  <StaggerItem className="bg-blue-600 text-white rounded-2xl p-4 sm:p-5 shadow-sm flex flex-col justify-between space-y-2">
                    <div className="flex items-center justify-between text-blue-100">
                      <span className="text-xs sm:text-sm font-medium">Nilai Akhir</span>
                      <TrendingUp className="w-4 h-4 shrink-0" />
                    </div>
                    <div className="flex items-baseline gap-2">
                      <span className="text-2xl sm:text-3xl font-bold tabular-nums">
                        {Number(activeEnrollment.finalGrade ?? 0).toFixed(1)}
                      </span>
                      <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-white/20">
                        {gradeMeta.letter}
                      </span>
                    </div>
                    <div className="text-xs text-blue-100 truncate">
                      {gradeMeta.predicate} • Min. {activeModule.passingGrade}
                    </div>
                  </StaggerItem>

                  <StaggerItem className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-sm flex flex-col justify-between space-y-2">
                    <div className="flex items-center justify-between text-slate-600">
                      <span className="text-xs sm:text-sm font-medium">Pelajaran Selesai</span>
                      <BookOpen className="w-4 h-4 text-blue-600 shrink-0" />
                    </div>
                    <div className="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums">
                      {completedQueueCount}
                      <span className="text-base font-semibold text-slate-400">
                        /{totalQueueCount}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">
                      {remainingQueueCount > 0
                        ? `${remainingQueueCount} pelajaran tersisa`
                        : "Semua sudah tuntas"}
                    </div>
                  </StaggerItem>

                  <StaggerItem className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-sm flex flex-col justify-between space-y-2">
                    <div className="flex items-center justify-between text-slate-600">
                      <span className="text-xs sm:text-sm font-medium">Estimasi Sisa</span>
                      <Clock className="w-4 h-4 text-amber-500 shrink-0" />
                    </div>
                    <div className="text-xl sm:text-2xl font-bold text-slate-900 tabular-nums leading-tight">
                      {remainingQueueCount > 0
                        ? remainingMinutes > 0
                          ? formatDurationId(remainingMinutes)
                          : "Fleksibel"
                        : "Selesai"}
                    </div>
                    <div className="text-xs text-slate-500">
                      Total durasi {activeEnrollment.hours} jam
                    </div>
                  </StaggerItem>

                  <StaggerItem className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-sm flex flex-col justify-between space-y-2">
                    <div className="flex items-center justify-between text-slate-600">
                      <span className="text-xs sm:text-sm font-medium">Syarat Lulus</span>
                      <ShieldCheck
                        className={`w-4 h-4 shrink-0 ${
                          canPrintCertificate ? "text-emerald-600" : "text-slate-400"
                        }`}
                      />
                    </div>
                    <div className="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums">
                      {metReqCount}
                      <span className="text-base font-semibold text-slate-400">
                        /{totalReqCount}
                      </span>
                    </div>
                    <div
                      className={`text-xs font-medium ${
                        canPrintCertificate ? "text-emerald-700" : "text-slate-500"
                      }`}
                    >
                      {canPrintCertificate
                        ? "Sertifikat terbit"
                        : `${Math.max(0, totalReqCount - metReqCount)} syarat belum terpenuhi`}
                    </div>
                  </StaggerItem>
                </StaggerContainer>

                {/* 3. RINCIAN PROGRES PER JENIS PELAJARAN (KLIK LANGSUNG KE HALAMAN FILTER) */}
                {kindBreakdown.length > 0 && (
                  <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-sm space-y-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-base font-bold text-slate-900">
                        Rincian Progres Modul
                      </h2>
                      <Link
                        href={learnPageHref}
                        onClick={() => dispatchNavigationStart(learnPageHref)}
                        className="text-xs sm:text-sm font-semibold text-blue-600 hover:text-blue-700 inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <span>Lihat semua</span>
                        <ChevronRight className="w-4 h-4" />
                      </Link>
                    </div>
                    <div className={`grid gap-3 ${breakdownColsClass}`}>
                      {kindBreakdown.map((grp) => {
                        const targetHref = buildTraineePortalHref({
                          section: "learn",
                          enrollmentId: activeEnrollment.id,
                          previewTraineeId: activePreviewParam,
                          filter: grp.id,
                        });
                        const GrpIcon = grp.Icon;
                        return (
                          <Link
                            key={grp.id}
                            href={targetHref}
                            onClick={() => dispatchNavigationStart(targetHref)}
                            className="group p-3.5 rounded-xl border border-slate-200 hover:border-blue-400 bg-slate-50/50 hover:bg-white transition space-y-2.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-lg border ${grp.tone}`}
                              >
                                <GrpIcon className="w-3.5 h-3.5 shrink-0" />
                                <span>{grp.label}</span>
                              </span>
                              <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-blue-600 group-hover:translate-x-0.5 transition shrink-0" />
                            </div>
                            <div className="flex items-baseline justify-between gap-2 text-xs">
                              <span className="text-sm font-bold text-slate-900 tabular-nums">
                                {grp.done}/{grp.total}{" "}
                                <span className="text-xs font-normal text-slate-500">
                                  selesai
                                </span>
                              </span>
                              <span className="font-semibold text-slate-600 tabular-nums">
                                {grp.pct}%
                              </span>
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-slate-200/80 overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all ${grp.bar}`}
                                style={{ width: `${Math.min(100, grp.pct)}%` }}
                              />
                            </div>
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* PROGRES BERJENJANG & RIWAYAT AKTIVITAS PEMBELAJARAN */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                  <div className="lg:col-span-5 bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-sm space-y-3">
                    <h2 className="text-base font-bold text-slate-900">
                      Status Progres Pelajaran
                    </h2>
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
                        <div className="text-lg font-bold text-emerald-700 tabular-nums">
                          {completedQueueCount}
                        </div>
                        <div className="text-[11px] font-semibold text-emerald-800">Completed</div>
                      </div>
                      <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-200">
                        <div className="text-lg font-bold text-blue-700 tabular-nums">
                          {inProgressQueueCount}
                        </div>
                        <div className="text-[11px] font-semibold text-blue-800">In Progress</div>
                      </div>
                      <div className="p-2.5 rounded-xl bg-slate-100 border border-slate-200">
                        <div className="text-lg font-bold text-slate-700 tabular-nums">
                          {lockedQueueCount}
                        </div>
                        <div className="text-[11px] font-semibold text-slate-700">Locked</div>
                      </div>
                    </div>
                    {activeAssignment && (
                      <div className="rounded-xl border border-blue-200/80 bg-blue-50/50 p-3 text-xs space-y-1">
                        <div className="font-semibold text-blue-900 flex flex-wrap items-center justify-between gap-2">
                          <span>Penugasan #{activeAssignment.sequenceOrder} • Prioritas {activeAssignment.priority}</span>
                          {activeAssignment.dueDate && (
                            <span className="text-amber-800">Deadline: {activeAssignment.dueDate}</span>
                          )}
                        </div>
                        {activeAssignment.assignedTrainerId && (
                          <div className="text-slate-600">
                            Trainer Penanggung Jawab: {getUserName(activeAssignment.assignedTrainerId)}
                          </div>
                        )}
                        {activeAssignment.notes && (
                          <div className="text-slate-700">{activeAssignment.notes}</div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="lg:col-span-7 bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-sm space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-base font-bold text-slate-900">
                        Riwayat Aktivitas Pembelajaran
                      </h2>
                      <span className="text-xs text-slate-500 tabular-nums">
                        {recentProgressLogs.length} catatan terbaru
                      </span>
                    </div>
                    {recentProgressLogs.length === 0 ? (
                      <div className="p-4 rounded-xl border border-dashed border-slate-200 text-xs text-slate-500 text-center">
                        Belum ada aktivitas pembelajaran tercatat pada modul ini.
                      </div>
                    ) : (
                      <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                        {recentProgressLogs.map((log) => {
                          const mat = materials.find((m) => m.id === log.materialId);
                          const eventLabel =
                            log.eventType === "completed"
                              ? "Diselesaikan"
                              : log.eventType === "media_heartbeat"
                                ? "Menonton/Menyimak"
                                : log.eventType === "blocked_attempt"
                                  ? "Akses Terkunci"
                                  : log.eventType === "uncompleted"
                                    ? "Dibatalkan Selesai"
                                    : "Dibuka";
                          return (
                            <div
                              key={log.id}
                              className="px-3 py-2 rounded-xl border border-slate-200/80 bg-slate-50/70 flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-800 truncate">
                                  {mat?.materialTitle || `Materi #${log.materialId}`}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {eventLabel} • Progres {log.progressPercent}%
                                </div>
                              </div>
                              <span className="text-[11px] text-slate-400 shrink-0 tabular-nums">
                                {log.createdAt}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* 4. DETAIL 2 KOLOM: SYARAT + NILAI (KIRI) & JADWAL + MEETING + MODUL LAIN (KANAN) */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
                  {/* Left 7 Cols */}
                  <div className="lg:col-span-7 space-y-4 sm:space-y-5">
                    {eligibility && (
                      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-sm space-y-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                          <h2 className="text-base font-bold text-slate-900">
                            Syarat Lulus &amp; Sertifikat
                          </h2>
                          <span
                            className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border tabular-nums ${
                              canPrintCertificate
                                ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                                : "bg-slate-100 border-slate-200 text-slate-700"
                            }`}
                          >
                            {metReqCount}/{totalReqCount} terpenuhi
                          </span>
                        </div>
                        <div className="space-y-2 text-sm">
                          {eligibility.requirements.map((req) => (
                            <div
                              key={req.key}
                              className={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-3 p-3 rounded-xl border ${
                                req.met
                                  ? "bg-emerald-50/40 border-emerald-200/70"
                                  : "bg-slate-50/80 border-slate-200/70"
                              }`}
                            >
                              <span
                                className={`inline-flex items-center gap-2 font-medium min-w-0 ${
                                  req.met ? "text-emerald-800" : "text-slate-800"
                                }`}
                              >
                                {req.met ? (
                                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                ) : (
                                  <Clock className="w-4 h-4 text-amber-500 shrink-0" />
                                )}
                                <span>{req.label}</span>
                              </span>
                              <span className="text-xs text-slate-600 pl-6 sm:pl-0 sm:text-right sm:shrink-0 tabular-nums">
                                {req.detail}
                              </span>
                            </div>
                          ))}
                        </div>
                        {canPrintCertificate && (
                          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-emerald-700">
                              Semua syarat sudah terpenuhi.
                            </span>
                            <Link
                              href={`/trainee-portal/transcript/${activeEnrollment.id}?section=certificate`}
                              onClick={() =>
                                dispatchNavigationStart(
                                  `/trainee-portal/transcript/${activeEnrollment.id}?section=certificate`
                                )
                              }
                              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold transition"
                            >
                              <Award className="w-4 h-4 shrink-0" />
                              <span>Lihat Sertifikat</span>
                            </Link>
                          </div>
                        )}
                      </div>
                    )}

                    {(activeModuleCategories.length > 0 || hasExamInQueue) && (
                      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-sm space-y-3.5">
                        <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                          <h2 className="text-base font-bold text-slate-900">
                            Ringkasan Nilai Evaluasi
                          </h2>
                          <Link
                            href={gradesPageHref}
                            onClick={() => dispatchNavigationStart(gradesPageHref)}
                            className="text-xs sm:text-sm font-semibold text-blue-600 hover:text-blue-700 inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <span>Transkrip</span>
                            <ChevronRight className="w-4 h-4" />
                          </Link>
                        </div>

                        <div className="space-y-3">
                          {activeModuleCategories.map((cat) => {
                            const score = Number(activeEnrollment.quizScores?.[cat] ?? 0);
                            const weight = Number(activeModuleWeights?.[cat] ?? 0);
                            const catSubs = mySubmissions.filter(
                              (s) => !s.isExam && s.category === cat
                            );
                            const latestSub = [...catSubs].sort((a, b) => b.id - a.id)[0];
                            const isPending = latestSub?.reviewStatus === "pending_review";
                            const hasAttempt = catSubs.length > 0 || score > 0;
                            const metPass = score >= activeModule.passingGrade;
                            return (
                              <div key={cat} className="space-y-1.5">
                                <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span className="font-semibold text-slate-800 truncate">
                                      {cat}
                                    </span>
                                    {weight > 0 && (
                                      <span className="text-[11px] text-slate-500 whitespace-nowrap tabular-nums">
                                        ({weight}%)
                                      </span>
                                    )}
                                  </div>
                                  {isPending ? (
                                    <span className="text-xs font-semibold text-amber-700 whitespace-nowrap">
                                      Menunggu koreksi
                                    </span>
                                  ) : hasAttempt ? (
                                    <span
                                      className={`text-xs sm:text-sm font-bold tabular-nums whitespace-nowrap ${
                                        metPass ? "text-emerald-700" : "text-slate-900"
                                      }`}
                                    >
                                      {score} / 100
                                    </span>
                                  ) : (
                                    <span className="text-xs text-slate-400 whitespace-nowrap">
                                      Belum dikerjakan
                                    </span>
                                  )}
                                </div>
                                <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                                  <div
                                    className={`h-full rounded-full transition-all ${
                                      isPending
                                        ? "bg-amber-400"
                                        : metPass
                                          ? "bg-emerald-500"
                                          : hasAttempt
                                            ? "bg-blue-600"
                                            : "bg-slate-200"
                                    }`}
                                    style={{
                                      width: `${
                                        isPending
                                          ? 100
                                          : hasAttempt
                                            ? Math.min(100, Math.max(4, score))
                                            : 0
                                      }%`,
                                    }}
                                  />
                                </div>
                              </div>
                            );
                          })}

                          {hasExamInQueue && (
                            <div className="space-y-1.5 pt-2 border-t border-slate-100">
                              <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                                <span className="font-semibold text-slate-900">
                                  Ujian Akhir
                                </span>
                                {activeEnrollment.finalExamScore !== undefined ? (
                                  <span
                                    className={`text-xs sm:text-sm font-bold tabular-nums whitespace-nowrap ${
                                      activeEnrollment.finalExamPassed
                                        ? "text-emerald-700"
                                        : "text-rose-600"
                                    }`}
                                  >
                                    {activeEnrollment.finalExamScore} / 100 (
                                    {activeEnrollment.finalExamPassed ? "Lulus" : "Remedial"})
                                  </span>
                                ) : (
                                  <span className="text-xs text-slate-400 whitespace-nowrap">
                                    Belum dikerjakan
                                  </span>
                                )}
                              </div>
                              <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all ${
                                    activeEnrollment.finalExamPassed
                                      ? "bg-emerald-500"
                                      : activeEnrollment.finalExamScore !== undefined
                                        ? "bg-rose-500"
                                        : "bg-slate-200"
                                  }`}
                                  style={{
                                    width: `${
                                      activeEnrollment.finalExamScore !== undefined
                                        ? Math.min(100, activeEnrollment.finalExamScore)
                                        : 0
                                    }%`,
                                  }}
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Right 5 Cols */}
                  <div className="lg:col-span-5 space-y-4 sm:space-y-5">
                    {/* Jadwal & Kehadiran */}
                    <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-sm space-y-3.5 text-sm">
                      <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                        <h2 className="text-base font-bold text-slate-900">
                          Jadwal &amp; Kehadiran
                        </h2>
                        {linkedBatchSchedule && (
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap ${
                              linkedBatchSchedule.attendanceMap?.[activeEnrollment.id]
                                ?.status === "Hadir"
                                ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                                : "bg-slate-50 border-slate-200 text-slate-700"
                            }`}
                          >
                            {linkedBatchSchedule.attendanceMap?.[activeEnrollment.id]
                              ?.status || "Belum dicatat"}
                          </span>
                        )}
                      </div>

                      {linkedBatchSchedule ? (
                        <div className="space-y-3">
                          <div className="inline-flex items-center gap-1.5 font-mono text-xs font-bold text-blue-700 bg-blue-50 border border-blue-200/80 px-2.5 py-1 rounded-lg">
                            {linkedBatchSchedule.batchCode}
                          </div>
                          {(() => {
                            const comps = getScheduleSyllabusComponents(
                              linkedBatchSchedule,
                              materials,
                              tieredPrograms
                            );
                            if (comps.length === 0) return null;
                            return (
                              <div className="flex flex-wrap gap-1.5">
                                {comps.map((c, idx) => (
                                  <span
                                    key={`tp-sched-comp-${idx}`}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-50 border border-indigo-200 text-[11px] font-semibold text-indigo-900"
                                  >
                                    <span>{c.title}</span>
                                    <span className="text-[10px] font-bold text-indigo-600">
                                      ({c.contentType})
                                    </span>
                                  </span>
                                ))}
                              </div>
                            );
                          })()}
                          <div className="space-y-2.5 text-xs sm:text-sm text-slate-600">
                            <div className="flex items-start gap-2.5">
                              <Calendar className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                              <div>
                                <div className="text-xs text-slate-500">Tanggal</div>
                                <div className="font-semibold text-slate-900">
                                  {linkedBatchSchedule.startDate} s/d{" "}
                                  {linkedBatchSchedule.endDate}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-start gap-2.5">
                              <Clock className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                              <div>
                                <div className="text-xs text-slate-500">Waktu</div>
                                <div className="font-semibold text-slate-900 tabular-nums">
                                  {linkedBatchSchedule.startTime} -{" "}
                                  {linkedBatchSchedule.endTime}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-start gap-2.5">
                              <MapPin className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                              <div className="min-w-0">
                                <div className="text-xs text-slate-500">Lokasi / Ruang</div>
                                <div className="font-semibold text-slate-900 break-words">
                                  {getPlacementName(linkedBatchSchedule.placementId)} •{" "}
                                  {linkedBatchSchedule.roomOrLink}
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/70 text-xs sm:text-sm text-slate-600 leading-relaxed">
                          Belajar mandiri fleksibel. Belum ada jadwal kelas tatap muka atau sesi batch khusus pada modul ini.
                        </div>
                      )}
                    </div>

                    {/* Sesi Meeting Online di Modul (jika ada) */}
                    {virtualMeetingItems.length > 0 && (
                      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-sm space-y-3">
                        <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                            <Video className="w-4 h-4 text-blue-600 shrink-0" />
                            <span>Sesi Meeting Modul</span>
                          </h2>
                          <span className="text-xs font-semibold text-slate-500 tabular-nums">
                            {virtualMeetingItems.length} sesi
                          </span>
                        </div>
                        <div className="space-y-2">
                          {virtualMeetingItems.map((mItem) => {
                            const mLocked = Boolean(queueLockMap.get(mItem.key)?.locked);
                            const mDone = isQueueItemDone(mItem);
                            const mHref = buildTraineeLessonHref({
                              enrollmentId: activeEnrollment.id,
                              itemKey: mItem.key,
                              previewTraineeId: activePreviewParam,
                            });
                            if (mLocked) {
                              return (
                                <div
                                  key={mItem.key}
                                  className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500 flex items-center justify-between gap-2"
                                >
                                  <span className="truncate font-medium">
                                    #{mItem.queueOrder} {mItem.title}
                                  </span>
                                  <Lock className="w-3.5 h-3.5 shrink-0" />
                                </div>
                              );
                            }
                            return (
                              <Link
                                key={mItem.key}
                                href={mHref}
                                onClick={() => dispatchNavigationStart(mHref)}
                                className="group p-3 rounded-xl bg-blue-50/50 hover:bg-blue-50 border border-blue-200/80 flex items-center justify-between gap-2 transition"
                              >
                                <div className="min-w-0">
                                  <div className="text-xs sm:text-sm font-semibold text-slate-900 group-hover:text-blue-700 truncate">
                                    #{mItem.queueOrder} {mItem.title}
                                  </div>
                                  <div className="text-xs text-slate-500">
                                    {mDone
                                      ? "Sudah selesai"
                                      : formatOptionalMinutes(mItem.estimatedMinutes, "lower") ||
                                        "Siap dipelajari"}
                                  </div>
                                </div>
                                <ChevronRight className="w-4 h-4 text-blue-600 shrink-0" />
                              </Link>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Modul Lain yang Diikuti (jika > 1) */}
                    {otherEnrollments.length > 0 && (
                      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-sm space-y-3">
                        <h2 className="text-base font-bold text-slate-900 border-b border-slate-100 pb-2.5">
                          Modul Diikuti Lainnya ({otherEnrollments.length})
                        </h2>
                        <div className="space-y-2">
                          {otherEnrollments.map((enr) => {
                            const mod = modules.find((m) => m.id === enr.moduleId);
                            const prog = enrollmentProgressMap.get(enr.id);
                            return (
                              <button
                                key={enr.id}
                                type="button"
                                onClick={() => handlePickLearningRoom(enr.id)}
                                className="w-full text-left p-3 rounded-xl bg-slate-50 hover:bg-blue-50/60 border border-slate-200 hover:border-blue-300 transition flex items-center justify-between gap-3"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="text-xs font-mono font-bold text-blue-700">
                                    {mod?.moduleCode || `MOD-${enr.moduleId}`}
                                  </div>
                                  <div className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                                    {mod?.moduleTitle || `Modul #${enr.moduleId}`}
                                  </div>
                                </div>
                                <span className="text-xs font-bold text-slate-700 bg-white border border-slate-200 px-2.5 py-1 rounded-full tabular-nums shrink-0">
                                  {prog?.percent ?? 0}%
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Katalog Modul Baru (jika masih ada modul resmi yang belum diikuti) */}
                    {unjoinedApprovedModules.length > 0 && (
                      <div className="bg-slate-50 rounded-2xl p-4 sm:p-5 border border-slate-200 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900">
                            Tambah Modul Baru
                          </div>
                          <div className="text-xs text-slate-600">
                            {unjoinedApprovedModules.length} modul pelatihan tersedia di katalog.
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setCatalogOpen(true)}
                          className="px-3.5 py-2.5 rounded-xl bg-white hover:bg-blue-50 border border-slate-300 hover:border-blue-300 text-slate-800 hover:text-blue-700 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition shrink-0 whitespace-nowrap"
                        >
                          <Plus className="w-4 h-4" />
                          <span>Katalog</span>
                        </button>
                      </div>
                    )}

                    <FutureLeaderTraineeSection
                      activeTrainee={activeTrainee}
                      tieredPrograms={tieredPrograms}
                      modules={modules}
                      quizPackages={quizPackages}
                      enrollments={myEnrollments}
                      jobPositions={jobPositions}
                      jobLevels={jobLevels}
                      onJoinOrOpenModule={handleJoinOrOpenFutureLeaderModule}
                    />
                  </div>
                </div>
              </div>
            );
          })()}

          {/* PAGE 2: DAFTAR PELAJARAN SAJA (/trainee-portal/learn) */}
          {section === "learn" && (
            <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200/90 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between border-b border-slate-100 pb-3.5 gap-2">
                <div className="min-w-0">
                  <h1 className="text-lg sm:text-xl font-bold text-slate-900">
                    Daftar Pelajaran
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                    Pilih pelajaran atau kuis untuk membukanya di halaman penuh.
                  </p>
                </div>
                <span className="text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200/70 px-3 py-1 rounded-full shrink-0 tabular-nums whitespace-nowrap">
                  {completedQueueCount}/{totalQueueCount} Selesai
                </span>
              </div>

              <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
                <div
                  className="bg-emerald-500 rounded-full h-full transition-all duration-300"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>

              {/* Filter Pills */}
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5 bg-slate-100 rounded-xl p-1 text-xs font-medium">
                {(
                  [
                    {
                      id: "all",
                      label: `Semua (${unifiedQueue.length})`,
                      activeCls: "bg-white text-slate-900 font-semibold shadow-sm",
                    },
                    {
                      id: "material",
                      label: `Materi (${
                        unifiedQueue.filter((i) => getQueueVisualKind(i) === "material").length
                      })`,
                      activeCls: "bg-white text-sky-700 font-semibold shadow-sm",
                    },
                    {
                      id: "quiz",
                      label: `Kuis (${
                        unifiedQueue.filter((i) => getQueueVisualKind(i) === "quiz").length
                      })`,
                      activeCls: "bg-white text-violet-700 font-semibold shadow-sm",
                    },
                    {
                      id: "games",
                      label: `Games (${
                        unifiedQueue.filter((i) => getQueueVisualKind(i) === "games").length
                      })`,
                      activeCls: "bg-white text-orange-700 font-semibold shadow-sm",
                    },
                    {
                      id: "exam",
                      label: `Ujian (${
                        unifiedQueue.filter((i) => getQueueVisualKind(i) === "exam").length
                      })`,
                      activeCls: "bg-white text-rose-700 font-semibold shadow-sm",
                    },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => handleFilterChange(f.id)}
                    className={`py-2 px-2 rounded-lg transition-all truncate ${
                      queueFilter === f.id
                        ? f.activeCls
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {/* Full-page dedicated list: every unlocked item navigates to /trainee-portal/learn/[enrollmentId]/[itemKey] */}
              <div className="space-y-2.5 pt-1">
                {filteredQueue.length === 0 ? (
                  <div className="p-8 rounded-xl border border-dashed border-slate-300 text-center text-sm text-slate-500">
                    Tidak ada pelajaran pada kategori ini.
                  </div>
                ) : (
                  filteredQueue.map((item) => {
                    const lockState = queueLockMap.get(item.key) || {
                      locked: false,
                      missingRequirements: [],
                    };
                    const isDone = isQueueItemDone(item);
                    const visualKind = getQueueVisualKind(item);
                    const vStyle = QUEUE_VISUAL_KIND_STYLES[visualKind];
                    const linkedPkg = item.quizPackage;
                    const matchedSub =
                      item.kind === "quiz" && linkedPkg
                        ? [...mySubmissions]
                            .sort((a, b) => b.id - a.id)
                            .find(
                              (s) =>
                                !s.isExam &&
                                (s.quizPackageId
                                  ? s.quizPackageId === linkedPkg.id
                                  : s.category === linkedPkg.category)
                            )
                        : undefined;
                    const isPendingReview = matchedSub?.reviewStatus === "pending_review";
                    const subPassingGrade =
                      linkedPkg?.passingGrade ?? activeModule.passingGrade;
                    const isQuizPassed = matchedSub
                      ? matchedSub.score >= subPassingGrade
                      : false;

                    const CategoryIcon = (() => {
                      if (visualKind === "exam") return ShieldCheck;
                      if (visualKind === "games") {
                        return linkedPkg?.category === "Teka Teki Silang"
                          ? Grid3X3
                          : Gamepad2;
                      }
                      if (visualKind === "quiz") {
                        if (linkedPkg?.category === "Pilihan Ganda") return ListChecks;
                        if (linkedPkg?.category === "Esay") return SquarePen;
                        if (linkedPkg?.category === "Tugas") return Briefcase;
                        return ClipboardList;
                      }
                      return item.material
                        ? getMaterialTypeIcon(item.material.contentType)
                        : BookOpen;
                    })();
                    const ItemIcon = lockState.locked ? Lock : CategoryIcon;
                    const subtypeLabel = getQueueSubtypeLabel(item);
                    const lessonHref = buildTraineeLessonHref({
                      enrollmentId: activeEnrollment.id,
                      itemKey: item.key,
                      previewTraineeId: activePreviewParam,
                    });

                    const cardInner = (
                      <>
                        <div className="relative shrink-0 mt-0.5">
                          <div
                            className={`w-10 h-10 sm:w-11 sm:h-11 rounded-xl border flex items-center justify-center ${
                              lockState.locked
                                ? "bg-slate-200/80 border-slate-300 text-slate-500"
                                : vStyle.iconIdleClass
                            }`}
                          >
                            <ItemIcon className="w-5 h-5 shrink-0" />
                          </div>
                          {!lockState.locked && isDone && !isPendingReview && (
                            <span
                              title="Selesai"
                              className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-emerald-500 border-2 border-white text-white flex items-center justify-center shadow-sm"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                            </span>
                          )}
                        </div>

                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-slate-500">
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 font-semibold tabular-nums whitespace-nowrap">
                              #{item.queueOrder}
                            </span>
                            <span
                              className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full whitespace-nowrap ${
                                lockState.locked
                                  ? "bg-slate-200 text-slate-600 border border-slate-300"
                                  : vStyle.badgeClass
                              }`}
                            >
                              {vStyle.groupLabel}
                              {visualKind !== "exam" ? ` • ${subtypeLabel}` : ""}
                            </span>
                            {formatOptionalMinutes(item.estimatedMinutes, "lower") && (
                              <span className="whitespace-nowrap">
                                {formatOptionalMinutes(item.estimatedMinutes, "lower")}
                              </span>
                            )}
                          </div>

                          <div
                            className={`text-sm sm:text-base font-bold leading-snug break-words ${
                              lockState.locked
                                ? "text-slate-500"
                                : "text-slate-900 group-hover:text-blue-700 transition-colors"
                            }`}
                          >
                            {item.title}
                          </div>

                          {lockState.locked ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-slate-200/90 text-slate-700 border border-slate-300">
                                <Lock className="w-3 h-3 shrink-0" />
                                <span>Locked (Terkunci)</span>
                              </span>
                              {lockState.reason && (
                                <span className="text-xs text-slate-500 leading-snug">
                                  {lockState.reason}
                                </span>
                              )}
                            </div>
                          ) : item.kind === "quiz" && isPendingReview ? (
                            <span className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                              <Hourglass className="w-3 h-3 shrink-0" />
                              <span>In Progress • Menunggu koreksi trainer</span>
                            </span>
                          ) : item.kind === "quiz" && matchedSub ? (
                            <span
                              className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full border tabular-nums ${
                                isQuizPassed
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                  : "bg-rose-50 text-rose-700 border-rose-200"
                              }`}
                            >
                              <CheckCircle2 className="w-3 h-3 shrink-0" />
                              <span>
                                {isQuizPassed ? "Completed" : "In Progress"} • Skor: {matchedSub.score}/100
                                {!isQuizPassed ? ` (Minimal ${subPassingGrade})` : ""}
                              </span>
                            </span>
                          ) : item.kind === "exam" &&
                            activeEnrollment.finalExamScore !== undefined ? (
                            <span
                              className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full border tabular-nums ${
                                activeEnrollment.finalExamPassed
                                  ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                                  : "bg-rose-50 border-rose-200 text-rose-700"
                              }`}
                            >
                              <ShieldCheck className="w-3 h-3 shrink-0" />
                              <span>
                                {activeEnrollment.finalExamPassed ? "Completed" : "In Progress"} • Skor: {activeEnrollment.finalExamScore}/100 (
                                {activeEnrollment.finalExamPassed ? "Lulus" : "Remedial"})
                              </span>
                            </span>
                          ) : isDone ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <CheckCircle2 className="w-3 h-3 shrink-0" />
                              <span>Completed</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                              <Play className="w-3 h-3 shrink-0" />
                              <span>In Progress</span>
                            </span>
                          )}
                        </div>

                        <div className="shrink-0 self-center">
                          {lockState.locked ? (
                            <Lock className="w-4 h-4 text-slate-400" />
                          ) : (
                            <span className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-100 group-hover:bg-blue-600 text-slate-700 group-hover:text-white text-xs font-semibold transition whitespace-nowrap">
                              <span className="hidden sm:inline">
                                {isDone
                                  ? "Buka Lagi"
                                  : item.kind === "quiz" || item.kind === "exam"
                                    ? "Kerjakan"
                                    : "Buka"}
                              </span>
                              <ChevronRight className="w-4 h-4 shrink-0" />
                            </span>
                          )}
                        </div>
                      </>
                    );

                    if (lockState.locked) {
                      return (
                        <div
                          key={item.key}
                          aria-disabled="true"
                          className="w-full text-left p-4 rounded-2xl border bg-slate-100/80 border-slate-200/90 border-l-4 border-l-slate-300 opacity-70 cursor-not-allowed flex items-start gap-3 sm:gap-4"
                        >
                          {cardInner}
                        </div>
                      );
                    }

                    return (
                      <Link
                        key={item.key}
                        href={lessonHref}
                        onClick={() => dispatchNavigationStart(lessonHref)}
                        className={`group w-full text-left p-4 rounded-2xl border transition-all flex items-start gap-3 sm:gap-4 bg-white border-slate-200/90 ${vStyle.stripClass} hover:border-blue-400 hover:bg-blue-50/20 hover:shadow-sm`}
                      >
                        {cardInner}
                      </Link>
                    );
                  })
                )}
              </div>

              {totalQueueCount > 0 && completedQueueCount === totalQueueCount && (
                <div
                  className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-sm ${
                    canPrintCertificate
                      ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                      : "bg-blue-50 border-blue-200 text-slate-800"
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    {canPrintCertificate ? (
                      <Award className="w-5 h-5 text-emerald-600 shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-5 h-5 text-blue-600 shrink-0" />
                    )}
                    <span className="font-semibold">
                      {canPrintCertificate
                        ? "Semua pelajaran lulus. Sertifikat Anda sudah siap!"
                        : "Semua pelajaran di modul ini telah dikerjakan."}
                    </span>
                  </div>
                  <Link
                    href={
                      canPrintCertificate
                        ? `/trainee-portal/transcript/${activeEnrollment.id}?section=certificate`
                        : `/trainee-portal/transcript/${activeEnrollment.id}`
                    }
                    onClick={() =>
                      dispatchNavigationStart(
                        `/trainee-portal/transcript/${activeEnrollment.id}`
                      )
                    }
                    className={`w-full sm:w-auto justify-center inline-flex items-center gap-2 px-4 py-2.5 rounded-xl font-semibold text-xs sm:text-sm transition shrink-0 ${
                      canPrintCertificate
                        ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                        : "bg-blue-600 hover:bg-blue-700 text-white"
                    }`}
                  >
                    <span>
                      {canPrintCertificate ? "Lihat Sertifikat" : "Lihat Nilai & Raport"}
                    </span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </Link>
                </div>
              )}
            </div>
          )}

          {/* PAGE 3: NILAI & SERTIFIKAT (/trainee-portal/grades) */}
          {section === "grades" &&
            (() => {
              if (!hasSelectedTranscriptRoom) {
                return (
                  <div className="bg-white rounded-2xl p-7 sm:p-10 border border-dashed border-blue-300 shadow-sm text-center space-y-4">
                    <div className="w-12 h-12 mx-auto rounded-2xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center">
                      <Layers className="w-6 h-6" />
                    </div>
                    <div className="space-y-1.5 max-w-md mx-auto">
                      <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                        Pilih Ruang Belajar Aktif Terlebih Dahulu
                      </h2>
                      <p className="text-sm text-slate-600 leading-relaxed">
                        Silakan pilih modul pada kolom <strong>Ruang Belajar Aktif</strong> di
                        atas untuk melihat informasi Transkrip, Raport &amp; Sertifikat.
                      </p>
                    </div>
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => setModulePickerOpen(true)}
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm transition"
                      >
                        <Layers className="w-4 h-4 shrink-0" />
                        <span>Pilih Ruang Belajar</span>
                        <ChevronDown className="w-4 h-4 shrink-0" />
                      </button>
                    </div>
                  </div>
                );
              }

              const selectedWorkedEntry = transcriptSummary.workedEntries.find(
                (entry) => entry.enrollment.id === selectedTranscriptEnrollmentId
              );
              const selectedUnstartedEntry = transcriptSummary.unstartedEntries.find(
                (entry) => entry.enrollment.id === selectedTranscriptEnrollmentId
              );

              if (!selectedWorkedEntry) {
                const targetMod = selectedUnstartedEntry?.module || activeModule;
                return (
                  <div className="bg-white rounded-2xl p-6 sm:p-8 border border-slate-200/90 shadow-sm text-center space-y-4">
                    <div className="w-12 h-12 mx-auto rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-center">
                      <BookOpen className="w-6 h-6 text-slate-400" />
                    </div>
                    <div className="space-y-1.5 max-w-md mx-auto">
                      <span className="inline-block font-mono text-xs font-bold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                        {targetMod.moduleCode}
                      </span>
                      <h3 className="text-base sm:text-lg font-bold text-slate-900 leading-snug">
                        {targetMod.moduleTitle}
                      </h3>
                      <p className="text-sm text-slate-600 leading-relaxed">
                        Anda belum mengerjakan pelajaran pada modul ini. Selesaikan minimal 1
                        materi atau kuis untuk menampilkan Transkrip, Raport &amp; Sertifikat.
                      </p>
                    </div>
                    <div className="pt-1 flex flex-col sm:flex-row items-center justify-center gap-2.5">
                      <Link
                        href={learnPageHref}
                        onClick={() => dispatchNavigationStart(learnPageHref)}
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm transition"
                      >
                        <Play className="w-4 h-4 shrink-0" />
                        <span>Mulai Belajar Modul Ini</span>
                      </Link>
                      {switchableEnrollments.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setModulePickerOpen(true)}
                          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-sm font-semibold transition"
                        >
                          <span>Ganti Modul</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              }

              const enr = selectedWorkedEntry.enrollment;
              const mod = selectedWorkedEntry.module;
              const detailHref = `/trainee-portal/transcript/${enr.id}`;
              const gradeMeta = getGradeLetterAndPredicate(selectedWorkedEntry.finalGrade);

              return (
                <div className="space-y-5">
                  <div className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200/90 shadow-sm flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 whitespace-nowrap">
                          {mod?.moduleCode || `MOD-${enr.moduleId}`}
                        </span>
                        <span className="text-xs text-slate-600 whitespace-nowrap">
                          {enr.method} • {enr.hours} Jam
                        </span>
                      </div>
                      <h2 className="text-lg sm:text-2xl font-bold text-slate-900 tracking-tight leading-snug break-words">
                        {mod?.moduleTitle || `Modul #${enr.moduleId}`}
                      </h2>
                      <p className="text-xs sm:text-sm text-slate-500">
                        Instruktur:{" "}
                        <strong className="text-slate-700">
                          {getUserName(enr.trainerId)}
                        </strong>{" "}
                        • Aktivitas terakhir: {selectedWorkedEntry.lastActivityAt}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div
                        className={`px-3.5 py-2 rounded-xl border text-sm font-bold tabular-nums whitespace-nowrap ${
                          selectedWorkedEntry.letter === "A"
                            ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                            : selectedWorkedEntry.letter === "B"
                              ? "bg-blue-50 border-blue-200 text-blue-700"
                              : selectedWorkedEntry.letter === "C"
                                ? "bg-amber-50 border-amber-200 text-amber-700"
                                : "bg-rose-50 border-rose-200 text-rose-700"
                        }`}
                      >
                        {Number(selectedWorkedEntry.finalGrade ?? 0).toFixed(1)} •{" "}
                        {selectedWorkedEntry.letter}
                      </div>
                      {switchableEnrollments.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setModulePickerOpen(true)}
                          className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold transition whitespace-nowrap"
                        >
                          Ganti Modul
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                    <div className="bg-blue-600 text-white rounded-2xl p-4 sm:p-5 shadow-sm space-y-1.5">
                      <div className="text-xs sm:text-sm font-medium text-blue-100">
                        Nilai Akhir
                      </div>
                      <div className="text-2xl sm:text-3xl font-bold tabular-nums">
                        {Number(selectedWorkedEntry.finalGrade ?? 0).toFixed(1)}
                      </div>
                      <div className="text-xs text-blue-100">
                        Huruf {selectedWorkedEntry.letter} ({gradeMeta.predicate})
                      </div>
                    </div>

                    <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-sm space-y-1.5">
                      <div className="text-xs sm:text-sm font-medium text-slate-600">
                        Progres Modul
                      </div>
                      <div className="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums">
                        {selectedWorkedEntry.progressPercent}%
                      </div>
                      <div className="text-xs text-slate-500 tabular-nums">
                        {selectedWorkedEntry.completedItemsCount}/
                        {selectedWorkedEntry.totalItemsCount} selesai
                      </div>
                    </div>

                    <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-sm space-y-1.5">
                      <div className="text-xs sm:text-sm font-medium text-slate-600">
                        Minimal Lulus
                      </div>
                      <div className="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums">
                        {selectedWorkedEntry.passingGrade}
                      </div>
                      <div className="text-xs text-slate-500">
                        {selectedWorkedEntry.finalGrade >= selectedWorkedEntry.passingGrade
                          ? "Memenuhi standar"
                          : "Belum memenuhi"}
                      </div>
                    </div>

                    <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-sm space-y-1.5">
                      <div className="text-xs sm:text-sm font-medium text-slate-600">
                        Sertifikat
                      </div>
                      <div
                        className={`text-lg sm:text-xl font-bold ${
                          selectedWorkedEntry.canPrintCertificate
                            ? "text-emerald-600"
                            : "text-slate-700"
                        }`}
                      >
                        {selectedWorkedEntry.canPrintCertificate ? "Terbit" : "Terkunci"}
                      </div>
                      <div className="text-xs text-slate-500">
                        {selectedWorkedEntry.canPrintCertificate
                          ? "Siap dilihat & dicetak"
                          : "Selesaikan seluruh syarat"}
                      </div>
                    </div>
                  </div>

                  <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-5 sm:p-6 space-y-4">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs sm:text-sm">
                        <span className="font-semibold text-slate-800">
                          Kelengkapan Transkrip, Raport &amp; Sertifikat
                        </span>
                        <span className="font-bold text-blue-600 tabular-nums">
                          {selectedWorkedEntry.progressPercent}%
                        </span>
                      </div>
                      <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            selectedWorkedEntry.isModuleCompleted
                              ? "bg-emerald-500"
                              : "bg-blue-600"
                          }`}
                          style={{
                            width: `${Math.min(100, selectedWorkedEntry.progressPercent)}%`,
                          }}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                      <Link
                        href={`${detailHref}?section=transcript`}
                        onClick={() => dispatchNavigationStart(`${detailHref}?section=transcript`)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200/80 whitespace-nowrap transition"
                      >
                        <BookOpen className="w-3.5 h-3.5 shrink-0" />
                        <span>Buka Transkrip</span>
                      </Link>
                      <Link
                        href={`${detailHref}?section=raport`}
                        onClick={() => dispatchNavigationStart(`${detailHref}?section=raport`)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 whitespace-nowrap transition"
                      >
                        <FileText className="w-3.5 h-3.5 shrink-0" />
                        <span>Buka Raport</span>
                      </Link>
                      {selectedWorkedEntry.canPrintCertificate ? (
                        <Link
                          href={`${detailHref}?section=certificate`}
                          onClick={() =>
                            dispatchNavigationStart(`${detailHref}?section=certificate`)
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white whitespace-nowrap transition"
                        >
                          <Award className="w-3.5 h-3.5 shrink-0" />
                          <span>Sertifikat Terbit</span>
                        </Link>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap">
                          <Lock className="w-3.5 h-3.5 shrink-0" />
                          <span>Sertifikat Terkunci</span>
                        </span>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2.5 pt-2 border-t border-slate-100">
                      <Link
                        href={detailHref}
                        onClick={() => dispatchNavigationStart(detailHref)}
                        className="flex-1 py-3 px-5 rounded-xl bg-slate-900 hover:bg-blue-600 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition"
                      >
                        <span>Buka Semua Dokumen</span>
                        <ArrowRight className="w-4 h-4 shrink-0" />
                      </Link>
                      {selectedWorkedEntry.canPrintCertificate && (
                        <Link
                          href={`${detailHref}?section=certificate`}
                          onClick={() =>
                            dispatchNavigationStart(`${detailHref}?section=certificate`)
                          }
                          className="w-full sm:w-auto py-3 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition whitespace-nowrap"
                        >
                          <Award className="w-4 h-4 shrink-0" />
                          <span>Lihat Sertifikat</span>
                        </Link>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}
        </>
      )}

      {/* Module Catalog Modal (for enrolling when trainee has 0 active modules) */}
      {catalogOpen && (
        <ModalPortal
          onClick={() => setCatalogOpen(false)}
         role="dialog" aria-modal="true">
          <div
            className="w-full max-w-4xl bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2.5rem)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 sm:px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  Katalog Modul Pelatihan
                </h2>
                <p className="text-xs text-slate-500">
                  Pilih modul baru untuk diikuti ({unjoinedApprovedModules.length} belum diambil).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCatalogOpen(false)}
                className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition"
                aria-label="Tutup Katalog Modul"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 sm:px-6 py-3 bg-slate-50 border-b border-slate-100">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder="Cari kode atau judul modul..."
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white border border-slate-300 text-sm text-slate-900 outline-none focus:border-blue-600"
                />
              </div>
            </div>

            <div className="p-5 sm:p-6 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-4">
              {approvedModules
                .filter((mod) => {
                  const q = catalogSearch.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    mod.moduleCode.toLowerCase().includes(q) ||
                    mod.moduleTitle.toLowerCase().includes(q) ||
                    (mod.category || "").toLowerCase().includes(q)
                  );
                })
                .map((mod) => {
                  const existingEnr = switchableEnrollments.find(
                    (e) => e.moduleId === mod.id
                  );
                  return (
                    <div
                      key={mod.id}
                      className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 inline-block">
                            {mod.moduleCode}
                          </span>
                          {mod.invitedAudience?.mode === "targeted" && (
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 inline-flex items-center gap-1">
                              <Users className="w-3 h-3" />
                              <span>Undangan Khusus</span>
                            </span>
                          )}
                        </div>
                        <h3 className="text-sm sm:text-base font-bold text-slate-900 leading-snug">
                          {mod.moduleTitle}
                        </h3>
                        <p className="text-xs text-slate-500 line-clamp-2">
                          {mod.syllabusSummary}
                        </p>
                      </div>

                      {existingEnr ? (
                        <Link
                          href={buildTraineePortalHref({
                            section: "learn",
                            enrollmentId: existingEnr.id,
                            previewTraineeId: activePreviewParam,
                          })}
                          onClick={() => setCatalogOpen(false)}
                          className="w-full py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-blue-600 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition"
                        >
                          <Play className="w-4 h-4" />
                          <span>Buka Daftar Pelajaran</span>
                        </Link>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            const res = selfEnrollInModule(mod.id, activeTrainee.id);
                            if (res.ok && res.data) {
                              setCatalogOpen(false);
                              const target = buildTraineePortalHref({
                                section: "learn",
                                enrollmentId: res.data.id,
                                previewTraineeId: activePreviewParam,
                              });
                              dispatchNavigationStart(target);
                              router.push(target);
                            }
                          }}
                          className="w-full py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition"
                        >
                          <Plus className="w-4 h-4" />
                          <span>Ikuti &amp; Mulai Belajar</span>
                        </button>
                      )}
                    </div>
                  );
                })}
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}

