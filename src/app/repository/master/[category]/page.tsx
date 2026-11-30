"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  Archive,
  ArrowRight,
  Briefcase,
  Building2,
  Eye,
  Layers,
  MapPin,
  RotateCcw,
  ShieldAlert,
  SquarePen,
} from "lucide-react";
import { TrainingMethod, useLMS } from "@/context/LMSContext";
import { useFeedback } from "@/context/FeedbackContext";
import {
  canAccessMasterCategory,
  getEntityRelationSummary,
  MASTER_CATEGORIES,
  MasterCategorySlug,
  paginateItems,
} from "@/lib/lms-repository";
import {
  DetailFieldItem,
  RepositoryColumn,
  RepositoryDataTable,
  RepositoryDetailDrawer,
  RepositoryModalForm,
  RepositoryShellHeader,
  RepositoryStatusBadge,
  RepositoryToolbar,
} from "@/components/repository";

interface UnifiedMasterRow {
  id: number;
  codeOrMeta: string;
  secondaryLabel: string;
  title: string;
  isActive: boolean;
  defaultMethod?: TrainingMethod;
  levelRank?: number;
  relationCount: number;
  relationSummaryText: string;
}

const CATEGORY_ICON: Record<MasterCategorySlug, React.ReactNode> = {
  companies: <Building2 className="w-5 h-5" />,
  placements: <MapPin className="w-5 h-5" />,
  positions: <Briefcase className="w-5 h-5" />,
  levels: <Layers className="w-5 h-5" />,
  programs: <Layers className="w-5 h-5 text-purple-600" />,
};

