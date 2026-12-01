"use client";

import {
  AlertTriangle,
  ArrowRight,
  Award,
  Building2,
  CheckCircle2,
  ChevronRight,
  Clock,
  GraduationCap,
  Layers,
  Loader2,
  LogIn,
  MapPin,
  MessageSquare,
  Phone,
  Search,
  ShieldCheck,
  Signal,
  Users,
  Wifi,
  Zap,
} from "lucide-react";
import { useFeedback } from "@/context/FeedbackContext";
import {
  PageTransitionFrame,
  RevealSection,
  ScrollProgressRule,
  StaggerContainer,
  StaggerItem,
} from "@/components/motion/MotionPrimitives";
import { sanitizePlainText } from "@/lib/lms-validation";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import {
  useLMS,
  ROLE_DEFAULT_ROUTES,
  ROLE_METADATA,
  computeAnalyticsMetrics,
} from "@/context/LMSContext";

const COVERAGE_CITIES = [
  { city: "Kota Bandung (Kantor Pusat TC)", address: "Jl. Terusan Buah Batu No. 128, Bandung", phone: "(022) 8734-5500", batches: "12 Batch Aktif" },
  { city: "Kota Bogor (Pusat Regional 2)", address: "Jl. Pajajaran No. 88, Baranangsiang, Bogor", phone: "(0251) 8345-600", batches: "8 Batch Aktif" },
  { city: "Kota Cimahi", address: "Jl. Amir Machmud No. 45, Cimahi Tengah", phone: "(022) 6654-200", batches: "6 Batch Aktif" },
  { city: "Kabupaten Bekasi", address: "Ruko Cikarang Square Blok B-12, Cikarang", phone: "(021) 8934-110", batches: "7 Batch Aktif" },
  { city: "Kota Depok", address: "Jl. Margonda Raya No. 201, Beji, Depok", phone: "(021) 7721-400", batches: "5 Batch Aktif" },
  { city: "Kota Tangerang", address: "Boulevard Gading Serpong Blok AA-3", phone: "(021) 5420-800", batches: "6 Batch Aktif" },
  { city: "Kabupaten Karawang", address: "Jl. Interchange Karawang Barat No. 18", phone: "(0267) 8452-300", batches: "5 Batch Aktif" },
  { city: "Kota Cirebon", address: "Jl. Kartini No. 64, Kejaksan, Cirebon", phone: "(0231) 2084-50", batches: "4 Batch Aktif" },
  { city: "Kota Tasikmalaya", address: "Jl. HZ Mustofa No. 152, Cihideung", phone: "(0265) 3341-20", batches: "4 Batch Aktif" },
  { city: "Kota Sukabumi", address: "Jl. Bhayangkara No. 90, Sukabumi", phone: "(0266) 2214-80", batches: "3 Batch Aktif" },
];

