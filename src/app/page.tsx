"use client";

import {
  AlertTriangle,
  ArrowRight,
  Award,
  Building2,
  CheckCircle2,
  ChevronRight,
  Clock,
  Loader2,
  LogIn,
  MapPin,
  MessageSquare,
  Phone,
  QrCode,
  Search,
  ShieldCheck,
  Users,
} from "lucide-react";
import React, { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { useFeedback } from "@/context/FeedbackContext";
import { useLanguage } from "@/context/LanguageContext";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { sanitizePlainText } from "@/lib/lms-validation";
import {
  useLMS,
  ROLE_DEFAULT_ROUTES,
  computeAnalyticsMetrics,
} from "@/context/LMSContext";

const COVERAGE_CITIES = [
  { city: "Bandung (Pusat)", address: "Jl. Terusan Buah Batu No. 128, Bandung", phone: "(022) 8734-5500" },
  { city: "Bogor", address: "Jl. Pajajaran No. 88, Baranangsiang, Bogor", phone: "(0251) 8345-600" },
  { city: "Cimahi", address: "Jl. Amir Machmud No. 45, Cimahi Tengah", phone: "(022) 6654-200" },
  { city: "Bekasi", address: "Ruko Cikarang Square Blok B-12, Cikarang", phone: "(021) 8934-110" },
  { city: "Depok", address: "Jl. Margonda Raya No. 201, Beji, Depok", phone: "(021) 7721-400" },
  { city: "Tangerang", address: "Boulevard Gading Serpong Blok AA-3", phone: "(021) 5420-800" },
  { city: "Karawang", address: "Jl. Interchange Karawang Barat No. 18", phone: "(0267) 8452-300" },
  { city: "Cirebon", address: "Jl. Kartini No. 64, Kejaksan, Cirebon", phone: "(0231) 2084-50" },
  { city: "Tasikmalaya", address: "Jl. HZ Mustofa No. 152, Cihideung", phone: "(0265) 3341-20" },
  { city: "Sukabumi", address: "Jl. Bhayangkara No. 90, Sukabumi", phone: "(0266) 2214-80" },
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
  const { notify } = useFeedback();
  const { tr } = useLanguage();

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

  const liveStats = useMemo(() => {
    if (isAuthenticated && enrollments.length > 0) {
      return computeAnalyticsMetrics({ enrollments, schedules, modules });
    }
    if (publicOverview?.metrics) {
      return publicOverview.metrics;
    }
    return computeAnalyticsMetrics({ enrollments, schedules, modules });
  }, [isAuthenticated, enrollments, schedules, modules, publicOverview]);

  const activePlacementCount = useMemo(
    () =>
      placements.filter((p) => p.isActive).length ||
      publicOverview?.activePlacementsCount ||
      0,
    [placements, publicOverview]
  );

  // Certificate verification state
  const [certInput, setCertInput] = useState("");
  const [certChecking, setCertChecking] = useState(false);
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

  const [selectedCityIdx, setSelectedCityIdx] = useState<number>(0);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);

  const verifyViaServerRegistry = useCallback(async (rawQuery: string) => {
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
          moduleName: c.moduleTitle || "Sertifikasi Pelatihan",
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
            "Nomor sertifikat tidak ditemukan. Periksa kembali penulisan Anda.",
        });
      }
    } catch {
      setCertResult({
        found: false,
        errorMessage: "Gagal memeriksa sertifikat. Silakan coba lagi beberapa saat.",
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
        title: tr("Nomor Belum Diisi", "Number Required"),
        message: tr(
          "Ketik nomor sertifikat, misalnya CERT/LMS/2026/0001.",
          "Enter a certificate number, e.g. CERT/LMS/2026/0001."
        ),
        category: "Verifikasi",
      });
      return;
    }
    await verifyViaServerRegistry(cleaned);
  };

  const portalHref =
    mounted && isAuthenticated
      ? (currentUser?.role && ROLE_DEFAULT_ROUTES[currentUser.role]) || "/dashboard"
      : "/login";

  const primaryActionLabel =
    mounted && isAuthenticated
      ? tr("Buka Portal", "Open Portal")
      : tr("Masuk", "Sign In");

  const activeCity = COVERAGE_CITIES[selectedCityIdx] || COVERAGE_CITIES[0];

  const steps = [
    {
      num: "1",
      title: tr("Masuk Akun", "Sign In"),
      desc: tr(
        "Masuk menggunakan email dan kata sandi yang diberikan admin.",
        "Sign in using the email and password provided by your admin."
      ),
    },
    {
      num: "2",
      title: tr("Ikuti Pelatihan", "Learn & Practice"),
      desc: tr(
        "Pelajari materi, ikuti kelas online, dan kerjakan kuis secara berurutan.",
        "Read lessons, join online classes, and complete quizzes step by step."
      ),
    },
    {
      num: "3",
      title: tr("Dapatkan Sertifikat", "Get Certified"),
      desc: tr(
        "Setelah dinyatakan lulus, sertifikat resmi bisa langsung dilihat dan dicetak.",
        "Once you pass, your official certificate is ready to view and print."
      ),
    },
  ];

  const faqs = [
    {
      q: tr(
        "Bagaimana cara mulai belajar di website ini?",
        "How do I start learning on this website?"
      ),
      a: tr(
        "Tekan tombol Masuk, lalu masukkan email dan kata sandi Anda. Setelah masuk, buka menu Materi & Kuis untuk memulai pelajaran pertama.",
        "Click Sign In and enter your email and password. Once signed in, open Lessons & Quiz to start your first module."
      ),
    },
    {
      q: tr(
        "Bagaimana cara mengecek keaslian sertifikat?",
        "How do I verify a certificate?"
      ),
      a: tr(
        "Ketik nomor yang tertera di sertifikat (contoh: CERT/LMS/2026/0001) pada kolom Cek Sertifikat di atas, lalu tekan tombol Cek.",
        "Enter the serial number shown on the certificate (e.g. CERT/LMS/2026/0001) in the Check Certificate box above and click Verify."
      ),
    },
    {
      q: tr(
        "Bagaimana jika saya lupa kata sandi atau belum punya akun?",
        "What if I forgot my password or do not have an account?"
      ),
      a: tr(
        "Hubungi tim admin atau Customer Care melalui telepon 1500 558 atau tombol WhatsApp Bantuan di bagian bawah halaman.",
        "Contact your admin or Customer Care at 1500 558 or use the WhatsApp Help button at the bottom of the page."
      ),
    },
    {
      q: tr(
        "Apakah bisa digunakan lewat HP?",
        "Can I use this website on my phone?"
      ),
      a: tr(
        "Ya. Semua menu belajar, kuis, meeting online, dan cek sertifikat sudah disesuaikan agar nyaman dibuka dari HP, tablet, maupun komputer.",
        "Yes. All lessons, quizzes, online meetings, and certificate checks are optimized for phones, tablets, and computers."
      ),
    },
  ];

  return (
    <div className="min-h-[100dvh] bg-slate-50 text-slate-900 flex flex-col">
      {/* 1. CLEAN SINGLE-LINE HEADER */}
      <header className="sticky top-0 z-40 bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-2.5 shrink-0">
            <div className="w-9 h-9 rounded-xl border border-slate-200 bg-slate-50 p-1.5 flex items-center justify-center shrink-0">
              <img
                src="/logo.png"
                alt="MEGAVISION Logo"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="leading-tight">
              <div className="font-display font-bold text-base text-slate-900 leading-none">
                MEGAVISION
              </div>
              <div className="text-xs font-medium text-blue-600 mt-0.5 hidden sm:block">
                Training Center
              </div>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a href="#cek-sertifikat" className="hover:text-blue-600 transition-colors whitespace-nowrap">
              {tr("Cek Sertifikat", "Verify Certificate")}
            </a>
            <a href="#cakupan-tc" className="hover:text-blue-600 transition-colors whitespace-nowrap">
              {tr("System Operasi", "Operations Systems")}
            </a>
            <a href="#faq" className="hover:text-blue-600 transition-colors whitespace-nowrap">
              {tr("Bantuan", "Help")}
            </a>
          </nav>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <LanguageSwitcher compact />
            <Link
              href={portalHref}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-xs transition whitespace-nowrap"
            >
              {mounted && isAuthenticated ? (
                <>
                  <span>{primaryActionLabel}</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </>
              ) : (
                <>
                  <LogIn className="w-4 h-4 shrink-0" />
                  <span>{primaryActionLabel}</span>
                </>
              )}
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* 2. FOCUSED, AIRY HERO */}
        <section className="bg-white border-b border-slate-200/80 py-12 sm:py-16 lg:py-20">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-7 space-y-5">
              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-slate-900 tracking-tight leading-[1.15]">
                {tr("Pelatihan & Sertifikasi", "Training & Certification")}{" "}
                <span className="text-blue-600">MEGAVISION</span>
              </h1>

              <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl">
                {tr(
                  "Pelajari materi pelatihan, ikuti kelas online, dan cek keaslian sertifikat resmi dalam satu tempat.",
                  "Study training lessons, join live online classes, and verify official certificates in one place."
                )}
              </p>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
                <Link
                  href={portalHref}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-base shadow-sm transition whitespace-nowrap"
                >
                  {mounted && isAuthenticated ? (
                    <>
                      <span>{primaryActionLabel}</span>
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </>
                  ) : (
                    <>
                      <LogIn className="w-4 h-4 shrink-0" />
                      <span>{primaryActionLabel}</span>
                    </>
                  )}
                </Link>

                <Link
                  href="/quiz/play"
                  className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-semibold text-base shadow-sm transition whitespace-nowrap"
                >
                  <QrCode className="w-4 h-4 shrink-0" />
                  <span>{tr("Kerjakan Kuis (Kode / QR)", "Join Quiz (Code / QR)")}</span>
                </Link>

                <a
                  href="#cek-sertifikat"
                  className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 font-semibold text-base transition whitespace-nowrap"
                >
                  <Award className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>{tr("Cek Sertifikat", "Verify Certificate")}</span>
                </a>
              </div>
            </div>

            {/* 4 Plain Readable Live Numbers */}
            <div className="lg:col-span-5 grid grid-cols-2 gap-3.5 sm:gap-4">
              <div className="bg-slate-50 rounded-2xl border border-slate-200 p-5 space-y-3">
                <div className="flex items-center justify-between text-slate-600">
                  <span className="text-sm font-medium">{tr("Peserta", "Learners")}</span>
                  <Users className="w-5 h-5 text-blue-600 shrink-0" />
                </div>
                <div className="text-3xl sm:text-4xl font-bold text-slate-900 tabular-nums">
                  {liveStats.totalEnrollments}
                </div>
              </div>

              <div className="bg-blue-600 text-white rounded-2xl p-5 space-y-3 shadow-sm">
                <div className="flex items-center justify-between text-blue-100">
                  <span className="text-sm font-medium">{tr("Kelulusan", "Pass Rate")}</span>
                  <Award className="w-5 h-5 text-white shrink-0" />
                </div>
                <div className="text-3xl sm:text-4xl font-bold text-white tabular-nums">
                  {liveStats.passRate}%
                </div>
              </div>

              <div className="bg-slate-50 rounded-2xl border border-slate-200 p-5 space-y-3">
                <div className="flex items-center justify-between text-slate-600">
                  <span className="text-sm font-medium">{tr("Jam Belajar", "Study Hours")}</span>
                  <Clock className="w-5 h-5 text-blue-600 shrink-0" />
                </div>
                <div className="text-3xl sm:text-4xl font-bold text-slate-900 tabular-nums">
                  {liveStats.totalParticipantHours}
                </div>
              </div>

              <div className="bg-slate-50 rounded-2xl border border-slate-200 p-5 space-y-3">
                <div className="flex items-center justify-between text-slate-600">
                  <span className="text-sm font-medium">{tr("System Operasi", "Operations Systems")}</span>
                  <Building2 className="w-5 h-5 text-blue-600 shrink-0" />
                </div>
                <div className="text-3xl sm:text-4xl font-bold text-slate-900 tabular-nums">
                  {activePlacementCount}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3. SIMPLE 3-STEP GUIDE */}
        <section id="keunggulan" className="py-12 sm:py-16 bg-slate-50 border-b border-slate-200/80">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-8">
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
              {tr("Cara Menggunakan", "How It Works")}
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {steps.map((step) => (
                <div
                  key={step.num}
                  className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3"
                >
                  <div className="w-10 h-10 rounded-xl bg-blue-600 text-white font-bold text-base flex items-center justify-center tabular-nums">
                    {step.num}
                  </div>
                  <h3 className="text-lg font-bold text-slate-900">{step.title}</h3>
                  <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                    {step.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 4. CERTIFICATE VERIFICATION */}
        <section id="cek-sertifikat" className="py-12 sm:py-16 bg-white border-b border-slate-200/80">
          <div className="max-w-3xl mx-auto px-4 sm:px-6 space-y-6">
            <div className="space-y-2">
              <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
                {tr("Cek Keaslian Sertifikat", "Verify a Certificate")}
              </h2>
              <p className="text-sm sm:text-base text-slate-600">
                {tr(
                  "Masukkan nomor seri yang tertera pada sertifikat untuk memastikan keasliannya.",
                  "Enter the serial number printed on the certificate to confirm it is valid."
                )}
              </p>
            </div>

            <div className="bg-slate-50 p-5 sm:p-7 rounded-2xl border border-slate-200 space-y-5">
              <form onSubmit={handleVerifyCertificate} className="space-y-2">
                <label
                  htmlFor="cert-serial-input"
                  className="block text-sm font-semibold text-slate-800"
                >
                  {tr("Nomor Sertifikat", "Certificate Number")}
                </label>
                <div className="flex flex-col sm:flex-row gap-3">
                  <div className="relative flex-1">
                    <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 w-5 h-5" />
                    <input
                      id="cert-serial-input"
                      type="text"
                      value={certInput}
                      onChange={(e) => setCertInput(e.target.value)}
                      placeholder="CERT/LMS/2026/0001"
                      className="w-full pl-11 pr-4 py-3.5 rounded-xl bg-white border border-slate-300 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 outline-none transition"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={certChecking}
                    className="px-6 py-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-base shadow-xs transition shrink-0 inline-flex items-center justify-center gap-2 disabled:opacity-70 whitespace-nowrap"
                  >
                    {certChecking && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>
                      {certChecking
                        ? tr("Memeriksa...", "Checking...")
                        : tr("Cek Sekarang", "Verify")}
                    </span>
                  </button>
                </div>
                <p className="text-xs text-slate-500">
                  {tr("Contoh: CERT/LMS/2026/0001", "Example: CERT/LMS/2026/0001")}
                </p>
              </form>

              {certResult && (
                <div>
                  {certResult.found && certResult.status === "valid" ? (
                    <div className="p-5 sm:p-6 rounded-xl bg-emerald-50 border border-emerald-200 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-200 pb-3">
                        <div className="flex items-center gap-2 text-emerald-800 font-bold text-base">
                          <CheckCircle2 className="w-5 h-5 shrink-0" />
                          <span>{tr("Sertifikat Asli & Aktif", "Valid Certificate")}</span>
                        </div>
                        <span className="text-xs font-mono font-semibold bg-slate-900 text-white px-3 py-1 rounded-full">
                          {certResult.certNumber}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                        <div>
                          <span className="text-xs text-slate-600 block">
                            {tr("Nama Penerima", "Recipient")}
                          </span>
                          <strong className="text-slate-900 text-base">
                            {certResult.traineeName}
                          </strong>
                        </div>
                        <div>
                          <span className="text-xs text-slate-600 block">
                            {tr("Nilai Akhir", "Final Score")}
                          </span>
                          <strong className="text-emerald-800 text-base tabular-nums">
                            {certResult.grade} / 100 ({tr("Lulus", "Passed")})
                          </strong>
                        </div>
                        <div>
                          <span className="text-xs text-slate-600 block">
                            {tr("Program Pelatihan", "Program")}
                          </span>
                          <strong className="text-slate-900">{certResult.moduleName}</strong>
                        </div>
                        <div>
                          <span className="text-xs text-slate-600 block">
                            {tr("Perusahaan & System Operasi", "Company & Operations System")}
                          </span>
                          <strong className="text-slate-900">
                            {certResult.company} ({certResult.placement})
                          </strong>
                        </div>
                        <div>
                          <span className="text-xs text-slate-600 block">
                            {tr("Tanggal Terbit", "Issued Date")}
                          </span>
                          <strong className="text-slate-900">{certResult.date}</strong>
                        </div>
                        <div>
                          <span className="text-xs text-slate-600 block">
                            {tr("Penerbit", "Issuer")}
                          </span>
                          <strong className="text-slate-900">MEGAVISION Training Center</strong>
                        </div>
                      </div>
                    </div>
                  ) : certResult.found && certResult.status === "revoked" ? (
                    <div className="p-5 rounded-xl bg-amber-50 border border-amber-300 space-y-2 text-sm text-slate-900">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 font-bold text-base text-rose-700">
                          <AlertTriangle className="w-5 h-5 shrink-0" />
                          <span>{tr("Sertifikat Tidak Berlaku (Dicabut)", "Certificate Revoked")}</span>
                        </div>
                        <span className="text-xs font-mono font-semibold bg-rose-600 text-white px-3 py-0.5 rounded-full">
                          {certResult.certNumber}
                        </span>
                      </div>
                      <p>
                        {tr("Sertifikat atas nama", "Certificate for")}{" "}
                        <strong>{certResult.traineeName}</strong> ({certResult.moduleName}){" "}
                        {tr("telah dicabut pada", "was revoked on")}{" "}
                        <span>{certResult.revokedAt || "-"}</span>.
                      </p>
                      <p className="text-rose-700 font-medium">
                        {tr("Alasan", "Reason")}:{" "}
                        {certResult.revokedReason ||
                          tr("Ditarik oleh pengelola.", "Revoked by administrator.")}
                      </p>
                    </div>
                  ) : (
                    <div className="p-4 sm:p-5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-medium flex items-start gap-3">
                      <ShieldCheck className="w-5 h-5 shrink-0 mt-0.5" />
                      <span>{certResult.errorMessage}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* 5. COMPACT LOCATIONS SELECTOR */}
        <section id="cakupan-tc" className="py-12 sm:py-16 bg-slate-50 border-b border-slate-200/80">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 space-y-6">
            <div className="space-y-2">
              <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
                {tr("System Operasi Training Center", "Training Center Operations Systems")}
              </h2>
              <p className="text-sm sm:text-base text-slate-600">
                {tr(
                  "Pilih kota untuk melihat alamat dan kontak kantor pelatihan.",
                  "Choose a city to view the address and contact number."
                )}
              </p>
            </div>

            {/* Mobile: clean single dropdown (avoids scrolling past 10 buttons) */}
            <div className="sm:hidden">
              <label htmlFor="city-select-mobile" className="block text-sm font-semibold text-slate-800 mb-1.5">
                {tr("Pilih Kota", "Select City")}
              </label>
              <select
                id="city-select-mobile"
                value={selectedCityIdx}
                onChange={(e) => setSelectedCityIdx(Number(e.target.value))}
                className="w-full rounded-xl bg-white border border-slate-300 px-4 py-3 text-base font-medium text-slate-900 focus:border-blue-600 outline-none"
              >
                {COVERAGE_CITIES.map((item, idx) => (
                  <option key={item.city} value={idx}>
                    {item.city}
                  </option>
                ))}
              </select>
            </div>

            {/* Tablet/Desktop: compact scannable pills */}
            <div className="hidden sm:flex flex-wrap gap-2">
              {COVERAGE_CITIES.map((item, idx) => (
                <button
                  type="button"
                  key={item.city}
                  onClick={() => setSelectedCityIdx(idx)}
                  className={`px-4 py-2.5 rounded-xl text-sm font-semibold border transition whitespace-nowrap ${
                    selectedCityIdx === idx
                      ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                      : "bg-white text-slate-700 border-slate-200 hover:border-slate-300 hover:bg-slate-50"
                  }`}
                >
                  {item.city}
                </button>
              ))}
            </div>

            {/* Selected Location Card */}
            <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
              <div className="space-y-2.5 min-w-0">
                <div className="flex items-center gap-2 text-lg sm:text-xl font-bold text-slate-900">
                  <MapPin className="w-5 h-5 text-blue-600 shrink-0" />
                  <span>{activeCity.city}</span>
                </div>
                <p className="text-sm sm:text-base text-slate-600">{activeCity.address}</p>
                <div className="inline-flex items-center gap-2 text-sm font-semibold text-slate-800">
                  <Phone className="w-4 h-4 text-slate-500 shrink-0" />
                  <span>{activeCity.phone}</span>
                </div>
              </div>

              <a
                href="https://wa.me/6281122334455"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition shrink-0 whitespace-nowrap"
              >
                <MessageSquare className="w-4 h-4 shrink-0" />
                <span>{tr("Chat WhatsApp", "Chat on WhatsApp")}</span>
              </a>
            </div>
          </div>
        </section>

        {/* 6. PLAIN-LANGUAGE FAQ */}
        <section id="faq" className="py-12 sm:py-16 bg-white">
          <div className="max-w-3xl mx-auto px-4 sm:px-6 space-y-6">
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
              {tr("Pertanyaan Umum", "Frequently Asked Questions")}
            </h2>

            <div className="space-y-3">
              {faqs.map((faq, idx) => {
                const isOpen = openFaqIdx === idx;
                return (
                  <div
                    key={idx}
                    className="bg-slate-50/70 rounded-2xl border border-slate-200 overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                      aria-expanded={isOpen}
                      className="w-full text-left p-5 flex items-center justify-between gap-4 font-semibold text-sm sm:text-base text-slate-900 hover:text-blue-600 transition-colors"
                    >
                      <span>{faq.q}</span>
                      <ChevronRight
                        className={`w-5 h-5 text-slate-400 transition-transform duration-200 shrink-0 ${
                          isOpen ? "rotate-90 text-blue-600" : ""
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="px-5 pb-5 pt-3 text-sm sm:text-base text-slate-600 leading-relaxed border-t border-slate-200/80 bg-white">
                        {faq.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      {/* 7. SIMPLE LIGHT FOOTER (Matches Light Theme Lock) */}
      <footer className="bg-slate-50 border-t border-slate-200 py-8">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-sm text-slate-600">
          <div className="space-y-1">
            <div className="font-bold text-slate-900">PT Megavision Nusantara</div>
            <div className="text-xs sm:text-sm text-slate-500">
              Telp: 1500 558 • cs@megavision.net.id
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-sm font-medium">
            <a href="#cek-sertifikat" className="hover:text-blue-600 transition">
              {tr("Cek Sertifikat", "Verify Certificate")}
            </a>
            <a href="#cakupan-tc" className="hover:text-blue-600 transition">
              {tr("System Operasi", "Operations Systems")}
            </a>
            <a
              href="https://wa.me/6281122334455"
              target="_blank"
              rel="noreferrer"
              className="text-emerald-700 hover:text-emerald-800 inline-flex items-center gap-1.5 transition"
            >
              <MessageSquare className="w-4 h-4" />
              <span>{tr("Bantuan WhatsApp", "WhatsApp Help")}</span>
            </a>
          </div>
        </div>
        <div className="max-w-6xl mx-auto px-4 sm:px-6 mt-6 pt-5 border-t border-slate-200/80 text-xs text-slate-500">
          @{mounted ? new Date().getFullYear() : 2026} Training Center Megavision
        </div>
      </footer>
    </div>
  );
}