export default function RepositoryMasterCategoryPage() {
  const params = useParams();
  const rawSlug = String(params?.category || "companies") as MasterCategorySlug;
  const slug: MasterCategorySlug = MASTER_CATEGORIES.some((c) => c.slug === rawSlug)
    ? rawSlug
    : "companies";

  const store = useLMS();
  const { notify, confirm } = useFeedback();
  const { currentUser, isStoreHydrated } = store;

  const meta = MASTER_CATEGORIES.find((m) => m.slug === slug) || MASTER_CATEGORIES[0];
  const hasCategoryAccess = canAccessMasterCategory(currentUser.role, slug);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [sortBy, setSortBy] = useState("id");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [detailRowId, setDetailRowId] = useState<number | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [field1, setField1] = useState("");
  const [field2, setField2] = useState("");
  const [method, setMethod] = useState<TrainingMethod>("Offline");
  const [initialSignature, setInitialSignature] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const insp = Number(new URLSearchParams(window.location.search).get("inspect"));
    if (insp) setDetailRowId(insp);
  }, [slug]);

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

  const relationEntityKey =
    slug === "companies"
      ? "company"
      : slug === "placements"
        ? "placement"
        : slug === "positions"
          ? "position"
          : slug === "levels"
            ? "level"
            : "program";

  const rows: UnifiedMasterRow[] = useMemo(() => {
    if (slug === "companies") {
      return store.companies.map((c) => {
        const rel = getEntityRelationSummary(snapshot, "company", c.id);
        return {
          id: c.id,
          codeOrMeta: c.companyCode,
          secondaryLabel: "Kode Perusahaan",
          title: c.companyName,
          isActive: c.isActive,
          relationCount: rel.totalReferences,
          relationSummaryText: rel.links.map((l) => `${l.count} ${l.label}`).join(" • "),
        };
      });
    }
    if (slug === "placements") {
      return store.placements.map((p) => {
        const rel = getEntityRelationSummary(snapshot, "placement", p.id);
        return {
          id: p.id,
          codeOrMeta: p.region,
          secondaryLabel: "Wilayah / Region",
          title: p.placementName,
          isActive: p.isActive,
          relationCount: rel.totalReferences,
          relationSummaryText: rel.links
            .filter((l) => l.count > 0)
            .map((l) => `${l.count} ${l.label}`)
            .join(" • ") || "Belum ada relasi",
        };
      });
    }
    if (slug === "positions") {
      return store.jobPositions.map((jp) => {
        const rel = getEntityRelationSummary(snapshot, "position", jp.id);
        return {
          id: jp.id,
          codeOrMeta: jp.department,
          secondaryLabel: "Departemen",
          title: jp.positionName,
          isActive: jp.isActive,
          relationCount: rel.totalReferences,
          relationSummaryText: rel.links
            .filter((l) => l.count > 0)
            .map((l) => `${l.count} ${l.label}`)
            .join(" • ") || "Belum ada relasi",
        };
      });
    }
    if (slug === "levels") {
      return store.jobLevels.map((jl) => {
        const rel = getEntityRelationSummary(snapshot, "level", jl.id);
        return {
          id: jl.id,
          codeOrMeta: `Rank ${jl.levelRank}`,
          secondaryLabel: "Peringkat",
          title: jl.levelName,
          levelRank: jl.levelRank,
          isActive: jl.isActive,
          relationCount: rel.totalReferences,
          relationSummaryText: rel.links
            .filter((l) => l.count > 0)
            .map((l) => `${l.count} ${l.label}`)
            .join(" • ") || "Belum ada relasi",
        };
      });
    }
    return store.trainingNames.map((t) => {
      const rel = getEntityRelationSummary(snapshot, "program", t.id);
      return {
        id: t.id,
        codeOrMeta: t.trainingCode,
        secondaryLabel: t.defaultMethod,
        title: t.trainingTitle,
        defaultMethod: t.defaultMethod,
        isActive: t.isActive,
        relationCount: rel.totalReferences,
        relationSummaryText: rel.links
          .filter((l) => l.count > 0)
          .map((l) => `${l.count} ${l.label}`)
          .join(" • ") || "Belum dipakai modul",
      };
    });
  }, [slug, store.companies, store.placements, store.jobPositions, store.jobLevels, store.trainingNames, snapshot]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = rows.filter((r) => {
      if (statusFilter === "ACTIVE" && !r.isActive) return false;
      if (statusFilter === "ARCHIVED" && r.isActive) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.codeOrMeta.toLowerCase().includes(q) ||
        String(r.id).includes(q) ||
        r.relationSummaryText.toLowerCase().includes(q)
      );
    });
    const sorted = [...list].sort((a, b) => {
      if (sortBy === "title") return a.title.localeCompare(b.title);
      if (sortBy === "code") return a.codeOrMeta.localeCompare(b.codeOrMeta);
      if (sortBy === "relations") return a.relationCount - b.relationCount;
      return a.id - b.id;
    });
    return sortDir === "desc" ? sorted.reverse() : sorted;
  }, [rows, search, statusFilter, sortBy, sortDir]);

  const paged = useMemo(
    () => paginateItems(filtered, page, pageSize),
    [filtered, page, pageSize]
  );

  const detailRow = useMemo(
    () => (detailRowId !== null ? rows.find((r) => r.id === detailRowId) || null : null),
    [rows, detailRowId]
  );

  const detailRelation = useMemo(
    () =>
      detailRow
        ? getEntityRelationSummary(snapshot, relationEntityKey, detailRow.id)
        : null,
    [snapshot, relationEntityKey, detailRow]
  );

  const openCreateModal = () => {
    setEditingId(null);
    setFormError(null);
    const nextCode =
      slug === "companies"
        ? `CMP-${String(rows.length + 1).padStart(2, "0")}`
        : slug === "programs"
          ? `TRN-${String(rows.length + 1).padStart(2, "0")}`
          : slug === "levels"
            ? String(rows.length + 1)
            : "";
    const defTitle = "";
    const defMethod: TrainingMethod = "Offline";
    setField1(nextCode);
    setField2(defTitle);
    setMethod(defMethod);
    setInitialSignature(`${nextCode}|${defTitle}|${defMethod}`);
    setModalOpen(true);
  };

  const openEditModal = (row: UnifiedMasterRow) => {
    setEditingId(row.id);
    setFormError(null);
    const f1 =
      slug === "levels"
        ? String(row.levelRank || 1)
        : slug === "placements" || slug === "positions"
          ? row.title
          : row.codeOrMeta;
    const f2 =
      slug === "placements" || slug === "positions" ? row.codeOrMeta : row.title;
    const m: TrainingMethod = row.defaultMethod || "Offline";
    setField1(f1);
    setField2(f2);
    setMethod(m);
    setInitialSignature(`${f1}|${f2}|${m}`);
    setModalOpen(true);
  };

  const handleToggleArchive = async (row: UnifiedMasterRow) => {
    if (row.isActive && row.relationCount > 0) {
      const ok = await confirm({
        title: `Arsipkan ${meta.singularLabel} "${row.title}"?`,
        message: `Data ini sedang direferensikan oleh ${row.relationCount} record terkait (${row.relationSummaryText}). Mengarsipkan data menjaga histori tetap aman namun menyembunyikannya dari form input baru.`,
        confirmLabel: "Ya, Arsipkan",
        variant: "warning",
      });
      if (!ok) return;
    }

    const res =
      slug === "companies"
        ? store.toggleMasterCompanyStatus(row.id)
        : slug === "placements"
          ? store.toggleMasterPlacementStatus(row.id)
          : slug === "positions"
            ? store.toggleMasterJobPositionStatus(row.id)
            : slug === "levels"
              ? store.toggleMasterJobLevelStatus(row.id)
              : store.toggleMasterTrainingNameStatus(row.id);

    if (res.ok) {
      notify({
        type: "success",
        title: row.isActive ? "Data Diarsipkan" : "Data Diaktifkan",
        message: `${meta.singularLabel} "${row.title}" berhasil diperbarui.`,
        category: "Master Data",
      });
    } else {
      notify({
        type: "error",
        title: "Operasi Gagal",
        message: res.error || "Gagal mengubah status data.",
        category: "Master Data",
      });
    }
  };

  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    let res: { ok: boolean; error?: string } = { ok: false };

    if (slug === "companies") {
      res =
        editingId !== null
          ? store.updateMasterCompany(editingId, { companyCode: field1, companyName: field2 })
          : store.addMasterCompany(field1, field2);
    } else if (slug === "placements") {
      res =
        editingId !== null
          ? store.updateMasterPlacement(editingId, { placementName: field1, region: field2 })
          : store.addMasterPlacement(field1, field2);
    } else if (slug === "positions") {
      res =
        editingId !== null
          ? store.updateMasterJobPosition(editingId, { positionName: field1, department: field2 })
          : store.addMasterJobPosition(field1, field2);
    } else if (slug === "levels") {
      const rankNum = Number(field1);
      if (isNaN(rankNum) || rankNum < 1) {
        setFormError("Peringkat (Rank) wajib berupa angka minimal 1.");
        return;
      }
      res =
        editingId !== null
          ? store.updateMasterJobLevel(editingId, { levelRank: rankNum, levelName: field2 })
          : store.addMasterJobLevel(field2, rankNum);
    } else {
      res =
        editingId !== null
          ? store.updateMasterTrainingName(editingId, {
              trainingCode: field1,
              trainingTitle: field2,
              defaultMethod: method,
            })
          : store.addMasterTrainingName(field1, field2, method);
    }

    if (res.ok) {
      setModalOpen(false);
      notify({
        type: "success",
        title: editingId !== null ? "Master Data Diperbarui" : "Master Data Ditambahkan",
        message: `${meta.singularLabel} berhasil disimpan dan disinkronkan ke seluruh sistem.`,
        category: "Master Data",
      });
    } else {
      setFormError(res.error || "Validasi input gagal.");
    }
  };

  const tabs = MASTER_CATEGORIES.filter((c) =>
    canAccessMasterCategory(currentUser.role, c.slug)
  ).map((c) => ({
    key: c.slug,
    label: c.label,
    href: c.href,
    count:
      c.slug === "companies"
        ? store.companies.length
        : c.slug === "placements"
          ? store.placements.length
          : c.slug === "positions"
            ? store.jobPositions.length
            : c.slug === "levels"
              ? store.jobLevels.length
              : store.trainingNames.length,
  }));

  if (!hasCategoryAccess) {
    return (
      <div className="bg-white rounded-2xl border border-amber-200 p-8 text-center space-y-3">
        <ShieldAlert className="w-8 h-8 text-amber-500 mx-auto" />
        <h2 className="text-base font-bold text-slate-900">
          Kategori Master Data Terbatas ({meta.label})
        </h2>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Sesuai aturan RBAC, Trainer berwenang mengelola <strong>Master Program Pelatihan</strong>, sedangkan kategori HR/Perusahaan dikelola oleh Admin Operasional &amp; Kepala Admin.
        </p>
        <Link
          href="/repository/master/programs"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold"
        >
          <span>Buka Master Program Pelatihan</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>
    );
  }

  const columns: RepositoryColumn<UnifiedMasterRow>[] = [
    {
      key: "id",
      header: "ID",
      widthClass: "w-16",
      render: (r) => (
        <span className="font-mono text-slate-500 font-semibold">#{r.id}</span>
      ),
    },
    {
      key: "code",
      header:
        slug === "companies"
          ? "Kode"
          : slug === "placements"
            ? "Region"
            : slug === "positions"
              ? "Departemen"
              : slug === "levels"
                ? "Rank"
                : "Kode & Metode",
      render: (r) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-800">
            {r.codeOrMeta}
          </span>
          {r.defaultMethod && (
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200">
              {r.defaultMethod}
            </span>
          )}
        </div>
      ),
    },
    {
      key: "title",
      header: `Nama ${meta.singularLabel}`,
      render: (r) => (
        <span className="font-semibold text-slate-900">{r.title}</span>
      ),
    },
    {
      key: "relations",
      header: "Relasi Terhubung",
      render: (r) => (
        <span className="text-[11px] text-slate-600">{r.relationSummaryText}</span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (r) => (
        <RepositoryStatusBadge status={r.isActive ? "Aktif" : "Diarsipkan"} />
      ),
    },
  ];

  const editingRow = editingId !== null ? rows.find((r) => r.id === editingId) : null;
  const generalDetailFields: DetailFieldItem[] = detailRow
    ? [
        { label: `Nama ${meta.singularLabel}`, value: detailRow.title, fullWidth: true },
        { label: detailRow.secondaryLabel, value: detailRow.codeOrMeta },
        {
          label: "Status Referensi",
          value: <RepositoryStatusBadge status={detailRow.isActive ? "Aktif" : "Diarsipkan"} />,
        },
        ...(detailRow.defaultMethod
          ? [{ label: "Metode Pelaksanaan Bawaan", value: detailRow.defaultMethod }]
          : []),
        {
          label: "Total Penggunaan di Sistem",
          value: `${detailRow.relationCount} record aktif/historis`,
        },
      ]
    : [];

  return (
    <div className="space-y-5">
      <RepositoryShellHeader
        breadcrumbs={[
          { label: "Master Data", href: "/repository/master/companies" },
          { label: meta.label },
        ]}
        title={`Master ${meta.label}`}
        description={meta.description}
        totalCount={rows.length}
        icon={CATEGORY_ICON[slug]}
        primaryAction={{
          label: `Tambah ${meta.singularLabel}`,
          onClick: openCreateModal,
        }}
        tabs={tabs}
        activeTabKey={slug}
      />

      <RepositoryToolbar
        search={search}
        onSearchChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
        searchPlaceholder={`Cari nama, kode, ID, atau relasi ${meta.singularLabel.toLowerCase()}...`}
        statusFilter={statusFilter}
        onStatusFilterChange={(val) => {
          setStatusFilter(val);
          setPage(1);
        }}
        statusOptions={[
          { value: "ALL", label: "Semua Status" },
          { value: "ACTIVE", label: "Aktif" },
          { value: "ARCHIVED", label: "Diarsipkan" },
        ]}
        sortBy={sortBy}
        onSortByChange={setSortBy}
        sortOptions={[
          { value: "id", label: "ID" },
          { value: "title", label: "Nama" },
          { value: "code", label: "Kode / Atribut" },
          { value: "relations", label: "Jumlah Relasi" },
        ]}
        sortDir={sortDir}
        onSortDirToggle={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
        pageSize={pageSize}
        onPageSizeChange={(sz) => {
          setPageSize(sz);
          setPage(1);
        }}
        onResetFilters={() => {
          setSearch("");
          setStatusFilter("ALL");
          setSortBy("id");
          setSortDir("asc");
          setPage(1);
        }}
        hasActiveFilters={Boolean(search) || statusFilter !== "ALL"}
      />

      <RepositoryDataTable
        rows={paged.slice}
        columns={columns}
        keyExtractor={(r) => r.id}
        totalItems={paged.totalItems}
        currentPage={paged.currentPage}
        totalPages={paged.totalPages}
        startIndex={paged.startIndex}
        endIndex={paged.endIndex}
        onPageChange={setPage}
        isLoading={!isStoreHydrated}
        onRowClick={(r) => setDetailRowId(r.id)}
        onResetFilters={() => {
          setSearch("");
          setStatusFilter("ALL");
          setPage(1);
        }}
        renderRowActions={(r) => (
          <>
            <button
              type="button"
              onClick={() => setDetailRowId(r.id)}
              className="px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold inline-flex items-center gap-1"
              title="Lihat Detail"
            >
              <Eye className="w-3 h-3" />
              <span>Detail</span>
            </button>
            <button
              type="button"
              onClick={() => openEditModal(r)}
              className="p-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700"
              title="Edit Data"
            >
              <SquarePen className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleToggleArchive(r)}
              className={`px-2 py-1 rounded-lg border font-semibold inline-flex items-center gap-1 ${
                r.isActive
                  ? "border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800"
                  : "border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700"
              }`}
              title={r.isActive ? "Arsipkan" : "Aktifkan Kembali"}
            >
              {r.isActive ? (
                <>
                  <Archive className="w-3 h-3" />
                  <span>Arsip</span>
                </>
              ) : (
                <>
                  <RotateCcw className="w-3 h-3" />
                  <span>Aktifkan</span>
                </>
              )}
            </button>
          </>
        )}
      />

      {/* Detail Drawer */}
      <RepositoryDetailDrawer
        open={Boolean(detailRow)}
        onClose={() => setDetailRowId(null)}
        title={detailRow?.title || ""}
        subtitle={`Kategori Master Data: ${meta.label}`}
        recordId={detailRow ? String(detailRow.id) : ""}
        status={detailRow ? (detailRow.isActive ? "Aktif" : "Diarsipkan") : undefined}
        generalFields={generalDetailFields}
        relations={
          detailRelation?.links.map((l) => ({
            label: l.label,
            count: l.count,
            href: l.href,
            description: "Klik untuk meninjau record terkait di repository.",
          })) || []
        }
        auditLogs={detailRelation?.matchingAuditLogs || []}
        footerActions={
          detailRow && (
            <>
              <button
                type="button"
                onClick={() => {
                  const target = detailRow;
                  setDetailRowId(null);
                  openEditModal(target);
                }}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
              >
                Edit {meta.singularLabel}
              </button>
              <button
                type="button"
                onClick={() => handleToggleArchive(detailRow)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold"
              >
                {detailRow.isActive ? "Arsipkan Data" : "Aktifkan Kembali"}
              </button>
            </>
          )
        }
      />

      {/* Add / Edit Modal Form */}
      <RepositoryModalForm
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editingId !== null
            ? `Ubah ${meta.singularLabel} #${editingId}`
            : `Tambah ${meta.singularLabel} Baru`
        }
        subtitle={`Data ${meta.singularLabel} akan tersinkronisasi langsung pada seluruh dropdown modul LMS.`}
        onSubmit={handleSaveForm}
        submitLabel={editingId !== null ? "Simpan Perubahan" : "Tambahkan Data"}
        isDirty={`${field1}|${field2}|${method}` !== initialSignature}
        usageWarning={
          editingRow && editingRow.relationCount > 0
            ? `Perhatian: Record ini sedang direferensikan oleh ${editingRow.relationCount} data terkait (${editingRow.relationSummaryText}). Perubahan nama/kode langsung tercermin di seluruh sistem.`
            : undefined
        }
        validationError={formError}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              {slug === "companies" || slug === "programs"
                ? "Kode Referensi"
                : slug === "levels"
                  ? "Peringkat Numerik (Rank)"
                  : `Nama ${meta.singularLabel}`}{" "}
              <span className="text-rose-600">*</span>
            </label>
            <input
              type={slug === "levels" ? "number" : "text"}
              min={slug === "levels" ? 1 : undefined}
              required
              value={field1}
              onChange={(e) => setField1(e.target.value)}
              placeholder={
                slug === "companies"
                  ? "CMP-LNK"
                  : slug === "programs"
                    ? "TRN-SEC-11"
                    : slug === "levels"
                      ? "1"
                      : `Masukkan nama ${meta.singularLabel.toLowerCase()}...`
              }
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              {slug === "placements"
                ? "Region / Wilayah"
                : slug === "positions"
                  ? "Departemen"
                  : slug === "levels"
                    ? "Nama Level Jabatan"
                    : `Nama / Judul ${meta.singularLabel}`}{" "}
              <span className="text-rose-600">*</span>
            </label>
            <input
              type="text"
              required
              value={field2}
              onChange={(e) => setField2(e.target.value)}
              placeholder={
                slug === "placements"
                  ? "Jabodetabek / Jawa Barat"
                  : slug === "positions"
                    ? "Field Operations"
                    : `Masukkan judul ${meta.singularLabel.toLowerCase()}...`
              }
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-blue-500"
            />
          </div>

          {slug === "programs" && (
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">
                Metode Pelaksanaan Bawaan <span className="text-rose-600">*</span>
              </label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value as TrainingMethod)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white outline-none focus:border-blue-500"
              >
                <option value="Offline">Offline (Tatap Muka / Praktik Lab)</option>
                <option value="Online">Online (Daring / Virtual Lab)</option>
                <option value="Hybrid">Hybrid (Gabungan Daring &amp; Tatap Muka)</option>
              </select>
            </div>
          )}
        </div>
      </RepositoryModalForm>
    </div>
  );
}