export default function PublicInformationDashboard() {
  const {
    schedules = [],
    modules = [],
    enrollments = [],
    placements = [],
    currentUser,
    isAuthenticated,
    isStoreHydrated,
  } = useLMS();

  const [mounted, setMounted] = useState(false);
  const [publicOverview, setPublicOverview] = useState<{
    metrics?: ReturnType<typeof computeAnalyticsMetrics>;
    activePlacementsCount?: number;
  } | null>(null);

  useEffect(() => {
    setMounted(true);
    let active = true;
    fetch("/api/lms/analytics", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!active || !json?.ok) return;
        setPublicOverview({
          metrics: json.metrics,
          activePlacementsCount: json.activePlacementsCount,
        });
      })
      .catch(() => {
        // Keep safe defaults if analytics unreachable
      });
    return () => {
      active = false;
    };
  }, []);

  const liveStats = React.useMemo(() => {
    if (isAuthenticated && enrollments.length > 0) {
      return computeAnalyticsMetrics({ enrollments, schedules, modules });
    }
    if (publicOverview?.metrics) {
      return publicOverview.metrics;
    }
    return computeAnalyticsMetrics({ enrollments, schedules, modules });
  }, [isAuthenticated, enrollments, schedules, modules, publicOverview]);

  const activePlacementCount = React.useMemo(
    () =>
      placements.filter((p) => p.isActive).length ||
      publicOverview?.activePlacementsCount ||
      COVERAGE_CITIES.length,
    [placements, publicOverview]
  );

  // Certificate Verification Tool State
  const [certInput, setCertInput] = useState("");
  const [certResult, setCertResult] = useState<{
    found: boolean;
    status?: "valid" | "revoked";
    traineeName?: string;
    moduleName?: string;
    company?: string;
    placement?: string;
    grade?: number;
    certNumber?: string;
    date?: string;
    revokedReason?: string;
    revokedAt?: string;
    errorMessage?: string;
  } | null>(null);

  // Active City Accordion State
  const [selectedCityIdx, setSelectedCityIdx] = useState<number>(0);

  // Active FAQ Accordion State
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);

  const { notify } = useFeedback();
  const [certChecking, setCertChecking] = useState(false);

  const verifyViaServerRegistry = React.useCallback(async (rawQuery: string) => {
    const serialClean = sanitizePlainText(rawQuery, 80).toUpperCase();
    if (!serialClean) return;

    setCertChecking(true);
    try {
      const res = await fetch(
        `/api/certificates/verify?serial=${encodeURIComponent(serialClean)}`,
        { cache: "no-store" }
      );
      const data = await res.json().catch(() => ({}));
      if (data?.certificate) {
        const c = data.certificate;
        const isRevoked = data.revoked || c.certificateStatus === "revoked";
        setCertResult({
          found: true,
          status: isRevoked ? "revoked" : "valid",
          traineeName: c.holderName || c.fullName,
          moduleName: c.moduleTitle || "Sertifikasi Kompetensi FTTH",
          company: c.companyName || "MEGAVISION",
          placement: c.placementName || "-",
          grade: Number(c.finalGrade || 0),
          certNumber: c.certificateNumber || c.serialNumber || serialClean,
          date: c.certificateIssuedAt || "Terdaftar Resmi",
          revokedReason: c.certificateRevokedReason,
          revokedAt: c.certificateRevokedAt,
        });
      } else {
        setCertResult({
          found: false,
          errorMessage:
            data?.error ||
            data?.message ||
            "Nomor seri sertifikat tidak ditemukan dalam registri resmi.",
        });
      }
    } catch {
      setCertResult({
        found: false,
        errorMessage: "Gagal memeriksa keaslian sertifikat pada server.",
      });
    } finally {
      setCertChecking(false);
    }
  }, []);

  useEffect(() => {
    if (!isStoreHydrated || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const serial = params.get("serial");
    if (serial) {
      setCertInput(serial);
      void verifyViaServerRegistry(serial);
    }
  }, [isStoreHydrated, verifyViaServerRegistry]);

  const handleVerifyCertificate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = sanitizePlainText(certInput, 80).toUpperCase();
    if (!cleaned) {
      notify({
        type: "warning",
        title: "Input Kosong",
        message: "Masukkan nomor seri e-sertifikat (misal CERT/LMS/2026/0001).",
        category: "Verifikasi",
      });
      return;
    }
    await verifyViaServerRegistry(cleaned);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col selection:bg-blue-600 selection:text-white">
      <ScrollProgressRule />

      {/* 1. CLEAN ANNOUNCEMENT STRIP */}
      <div className="bg-slate-900 text-slate-300 text-xs py-2 px-4">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="bg-blue-600 text-white font-semibold px-2.5 py-0.5 rounded-full text-[10px]">
              Regional TC 2026
            </span>
            <span className="hidden sm:inline">
              Infrastruktur Fiber Optic &amp; Sertifikasi Teknisi FTTH Berstandar Industri
            </span>
            <span className="sm:hidden">
              Megavision Fiber &amp; Sertifikasi FTTH 2026
            </span>
          </div>

          <div className="flex items-center gap-5">
            <a href="tel:1500558" className="hover:text-white transition flex items-center gap-1.5">
              <Phone className="w-3 h-3 text-amber-400" />
              <span>Call: <strong className="text-white">1500 558</strong></span>
            </a>
            <a
              href="https://wa.me/6281122334455"
              target="_blank"
              rel="noreferrer"
              className="hover:text-white transition hidden md:flex items-center gap-1.5"
            >
              <MessageSquare className="w-3 h-3 text-emerald-400" />
              <span>WA: <strong className="text-white">+62 811-2233-4455</strong></span>
            </a>
            <span className="hidden lg:inline-flex items-center gap-1 text-emerald-400 font-medium">
              <Zap className="w-3 h-3" />
              100% Pure Fiber Tanpa FUP
            </span>
          </div>
        </div>
      </div>

      {/* 2. MINIMALIST TRANSLUCENT HEADER */}
      <header className="sticky top-0 z-40 bg-white/90 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-3 group">
            <div className="w-10 h-10 rounded-xl border border-slate-200 bg-slate-50 p-1.5 flex items-center justify-center shrink-0">
              <img src="/logo.png" alt="MEGAVISION Logo" className="w-full h-full object-contain" />
            </div>
            <div>
              <div className="font-display font-bold text-lg tracking-tight text-slate-900 leading-none">
                MEGAVISION
              </div>
              <div className="text-[11px] font-medium text-blue-600 mt-0.5">
                Training Center LMS
              </div>
            </div>
          </Link>

          <nav className="hidden lg:flex items-center gap-7 text-xs font-medium text-slate-600">
            <a href="#keunggulan" className="hover:text-blue-600 transition-colors">
              Keunggulan
            </a>
            <a href="#cek-sertifikat" className="hover:text-blue-600 transition-colors">
              Verifikasi E-Sertifikat
            </a>
            <a href="#cakupan-tc" className="hover:text-blue-600 transition-colors">
              Jaringan TC
            </a>
            <a href="#faq" className="hover:text-blue-600 transition-colors">
              FAQ
            </a>
          </nav>

          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-full border border-emerald-200/70 bg-emerald-50 text-[11px] font-medium text-emerald-700">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              <span>Sistem Aktif</span>
            </div>

            {mounted && isAuthenticated ? (
              <Link
                href={(currentUser?.role && ROLE_DEFAULT_ROUTES[currentUser.role]) || "/dashboard"}
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-xs transition"
              >
                <span>
                  Portal ({(currentUser?.role && ROLE_METADATA[currentUser.role]?.label) || "Dashboard"})
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            ) : (
              <Link
                href="/login"
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-xs transition"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Masuk Portal LMS</span>
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* 3. CLEAN MINIMALIST HERO */}
      <PageTransitionFrame routeKey="landing-hero">
        <section className="minimal-ambient-surface border-b border-slate-200/80 py-14 sm:py-20">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
              {/* Left 7 Columns */}
              <div className="lg:col-span-7 space-y-6">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-50 border border-blue-200/70 text-xs font-medium text-blue-700">
                  <Wifi className="w-3.5 h-3.5" />
                  <span>Pusat Sertifikasi &amp; Operasional FTTH</span>
                </div>

                <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold text-slate-900 tracking-tight leading-[1.1]">
                  Standar Baru Pelatihan Teknisi{" "}
                  <span className="text-blue-600">Fiber Optic</span> Nasional.
                </h1>

                <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-2xl">
                  MEGAVISION menyatukan infrastruktur jaringan Fiber Optic simetris 1:1 tanpa FUP dengan platform manajemen pembelajaran industri: instalasi dropcore FTTH, fusion splicing OSP, keselamatan tiang K3, dan provisioning Ixitask/ZSR.
                </p>

                {/* Minimal Spec Pills */}
                <div className="flex flex-wrap gap-2 pt-1 text-xs font-medium text-slate-700">
                  <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-200 shadow-xs">
                    <Signal className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    <span>Simetris 1:1</span>
                  </div>
                  <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-200 shadow-xs">
                    <Zap className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <span>Tanpa FUP</span>
                  </div>
                  <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-200 shadow-xs">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span>E-Sertifikat Online</span>
                  </div>
                  <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-200 shadow-xs">
                    <Building2 className="w-3.5 h-3.5 text-slate-700 shrink-0" />
                    <span>10 Lab Regional</span>
                  </div>
                </div>

                {/* Clean CTA Row */}
                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <Link
                    href="/trainee-portal"
                    prefetch={false}
                    className="px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs sm:text-sm shadow-sm transition flex items-center gap-2"
                  >
                    <GraduationCap className="w-4 h-4" />
                    Portal Trainee (Peserta)
                  </Link>

                  <a
                    href="#cek-sertifikat"
                    className="px-5 py-3 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 shadow-xs font-medium text-xs sm:text-sm transition flex items-center gap-2"
                  >
                    <Award className="w-4 h-4 text-amber-500" />
                    Verifikasi E-Sertifikat
                  </a>

                  <Link
                    href="/login"
                    className="px-5 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs sm:text-sm transition flex items-center gap-2"
                  >
                    <LogIn className="w-4 h-4" />
                    Masuk Workspace
                  </Link>
                </div>
              </div>

              {/* Right 5 Columns: Minimal Metrics Grid */}
              <StaggerContainer className="lg:col-span-5 grid grid-cols-2 gap-4">
                <StaggerItem className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between min-h-[152px]">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-500">
                      Peserta Terdaftar
                    </span>
                    <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                      <Users className="w-4 h-4" />
                    </div>
                  </div>
                  <div>
                    <div className="text-3xl font-bold text-slate-900 tabular-nums">
                      {liveStats.totalEnrollments}
                    </div>
                    <div className="text-xs text-slate-500 mt-1">
                      {liveStats.certifiedCount} tersertifikasi resmi
                    </div>
                  </div>
                </StaggerItem>

                <StaggerItem className="bg-gradient-to-br from-blue-600 to-blue-700 text-white rounded-2xl p-5 shadow-md flex flex-col justify-between min-h-[152px]">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-blue-100">
                      Tingkat Kelulusan
                    </span>
                    <div className="w-8 h-8 rounded-lg bg-white/15 text-white flex items-center justify-center">
                      <Award className="w-4 h-4" />
                    </div>
                  </div>
                  <div>
                    <div className="text-3xl font-bold text-white tabular-nums">
                      {liveStats.passRate}%
                    </div>
                    <div className="text-xs text-blue-100 mt-1">
                      Penyelesaian {liveStats.completionRate}%
                    </div>
                  </div>
                </StaggerItem>

                <StaggerItem className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between min-h-[152px]">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-500">
                      Total Jam Belajar
                    </span>
                    <div className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
                      <Clock className="w-4 h-4" />
                    </div>
                  </div>
                  <div>
                    <div className="text-3xl font-bold text-slate-900 tabular-nums">
                      {liveStats.totalParticipantHours}
                    </div>
                    <div className="text-xs text-slate-500 mt-1">
                      Akumulasi jam lab aktif
                    </div>
                  </div>
                </StaggerItem>

                <StaggerItem className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between min-h-[152px]">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-500">
                      Unit Penempatan TC
                    </span>
                    <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                      <Building2 className="w-4 h-4" />
                    </div>
                  </div>
                  <div>
                    <div className="text-3xl font-bold text-slate-900 tabular-nums">
                      {activePlacementCount}
                    </div>
                    <div className="text-xs text-slate-500 mt-1">
                      Master regional aktif
                    </div>
                  </div>
                </StaggerItem>
              </StaggerContainer>
            </div>
          </div>
        </section>
      </PageTransitionFrame>

      {/* 4. KENAPA MEMILIH MEGAVISION */}
      <RevealSection delay={0.05} className="py-16 sm:py-20 bg-white border-b border-slate-200/80">
        <div id="keunggulan" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <span className="text-xs font-semibold text-blue-600">
                Arsitektur Operasional
              </span>
              <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight mt-1">
                Standar Industri &amp; Integritas Sistem
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 max-w-md">
              Sinkronisasi penuh dari kurikulum silabus, presensi lapangan, ujian terbobot, hingga penerbitan E-Sertifikat.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            {[
              {
                num: "01",
                Icon: Signal,
                title: "Koneksi Simetris 1:1 Nyata",
                desc: "Throughput simetris upload & download untuk lab jarak jauh dan verifikasi perangkat OLT tanpa latensi.",
              },
              {
                num: "02",
                Icon: Zap,
                title: "100% Tanpa Batas FUP",
                desc: "Akses materi video definisi tinggi, e-modul teknik, serta simulasi provisioning secara terus-menerus.",
              },
              {
                num: "03",
                Icon: Layers,
                title: "Matriks Evaluasi Terintegrasi",
                desc: "5 arena evaluasi (PG, Esai, Tugas, TTS, Games) tersinkronisasi otomatis ke transkrip & raport kelulusan.",
              },
              {
                num: "04",
                Icon: ShieldCheck,
                title: "Audit Trail & Sertifikasi",
                desc: "Nomor seri sertifikat terverifikasi online dengan jejak log audit perubahan dan status pencabutan real-time.",
              },
            ].map((item) => (
              <div
                key={item.num}
                className="p-6 rounded-2xl border border-slate-200/90 bg-slate-50/40 hover:bg-white hover:shadow-md hover:border-slate-300 transition-all space-y-3"
              >
                <div className="flex items-center justify-between">
                  <div className="w-10 h-10 rounded-xl border border-slate-200 bg-white flex items-center justify-center shadow-xs">
                    <item.Icon className="w-4 h-4 text-blue-600" />
                  </div>
                  <span className="text-xs font-medium text-slate-400 tabular-nums">{item.num}</span>
                </div>
                <h3 className="text-sm font-bold text-slate-900">{item.title}</h3>
                <p className="text-xs text-slate-500 leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </RevealSection>

      {/* 5. INTERACTIVE CERTIFICATE VERIFICATION */}
      <RevealSection className="py-16 sm:py-20 bg-slate-50 border-b border-slate-200/80">
        <div id="cek-sertifikat" className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
          <div className="text-center space-y-2">
            <span className="inline-block px-3 py-1 rounded-full bg-blue-50 text-blue-700 text-xs font-medium">
              Registrasi &amp; Keaslian Dokumen
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
              Verifikasi E-Sertifikat Kelulusan
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 max-w-xl mx-auto">
              Masukkan Nomor Seri E-Sertifikat resmi (contoh:{" "}
              <code className="bg-white px-2 py-0.5 rounded-md border border-slate-200 font-mono text-slate-800">
                CERT/LMS/2026/0001
              </code>
              ) untuk mengecek keaslian &amp; status registri sertifikat secara langsung.
            </p>
          </div>

          <div className="bg-white p-6 sm:p-8 rounded-2xl border border-slate-200 shadow-md space-y-6">
            <form onSubmit={handleVerifyCertificate} className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
                <input
                  type="text"
                  value={certInput}
                  onChange={(e) => setCertInput(e.target.value)}
                  placeholder="Masukkan Nomor Seri Sertifikat (contoh: CERT/LMS/2026/0001)..."
                  className="w-full pl-11 pr-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-xs sm:text-sm text-slate-900 focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 outline-none transition"
                />
              </div>
              <button
                type="submit"
                disabled={certChecking}
                className="px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs sm:text-sm shadow-xs transition shrink-0 flex items-center justify-center gap-2 disabled:opacity-70"
              >
                {certChecking && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{certChecking ? "Memeriksa..." : "Verifikasi Sertifikat"}</span>
              </button>
            </form>

            {certResult && (
              <div className="pt-2">
                {certResult.found && certResult.status === "valid" ? (
                  <div className="p-6 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-200/60 pb-3">
                      <div className="flex items-center gap-2 text-emerald-700 font-bold text-sm">
                        <CheckCircle2 className="w-5 h-5" />
                        Sertifikat Resmi Terverifikasi
                      </div>
                      <span className="text-xs font-mono font-semibold bg-slate-900 text-white px-3 py-1 rounded-full">
                        {certResult.certNumber}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                      <div>
                        <span className="text-[11px] text-slate-500 block">Nama Penerima</span>
                        <strong className="text-slate-900 text-sm">{certResult.traineeName}</strong>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-500 block">Perusahaan &amp; Unit</span>
                        <strong className="text-slate-900">
                          {certResult.company} ({certResult.placement})
                        </strong>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-500 block">Program Pelatihan</span>
                        <strong className="text-slate-900">{certResult.moduleName}</strong>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-500 block">Nilai Akhir</span>
                        <strong className="text-emerald-700 font-semibold text-sm tabular-nums">
                          {certResult.grade} / 100 (Lulus)
                        </strong>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-500 block">Tanggal Terbit</span>
                        <strong className="text-slate-900">{certResult.date}</strong>
                      </div>
                      <div>
                        <span className="text-[11px] text-slate-500 block">Penerbit</span>
                        <strong className="text-slate-900">MEGAVISION Training Center</strong>
                      </div>
                    </div>
                  </div>
                ) : certResult.found && certResult.status === "revoked" ? (
                  <div className="p-6 rounded-xl bg-amber-50 border border-amber-200 space-y-2 text-xs text-slate-900">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-bold text-sm text-rose-700">
                        <AlertTriangle className="w-5 h-5" />
                        Sertifikat Dicabut (Revoked)
                      </div>
                      <span className="text-xs font-mono font-semibold bg-rose-600 text-white px-3 py-0.5 rounded-full">
                        {certResult.certNumber}
                      </span>
                    </div>
                    <p>
                      Sertifikat atas nama <strong>{certResult.traineeName}</strong> ({certResult.moduleName}) telah{" "}
                      <strong>dicabut</strong> pada <span>{certResult.revokedAt || "-"}</span>.
                    </p>
                    <p className="text-rose-700 font-medium">
                      Alasan: {certResult.revokedReason || "Ditarik oleh pengelola Training Center."}
                    </p>
                  </div>
                ) : (
                  <div className="p-5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-3">
                    <ShieldCheck className="w-5 h-5 shrink-0" />
                    <span>
                      {certResult.errorMessage ||
                        "Sertifikat aktif yang valid tidak ditemukan untuk kueri tersebut. Sertifikat hanya diterbitkan bagi peserta yang telah menyelesaikan materi, lulus ujian/KKM, dan tanpa penilaian tertunda."}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </RevealSection>

      {/* 6. AREA CAKUPAN REGIONAL TC */}
      <RevealSection className="py-16 sm:py-20 bg-white border-b border-slate-200/80">
        <div id="cakupan-tc" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <span className="text-xs font-semibold text-blue-600">
                Infrastruktur Regional
              </span>
              <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight mt-1">
                10 Laboratorium Training Center
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 max-w-md">
              Pusat pelatihan praktik fusion splicing, OTDR testing, dan simulasi tiang lapangan tersedia di 10 wilayah operasional.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
              {COVERAGE_CITIES.map((item, idx) => (
                <button
                  key={idx}
                  onClick={() => setSelectedCityIdx(idx)}
                  className={`w-full text-left p-3.5 rounded-xl border transition-all flex items-center justify-between text-xs font-medium ${
                    selectedCityIdx === idx
                      ? "bg-slate-900 text-white border-slate-900 shadow-sm"
                      : "bg-slate-50/70 text-slate-700 border-slate-200 hover:border-slate-300 hover:bg-white"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <MapPin
                      className={`w-3.5 h-3.5 ${
                        selectedCityIdx === idx ? "text-amber-400" : "text-blue-600"
                      }`}
                    />
                    {item.city}
                  </span>
                  <span
                    className={`text-[11px] font-medium px-2.5 py-0.5 rounded-full ${
                      selectedCityIdx === idx
                        ? "bg-blue-600 text-white"
                        : "bg-white text-slate-600 border border-slate-200"
                    }`}
                  >
                    {item.batches}
                  </span>
                </button>
              ))}
            </div>

            <div className="lg:col-span-7 bg-slate-50/70 p-6 sm:p-8 rounded-2xl border border-slate-200 shadow-sm space-y-5">
              <div className="flex items-start justify-between border-b border-slate-200 pb-4">
                <div>
                  <span className="text-xs font-medium text-blue-600">
                    Kantor Pelatihan Terpilih
                  </span>
                  <h3 className="text-xl font-bold text-slate-900 mt-1">
                    {COVERAGE_CITIES[selectedCityIdx].city}
                  </h3>
                </div>
                <div className="w-10 h-10 rounded-xl border border-slate-200 bg-white flex items-center justify-center shadow-xs">
                  <Building2 className="w-5 h-5 text-blue-600" />
                </div>
              </div>

              <div className="space-y-3 text-xs text-slate-600">
                <div className="p-4 rounded-xl bg-white border border-slate-200/80">
                  <span className="text-[11px] font-medium text-slate-400 block mb-1">
                    Alamat Laboratorium TC
                  </span>
                  <p className="font-semibold text-slate-900 text-sm">
                    {COVERAGE_CITIES[selectedCityIdx].address}
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-white border border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <span className="text-[11px] font-medium text-slate-400 block mb-1">
                      Kontak Operasional Regional
                    </span>
                    <strong className="text-slate-900 text-sm">
                      {COVERAGE_CITIES[selectedCityIdx].phone}
                    </strong>
                  </div>
                  <a
                    href="https://wa.me/6281122334455"
                    target="_blank"
                    rel="noreferrer"
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition flex items-center gap-1.5 shadow-xs"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    Hubungi TC
                  </a>
                </div>

                <div className="p-4 rounded-xl bg-white border border-slate-200/80">
                  <span className="text-[11px] font-medium text-slate-400 block mb-1">
                    Fasilitas Standar Lab
                  </span>
                  <p className="text-slate-600 leading-relaxed">
                    Mesin Fusion Splicing Fujikura/Inno, OTDR EXFO/Yokogawa, Mini OLT GPON ZTE, Tiang Praktik Dropcore 7 Meter, Alat Ukur OPM &amp; VFL, serta ruang kelas teknis berstandar keselamatan K3.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </RevealSection>

      {/* 7. FAQ */}
      <RevealSection className="py-16 sm:py-20 bg-slate-50">
        <div id="faq" className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
          <div className="text-center space-y-2">
            <span className="text-xs font-semibold text-blue-600">
              Informasi Umum
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
              Pertanyaan yang Sering Diajukan
            </h2>
          </div>

          <div className="space-y-3">
            {[
              {
                q: "Apa keuntungan mengikuti sertifikasi di MEGAVISION Training Center?",
                a: "Peserta berlatih menggunakan perangkat lapangan riil (fusion splicer, OTDR, OPM, mini OLT), dibimbing instruktur berpengalaman, dan memperoleh E-Sertifikat bernomor seri terverifikasi online.",
              },
              {
                q: "Bagaimana cara melakukan verifikasi sertifikat yang sudah didapatkan?",
                a: "Gunakan form 'Verifikasi E-Sertifikat Kelulusan' dengan memasukkan Nomor Seri Sertifikat atau Nama Lengkap Peserta.",
              },
              {
                q: "Apa yang membedakan koneksi internet Megavision dengan provider lainnya?",
                a: "Megavision menggunakan 100% jaringan Fiber Optic simetris 1:1 antara upload dan download tanpa batas kuota FUP.",
              },
              {
                q: "Siapa saja yang memiliki akses ke Portal LMS internal?",
                a: "Portal dilindungi autentikasi RBAC untuk 4 peran operasional: Kepala Admin, Admin Operasional, Trainer Pengajar, dan Trainee Peserta.",
              },
            ].map((faq, idx) => {
              const isOpen = openFaqIdx === idx;
              return (
                <div key={idx} className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
                  <button
                    onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                    className="w-full text-left p-5 flex items-center justify-between gap-4 font-semibold text-xs sm:text-sm text-slate-900 hover:text-blue-600 transition-colors"
                  >
                    <span>{faq.q}</span>
                    <ChevronRight
                      className={`w-4 h-4 text-slate-400 transition-transform duration-200 shrink-0 ${
                        isOpen ? "rotate-90 text-blue-600" : ""
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-5 pt-3 text-xs sm:text-sm text-slate-600 leading-relaxed border-t border-slate-100 bg-slate-50/50">
                      {faq.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </RevealSection>

      {/* 8. MINIMALIST FOOTER */}
      <footer className="bg-slate-950 text-slate-300 pt-14 pb-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-8">
            <div className="lg:col-span-2 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-white p-1.5 flex items-center justify-center shrink-0">
                  <img src="/logo.png" alt="MEGAVISION Logo" className="w-full h-full object-contain" />
                </div>
                <div>
                  <div className="font-display font-bold text-base tracking-tight text-white leading-none">
                    MEGAVISION
                  </div>
                  <div className="text-[11px] font-medium text-blue-400 mt-1">
                    PT Megavision Nusantara
                  </div>
                </div>
              </div>

              <p className="text-xs text-slate-400 leading-relaxed max-w-sm">
                Penyedia layanan internet Fiber Optic simetris serta pusat pendidikan dan sertifikasi operasional telekomunikasi terintegrasi.
              </p>

              <div className="pt-1 text-xs text-slate-400 space-y-1">
                <div>HQ: Jl. Terusan Buah Batu No. 128, Bandung</div>
                <div>CS: 1500 558 | cs@megavision.net.id</div>
              </div>
            </div>

            <div className="space-y-3">
              <h4 className="text-xs font-semibold text-white">
                Navigasi
              </h4>
              <ul className="space-y-2 text-xs text-slate-400">
                <li><a href="#keunggulan" className="hover:text-white transition">Keunggulan</a></li>
                <li><a href="#cek-sertifikat" className="hover:text-white transition">Cek E-Sertifikat</a></li>
                <li><a href="#cakupan-tc" className="hover:text-white transition">Jaringan TC</a></li>
                <li><a href="#faq" className="hover:text-white transition">FAQ</a></li>
                <li><Link href="/trainee-portal" prefetch={false} className="hover:text-white transition">Portal Trainee</Link></li>
              </ul>
            </div>

            <div className="space-y-3">
              <h4 className="text-xs font-semibold text-white">
                Regional TC
              </h4>
              <ul className="space-y-2 text-xs text-slate-400">
                <li>Bandung &amp; Cimahi</li>
                <li>Bogor &amp; Depok</li>
                <li>Bekasi &amp; Karawang</li>
                <li>Tangerang &amp; Cirebon</li>
                <li>Tasikmalaya &amp; Sukabumi</li>
              </ul>
            </div>

            <div className="space-y-3">
              <h4 className="text-xs font-semibold text-white">
                Portal Internal
              </h4>
              <ul className="space-y-2 text-xs text-slate-400">
                <li><Link href="/login" className="hover:text-white transition">Login RBAC</Link></li>
                <li><Link href="/dashboard" prefetch={false} className="hover:text-white transition">Dashboard Analitik</Link></li>
                <li><Link href="/schedule" prefetch={false} className="hover:text-white transition">Kalender Batch 2026</Link></li>
                <li><Link href="/settings" prefetch={false} className="hover:text-white transition">Master Data &amp; Audit</Link></li>
              </ul>
            </div>
          </div>

          <div className="pt-6 border-t border-slate-800/80 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
            <div>&copy; 2026 PT Megavision Nusantara. Hak cipta dilindungi.</div>
            <div className="flex items-center gap-6">
              <span>Standar K3 FTTH</span>
              <span>ISO Telecom Training</span>
            </div>
          </div>
        </div>
      </footer>

      {/* Clean Floating Customer Care Pill */}
      <a
        href="https://wa.me/6281122334455?text=Halo%20Megavision%2C%20saya%20ingin%20bertanya%20mengenai%20pelatihan%202026"
        target="_blank"
        rel="noreferrer"
        className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 shadow-lg transition font-semibold text-xs"
        title="Chat WhatsApp Customer Care Megavision"
      >
        <MessageSquare className="w-4 h-4" />
        <span className="hidden sm:inline">Bantuan CS</span>
      </a>
    </div>
  );
}
