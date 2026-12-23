"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  Award,
  BookOpen,
  Briefcase,
  Building2,
  CalendarRange,
  CheckCircle2,
  Clock,
  Download,
  Layers,
  MapPin,
  Search,
  Users,
} from "lucide-react";
import {
  MasterCompany,
  MasterJobLevel,
  MasterJobPosition,
  MasterPlacement,
  ModuleItem,
  ModuleMaterial,
  TieredSchoolProgram,
  TrainingSchedule,
  UserAccount,
  UserTrainingEnrollment,
} from "@/lib/lms-types";
import { getScheduleSyllabusComponents } from "@/lib/lms-audience";
import { useLanguage } from "@/context/LanguageContext";

type AnalysisTab = "modules" | "organization" | "schedules" | "followup";
type OrgSubView = "company" | "placement" | "position";

interface TrainingAnalyticsBreakdownProps {
  filteredEnrollments: UserTrainingEnrollment[];
  filteredSchedules: TrainingSchedule[];
  modules: ModuleItem[];
  materials?: ModuleMaterial[];
  tieredPrograms?: TieredSchoolProgram[];
  companies: MasterCompany[];
  placements: MasterPlacement[];
  jobPositions: MasterJobPosition[];
  jobLevels: MasterJobLevel[];
  users: UserAccount[];
  selectedYear: string;
  onExportCsv: () => void;
}

function summarizeEnrollmentGroup(
  list: UserTrainingEnrollment[],
  schedules: TrainingSchedule[] = []
) {
  const nonCancelled = list.filter((e) => e.status !== "Cancelled");
  const total = list.length;
  const completed = list.filter((e) => e.status === "Completed").length;
  const onProgress = list.filter((e) => e.status === "On Progress").length;
  const pending = list.filter((e) => e.status === "Pending").length;
  const failed = list.filter((e) => e.status === "Failed").length;
  const passed = nonCancelled.filter((e) => e.isPassed).length;
  const evaluated = nonCancelled.filter(
    (e) => e.status === "Completed" || e.status === "Failed" || e.isPassed
  ).length;
  const passRate = evaluated > 0 ? Math.round((passed / evaluated) * 100) : 0;
  const avgGrade =
    nonCancelled.length > 0
      ? Number(
          (
            nonCancelled.reduce((sum, e) => sum + Number(e.finalGrade || 0), 0) /
            nonCancelled.length
          ).toFixed(1)
        )
      : 0;
  const totalHours = Math.round(
    nonCancelled.reduce((sum, e) => sum + Number(e.hours || 0), 0)
  );
  const certified = list.filter(
    (e) =>
      e.status === "Completed" &&
      e.isPassed &&
      Boolean(e.certificateNumber) &&
      e.certificateStatus !== "revoked"
  ).length;

  let attendanceRecorded = 0;
  let attendanceHadir = 0;
  const enrIds = new Set(nonCancelled.map((e) => e.id));
  for (const s of schedules) {
    for (const eid of s.participantEnrollmentIds || []) {
      if (!enrIds.has(eid)) continue;
      const st = s.attendanceMap?.[eid]?.status;
      if (st && st !== "Belum Dicatat") {
        attendanceRecorded += 1;
        if (st === "Hadir") attendanceHadir += 1;
      }
    }
  }

  return {
    total,
    nonCancelledCount: nonCancelled.length,
    completed,
    onProgress,
    pending,
    failed,
    passed,
    evaluated,
    passRate,
    avgGrade,
    totalHours,
    certified,
    attendanceRecorded,
    attendanceHadir,
  };
}

