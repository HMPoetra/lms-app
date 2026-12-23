"use client";

import { withCsrfHeaders } from "@/lib/client-csrf";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Award,
  BarChart3,
  BookOpen,
  Briefcase,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Eye,
  FileText,
  Gamepad2,
  Grid3X3,
  GripVertical,
  History,
  Inbox,
  Layers,
  Link2,
  ListChecks,
  Lock,
  Plus,
  Presentation,
  Radio,
  RefreshCw,
  ShieldCheck,
  SquarePen,
  Trash2,
  Unlock,
  UserPlus,
  Users,
  Video,
  Volume2,
  Wrench,
  Zap,
} from "lucide-react";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { DataLoading, OpenBookAnimation } from "@/components/loading";
import { useParams, useRouter } from "next/navigation";
import { useFeedback } from "@/context/FeedbackContext";
import {
  useLMS,
  ApprovalStatus,
  AssessmentSubmissionRecord,
  buildUnifiedModuleQueue,
  getQueueSubtypeLabel,
  getQueueVisualKind,
  ModuleMaterial,
  QUEUE_VISUAL_KIND_STYLES,
  TrainingMethod,
  UnifiedModuleQueueItem,
} from "@/context/LMSContext";
import { AudienceInvitationPanel } from "@/components/AudienceInvitationPanel";
import { SyllabusScheduleInputs } from "@/components/SyllabusScheduleInputs";
import { OptionalDurationField } from "@/components/OptionalDurationField";
import { computeEndTimeFromStart, formatInvitationSummary, formatOptionalMinutes } from "@/lib/lms-audience";
import { dispatchNavigationStart } from "@/components/LoadingIndicators";
import { MaterialFileDropzone } from "@/components/MaterialFileDropzone";
import { detectInternalMeetingCode } from "@/components/meetings/EmbeddedMeetingCard";
import type { VirtualRoomDTO, VirtualRoomVisibility } from "@/lib/meeting-types";
import { ModuleTrainingHistorySection } from "@/components/modules/ModuleTrainingHistorySection";
import type {
  ModuleHistorySourcesPayload,
  ModuleTrainingHistoryRecord,
} from "@/lib/module-history-types";
import { ModalPortal } from "@/components/ui/ModalPortal";
import {
  getApprovalBadgeMeta,
  resolveModuleApprovalStatus,
} from "@/lib/lms-approval";

const InAppResourceModal = dynamic(
  () =>
    import("@/components/InAppMaterialViewer").then((m) => m.InAppResourceModal),
  { ssr: false }
);

const ModuleTrainingHistoryModal = dynamic(
  () =>
    import("@/components/modules/ModuleTrainingHistoryModal").then(
      (m) => m.ModuleTrainingHistoryModal
    ),
  { ssr: false }
);

const SubmissionDetailModal = dynamic(
  () =>
    import("@/components/QuizCardHelpers").then((m) => m.SubmissionDetailModal),
  { ssr: false }
);

const TrainerSubmissionInboxPanel = dynamic(
  () =>
    import("@/components/QuizCardHelpers").then(
      (m) => m.TrainerSubmissionInboxPanel
    ),
  {
    loading: () => (
      <DataLoading label="Memuat kotak masuk tugas peserta..." variant="table" rows={3} />
    ),
  }
);

