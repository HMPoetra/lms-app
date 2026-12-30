"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  CheckSquare,
  Database,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings2,
  Square,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useLMS } from "@/context/LMSContext";
import { useFeedback } from "@/context/FeedbackContext";
import { withCsrfHeaders } from "@/lib/client-csrf";
import { ActionLoading } from "@/components/loading";
import { ModalPortal } from "@/components/ui/ModalPortal";
import { ProgramEditorModal } from "@/components/participant-reports/ProgramEditorModal";
import { SessionEditorModal } from "@/components/participant-reports/SessionEditorModal";
import {
  ParticipantEntryModal,
  type LmsUserOption,
} from "@/components/participant-reports/ParticipantEntryModal";
import { ParticipantRaportPreviewModal } from "@/components/participant-reports/ParticipantRaportPreviewModal";
import { ParticipantCertPreviewModal } from "@/components/participant-reports/ParticipantCertPreviewModal";
import { BulkEditEntriesModal } from "@/components/participant-reports/BulkEditEntriesModal";
import { BulkBatchEditorModal } from "@/components/participant-reports/BulkBatchEditorModal";
import {
  buildBulkImportTemplateCsv,
  buildProgramCsvExport,
  computeProgramMetricsAndKpi,
  formatShortSessionDateId,
  getCategoryBadgeClass,
  getPassStatusBadgeClass,
  parseParticipantsCsv,
  sanitizeRealityScore,
  type ParticipantReportBulkBatch,
  type ParticipantReportCategory,
  type ParticipantReportEntry,
  type ParticipantReportProgramDetail,
  type ParticipantReportProgramStatus,
  type ParticipantReportSession,
  type ProgramScoringConfig,
  type ProgramSummaryDTO,
  type ScoreComponentKey,
  type SessionScoreInput,
} from "@/lib/participant-reports-types";

type ActiveTab = "matrix" | "sessions" | "certificates" | "bulk";
type MatrixView = "all" | "attendance" | "participation" | "knowledge" | "summary";

