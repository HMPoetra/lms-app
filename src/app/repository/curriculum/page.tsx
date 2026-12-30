"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Archive,
  BookOpen,
  CheckCircle2,
  Eye,
  GraduationCap,
  Layers,
  ShieldAlert,
  SquarePen,
} from "lucide-react";
import {
  ApprovalStatus,
  ModuleItem,
  ModuleMaterial,
  QUIZ_CATEGORIES,
  QuizCategory,
  TieredSchoolProgram,
  useLMS,
} from "@/context/LMSContext";
import { useFeedback } from "@/context/FeedbackContext";
import {
  canAccessRepositoryGroup,
  getEntityRelationSummary,
  paginateItems,
} from "@/lib/lms-repository";
import {
  RepositoryColumn,
  RepositoryDataTable,
  RepositoryDetailDrawer,
  RepositoryModalForm,
  RepositoryShellHeader,
  RepositoryStatusBadge,
  RepositoryToolbar,
  SearchableSelect,
} from "@/components/repository";
import { dispatchNavigationStart } from "@/components/LoadingIndicators";
import { formatOptionalMinutes } from "@/lib/lms-audience";

type CurrTab = "modules" | "materials" | "programs" | "weights";

export default function RepositoryCurriculumPage() {
  const store = useLMS();
  const { notify, confirm } = useFeedback();
  const {
    currentUser,
    isStoreHydrated,
    modules,
    materials,
    tieredPrograms,
    trainingNames,
    users,
    trainers,
    moduleWeights,
    moduleEnabledCategories,
    moduleWeightModes,
    getTrainingTitle,
    getModuleTitle,
    getUserName,
    addModule,
    updateModule,
    verifyModule,
    updateModuleWeights,
  } = store;

  const allowed = canAccessRepositoryGroup(currentUser.role, "curriculum");
  const canEdit = store.can("manage_module");
  const canApprove = store.can("approve_module");

  const [tab, setTab] = useState<CurrTab>("modules");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [moduleFilter, setModuleFilter] = useState("ALL");
  const [sortBy, setSortBy] = useState("id");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [detailModId, setDetailModId] = useState<number | null>(null);
  const [modModalOpen, setModModalOpen] = useState(false);
  const [editingModId, setEditingModId] = useState<number | null>(null);
  const [modCode, setModCode] = useState("");
  const [modTitle, setModTitle] = useState("");
  const [modSummary, setModSummary] = useState("");
  const [modTrnId, setModTrnId] = useState<number>(1);
  const [modTrainerId, setModTrainerId] = useState<string>("u-trainer-1");
  const [modHours, setModHours] = useState<number>(16);
  const [modPassing, setModPassing] = useState<number>(75);
  const [modStatus, setModStatus] = useState<ApprovalStatus>("Pending Verification");
  const [initialSig, setInitialSig] = useState("");
  const [formErr, setFormErr] = useState<string | null>(null);

  // Quick weight editor state
  const [weightEditModId, setWeightEditModId] = useState<number | null>(null);
  const [draftWeights, setDraftWeights] = useState<Record<QuizCategory, number>>({
    "Pilihan Ganda": 25,
    Esay: 20,
    Tugas: 25,
    "Teka Teki Silang": 15,
    Games: 15,
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    const p = new URLSearchParams(window.location.search);
    const t = p.get("tab") as CurrTab | null;
    if (t && ["modules", "materials", "programs", "weights"].includes(t)) {
      setTab(t);
    }
    const insp = Number(p.get("inspect"));
    if (insp && (!t || t === "modules")) {
      setDetailModId(insp);
    }
  }, []);

  const snapshot = useMemo(
    () => ({
      schemaVersion: 2,
      users: store.users,
      companies: store.companies,
      placements: store.placements,
      jobPositions: store.jobPositions,
      jobLevels: store.jobLevels,
      trainingNames: store.trainingNames,
      modules: store.modules,
      materials: store.materials,
      moduleEnabledCategories: store.moduleEnabledCategories,
      moduleWeights: store.moduleWeights,
      moduleWeightModes: store.moduleWeightModes,
      schedules: store.schedules,
      quizPackages: store.quizPackages,
      mcQuestions: store.mcQuestions,
      essayPrompts: store.essayPrompts,
      caseTasks: store.caseTasks,
      crosswordClues: store.crosswordClues,
      sopGames: store.sopGames,
      assessmentSubmissions: store.assessmentSubmissions,
      enrollments: store.enrollments,
      reports: store.reports,
      auditLogs: store.auditLogs,
      tieredPrograms: store.tieredPrograms,
      personalNotesByUserMaterial: store.personalNotesByUserMaterial,
    }),
    [store]
  );

  // Filtered rows per tab
  const filteredModules = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = modules.filter((m) => {
      if (statusFilter !== "ALL" && m.verificationStatus !== statusFilter) return false;
      if (moduleFilter !== "ALL" && String(m.trainingNameId) !== moduleFilter) return false;
      if (!q) return true;
      return (
        m.moduleTitle.toLowerCase().includes(q) ||
        m.moduleCode.toLowerCase().includes(q) ||
        getTrainingTitle(m.trainingNameId).toLowerCase().includes(q) ||
        getUserName(m.ownerTrainerId || m.createdBy).toLowerCase().includes(q)
      );
    });
    const sorted = [...list].sort((a, b) => {
      if (sortBy === "title") return a.moduleTitle.localeCompare(b.moduleTitle);
      if (sortBy === "hours") return a.standardHours - b.standardHours;
      return a.id - b.id;
    });
    return sortDir === "desc" ? sorted.reverse() : sorted;
  }, [modules, search, statusFilter, moduleFilter, sortBy, sortDir, getTrainingTitle, getUserName]);

  const filteredMaterials = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = materials.filter((mat) => {
      if (moduleFilter !== "ALL" && String(mat.moduleId) !== moduleFilter) return false;
      if (statusFilter === "MANDATORY" && mat.isMandatory === false) return false;
      if (statusFilter === "OPTIONAL" && mat.isMandatory !== false) return false;
      if (!q) return true;
      return (
        mat.materialTitle.toLowerCase().includes(q) ||
        mat.contentType.toLowerCase().includes(q) ||
        getModuleTitle(mat.moduleId).toLowerCase().includes(q)
      );
    });
    const sorted = [...list].sort((a, b) =>
      sortBy === "title"
        ? a.materialTitle.localeCompare(b.materialTitle)
        : a.moduleId - b.moduleId || a.sequenceOrder - b.sequenceOrder
    );
    return sortDir === "desc" ? sorted.reverse() : sorted;
  }, [materials, search, statusFilter, moduleFilter, sortBy, sortDir, getModuleTitle]);

  const filteredPrograms = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = tieredPrograms.filter((p) => {
      if (statusFilter !== "ALL" && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.programCode.toLowerCase().includes(q) ||
        (p.category || "").toLowerCase().includes(q)
      );
    });
    const sorted = [...list].sort((a, b) =>
      sortBy === "title" ? a.title.localeCompare(b.title) : a.id - b.id
    );
    return sortDir === "desc" ? sorted.reverse() : sorted;
  }, [tieredPrograms, search, statusFilter, sortBy, sortDir]);

  const filteredWeightModules = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = modules.filter((m) => {
      if (statusFilter !== "ALL" && m.verificationStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        m.moduleTitle.toLowerCase().includes(q) ||
        m.moduleCode.toLowerCase().includes(q)
      );
    });
    return list;
  }, [modules, search, statusFilter]);

  const activeList =
    tab === "modules"
      ? filteredModules
      : tab === "materials"
        ? filteredMaterials
        : tab === "programs"
          ? filteredPrograms
          : filteredWeightModules;

  const pagedModules = useMemo(
    () => paginateItems(filteredModules, page, pageSize),
    [filteredModules, page, pageSize]
  );
  const pagedMaterials = useMemo(
    () => paginateItems(filteredMaterials, page, pageSize),
    [filteredMaterials, page, pageSize]
  );
  const pagedPrograms = useMemo(
    () => paginateItems(filteredPrograms, page, pageSize),
    [filteredPrograms, page, pageSize]
  );
  const pagedWeights = useMemo(
    () => paginateItems(filteredWeightModules, page, pageSize),
    [filteredWeightModules, page, pageSize]
  );

  const detailModule = useMemo(
    () => (detailModId !== null ? modules.find((m) => m.id === detailModId) || null : null),
    [modules, detailModId]
  );
  const detailRelation = useMemo(
    () =>
      detailModule
        ? getEntityRelationSummary(snapshot, "module", detailModule.id)
        : null,
    [snapshot, detailModule]
  );

  const picUsers = useMemo(() => {
    const rank = (role: string) =>
      role === "kepala_admin" ? 0 : role === "admin" ? 1 : role === "trainer" ? 2 : 9;
    return users
      .filter(
        (u) =>
          (u.isActive !== false &&
            (u.role === "kepala_admin" || u.role === "admin" || u.role === "trainer")) ||
          (modTrainerId && u.id === modTrainerId)
      )
      .sort((a, b) => rank(a.role) - rank(b.role) || a.fullName.localeCompare(b.fullName, "id"));
  }, [users, modTrainerId]);

  const openCreateMod = () => {
    const code = `MOD-OPS-${100 + modules.length + 1}`;
    const tId = trainingNames.find((t) => t.isActive)?.id || 1;
    const trId = currentUser.id || trainers[0]?.id || "";
    const st: ApprovalStatus =
      currentUser.role === "kepala_admin" ? "Approved" : "Pending Verification";
    setEditingModId(null);
    setFormErr(null);
    setModCode(code);
    setModTitle("");
    setModSummary("");
    setModTrnId(tId);
    setModTrainerId(trId);
    setModHours(16);
    setModPassing(75);
    setModStatus(st);
    setInitialSig(`${code}|||${tId}|${trId}|16|75|${st}`);
    setModModalOpen(true);
  };

  const openEditMod = (m: ModuleItem) => {
    setEditingModId(m.id);
    setFormErr(null);
    const trId = m.ownerTrainerId || m.createdBy;
    setModCode(m.moduleCode);
    setModTitle(m.moduleTitle);
    setModSummary(m.syllabusSummary);
    setModTrnId(m.trainingNameId);
    setModTrainerId(trId);
    setModHours(m.standardHours);
    setModPassing(m.passingGrade);
    setModStatus(m.verificationStatus);
    setInitialSig(
      `${m.moduleCode}|${m.moduleTitle}|${m.syllabusSummary}|${m.trainingNameId}|${trId}|${m.standardHours}|${m.passingGrade}|${m.verificationStatus}`
    );
    setModModalOpen(true);
  };

  const handleSaveMod = (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr(null);
    if (!modCode.trim() || !modTitle.trim() || !modSummary.trim()) {
      setFormErr("Kode modul, judul modul, dan ringkasan silabus wajib diisi.");
      return;
    }
    const payload = {
      moduleCode: modCode.trim(),
      moduleTitle: modTitle.trim(),
      syllabusSummary: modSummary.trim(),
      trainingNameId: modTrnId,
      ownerTrainerId: modTrainerId,
      standardHours: Math.max(1, Number(modHours) || 8),
      passingGrade: Math.min(100, Math.max(0, Number(modPassing) || 75)),
      verificationStatus: modStatus,
    };
    const res =
      editingModId !== null
        ? updateModule(editingModId, payload)
        : addModule({ ...payload, createdBy: currentUser.id });
    if (res.ok) {
      setModModalOpen(false);
      notify({
        type: "success",
        title: editingModId !== null ? "Modul Diperbarui" : "Modul Dibuat",
        message: `Modul ${payload.moduleCode} tersinkronisasi.`,
        category: "Kurikulum",
      });
    } else {
      setFormErr(res.error || "Gagal menyimpan modul.");
    }
  };

  const handleArchiveMod = async (m: ModuleItem) => {
    const ok = await confirm({
      title: `Arsipkan Modul ${m.moduleCode}?`,
      message:
        "Modul berstatus Archived tidak muncul di penjadwalan baru, namun histori nilai peserta dan sertifikat tetap utuh.",
      confirmLabel: "Ya, Arsipkan",
      variant: "warning",
    });
    if (!ok) return;
    const res = verifyModule(m.id, "Archived");
    if (res.ok) {
      notify({
        type: "success",
        title: "Modul Diarsipkan",
        message: `${m.moduleCode} kini berstatus Archived.`,
        category: "Kurikulum",
      });
    } else if (res.error) {
      notify({
        type: "error",
        title: "Gagal Mengarsipkan Modul",
        message: res.error,
        category: "Kurikulum",
      });
    }
  };

  if (!allowed) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-2">
        <ShieldAlert className="w-8 h-8 text-rose-500 mx-auto" />
        <h2 className="text-base font-bold text-slate-900">Akses Kurikulum Dibatasi</h2>
        <p className="text-xs text-slate-500">
          Silakan masuk sebagai Trainer, Admin, atau Kepala Admin.
        </p>
      </div>
    );
  }

  const moduleColumns: RepositoryColumn<ModuleItem>[] = [
    {
      key: "code",
      header: "Kode & ID",
      render: (m) => (
        <div>
          <span className="font-mono font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
            {m.moduleCode}
          </span>
          <div className="text-[10px] text-slate-400 font-mono mt-0.5">ID #{m.id}</div>
        </div>
      ),
    },
    {
      key: "title",
      header: "Modul & Program Training",
      render: (m) => (
        <div className="min-w-[220px]">
          <div className="font-semibold text-slate-900">{m.moduleTitle}</div>
          <div className="text-[11px] text-slate-500 truncate max-w-[320px]">
            {getTrainingTitle(m.trainingNameId)}
          </div>
        </div>
      ),
    },
    {
      key: "owner",
      header: "PIC & Relasi",
      render: (m) => {
        const rel = getEntityRelationSummary(snapshot, "module", m.id);
        return (
          <div className="text-[11px]">
            <div className="font-semibold text-slate-800">
              {getUserName(m.ownerTrainerId || m.createdBy)}
            </div>
            <div className="text-slate-500">
              {m.totalMaterials} Materi • KKM {m.passingGrade} • {rel.totalReferences} Relasi
            </div>
          </div>
        );
      },
    },
    {
      key: "status",
      header: "Status Lifecycle",
      render: (m) => <RepositoryStatusBadge status={m.verificationStatus} />,
    },
  ];

  const materialColumns: RepositoryColumn<ModuleMaterial>[] = [
    {
      key: "seq",
      header: "Urutan",
      render: (mat) => (
        <span className="font-mono font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-800">
          #{mat.sequenceOrder}
        </span>
      ),
    },
    {
      key: "title",
      header: "Judul Materi",
      render: (mat) => (
        <div>
          <div className="font-semibold text-slate-900">{mat.materialTitle}</div>
          <div className="text-[11px] text-slate-500">{getModuleTitle(mat.moduleId)}</div>
        </div>
      ),
    },
    {
      key: "type",
      header: "Tipe & Durasi",
      render: (mat) => (
        <span className="font-medium text-slate-700">
          {[mat.contentType, formatOptionalMinutes(mat.estimatedMinutes, "short")]
            .filter(Boolean)
            .join(" • ")}
        </span>
      ),
    },
    {
      key: "req",
      header: "Sifat",
      render: (mat) => (
        <RepositoryStatusBadge status={mat.isMandatory === false ? "Opsional" : "Wajib"} />
      ),
    },
  ];

  const programColumns: RepositoryColumn<TieredSchoolProgram>[] = [
    {
      key: "code",
      header: "Kode Program",
      render: (p) => (
        <span className="font-mono font-bold px-2 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200">
          {p.programCode}
        </span>
      ),
    },
    {
      key: "title",
      header: "Megavision Future Leader",
      render: (p) => (
        <div>
          <div className="font-semibold text-slate-900">{p.title}</div>
          <div className="text-[11px] text-slate-500">
            {p.targetLevel || "-"} • PIC: {getUserName(p.ownerTrainerId)}
          </div>
        </div>
      ),
    },
    {
      key: "sessions",
      header: "Sesi & Rilis",
      render: (p) => (
        <span className="font-medium text-slate-700 tabular-nums">
          {p.sessions.length} Sesi (
          {p.sessions.filter((s) => s.status === "Published").length} Published)
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (p) => <RepositoryStatusBadge status={p.status} />,
    },
  ];

  const weightColumns: RepositoryColumn<ModuleItem>[] = [
    {
      key: "mod",
      header: "Modul",
      render: (m) => (
        <div>
          <span className="font-mono text-[11px] font-bold text-blue-700">
            {m.moduleCode}
          </span>
          <div className="font-semibold text-slate-900">{m.moduleTitle}</div>
        </div>
      ),
    },
    {
      key: "cats",
      header: "Kategori Evaluasi Aktif & Bobot",
      render: (m) => {
        const w = moduleWeights[m.id] || {};
        const cats = moduleEnabledCategories[m.id] || [];
        return (
          <div className="flex flex-wrap gap-1.5">
            {cats.length === 0 ? (
              <span className="text-slate-400">Belum ada kategori aktif</span>
            ) : (
              cats.map((c) => (
                <span
                  key={c}
                  className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[10px] font-semibold text-slate-700 tabular-nums"
                >
                  {c}: {w[c] || 0}%
                </span>
              ))
            )}
          </div>
        );
      },
    },
    {
      key: "mode",
      header: "Mode Penilaian",
      render: (m) => {
        const cfg = moduleWeightModes[m.id];
        return (
          <span className="text-[11px] font-medium text-slate-600 uppercase">
            {cfg?.categoryMode || "auto"}
          </span>
        );
      },
    },
  ];

  const resetFilters = () => {
    setSearch("");
    setStatusFilter("ALL");
    setModuleFilter("ALL");
    setPage(1);
  };

  return (
    <div className="space-y-5">
      <RepositoryShellHeader
        breadcrumbs={[{ label: "Kurikulum & Pembelajaran" }]}
        title="Kurikulum & Pembelajaran"
        description="Kelola Modul Pelatihan (lengkap lifecycle Draft → Approved → Archived), Materi Silabus, Megavision Future Leader, serta Konfigurasi Bobot & Kategori Evaluasi."
        totalCount={activeList.length}
        icon={<BookOpen className="w-5 h-5" />}
        primaryAction={
          canEdit
            ? { label: "Buat Modul Baru", onClick: openCreateMod }
            : undefined
        }
        secondaryActions={
          canEdit ? (
            <Link
              href="/modules"
              onClick={() => dispatchNavigationStart("/modules")}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
            >
              <GraduationCap className="w-3.5 h-3.5 text-blue-600" />
              <span>Workspace Modul Penuh</span>
            </Link>
          ) : undefined
        }
        tabs={[
          {
            key: "modules",
            label: "Modul Pelatihan",
            count: modules.length,
            badgeVariant:
              modules.filter((m) => m.verificationStatus === "Pending Verification").length > 0
                ? "warning"
                : "default",
          },
          { key: "materials", label: "Materi Pembelajaran", count: materials.length },
          { key: "programs", label: "Megavision Future Leader", count: tieredPrograms.length },
          { key: "weights", label: "Bobot & Kategori Penilaian", count: modules.length },
        ]}
        activeTabKey={tab}
        onSelectTab={(k) => {
          setTab(k as CurrTab);
          resetFilters();
        }}
      />

      <RepositoryToolbar
        search={search}
        onSearchChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
        searchPlaceholder="Cari judul, kode, program training, atau trainer..."
        statusFilter={statusFilter}
        onStatusFilterChange={(val) => {
          setStatusFilter(val);
          setPage(1);
        }}
        statusOptions={
          tab === "materials"
            ? [
                { value: "ALL", label: "Semua Sifat" },
                { value: "MANDATORY", label: "Materi Wajib" },
                { value: "OPTIONAL", label: "Opsional" },
              ]
            : tab === "programs"
              ? [
                  { value: "ALL", label: "Semua Status" },
                  { value: "Active", label: "Active" },
                  { value: "Draft", label: "Draft" },
                  { value: "Archived", label: "Archived" },
                ]
              : [
                  { value: "ALL", label: "Semua Status" },
                  { value: "Approved", label: "Approved" },
                  { value: "Done", label: "Done" },
                  { value: "Pending Verification", label: "Pending Verification" },
                  { value: "Draft", label: "Draft" },
                  { value: "Rejected", label: "Rejected" },
                  { value: "Archived", label: "Archived" },
                ]
        }
        relationLabel={tab === "materials" ? "Modul" : "Program"}
        relationFilter={moduleFilter}
        onRelationFilterChange={
          tab === "modules" || tab === "materials"
            ? (val) => {
                setModuleFilter(val);
                setPage(1);
              }
            : undefined
        }
        relationOptions={
          tab === "materials"
            ? [
                { value: "ALL", label: "Semua Modul" },
                ...modules.map((m) => ({
                  value: String(m.id),
                  label: `${m.moduleCode} — ${m.moduleTitle}`,
                })),
              ]
            : tab === "modules"
              ? [
                  { value: "ALL", label: "Semua Program Training" },
                  ...trainingNames.map((t) => ({
                    value: String(t.id),
                    label: `${t.trainingCode} — ${t.trainingTitle}`,
                  })),
                ]
              : undefined
        }
        sortBy={sortBy}
        onSortByChange={setSortBy}
        sortOptions={[
          { value: "id", label: "ID / Urutan" },
          { value: "title", label: "Judul" },
          ...(tab === "modules" ? [{ value: "hours", label: "Standar Jam" }] : []),
        ]}
        sortDir={sortDir}
        onSortDirToggle={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
        pageSize={pageSize}
        onPageSizeChange={(sz) => {
          setPageSize(sz);
          setPage(1);
        }}
        onResetFilters={resetFilters}
        hasActiveFilters={Boolean(search) || statusFilter !== "ALL" || moduleFilter !== "ALL"}
      />

      {tab === "modules" && (
        <RepositoryDataTable
          rows={pagedModules.slice}
          columns={moduleColumns}
          keyExtractor={(m) => m.id}
          totalItems={pagedModules.totalItems}
          currentPage={pagedModules.currentPage}
          totalPages={pagedModules.totalPages}
          startIndex={pagedModules.startIndex}
          endIndex={pagedModules.endIndex}
          onPageChange={setPage}
          isLoading={!isStoreHydrated}
          onRowClick={(m) => setDetailModId(m.id)}
          onResetFilters={resetFilters}
          renderRowActions={(m) => (
            <>
              <button
                type="button"
                onClick={() => setDetailModId(m.id)}
                className="px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold inline-flex items-center gap-1"
              >
                <Eye className="w-3 h-3" />
                <span>Detail</span>
              </button>
              {canApprove && m.verificationStatus === "Pending Verification" && (
                <button
                  type="button"
                  onClick={() => {
                    const res = verifyModule(m.id, "Approved");
                    if (!res.ok) {
                      notify({
                        type: "error",
                        title: "Gagal Menyetujui Modul",
                        message: res.error || "Persetujuan modul gagal diproses.",
                        category: "Kurikulum",
                      });
                      return;
                    }
                    notify({
                      type: "success",
                      title: "Modul Disetujui",
                      message: `${m.moduleCode} berstatus Approved.`,
                      category: "Kurikulum",
                    });
                  }}
                  className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold inline-flex items-center gap-1"
                >
                  <CheckCircle2 className="w-3 h-3" />
                  <span>Approve</span>
                </button>
              )}
              {canEdit && (
                <>
                  <button
                    type="button"
                    onClick={() => openEditMod(m)}
                    className="p-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700"
                    title="Edit Modul"
                  >
                    <SquarePen className="w-3.5 h-3.5" />
                  </button>
                  {m.verificationStatus !== "Archived" && (
                    <button
                      type="button"
                      onClick={() => handleArchiveMod(m)}
                      className="p-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800"
                      title="Arsipkan Modul"
                    >
                      <Archive className="w-3.5 h-3.5" />
                    </button>
                  )}
                </>
              )}
            </>
          )}
        />
      )}

      {tab === "materials" && (
        <RepositoryDataTable
          rows={pagedMaterials.slice}
          columns={materialColumns}
          keyExtractor={(mat) => mat.id}
          totalItems={pagedMaterials.totalItems}
          currentPage={pagedMaterials.currentPage}
          totalPages={pagedMaterials.totalPages}
          startIndex={pagedMaterials.startIndex}
          endIndex={pagedMaterials.endIndex}
          onPageChange={setPage}
          isLoading={!isStoreHydrated}
          onResetFilters={resetFilters}
          renderRowActions={(mat) => (
            <Link
              href={`/modules/${mat.moduleId}`}
              onClick={() => dispatchNavigationStart(`/modules/${mat.moduleId}`)}
              className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-blue-600 text-white font-semibold text-[11px]"
            >
              Kelola di Silabus
            </Link>
          )}
        />
      )}

      {tab === "programs" && (
        <RepositoryDataTable
          rows={pagedPrograms.slice}
          columns={programColumns}
          keyExtractor={(p) => p.id}
          totalItems={pagedPrograms.totalItems}
          currentPage={pagedPrograms.currentPage}
          totalPages={pagedPrograms.totalPages}
          startIndex={pagedPrograms.startIndex}
          endIndex={pagedPrograms.endIndex}
          onPageChange={setPage}
          isLoading={!isStoreHydrated}
          onResetFilters={resetFilters}
          renderRowActions={() => (
            <Link
              href="/modules?section=programs"
              onClick={() => dispatchNavigationStart("/modules?section=programs")}
              className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-blue-600 text-white font-semibold text-[11px]"
            >
              Kelola Sesi Berjenjang
            </Link>
          )}
        />
      )}

      {tab === "weights" && (
        <RepositoryDataTable
          rows={pagedWeights.slice}
          columns={weightColumns}
          keyExtractor={(m) => m.id}
          totalItems={pagedWeights.totalItems}
          currentPage={pagedWeights.currentPage}
          totalPages={pagedWeights.totalPages}
          startIndex={pagedWeights.startIndex}
          endIndex={pagedWeights.endIndex}
          onPageChange={setPage}
          isLoading={!isStoreHydrated}
          onResetFilters={resetFilters}
          renderRowActions={(m) =>
            canEdit ? (
              <button
                type="button"
                onClick={() => {
                  setWeightEditModId(m.id);
                  setDraftWeights(
                    moduleWeights[m.id] || {
                      "Pilihan Ganda": 25,
                      Esay: 20,
                      Tugas: 25,
                      "Teka Teki Silang": 15,
                      Games: 15,
                    }
                  );
                }}
                className="px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 font-semibold text-[11px]"
              >
                Atur Bobot
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setDetailModId(m.id)}
                className="px-2.5 py-1 rounded-lg border border-slate-200 text-slate-700 font-semibold text-[11px]"
              >
                Detail
              </button>
            )
          }
        />
      )}

      {/* Module Relation Detail Drawer */}
      <RepositoryDetailDrawer
        open={Boolean(detailModule)}
        onClose={() => setDetailModId(null)}
        title={detailModule?.moduleTitle || ""}
        subtitle={
          detailModule
            ? `${detailModule.moduleCode} • ${getTrainingTitle(detailModule.trainingNameId)}`
            : ""
        }
        recordId={detailModule ? String(detailModule.id) : ""}
        status={detailModule?.verificationStatus}
        generalFields={
          detailModule
            ? [
                { label: "Kode Modul", value: detailModule.moduleCode },
                { label: "Program Training", value: getTrainingTitle(detailModule.trainingNameId) },
                {
                  label: "PIC",
                  value: getUserName(detailModule.ownerTrainerId || detailModule.createdBy),
                },
                {
                  label: "Standar Jam & KKM",
                  value: `${detailModule.standardHours} Jam • KKM ${detailModule.passingGrade}`,
                },
                { label: "Ringkasan Silabus", value: detailModule.syllabusSummary, fullWidth: true },
              ]
            : []
        }
        relations={
          detailRelation?.links.map((l) => ({
            label: l.label,
            count: l.count,
            href: l.href,
            description: "Navigasi langsung ke data terkait modul ini.",
          })) || []
        }
        auditLogs={detailRelation?.matchingAuditLogs || []}
        footerActions={
          detailModule && (
            <>
              <Link
                href={`/modules/${detailModule.id}`}
                onClick={() => dispatchNavigationStart(`/modules/${detailModule.id}`)}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Kelola Sub-Materi Dinamis</span>
              </Link>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    const m = detailModule;
                    setDetailModId(null);
                    openEditMod(m);
                  }}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                >
                  Edit Modul
                </button>
              )}
            </>
          )
        }
      />

      {/* Create / Edit Module Modal */}
      <RepositoryModalForm
        open={modModalOpen}
        onClose={() => setModModalOpen(false)}
        title={editingModId ? `Edit Modul #${editingModId}` : "Buat Modul Pelatihan Baru"}
        subtitle="Pilih Program Training dan PIC penanggung jawab; perubahan langsung sinkron ke seluruh fitur LMS."
        onSubmit={handleSaveMod}
        submitLabel={editingModId ? "Simpan Perubahan" : "Simpan Modul"}
        isDirty={
          `${modCode}|${modTitle}|${modSummary}|${modTrnId}|${modTrainerId}|${modHours}|${modPassing}|${modStatus}` !==
          initialSig
        }
        validationError={formErr}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Kode Modul <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                required
                value={modCode}
                onChange={(e) => setModCode(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Status Lifecycle <span className="text-rose-600">*</span>
              </label>
              <select
                value={modStatus}
                onChange={(e) => setModStatus(e.target.value as ApprovalStatus)}
                disabled={currentUser.role !== "kepala_admin" && modStatus === "Approved"}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white disabled:bg-slate-100"
              >
                <option value="Draft">Draft</option>
                <option value="Pending Verification">Pending Verification</option>
                {currentUser.role === "kepala_admin" && (
                  <>
                    <option value="Approved">Approved</option>
                    <option value="Rejected">Rejected</option>
                  </>
                )}
                <option value="Done">Done</option>
                <option value="Archived">Archived</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <SearchableSelect
              label="Program Training (Master Data)"
              required
              value={String(modTrnId)}
              onChange={(v) => setModTrnId(Number(v))}
              options={trainingNames
                .filter((t) => t.isActive || t.id === modTrnId)
                .map((t) => ({
                  value: String(t.id),
                  label: `${t.trainingCode} — ${t.trainingTitle}`,
                  hint: t.defaultMethod,
                }))}
            />
            <SearchableSelect
              label="PIC"
              required
              value={modTrainerId}
              onChange={setModTrainerId}
              options={picUsers.map((u) => ({
                value: u.id,
                label: u.fullName,
                hint: u.email,
              }))}
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Judul Modul <span className="text-rose-600">*</span>
            </label>
            <input
              type="text"
              required
              value={modTitle}
              onChange={(e) => setModTitle(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Ringkasan Silabus <span className="text-rose-600">*</span>
            </label>
            <textarea
              rows={3}
              required
              value={modSummary}
              onChange={(e) => setModSummary(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />
          </div>

          <div className="grid grid-cols-2 gap-3.5">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Standar Jam <span className="text-rose-600">*</span>
              </label>
              <input
                type="number"
                min={1}
                required
                value={modHours}
                onChange={(e) => setModHours(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                KKM / Passing Grade <span className="text-rose-600">*</span>
              </label>
              <input
                type="number"
                min={0}
                max={100}
                required
                value={modPassing}
                onChange={(e) => setModPassing(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold"
              />
            </div>
          </div>
        </div>
      </RepositoryModalForm>

      {/* Weight Editor Modal */}
      <RepositoryModalForm
        open={weightEditModId !== null}
        onClose={() => setWeightEditModId(null)}
        title={`Konfigurasi Bobot Evaluasi — ${
          weightEditModId ? getModuleTitle(weightEditModId) : ""
        }`}
        subtitle="Pastikan bobot untuk kategori evaluasi aktif berjumlah 100%."
        onSubmit={(e) => {
          e.preventDefault();
          if (weightEditModId === null) return;
          const res = updateModuleWeights(weightEditModId, draftWeights);
          if (!res.ok) {
            notify({
              type: "error",
              title: "Validasi Bobot Gagal",
              message: res.message || "Total bobot kategori aktif harus tepat 100%.",
              category: "Kurikulum",
            });
            return;
          }
          setWeightEditModId(null);
          notify({
            type: "success",
            title: "Bobot Disimpan",
            message: "Komposisi bobot modul diperbarui & nilai peserta direkonsiliasi.",
            category: "Kurikulum",
          });
        }}
        submitLabel="Simpan Bobot"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {QUIZ_CATEGORIES.map((cat) => (
            <div key={cat} className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <label className="block font-semibold text-slate-700 mb-1">
                {cat} (%)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                value={draftWeights[cat] || 0}
                onChange={(e) =>
                  setDraftWeights({
                    ...draftWeights,
                    [cat]: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                  })
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-bold"
              />
            </div>
          ))}
        </div>
      </RepositoryModalForm>
    </div>
  );
}
