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
  FileText,
  Gamepad2,
  Grid3X3,
  Hourglass,
  ListChecks,
  Lock,
  Play,
  Presentation,
  Save,
  ShieldCheck,
  SquarePen,
  Video,
  Volume2,
  Wrench,
} from "lucide-react";
import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { useFeedback } from "@/context/FeedbackContext";
import { InlineDataLoader } from "@/components/PageLoadingView";
import { InAppMaterialViewer } from "@/components/InAppMaterialViewer";
import { dispatchNavigationStart } from "@/components/LoadingIndicators";
import { formatOptionalMinutes } from "@/lib/lms-audience";
import {
  buildUnifiedModuleQueue,
  getQueueVisualKind,
  isUnifiedQueueItemCompleted,
  ModuleMaterial,
  ModuleQuizPackage,
  QUEUE_VISUAL_KIND_STYLES,
  UnifiedModuleQueueItem,
  useLMS,
} from "@/context/LMSContext";
import {
  buildTraineeLessonHref,
  buildTraineePortalHref,
  computeTraineeQueueLockMap,
} from "@/lib/trainee-queue-locks";
import { ModalPortal } from "@/components/ui/ModalPortal";

const TraineeQuizRunner = dynamic(
  () => import("@/components/TraineeQuizRunner").then((m) => m.TraineeQuizRunner),
  {
    ssr: false,
    loading: () => (
      <ModalPortal closeOnEscape={false} role="dialog" aria-modal="true">
        <div className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 p-5 shadow-2xl">
          <InlineDataLoader label="Menyiapkan Arena Evaluasi..." rows={4} />
        </div>
      </ModalPortal>
    ),
  }
);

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

