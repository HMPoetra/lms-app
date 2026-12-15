"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  BookOpen,
  CalendarRange,
  CheckCircle2,
  Database,
  FileText,
  Gamepad2,
  History,
  Layers,
  ShieldAlert,
  ShieldCheck,
  Users,
} from "lucide-react";
import { useLMS } from "@/context/LMSContext";
import {
  buildRepositoryGlobalIndex,
  computeRepositoryMetrics,
  paginateItems,
  RepositoryGroupId,
  RepositorySearchEntry,
  searchRepositoryIndex,
} from "@/lib/lms-repository";
import {
  RepositoryColumn,
  RepositoryDataTable,
  RepositoryShellHeader,
  RepositoryStatusBadge,
  RepositoryToolbar,
} from "@/components/repository";
import { dispatchNavigationStart } from "@/components/LoadingIndicators";

const GROUP_ICON: Record<Exclude<RepositoryGroupId, "overview">, React.ReactNode> = {
  master: <Layers className="w-4 h-4 text-purple-600" />,
  users: <Users className="w-4 h-4 text-indigo-600" />,
  curriculum: <BookOpen className="w-4 h-4 text-sky-600" />,
  evaluations: <Gamepad2 className="w-4 h-4 text-orange-600" />,
  operations: <CalendarRange className="w-4 h-4 text-emerald-600" />,
  governance: <FileText className="w-4 h-4 text-slate-700" />,
};

