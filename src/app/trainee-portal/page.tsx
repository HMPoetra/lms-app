"use client";

import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  Briefcase,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileText,
  Gamepad2,
  GraduationCap,
  Grid3X3,
  Hourglass,
  Layers,
  ListChecks,
  Lock,
  Play,
  Plus,
  Presentation,
  Save,
  Search,
  ShieldCheck,
  SquarePen,
  UserCheck,
  Wrench,
  X,
} from "lucide-react";
import { StaggerContainer, StaggerItem } from "@/components/motion/MotionPrimitives";

import React, { useState, useMemo, useEffect } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useFeedback } from "@/context/FeedbackContext";
import { InlineDataLoader } from "@/components/PageLoadingView";
import { CertificateInspectorModal } from "@/components/CertificateInspectorModal";
import { InAppMaterialViewer } from "@/components/InAppMaterialViewer";
import { dispatchNavigationStart } from "@/components/LoadingIndicators";
import {
  useLMS,
  buildTraineeModuleTranscript,
  buildUnifiedModuleQueue,
  getGradeLetterAndPredicate,
  getQueueSubtypeLabel,
  getQueueVisualKind,
  isUnifiedQueueItemCompleted,
  ModuleMaterial,
  ModuleQuizPackage,
  QUEUE_VISUAL_KIND_STYLES,
  UnifiedModuleQueueItem,
  UserTrainingEnrollment,
} from "@/context/LMSContext";

const TraineeQuizRunner = dynamic(
  () => import("@/components/TraineeQuizRunner").then((m) => m.TraineeQuizRunner),
  {
    ssr: false,
    loading: () => (
      <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
        <div className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 p-5 shadow-2xl">
          <InlineDataLoader label="Menyiapkan Arena Evaluasi & Pengawas..." rows={4} />
        </div>
      </div>
    ),
  }
);