export default function ModuleSubMaterialsPage() {
  const params = useParams();
  const router = useRouter();
  const { notify, confirm } = useFeedback();
  const moduleIdParam = Number(params?.id);

  const {
    currentUser,
    can,
    modules,
    materials,
    schedules,
    jobLevels,
    quizPackages,
    assessmentSubmissions,
    mcQuestions,
    getQuizPackagesForModule,
    updateQuizPackageModules,
    updateModuleAudience,
    updateAssessmentSubmissionScore,
    updateModule,
    addMaterial,
    updateMaterial,
    deleteMaterial,
    reorderMaterials,
    insertQuizAsMaterial,
    insertExamAsMaterial,
    updateMaterialExamGating,
    toggleModuleTaskLock,
    toggleMaterialQuizLock,
    getTrainingTitle,
    getUserName,
    submitForApproval,
    decideApproval,
  } = useLMS();

  const activeModule = modules.find((m) => m.id === moduleIdParam);
  const activeMaterials = activeModule
    ? materials
      .filter((mat) => mat.moduleId === activeModule.id)
      .sort((a, b) => a.sequenceOrder - b.sequenceOrder)
    : [];

  const moduleQuizPackages = useMemo(
    () => (activeModule ? getQuizPackagesForModule(activeModule.id) : []),
    [activeModule, quizPackages, getQuizPackagesForModule]
  );

  const coreMaterialsCount = useMemo(
    () =>
      activeMaterials.filter(
        (m) => m.contentType !== "Quiz" && m.contentType !== "Exam" && !m.isExam
      ).length,
    [activeMaterials]
  );

  const unifiedQueue: UnifiedModuleQueueItem[] = useMemo(() => {
    if (!activeModule) return [];
    return buildUnifiedModuleQueue({
      moduleId: activeModule.id,
      materials,
      quizPackages: moduleQuizPackages,
    });
  }, [activeModule, materials, moduleQuizPackages]);

  const unlinkedQuizPackages = useMemo(
    () =>
      activeModule
        ? quizPackages.filter((pkg) => !pkg.linkedModuleIds.includes(activeModule.id))
        : [],
    [activeModule, quizPackages]
  );

  // Sub-Material Form State
  const [matTitle, setMatTitle] = useState("");
  const [matType, setMatType] = useState<
    | "PDF"
    | "Video"
    | "Audio"
    | "Slide"
    | "Text"
    | "Praktik"
    | "Checkpoint"
    | "Kelas Online"
    | "Virtual Meeting"
    | "Quiz"
  >("PDF");
  const [matUrl, setMatUrl] = useState("");
  const [matDesc, setMatDesc] = useState("");
  const [matBody, setMatBody] = useState("");
  const [matMinutes, setMatMinutes] = useState<string>("60");
  const [matMandatory, setMatMandatory] = useState<boolean>(true);
  const [matPrerequisiteMode, setMatPrerequisiteMode] = useState<
    "sequential" | "specific_materials" | "none"
  >("sequential");
  const [matPrerequisiteIds, setMatPrerequisiteIds] = useState<number[]>([]);
  const [matRequireQuizPass, setMatRequireQuizPass] = useState<boolean>(false);
  const [matRequireTaskApproval, setMatRequireTaskApproval] = useState<boolean>(false);
  const [matRequireAttendance, setMatRequireAttendance] = useState<boolean>(false);
  const [matRequireEvaluation, setMatRequireEvaluation] = useState<boolean>(false);
  const [editingMaterialModal, setEditingMaterialModal] =
    useState<ModuleMaterial | null>(null);
  const [editMatTitle, setEditMatTitle] = useState("");
  const [editMatType, setEditMatType] =
    useState<ModuleMaterial["contentType"]>("PDF");
  const [editMatUrl, setEditMatUrl] = useState("");
  const [editMatDesc, setEditMatDesc] = useState("");
  const [editMatBody, setEditMatBody] = useState("");
  const [editMatMinutes, setEditMatMinutes] = useState<string>("30");
  const [editMatMandatory, setEditMatMandatory] = useState<boolean>(true);
  const [editMatPrereqMode, setEditMatPrereqMode] = useState<
    "sequential" | "specific_materials" | "none"
  >("sequential");
  const [editMatPrereqIds, setEditMatPrereqIds] = useState<number[]>([]);
  const [editMatRequireQuizPass, setEditMatRequireQuizPass] = useState<boolean>(false);
  const [editMatRequireTaskApproval, setEditMatRequireTaskApproval] = useState<boolean>(false);
  const [editMatRequireAttendance, setEditMatRequireAttendance] = useState<boolean>(false);
  const [editMatRequireEvaluation, setEditMatRequireEvaluation] = useState<boolean>(false);
  const [previewResource, setPreviewResource] = useState<{
    url: string;
    title?: string;
    contentType?: string;
    materialId?: number | null;
  } | null>(null);

  // Drag and Drop & Quiz Insertion State
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [subMatTab, setSubMatTab] = useState<"manual" | "meeting" | "quiz" | "exam">("manual");
  const [schedAutoEnabled, setSchedAutoEnabled] = useState(true);
  const [schedDate, setSchedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [schedStartTime, setSchedStartTime] = useState("09:00");
  const [schedEndTime, setSchedEndTime] = useState("10:00");
  const [schedMethod, setSchedMethod] = useState<TrainingMethod>("Online");
  const [schedRoomOrLink, setSchedRoomOrLink] = useState("");
  const [selectedQuizId, setSelectedQuizId] = useState<string>("");
  const [quickLinkQuizId, setQuickLinkQuizId] = useState<string>("");
  const [quizSequenceOrder, setQuizSequenceOrder] = useState<number>(1);

  // Virtual Meeting Sub-Material Insertion State
  const [meetingRooms, setMeetingRooms] = useState<VirtualRoomDTO[]>([]);
  const [endedMeetingCount, setEndedMeetingCount] = useState<number>(0);
  const [loadingMeetingRooms, setLoadingMeetingRooms] = useState(false);

  // Module Training History State
  const [moduleHistories, setModuleHistories] = useState<ModuleTrainingHistoryRecord[]>([]);
  const [loadingHistories, setLoadingHistories] = useState(false);
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [historyModalMode, setHistoryModalMode] = useState<"create" | "edit">("create");
  const [editingHistoryRecord, setEditingHistoryRecord] =
    useState<ModuleTrainingHistoryRecord | null>(null);
  const [historySources, setHistorySources] = useState<ModuleHistorySourcesPayload | null>(null);
  const [loadingHistorySources, setLoadingHistorySources] = useState(false);
  const [meetingInsertMode, setMeetingInsertMode] = useState<"existing" | "create">("existing");
  const [selectedMeetingCode, setSelectedMeetingCode] = useState<string>("");
  const [meetingMatTitle, setMeetingMatTitle] = useState<string>("");
  const [meetingMatDesc, setMeetingMatDesc] = useState<string>("");
  const [meetingMatMinutes, setMeetingMatMinutes] = useState<number>(60);
  const [meetingSequenceOrder, setMeetingSequenceOrder] = useState<number>(1);
  const [meetingMandatory, setMeetingMandatory] = useState<boolean>(true);
  const [newMeetingVisibility, setNewMeetingVisibility] = useState<VirtualRoomVisibility>("public");
  const [newMeetingPasscode, setNewMeetingPasscode] = useState<string>("");
  const [newMeetingWaitingRoom, setNewMeetingWaitingRoom] = useState<boolean>(false);
  const [creatingMeetingSubMat, setCreatingMeetingSubMat] = useState<boolean>(false);

  // Opsi Penguncian Kuis Dinamis & Manual
  const [quizLockType, setQuizLockType] = useState<"none" | "material" | "virtual_session" | "manual">("virtual_session");
  const [quizSelectedPrereqTitle, setQuizSelectedPrereqTitle] = useState<string>("");
  const [quizInitiallyUnlocked, setQuizInitiallyUnlocked] = useState<boolean>(false);

  // Ujian Akhir (Post-Test) State & Checkpoint Gating Configurator
  const [selectedExamId, setSelectedExamId] = useState<string>("");
  const [customExamTitle, setCustomExamTitle] = useState<string>("Ujian Akhir Modul");
  const [customExamMinutes, setCustomExamMinutes] = useState<number>(60);
  const [customExamPassingGrade, setCustomExamPassingGrade] = useState<number>(80);
  const [examGatingMode, setExamGatingMode] = useState<"all" | "checkpoint" | "none">("checkpoint");
  const [examCheckpointOrder, setExamCheckpointOrder] = useState<number>(3);

  // Modal Atur Ulang Checkpoint Ujian yang sudah ada di list
  const [editingExamModal, setEditingExamModal] = useState<ModuleMaterial | null>(null);
  const [editExamGatingMode, setEditExamGatingMode] = useState<"all" | "checkpoint" | "none">("checkpoint");
  const [editExamCheckpointOrder, setEditExamCheckpointOrder] = useState<number>(3);

  // Inbox ACC & Penilaian Tugas Mandiri Peserta (scoped ke modul aktif)
  const moduleInboxSubmissions = useMemo(() => {
    if (!activeModule) return [];
    return assessmentSubmissions.filter(
      (s) =>
        s.moduleId === activeModule.id &&
        (s.reviewStatus === "pending_review" ||
          s.category === "Tugas" ||
          s.category === "Esay" ||
          s.reviewStatus === "graded")
    );
  }, [activeModule, assessmentSubmissions]);

  const pendingModuleInboxCount = useMemo(
    () =>
      moduleInboxSubmissions.filter((s) => s.reviewStatus === "pending_review")
        .length,
    [moduleInboxSubmissions]
  );

  const [inboxOpen, setInboxOpen] = useState(false);
  const [inboxUserToggled, setInboxUserToggled] = useState(false);
  const [inspectedSubmission, setInspectedSubmission] =
    useState<AssessmentSubmissionRecord | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const paramsObj = new URLSearchParams(window.location.search);
    const section = paramsObj.get("section") || paramsObj.get("tab");
    if (section === "inbox") {
      setInboxOpen(true);
    } else if (section === "history") {
      window.requestAnimationFrame(() => {
        document
          .getElementById("module-training-history")
          ?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  }, [activeModule?.id]);

  const loadModuleHistories = useCallback(async () => {
    if (!activeModule?.id) return;
    setLoadingHistories(true);
    try {
      const res = await fetch(`/api/module-history?moduleId=${activeModule.id}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (res.ok && data.ok && Array.isArray(data.histories)) {
        setModuleHistories(data.histories);
      }
    } catch {
      // ignore
    } finally {
      setLoadingHistories(false);
    }
  }, [activeModule?.id]);

  const loadHistorySources = useCallback(async () => {
    if (!activeModule?.id) return;
    setLoadingHistorySources(true);
    try {
      const res = await fetch(
        `/api/module-history?moduleId=${activeModule.id}&includeSources=1`,
        { cache: "no-store" }
      );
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
  }, [activeModule?.id]);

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

  const canManageHistory =
    currentUser?.role === "kepala_admin" ||
    (currentUser?.role === "trainer" &&
      Boolean(
        activeModule &&
        (activeModule.ownerTrainerId === currentUser.id ||
          activeModule.createdBy === currentUser.id)
      ));

  useEffect(() => {
    if (!inboxUserToggled && pendingModuleInboxCount > 0) {
      setInboxOpen(true);
    }
  }, [pendingModuleInboxCount, inboxUserToggled]);

  const handleToggleModuleInbox = () => {
    setInboxUserToggled(true);
    setInboxOpen((prev) => {
      const next = !prev;
      if (next && typeof window !== "undefined") {
        window.requestAnimationFrame(() => {
          document
            .getElementById("module-submission-inbox")
            ?.scrollIntoView({ behavior: "smooth", block: "start" });
        });
      }
      return next;
    });
  };

  const handleFinalizeModuleInboxGrade = (
    submissionId: number,
    score: number,
    trainerNote: string
  ) => {
    if (!can("grade_manual")) {
      notify({
        type: "warning",
        message: "Anda tidak memiliki izin ACC / koreksi nilai tugas peserta.",
      });
      return;
    }
    const updated = updateAssessmentSubmissionScore(submissionId, score, {
      trainerNote,
      markAsManualTrainer: true,
    });
    if (!updated) {
      notify({
        type: "error",
        message: "Gagal memperbarui status ACC & nilai peserta.",
      });
      return;
    }
    notify({
      type: "success",
      message: `Tugas ${updated.participantName} berhasil di-ACC dengan nilai ${score}/100.`,
    });
  };

  useEffect(() => {
    if (activeMaterials.length > 0) {
      if (!quizSelectedPrereqTitle || !activeMaterials.some((m) => m.materialTitle === quizSelectedPrereqTitle)) {
        setQuizSelectedPrereqTitle(activeMaterials[0].materialTitle);
      }
      setExamCheckpointOrder((prev) =>
        Math.min(prev, activeMaterials.length) || 1
      );
    } else {
      setQuizSelectedPrereqTitle("");
    }
    setQuizSequenceOrder(activeMaterials.length + 1);
    setMeetingSequenceOrder(activeMaterials.length + 1);
  }, [activeModule?.id, activeMaterials.length]);

  const fetchAvailableMeetingRooms = useCallback(async () => {
    setLoadingMeetingRooms(true);
    try {
      const res = await fetch("/api/meetings", { cache: "no-store" });
      const data = await res.json();
      if (res.ok && data.ok && Array.isArray(data.rooms)) {
        const endedCount = data.rooms.filter(
          (r: VirtualRoomDTO) => r.roomStatus === "ended"
        ).length;
        setEndedMeetingCount(endedCount);
        const usable: VirtualRoomDTO[] = data.rooms.filter(
          (r: VirtualRoomDTO) => r.roomStatus !== "ended"
        );
        setMeetingRooms(usable);
        setSelectedMeetingCode((prev) => {
          if (usable.some((r) => r.roomCode === prev)) return prev;
          return usable[0]?.roomCode || "";
        });
      }
    } catch {
      // ignore background fetch errors
    } finally {
      setLoadingMeetingRooms(false);
    }
  }, []);

  useEffect(() => {
    fetchAvailableMeetingRooms();
  }, [fetchAvailableMeetingRooms]);

  const selectedMeetingRoom = useMemo(
    () =>
      meetingRooms.find((r) => r.roomCode === selectedMeetingCode) ||
      meetingRooms[0] ||
      null,
    [meetingRooms, selectedMeetingCode]
  );

  const handleInsertVirtualMeeting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeModule || creatingMeetingSubMat) return;

    const targetOrder = Math.max(
      1,
      Math.min(activeMaterials.length + 1, Number(meetingSequenceOrder) || activeMaterials.length + 1)
    );
    const duration = Number(meetingMatMinutes) === 0 ? 0 : Math.max(5, Number(meetingMatMinutes) || 60);

    const currentSchedPayload =
      schedAutoEnabled && schedDate && schedStartTime
        ? {
          enabled: true,
          startDate: schedDate,
          endDate: schedDate,
          startTime: schedStartTime,
          endTime: schedEndTime || computeEndTimeFromStart(schedStartTime, duration),
          method: schedMethod,
          roomOrLink: schedRoomOrLink.trim() || undefined,
        }
        : undefined;

    if (meetingInsertMode === "existing") {
      if (!selectedMeetingRoom) {
        notify({
          type: "warning",
          title: "Belum Ada Room Terpilih",
          message: "Pilih ruang Kelas Online tersedia atau beralih ke tab Buat Room Baru.",
          category: "Silabus",
        });
        return;
      }
      const title =
        meetingMatTitle.trim() || `Sesi Kelas Online: ${selectedMeetingRoom.roomName}`;
      addMaterial({
        moduleId: activeModule.id,
        materialTitle: title,
        contentType: "Kelas Online",
        contentUrl: `/meetings/${encodeURIComponent(selectedMeetingRoom.roomCode)}`,
        description:
          meetingMatDesc.trim() ||
          selectedMeetingRoom.roomDescription ||
          `Sesi tatap muka daring (${selectedMeetingRoom.roomCode}) bersama Host ${selectedMeetingRoom.hostName}.`,
        zoomMeetingTitle: selectedMeetingRoom.roomName,
        sequenceOrder: targetOrder,
        estimatedMinutes: duration,
        isMandatory: meetingMandatory,
      }, currentSchedPayload);
      setMeetingMatTitle("");
      setMeetingMatDesc("");
      setSchedRoomOrLink("");
      setMeetingSequenceOrder(activeMaterials.length + 2);
      notify({
        type: "success",
        title: "Sesi Kelas Online Disisipkan",
        message: `Sesi "${title}" (${selectedMeetingRoom.roomCode}) disisipkan pada urutan #${targetOrder}${currentSchedPayload ? " & ditambahkan ke Jadwal" : ""}.`,
        category: "Silabus",
      });
      return;
    }

    // Create new Virtual Meeting Room directly and link it into syllabus
    const roomTitle = meetingMatTitle.trim();
    if (roomTitle.length < 3) {
      notify({
        type: "warning",
        title: "Nama Sesi Wajib Diisi",
        message: "Masukkan judul sesi Kelas Online minimal 3 karakter.",
        category: "Silabus",
      });
      return;
    }
    if (newMeetingPasscode.trim() && newMeetingPasscode.trim().length < 4) {
      notify({
        type: "warning",
        title: "Password Terlalu Pendek",
        message: "Password ruangan opsional minimal 4 karakter.",
        category: "Silabus",
      });
      return;
    }

    setCreatingMeetingSubMat(true);
    try {
      const res = await fetch("/api/meetings", {
        method: "POST", headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          roomName: roomTitle,
          roomDescription:
            meetingMatDesc.trim() ||
            `Sesi Kelas Online untuk modul ${activeModule.moduleCode} — ${activeModule.moduleTitle}.`,
          roomVisibility: newMeetingVisibility,
          passcode: newMeetingPasscode.trim() || undefined,
          maxParticipants: 50,
          waitingRoomEnabled: newMeetingWaitingRoom,
          allowParticipantScreenShare: true,
          allowParticipantChat: true,
          startImmediately: true,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok || !data.room) {
        notify({
          type: "error",
          title: "Gagal Membuat Room",
          message: data.error || "Tidak dapat membuat ruang Kelas Online baru.",
          category: "Meeting",
        });
        return;
      }

      const createdRoom: VirtualRoomDTO = data.room;
      addMaterial({
        moduleId: activeModule.id,
        materialTitle: roomTitle,
        contentType: "Kelas Online",
        contentUrl: `/meetings/${encodeURIComponent(createdRoom.roomCode)}`,
        description:
          meetingMatDesc.trim() ||
          `Sesi Kelas Online (${createdRoom.roomCode}) terhubung langsung dengan modul ${activeModule.moduleCode}.`,
        zoomMeetingTitle: createdRoom.roomName,
        sequenceOrder: targetOrder,
        estimatedMinutes: duration,
        isMandatory: meetingMandatory,
      }, currentSchedPayload);

      setMeetingMatTitle("");
      setMeetingMatDesc("");
      setNewMeetingPasscode("");
      setNewMeetingWaitingRoom(false);
      setSchedRoomOrLink("");
      setMeetingSequenceOrder(activeMaterials.length + 2);
      notify({
        type: "success",
        title: "Room & Sesi Silabus Dibuat",
        message: `Room baru ${createdRoom.roomCode} dibuat & disisipkan pada urutan #${targetOrder}${currentSchedPayload ? " + masuk ke Jadwal" : ""}.`,
        category: "Silabus",
      });
      await fetchAvailableMeetingRooms();
    } catch {
      notify({
        type: "error",
        title: "Koneksi Gagal",
        message: "Gagal menghubungi server untuk membuat ruang Kelas Online.",
        category: "Meeting",
      });
    } finally {
      setCreatingMeetingSubMat(false);
    }
  };

  useEffect(() => {
    setSelectedQuizId((prev) => {
      if (moduleQuizPackages.some((q) => q.id === prev)) return prev;
      return moduleQuizPackages[0]?.id || "";
    });
  }, [activeModule?.id, moduleQuizPackages]);

  useEffect(() => {
    setQuickLinkQuizId((prev) => {
      if (unlinkedQuizPackages.some((q) => q.id === prev)) return prev;
      return unlinkedQuizPackages[0]?.id || "";
    });
  }, [activeModule?.id, unlinkedQuizPackages]);

  const selectedQuizPkg = useMemo(
    () =>
      moduleQuizPackages.find((q) => q.id === selectedQuizId) ||
      moduleQuizPackages[0] ||
      null,
    [moduleQuizPackages, selectedQuizId]
  );

  const handleAddSubMaterial = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeModule || !matTitle.trim()) return;
    const durationMinutes = Number(matMinutes) === 0 ? 0 : Math.max(1, Number(matMinutes) || 15);
    const schedPayload =
      schedAutoEnabled && schedDate && schedStartTime
        ? {
          enabled: true,
          startDate: schedDate,
          endDate: schedDate,
          startTime: schedStartTime,
          endTime: schedEndTime || computeEndTimeFromStart(schedStartTime, durationMinutes),
          method: schedMethod,
          roomOrLink: schedRoomOrLink.trim() || undefined,
        }
        : undefined;
    addMaterial({
      moduleId: activeModule.id,
      materialTitle: matTitle.trim(),
      contentType: matType,
      contentUrl: matUrl.trim() || `#materi-${activeMaterials.length + 1}`,
      description: matDesc.trim() || undefined,
      contentBody: matBody.trim() || undefined,
      sequenceOrder: activeMaterials.length + 1,
      estimatedMinutes: durationMinutes,
      isMandatory: matMandatory,
      prerequisiteMode: matPrerequisiteMode,
      prerequisiteMaterialIds:
        matPrerequisiteMode === "specific_materials" ? matPrerequisiteIds : [],
      requireQuizPass: matRequireQuizPass,
      requireTaskApproval: matRequireTaskApproval,
      requireAttendance: matRequireAttendance,
      requireEvaluation: matRequireEvaluation,
    }, schedPayload);
    if (schedPayload) {
      notify({
        type: "success",
        title: "Ditambahkan ke Silabus & Jadwal",
        message: `Komponen "${matTitle.trim()}" dijadwalkan pada ${schedPayload.startDate} (${schedPayload.startTime}–${schedPayload.endTime}).`,
        category: "Jadwal",
      });
    } else {
      notify({
        type: "success",
        title: "Sub-Materi Ditambahkan",
        message: `"${matTitle.trim()}" ditambahkan ke urutan #${activeMaterials.length + 1}.`,
        category: "Kurikulum",
      });
    }
    setMatTitle("");
    setMatDesc("");
    setMatBody("");
    setMatMinutes("60");
    setMatMandatory(true);
    setMatPrerequisiteMode("sequential");
    setMatPrerequisiteIds([]);
    setMatRequireQuizPass(false);
    setMatRequireTaskApproval(false);
    setMatRequireAttendance(false);
    setMatRequireEvaluation(false);
    setSchedRoomOrLink("");
  };

  const openEditMaterialModal = (mat: ModuleMaterial) => {
    setEditingMaterialModal(mat);
    setEditMatTitle(mat.materialTitle);
    setEditMatType(mat.contentType);
    setEditMatUrl(mat.contentUrl);
    setEditMatDesc(mat.description || "");
    setEditMatBody(mat.contentBody || "");
    setEditMatMinutes(
      String(Number(mat.estimatedMinutes) === 0 ? 0 : Math.max(1, Number(mat.estimatedMinutes) || 15))
    );
    setEditMatMandatory(mat.isMandatory !== false);
    setEditMatPrereqMode(
      mat.prerequisiteMode === "none" || mat.prerequisiteMode === "specific_materials"
        ? mat.prerequisiteMode
        : "sequential"
    );
    setEditMatPrereqIds(mat.prerequisiteMaterialIds || []);
    setEditMatRequireQuizPass(Boolean(mat.requireQuizPass));
    setEditMatRequireTaskApproval(Boolean(mat.requireTaskApproval));
    setEditMatRequireAttendance(Boolean(mat.requireAttendance));
    setEditMatRequireEvaluation(Boolean(mat.requireEvaluation));
  };

  const handleSaveMaterialEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMaterialModal || !editMatTitle.trim()) return;
    updateMaterial(editingMaterialModal.id, {
      materialTitle: editMatTitle.trim(),
      contentType: editMatType,
      contentUrl: editMatUrl.trim(),
      description: editMatDesc.trim() || undefined,
      contentBody: editMatBody.trim() || undefined,
      estimatedMinutes: Number(editMatMinutes) === 0 ? 0 : Math.max(1, Number(editMatMinutes) || 15),
      isMandatory: editMatMandatory,
      prerequisiteMode: editMatPrereqMode,
      prerequisiteMaterialIds:
        editMatPrereqMode === "specific_materials" ? editMatPrereqIds : [],
      requireQuizPass: editMatRequireQuizPass,
      requireTaskApproval: editMatRequireTaskApproval,
      requireAttendance: editMatRequireAttendance,
      requireEvaluation: editMatRequireEvaluation,
    });
    setEditingMaterialModal(null);
    notify({
      type: "success",
      title: "Sub-Materi Diperbarui",
      message: `Aturan & isi "${editMatTitle.trim()}" berhasil disimpan.`,
      category: "Kurikulum",
    });
  };

  // Drag and Drop Handlers for Sub-Materi
  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDraggedIndex(index);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", index.toString());
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dragOverIndex !== index) {
      setDragOverIndex(index);
    }
  };

  const handleDragEnd = () => {
    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  const handleDrop = (e: React.DragEvent, targetIndex: number) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === targetIndex || !activeModule) {
      handleDragEnd();
      return;
    }

    const items = [...activeMaterials];
    const [draggedItem] = items.splice(draggedIndex, 1);
    items.splice(targetIndex, 0, draggedItem);

    reorderMaterials(
      activeModule.id,
      items.map((m) => m.id)
    );
    notify({
      type: "success",
      title: "Urutan Silabus Diperbarui",
      message: `Komponen silabus dipindahkan ke urutan #${targetIndex + 1}.`,
      category: "Silabus",
    });

    handleDragEnd();
  };

  const handleMoveMaterial = (currentIndex: number, direction: "up" | "down") => {
    if (!activeModule) return;
    const targetIndex = direction === "up" ? currentIndex - 1 : currentIndex + 1;
    if (targetIndex < 0 || targetIndex >= activeMaterials.length) return;

    const items = [...activeMaterials];
    const [movedItem] = items.splice(currentIndex, 1);
    items.splice(targetIndex, 0, movedItem);

    reorderMaterials(
      activeModule.id,
      items.map((m) => m.id)
    );
    notify({
      type: "success",
      title: "Urutan Silabus Diperbarui",
      message: `"${movedItem.materialTitle}" dipindahkan ke urutan #${targetIndex + 1}.`,
      category: "Silabus",
    });
  };

  const handleInsertQuiz = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeModule) return;
    const quiz = selectedQuizPkg;
    if (!quiz) return;
    const targetOrder = Math.max(1, Number(quizSequenceOrder) || activeMaterials.length + 1);
    const schedPayload =
      schedAutoEnabled && schedDate && schedStartTime
        ? {
          enabled: true,
          startDate: schedDate,
          endDate: schedDate,
          startTime: schedStartTime,
          endTime: schedEndTime || computeEndTimeFromStart(schedStartTime, quiz.estimatedMinutes),
          method: schedMethod,
          roomOrLink: schedRoomOrLink.trim() || undefined,
        }
        : undefined;

    insertQuizAsMaterial(activeModule.id, {
      title: quiz.title,
      durationMinutes: quiz.estimatedMinutes,
      sequenceOrder: targetOrder,
      quizId: quiz.id,
      quizLockType,
      quizIsManuallyUnlocked: quizInitiallyUnlocked,
      requiredMaterialTitle: quizSelectedPrereqTitle,
      zoomMeetingTitle: "Workshop Hands-on Dropcore FTTH & K3 Panjat Tiang (Live via Zoom)",
    }, schedPayload);

    setSchedRoomOrLink("");
    notify({
      type: "success",
      title: "Kuis Disisipkan",
      message: `Kuis "${quiz.title}" berhasil disisipkan pada urutan #${targetOrder}${schedPayload ? " & masuk ke Jadwal" : ""}!`,
      category: "Silabus",
    });
  };

  const handleQuickLinkQuizPackage = () => {
    if (!activeModule || !quickLinkQuizId) return;
    const targetPkg = quizPackages.find((p) => p.id === quickLinkQuizId);
    if (!targetPkg) return;
    const nextModuleIds = Array.from(new Set([...targetPkg.linkedModuleIds, activeModule.id]));
    updateQuizPackageModules(targetPkg.id, nextModuleIds);
    setSelectedQuizId(targetPkg.id);
    notify({
      type: "success",
      title: "Quiz Dikaitkan",
      message: `Quiz "${targetPkg.title}" berhasil dikaitkan ke modul ${activeModule.moduleCode}!`,
      category: "Silabus",
    });
  };

  const handleInsertExam = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeModule) return;
    const linkedExamPkg = quizPackages.find((p) => p.id === selectedExamId) || null;
    const examTitle = (customExamTitle.trim() || linkedExamPkg?.title || "").trim();
    if (!examTitle) {
      notify({
        type: "warning",
        title: "Judul Ujian Wajib Diisi",
        message: "Pilih paket soal dari database atau tulis judul Ujian Akhir terlebih dahulu.",
      });
      return;
    }
    const examMinutes = Number(customExamMinutes) === 0 ? 0 : Math.max(5, Number(customExamMinutes) || 60);
    const examPassingGrade = Math.min(100, Math.max(0, Number(customExamPassingGrade) || 80));
    const checkpointMat = activeMaterials.find(
      (m, idx) => (m.sequenceOrder || idx + 1) === examCheckpointOrder
    );
    const schedPayload =
      schedAutoEnabled && schedDate && schedStartTime
        ? {
          enabled: true,
          startDate: schedDate,
          endDate: schedDate,
          startTime: schedStartTime,
          endTime: schedEndTime || computeEndTimeFromStart(schedStartTime, examMinutes),
          method: schedMethod,
          roomOrLink: schedRoomOrLink.trim() || undefined,
        }
        : undefined;

    insertExamAsMaterial(activeModule.id, {
      title: examTitle,
      durationMinutes: examMinutes,
      passingGrade: examPassingGrade,
      examId: linkedExamPkg ? linkedExamPkg.id : `exam-${Date.now()}`,
      requiresAllPriorCompleted: examGatingMode === "all",
      examGatingMode,
      requiredCheckpointOrder: examGatingMode === "checkpoint" ? examCheckpointOrder : undefined,
      requiredCheckpointTitle:
        examGatingMode === "checkpoint"
          ? checkpointMat?.materialTitle || `Materi #${examCheckpointOrder}`
          : undefined,
    }, schedPayload);

    const ruleSummary =
      examGatingMode === "checkpoint"
        ? `Syarat: Tuntas s/d Materi #${examCheckpointOrder}`
        : examGatingMode === "all"
          ? `Syarat: Seluruh Materi #${activeMaterials.length} Tuntas`
          : "Bebas Akses Langsung";

    setSchedRoomOrLink("");
    notify({
      type: "success",
      title: "Ujian Akhir Disisipkan",
      message: `Ujian Akhir "${examTitle}" disisipkan di posisi #${activeMaterials.length + 1} (${ruleSummary})${schedPayload ? " & ditambahkan ke Jadwal" : ""}!`,
      category: "Silabus",
    });
  };

  const handleSaveExamGatingEdit = () => {
    if (!editingExamModal) return;
    const checkpointMat = activeMaterials.find(
      (m, idx) => (m.sequenceOrder || idx + 1) === editExamCheckpointOrder
    );

    updateMaterialExamGating(editingExamModal.id, {
      requiresAllPriorCompleted: editExamGatingMode === "all",
      examGatingMode: editExamGatingMode,
      requiredCheckpointOrder:
        editExamGatingMode === "checkpoint" ? editExamCheckpointOrder : undefined,
      requiredCheckpointTitle:
        editExamGatingMode === "checkpoint"
          ? checkpointMat?.materialTitle || `Materi #${editExamCheckpointOrder}`
          : undefined,
    });

    setEditingExamModal(null);
    notify({
      type: "success",
      title: "Aturan Ujian Diperbarui",
      message: "Peraturan akses ujian berhasil diperbarui!",
      category: "Silabus",
    });
  };

  const badgeStyle = (st: ApprovalStatus) => getApprovalBadgeMeta(st).badgeClass;

  const materialIcon = (t: ModuleMaterial["contentType"]) => {
    switch (t) {
      case "PDF":
        return <FileText className="w-4 h-4 text-rose-600" />;
      case "Video":
        return <Video className="w-4 h-4 text-blue-600" />;
      case "Audio":
        return <Volume2 className="w-4 h-4 text-indigo-600" />;
      case "Slide":
        return <Presentation className="w-4 h-4 text-amber-600" />;
      case "Text":
        return <BookOpen className="w-4 h-4 text-indigo-600" />;
      case "Praktik":
        return <Wrench className="w-4 h-4 text-emerald-600" />;
      case "Checkpoint":
        return <CheckCircle2 className="w-4 h-4 text-cyan-600" />;
      case "Kelas Online":
      case "Virtual Meeting":
        return <Radio className="w-4 h-4 text-emerald-600" />;
      case "Quiz":
        return <Gamepad2 className="w-4 h-4 text-purple-600" />;
      case "Exam":
        return <Award className="w-4 h-4 text-amber-500" />;
    }
  };

  const activeModuleBatches = useMemo(
    () =>
      activeModule
        ? schedules.filter(
          (s) =>
            s.moduleId === activeModule.id &&
            s.scheduleStatus !== "Completed" &&
            s.scheduleStatus !== "Cancelled"
        )
        : [],
    [schedules, activeModule]
  );

  if (!activeModule) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center max-w-xl mx-auto my-8 space-y-4 shadow-sm">
        <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <h1 className="text-lg font-bold text-slate-900">Modul Tidak Ditemukan</h1>
        <p className="text-xs text-slate-500">
          Modul dengan ID <code className="font-mono bg-slate-100 px-1.5 py-0.5">{String(params?.id || "")}</code> tidak tersedia atau telah dihapus.
        </p>
        <Link
          href="/modules"
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Kembali ke Manajemen Modul
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Breadcrumb & Header Halaman Eksternal (Frame Kotak) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm">
        {/* Top Action Strip */}
        <div className="px-4 sm:px-6 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/modules"
            className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 hover:text-blue-700 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:border-blue-500 transition"
          >
            <ArrowLeft className="w-3 h-3" />
            Kembali ke Manajemen Modul
          </Link>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto min-w-0">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 shrink-0">
              Pindah Modul:
            </span>
            <select
              value={activeModule.id}
              onChange={(e) => {
                const targetUrl = `/modules/${e.target.value}`;
                dispatchNavigationStart(targetUrl);
                router.push(targetUrl);
              }}
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 w-full sm:w-auto sm:max-w-xs min-w-0 truncate"
            >
              {modules.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.moduleCode} — {m.moduleTitle}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Module Summary Header */}
        <div className="p-4 sm:p-6 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-blue-600 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5" />
                Manajemen Sub-Materi Dinamis
              </span>
              <span className="text-slate-300 hidden sm:inline">|</span>
              <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-xl bg-blue-50 text-blue-700 border border-blue-200">
                {activeModule.moduleCode}
              </span>
              {(() => {
                const modApStatus = resolveModuleApprovalStatus(activeModule);
                const modApMeta = getApprovalBadgeMeta(modApStatus);
                return (
                  <span
                    className={`text-xs font-bold px-2.5 py-0.5 rounded-full border ${badgeStyle(
                      modApStatus
                    )}`}
                  >
                    {modApMeta.label}
                  </span>
                );
              })()}
            </div>

            <h1 className="text-lg sm:text-xl xl:text-2xl font-bold text-slate-900">
              {activeModule.moduleTitle}
            </h1>
            {activeModule.rejectionReason && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-800">
                <span className="font-semibold">Catatan Head Admin: </span>
                {activeModule.rejectionReason}
              </div>
            )}
            <p className="text-xs text-slate-500 leading-relaxed">
              Program:{" "}
              <span className="font-semibold text-blue-700">
                {getTrainingTitle(activeModule.trainingNameId)}
              </span>{" "}
              • Pembuat: <span className="font-semibold text-slate-700">{getUserName(activeModule.createdBy)}</span> •{" "}
              Setiap penambahan/penghapusan sub-materi otomatis memperbarui kolom{" "}
              <code className="bg-slate-100 px-1 py-0.5 font-mono text-[11px]">total_materials</code>.
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {can("manage_module") &&
                (resolveModuleApprovalStatus(activeModule) === "Draft" ||
                  resolveModuleApprovalStatus(activeModule) === "Revision Required" ||
                  resolveModuleApprovalStatus(activeModule) === "Rejected") && (
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await submitForApproval({
                        entityType: "module",
                        entityId: activeModule.id,
                      });
                      if (!res.ok) {
                        notify({ type: "error", title: "Gagal Mengajukan", message: res.error || "Gagal." });
                        return;
                      }
                      notify({ type: "success", title: "Diajukan", message: `${activeModule.moduleCode} diajukan ke Head Admin.` });
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-[11px] font-bold text-white transition"
                  >
                    <ShieldCheck className="w-3 h-3" />
                    <span>Ajukan Approval</span>
                  </button>
                )}
              {currentUser.role === "kepala_admin" &&
                resolveModuleApprovalStatus(activeModule) !== "Approved" && (
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await decideApproval({
                        entityType: "module",
                        entityId: activeModule.id,
                        toStatus: "Approved",
                      });
                      if (!res.ok) {
                        notify({ type: "error", title: "Gagal Approve", message: res.error || "Gagal." });
                        return;
                      }
                      notify({ type: "success", title: "Modul Disetujui", message: `${activeModule.moduleCode} disetujui (Approved).` });
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-[11px] font-bold text-white transition"
                  >
                    <CheckCircle2 className="w-3 h-3" />
                    <span>Approve Modul</span>
                  </button>
                )}
              <Link
                href={`/schedule?moduleId=${activeModule.id}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-slate-200 bg-slate-50 hover:bg-blue-50 text-[11px] font-bold text-slate-700 hover:text-blue-700"
              >
                <CalendarDays className="w-3 h-3" />
                <span>Jadwal Batch Modul ({activeModuleBatches.length} Aktif)</span>
              </Link>
              <Link
                href={`/users-data?moduleId=${activeModule.id}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-slate-200 bg-slate-50 hover:bg-blue-50 text-[11px] font-bold text-slate-700 hover:text-blue-700"
              >
                <Users className="w-3 h-3" />
                <span>Lihat Peserta Terdaftar</span>
              </Link>
              <Link
                href={`/modules?section=quiz&moduleId=${activeModule.id}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-purple-200 bg-purple-50 hover:bg-purple-100 text-[11px] font-bold text-purple-800"
              >
                <Gamepad2 className="w-3 h-3 text-purple-600" />
                <span>Kelola Quiz &amp; Nilai Modul ({moduleQuizPackages.length})</span>
              </Link>
              <button
                type="button"
                onClick={handleToggleModuleInbox}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 border text-[11px] font-bold transition ${pendingModuleInboxCount > 0
                  ? "border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900"
                  : inboxOpen
                    ? "border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800"
                    : "border-slate-200 bg-slate-50 hover:bg-amber-50 text-slate-700 hover:text-amber-900"
                  }`}
              >
                <Inbox
                  className={`w-3 h-3 ${pendingModuleInboxCount > 0
                    ? "text-amber-600"
                    : inboxOpen
                      ? "text-emerald-600"
                      : "text-amber-700"
                    }`}
                />
                <span>Inbox Tugas Mandiri</span>
                {pendingModuleInboxCount > 0 ? (
                  <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-slate-950 text-[10px] font-black">
                    {pendingModuleInboxCount} Menunggu ACC
                  </span>
                ) : (
                  <span className="px-1.5 py-0.5 rounded-full bg-slate-200/80 text-slate-700 text-[10px] font-bold">
                    {moduleInboxSubmissions.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  document
                    .getElementById("module-training-history")
                    ?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[11px] font-bold text-blue-800 transition"
              >
                <History className="w-3 h-3 text-blue-600" />
                <span>History Pelatihan</span>
                <span className="px-1.5 py-0.5 rounded-full bg-blue-600 text-white text-[10px] font-black">
                  {moduleHistories.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  document
                    .getElementById("module-audience-invite")
                    ?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-[11px] font-bold text-indigo-800 transition"
              >
                <UserPlus className="w-3 h-3 text-indigo-600" />
                <span>Undang Peserta: {formatInvitationSummary(activeModule.invitedAudience, jobLevels)}</span>
              </button>
              {activeModuleBatches.length > 0 && activeModule.verificationStatus === "Approved" && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-900">
                  <AlertTriangle className="w-3 h-3 text-amber-600" />
                  <span>Dipakai {activeModuleBatches.length} batch aktif — perubahan materi memengaruhi progres peserta</span>
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 border border-slate-200 bg-slate-50 divide-x divide-slate-200 shrink-0 text-center">
            <div className="px-2.5 sm:px-4 py-2.5">
              <div className="text-[10px] uppercase font-bold text-slate-500">Antrian Belajar</div>
              <div className="text-sm sm:text-base font-black text-indigo-700">
                {unifiedQueue.length} Item
              </div>
            </div>
            <div className="px-2.5 sm:px-4 py-2.5">
              <div className="text-[10px] uppercase font-bold text-slate-500">Passing Grade</div>
              <div className="text-sm sm:text-base font-black text-emerald-700">
                {activeModule.passingGrade}
              </div>
            </div>
            <div className="px-2.5 sm:px-4 py-2.5">
              <div className="text-[10px] uppercase font-bold text-slate-500">Standar Jam</div>
              <div className="text-sm sm:text-base font-black text-slate-800">
                {activeModule.standardHours} Jam
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Inbox ACC & Penilaian Tugas Mandiri Peserta (Modul Aktif) */}
      {inboxOpen && (
        <section id="module-submission-inbox" className="scroll-mt-4">
          <TrainerSubmissionInboxPanel
            submissions={assessmentSubmissions}
            modules={modules}
            quizPackages={quizPackages}
            fixedModuleId={activeModule.id}
            canGrade={can("grade_manual")}
            title={`Inbox Tugas Mandiri & Esai — ${activeModule.moduleCode}`}
            subtitle={`Periksa tugas mandiri maupun jawaban esai peserta pada modul "${activeModule.moduleTitle}", lakukan ACC, dan tetapkan nilai final.`}
            onFinalizeGrade={handleFinalizeModuleInboxGrade}
            onInspectSubmission={(sub) => setInspectedSubmission(sub)}
            onPreviewAttachment={(res) =>
              setPreviewResource({ url: res.url, title: res.title })
            }
            onClose={() => {
              setInboxUserToggled(true);
              setInboxOpen(false);
            }}
          />
        </section>
      )}

      {/* Aturan Penguncian Tugas (Gating Rules Card - Frame Kotak) */}
      <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200 flex items-start gap-3 shadow-sm">
        <div className="p-2.5 rounded-xl bg-blue-600 text-white shrink-0">
          <ShieldCheck className="w-4 h-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-black text-slate-900">
              Aturan Penguncian &amp; Pembelajaran Bertahap (Sequential Gating)
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const nextSeq = !(activeModule.requireSequentialMaterials !== false);
                  updateModule(activeModule.id, { requireSequentialMaterials: nextSeq });
                  notify({
                    type: "success",
                    title: "Mode Urutan Materi Diperbarui",
                    message: nextSeq
                      ? "Trainee wajib menuntaskan materi secara berurutan (#1 → #N)."
                      : "Urutan bertahap antar materi dinonaktifkan (prasyarat per item tetap berlaku).",
                    category: "Kurikulum",
                  });
                }}
                className={`text-[11px] font-black px-3 py-1 rounded-full border transition flex items-center gap-1.5 shrink-0 ${
                  activeModule.requireSequentialMaterials !== false
                    ? "bg-blue-600 text-white border-blue-600"
                    : "bg-slate-100 text-slate-600 border-slate-200"
                }`}
                title="Klik untuk beralih mode pembelajaran bertahap antar materi"
              >
                {activeModule.requireSequentialMaterials !== false ? (
                  <Lock className="w-3 h-3" />
                ) : (
                  <Unlock className="w-3 h-3" />
                )}
                <span>
                  {activeModule.requireSequentialMaterials !== false
                    ? "Urutan Bertahap Wajib Aktif"
                    : "Urutan Bertahap Bebas"}
                </span>
              </button>
              <button
                type="button"
                onClick={() => toggleModuleTaskLock(activeModule.id)}
                className={`text-[11px] font-black px-3 py-1 rounded-full border transition flex items-center gap-1.5 shrink-0 ${activeModule.lockTaskUntilMaterialsCompleted ?? true
                  ? "bg-emerald-100 text-emerald-800 border-emerald-400"
                  : "bg-slate-100 text-slate-600 border-slate-200"
                  }`}
                title="Klik untuk beralih mode penguncian tugas"
              >
                {activeModule.lockTaskUntilMaterialsCompleted ?? true ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                <span>
                  {activeModule.lockTaskUntilMaterialsCompleted ?? true
                    ? "Lock Tugas/Ujian Aktif"
                    : "Lock Tugas/Ujian Nonaktif"}
                </span>
              </button>
            </div>
          </div>
          <p className="text-xs text-slate-600 mt-1 leading-relaxed">
            {activeModule.lockTaskUntilMaterialsCompleted ?? true
              ? `Peserta wajib menyelesaikan seluruh materi teori & panduan (#1 s/d #${coreMaterialsCount}) sebelum pengumpulan tugas dan ujian akhir dapat dibuka.`
              : "Penguncian dinonaktifkan (Peserta dapat mengumpulkan tugas tanpa syarat penyelesaian materi)."}
          </p>
        </div>
      </div>

      {/* Main Split Workspace pada Halaman Eksternal: Kiri = Antrian Materi & Evaluasi (Sinkron Trainee), Kanan = Tambah/Sisipkan */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left 7 Cols: Antrian Materi & Evaluasi */}
        <div className="xl:col-span-7 bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-sm space-y-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-bold text-slate-900">
                  Antrian Materi &amp; Evaluasi
                </h2>
                <span className="text-[11px] font-semibold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-full tabular-nums">
                  {unifiedQueue.length} Item Terpadu
                </span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Urutan terpadu Materi, Quiz, Games &amp; Ujian — tersinkron langsung dengan Portal Trainee.
              </p>
            </div>
            <span className="text-xs text-blue-700 font-bold flex items-center gap-1.5 bg-blue-50 px-2.5 py-1 border border-blue-200 rounded-xl shrink-0">
              <GripVertical className="w-3 h-3" />
              Drag untuk atur urutan
            </span>
          </div>

          <div className="space-y-2.5">
            {unifiedQueue.length === 0 ? (
              <div className="border border-dashed border-slate-300 p-8 sm:p-10 text-center">
                <p className="text-xs font-semibold text-slate-500">
                  Belum ada materi maupun paket evaluasi pada modul ini. Gunakan panel di sebelah kanan untuk menambahkan materi, kuis, atau ujian akhir.
                </p>
              </div>
            ) : (
              unifiedQueue.map((item) => {
                const mat = item.material;
                const linkedPkg = item.quizPackage;
                const matIdx = mat ? activeMaterials.findIndex((m) => m.id === mat.id) : -1;
                const isFirst = matIdx <= 0;
                const isLast = matIdx < 0 || matIdx === activeMaterials.length - 1;
                const isDragging = matIdx >= 0 && draggedIndex === matIdx;
                const isOver = matIdx >= 0 && dragOverIndex === matIdx;
                const isQuiz = item.kind === "quiz";
                const isExam = item.kind === "exam";
                const visualKind = getQueueVisualKind(item);
                const vStyle = QUEUE_VISUAL_KIND_STYLES[visualKind];
                const subtypeLabel = getQueueSubtypeLabel(item);

                const renderQueueIcon = () => {
                  if (visualKind === "exam") return <ShieldCheck className="w-4 h-4 shrink-0" />;
                  if (visualKind === "games") {
                    return linkedPkg?.category === "Teka Teki Silang" ? (
                      <Grid3X3 className="w-4 h-4 shrink-0" />
                    ) : (
                      <Gamepad2 className="w-4 h-4 shrink-0" />
                    );
                  }
                  if (visualKind === "quiz") {
                    if (linkedPkg?.category === "Pilihan Ganda") return <ListChecks className="w-4 h-4 shrink-0" />;
                    if (linkedPkg?.category === "Esay") return <SquarePen className="w-4 h-4 shrink-0" />;
                    if (linkedPkg?.category === "Tugas") return <Briefcase className="w-4 h-4 shrink-0" />;
                    return <ClipboardList className="w-4 h-4 shrink-0" />;
                  }
                  return mat ? materialIcon(mat.contentType) : <BookOpen className="w-4 h-4 shrink-0" />;
                };

                return (
                  <div
                    key={item.key}
                    draggable={Boolean(mat && matIdx >= 0)}
                    onDragStart={(e) => {
                      if (matIdx >= 0) handleDragStart(e, matIdx);
                    }}
                    onDragOver={(e) => {
                      if (matIdx >= 0) handleDragOver(e, matIdx);
                    }}
                    onDragEnd={handleDragEnd}
                    onDrop={(e) => {
                      if (matIdx >= 0) handleDrop(e, matIdx);
                    }}
                    className={`p-3.5 rounded-xl border transition-all flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 select-none ${mat ? "cursor-grab active:cursor-grabbing" : ""
                      } ${vStyle.stripClass} ${isDragging
                        ? "opacity-30 border-dashed border-blue-500 bg-blue-50/50 scale-[0.99]"
                        : isOver
                          ? "border-2 border-blue-600 bg-blue-50/80 shadow-md"
                          : "bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/60"
                      }`}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      {/* Drag Grip Handle */}
                      <div
                        title={
                          mat
                            ? "Tahan & geser untuk mengubah urutan"
                            : "Evaluasi otomatis dari Bank Soal (Sisipkan ke silabus untuk atur posisi)"
                        }
                        className={`p-1 shrink-0 ${mat ? "text-slate-400 hover:text-slate-700" : "text-slate-200"
                          }`}
                      >
                        <GripVertical className="w-3.5 h-3.5" />
                      </div>

                      {/* Unified Content Type Icon */}
                      <div
                        className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${vStyle.iconIdleClass}`}
                      >
                        {renderQueueIcon()}
                      </div>

                      {/* Material / Evaluation Info */}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[11px] tabular-nums">
                            #{item.queueOrder}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${vStyle.badgeClass}`}
                          >
                            {vStyle.groupLabel}
                            {visualKind !== "exam" ? ` • ${subtypeLabel}` : ""}
                          </span>
                          {isExam && mat && (
                            <div className="flex items-center gap-1 flex-wrap">
                              {mat.examGatingMode === "checkpoint" ? (
                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200 flex items-center gap-1">
                                  <ShieldCheck className="w-2.5 h-2.5 text-amber-600" />
                                  Syarat: s/d Materi #{mat.requiredCheckpointOrder || 3}
                                </span>
                              ) : mat.examGatingMode === "none" ? (
                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 flex items-center gap-1">
                                  <Unlock className="w-2.5 h-2.5 text-emerald-600" />
                                  Bebas Akses
                                </span>
                              ) : (
                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-rose-50 text-rose-800 border border-rose-200 flex items-center gap-1">
                                  <Lock className="w-2.5 h-2.5 text-rose-600" />
                                  Syarat: Seluruh Materi
                                </span>
                              )}
                            </div>
                          )}
                          {isQuiz && mat && (
                            <div className="flex items-center gap-1 flex-wrap">
                              {mat.quizIsManuallyUnlocked ? (
                                <span className="text-[9px] font-black px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 flex items-center gap-1">
                                  <Unlock className="w-2.5 h-2.5 text-emerald-600" />
                                  Terbuka Manual
                                </span>
                              ) : mat.quizLockType === "virtual_session" ? (
                                <span className="text-[9px] font-black px-1.5 py-0.5 rounded-full bg-purple-100 text-purple-800 border border-purple-200 flex items-center gap-1">
                                  <Video className="w-2.5 h-2.5 text-purple-600" />
                                  Syarat Zoom
                                </span>
                              ) : mat.quizLockType === "material" ? (
                                <span className="text-[9px] font-black px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-800 border border-blue-200 flex items-center gap-1">
                                  <BookOpen className="w-2.5 h-2.5 text-blue-600" />
                                  Syarat Materi
                                </span>
                              ) : mat.quizLockType === "manual" ? (
                                <span className="text-[9px] font-black px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200 flex items-center gap-1">
                                  <Lock className="w-2.5 h-2.5 text-amber-600" />
                                  Kunci Manual
                                </span>
                              ) : null}
                            </div>
                          )}
                          {!mat && linkedPkg && (
                            <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                              Sinkron Otomatis Bank Soal
                            </span>
                          )}
                          {mat &&
                            (mat.contentType === "Kelas Online" || mat.contentType === "Virtual Meeting" ||
                              Boolean(detectInternalMeetingCode(mat.contentUrl))) && (
                              <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 inline-flex items-center gap-1">
                                <Radio className="w-2.5 h-2.5 text-emerald-600" />
                                {detectInternalMeetingCode(mat.contentUrl) || "Live Room"}
                              </span>
                            )}
                        </div>

                        <div className="text-xs font-bold text-slate-900 leading-snug">
                          {item.title}
                        </div>

                        <div className="flex items-center gap-2 text-[11px] text-slate-500 flex-wrap">
                          {formatOptionalMinutes(item.estimatedMinutes, "short") && (
                            <span>{formatOptionalMinutes(item.estimatedMinutes, "short")}</span>
                          )}
                          {mat?.scheduleDate && mat?.scheduleStartTime && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-semibold text-[10px]">
                              <CalendarDays className="w-2.5 h-2.5" />
                              {mat.scheduleDate} ({mat.scheduleStartTime}
                              {mat.scheduleEndTime ? `–${mat.scheduleEndTime}` : ""})
                            </span>
                          )}
                          {linkedPkg && (
                            <span className="font-medium text-slate-700">
                              KKM {linkedPkg.passingGrade}
                            </span>
                          )}
                          {mat?.requiresAllPriorCompleted && (
                            <span className="text-[10px] font-bold text-amber-700 flex items-center gap-0.5">
                              <Lock className="w-2.5 h-2.5" />
                              Syarat Materi Tuntas
                            </span>
                          )}
                        </div>

                        {(mat?.description || linkedPkg?.description || mat?.contentUrl) && (
                          <div className="text-[11px] text-slate-500 truncate">
                            {mat?.description || linkedPkg?.description || mat?.contentUrl}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Action Controls */}
                    <div
                      className="flex flex-wrap items-center justify-end sm:justify-start gap-1 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {linkedPkg && (
                        <>
                          <Link
                            href={`/quiz/${encodeURIComponent(linkedPkg.id)}?moduleId=${activeModule.id}`}
                            className="h-7 px-2 rounded-lg text-[10px] font-bold border border-purple-200 bg-purple-50 hover:bg-purple-100 text-purple-800 transition flex items-center gap-1 mr-0.5"
                            title="Kelola Soal & Nilai Paket Evaluasi ini"
                          >
                            <Gamepad2 className="w-2.5 h-2.5 text-purple-600" />
                            <span>Kelola Soal</span>
                          </Link>
                          <Link
                            href={`/quiz/${encodeURIComponent(linkedPkg.id)}/detail-soal?moduleId=${activeModule.id}`}
                            className="h-7 px-2 rounded-lg text-[10px] font-bold border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 transition flex items-center gap-1 mr-0.5"
                            title="Lihat Detail Soal, Jumlah Pemilih Opsi, & Letak Kesalahan"
                          >
                            <BarChart3 className="w-2.5 h-2.5 text-indigo-600" />
                            <span>Detail Soal</span>
                          </Link>
                        </>
                      )}
                      {mat ? (
                        <>
                          {!isQuiz &&
                            !isExam &&
                            (mat.contentType === "Kelas Online" || mat.contentType === "Virtual Meeting" ||
                              Boolean(detectInternalMeetingCode(mat.contentUrl))) && (
                              <Link
                                href={
                                  detectInternalMeetingCode(mat.contentUrl)
                                    ? `/meetings/${encodeURIComponent(
                                      detectInternalMeetingCode(mat.contentUrl)!
                                    )}`
                                    : "/meetings"
                                }
                                className="h-7 px-2.5 rounded-lg text-[10px] font-bold border border-emerald-300 bg-emerald-50 hover:bg-emerald-600 text-emerald-800 hover:text-white transition flex items-center gap-1 mr-0.5"
                                title="Masuk ke Pre-Join Lobby Kelas Online ini"
                              >
                                <Video className="w-2.5 h-2.5" />
                                <span>Masuk Kelas Online</span>
                              </Link>
                            )}
                          {!isQuiz && !isExam && mat.contentUrl && !mat.contentUrl.startsWith("#") && (
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewResource({
                                  url: mat.contentUrl,
                                  title: mat.materialTitle,
                                  contentType: mat.contentType,
                                  materialId: mat.id,
                                })
                              }
                              className="h-7 px-2 rounded-lg text-[10px] font-bold border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 transition flex items-center gap-1 mr-0.5"
                              title="Buka Sumber Materi di dalam halaman (tanpa tab baru)"
                            >
                              <Eye className="w-2.5 h-2.5" />
                              <span>Buka Sumber</span>
                            </button>
                          )}
                          {isExam && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingExamModal(mat);
                                setEditExamGatingMode(
                                  mat.examGatingMode || (mat.requiresAllPriorCompleted === false ? "none" : "checkpoint")
                                );
                                setEditExamCheckpointOrder(mat.requiredCheckpointOrder || 3);
                              }}
                              className="h-7 px-2 rounded-lg text-[10px] font-black border transition flex items-center gap-1 bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100 mr-1"
                              title="Klik untuk menyesuaikan sampai bagian materi mana ujian ini bisa dilaksanakan"
                            >
                              <ShieldCheck className="w-2.5 h-2.5 text-amber-600" />
                              <span>Atur Syarat</span>
                            </button>
                          )}
                          {isQuiz && (
                            <button
                              type="button"
                              onClick={() => toggleMaterialQuizLock(mat.id)}
                              className={`h-7 px-2 rounded-lg text-[10px] font-black border transition flex items-center gap-1 mr-1 ${mat.quizIsManuallyUnlocked
                                ? "bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100"
                                : "bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100"
                                }`}
                              title={
                                mat.quizIsManuallyUnlocked
                                  ? "Kuis sedang DIBUKA MANUAL. Klik untuk mengunci kembali."
                                  : "Kuis terkunci. Klik untuk MEMBUKA MANUAL secara langsung."
                              }
                            >
                              {mat.quizIsManuallyUnlocked ? (
                                <Unlock className="w-2.5 h-2.5 text-emerald-600" />
                              ) : (
                                <Lock className="w-2.5 h-2.5 text-amber-600" />
                              )}
                              <span>{mat.quizIsManuallyUnlocked ? "Buka: ON" : "Buka Manual"}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleMoveMaterial(matIdx, "up")}
                            disabled={isFirst}
                            title="Pindahkan ke atas"
                            className={`w-7 h-7 rounded-lg flex items-center justify-center border transition ${isFirst
                              ? "bg-slate-100 text-slate-300 border-slate-200 cursor-not-allowed"
                              : "bg-white hover:bg-blue-50 text-blue-600 border-slate-200 hover:border-blue-200"
                              }`}
                          >
                            <ArrowUp className="w-2.5 h-2.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveMaterial(matIdx, "down")}
                            disabled={isLast}
                            title="Pindahkan ke bawah"
                            className={`w-7 h-7 rounded-lg flex items-center justify-center border transition ${isLast
                              ? "bg-slate-100 text-slate-300 border-slate-200 cursor-not-allowed"
                              : "bg-white hover:bg-blue-50 text-blue-600 border-slate-200 hover:border-blue-200"
                              }`}
                          >
                            <ArrowDown className="w-2.5 h-2.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditMaterialModal(mat)}
                            className="w-7 h-7 rounded-lg border border-slate-200 hover:border-blue-200 text-blue-600 hover:bg-blue-50 flex items-center justify-center transition ml-1"
                            title="Edit Item Silabus"
                          >
                            <SquarePen className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const ok = await confirm({
                                title: `Hapus Item "${mat.materialTitle}"?`,
                                message:
                                  mat.contentType === "Quiz"
                                    ? "Posisi tetap kuis ini akan dilepas dari daftar silabus. Untuk menghapus paket evaluasi permanen, gunakan Kelola Quiz."
                                    : "Komponen materi atau ujian ini akan dihapus dari silabus modul dan urutan berikutnya akan menyesuaikan otomatis.",
                                confirmLabel: "Ya, Hapus Item",
                                variant: "danger",
                              });
                              if (!ok) return;
                              deleteMaterial(mat.id);
                              notify({
                                type: "success",
                                title: "Item Dihapus",
                                message: `"${mat.materialTitle}" dihapus dari urutan silabus.`,
                                category: "Silabus",
                              });
                            }}
                            className="w-7 h-7 rounded-lg border border-transparent hover:border-rose-200 text-rose-600 hover:bg-red-50 flex items-center justify-center transition"
                            title="Hapus Item Silabus"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </>
                      ) : linkedPkg ? (
                        <button
                          type="button"
                          onClick={() => {
                            insertQuizAsMaterial(activeModule.id, {
                              title: linkedPkg.title,
                              durationMinutes: linkedPkg.estimatedMinutes,
                              sequenceOrder: activeMaterials.length + 1,
                              quizId: linkedPkg.id,
                              quizLockType: "none",
                              quizIsManuallyUnlocked: false,
                            });
                            notify({
                              type: "success",
                              message: `"${linkedPkg.title}" ditetapkan ke posisi silabus #${activeMaterials.length + 1}.`,
                              category: "Silabus",
                            });
                          }}
                          className="h-7 px-2.5 rounded-lg text-[10px] font-bold bg-blue-600 hover:bg-blue-700 text-white transition flex items-center gap-1"
                          title="Tetapkan posisi & aturan kunci permanen di silabus"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Tetapkan Posisi</span>
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right 5 Cols: Panel Tambah / Sisipkan Item Sub-Materi, Kuis & Ujian */}
        <div className="xl:col-span-5 bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-sm xl:sticky xl:top-20 space-y-4 min-w-0">
          <div className="pb-2 border-b border-slate-200">
            <h2 className="text-sm font-bold text-slate-900">
              Tambah &amp; Sisipkan Komponen Silabus
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Tambahkan materi dokumen/video, sisipkan sesi Kelas Online, kuis, atau ujian akhir ber-checkpoint.
            </p>
          </div>

          {/* Tab Selector: 4 Pilihan */}
          <div className="border border-slate-200 rounded-xl p-1 bg-slate-100 grid grid-cols-2 gap-1 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setSubMatTab("manual")}
              className={`py-2 px-2 rounded-lg transition-all flex items-center justify-center gap-1.5 ${subMatTab === "manual"
                ? "bg-white text-slate-900 shadow-sm border border-slate-200"
                : "text-slate-500 hover:text-slate-900"
                }`}
            >
              <FileText className="w-3 h-3 text-blue-600" />
              <span>+ Dokumen/Video</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSubMatTab("meeting");
                setMeetingSequenceOrder(activeMaterials.length + 1);
                fetchAvailableMeetingRooms();
              }}
              className={`py-2 px-2 rounded-lg transition-all flex items-center justify-center gap-1.5 ${subMatTab === "meeting"
                ? "bg-emerald-600 text-white shadow-sm"
                : "text-emerald-700 hover:bg-white/60"
                }`}
            >
              <Video
                className={`w-3 h-3 ${subMatTab === "meeting" ? "text-emerald-100" : "text-emerald-600"
                  }`}
              />
              <span>Sesi Meeting</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSubMatTab("quiz");
                setQuizSequenceOrder(activeMaterials.length + 1);
              }}
              className={`py-2 px-2 rounded-lg transition-all flex items-center justify-center gap-1.5 ${subMatTab === "quiz"
                ? "bg-purple-600 text-white shadow-sm"
                : "text-purple-700 hover:bg-white/60"
                }`}
            >
              <Gamepad2 className="w-3 h-3 text-purple-300" />
              <span>Sisipkan Kuis</span>
            </button>
            <button
              type="button"
              onClick={() => setSubMatTab("exam")}
              className={`py-2 px-2 rounded-lg transition-all flex items-center justify-center gap-1.5 ${subMatTab === "exam"
                ? "bg-amber-600 text-white shadow-sm"
                : "text-amber-800 hover:bg-white/60"
                }`}
            >
              <Award className="w-3 h-3 text-amber-200" />
              <span>Ujian di Akhir</span>
            </button>
          </div>

          {/* Form 0: Sisipkan Sesi Virtual Meeting */}
          {subMatTab === "meeting" && (
            <form
              onSubmit={handleInsertVirtualMeeting}
              className="p-4 rounded-xl bg-emerald-50/50 border border-emerald-200 space-y-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-emerald-950 uppercase flex items-center gap-1.5">
                  <Video className="w-3.5 h-3.5 text-emerald-600" />
                  Sisipkan Sesi Kelas Online
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={fetchAvailableMeetingRooms}
                    disabled={loadingMeetingRooms}
                    title="Muat ulang daftar room"
                    className="p-1 rounded-lg bg-white border border-emerald-200 text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                  >
                    {loadingMeetingRooms ? (
                      <OpenBookAnimation size="xs" />
                    ) : (
                      <RefreshCw className="w-3 h-3" />
                    )}
                  </button>
                  <Link
                    href="/meetings/manage"
                    className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white hover:bg-emerald-100 text-emerald-700 border border-emerald-200 transition"
                  >
                    Kelola Room →
                  </Link>
                </div>
              </div>

              {/* Sub-mode selector: Pilih Room Tersedia vs Buat Room Baru */}
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-white border border-emerald-200 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setMeetingInsertMode("existing")}
                  className={`py-1.5 px-2 rounded-lg transition ${meetingInsertMode === "existing"
                    ? "bg-emerald-600 text-white"
                    : "text-slate-600 hover:bg-emerald-50"
                    }`}
                >
                  Pilih Room ({meetingRooms.length})
                </button>
                <button
                  type="button"
                  onClick={() => setMeetingInsertMode("create")}
                  className={`py-1.5 px-2 rounded-lg transition ${meetingInsertMode === "create"
                    ? "bg-emerald-600 text-white"
                    : "text-slate-600 hover:bg-emerald-50"
                    }`}
                >
                  + Buat Room Baru
                </button>
              </div>

              {meetingInsertMode === "existing" ? (
                <div className="space-y-2.5">
                  {meetingRooms.length > 0 ? (
                    <>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          Pilih Ruang Kelas Online Aktif / Terjadwal:
                        </label>
                        <select
                          value={selectedMeetingRoom?.roomCode || ""}
                          onChange={(e) => setSelectedMeetingCode(e.target.value)}
                          className="w-full rounded-xl border border-emerald-200 px-3 py-2 text-xs font-semibold bg-white text-slate-900 focus:outline-none focus:border-emerald-600"
                        >
                          {meetingRooms.map((rm) => (
                            <option key={rm.id} value={rm.roomCode}>
                              [{rm.roomCode}] {rm.roomName} —{" "}
                              {rm.roomStatus === "active" ? "Live Aktif" : "Terjadwal"} (
                              {rm.activeParticipantCount}/{rm.maxParticipants})
                            </option>
                          ))}
                        </select>
                      </div>

                      {selectedMeetingRoom && (
                        <div className="p-2.5 rounded-xl bg-white border border-emerald-200 text-[11px] space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-bold text-emerald-700">
                              {selectedMeetingRoom.roomCode}
                            </span>
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                              Host: {selectedMeetingRoom.hostName}
                            </span>
                          </div>
                          {selectedMeetingRoom.roomDescription && (
                            <p className="text-slate-500 line-clamp-2">
                              {selectedMeetingRoom.roomDescription}
                            </p>
                          )}
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="p-3 rounded-xl bg-white border border-dashed border-emerald-300 text-center space-y-2">
                      <p className="text-xs font-semibold text-slate-700">
                        Belum ada ruang Kelas Online aktif/terjadwal.
                      </p>
                      <button
                        type="button"
                        onClick={() => setMeetingInsertMode("create")}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold"
                      >
                        + Buat Room Baru Sekarang
                      </button>
                    </div>
                  )}

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Label Judul di Silabus (Opsional — default nama room):
                    </label>
                    <input
                      type="text"
                      maxLength={150}
                      placeholder={
                        selectedMeetingRoom
                          ? `Sesi Kelas Online: ${selectedMeetingRoom.roomName}`
                          : "Contoh: Sesi Live Diskusi & Q&A Modul"
                      }
                      value={meetingMatTitle}
                      onChange={(e) => setMeetingMatTitle(e.target.value)}
                      className="w-full rounded-xl border border-emerald-200 px-3 py-2 text-xs bg-white focus:outline-none focus:border-emerald-600"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Judul Sesi &amp; Nama Room Baru <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      minLength={3}
                      maxLength={150}
                      placeholder={`Contoh: Live Workshop ${activeModule.moduleCode}`}
                      value={meetingMatTitle}
                      onChange={(e) => setMeetingMatTitle(e.target.value)}
                      className="w-full rounded-xl border border-emerald-200 px-3 py-2 text-xs bg-white focus:outline-none focus:border-emerald-600"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Visibilitas Room
                      </label>
                      <select
                        value={newMeetingVisibility}
                        onChange={(e) =>
                          setNewMeetingVisibility(e.target.value as VirtualRoomVisibility)
                        }
                        className="w-full rounded-xl border border-emerald-200 px-2.5 py-2 text-xs bg-white focus:outline-none focus:border-emerald-600"
                      >
                        <option value="public">Public (Semua Peserta LMS)</option>
                        <option value="private">Private (Terundang)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Password (Opsional)
                      </label>
                      <input
                        type="password"
                        maxLength={32}
                        placeholder="Kosongkan jika bebas"
                        value={newMeetingPasscode}
                        onChange={(e) => setNewMeetingPasscode(e.target.value)}
                        className="w-full rounded-xl border border-emerald-200 px-2.5 py-2 text-xs bg-white focus:outline-none focus:border-emerald-600"
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-[11px] font-semibold text-emerald-950 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newMeetingWaitingRoom}
                      onChange={(e) => setNewMeetingWaitingRoom(e.target.checked)}
                      className="accent-emerald-600"
                    />
                    <span>Aktifkan Waiting Room (Host menyetujui peserta masuk)</span>
                  </label>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Agenda / Instruksi Peserta (Opsional)
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  placeholder="Contoh: Wajib menyalakan kamera saat sesi praktik & tanya jawab..."
                  value={meetingMatDesc}
                  onChange={(e) => setMeetingMatDesc(e.target.value)}
                  className="w-full rounded-xl border border-emerald-200 px-3 py-1.5 text-xs bg-white focus:outline-none focus:border-emerald-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Urutan Materi ke:
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      min={1}
                      max={activeMaterials.length + 1}
                      value={meetingSequenceOrder}
                      onChange={(e) =>
                        setMeetingSequenceOrder(Math.max(1, Number(e.target.value) || 1))
                      }
                      className="w-full rounded-xl border border-emerald-200 px-3 py-2 text-xs font-black text-emerald-700 bg-white focus:outline-none focus:border-emerald-600 pl-8"
                      required
                    />
                    <span className="absolute left-3 top-2 text-xs font-black text-emerald-400">
                      #
                    </span>
                  </div>
                </div>

                <OptionalDurationField
                  label="Estimasi Durasi (Menit)"
                  value={meetingMatMinutes}
                  onChange={(v) => setMeetingMatMinutes(Number(v))}
                  defaultEnabledValue={60}
                  minWhenEnabled={5}
                  max={480}
                  accentColor="emerald"
                  inputClassName="w-full rounded-xl border border-emerald-200 px-3 py-2 text-xs font-bold bg-white focus:outline-none focus:border-emerald-600"
                />
              </div>

              <label className="flex items-center gap-2 text-[11px] font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={meetingMandatory}
                  onChange={(e) => setMeetingMandatory(e.target.checked)}
                  className="accent-emerald-600"
                />
                <span>Wajib diikuti peserta sebagai syarat kelulusan modul (Mandatory)</span>
              </label>

              <SyllabusScheduleInputs
                enabled={schedAutoEnabled}
                onEnabledChange={setSchedAutoEnabled}
                startDate={schedDate}
                onStartDateChange={setSchedDate}
                startTime={schedStartTime}
                onStartTimeChange={setSchedStartTime}
                endTime={schedEndTime}
                onEndTimeChange={setSchedEndTime}
                method={schedMethod}
                onMethodChange={setSchedMethod}
                roomOrLink={schedRoomOrLink}
                onRoomOrLinkChange={setSchedRoomOrLink}
                durationMinutes={Number(meetingMatMinutes) === 0 ? 0 : Math.max(5, Number(meetingMatMinutes) || 60)}
                accent="emerald"
              />

              <button
                type="submit"
                disabled={
                  creatingMeetingSubMat ||
                  (meetingInsertMode === "existing" && !selectedMeetingRoom)
                }
                className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-black py-2.5 rounded-xl shadow-sm transition flex items-center justify-center gap-1.5"
              >
                <Video className="w-3.5 h-3.5" />
                <span>
                  {creatingMeetingSubMat
                    ? "Membuat Room & Menyisipkan..."
                    : meetingInsertMode === "create"
                      ? `Buat Room & Sisipkan di Urutan #${meetingSequenceOrder}`
                      : `Sisipkan Sesi Meeting pada Urutan #${meetingSequenceOrder}`}
                </span>
              </button>

              {endedMeetingCount > 0 && canManageHistory && (
                <div className="p-2.5 rounded-xl bg-white border border-blue-200 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-700">
                    Tersedia <strong className="text-blue-700">{endedMeetingCount}</strong> Kelas Online yang sudah selesai digunakan.
                  </span>
                  <button
                    type="button"
                    onClick={openCreateHistoryModal}
                    className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-bold shrink-0"
                  >
                    + Catat ke History
                  </button>
                </div>
              )}
            </form>
          )}

          {/* Form 1: Sisipkan Kuis */}
          {subMatTab === "quiz" && (
            <form
              onSubmit={handleInsertQuiz}
              className="p-4 rounded-xl bg-purple-50/40 border border-purple-200 space-y-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-purple-900 uppercase flex items-center gap-1.5">
                  <Gamepad2 className="w-3.5 h-3.5 text-purple-600" />
                  Sisipkan Quiz Terkait Modul Ini
                </span>
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 border border-purple-200">
                    {moduleQuizPackages.length} Quiz Terkait
                  </span>
                  <Link
                    href={`/quiz?moduleId=${activeModule.id}`}
                    className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white hover:bg-purple-100 text-purple-700 border border-purple-200 transition inline-flex items-center gap-1"
                  >
                    <Plus className="w-2.5 h-2.5" />
                    <span>Kelola / Buat Quiz</span>
                  </Link>
                </div>
              </div>

              {moduleQuizPackages.length > 0 ? (
                <>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      Pilih Paket Quiz untuk Modul <span className="font-mono font-bold text-purple-800">{activeModule.moduleCode}</span>:
                    </label>
                    <select
                      value={selectedQuizPkg?.id || ""}
                      onChange={(e) => setSelectedQuizId(e.target.value)}
                      className="w-full rounded-xl border border-purple-200 px-3 py-2 text-xs font-semibold bg-white text-slate-900 focus:outline-none focus:border-purple-600"
                    >
                      {moduleQuizPackages.map((q) => {
                        const dur = formatOptionalMinutes(q.estimatedMinutes);
                        return (
                          <option key={q.id} value={q.id}>
                            {q.title} — [{q.category}] ({dur ? `${dur} • ` : ""}KKM {q.passingGrade}%)
                          </option>
                        );
                      })}
                    </select>
                    {selectedQuizPkg && (
                      <div className="mt-2 px-2.5 py-2 rounded-xl bg-white border border-purple-200 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <span className="px-2 py-0.5 rounded-xl bg-purple-100 text-purple-800 font-bold border border-purple-200">
                            {selectedQuizPkg.category}
                          </span>
                          <span className="px-2 py-0.5 rounded-xl bg-slate-100 text-slate-700 font-semibold border border-slate-200">
                            KKM {selectedQuizPkg.passingGrade}%
                          </span>
                          <span className="px-2 py-0.5 rounded-xl bg-blue-50 text-blue-700 font-semibold border border-blue-200">
                            Terhubung ke {selectedQuizPkg.linkedModuleIds.length} Modul
                          </span>
                        </div>
                        <Link
                          href={`/quiz/${encodeURIComponent(selectedQuizPkg.id)}?moduleId=${activeModule.id}`}
                          className="text-[10px] font-bold text-purple-700 hover:underline shrink-0"
                        >
                          Buka Detail Quiz →
                        </Link>
                      </div>
                    )}
                  </div>

                  {unlinkedQuizPackages.length > 0 && (
                    <div className="p-2.5 rounded-2xl bg-white border border-dashed border-purple-200 space-y-1.5">
                      <label className="block text-[10px] font-bold text-slate-600">
                        Atau kaitkan cepat Quiz dari modul lain ke {activeModule.moduleCode}:
                      </label>
                      <div className="flex flex-col sm:flex-row gap-1.5">
                        <select
                          value={quickLinkQuizId}
                          onChange={(e) => setQuickLinkQuizId(e.target.value)}
                          className="flex-1 min-w-0 rounded-xl border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold bg-white text-slate-800 focus:outline-none focus:border-purple-600"
                        >
                          {unlinkedQuizPackages.map((pkg) => (
                            <option key={pkg.id} value={pkg.id}>
                              {pkg.title} [{pkg.category}]
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={handleQuickLinkQuizPackage}
                          disabled={!quickLinkQuizId}
                          className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-purple-700 disabled:opacity-50 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1 shrink-0 transition"
                        >
                          <Link2 className="w-3 h-3" />
                          <span>Kaitkan ke Modul Ini</span>
                        </button>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="p-3.5 rounded-2xl bg-white border border-dashed border-purple-200 space-y-3">
                  <div className="space-y-1">
                    <p className="text-xs font-bold text-purple-950">
                      Belum ada paket Quiz yang dikaitkan ke modul {activeModule.moduleCode}
                    </p>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      Buat Quiz baru untuk modul ini di halaman Evaluasi Quiz, atau kaitkan Quiz yang sudah ada dari modul lain.
                    </p>
                  </div>

                  {unlinkedQuizPackages.length > 0 && (
                    <div className="flex flex-col sm:flex-row gap-2">
                      <select
                        value={quickLinkQuizId}
                        onChange={(e) => setQuickLinkQuizId(e.target.value)}
                        className="flex-1 min-w-0 rounded-xl border border-purple-200 px-2.5 py-1.5 text-xs font-semibold bg-white text-slate-900 focus:outline-none focus:border-purple-600"
                      >
                        {unlinkedQuizPackages.map((pkg) => (
                          <option key={pkg.id} value={pkg.id}>
                            {pkg.title} — [{pkg.category}]
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={handleQuickLinkQuizPackage}
                        disabled={!quickLinkQuizId}
                        className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 transition"
                      >
                        <Link2 className="w-3 h-3" />
                        <span>Kaitkan Quiz Ini</span>
                      </button>
                    </div>
                  )}

                  <Link
                    href={`/quiz?moduleId=${activeModule.id}`}
                    className="w-full py-2 px-3 rounded-xl bg-slate-900 hover:bg-purple-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Buat Quiz Baru di Halaman Evaluasi</span>
                  </Link>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Urutan Materi ke:
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      min={1}
                      max={activeMaterials.length + 1}
                      value={quizSequenceOrder}
                      onChange={(e) => setQuizSequenceOrder(Math.max(1, Number(e.target.value)))}
                      className="w-full rounded-xl border border-purple-200 px-3 py-2 text-xs font-black text-purple-700 bg-white focus:outline-none focus:border-purple-600 pl-8"
                      required
                    />
                    <span className="absolute left-3 top-2 text-xs font-black text-purple-400">
                      #
                    </span>
                  </div>
                  <span className="text-[10px] text-slate-500 mt-1 block">
                    Pilihan: 1 s/d {activeMaterials.length + 1}
                  </span>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Estimasi Durasi:
                  </label>
                  <div className="px-3 py-2 rounded-xl bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700">
                    {selectedQuizPkg ? formatOptionalMinutes(selectedQuizPkg.estimatedMinutes) || "Tanpa durasi" : "-"}
                  </div>
                  <span className="text-[10px] text-slate-400 mt-1 block">
                    Otomatis dari paket quiz terpilih
                  </span>
                </div>
              </div>

              {/* Opsi Penguncian Kuis Dinamis & Manual */}
              <div className="p-3.5 rounded-xl bg-purple-100/60 border border-purple-200 space-y-2.5">
                <label className="block text-[11px] font-black text-purple-950 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Lock className="w-3 h-3 text-purple-700" />
                    Opsi Aturan Penguncian Kuis:
                  </span>
                  <span className="text-[10px] text-purple-700 font-bold">Multi-Option Gating</span>
                </label>
                <select
                  value={quizLockType}
                  onChange={(e) => setQuizLockType(e.target.value as any)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold bg-white text-slate-900 focus:outline-none focus:border-blue-500"
                >
                  <option value="virtual_session">Kunci Sampai Mengikuti Sesi Kelas Online</option>
                  <option value="material">Kunci Sampai Menyelesaikan Materi Tertentu</option>
                  <option value="manual">Kunci Manual (Hanya dibuka saat Trainer izinkan)</option>
                  <option value="none">Buka Bebas (Tanpa Kunci)</option>
                </select>

                {quizLockType === "material" && (
                  <div className="space-y-1 pt-1">
                    <label className="block text-[10px] font-bold text-purple-900">
                      Pilih Materi yang Harus Dituntaskan Terlebih Dahulu:
                    </label>
                    <select
                      value={quizSelectedPrereqTitle}
                      onChange={(e) => setQuizSelectedPrereqTitle(e.target.value)}
                      className="w-full rounded-xl border border-purple-200 px-2.5 py-1.5 text-xs bg-white text-slate-800"
                    >
                      {activeMaterials.map((m) => (
                        <option key={m.id} value={m.materialTitle}>
                          #{m.sequenceOrder}. {m.materialTitle} ({m.contentType})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {quizLockType === "virtual_session" && (
                  <div className="p-2.5 rounded-xl bg-white/90 border border-purple-200 text-[11px] text-purple-950 flex items-center gap-2">
                    <Video className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                    <span>Kuis terkunci sampai peserta mengikuti sesi tatap muka daring (Zoom) &amp; presensi terverifikasi.</span>
                  </div>
                )}

                {quizLockType === "manual" && (
                  <div className="p-2.5 rounded-xl bg-white/90 border border-amber-200 text-[11px] text-amber-950 flex items-center gap-2">
                    <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>Kuis tetap tertutup hingga Trainer mengklik tombol <strong>Buka Manual</strong> di daftar materi.</span>
                  </div>
                )}

                <label className="flex items-center gap-2 pt-1 text-[11px] font-bold text-purple-950 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={quizInitiallyUnlocked}
                    onChange={(e) => setQuizInitiallyUnlocked(e.target.checked)}
                    className="rounded-xl border-purple-200 text-purple-600 focus:ring-purple-500"
                  />
                  <span>Buka kuis secara manual sekarang (Override Langsung Terbuka)</span>
                </label>
              </div>

              <p className="text-[11px] text-slate-900 bg-slate-50 p-2.5 rounded-xl border border-slate-200 leading-snug">
                Catatan: Kuis akan langsung ditempatkan pada posisi <strong>#{quizSequenceOrder}</strong> di antara sub-materi lainnya. Materi setelah urutan ini akan bergeser turun secara otomatis.
              </p>

              <SyllabusScheduleInputs
                enabled={schedAutoEnabled}
                onEnabledChange={setSchedAutoEnabled}
                startDate={schedDate}
                onStartDateChange={setSchedDate}
                startTime={schedStartTime}
                onStartTimeChange={setSchedStartTime}
                endTime={schedEndTime}
                onEndTimeChange={setSchedEndTime}
                method={schedMethod}
                onMethodChange={setSchedMethod}
                roomOrLink={schedRoomOrLink}
                onRoomOrLinkChange={setSchedRoomOrLink}
                durationMinutes={selectedQuizPkg ? selectedQuizPkg.estimatedMinutes : 30}
                accent="purple"
              />

              <button
                type="submit"
                disabled={!selectedQuizPkg}
                className="w-full bg-purple-600 hover:bg-purple-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-black py-2.5 rounded-xl shadow-sm transition flex items-center justify-center gap-1.5"
              >
                <Zap className="w-3.5 h-3.5 text-amber-300" />
                <span>
                  {selectedQuizPkg
                    ? `Sisipkan Quiz pada Urutan #${quizSequenceOrder}`
                    : "Pilih / Kaitkan Quiz Terlebih Dahulu"}
                </span>
              </button>
            </form>
          )}

          {/* Form 2: Sisipkan Ujian Akhir */}
          {subMatTab === "exam" && (
            <form
              onSubmit={handleInsertExam}
              className="p-4 rounded-xl bg-amber-50/40 border border-amber-200 space-y-3.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-amber-950 uppercase flex items-center gap-1.5">
                  <Award className="w-3.5 h-3.5 text-amber-600" />
                  Sisipkan Ujian di Akhir Silabus
                </span>
                <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200">
                  Penutup Modul
                </span>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Tautkan Paket Soal Pilihan Ganda (Opsional — dari Database Supabase):
                </label>
                <select
                  value={selectedExamId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedExamId(nextId);
                    const picked = quizPackages.find((p) => p.id === nextId);
                    if (picked) {
                      setCustomExamTitle(picked.title);
                    }
                  }}
                  className="w-full rounded-xl border border-amber-200 px-3 py-2 text-xs font-semibold bg-white text-slate-900 focus:outline-none focus:border-amber-600"
                >
                  <option value="">-- Gunakan Judul & Bank Soal Modul Aktif --</option>
                  {quizPackages
                    .filter((p) => p.category === "Pilihan Ganda")
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title} ({p.linkedModuleIds.includes(activeModule?.id || 0) ? "Terkait Modul Ini" : "Paket DB"})
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Judul Ujian Akhir / Post-Test *
                </label>
                <input
                  type="text"
                  value={customExamTitle}
                  onChange={(e) => setCustomExamTitle(e.target.value)}
                  placeholder="Contoh: Post-Test Akhir Modul Operasional"
                  required
                  className="w-full rounded-xl border border-amber-200 px-3 py-2 text-xs font-semibold bg-white text-slate-900 focus:outline-none focus:border-amber-600"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Posisi Urutan:
                  </label>
                  <div className="px-3 py-2 rounded-xl bg-amber-100/70 border border-amber-200 text-xs font-black text-amber-900 flex items-center justify-between">
                    <span>Urutan</span>
                    <span className="font-mono bg-amber-500 text-white px-2 py-0.5 rounded-full text-[11px]">
                      #{activeMaterials.length + 1}
                    </span>
                  </div>
                </div>

                <OptionalDurationField
                  label="Durasi (Menit)"
                  value={customExamMinutes}
                  onChange={(v) => setCustomExamMinutes(Number(v))}
                  defaultEnabledValue={60}
                  minWhenEnabled={5}
                  max={240}
                  accentColor="amber"
                  inputClassName="w-full rounded-xl border border-amber-200 px-3 py-2 text-xs font-bold bg-white text-slate-900 focus:outline-none focus:border-amber-600"
                />

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Standar KKM (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={customExamPassingGrade}
                    onChange={(e) => setCustomExamPassingGrade(Number(e.target.value) || 80)}
                    className="w-full rounded-xl border border-amber-200 px-3 py-2 text-xs font-bold bg-white text-slate-900"
                  />
                </div>
              </div>

              {/* Aturan Checkpoint & Batas Pembukaan Ujian */}
              <div className="p-3.5 rounded-xl bg-amber-100/60 border border-amber-200 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-black text-amber-950 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-amber-700" />
                    <span>Aturan Batas Pembukaan Ujian (Gating Checkpoint):</span>
                  </label>
                </div>

                {/* Mode Selection 3 Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setExamGatingMode("checkpoint")}
                    className={`p-2.5 rounded-xl border text-left transition flex flex-col justify-between ${examGatingMode === "checkpoint"
                      ? "bg-white border-amber-600 ring-2 ring-amber-500/20"
                      : "bg-amber-50/70 border-amber-200 hover:bg-white"
                      }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-black text-slate-900">
                        Hingga Materi Tertentu
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-1 leading-tight">
                      Wajib selesai s/d checkpoint materi pilihan Anda
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setExamGatingMode("all")}
                    className={`p-2.5 rounded-xl border text-left transition flex flex-col justify-between ${examGatingMode === "all"
                      ? "bg-white border-amber-600 ring-2 ring-amber-500/20"
                      : "bg-amber-50/70 border-amber-200 hover:bg-white"
                      }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-black text-slate-900">
                        Seluruh Materi
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-1 leading-tight">
                      Wajib tuntas #1 s/d #{activeMaterials.length}
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setExamGatingMode("none")}
                    className={`p-2.5 rounded-xl border text-left transition flex flex-col justify-between ${examGatingMode === "none"
                      ? "bg-white border-amber-600 ring-2 ring-amber-500/20"
                      : "bg-amber-50/70 border-amber-200 hover:bg-white"
                      }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-black text-slate-900">
                        Bebas Akses
                      </span>
                    </div>
                    <p className="text-[10px] text-amber-900/80 mt-1 leading-tight">
                      Tanpa prasyarat, ujian terbuka bebas
                    </p>
                  </button>
                </div>

                {examGatingMode === "checkpoint" && (
                  <div className="p-3 rounded-xl bg-white border border-amber-200 space-y-2">
                    <label className="block text-[11px] font-bold text-slate-800">
                      Pilih Sampai Materi Mana Peserta Wajib Tuntas:
                    </label>
                    <select
                      value={examCheckpointOrder}
                      onChange={(e) => setExamCheckpointOrder(Number(e.target.value))}
                      className="w-full rounded-xl border border-amber-200 px-3 py-2 text-xs font-semibold bg-amber-50/40 text-slate-900 focus:outline-none focus:border-amber-600"
                    >
                      {activeMaterials.map((mat, idx) => (
                        <option key={mat.id} value={mat.sequenceOrder || idx + 1}>
                          Sampai Materi #{mat.sequenceOrder || idx + 1}: {mat.materialTitle} ({mat.contentType})
                        </option>
                      ))}
                    </select>

                    <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-950 leading-relaxed">
                      <div className="font-bold flex items-center gap-1.5 text-amber-900">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Keterangan Alur Checkpoint:</span>
                      </div>
                      <p className="mt-1">
                        Peserta dapat melaksanakan ujian setelah menuntaskan{" "}
                        <strong>Materi #1 s/d #{examCheckpointOrder}</strong> (
                        {activeMaterials.find(
                          (m, idx) => (m.sequenceOrder || idx + 1) === examCheckpointOrder
                        )?.materialTitle || `Materi #${examCheckpointOrder}`}
                        ).
                      </p>
                    </div>
                  </div>
                )}

                {examGatingMode === "all" && (
                  <p className="text-[11px] text-amber-900 bg-white p-2.5 rounded-xl border border-amber-200 leading-snug">
                    Peserta tidak dapat mengakses ujian akhir sebelum menyelesaikan seluruh materi teori &amp; tugas{" "}
                    <strong>#1 s/d #{activeMaterials.length}</strong> secara tuntas.
                  </p>
                )}

                {examGatingMode === "none" && (
                  <p className="text-[11px] text-amber-900 bg-white p-2.5 rounded-xl border border-amber-200 leading-snug">
                    Ujian langsung terbuka bagi seluruh peserta tanpa syarat penyelesaian materi sebelumnya (mode pre-test atau evaluasi mandiri awal).
                  </p>
                )}
              </div>

              <SyllabusScheduleInputs
                enabled={schedAutoEnabled}
                onEnabledChange={setSchedAutoEnabled}
                startDate={schedDate}
                onStartDateChange={setSchedDate}
                startTime={schedStartTime}
                onStartTimeChange={setSchedStartTime}
                endTime={schedEndTime}
                onEndTimeChange={setSchedEndTime}
                method={schedMethod}
                onMethodChange={setSchedMethod}
                roomOrLink={schedRoomOrLink}
                onRoomOrLinkChange={setSchedRoomOrLink}
                durationMinutes={Number(customExamMinutes) === 0 ? 0 : Math.max(10, Number(customExamMinutes) || 60)}
                accent="amber"
              />

              <button
                type="submit"
                className="w-full bg-amber-600 hover:bg-amber-700 text-white text-xs font-black py-2.5 rounded-xl shadow-sm transition flex items-center justify-center gap-1.5"
              >
                <Award className="w-3.5 h-3.5 text-amber-200" />
                <span>Sisipkan Ujian di Akhir Silabus (#{activeMaterials.length + 1})</span>
              </button>
            </form>
          )}

          {/* Form 3: Tambah Item Sub-Materi Dokumen/Video Manual */}
          {subMatTab === "manual" && (
            <form
              onSubmit={handleAddSubMaterial}
              className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3"
            >
              <div className="text-xs font-bold text-slate-800 uppercase">
                + Tambah Item Sub-Materi Baru
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Judul Materi
                </label>
                <input
                  type="text"
                  placeholder="Contoh: Panduan Kalibrasi OPM & Cleaver"
                  value={matTitle}
                  onChange={(e) => setMatTitle(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  required
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1 whitespace-nowrap">
                    Tipe Konten
                  </label>
                  <select
                    value={matType}
                    onChange={(e) =>
                      setMatType(
                        e.target.value as
                        | "PDF"
                        | "Video"
                        | "Audio"
                        | "Slide"
                        | "Text"
                        | "Praktik"
                        | "Checkpoint"
                        | "Kelas Online"
                        | "Virtual Meeting"
                      )
                    }
                    className="w-full h-9 rounded-xl border border-slate-200 px-2.5 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  >
                    <option value="PDF">PDF Document</option>
                    <option value="Video">Video Tutorial</option>
                    <option value="Audio">Audio / Voice Note (VN)</option>
                    <option value="Slide">Slide Presentasi</option>
                    <option value="Text">Artikel / Ringkasan Teks</option>
                    <option value="Praktik">Job Sheet Praktik</option>
                    <option value="Checkpoint">Checkpoint Validasi</option>
                    <option value="Kelas Online">Sesi Kelas Online</option>
                  </select>
                </div>
                <OptionalDurationField
                  label="Durasi Baca (Menit)"
                  labelClassName="block text-[11px] font-semibold text-slate-600 whitespace-nowrap"
                  value={matMinutes}
                  onChange={setMatMinutes}
                  defaultEnabledValue={30}
                  minWhenEnabled={1}
                  max={600}
                  accentColor="blue"
                  inputClassName="w-full h-9 rounded-xl border border-slate-200 px-2.5 text-xs bg-white tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>
              <MaterialFileDropzone
                contentType={matType}
                mode="material"
                currentUrl={matUrl}
                compact
                onUploaded={(info) => {
                  setMatUrl(info.url);
                  if (!matTitle.trim()) {
                    setMatTitle(info.originalName.replace(/\.[^.]+$/, ""));
                  }
                  if (
                    matType !== "Praktik" &&
                    matType !== "Checkpoint" &&
                    matType !== "Kelas Online" && matType !== "Virtual Meeting"
                  ) {
                    setMatType(info.inferredContentType);
                  }
                }}
              />
              {(matType === "Kelas Online" || matType === "Virtual Meeting") && meetingRooms.length > 0 && (
                <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1.5">
                  <label className="block text-[11px] font-bold text-emerald-900">
                    Pilih Ruang Kelas Online Tersedia:
                  </label>
                  <select
                    value={detectInternalMeetingCode(matUrl) || ""}
                    onChange={(e) => {
                      const code = e.target.value;
                      if (!code) return;
                      const chosen = meetingRooms.find((r) => r.roomCode === code);
                      setMatUrl(`/meetings/${encodeURIComponent(code)}`);
                      if (chosen && !matTitle.trim()) {
                        setMatTitle(`Sesi Kelas Online: ${chosen.roomName}`);
                      }
                    }}
                    className="w-full rounded-xl border border-emerald-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
                  >
                    <option value="">-- Pilih Ruang Kelas Online --</option>
                    {meetingRooms.map((rm) => (
                      <option key={rm.id} value={rm.roomCode}>
                        [{rm.roomCode}] {rm.roomName} ({rm.roomStatus === "active" ? "Live" : "Terjadwal"})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  URL Dokumen / Video
                </label>
                <input
                  type="text"
                  value={matUrl}
                  onChange={(e) => setMatUrl(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Ringkasan / Isi Materi Teks (Opsional)
                </label>
                <textarea
                  rows={2}
                  placeholder="Catatan instruksi belajar atau konten teks/artikel..."
                  value={matBody}
                  onChange={(e) => setMatBody(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2 text-[11px]">
                <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={matMandatory}
                    onChange={(e) => setMatMandatory(e.target.checked)}
                    className="accent-blue-600"
                  />
                  <span>Wajib diselesaikan peserta (Mandatory untuk lanjut &amp; lulus)</span>
                </label>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">
                    Aturan Akses &amp; Prasyarat Materi
                  </label>
                  <select
                    value={matPrerequisiteMode}
                    onChange={(e) =>
                      setMatPrerequisiteMode(
                        e.target.value as "sequential" | "specific_materials" | "none"
                      )
                    }
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs bg-white"
                  >
                    <option value="sequential">Wajib Berurutan (Ikuti Urutan Sebelumnya)</option>
                    <option value="specific_materials">Pilih Prasyarat Materi Tertentu</option>
                    <option value="none">Terbuka Bebas (Tanpa Kunci Urutan)</option>
                  </select>
                </div>
                {matPrerequisiteMode === "specific_materials" && activeMaterials.length > 0 && (
                  <div className="max-h-28 overflow-y-auto space-y-1 p-2 rounded-lg bg-slate-50 border border-slate-200">
                    {activeMaterials.map((m) => (
                      <label key={m.id} className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={matPrerequisiteIds.includes(m.id)}
                          onChange={(e) =>
                            setMatPrerequisiteIds((prev) =>
                              e.target.checked ? [...prev, m.id] : prev.filter((id) => id !== m.id)
                            )
                          }
                          className="accent-blue-600"
                        />
                        <span className="truncate">
                          #{m.sequenceOrder} {m.materialTitle}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={matRequireQuizPass}
                      onChange={(e) => setMatRequireQuizPass(e.target.checked)}
                      className="accent-blue-600"
                    />
                    <span>Wajib Lulus Quiz</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={matRequireTaskApproval}
                      onChange={(e) => setMatRequireTaskApproval(e.target.checked)}
                      className="accent-blue-600"
                    />
                    <span>Wajib Tugas Lulus</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={matRequireAttendance}
                      onChange={(e) => setMatRequireAttendance(e.target.checked)}
                      className="accent-blue-600"
                    />
                    <span>Wajib Hadir Sesi</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={matRequireEvaluation}
                      onChange={(e) => setMatRequireEvaluation(e.target.checked)}
                      className="accent-blue-600"
                    />
                    <span>Wajib Lulus Evaluasi</span>
                  </label>
                </div>
              </div>
              <SyllabusScheduleInputs
                enabled={schedAutoEnabled}
                onEnabledChange={setSchedAutoEnabled}
                startDate={schedDate}
                onStartDateChange={setSchedDate}
                startTime={schedStartTime}
                onStartTimeChange={setSchedStartTime}
                endTime={schedEndTime}
                onEndTimeChange={setSchedEndTime}
                method={schedMethod}
                onMethodChange={setSchedMethod}
                roomOrLink={schedRoomOrLink}
                onRoomOrLinkChange={setSchedRoomOrLink}
                durationMinutes={Number(matMinutes) === 0 ? 0 : Math.max(1, Number(matMinutes) || 30)}
                accent="indigo"
              />
              <button
                type="submit"
                className="w-full bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold py-2 rounded-xl shadow-sm transition"
              >
                Tambahkan ke Silabus Modul
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Section: Undang Peserta Modul berdasarkan Department / Job Level / Perorangan */}
      <AudienceInvitationPanel
        id="module-audience-invite"
        title={`Undang Peserta ke Modul ${activeModule.moduleCode}`}
        subtitle="Pilih target peserta berdasarkan Department, Job Level, atau Perorangan agar mereka otomatis terdaftar dan dapat mengakses modul ini."
        initialRule={activeModule.invitedAudience}
        canEdit={can("manage_module")}
        onSave={async (rule, opts) => {
          const res = await updateModuleAudience({
            moduleId: activeModule.id,
            invitedAudience: rule,
            autoEnrollMatched: opts.autoEnrollMatched,
            allowAllModeAutoEnroll: opts.allowAllModeAutoEnroll,
          });
          return {
            ok: res.ok,
            enrolledCount: res.data?.enrolledCount,
            error: res.error,
          };
        }}
      />

      {/* Section: History Pelatihan Modul */}
      <section id="module-training-history" className="scroll-mt-4">
        <ModuleTrainingHistorySection
          histories={moduleHistories}
          modules={modules}
          fixedModuleId={activeModule.id}
          loading={loadingHistories}
          canManage={canManageHistory}
          currentUserId={currentUser?.id}
          onRefresh={loadModuleHistories}
          onCreateClick={openCreateHistoryModal}
          onEditClick={openEditHistoryModal}
          onDeleted={(deletedId) =>
            setModuleHistories((prev) => prev.filter((h) => h.id !== deletedId))
          }
        />
      </section>

      {/* Modal Penyesuaian Checkpoint Gating Ujian (Frame Kotak) */}
      {editingExamModal && (
        <ModalPortal
          scrollInContent
          onClose={() => setEditingExamModal(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-lg w-full max-h-[90dvh] overflow-hidden flex flex-col shadow-2xl border border-amber-200"
          >
            <div className="shrink-0 flex items-center justify-between gap-2 px-5 py-4 border-b border-slate-200">
              <div className="flex items-center gap-2 min-w-0">
                <div className="p-2 rounded-xl bg-amber-500 text-white shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-black text-slate-900">
                    Atur Batas Pelaksanaan Ujian (Checkpoint Gate)
                  </h3>
                  <p className="text-[11px] text-slate-500 truncate">
                    {editingExamModal.materialTitle}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingExamModal(null)}
                className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center text-xs"
              >
                ✕
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-3">
              <label className="text-xs font-bold text-slate-700">
                Pilih Aturan Pembukaan Ujian:
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setEditExamGatingMode("checkpoint")}
                  className={`p-2.5 rounded-xl border text-left transition flex flex-col justify-between ${editExamGatingMode === "checkpoint"
                    ? "bg-amber-50/80 border-amber-600 ring-2 ring-amber-500/20"
                    : "bg-slate-50 border-slate-200 hover:bg-white"
                    }`}
                >
                  <span className="text-[11px] font-black text-slate-900">
                    Checkpoint
                  </span>
                  <p className="text-[10px] text-slate-500 mt-1">
                    S/d materi tertentu
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setEditExamGatingMode("all")}
                  className={`p-2.5 rounded-xl border text-left transition flex flex-col justify-between ${editExamGatingMode === "all"
                    ? "bg-amber-50/80 border-amber-600 ring-2 ring-amber-500/20"
                    : "bg-slate-50 border-slate-200 hover:bg-white"
                    }`}
                >
                  <span className="text-[11px] font-black text-slate-900">
                    Semua Materi
                  </span>
                  <p className="text-[10px] text-slate-500 mt-1">
                    100% materi tuntas
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setEditExamGatingMode("none")}
                  className={`p-2.5 rounded-xl border text-left transition flex flex-col justify-between ${editExamGatingMode === "none"
                    ? "bg-amber-50/80 border-amber-600 ring-2 ring-amber-500/20"
                    : "bg-slate-50 border-slate-200 hover:bg-white"
                    }`}
                >
                  <span className="text-[11px] font-black text-slate-900">
                    Bebas Akses
                  </span>
                  <p className="text-[10px] text-amber-900/80 mt-1">
                    Tanpa syarat
                  </p>
                </button>
              </div>

              {editExamGatingMode === "checkpoint" && (
                <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2">
                  <label className="block text-[11px] font-bold text-slate-800">
                    Pilih Batas Materi Terakhir yang Wajib Dituntaskan:
                  </label>
                  <select
                    value={editExamCheckpointOrder}
                    onChange={(e) => setEditExamCheckpointOrder(Number(e.target.value))}
                    className="w-full rounded-xl border border-amber-200 px-3 py-2 text-xs font-semibold bg-white text-slate-900 focus:outline-none focus:border-amber-600"
                  >
                    {activeMaterials
                      .filter((m) => m.id !== editingExamModal.id)
                      .map((mat, idx) => (
                        <option key={mat.id} value={mat.sequenceOrder || idx + 1}>
                          Sampai Materi #{mat.sequenceOrder || idx + 1}: {mat.materialTitle}
                        </option>
                      ))}
                  </select>

                  <p className="text-[11px] text-amber-900 leading-relaxed bg-white p-2 rounded-xl border border-amber-200">
                    Peserta dapat melaksanakan ujian setelah menyelesaikan{" "}
                    <strong>Materi #1 s/d #{editExamCheckpointOrder}</strong>. Materi selanjutnya dapat diselesaikan kemudian.
                  </p>
                </div>
              )}
            </div>

            <div className="shrink-0 flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-200 bg-slate-50/80">
              <button
                type="button"
                onClick={() => setEditingExamModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleSaveExamGatingEdit}
                className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black"
              >
                Simpan Perubahan Aturan
              </button>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Modal Edit Sub-Materi */}
      {editingMaterialModal && (
        <ModalPortal
          scrollInContent
          onClose={() => setEditingMaterialModal(null)}
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveMaterialEdit}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-lg w-full max-h-[90dvh] overflow-hidden flex flex-col shadow-2xl border border-blue-200 text-xs"
          >
            <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50/70">
              <h3 className="text-sm font-black text-slate-900">
                Edit Sub-Materi #{editingMaterialModal.sequenceOrder}
              </h3>
              <button
                type="button"
                onClick={() => setEditingMaterialModal(null)}
                className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center"
              >
                ✕
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Judul Materi</label>
                <input
                  type="text"
                  required
                  value={editMatTitle}
                  onChange={(e) => setEditMatTitle(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <div>
                  <label className="block font-bold text-slate-700 mb-1 whitespace-nowrap">Tipe Konten</label>
                  <select
                    value={editMatType}
                    onChange={(e) =>
                      setEditMatType(e.target.value as ModuleMaterial["contentType"])
                    }
                    className="w-full h-9 rounded-xl border border-slate-200 px-3 bg-white"
                  >
                    <option value="PDF">PDF</option>
                    <option value="Video">Video</option>
                    <option value="Audio">Audio / Voice Note (VN)</option>
                    <option value="Slide">Slide</option>
                    <option value="Text">Text</option>
                    <option value="Praktik">Praktik</option>
                    <option value="Checkpoint">Checkpoint</option>
                    <option value="Kelas Online">Kelas Online</option>
                    {editMatType === "Virtual Meeting" && <option value="Virtual Meeting">Kelas Online (Legacy)</option>}
                    <option value="Quiz">Quiz</option>
                    <option value="Exam">Exam</option>
                  </select>
                </div>
                <OptionalDurationField
                  label="Durasi (Menit)"
                  labelClassName="block font-bold text-slate-700 whitespace-nowrap"
                  value={editMatMinutes}
                  onChange={setEditMatMinutes}
                  defaultEnabledValue={30}
                  minWhenEnabled={1}
                  max={600}
                  accentColor="slate"
                  inputClassName="w-full h-9 rounded-xl border border-slate-200 px-3 tabular-nums"
                />
              </div>
              {(editMatType === "Kelas Online" || editMatType === "Virtual Meeting") && meetingRooms.length > 0 && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1.5">
                  <label className="block font-bold text-emerald-900">
                    Pilih Ruang Kelas Online (Otomatis Isi URL):
                  </label>
                  <select
                    value={detectInternalMeetingCode(editMatUrl) || ""}
                    onChange={(e) => {
                      const code = e.target.value;
                      if (!code) return;
                      const chosen = meetingRooms.find((r) => r.roomCode === code);
                      setEditMatUrl(`/meetings/${encodeURIComponent(code)}`);
                      if (chosen && !editMatTitle.trim()) {
                        setEditMatTitle(chosen.roomName);
                      }
                    }}
                    className="w-full rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs font-semibold"
                  >
                    <option value="">-- Pilih Ruang Kelas Online --</option>
                    {meetingRooms.map((rm) => (
                      <option key={rm.id} value={rm.roomCode}>
                        [{rm.roomCode}] {rm.roomName} ({rm.roomStatus === "active" ? "Live" : "Terjadwal"})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <MaterialFileDropzone
                contentType={editMatType}
                mode="material"
                currentUrl={editMatUrl}
                compact
                onUploaded={(info) => {
                  setEditMatUrl(info.url);
                }}
              />
              <div>
                <label className="block font-bold text-slate-700 mb-1">URL Dokumen / Link</label>
                <input
                  type="text"
                  value={editMatUrl}
                  onChange={(e) => setEditMatUrl(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Konten / Ringkasan Belajar</label>
                <textarea
                  rows={3}
                  value={editMatBody}
                  onChange={(e) => setEditMatBody(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <label className="flex items-center gap-2 font-semibold text-slate-700 pt-1">
                <input
                  type="checkbox"
                  checked={editMatMandatory}
                  onChange={(e) => setEditMatMandatory(e.target.checked)}
                  className="accent-blue-600"
                />
                <span>Wajib diselesaikan peserta untuk kelulusan modul (Mandatory)</span>
              </label>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                <div className="font-bold text-slate-800">
                  Konfigurasi Prasyarat &amp; Validasi Penyelesaian
                </div>
                <select
                  value={editMatPrereqMode}
                  onChange={(e) =>
                    setEditMatPrereqMode(
                      e.target.value as "sequential" | "specific_materials" | "none"
                    )
                  }
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                >
                  <option value="sequential">Wajib Selesai Materi Sebelumnya (Berurutan)</option>
                  <option value="specific_materials">Prasyarat Materi Spesifik</option>
                  <option value="none">Tanpa Kunci Urutan (Bebas Diakses)</option>
                </select>
                {editMatPrereqMode === "specific_materials" && (
                  <div className="max-h-28 overflow-y-auto space-y-1 p-2 rounded-lg bg-white border border-slate-200">
                    {activeMaterials
                      .filter((m) => m.id !== editingMaterialModal.id)
                      .map((m) => (
                        <label key={m.id} className="flex items-center gap-2 cursor-pointer text-[11px]">
                          <input
                            type="checkbox"
                            checked={editMatPrereqIds.includes(m.id)}
                            onChange={(e) =>
                              setEditMatPrereqIds((prev) =>
                                e.target.checked ? [...prev, m.id] : prev.filter((id) => id !== m.id)
                              )
                            }
                            className="accent-blue-600"
                          />
                          <span className="truncate">
                            #{m.sequenceOrder} {m.materialTitle}
                          </span>
                        </label>
                      ))}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editMatRequireQuizPass}
                      onChange={(e) => setEditMatRequireQuizPass(e.target.checked)}
                      className="accent-blue-600"
                    />
                    <span>Wajib Lulus Quiz</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editMatRequireTaskApproval}
                      onChange={(e) => setEditMatRequireTaskApproval(e.target.checked)}
                      className="accent-blue-600"
                    />
                    <span>Wajib Tugas Lulus</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editMatRequireAttendance}
                      onChange={(e) => setEditMatRequireAttendance(e.target.checked)}
                      className="accent-blue-600"
                    />
                    <span>Wajib Kehadiran Sesi</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editMatRequireEvaluation}
                      onChange={(e) => setEditMatRequireEvaluation(e.target.checked)}
                      className="accent-blue-600"
                    />
                    <span>Wajib Lulus Evaluasi</span>
                  </label>
                </div>
              </div>
            </div>
            <div className="shrink-0 flex justify-end gap-2 px-5 py-3.5 border-t border-slate-200 bg-slate-50/80">
              <button
                type="button"
                onClick={() => setEditingMaterialModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white font-semibold"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold"
              >
                Simpan Perubahan
              </button>
            </div>
          </form>
        </ModalPortal>
      )}

      {previewResource && (
        <InAppResourceModal
          resource={previewResource}
          userId={currentUser?.id}
          onClose={() => setPreviewResource(null)}
        />
      )}

      {inspectedSubmission && (
        <SubmissionDetailModal
          submission={inspectedSubmission}
          modules={modules}
          mcQuestions={mcQuestions}
          quizPackage={
            quizPackages.find((p) => p.id === inspectedSubmission.quizPackageId) ||
            null
          }
          detailSoalHref={
            inspectedSubmission.quizPackageId
              ? `/quiz/${encodeURIComponent(
                inspectedSubmission.quizPackageId
              )}/detail-soal`
              : undefined
          }
          onClose={() => setInspectedSubmission(null)}
        />
      )}

      {historyModalOpen && (
        <ModuleTrainingHistoryModal
          open={historyModalOpen}
          mode={historyModalMode}
          initialRecord={editingHistoryRecord}
          modules={modules}
          fixedModuleId={activeModule.id}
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