export default function RepositoryDashboardPage() {
  const router = useRouter();
  const store = useLMS();
  const { currentUser, isStoreHydrated, auditLogs } = store;

  const [globalSearch, setGlobalSearch] = useState("");
  const [groupFilter, setGroupFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [sortBy, setSortBy] = useState<string>("priority");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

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

  const metrics = useMemo(
    () => computeRepositoryMetrics(snapshot, currentUser.role),
    [snapshot, currentUser.role]
  );

  const allEntries = useMemo(
    () => buildRepositoryGlobalIndex(snapshot, currentUser.role),
    [snapshot, currentUser.role]
  );

  const filteredEntries = useMemo(() => {
    const matched = searchRepositoryIndex(allEntries, globalSearch, {
      groupId: (groupFilter as RepositoryGroupId) || "all",
      status: statusFilter,
    });
    const sorted = [...matched].sort((a, b) => {
      const aName = String(a.name || "");
      const bName = String(b.name || "");
      const aEntity = String(a.entityLabel || "");
      const bEntity = String(b.entityLabel || "");
      const aStatus = String(a.status || "");
      const bStatus = String(b.status || "");
      if (sortBy === "name") {
        return aName.localeCompare(bName);
      }
      if (sortBy === "entity") {
        return aEntity.localeCompare(bEntity);
      }
      if (sortBy === "status") {
        return aStatus.localeCompare(bStatus);
      }
      // priority: needsAction first, then active, then archived
      const pa = a.needsAction ? 2 : a.isArchived ? 0 : 1;
      const pb = b.needsAction ? 2 : b.isArchived ? 0 : 1;
      return pa - pb || aName.localeCompare(bName);
    });
    return sortDir === "desc" ? sorted.reverse() : sorted;
  }, [allEntries, globalSearch, groupFilter, statusFilter, sortBy, sortDir]);

  const paged = useMemo(
    () => paginateItems(filteredEntries, page, pageSize),
    [filteredEntries, page, pageSize]
  );

  const actionQueue = useMemo(
    () => allEntries.filter((e) => e.needsAction).slice(0, 8),
    [allEntries]
  );

  const recentAudits = useMemo(
    () =>
      store.can("view_audit_logs")
        ? auditLogs.slice(0, 6)
        : [],
    [store, auditLogs]
  );

  const resetFilters = () => {
    setGlobalSearch("");
    setGroupFilter("all");
    setStatusFilter("ALL");
    setSortBy("priority");
    setSortDir("desc");
    setPage(1);
  };

  const columns: RepositoryColumn<RepositorySearchEntry>[] = [
    {
      key: "code",
      header: "ID / Kode",
      render: (row) => (
        <div className="space-y-0.5">
          <div className="font-mono font-bold text-slate-900 text-[11px]">
            {row.codeOrKey}
          </div>
          <div className="font-mono text-[10px] text-slate-400">#{row.recordId}</div>
        </div>
      ),
    },
    {
      key: "name",
      header: "Nama Data & Kategori",
      render: (row) => (
        <div className="min-w-[200px]">
          <div className="font-semibold text-slate-900 line-clamp-1">{row.name}</div>
          <div className="text-[11px] text-blue-600 font-medium">{row.entityLabel}</div>
        </div>
      ),
    },
    {
      key: "relations",
      header: "Relasi & Konteks",
      render: (row) => (
        <span className="text-slate-600 line-clamp-1 max-w-[280px]">
          {row.relationsText || "-"}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (row) => (
        <div className="flex items-center gap-1.5">
          <RepositoryStatusBadge status={row.status} />
          {row.needsAction && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
              Tindakan
            </span>
          )}
        </div>
      ),
    },
  ];

  if (!store.can("view_repository")) {
    const backHref = currentUser.role === "trainee" ? "/trainee-portal" : "/modules";
    const backLabel =
      currentUser.role === "trainee" ? "Kembali ke Portal Peserta" : "Kembali ke Modul";
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-3">
        <ShieldAlert className="w-8 h-8 text-rose-500 mx-auto" />
        <h2 className="text-base font-bold text-slate-900">
          Akses Pusat Data Dibatasi
        </h2>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Menu Pusat Data hanya dapat diakses oleh peran Admin Operasional dan Kepala Admin.
        </p>
        <Link
          href={backHref}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold"
        >
          <span>{backLabel}</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <RepositoryShellHeader
        breadcrumbs={[{ label: "Ringkasan Pusat Data" }]}
        title="Pusat Data LMS"
        description="Pusat kendali seluruh data LMS Megavision: pantau total record, kelola referensi terstruktur, telusuri relasi antardata, dan cari record lintas kategori secara instan."
        totalCount={metrics.totalRecords}
        countLabel="total data"
        icon={<Database className="w-5 h-5" />}
        secondaryActions={
          <div className="flex flex-wrap gap-2">
            {metrics.categorySummaries.slice(0, 3).map((cat) => (
              <Link
                key={cat.groupId}
                href={cat.href}
                onClick={() => dispatchNavigationStart(cat.href)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-50 hover:bg-blue-50 border border-slate-200 text-slate-700 hover:text-blue-700 text-xs font-semibold transition"
              >
                {GROUP_ICON[cat.groupId]}
                <span>{cat.label}</span>
              </Link>
            ))}
          </div>
        }
      />

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3.5">
        <div className="bg-white rounded-2xl p-4 border border-slate-200/90 shadow-xs space-y-1">
          <div className="text-[11px] font-medium text-slate-500">Total Seluruh Data</div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">
            {metrics.totalRecords.toLocaleString("id-ID")}
          </div>
          <div className="text-[11px] text-slate-400">Tersinkronisasi otomatis</div>
        </div>

        <div className="bg-white rounded-2xl p-4 border border-slate-200/90 shadow-xs space-y-1">
          <div className="text-[11px] font-medium text-slate-500">Kategori Data</div>
          <div className="text-2xl font-bold text-blue-600 tabular-nums">
            {metrics.totalCategories}
          </div>
          <div className="text-[11px] text-slate-400">
            Dalam {metrics.categorySummaries.length} kelompok akses
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setStatusFilter("ACTIVE");
            setPage(1);
          }}
          className="bg-white hover:border-emerald-300 rounded-2xl p-4 border border-slate-200/90 shadow-xs space-y-1 text-left transition"
        >
          <div className="text-[11px] font-medium text-slate-500 flex items-center justify-between">
            <span>Data Aktif</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
          </div>
          <div className="text-2xl font-bold text-emerald-600 tabular-nums">
            {metrics.activeRecords.toLocaleString("id-ID")}
          </div>
          <div className="text-[11px] text-emerald-700 font-medium">Klik untuk filter aktif</div>
        </button>

        <button
          type="button"
          onClick={() => {
            setStatusFilter("ARCHIVED");
            setPage(1);
          }}
          className="bg-white hover:border-slate-400 rounded-2xl p-4 border border-slate-200/90 shadow-xs space-y-1 text-left transition"
        >
          <div className="text-[11px] font-medium text-slate-500 flex items-center justify-between">
            <span>Diarsipkan / Nonaktif</span>
            <Archive className="w-3.5 h-3.5 text-slate-400" />
          </div>
          <div className="text-2xl font-bold text-slate-700 tabular-nums">
            {metrics.archivedRecords.toLocaleString("id-ID")}
          </div>
          <div className="text-[11px] text-slate-400">Histori tetap terjaga</div>
        </button>

        <button
          type="button"
          onClick={() => {
            setStatusFilter("NEEDS_ACTION");
            setPage(1);
          }}
          className="bg-amber-50/70 hover:bg-amber-50 hover:border-amber-400 rounded-2xl p-4 border border-amber-200 shadow-xs space-y-1 text-left transition col-span-2 sm:col-span-1"
        >
          <div className="text-[11px] font-semibold text-amber-800 flex items-center justify-between">
            <span>Butuh Tindakan</span>
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
          </div>
          <div className="text-2xl font-bold text-amber-700 tabular-nums">
            {metrics.needsActionCount}
          </div>
          <div className="text-[11px] text-amber-700 font-medium">
            Verifikasi / Koreksi / Draft
          </div>
        </button>
      </div>

      {/* Category Distribution & Quick Access Cards */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">
            Distribusi Data Berdasarkan Kategori Pusat Data
          </h2>
          <span className="text-xs text-slate-500">
            Klik kelompok atau sub-kategori untuk membuka halaman pengelolaan khusus
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {metrics.categorySummaries.map((cat) => (
            <div
              key={cat.groupId}
              className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 flex flex-col justify-between space-y-4 hover:border-blue-300 transition"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center shrink-0">
                      {GROUP_ICON[cat.groupId]}
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">{cat.label}</h3>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        {cat.active} Aktif • {cat.archived} Arsip
                        {cat.needsAction > 0 && (
                          <span className="text-amber-700 font-semibold">
                            {" "}
                            • {cat.needsAction} Pending
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <span className="text-lg font-extrabold text-slate-900 tabular-nums">
                    {cat.total}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {cat.breakdown.map((sub) => (
                    <Link
                      key={sub.key}
                      href={sub.href}
                      onClick={() => dispatchNavigationStart(sub.href)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 hover:bg-blue-50 border border-slate-200 hover:border-blue-300 text-[11px] font-medium text-slate-700 hover:text-blue-700 transition"
                    >
                      <span>{sub.label}</span>
                      <span className="font-bold tabular-nums text-slate-900">
                        {sub.count}
                      </span>
                    </Link>
                  ))}
                </div>
              </div>

              <Link
                href={cat.href}
                onClick={() => dispatchNavigationStart(cat.href)}
                className="w-full py-2 px-3 rounded-xl bg-slate-900 hover:bg-blue-600 text-white text-xs font-semibold flex items-center justify-between transition"
              >
                <span>Buka Kelola {cat.label}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          ))}
        </div>
      </div>

      {/* Global Search Index */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Pencarian Global Pusat Data
            </h2>
            <p className="text-xs text-slate-500">
              Cari record berdasarkan nama, ID/kode, kategori, status, maupun relasi data tanpa berpindah halaman.
            </p>
          </div>
          <span className="text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-3 py-1 rounded-full tabular-nums">
            {filteredEntries.length} hasil cocok
          </span>
        </div>

        <RepositoryToolbar
          search={globalSearch}
          onSearchChange={(val) => {
            setGlobalSearch(val);
            setPage(1);
          }}
          searchPlaceholder="Cari nama, kode (MOD-/TRN-/BATCH-), ID, kategori, atau relasi..."
          relationLabel="Kelompok"
          relationFilter={groupFilter}
          onRelationFilterChange={(val) => {
            setGroupFilter(val);
            setPage(1);
          }}
          relationOptions={[
            { value: "all", label: "Semua Kelompok" },
            ...metrics.categorySummaries.map((c) => ({
              value: c.groupId,
              label: `${c.label} (${c.total})`,
            })),
          ]}
          statusFilter={statusFilter}
          onStatusFilterChange={(val) => {
            setStatusFilter(val);
            setPage(1);
          }}
          statusOptions={[
            { value: "ALL", label: "Semua Status" },
            { value: "ACTIVE", label: "Aktif / Berjalan" },
            { value: "NEEDS_ACTION", label: "Butuh Tindakan" },
            { value: "ARCHIVED", label: "Arsip / Nonaktif" },
            { value: "Pending Verification", label: "Pending Verification" },
            { value: "Approved", label: "Approved" },
            { value: "Done", label: "Done" },
            { value: "Completed", label: "Completed" },
          ]}
          sortBy={sortBy}
          onSortByChange={setSortBy}
          sortOptions={[
            { value: "priority", label: "Prioritas Tindakan" },
            { value: "name", label: "Nama" },
            { value: "entity", label: "Kategori" },
            { value: "status", label: "Status" },
          ]}
          sortDir={sortDir}
          onSortDirToggle={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
          pageSize={pageSize}
          onPageSizeChange={(sz) => {
            setPageSize(sz);
            setPage(1);
          }}
          onResetFilters={resetFilters}
          hasActiveFilters={
            Boolean(globalSearch) || groupFilter !== "all" || statusFilter !== "ALL"
          }
        />

        <RepositoryDataTable
          rows={paged.slice}
          columns={columns}
          keyExtractor={(r) => r.uid}
          totalItems={paged.totalItems}
          currentPage={paged.currentPage}
          totalPages={paged.totalPages}
          startIndex={paged.startIndex}
          endIndex={paged.endIndex}
          onPageChange={setPage}
          isLoading={!isStoreHydrated}
          onResetFilters={resetFilters}
          onRowClick={(row) => {
            dispatchNavigationStart(row.targetHref);
            router.push(row.targetHref);
          }}
          renderRowActions={(row) => (
            <Link
              href={row.targetHref}
              onClick={() => dispatchNavigationStart(row.targetHref)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-blue-600 text-white text-[11px] font-semibold transition"
            >
              <span>Buka</span>
              <ArrowRight className="w-3 h-3" />
            </Link>
          )}
        />
      </div>

      {/* Needs Action + Recent Audit Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-amber-600" />
              <span>Data Membutuhkan Tindakan ({metrics.needsActionCount})</span>
            </h3>
          </div>
          {actionQueue.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              Seluruh data operasional, modul, dan koreksi telah tertangani.
            </div>
          ) : (
            <div className="space-y-2">
              {actionQueue.map((item) => (
                <Link
                  key={item.uid}
                  href={item.targetHref}
                  onClick={() => dispatchNavigationStart(item.targetHref)}
                  className="p-3 rounded-xl bg-slate-50 hover:bg-amber-50/70 border border-slate-200 hover:border-amber-300 flex items-center justify-between gap-3 text-xs transition"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate">
                      {item.name}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {item.entityLabel} • {item.codeOrKey}
                    </div>
                  </div>
                  <RepositoryStatusBadge status={item.status} />
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <History className="w-4 h-4 text-blue-600" />
              <span>Aktivitas Perubahan Data Terbaru</span>
            </h3>
            {store.can("view_audit_logs") && (
              <Link
                href="/repository/governance"
                className="text-xs font-semibold text-blue-600 hover:underline"
              >
                Lihat Semua
              </Link>
            )}
          </div>
          {recentAudits.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              {store.can("view_audit_logs")
                ? "Belum ada aktivitas perubahan tercatat."
                : "Log Audit hanya tersedia untuk peran Admin Operasional & Kepala Admin."}
            </div>
          ) : (
            <div className="space-y-2">
              {recentAudits.map((log) => (
                <div
                  key={log.id}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex items-start justify-between gap-3 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-bold text-[10px]">
                        {log.actionType}
                      </span>
                      <span className="font-mono text-[10px] text-slate-500">
                        {log.targetTable}
                        {log.entityId ? ` #${log.entityId}` : ""}
                      </span>
                    </div>
                    <div className="text-slate-800 font-medium truncate">
                      Oleh {log.userName} ({log.userRole})
                    </div>
                  </div>
                  <span className="font-mono text-[10px] text-slate-400 shrink-0">
                    {log.createdAt}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
