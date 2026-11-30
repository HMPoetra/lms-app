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
  Sparkles,
  TriangleAlert,
  Users,
  XCircle,
} from "lucide-react";
import {
  useLMS,
  QUIZ_CATEGORIES,
  computeAnalyticsMetrics,
} from "@/context/LMSContext";
import { useFeedback } from "@/context/FeedbackContext";
import { ChartSkeleton } from "@/components/PageLoadingView";
import {
  RevealSection,
  StaggerContainer,
  StaggerItem,
} from "@/components/motion/MotionPrimitives";

const DashboardCharts = dynamic(() => import("@/components/DashboardCharts"), {
  ssr: false,
  loading: () => (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7">
          <ChartSkeleton heightClass="h-96" label="Memuat grafik sebaran TC..." />
        </div>
        <div className="xl:col-span-5">
          <ChartSkeleton heightClass="h-96" label="Memuat tren partisipasi..." />
        </div>
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-8">
          <ChartSkeleton heightClass="h-80" label="Memuat radar evaluasi..." />
        </div>
        <div className="xl:col-span-4">
          <ChartSkeleton heightClass="h-80" label="Memuat proporsi metode..." />
        </div>
      </div>
    </div>
  ),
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
    enrollments,
    modules,
    schedules,
    reports,
    assessmentSubmissions,
    companies,
    placements,
    verifyModule,
    verifyReport,
    getPlacementName,
  } = useLMS();
  const { notify, confirm } = useFeedback();

  const [selectedYear, setSelectedYear] = useState<string>("2026");
  const [selectedCompany, setSelectedCompany] = useState<string>("ALL");
  const [selectedPlacement, setSelectedPlacement] = useState<string>("ALL");
  const [selectedMethod, setSelectedMethod] = useState<string>("ALL");

  const resetFilters = () => {
    setSelectedYear("2026");
    setSelectedCompany("ALL");
    setSelectedPlacement("ALL");
    setSelectedMethod("ALL");
  };

  const filteredEnrollments = useMemo(() => {
    return (enrollments || []).filter((enr) => {
      const matchYear = enr?.enrolledAt ? enr.enrolledAt.startsWith(selectedYear) : true;
      const matchCompany =
        selectedCompany === "ALL" || enr.companyId === Number(selectedCompany);
      const matchPlacement =
        selectedPlacement === "ALL" || enr.placementId === Number(selectedPlacement);
      const matchMethod =
        selectedMethod === "ALL" || enr.method === selectedMethod;
      return matchYear && matchCompany && matchPlacement && matchMethod;
    });
  }, [enrollments, selectedYear, selectedCompany, selectedPlacement, selectedMethod]);

  const filteredSchedules = useMemo(() => {
    return (schedules || []).filter((s) => {
      const matchYear = s?.startDate ? s.startDate.startsWith(selectedYear) : false;
      const matchPlacement =
        selectedPlacement === "ALL" || s.placementId === Number(selectedPlacement);
      const matchMethod =
        selectedMethod === "ALL" || s.method === selectedMethod;
      return matchYear && matchPlacement && matchMethod;
    });
  }, [schedules, selectedYear, selectedPlacement, selectedMethod]);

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
    (m) => m?.verificationStatus === "Approved"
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
      const monthPrefix = `${selectedYear}-${String(idx + 1).padStart(2, "0")}`;
      const monthEnrolls = filteredEnrollments.filter(
        (e) =>
          e?.enrolledAt &&
          e.enrolledAt.startsWith(monthPrefix) &&
          e.status !== "Cancelled"
      );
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
          ? activeEnrolls.reduce((sum, e) => sum + Number(e.quizScores[cat] || 0), 0) /
          activeEnrolls.length
          : 0;
      return {
        category: cat,
        RataRataSkor: Number(avg.toFixed(1)),
        TargetStandar: 75,
      };
    });
  }, [filteredEnrollments]);

  const pendingModules = modules.filter(
    (m) => m.verificationStatus === "Pending Verification"
  );
  const pendingReports = reports.filter(
    (r) => r.verificationStatus === "Pending Verification"
  );
  const totalPending = pendingModules.length + pendingReports.length;
  const canApprove = currentUser.role === "kepala_admin";

  const handleRejectModule = async (id: number, code: string) => {
    const ok = await confirm({
      title: `Tolak Modul ${code}?`,
      message: "Modul yang ditolak tidak dapat digunakan untuk penjadwalan batch baru hingga direvisi Trainer.",
      confirmLabel: "Ya, Tolak Modul",
      variant: "danger",
    });
    if (!ok) return;
    verifyModule(id, "Rejected");
    notify({
      type: "warning",
      title: "Modul Ditolak",
      message: `Modul ${code} dikembalikan ke status Rejected.`,
      category: "Approval",
    });
  };

  const handleRejectReport = async (id: number, title: string) => {
    const ok = await confirm({
      title: "Tolak Weekly Report TC?",
      message: `Laporan "${title}" akan ditandai Rejected agar Admin TC merevisi angka realisasi.`,
      confirmLabel: "Ya, Tolak Laporan",
      variant: "danger",
    });
    if (!ok) return;
    verifyReport(id, "Rejected");
    notify({
      type: "warning",
      title: "Laporan Ditolak",
      message: "Weekly Report TC dikembalikan ke Admin.",
      category: "Approval",
    });
  };

  return (
    <div className="space-y-6">
      {/* 1. MINIMALIST HEADER & GLOBAL FILTER BAR */}
      <div className="bg-white rounded-2xl p-5 sm:p-6 lg:p-8 border border-slate-200/90 shadow-sm flex flex-col xl:flex-row xl:items-center xl:justify-between gap-6">
        <div className="space-y-3 min-w-0">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl border border-slate-200 bg-slate-50 p-1.5 flex items-center justify-center shrink-0">
              <img
                src="/logo.png"
                alt="MEGAVISION Logo"
                className="w-full h-full object-contain"
              />
            </div>
            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[11px] font-medium mb-1">
                <Sparkles className="w-3 h-3 text-amber-500" />
                <span>Analitik Operasional</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 leading-tight">
                Dashboard &amp; Analitik Global
              </h1>
            </div>
          </div>

          <p className="text-xs sm:text-sm text-slate-500 max-w-2xl leading-relaxed">
            Pemantauan capaian sertifikasi FTTH &amp; OSP, evaluasi 5 komponen kuis, sebaran batch 10 regional TC, serta antrean persetujuan Kepala Admin.
          </p>
        </div>

        {/* Clean Minimal Filter Panel */}
        <div className="bg-slate-50/80 p-4 rounded-xl border border-slate-200/80 flex flex-col gap-3 w-full xl:w-auto xl:min-w-[340px] shrink-0">
          <div className="flex items-center justify-between border-b border-slate-200/80 pb-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <Filter className="w-3.5 h-3.5 text-blue-600" />
              Filter Global
            </div>
            {(selectedCompany !== "ALL" ||
              selectedPlacement !== "ALL" ||
              selectedMethod !== "ALL" ||
              selectedYear !== "2026") && (
                <button
                  onClick={resetFilters}
                  className="text-xs text-blue-600 hover:text-blue-700 hover:underline flex items-center gap-1 font-medium"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset
                </button>
              )}
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div>
              <label className="text-[11px] text-slate-500 font-medium block mb-1">
                Tahun
              </label>
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(e.target.value)}
                className="w-full rounded-xl bg-white text-slate-900 px-3 py-1.5 border border-slate-200 font-medium text-xs outline-none focus:border-blue-500"
              >
                <option value="2026">2026 (Aktif)</option>
                <option value="2025">2025 (Arsip)</option>
              </select>
            </div>

            <div>
              <label className="text-[11px] text-slate-500 font-medium block mb-1">
                Metode
              </label>
              <select
                value={selectedMethod}
                onChange={(e) => setSelectedMethod(e.target.value)}
                className="w-full rounded-xl bg-white text-slate-900 px-3 py-1.5 border border-slate-200 font-medium text-xs outline-none focus:border-blue-500"
              >
                <option value="ALL">Semua Metode</option>
                <option value="Offline">Offline (Lab TC)</option>
                <option value="Online">Online (Virtual)</option>
                <option value="Hybrid">Hybrid</option>
              </select>
            </div>

            <div>
              <label className="text-[11px] text-slate-500 font-medium block mb-1">
                Perusahaan
              </label>
              <select
                value={selectedCompany}
                onChange={(e) => setSelectedCompany(e.target.value)}
                className="w-full rounded-xl bg-white text-slate-900 px-3 py-1.5 border border-slate-200 font-medium text-xs truncate outline-none focus:border-blue-500"
              >
                <option value="ALL">Semua Company</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.companyName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[11px] text-slate-500 font-medium block mb-1">
                Penempatan TC
              </label>
              <select
                value={selectedPlacement}
                onChange={(e) => setSelectedPlacement(e.target.value)}
                className="w-full rounded-xl bg-white text-slate-900 px-3 py-1.5 border border-slate-200 font-medium text-xs truncate outline-none focus:border-blue-500"
              >
                <option value="ALL">Semua Kota TC</option>
                {placements.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.placementName}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* 2. MINIMALIST KPI GRID */}
      <StaggerContainer className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StaggerItem className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-sm flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <div>
              <span className="text-xs font-medium text-slate-500">
                Total Enrollment
              </span>
              <div className="text-3xl font-bold text-slate-900 mt-1 flex items-baseline gap-1.5 tabular-nums">
                {analytics.totalEnrollments}
                <span className="text-xs font-normal text-slate-500">
                  Trainee
                </span>
              </div>
            </div>
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <Users className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>{analytics.activeParticipants} Aktif</span>
            <Link
              href="/users-data"
              className="inline-flex items-center gap-1 text-blue-600 hover:text-blue-700 font-medium"
            >
              Matriks 15 Kolom
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </StaggerItem>

        <StaggerItem className="bg-gradient-to-br from-blue-600 to-blue-700 text-white rounded-2xl p-5 shadow-md flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <div>
              <span className="text-xs font-medium text-blue-100">
                Tingkat Kelulusan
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
              {analytics.passedCount} lulus ({analytics.completedCount} selesai)
            </span>
            <Link href="/users-data?status=Completed" className="text-white font-semibold hover:underline">
              Detail →
            </Link>
          </div>
        </StaggerItem>

        <StaggerItem className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-sm flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <div>
              <span className="text-xs font-medium text-slate-500">
                Jam Belajar Total
              </span>
              <div className="text-3xl font-bold text-slate-900 mt-1 flex items-baseline gap-1.5 tabular-nums">
                {analytics.totalParticipantHours}
                <span className="text-xs font-normal text-slate-500">Jam</span>
              </div>
            </div>
            <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <Clock className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>Batch: {scheduledBatchHours} Jam</span>
            <Link href="/schedule" className="font-medium text-blue-600 hover:underline">
              Kalender 2026 →
            </Link>
          </div>
        </StaggerItem>

        <StaggerItem className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-sm flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <div>
              <span className="text-xs font-medium text-slate-500">
                Kurikulum Modul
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
            <Link href="/modules" className="text-slate-800 font-medium hover:text-blue-600">
              Buka Silabus →
            </Link>
            {pendingModules.length > 0 ? (
              <span className="font-medium text-amber-600 flex items-center gap-1">
                <TriangleAlert className="w-3.5 h-3.5" />
                {pendingModules.length} Pending
              </span>
            ) : (
              <span className="text-emerald-600 font-medium">Terverifikasi</span>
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
              Tingkat Kehadiran (Presensi Batch)
            </div>
            <div className="text-lg font-bold text-slate-900 mt-0.5 tabular-nums">
              {analytics.attendanceRate}%{" "}
              <span className="text-xs font-normal text-slate-500">
                ({analytics.attendanceHadirCount}/{analytics.attendanceRecordedCount} sesi)
              </span>
            </div>
          </div>
          <span className="px-3 py-1 rounded-full bg-blue-50 text-blue-700 font-medium">
            Batch →
          </span>
        </Link>

        <Link
          href="/users-data?status=Completed"
          className="bg-white rounded-2xl p-4 border border-slate-200/90 hover:border-slate-300 hover:shadow-md transition-all flex items-center justify-between text-xs"
        >
          <div>
            <div className="text-xs text-slate-500">
              Rata-rata Nilai &amp; Sertifikasi
            </div>
            <div className="text-lg font-bold text-emerald-600 mt-0.5 tabular-nums">
              {analytics.averageGrade}{" "}
              <span className="text-xs font-normal text-slate-500">
                • {analytics.certifiedCount} E-Sertifikat
              </span>
            </div>
          </div>
          <span className="px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 font-medium">
            Transkrip →
          </span>
        </Link>

        <Link
          href="/quiz"
          className="bg-white rounded-2xl p-4 border border-slate-200/90 hover:border-slate-300 hover:shadow-md transition-all flex items-center justify-between text-xs"
        >
          <div>
            <div className="text-xs text-slate-500">
              Antrean Koreksi Trainer
            </div>
            <div className="text-lg font-bold text-amber-600 mt-0.5 tabular-nums">
              {pendingGradingCount}{" "}
              <span className="text-xs font-normal text-slate-500">
                Esay/Tugas menunggu
              </span>
            </div>
          </div>
          <span className="px-3 py-1 rounded-full bg-amber-50 text-amber-700 font-medium">
            Koreksi →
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

      {/* 4. APPROVAL QUEUE WIDGET (KEPALA ADMIN) */}
      <RevealSection className="bg-white rounded-2xl p-6 sm:p-8 border border-slate-200/90 shadow-sm space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-100 pb-5">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Antrean Verifikasi &amp; Approval Kepala Admin
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Validasi modul baru dan Weekly Report TC sebelum diaktifkan operasional.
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
              {totalPending} Menunggu Tindakan
            </span>
            {!canApprove && (
              <span className="text-xs text-slate-600 bg-slate-100 px-3 py-1.5 rounded-full">
                Peran: {currentUser.role} (Read-only)
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Pending Modules */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 space-y-3 flex flex-col justify-between">
            <div className="space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200/70">
                <span className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                  <BookMarked className="w-4 h-4 text-blue-600" />
                  Verifikasi Modul Baru
                </span>
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-blue-600">
                  {pendingModules.length}
                </span>
              </div>

              {pendingModules.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-500 rounded-xl bg-white border border-slate-200/70">
                  <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto mb-1.5" />
                  Seluruh modul telah diverifikasi.
                </div>
              ) : (
                <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
                  {pendingModules.map((mod) => (
                    <div
                      key={mod.id}
                      className="bg-white rounded-xl p-4 border border-slate-200 space-y-2 shadow-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700">
                          {mod.moduleCode}
                        </span>
                        <span className="text-xs font-semibold text-slate-600 tabular-nums">
                          KKM: {mod.passingGrade}%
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
                            verifyModule(mod.id, "Approved");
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
                          onClick={() => void handleRejectModule(mod.id, mod.moduleCode)}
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

            <Link
              href="/modules"
              className="text-xs font-semibold text-blue-600 hover:text-blue-700 hover:underline flex items-center justify-center gap-1.5 pt-2 border-t border-slate-200/70"
            >
              Buka Manajemen Modul
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {/* Pending Reports */}
          <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 space-y-3 flex flex-col justify-between">
            <div className="space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200/70">
                <span className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                  <FileText className="w-4 h-4 text-amber-500" />
                  Weekly Report TC
                </span>
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-amber-600">
                  {pendingReports.length}
                </span>
              </div>

              {pendingReports.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-500 rounded-xl bg-white border border-slate-200/70">
                  <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto mb-1.5" />
                  Tidak ada antrean laporan TC.
                </div>
              ) : (
                <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
                  {pendingReports.map((rep) => (
                    <div
                      key={rep.id}
                      className="bg-white rounded-xl p-4 border border-slate-200 space-y-2 shadow-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700">
                          {getPlacementName(rep.placementId)}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {rep.reportDate}
                        </span>
                      </div>
                      <div className="text-xs font-bold text-slate-900 leading-snug">
                        {rep.reportTitle}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {rep.totalParticipants} Peserta • {rep.totalHours} Jam
                      </div>
                      <div className="flex items-center gap-2 pt-2">
                        <button
                          disabled={!canApprove}
                          onClick={() => {
                            verifyReport(rep.id, "Approved");
                            notify({
                              type: "success",
                              title: "Laporan Disetujui",
                              message: "Weekly Report TC telah diverifikasi.",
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
                          onClick={() => void handleRejectReport(rep.id, rep.reportTitle)}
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

            <Link
              href="/reports"
              className="text-xs font-semibold text-blue-600 hover:text-blue-700 hover:underline flex items-center justify-center gap-1.5 pt-2 border-t border-slate-200/70"
            >
              Buka Laporan &amp; Weekly TC
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </RevealSection>
    </div>
  );
}