export default function TraineeLessonDetailPage() {
  const params = useParams();
  const enrollmentId = Number(params?.enrollmentId);
  const rawItemKey = Array.isArray(params?.itemKey)
    ? params.itemKey[0]
    : params?.itemKey || "";
  const itemKey = useMemo(() => {
    try {
      return decodeURIComponent(rawItemKey);
    } catch {
      return rawItemKey;
    }
  }, [rawItemKey]);

  const { notify } = useFeedback();
  const {
    currentUser,
    can,
    users,
    modules,
    materials,
    enrollments,
    assessmentSubmissions,
    personalNotesByUserMaterial,
    getQuizPackagesForModule,
    evaluateEnrollmentEligibility,
    getMaterialLockState,
    getParticipantAttemptCount,
    toggleMaterialComplete,
    recordMaterialProgress,
    saveMaterialNote,
  } = useLMS();

  const [previewParam, setPreviewParam] = useState<string>("");
  const [noteDraft, setNoteDraft] = useState<string>("");
  const [noteSavedStatus, setNoteSavedStatus] = useState<string>("");
  const [activeQuizPkg, setActiveQuizPkg] = useState<ModuleQuizPackage | null>(null);
  const [activeExamMaterial, setActiveExamMaterial] = useState<ModuleMaterial | null>(null);
  const lastTrackedViewKeyRef = useRef<string>("");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const p = new URLSearchParams(window.location.search).get("preview") || "";
    setPreviewParam(p);
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, [enrollmentId, itemKey]);

  const showToast = (msg: string) => {
    notify({
      type: "success",
      title: "Portal Peserta",
      message: msg,
      category: "Pembelajaran",
    });
  };

  const activeEnrollment = useMemo(() => {
    if (!Number.isFinite(enrollmentId) || enrollmentId <= 0) return null;
    const found = enrollments.find(
      (e) => e.id === enrollmentId && e.status !== "Cancelled"
    );
    if (!found) return null;
    if (
      currentUser.role === "trainee" &&
      found.traineeId !== currentUser.id &&
      !can("preview_trainee_portal")
    ) {
      return null;
    }
    return found;
  }, [enrollments, enrollmentId, currentUser, can]);

  const activeTrainee = useMemo(() => {
    if (!activeEnrollment) return currentUser;
    return users.find((u) => u.id === activeEnrollment.traineeId) || currentUser;
  }, [activeEnrollment, users, currentUser]);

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

  const selectedQueueIdx = useMemo(
    () => unifiedQueue.findIndex((it) => it.key === itemKey),
    [unifiedQueue, itemKey]
  );
  const selectedQueueItem =
    selectedQueueIdx >= 0 ? unifiedQueue[selectedQueueIdx] : null;
  const selectedMaterial = selectedQueueItem?.material || null;
  const prevQueueItem =
    selectedQueueIdx > 0 ? unifiedQueue[selectedQueueIdx - 1] : null;
  const nextQueueItem =
    selectedQueueIdx >= 0 && selectedQueueIdx < unifiedQueue.length - 1
      ? unifiedQueue[selectedQueueIdx + 1]
      : null;

  const firstUnlockablePrerequisite = useMemo(() => {
    const isDone = (it: UnifiedModuleQueueItem) =>
      isUnifiedQueueItemCompleted({
        item: it,
        completedMaterialIds: completedIds,
        submissions: mySubmissions,
        enrollment: activeEnrollment,
      });
    const isLocked = (it: UnifiedModuleQueueItem) =>
      Boolean(queueLockMap.get(it.key)?.locked);
    return (
      unifiedQueue.find(
        (it) => it.kind === "material" && !isDone(it) && !isLocked(it)
      ) ||
      unifiedQueue.find((it) => !isDone(it) && !isLocked(it)) ||
      unifiedQueue.find((it) => !isLocked(it)) ||
      null
    );
  }, [unifiedQueue, completedIds, mySubmissions, activeEnrollment, queueLockMap]);

  const totalQueueCount = unifiedQueue.length;
  const completedQueueCount = useMemo(
    () =>
      unifiedQueue.filter((it) =>
        isUnifiedQueueItemCompleted({
          item: it,
          completedMaterialIds: completedIds,
          submissions: mySubmissions,
          enrollment: activeEnrollment,
        })
      ).length,
    [unifiedQueue, completedIds, mySubmissions, activeEnrollment]
  );

  // Record "viewed" progress unconditionally respecting React hooks rules
  useEffect(() => {
    if (!activeEnrollment || !selectedQueueItem || !selectedMaterial) return;
    if (selectedQueueItem.kind !== "material") return;
    const lock = queueLockMap.get(selectedQueueItem.key);
    if (lock?.locked) return;
    const viewKey = `${activeEnrollment.id}:${selectedMaterial.id}`;
    if (lastTrackedViewKeyRef.current === viewKey) return;
    lastTrackedViewKeyRef.current = viewKey;
    const alreadyDone = completedIds.includes(selectedMaterial.id);
    void recordMaterialProgress({
      enrollmentId: activeEnrollment.id,
      materialId: selectedMaterial.id,
      watchedSeconds: 0,
      progressPercent: alreadyDone ? 100 : 15,
      eventType: "viewed",
    });
  }, [
    activeEnrollment,
    selectedQueueItem,
    selectedMaterial,
    queueLockMap,
    completedIds,
    recordMaterialProgress,
  ]);

  const eligibility = useMemo(
    () => (activeEnrollment ? evaluateEnrollmentEligibility(activeEnrollment.id) : null),
    [activeEnrollment, evaluateEnrollmentEligibility]
  );

  const canPrintCertificate = Boolean(
    activeEnrollment &&
      activeEnrollment.certificateStatus !== "revoked" &&
      eligibility?.isEligibleForCertificate
  );

  // Sync personal note draft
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

  const effectivePreview =
    previewParam ||
    (currentUser.role === "kepala_admin" &&
    activeEnrollment &&
    activeEnrollment.traineeId !== currentUser.id
      ? activeEnrollment.traineeId
      : undefined);

  const backToListHref = buildTraineePortalHref({
    section: "learn",
    enrollmentId: activeEnrollment?.id,
    previewTraineeId: effectivePreview,
  });

  if (!activeEnrollment || !activeModule || !selectedQueueItem) {
    return (
      <div className="max-w-2xl mx-auto my-8 bg-white rounded-2xl p-7 sm:p-10 border border-slate-200 shadow-sm text-center space-y-4">
        <div className="w-12 h-12 mx-auto rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center">
          <BookOpen className="w-6 h-6" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-lg sm:text-xl font-bold text-slate-900">
            Pelajaran Tidak Ditemukan
          </h1>
          <p className="text-sm text-slate-600">
            Materi atau kuis yang Anda cari tidak tersedia atau tidak termasuk dalam modul Anda.
          </p>
        </div>
        <Link
          href={backToListHref}
          onClick={() => dispatchNavigationStart(backToListHref)}
          className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Kembali ke Daftar Pelajaran</span>
        </Link>
      </div>
    );
  }

  const itemLock = queueLockMap.get(selectedQueueItem.key) || {
    locked: false,
    missingRequirements: [],
  };
  const itemDone = isUnifiedQueueItemCompleted({
    item: selectedQueueItem,
    completedMaterialIds: completedIds,
    submissions: mySubmissions,
    enrollment: activeEnrollment,
  });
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
      return resolvedPkg?.category === "Teka Teki Silang" ? Grid3X3 : Gamepad2;
    }
    if (selectedVisualKind === "quiz") {
      if (resolvedPkg?.category === "Pilihan Ganda") return ListChecks;
      if (resolvedPkg?.category === "Esay") return SquarePen;
      if (resolvedPkg?.category === "Tugas") return Briefcase;
      return ClipboardList;
    }
    return selectedQueueItem.material
      ? getMaterialTypeIcon(selectedQueueItem.material.contentType)
      : BookOpen;
  })();

  const progressPct =
    totalQueueCount > 0 ? Math.round((completedQueueCount / totalQueueCount) * 100) : 0;

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      {/* Top Navigation Bar */}
      <div className="bg-white rounded-2xl p-3.5 sm:p-4 border border-slate-200/90 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href={backToListHref}
            onClick={() => dispatchNavigationStart(backToListHref)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200/80 text-slate-800 text-xs sm:text-sm font-semibold transition shrink-0 whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>Daftar Pelajaran</span>
          </Link>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-blue-600 truncate">
              {activeModule.moduleCode}
            </div>
            <div className="text-xs sm:text-sm font-bold text-slate-900 truncate">
              {activeModule.moduleTitle}
            </div>
          </div>
        </div>

        <span className="self-start sm:self-auto text-xs font-semibold px-3 py-1 rounded-full bg-blue-50 border border-blue-200/80 text-blue-700 tabular-nums whitespace-nowrap shrink-0">
          {completedQueueCount}/{totalQueueCount} selesai ({progressPct}%)
        </span>
      </div>

      {/* Main Dedicated Lesson / Quiz / Exam Card */}
      <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200/90 shadow-sm space-y-5">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center text-xs font-semibold px-2.5 py-0.5 rounded-full bg-slate-900 text-white tabular-nums whitespace-nowrap">
                Pelajaran {selectedQueueItem.queueOrder} / {totalQueueCount}
              </span>
              <span
                className={`inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full whitespace-nowrap ${selectedVStyle.badgeClass}`}
              >
                <HeaderVisualIcon className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {selectedVStyle.groupLabel}
                  {selectedVisualKind !== "exam"
                    ? ` • ${
                        selectedVisualKind === "quiz" ||
                        selectedVisualKind === "games"
                          ? resolvedPkg?.category || selectedVStyle.groupLabel
                          : selectedQueueItem.material?.contentType || "Materi"
                      }`
                    : " Akhir"}
                </span>
              </span>
              {formatOptionalMinutes(selectedQueueItem.estimatedMinutes, "lower") && (
                <span className="inline-flex items-center text-xs font-medium px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 tabular-nums whitespace-nowrap">
                  {formatOptionalMinutes(selectedQueueItem.estimatedMinutes, "lower")}
                </span>
              )}
              <span
                className={`inline-flex items-center text-[11px] font-bold px-2.5 py-0.5 rounded-full border whitespace-nowrap ${
                  itemLock.locked
                    ? "bg-slate-100 border-slate-300 text-slate-700"
                    : itemDone
                      ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                      : "bg-blue-50 border-blue-200 text-blue-700"
                }`}
              >
                {itemLock.locked ? "Locked" : itemDone ? "Completed" : "In Progress"}
              </span>
            </div>
            <h1 className="text-lg sm:text-2xl font-bold text-slate-900 mt-3 leading-snug break-words">
              {selectedQueueItem.title}
            </h1>
          </div>

          {selectedQueueItem.kind === "quiz" || selectedQueueItem.kind === "exam" ? (
            <span
              className={`self-start sm:self-auto px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border shrink-0 whitespace-nowrap ${
                itemLock.locked
                  ? "bg-amber-50 border-amber-200 text-amber-700"
                  : itemDone
                    ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                    : "bg-slate-50 border-slate-200 text-slate-600"
              }`}
            >
              {itemLock.locked ? (
                <Lock className="w-4 h-4 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              )}
              <span>
                {itemLock.locked
                  ? "Belum terbuka"
                  : itemDone
                    ? "Sudah dikerjakan"
                    : "Selesai saat dikirim"}
              </span>
            </span>
          ) : selectedQueueItem.material ? (
            <button
              type="button"
              disabled={itemLock.locked}
              onClick={() => {
                if (!selectedQueueItem.material || itemLock.locked) return;
                const wasDone = completedIds.includes(selectedQueueItem.material.id);
                const result = toggleMaterialComplete(
                  activeEnrollment.id,
                  selectedQueueItem.material.id
                );
                if (!result.ok) {
                  notify({
                    type: "error",
                    title: "Gagal Mengubah Status",
                    message: result.error || "Materi belum memenuhi prasyarat penyelesaian.",
                    category: "Pembelajaran",
                  });
                  return;
                }
                showToast(
                  wasDone
                    ? "Status materi dikembalikan ke belum selesai."
                    : "Materi ditandai selesai!"
                );
              }}
              title={
                completedIds.includes(selectedQueueItem.material.id)
                  ? "Klik untuk batalkan status selesai"
                  : "Tandai materi selesai"
              }
              className={`w-full sm:w-auto justify-center px-4 py-2.5 rounded-xl text-sm font-semibold inline-flex items-center gap-2 transition shrink-0 whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${
                completedIds.includes(selectedQueueItem.material.id)
                  ? "bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100"
                  : "bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm"
              }`}
            >
              {itemLock.locked ? (
                <Lock className="w-4 h-4 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              )}
              <span>
                {itemLock.locked
                  ? "Terkunci"
                  : completedIds.includes(selectedQueueItem.material.id)
                    ? "Sudah Selesai"
                    : "Tandai Selesai"}
              </span>
            </button>
          ) : null}
        </div>

        {/* Content Body */}
        {itemLock.locked ? (
          <div className="p-5 sm:p-6 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-white border border-amber-200 flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5 text-amber-600" />
              </div>
              <div className="space-y-1 min-w-0">
                <div className="text-xs font-semibold text-amber-800">
                  Pelajaran #{selectedQueueItem.queueOrder} Belum Terbuka
                </div>
                <h2 className="text-base font-bold text-slate-900">
                  Selesaikan Pelajaran Sebelumnya Dulu
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  {itemLock.reason ||
                    "Selesaikan prasyarat sebelum membuka pelajaran ini."}
                </p>
              </div>
            </div>

            {itemLock.missingRequirements.length > 0 && (
              <ul className="space-y-1.5 rounded-xl bg-white border border-amber-200/70 p-4 text-sm text-slate-800">
                {itemLock.missingRequirements.map((req, idx) => (
                  <li key={idx} className="flex items-start gap-2 font-medium">
                    <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                    <span>{req}</span>
                  </li>
                ))}
              </ul>
            )}

            {firstUnlockablePrerequisite &&
              firstUnlockablePrerequisite.key !== selectedQueueItem.key && (
                <Link
                  href={buildTraineeLessonHref({
                    enrollmentId: activeEnrollment.id,
                    itemKey: firstUnlockablePrerequisite.key,
                    previewTraineeId: effectivePreview,
                  })}
                  onClick={() =>
                    dispatchNavigationStart(
                      buildTraineeLessonHref({
                        enrollmentId: activeEnrollment.id,
                        itemKey: firstUnlockablePrerequisite.key,
                        previewTraineeId: effectivePreview,
                      })
                    )
                  }
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm transition"
                >
                  <span className="truncate">
                    Buka #{firstUnlockablePrerequisite.queueOrder}:{" "}
                    {firstUnlockablePrerequisite.title}
                  </span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </Link>
              )}
          </div>
        ) : selectedQueueItem.kind === "exam" && selectedQueueItem.material ? (
          <div className="p-6 sm:p-8 rounded-2xl bg-slate-900 text-white space-y-4 text-center">
            <div className="w-12 h-12 mx-auto rounded-xl bg-blue-600 flex items-center justify-center">
              <ShieldCheck className="w-6 h-6 text-amber-300" />
            </div>
            <div>
              <span className="text-xs font-medium px-3 py-1 rounded-full bg-white/10 text-amber-300 border border-amber-400/30">
                Ujian Akhir • Layar Penuh
              </span>
              <h2 className="text-xl font-bold text-white mt-3">
                {selectedQueueItem.material.materialTitle}
              </h2>
            </div>
            <p className="text-sm text-slate-300 max-w-md mx-auto leading-relaxed">
              {selectedQueueItem.material.estimatedMinutes > 0
                ? `Durasi ujian ${selectedQueueItem.material.estimatedMinutes} menit. Jawaban akan dikirim otomatis saat waktu habis.`
                : "Ujian akhir ini tidak memiliki batas waktu hitung mundur. Fokus selesaikan seluruh soal sebelum menekan Selesai."}
            </p>
            {activeEnrollment.finalExamScore !== undefined && (
              <div className="inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-1 px-4 py-1.5 rounded-full bg-white/10 text-sm font-medium">
                <span>Nilai Terakhir:</span>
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
            <div className="pt-2">
              <button
                type="button"
                onClick={() =>
                  setActiveExamMaterial(selectedQueueItem.material || null)
                }
                className="w-full sm:w-auto px-6 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-sm font-semibold transition"
              >
                {activeEnrollment.finalExamScore !== undefined
                  ? "Kerjakan Ulang Ujian Akhir"
                  : "Mulai Ujian Akhir"}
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
                <div
                  className={`p-4 sm:p-6 rounded-2xl border space-y-5 ${selectedVStyle.workspaceTintClass}`}
                >
                  <div className="flex items-start sm:items-center gap-3 min-w-0">
                    <div
                      className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${selectedVStyle.headerIconClass}`}
                    >
                      <HeaderVisualIcon className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-base sm:text-lg font-bold text-slate-900 leading-snug break-words">
                        {resolvedPkg.title}
                      </h2>
                      <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                        {resolvedPkg.category}
                      </p>
                    </div>
                  </div>

                  {resolvedPkg.description && (
                    <p className="text-sm text-slate-700 rounded-xl bg-white p-4 border border-slate-200 leading-relaxed">
                      {resolvedPkg.description}
                    </p>
                  )}

                  {resolvedPkg.instructions && (
                    <div className="text-sm text-slate-800 rounded-xl bg-blue-50/70 p-4 border border-blue-200/70 leading-relaxed">
                      <strong className="text-blue-700 block mb-1 font-semibold">
                        Petunjuk Pengerjaan:
                      </strong>
                      {resolvedPkg.instructions}
                    </div>
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <div className="bg-white rounded-xl p-3.5 border border-slate-200">
                      <div className="text-xs text-slate-500">Nilai Minimal</div>
                      <div className="font-bold text-slate-900 text-lg mt-0.5 tabular-nums">
                        {resolvedPkg.passingGrade} / 100
                      </div>
                    </div>
                    <div className="bg-white rounded-xl p-3.5 border border-slate-200">
                      <div className="text-xs text-slate-500">Nilai Anda</div>
                      <div className="font-bold text-blue-600 text-lg mt-0.5 tabular-nums">
                        {isPendingReview ? "Menunggu" : `${currentCatScore} / 100`}
                      </div>
                    </div>
                    <div className="col-span-2 sm:col-span-1 bg-white rounded-xl p-3.5 border border-slate-200">
                      <div className="text-xs text-slate-500">Percobaan</div>
                      <div className="font-bold text-slate-900 text-lg mt-0.5 tabular-nums">
                        {resolvedPkg.attemptLimit && resolvedPkg.attemptLimit > 0
                          ? `${usedAttempts} / ${resolvedPkg.attemptLimit}`
                          : `${usedAttempts}x (Bebas)`}
                      </div>
                    </div>
                  </div>

                  {isPendingReview && (
                    <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm font-medium flex items-start gap-2.5">
                      <Hourglass className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        Jawaban Anda sudah diterima dan sedang menunggu koreksi dari trainer.
                      </span>
                    </div>
                  )}

                  {lastSub && (
                    <div className="text-xs sm:text-sm text-slate-600">
                      Pengiriman terakhir: {lastSub.submittedAt}
                      {lastSub.detailSummary ? ` (${lastSub.detailSummary})` : ""}
                    </div>
                  )}

                  <div className="pt-1">
                    <button
                      type="button"
                      disabled={attemptLimitReached}
                      onClick={() => setActiveQuizPkg(resolvedPkg)}
                      className="w-full sm:w-auto justify-center px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-45 disabled:cursor-not-allowed text-white text-sm font-semibold shadow-sm inline-flex items-center gap-2 transition"
                    >
                      <Play className="w-4 h-4 shrink-0" />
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
            <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200 text-center space-y-2 text-sm text-slate-600">
              <Gamepad2 className="w-6 h-6 mx-auto text-blue-600" />
              <div className="font-semibold text-slate-900">
                Paket soal kuis belum tersedia.
              </div>
              <p className="text-xs sm:text-sm text-slate-500">
                Hubungi trainer modul {activeModule.moduleCode} agar paket soal diaktifkan.
              </p>
            </div>
          )
        ) : selectedQueueItem.material ? (
          <div className="p-3.5 sm:p-5 rounded-2xl bg-slate-50/80 border border-slate-200 space-y-4">
            {selectedQueueItem.material.description && (
              <p className="text-sm text-slate-700 rounded-xl bg-white p-4 border border-slate-200 leading-relaxed">
                {selectedQueueItem.material.description}
              </p>
            )}
            {selectedQueueItem.material.contentBody && (
              <div className="p-4 sm:p-5 rounded-xl bg-white border border-slate-200 text-sm text-slate-800 whitespace-pre-line leading-relaxed">
                {selectedQueueItem.material.contentBody}
              </div>
            )}
            <InAppMaterialViewer
              url={selectedQueueItem.material.contentUrl}
              title={selectedQueueItem.material.materialTitle}
              contentType={selectedQueueItem.material.contentType}
              materialId={selectedQueueItem.material.id}
              userId={activeTrainee.id}
              onMediaHeartbeat={(watchedSeconds, _durationSeconds, progressPercent) => {
                if (!selectedQueueItem.material) return;
                void recordMaterialProgress({
                  enrollmentId: activeEnrollment.id,
                  materialId: selectedQueueItem.material.id,
                  watchedSeconds,
                  progressPercent,
                  eventType: "media_heartbeat",
                });
              }}
            />
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              {selectedQueueItem.material.contentType === "Kelas Online" || selectedQueueItem.material.contentType === "Virtual Meeting" ? (
                <>
                  Setelah selesai mengikuti sesi Kelas Online di atas, tekan tombol{" "}
                  <strong className="text-slate-800">Tandai Selesai</strong>.
                </>
              ) : (
                <>
                  Setelah selesai mempelajari materi di atas, tekan tombol{" "}
                  <strong className="text-slate-800">Tandai Selesai</strong> untuk melanjutkan ke pelajaran berikutnya.
                </>
              )}
            </p>
          </div>
        ) : null}

        {/* Personal Notes (for materials) */}
        {selectedMaterial && !itemLock.locked && (
          <div className="space-y-2.5 pt-4 border-t border-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <label
                htmlFor="lesson-personal-note"
                className="text-sm font-semibold text-slate-800 block"
              >
                Catatan Pribadi
              </label>
              {noteSavedStatus && (
                <span className="text-xs font-medium text-emerald-600 whitespace-nowrap">
                  {noteSavedStatus}
                </span>
              )}
            </div>
            <textarea
              id="lesson-personal-note"
              rows={3}
              value={noteDraft}
              onChange={(e) => {
                setNoteDraft(e.target.value);
                setNoteSavedStatus("Menyimpan...");
              }}
              placeholder="Tulis catatan penting dari pelajaran ini (tersimpan otomatis)..."
              className="w-full rounded-xl border border-slate-300 bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 p-3.5 text-sm outline-none transition"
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
                className="w-full sm:w-auto justify-center px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold inline-flex items-center gap-2 transition"
              >
                <Save className="w-4 h-4 shrink-0" />
                <span>Simpan Catatan</span>
              </button>
            </div>
          </div>
        )}

        {/* Completion Banner */}
        {totalQueueCount > 0 && completedQueueCount === totalQueueCount && (
          <div
            className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-sm ${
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
              <div>
                <div className="font-bold">
                  {canPrintCertificate
                    ? "Selamat! Semua pelajaran lulus & sertifikat siap."
                    : "Semua pelajaran di modul ini telah dikerjakan."}
                </div>
              </div>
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
              className={`w-full sm:w-auto justify-center inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl font-semibold text-xs sm:text-sm transition shrink-0 ${
                canPrintCertificate
                  ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                  : "bg-blue-600 hover:bg-blue-700 text-white"
              }`}
            >
              <span>
                {canPrintCertificate ? "Lihat Sertifikat" : "Nilai & Sertifikat"}
              </span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </Link>
          </div>
        )}

        {/* Previous / Next Page Stepper */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 pt-4 border-t border-slate-100">
          {prevQueueItem ? (
            <Link
              href={buildTraineeLessonHref({
                enrollmentId: activeEnrollment.id,
                itemKey: prevQueueItem.key,
                previewTraineeId: effectivePreview,
              })}
              onClick={() =>
                dispatchNavigationStart(
                  buildTraineeLessonHref({
                    enrollmentId: activeEnrollment.id,
                    itemKey: prevQueueItem.key,
                    previewTraineeId: effectivePreview,
                  })
                )
              }
              className="w-full sm:w-auto inline-flex items-center gap-2 px-4 py-3 sm:py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 text-sm font-medium transition sm:max-w-[48%]"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span className="truncate">
                #{prevQueueItem.queueOrder}: {prevQueueItem.title}
              </span>
            </Link>
          ) : (
            <Link
              href={backToListHref}
              onClick={() => dispatchNavigationStart(backToListHref)}
              className="w-full sm:w-auto inline-flex items-center justify-center sm:justify-start gap-2 px-4 py-3 sm:py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-sm font-medium transition"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>Kembali ke Daftar</span>
            </Link>
          )}

          {nextQueueItem &&
            (() => {
              const nextLock = queueLockMap.get(nextQueueItem.key) || {
                locked: false,
                missingRequirements: [],
              };
              const nextHref = buildTraineeLessonHref({
                enrollmentId: activeEnrollment.id,
                itemKey: nextQueueItem.key,
                previewTraineeId: effectivePreview,
              });
              if (nextLock.locked) {
                return (
                  <div
                    aria-disabled="true"
                    className="w-full sm:w-auto inline-flex items-center justify-between sm:justify-start gap-2 px-4 py-3 sm:py-2.5 rounded-xl text-sm font-medium bg-slate-100 border border-slate-200 text-slate-400 cursor-not-allowed sm:ml-auto sm:max-w-[48%]"
                  >
                    <Lock className="w-4 h-4 shrink-0" />
                    <span className="truncate">
                      Terkunci (#{nextQueueItem.queueOrder}: {nextQueueItem.title})
                    </span>
                  </div>
                );
              }
              return (
                <Link
                  href={nextHref}
                  onClick={() => dispatchNavigationStart(nextHref)}
                  className="w-full sm:w-auto inline-flex items-center justify-between sm:justify-start gap-2 px-4 py-3 sm:py-2.5 rounded-xl text-sm font-semibold bg-blue-600 hover:bg-blue-700 text-white transition sm:ml-auto sm:max-w-[48%]"
                >
                  <span className="truncate">
                    #{nextQueueItem.queueOrder}: {nextQueueItem.title}
                  </span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </Link>
              );
            })()}
        </div>
      </div>

      {/* Active Quiz / Exam Runner */}
      {(activeQuizPkg || activeExamMaterial) && (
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
    </div>
  );
}
