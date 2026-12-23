"use client";

import { withCsrfHeaders } from "@/lib/client-csrf";
import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { OpenBookAnimation } from "@/components/loading";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  Award,
  BookOpen,
  Briefcase,
  CalendarDays,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  Gamepad2,
  GraduationCap,
  Layers,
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
import { useFeedback } from "@/context/FeedbackContext";
import {
  MaterialContentType,
  ModuleQuizPackage,
  QuizCategory,
  TieredProgramSession,
  TieredSessionCaseStudy,
  TieredSessionSyllabusComponent,
  TieredSessionUnlockRule,
  TrainingMethod,
  useLMS,
} from "@/context/LMSContext";
import { dispatchNavigationStart, PageLoadingView } from "@/components/LoadingIndicators";
import { MaterialFileDropzone } from "@/components/MaterialFileDropzone";
import { detectInternalMeetingCode } from "@/components/meetings/EmbeddedMeetingCard";
import type { VirtualRoomDTO, VirtualRoomVisibility } from "@/lib/meeting-types";
import { AudienceInvitationPanel } from "@/components/AudienceInvitationPanel";
import { SyllabusScheduleInputs } from "@/components/SyllabusScheduleInputs";
import { OptionalDurationField } from "@/components/OptionalDurationField";
import { computeEndTimeFromStart, formatInvitationSummary, formatOptionalMinutes } from "@/lib/lms-audience";
import { ModalPortal } from "@/components/ui/ModalPortal";
import {
  getApprovalBadgeMeta,
  resolveProgramApprovalStatus,
} from "@/lib/lms-approval";

const InAppResourceModal = dynamic(
  () => import("@/components/InAppMaterialViewer").then((m) => m.InAppResourceModal),
  { ssr: false }
);

const UNLOCK_RULE_META: Record<
  TieredSessionUnlockRule,
  { label: string; badgeClass: string }
