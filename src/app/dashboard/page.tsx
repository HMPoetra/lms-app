"use client";

import React, { useState, useMemo } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  ArrowRight,
  ArrowUpRight,
  Award,
  BookMarked,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  Filter,
  RotateCcw,
  ShieldCheck,
  TriangleAlert,
  Users,
  XCircle,
} from "lucide-react";
import {
  useLMS,
  QUIZ_CATEGORIES,
  computeAnalyticsMetrics,
} from "@/context/LMSContext";
import { resolveModuleApprovalStatus } from "@/lib/lms-approval";
import { useFeedback } from "@/context/FeedbackContext";
import { useLanguage } from "@/context/LanguageContext";
import { ChartSkeleton } from "@/components/PageLoadingView";
import TrainingAnalyticsBreakdown from "@/components/TrainingAnalyticsBreakdown";
import {
  RevealSection,
  StaggerContainer,
  StaggerItem,
} from "@/components/motion/MotionPrimitives";
import { ModalPortal } from "@/components/ui/ModalPortal";

function DashboardChartsLoadingFallback() {
  const { tr } = useLanguage();
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7">
          <ChartSkeleton
            heightClass="h-96"
            label={tr("Memuat grafik sebaran TC...", "Loading TC distribution chart...")}
          />
        </div>
        <div className="xl:col-span-5">
          <ChartSkeleton
            heightClass="h-96"
            label={tr("Memuat tren partisipasi...", "Loading participation trend...")}
          />
        </div>
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-8">
          <ChartSkeleton
            heightClass="h-80"
            label={tr("Memuat radar evaluasi...", "Loading evaluation radar...")}
          />
        </div>
        <div className="xl:col-span-4">
          <ChartSkeleton
            heightClass="h-80"
            label={tr("Memuat proporsi metode...", "Loading method proportion...")}
          />
        </div>
      </div>
    </div>
  );
}

const DashboardCharts = dynamic(() => import("@/components/DashboardCharts"), {
  ssr: false,
  loading: () => <DashboardChartsLoadingFallback />,
});

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
];

