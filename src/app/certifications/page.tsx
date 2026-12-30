"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowRight,
  Award,
  CheckCircle2,
  FileBadge2,
  FileSpreadsheet,
  FolderOpen,
  FolderPlus,
  Layers,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Tag,
  Trash2,
  UserCheck,
  XCircle,
} from "lucide-react";
import { ActionLoading, dispatchNavigationStart } from "@/components/loading";
import { PageLoadingView } from "@/components/PageLoadingView";
import {
  TrainerCertGroupModal,
  type TrainerCertGroupFormPayload,
} from "@/components/certifications/TrainerCertGroupModal";
import { ProgramEditorModal } from "@/components/participant-reports/ProgramEditorModal";
import { useLMS } from "@/context/LMSContext";
import { useFeedback } from "@/context/FeedbackContext";
import { withCsrfHeaders } from "@/lib/client-csrf";
import type {
  TrainerCertificateGroupRecord,
  TrainerCertificationRecord,
} from "@/lib/lms-types";
import type { TrainerCertGroupSummaryDTO } from "@/lib/server-trainer-cert-groups-store";
import type { TrainerCertificationEligibilityDTO } from "@/lib/server-trainer-cert-service";
import type {
  ParticipantReportProgramStatus,
  ProgramScoringConfig,
  ProgramSummaryDTO,
} from "@/lib/participant-reports-types";
import {
  getTrainerCertCategoryBadgeClass,
  mergeTrainerCertCategories,
  normalizeTrainerCertCategory,
} from "@/lib/certificate-format";

type HubTab = "pemateri" | "participants";
type PemateriSubTab = "titles" | "eligibility" | "verify";

function CertificationsHubInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { currentUser, can, refreshStateFromServer } = useLMS();
  const { notify, confirm } = useFeedback();

  const isTrainee = currentUser?.role === "trainee";
  const canIssueTrainerCert = can("issue_trainer_certificate");
  const canDeleteGroup = can("delete_trainer_certificate") || currentUser?.role === "admin";

  const requestedTab = searchParams.get("tab");
  const initialTab: HubTab = isTrainee
    ? "participants"
    : requestedTab === "participants"
      ? "participants"
      : "pemateri";

  const [hubTab, setHubTab] = useState<HubTab>(initialTab);
  const [pemateriSubTab, setPemateriSubTab] = useState<PemateriSubTab>("titles");

  useEffect(() => {
    if (isTrainee) {
      setHubTab("participants");
    } else if (requestedTab === "participants" || requestedTab === "pemateri") {
      setHubTab(requestedTab);
    }
  }, [isTrainee, requestedTab]);

  // --- Sertifikat Pemateri state (Title-first groups) ---
  const [loadingGroups, setLoadingGroups] = useState(!isTrainee);
  const [groups, setGroups] = useState<TrainerCertGroupSummaryDTO[]>([]);
  const [serverCategories, setServerCategories] = useState<string[]>([]);
  const [eligibility, setEligibility] = useState<TrainerCertificationEligibilityDTO[]>([]);
  const [totalCerts, setTotalCerts] = useState(0);
  const [validCerts, setValidCerts] = useState(0);
  const [revokedCerts, setRevokedCerts] = useState(0);
  const [groupStorageMode, setGroupStorageMode] = useState<"tables" | "meta_fallback">(
    "tables"
  );

  const [groupSearch, setGroupSearch] = useState("");
  const [groupCategoryFilter, setGroupCategoryFilter] = useState("all");
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [groupModalMode, setGroupModalMode] = useState<"create" | "edit">("create");
  const [editingGroup, setEditingGroup] = useState<TrainerCertGroupSummaryDTO | null>(null);
  const [groupMutating, setGroupMutating] = useState(false);

  // Inline QR verifier
  const [verifyInput, setVerifyInput] = useState("");
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [verifyResult, setVerifyResult] = useState<{
    found: boolean;
    valid: boolean;
    status: "valid" | "revoked" | "not_found";
    certificate?: TrainerCertificationRecord;
  } | null>(null);

  // --- Sertifikat & Rapor Peserta state (Program-first cards) ---
  const [loadingPrograms, setLoadingPrograms] = useState(true);
  const [programs, setPrograms] = useState<ProgramSummaryDTO[]>([]);
  const [canEditPrograms, setCanEditPrograms] = useState(false);
  const [programSearch, setProgramSearch] = useState("");
  const [programCategoryFilter, setProgramCategoryFilter] = useState("all");
  const [programModalOpen, setProgramModalOpen] = useState(false);
  const [programMutating, setProgramMutating] = useState(false);

  const loadTrainerGroups = useCallback(async () => {
    if (isTrainee) return;
    setLoadingGroups(true);
    try {
      const res = await fetch("/api/trainer-certificates/groups", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        storageMode?: "tables" | "meta_fallback";
        groups?: TrainerCertGroupSummaryDTO[];
        categories?: string[];
        eligibility?: TrainerCertificationEligibilityDTO[];
        totalCertificates?: number;
        validCertificates?: number;
        revokedCertificates?: number;
      };
      if (!res.ok || !json.ok) {
        notify({
          type: "error",
          title: "Gagal Memuat Judul Sertifikat Pemateri",
          message: json.error || "Periksa koneksi atau hak akses Anda.",
        });
        return;
      }
      setGroups(json.groups || []);
      setServerCategories(json.categories || []);
      setEligibility(json.eligibility || []);
      setTotalCerts(json.totalCertificates || 0);
      setValidCerts(json.validCertificates || 0);
      setRevokedCerts(json.revokedCertificates || 0);
      setGroupStorageMode(json.storageMode || "meta_fallback");
    } finally {
      setLoadingGroups(false);
    }
  }, [isTrainee, notify]);

  const loadParticipantPrograms = useCallback(async () => {
    setLoadingPrograms(true);
    try {
      const res = await fetch("/api/participant-reports", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        canEdit?: boolean;
        programs?: ProgramSummaryDTO[];
      };
      if (!res.ok || !json.ok) {
        notify({
          type: "error",
          title: "Gagal Memuat Judul Program Peserta",
          message: json.error || "Periksa koneksi atau hak akses Anda.",
        });
        return;
      }
      setCanEditPrograms(Boolean(json.canEdit));
      setPrograms(json.programs || []);
    } finally {
      setLoadingPrograms(false);
    }
  }, [notify]);

  useEffect(() => {
    if (!isTrainee) {
      void loadTrainerGroups();
    }
    void loadParticipantPrograms();
  }, [isTrainee, loadTrainerGroups, loadParticipantPrograms]);

  const switchHubTab = (tab: HubTab) => {
    if (isTrainee && tab === "pemateri") return;
    setHubTab(tab);
    const nextUrl = tab === "participants" ? "/certifications?tab=participants" : "/certifications?tab=pemateri";
    router.replace(nextUrl, { scroll: false });
  };

  // --- Computed: Trainer Certificate Groups ---
  const availableGroupCategories = useMemo(
    () =>
      mergeTrainerCertCategories([
        ...serverCategories,
        ...groups.map((g) => g.category),
      ]),
    [serverCategories, groups]
  );

  const filteredGroups = useMemo(() => {
    const q = groupSearch.trim().toLowerCase();
    const catQ = groupCategoryFilter.trim().toLowerCase();
    return groups.filter((g) => {
      const cat = normalizeTrainerCertCategory(g.category);
      if (catQ && catQ !== "all" && cat.toLowerCase() !== catQ) return false;
      if (q) {
        const hay = `${g.title} ${cat} ${g.description || ""} ${g.defaultProgramTitle || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [groups, groupSearch, groupCategoryFilter]);

  const eligibleCount = eligibility.filter((e) => e.eligible).length;

  // --- Computed: Participant Report Programs ---
  const availableProgramCategories = useMemo(
    () =>
      Array.from(
        new Set(programs.map((p) => p.category || "Umum").filter(Boolean))
      ).sort((a, b) => a.localeCompare(b)),
    [programs]
  );

  const filteredPrograms = useMemo(() => {
    const q = programSearch.trim().toLowerCase();
    return programs.filter((p) => {
      const cat = p.category || "Umum";
      if (programCategoryFilter !== "all" && cat !== programCategoryFilter) return false;
      if (q) {
        const hay = `${p.title} ${p.programCode} ${cat} ${p.targetDepartment || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [programs, programSearch, programCategoryFilter]);

  // --- Actions: Trainer Cert Groups ---
  const handleSubmitGroup = async (payload: TrainerCertGroupFormPayload) => {
    setGroupMutating(true);
    try {
      const isCreate = groupModalMode === "create";
      const res = await fetch("/api/trainer-certificates/groups", {
        method: "POST",
        credentials: "same-origin",
        headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          operation: isCreate ? "create_group" : "update_group",
          groupId: isCreate ? undefined : editingGroup?.id,
          ...payload,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        group?: TrainerCertificateGroupRecord;
      };
      if (!res.ok || !json.ok || !json.group) {
        notify({
          type: "error",
          title: isCreate ? "Gagal Membuat Judul Sertifikat" : "Gagal Memperbarui Judul",
          message: json.error || "Periksa kembali data yang dimasukkan.",
        });
        return;
      }
      setGroupModalOpen(false);
      setEditingGroup(null);
      notify({
        type: "success",
        title: isCreate ? "Judul Sertifikat Dibuat" : "Judul Sertifikat Diperbarui",
        message: `"${json.group.title}" siap digunakan untuk menyimpan sertifikat pemateri.`,
      });
      await loadTrainerGroups();
    } finally {
      setGroupMutating(false);
    }
  };

  const handleDeleteGroup = async (grp: TrainerCertGroupSummaryDTO) => {
    const ok = await confirm({
      title: `Hapus Judul "${grp.title}"?`,
      message:
        grp.totalCount > 0
          ? `Judul ini berisi ${grp.totalCount} sertifikat. Sertifikat di dalamnya tidak hilang — akan dikelompokkan kembali otomatis berdasarkan kategorinya.`
          : "Judul Sertifikat kosong ini akan dihapus.",
      confirmLabel: "Ya, Hapus",
      cancelLabel: "Batal",
      variant: "danger",
    });
    if (!ok) return;

    setGroupMutating(true);
    try {
      const res = await fetch("/api/trainer-certificates/groups", {
        method: "POST",
        credentials: "same-origin",
        headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          operation: "delete_group",
          groupId: grp.id,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        notify({
          type: "error",
          title: "Gagal Menghapus Judul",
          message: json.error || "Tidak dapat menghapus Judul Sertifikat.",
        });
        return;
      }
      notify({
        type: "success",
        title: "Judul Sertifikat Dihapus",
        message: `"${grp.title}" telah dihapus.`,
      });
      await loadTrainerGroups();
    } finally {
      setGroupMutating(false);
    }
  };

  const handleAutoGenerate = async () => {
    setGroupMutating(true);
    try {
      const res = await fetch("/api/trainer-certificates", {
        method: "POST",
        credentials: "same-origin",
        headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ operation: "auto_generate" }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        issuedCount?: number;
        skippedCount?: number;
      };
      if (!res.ok || !json.ok) {
        notify({
          type: "error",
          title: "Generate Otomatis Gagal",
          message: json.error || "Tidak dapat menerbitkan sertifikat otomatis.",
        });
        return;
      }
      notify({
        type: json.issuedCount ? "success" : "info",
        title: "Generate Otomatis Selesai",
        message: `${json.issuedCount || 0} sertifikat baru diterbitkan (${json.skippedCount || 0} dilewati).`,
      });
      await Promise.all([loadTrainerGroups(), refreshStateFromServer({ silent: true })]);
    } finally {
      setGroupMutating(false);
    }
  };

  const handleInlineVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = verifyInput.trim();
    if (!clean) return;
    setVerifyLoading(true);
    try {
      const res = await fetch(
        `/api/trainer-certificates/verify?code=${encodeURIComponent(clean)}`,
        { cache: "no-store" }
      );
      const json = await res.json();
      setVerifyResult(json);
    } finally {
      setVerifyLoading(false);
    }
  };

  // --- Actions: Create Participant Report Program ---
  const handleCreateProgram = async (payload: {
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
    setProgramMutating(true);
    try {
      const res = await fetch("/api/participant-reports", {
        method: "POST",
        credentials: "same-origin",
        headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          operation: "create_program",
          ...payload,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        detail?: { program: { id: string; title: string } };
      };
      if (!res.ok || !json.ok) {
        notify({
          type: "error",
          title: "Gagal Membuat Program",
          message: json.error || "Periksa kembali data program.",
        });
        return;
      }
      setProgramModalOpen(false);
      notify({
        type: "success",
        title: "Judul Program Dibuat",
        message: `"${payload.title}" berhasil dibuat. Klik Buka Isi untuk mengelola sesi & nilai.`,
      });
      await loadParticipantPrograms();
    } finally {
      setProgramMutating(false);
    }
  };

  const totalParticipants = programs.reduce((s, p) => s + (p.participantCount || 0), 0);
  const totalPassed = programs.reduce((s, p) => s + (p.passedCount || 0), 0);

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Unified Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center shrink-0">
            <FileBadge2 className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900 tracking-tight">
                Sertifikat &amp; Rapor
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                {hubTab === "pemateri" ? "Sertifikat Pemateri" : "Sertifikat & Rapor Peserta"}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 mt-1">
              {isTrainee
                ? "Pilih Judul Program untuk membuka rapor nilai dan sertifikat digital Anda."
                : "Buat Judul terlebih dahulu pada masing-masing bagian, lalu klik Buka Isi untuk mengelola sertifikat dan rapor di dalamnya."}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={hubTab === "pemateri" ? loadingGroups : loadingPrograms}
            onClick={() =>
              void (hubTab === "pemateri"
                ? loadTrainerGroups()
                : loadParticipantPrograms())
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${
                (hubTab === "pemateri" ? loadingGroups : loadingPrograms)
                  ? "animate-spin"
                  : ""
              }`}
            />
            <span>Muat Ulang</span>
          </button>

          {hubTab === "pemateri" && canIssueTrainerCert && (
            <>
              <button
                type="button"
                onClick={() => {
                  setEditingGroup(null);
                  setGroupModalMode("create");
                  setGroupModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm transition"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                Buat Judul Sertifikat
              </button>
              <Link
                href="/certifications/bulk"
                onClick={() => dispatchNavigationStart("/certifications/bulk")}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold transition"
              >
                <Layers className="w-3.5 h-3.5" />
                Mode Bulk
              </Link>
              <button
                type="button"
                onClick={() => void handleAutoGenerate()}
                disabled={groupMutating || eligibleCount === 0}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold transition disabled:opacity-50"
              >
                {groupMutating ? (
                  <ActionLoading inline label="Memproses..." />
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    Auto ({eligibleCount})
                  </>
                )}
              </button>
            </>
          )}

          {hubTab === "participants" && canEditPrograms && (
            <button
              type="button"
              onClick={() => setProgramModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm transition"
            >
              <Plus className="w-3.5 h-3.5" />
              Buat Judul Program
            </button>
          )}
        </div>
      </div>

      {/* Main 2-Section Switcher */}
      <div className="bg-white rounded-2xl border border-slate-200 p-1.5 inline-flex flex-wrap gap-1.5 w-full sm:w-auto">
        {!isTrainee && (
          <button
            type="button"
            onClick={() => switchHubTab("pemateri")}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition ${
              hubTab === "pemateri"
                ? "bg-blue-600 text-white shadow-sm"
                : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
            }`}
          >
            <FileBadge2 className="w-4 h-4" />
            <span>Sertifikat Pemateri</span>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] tabular-nums ${
                hubTab === "pemateri"
                  ? "bg-white/20 text-white"
                  : "bg-slate-200 text-slate-700"
              }`}
            >
              {groups.length}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={() => switchHubTab("participants")}
          className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition ${
            hubTab === "participants"
              ? "bg-blue-600 text-white shadow-sm"
              : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
          }`}
        >
          <FileSpreadsheet className="w-4 h-4" />
          <span>Sertifikat &amp; Rapor Peserta</span>
          <span
            className={`px-2 py-0.5 rounded-full text-[11px] tabular-nums ${
              hubTab === "participants"
                ? "bg-white/20 text-white"
                : "bg-slate-200 text-slate-700"
            }`}
          >
            {programs.length}
          </span>
        </button>
      </div>

      {/* ===================================================================== */}
      {/* SECTION 1: SERTIFIKAT PEMATERI (Title-first folders)                  */}
      {/* ===================================================================== */}
      {hubTab === "pemateri" && !isTrainee && (
        <div className="space-y-5">
          {groupStorageMode === "meta_fallback" && canIssueTrainerCert && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
              <strong>Info Penyimpanan:</strong> Tabel{" "}
              <code className="font-mono">certification.trainer_certificate_groups</code> belum
              terdeteksi di Supabase. Data Judul Sertifikat saat ini berjalan aman dengan fallback
              otomatis — jalankan SQL{" "}
              <code className="font-mono">16_certificate_groups_and_unified_hub.sql</code> untuk
              migrasi relasional penuh.
            </div>
          )}

          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500">Total Judul Sertifikat</p>
              <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                {groups.length}
              </p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500">Total Sertifikat Terbit</p>
              <p className="mt-1 text-2xl font-bold text-blue-600 tabular-nums">
                {totalCerts}
              </p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500">Valid / Revoked</p>
              <p className="mt-1 text-2xl font-bold tabular-nums">
                <span className="text-emerald-600">{validCerts}</span>
                <span className="text-slate-300 mx-1.5">/</span>
                <span className="text-rose-600">{revokedCerts}</span>
              </p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500">Trainer Eligible</p>
              <p className="mt-1 text-2xl font-bold text-indigo-600 tabular-nums">
                {eligibleCount}
              </p>
            </div>
          </div>

          {/* Sub-tabs inside Sertifikat Pemateri */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-4 pt-3 pb-0 border-b border-slate-200 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPemateriSubTab("titles")}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold border-b-2 transition whitespace-nowrap ${
                  pemateriSubTab === "titles"
                    ? "border-blue-600 text-blue-700 bg-blue-50/50 rounded-t-lg"
                    : "border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50 rounded-t-lg"
                }`}
              >
                <FolderOpen className="w-3.5 h-3.5" />
                Daftar Judul ({filteredGroups.length})
              </button>
              <button
                type="button"
                onClick={() => setPemateriSubTab("eligibility")}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold border-b-2 transition whitespace-nowrap ${
                  pemateriSubTab === "eligibility"
                    ? "border-blue-600 text-blue-700 bg-blue-50/50 rounded-t-lg"
                    : "border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50 rounded-t-lg"
                }`}
              >
                <UserCheck className="w-3.5 h-3.5" />
                Kelayakan Trainer ({eligibility.length})
              </button>
              <button
                type="button"
                onClick={() => setPemateriSubTab("verify")}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold border-b-2 transition whitespace-nowrap ${
                  pemateriSubTab === "verify"
                    ? "border-blue-600 text-blue-700 bg-blue-50/50 rounded-t-lg"
                    : "border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50 rounded-t-lg"
                }`}
              >
                <QrCode className="w-3.5 h-3.5" />
                Verifikasi QR
              </button>
            </div>

            {pemateriSubTab === "titles" && (
              <div className="p-3.5 bg-slate-50/50 flex flex-col md:flex-row md:items-center gap-2.5">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={groupSearch}
                    onChange={(e) => setGroupSearch(e.target.value)}
                    placeholder="Cari Judul Sertifikat atau kategori..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <div className="relative inline-flex items-center">
                    <Tag className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
                    <select
                      value={groupCategoryFilter}
                      onChange={(e) => setGroupCategoryFilter(e.target.value)}
                      className="pl-8 pr-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700"
                    >
                      <option value="all">Semua Kategori ({groups.length})</option>
                      {availableGroupCategories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                  {(groupSearch.trim() !== "" || groupCategoryFilter !== "all") && (
                    <button
                      type="button"
                      onClick={() => {
                        setGroupSearch("");
                        setGroupCategoryFilter("all");
                      }}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-600"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Reset
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Sub-tab: Daftar Judul Cards */}
          {pemateriSubTab === "titles" && (
            loadingGroups ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
                Memuat daftar Judul Sertifikat Pemateri...
              </div>
            ) : filteredGroups.length === 0 ? (
              <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-12 text-center space-y-3">
                <FolderOpen className="w-9 h-9 text-slate-400 mx-auto" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Belum ada Judul Sertifikat Pemateri
                </h3>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Buat Judul Sertifikat pertama Anda untuk mulai menerbitkan dan mengelompokkan sertifikat pemateri.
                </p>
                {canIssueTrainerCert && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingGroup(null);
                      setGroupModalMode("create");
                      setGroupModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                    Buat Judul Sertifikat
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {filteredGroups.map((grp) => (
                  <div
                    key={grp.id}
                    className="bg-white rounded-2xl border border-slate-200 hover:border-blue-300 hover:shadow-sm transition p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border max-w-[72%] truncate ${getTrainerCertCategoryBadgeClass(grp.category)}`}
                          title={grp.category}
                        >
                          <span className="truncate">
                            {normalizeTrainerCertCategory(grp.category)}
                          </span>
                        </span>
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 tabular-nums shrink-0">
                          {grp.totalCount} Sertifikat
                        </span>
                      </div>

                      <div>
                        <h3 className="text-base font-bold text-slate-900 leading-snug line-clamp-2">
                          {grp.title}
                        </h3>
                        <p className="text-xs text-slate-500 mt-1 line-clamp-2">
                          {grp.description ||
                            "Klik Buka Isi untuk melihat, mengunduh, atau menerbitkan sertifikat pada judul ini."}
                        </p>
                      </div>

                      <div className="flex items-center gap-3 text-[11px] pt-1">
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                          {grp.validCount} Valid
                        </span>
                        <span className="inline-flex items-center gap-1 font-semibold text-rose-700">
                          <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                          {grp.revokedCount} Revoked
                        </span>
                        <span className="text-slate-400 ml-auto">
                          QR {grp.defaultShowQr === false ? "OFF" : "ON"}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-3 border-t border-slate-100">
                      <Link
                        href={`/certifications/groups/${encodeURIComponent(grp.id)}`}
                        onClick={() =>
                          dispatchNavigationStart(
                            `/certifications/groups/${encodeURIComponent(grp.id)}`
                          )
                        }
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition"
                      >
                        <span>Buka Isi</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                      {canIssueTrainerCert && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingGroup(grp);
                            setGroupModalMode("edit");
                            setGroupModalOpen(true);
                          }}
                          title="Edit Judul Sertifikat"
                          className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {canDeleteGroup && (
                        <button
                          type="button"
                          disabled={groupMutating}
                          onClick={() => void handleDeleteGroup(grp)}
                          title="Hapus Judul Sertifikat"
                          className="p-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )
          )}

          {/* Sub-tab: Eligibility */}
          {pemateriSubTab === "eligibility" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {eligibility.map((elig) => (
                <div
                  key={elig.trainerId}
                  className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between space-y-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-base font-bold text-slate-900">
                          {elig.trainerName}
                        </h3>
                        <p className="text-xs text-slate-500">
                          {elig.positionTitle} · {elig.existingValidCount} sertifikat aktif
                        </p>
                      </div>
                      <span
                        className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border ${
                          elig.eligible
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : "bg-slate-100 text-slate-600 border-slate-200"
                        }`}
                      >
                        {elig.eligible ? "Memenuhi Syarat" : "Belum Memenuhi Syarat"}
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {elig.requirements.map((req) => (
                        <div
                          key={req.key}
                          className="flex items-center justify-between gap-2 text-xs px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80"
                        >
                          <span className="flex items-center gap-2 text-slate-700">
                            {req.met ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            ) : (
                              <XCircle className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            )}
                            {req.label}
                          </span>
                          <span className="font-semibold text-slate-900 tabular-nums shrink-0">
                            {req.current} / {req.required}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                  {canIssueTrainerCert &&
                    (elig.eligible ? (
                      <Link
                        href={`/certifications/create?trainerId=${encodeURIComponent(elig.trainerId)}`}
                        className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition text-center block"
                      >
                        Terbitkan Sertifikat Pemateri
                      </Link>
                    ) : (
                      <button
                        type="button"
                        disabled
                        className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-xs font-semibold opacity-40 cursor-not-allowed"
                      >
                        Lengkapi Modul Approved &amp; Pelaksanaan Sesi
                      </button>
                    ))}
                </div>
              ))}
            </div>
          )}

          {/* Sub-tab: Verify QR */}
          {pemateriSubTab === "verify" && (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 max-w-2xl space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Verifikasi Keaslian Sertifikat Pemateri
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Uji validitas berdasarkan Nomor Sertifikat atau Kode QR verifikasi.
                  </p>
                </div>
                <Link
                  href="/certifications/verify"
                  target="_blank"
                  className="text-xs font-semibold text-blue-600 hover:underline"
                >
                  Halaman Verifikasi Publik ↗
                </Link>
              </div>
              <form onSubmit={handleInlineVerify} className="flex gap-2">
                <input
                  type="text"
                  value={verifyInput}
                  onChange={(e) => setVerifyInput(e.target.value)}
                  placeholder="Masukkan nomor sertifikat atau kode verifikasi QR"
                  className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
                <button
                  type="submit"
                  disabled={verifyLoading || !verifyInput.trim()}
                  className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-50"
                >
                  {verifyLoading ? "Mengecek..." : "Periksa"}
                </button>
              </form>
              {verifyResult && (
                <div
                  className={`rounded-xl border p-4 text-xs space-y-1.5 ${
                    verifyResult.valid
                      ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                      : "bg-rose-50 border-rose-200 text-rose-900"
                  }`}
                >
                  <div className="font-bold flex items-center gap-1.5">
                    {verifyResult.valid ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <ShieldAlert className="w-4 h-4 text-rose-600" />
                    )}
                    {verifyResult.status === "valid"
                      ? "VALID — Sertifikat Terdaftar & Aktif"
                      : verifyResult.status === "revoked"
                        ? "TIDAK VALID — Sertifikat Telah Dibatalkan (Revoked)"
                        : "TIDAK DITEMUKAN"}
                  </div>
                  {verifyResult.certificate && (
                    <p className="text-slate-700">
                      {verifyResult.certificate.trainerName} —{" "}
                      {verifyResult.certificate.programTitle} (
                      {verifyResult.certificate.materialTitle})
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* SECTION 2: SERTIFIKAT & RAPOR PESERTA (Program-first cards)           */}
      {/* ===================================================================== */}
      {hubTab === "participants" && (
        <div className="space-y-5">
          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500">Total Judul Program</p>
              <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                {programs.length}
              </p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500">
                {isTrainee ? "Rapor Terhubung" : "Total Peserta Terdata"}
              </p>
              <p className="mt-1 text-2xl font-bold text-blue-600 tabular-nums">
                {totalParticipants}
              </p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4 col-span-2 lg:col-span-1">
              <p className="text-xs font-medium text-slate-500">Peserta Lulus (Done)</p>
              <p className="mt-1 text-2xl font-bold text-emerald-600 tabular-nums">
                {totalPassed}
              </p>
            </div>
          </div>

          {/* Search & Category Filter */}
          <div className="bg-white rounded-2xl border border-slate-200 p-3.5 flex flex-col md:flex-row md:items-center gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={programSearch}
                onChange={(e) => setProgramSearch(e.target.value)}
                placeholder="Cari Judul Program, kode program, atau departemen..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50/50 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <select
                value={programCategoryFilter}
                onChange={(e) => setProgramCategoryFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700"
              >
                <option value="all">Semua Kategori ({programs.length})</option>
                {availableProgramCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              {(programSearch.trim() !== "" || programCategoryFilter !== "all") && (
                <button
                  type="button"
                  onClick={() => {
                    setProgramSearch("");
                    setProgramCategoryFilter("all");
                  }}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-600"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset
                </button>
              )}
            </div>
          </div>

          {loadingPrograms ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
              Memuat daftar Judul Program &amp; Rapor Peserta...
            </div>
          ) : filteredPrograms.length === 0 ? (
            <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-12 text-center space-y-3">
              <Award className="w-9 h-9 text-slate-400 mx-auto" />
              <h3 className="text-sm font-semibold text-slate-900">
                {isTrainee
                  ? "Belum ada rapor atau sertifikat peserta yang terhubung ke akun Anda"
                  : "Belum ada Judul Program Sertifikat & Rapor Peserta"}
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                {isTrainee
                  ? "Hubungi Admin atau Trainer untuk menautkan akun Anda pada program pelatihan terkait."
                  : "Klik Buat Judul Program untuk menyiapkan program penilaian, sesi, rapor, dan sertifikat peserta."}
              </p>
              {canEditPrograms && (
                <button
                  type="button"
                  onClick={() => setProgramModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Buat Judul Program
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredPrograms.map((p) => (
                <div
                  key={p.id}
                  className="bg-white rounded-2xl border border-slate-200 hover:border-blue-300 hover:shadow-sm transition p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="font-mono text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 truncate">
                          {p.programCode || "PROGRAM"}
                        </span>
                        {p.sourceType === "module" && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 shrink-0">
                            Modul
                          </span>
                        )}
                        {p.sourceType === "future_leader" && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
                            Future Leader
                          </span>
                        )}
                      </div>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border shrink-0 ${
                          p.status === "Active"
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : "bg-slate-100 text-slate-600 border-slate-200"
                        }`}
                      >
                        {p.status}
                      </span>
                    </div>

                    <div>
                      <h3 className="text-base font-bold text-slate-900 leading-snug line-clamp-2">
                        {p.title}
                      </h3>
                      <p className="text-xs text-slate-500 mt-1 line-clamp-1">
                        {p.category || "Umum"}
                      </p>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-2">
                        <div className="text-sm font-bold text-slate-900 tabular-nums">
                          {p.sessionCount}
                        </div>
                        <div className="text-[10px] text-slate-500">Sesi</div>
                      </div>
                      <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-2">
                        <div className="text-sm font-bold text-slate-900 tabular-nums">
                          {p.participantCount}
                        </div>
                        <div className="text-[10px] text-slate-500">Peserta</div>
                      </div>
                      <div className="rounded-xl bg-emerald-50 border border-emerald-200/80 p-2">
                        <div className="text-sm font-bold text-emerald-700 tabular-nums">
                          {p.passedCount}
                        </div>
                        <div className="text-[10px] text-emerald-700">Lulus</div>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
                    <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                      Avg: <strong className="text-slate-900">{p.averageScore.toFixed(1)}</strong>
                    </span>
                    <Link
                      href={`/participant-reports?programId=${encodeURIComponent(p.id)}`}
                      onClick={() =>
                        dispatchNavigationStart(
                          `/participant-reports?programId=${encodeURIComponent(p.id)}`
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition"
                    >
                      <span>Buka Isi</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Create / Edit Trainer Certificate Group Modal */}
      <TrainerCertGroupModal
        open={groupModalOpen}
        mode={groupModalMode}
        group={editingGroup}
        categories={availableGroupCategories}
        saving={groupMutating}
        onClose={() => {
          setGroupModalOpen(false);
          setEditingGroup(null);
        }}
        onSubmit={handleSubmitGroup}
      />

      {/* Create Participant Report Program Modal */}
      <ProgramEditorModal
        open={programModalOpen}
        mode="create"
        existingPrograms={programs}
        saving={programMutating}
        onClose={() => setProgramModalOpen(false)}
        onSubmit={handleCreateProgram}
      />
    </div>
  );
}

export default function CertificationsHubPage() {
  return (
    <Suspense
      fallback={
        <PageLoadingView
          variant="workspace"
          title="Memuat Sertifikat & Rapor..."
          subtitle="Menyiapkan daftar Judul Sertifikat Pemateri dan Program Peserta..."
        />
      }
    >
      <CertificationsHubInner />
    </Suspense>
  );
}