> = {
  open: {
    label: "Terbuka Langsung",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  previous_session_completed: {
    label: "Berjenjang (Wajib Lulus Sesi Sebelumnya)",
    badgeClass: "bg-blue-50 text-blue-700 border-blue-200",
  },
  scheduled_release: {
    label: "Rilis Berkala Terjadwal Trainer",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
  },
};

function MegavisionFutureLeaderManageContent() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { notify, confirm } = useFeedback();
  const programIdParam = Number(params?.id);

  const {
    currentUser,
    can,
    tieredPrograms,
    modules,
    quizPackages,
    caseTasks,
    schedules,
    jobLevels,
    addTieredProgramSession,
    updateTieredProgramSession,
    deleteTieredProgramSession,
    reorderTieredProgramSessions,
    updateTieredProgramAudience,
    addTieredSyllabusComponent,
    updateTieredSyllabusComponent,
    deleteTieredSyllabusComponent,
    reorderTieredSyllabusComponents,
    getUserName,
    submitForApproval,
    decideApproval,
  } = useLMS();

  const activeProgram = useMemo(
    () => tieredPrograms.find((p) => p.id === programIdParam) || null,
    [tieredPrograms, programIdParam]
  );

  const canManage = can("manage_module");

  // Session selection & create/edit panel state
  const [activeSessionId, setActiveSessionId] = useState<string>("");
  const [sessionFormOpen, setSessionFormOpen] = useState(false);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);

  const [sesTitle, setSesTitle] = useState("");
  const [sesDescription, setSesDescription] = useState("");
  const [sesPeriodLabel, setSesPeriodLabel] = useState("");
  const [sesEstimatedHours, setSesEstimatedHours] = useState<number>(16);
  const [sesStatus, setSesStatus] = useState<"Draft" | "Published" | "Archived">("Published");
  const [sesReleasedAt, setSesReleasedAt] = useState(() => new Date().toISOString().slice(0, 10));
  const [provRequireModules, setProvRequireModules] = useState(true);
  const [provRequireQuizOrGames, setProvRequireQuizOrGames] = useState(true);
  const [provRequireCaseStudies, setProvRequireCaseStudies] = useState(true);
  const [provUnlockRule, setProvUnlockRule] =
    useState<TieredSessionUnlockRule>("previous_session_completed");
  const [provMinScore, setProvMinScore] = useState<string>("75");
  const [provNotes, setProvNotes] = useState("");
  const [sesModuleIds, setSesModuleIds] = useState<number[]>([]);
  const [sesQuizPkgIds, setSesQuizPkgIds] = useState<string[]>([]);
  const [sesCaseStudies, setSesCaseStudies] = useState<TieredSessionCaseStudy[]>([]);
  const [csDraftTitle, setCsDraftTitle] = useState("");
  const [csDraftScenario, setCsDraftScenario] = useState("");
  const [csDraftDeliverables, setCsDraftDeliverables] = useState("");
  const [csDraftMandatory, setCsDraftMandatory] = useState(true);
  const [csDraftMinScore, setCsDraftMinScore] = useState<string>("75");

  // Invite scope toggle (program-wide vs per-session)
  const [inviteScope, setInviteScope] = useState<"program" | "session">("program");

  // Right Panel: Tambah & Sisipkan Komponen Silabus (mirroring Module Catalog)
  const [subMatTab, setSubMatTab] = useState<"manual" | "meeting" | "quiz" | "exam">("manual");
  const [targetModuleForSync, setTargetModuleForSync] = useState<string>("AUTO");
  const [syncCompToModule, setSyncCompToModule] = useState(false);

  const [matTitle, setMatTitle] = useState("");
  const [matType, setMatType] = useState<MaterialContentType>("PDF");
  const [matUrl, setMatUrl] = useState("");
  const [matDesc, setMatDesc] = useState("");
  const [matBody, setMatBody] = useState("");
  const [matMinutes, setMatMinutes] = useState<string>("30");

  // Schedule Inputs (auto-create Jadwal across all 4 tabs)
  const [schedAutoEnabled, setSchedAutoEnabled] = useState(true);
  const [schedDate, setSchedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [schedStartTime, setSchedStartTime] = useState("09:00");
  const [schedEndTime, setSchedEndTime] = useState("10:00");
  const [schedMethod, setSchedMethod] = useState<TrainingMethod>("Online");
  const [schedRoomOrLink, setSchedRoomOrLink] = useState("");

  // Meeting tab state
  const [meetingRooms, setMeetingRooms] = useState<VirtualRoomDTO[]>([]);
  const [loadingMeetingRooms, setLoadingMeetingRooms] = useState(false);
  const [meetingInsertMode, setMeetingInsertMode] = useState<"existing" | "create">("existing");
  const [selectedMeetingCode, setSelectedMeetingCode] = useState("");
  const [meetingMatTitle, setMeetingMatTitle] = useState("");
  const [meetingMatDesc, setMeetingMatDesc] = useState("");
  const [meetingMatMinutes, setMeetingMatMinutes] = useState<number>(60);
  const [meetingMandatory, setMeetingMandatory] = useState(true);
  const [newMeetingVisibility, setNewMeetingVisibility] = useState<VirtualRoomVisibility>("public");
  const [newMeetingPasscode, setNewMeetingPasscode] = useState("");
  const [newMeetingWaitingRoom, setNewMeetingWaitingRoom] = useState(false);
  const [creatingMeetingSubMat, setCreatingMeetingSubMat] = useState(false);

  // Quiz tab state
  const [selectedQuizId, setSelectedQuizId] = useState<string>("");
  const [quizLockType, setQuizLockType] =
    useState<"none" | "material" | "virtual_session" | "manual">("none");
  const [quizInitiallyUnlocked, setQuizInitiallyUnlocked] = useState(true);

  // Exam tab state
  const [selectedExamId, setSelectedExamId] = useState<string>("");
  const [customExamTitle, setCustomExamTitle] = useState("Ujian Evaluasi Sesi");
  const [customExamMinutes, setCustomExamMinutes] = useState<number>(60);
  const [customExamPassingGrade, setCustomExamPassingGrade] = useState<number>(80);
  const [examGatingMode, setExamGatingMode] = useState<"all" | "checkpoint" | "none">("none");
  const [examCheckpointOrder, setExamCheckpointOrder] = useState<number>(1);

  // Preview & Edit component modals
  const [previewResource, setPreviewResource] = useState<{
    url: string;
    title?: string;
    contentType?: string;
  } | null>(null);
  const [editingCompModal, setEditingCompModal] =
    useState<TieredSessionSyllabusComponent | null>(null);
  const [editCompTitle, setEditCompTitle] = useState("");
  const [editCompType, setEditCompType] = useState<MaterialContentType>("PDF");
  const [editCompUrl, setEditCompUrl] = useState("");
  const [editCompDesc, setEditCompDesc] = useState("");
  const [editCompMinutes, setEditCompMinutes] = useState("30");

  const activeSession: TieredProgramSession | null = useMemo(() => {
    if (!activeProgram || (activeProgram.sessions || []).length === 0) return null;
    if (activeSessionId) {
      const found = activeProgram.sessions.find((s) => s.id === activeSessionId);
      if (found) return found;
    }
    const qp = searchParams.get("session");
    if (qp) {
      const byQp = activeProgram.sessions.find((s) => s.id === qp);
      if (byQp) return byQp;
    }
    return activeProgram.sessions[0];
  }, [activeProgram, activeSessionId, searchParams]);

  const activeComponents = useMemo(
    () =>
      [...(activeSession?.syllabusComponents || [])].sort(
        (a, b) => a.sequenceOrder - b.sequenceOrder
      ),
    [activeSession]
  );

  // Initialize new-session drawer when ?action=add-session or program has no sessions
  const initCreateSessionForm = useCallback(
    (prog: NonNullable<typeof activeProgram>) => {
      const nextNum = (prog.sessions?.length || 0) + 1;
      setEditingSessionId(null);
      setSesTitle(`Sesi ${nextNum}: `);
      setSesDescription("");
      setSesPeriodLabel(`Periode ${nextNum} • Rilis Berkala`);
      setSesEstimatedHours(16);
      setSesStatus("Published");
      setSesReleasedAt(new Date().toISOString().slice(0, 10));
      setProvRequireModules(true);
      setProvRequireQuizOrGames(true);
      setProvRequireCaseStudies(true);
      setProvUnlockRule(nextNum === 1 ? "open" : "previous_session_completed");
      setProvMinScore("75");
      setProvNotes("");
      setSesModuleIds([]);
      setSesQuizPkgIds([]);
      setSesCaseStudies([]);
      setCsDraftTitle("");
      setCsDraftScenario("");
      setCsDraftDeliverables("");
      setSessionFormOpen(true);
    },
    []
  );

  const initEditSessionForm = (ses: TieredProgramSession) => {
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
      ses.provisions?.minimumScore !== undefined ? String(ses.provisions.minimumScore) : "75"
    );
    setProvNotes(ses.provisions?.trainerNotes || "");
    setSesModuleIds(ses.moduleIds || []);
    setSesQuizPkgIds(ses.quizPackageIds || []);
    setSesCaseStudies(ses.caseStudies || []);
    setSessionFormOpen(true);
  };

  const actionParam = searchParams.get("action");
  useEffect(() => {
    if (!activeProgram) return;
    if (actionParam === "add-session" || activeProgram.sessions.length === 0) {
      initCreateSessionForm(activeProgram);
    }
  }, [activeProgram?.id, actionParam, initCreateSessionForm, activeProgram]);

  useEffect(() => {
    setSelectedQuizId((prev) => {
      if (quizPackages.some((q) => q.id === prev)) return prev;
      return quizPackages[0]?.id || "";
    });
  }, [quizPackages]);

  const selectedQuizPkg: ModuleQuizPackage | null = useMemo(
    () => quizPackages.find((q) => q.id === selectedQuizId) || quizPackages[0] || null,
    [quizPackages, selectedQuizId]
  );

  const fetchAvailableMeetingRooms = useCallback(async () => {
    setLoadingMeetingRooms(true);
    try {
      const res = await fetch("/api/meetings", { cache: "no-store" });
      const data = await res.json();
      if (res.ok && data.ok && Array.isArray(data.rooms)) {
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
      // ignore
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

  const handleAddCustomCaseStudy = () => {
    if (!csDraftTitle.trim() || !csDraftScenario.trim()) {
      notify({
        type: "warning",
        title: "Lengkapi Studi Kasus",
        message: "Judul dan skenario studi kasus wajib diisi.",
      });
      return;
    }
    const deliverables = csDraftDeliverables
      .split(/\n|;/)
      .map((l) => l.trim())
      .filter(Boolean);
    setSesCaseStudies((prev) => [
      ...prev,
      {
        id: `cs-custom-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        title: csDraftTitle.trim(),
        scenario: csDraftScenario.trim(),
        deliverables,
        isMandatory: csDraftMandatory,
        passingScore: csDraftMinScore ? Number(csDraftMinScore) : undefined,
      },
    ]);
    setCsDraftTitle("");
    setCsDraftScenario("");
    setCsDraftDeliverables("");
  };

  const handleSaveSession = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProgram) return;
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
      const res = updateTieredProgramSession(activeProgram.id, editingSessionId, payload);
      if (!res.ok) {
        notify({ type: "error", title: "Gagal Simpan Sesi", message: res.error || "Terjadi kesalahan." });
        return;
      }
      setSessionFormOpen(false);
      setEditingSessionId(null);
      notify({ type: "success", title: "Sesi Diperbarui", message: `Perubahan pada "${sesTitle}" tersimpan.` });
      return;
    }

    const res = addTieredProgramSession(activeProgram.id, payload);
    if (!res.ok || !res.data) {
      notify({ type: "error", title: "Gagal Tambah Sesi", message: res.error || "Terjadi kesalahan." });
      return;
    }
    setSessionFormOpen(false);
    setActiveSessionId(res.data.id);
    notify({
      type: "success",
      title: "Sesi Ditambahkan",
      message: `Sesi #${res.data.sessionNumber} "${res.data.title}" siap diisi komponen silabusnya.`,
    });
  };

  const buildCurrentSchedulePayload = (durationMinutes: number) => {
    if (!schedAutoEnabled || !schedDate || !schedStartTime) return undefined;
    return {
      enabled: true,
      startDate: schedDate,
      endDate: schedDate,
      startTime: schedStartTime,
      endTime: schedEndTime || computeEndTimeFromStart(schedStartTime, durationMinutes),
      method: schedMethod,
      roomOrLink: schedRoomOrLink.trim() || undefined,
    };
  };

  const resolveSelectedSyncModuleId = (): number | undefined => {
    if (targetModuleForSync === "AUTO") return undefined;
    const n = Number(targetModuleForSync);
    return Number.isInteger(n) && n > 0 ? n : undefined;
  };

  const handleInsertManualComponent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProgram || !activeSession || !matTitle.trim()) return;
    const durationMinutes = Number(matMinutes) === 0 ? 0 : Math.max(1, Number(matMinutes) || 15);
    const schedule = buildCurrentSchedulePayload(durationMinutes);
    const res = await addTieredSyllabusComponent({
      programId: activeProgram.id,
      sessionId: activeSession.id,
      component: {
        kind: "material",
        title: matTitle.trim(),
        contentType: matType,
        contentUrl: matUrl.trim() || `#mfl-mat-${activeComponents.length + 1}`,
        description: matDesc.trim() || undefined,
        contentBody: matBody.trim() || undefined,
        sequenceOrder: activeComponents.length + 1,
        estimatedMinutes: durationMinutes,
        isMandatory: true,
        moduleId: resolveSelectedSyncModuleId(),
      },
      syncToModule: syncCompToModule && Boolean(resolveSelectedSyncModuleId()),
      schedule,
    });
    if (!res.ok) {
      notify({ type: "error", title: "Gagal Tambah Komponen", message: res.error || "Terjadi kesalahan." });
      return;
    }
    notify({
      type: "success",
      title: schedule ? "Ditambahkan ke Silabus & Jadwal" : "Komponen Ditambahkan",
      message: schedule
        ? `"${matTitle.trim()}" ditambahkan ke Sesi #${activeSession.sessionNumber} & dijadwalkan pada ${schedule.startDate} (${schedule.startTime}–${schedule.endTime}).`
        : `"${matTitle.trim()}" ditambahkan ke Sesi #${activeSession.sessionNumber}.`,
    });
    setMatTitle("");
    setMatDesc("");
    setMatBody("");
    setMatUrl("");
    setMatMinutes("30");
    setSchedRoomOrLink("");
  };

  const handleInsertMeetingComponent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProgram || !activeSession || creatingMeetingSubMat) return;
    const durationMinutes = Number(meetingMatMinutes) === 0 ? 0 : Math.max(5, Number(meetingMatMinutes) || 60);
    const schedule = buildCurrentSchedulePayload(durationMinutes);

    let roomUrl = "";
    let roomTitle = meetingMatTitle.trim();
    let zoomTitle = "";
    let desc = meetingMatDesc.trim();

    if (meetingInsertMode === "existing") {
      if (!selectedMeetingRoom) {
        notify({ type: "warning", title: "Pilih Room", message: "Pilih ruang Kelas Online atau buat room baru." });
        return;
      }
      roomTitle = roomTitle || `Sesi Kelas Online: ${selectedMeetingRoom.roomName}`;
      roomUrl = `/meetings/${encodeURIComponent(selectedMeetingRoom.roomCode)}`;
      zoomTitle = selectedMeetingRoom.roomName;
      desc = desc || selectedMeetingRoom.roomDescription || `Sesi Kelas Online (${selectedMeetingRoom.roomCode})`;
    } else {
      if (roomTitle.length < 3) {
        notify({ type: "warning", title: "Judul Wajib Diisi", message: "Judul room minimal 3 karakter." });
        return;
      }
      setCreatingMeetingSubMat(true);
      try {
        const res = await fetch("/api/meetings", {
          method: "POST", headers: withCsrfHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            roomName: roomTitle,
            roomDescription: desc || `Sesi MFL ${activeProgram.programCode} — ${activeSession.title}`,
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
          notify({ type: "error", title: "Gagal Buat Room", message: data.error || "Tidak dapat membuat room." });
          return;
        }
        const createdRoom = data.room as VirtualRoomDTO;
        roomUrl = `/meetings/${encodeURIComponent(createdRoom.roomCode)}`;
        zoomTitle = createdRoom.roomName;
        desc = desc || `Sesi Kelas Online (${createdRoom.roomCode}) untuk ${activeProgram.programCode}.`;
        await fetchAvailableMeetingRooms();
      } finally {
        setCreatingMeetingSubMat(false);
      }
    }

    const res = await addTieredSyllabusComponent({
      programId: activeProgram.id,
      sessionId: activeSession.id,
      component: {
        kind: "meeting",
        title: roomTitle,
        contentType: "Kelas Online",
        contentUrl: roomUrl,
        description: desc || undefined,
        zoomMeetingTitle: zoomTitle,
        sequenceOrder: activeComponents.length + 1,
        estimatedMinutes: durationMinutes,
        isMandatory: meetingMandatory,
        moduleId: resolveSelectedSyncModuleId(),
      },
      syncToModule: syncCompToModule && Boolean(resolveSelectedSyncModuleId()),
      schedule,
    });
    if (!res.ok) {
      notify({ type: "error", title: "Gagal Menyisipkan Meeting", message: res.error || "Terjadi kesalahan." });
      return;
    }
    notify({
      type: "success",
      title: schedule ? "Sesi Meeting & Jadwal Ditambahkan" : "Sesi Meeting Ditambahkan",
      message: `"${roomTitle}" disisipkan ke Sesi #${activeSession.sessionNumber}.`,
    });
    setMeetingMatTitle("");
    setMeetingMatDesc("");
    setNewMeetingPasscode("");
    setSchedRoomOrLink("");
  };

  const handleInsertQuizComponent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProgram || !activeSession || !selectedQuizPkg) return;
    const durationMinutes =
      selectedQuizPkg.estimatedMinutes === 0 ? 0 : Math.max(5, selectedQuizPkg.estimatedMinutes || 25);
    const schedule = buildCurrentSchedulePayload(durationMinutes);
    const res = await addTieredSyllabusComponent({
      programId: activeProgram.id,
      sessionId: activeSession.id,
      component: {
        kind: "quiz",
        title: selectedQuizPkg.title,
        contentType: "Quiz",
        contentUrl: `/quiz/${encodeURIComponent(selectedQuizPkg.id)}`,
        description: selectedQuizPkg.description,
        sequenceOrder: activeComponents.length + 1,
        estimatedMinutes: durationMinutes,
        isMandatory: true,
        quizId: selectedQuizPkg.id,
        passingGrade: selectedQuizPkg.passingGrade,
        quizLockType,
        quizIsManuallyUnlocked: quizInitiallyUnlocked,
        moduleId: resolveSelectedSyncModuleId(),
      },
      syncToModule: syncCompToModule && Boolean(resolveSelectedSyncModuleId()),
      schedule,
    });
    if (!res.ok) {
      notify({ type: "error", title: "Gagal Sisipkan Kuis", message: res.error || "Terjadi kesalahan." });
      return;
    }
    notify({
      type: "success",
      title: schedule ? "Kuis & Jadwal Ditambahkan" : "Kuis Ditambahkan",
      message: `Kuis "${selectedQuizPkg.title}" masuk ke Sesi #${activeSession.sessionNumber}.`,
    });
    setSchedRoomOrLink("");
  };

  const handleInsertExamComponent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProgram || !activeSession) return;
    const picked = quizPackages.find((p) => p.id === selectedExamId) || null;
    const examTitle = (customExamTitle.trim() || picked?.title || "").trim();
    if (!examTitle) {
      notify({ type: "warning", title: "Judul Ujian Wajib Diisi", message: "Isi judul ujian akhir." });
      return;
    }
    const durationMinutes = Number(customExamMinutes) === 0 ? 0 : Math.max(5, Number(customExamMinutes) || 60);
    const schedule = buildCurrentSchedulePayload(durationMinutes);
    const examId = picked ? picked.id : `exam-mfl-${Date.now()}`;
    const res = await addTieredSyllabusComponent({
      programId: activeProgram.id,
      sessionId: activeSession.id,
      component: {
        kind: "exam",
        title: examTitle,
        contentType: "Exam",
        contentUrl: `/quiz/${encodeURIComponent(examId)}`,
        sequenceOrder: activeComponents.length + 1,
        estimatedMinutes: durationMinutes,
        isMandatory: true,
        quizId: examId,
        passingGrade: Math.min(100, Math.max(40, Number(customExamPassingGrade) || 80)),
        examGatingMode,
        requiredCheckpointOrder: examGatingMode === "checkpoint" ? examCheckpointOrder : undefined,
        moduleId: resolveSelectedSyncModuleId(),
      },
      syncToModule: syncCompToModule && Boolean(resolveSelectedSyncModuleId()),
      schedule,
    });
    if (!res.ok) {
      notify({ type: "error", title: "Gagal Sisipkan Ujian", message: res.error || "Terjadi kesalahan." });
      return;
    }
    notify({
      type: "success",
      title: schedule ? "Ujian & Jadwal Ditambahkan" : "Ujian Ditambahkan",
      message: `Ujian "${examTitle}" disisipkan ke Sesi #${activeSession.sessionNumber}.`,
    });
    setSchedRoomOrLink("");
  };

  const handleMoveComponent = async (idx: number, dir: "up" | "down") => {
    if (!activeProgram || !activeSession) return;
    const targetIdx = dir === "up" ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= activeComponents.length) return;
    const arr = [...activeComponents];
    const [item] = arr.splice(idx, 1);
    arr.splice(targetIdx, 0, item);
    await reorderTieredSyllabusComponents({
      programId: activeProgram.id,
      sessionId: activeSession.id,
      orderedIds: arr.map((c) => c.id),
    });
  };

  const materialIcon = (t: MaterialContentType) => {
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

  if (!activeProgram) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center max-w-xl mx-auto my-8 space-y-4 shadow-sm">
        <AlertTriangle className="w-10 h-10 mx-auto text-amber-500" />
        <h1 className="text-lg font-bold text-slate-900">
          Program Megavision Future Leader Tidak Ditemukan
        </h1>
        <Link
          href="/modules?section=programs"
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Kembali ke Megavision Future Leader
        </Link>
      </div>
    );
  }

  const totalProgramComponents = (activeProgram.sessions || []).reduce(
    (sum, s) => sum + (s.syllabusComponents?.length || 0),
    0
  );
  const programScheduleCount = schedules.filter(
    (s) =>
      s.scheduleStatus !== "Cancelled" &&
      (s.batchCode.startsWith(`MFL-`) ||
        (activeProgram.linkedModuleId && s.moduleId === activeProgram.linkedModuleId) ||
        (activeProgram.sessions || []).some((ses) => ses.moduleIds.includes(s.moduleId)))
  ).length;

  return (
    <div className="space-y-6">
      {/* Header Card (Mirrors /modules/[id] Module Catalog Detail Page) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm">
        <div className="px-4 sm:px-6 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/modules?section=programs"
            onClick={() => dispatchNavigationStart("/modules?section=programs")}
            className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 hover:text-blue-700 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:border-blue-500 transition"
          >
            <ArrowLeft className="w-3 h-3" />
            Kembali ke Megavision Future Leader
          </Link>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto min-w-0">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 shrink-0">
              Pindah Program:
            </span>
            <select
              value={activeProgram.id}
              onChange={(e) => {
                const url = `/modules/future-leader/${e.target.value}`;
                dispatchNavigationStart(url);
                router.push(url);
              }}
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold bg-white text-slate-800 w-full sm:w-auto sm:max-w-xs min-w-0 truncate"
            >
              {tieredPrograms.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.programCode} — {p.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="p-4 sm:p-6 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-blue-600 flex items-center gap-1.5">
                <GraduationCap className="w-3.5 h-3.5" />
                Megavision Future Leader — Manajemen Sesi &amp; Silabus Dinamis
              </span>
              <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-xl bg-blue-50 text-blue-700 border border-blue-200">
                {activeProgram.programCode}
              </span>
              {(() => {
                const apSt = resolveProgramApprovalStatus(activeProgram);
                const apMeta = getApprovalBadgeMeta(apSt);
                return (
                  <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full border ${apMeta.badgeClass}`}>
                    {apMeta.label}
                  </span>
                );
              })()}
              <span className="text-xs font-bold px-2 py-0.5 rounded-full border bg-slate-100 text-slate-700 border-slate-200">
                {activeProgram.status}
              </span>
            </div>

            <h1 className="text-lg sm:text-xl xl:text-2xl font-bold text-slate-900">
              {activeProgram.title}
            </h1>
            <p className="text-xs text-slate-500 leading-relaxed">
              Owner: <strong className="text-slate-700">{getUserName(activeProgram.ownerTrainerId)}</strong>
              {activeProgram.targetLevel ? ` • Target: ${activeProgram.targetLevel}` : ""}
              {activeProgram.description ? ` — ${activeProgram.description}` : ""}
            </p>
            {activeProgram.rejectionReason && (
              <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                <span className="font-semibold">Catatan Head Admin: </span>
                {activeProgram.rejectionReason}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {canManage &&
                (resolveProgramApprovalStatus(activeProgram) === "Draft" ||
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
                        notify({ type: "error", title: "Pengajuan Gagal", message: res.error || "Gagal mengajukan." });
                        return;
                      }
                      notify({ type: "success", title: "Diajukan", message: `Program "${activeProgram.title}" diajukan ke Head Admin.` });
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-[11px] font-bold text-white transition"
                  >
                    <ShieldCheck className="w-3 h-3" />
                    <span>Ajukan Approval Head Admin</span>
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
                        notify({ type: "error", title: "Approval Gagal", message: res.error || "Gagal menyetujui." });
                        return;
                      }
                      notify({ type: "success", title: "Program Disetujui", message: `Program "${activeProgram.title}" disetujui (Approved).` });
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-[11px] font-bold text-white transition"
                  >
                    <CheckCircle2 className="w-3 h-3" />
                    <span>Approve Program</span>
                  </button>
                )}
              <Link
                href="/schedule"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-slate-200 bg-slate-50 hover:bg-blue-50 text-[11px] font-bold text-slate-700 hover:text-blue-700"
              >
                <CalendarDays className="w-3 h-3" />
                <span>Jadwal Program ({programScheduleCount} Terjadwal)</span>
              </Link>
              <Link
                href="/users-data"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-slate-200 bg-slate-50 hover:bg-blue-50 text-[11px] font-bold text-slate-700 hover:text-blue-700"
              >
                <Users className="w-3 h-3" />
                <span>Lihat Peserta Terdaftar</span>
              </Link>
              <Link
                href="/modules?section=quiz"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-purple-200 bg-purple-50 hover:bg-purple-100 text-[11px] font-bold text-purple-800"
              >
                <Gamepad2 className="w-3 h-3 text-purple-600" />
                <span>Kelola Bank Kuis</span>
              </Link>
              <button
                type="button"
                onClick={() =>
                  document
                    .getElementById("mfl-audience-invite")
                    ?.scrollIntoView({ behavior: "smooth", block: "start" })
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-[11px] font-bold text-indigo-800 transition"
              >
                <UserPlus className="w-3 h-3 text-indigo-600" />
                <span>
                  Undang Peserta: {formatInvitationSummary(activeProgram.invitedAudience, jobLevels)}
                </span>
              </button>
              {canManage && (
                <button
                  type="button"
                  onClick={() => initCreateSessionForm(activeProgram)}
                  className="inline-flex items-center gap-1.5 px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold transition"
                >
                  <Plus className="w-3 h-3" />
                  <span>+ Tambah Sesi Baru</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 border border-slate-200 bg-slate-50 divide-x divide-slate-200 shrink-0 text-center">
            <div className="px-3 sm:px-4 py-2.5">
              <div className="text-[10px] uppercase font-bold text-slate-500">Total Sesi</div>
              <div className="text-sm sm:text-base font-black text-blue-700">
                {activeProgram.sessions.length}
              </div>
            </div>
            <div className="px-3 sm:px-4 py-2.5">
              <div className="text-[10px] uppercase font-bold text-slate-500">Komponen</div>
              <div className="text-sm sm:text-base font-black text-indigo-700">
                {totalProgramComponents}
              </div>
            </div>
            <div className="px-3 sm:px-4 py-2.5">
              <div className="text-[10px] uppercase font-bold text-slate-500">Status</div>
              <div className="text-sm sm:text-base font-black text-emerald-700">
                {activeProgram.status}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Form Builder: Tambah / Edit Sesi Program */}
      {sessionFormOpen && canManage && (
        <form
          onSubmit={handleSaveSession}
          className="bg-white rounded-2xl border border-blue-200 shadow-sm p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {editingSessionId
                  ? "Pengaturan Sesi & Ketentuan Trainer"
                  : `Tambah Sesi Baru Berkala (Sesi #${activeProgram.sessions.length + 1})`}
              </h2>
              <p className="text-xs text-slate-500">
                Tentukan identitas sesi, ketentuan trainer, modul, kuis/games, dan studi kasus.
              </p>
            </div>
            {activeProgram.sessions.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSessionFormOpen(false);
                  setEditingSessionId(null);
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Tutup Form
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="lg:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">Judul Sesi *</label>
              <input
                type="text"
                required
                value={sesTitle}
                onChange={(e) => setSesTitle(e.target.value)}
                placeholder="Contoh: Sesi 1: Leadership & Field Operation"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Label Periode</label>
              <input
                type="text"
                value={sesPeriodLabel}
                onChange={(e) => setSesPeriodLabel(e.target.value)}
                placeholder="Periode 1 • Minggu 1"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Status Rilis</label>
              <select
                value={sesStatus}
                onChange={(e) => setSesStatus(e.target.value as "Draft" | "Published" | "Archived")}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white"
              >
                <option value="Published">Published (Aktif)</option>
                <option value="Draft">Draft (Disiapkan)</option>
                <option value="Archived">Archived</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Estimasi Jam</label>
              <input
                type="number"
                min={1}
                value={sesEstimatedHours}
                onChange={(e) => setSesEstimatedHours(Number(e.target.value) || 8)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Tanggal Rilis</label>
              <input
                type="date"
                value={sesReleasedAt}
                onChange={(e) => setSesReleasedAt(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Aturan Penjenjangan</label>
              <select
                value={provUnlockRule}
                onChange={(e) => setProvUnlockRule(e.target.value as TieredSessionUnlockRule)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white"
              >
                <option value="open">Terbuka Langsung</option>
                <option value="previous_session_completed">Wajib Lulus Sesi Sebelumnya</option>
                <option value="scheduled_release">Rilis Berkala Terjadwal</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">KKM Sesi</label>
              <input
                type="number"
                min={0}
                max={100}
                value={provMinScore}
                onChange={(e) => setProvMinScore(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Deskripsi Sesi</label>
              <textarea
                rows={2}
                value={sesDescription}
                onChange={(e) => setSesDescription(e.target.value)}
                placeholder="Target pembelajaran sesi ini..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Catatan Ketentuan Trainer</label>
              <textarea
                rows={2}
                value={provNotes}
                onChange={(e) => setProvNotes(e.target.value)}
                placeholder="Instruksi khusus peserta pada sesi ini..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              />
            </div>
          </div>

          {/* Tautkan Modul, Quiz, Studi Kasus */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 text-xs">
            <div className="rounded-xl border border-slate-200 p-3 space-y-2 bg-slate-50/60">
              <div className="font-bold text-slate-800">Tautkan Modul Catalog ({sesModuleIds.length})</div>
              <div className="max-h-32 overflow-y-auto space-y-1">
                {modules
                  .filter((m) => m.verificationStatus !== "Archived")
                  .map((m) => {
                    const checked = sesModuleIds.includes(m.id);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() =>
                          setSesModuleIds((prev) =>
                            prev.includes(m.id) ? prev.filter((x) => x !== m.id) : [...prev, m.id]
                          )
                        }
                        className={`w-full text-left px-2.5 py-1.5 rounded-lg border text-[11px] flex items-center justify-between gap-2 ${checked ? "bg-blue-600 text-white border-blue-600" : "bg-white text-slate-700 border-slate-200"
                          }`}
                      >
                        <span className="truncate">{m.moduleCode} — {m.moduleTitle}</span>
                        {checked && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-3 space-y-2 bg-slate-50/60">
              <div className="font-bold text-slate-800">Tautkan Paket Quiz / Games ({sesQuizPkgIds.length})</div>
              <div className="max-h-32 overflow-y-auto space-y-1">
                {quizPackages.map((pkg) => {
                  const checked = sesQuizPkgIds.includes(pkg.id);
                  return (
                    <button
                      key={pkg.id}
                      type="button"
                      onClick={() =>
                        setSesQuizPkgIds((prev) =>
                          prev.includes(pkg.id) ? prev.filter((x) => x !== pkg.id) : [...prev, pkg.id]
                        )
                      }
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg border text-[11px] flex items-center justify-between gap-2 ${checked ? "bg-purple-600 text-white border-purple-600" : "bg-white text-slate-700 border-slate-200"
                        }`}
                    >
                      <span className="truncate">[{pkg.category}] {pkg.title}</span>
                      {checked && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-3 space-y-2 bg-slate-50/60">
              <div className="font-bold text-slate-800">Studi Kasus ({sesCaseStudies.length})</div>
              <div className="space-y-1.5">
                <input
                  type="text"
                  value={csDraftTitle}
                  onChange={(e) => setCsDraftTitle(e.target.value)}
                  placeholder="Judul studi kasus..."
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px]"
                />
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={csDraftScenario}
                    onChange={(e) => setCsDraftScenario(e.target.value)}
                    placeholder="Skenario singkat..."
                    className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomCaseStudy}
                    className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-bold shrink-0"
                  >
                    + Tambah
                  </button>
                </div>
                {caseTasks.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {caseTasks.slice(0, 3).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          if (!sesCaseStudies.some((c) => c.sourceCaseTaskId === t.id)) {
                            setSesCaseStudies((prev) => [
                              ...prev,
                              {
                                id: `cs-bank-${t.id}-${Date.now()}`,
                                sourceCaseTaskId: t.id,
                                title: t.title,
                                scenario: t.scenario,
                                deliverables: [...(t.deliverables || [])],
                                isMandatory: true,
                              },
                            ]);
                          }
                        }}
                        className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] font-semibold text-amber-900"
                      >
                        + {t.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{editingSessionId ? "Simpan Perubahan Sesi" : "Simpan & Lanjutkan Isi Silabus"}</span>
            </button>
          </div>
        </form>
      )}

      {/* Session Tabs Switcher */}
      {activeProgram.sessions.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold text-slate-800 uppercase tracking-wide flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-blue-600" />
              <span>Pilih Sesi Pembelajaran ({activeProgram.sessions.length} Sesi)</span>
            </div>
            {canManage && activeSession && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => initEditSessionForm(activeSession)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-semibold"
                >
                  <SquarePen className="w-3 h-3" />
                  <span>Pengaturan Sesi #{activeSession.sessionNumber}</span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await confirm({
                      title: `Hapus Sesi #${activeSession.sessionNumber}?`,
                      message: `Sesi "${activeSession.title}" beserta komponen silabusnya akan dihapus.`,
                      confirmLabel: "Ya, Hapus Sesi",
                      variant: "danger",
                    });
                    if (!ok) return;
                    deleteTieredProgramSession(activeProgram.id, activeSession.id);
                    setActiveSessionId("");
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-semibold"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Hapus Sesi</span>
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {activeProgram.sessions.map((ses) => {
              const selected = activeSession?.id === ses.id;
              return (
                <button
                  key={ses.id}
                  type="button"
                  onClick={() => setActiveSessionId(ses.id)}
                  className={`px-3 py-2 rounded-xl border text-left transition flex items-center gap-2 text-xs ${selected
                    ? "bg-slate-900 text-white border-slate-900 shadow-sm"
                    : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                    }`}
                >
                  <span className="font-mono font-bold">Sesi #{ses.sessionNumber}</span>
                  <span className="font-semibold truncate max-w-[180px]">{ses.title}</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded-full ${selected ? "bg-white/20 text-white" : "bg-white border border-slate-200 text-slate-600"
                      }`}
                  >
                    {(ses.syllabusComponents || []).length} item
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Main 12-Col Workspace (Mirrors Module Catalog /modules/[id]) */}
      {activeSession && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left 7 Cols: Syllabus Components & Linked Items of Active Session */}
          <div className="xl:col-span-7 space-y-4 min-w-0">
            <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
                <div>
                  <h2 className="text-sm sm:text-base font-bold text-slate-900">
                    Daftar Silabus &amp; Komponen Sesi #{activeSession.sessionNumber}: {activeSession.title}
                  </h2>
                  <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px] text-slate-500">
                    <span
                      className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${UNLOCK_RULE_META[activeSession.provisions?.unlockRule || "open"].badgeClass
                        }`}
                    >
                      {UNLOCK_RULE_META[activeSession.provisions?.unlockRule || "open"].label}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" /> {activeSession.estimatedHours} Jam
                    </span>
                    {activeSession.provisions?.releasePeriodLabel && (
                      <span>• {activeSession.provisions.releasePeriodLabel}</span>
                    )}
                  </div>
                </div>
                <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                  {activeComponents.length} Komponen Silabus
                </span>
              </div>

              {activeComponents.length === 0 ? (
                <div className="border border-dashed border-slate-300 rounded-xl p-8 text-center text-xs text-slate-500">
                  Belum ada komponen silabus pada Sesi #{activeSession.sessionNumber}. Gunakan panel{" "}
                  <strong className="text-slate-700">Tambah &amp; Sisipkan Komponen Silabus</strong> di sebelah kanan.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {activeComponents.map((comp, idx) => (
                    <div
                      key={comp.id}
                      className="p-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50/70 transition flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                    >
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <div className="w-9 h-9 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center shrink-0">
                          {materialIcon(comp.contentType)}
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[11px] tabular-nums">
                              #{comp.sequenceOrder || idx + 1}
                            </span>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                              {comp.contentType}
                            </span>
                            {comp.scheduleDate && comp.scheduleStartTime && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold">
                                <CalendarDays className="w-3 h-3" />
                                {comp.scheduleDate} ({comp.scheduleStartTime}
                                {comp.scheduleEndTime ? `–${comp.scheduleEndTime}` : ""})
                              </span>
                            )}
                            {comp.contentUrl && detectInternalMeetingCode(comp.contentUrl) && (
                              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                                {detectInternalMeetingCode(comp.contentUrl)}
                              </span>
                            )}
                          </div>
                          <div className="text-xs font-bold text-slate-900">{comp.title}</div>
                          {(formatOptionalMinutes(comp.estimatedMinutes, "lower") || comp.description) && (
                            <div className="text-[11px] text-slate-500">
                              {[formatOptionalMinutes(comp.estimatedMinutes, "lower"), comp.description]
                                .filter(Boolean)
                                .join(" • ")}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {comp.contentUrl && !comp.contentUrl.startsWith("#") && (
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewResource({
                                url: comp.contentUrl!,
                                title: comp.title,
                                contentType: comp.contentType,
                              })
                            }
                            className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-blue-50 text-blue-600"
                            title="Pratinjau Komponen"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canManage && (
                          <>
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => void handleMoveComponent(idx, "up")}
                              className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-35 text-slate-600"
                              title="Geser Naik"
                            >
                              <ArrowDown className="w-3.5 h-3.5 rotate-180" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === activeComponents.length - 1}
                              onClick={() => void handleMoveComponent(idx, "down")}
                              className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-35 text-slate-600"
                              title="Geser Turun"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingCompModal(comp);
                                setEditCompTitle(comp.title);
                                setEditCompType(comp.contentType);
                                setEditCompUrl(comp.contentUrl || "");
                                setEditCompDesc(comp.description || "");
                                setEditCompMinutes(
                                  String(comp.estimatedMinutes === 0 ? 0 : comp.estimatedMinutes || 30)
                                );
                              }}
                              className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-blue-50 text-blue-600"
                              title="Edit Komponen"
                            >
                              <SquarePen className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await deleteTieredSyllabusComponent({
                                  programId: activeProgram.id,
                                  sessionId: activeSession.id,
                                  componentId: comp.id,
                                });
                              }}
                              className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600"
                              title="Hapus Komponen"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Ringkasan Modul, Quiz & Studi Kasus yang Ditautkan pada Sesi */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-3 border-t border-slate-100 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                  <div className="font-bold text-slate-700 flex items-center gap-1.5 mb-1">
                    <BookOpen className="w-3.5 h-3.5 text-blue-600" />
                    <span>Modul Sesi ({activeSession.moduleIds.length})</span>
                  </div>
                  {activeSession.moduleIds.length === 0 ? (
                    <span className="text-[11px] text-slate-400">Belum ada modul tertaut.</span>
                  ) : (
                    <ul className="space-y-1 text-[11px]">
                      {activeSession.moduleIds.map((mid) => {
                        const mod = modules.find((m) => m.id === mid);
                        return mod ? (
                          <li key={mid} className="truncate font-semibold text-blue-700">
                            <Link href={`/modules/${mod.id}`} className="hover:underline">
                              {mod.moduleCode} — {mod.moduleTitle}
                            </Link>
                          </li>
                        ) : null;
                      })}
                    </ul>
                  )}
                </div>

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                  <div className="font-bold text-slate-700 flex items-center gap-1.5 mb-1">
                    <Gamepad2 className="w-3.5 h-3.5 text-purple-600" />
                    <span>Quiz/Games ({activeSession.quizPackageIds.length})</span>
                  </div>
                  {activeSession.quizPackageIds.length === 0 ? (
                    <span className="text-[11px] text-slate-400">Belum ada kuis tertaut.</span>
                  ) : (
                    <ul className="space-y-1 text-[11px]">
                      {activeSession.quizPackageIds.map((pid) => {
                        const pkg = quizPackages.find((p) => p.id === pid);
                        return pkg ? (
                          <li key={pid} className="truncate font-semibold text-purple-700">
                            [{pkg.category}] {pkg.title}
                          </li>
                        ) : null;
                      })}
                    </ul>
                  )}
                </div>

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                  <div className="font-bold text-slate-700 flex items-center gap-1.5 mb-1">
                    <Briefcase className="w-3.5 h-3.5 text-amber-600" />
                    <span>Studi Kasus ({activeSession.caseStudies.length})</span>
                  </div>
                  {activeSession.caseStudies.length === 0 ? (
                    <span className="text-[11px] text-slate-400">Belum ada studi kasus.</span>
                  ) : (
                    <ul className="space-y-1 text-[11px]">
                      {activeSession.caseStudies.map((cs) => (
                        <li key={cs.id} className="truncate font-semibold text-amber-800">
                          {cs.title}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Right 5 Cols: Tambah & Sisipkan Komponen Silabus (Identical UX to Module Catalog) */}
          <div className="xl:col-span-5 bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-sm xl:sticky xl:top-20 space-y-4 min-w-0">
            <div className="pb-2 border-b border-slate-200">
              <h2 className="text-sm font-bold text-slate-900">
                Tambah &amp; Sisipkan Komponen Silabus
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Tambahkan materi dokumen/video/audio VN, sesi Kelas Online, kuis, atau ujian — tanggal &amp; jam pelaksanaan otomatis masuk ke menu Jadwal.
              </p>
            </div>

            {/* Optional Module Linker for Schedule & Catalog Sync */}
            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5 text-xs">
              <label className="block text-[11px] font-semibold text-slate-700">
                Modul Referensi Jadwal / Sinkronisasi (Opsional):
              </label>
              <select
                value={targetModuleForSync}
                onChange={(e) => setTargetModuleForSync(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold"
              >
                <option value="AUTO">Otomatis dari Program / Sesi ini</option>
                {modules
                  .filter((m) => m.verificationStatus !== "Archived")
                  .map((m) => (
                    <option key={m.id} value={String(m.id)}>
                      {m.moduleCode} — {m.moduleTitle}
                    </option>
                  ))}
              </select>
              {targetModuleForSync !== "AUTO" && (
                <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={syncCompToModule}
                    onChange={(e) => setSyncCompToModule(e.target.checked)}
                    className="accent-blue-600"
                  />
                  <span>Salin juga ke daftar Sub-Materi modul tersebut</span>
                </label>
              )}
            </div>

            {/* 4-Tab Selector */}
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
                  void fetchAvailableMeetingRooms();
                }}
                className={`py-2 px-2 rounded-lg transition-all flex items-center justify-center gap-1.5 ${subMatTab === "meeting"
                  ? "bg-emerald-600 text-white shadow-sm"
                  : "text-emerald-700 hover:bg-white/60"
                  }`}
              >
                <Video className="w-3 h-3" />
                <span>Sesi Meeting</span>
              </button>
              <button
                type="button"
                onClick={() => setSubMatTab("quiz")}
                className={`py-2 px-2 rounded-lg transition-all flex items-center justify-center gap-1.5 ${subMatTab === "quiz"
                  ? "bg-purple-600 text-white shadow-sm"
                  : "text-purple-700 hover:bg-white/60"
                  }`}
              >
                <Gamepad2 className="w-3 h-3" />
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
                <Award className="w-3 h-3" />
                <span>Ujian di Akhir</span>
              </button>
            </div>

            {/* Tab 1: Dokumen / Video / Audio VN */}
            {subMatTab === "manual" && (
              <form
                onSubmit={handleInsertManualComponent}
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
                    required
                    placeholder="Contoh: Panduan Kepemimpinan Lapangan"
                    value={matTitle}
                    onChange={(e) => setMatTitle(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs bg-white"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1 whitespace-nowrap">
                      Tipe Konten
                    </label>
                    <select
                      value={matType}
                      onChange={(e) => setMatType(e.target.value as MaterialContentType)}
                      className="w-full h-9 rounded-xl border border-slate-200 px-2.5 text-xs bg-white"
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
                    inputClassName="w-full h-9 rounded-xl border border-slate-200 px-2.5 text-xs bg-white tabular-nums"
                  />
                </div>
                <MaterialFileDropzone
                  contentType={matType}
                  mode="material"
                  currentUrl={matUrl}
                  compact
                  onUploaded={(info) => {
                    setMatUrl(info.url);
                    if (!matTitle.trim()) setMatTitle(info.originalName.replace(/\.[^.]+$/, ""));
                    if (matType !== "Praktik" && matType !== "Checkpoint" && matType !== "Kelas Online") {
                      setMatType(info.inferredContentType);
                    }
                  }}
                />
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    URL Dokumen / Video / Audio
                  </label>
                  <input
                    type="text"
                    value={matUrl}
                    onChange={(e) => setMatUrl(e.target.value)}
                    placeholder="https://... atau hasil unggahan"
                    className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Ringkasan / Isi Materi Teks (Opsional)
                  </label>
                  <textarea
                    rows={2}
                    value={matBody}
                    onChange={(e) => setMatBody(e.target.value)}
                    placeholder="Catatan instruksi atau materi ringkas..."
                    className="w-full rounded-xl border border-slate-200 px-3 py-1.5 text-xs bg-white"
                  />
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
                  className="w-full bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold py-2.5 rounded-xl shadow-sm transition"
                >
                  Tambahkan ke Silabus Sesi
                </button>
              </form>
            )}

            {/* Tab 2: Sesi Meeting */}
            {subMatTab === "meeting" && (
              <form
                onSubmit={handleInsertMeetingComponent}
                className="p-4 rounded-xl bg-emerald-50/50 border border-emerald-200 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-emerald-950 uppercase flex items-center gap-1.5">
                    <Video className="w-3.5 h-3.5 text-emerald-600" />
                    Sisipkan Sesi Kelas Online
                  </span>
                  <button
                    type="button"
                    onClick={() => void fetchAvailableMeetingRooms()}
                    className="p-1 rounded-lg bg-white border border-emerald-200 text-emerald-700"
                  >
                    {loadingMeetingRooms ? (
                      <OpenBookAnimation size="xs" />
                    ) : (
                      <RefreshCw className="w-3 h-3" />
                    )}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-white border border-emerald-200 text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => setMeetingInsertMode("existing")}
                    className={`py-1.5 px-2 rounded-lg ${meetingInsertMode === "existing" ? "bg-emerald-600 text-white" : "text-slate-600"
                      }`}
                  >
                    Pilih Room ({meetingRooms.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setMeetingInsertMode("create")}
                    className={`py-1.5 px-2 rounded-lg ${meetingInsertMode === "create" ? "bg-emerald-600 text-white" : "text-slate-600"
                      }`}
                  >
                    + Buat Room Baru
                  </button>
                </div>

                {meetingInsertMode === "existing" ? (
                  <div className="space-y-2">
                    <select
                      value={selectedMeetingRoom?.roomCode || ""}
                      onChange={(e) => setSelectedMeetingCode(e.target.value)}
                      className="w-full rounded-xl border border-emerald-200 px-3 py-2 text-xs bg-white"
                    >
                      {meetingRooms.length === 0 ? (
                        <option value="">Belum ada room aktif/terjadwal</option>
                      ) : (
                        meetingRooms.map((rm) => (
                          <option key={rm.id} value={rm.roomCode}>
                            [{rm.roomCode}] {rm.roomName}
                          </option>
                        ))
                      )}
                    </select>
                    <input
                      type="text"
                      value={meetingMatTitle}
                      onChange={(e) => setMeetingMatTitle(e.target.value)}
                      placeholder="Label judul di silabus (opsional)"
                      className="w-full rounded-xl border border-emerald-200 px-3 py-2 text-xs bg-white"
                    />
                  </div>
                ) : (
                  <div className="space-y-2">
                    <input
                      type="text"
                      required
                      minLength={3}
                      value={meetingMatTitle}
                      onChange={(e) => setMeetingMatTitle(e.target.value)}
                      placeholder={`Live Workshop ${activeProgram.programCode}`}
                      className="w-full rounded-xl border border-emerald-200 px-3 py-2 text-xs bg-white"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={newMeetingVisibility}
                        onChange={(e) => setNewMeetingVisibility(e.target.value as VirtualRoomVisibility)}
                        className="rounded-xl border border-emerald-200 px-2.5 py-2 text-xs bg-white"
                      >
                        <option value="public">Public</option>
                        <option value="private">Private</option>
                      </select>
                      <input
                        type="password"
                        placeholder="Password opsional"
                        value={newMeetingPasscode}
                        onChange={(e) => setNewMeetingPasscode(e.target.value)}
                        className="rounded-xl border border-emerald-200 px-2.5 py-2 text-xs bg-white"
                      />
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-end">
                  <OptionalDurationField
                    label="Durasi (Menit)"
                    labelClassName="block text-[10px] font-semibold text-slate-600"
                    value={meetingMatMinutes}
                    onChange={(v) => setMeetingMatMinutes(Number(v))}
                    defaultEnabledValue={60}
                    minWhenEnabled={5}
                    max={480}
                    accentColor="emerald"
                    compact
                    inputClassName="w-full rounded-xl border border-emerald-200 px-3 py-1.5 text-xs bg-white"
                  />
                  <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 pb-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={meetingMandatory}
                      onChange={(e) => setMeetingMandatory(e.target.checked)}
                    />
                    <span>Wajib Diikuti</span>
                  </label>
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
                  durationMinutes={Number(meetingMatMinutes) === 0 ? 0 : Math.max(5, Number(meetingMatMinutes) || 60)}
                  accent="emerald"
                />

                <button
                  type="submit"
                  disabled={creatingMeetingSubMat}
                  className="w-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold py-2.5 rounded-xl transition"
                >
                  {creatingMeetingSubMat ? "Membuat Room..." : "Sisipkan Sesi Meeting ke Silabus"}
                </button>
              </form>
            )}

            {/* Tab 3: Sisipkan Kuis */}
            {subMatTab === "quiz" && (
              <form
                onSubmit={handleInsertQuizComponent}
                className="p-4 rounded-xl bg-purple-50/50 border border-purple-200 space-y-3"
              >
                <div className="text-xs font-extrabold text-purple-950 uppercase flex items-center gap-1.5">
                  <Gamepad2 className="w-3.5 h-3.5 text-purple-600" />
                  Sisipkan Kuis / Games / Tugas
                </div>
                <select
                  value={selectedQuizPkg?.id || ""}
                  onChange={(e) => setSelectedQuizId(e.target.value)}
                  className="w-full rounded-xl border border-purple-200 px-3 py-2 text-xs font-semibold bg-white"
                >
                  {quizPackages.map((q) => {
                    const dur = formatOptionalMinutes(q.estimatedMinutes, "short");
                    return (
                      <option key={q.id} value={q.id}>
                        {q.title} — [{q.category}] ({dur ? `${dur} • ` : ""}KKM {q.passingGrade}%)
                      </option>
                    );
                  })}
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={quizLockType}
                    onChange={(e) => setQuizLockType(e.target.value as typeof quizLockType)}
                    className="rounded-xl border border-purple-200 px-2.5 py-1.5 text-xs bg-white"
                  >
                    <option value="none">Buka Bebas</option>
                    <option value="material">Syarat Materi</option>
                    <option value="virtual_session">Syarat Kelas Online</option>
                    <option value="manual">Kunci Manual</option>
                  </select>
                  <label className="flex items-center gap-1.5 text-[11px] font-semibold text-purple-950 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={quizInitiallyUnlocked}
                      onChange={(e) => setQuizInitiallyUnlocked(e.target.checked)}
                    />
                    <span>Terbuka Manual</span>
                  </label>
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
                  durationMinutes={selectedQuizPkg ? selectedQuizPkg.estimatedMinutes : 30}
                  accent="purple"
                />

                <button
                  type="submit"
                  disabled={!selectedQuizPkg}
                  className="w-full bg-purple-600 hover:bg-purple-700 disabled:bg-slate-300 text-white text-xs font-bold py-2.5 rounded-xl transition flex items-center justify-center gap-1.5"
                >
                  <Zap className="w-3.5 h-3.5 text-amber-300" />
                  <span>Sisipkan Kuis ke Silabus</span>
                </button>
              </form>
            )}

            {/* Tab 4: Ujian di Akhir */}
            {subMatTab === "exam" && (
              <form
                onSubmit={handleInsertExamComponent}
                className="p-4 rounded-xl bg-amber-50/50 border border-amber-200 space-y-3"
              >
                <div className="text-xs font-extrabold text-amber-950 uppercase flex items-center gap-1.5">
                  <Award className="w-3.5 h-3.5 text-amber-600" />
                  Sisipkan Ujian Akhir Sesi
                </div>
                <select
                  value={selectedExamId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedExamId(nextId);
                    const picked = quizPackages.find((p) => p.id === nextId);
                    if (picked) setCustomExamTitle(picked.title);
                  }}
                  className="w-full rounded-xl border border-amber-200 px-3 py-2 text-xs bg-white"
                >
                  <option value="">-- Buat / Gunakan Ujian Kustom --</option>
                  {quizPackages
                    .filter((p) => p.category === "Pilihan Ganda")
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title}
                      </option>
                    ))}
                </select>
                <input
                  type="text"
                  required
                  value={customExamTitle}
                  onChange={(e) => setCustomExamTitle(e.target.value)}
                  placeholder="Judul Ujian Evaluasi Sesi"
                  className="w-full rounded-xl border border-amber-200 px-3 py-2 text-xs bg-white"
                />
                <div className="space-y-2">
                  <OptionalDurationField
                    label="Durasi (Menit)"
                    labelClassName="block text-[10px] font-semibold text-slate-600"
                    value={customExamMinutes}
                    onChange={(v) => setCustomExamMinutes(Number(v))}
                    defaultEnabledValue={60}
                    minWhenEnabled={5}
                    max={240}
                    accentColor="amber"
                    compact
                    inputClassName="w-full rounded-xl border border-amber-200 px-2.5 py-1.5 text-xs bg-white"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-600 mb-1">
                        KKM (%)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={customExamPassingGrade}
                        onChange={(e) => setCustomExamPassingGrade(Number(e.target.value) || 80)}
                        className="w-full rounded-xl border border-amber-200 px-2.5 py-1.5 text-xs bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-600 mb-1">
                        Gate Ujian
                      </label>
                      <select
                        value={examGatingMode}
                        onChange={(e) => setExamGatingMode(e.target.value as typeof examGatingMode)}
                        className="w-full rounded-xl border border-amber-200 px-2 py-1.5 text-xs bg-white"
                      >
                        <option value="none">Bebas Akses</option>
                        <option value="all">Semua Materi</option>
                        <option value="checkpoint">Checkpoint</option>
                      </select>
                    </div>
                  </div>
                </div>
                {examGatingMode === "checkpoint" && (
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, activeComponents.length)}
                    value={examCheckpointOrder}
                    onChange={(e) => setExamCheckpointOrder(Math.max(1, Number(e.target.value) || 1))}
                    placeholder="Batas Checkpoint urutan ke-"
                    className="w-full rounded-xl border border-amber-200 px-3 py-1.5 text-xs bg-white"
                  />
                )}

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
                  durationMinutes={Number(customExamMinutes) === 0 ? 0 : Math.max(5, Number(customExamMinutes) || 60)}
                  accent="amber"
                />

                <button
                  type="submit"
                  className="w-full bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold py-2.5 rounded-xl transition"
                >
                  Sisipkan Ujian Akhir Sesi
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Section: Undangan Peserta Bergabung berdasarkan Department / Job Level / Perorangan */}
      <div className="space-y-3">
        {activeSession && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-bold text-slate-700">Cakupan Undangan:</span>
            <button
              type="button"
              onClick={() => setInviteScope("program")}
              className={`px-3 py-1.5 rounded-xl border font-semibold ${inviteScope === "program"
                ? "bg-blue-600 text-white border-blue-600"
                : "bg-white text-slate-700 border-slate-200"
                }`}
            >
              Seluruh Program ({activeProgram.programCode})
            </button>
            <button
              type="button"
              onClick={() => setInviteScope("session")}
              className={`px-3 py-1.5 rounded-xl border font-semibold ${inviteScope === "session"
                ? "bg-indigo-600 text-white border-indigo-600"
                : "bg-white text-slate-700 border-slate-200"
                }`}
            >
              Khusus Sesi #{activeSession.sessionNumber}
            </button>
          </div>
        )}

        <AudienceInvitationPanel
          id="mfl-audience-invite"
          title={
            inviteScope === "session" && activeSession
              ? `Undang Peserta Bergabung ke Sesi #${activeSession.sessionNumber}`
              : `Undang Peserta Bergabung ke ${activeProgram.title}`
          }
          subtitle="Peserta yang dipilih berdasarkan Department, Job Level, atau Perorangan dapat melihat & bergabung ke program Megavision Future Leader ini."
          initialRule={
            inviteScope === "session" && activeSession
              ? activeSession.invitedAudience || activeProgram.invitedAudience
              : activeProgram.invitedAudience
          }
          canEdit={canManage}
          autoEnrollLabel="Otomatis daftarkan peserta ke modul tertaut di program/sesi ini"
          onSave={async (rule, opts) => {
            const res = await updateTieredProgramAudience({
              programId: activeProgram.id,
              sessionId: inviteScope === "session" && activeSession ? activeSession.id : undefined,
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
      </div>

      {/* Edit Component Modal */}
      {editingCompModal && activeSession && (
        <ModalPortal
          scrollInContent
          onClose={() => setEditingCompModal(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-lg w-full max-h-[90dvh] overflow-hidden flex flex-col shadow-2xl border border-slate-200"
          >
            <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <h3 className="text-sm font-black text-slate-900">Edit Komponen Silabus</h3>
              <button
                type="button"
                onClick={() => setEditingCompModal(null)}
                className="w-7 h-7 rounded-lg bg-slate-100 text-slate-500 text-xs"
              >
                ✕
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Judul</label>
                <input
                  type="text"
                  value={editCompTitle}
                  onChange={(e) => setEditCompTitle(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Tipe Konten</label>
                  <select
                    value={editCompType}
                    onChange={(e) => setEditCompType(e.target.value as MaterialContentType)}
                    className="w-full h-9 rounded-xl border border-slate-200 px-2.5 bg-white"
                  >
                    <option value="PDF">PDF</option>
                    <option value="Video">Video</option>
                    <option value="Audio">Audio / VN</option>
                    <option value="Slide">Slide</option>
                    <option value="Text">Text</option>
                    <option value="Praktik">Praktik</option>
                    <option value="Checkpoint">Checkpoint</option>
                    <option value="Kelas Online">Kelas Online</option>
                    <option value="Quiz">Quiz</option>
                    <option value="Exam">Exam</option>
                  </select>
                </div>
                <OptionalDurationField
                  label="Durasi (Menit)"
                  labelClassName="block font-semibold text-slate-700"
                  value={editCompMinutes}
                  onChange={setEditCompMinutes}
                  defaultEnabledValue={30}
                  minWhenEnabled={1}
                  max={600}
                  accentColor="slate"
                  inputClassName="w-full h-9 rounded-xl border border-slate-200 px-2.5"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">URL / Link</label>
                <input
                  type="text"
                  value={editCompUrl}
                  onChange={(e) => setEditCompUrl(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Deskripsi</label>
                <textarea
                  rows={2}
                  value={editCompDesc}
                  onChange={(e) => setEditCompDesc(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
            </div>
            <div className="shrink-0 flex justify-end gap-2 px-5 py-3.5 border-t border-slate-200 bg-slate-50">
              <button
                type="button"
                onClick={() => setEditingCompModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-white"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={async () => {
                  await updateTieredSyllabusComponent({
                    programId: activeProgram.id,
                    sessionId: activeSession.id,
                    componentId: editingCompModal.id,
                    patch: {
                      title: editCompTitle.trim() || editingCompModal.title,
                      contentType: editCompType,
                      contentUrl: editCompUrl.trim() || undefined,
                      description: editCompDesc.trim() || undefined,
                      estimatedMinutes: Number(editCompMinutes) === 0 ? 0 : Math.max(1, Number(editCompMinutes) || 15),
                    },
                  });
                  setEditingCompModal(null);
                  notify({ type: "success", title: "Komponen Diperbarui", message: "Perubahan silabus tersimpan." });
                }}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
              >
                Simpan Perubahan
              </button>
            </div>
          </div>
        </ModalPortal>
      )}

      {previewResource && (
        <InAppResourceModal
          resource={previewResource}
          userId={currentUser?.id}
          onClose={() => setPreviewResource(null)}
        />
      )}
    </div>
  );
}

export default function MegavisionFutureLeaderManagePage() {
  return (
    <Suspense
      fallback={
        <PageLoadingView
          variant="module"
          title="Memuat Manajemen Megavision Future Leader..."
          subtitle="Menyiapkan sesi, komponen silabus, undangan peserta, dan jadwal..."
        />
      }
    >
      <MegavisionFutureLeaderManageContent />
    </Suspense>
  );
}