export default function DashboardPage() {
  const {
    currentUser,
    users,
    enrollments,
    modules,
    materials,
    tieredPrograms,
    schedules,
    assessmentSubmissions,
    companies,
    placements,
    jobPositions,
    jobLevels,
    verifyModule,
  } = useLMS();
  const { notify } = useFeedback();
  const { tr } = useLanguage();

  const [rejectDialog, setRejectDialog] = useState<{
    kind: "module";
    id: number;
    label: string;
  } | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  const [selectedYear, setSelectedYear] = useState<string>("ALL");
  const [selectedCompany, setSelectedCompany] = useState<string>("ALL");
  const [selectedPlacement, setSelectedPlacement] = useState<string>("ALL");
  const [selectedMethod, setSelectedMethod] = useState<string>("ALL");
  const [selectedModuleId, setSelectedModuleId] = useState<string>("ALL");

  const isAdminOps = currentUser?.role === "admin";
  const canApprove = currentUser?.role === "kepala_admin";

  const availableYears = useMemo(() => {
    const years = new Set<string>(["2026", "2025"]);
    for (const e of enrollments || []) {
      if (e?.enrolledAt && /^\d{4}/.test(e.enrolledAt)) years.add(e.enrolledAt.slice(0, 4));
    }
    for (const s of schedules || []) {
      if (s?.startDate && /^\d{4}/.test(s.startDate)) years.add(s.startDate.slice(0, 4));
    }
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [enrollments, schedules]);

  const resetFilters = () => {
    setSelectedYear("ALL");
    setSelectedCompany("ALL");
    setSelectedPlacement("ALL");
    setSelectedMethod("ALL");
    setSelectedModuleId("ALL");
  };

  const filteredEnrollments = useMemo(() => {
    return (enrollments || []).filter((enr) => {
      const matchYear =
        selectedYear === "ALL" ||
        (enr?.enrolledAt ? enr.enrolledAt.startsWith(selectedYear) : false);
      const matchCompany =
        selectedCompany === "ALL" || enr.companyId === Number(selectedCompany);
      const matchPlacement =
        selectedPlacement === "ALL" || enr.placementId === Number(selectedPlacement);
      const matchMethod =
        selectedMethod === "ALL" || enr.method === selectedMethod;
      const matchModule =
        selectedModuleId === "ALL" || enr.moduleId === Number(selectedModuleId);
      return matchYear && matchCompany && matchPlacement && matchMethod && matchModule;
    });
  }, [enrollments, selectedYear, selectedCompany, selectedPlacement, selectedMethod, selectedModuleId]);

  const filteredSchedules = useMemo(() => {
    return (schedules || []).filter((s) => {
      const matchYear =
        selectedYear === "ALL" ||
        (s?.startDate ? s.startDate.startsWith(selectedYear) : false);
      const matchPlacement =
        selectedPlacement === "ALL" || s.placementId === Number(selectedPlacement);
      const matchMethod =
        selectedMethod === "ALL" || s.method === selectedMethod;
      const matchModule =
        selectedModuleId === "ALL" || s.moduleId === Number(selectedModuleId);
      return matchYear && matchPlacement && matchMethod && matchModule;
    });
  }, [schedules, selectedYear, selectedPlacement, selectedMethod, selectedModuleId]);

  const analytics = useMemo(
    () =>
      computeAnalyticsMetrics({
        enrollments: filteredEnrollments,
        schedules: filteredSchedules,
        modules,
      }),
    [filteredEnrollments, filteredSchedules, modules]
  );

  const scheduledBatchHours = useMemo(
    () =>
      Math.round(
        filteredSchedules
          .filter((s) => s.scheduleStatus !== "Cancelled")
          .reduce((sum, s) => sum + Number(s.totalHours || 0), 0)
      ),
    [filteredSchedules]
  );

  const verifiedModulesCount = (modules || []).filter(
    (m) => m && resolveModuleApprovalStatus(m) === "Approved"
  ).length;

  const pendingGradingCount = useMemo(
    () =>
      (assessmentSubmissions || []).filter(
        (s) => s.reviewStatus === "pending_review"
      ).length,
    [assessmentSubmissions]
  );

  const placementStatusData = useMemo(() => {
    const activeOrReferenced = (placements || []).filter(
      (plc) =>
        plc.isActive ||
        filteredEnrollments.some((e) => e.placementId === plc.id)
    );
    return activeOrReferenced.map((plc) => {
      const plcEnrolls = filteredEnrollments.filter(
        (e) => e.placementId === plc.id
      );
      return {
        placement: (plc?.placementName || "TC")
          .replace("TC - ", "")
          .replace(" Regional", ""),
        Completed: plcEnrolls.filter((e) => e.status === "Completed").length,
        "On Progress": plcEnrolls.filter((e) => e.status === "On Progress").length,
        Pending: plcEnrolls.filter((e) => e.status === "Pending").length,
        Cancelled: plcEnrolls.filter((e) => e.status === "Cancelled").length,
      };
    });
  }, [placements, filteredEnrollments]);

  const monthlyTrendData = useMemo(() => {
    return MONTH_NAMES.map((mName, idx) => {
      const mm = String(idx + 1).padStart(2, "0");
      const monthEnrolls = filteredEnrollments.filter((e) => {
        if (!e?.enrolledAt || e.status === "Cancelled") return false;
        if (selectedYear === "ALL") {
          return e.enrolledAt.slice(5, 7) === mm;
        }
        return e.enrolledAt.startsWith(`${selectedYear}-${mm}`);
      });
      const jamPelatihan = Math.round(
        monthEnrolls.reduce((sum, e) => sum + Number(e.hours || 0), 0)
      );
      return {
        bulan: mName,
        "Jam Pelatihan": jamPelatihan,
        "Jumlah Peserta": monthEnrolls.length,
      };
    });
  }, [filteredEnrollments, selectedYear]);

  const methodComparisonData = useMemo(() => {
    const onlineCount = filteredEnrollments.filter((e) => e.method === "Online").length;
    const offlineCount = filteredEnrollments.filter((e) => e.method === "Offline").length;
    const hybridCount = filteredEnrollments.filter((e) => e.method === "Hybrid").length;
    const items = [
      { name: "Offline (Lab TC)", value: offlineCount },
      { name: "Online (Virtual)", value: onlineCount },
    ];
    if (hybridCount > 0) {
      items.push({ name: "Hybrid", value: hybridCount });
    }
    return items;
  }, [filteredEnrollments]);

  const quizCategoryRadarData = useMemo(() => {
    const activeEnrolls = filteredEnrollments.filter(
      (e) => e.status !== "Cancelled"
    );
    return QUIZ_CATEGORIES.map((cat) => {
      const avg =
        activeEnrolls.length > 0
          ? activeEnrolls.reduce((sum, e) => sum + Number(e.quizScores?.[cat] || 0), 0) /
          activeEnrolls.length
          : 0;
      return {
        category: cat,
        RataRataSkor: Number(avg.toFixed(1)),
        TargetStandar: 75,
      };
    });
  }, [filteredEnrollments]);

  const pendingModules = modules.filter((m) => {
    const st = resolveModuleApprovalStatus(m);
    return st === "Pending Approval" || st === "Under Review";
  });
  const totalPending = pendingModules.length;

  const handleExportAnalyticsCsv = () => {
    const csvCell = (val: unknown): string => {
      const s = String(val ?? "");
      const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
      return `"${safe.replace(/"/g, '""')}"`;
    };

    const lines: string[] = [];
    lines.push([
      "Ringkasan Analisis Training",
      selectedYear === "ALL" ? "Semua Tahun" : selectedYear,
    ].map(csvCell).join(","));
    lines.push([
      "Total Peserta",
      "Peserta Aktif",
      "Selesai",
      "Lulus",
      "Tingkat Kelulusan (%)",
      "Tingkat Kehadiran (%)",
      "Rata Nilai",
      "Jam Belajar Total",
      "Sertifikat Terbit",
    ].map(csvCell).join(","));
    lines.push([
      analytics.totalEnrollments,
      analytics.activeParticipants,
      analytics.completedCount,
      analytics.passedCount,
      analytics.passRate,
      analytics.attendanceRate,
      analytics.averageGrade,
      analytics.totalParticipantHours,
      analytics.certifiedCount,
    ].map(csvCell).join(","));
    lines.push("");
    lines.push([
      "Kode Modul",
      "Judul Modul",
      "Kategori",
      "Total Peserta",
      "Selesai",
      "Sedang Berjalan",
      "Pending",
      "Gagal",
      "Kelulusan (%)",
      "Rata Nilai",
      "Jam Belajar",
      "Sertifikat Terbit",
    ].map(csvCell).join(","));

    for (const mod of modules || []) {
      const list = filteredEnrollments.filter((e) => e.moduleId === mod.id);
      if (list.length === 0 && selectedModuleId !== String(mod.id)) continue;
      const nonCancelled = list.filter((e) => e.status !== "Cancelled");
      const evaluated = nonCancelled.filter(
        (e) => e.status === "Completed" || e.status === "Failed" || e.isPassed
      ).length;
      const passed = nonCancelled.filter((e) => e.isPassed).length;
      const passRate = evaluated > 0 ? Math.round((passed / evaluated) * 100) : 0;
      const avg =
        nonCancelled.length > 0
          ? Number(
              (
                nonCancelled.reduce((s, e) => s + Number(e.finalGrade || 0), 0) /
                nonCancelled.length
              ).toFixed(1)
            )
          : 0;
      const hrs = Math.round(nonCancelled.reduce((s, e) => s + Number(e.hours || 0), 0));
      const certs = list.filter(
        (e) =>
          e.status === "Completed" &&
          e.isPassed &&
          Boolean(e.certificateNumber) &&
          e.certificateStatus !== "revoked"
      ).length;

      lines.push([
        mod.moduleCode,
        mod.moduleTitle,
        mod.category || "Teknis",
        list.length,
        list.filter((e) => e.status === "Completed").length,
        list.filter((e) => e.status === "On Progress").length,
        list.filter((e) => e.status === "Pending").length,
        list.filter((e) => e.status === "Failed").length,
        passRate,
        avg,
        hrs,
        certs,
      ].map(csvCell).join(","));
    }

    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `analisis-training-${selectedYear === "ALL" ? "semua-tahun" : selectedYear}.csv`;
    a.click();
    URL.revokeObjectURL(url);

    notify({
      type: "success",
      title: tr("Ekspor Berhasil", "Export Successful"),
      message: tr(
        "File CSV analisis data training telah diunduh.",
        "Training analytics CSV file has been downloaded."
      ),
      category: "Analytics",
    });
  };

  const handleRejectModule = (id: number, code: string) => {
    setRejectReason("");
    setRejectDialog({ kind: "module", id, label: `Modul ${code}` });
  };

  const submitRejectDialog = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectDialog) return;
    const reason = rejectReason.trim();
    if (reason.length < 5) {
      notify({
        type: "error",
        title: "Alasan Penolakan Diperlukan",
        message: "Masukkan alasan penolakan minimal 5 karakter agar pemilik data dapat melakukan revisi.",
        category: "Approval",
      });
      return;
    }
    const res = verifyModule(rejectDialog.id, "Rejected", reason);
    if (!res.ok) {
      notify({
        type: "error",
        title: "Penolakan Gagal",
        message: res.error || "Gagal memproses penolakan.",
        category: "Approval",
      });
      return;
    }
    notify({
      type: "warning",
      title: "Modul Ditolak",
      message: `${rejectDialog.label} ditolak dengan catatan: "${reason}".`,
      category: "Approval",
    });
    setRejectDialog(null);
    setRejectReason("");
  };

  return (
    <div className="space-y-6">
      {/* 1. CLEAN HEADER & FILTER BAR */}
      <div className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200/90 shadow-sm flex flex-col xl:flex-row xl:items-center xl:justify-between gap-5">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 leading-tight">
              {isAdminOps ? tr("Beranda", "Home") : tr("Dashboard", "Dashboard")}
            </h1>
            {isAdminOps && (
              <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                {tr("Data & Analisis Training", "Training Data & Analytics")}
              </span>
            )}
          </div>
          <p className="text-sm text-slate-600 max-w-xl leading-relaxed">
            {isAdminOps
              ? tr(
                  "Ringkasan data training, performa peserta, efektivitas modul, jadwal batch, dan analisis sebaran perusahaan.",
                  "Overview of training records, trainee performance, module effectiveness, batch schedules, and company distribution."
                )
              : tr(
                  "Ringkasan jumlah peserta, kelulusan, jam belajar, dan persetujuan modul.",
                  "Overview of trainee volume, pass rates, learning hours, and module approvals."
                )}
          </p>
        </div>

        {/* Clean Minimal Filter Panel */}
        <div className="bg-slate-50 p-4 rounded-xl border border-slate-200/80 flex flex-col gap-3 w-full xl:w-auto xl:min-w-[400px] shrink-0">
          <div className="flex items-center justify-between border-b border-slate-200/80 pb-2">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
              <Filter className="w-4 h-4 text-blue-600" />
              Filter
            </div>
            {(selectedCompany !== "ALL" ||
              selectedPlacement !== "ALL" ||
              selectedMethod !== "ALL" ||
              selectedModuleId !== "ALL" ||
              selectedYear !== "ALL") && (
                <button
                  onClick={resetFilters}
                  className="text-xs text-blue-600 hover:text-blue-700 hover:underline flex items-center gap-1 font-semibold"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset
                </button>
              )}
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div>
              <label className="text-xs text-slate-600 font-medium block mb-1">
                {tr("Tahun", "Year")}
              </label>
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
                className="w-full rounded-xl bg-white text-slate-900 px-3 py-2 border border-slate-300 font-medium text-sm outline-none focus:border-blue-600"
              >
                <option value="ALL">{tr("Semua Tahun", "All Years")}</option>
                {availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs text-slate-600 font-medium block mb-1">
                {tr("Metode", "Method")}
              </label>
              <select
                value={selectedMethod}
                onChange={(e) => setSelectedMethod(e.target.value)}
                className="w-full rounded-xl bg-white text-slate-900 px-3 py-2 border border-slate-300 font-medium text-sm outline-none focus:border-blue-600"
              >
                <option value="ALL">{tr("Semua", "All")}</option>
                <option value="Offline">{tr("Tatap Muka", "In-Person")}</option>
                <option value="Online">{tr("Online", "Online")}</option>
                <option value="Hybrid">{tr("Campuran", "Hybrid")}</option>
              </select>
            </div>

            <div>
              <label className="text-xs text-slate-600 font-medium block mb-1">
                {tr("Perusahaan", "Company")}
              </label>
              <select
                value={selectedCompany}
                onChange={(e) => setSelectedCompany(e.target.value)}
                className="w-full rounded-xl bg-white text-slate-900 px-3 py-2 border border-slate-300 font-medium text-sm truncate outline-none focus:border-blue-600"
              >
                <option value="ALL">{tr("Semua Perusahaan", "All Companies")}</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.companyName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs text-slate-600 font-medium block mb-1">
                {tr("System Operasi", "Operations System")}
              </label>
              <select
                value={selectedPlacement}
                onChange={(e) => setSelectedPlacement(e.target.value)}
                className="w-full rounded-xl bg-white text-slate-900 px-3 py-2 border border-slate-300 font-medium text-sm truncate outline-none focus:border-blue-600"
              >
                <option value="ALL">{tr("Semua System Operasi", "All Operations Systems")}</option>
                {placements.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.placementName}
                  </option>
                ))}
              </select>
            </div>

            <div className="col-span-2">
              <label className="text-xs text-slate-600 font-medium block mb-1">
                {tr("Modul / Program Training", "Training Module / Program")}
              </label>
              <select
                value={selectedModuleId}
                onChange={(e) => setSelectedModuleId(e.target.value)}
                className="w-full rounded-xl bg-white text-slate-900 px-3 py-2 border border-slate-300 font-medium text-sm truncate outline-none focus:border-blue-600"
              >
                <option value="ALL">{tr("Semua Modul Training", "All Training Modules")}</option>
                {(modules || []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.moduleCode} — {m.moduleTitle}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* 2. MINIMALIST KPI GRID */}
      <StaggerContainer className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        <StaggerItem className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-sm flex flex-col justify-between">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-xs sm:text-sm font-medium text-slate-600">
                {tr("Total Peserta", "Total Trainees")}
              </span>
              <div className="text-2xl sm:text-3xl font-bold text-slate-900 mt-1 flex items-baseline gap-1.5 tabular-nums">
                {analytics.totalEnrollments}
              </div>
            </div>
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-1 text-xs text-slate-500">
            <span>{tr(`${analytics.activeParticipants} aktif`, `${analytics.activeParticipants} active`)}</span>
            <Link
              href="/users-data"
              className="inline-flex items-center gap-0.5 text-blue-600 hover:text-blue-700 font-semibold"
            >
              {tr("Lihat semua", "View all")}
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </StaggerItem>

        <StaggerItem className="bg-slate-900 text-white rounded-2xl border border-slate-800 p-5 shadow-sm flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <div>
              <span className="text-xs font-medium text-blue-100">
                {tr("Tingkat Kelulusan", "Pass Rate")}
              </span>
              <div className="text-3xl font-bold text-white mt-1 tabular-nums">
                {analytics.passRate}%
              </div>
            </div>
            <div className="w-10 h-10 rounded-xl bg-white/15 text-white flex items-center justify-center">
              <Award className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3">
            <div className="w-full h-1.5 rounded-full bg-white/25 overflow-hidden">
              <div
                className="h-full rounded-full bg-white transition-all duration-500"
                style={{ width: `${Math.min(analytics.passRate, 100)}%` }}
              />
            </div>
          </div>
          <div className="mt-2.5 flex items-center justify-between text-xs text-blue-100">
            <span>
              {tr(
                `${analytics.passedCount} lulus (${analytics.completedCount} selesai)`,
                `${analytics.passedCount} passed (${analytics.completedCount} completed)`
              )}
            </span>
            <Link href="/users-data?status=Completed" className="text-white font-semibold hover:underline">
              {tr("Detail →", "Details →")}
            </Link>
          </div>
        </StaggerItem>

        <StaggerItem className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-sm flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <div>
              <span className="text-xs font-medium text-slate-500">
                {tr("Jam Belajar Total", "Total Learning Hours")}
              </span>
              <div className="text-3xl font-bold text-slate-900 mt-1 flex items-baseline gap-1.5 tabular-nums">
                {analytics.totalParticipantHours}
                <span className="text-xs font-normal text-slate-500">{tr("Jam", "Hrs")}</span>
              </div>
            </div>
            <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <Clock className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-1 text-xs text-slate-500">
            <span>{tr(`Terjadwal: ${scheduledBatchHours} jam`, `Scheduled: ${scheduledBatchHours} hrs`)}</span>
            <Link href="/schedule" className="font-semibold text-blue-600 hover:underline">
              {tr("Lihat jadwal →", "View schedule →")}
            </Link>
          </div>
        </StaggerItem>

        <StaggerItem className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-sm flex flex-col justify-between">
          <div className="flex items-start justify-between gap-2">
            <div>
              <span className="text-xs sm:text-sm font-medium text-slate-600">
                {tr("Modul Aktif", "Active Modules")}
              </span>
              <div className="text-3xl font-bold text-slate-900 mt-1 flex items-baseline gap-1.5 tabular-nums">
                {verifiedModulesCount}
                <span className="text-xs font-normal text-slate-500">
                  / {modules.length}
                </span>
              </div>
            </div>
            <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center">
              <BookMarked className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
            <Link
              href={isAdminOps ? "/repository/operations" : "/modules"}
              className="text-slate-800 font-medium hover:text-blue-600"
            >
              {isAdminOps
                ? tr("Data Operasi →", "Operations Data →")
                : tr("Buka Silabus →", "Open Syllabus →")}
            </Link>
            {pendingModules.length > 0 ? (
              <span className="font-medium text-amber-600 flex items-center gap-1">
                <TriangleAlert className="w-3.5 h-3.5" />
                {pendingModules.length} {tr("Pending", "Pending")}
              </span>
            ) : (
              <span className="text-emerald-600 font-medium">{tr("Terverifikasi", "Verified")}</span>
            )}
          </div>
        </StaggerItem>
      </StaggerContainer>

      {/* OPERATIONAL INSIGHTS STRIP */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Link
          href="/schedule"
          className="bg-white rounded-2xl p-4 border border-slate-200/90 hover:border-slate-300 hover:shadow-md transition-all flex items-center justify-between text-xs"
        >
          <div>
            <div className="text-xs text-slate-500">
              {tr("Tingkat Kehadiran (Presensi Batch)", "Attendance Rate (Batch Presence)")}
            </div>
            <div className="text-lg font-bold text-slate-900 mt-0.5 tabular-nums">
              {analytics.attendanceRate}%{" "}
              <span className="text-xs font-normal text-slate-500">
                ({analytics.attendanceHadirCount}/{analytics.attendanceRecordedCount}{" "}
                {tr("sesi", "sessions")})
              </span>
            </div>
          </div>
          <span className="px-3 py-1 rounded-full bg-blue-50 text-blue-700 font-medium">
            {tr("Batch →", "Batches →")}
          </span>
        </Link>

        <Link
          href="/users-data?status=Completed"
          className="bg-white rounded-2xl p-4 border border-slate-200/90 hover:border-slate-300 hover:shadow-md transition-all flex items-center justify-between text-xs"
        >
          <div>
            <div className="text-xs text-slate-500">
              {tr("Rata-rata Nilai & Sertifikasi", "Average Score & Certification")}
            </div>
            <div className="text-lg font-bold text-emerald-600 mt-0.5 tabular-nums">
              {analytics.averageGrade}{" "}
              <span className="text-xs font-normal text-slate-500">
                • {analytics.certifiedCount} {tr("E-Sertifikat", "E-Certificates")}
              </span>
            </div>
          </div>
          <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 font-medium">
            {tr("Transkrip →", "Transcripts →")}
          </span>
        </Link>

        <Link
          href={isAdminOps ? "/repository/operations?tab=submissions" : "/quiz"}
          className="bg-white rounded-2xl p-4 border border-slate-200/90 hover:border-slate-300 hover:shadow-md transition-all flex items-center justify-between text-xs"
        >
          <div>
            <div className="text-xs text-slate-500">
              {tr("Antrean Koreksi Trainer", "Trainer Grading Queue")}
            </div>
            <div className="text-lg font-bold text-amber-600 mt-0.5 tabular-nums">
              {pendingGradingCount}{" "}
              <span className="text-xs font-normal text-slate-500">
                {tr("Esay/Tugas menunggu", "Essays/Tasks waiting")}
              </span>
            </div>
          </div>
          <span className="px-3 py-1 rounded-full bg-amber-50 text-amber-700 font-medium">
            {isAdminOps ? tr("Riwayat →", "History →") : tr("Koreksi →", "Grade →")}
          </span>
        </Link>
      </div>

      {/* 3. CODE-SPLIT DYNAMIC RECHARTS SECTION */}
      <DashboardCharts
        selectedYear={selectedYear}
        placementStatusData={placementStatusData}
        monthlyTrendData={monthlyTrendData}
        quizCategoryRadarData={quizCategoryRadarData}
        methodComparisonData={methodComparisonData}
      />

      {/* 3B. DETAILED TRAINING DATA & OPERATIONAL ANALYTICS */}
      <TrainingAnalyticsBreakdown
        filteredEnrollments={filteredEnrollments}
        filteredSchedules={filteredSchedules}
        modules={modules || []}
        materials={materials || []}
        tieredPrograms={tieredPrograms || []}
        companies={companies || []}
        placements={placements || []}
        jobPositions={jobPositions || []}
        jobLevels={jobLevels || []}
        users={users || []}
        selectedYear={selectedYear}
        onExportCsv={handleExportAnalyticsCsv}
      />

      {/* 4. APPROVAL QUEUE WIDGET (KEPALA ADMIN) */}
      {canApprove && (
      <RevealSection className="bg-white rounded-2xl p-6 sm:p-8 border border-slate-200/90 shadow-sm space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-100 pb-5">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                {tr(
                  "Antrean Verifikasi & Approval Kepala Admin",
                  "Head Admin Verification & Approval Queue"
                )}
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                {tr(
                  "Validasi modul baru sebelum diaktifkan operasional.",
                  "Validate new modules before enabling them for operations."
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`px-3 py-1.5 rounded-full text-xs font-medium border flex items-center gap-2 ${totalPending > 0
                ? "bg-amber-50 border-amber-200 text-amber-700"
                : "bg-emerald-50 border-emerald-200 text-emerald-700"
                }`}
            >
              {tr(`${totalPending} Menunggu Tindakan`, `${totalPending} Pending Action`)}
            </span>
            {!canApprove && (
              <span className="text-xs text-slate-600 bg-slate-100 px-3 py-1.5 rounded-full">
                {tr(`Peran: ${currentUser.role} (Read-only)`, `Role: ${currentUser.role} (Read-only)`)}
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6">
          {/* Pending Modules */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 space-y-3 flex flex-col justify-between">
            <div className="space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200/70">
                <span className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                  <BookMarked className="w-4 h-4 text-blue-600" />
                  {tr("Verifikasi Modul Baru", "New Module Verification")}
                </span>
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-blue-600">
                  {pendingModules.length}
                </span>
              </div>

              {pendingModules.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-500 rounded-xl bg-white border border-slate-200/70">
                  <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto mb-1.5" />
                  {tr("Seluruh modul telah diverifikasi.", "All modules have been verified.")}
                </div>
              ) : (
                <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
                  {pendingModules.map((mod) => (
                    <div
                      key={mod.id}
                      className="bg-white rounded-xl p-4 border border-slate-200 space-y-2 shadow-sm"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700">
                          {mod.moduleCode}
                        </span>
                        <span className="text-xs font-semibold text-slate-600 tabular-nums">
                          {tr("KKM:", "Min Pass:")} {mod.passingGrade}%
                        </span>
                      </div>
                      <div className="text-xs font-bold text-slate-900 leading-snug">
                        {mod.moduleTitle}
                      </div>
                      <div className="text-[11px] text-slate-500 line-clamp-2">
                        {mod.syllabusSummary}
                      </div>
                      <div className="flex items-center gap-2 pt-2">
                        <button
                          disabled={!canApprove}
                          onClick={() => {
                            const res = verifyModule(mod.id, "Approved");
                            if (!res.ok) {
                              notify({
                                type: "error",
                                title: "Verifikasi Gagal",
                                message: res.error || "Gagal menyetujui modul.",
                                category: "Approval",
                              });
                              return;
                            }
                            notify({
                              type: "success",
                              title: "Modul Disetujui",
                              message: `Modul ${mod.moduleCode} disetujui dan siap dijadwalkan.`,
                              category: "Approval",
                            });
                          }}
                          className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-40 text-xs font-semibold py-2 transition"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Approve
                        </button>
                        <button
                          disabled={!canApprove}
                          onClick={() => handleRejectModule(mod.id, mod.moduleCode)}
                          className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-40 text-xs font-semibold py-2 transition"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Reject
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-1.5 pt-2 border-t border-slate-200/70">
              {currentUser?.role === "kepala_admin" && (
                <Link
                  href="/approval"
                  className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 hover:underline flex items-center justify-center gap-1.5"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  {tr("Buka Approval Center Lengkap", "Open Full Approval Center")}
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              )}
              <Link
                href="/modules"
                className="text-xs font-semibold text-blue-600 hover:text-blue-700 hover:underline flex items-center justify-center gap-1.5"
              >
                {tr("Buka Manajemen Modul", "Open Module Management")}
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        </div>
      </RevealSection>
      )}

      {rejectDialog && (
        <ModalPortal
          onClose={() => {
            setRejectDialog(null);
            setRejectReason("");
          }}
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={submitRejectDialog}
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-5 sm:p-6 space-y-4"
          >
            <div className="space-y-1">
              <h3 className="text-base font-bold text-slate-900">
                {tr(`Tolak ${rejectDialog.label}`, `Reject ${rejectDialog.label}`)}
              </h3>
              <p className="text-xs text-slate-500">
                {tr(
                  `Tuliskan catatan alasan penolakan (minimal 5 karakter) untuk diteruskan ke ${
                    rejectDialog.kind === "module" ? "Trainer pembuat modul" : "Admin TC"
                  }.`,
                  `Enter a rejection note (at least 5 characters) to forward to the ${
                    rejectDialog.kind === "module" ? "module author Trainer" : "TC Admin"
                  }.`
                )}
              </p>
            </div>
            <textarea
              rows={3}
              required
              minLength={5}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder={tr(
                "Contoh: Silabus praktikum belum mencantumkan standar keselamatan APD...",
                "Example: Practical syllabus does not yet cover PPE safety standards..."
              )}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-500/30 focus:border-rose-400"
            />
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setRejectDialog(null);
                  setRejectReason("");
                }}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {tr("Batal", "Cancel")}
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
              >
                {tr("Konfirmasi Tolak", "Confirm Rejection")}
              </button>
            </div>
          </form>
        </ModalPortal>
      )}
    </div>
  );
}
