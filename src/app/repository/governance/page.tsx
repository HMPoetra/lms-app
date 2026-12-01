"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Download, Eye, History, Lock, ShieldAlert, Users } from "lucide-react";
import { AuditLogItem, useLMS } from "@/context/LMSContext";
import {
  canAccessRepositoryGroup,
  formatSafeAuditJson,
  paginateItems,
} from "@/lib/lms-repository";
import { sanitizeCsvCell } from "@/lib/lms-validation";
import {
  RepositoryColumn,
  RepositoryDataTable,
  RepositoryDetailDrawer,
  RepositoryShellHeader,
  RepositoryToolbar,
} from "@/components/repository";
import { dispatchNavigationStart } from "@/components/LoadingIndicators";

export default function RepositoryGovernancePage() {
  const store = useLMS();
  const { currentUser, isStoreHydrated, auditLogs } = store;

  const canViewAudit = store.can("view_audit_logs");
  const allowed = canAccessRepositoryGroup(currentUser.role, "governance") && canViewAudit;

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [relationFilter, setRelationFilter] = useState("ALL");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [detailAuditId, setDetailAuditId] = useState<number | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const p = new URLSearchParams(window.location.search);
    const insp = Number(p.get("inspect"));
    if (insp && canViewAudit) setDetailAuditId(insp);
  }, [canViewAudit]);

  const auditTables = useMemo(
    () => Array.from(new Set(auditLogs.map((l) => l.targetTable))).sort(),
    [auditLogs]
  );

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

  const pagedAudits = useMemo(
    () => paginateItems(filteredAudits, page, pageSize),
    [filteredAudits, page, pageSize]
  );

  const detailAudit = useMemo(
    () =>
      detailAuditId !== null ? auditLogs.find((l) => l.id === detailAuditId) || null : null,
    [auditLogs, detailAuditId]
  );

  const exportAuditsCsv = () => {
    const header = ["ID", "Waktu", "Pengguna", "Role", "Aksi", "Tabel", "EntityID", "Alasan"];
    const rowsCsv = filteredAudits.map((l) => [
      sanitizeCsvCell(l.id),
      sanitizeCsvCell(l.createdAt),
      sanitizeCsvCell(l.userName),
      sanitizeCsvCell(l.userRole),
      sanitizeCsvCell(l.actionType),
      sanitizeCsvCell(l.targetTable),
      sanitizeCsvCell(l.entityId || ""),
      sanitizeCsvCell(l.reason || ""),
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
          Akses Log Audit Dibatasi
        </h2>
        <p className="text-xs text-slate-500">
          Silakan masuk sebagai Admin Operasional atau Kepala Admin untuk memantau log audit sistem.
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
        breadcrumbs={[{ label: "Log Audit Sistem" }]}
        title="Log Audit Aktivitas Sistem"
        description="Pemantauan jejak audit aktivitas immutable (append-only) untuk setiap mutasi data pengguna, modul, jadwal, evaluasi, dan sertifikat."
        totalCount={filteredAudits.length}
        countLabel="entri audit"
        icon={<History className="w-5 h-5" />}
        secondaryActions={
          <div className="flex flex-wrap gap-2">
            {store.can("manage_users") && (
              <Link
                href="/repository/users"
                onClick={() => dispatchNavigationStart("/repository/users")}
                className="px-3 py-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-xs font-semibold text-blue-700 inline-flex items-center gap-1.5"
              >
                <Users className="w-3.5 h-3.5" />
                <span>Kelola Data User</span>
              </Link>
            )}
            <button
              type="button"
              onClick={exportAuditsCsv}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Ekspor Audit CSV</span>
            </button>
          </div>
        }
        tabs={[
          {
            key: "audit",
            label: "Log Audit Aktivitas (Immutable)",
            count: auditLogs.length,
          },
        ]}
        activeTabKey="audit"
      />

      <div className="p-3.5 rounded-xl bg-slate-900 text-slate-100 text-xs flex items-center gap-2.5">
        <Lock className="w-4 h-4 text-amber-400 shrink-0" />
        <span>
          <strong>Integritas Audit Log Terjaga:</strong> Catatan aktivitas bersifat <em>append-only &amp; read-only</em> (tidak dapat diedit atau dihapus) serta bebas dari data sensitif seperti kata sandi maupun token.
        </span>
      </div>

      <RepositoryToolbar
        search={search}
        onSearchChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
        searchPlaceholder="Cari aktor, jenis aksi, nama tabel, atau ID record..."
        statusFilter={statusFilter}
        onStatusFilterChange={(val) => {
          setStatusFilter(val);
          setPage(1);
        }}
        statusOptions={[
          { value: "ALL", label: "Semua Role Aktor" },
          { value: "kepala_admin", label: "Kepala Admin" },
          { value: "admin", label: "Admin Operasional" },
          { value: "trainer", label: "Trainer" },
          { value: "trainee", label: "Trainee" },
        ]}
        relationLabel="Entitas Tabel"
        relationFilter={relationFilter}
        onRelationFilterChange={(val) => {
          setRelationFilter(val);
          setPage(1);
        }}
        relationOptions={[
          { value: "ALL", label: "Semua Entitas Tabel" },
          ...auditTables.map((t) => ({ value: t, label: t })),
        ]}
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
