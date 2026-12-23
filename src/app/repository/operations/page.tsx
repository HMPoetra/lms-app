"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Award,
  Ban,
  CalendarRange,
  CheckCircle2,
  Eye,
  FileText,
  Printer,
  RotateCcw,
  ShieldAlert,
} from "lucide-react";
import {
  AssessmentSubmissionRecord,
  TrainingSchedule,
  useLMS,
  UserTrainingEnrollment,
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
  RepositoryShellHeader,
  RepositoryStatusBadge,
  RepositoryToolbar,
} from "@/components/repository";
import { CertificateInspectorModal } from "@/components/CertificateInspectorModal";
import { dispatchNavigationStart } from "@/components/LoadingIndicators";
import { getScheduleSyllabusComponents } from "@/lib/lms-audience";

type OpsTab =
  | "schedules"
  | "enrollments"
  | "attendance"
  | "submissions"
  | "notes"
  | "certificates";

export default function RepositoryOperationsPage() {
  const store = useLMS();
  const { notify, confirm } = useFeedback();
  const {
    currentUser,
    isStoreHydrated,
    schedules,
    enrollments,
    assessmentSubmissions,
    personalNotesByUserMaterial,
    modules,
    materials,
    tieredPrograms,
    users,
    getModuleTitle,
    getPlacementName,
    getCompanyName,
    getUserName,
    revokeCertificate,
    reissueCertificate,
    updateAssessmentSubmissionScore,
    evaluateEnrollmentEligibility,
  } = store;

  const allowed = canAccessRepositoryGroup(currentUser.role, "operations");
  const canManageCert = store.can("manage_certificates");
  const canGradeManual = store.can("grade_manual");

  const [tab, setTab] = useState<OpsTab>("schedules");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [moduleFilter, setModuleFilter] = useState("ALL");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [detailKind, setDetailKind] = useState<"schedule" | "enrollment" | null>(null);
  const [detailId, setDetailId] = useState<number | null>(null);
  const [inspectedCertId, setInspectedCertId] = useState<number | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const p = new URLSearchParams(window.location.search);
    const t = p.get("tab") as OpsTab | null;
    if (
      t &&
      [
        "schedules",
        "enrollments",
        "attendance",
        "submissions",
        "notes",
        "certificates",
      ].includes(t)
    ) {
      setTab(t);
    }
    const insp = Number(p.get("inspect"));
    if (insp) {
      if (t === "enrollments" || t === "certificates") {
        setDetailKind("enrollment");
        setDetailId(insp);
      } else if (!t || t === "schedules") {
        setDetailKind("schedule");
        setDetailId(insp);
      }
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

  const attendanceRows = useMemo(() => {
    const out: {
      key: string;
      scheduleId: number;
      batchCode: string;
      moduleId: number;
      enrollmentId: number;
      participantName: string;
      status: string;
      updatedAt: string;
      updatedBy: string;
    }[] = [];
    schedules.forEach((s) => {
      Object.values(s.attendanceMap || {}).forEach((entry) => {
        const enr = enrollments.find((e) => e.id === entry.enrollmentId);
        out.push({
          key: `${s.id}-${entry.enrollmentId}`,
          scheduleId: s.id,
          batchCode: s.batchCode,
          moduleId: s.moduleId,
          enrollmentId: entry.enrollmentId,
          participantName: enr?.fullName || `Enrollment #${entry.enrollmentId}`,
          status: entry.status,
          updatedAt: entry.updatedAt,
          updatedBy: entry.updatedBy,
        });
      });
    });
    return out;
  }, [schedules, enrollments]);

  const personalNoteRows = useMemo(() => {
    const out: {
      key: string;
      userId: string;
      userName: string;
      materialId: number;
      materialTitle: string;
      moduleId: number;
      note: string;
    }[] = [];
    Object.entries(personalNotesByUserMaterial || {}).forEach(([uid, mats]) => {
      const usr = users.find((u) => u.id === uid);
      Object.entries(mats || {}).forEach(([midStr, note]) => {
        if (!note || !note.trim()) return;
        const mid = Number(midStr);
        const mat = materials.find((m) => m.id === mid);
        out.push({
          key: `${uid}-${mid}`,
          userId: uid,
          userName: usr?.fullName || uid,
          materialId: mid,
          materialTitle: mat?.materialTitle || `Materi #${mid}`,
          moduleId: mat?.moduleId || 0,
          note,
        });
      });
    });
    return out;
  }, [personalNotesByUserMaterial, users, materials]);

  const filteredSchedules = useMemo(() => {
    const q = search.trim().toLowerCase();
    return schedules.filter((s) => {
      if (statusFilter !== "ALL" && s.scheduleStatus !== statusFilter) return false;
      if (moduleFilter !== "ALL" && String(s.moduleId) !== moduleFilter) return false;
      if (dateFrom && s.endDate < dateFrom) return false;
      if (dateTo && s.startDate > dateTo) return false;
      if (!q) return true;
      const compText = getScheduleSyllabusComponents(s, materials, tieredPrograms)
        .map((c) => `${c.title} ${c.contentType}`)
        .join(" ")
        .toLowerCase();
      return (
        s.batchCode.toLowerCase().includes(q) ||
        getModuleTitle(s.moduleId).toLowerCase().includes(q) ||
        compText.includes(q) ||
        getPlacementName(s.placementId).toLowerCase().includes(q) ||
        getUserName(s.trainerId).toLowerCase().includes(q)
      );
    });
  }, [schedules, materials, tieredPrograms, search, statusFilter, moduleFilter, dateFrom, dateTo, getModuleTitle, getPlacementName, getUserName]);

  const filteredEnrollments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrollments.filter((e) => {
      if (tab === "certificates") {
        if (!e.certificateNumber) return false;
        const certSt = e.certificateStatus === "revoked" ? "revoked" : "valid";
        if (
          statusFilter !== "ALL" &&
          statusFilter !== certSt &&
          e.status !== statusFilter
        ) {
          return false;
        }
      } else if (statusFilter !== "ALL" && e.status !== statusFilter) {
        return false;
      }
      if (moduleFilter !== "ALL" && String(e.moduleId) !== moduleFilter) return false;
      if (dateFrom && e.enrolledAt < dateFrom) return false;
      if (dateTo && e.enrolledAt > dateTo) return false;
      if (!q) return true;
      return (
        e.fullName.toLowerCase().includes(q) ||
        (e.certificateNumber || "").toLowerCase().includes(q) ||
        getModuleTitle(e.moduleId).toLowerCase().includes(q) ||
        getCompanyName(e.companyId).toLowerCase().includes(q)
      );
    });
  }, [enrollments, tab, search, statusFilter, moduleFilter, dateFrom, dateTo, getModuleTitle, getCompanyName]);

  const filteredAttendance = useMemo(() => {
    const q = search.trim().toLowerCase();
    return attendanceRows.filter((a) => {
      if (statusFilter !== "ALL" && a.status !== statusFilter) return false;
      if (moduleFilter !== "ALL" && String(a.moduleId) !== moduleFilter) return false;
      if (!q) return true;
      return (
        a.participantName.toLowerCase().includes(q) ||
        a.batchCode.toLowerCase().includes(q)
      );
    });
  }, [attendanceRows, search, statusFilter, moduleFilter]);

  const filteredSubmissions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assessmentSubmissions.filter((s) => {
      if (statusFilter !== "ALL" && (s.reviewStatus || "auto") !== statusFilter) return false;
      if (moduleFilter !== "ALL" && String(s.moduleId) !== moduleFilter) return false;
      if (!q) return true;
      return (
        s.participantName.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        getModuleTitle(s.moduleId).toLowerCase().includes(q)
      );
    });
  }, [assessmentSubmissions, search, statusFilter, moduleFilter, getModuleTitle]);

  const filteredNotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return personalNoteRows.filter((n) => {
      if (moduleFilter !== "ALL" && String(n.moduleId) !== moduleFilter) return false;
      if (!q) return true;
      return (
        n.userName.toLowerCase().includes(q) ||
        n.materialTitle.toLowerCase().includes(q) ||
        n.note.toLowerCase().includes(q)
      );
    });
  }, [personalNoteRows, search, moduleFilter]);

  const pagedSchedules = useMemo(
    () => paginateItems(filteredSchedules, page, pageSize),
    [filteredSchedules, page, pageSize]
  );
  const pagedEnrollments = useMemo(
    () => paginateItems(filteredEnrollments, page, pageSize),
    [filteredEnrollments, page, pageSize]
  );
  const pagedAttendance = useMemo(
    () => paginateItems(filteredAttendance, page, pageSize),
    [filteredAttendance, page, pageSize]
  );
  const pagedSubmissions = useMemo(
    () => paginateItems(filteredSubmissions, page, pageSize),
    [filteredSubmissions, page, pageSize]
  );
  const pagedNotes = useMemo(
    () => paginateItems(filteredNotes, page, pageSize),
    [filteredNotes, page, pageSize]
  );

  const detailSchedule =
    detailKind === "schedule" && detailId !== null
      ? schedules.find((s) => s.id === detailId) || null
      : null;
  const detailEnrollment =
    detailKind === "enrollment" && detailId !== null
      ? enrollments.find((e) => e.id === detailId) || null
      : null;

  const detailRel = useMemo(() => {
    if (detailSchedule) {
      return getEntityRelationSummary(snapshot, "schedule", detailSchedule.id);
    }
    if (detailEnrollment) {
      return getEntityRelationSummary(snapshot, "enrollment", detailEnrollment.id);
    }
    return null;
  }, [snapshot, detailSchedule, detailEnrollment]);

  if (!allowed) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-2">
        <ShieldAlert className="w-8 h-8 text-rose-500 mx-auto" />
        <h2 className="text-base font-bold text-slate-900">Akses Operasional Dibatasi</h2>
        <p className="text-xs text-slate-500">
          Silakan masuk menggunakan akun Trainer, Admin Operasional, atau Kepala Admin.
        </p>
      </div>
    );
  }

  const resetFilters = () => {
    setSearch("");
    setStatusFilter("ALL");
    setModuleFilter("ALL");
    setDateFrom("");
    setDateTo("");
    setPage(1);
  };

  const schedColumns: RepositoryColumn<TrainingSchedule>[] = [
    {
      key: "batch",
      header: "Kode Batch",
      render: (s) => (
        <div>
          <span className="font-mono font-bold text-blue-700">{s.batchCode}</span>
          <div className="text-[10px] text-slate-400">
            {s.startDate} s/d {s.endDate}
          </div>
        </div>
      ),
    },
    {
      key: "mod",
      header: "Modul, Komponen Silabus & System Operasi",
      render: (s) => {
        const comps = getScheduleSyllabusComponents(s, materials, tieredPrograms);
        return (
          <div>
            <div className="font-semibold text-slate-900">{getModuleTitle(s.moduleId)}</div>
            {comps.length > 0 && (
              <div className="mt-1 flex flex-wrap gap-1">
                {comps.map((c, idx) => (
                  <span
                    key={`${s.id}-ops-comp-${idx}`}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-[10px] font-semibold text-indigo-800"
                  >
                    <span>{c.title}</span>
                    <span className="text-indigo-600 font-bold">({c.contentType})</span>
                  </span>
                ))}
              </div>
            )}
            <div className="text-[11px] text-slate-500 mt-0.5">
              {s.method} • {getPlacementName(s.placementId)} • Trainer: {getUserName(s.trainerId)}
            </div>
          </div>
        );
      },
    },
    {
      key: "quota",
      header: "Peserta",
      render: (s) => (
        <span className="font-semibold tabular-nums">
          {(s.participantEnrollmentIds || []).length}/{s.maxQuota}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status Batch",
      render: (s) => <RepositoryStatusBadge status={s.scheduleStatus} />,
    },
  ];

  const enrColumns: RepositoryColumn<UserTrainingEnrollment>[] = [
    {
      key: "id",
      header: "ID",
      render: (e) => <span className="font-mono text-slate-500">#{e.id}</span>,
    },
    {
      key: "name",
      header: "Peserta & Modul",
      render: (e) => (
        <div>
          <div className="font-semibold text-slate-900">{e.fullName}</div>
          <div className="text-[11px] text-slate-500">
            {getModuleTitle(e.moduleId)} • {getCompanyName(e.companyId)}
          </div>
        </div>
      ),
    },
    {
      key: "grade",
      header: "Nilai & Lulus",
      render: (e) => (
        <div className="tabular-nums">
          <span className="font-bold text-slate-900">{e.finalGrade.toFixed(1)}</span>{" "}
          <span className="text-[11px] text-slate-500">
            • {e.isPassed ? "Lulus" : "Belum Lulus"}
          </span>
        </div>
      ),
    },
    {
      key: "cert",
      header: "E-Sertifikat",
      render: (e) =>
        e.certificateNumber ? (
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-[11px] font-bold text-emerald-700">
              {e.certificateNumber}
            </span>
            <RepositoryStatusBadge
              status={e.certificateStatus === "revoked" ? "Revoked" : "Valid"}
            />
          </div>
        ) : (
          <span className="text-slate-400">Belum Terbit</span>
        ),
    },
    {
      key: "status",
      header: "Status",
      render: (e) => <RepositoryStatusBadge status={e.status} />,
    },
  ];

  const subColumns: RepositoryColumn<AssessmentSubmissionRecord>[] = [
    {
      key: "id",
      header: "ID",
      render: (s) => <span className="font-mono text-slate-500">#{s.id}</span>,
    },
    {
      key: "part",
      header: "Peserta & Evaluasi",
      render: (s) => (
        <div>
          <div className="font-semibold text-slate-900">{s.participantName}</div>
          <div className="text-[11px] text-slate-500">
            {s.category} • {getModuleTitle(s.moduleId)}
          </div>
        </div>
      ),
    },
    {
      key: "score",
      header: "Skor",
      render: (s) => (
        <span className="font-bold text-slate-900 tabular-nums">{s.score}/100</span>
      ),
    },
    {
      key: "review",
      header: "Status Review",
      render: (s) => (
        <RepositoryStatusBadge
          status={
            s.reviewStatus === "pending_review"
              ? "Menunggu Koreksi"
              : s.reviewStatus === "graded"
                ? "Terkoreksi Manual"
                : "Skor Otomatis"
          }
        />
      ),
    },
  ];

  const totalByTab =
    tab === "schedules"
      ? filteredSchedules.length
      : tab === "enrollments" || tab === "certificates"
        ? filteredEnrollments.length
        : tab === "attendance"
          ? filteredAttendance.length
          : tab === "submissions"
            ? filteredSubmissions.length
            : filteredNotes.length;

  return (
    <div className="space-y-5">
      <RepositoryShellHeader
        breadcrumbs={[{ label: "Operasional Pelatihan" }]}
        title="Operasional Pelatihan"
        description="Relasi menyeluruh Jadwal Batch → Enrollment Peserta → Presensi → Riwayat Evaluasi → Transkrip & E-Sertifikat resmi."
        totalCount={totalByTab}
        icon={<CalendarRange className="w-5 h-5" />}
        secondaryActions={
          <div className="flex flex-wrap gap-2">
            <Link
              href="/schedule"
              onClick={() => dispatchNavigationStart("/schedule")}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700"
            >
              Kelola Jadwal
            </Link>
            <Link
              href="/users-data"
              onClick={() => dispatchNavigationStart("/users-data")}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700"
            >
              Matriks Peserta (15 Kolom)
            </Link>
          </div>
        }
        tabs={[
          { key: "schedules", label: "Jadwal Batch", count: schedules.length },
          { key: "enrollments", label: "Enrollment & Nilai", count: enrollments.length },
          { key: "attendance", label: "Presensi Batch", count: attendanceRows.length },
          {
            key: "submissions",
            label: "Riwayat Evaluasi",
            count: assessmentSubmissions.length,
            badgeVariant:
              assessmentSubmissions.filter((s) => s.reviewStatus === "pending_review")
                .length > 0
                ? "warning"
                : "default",
          },
          { key: "notes", label: "Catatan Belajar", count: personalNoteRows.length },
          {
            key: "certificates",
            label: "E-Sertifikat",
            count: enrollments.filter((e) => Boolean(e.certificateNumber)).length,
          },
        ]}
        activeTabKey={tab}
        onSelectTab={(k) => {
          setTab(k as OpsTab);
          resetFilters();
        }}
      />

      <RepositoryToolbar
        search={search}
        onSearchChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
        searchPlaceholder="Cari nama peserta, kode batch, nomor sertifikat, atau modul..."
        statusFilter={tab === "notes" ? undefined : statusFilter}
        onStatusFilterChange={
          tab === "notes"
            ? undefined
            : (val) => {
                setStatusFilter(val);
                setPage(1);
              }
        }
        statusOptions={
          tab === "attendance"
            ? [
                { value: "ALL", label: "Semua Presensi" },
                { value: "Hadir", label: "Hadir" },
                { value: "Izin", label: "Izin" },
                { value: "Alpha", label: "Alpha" },
                { value: "Belum Dicatat", label: "Belum Dicatat" },
              ]
            : tab === "submissions"
              ? [
                  { value: "ALL", label: "Semua Status" },
                  { value: "pending_review", label: "Menunggu Koreksi" },
                  { value: "graded", label: "Terkoreksi Manual" },
                  { value: "auto", label: "Skor Otomatis" },
                ]
              : [
                  { value: "ALL", label: "Semua Status" },
                  { value: "Completed", label: "Completed" },
                  { value: "On Progress", label: "On Progress" },
                  { value: "Pending", label: "Pending" },
                  { value: "Cancelled", label: "Cancelled" },
                  { value: "Suspended", label: "Suspended" },
                ]
        }
        relationLabel="Modul"
        relationFilter={moduleFilter}
        onRelationFilterChange={(val) => {
          setModuleFilter(val);
          setPage(1);
        }}
        relationOptions={[
          { value: "ALL", label: "Semua Modul" },
          ...modules.map((m) => ({
            value: String(m.id),
            label: `${m.moduleCode} — ${m.moduleTitle}`,
          })),
        ]}
        dateFrom={tab === "schedules" || tab === "enrollments" ? dateFrom : undefined}
        dateTo={tab === "schedules" || tab === "enrollments" ? dateTo : undefined}
        onDateFromChange={
          tab === "schedules" || tab === "enrollments" ? setDateFrom : undefined
        }
        onDateToChange={
          tab === "schedules" || tab === "enrollments" ? setDateTo : undefined
        }
        pageSize={pageSize}
        onPageSizeChange={(sz) => {
          setPageSize(sz);
          setPage(1);
        }}
        onResetFilters={resetFilters}
        hasActiveFilters={
          Boolean(search) ||
          statusFilter !== "ALL" ||
          moduleFilter !== "ALL" ||
          Boolean(dateFrom) ||
          Boolean(dateTo)
        }
      />

      {tab === "schedules" && (
        <RepositoryDataTable
          rows={pagedSchedules.slice}
          columns={schedColumns}
          keyExtractor={(s) => s.id}
          totalItems={pagedSchedules.totalItems}
          currentPage={pagedSchedules.currentPage}
          totalPages={pagedSchedules.totalPages}
          startIndex={pagedSchedules.startIndex}
          endIndex={pagedSchedules.endIndex}
          onPageChange={setPage}
          isLoading={!isStoreHydrated}
          onRowClick={(s) => {
            setDetailKind("schedule");
            setDetailId(s.id);
          }}
          onResetFilters={resetFilters}
          renderRowActions={(s) => (
            <>
              <button
                type="button"
                onClick={() => {
                  setDetailKind("schedule");
                  setDetailId(s.id);
                }}
                className="px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold inline-flex items-center gap-1"
              >
                <Eye className="w-3 h-3" />
                <span>Detail</span>
              </button>
              <Link
                href={`/schedule/${s.id}`}
                onClick={() => dispatchNavigationStart(`/schedule/${s.id}`)}
                className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-blue-600 text-white font-semibold text-[11px]"
              >
                Presensi
              </Link>
            </>
          )}
        />
      )}

      {(tab === "enrollments" || tab === "certificates") && (
        <RepositoryDataTable
          rows={pagedEnrollments.slice}
          columns={enrColumns}
          keyExtractor={(e) => e.id}
          totalItems={pagedEnrollments.totalItems}
          currentPage={pagedEnrollments.currentPage}
          totalPages={pagedEnrollments.totalPages}
          startIndex={pagedEnrollments.startIndex}
          endIndex={pagedEnrollments.endIndex}
          onPageChange={setPage}
          isLoading={!isStoreHydrated}
          onRowClick={(e) => {
            setDetailKind("enrollment");
            setDetailId(e.id);
          }}
          onResetFilters={resetFilters}
          renderRowActions={(e) => (
            <>
              <button
                type="button"
                onClick={() => {
                  setDetailKind("enrollment");
                  setDetailId(e.id);
                }}
                className="px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold inline-flex items-center gap-1"
              >
                <Eye className="w-3 h-3" />
                <span>Detail</span>
              </button>
              {e.certificateNumber && (
                <button
                  type="button"
                  onClick={() => setInspectedCertId(e.id)}
                  className="px-2 py-1 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-semibold inline-flex items-center gap-1"
                >
                  <Award className="w-3 h-3" />
                  <span>Inspect</span>
                </button>
              )}
              {canManageCert && e.certificateNumber && (
                <button
                  type="button"
                  onClick={async () => {
                    if (e.certificateStatus === "revoked") {
                      const res = reissueCertificate(e.id);
                      if (res && !res.ok) {
                        notify({
                          type: "error",
                          title: "Penerbitan Ulang Ditolak",
                          message: res.error || "Peserta belum memenuhi syarat kelulusan.",
                          category: "Sertifikasi",
                        });
                      } else {
                        notify({
                          type: "success",
                          title: "Sertifikat Diaktifkan Kembali",
                          message: `${e.certificateNumber} kembali valid.`,
                          category: "Sertifikasi",
                        });
                      }
                    } else {
                      const ok = await confirm({
                        title: `Cabut Sertifikat ${e.certificateNumber}?`,
                        message:
                          "Status sertifikat akan diubah menjadi Revoked dan verifikasi publik akan menolak nomor seri ini.",
                        confirmLabel: "Ya, Revoke",
                        variant: "danger",
                      });
                      if (ok) {
                        const res = revokeCertificate(
                          e.id,
                          "Dicabut oleh Admin melalui Pusat Data."
                        );
                        if (res && !res.ok && res.error) {
                          notify({
                            type: "error",
                            title: "Pencabutan Gagal",
                            message: res.error,
                            category: "Sertifikasi",
                          });
                        }
                      }
                    }
                  }}
                  className={`p-1.5 rounded-lg border ${
                    e.certificateStatus === "revoked"
                      ? "border-blue-200 bg-blue-50 text-blue-700"
                      : "border-rose-200 bg-rose-50 text-rose-700"
                  }`}
                  title={
                    e.certificateStatus === "revoked"
                      ? "Aktifkan Kembali Sertifikat"
                      : "Revoke Sertifikat"
                  }
                >
                  {e.certificateStatus === "revoked" ? (
                    <RotateCcw className="w-3.5 h-3.5" />
                  ) : (
                    <Ban className="w-3.5 h-3.5" />
                  )}
                </button>
              )}
            </>
          )}
        />
      )}

      {tab === "attendance" && (
        <RepositoryDataTable
          rows={pagedAttendance.slice}
          keyExtractor={(a) => a.key}
          columns={[
            {
              key: "batch",
              header: "Kode Batch",
              render: (a) => (
                <span className="font-mono font-bold text-blue-700">{a.batchCode}</span>
              ),
            },
            {
              key: "part",
              header: "Peserta & Modul",
              render: (a) => (
                <div>
                  <div className="font-semibold text-slate-900">{a.participantName}</div>
                  <div className="text-[11px] text-slate-500">
                    {getModuleTitle(a.moduleId)}
                  </div>
                </div>
              ),
            },
            {
              key: "status",
              header: "Status Kehadiran",
              render: (a) => <RepositoryStatusBadge status={a.status} />,
            },
            {
              key: "upd",
              header: "Diperbarui",
              render: (a) => (
                <span className="font-mono text-[11px] text-slate-500">{a.updatedAt}</span>
              ),
            },
          ]}
          totalItems={pagedAttendance.totalItems}
          currentPage={pagedAttendance.currentPage}
          totalPages={pagedAttendance.totalPages}
          startIndex={pagedAttendance.startIndex}
          endIndex={pagedAttendance.endIndex}
          onPageChange={setPage}
          isLoading={!isStoreHydrated}
          onResetFilters={resetFilters}
          renderRowActions={(a) => (
            <Link
              href={`/schedule/${a.scheduleId}`}
              onClick={() => dispatchNavigationStart(`/schedule/${a.scheduleId}`)}
              className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-blue-600 text-white text-[11px] font-semibold"
            >
              Ubah di Batch
            </Link>
          )}
        />
      )}

      {tab === "submissions" && (
        <RepositoryDataTable
          rows={pagedSubmissions.slice}
          columns={subColumns}
          keyExtractor={(s) => s.id}
          totalItems={pagedSubmissions.totalItems}
          currentPage={pagedSubmissions.currentPage}
          totalPages={pagedSubmissions.totalPages}
          startIndex={pagedSubmissions.startIndex}
          endIndex={pagedSubmissions.endIndex}
          onPageChange={setPage}
          isLoading={!isStoreHydrated}
          onResetFilters={resetFilters}
          renderRowActions={(s) =>
            canGradeManual && s.reviewStatus === "pending_review" ? (
              <button
                type="button"
                onClick={() => {
                  const nextScore = s.suggestedScore ?? 85;
                  const updated = updateAssessmentSubmissionScore(
                    s.id,
                    nextScore,
                    {
                      trainerNote: "Dinilai dari Pusat Data Operasional",
                      markAsManualTrainer: true,
                    }
                  );
                  if (!updated) {
                    notify({
                      type: "error",
                      title: "Gagal Menetapkan Nilai",
                      message: "Pastikan akun Anda memiliki izin koreksi untuk submission ini.",
                      category: "Penilaian",
                    });
                    return;
                  }
                  notify({
                    type: "success",
                    title: "Nilai Ditetapkan",
                    message: `Skor ${nextScore} disimpan untuk ${s.participantName}.`,
                    category: "Penilaian",
                  });
                }}
                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold inline-flex items-center gap-1"
              >
                <CheckCircle2 className="w-3 h-3" />
                <span>Setujui Skor ({s.suggestedScore ?? 85})</span>
              </button>
            ) : canGradeManual || store.can("manage_quiz") ? (
              <Link
                href={`/quiz?tab=grading`}
                onClick={() => dispatchNavigationStart(`/quiz?tab=grading`)}
                className="px-2.5 py-1 rounded-lg border border-slate-200 text-slate-700 font-semibold"
              >
                Buka Koreksi
              </Link>
            ) : (
              <span className="text-[11px] font-semibold text-slate-400">
                {s.reviewStatus === "pending_review" ? "Menunggu Trainer" : "Terkunci"}
              </span>
            )
          }
        />
      )}

      {tab === "notes" && (
        <RepositoryDataTable
          rows={pagedNotes.slice}
          keyExtractor={(n) => n.key}
          columns={[
            {
              key: "user",
              header: "Peserta",
              render: (n) => <span className="font-semibold text-slate-900">{n.userName}</span>,
            },
            {
              key: "mat",
              header: "Materi & Modul",
              render: (n) => (
                <div>
                  <div className="font-medium text-slate-800">{n.materialTitle}</div>
                  <div className="text-[11px] text-slate-500">
                    {n.moduleId ? getModuleTitle(n.moduleId) : "-"}
                  </div>
                </div>
              ),
            },
            {
              key: "note",
              header: "Isi Catatan Belajar",
              render: (n) => (
                <p className="text-slate-600 line-clamp-2 max-w-lg">{n.note}</p>
              ),
            },
          ]}
          totalItems={pagedNotes.totalItems}
          currentPage={pagedNotes.currentPage}
          totalPages={pagedNotes.totalPages}
          startIndex={pagedNotes.startIndex}
          endIndex={pagedNotes.endIndex}
          onPageChange={setPage}
          isLoading={!isStoreHydrated}
          onResetFilters={resetFilters}
        />
      )}

      {/* Unified Detail Drawer for Schedule or Enrollment */}
      <RepositoryDetailDrawer
        open={Boolean(detailSchedule || detailEnrollment)}
        onClose={() => {
          setDetailKind(null);
          setDetailId(null);
        }}
        title={
          detailSchedule
            ? `${detailSchedule.batchCode} — ${getModuleTitle(detailSchedule.moduleId)}`
            : detailEnrollment
              ? `${detailEnrollment.fullName} — ${getModuleTitle(detailEnrollment.moduleId)}`
              : ""
        }
        subtitle={
          detailSchedule
            ? `${detailSchedule.method} • ${getPlacementName(detailSchedule.placementId)}`
            : detailEnrollment
              ? `${getCompanyName(detailEnrollment.companyId)} • ${detailEnrollment.method} (${detailEnrollment.hours} Jam)`
              : ""
        }
        recordId={String(detailSchedule?.id || detailEnrollment?.id || "")}
        status={detailSchedule?.scheduleStatus || detailEnrollment?.status}
        generalFields={
          detailSchedule
            ? (() => {
                const comps = getScheduleSyllabusComponents(
                  detailSchedule,
                  materials,
                  tieredPrograms
                );
                return [
                  { label: "Kode Batch", value: detailSchedule.batchCode },
                  { label: "Modul", value: getModuleTitle(detailSchedule.moduleId) },
                  ...(comps.length > 0
                    ? [
                        {
                          label: "Komponen Silabus",
                          value: comps.map((c) => `${c.title} (${c.contentType})`).join(", "),
                          fullWidth: true,
                        },
                      ]
                    : []),
                  { label: "Trainer", value: getUserName(detailSchedule.trainerId) },
                  { label: "Lokasi / Link", value: detailSchedule.roomOrLink },
                  {
                    label: "Jadwal",
                    value: `${detailSchedule.startDate} s/d ${detailSchedule.endDate} (${detailSchedule.startTime}-${detailSchedule.endTime})`,
                  },
                  {
                    label: "Kapasitas",
                    value: `${(detailSchedule.participantEnrollmentIds || []).length} / ${detailSchedule.maxQuota} peserta`,
                  },
                ];
              })()
            : detailEnrollment
              ? [
                  { label: "Peserta", value: detailEnrollment.fullName },
                  { label: "Perusahaan", value: getCompanyName(detailEnrollment.companyId) },
                  { label: "Modul", value: getModuleTitle(detailEnrollment.moduleId) },
                  {
                    label: "Nilai Akhir & Status",
                    value: `${detailEnrollment.finalGrade.toFixed(2)} (${
                      detailEnrollment.isPassed ? "Lulus" : "Belum Lulus"
                    })`,
                  },
                  {
                    label: "Nomor Sertifikat",
                    value: detailEnrollment.certificateNumber || "Belum Terbit",
                  },
                  {
                    label: "Trainer Feedback",
                    value: detailEnrollment.trainerFeedback || "-",
                    fullWidth: true,
                  },
                ]
              : []
        }
        relations={
          detailRel?.links.map((l) => ({
            label: l.label,
            count: l.count,
            href: l.href,
            description: "Relasi operasional pada batch, evaluasi, dan sertifikasi.",
          })) || []
        }
        auditLogs={detailRel?.matchingAuditLogs || []}
        footerActions={
          detailSchedule ? (
            <Link
              href={`/schedule/${detailSchedule.id}`}
              onClick={() => dispatchNavigationStart(`/schedule/${detailSchedule.id}`)}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-blue-600 text-white text-xs font-semibold"
            >
              Kelola Batch &amp; Presensi
            </Link>
          ) : detailEnrollment ? (
            <>
              <Link
                href={`/print/raport?enrollmentId=${detailEnrollment.id}`}
                target="_blank"
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Cetak Raport &amp; Transkrip</span>
              </Link>
              {detailEnrollment.certificateNumber && (
                <Link
                  href={`/print/certificate?enrollmentId=${detailEnrollment.id}`}
                  target="_blank"
                  className="px-3.5 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold inline-flex items-center gap-1"
                >
                  <Award className="w-3.5 h-3.5" />
                  <span>Cetak Sertifikat</span>
                </Link>
              )}
              <Link
                href={`/users-data?search=${encodeURIComponent(detailEnrollment.fullName)}`}
                onClick={() =>
                  dispatchNavigationStart(
                    `/users-data?search=${encodeURIComponent(detailEnrollment.fullName)}`
                  )
                }
                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold inline-flex items-center gap-1"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Kelola di Data User</span>
              </Link>
            </>
          ) : null
        }
      />

      {inspectedCertId !== null && (() => {
        const enr = enrollments.find((e) => e.id === inspectedCertId);
        const elig = enr ? evaluateEnrollmentEligibility(enr.id) : null;
        if (!enr || !elig) return null;
        const mod = modules.find((m) => m.id === enr.moduleId);
        return (
          <CertificateInspectorModal
            enrollment={enr}
            module={mod}
            eligibility={elig}
            companyName={getCompanyName(enr.companyId)}
            trainerName={getUserName(enr.trainerId)}
            onClose={() => setInspectedCertId(null)}
          />
        );
      })()}
    </div>
  );
}