type PortalTab = "dashboard" | "learn" | "grades";
type QueueFilter = "all" | "material" | "quiz" | "games" | "exam";
export default function TraineePortalPage() {
  const {
    currentUser,
    can,
    users,
    modules,
    materials,
    schedules,
    quizPackages,
    enrollments,
    moduleWeights,
    moduleEnabledCategories,
    assessmentSubmissions,
    personalNotesByUserMaterial,
    getQuizPackagesForModule,
    getModuleActiveCategories,
    evaluateEnrollmentEligibility,
    getMaterialLockState,
    getParticipantAttemptCount,
    getTrainingTitle,
    getPlacementName,
    getCompanyName,
    getUserName,
    toggleMaterialComplete,
    saveMaterialNote,
    selfEnrollInModule,
  } = useLMS();

  const [activeTab, setActiveTab] = useState<PortalTab>("dashboard");
  const [queueFilter, setQueueFilter] = useState<QueueFilter>("all");
  const [transcriptFilter, setTranscriptFilter] = useState<"all" | "completed" | "in_progress">("all");
  const [previewTraineeId, setPreviewTraineeId] = useState<string>("");
  const [selectedEnrollmentId, setSelectedEnrollmentId] = useState<number | null>(null);
  const [selectedQueueKey, setSelectedQueueKey] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState<string>("");
  const [activeQuizPkg, setActiveQuizPkg] = useState<ModuleQuizPackage | null>(null);
  const [activeExamMaterial, setActiveExamMaterial] = useState<ModuleMaterial | null>(null);
  const [inspectedCertEnrollmentId, setInspectedCertEnrollmentId] = useState<number | null>(null);
  const [catalogOpen, setCatalogOpen] = useState<boolean>(false);
  const [catalogSearch, setCatalogSearch] = useState<string>("");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncTabFromLocation = () => {
      const p = new URLSearchParams(window.location.search).get("tab");
      if (p === "learn" || p === "quiz") {
        setActiveTab("learn");
      } else if (p === "grades" || p === "transcript") {
        setActiveTab("grades");
      } else {
        setActiveTab("dashboard");
      }
    };
    const handleTabEvent = (ev: Event) => {
      const next = (ev as CustomEvent<string>).detail;
      if (next === "learn" || next === "quiz") {
        setActiveTab("learn");
      } else if (next === "grades" || next === "transcript") {
        setActiveTab("grades");
      } else {
        setActiveTab("dashboard");
      }
    };
    syncTabFromLocation();
    window.addEventListener("popstate", syncTabFromLocation);
    window.addEventListener("lms:trainee-tab-change", handleTabEvent);
    return () => {
      window.removeEventListener("popstate", syncTabFromLocation);
      window.removeEventListener("lms:trainee-tab-change", handleTabEvent);
    };
  }, []);

  const switchPortalTab = (nextTab: PortalTab) => {
    setActiveTab(nextTab);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", nextTab);
      window.history.replaceState(null, "", `${url.pathname}${url.search}`);
      window.dispatchEvent(new CustomEvent("lms:trainee-tab-change", { detail: nextTab }));
    }
  };

  const traineeUsers = useMemo(
    () => users.filter((u) => u.role === "trainee" && u.isActive),
    [users]
  );

  // Determine active trainee identity: logged-in trainee, or preview selection for kepala_admin
  const activeTrainee = useMemo(() => {
    if (currentUser.role === "trainee") return currentUser;
    if (previewTraineeId) {
      return traineeUsers.find((u) => u.id === previewTraineeId) || traineeUsers[0] || currentUser;
    }
    return traineeUsers[0] || currentUser;
  }, [currentUser, previewTraineeId, traineeUsers]);

  // All enrollments belonging to active trainee
  const myEnrollments = useMemo(() => {
    return enrollments.filter(
      (e) => e.traineeId === activeTrainee.id && e.status !== "Cancelled"
    );
  }, [enrollments, activeTrainee]);

  // Academic Transcript strictly derived from modules worked on by active trainee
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

  // Active selected enrollment
  const switchableEnrollments = useMemo(
    () => myEnrollments.filter((e) => e.status !== "Cancelled"),
    [myEnrollments]
  );

  const activeEnrollment: UserTrainingEnrollment | null = useMemo(() => {
    const pool = switchableEnrollments.length > 0 ? switchableEnrollments : myEnrollments;
    if (pool.length === 0) return null;
    if (selectedEnrollmentId) {
      const found = pool.find((e) => e.id === selectedEnrollmentId);
      if (found) return found;
    }
    return pool[0];
  }, [switchableEnrollments, myEnrollments, selectedEnrollmentId]);

  const approvedModules = useMemo(
    () => modules.filter((m) => m.verificationStatus === "Approved"),
    [modules]
  );

  const unjoinedApprovedModules = useMemo(
    () =>
      approvedModules.filter(
        (m) => !switchableEnrollments.some((e) => e.moduleId === m.id)
      ),
    [approvedModules, switchableEnrollments]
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

  const completedIds = activeEnrollment?.completedMaterialIds || [];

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

  const eligibility = useMemo(() => {
    if (!activeEnrollment) return null;
    return evaluateEnrollmentEligibility(activeEnrollment.id);
  }, [activeEnrollment, evaluateEnrollmentEligibility]);

  const moduleQuizPackages = useMemo(() => {
    if (!activeModule) return [];
    return getQuizPackagesForModule(activeModule.id);
  }, [activeModule, getQuizPackagesForModule]);

  const activeCategories = useMemo(() => {
    if (!activeModule) return [];
    return getModuleActiveCategories(activeModule.id);
  }, [activeModule, getModuleActiveCategories]);

  const weights = activeModule
    ? moduleWeights[activeModule.id] || {
      "Pilihan Ganda": 0,
      Esay: 0,
      Tugas: 0,
      "Teka Teki Silang": 0,
      Games: 0,
    }
    : null;

  const mySubmissions = useMemo(() => {
    if (!activeEnrollment) return [];
    return assessmentSubmissions.filter(
      (s) =>
        s.enrollmentId === activeEnrollment.id ||
        (s.moduleId === activeEnrollment.moduleId &&
          s.participantName.toLowerCase() === activeEnrollment.fullName.toLowerCase())
    );
  }, [assessmentSubmissions, activeEnrollment]);

  // Check if module-level rule locks quizzes until core materials are finished
  const nonQuizMaterials = moduleMaterials.filter(
    (m) => m.contentType !== "Quiz" && m.contentType !== "Exam" && !m.isExam
  );
  const allCoreMaterialsDone =
    nonQuizMaterials.length === 0 ||
    nonQuizMaterials.every((m) => completedIds.includes(m.id));
  const quizLockedByModuleRule = Boolean(
    activeModule?.lockTaskUntilMaterialsCompleted && !allCoreMaterialsDone
  );

  // Unified ordered queue combining Materi, Quiz, TTS, Games, Esay, Tugas, and Final Exam
  // in exact Trainer syllabus order
  const unifiedQueue: UnifiedModuleQueueItem[] = useMemo(() => {
    if (!activeModule) return [];
    return buildUnifiedModuleQueue({
      moduleId: activeModule.id,
      materials,
      quizPackages: moduleQuizPackages,
    });
  }, [activeModule, materials, moduleQuizPackages]);

  const isQueueItemDone = (item: UnifiedModuleQueueItem): boolean =>
    isUnifiedQueueItemCompleted({
      item,
      completedMaterialIds: completedIds,
      submissions: mySubmissions,
      enrollment: activeEnrollment,
    });

  // Compute lock states across full sequential queue so unworked/pending prerequisite items are disabled & locked
  const queueLockMap = useMemo(() => {
    const map = new Map<
      string,
      { locked: boolean; reason?: string; missingRequirements: string[] }
    >();
    let firstUnfinishedPrior: UnifiedModuleQueueItem | null = null;

    for (const item of unifiedQueue) {
      let locked = false;
      let reason: string | undefined;
      let missingRequirements: string[] = [];

      if (activeEnrollment) {
        if (item.material) {
          const evalLock = getMaterialLockState(activeEnrollment.id, item.material.id);
          if (evalLock && evalLock.locked) {
            locked = true;
            reason = evalLock.reason;
            missingRequirements = [...(evalLock.missingRequirements || [])];
          }
        } else if (item.kind === "quiz" && quizLockedByModuleRule) {
          locked = true;
          reason =
            "Selesaikan seluruh materi teori & praktik modul sebelum mengerjakan evaluasi ini.";
          missingRequirements = [
            `Tuntaskan ${
              nonQuizMaterials.filter((m) => !completedIds.includes(m.id)).length
            } materi teori/praktik modul`,
          ];
        }

        const itemDone = isUnifiedQueueItemCompleted({
          item,
          completedMaterialIds: completedIds,
          submissions: mySubmissions,
          enrollment: activeEnrollment,
        });

        if (
          !itemDone &&
          firstUnfinishedPrior &&
          !item.material?.quizIsManuallyUnlocked
        ) {
          const seqMsg = `Selesaikan item #${firstUnfinishedPrior.queueOrder} (${firstUnfinishedPrior.title}) terlebih dahulu`;
          if (!missingRequirements.includes(seqMsg)) {
            missingRequirements.push(seqMsg);
          }
          if (!locked) {
            locked = true;
            reason = seqMsg;
          }
        }

        if (!itemDone && !firstUnfinishedPrior) {
          firstUnfinishedPrior = item;
        }
      }

      map.set(item.key, { locked, reason, missingRequirements });
    }
    return map;
  }, [
    unifiedQueue,
    activeEnrollment,
    completedIds,
    mySubmissions,
    quizLockedByModuleRule,
    nonQuizMaterials,
    getMaterialLockState,
  ]);

  const getQueueItemLockState = (
    item: UnifiedModuleQueueItem
  ): { locked: boolean; reason?: string; missingRequirements: string[] } =>
    queueLockMap.get(item.key) || { locked: false, missingRequirements: [] };

  const filteredQueue = useMemo(() => {
    if (queueFilter === "all") return unifiedQueue;
    return unifiedQueue.filter((item) => getQueueVisualKind(item) === queueFilter);
  }, [unifiedQueue, queueFilter]);

  const selectedQueueItem: UnifiedModuleQueueItem | null = useMemo(() => {
    if (unifiedQueue.length === 0) return null;
    if (selectedQueueKey) {
      const found = unifiedQueue.find((it) => it.key === selectedQueueKey);
      if (found) return found;
    }
    return (
      unifiedQueue.find((it) => !isQueueItemDone(it) && !getQueueItemLockState(it).locked) ||
      unifiedQueue.find((it) => !getQueueItemLockState(it).locked) ||
      unifiedQueue[0]
    );
  }, [unifiedQueue, selectedQueueKey, completedIds, mySubmissions, activeEnrollment]);

  const selectedMaterial = selectedQueueItem?.material || null;
  const selectedQueueIdx = selectedQueueItem
    ? unifiedQueue.findIndex((it) => it.key === selectedQueueItem.key)
    : -1;
  const prevQueueItem = selectedQueueIdx > 0 ? unifiedQueue[selectedQueueIdx - 1] : null;
  const nextQueueItem =
    selectedQueueIdx >= 0 && selectedQueueIdx < unifiedQueue.length - 1
      ? unifiedQueue[selectedQueueIdx + 1]
      : null;

  const firstUnlockablePrerequisite = useMemo(() => {
    return (
      unifiedQueue.find(
        (it) =>
          it.kind === "material" &&
          !isQueueItemDone(it) &&
          !getQueueItemLockState(it).locked
      ) ||
      unifiedQueue.find((it) => !getQueueItemLockState(it).locked) ||
      null
    );
  }, [unifiedQueue, completedIds, mySubmissions, activeEnrollment]);

  const [noteSavedStatus, setNoteSavedStatus] = useState<string>("");

  // Sync note draft isolated by (activeTrainee.id, selectedMaterial.id)
  useEffect(() => {
    if (activeEnrollment && selectedMaterial) {
      const isolated =
        personalNotesByUserMaterial[activeTrainee.id]?.[selectedMaterial.id] ??
        activeEnrollment.materialNotes?.[selectedMaterial.id] ??
        "";
      setNoteDraft(isolated);
      setNoteSavedStatus("");
    } else {
      setNoteDraft("");
    }
  }, [activeEnrollment, selectedMaterial, activeTrainee.id, personalNotesByUserMaterial]);

  // Debounced autosave for personal notes
  useEffect(() => {
    if (!activeEnrollment || !selectedMaterial) return;
    const savedVal =
      personalNotesByUserMaterial[activeTrainee.id]?.[selectedMaterial.id] ??
      activeEnrollment.materialNotes?.[selectedMaterial.id] ??
      "";
    if (noteDraft === savedVal) return;
    const handle = setTimeout(() => {
      saveMaterialNote(activeEnrollment.id, selectedMaterial.id, noteDraft);
      setNoteSavedStatus("Tersimpan otomatis");
    }, 700);
    return () => clearTimeout(handle);
  }, [
    noteDraft,
    activeEnrollment,
    selectedMaterial,
    activeTrainee.id,
    personalNotesByUserMaterial,
    saveMaterialNote,
  ]);

  const { notify } = useFeedback();

  const showToast = (msg: string) => {
    notify({
      type: "success",
      title: "Portal Peserta",
      message: msg,
      category: "Pembelajaran",
    });
  };

  // Unified Summary KPIs
  const totalQueueCount = unifiedQueue.length;
  const completedQueueCount = unifiedQueue.filter((it) => isQueueItemDone(it)).length;
  const progressPercent =
    totalQueueCount > 0 ? Math.round((completedQueueCount / totalQueueCount) * 100) : 0;

  const materialTypeIcon = (type: ModuleMaterial["contentType"]) => {
    switch (type) {
      case "Video":
        return Play;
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
      case "Quiz":
        return Gamepad2;
      case "Exam":
        return ClipboardList;
    }
  };

  const canPrintCertificate = Boolean(
    activeEnrollment &&
    activeEnrollment.certificateStatus !== "revoked" &&
    eligibility?.isEligibleForCertificate
  );

  const traineeInitials = (activeTrainee.fullName || "TR")
    .split(" ")
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div className="space-y-6">
      {/* Minimalist Portal Header */}
      <div className="bg-white rounded-2xl p-5 sm:p-7 border border-slate-200/90 shadow-sm flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
        <div className="flex items-start gap-4 min-w-0">
          <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-slate-900 text-white flex items-center justify-center font-semibold text-base sm:text-lg shrink-0">
            {traineeInitials}
          </div>
          <div className="space-y-1 min-w-0">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[11px] font-medium">
              <GraduationCap className="w-3.5 h-3.5" />
              <span>Portal Peserta Pelatihan</span>
            </div>
            <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold text-slate-900 tracking-tight truncate">
              Halo, {activeTrainee.fullName}
            </h1>
            <p className="text-xs text-slate-500 truncate">
              {getCompanyName(activeTrainee.companyId)} • Unit:{" "}
              <strong className="text-slate-800">{getPlacementName(activeTrainee.placementId)}</strong>
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-3 shrink-0 lg:items-end w-full lg:w-auto">
          {currentUser.role === "kepala_admin" && (
            <div className="flex items-center gap-2 rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 self-start lg:self-end">
              <UserCheck className="w-3.5 h-3.5 text-blue-600 shrink-0" />
              <span className="text-xs font-medium text-slate-600 shrink-0">
                Preview Peserta:
              </span>
              <select
                value={activeTrainee.id}
                onChange={(e) => {
                  setPreviewTraineeId(e.target.value);
                  setSelectedEnrollmentId(null);
                  setSelectedQueueKey(null);
                  setQueueFilter("all");
                }}
                className="text-xs font-semibold bg-white border border-slate-200 rounded-lg px-2.5 py-1 text-slate-900 min-w-[140px] outline-none focus:border-blue-500"
              >
                {traineeUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Active Learning Context Switcher + Catalog Trigger */}
          <div className="w-full lg:w-[400px] xl:w-[430px] rounded-2xl bg-slate-50/90 border border-slate-200/90 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                <Layers className="w-3.5 h-3.5 text-blue-600" />
                <span>Ruang Belajar Aktif</span>
              </span>
              <div className="flex items-center gap-1.5 text-[10px] font-semibold">
                <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700 tabular-nums">
                  {switchableEnrollments.length} Diikuti
                </span>
                {activeEnrollment && (
                  <span
                    className={`px-2 py-0.5 rounded-full border tabular-nums ${
                      activeEnrollment.status === "Completed"
                        ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                        : "bg-blue-50 border-blue-200 text-blue-700"
                    }`}
                  >
                    {completedQueueCount}/{totalQueueCount} Item ({progressPercent}%)
                  </span>
                )}
              </div>
            </div>

            {switchableEnrollments.length > 0 && activeEnrollment ? (
              <select
                aria-label="Pilih Ruang Belajar Modul Aktif"
                value={activeEnrollment.id}
                onChange={(e) => {
                  const nextId = Number(e.target.value);
                  setSelectedEnrollmentId(nextId);
                  setSelectedQueueKey(null);
                  setQueueFilter("all");
                  const chosen = switchableEnrollments.find((en) => en.id === nextId);
                  const chosenMod = chosen
                    ? modules.find((m) => m.id === chosen.moduleId)
                    : null;
                  if (chosenMod) {
                    showToast(
                      `Ruang belajar beralih ke ${chosenMod.moduleCode} — ${chosenMod.moduleTitle}.`
                    );
                  }
                }}
                className="w-full text-xs font-semibold rounded-xl bg-white border border-slate-200 px-3 py-2 text-slate-900 outline-none focus:border-blue-500 shadow-2xs"
              >
                {switchableEnrollments.map((enr) => {
                  const mod = modules.find((m) => m.id === enr.moduleId);
                  const prog = enrollmentProgressMap.get(enr.id);
                  const progSuffix = prog
                    ? ` • ${prog.percent}% (${enr.status === "Completed" ? "Selesai" : "Berjalan"})`
                    : "";
                  return (
                    <option key={enr.id} value={enr.id}>
                      {mod
                        ? `${mod.moduleCode} — ${mod.moduleTitle}${progSuffix}`
                        : `Modul #${enr.moduleId}${progSuffix}`}
                    </option>
                  );
                })}
              </select>
            ) : (
              <div className="text-[11px] text-slate-500 bg-white border border-dashed border-slate-300 rounded-xl px-3 py-2">
                Belum ada modul aktif. Ambil modul dari katalog untuk mulai belajar.
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              {activeEnrollment && (
                activeTab === "grades" ? (
                  enrollmentProgressMap.get(activeEnrollment.id)?.isWorked ? (
                    <Link
                      href={`/trainee-portal/transcript/${activeEnrollment.id}`}
                      onClick={() =>
                        dispatchNavigationStart(
                          `/trainee-portal/transcript/${activeEnrollment.id}`
                        )
                      }
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-blue-600 text-white text-[11px] font-semibold transition"
                    >
                      <Award className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Dokumen Modul Ini</span>
                      <ArrowRight className="w-3 h-3 shrink-0" />
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={() => switchPortalTab("learn")}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold transition"
                    >
                      <BookOpen className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Mulai Kerjakan Modul</span>
                      <ArrowRight className="w-3 h-3 shrink-0" />
                    </button>
                  )
                ) : activeTab === "learn" ? (
                  <Link
                    href={`/trainee-portal/transcript/${activeEnrollment.id}`}
                    onClick={() =>
                      dispatchNavigationStart(
                        `/trainee-portal/transcript/${activeEnrollment.id}`
                      )
                    }
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 text-[11px] font-semibold transition"
                  >
                    <FileText className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    <span className="truncate">Rincian, Raport &amp; Sertifikat</span>
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => switchPortalTab("learn")}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold transition"
                  >
                    <Play className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Lanjutkan Belajar</span>
                    <ArrowRight className="w-3 h-3 shrink-0" />
                  </button>
                )
              )}
            </div>
          </div>
        </div>
      </div>

      {!activeEnrollment || !activeModule ? (
        <div className="bg-white rounded-2xl p-10 border border-slate-200 shadow-sm text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-center">
            <BookOpen className="w-6 h-6 text-slate-400" />
          </div>
          <h2 className="text-base font-bold text-slate-900">
            Belum Ada Program Pelatihan Terdaftar
          </h2>
          <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
            Pilih dan ikuti modul pelatihan resmi Training Center yang tersedia di katalog untuk mulai belajar dan meraih sertifikat.
          </p>
          {approvedModules.length > 0 && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setCatalogOpen(true)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs transition"
              >
                <Plus className="w-4 h-4" />
                <span>Jelajahi Katalog Modul ({approvedModules.length})</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* TAB 1: DASHBOARD */}
          {activeTab === "dashboard" && (
            <div className="space-y-6">
              <StaggerContainer className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <StaggerItem className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-sm flex flex-col justify-between space-y-3">
                  <div className="text-xs font-medium text-slate-500">
                    Progres Antrian Belajar
                  </div>
                  <div>
                    <div className="text-3xl font-bold text-blue-600 tabular-nums">
                      {progressPercent}%
                    </div>
                    <div className="mt-2.5 w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-blue-600 transition-all duration-500"
                        style={{ width: `${Math.min(100, progressPercent)}%` }}
                      />
                    </div>
                  </div>
                  <div className="text-xs text-slate-500 tabular-nums">
                    {completedQueueCount} dari {totalQueueCount} item (materi &amp; quiz) selesai
                  </div>
                </StaggerItem>

                <StaggerItem className="bg-gradient-to-br from-blue-600 to-blue-700 text-white rounded-2xl p-5 shadow-md flex flex-col justify-between space-y-3">
                  <div className="text-xs font-medium text-blue-100">
                    Nilai Akhir
                  </div>
                  <div className="text-3xl font-bold text-white tabular-nums">
                    {activeEnrollment.finalGrade.toFixed(1)}
                  </div>
                  <div className="text-xs text-blue-100">
                    Ambang Kelulusan (KKM): {activeModule.passingGrade}
                  </div>
                </StaggerItem>

                <StaggerItem className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-sm flex flex-col justify-between space-y-3">
                  <div className="text-xs font-medium text-slate-500">
                    Status Pelatihan
                  </div>
                  <div className="text-xl font-bold text-slate-900">
                    {activeEnrollment.status}
                  </div>
                  <div>
                    <span
                      className={`inline-block text-[11px] font-medium px-2.5 py-0.5 rounded-full border ${activeEnrollment.isPassed
                        ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                        : "bg-amber-50 border-amber-200 text-amber-700"
                        }`}
                    >
                      {activeEnrollment.isPassed ? "Memenuhi KKM" : "Belum Memenuhi KKM"}
                    </span>
                  </div>
                </StaggerItem>

                <StaggerItem className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-sm flex flex-col justify-between space-y-3">
                  <div className="text-xs font-medium text-slate-500">
                    Instruktur &amp; Jam
                  </div>
                  <div className="text-sm font-bold text-slate-900 truncate">
                    {getUserName(activeEnrollment.trainerId)}
                  </div>
                  <div className="text-xs text-slate-500">
                    {activeEnrollment.hours} Jam ({activeEnrollment.method})
                  </div>
                </StaggerItem>
              </StaggerContainer>

              <div className="bg-white rounded-2xl p-6 border border-slate-200/90 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-2">
                  <span className="inline-block text-xs font-medium px-3 py-0.5 rounded-full bg-blue-50 text-blue-700">
                    {activeModule.moduleCode} • {getTrainingTitle(activeEnrollment.trainingNameId)}
                  </span>
                  <h2 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
                    {activeModule.moduleTitle}
                  </h2>
                  <p className="text-xs text-slate-500 max-w-2xl leading-relaxed">
                    {activeModule.syllabusSummary}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => switchPortalTab("learn")}
                    className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs flex items-center gap-2 transition"
                  >
                    <span>Buka Materi &amp; Antrian Quiz</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => switchPortalTab("grades")}
                    className="px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-medium transition"
                  >
                    Lihat Transkrip &amp; Sertifikat
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-sm space-y-3 text-xs">
                  <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-2.5">
                    Jadwal Batch &amp; Presensi Saya
                  </h3>
                  {linkedBatchSchedule ? (
                    <div className="space-y-2 text-slate-600">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-full">
                          {linkedBatchSchedule.batchCode}
                        </span>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${linkedBatchSchedule.attendanceMap?.[activeEnrollment.id]?.status === "Hadir"
                            ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                            : "bg-slate-50 border-slate-200 text-slate-700"
                            }`}
                        >
                          Presensi:{" "}
                          {linkedBatchSchedule.attendanceMap?.[activeEnrollment.id]?.status ||
                            "Belum Dicatat"}
                        </span>
                      </div>
                      <div>
                        Tanggal:{" "}
                        <strong className="text-slate-900">
                          {linkedBatchSchedule.startDate} s/d {linkedBatchSchedule.endDate}
                        </strong>{" "}
                        <span>
                          ({linkedBatchSchedule.startTime}-{linkedBatchSchedule.endTime})
                        </span>
                      </div>
                      <div>
                        Lokasi / Link:{" "}
                        <strong className="text-slate-900">
                          {getPlacementName(linkedBatchSchedule.placementId)} •{" "}
                          {linkedBatchSchedule.roomOrLink}
                        </strong>
                      </div>
                    </div>
                  ) : (
                    <p className="text-slate-500 bg-slate-50 p-3 rounded-xl border border-slate-200/70">
                      Anda belum ditautkan ke batch jadwal tatap muka/online khusus.
                    </p>
                  )}
                </div>

                {eligibility && (
                  <div className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-sm space-y-3 text-xs">
                    <h3 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-2.5">
                      Checklist Syarat Kelulusan &amp; E-Sertifikat
                    </h3>
                    <div className="space-y-2">
                      {eligibility.requirements.map((req) => (
                        <div
                          key={req.key}
                          className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50/70 border border-slate-200/70"
                        >
                          <span
                            className={`inline-flex items-center gap-2 font-medium ${req.met ? "text-emerald-700" : "text-amber-700"
                              }`}
                          >
                            {req.met ? (
                              <CheckCircle2 className="w-4 h-4 shrink-0" />
                            ) : (
                              <Clock className="w-4 h-4 shrink-0" />
                            )}
                            <span>{req.label}</span>
                          </span>
                          <span className="text-[11px] text-slate-500 text-right shrink-0">
                            {req.detail}
                          </span>
                        </div>
                      ))}
                    </div>
                    {canPrintCertificate && activeEnrollment && (
                      <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-emerald-700">
                          Semua syarat terpenuhi — E-Sertifikat siap di-inspect!
                        </span>
                        <button
                          type="button"
                          onClick={() => setInspectedCertEnrollmentId(activeEnrollment.id)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-semibold transition"
                        >
                          <Award className="w-3.5 h-3.5" />
                          <span>Inspect Sertifikat</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: UNIFIED STUDY & ASSESSMENT QUEUE */}
          {activeTab === "learn" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left 5 Cols: Ordered Syllabus + Quiz Queue */}
              <div className="lg:col-span-5 bg-white rounded-2xl p-5 border border-slate-200/90 shadow-sm space-y-3.5 lg:sticky lg:top-24">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3 gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Antrian Materi &amp; Evaluasi
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Urutan terpadu sesuai silabus resmi Trainer
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-blue-700 bg-blue-50 px-2.5 py-1 rounded-full shrink-0 tabular-nums">
                    {completedQueueCount}/{totalQueueCount} Selesai
                  </span>
                </div>

                <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                  <div
                    className="bg-emerald-500 rounded-full h-full transition-all duration-300"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>

                {/* Filter Pills: 4 Distinct Types (Materi, Quiz, Games, Ujian) */}
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-1 bg-slate-100 rounded-xl p-1 text-[11px] font-medium">
                  {(
                    [
                      {
                        id: "all",
                        label: `Semua (${unifiedQueue.length})`,
                        activeCls: "bg-white text-slate-900 font-semibold shadow-xs",
                      },
                      {
                        id: "material",
                        label: `Materi (${
                          unifiedQueue.filter((i) => getQueueVisualKind(i) === "material")
                            .length
                        })`,
                        activeCls: "bg-white text-sky-700 font-semibold shadow-xs",
                      },
                      {
                        id: "quiz",
                        label: `Quiz (${
                          unifiedQueue.filter((i) => getQueueVisualKind(i) === "quiz").length
                        })`,
                        activeCls: "bg-white text-violet-700 font-semibold shadow-xs",
                      },
                      {
                        id: "games",
                        label: `Games (${
                          unifiedQueue.filter((i) => getQueueVisualKind(i) === "games").length
                        })`,
                        activeCls: "bg-white text-orange-700 font-semibold shadow-xs",
                      },
                      {
                        id: "exam",
                        label: `Ujian (${
                          unifiedQueue.filter((i) => getQueueVisualKind(i) === "exam").length
                        })`,
                        activeCls: "bg-white text-rose-700 font-semibold shadow-xs",
                      },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setQueueFilter(f.id)}
                      className={`py-1.5 px-1.5 rounded-lg transition-all truncate ${
                        queueFilter === f.id
                          ? f.activeCls
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <div className="space-y-2 pt-1 max-h-[62vh] overflow-y-auto pr-0.5">
                  {filteredQueue.length === 0 ? (
                    <div className="p-6 rounded-xl border border-dashed border-slate-300 text-center text-xs text-slate-500">
                      Tidak ada item pada kategori filter ini.
                    </div>
                  ) : (
                    filteredQueue.map((item) => {
                      const lockState = getQueueItemLockState(item);
                      const isDone = isQueueItemDone(item);
                      const isSelected = !lockState.locked && selectedQueueItem?.key === item.key;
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

                      const categoryIcon = () => {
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
                          ? materialTypeIcon(item.material.contentType)
                          : BookOpen;
                      };
                      const CategoryIcon = categoryIcon();
                      const ItemIcon = lockState.locked ? Lock : CategoryIcon;

                      const subtypeLabel = getQueueSubtypeLabel(item);

                      return (
                        <button
                          key={item.key}
                          type="button"
                          disabled={lockState.locked}
                          aria-disabled={lockState.locked}
                          onClick={() => {
                            if (lockState.locked) return;
                            setSelectedQueueKey(item.key);
                          }}
                          className={`w-full text-left p-3 rounded-xl border transition-all flex items-start gap-3 ${
                            lockState.locked
                              ? "bg-slate-100/80 border-slate-200/90 border-l-4 border-l-slate-300 opacity-65 cursor-not-allowed"
                              : isSelected
                                ? `bg-blue-50/70 border-blue-500 ${vStyle.stripClass} ring-2 ring-blue-500/15`
                                : `bg-white border-slate-200/90 ${vStyle.stripClass} hover:border-slate-300 hover:bg-slate-50/50`
                          }`}
                        >
                          <div className="relative shrink-0">
                            <div
                              className={`w-9 h-9 rounded-xl border flex items-center justify-center ${
                                lockState.locked
                                  ? "bg-slate-200/80 border-slate-300 text-slate-500"
                                  : isSelected
                                    ? vStyle.iconActiveClass
                                    : vStyle.iconIdleClass
                              }`}
                            >
                              <ItemIcon className="w-4 h-4 shrink-0" />
                            </div>
                            {!lockState.locked && isDone && !isPendingReview && (
                              <span
                                title="Selesai"
                                className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-emerald-500 border-2 border-white text-white flex items-center justify-center shadow-2xs"
                              >
                                <CheckCircle2 className="w-2.5 h-2.5" />
                              </span>
                            )}
                          </div>

                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-slate-500">
                              <span className="px-1.5 py-0.2 rounded bg-slate-100 text-slate-700 font-semibold tabular-nums">
                                #{item.queueOrder}
                              </span>
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                  lockState.locked
                                    ? "bg-slate-200 text-slate-600 border border-slate-300"
                                    : vStyle.badgeClass
                                }`}
                              >
                                {vStyle.groupLabel}
                                {visualKind !== "exam" ? ` • ${subtypeLabel}` : ""}
                              </span>
                              <span>• {item.estimatedMinutes} mnt</span>
                            </div>
                            <div
                              className={`text-xs font-semibold leading-snug ${
                                lockState.locked ? "text-slate-500" : "text-slate-900"
                              }`}
                            >
                              {item.title}
                            </div>

                            {lockState.locked ? (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-200/90 text-slate-700 border border-slate-300">
                                  <Lock className="w-2.5 h-2.5" />
                                  <span>Belum Dikerjakan • Terkunci</span>
                                </span>
                                {lockState.reason && (
                                  <span className="text-[10px] text-slate-500 leading-tight">
                                    {lockState.reason}
                                  </span>
                                )}
                              </div>
                            ) : item.kind === "quiz" && isPendingReview ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                                <Hourglass className="w-2.5 h-2.5" />
                                Menunggu Koreksi Trainer
                              </span>
                            ) : item.kind === "quiz" && matchedSub ? (
                              <span
                                className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border tabular-nums ${
                                  isQuizPassed
                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                    : "bg-rose-50 text-rose-700 border-rose-200"
                                }`}
                              >
                                <CheckCircle2 className="w-2.5 h-2.5" />
                                <span>
                                  Skor: {matchedSub.score}/100
                                  {!isQuizPassed ? ` (Remedial < ${subPassingGrade})` : ""}
                                </span>
                              </span>
                            ) : item.kind === "exam" && activeEnrollment.finalExamScore !== undefined ? (
                              <span
                                className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border tabular-nums ${
                                  activeEnrollment.finalExamPassed
                                    ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                                    : "bg-rose-50 border-rose-200 text-rose-700"
                                }`}
                              >
                                <ShieldCheck className="w-2.5 h-2.5" />
                                <span>
                                  Skor: {activeEnrollment.finalExamScore}/100 (
                                  {activeEnrollment.finalExamPassed ? "Lulus" : "Remedial"})
                                </span>
                              </span>
                            ) : isDone ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <CheckCircle2 className="w-2.5 h-2.5" />
                                <span>Selesai Dipelajari</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                                <Play className="w-2.5 h-2.5" />
                                <span>Giliran Anda • Belum Dikerjakan</span>
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Right 7 Cols: Study + Quiz + Exam Workspace */}
              <div className="lg:col-span-7 space-y-4">
                {selectedQueueItem ? (
                  (() => {
                    const itemLock = getQueueItemLockState(selectedQueueItem);
                    const itemDone = isQueueItemDone(selectedQueueItem);
                    const resolvedPkg =
                      selectedQueueItem.quizPackage ||
                      (selectedQueueItem.material
                        ? moduleQuizPackages.find(
                          (p) =>
                            p.id === String(selectedQueueItem.material?.quizId || "") ||
                            p.title.trim().toLowerCase() ===
                            selectedQueueItem.material?.materialTitle.trim().toLowerCase()
                        )
                        : undefined);

                      const selectedVisualKind = getQueueVisualKind(selectedQueueItem);
                      const selectedVStyle = QUEUE_VISUAL_KIND_STYLES[selectedVisualKind];
                      const HeaderVisualIcon = (() => {
                        if (selectedVisualKind === "exam") return ShieldCheck;
                        if (selectedVisualKind === "games") {
                          return resolvedPkg?.category === "Teka Teki Silang"
                            ? Grid3X3
                            : Gamepad2;
                        }
                        if (selectedVisualKind === "quiz") {
                          if (resolvedPkg?.category === "Pilihan Ganda") return ListChecks;
                          if (resolvedPkg?.category === "Esay") return SquarePen;
                          if (resolvedPkg?.category === "Tugas") return Briefcase;
                          return ClipboardList;
                        }
                        return selectedQueueItem.material
                          ? materialTypeIcon(selectedQueueItem.material.contentType)
                          : BookOpen;
                      })();

                      return (
                      <div className="bg-white rounded-2xl p-6 border border-slate-200/90 shadow-sm space-y-5">
                        {/* Queue Item Header */}
                        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="inline-block text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-slate-900 text-white tabular-nums">
                                Antrian #{selectedQueueItem.queueOrder} / {totalQueueCount}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full ${selectedVStyle.badgeClass}`}
                              >
                                <HeaderVisualIcon className="w-3 h-3" />
                                <span>
                                  {selectedVStyle.groupLabel}
                                  {selectedVisualKind !== "exam"
                                    ? ` • ${
                                        selectedVisualKind === "quiz" ||
                                        selectedVisualKind === "games"
                                          ? resolvedPkg?.category ||
                                            selectedVStyle.groupLabel
                                          : selectedQueueItem.material?.contentType ||
                                            "Materi"
                                      }`
                                    : " Akhir"}
                                </span>
                              </span>
                              <span className="inline-block text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 tabular-nums">
                                {selectedQueueItem.estimatedMinutes} menit
                              </span>
                            </div>
                            <h2 className="text-lg sm:text-xl font-bold text-slate-900 mt-2.5 leading-snug">
                              {selectedQueueItem.title}
                            </h2>
                          </div>

                          {selectedQueueItem.kind === "quiz" ||
                            selectedQueueItem.kind === "exam" ? (
                            <span
                              className={`px-3.5 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-2 border shrink-0 ${itemLock.locked
                                ? "bg-amber-50 border-amber-200 text-amber-700"
                                : itemDone
                                  ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                                  : "bg-slate-50 border-slate-200 text-slate-600"
                                }`}
                            >
                              {itemLock.locked ? (
                                <Lock className="w-4 h-4" />
                              ) : (
                                <CheckCircle2 className="w-4 h-4" />
                              )}
                              <span>
                                {itemLock.locked
                                  ? "Terkunci Prasyarat"
                                  : itemDone
                                    ? "Evaluasi Tercatat"
                                    : "Otomatis Selesai Saat Submit"}
                              </span>
                            </span>
                          ) : selectedQueueItem.material ? (
                            <button
                              type="button"
                              disabled={itemLock.locked}
                              onClick={() => {
                                if (!selectedQueueItem.material || itemLock.locked) return;
                                const wasDone = completedIds.includes(
                                  selectedQueueItem.material.id
                                );
                                toggleMaterialComplete(
                                  activeEnrollment.id,
                                  selectedQueueItem.material.id
                                );
                                showToast(
                                  wasDone
                                    ? "Status materi dikembalikan ke belum selesai."
                                    : "Materi ditandai selesai!"
                                );
                              }}
                              className={`px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 transition shrink-0 disabled:opacity-45 disabled:cursor-not-allowed ${completedIds.includes(selectedQueueItem.material.id)
                                ? "bg-emerald-50 border border-emerald-200 text-emerald-700"
                                : "bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs"
                                }`}
                            >
                              {itemLock.locked ? (
                                <Lock className="w-4 h-4" />
                              ) : (
                                <CheckCircle2 className="w-4 h-4" />
                              )}
                              <span>
                                {itemLock.locked
                                  ? "Terkunci"
                                  : completedIds.includes(selectedQueueItem.material.id)
                                    ? "Selesai (Klik untuk Batal)"
                                    : "Tandai Materi Selesai"}
                              </span>
                            </button>
                          ) : null}
                        </div>

                        {/* Locked Prerequisite Gate */}
                        {itemLock.locked ? (
                          <div className="p-6 rounded-xl bg-amber-50/70 border border-amber-200 space-y-4">
                            <div className="flex items-start gap-3">
                              <div className="w-10 h-10 rounded-xl bg-white border border-amber-200 flex items-center justify-center shrink-0">
                                <Lock className="w-5 h-5 text-amber-600" />
                              </div>
                              <div className="space-y-1">
                                <div className="text-xs font-semibold text-amber-700">
                                  Akses Item Antrian #{selectedQueueItem.queueOrder} Terkunci
                                </div>
                                <h3 className="text-base font-bold text-slate-900">
                                  Selesaikan Prasyarat Terlebih Dahulu
                                </h3>
                                <p className="text-xs text-slate-600 leading-relaxed">
                                  {itemLock.reason ||
                                    "Trainer menetapkan prasyarat sebelum item ini dapat dibuka."}
                                </p>
                              </div>
                            </div>

                            {itemLock.missingRequirements.length > 0 && (
                              <ul className="space-y-1.5 rounded-xl bg-white border border-amber-200/70 p-3.5 text-xs text-slate-800">
                                {itemLock.missingRequirements.map((req, idx) => (
                                  <li key={idx} className="flex items-center gap-2 font-medium">
                                    <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                                    <span>{req}</span>
                                  </li>
                                ))}
                              </ul>
                            )}

                            {firstUnlockablePrerequisite &&
                              firstUnlockablePrerequisite.key !== selectedQueueItem.key && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSelectedQueueKey(firstUnlockablePrerequisite.key)
                                  }
                                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs transition"
                                >
                                  <span>
                                    Lanjut ke #{firstUnlockablePrerequisite.queueOrder}:{" "}
                                    {firstUnlockablePrerequisite.title}
                                  </span>
                                  <ArrowRight className="w-3.5 h-3.5" />
                                </button>
                              )}
                          </div>
                        ) : selectedQueueItem.kind === "exam" && selectedQueueItem.material ? (
                          <div className="p-6 sm:p-8 rounded-2xl bg-slate-900 text-white space-y-4 text-center">
                            <div className="w-12 h-12 mx-auto rounded-xl bg-blue-600 flex items-center justify-center">
                              <ShieldCheck className="w-6 h-6 text-amber-300" />
                            </div>
                            <div>
                              <span className="text-[11px] font-medium px-3 py-1 rounded-full bg-white/10 text-amber-300 border border-amber-400/30">
                                Ujian Akhir • Fullscreen &amp; Proctoring
                              </span>
                              <h3 className="text-lg font-bold text-white mt-3">
                                {selectedQueueItem.material.materialTitle}
                              </h3>
                            </div>
                            <p className="text-xs text-slate-300 max-w-md mx-auto leading-relaxed">
                              Ujian ini menggunakan timer hitung mundur (
                              {selectedQueueItem.material.estimatedMinutes} menit), auto-submit
                              otomatis saat waktu habis, serta pengawasan mode Fullscreen &amp;
                              Proctoring.
                            </p>
                            {activeEnrollment.finalExamScore !== undefined && (
                              <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-white/10 text-xs font-medium">
                                <span>Skor Terakhir:</span>
                                <span className="text-amber-300 font-bold tabular-nums">
                                  {activeEnrollment.finalExamScore} / 100
                                </span>
                                <span
                                  className={
                                    activeEnrollment.finalExamPassed
                                      ? "text-emerald-400 font-semibold"
                                      : "text-rose-300 font-semibold"
                                  }
                                >
                                  ({activeEnrollment.finalExamPassed ? "Lulus" : "Belum Lulus"})
                                </span>
                              </div>
                            )}
                            <div className="pt-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setActiveExamMaterial(selectedQueueItem.material || null)
                                }
                                className="px-6 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-semibold transition"
                              >
                                {activeEnrollment.finalExamScore !== undefined
                                  ? "Kerjakan Ulang Ujian Akhir (Fullscreen)"
                                  : "Mulai Ujian Akhir (Fullscreen)"}
                              </button>
                            </div>
                          </div>
                        ) : selectedQueueItem.kind === "quiz" ? (
                          resolvedPkg ? (
                            (() => {
                              const lastSub = [...mySubmissions]
                                .sort((a, b) => b.id - a.id)
                                .find(
                                  (s) =>
                                    !s.isExam &&
                                    (s.quizPackageId === resolvedPkg.id ||
                                      s.category === resolvedPkg.category)
                                );
                              const isPendingReview = lastSub?.reviewStatus === "pending_review";
                              const currentCatScore =
                                activeEnrollment.quizScores[resolvedPkg.category];
                              const usedAttempts = getParticipantAttemptCount({
                                moduleId: activeModule.id,
                                category: resolvedPkg.category,
                                quizPackageId: resolvedPkg.id,
                                enrollmentId: activeEnrollment.id,
                                participantName: activeEnrollment.fullName,
                                isExam: false,
                              });
                              const attemptLimitReached =
                                Boolean(resolvedPkg.attemptLimit && resolvedPkg.attemptLimit > 0) &&
                                usedAttempts >= (resolvedPkg.attemptLimit || 0);

                                return (
                                <div className={`p-5 sm:p-6 rounded-2xl border space-y-5 ${selectedVStyle.workspaceTintClass}`}>
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-3">
                                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${selectedVStyle.headerIconClass}`}>
                                        <HeaderVisualIcon className="w-5 h-5" />
                                      </div>
                                      <div>
                                        <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full mb-1 ${selectedVStyle.badgeClass}`}>
                                          {selectedVStyle.groupLabel} • {resolvedPkg.category}
                                        </span>
                                        <h3 className="text-sm sm:text-base font-bold text-slate-900">
                                          {resolvedPkg.title}
                                        </h3>
                                      </div>
                                    </div>
                                    <span className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-white border border-slate-200 text-slate-600">
                                      {selectedQueueItem.isInsertedInSyllabus
                                        ? "Disisipkan dalam Silabus"
                                        : "Evaluasi Modul"}
                                    </span>
                                  </div>

                                  {resolvedPkg.description && (
                                    <p className="text-xs text-slate-600 rounded-xl bg-white p-3.5 border border-slate-200 leading-relaxed">
                                      {resolvedPkg.description}
                                    </p>
                                  )}

                                  {resolvedPkg.instructions && (
                                    <div className="text-xs text-slate-800 rounded-xl bg-blue-50/70 p-3.5 border border-blue-200/70">
                                      <strong className="text-blue-700 block mb-0.5 font-semibold">
                                        Instruksi Pengerjaan:
                                      </strong>
                                      {resolvedPkg.instructions}
                                    </div>
                                  )}

                                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                                    <div className="bg-white rounded-xl p-3.5 border border-slate-200">
                                      <div className="text-[11px] text-slate-500">
                                        Standar KKM
                                      </div>
                                      <div className="font-bold text-slate-900 text-base mt-0.5 tabular-nums">
                                        {resolvedPkg.passingGrade} / 100
                                      </div>
                                    </div>
                                    <div className="bg-white rounded-xl p-3.5 border border-slate-200">
                                      <div className="text-[11px] text-slate-500">
                                        Nilai Kategori
                                      </div>
                                      <div className="font-bold text-blue-600 text-base mt-0.5 tabular-nums">
                                        {isPendingReview
                                          ? "Menunggu"
                                          : `${currentCatScore} / 100`}
                                      </div>
                                    </div>
                                    <div className="bg-white rounded-xl p-3.5 border border-slate-200">
                                      <div className="text-[11px] text-slate-500">
                                        Percobaan
                                      </div>
                                      <div className="font-bold text-slate-900 text-base mt-0.5 tabular-nums">
                                        {resolvedPkg.attemptLimit && resolvedPkg.attemptLimit > 0
                                          ? `${usedAttempts} / ${resolvedPkg.attemptLimit}`
                                          : `${usedAttempts}x (Bebas)`}
                                      </div>
                                    </div>
                                  </div>

                                  {isPendingReview && (
                                    <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-medium flex items-center gap-2">
                                      <Hourglass className="w-4 h-4 shrink-0" />
                                      <span>
                                        Jawaban Anda telah diterima dan sedang menunggu koreksi
                                        manual dari Trainer.
                                      </span>
                                    </div>
                                  )}

                                  {lastSub && (
                                    <div className="text-xs text-slate-500">
                                      Pengiriman terakhir: {lastSub.submittedAt}
                                      {lastSub.detailSummary ? ` — ${lastSub.detailSummary}` : ""}
                                    </div>
                                  )}

                                  <div className="flex flex-wrap items-center gap-3 pt-1">
                                    <button
                                      type="button"
                                      disabled={attemptLimitReached}
                                      onClick={() => setActiveQuizPkg(resolvedPkg)}
                                      className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold shadow-xs flex items-center gap-2 transition"
                                    >
                                      <Play className="w-3.5 h-3.5" />
                                      <span>
                                        {attemptLimitReached
                                          ? `Batas Percobaan Tercapai (${usedAttempts}/${resolvedPkg.attemptLimit})`
                                          : lastSub
                                            ? `Kerjakan Ulang (${resolvedPkg.category})`
                                            : `Kerjakan ${resolvedPkg.category} Sekarang`}
                                      </span>
                                    </button>
                                  </div>
                                </div>
                              );
                            })()
                          ) : (
                            <div className="p-6 rounded-xl bg-slate-50 border border-slate-200 text-center space-y-2 text-xs text-slate-500">
                              <Gamepad2 className="w-6 h-6 mx-auto text-blue-600" />
                              <div className="font-semibold text-slate-900">
                                Paket soal Quiz untuk item ini belum ditautkan oleh Trainer.
                              </div>
                              <p>
                                Hubungi Trainer modul {activeModule.moduleCode} agar paket kuis
                                diaktifkan.
                              </p>
                            </div>
                          )
                        ) : selectedQueueItem.material ? (
                          <div className="p-5 rounded-xl bg-slate-50/80 border border-slate-200 space-y-4">
                            {selectedQueueItem.material.description && (
                              <p className="text-xs text-slate-600 rounded-xl bg-white p-3.5 border border-slate-200 leading-relaxed">
                                {selectedQueueItem.material.description}
                              </p>
                            )}
                            {selectedQueueItem.material.contentBody && (
                              <div className="p-4 rounded-xl bg-white border border-slate-200 text-xs text-slate-800 whitespace-pre-line leading-relaxed">
                                {selectedQueueItem.material.contentBody}
                              </div>
                            )}
                            <InAppMaterialViewer
                              url={selectedQueueItem.material.contentUrl}
                              title={selectedQueueItem.material.materialTitle}
                              contentType={selectedQueueItem.material.contentType}
                              materialId={selectedQueueItem.material.id}
                              userId={activeTrainee.id}
                            />
                            <p className="text-xs text-slate-500 leading-relaxed">
                              Pelajari materi di atas langsung di dalam halaman sesuai standar operasional PT Megavision
                              Nusantara, lalu klik{" "}
                              <strong className="text-slate-700">&ldquo;Tandai Materi Selesai&rdquo;</strong> jika sudah
                              memahami seluruh poinnya.
                            </p>
                          </div>
                        ) : null}

                        {/* Personal Notes */}
                        {selectedMaterial && (
                          <div className="space-y-2.5 pt-4 border-t border-slate-100">
                            <div className="flex items-center justify-between">
                              <label className="text-xs font-semibold text-slate-700 block">
                                Catatan Belajar Pribadi ({activeTrainee.fullName})
                              </label>
                              {noteSavedStatus && (
                                <span className="text-xs font-medium text-emerald-600">
                                  {noteSavedStatus}
                                </span>
                              )}
                            </div>
                            <textarea
                              rows={3}
                              value={noteDraft}
                              onChange={(e) => {
                                setNoteDraft(e.target.value);
                                setNoteSavedStatus("Menyimpan...");
                              }}
                              placeholder="Catat poin penting dari materi ini (otomatis tersimpan)..."
                              className="w-full rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 p-3 text-xs outline-none transition"
                            />
                            <div className="flex justify-end">
                              <button
                                type="button"
                                onClick={() => {
                                  saveMaterialNote(
                                    activeEnrollment.id,
                                    selectedMaterial.id,
                                    noteDraft
                                  );
                                  setNoteSavedStatus("Tersimpan");
                                  showToast("Catatan belajar tersimpan.");
                                }}
                                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5"
                              >
                                <Save className="w-3.5 h-3.5" />
                                <span>Simpan Catatan</span>
                              </button>
                            </div>
                          </div>
                        )}

                        {totalQueueCount > 0 && completedQueueCount === totalQueueCount && (
                          <div
                            className={`p-4 rounded-xl border flex flex-wrap items-center justify-between gap-3 text-xs ${
                              canPrintCertificate
                                ? "bg-emerald-50/90 border-emerald-200 text-emerald-900"
                                : "bg-blue-50/80 border-blue-200 text-slate-800"
                            }`}
                          >
                            <div className="flex items-center gap-2.5">
                              {canPrintCertificate ? (
                                <Award className="w-5 h-5 text-emerald-600 shrink-0" />
                              ) : (
                                <CheckCircle2 className="w-5 h-5 text-blue-600 shrink-0" />
                              )}
                              <div>
                                <div className="font-bold">
                                  {canPrintCertificate
                                    ? "Seluruh Materi, Quiz & Ujian Lulus — E-Sertifikat Aktif!"
                                    : "Seluruh Item Antrian Modul Telah Dikerjakan"}
                                </div>
                                <div className="text-[11px] opacity-80">
                                  {canPrintCertificate
                                    ? "Anda dapat langsung meng-inspect dan mencetak E-Sertifikat resmi modul ini."
                                    : "Periksa status kelulusan quiz/ujian/koreksi Trainer pada halaman Transkrip & Sertifikat."}
                                </div>
                              </div>
                            </div>
                            {canPrintCertificate && activeEnrollment ? (
                              <button
                                type="button"
                                onClick={() => setInspectedCertEnrollmentId(activeEnrollment.id)}
                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-semibold transition shrink-0"
                              >
                                <Award className="w-3.5 h-3.5" />
                                <span>Inspect Sertifikat</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => switchPortalTab("grades")}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold transition shrink-0"
                              >
                                <span>Lihat Transkrip &amp; Syarat</span>
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}

                        {/* Stepper Previous / Next in Unified Queue */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-4 border-t border-slate-100">
                          {prevQueueItem ? (
                            <button
                              type="button"
                              onClick={() => setSelectedQueueKey(prevQueueItem.key)}
                              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-medium transition max-w-full sm:max-w-[48%]"
                            >
                              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">
                                #{prevQueueItem.queueOrder}: {prevQueueItem.title}
                              </span>
                            </button>
                          ) : (
                            <span />
                          )}

                          {nextQueueItem && (() => {
                            const nextLock = getQueueItemLockState(nextQueueItem);
                            return (
                              <button
                                type="button"
                                disabled={nextLock.locked}
                                aria-disabled={nextLock.locked}
                                onClick={() => {
                                  if (!nextLock.locked) setSelectedQueueKey(nextQueueItem.key);
                                }}
                                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium transition ml-auto max-w-full sm:max-w-[48%] ${
                                  nextLock.locked
                                    ? "bg-slate-100 border border-slate-200 text-slate-400 cursor-not-allowed opacity-75"
                                    : "bg-slate-900 hover:bg-blue-600 text-white"
                                }`}
                              >
                                {nextLock.locked && (
                                  <Lock className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                                )}
                                <span className="truncate">
                                  {nextLock.locked
                                    ? `Terkunci (#${nextQueueItem.queueOrder}: ${nextQueueItem.title})`
                                    : `#${nextQueueItem.queueOrder}: ${nextQueueItem.title}`}
                                </span>
                                {!nextLock.locked && (
                                  <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                                )}
                              </button>
                            );
                          })()}
                        </div>
                      </div>
                    );
                  })()
                ) : (
                  <div className="bg-white rounded-2xl p-8 border border-slate-200 text-center text-xs text-slate-500">
                    Modul ini belum memiliki materi maupun paket evaluasi.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: TRANSKRIP BERDASARKAN MODUL (CARD VIEW -> HALAMAN DETAIL) */}
          {activeTab === "grades" && (() => {
            const workedModules = transcriptSummary.workedEntries;
            const filteredWorkedModules =
              transcriptFilter === "completed"
                ? workedModules.filter((entry) => entry.isModuleCompleted)
                : transcriptFilter === "in_progress"
                  ? workedModules.filter((entry) => !entry.isModuleCompleted)
                  : workedModules;

            const cumulativeMeta = getGradeLetterAndPredicate(
              transcriptSummary.cumulativeAverageGrade
            );

            return (
              <div className="space-y-6">
                {/* Transcript Header + Filter Bar */}
                <div className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200/90 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[11px] font-semibold">
                      <GraduationCap className="w-3.5 h-3.5" />
                      <span>Transkrip, Raport &amp; Sertifikat</span>
                    </div>
                    <h2 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
                      Transkrip Nilai Berdasarkan Modul yang Sudah Dikerjakan
                    </h2>
                    <p className="text-xs text-slate-500 max-w-2xl leading-relaxed">
                      Pilih card modul untuk masuk ke halaman khusus yang menampilkan isi <strong className="text-slate-700">E-Sertifikat, Raport Resmi, dan Transkrip Nilai</strong> untuk{" "}
                      <strong className="text-slate-800">{activeTrainee.fullName}</strong>.
                    </p>
                  </div>

                  <div className="bg-slate-100/90 border border-slate-200/80 p-1 rounded-xl inline-flex flex-wrap gap-1 self-start lg:self-auto shrink-0">
                    {(
                      [
                        {
                          id: "all",
                          label: `Semua Dikerjakan (${transcriptSummary.workedModulesCount})`,
                        },
                        {
                          id: "completed",
                          label: `Selesai (${transcriptSummary.completedModulesCount})`,
                        },
                        {
                          id: "in_progress",
                          label: `Berjalan (${transcriptSummary.inProgressModulesCount})`,
                        },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setTranscriptFilter(f.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                          transcriptFilter === f.id
                            ? "bg-white text-slate-900 font-semibold shadow-xs"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Cumulative Summary KPIs */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-sm space-y-2">
                    <div className="text-xs font-medium text-slate-500">
                      Modul Sudah Dikerjakan
                    </div>
                    <div className="text-3xl font-bold text-slate-900 tabular-nums">
                      {transcriptSummary.workedModulesCount}
                    </div>
                    <div className="text-xs text-slate-500 tabular-nums">
                      {transcriptSummary.completedModulesCount} Selesai •{" "}
                      {transcriptSummary.inProgressModulesCount} Sedang Dikerjakan
                    </div>
                  </div>

                  <div className="bg-gradient-to-br from-blue-600 to-blue-700 text-white rounded-2xl p-5 shadow-md space-y-2">
                    <div className="text-xs font-medium text-blue-100">
                      Rata-rata Nilai Kumulatif
                    </div>
                    <div className="flex items-baseline gap-2.5">
                      <span className="text-3xl font-bold text-white tabular-nums">
                        {transcriptSummary.cumulativeAverageGrade.toFixed(2)}
                      </span>
                      {transcriptSummary.workedModulesCount > 0 && (
                        <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-white/20 text-white">
                          Huruf {cumulativeMeta.letter}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-blue-100">
                      {transcriptSummary.workedModulesCount > 0
                        ? cumulativeMeta.predicate
                        : "Belum ada modul dinilai"}
                    </div>
                  </div>

                  <div className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-sm space-y-2">
                    <div className="text-xs font-medium text-slate-500">
                      Total Jam Pelatihan Dikerjakan
                    </div>
                    <div className="text-3xl font-bold text-slate-900 tabular-nums">
                      {transcriptSummary.totalWorkedHours} Jam
                    </div>
                    <div className="text-xs text-slate-500">
                      Akumulasi durasi modul aktif &amp; selesai
                    </div>
                  </div>

                  <div className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-sm space-y-2">
                    <div className="text-xs font-medium text-slate-500">
                      E-Sertifikat Resmi Terbit
                    </div>
                    <div className="text-3xl font-bold text-emerald-600 tabular-nums">
                      {transcriptSummary.certifiedCount}
                    </div>
                    <div className="text-xs text-slate-500">
                      {transcriptSummary.pendingReviewCount > 0
                        ? `${transcriptSummary.pendingReviewCount} modul menunggu koreksi`
                        : "Seluruh kelulusan tervalidasi"}
                    </div>
                  </div>
                </div>

                {/* Main Worked Modules Card Grid */}
                {workedModules.length === 0 ? (
                  <div className="bg-white rounded-2xl p-8 sm:p-10 border border-slate-200/90 shadow-sm text-center space-y-4">
                    <div className="w-12 h-12 mx-auto rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-center">
                      <BookOpen className="w-6 h-6 text-slate-400" />
                    </div>
                    <div className="space-y-1.5 max-w-md mx-auto">
                      <h3 className="text-base font-bold text-slate-900">
                        Belum Ada Modul yang Sudah Dikerjakan
                      </h3>
                      <p className="text-xs text-slate-500 leading-relaxed">
                        Card modul transkrip akan muncul otomatis setelah Anda mulai menyelesaikan minimal 1 materi pembelajaran, kuis, atau ujian akhir di menu{" "}
                        <strong className="text-slate-700">Materi, Silabus &amp; Quiz</strong>.
                      </p>
                    </div>
                    <div className="pt-1 flex justify-center">
                      <button
                        type="button"
                        onClick={() => switchPortalTab("learn")}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs transition"
                      >
                        <span>Mulai Kerjakan Materi &amp; Quiz</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ) : filteredWorkedModules.length === 0 ? (
                  <div className="bg-white rounded-2xl p-8 border border-slate-200 text-center space-y-2 text-xs text-slate-500">
                    <div>Tidak ada modul yang sesuai dengan filter status ini.</div>
                    <button
                      type="button"
                      onClick={() => setTranscriptFilter("all")}
                      className="text-blue-600 font-semibold hover:underline"
                    >
                      Tampilkan semua modul dikerjakan
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {filteredWorkedModules.map((entry) => {
                      const enr = entry.enrollment;
                      const mod = entry.module;
                      const detailHref = `/trainee-portal/transcript/${enr.id}`;
                      const isActiveInHeader =
                        switchableEnrollments.length > 1 && activeEnrollment?.id === enr.id;
                      return (
                        <Link
                          key={enr.id}
                          href={detailHref}
                          onClick={() => dispatchNavigationStart(detailHref)}
                          className={`group bg-white rounded-2xl border shadow-sm hover:shadow-md transition-all p-5 flex flex-col justify-between space-y-4 ${
                            isActiveInHeader
                              ? "border-blue-400 ring-2 ring-blue-500/15"
                              : "border-slate-200/90 hover:border-blue-400"
                          }`}
                        >
                          {/* Top Meta & Grade */}
                          <div className="space-y-3">
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                                  {mod?.moduleCode || `MOD-${enr.moduleId}`}
                                </span>
                                {isActiveInHeader && (
                                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-blue-600 text-white">
                                    Aktif Dipilih
                                  </span>
                                )}
                                <span className="text-[11px] text-slate-500">
                                  {enr.method} • {enr.hours} Jam
                                </span>
                              </div>

                              <div
                                className={`px-2.5 py-1 rounded-xl border text-xs font-bold tabular-nums shrink-0 ${
                                  entry.letter === "A"
                                    ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                                    : entry.letter === "B"
                                      ? "bg-blue-50 border-blue-200 text-blue-700"
                                      : entry.letter === "C"
                                        ? "bg-amber-50 border-amber-200 text-amber-700"
                                        : "bg-rose-50 border-rose-200 text-rose-700"
                                }`}
                              >
                                {entry.finalGrade.toFixed(1)} • {entry.letter}
                              </div>
                            </div>

                            <div>
                              <h3 className="text-base font-bold text-slate-900 group-hover:text-blue-700 transition leading-snug line-clamp-2">
                                {mod?.moduleTitle || `Modul #${enr.moduleId}`}
                              </h3>
                              <p className="text-[11px] text-slate-500 mt-1">
                                Instruktur: {getUserName(enr.trainerId)} • Aktivitas:{" "}
                                {entry.lastActivityAt}
                              </p>
                            </div>
                          </div>

                          {/* Progress & Documents Readiness */}
                          <div className="space-y-3.5 pt-2 border-t border-slate-100">
                            <div>
                              <div className="flex items-center justify-between text-[11px] mb-1.5">
                                <span className="font-semibold text-slate-700 tabular-nums">
                                  Progres: {entry.completedItemsCount}/{entry.totalItemsCount} item
                                </span>
                                <span className="font-bold text-blue-600 tabular-nums">
                                  {entry.progressPercent}% • KKM {entry.passingGrade}
                                </span>
                              </div>
                              <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all ${
                                    entry.isModuleCompleted
                                      ? "bg-emerald-500"
                                      : "bg-blue-600"
                                  }`}
                                  style={{
                                    width: `${Math.min(100, entry.progressPercent)}%`,
                                  }}
                                />
                              </div>
                            </div>

                            {/* Status Chips: Certificate / Raport / Transcript */}
                            <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200/80">
                                <BookOpen className="w-2.5 h-2.5" />
                                Transkrip
                              </span>
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                                <FileText className="w-2.5 h-2.5" />
                                Raport
                              </span>
                              {entry.canPrintCertificate ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-600 text-white">
                                  <Award className="w-2.5 h-2.5" />
                                  Sertifikat Terbit
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 border border-slate-200">
                                  <Lock className="w-2.5 h-2.5" />
                                  Sertifikat Terkunci
                                </span>
                              )}
                            </div>

                            <div className="w-full py-2.5 px-3.5 rounded-xl bg-slate-900 group-hover:bg-blue-600 text-white text-xs font-semibold flex items-center justify-between transition">
                              <span>Lihat Sertifikat, Raport &amp; Transkrip</span>
                              <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition" />
                            </div>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                )}

                {/* Unstarted Modules Note */}
                {transcriptSummary.unstartedEntries.length > 0 && (
                  <div className="bg-slate-50/90 rounded-2xl p-5 border border-slate-200 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-bold text-slate-800">
                          Modul Terdaftar Belum Mulai Dikerjakan (
                          {transcriptSummary.unstartedEntries.length})
                        </h3>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Modul berikut belum masuk ke card transkrip karena belum ada materi atau evaluasi yang Anda kerjakan.
                        </p>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {transcriptSummary.unstartedEntries.map((entry) => (
                        <div
                          key={entry.enrollment.id}
                          className="p-3.5 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-mono text-[10px] font-semibold text-blue-600">
                              {entry.module?.moduleCode ||
                                `MOD-${entry.enrollment.moduleId}`}
                            </div>
                            <div className="font-semibold text-slate-900 truncate">
                              {entry.module?.moduleTitle ||
                                `Modul #${entry.enrollment.moduleId}`}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedEnrollmentId(entry.enrollment.id);
                              setSelectedQueueKey(null);
                              switchPortalTab("learn");
                            }}
                            className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold shrink-0 inline-flex items-center gap-1 transition"
                          >
                            <span>Kerjakan</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </>
      )}

      {/* Active Quiz / Exam Runner Modal */}
      {(activeQuizPkg || activeExamMaterial) && activeEnrollment && (
        <TraineeQuizRunner
          pkg={activeQuizPkg}
          examMaterial={activeExamMaterial}
          enrollment={activeEnrollment}
          onClose={() => {
            setActiveQuizPkg(null);
            setActiveExamMaterial(null);
          }}
          onSubmitted={(msg) => showToast(msg)}
        />
      )}

      {/* Certificate Inspector Modal */}
      {inspectedCertEnrollmentId !== null && (() => {
        const targetEnr = enrollments.find((e) => e.id === inspectedCertEnrollmentId);
        const targetElig = targetEnr ? evaluateEnrollmentEligibility(targetEnr.id) : null;
        if (!targetEnr || !targetElig) return null;
        const targetMod = modules.find((m) => m.id === targetEnr.moduleId);
        return (
          <CertificateInspectorModal
            enrollment={targetEnr}
            module={targetMod}
            eligibility={targetElig}
            companyName={getCompanyName(targetEnr.companyId)}
            trainerName={getUserName(targetEnr.trainerId)}
            onClose={() => setInspectedCertEnrollmentId(null)}
          />
        );
      })()}

      {/* Module Catalog & Self-Enroll Modal */}
      {catalogOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
          onClick={() => setCatalogOpen(false)}
        >
          <div
            className="w-full max-w-4xl bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 sm:px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-4">
              <div>
                <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-blue-600">
                  <Layers className="w-3.5 h-3.5" />
                  <span>Katalog Modul Resmi Training Center</span>
                </div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  Ganti Ruang Belajar atau Ambil Modul Baru
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setCatalogOpen(false)}
                className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 transition"
                aria-label="Tutup Katalog Modul"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 sm:px-6 py-3 bg-slate-50/70 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder="Cari kode modul, judul, atau kategori..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-900 outline-none focus:border-blue-500"
                />
              </div>
              <div className="flex items-center gap-2 text-[11px] font-medium text-slate-600 shrink-0">
                <span className="px-2.5 py-1 rounded-full bg-white border border-slate-200">
                  {switchableEnrollments.length} Diikuti
                </span>
                <span className="px-2.5 py-1 rounded-full bg-blue-50 border border-blue-200 text-blue-700 font-semibold">
                  {unjoinedApprovedModules.length} Belum Diambil
                </span>
              </div>
            </div>

            <div className="p-5 sm:p-6 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-4">
              {(() => {
                const q = catalogSearch.trim().toLowerCase();
                const visibleModules = approvedModules.filter((mod) => {
                  if (!q) return true;
                  return (
                    mod.moduleCode.toLowerCase().includes(q) ||
                    mod.moduleTitle.toLowerCase().includes(q) ||
                    (mod.category || "").toLowerCase().includes(q)
                  );
                });

                if (visibleModules.length === 0) {
                  return (
                    <div className="col-span-full py-10 text-center space-y-2 text-xs text-slate-500">
                      <div>Tidak ada modul yang sesuai dengan pencarian &ldquo;{catalogSearch}&rdquo;.</div>
                      {catalogSearch && (
                        <button
                          type="button"
                          onClick={() => setCatalogSearch("")}
                          className="text-blue-600 font-semibold hover:underline"
                        >
                          Reset Pencarian
                        </button>
                      )}
                    </div>
                  );
                }

                return visibleModules.map((mod) => {
                  const existingEnr = switchableEnrollments.find(
                    (e) => e.moduleId === mod.id
                  );
                  const prog = existingEnr
                    ? enrollmentProgressMap.get(existingEnr.id)
                    : undefined;
                  const modMatsCount = materials.filter(
                    (m) => m.moduleId === mod.id
                  ).length;
                  const modQuizCount = getQuizPackagesForModule(mod.id).length;

                  return (
                    <div
                      key={mod.id}
                      className={`rounded-2xl border p-4 flex flex-col justify-between space-y-3 transition ${
                        existingEnr
                          ? "bg-blue-50/30 border-blue-200/90"
                          : "bg-white border-slate-200 hover:border-blue-300"
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                            {mod.moduleCode}
                          </span>
                          {existingEnr ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>
                                Diikuti{prog ? ` • ${prog.percent}%` : ""}
                              </span>
                            </span>
                          ) : (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                              {mod.category || "Umum"}
                            </span>
                          )}
                        </div>

                        <h3 className="text-sm font-bold text-slate-900 leading-snug">
                          {mod.moduleTitle}
                        </h3>
                        <p className="text-[11px] text-slate-500 leading-relaxed line-clamp-2">
                          {mod.syllabusSummary}
                        </p>
                      </div>

                      <div className="space-y-3 pt-2 border-t border-slate-100">
                        <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-600 font-medium">
                          <span>{mod.standardHours} Jam</span>
                          <span>•</span>
                          <span>KKM {mod.passingGrade}</span>
                          <span>•</span>
                          <span>{modMatsCount} Materi</span>
                          <span>•</span>
                          <span>{modQuizCount} Evaluasi</span>
                        </div>

                        {existingEnr ? (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedEnrollmentId(existingEnr.id);
                                setSelectedQueueKey(null);
                                setQueueFilter("all");
                                setCatalogOpen(false);
                                switchPortalTab("learn");
                              }}
                              className="flex-1 py-2 px-3 rounded-xl bg-slate-900 hover:bg-blue-600 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition"
                            >
                              <Play className="w-3.5 h-3.5" />
                              <span>Buka Ruang Belajar</span>
                            </button>
                            {prog?.isWorked && (
                              <Link
                                href={`/trainee-portal/transcript/${existingEnr.id}`}
                                onClick={() => {
                                  setCatalogOpen(false);
                                  dispatchNavigationStart(
                                    `/trainee-portal/transcript/${existingEnr.id}`
                                  );
                                }}
                                className="py-2 px-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold transition"
                              >
                                Dokumen
                              </Link>
                            )}
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              const res = selfEnrollInModule(mod.id, activeTrainee.id);
                              if (res.ok && res.data) {
                                setSelectedEnrollmentId(res.data.id);
                                setSelectedQueueKey(null);
                                setQueueFilter("all");
                                setCatalogOpen(false);
                                switchPortalTab("learn");
                              }
                            }}
                            className="w-full py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Ikuti &amp; Mulai Belajar</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