export default function TrainingAnalyticsBreakdown({
  filteredEnrollments,
  filteredSchedules,
  modules,
  materials = [],
  tieredPrograms = [],
  companies,
  placements,
  jobPositions,
  jobLevels,
  users,
  selectedYear,
  onExportCsv,
}: TrainingAnalyticsBreakdownProps) {
  const { tr } = useLanguage();
  const [activeTab, setActiveTab] = useState<AnalysisTab>("modules");
  const [orgSubView, setOrgSubView] = useState<OrgSubView>("company");
  const [searchTerm, setSearchTerm] = useState("");

  const userNameMap = useMemo(
    () => new Map((users || []).map((u) => [u.id, u.fullName])),
    [users]
  );
  const placementNameMap = useMemo(
    () => new Map((placements || []).map((p) => [p.id, p.placementName])),
    [placements]
  );
  const moduleMap = useMemo(
    () => new Map((modules || []).map((m) => [m.id, m])),
    [modules]
  );

  // Overall status breakdown for pipeline strip
  const statusPipeline = useMemo(() => {
    const total = filteredEnrollments.length || 1;
    const buckets = [
      {
        status: "Completed",
        label: tr("Selesai", "Completed"),
        count: filteredEnrollments.filter((e) => e.status === "Completed").length,
        barClass: "bg-emerald-500",
        pillClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
      },
      {
        status: "On Progress",
        label: tr("Sedang Berjalan", "In Progress"),
        count: filteredEnrollments.filter((e) => e.status === "On Progress").length,
        barClass: "bg-blue-600",
        pillClass: "bg-blue-50 text-blue-700 border-blue-200",
      },
      {
        status: "Pending",
        label: tr("Menunggu Mulai", "Pending"),
        count: filteredEnrollments.filter((e) => e.status === "Pending").length,
        barClass: "bg-amber-500",
        pillClass: "bg-amber-50 text-amber-700 border-amber-200",
      },
      {
        status: "Failed",
        label: tr("Perlu Remedial", "Needs Remedial"),
        count: filteredEnrollments.filter((e) => e.status === "Failed").length,
        barClass: "bg-rose-500",
        pillClass: "bg-rose-50 text-rose-700 border-rose-200",
      },
      {
        status: "Cancelled",
        label: tr("Dibatalkan", "Cancelled"),
        count: filteredEnrollments.filter((e) => e.status === "Cancelled").length,
        barClass: "bg-slate-400",
        pillClass: "bg-slate-100 text-slate-600 border-slate-200",
      },
    ];
    return buckets.map((b) => ({
      ...b,
      pct: Math.round((b.count / total) * 100),
    }));
  }, [filteredEnrollments, tr]);

  const moduleBreakdown = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return (modules || [])
      .map((mod) => {
        const list = filteredEnrollments.filter((e) => e.moduleId === mod.id);
        const modScheds = filteredSchedules.filter((s) => s.moduleId === mod.id);
        const stats = summarizeEnrollmentGroup(list, modScheds);
        return {
          mod,
          scheduleCount: modScheds.filter((s) => s.scheduleStatus !== "Cancelled").length,
          ...stats,
        };
      })
      .filter((item) => {
        if (!q) return item.total > 0 || item.scheduleCount > 0 || item.mod.verificationStatus === "Approved";
        return (
          item.mod.moduleCode.toLowerCase().includes(q) ||
          item.mod.moduleTitle.toLowerCase().includes(q) ||
          (item.mod.category || "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.total - a.total || b.scheduleCount - a.scheduleCount || a.mod.moduleTitle.localeCompare(b.mod.moduleTitle));
  }, [modules, filteredEnrollments, filteredSchedules, searchTerm]);

  const companyBreakdown = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return (companies || [])
      .map((c) => {
        const list = filteredEnrollments.filter((e) => e.companyId === c.id);
        const stats = summarizeEnrollmentGroup(list);
        return { company: c, ...stats };
      })
      .filter((item) => {
        if (!q) return item.total > 0 || item.company.isActive;
        return (
          item.company.companyName.toLowerCase().includes(q) ||
          item.company.companyCode.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.total - a.total || a.company.companyName.localeCompare(b.company.companyName));
  }, [companies, filteredEnrollments, searchTerm]);

  const placementBreakdown = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return (placements || [])
      .map((p) => {
        const list = filteredEnrollments.filter((e) => e.placementId === p.id);
        const pScheds = filteredSchedules.filter((s) => s.placementId === p.id);
        const stats = summarizeEnrollmentGroup(list, pScheds);
        return {
          placement: p,
          batchCount: pScheds.filter((s) => s.scheduleStatus !== "Cancelled").length,
          ...stats,
        };
      })
      .filter((item) => {
        if (!q) return item.total > 0 || item.batchCount > 0 || item.placement.isActive;
        return (
          item.placement.placementName.toLowerCase().includes(q) ||
          item.placement.region.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.total - a.total || b.batchCount - a.batchCount);
  }, [placements, filteredEnrollments, filteredSchedules, searchTerm]);

  const positionAndLevelBreakdown = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const posRows = (jobPositions || [])
      .map((pos) => {
        const list = filteredEnrollments.filter((e) => e.jobPositionId === pos.id);
        return { id: pos.id, name: pos.positionName, sub: pos.department, ...summarizeEnrollmentGroup(list) };
      })
      .filter((row) =>
        q
          ? row.name.toLowerCase().includes(q) || row.sub.toLowerCase().includes(q)
          : row.total > 0
      )
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));

    const lvlRows = (jobLevels || [])
      .map((lvl) => {
        const list = filteredEnrollments.filter((e) => e.jobLevelId === lvl.id);
        return { id: lvl.id, name: lvl.levelName, rank: lvl.levelRank, ...summarizeEnrollmentGroup(list) };
      })
      .filter((row) => (q ? row.name.toLowerCase().includes(q) : row.total > 0))
      .sort((a, b) => a.rank - b.rank);

    return { posRows, lvlRows };
  }, [jobPositions, jobLevels, filteredEnrollments, searchTerm]);

  const scheduleRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return [...(filteredSchedules || [])]
      .map((sched) => {
        const mod = moduleMap.get(sched.moduleId);
        const trainerName = userNameMap.get(sched.trainerId) || "-";
        const placementName = placementNameMap.get(sched.placementId) || "-";
        const pids = sched.participantEnrollmentIds || [];
        let hadir = 0;
        let recorded = 0;
        for (const eid of pids) {
          const st = sched.attendanceMap?.[eid]?.status;
          if (st && st !== "Belum Dicatat") {
            recorded += 1;
            if (st === "Hadir") hadir += 1;
          }
        }
        const attRate = recorded > 0 ? Math.round((hadir / recorded) * 100) : 0;
        const syllabusComponents = getScheduleSyllabusComponents(
          sched,
          materials,
          tieredPrograms
        );
        return {
          sched,
          moduleTitle: mod ? `${mod.moduleCode} - ${mod.moduleTitle}` : `Modul #${sched.moduleId}`,
          syllabusComponents,
          trainerName,
          placementName,
          enrolledCount: pids.length,
          hadir,
          recorded,
          attRate,
        };
      })
      .filter((row) => {
        if (!q) return true;
        return (
          row.sched.batchCode.toLowerCase().includes(q) ||
          row.moduleTitle.toLowerCase().includes(q) ||
          row.syllabusComponents.some(
            (c) =>
              c.title.toLowerCase().includes(q) || c.contentType.toLowerCase().includes(q)
          ) ||
          row.trainerName.toLowerCase().includes(q) ||
          row.placementName.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.sched.startDate || "").localeCompare(a.sched.startDate || ""));
  }, [filteredSchedules, materials, tieredPrograms, moduleMap, userNameMap, placementNameMap, searchTerm]);

  const operationalFollowUps = useMemo(() => {
    const needRemedial = filteredEnrollments.filter((e) => {
      const kkm = moduleMap.get(e.moduleId)?.passingGrade ?? 75;
      return e.status === "Failed" || (e.status === "Completed" && (!e.isPassed || e.finalGrade < kkm));
    });

    const missingCertificates = filteredEnrollments.filter(
      (e) =>
        e.status === "Completed" &&
        e.isPassed &&
        (!e.certificateNumber || e.certificateStatus === "revoked")
    );

    const pendingParticipants = filteredEnrollments.filter((e) => e.status === "Pending");

    const incompleteAttendanceBatches = scheduleRows.filter(
      (r) =>
        r.sched.scheduleStatus !== "Cancelled" &&
        r.enrolledCount > 0 &&
        r.recorded < r.enrolledCount
    );

    return {
      needRemedial,
      missingCertificates,
      pendingParticipants,
      incompleteAttendanceBatches,
    };
  }, [filteredEnrollments, moduleMap, scheduleRows]);

  const tabItems: { key: AnalysisTab; label: string; count?: number; icon: React.ComponentType<{ className?: string }> }[] = [
    {
      key: "modules",
      label: tr("Analisis Modul", "Module Analysis"),
      count: moduleBreakdown.length,
      icon: BookOpen,
    },
    {
      key: "organization",
      label: tr("Perusahaan & Jabatan", "Company & Position"),
      icon: Building2,
    },
    {
      key: "schedules",
      label: tr("Jadwal & Presensi", "Batches & Attendance"),
      count: scheduleRows.length,
      icon: CalendarRange,
    },
    {
      key: "followup",
      label: tr("Tindak Lanjut", "Follow-Up"),
      count:
        operationalFollowUps.needRemedial.length +
        operationalFollowUps.missingCertificates.length +
        operationalFollowUps.incompleteAttendanceBatches.length,
      icon: AlertTriangle,
    },
  ];

  const periodText = selectedYear === "ALL" ? tr("Semua Periode", "All Periods") : `${tr("Tahun", "Year")} ${selectedYear}`;

  return (
    <section className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200/90 shadow-sm space-y-5">
      {/* Section Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-slate-100 pb-4">
        <div className="flex items-start gap-3">
          <span className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center shrink-0">
            <Layers className="w-5 h-5" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-slate-900">
                {tr("Analisis Data Training & Kinerja Operasional", "Training Data & Operational Analytics")}
              </h2>
              <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700">
                {periodText}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              {tr(
                "Rincian performa per modul pelatihan, perusahaan mitra, jabatan, okupansi batch, dan daftar tindak lanjut.",
                "Detailed breakdown by training module, partner company, position, batch occupancy, and follow-up actions."
              )}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onExportCsv}
          className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition shrink-0 self-start lg:self-auto"
        >
          <Download className="w-4 h-4" />
          <span>{tr("Ekspor Analisis CSV", "Export Analytics CSV")}</span>
        </button>
      </div>

      {/* Status Distribution Strip */}
      <div className="rounded-xl bg-slate-50/90 border border-slate-200/80 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-slate-800">
            {tr("Komposisi Status Peserta", "Participant Status Composition")} ({filteredEnrollments.length})
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {statusPipeline.map((item) => (
              <Link
                key={item.status}
                href={`/users-data?status=${encodeURIComponent(item.status)}`}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-semibold hover:opacity-85 transition ${item.pillClass}`}
              >
                <span className={`w-2 h-2 rounded-full ${item.barClass}`} />
                <span>{item.label}:</span>
                <span className="tabular-nums">{item.count}</span>
                <span className="opacity-70 tabular-nums">({item.pct}%)</span>
              </Link>
            ))}
          </div>
        </div>

        <div className="h-2.5 w-full rounded-full bg-slate-200 overflow-hidden flex">
          {filteredEnrollments.length === 0 ? (
            <div className="h-full w-full bg-slate-200" />
          ) : (
            statusPipeline.map(
              (item) =>
                item.count > 0 && (
                  <div
                    key={item.status}
                    style={{ width: `${(item.count / filteredEnrollments.length) * 100}%` }}
                    className={`h-full ${item.barClass} transition-all duration-300`}
                    title={`${item.label}: ${item.count}`}
                  />
                )
            )
          )}
        </div>
      </div>

      {/* Tabs + Search Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
          {tabItems.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => {
                  setActiveTab(t.key);
                  setSearchTerm("");
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition ${
                  active
                    ? "bg-white text-blue-700 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{t.label}</span>
                {t.count !== undefined && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] tabular-nums ${
                      active ? "bg-blue-50 text-blue-700" : "bg-slate-200/80 text-slate-700"
                    }`}
                  >
                    {t.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {activeTab !== "followup" && (
          <div className="relative w-full md:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={tr("Cari modul, perusahaan, batch...", "Search module, company, batch...")}
              className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-800 outline-none focus:border-blue-500"
            />
          </div>
        )}
      </div>

      {/* TAB 1: MODULES BREAKDOWN */}
      {activeTab === "modules" && (
        <div className="overflow-x-auto rounded-xl border border-slate-200/80">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="py-3 px-4">{tr("Modul / Program", "Module / Program")}</th>
                <th className="py-3 px-3 text-center">{tr("Peserta", "Trainees")}</th>
                <th className="py-3 px-3">{tr("Status Progres", "Progress Status")}</th>
                <th className="py-3 px-3">{tr("Kelulusan", "Pass Rate")}</th>
                <th className="py-3 px-3 text-center">{tr("Rata Nilai", "Avg Score")}</th>
                <th className="py-3 px-3 text-center">{tr("Jam & Sertifikat", "Hours & Certs")}</th>
                <th className="py-3 px-4 text-right">{tr("Aksi", "Action")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {moduleBreakdown.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    {tr(
                      "Tidak ada data modul yang cocok dengan filter saat ini.",
                      "No module data matches the current filters."
                    )}
                  </td>
                </tr>
              ) : (
                moduleBreakdown.map((row) => {
                  const meetsKkm = row.nonCancelledCount > 0 && row.avgGrade >= row.mod.passingGrade;
                  return (
                    <tr key={row.mod.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                            {row.mod.moduleCode}
                          </span>
                          <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-blue-50 text-blue-700">
                            {row.mod.category || "Teknis"}
                          </span>
                        </div>
                        <div className="font-semibold text-slate-900 mt-1">
                          {row.mod.moduleTitle}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {tr("KKM:", "Min:")} {row.mod.passingGrade}% • {row.scheduleCount} {tr("batch", "batches")}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-center font-bold text-slate-900 text-sm tabular-nums">
                        {row.total}
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex flex-wrap gap-1.5 text-[11px] tabular-nums">
                          <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-medium">
                            {row.completed} {tr("Selesai", "Done")}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-medium">
                            {row.onProgress} {tr("Aktif", "Active")}
                          </span>
                          {row.pending > 0 && (
                            <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-700 font-medium">
                              {row.pending} {tr("Pending", "Pending")}
                            </span>
                          )}
                          {row.failed > 0 && (
                            <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 font-medium">
                              {row.failed} {tr("Gagal", "Failed")}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 min-w-[130px]">
                        <div className="flex items-center justify-between text-[11px] mb-1 tabular-nums">
                          <span className="font-semibold text-slate-800">{row.passRate}%</span>
                          <span className="text-slate-500">
                            {row.passed}/{row.evaluated}
                          </span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              row.passRate >= 75
                                ? "bg-emerald-500"
                                : row.passRate >= 50
                                  ? "bg-amber-500"
                                  : "bg-slate-400"
                            }`}
                            style={{ width: `${Math.min(row.passRate, 100)}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-3 px-3 text-center tabular-nums">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-lg font-bold ${
                            row.nonCancelledCount === 0
                              ? "bg-slate-100 text-slate-500"
                              : meetsKkm
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-amber-50 text-amber-700"
                          }`}
                        >
                          {row.avgGrade}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-center tabular-nums text-slate-700">
                        <div className="font-semibold">
                          {row.totalHours} {tr("jam", "hrs")}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {row.certified} {tr("sertifikat", "certs")}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <Link
                          href={`/users-data?moduleId=${row.mod.id}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 font-semibold transition"
                        >
                          <span>{tr("Peserta", "Trainees")}</span>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </Link>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 2: COMPANY, PLACEMENT & POSITION BREAKDOWN */}
      {activeTab === "organization" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setOrgSubView("company")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                orgSubView === "company"
                  ? "bg-blue-600 text-white border-blue-600"
                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>{tr("Perusahaan", "Companies")} ({companyBreakdown.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setOrgSubView("placement")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                orgSubView === "placement"
                  ? "bg-blue-600 text-white border-blue-600"
                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
              }`}
            >
              <MapPin className="w-3.5 h-3.5" />
              <span>{tr("System Operasi", "Operations Systems")} ({placementBreakdown.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setOrgSubView("position")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                orgSubView === "position"
                  ? "bg-blue-600 text-white border-blue-600"
                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
              }`}
            >
              <Briefcase className="w-3.5 h-3.5" />
              <span>{tr("Jabatan & Level Jabatan", "Positions & Job Levels")}</span>
            </button>
          </div>

          {orgSubView === "company" && (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {companyBreakdown.length === 0 ? (
                <div className="col-span-full py-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                  {tr("Belum ada data perusahaan untuk filter ini.", "No company data for this filter.")}
                </div>
              ) : (
                companyBreakdown.map(({ company, total, completed, passRate, avgGrade, certified, totalHours }) => (
                  <div
                    key={company.id}
                    className="rounded-xl border border-slate-200 p-4 space-y-3 bg-white hover:border-blue-200 transition"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                          {company.companyCode}
                        </span>
                        <h3 className="font-bold text-sm text-slate-900 mt-1">
                          {company.companyName}
                        </h3>
                      </div>
                      <span className="text-lg font-bold text-blue-600 tabular-nums">{total}</span>
                    </div>
                    <div className="grid grid-cols-4 gap-2 text-center bg-slate-50 rounded-lg p-2 text-[11px] tabular-nums">
                      <div>
                        <div className="text-slate-500">{tr("Selesai", "Done")}</div>
                        <div className="font-bold text-slate-900">{completed}</div>
                      </div>
                      <div>
                        <div className="text-slate-500">{tr("Lulus", "Pass")}</div>
                        <div className="font-bold text-emerald-600">{passRate}%</div>
                      </div>
                      <div>
                        <div className="text-slate-500">{tr("Nilai", "Avg")}</div>
                        <div className="font-bold text-slate-900">{avgGrade}</div>
                      </div>
                      <div>
                        <div className="text-slate-500">{tr("Jam", "Hrs")}</div>
                        <div className="font-bold text-slate-900">{totalHours}</div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-xs pt-1">
                      <span className="text-slate-500 tabular-nums">
                        {certified} {tr("E-Sertifikat terbit", "E-Certs issued")}
                      </span>
                      <Link
                        href={`/users-data?companyId=${company.id}`}
                        className="inline-flex items-center gap-1 text-blue-600 font-semibold hover:underline"
                      >
                        {tr("Filter Peserta", "View Trainees")}
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {orgSubView === "placement" && (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {placementBreakdown.map(({ placement, batchCount, total, passRate, avgGrade, attendanceHadir, attendanceRecorded }) => {
                const attPct = attendanceRecorded > 0 ? Math.round((attendanceHadir / attendanceRecorded) * 100) : 0;
                return (
                  <div
                    key={placement.id}
                    className="rounded-xl border border-slate-200 p-4 space-y-3 bg-white hover:border-blue-200 transition"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[11px] font-medium text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full">
                          {placement.region}
                        </span>
                        <h3 className="font-bold text-sm text-slate-900 mt-1.5">
                          {placement.placementName}
                        </h3>
                      </div>
                      <span className="text-lg font-bold text-slate-900 tabular-nums">{total}</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-center bg-slate-50 rounded-lg p-2 text-[11px] tabular-nums">
                      <div>
                        <div className="text-slate-500">{tr("Batch", "Batches")}</div>
                        <div className="font-bold text-slate-900">{batchCount}</div>
                      </div>
                      <div>
                        <div className="text-slate-500">{tr("Kelulusan", "Pass Rate")}</div>
                        <div className="font-bold text-emerald-600">{passRate}%</div>
                      </div>
                      <div>
                        <div className="text-slate-500">{tr("Presensi", "Attendance")}</div>
                        <div className="font-bold text-blue-600">{attPct}%</div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-xs pt-1">
                      <span className="text-slate-500 tabular-nums">
                        {tr("Rata nilai:", "Avg score:")} <strong className="text-slate-800">{avgGrade}</strong>
                      </span>
                      <Link
                        href={`/users-data?placementId=${placement.id}`}
                        className="inline-flex items-center gap-1 text-blue-600 font-semibold hover:underline"
                      >
                        {tr("Lihat Area", "View Area")}
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {orgSubView === "position" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Briefcase className="w-4 h-4 text-blue-600" />
                  {tr("Berdasarkan Jabatan", "By Job Position")}
                </h3>
                {positionAndLevelBreakdown.posRows.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4">
                    {tr("Belum ada peserta training untuk jabatan pada filter ini.", "No participants for job positions under this filter.")}
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {positionAndLevelBreakdown.posRows.map((row) => (
                      <div key={row.id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-100 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="font-semibold text-slate-900">{row.name}</span>
                            <span className="text-[11px] text-slate-500 ml-2">({row.sub})</span>
                          </div>
                          <span className="font-bold text-slate-800 tabular-nums">
                            {row.total} {tr("peserta", "trainees")}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-slate-600 tabular-nums">
                          <span>{tr("Kelulusan:", "Pass:")} {row.passRate}% • {tr("Rata nilai:", "Avg:")} {row.avgGrade}</span>
                          <span>{row.totalHours} {tr("jam", "hrs")}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Award className="w-4 h-4 text-indigo-600" />
                  {tr("Berdasarkan Level Jabatan", "By Job Level")}
                </h3>
                {positionAndLevelBreakdown.lvlRows.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4">
                    {tr("Belum ada data level jabatan.", "No job level data.")}
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {positionAndLevelBreakdown.lvlRows.map((row) => (
                      <div key={row.id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-100 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900">
                            L{row.rank} • {row.name}
                          </span>
                          <span className="font-bold text-slate-800 tabular-nums">
                            {row.total} {tr("peserta", "trainees")}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-slate-600 tabular-nums">
                          <span>{tr("Kelulusan:", "Pass:")} {row.passRate}% • {tr("Rata nilai:", "Avg:")} {row.avgGrade}</span>
                          <span>{row.certified} {tr("sertifikat", "certs")}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: SCHEDULES & ATTENDANCE */}
      {activeTab === "schedules" && (
        <div className="overflow-x-auto rounded-xl border border-slate-200/80">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="py-3 px-4">{tr("Batch & Modul", "Batch & Module")}</th>
                <th className="py-3 px-3">{tr("Periode & Metode", "Schedule & Method")}</th>
                <th className="py-3 px-3">{tr("Trainer & System Operasi", "Trainer & Operations System")}</th>
                <th className="py-3 px-3 text-center">{tr("Okupansi", "Occupancy")}</th>
                <th className="py-3 px-3">{tr("Presensi Hadir", "Attendance")}</th>
                <th className="py-3 px-3 text-center">{tr("Status", "Status")}</th>
                <th className="py-3 px-4 text-right">{tr("Aksi", "Action")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {scheduleRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    {tr(
                      "Tidak ada jadwal batch yang cocok dengan filter saat ini.",
                      "No batch schedules match the current filters."
                    )}
                  </td>
                </tr>
              ) : (
                scheduleRows.map((row) => (
                  <tr key={row.sched.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4">
                      <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700">
                        {row.sched.batchCode}
                      </span>
                      <div className="font-semibold text-slate-900 mt-1">{row.moduleTitle}</div>
                      {row.syllabusComponents.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {row.syllabusComponents.map((c, idx) => (
                            <span
                              key={`${row.sched.id}-ana-comp-${idx}`}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-[10px] font-semibold text-indigo-800"
                            >
                              <span>{c.title}</span>
                              <span className="text-indigo-600 font-bold">({c.contentType})</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-slate-700">
                      <div className="font-medium tabular-nums">
                        {row.sched.startDate} → {row.sched.endDate}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1.5">
                        <span>{row.sched.method}</span>
                        <span>•</span>
                        <span className="inline-flex items-center gap-0.5 tabular-nums">
                          <Clock className="w-3 h-3" /> {row.sched.totalHours} {tr("jam", "hrs")}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-medium text-slate-800">{row.trainerName}</div>
                      <div className="text-[11px] text-slate-500">{row.placementName}</div>
                    </td>
                    <td className="py-3 px-3 text-center tabular-nums">
                      <span className="inline-flex items-center gap-1 font-bold text-slate-900">
                        <Users className="w-3.5 h-3.5 text-slate-400" />
                        {row.enrolledCount} / {row.sched.maxQuota}
                      </span>
                    </td>
                    <td className="py-3 px-3 min-w-[120px] tabular-nums">
                      <div className="flex items-center justify-between text-[11px] mb-1">
                        <span className="font-semibold text-slate-800">{row.attRate}%</span>
                        <span className="text-slate-500">
                          {row.hadir}/{row.recorded || row.enrolledCount}
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-blue-600"
                          style={{ width: `${Math.min(row.attRate, 100)}%` }}
                        />
                      </div>
                    </td>
                    <td className="py-3 px-3 text-center">
                      <span
                        className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                          row.sched.scheduleStatus === "Completed"
                            ? "bg-emerald-50 text-emerald-700"
                            : row.sched.scheduleStatus === "On Progress"
                              ? "bg-blue-50 text-blue-700"
                              : row.sched.scheduleStatus === "Cancelled"
                                ? "bg-rose-50 text-rose-700"
                                : "bg-amber-50 text-amber-700"
                        }`}
                      >
                        {row.sched.scheduleStatus}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <Link
                        href={`/schedule/${row.sched.id}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-700 font-semibold transition"
                      >
                        <span>{tr("Detail", "Details")}</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 4: OPERATIONAL FOLLOW-UPS */}
      {activeTab === "followup" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Bucket 1: Needs Remedial / Below KKM */}
          <div className="rounded-xl border border-rose-200/80 bg-rose-50/40 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="font-bold text-sm text-rose-900 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600" />
                {tr("Perlu Remedial / Di Bawah KKM", "Remedial / Below Min Score")}
              </div>
              <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-white border border-rose-200 text-rose-700 tabular-nums">
                {operationalFollowUps.needRemedial.length}
              </span>
            </div>
            {operationalFollowUps.needRemedial.length === 0 ? (
              <div className="rounded-lg bg-white p-4 text-center text-xs text-slate-500 border border-rose-100">
                <CheckCircle2 className="w-5 h-5 text-emerald-500 mx-auto mb-1" />
                {tr("Seluruh peserta memenuhi standar kelulusan.", "All trainees meet passing standards.")}
              </div>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {operationalFollowUps.needRemedial.slice(0, 8).map((enr) => (
                  <Link
                    key={enr.id}
                    href={`/users-data?search=${encodeURIComponent(enr.fullName)}`}
                    className="block rounded-lg bg-white p-2.5 border border-rose-100 hover:border-rose-300 transition text-xs"
                  >
                    <div className="flex items-center justify-between font-semibold text-slate-900">
                      <span className="truncate">{enr.fullName}</span>
                      <span className="text-rose-600 tabular-nums">{enr.finalGrade}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 truncate mt-0.5">
                      {moduleMap.get(enr.moduleId)?.moduleTitle || `Modul #${enr.moduleId}`} • {enr.status}
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* Bucket 2: Batch Attendance Gaps */}
          <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="font-bold text-sm text-amber-900 flex items-center gap-2">
                <CalendarRange className="w-4 h-4 text-amber-600" />
                {tr("Presensi Batch Belum Lengkap", "Incomplete Batch Attendance")}
              </div>
              <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-white border border-amber-200 text-amber-700 tabular-nums">
                {operationalFollowUps.incompleteAttendanceBatches.length}
              </span>
            </div>
            {operationalFollowUps.incompleteAttendanceBatches.length === 0 ? (
              <div className="rounded-lg bg-white p-4 text-center text-xs text-slate-500 border border-amber-100">
                <CheckCircle2 className="w-5 h-5 text-emerald-500 mx-auto mb-1" />
                {tr("Semua batch aktif memiliki presensi lengkap.", "All active batches have complete attendance.")}
              </div>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {operationalFollowUps.incompleteAttendanceBatches.slice(0, 8).map((row) => (
                  <Link
                    key={row.sched.id}
                    href={`/schedule/${row.sched.id}`}
                    className="block rounded-lg bg-white p-2.5 border border-amber-100 hover:border-amber-300 transition text-xs"
                  >
                    <div className="flex items-center justify-between font-semibold text-slate-900">
                      <span>{row.sched.batchCode}</span>
                      <span className="text-amber-700 tabular-nums">
                        {row.recorded}/{row.enrolledCount} {tr("dicatat", "marked")}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 truncate mt-0.5">
                      {row.moduleTitle} ({row.sched.startDate})
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* Bucket 3: Pending Start & Certificate Action */}
          <div className="rounded-xl border border-blue-200/80 bg-blue-50/40 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="font-bold text-sm text-blue-900 flex items-center gap-2">
                <Award className="w-4 h-4 text-blue-600" />
                {tr("Pending & Kelengkapan Sertifikat", "Pending & Certificate Readiness")}
              </div>
              <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-white border border-blue-200 text-blue-700 tabular-nums">
                {operationalFollowUps.pendingParticipants.length +
                  operationalFollowUps.missingCertificates.length}
              </span>
            </div>
            <div className="space-y-2 text-xs">
              <Link
                href="/users-data?status=Pending"
                className="flex items-center justify-between rounded-lg bg-white p-3 border border-blue-100 hover:border-blue-300 transition"
              >
                <div>
                  <div className="font-semibold text-slate-900">
                    {tr("Peserta Menunggu Mulai", "Pending Participants")}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {tr("Siap dijadwalkan ke batch training", "Ready to assign to training batches")}
                  </div>
                </div>
                <span className="text-sm font-bold text-blue-600 tabular-nums">
                  {operationalFollowUps.pendingParticipants.length}
                </span>
              </Link>

              <Link
                href="/repository/operations?tab=certificates"
                className="flex items-center justify-between rounded-lg bg-white p-3 border border-blue-100 hover:border-blue-300 transition"
              >
                <div>
                  <div className="font-semibold text-slate-900">
                    {tr("Sertifikat Perlu Penerbitan / Ulang", "Certificates Needing Issue / Reissue")}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {tr("Peserta lulus tanpa nomor aktif / dicabut", "Passed trainees missing active cert / revoked")}
                  </div>
                </div>
                <span className="text-sm font-bold text-indigo-600 tabular-nums">
                  {operationalFollowUps.missingCertificates.length}
                </span>
              </Link>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
