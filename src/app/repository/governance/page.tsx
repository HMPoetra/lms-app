"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Download,
  Eye,
  FileText,
  History,
  Lock,
  ShieldAlert,
  Trash2,
  XCircle,
} from "lucide-react";
import {
  AuditLogItem,
  TrainingReport,
  useLMS,
} from "@/context/LMSContext";
import { useFeedback } from "@/context/FeedbackContext";
import {
  canAccessRepositoryGroup,
  formatSafeAuditJson,
  getEntityRelationSummary,
  paginateItems,
} from "@/lib/lms-repository";
import {
  RepositoryColumn,
  RepositoryDataTable,
  RepositoryDetailDrawer,
  RepositoryShellHeader,
  RepositoryStatusBadge,
  RepositoryToolbar,
} from "@/components/repository";
import { dispatchNavigationStart } from "@/components/LoadingIndicators";

type GovTab = "reports" | "audit";

export default function RepositoryGovernancePage() {
  const store = useLMS();
  const { notify, confirm } = useFeedback();
  const {
    currentUser,
    isStoreHydrated,
    reports,
    auditLogs,
    placements,
    getPlacementName,
    getPositionName,
    getUserName,
    verifyReport,
    deleteReport,
  } = store;

  const allowed = canAccessRepositoryGroup(currentUser.role, "governance");
  const canApproveReport = store.can("approve_report");
  const canViewAudit = store.can("view_audit_logs");

  const [tab, setTab] = useState<GovTab>("reports");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [relationFilter, setRelationFilter] = useState("ALL");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [detailReportId, setDetailReportId] = useState<number | null>(null);
  const [detailAuditId, setDetailAuditId] = useState<number | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const p = new URLSearchParams(window.location.search);
    const t = p.get("tab") as GovTab | null;
    if (t === "audit" && canViewAudit) setTab("audit");
    else if (t === "reports") setTab("reports");
    const insp = Number(p.get("inspect"));
    if (insp && (!t || t === "reports")) setDetailReportId(insp);
  }, [canViewAudit]);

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

  const auditTables = useMemo(
    () => Array.from(new Set(auditLogs.map((l) => l.targetTable))).sort(),
    [auditLogs]
  );

  const filteredReports = useMemo(() => {
    const q = search.trim().toLowerCase();
    return reports.filter((r) => {
      if (statusFilter !== "ALL" && r.verificationStatus !== statusFilter) return false;
      if (relationFilter === "WEEKLY" && !r.isWeeklyTcReport) return false;
      if (relationFilter === "REGULAR" && r.isWeeklyTcReport) return false;
      if (
        relationFilter !== "ALL" &&
        relationFilter !== "WEEKLY" &&
        relationFilter !== "REGULAR" &&
        String(r.placementId) !== relationFilter
      ) {
        return false;
      }
      if (dateFrom && r.reportDate < dateFrom) return false;
      if (dateTo && r.reportDate > dateTo) return false;
      if (!q) return true;
      return (
        r.reportTitle.toLowerCase().includes(q) ||
        (r.moduleCode || "").toLowerCase().includes(q) ||
        (r.batchCode || "").toLowerCase().includes(q) ||
        getPlacementName(r.placementId).toLowerCase().includes(q)
      );
    });
  }, [reports, search, statusFilter, relationFilter, dateFrom, dateTo, getPlacementName]);

  const filteredAudits = useMemo(() => {
    if (!canViewAudit) return [];
    const q = search.trim().toLowerCase();
    return auditLogs.filter((l) => {
      if (statusFilter !== "ALL" && l.userRole !== statusFilter) return false;
      if (relationFilter !== "ALL" && l.targetTable !== relationFilter) return false;
      const datePart = l.createdAt.slice(0, 10);
      if (dateFrom && datePart < dateFrom) return false;
      if (dateTo && datePart > dateTo) return false;
      if (!q) return true;
      return (
        l.userName.toLowerCase().includes(q) ||
        l.actionType.toLowerCase().includes(q) ||
        l.targetTable.toLowerCase().includes(q) ||
        (l.entityId || "").toLowerCase().includes(q)
      );
    });
  }, [auditLogs, canViewAudit, search, statusFilter, relationFilter, dateFrom, dateTo]);

  const pagedReports = useMemo(
    () => paginateItems(filteredReports, page, pageSize),
    [filteredReports, page, pageSize]
  );
  const pagedAudits = useMemo(
    () => paginateItems(filteredAudits, page, pageSize),
    [filteredAudits, page, pageSize]
  );

  const detailReport = useMemo(
    () =>
      detailReportId !== null ? reports.find((r) => r.id === detailReportId) || null : null,
    [reports, detailReportId]
  );
  const detailReportRel = useMemo(
    () =>
      detailReport ? getEntityRelationSummary(snapshot, "report", detailReport.id) : null,
    [snapshot, detailReport]
  );

  const detailAudit = useMemo(
    () =>
      detailAuditId !== null ? auditLogs.find((l) => l.id === detailAuditId) || null : null,
    [auditLogs, detailAuditId]
  );

  const exportAuditsCsv = () => {
    const header = ["ID", "Waktu", "Pengguna", "Role", "Aksi", "Tabel", "EntityID"];
    const rowsCsv = filteredAudits.map((l) => [
      l.id,
      `"${l.createdAt}"`,
      `"${l.userName.replace(/"/g, '""')}"`,
      l.userRole,
      l.actionType,
      l.targetTable,
      `"${(l.entityId || "").replace(/"/g, '""')}"`,
    ]);
    const csv = [header.join(","), ...rowsCsv.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!allowed) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-2">
        <ShieldAlert className="w-8 h-8 text-rose-500 mx-auto" />
        <h2 className="text-base font-bold text-slate-900">
          Akses Laporan &amp; Audit Dibatasi
        </h2>
        <p className="text-xs text-slate-500">
          Silakan masuk sebagai Trainer, Admin, atau Kepala Admin.
        </p>
      </div>
    );
  }

  const resetFilters = () => {
    setSearch("");
    setStatusFilter("ALL");
    setRelationFilter("ALL");
    setDateFrom("");
    setDateTo("");
    setPage(1);
  };

  const reportColumns: RepositoryColumn<TrainingReport>[] = [
    {
      key: "id",
      header: "ID & Tanggal",
      render: (r) => (
        <div>
          <span className="font-mono font-bold text-slate-700">#{r.id}</span>
          <div className="font-mono text-[10px] text-slate-400">{r.reportDate}</div>
        </div>
      ),
    },
    {
      key: "title",
      header: "Judul Laporan & Konteks",
      render: (r) => (
        <div className="min-w-[220px]">
          <div className="font-semibold text-slate-900">{r.reportTitle}</div>
          <div className="text-[11px] text-slate-500">
            {r.isWeeklyTcReport ? "Weekly Report TC" : "Laporan Reguler"} •{" "}
            {getPlacementName(r.placementId)} • {r.totalParticipants} Peserta
          </div>
        </div>
      ),
    },
    {
      key: "creator",
      header: "Pembuat",
      render: (r) => (
        <span className="text-slate-700 font-medium">{getUserName(r.createdBy)}</span>
      ),
    },
    {
      key: "status",
      header: "Status Verifikasi",
      render: (r) => <RepositoryStatusBadge status={r.verificationStatus} />,
    },
  ];

  const auditColumns: RepositoryColumn<AuditLogItem>[] = [
    {
      key: "id",
      header: "Log ID & Waktu",
      render: (l) => (
        <div>
          <span className="font-mono font-bold text-slate-600">#{l.id}</span>
          <div className="font-mono text-[10px] text-slate-400">{l.createdAt}</div>
        </div>
      ),
    },
    {
      key: "actor",
      header: "Pengguna & Role",
      render: (l) => (
        <div>
          <div className="font-semibold text-slate-900">{l.userName}</div>
          <div className="text-[10px] uppercase font-bold text-blue-700">{l.userRole}</div>
        </div>
      ),
    },
    {
      key: "action",
      header: "Tindakan & Entitas",
      render: (l) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-bold text-[10px]">
            {l.actionType}
          </span>
          <span className="font-mono text-[11px] text-slate-700">
            {l.targetTable}
            {l.entityId ? ` #${l.entityId}` : ""}
          </span>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <RepositoryShellHeader
        breadcrumbs={[{ label: "Laporan & Audit" }]}
        title="Laporan & Audit Sistem"
        description="Kelola Laporan Pelatihan, Weekly Report TC, alur verifikasi Kepala Admin, serta pemantauan Audit Log immutable yang terlindungi dari modifikasi atau penghapusan."
        totalCount={tab === "reports" ? filteredReports.length : filteredAudits.length}
        icon={tab === "reports" ? <FileText className="w-5 h-5" /> : <History className="w-5 h-5" />}
        secondaryActions={
          <div className="flex flex-wrap gap-2">
            {tab === "audit" && canViewAudit && (
              <button
                type="button"
                onClick={exportAuditsCsv}
                className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Ekspor Audit CSV</span>
              </button>
            )}
          </div>
        }
        tabs={[
          {
            key: "reports",
            label: "Laporan & Weekly TC",
            count: reports.length,
            badgeVariant:
              reports.filter((r) => r.verificationStatus === "Pending Verification").length > 0
                ? "warning"
                : "default",
          },
          ...(canViewAudit
            ? [{ key: "audit", label: "Log Audit Aktivitas (Immutable)", count: auditLogs.length }]
            : []),
        ]}
        activeTabKey={tab}
        onSelectTab={(k) => {
          setTab(k as GovTab);
          resetFilters();
        }}
      />

      {tab === "audit" && (
        <div className="p-3.5 rounded-xl bg-slate-900 text-slate-100 text-xs flex items-center gap-2.5">
          <Lock className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            <strong>Integritas Audit Log Terjaga:</strong> Catatan aktivitas bersifat <em>append-only &amp; read-only</em> (tidak dapat diedit atau dihapus) serta bebas dari data sensitif seperti kata sandi maupun token.
          </span>
        </div>
      )}

      <RepositoryToolbar
        search={search}
        onSearchChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
        searchPlaceholder={
          tab === "reports"
            ? "Cari judul laporan, kode modul/batch, atau lokasi TC..."
            : "Cari aktor, jenis aksi, nama tabel, atau ID record..."
        }
        statusFilter={statusFilter}
        onStatusFilterChange={(val) => {
          setStatusFilter(val);
          setPage(1);
        }}
        statusOptions={
          tab === "reports"
            ? [
                { value: "ALL", label: "Semua Status" },
                { value: "Pending Verification", label: "Pending Verification" },
                { value: "Approved", label: "Approved" },
                { value: "Done", label: "Done" },
                { value: "Rejected", label: "Rejected" },
                { value: "Archived", label: "Archived" },
              ]
            : [
                { value: "ALL", label: "Semua Role Aktor" },
                { value: "kepala_admin", label: "Kepala Admin" },
                { value: "admin", label: "Admin Operasional" },
                { value: "trainer", label: "Trainer" },
                { value: "trainee", label: "Trainee" },
              ]
        }
        relationLabel={tab === "reports" ? "Jenis / Lokasi" : "Entitas Tabel"}
        relationFilter={relationFilter}
        onRelationFilterChange={(val) => {
          setRelationFilter(val);
          setPage(1);
        }}
        relationOptions={
          tab === "reports"
            ? [
                { value: "ALL", label: "Semua Jenis & Lokasi" },
                { value: "WEEKLY", label: "Hanya Weekly TC" },
                { value: "REGULAR", label: "Hanya Laporan Reguler" },
                ...placements.map((p) => ({
                  value: String(p.id),
                  label: p.placementName,
                })),
              ]
            : [
                { value: "ALL", label: "Semua Entitas Tabel" },
                ...auditTables.map((t) => ({ value: t, label: t })),
              ]
        }
        dateFrom={dateFrom}
        dateTo={dateTo}
        onDateFromChange={(v) => {
          setDateFrom(v);
          setPage(1);
        }}
        onDateToChange={(v) => {
          setDateTo(v);
          setPage(1);
        }}
        pageSize={pageSize}
        onPageSizeChange={(sz) => {
          setPageSize(sz);
          setPage(1);
        }}
        onResetFilters={resetFilters}
        hasActiveFilters={
          Boolean(search) ||
          statusFilter !== "ALL" ||
          relationFilter !== "ALL" ||
          Boolean(dateFrom) ||
          Boolean(dateTo)
        }
      />

      {tab === "reports" ? (
        <RepositoryDataTable
          rows={pagedReports.slice}
          columns={reportColumns}
          keyExtractor={(r) => r.id}
          totalItems={pagedReports.totalItems}
          currentPage={pagedReports.currentPage}
          totalPages={pagedReports.totalPages}
          startIndex={pagedReports.startIndex}
          endIndex={pagedReports.endIndex}
          onPageChange={setPage}
          isLoading={!isStoreHydrated}
          onRowClick={(r) => setDetailReportId(r.id)}
          onResetFilters={resetFilters}
          renderRowActions={(r) => (
            <>
              <button
                type="button"
                onClick={() => setDetailReportId(r.id)}
                className="px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold inline-flex items-center gap-1"
              >
                <Eye className="w-3 h-3" />
                <span>Detail</span>
              </button>
              {canApproveReport && r.verificationStatus === "Pending Verification" && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const res = verifyReport(r.id, "Approved");
                      if (res && !res.ok) {
                        notify({
                          type: "error",
                          title: "Persetujuan Gagal",
                          message: res.error || "Gagal menyetujui laporan.",
                          category: "Laporan",
                        });
                      } else {
                        notify({
                          type: "success",
                          title: "Laporan Disetujui",
                          message: `"${r.reportTitle}" telah diverifikasi.`,
                          category: "Laporan",
                        });
                      }
                    }}
                    className="p-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white"
                    title="Approve Laporan"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await confirm({
                        title: `Tolak Laporan #${r.id}?`,
                        message: `Laporan "${r.reportTitle}" akan dikembalikan dengan status Rejected agar dilengkapi pembuat laporan.`,
                        confirmLabel: "Ya, Tolak Laporan",
                        variant: "danger",
                      });
                      if (!ok) return;
                      const res = verifyReport(
                        r.id,
                        "Rejected",
                        "Mohon lengkapi dokumentasi TC dan bukti kegiatan batch."
                      );
                      if (res && !res.ok) {
                        notify({
                          type: "error",
                          title: "Penolakan Gagal",
                          message: res.error || "Gagal menolak laporan.",
                          category: "Laporan",
                        });
                      } else {
                        notify({
                          type: "info",
                          title: "Laporan Dikembalikan",
                          message: `"${r.reportTitle}" berstatus Rejected.`,
                          category: "Laporan",
                        });
                      }
                    }}
                    className="p-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white"
                    title="Reject Laporan"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
              {(r.verificationStatus !== "Approved" || store.can("delete_approved_report")) && (
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await confirm({
                      title: `Hapus Laporan #${r.id}?`,
                      message: `Laporan "${r.reportTitle}" akan dihapus dari sistem.`,
                      confirmLabel: "Ya, Hapus",
                      variant: "danger",
                    });
                    if (!ok) return;
                    const res = deleteReport(r.id);
                    if (!res.ok && res.error) {
                      notify({
                        type: "error",
                        title: "Hapus Ditolak",
                        message: res.error,
                        category: "Laporan",
                      });
                    }
                  }}
                  className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700"
                  title="Hapus Laporan"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </>
          )}
        />
      ) : (
        <RepositoryDataTable
          rows={pagedAudits.slice}
          columns={auditColumns}
          keyExtractor={(l) => l.id}
          totalItems={pagedAudits.totalItems}
          currentPage={pagedAudits.currentPage}
          totalPages={pagedAudits.totalPages}
          startIndex={pagedAudits.startIndex}
          endIndex={pagedAudits.endIndex}
          onPageChange={setPage}
          isLoading={!isStoreHydrated}
          onRowClick={(l) => setDetailAuditId(l.id)}
          onResetFilters={resetFilters}
          renderRowActions={(l) => (
            <button
              type="button"
              onClick={() => setDetailAuditId(l.id)}
              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold inline-flex items-center gap-1"
            >
              <Eye className="w-3 h-3" />
              <span>Inspeksi</span>
            </button>
          )}
        />
      )}

      {/* Report Detail Drawer */}
      <RepositoryDetailDrawer
        open={Boolean(detailReport)}
        onClose={() => setDetailReportId(null)}
        title={detailReport?.reportTitle || ""}
        subtitle={
          detailReport
            ? `${detailReport.reportDate} • ${getPlacementName(detailReport.placementId)}`
            : ""
        }
        recordId={String(detailReport?.id || "")}
        status={detailReport?.verificationStatus}
        generalFields={
          detailReport
            ? [
                {
                  label: "Tipe Laporan",
                  value: detailReport.isWeeklyTcReport ? "Weekly Report TC" : "Laporan Reguler",
                },
                { label: "Tanggal Laporan", value: detailReport.reportDate },
                { label: "Penempatan TC", value: getPlacementName(detailReport.placementId) },
                { label: "Jabatan Target", value: getPositionName(detailReport.jobPositionId) },
                {
                  label: "Total Peserta & Jam",
                  value: `${detailReport.totalParticipants} Peserta • ${detailReport.totalHours} Jam`,
                },
                { label: "Pembuat Laporan", value: getUserName(detailReport.createdBy) },
                { label: "Catatan / Remarks", value: detailReport.remarks, fullWidth: true },
              ]
            : []
        }
        relations={
          detailReportRel?.links.map((l) => ({
            label: l.label,
            count: l.count,
          })) || []
        }
        auditLogs={detailReportRel?.matchingAuditLogs || []}
      />

      {/* Audit Detail Drawer (Read-Only Immutable) */}
      <RepositoryDetailDrawer
        open={Boolean(detailAudit)}
        onClose={() => setDetailAuditId(null)}
        title={detailAudit ? `${detailAudit.actionType} (${detailAudit.targetTable})` : ""}
        subtitle={detailAudit ? `${detailAudit.userName} • ${detailAudit.createdAt}` : ""}
        recordId={String(detailAudit?.id || "")}
        status="Immutable Log"
        generalFields={
          detailAudit
            ? [
                { label: "Aktor", value: detailAudit.userName },
                { label: "Role Aktor", value: detailAudit.userRole.toUpperCase() },
                { label: "Entitas Tabel", value: detailAudit.targetTable },
                { label: "Entity ID", value: detailAudit.entityId || "-" },
                { label: "Waktu Perubahan", value: detailAudit.createdAt },
                { label: "Alasan", value: detailAudit.reason || "-" },
              ]
            : []
        }
        extraSection={
          detailAudit && (
            <div className="space-y-3">
              <div>
                <div className="font-bold text-slate-700 mb-1">Payload Sebelumnya:</div>
                <pre className="p-3 rounded-xl bg-slate-900 text-slate-200 font-mono text-[11px] overflow-x-auto">
                  {formatSafeAuditJson(detailAudit.oldValues)}
                </pre>
              </div>
              <div>
                <div className="font-bold text-slate-700 mb-1">Payload Sesudahnya:</div>
                <pre className="p-3 rounded-xl bg-slate-900 text-emerald-300 font-mono text-[11px] overflow-x-auto">
                  {formatSafeAuditJson(detailAudit.newValues)}
                </pre>
              </div>
            </div>
          )
        }
        relations={[]}
        auditLogs={detailAudit ? [detailAudit] : []}
      />
    </div>
  );
}