export default function ParticipantReportsPage() {
  const { currentUser } = useLMS();
  const { notify, confirm } = useFeedback();

  const [loading, setLoading] = useState(true);
  const [mutating, setMutating] = useState(false);
  const [programs, setPrograms] = useState<ProgramSummaryDTO[]>([]);
  const [selectedProgramId, setSelectedProgramId] = useState<string>("");
  const [detail, setDetail] = useState<ParticipantReportProgramDetail | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [storageMode, setStorageMode] = useState<"tables" | "meta_fallback">("meta_fallback");
  const [bulkStorageMode, setBulkStorageMode] = useState<"tables" | "meta_fallback">("meta_fallback");
  const [bulkBatches, setBulkBatches] = useState<ParticipantReportBulkBatch[]>([]);
  const [lmsUsers, setLmsUsers] = useState<LmsUserOption[]>([]);

  const [activeTab, setActiveTab] = useState<ActiveTab>("matrix");
  const [matrixView, setMatrixView] = useState<MatrixView>("all");
  const [programCategoryFilter, setProgramCategoryFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [soFilter, setSoFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "Done" | "Unfinished">("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [selectedEntryIds, setSelectedEntryIds] = useState<Set<string>>(new Set());

  // Pending inline score edits keyed by entryId -> sessionId -> componentPatch
  const [dirtyScores, setDirtyScores] = useState<
    Record<string, Record<string, SessionScoreInput>>
  >({});

  // Modals
  const [programModalOpen, setProgramModalOpen] = useState(false);
  const [programModalMode, setProgramModalMode] = useState<"create" | "edit">("create");
  const [sessionModalOpen, setSessionModalOpen] = useState(false);
  const [editingSession, setEditingSession] = useState<ParticipantReportSession | null>(null);
  const [entryModalOpen, setEntryModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<ParticipantReportEntry | null>(null);
  const [bulkEditModalOpen, setBulkEditModalOpen] = useState(false);
  const [editingBulkBatch, setEditingBulkBatch] = useState<ParticipantReportBulkBatch | null>(null);

  const [raportPreviewEntryId, setRaportPreviewEntryId] = useState<string | null>(null);
  const [certPreviewEntryId, setCertPreviewEntryId] = useState<string | null>(null);
  const [revokeModalEntry, setRevokeModalEntry] = useState<ParticipantReportEntry | null>(null);
  const [bulkRevokeOpen, setBulkRevokeOpen] = useState(false);
  const [revokeReason, setRevokeReason] = useState("");

  const csvFileInputRef = useRef<HTMLInputElement | null>(null);

  const isTrainee = currentUser?.role === "trainee";
  const dirtyCount = useMemo(
    () =>
      Object.values(dirtyScores).reduce(
        (acc, bySess) => acc + Object.keys(bySess).length,
        0
      ),
    [dirtyScores]
  );

  const loadData = useCallback(
    async (targetProgramId?: string) => {
      setLoading(true);
      try {
        const pid = targetProgramId ?? selectedProgramId;
        const qs = pid ? `?programId=${encodeURIComponent(pid)}` : "";
        const res = await fetch(`/api/participant-reports${qs}`, {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        });
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          canEdit?: boolean;
          storageMode?: "tables" | "meta_fallback";
          bulkStorageMode?: "tables" | "meta_fallback";
          bulkBatches?: ParticipantReportBulkBatch[];
          programs?: ProgramSummaryDTO[];
          detail?: ParticipantReportProgramDetail | null;
          lmsUsers?: LmsUserOption[];
        };
        if (!res.ok || !json.ok) {
          notify({
            type: "error",
            title: "Gagal Memuat Rapor & Sertifikat",
            message: json.error || "Periksa koneksi atau hak akses Anda.",
            category: "Rapor Peserta",
          });
          return;
        }
        setCanEdit(Boolean(json.canEdit));
        setStorageMode(json.storageMode || "meta_fallback");
        setBulkStorageMode(json.bulkStorageMode || "meta_fallback");
        setBulkBatches(json.bulkBatches || []);
        setPrograms(json.programs || []);
        setDetail(json.detail || null);
        setLmsUsers(json.lmsUsers || []);
        if (json.detail?.program.id) {
          setSelectedProgramId(json.detail.program.id);
        } else if (json.programs && json.programs.length > 0 && !pid) {
          setSelectedProgramId(json.programs[0].id);
        }
        setDirtyScores({});
        setSelectedEntryIds((prev) => {
          const validIds = new Set((json.detail?.entries || []).map((e) => e.id));
          const next = new Set<string>();
          prev.forEach((id) => {
            if (validIds.has(id)) next.add(id);
          });
          return next;
        });
      } finally {
        setLoading(false);
      }
    },
    [notify, selectedProgramId]
  );

  useEffect(() => {
    const initialPid =
      typeof window !== "undefined"
        ? (new URLSearchParams(window.location.search).get("programId") || "").trim()
        : "";
    void loadData(initialPid);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectProgram = async (progId: string) => {
    if (progId === selectedProgramId) return;
    if (dirtyCount > 0) {
      const ok = await confirm({
        title: "Buang Perubahan Nilai Belum Disimpan?",
        message: `Ada ${dirtyCount} perubahan sesi yang belum disimpan. Pindah program akan membuang perubahan tersebut.`,
        confirmLabel: "Buang & Pindah",
        cancelLabel: "Batal",
        variant: "warning",
      });
      if (!ok) return;
    }
    setSelectedProgramId(progId);
    setSoFilter("all");
    setStatusFilter("all");
    setCategoryFilter("all");
    setSearchQuery("");
    await loadData(progId);
  };

  // Overlay dirty edits onto entries for live instant recalculation
  const liveEntries = useMemo<ParticipantReportEntry[]>(() => {
    if (!detail) return [];
    return detail.entries.map((e) => {
      const patch = dirtyScores[e.id];
      if (!patch) return e;
      const merged: Record<string, SessionScoreInput> = { ...(e.scores || {}) };
      for (const [sid, cellPatch] of Object.entries(patch)) {
        merged[sid] = { ...(merged[sid] || {}), ...cellPatch };
      }
      return { ...e, scores: merged };
    });
  }, [detail, dirtyScores]);

  const liveComputation = useMemo(() => {
    if (!detail) return null;
    return computeProgramMetricsAndKpi(
      liveEntries,
      detail.sessions,
      detail.program.scoringConfig
    );
  }, [detail, liveEntries]);

  const sortedSessions = useMemo(
    () =>
      detail
        ? [...detail.sessions].sort((a, b) => a.sessionOrder - b.sessionOrder)
        : [],
    [detail]
  );

  const uniqueSoOptions = useMemo(() => {
    const set = new Set<string>();
    for (const e of liveEntries) {
      if (e.soName?.trim()) set.add(e.soName.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [liveEntries]);

  const filteredEntries = useMemo(() => {
    if (!liveComputation) return [];
    const q = searchQuery.trim().toLowerCase();
    return liveEntries.filter((e) => {
      const m = liveComputation.metricsByEntryId[e.id];
      if (soFilter !== "all" && e.soName !== soFilter) return false;
      if (statusFilter !== "all" && m?.status !== statusFilter) return false;
      if (categoryFilter !== "all" && m?.category !== categoryFilter) return false;
      if (q) {
        const hay = `${e.fullName} ${e.jobLevel} ${e.soName} ${e.certificateNumber || ""} ${e.verificationCode || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [liveEntries, liveComputation, searchQuery, soFilter, statusFilter, categoryFilter]);

  const groupedSessionsByPhase = useMemo(() => {
    const groups: Array<{ phase: string; sessions: ParticipantReportSession[] }> = [];
    for (const s of sortedSessions) {
      const phase = s.phaseName?.trim() || "SESI PELATIHAN";
      const last = groups[groups.length - 1];
      if (last && last.phase === phase) {
        last.sessions.push(s);
      } else {
        groups.push({ phase, sessions: [s] });
      }
    }
    return groups;
  }, [sortedSessions]);

  const runMutation = useCallback(
    async (
      body: Record<string, unknown>,
      successTitle: string,
      successMessage: string
    ): Promise<{ ok: boolean; detail?: ParticipantReportProgramDetail; json?: Record<string, unknown> }> => {
      setMutating(true);
      try {
        const res = await fetch("/api/participant-reports", {
          method: "POST",
          credentials: "same-origin",
          headers: withCsrfHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify(body),
        });
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          detail?: ParticipantReportProgramDetail;
          program?: ProgramSummaryDTO;
        };
        if (!res.ok || !json.ok) {
          notify({
            type: "error",
            title: "Tindakan Gagal",
            message: json.error || "Terjadi kesalahan saat menyimpan perubahan.",
            category: "Rapor Peserta",
          });
          return { ok: false };
        }
        if (json.detail) {
          setDetail(json.detail);
          setSelectedProgramId(json.detail.program.id);
        }
        notify({
          type: "success",
          title: successTitle,
          message: successMessage,
          category: "Rapor Peserta",
        });
        return { ok: true, detail: json.detail, json: json as unknown as Record<string, unknown> };
      } finally {
        setMutating(false);
      }
    },
    [notify]
  );

  const handleCellChange = (
    entryId: string,
    sessionId: string,
    component: ScoreComponentKey,
    rawInput: string
  ) => {
    if (!canEdit) return;
    const cleaned = rawInput === "" ? null : sanitizeRealityScore(rawInput);
    setDirtyScores((prev) => ({
      ...prev,
      [entryId]: {
        ...(prev[entryId] || {}),
        [sessionId]: {
          ...(prev[entryId]?.[sessionId] || {}),
          [component]: cleaned,
        },
      },
    }));
  };

  const handleSaveDirtyScores = async () => {
    if (!detail || !canEdit || dirtyCount === 0) return;
    const updates = Object.entries(dirtyScores).map(([entryId, scores]) => ({
      entryId,
      scores,
    }));
    const res = await runMutation(
      { operation: "bulk_save_scores", programId: detail.program.id, updates },
      "Nilai Tersimpan",
      `Berhasil menyimpan pembaruan nilai untuk ${updates.length} peserta.`
    );
    if (res.ok) {
      setDirtyScores({});
      await loadData(detail.program.id);
    }
  };

  const handleProgramSubmit = async (payload: {
    programCode: string;
    title: string;
    subtitle: string;
    category: string;
    targetDepartment: string;
    totalDurationLabel: string;
    status: ParticipantReportProgramStatus;
    learningObjectives: string[];
    initialSessionCount?: number;
    scoringConfig: ProgramScoringConfig;
  }) => {
    const isCreate = programModalMode === "create";
    const res = await runMutation(
      isCreate
        ? { operation: "create_program", ...payload }
        : { operation: "update_program", programId: detail?.program.id, ...payload },
      isCreate ? "Program Dibuat" : "Pengaturan Diperbarui",
      isCreate
        ? `Program "${payload.title}" berhasil dibuat.`
        : `Pengaturan program "${payload.title}" berhasil disimpan.`
    );
    if (res.ok) {
      setProgramModalOpen(false);
      await loadData(res.detail?.program.id || detail?.program.id);
    }
  };

  const handleDeleteProgram = async () => {
    if (!detail || !canEdit) return;
    const ok = await confirm({
      title: "Hapus Program Rapor & Sertifikat?",
      message: `Program "${detail.program.title}" beserta seluruh sesi, nilai peserta, dan nomor sertifikat di dalamnya akan dihapus permanen.`,
      confirmLabel: "Ya, Hapus Permanen",
      cancelLabel: "Batal",
      variant: "danger",
    });
    if (!ok) return;
    const res = await runMutation(
      { operation: "delete_program", programId: detail.program.id },
      "Program Dihapus",
      `Program "${detail.program.title}" telah dihapus.`
    );
    if (res.ok) {
      setSelectedProgramId("");
      await loadData("");
    }
  };

  const handleSessionSubmit = async (payload: {
    sessionId?: string;
    sessionOrder: number;
    phaseName: string;
    sessionLabel: string;
    sessionDate: string;
    timeRange: string;
    durationMinutes: number;
    topicTitle: string;
    speakerName: string;
    taskTitle: string;
    taskDurationMinutes: string;
    learningMethod: string;
    mediaTools: string;
    evaluationType: string;
    detailActivity: string;
  }) => {
    if (!detail) return;
    const res = await runMutation(
      { operation: "upsert_session", programId: detail.program.id, ...payload },
      payload.sessionId ? "Sesi Diperbarui" : "Sesi Ditambahkan",
      `Sesi "${payload.sessionLabel}" berhasil disimpan.`
    );
    if (res.ok) {
      setSessionModalOpen(false);
      setEditingSession(null);
      await loadData(detail.program.id);
    }
  };

  const handleDeleteSession = async (sess: ParticipantReportSession) => {
    if (!detail || !canEdit) return;
    const ok = await confirm({
      title: `Hapus ${sess.sessionLabel}?`,
      message: `Menghapus "${sess.topicTitle}" akan mengurangi jumlah kolom sesi di matriks penilaian.`,
      confirmLabel: "Hapus Sesi",
      cancelLabel: "Batal",
      variant: "danger",
    });
    if (!ok) return;
    const res = await runMutation(
      { operation: "delete_session", programId: detail.program.id, sessionId: sess.id },
      "Sesi Dihapus",
      `${sess.sessionLabel} telah dihapus dari program.`
    );
    if (res.ok) await loadData(detail.program.id);
  };

  const handleEntrySubmit = async (payload: {
    entryId?: string;
    userId?: string;
    fullName: string;
    jobLevel: string;
    soName: string;
    trainerNotes: string;
    certificateNumber?: string;
    certificateIssuedAt?: string;
    certificateShowQr?: boolean;
  }) => {
    if (!detail) return;
    const res = await runMutation(
      {
        operation: payload.entryId ? "update_entry" : "add_entry",
        programId: detail.program.id,
        ...payload,
      },
      payload.entryId ? "Peserta Diperbarui" : "Peserta Ditambahkan",
      `Data "${payload.fullName}" berhasil disimpan.`
    );
    if (res.ok) {
      setEntryModalOpen(false);
      setEditingEntry(null);
      await loadData(detail.program.id);
    }
  };

  const handleDeleteEntry = async (entry: ParticipantReportEntry) => {
    if (!detail || !canEdit) return;
    const ok = await confirm({
      title: `Hapus Peserta "${entry.fullName}"?`,
      message: "Seluruh nilai dan data sertifikat peserta di program ini akan dihapus.",
      confirmLabel: "Hapus Peserta",
      cancelLabel: "Batal",
      variant: "danger",
    });
    if (!ok) return;
    const res = await runMutation(
      { operation: "delete_entry", programId: detail.program.id, entryId: entry.id },
      "Peserta Dihapus",
      `"${entry.fullName}" berhasil dihapus.`
    );
    if (res.ok) await loadData(detail.program.id);
  };

  const handleCsvImportFile = async (file: File) => {
    if (!detail || !canEdit) return;
    try {
      const text = await file.text();
      const parsed = parseParticipantsCsv(text, sortedSessions);
      if (parsed.length === 0) {
        notify({
          type: "warning",
          title: "File CSV Kosong",
          message: "Gunakan kolom: Nama Lengkap, Job Level, SO (opsional: A_S1..C_SN).",
          category: "Impor CSV",
        });
        return;
      }
      const res = await runMutation(
        {
          operation: "bulk_import_entries",
          programId: detail.program.id,
          fileName: file.name,
          items: parsed,
        },
        "Impor Bulk Tersimpan ke DB",
        `${parsed.length} peserta & batch bulk berhasil disimpan ke database.`
      );
      if (res.ok) {
        await loadData(detail.program.id);
      }
    } catch {
      notify({
        type: "error",
        title: "Gagal Membaca CSV",
        message: "Pastikan berkas berformat .csv UTF-8.",
        category: "Impor CSV",
      });
    }
  };

  const handleDownloadCsvTemplate = () => {
    if (!detail) return;
    const csv = buildBulkImportTemplateCsv(sortedSessions);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safeTitle = (detail.program.programCode || detail.program.title).replace(
      /[^A-Za-z0-9._-]+/g,
      "-"
    );
    a.href = url;
    a.download = `Template-Bulk-${safeTitle}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = (onlySelected = false) => {
    if (!detail || !liveComputation) return;
    const targetEntries =
      onlySelected && selectedEntryIds.size > 0
        ? liveEntries.filter((e) => selectedEntryIds.has(e.id))
        : liveEntries;
    const csv = buildProgramCsvExport({
      program: detail.program,
      sessions: sortedSessions,
      entries: targetEntries,
      metricsByEntryId: liveComputation.metricsByEntryId,
      kpi: liveComputation.kpi,
    });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safeTitle = (detail.program.programCode || detail.program.title).replace(
      /[^A-Za-z0-9._-]+/g,
      "-"
    );
    a.href = url;
    a.download = `Score-Monitoring-${safeTitle}${onlySelected ? "-Selected" : ""}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const toggleSelectEntry = (entryId: string) => {
    setSelectedEntryIds((prev) => {
      const next = new Set(prev);
      if (next.has(entryId)) next.delete(entryId);
      else next.add(entryId);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    const filteredIds = filteredEntries.map((e) => e.id);
    const allSelected =
      filteredIds.length > 0 && filteredIds.every((id) => selectedEntryIds.has(id));
    setSelectedEntryIds((prev) => {
      const next = new Set(prev);
      if (allSelected) filteredIds.forEach((id) => next.delete(id));
      else filteredIds.forEach((id) => next.add(id));
      return next;
    });
  };

  const selectByCategory = (cat: ParticipantReportCategory) => {
    if (!liveComputation) return;
    const matched = liveEntries
      .filter((e) => liveComputation.metricsByEntryId[e.id]?.category === cat)
      .map((e) => e.id);
    setSelectedEntryIds(new Set(matched));
    notify({
      type: "info",
      title: `Seleksi Kategori ${cat}`,
      message: `${matched.length} peserta kategori ${cat} dipilih.`,
      category: "Seleksi",
    });
  };

  const selectPassedEntries = () => {
    if (!liveComputation) return;
    const matched = liveEntries
      .filter((e) => liveComputation.metricsByEntryId[e.id]?.passed)
      .map((e) => e.id);
    setSelectedEntryIds(new Set(matched));
  };

  const selectNotIssuedEntries = () => {
    const matched = liveEntries
      .filter((e) => e.certificateStatus !== "valid")
      .map((e) => e.id);
    setSelectedEntryIds(new Set(matched));
  };

  const handleBulkEditSubmit = async (payload: {
    notes: string;
    patch: {
      applyJobLevel: boolean;
      jobLevel: string;
      applySoName: boolean;
      soName: string;
      applyTrainerNotes: boolean;
      trainerNotes: string;
      applyShowQr: boolean;
      certificateShowQr: boolean;
      applyIssuedAt: boolean;
      certificateIssuedAt: string;
    };
  }) => {
    if (!detail || selectedEntryIds.size === 0) return;
    const res = await runMutation(
      {
        operation: "bulk_update_entries",
        programId: detail.program.id,
        entryIds: Array.from(selectedEntryIds),
        patch: payload.patch,
        notes: payload.notes,
      },
      "Edit Massal Tersimpan",
      `${selectedEntryIds.size} peserta berhasil diperbarui dan dicatat ke batch bulk DB.`
    );
    if (res.ok) {
      setBulkEditModalOpen(false);
      await loadData(detail.program.id);
    }
  };

  const handleBulkIssueSelected = async () => {
    if (!detail || !canEdit || selectedEntryIds.size === 0) return;
    const ok = await confirm({
      title: `Terbitkan Sertifikat (${selectedEntryIds.size} Peserta Dipilih)?`,
      message: "Peserta terpilih yang belum memiliki sertifikat aktif akan diterbitkan nomor seri & QR resmi dan disimpan ke batch bulk DB.",
      confirmLabel: "Terbitkan Terpilih",
      cancelLabel: "Batal",
      variant: "default",
    });
    if (!ok) return;
    const res = await runMutation(
      {
        operation: "issue_certificates_bulk",
        programId: detail.program.id,
        entryIds: Array.from(selectedEntryIds),
        onlyPassed: false,
      },
      "Sertifikat Terpilih Diterbitkan",
      "Sertifikat untuk peserta terpilih berhasil diterbitkan dan dicatat ke database."
    );
    if (res.ok) await loadData(detail.program.id);
  };

  const handleBulkDeleteSelected = async () => {
    if (!detail || !canEdit || selectedEntryIds.size === 0) return;
    const ok = await confirm({
      title: `Hapus ${selectedEntryIds.size} Peserta Terpilih?`,
      message: "Seluruh nilai & sertifikat peserta terpilih akan dihapus permanen (riwayat batch bulk tercatat di DB).",
      confirmLabel: "Ya, Hapus Massal",
      cancelLabel: "Batal",
      variant: "danger",
    });
    if (!ok) return;
    const res = await runMutation(
      {
        operation: "bulk_delete_entries",
        programId: detail.program.id,
        entryIds: Array.from(selectedEntryIds),
      },
      "Peserta Dihapus",
      `${selectedEntryIds.size} peserta berhasil dihapus.`
    );
    if (res.ok) {
      setSelectedEntryIds(new Set());
      await loadData(detail.program.id);
    }
  };

  const handleBulkRevokeConfirm = async () => {
    if (!detail || selectedEntryIds.size === 0 || !revokeReason.trim()) return;
    const res = await runMutation(
      {
        operation: "bulk_revoke_certificates",
        programId: detail.program.id,
        entryIds: Array.from(selectedEntryIds),
        reason: revokeReason.trim(),
      },
      "Sertifikat Massal Dicabut",
      "Sertifikat valid milik peserta terpilih berhasil dinonaktifkan."
    );
    if (res.ok) {
      setBulkRevokeOpen(false);
      setRevokeReason("");
      await loadData(detail.program.id);
    }
  };

  const handleSaveBulkBatch = async (payload: {
    batchId: string;
    notes: string;
    rows: Array<{
      id: string;
      fullName: string;
      jobLevel: string;
      soName: string;
      certificateNumber: string;
      certificateIssuedAt: string;
      certificateShowQr: boolean;
      trainerNotes: string;
    }>;
  }) => {
    if (!detail || !canEdit) return;
    const res = await runMutation(
      {
        operation: "update_bulk_batch",
        programId: detail.program.id,
        batchId: payload.batchId,
        notes: payload.notes,
        rows: payload.rows,
      },
      "Data Batch Bulk Diperbarui",
      "Perubahan data batch bulk & peserta terkait telah disimpan ke database."
    );
    if (res.ok) {
      setEditingBulkBatch(null);
      await loadData(detail.program.id);
    }
  };

  const handleDeleteBulkBatch = async (batch: ParticipantReportBulkBatch) => {
    if (!detail || !canEdit) return;
    const ok = await confirm({
      title: `Hapus Log Batch ${batch.batchCode}?`,
      message: "Hanya catatan riwayat batch bulk yang dihapus; data peserta di tabel utama tetap aman.",
      confirmLabel: "Hapus Log",
      cancelLabel: "Batal",
      variant: "warning",
    });
    if (!ok) return;
    const res = await runMutation(
      {
        operation: "delete_bulk_batch",
        programId: detail.program.id,
        batchId: batch.id,
      },
      "Log Batch Dihapus",
      `Catatan batch ${batch.batchCode} telah dihapus.`
    );
    if (res.ok) await loadData(detail.program.id);
  };

  const handleIssueCertificate = async (entry: ParticipantReportEntry) => {
    if (!detail || !canEdit) return;
    const res = await runMutation(
      {
        operation: "issue_certificate",
        programId: detail.program.id,
        entryId: entry.id,
      },
      "Sertifikat Diterbitkan",
      `Sertifikat resmi untuk ${entry.fullName} telah diterbitkan.`
    );
    if (res.ok) await loadData(detail.program.id);
  };

  const handleBulkIssuePassed = async () => {
    if (!detail || !canEdit || !liveComputation) return;
    const eligibleCount = liveEntries.filter(
      (e) => liveComputation.metricsByEntryId[e.id]?.passed && e.certificateStatus !== "valid"
    ).length;
    if (eligibleCount === 0) {
      notify({
        type: "info",
        title: "Tidak Ada Sertifikat Baru",
        message: "Semua peserta yang lulus (Done) sudah memiliki sertifikat aktif.",
        category: "Sertifikat Peserta",
      });
      return;
    }
    const ok = await confirm({
      title: `Terbitkan ${eligibleCount} Sertifikat Peserta?`,
      message: `Seluruh peserta berstatus Done (nilai ≥ ${detail.program.scoringConfig.passingGrade}) yang belum memiliki sertifikat aktif akan menerima nomor seri resmi otomatis.`,
      confirmLabel: "Terbitkan Massal",
      cancelLabel: "Batal",
      variant: "default",
    });
    if (!ok) return;
    const res = await runMutation(
      {
        operation: "issue_certificates_bulk",
        programId: detail.program.id,
        onlyPassed: true,
      },
      "Penerbitan Massal Selesai",
      `${eligibleCount} sertifikat peserta berhasil diterbitkan.`
    );
    if (res.ok) await loadData(detail.program.id);
  };

  const handleRevokeConfirm = async () => {
    if (!detail || !revokeModalEntry || !revokeReason.trim()) return;
    const res = await runMutation(
      {
        operation: "revoke_certificate",
        programId: detail.program.id,
        entryId: revokeModalEntry.id,
        reason: revokeReason.trim(),
      },
      "Sertifikat Dicabut",
      `Sertifikat atas nama ${revokeModalEntry.fullName} telah dinonaktifkan.`
    );
    if (res.ok) {
      setRevokeModalEntry(null);
      setRevokeReason("");
      await loadData(detail.program.id);
    }
  };

  const raportPreviewEntry = raportPreviewEntryId
    ? liveEntries.find((e) => e.id === raportPreviewEntryId) || null
    : null;
  const certPreviewEntry = certPreviewEntryId
    ? liveEntries.find((e) => e.id === certPreviewEntryId) || null
    : null;

  const kpi = liveComputation?.kpi || {
    totalParticipants: 0,
    highestScore: 0,
    lowestScore: 0,
    averageScore: 0,
    passedCount: 0,
    failedCount: 0,
    issuedCertCount: 0,
  };
  const cfg = detail?.program.scoringConfig;

  const showAtt = matrixView === "all" || matrixView === "attendance";
  const showPart = matrixView === "all" || matrixView === "participation";
  const showKnow = matrixView === "all" || matrixView === "knowledge";

  return (
    <div className="max-w-[1920px] mx-auto space-y-5">
      {/* Header Banner */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center shrink-0">
            <FileSpreadsheet className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900 tracking-tight">
                Sertifikat &amp; Rapor Peserta
              </h1>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                  canEdit
                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                    : "bg-slate-100 text-slate-700 border-slate-200"
                }`}
              >
                {canEdit
                  ? "Editor (Admin / Trainer)"
                  : isTrainee
                    ? "Viewer — Nilai Pribadi"
                    : "Viewer — Read Only (Head Admin)"}
              </span>
              {storageMode === "meta_fallback" && canEdit && (
                <span
                  title="Jalankan 14_participant_reports_and_certificates.sql di Supabase untuk migrasi ke tabel relasional khusus."
                  className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-amber-50 text-amber-800 border border-amber-200"
                >
                  Mode Penyimpanan Fallback
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-slate-600 mt-1">
              Monitoring nilai multi-program &amp; multi-sesi (Attendance, Participation, Knowledge Test), Lesson Plan per sesi, rapor PDF, dan sertifikat digital peserta.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            href="/certifications?tab=participants"
            className="px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Kembali ke Daftar Judul</span>
          </Link>
          <button
            type="button"
            disabled={loading || mutating}
            onClick={() => void loadData(selectedProgramId)}
            className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Muat Ulang</span>
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={() => {
                setProgramModalMode("create");
                setProgramModalOpen(true);
              }}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Program Baru</span>
            </button>
          )}
        </div>
      </div>

      {/* Program Selector Bar with Category Filter */}
      {programs.length > 0 && (() => {
        const progCategories = Array.from(
          new Set(programs.map((p) => p.category || "Umum").filter(Boolean))
        ).sort((a, b) => a.localeCompare(b));
        const visiblePrograms =
          programCategoryFilter === "all"
            ? programs
            : programs.filter((p) => (p.category || "Umum") === programCategoryFilter);
        return (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Pilih Program Pelatihan ({visiblePrograms.length}/{programs.length})
              </span>
              {progCategories.length > 0 && (
                <select
                  aria-label="Filter kategori program"
                  value={programCategoryFilter}
                  onChange={(e) => setProgramCategoryFilter(e.target.value)}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-700"
                >
                  <option value="all">Semua Kategori Program</option>
                  {progCategories.map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              )}
            </div>
            {canEdit && detail && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setProgramModalMode("edit");
                    setProgramModalOpen(true);
                  }}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1.5"
                >
                  <Settings2 className="w-3.5 h-3.5" />
                  <span>Pengaturan Program &amp; Bobot</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteProgram()}
                  className="px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-[11px] font-semibold text-rose-700 inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Hapus Program</span>
                </button>
              </div>
            )}
          </div>
          <div className="flex gap-2.5 overflow-x-auto pb-1">
            {visiblePrograms.map((p) => {
              const selected = p.id === selectedProgramId;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => void handleSelectProgram(p.id)}
                  className={`text-left shrink-0 min-w-[260px] max-w-[340px] rounded-xl border p-3 transition ${
                    selected
                      ? "bg-blue-50 border-blue-400 ring-1 ring-blue-300"
                      : "bg-slate-50/70 border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-bold text-blue-700">
                      {p.programCode || "PROGRAM"}
                    </span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600">
                      {p.sessionCount} Sesi
                    </span>
                  </div>
                  <div className="font-bold text-xs text-slate-900 mt-1 line-clamp-1">
                    {p.title}
                  </div>
                  <div className="flex items-center gap-2 text-[10px] text-slate-500 mt-1.5">
                    <span>{p.participantCount} Peserta</span>
                    <span>•</span>
                    <span className="text-emerald-700 font-semibold">{p.passedCount} Lulus</span>
                    <span>•</span>
                    <span>Avg {p.averageScore.toFixed(1)}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
        );
      })()}

      {/* Empty State */}
      {!loading && !detail && (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
            <FileSpreadsheet className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-bold text-slate-900">
              {isTrainee
                ? "Belum Ada Rapor Peserta yang Tertaut ke Akun Anda"
                : "Belum Ada Program Rapor & Sertifikat"}
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
              {isTrainee
                ? "Hubungi Admin atau Trainer untuk menautkan nama peserta Anda pada program pelatihan terkait."
                : "Buat program pelatihan baru dengan jumlah sesi dan bobot nilai fleksibel, atau muat template Leadership Training (7 sesi, 25 peserta)."}
            </p>
          </div>
          {canEdit && (
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setProgramModalMode("create");
                  setProgramModalOpen(true);
                }}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Buat Program Baru</span>
              </button>
              <button
                type="button"
                disabled={mutating}
                onClick={async () => {
                  const res = await runMutation(
                    { operation: "load_sample_program" },
                    "Template Dimuat",
                    "Program BLD-OPS-LP-003 (7 sesi, 25 peserta) berhasil dimuat."
                  );
                  if (res.ok) await loadData(res.detail?.program.id);
                }}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Muat Template BLD-OPS-LP-003 (7 Sesi)</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Active Program Content */}
      {detail && liveComputation && cfg && (
        <>
          {/* KPI Strip matching PDF 1 */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="bg-slate-900 text-white rounded-xl p-4">
              <div className="text-[11px] font-medium text-slate-300">Peserta</div>
              <div className="text-2xl font-bold tabular-nums mt-1">{kpi.totalParticipants}</div>
              <div className="text-[10px] text-slate-400 mt-0.5">{sortedSessions.length} Sesi aktif</div>
            </div>
            <div className="bg-emerald-700 text-white rounded-xl p-4">
              <div className="text-[11px] font-medium text-emerald-100">Nilai Tertinggi</div>
              <div className="text-2xl font-bold tabular-nums mt-1">{kpi.highestScore.toFixed(1)}</div>
              <div className="text-[10px] text-emerald-100/80 mt-0.5">Skala 0–100</div>
            </div>
            <div className="bg-rose-700 text-white rounded-xl p-4">
              <div className="text-[11px] font-medium text-rose-100">Nilai Terendah</div>
              <div className="text-2xl font-bold tabular-nums mt-1">{kpi.lowestScore.toFixed(1)}</div>
              <div className="text-[10px] text-rose-100/80 mt-0.5">Skala 0–100</div>
            </div>
            <div className="bg-blue-700 text-white rounded-xl p-4">
              <div className="text-[11px] font-medium text-blue-100">Rata-rata</div>
              <div className="text-2xl font-bold tabular-nums mt-1">{kpi.averageScore.toFixed(1)}</div>
              <div className="text-[10px] text-blue-100/80 mt-0.5">KKM: {cfg.passingGrade}</div>
            </div>
            <div className="bg-white border border-emerald-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold text-emerald-700">Lulus (Done)</div>
              <div className="text-2xl font-bold text-emerald-800 tabular-nums mt-1">{kpi.passedCount}</div>
              <div className="text-[10px] text-slate-500 mt-0.5">{kpi.issuedCertCount} sertifikat terbit</div>
            </div>
            <div className="bg-white border border-rose-200 rounded-xl p-4">
              <div className="text-[11px] font-semibold text-rose-700">Belum Lulus</div>
              <div className="text-2xl font-bold text-rose-800 tabular-nums mt-1">{kpi.failedCount}</div>
              <div className="text-[10px] text-slate-500 mt-0.5">Status Unfinished</div>
            </div>
          </div>

          {/* Tab Navigation */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-0.5">
            <div className="flex items-center gap-1 overflow-x-auto">
              {[
                { id: "matrix" as const, label: isTrainee ? "Rapor Nilai Saya" : "Monitoring Nilai & Sesi", icon: FileSpreadsheet },
                { id: "sessions" as const, label: `Lesson Plan & Sesi (${sortedSessions.length})`, icon: CalendarDays },
                { id: "certificates" as const, label: `Sertifikat & Rapor (${kpi.totalParticipants})`, icon: Award },
                ...(!isTrainee
                  ? [{ id: "bulk" as const, label: `Riwayat & Edit Bulk (${bulkBatches.length})`, icon: Database }]
                  : []),
              ].map((t) => {
                const Icon = t.icon;
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTab(t.id)}
                    className={`px-4 py-2.5 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 border-b-2 transition whitespace-nowrap ${
                      active
                        ? "border-blue-600 text-blue-700 bg-blue-50/40 rounded-t-xl"
                        : "border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50 rounded-t-xl"
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>

            {!isTrainee && (
              <div className="flex flex-wrap items-center gap-2 pb-1.5">
                <button
                  type="button"
                  onClick={() => handleExportCsv(false)}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export CSV</span>
                </button>
                {canEdit && (
                  <>
                    <button
                      type="button"
                      onClick={handleDownloadCsvTemplate}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Template Bulk CSV</span>
                    </button>
                    <input
                      ref={csvFileInputRef}
                      type="file"
                      accept=".csv,text/csv"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleCsvImportFile(f);
                        e.target.value = "";
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => csvFileInputRef.current?.click()}
                      className="px-3 py-1.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Impor Bulk CSV</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingEntry(null);
                        setEntryModalOpen(true);
                      }}
                      className="px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Tambah Peserta</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          {/* ======================== TAB 1: MATRIX / TRAINEE VIEW ======================== */}
          {activeTab === "matrix" && (
            <div className="space-y-4">
              {isTrainee ? (
                /* Clean Personal Read-Only Rapor Card for Trainee */
                <div className="space-y-4">
                  {liveEntries.map((entry) => {
                    const m = liveComputation.metricsByEntryId[entry.id];
                    if (!m) return null;
                    return (
                      <div key={entry.id} className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5">
                        <div className="flex flex-wrap items-start justify-between gap-4">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <h2 className="text-lg font-bold text-slate-900">{entry.fullName}</h2>
                              <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${getCategoryBadgeClass(m.category)}`}>
                                {m.category}
                              </span>
                              <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${getPassStatusBadgeClass(m.status)}`}>
                                {m.status}
                              </span>
                            </div>
                            <p className="text-xs text-slate-500 mt-1">
                              {entry.jobLevel || "-"} • SO {entry.soName || "-"} • Program: {detail.program.subtitle || detail.program.title}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setRaportPreviewEntryId(entry.id)}
                              className="px-3.5 py-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold inline-flex items-center gap-1.5"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              <span>Lihat &amp; Unduh Rapor PDF</span>
                            </button>
                            {entry.certificateStatus !== "not_issued" && (
                              <button
                                type="button"
                                onClick={() => setCertPreviewEntryId(entry.id)}
                                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                              >
                                <Award className="w-3.5 h-3.5" />
                                <span>Lihat &amp; Unduh Sertifikat</span>
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
                            <div className="font-bold text-emerald-800">{cfg.attendance.label} ({cfg.attendance.weight}%)</div>
                            <div className="text-xl font-bold text-emerald-900 mt-1">{m.attendance.averageScore.toFixed(1)}</div>
                          </div>
                          <div className="rounded-xl bg-amber-50 border border-amber-200 p-3">
                            <div className="font-bold text-amber-800">{cfg.participation.label} ({cfg.participation.weight}%)</div>
                            <div className="text-xl font-bold text-amber-900 mt-1">{m.participation.averageScore.toFixed(1)}</div>
                          </div>
                          <div className="rounded-xl bg-blue-50 border border-blue-200 p-3">
                            <div className="font-bold text-blue-800">{cfg.knowledge.label} ({cfg.knowledge.weight}%)</div>
                            <div className="text-xl font-bold text-blue-900 mt-1">{m.knowledge.averageScore.toFixed(1)}</div>
                          </div>
                          <div className="rounded-xl bg-slate-900 text-white p-3">
                            <div className="font-semibold text-slate-300">FINAL SCORE</div>
                            <div className="text-xl font-bold mt-1">{m.finalScore.toFixed(1)}</div>
                          </div>
                        </div>

                        <div className="overflow-x-auto rounded-xl border border-slate-200">
                          <table className="w-full text-xs border-collapse">
                            <thead>
                              <tr className="bg-slate-100">
                                <th className="px-3 py-2 text-left border-b border-r border-slate-200">Sesi</th>
                                <th className="px-3 py-2 text-left border-b border-r border-slate-200">Tanggal &amp; Topik</th>
                                <th className="px-3 py-2 text-center bg-emerald-100 border-b border-r border-emerald-200 text-emerald-900 whitespace-nowrap">
                                  {cfg.attendance.label} (Real)
                                </th>
                                <th className="px-3 py-2 text-center bg-amber-100 border-b border-r border-amber-200 text-amber-900 whitespace-nowrap">
                                  {cfg.participation.label} (Real)
                                </th>
                                <th className="px-3 py-2 text-center bg-blue-100 border-b border-blue-200 text-blue-900 whitespace-nowrap">
                                  {cfg.knowledge.label} (Real)
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {sortedSessions.map((s, idx) => {
                                const a = m.attendance.cells[idx];
                                const b = m.participation.cells[idx];
                                const c = m.knowledge.cells[idx];
                                return (
                                  <tr key={s.id} className={idx % 2 === 1 ? "bg-slate-50/70" : "bg-white"}>
                                    <td className="px-3 py-2 border-b border-r border-slate-200 font-semibold whitespace-nowrap">{s.sessionLabel}</td>
                                    <td className="px-3 py-2 border-b border-r border-slate-200">
                                      <div className="font-medium text-slate-800">{s.topicTitle}</div>
                                      <div className="text-[10px] text-slate-500">{formatShortSessionDateId(s.sessionDate)}</div>
                                    </td>
                                    <td className={`px-3 py-2 text-center border-b border-r border-slate-200 tabular-nums ${(a?.reality ?? 0) === 0 ? "bg-rose-50 text-rose-700 font-semibold" : ""}`}>
                                      {a?.reality ?? 0}
                                    </td>
                                    <td className={`px-3 py-2 text-center border-b border-r border-slate-200 tabular-nums ${(b?.reality ?? 0) === 0 ? "bg-rose-50 text-rose-700 font-semibold" : ""}`}>
                                      {b?.reality ?? 0}
                                    </td>
                                    <td className={`px-3 py-2 text-center border-b border-slate-200 tabular-nums ${(c?.reality ?? 0) === 0 ? "bg-rose-50 text-rose-700 font-semibold" : ""}`}>
                                      {c?.reality ?? 0}
                                    </td>
                                  </tr>
                                );
                              })}
                              <tr className="bg-slate-100 font-bold">
                                <td colSpan={2} className="px-3 py-2.5 border-r border-slate-300 text-slate-900">
                                  AVERAGE ({sortedSessions.length} sesi)
                                </td>
                                <td className="px-3 py-2.5 border-r border-slate-300 text-center tabular-nums text-emerald-900">
                                  {m.attendance.averageReality.toFixed(1)}
                                </td>
                                <td className="px-3 py-2.5 border-r border-slate-300 text-center tabular-nums text-amber-900">
                                  {m.participation.averageReality.toFixed(1)}
                                </td>
                                <td className="px-3 py-2.5 text-center tabular-nums text-blue-900">
                                  {m.knowledge.averageReality.toFixed(1)}
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                /* Full Enterprise Score Monitoring Matrix (Admin/Trainer Editor & Head Admin Viewer) */
                <>
                  {/* Filter & View Bar */}
                  <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[
                        { id: "all" as const, label: "Semua (A+B+C)" },
                        { id: "attendance" as const, label: `${cfg.attendance.label} (${cfg.attendance.weight}%)` },
                        { id: "participation" as const, label: `${cfg.participation.label} (${cfg.participation.weight}%)` },
                        { id: "knowledge" as const, label: `${cfg.knowledge.label} (${cfg.knowledge.weight}%)` },
                        { id: "summary" as const, label: "Ringkasan Saja" },
                      ].map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => setMatrixView(v.id)}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold border transition ${
                            matrixView === v.id
                              ? "bg-slate-900 text-white border-slate-900"
                              : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                          }`}
                        >
                          {v.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Cari nama, job level, SO..."
                          className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs w-48 sm:w-56"
                        />
                      </div>
                      <select
                        value={soFilter}
                        onChange={(e) => setSoFilter(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                      >
                        <option value="all">Semua SO</option>
                        {uniqueSoOptions.map((so) => (
                          <option key={so} value={so}>{so}</option>
                        ))}
                      </select>
                      <select
                        value={categoryFilter}
                        onChange={(e) => setCategoryFilter(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                      >
                        <option value="all">Semua Kategori</option>
                        {["Excellence", "Good", "Sufficient", "Below Average", "Poor"].map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                      <select
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value as "all" | "Done" | "Unfinished")}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                      >
                        <option value="all">Semua Status</option>
                        <option value="Done">Done (Lulus)</option>
                        <option value="Unfinished">Unfinished (Belum Lulus)</option>
                      </select>
                    </div>
                  </div>

                  {/* Dirty Changes Save Bar (Editor only) */}
                  {canEdit && dirtyCount > 0 && (
                    <div className="bg-amber-50 border border-amber-300 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                      <div className="text-xs font-semibold text-amber-900">
                        Ada <strong>{dirtyCount}</strong> sel sesi nilai yang diubah dan belum disimpan ke server. Skor akhir &amp; KPI dihitung langsung sebagai pratinjau.
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setDirtyScores({})}
                          className="px-3 py-1.5 rounded-lg border border-amber-300 bg-white hover:bg-amber-100 text-xs font-semibold text-amber-900 inline-flex items-center gap-1"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Reset</span>
                        </button>
                        <button
                          type="button"
                          disabled={mutating}
                          onClick={() => void handleSaveDirtyScores()}
                          className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm"
                        >
                          {mutating ? (
                            <ActionLoading inline tone="dark" label="Menyimpan..." />
                          ) : (
                            <>
                              <Save className="w-3.5 h-3.5" />
                              <span>Simpan Nilai</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Sticky Selection & Quick Select by Category Bar */}
                  <div className="bg-white rounded-2xl border border-slate-200 p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="font-bold text-slate-600 mr-1">Seleksi Cepat:</span>
                      <button
                        type="button"
                        onClick={toggleSelectAllFiltered}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 font-semibold text-slate-700 inline-flex items-center gap-1"
                      >
                        <CheckSquare className="w-3 h-3" />
                        <span>Pilih Semua ({filteredEntries.length})</span>
                      </button>
                      {(["Excellence", "Good", "Sufficient", "Below Average", "Poor"] as ParticipantReportCategory[]).map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => selectByCategory(cat)}
                          className={`px-2.5 py-1 rounded-lg border font-semibold transition ${getCategoryBadgeClass(cat)}`}
                        >
                          {cat}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={selectPassedEntries}
                        className="px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-semibold"
                      >
                        Lulus (Done)
                      </button>
                      <button
                        type="button"
                        onClick={selectNotIssuedEntries}
                        className="px-2.5 py-1 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 font-semibold"
                      >
                        Belum Terbit
                      </button>
                      {selectedEntryIds.size > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedEntryIds(new Set())}
                          className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-600 font-semibold"
                        >
                          Bersihkan ({selectedEntryIds.size})
                        </button>
                      )}
                    </div>

                    {selectedEntryIds.size > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="px-2.5 py-1 rounded-full bg-blue-600 text-white text-[11px] font-bold">
                          {selectedEntryIds.size} dipilih
                        </span>
                        <button
                          type="button"
                          onClick={() => handleExportCsv(true)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1"
                        >
                          <Download className="w-3 h-3" />
                          <span>CSV</span>
                        </button>
                        {canEdit && (
                          <>
                            <button
                              type="button"
                              onClick={() => setBulkEditModalOpen(true)}
                              className="px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[11px] font-semibold text-blue-700 inline-flex items-center gap-1"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>Edit Massal</span>
                            </button>
                            <button
                              type="button"
                              disabled={mutating}
                              onClick={() => void handleBulkIssueSelected()}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                            >
                              <Award className="w-3 h-3" />
                              <span>Terbitkan</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRevokeReason("");
                                setBulkRevokeOpen(true);
                              }}
                              className="px-2.5 py-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-[11px] font-semibold text-amber-800"
                            >
                              Cabut
                            </button>
                            <button
                              type="button"
                              disabled={mutating}
                              onClick={() => void handleBulkDeleteSelected()}
                              className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-[11px] font-semibold text-rose-700 inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Hapus</span>
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Matrix Table */}
                  <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
                    <div className="overflow-x-auto max-h-[70vh] bg-white">
                      <table className="w-full text-[11px] border-separate border-spacing-0 bg-white">
                        <thead className="sticky top-0 z-20">
                          {/* Row 1: Group Headers */}
                          <tr>
                            <th rowSpan={3} className="sticky left-0 z-30 bg-slate-900 text-white px-1 py-2 border-r border-b border-slate-700 w-[36px] min-w-[36px] max-w-[36px] text-center">
                              <button
                                type="button"
                                aria-label="Pilih semua peserta"
                                onClick={toggleSelectAllFiltered}
                                className="inline-flex items-center justify-center"
                              >
                                {filteredEntries.length > 0 && filteredEntries.every((e) => selectedEntryIds.has(e.id)) ? (
                                  <CheckSquare className="w-3.5 h-3.5 text-emerald-400" />
                                ) : (
                                  <Square className="w-3.5 h-3.5 text-slate-400" />
                                )}
                              </button>
                            </th>
                            <th rowSpan={3} className="sticky left-[36px] z-30 bg-slate-900 text-white px-1 py-2 border-r border-b border-slate-700 w-[36px] min-w-[36px] max-w-[36px] text-center">No.</th>
                            <th rowSpan={3} className="sticky left-[72px] z-30 bg-slate-900 text-white px-3 py-2 border-r border-b border-slate-700 w-[190px] min-w-[190px] text-left shadow-[3px_0_6px_-2px_rgba(15,23,42,0.28)]">Full Name</th>
                            <th rowSpan={3} className="bg-slate-800 text-white px-2.5 py-2 border-r border-b border-slate-700 min-w-[125px] text-left">Job Level</th>
                            <th rowSpan={3} className="bg-slate-800 text-white px-2.5 py-2 border-r border-b border-slate-700 min-w-[80px] text-center">SO</th>

                            {showAtt && (
                              <th colSpan={sortedSessions.length * 2 + 1} className="bg-emerald-100 text-emerald-900 px-2 py-1.5 border-r border-b border-emerald-300 font-bold text-center whitespace-nowrap">
                                {cfg.attendance.label} ({cfg.attendance.weight}%, Target {cfg.attendance.target})
                              </th>
                            )}
                            {showPart && (
                              <th colSpan={sortedSessions.length * 2 + 1} className="bg-amber-100 text-amber-900 px-2 py-1.5 border-r border-b border-amber-300 font-bold text-center whitespace-nowrap">
                                {cfg.participation.label} ({cfg.participation.weight}%, Target {cfg.participation.target})
                              </th>
                            )}
                            {showKnow && (
                              <th colSpan={sortedSessions.length * 2 + 1} className="bg-blue-100 text-blue-900 px-2 py-1.5 border-r border-b border-blue-300 font-bold text-center whitespace-nowrap">
                                {cfg.knowledge.label} ({cfg.knowledge.weight}%, Target {cfg.knowledge.target})
                              </th>
                            )}

                            {matrixView === "summary" && (
                              <>
                                <th rowSpan={3} className="bg-emerald-100 text-emerald-900 px-2.5 py-2 border-r border-b border-emerald-300 text-center">Avg A ({cfg.attendance.weight}%)</th>
                                <th rowSpan={3} className="bg-amber-100 text-amber-900 px-2.5 py-2 border-r border-b border-amber-300 text-center">Avg B ({cfg.participation.weight}%)</th>
                                <th rowSpan={3} className="bg-blue-100 text-blue-900 px-2.5 py-2 border-r border-b border-blue-300 text-center">Avg C ({cfg.knowledge.weight}%)</th>
                              </>
                            )}

                            <th rowSpan={3} className="bg-slate-900 text-white px-2.5 py-2 border-r border-b border-slate-700 min-w-[78px] text-center">FINAL SCORE<br /><span className="font-normal text-[10px] text-slate-300">(A+B+C)</span></th>
                            <th rowSpan={3} className="bg-slate-800 text-white px-2.5 py-2 border-r border-b border-slate-700 min-w-[100px] text-center">Category</th>
                            <th rowSpan={3} className="bg-slate-800 text-white px-2.5 py-2 border-r border-b border-slate-700 min-w-[86px] text-center">Status</th>
                            <th rowSpan={3} className="bg-slate-800 text-white px-2.5 py-2 border-b border-slate-700 min-w-[140px] text-center">Rapor / Cert</th>
                          </tr>

                          {/* Row 2: Session Labels */}
                          <tr>
                            {showAtt && (
                              <>
                                {sortedSessions.map((s) => (
                                  <th key={`a-s-${s.id}`} colSpan={2} title={s.topicTitle} className="bg-emerald-50 text-emerald-900 px-1.5 py-1 border-r border-b border-emerald-200 whitespace-nowrap font-semibold">
                                    {s.sessionLabel}
                                    {s.sessionDate && <div className="text-[9px] font-normal text-emerald-700">{formatShortSessionDateId(s.sessionDate)}</div>}
                                  </th>
                                ))}
                                <th rowSpan={2} className="bg-emerald-200 text-emerald-950 px-2 py-1 border-r border-b border-emerald-300 font-bold whitespace-nowrap">Average</th>
                              </>
                            )}
                            {showPart && (
                              <>
                                {sortedSessions.map((s) => (
                                  <th key={`b-s-${s.id}`} colSpan={2} title={s.topicTitle} className="bg-amber-50 text-amber-900 px-1.5 py-1 border-r border-b border-amber-200 whitespace-nowrap font-semibold">
                                    {s.sessionLabel}
                                    {s.sessionDate && <div className="text-[9px] font-normal text-amber-700">{formatShortSessionDateId(s.sessionDate)}</div>}
                                  </th>
                                ))}
                                <th rowSpan={2} className="bg-amber-200 text-amber-950 px-2 py-1 border-r border-b border-amber-300 font-bold whitespace-nowrap">Average</th>
                              </>
                            )}
                            {showKnow && (
                              <>
                                {sortedSessions.map((s) => (
                                  <th key={`c-s-${s.id}`} colSpan={2} title={s.topicTitle} className="bg-blue-50 text-blue-900 px-1.5 py-1 border-r border-b border-blue-200 whitespace-nowrap font-semibold">
                                    {s.sessionLabel}
                                    {s.sessionDate && <div className="text-[9px] font-normal text-blue-700">{formatShortSessionDateId(s.sessionDate)}</div>}
                                  </th>
                                ))}
                                <th rowSpan={2} className="bg-blue-200 text-blue-950 px-2 py-1 border-r border-b border-blue-300 font-bold whitespace-nowrap">Average</th>
                              </>
                            )}
                          </tr>

                          {/* Row 3: Reality / Score */}
                          <tr>
                            {showAtt &&
                              sortedSessions.map((s) => (
                                <React.Fragment key={`a-rs-${s.id}`}>
                                  <th className="bg-emerald-50 text-emerald-800 px-1 py-1 border-r border-b border-emerald-200 min-w-[46px] font-medium">Reality</th>
                                  <th className="bg-emerald-50 text-emerald-800 px-1 py-1 border-r border-b border-emerald-200 min-w-[40px] font-medium">Score</th>
                                </React.Fragment>
                              ))}
                            {showPart &&
                              sortedSessions.map((s) => (
                                <React.Fragment key={`b-rs-${s.id}`}>
                                  <th className="bg-amber-50 text-amber-800 px-1 py-1 border-r border-b border-amber-200 min-w-[46px] font-medium">Reality</th>
                                  <th className="bg-amber-50 text-amber-800 px-1 py-1 border-r border-b border-amber-200 min-w-[40px] font-medium">Score</th>
                                </React.Fragment>
                              ))}
                            {showKnow &&
                              sortedSessions.map((s) => (
                                <React.Fragment key={`c-rs-${s.id}`}>
                                  <th className="bg-blue-50 text-blue-800 px-1 py-1 border-r border-b border-blue-200 min-w-[46px] font-medium">Reality</th>
                                  <th className="bg-blue-50 text-blue-800 px-1 py-1 border-r border-b border-blue-200 min-w-[40px] font-medium">Score</th>
                                </React.Fragment>
                              ))}
                          </tr>
                        </thead>
                        <tbody>
                          {filteredEntries.map((entry, idx) => {
                            const m = liveComputation.metricsByEntryId[entry.id];
                            if (!m) return null;
                            const renderGroupCells = (
                              compKey: ScoreComponentKey,
                              avgBg: string
                            ) => {
                              const comp = m[compKey];
                              return (
                                <>
                                  {sortedSessions.map((s, sIdx) => {
                                    const cell = comp.cells[sIdx];
                                    const realVal = cell?.reality;
                                    const isZero = realVal === null || realVal === 0;
                                    const isDirtyCell =
                                      dirtyScores[entry.id]?.[s.id]?.[compKey] !== undefined;
                                    return (
                                      <React.Fragment key={`${entry.id}-${s.id}-${compKey}`}>
                                        <td
                                          className={`border-r border-b border-slate-200 text-center p-0 ${
                                            isDirtyCell
                                              ? "bg-yellow-50 ring-1 ring-inset ring-amber-400"
                                              : isZero
                                                ? "bg-rose-50 text-rose-700"
                                                : "bg-white"
                                          }`}
                                        >
                                          {canEdit ? (
                                            <input
                                              type="number"
                                              min={0}
                                              max={100}
                                              step="1"
                                              aria-label={`${entry.fullName} ${compKey} ${s.sessionLabel}`}
                                              value={realVal === null || realVal === undefined ? "" : realVal}
                                              onChange={(ev) =>
                                                handleCellChange(entry.id, s.id, compKey, ev.target.value)
                                              }
                                              className={`w-11 h-7 text-center text-[11px] tabular-nums bg-transparent outline-none focus:bg-blue-50 focus:ring-1 focus:ring-blue-500 ${
                                                isZero ? "text-rose-700 font-semibold" : "text-slate-800"
                                              }`}
                                            />
                                          ) : (
                                            <span className={`inline-block px-1 py-1.5 tabular-nums ${isZero ? "font-semibold" : ""}`}>
                                              {realVal ?? 0}
                                            </span>
                                          )}
                                        </td>
                                        <td className="border-r border-b border-slate-200 text-center px-1 py-1.5 tabular-nums text-slate-600 bg-slate-50">
                                          {(cell?.score ?? 0).toFixed(1)}
                                        </td>
                                      </React.Fragment>
                                    );
                                  })}
                                  <td className={`border-r border-b border-slate-300 text-center px-2 py-1.5 font-bold tabular-nums ${avgBg}`}>
                                    {comp.averageScore.toFixed(1)}
                                  </td>
                                </>
                              );
                            };

                            const isSelected = selectedEntryIds.has(entry.id);
                            const solidRowBg = isSelected
                              ? "bg-blue-50"
                              : idx % 2 === 1
                                ? "bg-slate-50 group-hover:bg-blue-50"
                                : "bg-white group-hover:bg-blue-50";
                            return (
                              <tr key={entry.id} className={`group ${solidRowBg}`}>
                                <td className={`sticky left-0 z-10 ${solidRowBg} border-r border-b border-slate-200 text-center px-1 py-1.5 w-[36px] min-w-[36px] max-w-[36px]`}>
                                  <input
                                    type="checkbox"
                                    aria-label={`Pilih ${entry.fullName}`}
                                    checked={isSelected}
                                    onChange={() => toggleSelectEntry(entry.id)}
                                    className="w-3.5 h-3.5 rounded border-slate-300 text-blue-600 cursor-pointer"
                                  />
                                </td>
                                <td className={`sticky left-[36px] z-10 ${solidRowBg} border-r border-b border-slate-200 text-center px-1 py-1.5 w-[36px] min-w-[36px] max-w-[36px] text-slate-500 font-medium`}>
                                  {idx + 1}
                                </td>
                                <td className={`sticky left-[72px] z-10 ${solidRowBg} border-r border-b border-slate-200 px-3 py-1.5 w-[190px] min-w-[190px] font-semibold text-slate-900 whitespace-nowrap shadow-[3px_0_6px_-2px_rgba(15,23,42,0.12)]`}>
                                  {entry.fullName}
                                  {entry.userId && (
                                    <span title="Tertaut ke akun LMS Trainee" className="ml-1.5 inline-block w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                  )}
                                </td>
                                <td className={`${solidRowBg} border-r border-b border-slate-200 px-2.5 py-1.5 text-slate-600 whitespace-nowrap`}>
                                  {entry.jobLevel || "-"}
                                </td>
                                <td className={`${solidRowBg} border-r border-b border-slate-200 px-2.5 py-1.5 text-center text-slate-700 whitespace-nowrap`}>
                                  {entry.soName || "-"}
                                </td>

                                {showAtt && renderGroupCells("attendance", "bg-emerald-50 text-emerald-900")}
                                {showPart && renderGroupCells("participation", "bg-amber-50 text-amber-900")}
                                {showKnow && renderGroupCells("knowledge", "bg-blue-50 text-blue-900")}

                                {matrixView === "summary" && (
                                  <>
                                    <td className="border-r border-b border-slate-200 text-center px-2 py-1.5 font-semibold tabular-nums bg-emerald-50 text-emerald-900">
                                      {m.attendance.averageScore.toFixed(1)}
                                    </td>
                                    <td className="border-r border-b border-slate-200 text-center px-2 py-1.5 font-semibold tabular-nums bg-amber-50 text-amber-900">
                                      {m.participation.averageScore.toFixed(1)}
                                    </td>
                                    <td className="border-r border-b border-slate-200 text-center px-2 py-1.5 font-semibold tabular-nums bg-blue-50 text-blue-900">
                                      {m.knowledge.averageScore.toFixed(1)}
                                    </td>
                                  </>
                                )}

                                <td className="border-r border-b border-slate-200 text-center px-2 py-1.5 font-bold tabular-nums text-slate-900 bg-slate-100">
                                  {m.finalScore.toFixed(1)}
                                </td>
                                <td className="border-r border-b border-slate-200 text-center px-2 py-1.5 whitespace-nowrap">
                                  <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${getCategoryBadgeClass(m.category)}`}>
                                    {m.category}
                                  </span>
                                </td>
                                <td className="border-r border-b border-slate-200 text-center px-2 py-1.5 whitespace-nowrap">
                                  <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${getPassStatusBadgeClass(m.status)}`}>
                                    {m.status}
                                  </span>
                                </td>
                                <td className="border-b border-slate-200 px-2 py-1 text-center whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      title="Preview & Unduh Rapor PDF"
                                      onClick={() => setRaportPreviewEntryId(entry.id)}
                                      className="p-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700"
                                    >
                                      <FileText className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      title="Preview & Unduh Sertifikat PDF"
                                      onClick={() => setCertPreviewEntryId(entry.id)}
                                      className="p-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700"
                                    >
                                      <Award className="w-3.5 h-3.5" />
                                    </button>
                                    {canEdit && (
                                      <>
                                        <button
                                          type="button"
                                          title="Edit Data Peserta"
                                          onClick={() => {
                                            setEditingEntry(entry);
                                            setEntryModalOpen(true);
                                          }}
                                          className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600"
                                        >
                                          <Pencil className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          title="Hapus Peserta"
                                          onClick={() => void handleDeleteEntry(entry)}
                                          className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                          {filteredEntries.length === 0 && (
                            <tr>
                              <td
                                colSpan={10 + sortedSessions.length * 6}
                                className="px-6 py-10 text-center text-slate-500"
                              >
                                Tidak ada data peserta yang cocok dengan filter pencarian.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* ======================== TAB 2: LESSON PLAN & SESSIONS ======================== */}
          {activeTab === "sessions" && (
            <div className="space-y-4">
              {/* Lesson Plan Overview Card */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-blue-700">
                        Lesson Plan Pelatihan Karyawan
                      </div>
                      {detail.program.sourceType === "module" && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                          Sinkron Otomatis: Modul
                        </span>
                      )}
                      {detail.program.sourceType === "future_leader" && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                          Sinkron Otomatis: Megavision Future Leader
                        </span>
                      )}
                    </div>
                    <h2 className="text-lg font-bold text-slate-900 mt-0.5">
                      {detail.program.subtitle || detail.program.title}
                    </h2>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSession(null);
                        setSessionModalOpen(true);
                      }}
                      className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Tambah Sesi</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-slate-50 rounded-xl border border-slate-200 p-4">
                  <div><span className="text-slate-500">Kode:</span> <strong className="font-mono text-slate-900">{detail.program.programCode || "-"}</strong></div>
                  <div><span className="text-slate-500">Departemen Target:</span> <strong className="text-slate-900">{detail.program.targetDepartment}</strong></div>
                  <div><span className="text-slate-500">Status:</span> <strong className="text-emerald-700">{detail.program.status}</strong></div>
                  <div><span className="text-slate-500">Kategori:</span> <strong className="text-slate-900">{detail.program.category}</strong></div>
                  <div><span className="text-slate-500">Total Durasi:</span> <strong className="text-slate-900">{detail.program.totalDurationLabel || "Tidak disertakan"}</strong></div>
                  <div><span className="text-slate-500">Jumlah Sesi:</span> <strong className="text-slate-900">{sortedSessions.length} Sesi</strong></div>
                </div>

                {detail.program.learningObjectives.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-bold text-slate-800">Tujuan Pembelajaran (Learning Objectives)</div>
                    <ol className="list-decimal list-inside text-xs text-slate-700 space-y-1">
                      {detail.program.learningObjectives.map((obj, idx) => (
                        <li key={idx}>{obj}</li>
                      ))}
                    </ol>
                  </div>
                )}
              </div>

              {/* Rundown Table Grouped by Phase */}
              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-900 text-white text-left">
                        <th className="px-3 py-2.5 border-r border-slate-700 whitespace-nowrap">Sesi &amp; Waktu</th>
                        <th className="px-3 py-2.5 border-r border-slate-700 whitespace-nowrap">Durasi</th>
                        <th className="px-3 py-2.5 border-r border-slate-700 min-w-[230px]">Topik / Sub-Materi &amp; Tugas</th>
                        <th className="px-3 py-2.5 border-r border-slate-700 min-w-[200px]">Detail Aktivitas</th>
                        <th className="px-3 py-2.5 border-r border-slate-700 min-w-[150px]">Metode</th>
                        <th className="px-3 py-2.5 border-r border-slate-700 min-w-[140px]">Media / Alat</th>
                        <th className="px-3 py-2.5 border-r border-slate-700 min-w-[140px]">Evaluasi</th>
                        {canEdit && <th className="px-3 py-2.5 text-center whitespace-nowrap">Aksi</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {groupedSessionsByPhase.map((grp) => (
                        <React.Fragment key={grp.phase}>
                          <tr className="bg-slate-100">
                            <td colSpan={canEdit ? 8 : 7} className="px-3 py-2 font-bold text-slate-900 border-b border-slate-200 uppercase text-[11px] tracking-wide">
                              {grp.phase}
                            </td>
                          </tr>
                          {grp.sessions.map((s) => (
                            <tr key={s.id} className="border-b border-slate-200 hover:bg-slate-50/70 align-top">
                              <td className="px-3 py-3 border-r border-slate-200 whitespace-nowrap">
                                <div className="font-bold text-blue-700">{s.sessionLabel}</div>
                                <div className="text-[11px] text-slate-600">{formatShortSessionDateId(s.sessionDate) || "-"}</div>
                                {s.timeRange && <div className="text-[10px] text-slate-400 font-mono">{s.timeRange}</div>}
                              </td>
                              <td className="px-3 py-3 border-r border-slate-200 whitespace-nowrap text-slate-700">
                                <div>{s.durationMinutes} mnt</div>
                                {s.taskDurationMinutes ? (
                                  <div className="text-[10px] text-slate-500">+{s.taskDurationMinutes} mnt tugas</div>
                                ) : null}
                              </td>
                              <td className="px-3 py-3 border-r border-slate-200 space-y-1.5">
                                <div className="font-bold text-slate-900">{s.topicTitle}</div>
                                {s.speakerName && (
                                  <div className="text-[11px] text-slate-500">Pemateri: {s.speakerName}</div>
                                )}
                                {s.taskTitle && (
                                  <div className="text-[11px] text-blue-800 bg-blue-50 border border-blue-100 rounded-lg px-2 py-1">
                                    {s.taskTitle}
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-3 border-r border-slate-200 text-slate-700 leading-relaxed">
                                {s.detailActivity || "-"}
                              </td>
                              <td className="px-3 py-3 border-r border-slate-200 text-slate-600">
                                {s.learningMethod || "-"}
                              </td>
                              <td className="px-3 py-3 border-r border-slate-200 text-slate-600">
                                {s.mediaTools || "-"}
                              </td>
                              <td className="px-3 py-3 border-r border-slate-200 text-slate-600">
                                {s.evaluationType || "-"}
                              </td>
                              {canEdit && (
                                <td className="px-3 py-3 text-center whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      title="Edit Sesi"
                                      onClick={() => {
                                        setEditingSession(s);
                                        setSessionModalOpen(true);
                                      }}
                                      className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      title="Hapus Sesi"
                                      onClick={() => void handleDeleteSession(s)}
                                      className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </td>
                              )}
                            </tr>
                          ))}
                        </React.Fragment>
                      ))}
                      {sortedSessions.length === 0 && (
                        <tr>
                          <td colSpan={canEdit ? 8 : 7} className="px-6 py-10 text-center text-slate-500">
                            Belum ada sesi pada program ini. Tambahkan sesi untuk membentuk kolom penilaian matriks.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ======================== TAB 3: CERTIFICATES & RAPOR ======================== */}
          {activeTab === "certificates" && (
            <div className="space-y-4">
              {/* Filter & Category Selection Bar */}
              <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Cari nama, no. seri, SO..."
                        className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs w-48 sm:w-56"
                      />
                    </div>
                    <select
                      value={soFilter}
                      onChange={(e) => setSoFilter(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                    >
                      <option value="all">Semua SO</option>
                      {uniqueSoOptions.map((so) => (
                        <option key={so} value={so}>{so}</option>
                      ))}
                    </select>
                    <select
                      value={categoryFilter}
                      onChange={(e) => setCategoryFilter(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                    >
                      <option value="all">Semua Kategori</option>
                      {["Excellence", "Good", "Sufficient", "Below Average", "Poor"].map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                    <select
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value as "all" | "Done" | "Unfinished")}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs"
                    >
                      <option value="all">Semua Status</option>
                      <option value="Done">Done (Lulus)</option>
                      <option value="Unfinished">Unfinished (Belum Lulus)</option>
                    </select>
                  </div>

                  {canEdit && (
                    <button
                      type="button"
                      disabled={mutating}
                      onClick={() => void handleBulkIssuePassed()}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm shrink-0"
                    >
                      <Award className="w-3.5 h-3.5" />
                      <span>Terbitkan Massal (Semua Lulus)</span>
                    </button>
                  )}
                </div>

                {!isTrainee && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-slate-600 mr-1">Seleksi Cepat:</span>
                      <button
                        type="button"
                        onClick={toggleSelectAllFiltered}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 font-semibold text-slate-700"
                      >
                        Semua Tampil ({filteredEntries.length})
                      </button>
                      {(["Excellence", "Good", "Sufficient", "Below Average", "Poor"] as ParticipantReportCategory[]).map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => selectByCategory(cat)}
                          className={`px-2.5 py-1 rounded-lg border font-semibold ${getCategoryBadgeClass(cat)}`}
                        >
                          {cat}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={selectPassedEntries}
                        className="px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 font-semibold"
                      >
                        Lulus
                      </button>
                      <button
                        type="button"
                        onClick={selectNotIssuedEntries}
                        className="px-2.5 py-1 rounded-lg border border-amber-200 bg-amber-50 text-amber-800 font-semibold"
                      >
                        Belum Terbit
                      </button>
                      {selectedEntryIds.size > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedEntryIds(new Set())}
                          className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-slate-600 font-semibold"
                        >
                          Reset ({selectedEntryIds.size})
                        </button>
                      )}
                    </div>

                    {selectedEntryIds.size > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="px-2.5 py-1 rounded-full bg-blue-600 text-white font-bold">
                          {selectedEntryIds.size} dipilih
                        </span>
                        <button
                          type="button"
                          onClick={() => handleExportCsv(true)}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 font-semibold text-slate-700"
                        >
                          Export CSV
                        </button>
                        {canEdit && (
                          <>
                            <button
                              type="button"
                              onClick={() => setBulkEditModalOpen(true)}
                              className="px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 font-semibold text-blue-700"
                            >
                              Edit Massal
                            </button>
                            <button
                              type="button"
                              disabled={mutating}
                              onClick={() => void handleBulkIssueSelected()}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                            >
                              Terbitkan
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRevokeReason("");
                                setBulkRevokeOpen(true);
                              }}
                              className="px-2.5 py-1 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 font-semibold text-amber-800"
                            >
                              Cabut
                            </button>
                            <button
                              type="button"
                              disabled={mutating}
                              onClick={() => void handleBulkDeleteSelected()}
                              className="px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 font-semibold text-rose-700"
                            >
                              Hapus
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-left text-slate-600 font-bold">
                        {!isTrainee && (
                          <th className="px-3 py-3 w-10 text-center">
                            <input
                              type="checkbox"
                              aria-label="Pilih semua sertifikat"
                              checked={filteredEntries.length > 0 && filteredEntries.every((e) => selectedEntryIds.has(e.id))}
                              onChange={toggleSelectAllFiltered}
                              className="w-3.5 h-3.5 rounded border-slate-300 text-blue-600 cursor-pointer"
                            />
                          </th>
                        )}
                        <th className="px-3 py-3 w-10 text-center">No.</th>
                        <th className="px-3 py-3">Peserta</th>
                        <th className="px-3 py-3 text-center">Nilai Akhir</th>
                        <th className="px-3 py-3 text-center">Kategori &amp; Status</th>
                        <th className="px-3 py-3">No. Seri &amp; Status Sertifikat</th>
                        <th className="px-3 py-3 text-center">QR</th>
                        <th className="px-3 py-3 text-right">Rapor &amp; Sertifikat</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredEntries.map((entry, idx) => {
                        const m = liveComputation.metricsByEntryId[entry.id];
                        if (!m) return null;
                        const isSelected = selectedEntryIds.has(entry.id);
                        return (
                          <tr key={entry.id} className={`border-b border-slate-100 ${isSelected ? "bg-blue-50/70" : "hover:bg-slate-50/70"}`}>
                            {!isTrainee && (
                              <td className="px-3 py-3 text-center">
                                <input
                                  type="checkbox"
                                  aria-label={`Pilih ${entry.fullName}`}
                                  checked={isSelected}
                                  onChange={() => toggleSelectEntry(entry.id)}
                                  className="w-3.5 h-3.5 rounded border-slate-300 text-blue-600 cursor-pointer"
                                />
                              </td>
                            )}
                            <td className="px-3 py-3 text-center text-slate-500">{idx + 1}</td>
                            <td className="px-3 py-3">
                              <div className="font-bold text-slate-900">{entry.fullName}</div>
                              <div className="text-[11px] text-slate-500">
                                {entry.jobLevel || "-"} • SO {entry.soName || "-"}
                              </div>
                            </td>
                            <td className="px-3 py-3 text-center font-bold tabular-nums text-slate-900">
                              {m.finalScore.toFixed(1)}
                            </td>
                            <td className="px-3 py-3 text-center whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${getCategoryBadgeClass(m.category)}`}>
                                  {m.category}
                                </span>
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${getPassStatusBadgeClass(m.status)}`}>
                                  {m.status}
                                </span>
                              </div>
                            </td>
                            <td className="px-3 py-3">
                              {entry.certificateNumber ? (
                                <div className="space-y-0.5">
                                  <div className="font-mono font-semibold text-slate-900">
                                    {entry.certificateNumber}
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                        entry.certificateStatus === "valid"
                                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                          : "bg-rose-50 text-rose-700 border-rose-200"
                                      }`}
                                    >
                                      {entry.certificateStatus === "valid" ? "VALID" : "REVOKED"}
                                    </span>
                                    <span className="text-[10px] text-slate-400">
                                      {entry.certificateIssuedAt || ""}
                                    </span>
                                  </div>
                                </div>
                              ) : (
                                <span className="text-[11px] text-slate-400">Belum Diterbitkan</span>
                              )}
                            </td>
                            <td className="px-3 py-3 text-center">
                              {canEdit ? (
                                <button
                                  type="button"
                                  title="Toggle tampilkan QR code di sertifikat"
                                  onClick={async () => {
                                    const res = await runMutation(
                                      {
                                        operation: "toggle_certificate_qr",
                                        programId: detail.program.id,
                                        entryId: entry.id,
                                      },
                                      "Pengaturan QR Diperbarui",
                                      `QR code sertifikat ${entry.fullName} diubah.`
                                    );
                                    if (res.ok) await loadData(detail.program.id);
                                  }}
                                  className={`px-2 py-1 rounded-lg border text-[10px] font-bold inline-flex items-center gap-1 ${
                                    entry.certificateShowQr
                                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                      : "bg-slate-100 text-slate-500 border-slate-200"
                                  }`}
                                >
                                  <QrCode className="w-3 h-3" />
                                  {entry.certificateShowQr ? "ON" : "OFF"}
                                </button>
                              ) : (
                                <span className="text-[11px] text-slate-500">
                                  {entry.certificateShowQr ? "ON" : "OFF"}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setRaportPreviewEntryId(entry.id)}
                                  className="px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-semibold inline-flex items-center gap-1"
                                >
                                  <FileText className="w-3 h-3" />
                                  <span>Rapor</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setCertPreviewEntryId(entry.id)}
                                  className="px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[11px] font-semibold inline-flex items-center gap-1"
                                >
                                  <Eye className="w-3 h-3" />
                                  <span>Sertifikat</span>
                                </button>
                                {canEdit && entry.certificateStatus !== "valid" && (
                                  <button
                                    type="button"
                                    disabled={mutating}
                                    onClick={() => void handleIssueCertificate(entry)}
                                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                                  >
                                    <CheckCircle2 className="w-3 h-3" />
                                    <span>Terbitkan</span>
                                  </button>
                                )}
                                {canEdit && entry.certificateStatus === "valid" && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRevokeModalEntry(entry);
                                      setRevokeReason("");
                                    }}
                                    className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-semibold"
                                  >
                                    Cabut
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
              </div>
            </div>
          )}

          {/* ======================== TAB 4: BULK BATCH HISTORY & EDITOR ======================== */}
          {activeTab === "bulk" && !isTrainee && (
            <div className="space-y-4">
              <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    <Database className="w-4 h-4 text-blue-600" />
                    <span>Penyimpanan Data &amp; Riwayat Batch Bulk</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                        bulkStorageMode === "tables"
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : "bg-amber-50 text-amber-800 border-amber-200"
                      }`}
                    >
                      {bulkStorageMode === "tables" ? "Tabel DB Aktif" : "Fallback system_meta"}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    Setiap impor CSV, simpan nilai massal, edit massal, dan penerbitan/pencabutan sertifikat massal tersimpan otomatis di database dan datanya dapat diubah kapan saja.
                  </p>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-left text-slate-600 font-bold">
                        <th className="px-3 py-3">Kode Batch</th>
                        <th className="px-3 py-3">Jenis Operasi</th>
                        <th className="px-3 py-3">Keterangan / File</th>
                        <th className="px-3 py-3 text-center">Jumlah Baris</th>
                        <th className="px-3 py-3 text-center">Status</th>
                        <th className="px-3 py-3">Oleh / Waktu</th>
                        <th className="px-3 py-3 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bulkBatches.map((batch) => (
                        <tr key={batch.id} className="border-b border-slate-100 hover:bg-slate-50/70">
                          <td className="px-3 py-3 font-mono font-bold text-blue-700 whitespace-nowrap">
                            {batch.batchCode}
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 border border-slate-200 text-slate-700">
                              {batch.batchType}
                            </span>
                          </td>
                          <td className="px-3 py-3">
                            <div className="font-medium text-slate-800">{batch.notes || "-"}</div>
                            {batch.fileName && (
                              <div className="text-[10px] text-slate-400 font-mono">{batch.fileName}</div>
                            )}
                          </td>
                          <td className="px-3 py-3 text-center font-bold tabular-nums">{batch.rowCount}</td>
                          <td className="px-3 py-3 text-center">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                batch.status === "Edited"
                                  ? "bg-amber-50 text-amber-800 border-amber-200"
                                  : "bg-emerald-50 text-emerald-700 border-emerald-200"
                              }`}
                            >
                              {batch.status}
                            </span>
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap">
                            <div className="font-medium text-slate-800">{batch.createdByName || batch.createdBy}</div>
                            <div className="text-[10px] text-slate-400">{batch.updatedAt.slice(0, 16)}</div>
                          </td>
                          <td className="px-3 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  const validIds = new Set(liveEntries.map((e) => e.id));
                                  const matched = (batch.entryIds || []).filter((id) => validIds.has(id));
                                  setSelectedEntryIds(new Set(matched));
                                  setActiveTab("certificates");
                                  notify({
                                    type: "info",
                                    title: `Baris ${batch.batchCode} Dipilih`,
                                    message: `${matched.length} peserta aktif dari batch ini telah dipilih.`,
                                    category: "Bulk Batch",
                                  });
                                }}
                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700"
                              >
                                Pilih Baris
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingBulkBatch(batch)}
                                className="px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-[11px] font-semibold text-blue-700 inline-flex items-center gap-1"
                              >
                                {canEdit ? <Pencil className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                                <span>{canEdit ? "Ubah Data" : "Lihat"}</span>
                              </button>
                              {canEdit && (
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteBulkBatch(batch)}
                                  className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600"
                                  title="Hapus Log Batch"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                      {bulkBatches.length === 0 && (
                        <tr>
                          <td colSpan={7} className="px-6 py-10 text-center text-slate-500">
                            Belum ada data batch bulk yang tersimpan untuk program ini. Gunakan <strong>Impor Bulk CSV</strong>, <strong>Edit Massal</strong>, atau <strong>Terbitkan Massal</strong> untuk menyimpan batch ke database.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Modals */}
      <BulkEditEntriesModal
        open={bulkEditModalOpen}
        selectedCount={selectedEntryIds.size}
        saving={mutating}
        onClose={() => setBulkEditModalOpen(false)}
        onSubmit={handleBulkEditSubmit}
      />

      <BulkBatchEditorModal
        open={Boolean(editingBulkBatch)}
        batch={editingBulkBatch}
        entries={liveEntries}
        canEdit={canEdit}
        saving={mutating}
        onClose={() => setEditingBulkBatch(null)}
        onSave={handleSaveBulkBatch}
      />

      {bulkRevokeOpen && (
        <ModalPortal onClick={() => setBulkRevokeOpen(false)} role="dialog" aria-modal="true" zIndex={125}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-rose-700 font-bold text-sm">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Cabut Massal ({selectedEntryIds.size} Peserta Dipilih)</span>
              </div>
              <button type="button" onClick={() => setBulkRevokeOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Seluruh sertifikat berstatus VALID pada peserta terpilih akan ditandai <strong>REVOKED</strong> dan dicatat ke batch bulk database.
            </p>
            <textarea
              rows={3}
              required
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              placeholder="Tuliskan alasan pencabutan sertifikat..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBulkRevokeOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={mutating || !revokeReason.trim()}
                onClick={() => void handleBulkRevokeConfirm()}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-60"
              >
                Cabut Terpilih
              </button>
            </div>
          </div>
        </ModalPortal>
      )}
      <ProgramEditorModal
        open={programModalOpen}
        mode={programModalMode}
        program={detail?.program || null}
        existingPrograms={programs}
        saving={mutating}
        onClose={() => setProgramModalOpen(false)}
        onSubmit={handleProgramSubmit}
      />

      <SessionEditorModal
        open={sessionModalOpen}
        session={editingSession}
        defaultOrder={sortedSessions.length + 1}
        saving={mutating}
        onClose={() => {
          setSessionModalOpen(false);
          setEditingSession(null);
        }}
        onSubmit={handleSessionSubmit}
      />

      <ParticipantEntryModal
        open={entryModalOpen}
        entry={editingEntry}
        lmsUsers={lmsUsers}
        saving={mutating}
        onClose={() => {
          setEntryModalOpen(false);
          setEditingEntry(null);
        }}
        onSubmit={handleEntrySubmit}
      />

      {detail && liveComputation && raportPreviewEntry && (
        <ParticipantRaportPreviewModal
          open={Boolean(raportPreviewEntry)}
          program={detail.program}
          sessions={sortedSessions}
          entry={raportPreviewEntry}
          metrics={liveComputation.metricsByEntryId[raportPreviewEntry.id]}
          totalParticipants={liveComputation.kpi.totalParticipants}
          onClose={() => setRaportPreviewEntryId(null)}
        />
      )}

      {detail && liveComputation && certPreviewEntry && (
        <ParticipantCertPreviewModal
          open={Boolean(certPreviewEntry)}
          program={detail.program}
          entry={certPreviewEntry}
          metrics={liveComputation.metricsByEntryId[certPreviewEntry.id]}
          onClose={() => setCertPreviewEntryId(null)}
        />
      )}

      {revokeModalEntry && (
        <ModalPortal onClick={() => setRevokeModalEntry(null)} role="dialog" aria-modal="true" zIndex={125}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-rose-700 font-bold text-sm">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Cabut Sertifikat Peserta</span>
              </div>
              <button type="button" onClick={() => setRevokeModalEntry(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Sertifikat atas nama <strong>{revokeModalEntry.fullName}</strong> ({revokeModalEntry.certificateNumber}) akan ditandai <strong>REVOKED</strong> saat diverifikasi.
            </p>
            <textarea
              rows={3}
              required
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              placeholder="Tuliskan alasan pencabutan sertifikat..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRevokeModalEntry(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={mutating || !revokeReason.trim()}
                onClick={() => void handleRevokeConfirm()}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-60"
              >
                Cabut Sertifikat
              </button>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}
