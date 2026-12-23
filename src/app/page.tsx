"use client";

import {
  AlertTriangle,
  ArrowRight,
  Award,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  FileBadge2,
  LogIn,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  QrCode,
  Search,
  ShieldCheck,
  Users,
  Video,
} from "lucide-react";
import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useFeedback } from "@/context/FeedbackContext";
import { useLanguage } from "@/context/LanguageContext";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { ActionLoading } from "@/components/loading";
import { sanitizePlainText } from "@/lib/lms-validation";
import { useLMS, ROLE_DEFAULT_ROUTES } from "@/context/LMSContext";
import { normalizeTrainerCertSignerName } from "@/lib/certificate-format";

const TRAINING_CENTER_LOCATION = {
  city: "Bandung — Training Center Megavision",
  address:
    "Jl. Batununggal Indah Raya No.396, Batununggal, Kec. Bandung Kidul, Kota Bandung, Jawa Barat 40266",
  whatsappDisplay: "0851-8995-0775",
  whatsappHref: "https://wa.me/6285189950775",
  email: "training@megavision.net.id",
  mapsShortUrl: "https://maps.app.goo.gl/FV9zmKSF3agYanzm8",
  mapsEmbedUrl:
    "https://www.google.com/maps/embed?origin=mfe&pb=!1m12!1m8!1m3!1d3960.4509130783936!2d107.6363073!3d-6.956003!3m2!1i1024!2i768!4f13.1!2m1!1sJl.+Batununggal+Indah+Raya+No.396,+Batununggal,+Kec.+Bandung+Kidul,+Kota+Bandung,+Jawa+Barat+40266!6i17!3m1!1sid!5m1!1sid",
} as const;

/**
 * Latar arsitektural netral berpola SVG datar (tanpa gradasi warna & bukan putih polos).
 */
const LANDING_PATTERN_BG_STYLE: React.CSSProperties = {
  backgroundColor: "#E5ECF4",
  backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' width='36' height='36' viewBox='0 0 36 36'><path d='M 36 0 L 0 0 0 36' fill='none' stroke='#D0DBE9' stroke-width='1'/><circle cx='1' cy='1' r='1.35' fill='#B3C3D8'/></svg>`
  )}")`,
  backgroundSize: "36px 36px",
};

interface LandingVerifyState {
  found: boolean;
  kind?: "trainee" | "trainer";
  status?: "valid" | "revoked";
  holderName?: string;
  moduleName?: string;
  programTitle?: string;
  company?: string;
  placement?: string;
  grade?: number;
  signerName?: string;
  certNumber?: string;
  date?: string;
  revokedReason?: string;
  revokedAt?: string;
  errorMessage?: string;
}

export default function PublicInformationDashboard() {
  const { currentUser, isAuthenticated, isStoreHydrated } = useLMS();
  const { notify } = useFeedback();
  const { tr } = useLanguage();

  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const [certInput, setCertInput] = useState("");
  const [certChecking, setCertChecking] = useState(false);
  const [certResult, setCertResult] = useState<LandingVerifyState | null>(null);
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
          kind: "trainee",
          status: isRevoked ? "revoked" : "valid",
          holderName: c.holderName || c.fullName,
          moduleName: c.moduleTitle || "Sertifikasi Pelatihan",
          company: c.companyName || "MEGAVISION",
          placement: c.placementName || "-",
          grade: Number(c.finalGrade || 0),
          certNumber: c.certificateNumber || c.serialNumber || serialClean,
          date: c.certificateIssuedAt || "Terdaftar Resmi",
          revokedReason: c.certificateRevokedReason,
          revokedAt: c.certificateRevokedAt,
        });
        return;
      }

      // Fallback check to Trainer Certification registry (064/SER-TCD/11/2026 & TC-...)
      const trainerRes = await fetch(
        `/api/trainer-certificates/verify?code=${encodeURIComponent(serialClean)}`,
        { cache: "no-store" }
      );
      const trainerData = await trainerRes.json().catch(() => ({}));
      if (trainerData?.found && trainerData?.certificate) {
        const tc = trainerData.certificate;
        const isRevoked = tc.status === "revoked" || !trainerData.valid;
        setCertResult({
          found: true,
          kind: "trainer",
          status: isRevoked ? "revoked" : "valid",
          holderName: tc.trainerName,
          moduleName: tc.materialTitle || "Sesi Pematerian",
          programTitle: tc.programTitle || "MEGAVISION Training Center",
          company: tc.organizationName || "PT. Cemerlang Multimedia",
          signerName: normalizeTrainerCertSignerName(tc.signerName),
          certNumber: tc.certificateNumber || serialClean,
          date: tc.issuedAt || "Terdaftar Resmi",
          revokedReason: tc.revokedReason,
          revokedAt: tc.revokedAt,
        });
        return;
      }

      setCertResult({
        found: false,
        errorMessage:
          data?.error ||
          data?.message ||
          "Nomor sertifikat tidak ditemukan. Periksa kembali penulisan Anda.",
      });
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
          "Ketik nomor sertifikat, misalnya CERT/LMS/2026/0001 atau 064/SER-TCD/11/2026.",
          "Enter a certificate number, e.g. CERT/LMS/2026/0001 or 064/SER-TCD/11/2026."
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

  const steps = [
    {
      num: "01",
      accentBar: "bg-blue-700",
      badgeCls: "bg-blue-700 text-white",
      title: tr("Masuk Akun", "Sign In"),
      desc: tr(
        "Masuk menggunakan email atau username resmi beserta kata sandi yang diberikan admin.",
        "Sign in using the official email or username and password provided by your admin."
      ),
    },
    {
      num: "02",
      accentBar: "bg-slate-900",
      badgeCls: "bg-slate-900 text-white",
      title: tr("Ikuti Pelatihan", "Learn & Practice"),
      desc: tr(
        "Pelajari materi, ikuti Kelas Online Local, dan selesaikan tugas serta kuis secara berurutan.",
        "Read lessons, join Online Classes, and complete assignments and quizzes step by step."
      ),
    },
    {
      num: "03",
      accentBar: "bg-emerald-700",
      badgeCls: "bg-emerald-700 text-white",
      title: tr("Dapatkan Sertifikat", "Get Certified"),
      desc: tr(
        "Setelah dinyatakan lulus, sertifikat resmi dilengkapi QR Code siap diunduh dan diverifikasi.",
        "Once you pass, your official certificate with QR verification is ready to download."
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
        "Tekan tombol Masuk, lalu masukkan akun Anda. Setelah masuk, buka menu Materi & Kuis untuk memulai pelajaran pertama.",
        "Click Sign In and enter your account credentials. Once signed in, open Lessons & Quiz to start your first module."
      ),
    },
    {
      q: tr(
        "Bagaimana cara mengecek keaslian sertifikat?",
        "How do I verify a certificate?"
      ),
      a: tr(
        "Ketik nomor seri pada sertifikat peserta (contoh: CERT/LMS/2026/0001) atau sertifikat pemateri (contoh: 064/SER-TCD/11/2026) pada kolom Cek Sertifikat di halaman ini.",
        "Enter the serial number printed on a trainee certificate (e.g. CERT/LMS/2026/0001) or speaker certificate (e.g. 064/SER-TCD/11/2026) in the Check Certificate box above."
      ),
    },
    {
      q: tr(
        "Bagaimana jika saya lupa kata sandi atau belum punya akun?",
        "What if I forgot my password or do not have an account?"
      ),
      a: tr(
        "Hubungi tim admin Training Center melalui WhatsApp 0851-8995-0775, email training@megavision.net.id, atau tombol Chat WhatsApp pada halaman ini.",
        "Contact the Training Center admin team via WhatsApp at 0851-8995-0775, email training@megavision.net.id, or use the Chat WhatsApp button on this page."
      ),
    },
    {
      q: tr(
        "Apakah bisa digunakan lewat HP?",
        "Can I use this website on my phone?"
      ),
      a: tr(
        "Ya. Semua menu belajar, kuis, kelas online, dan cek sertifikat sudah disesuaikan agar rapi dibuka dari HP, tablet, maupun desktop layar lebar.",
        "Yes. All lessons, quizzes, online classes, and certificate checks are responsive across phones, tablets, and widescreen desktops."
      ),
    },
  ];

  return (
    <div
      style={LANDING_PATTERN_BG_STYLE}
      className="min-h-[100dvh] w-full overflow-x-hidden text-slate-900 flex flex-col"
    >
      {/* 1. CLEAN ENTERPRISE HEADER */}
      <header className="sticky top-0 z-40 w-full bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-3 shrink-0">
            <div className="w-9 h-9 rounded-xl border border-slate-200 bg-slate-50 p-1.5 flex items-center justify-center shrink-0">
              <img
                src="/logo.png"
                alt="MEGAVISION Logo"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="leading-tight">
              <div className="font-display font-bold text-base text-slate-900 leading-none tracking-tight">
                MEGAVISION
              </div>
              <div className="text-[11px] font-semibold text-blue-700 mt-0.5 hidden sm:block">
                Training Center LMS
              </div>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-6 lg:gap-8 text-sm font-semibold text-slate-600">
            <a href="#keunggulan" className="hover:text-blue-700 transition-colors whitespace-nowrap">
              {tr("Alur Belajar", "Workflow")}
            </a>
            <a href="#cek-sertifikat" className="hover:text-blue-700 transition-colors whitespace-nowrap">
              {tr("Cek Sertifikat", "Verify Certificate")}
            </a>
            <a href="#cakupan-tc" className="hover:text-blue-700 transition-colors whitespace-nowrap">
              {tr("Lokasi & Kontak", "Location & Contact")}
            </a>
            <a href="#faq" className="hover:text-blue-700 transition-colors whitespace-nowrap">
              {tr("Bantuan", "Help")}
            </a>
          </nav>

          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <LanguageSwitcher compact />
            <Link
              href={portalHref}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-semibold text-sm transition whitespace-nowrap"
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

      <main className="flex-1 w-full">
        {/* 2. BALANCED 12-COL HERO SHOWCASE */}
        <section className="pt-8 pb-6 sm:pt-10 sm:pb-8 lg:pt-12 lg:pb-8">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              {/* Left Hero Card */}
              <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/90 shadow-sm p-6 sm:p-8 lg:p-10 flex flex-col justify-between gap-7">
                <div className="space-y-4">
                  <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-xs font-bold uppercase tracking-wider text-slate-700">
                    <span className="w-2 h-2 rounded-full bg-blue-700" />
                    <span>{tr("Portal Pembelajaran Resmi", "Official Learning Portal")}</span>
                  </div>

                  <h1 className="text-3xl sm:text-4xl lg:text-[2.75rem] font-bold text-slate-900 tracking-tight leading-[1.14]">
                    {tr("Pelatihan & Sertifikasi", "Training & Certification")}{" "}
                    <span className="text-blue-700">MEGAVISION</span>
                  </h1>

                  <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-2xl">
                    {tr(
                      "Pelajari materi pelatihan terstruktur, ikuti kelas online, kerjakan evaluasi, dan cek keaslian sertifikat resmi Training Center dalam satu platform.",
                      "Study structured training modules, join live online classes, complete evaluations, and verify official Training Center certificates in one unified portal."
                    )}
                  </p>
                </div>

                <div className="space-y-6">
                  <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3">
                    <Link
                      href={portalHref}
                      className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-semibold text-sm sm:text-base transition whitespace-nowrap"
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
                      className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-sm sm:text-base transition whitespace-nowrap"
                    >
                      <QrCode className="w-4 h-4 shrink-0" />
                      <span>{tr("Kerjakan Kuis (Kode / QR)", "Join Quiz (Code / QR)")}</span>
                    </Link>

                    <a
                      href="#cek-sertifikat"
                      className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-300 font-semibold text-sm sm:text-base transition whitespace-nowrap"
                    >
                      <Award className="w-4 h-4 text-blue-700 shrink-0" />
                      <span>{tr("Cek Sertifikat", "Verify Certificate")}</span>
                    </a>
                  </div>

                  <div className="pt-5 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="space-y-0.5">
                      <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        {tr("Kurikulum", "Curriculum")}
                      </p>
                      <p className="text-sm font-semibold text-slate-900">
                        {tr("Materi Bertahap", "Sequential Modules")}
                      </p>
                    </div>
                    <div className="space-y-0.5">
                      <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        {tr("Sesi Live", "Live Session")}
                      </p>
                      <p className="text-sm font-semibold text-slate-900">
                        {tr("Kelas Online & Absen", "Online Class & Attendance")}
                      </p>
                    </div>
                    <div className="space-y-0.5">
                      <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        {tr("Validasi", "Verification")}
                      </p>
                      <p className="text-sm font-semibold text-slate-900">
                        {tr("Sertifikat QR Resmi", "Official QR Certificates")}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right Dark Contrast Capabilities Card (No Gradients) */}
              <div className="lg:col-span-5 bg-[#0F172A] text-white rounded-2xl border border-slate-800 shadow-sm overflow-hidden flex flex-col">
                <div className="h-1.5 w-full bg-blue-600 shrink-0" />
                <div className="p-6 sm:p-8 flex-1 flex flex-col justify-between gap-5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-widest text-blue-400">
                        Megaversity Workspace
                      </p>
                      <h2 className="text-lg font-bold text-white mt-0.5">
                        {tr("Ekosistem Training Center", "Training Center Ecosystem")}
                      </h2>
                    </div>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-800 text-[11px] font-semibold shrink-0">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                      {tr("Aktif", "Active")}
                    </span>
                  </div>

                  <div className="space-y-3">
                    <div className="rounded-xl bg-slate-900 border border-slate-800 p-4 flex items-start gap-3.5">
                      <div className="w-9 h-9 rounded-lg bg-blue-950 border border-blue-800/80 text-blue-400 flex items-center justify-center shrink-0">
                        <ShieldCheck className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-white">
                          {tr("Progres & Persetujuan Terkontrol", "Controlled Progression & Approval")}
                        </h3>
                        <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                          {tr(
                            "Materi dan assessment terkunci bertahap mengikuti aturan prasyarat serta otorisasi Head Admin.",
                            "Modules and assessments unlock sequentially under prerequisite rules and Head Admin authorization."
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="rounded-xl bg-slate-900 border border-slate-800 p-4 flex items-start gap-3.5">
                      <div className="w-9 h-9 rounded-lg bg-slate-800 border border-slate-700 text-emerald-400 flex items-center justify-center shrink-0">
                        <Video className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-white">
                          {tr("Kelas Online Local & Rekaman", "Local Online Class & Recording")}
                        </h3>
                        <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                          {tr(
                            "Dilengkapi pencatatan kehadiran otomatis, moderasi Host/Mod, serta unggahan audio & materi.",
                            "Built-in automatic attendance tracking, Host/Mod moderation, and structured training materials."
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="rounded-xl bg-slate-900 border border-slate-800 p-4 flex items-start gap-3.5">
                      <div className="w-9 h-9 rounded-lg bg-slate-800 border border-slate-700 text-amber-400 flex items-center justify-center shrink-0">
                        <Users className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-white">
                          {tr("Sertifikasi Peserta & Pemateri", "Trainee & Speaker Certification")}
                        </h3>
                        <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                          {tr(
                            "Nomor seri resmi terstruktur beserta halaman verifikasi publik berbasis QR Code.",
                            "Official structured serial registry backed by public QR Code verification."
                          )}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="pt-4 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <Link
                      href="/certifications/verify"
                      className="inline-flex items-center gap-1.5 font-semibold text-blue-400 hover:text-blue-300 transition-colors"
                    >
                      <FileBadge2 className="w-3.5 h-3.5" />
                      <span>{tr("Verifikasi Sertifikat Pemateri", "Speaker Cert Verification")}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                    <a
                      href="#cakupan-tc"
                      className="text-slate-400 hover:text-white transition-colors font-medium"
                    >
                      {tr("Lokasi TC Bandung", "Bandung TC Location")}
                    </a>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3. STRUCTURED 3-STEP WORKFLOW */}
        <section id="keunggulan" className="py-6 sm:py-8">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
              <div>
                <p className="text-xs font-bold uppercase tracking-widest text-blue-700">
                  {tr("Panduan Ringkas", "Quick Guide")}
                </p>
                <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 mt-0.5">
                  {tr("Cara Menggunakan", "How It Works")}
                </h2>
              </div>
              <p className="text-sm text-slate-600 max-w-md">
                {tr(
                  "Tiga langkah terstruktur untuk mengikuti program pelatihan hingga penerbitan sertifikat resmi.",
                  "Three structured steps from portal login through certified completion."
                )}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {steps.map((step) => (
                <div
                  key={step.num}
                  className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden flex flex-col"
                >
                  <div className={`h-1 w-full ${step.accentBar}`} />
                  <div className="p-6 sm:p-7 space-y-3.5 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center justify-center px-2.5 h-8 rounded-lg font-mono font-bold text-sm ${step.badgeCls}`}
                      >
                        {step.num}
                      </span>
                    </div>
                    <h3 className="text-lg font-bold text-slate-900">{step.title}</h3>
                    <p className="text-sm text-slate-600 leading-relaxed">{step.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 4. CERTIFICATE VERIFICATION */}
        <section id="cek-sertifikat" className="py-6 sm:py-8">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden grid grid-cols-1 lg:grid-cols-12">
              <div className="lg:col-span-5 bg-[#0F172A] text-white p-7 sm:p-9 flex flex-col justify-between gap-6">
                <div className="space-y-3">
                  <p className="text-xs font-bold uppercase tracking-widest text-blue-400">
                    {tr("Registri Resmi", "Official Registry")}
                  </p>
                  <h2 className="text-2xl sm:text-3xl font-bold text-white leading-tight">
                    {tr("Cek Keaslian Sertifikat", "Verify a Certificate")}
                  </h2>
                  <p className="text-sm text-slate-300 leading-relaxed">
                    {tr(
                      "Masukkan nomor seri yang tercetak pada sertifikat peserta maupun sertifikat pemateri untuk memastikan validitas dokumen secara real-time.",
                      "Enter the serial number printed on any trainee or speaker certificate to validate its status in real time."
                    )}
                  </p>
                </div>

                <div className="space-y-3">
                  <div className="rounded-xl bg-slate-900 border border-slate-800 p-4 space-y-2 text-xs">
                    <p className="font-semibold text-slate-300">
                      {tr("Format Nomor Didukung:", "Supported Serial Formats:")}
                    </p>
                    <div className="flex flex-wrap gap-2 font-mono text-[11px]">
                      <span className="px-2.5 py-1 rounded-md bg-slate-800 border border-slate-700 text-blue-300">
                        CERT/LMS/2026/0001
                      </span>
                      <span className="px-2.5 py-1 rounded-md bg-slate-800 border border-slate-700 text-emerald-300">
                        064/SER-TCD/11/2026
                      </span>
                    </div>
                  </div>
                  <Link
                    href="/certifications/verify"
                    className="inline-flex items-center gap-2 text-xs font-semibold text-blue-400 hover:text-blue-300 transition-colors"
                  >
                    <FileBadge2 className="w-4 h-4" />
                    <span>{tr("Buka Verifikasi Khusus Sertifikat Pemateri", "Open Speaker Certificate Verification Page")}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>

              <div className="lg:col-span-7 p-6 sm:p-9 bg-white flex flex-col justify-center space-y-5">
                <form onSubmit={handleVerifyCertificate} className="space-y-2.5">
                  <label
                    htmlFor="cert-serial-input"
                    className="block text-sm font-bold text-slate-800"
                  >
                    {tr("Nomor Sertifikat / Kode Verifikasi", "Certificate Number / Verification Code")}
                  </label>
                  <div className="flex flex-col sm:flex-row gap-3">
                    <div className="relative flex-1">
                      <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 w-5 h-5" />
                      <input
                        id="cert-serial-input"
                        type="text"
                        value={certInput}
                        onChange={(e) => setCertInput(e.target.value)}
                        placeholder="CERT/LMS/2026/0001 atau 064/SER-TCD/11/2026"
                        className="w-full pl-11 pr-4 py-3 rounded-xl bg-slate-50 focus:bg-white border border-slate-300 text-sm sm:text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:ring-2 focus:ring-blue-700/15 outline-none transition"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={certChecking}
                      className="px-6 py-3 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-semibold text-sm sm:text-base transition shrink-0 inline-flex items-center justify-center gap-2 disabled:opacity-70 whitespace-nowrap"
                    >
                      {certChecking ? (
                        <ActionLoading
                          inline
                          tone="dark"
                          label={tr("Memeriksa...", "Checking...")}
                        />
                      ) : (
                        <span>{tr("Cek Sekarang", "Verify")}</span>
                      )}
                    </button>
                  </div>
                  <p className="text-xs text-slate-500">
                    {tr(
                      "Mendukung verifikasi sertifikat kompetensi peserta dan sertifikat pemateri seri SER-TCD.",
                      "Supports verification for trainee competency certificates and SER-TCD speaker certificates."
                    )}
                  </p>
                </form>

                {certResult && (
                  <div>
                    {certResult.found && certResult.status === "valid" ? (
                      <div className="p-5 sm:p-6 rounded-xl bg-emerald-50 border border-emerald-200 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-200 pb-3">
                          <div className="flex items-center gap-2 text-emerald-800 font-bold text-base">
                            <CheckCircle2 className="w-5 h-5 shrink-0" />
                            <span>
                              {certResult.kind === "trainer"
                                ? tr("Sertifikat Pemateri Asli & Aktif", "Valid Speaker Certificate")
                                : tr("Sertifikat Asli & Aktif", "Valid Certificate")}
                            </span>
                          </div>
                          <span className="text-xs font-mono font-semibold bg-slate-900 text-white px-3 py-1 rounded-full">
                            {certResult.certNumber}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                          <div>
                            <span className="text-xs text-slate-600 block">
                              {certResult.kind === "trainer"
                                ? tr("Nama Pemateri", "Speaker Name")
                                : tr("Nama Penerima", "Recipient")}
                            </span>
                            <strong className="text-slate-900 text-base">
                              {certResult.holderName}
                            </strong>
                          </div>

                          {certResult.kind === "trainer" ? (
                            <div>
                              <span className="text-xs text-slate-600 block">
                                {tr("Penandatangan Resmi", "Authorized Signer")}
                              </span>
                              <strong className="text-emerald-800 text-base">
                                {certResult.signerName}
                              </strong>
                            </div>
                          ) : (
                            <div>
                              <span className="text-xs text-slate-600 block">
                                {tr("Nilai Akhir", "Final Score")}
                              </span>
                              <strong className="text-emerald-800 text-base tabular-nums">
                                {certResult.grade} / 100 ({tr("Lulus", "Passed")})
                              </strong>
                            </div>
                          )}

                          <div>
                            <span className="text-xs text-slate-600 block">
                              {certResult.kind === "trainer"
                                ? tr("Materi Disampaikan", "Material Delivered")
                                : tr("Program Pelatihan", "Program")}
                            </span>
                            <strong className="text-slate-900">{certResult.moduleName}</strong>
                            {certResult.programTitle && (
                              <span className="block text-xs text-slate-500 mt-0.5">
                                {certResult.programTitle}
                              </span>
                            )}
                          </div>

                          <div>
                            <span className="text-xs text-slate-600 block">
                              {certResult.kind === "trainer"
                                ? tr("Instansi / Organisasi", "Organization")
                                : tr("Perusahaan & System Operasi", "Company & Operations System")}
                            </span>
                            <strong className="text-slate-900">
                              {certResult.kind === "trainer"
                                ? certResult.company
                                : `${certResult.company} (${certResult.placement})`}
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
                          <strong>{certResult.holderName}</strong> ({certResult.moduleName}){" "}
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
          </div>
        </section>

        {/* 5. TRAINING CENTER LOCATION & CONTACT (BANDUNG) */}
        <section id="cakupan-tc" className="py-6 sm:py-8">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
              <div>
                <p className="text-xs font-bold uppercase tracking-widest text-blue-700">
                  {tr("Kantor Pusat Training Center", "Training Center Office")}
                </p>
                <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 mt-0.5">
                  {tr("Lokasi & Kontak Resmi", "Official Location & Contact")}
                </h2>
              </div>
              <p className="text-sm text-slate-600">
                {tr(
                  "Terpusat di Kota Bandung untuk koordinasi pelatihan, kelas tatap muka, dan bantuan akun.",
                  "Centrally operated in Bandung for training coordination, on-site classes, and account support."
                )}
              </p>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden grid grid-cols-1 lg:grid-cols-12">
              <div className="lg:col-span-5 p-6 sm:p-8 flex flex-col justify-between gap-6">
                <div className="space-y-4 min-w-0">
                  <div className="flex items-start gap-2.5 text-lg font-bold text-slate-900">
                    <div className="w-8 h-8 rounded-lg bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center shrink-0 mt-0.5">
                      <MapPin className="w-4 h-4" />
                    </div>
                    <span>{TRAINING_CENTER_LOCATION.city}</span>
                  </div>
                  <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                    {TRAINING_CENTER_LOCATION.address}
                  </p>
                  <div className="pt-2 border-t border-slate-100 flex flex-col gap-2.5 text-sm font-semibold text-slate-800">
                    <a
                      href={TRAINING_CENTER_LOCATION.whatsappHref}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-2.5 hover:text-emerald-700 transition-colors"
                    >
                      <Phone className="w-4 h-4 text-emerald-700 shrink-0" />
                      <span>WhatsApp: {TRAINING_CENTER_LOCATION.whatsappDisplay}</span>
                    </a>
                    <a
                      href={`mailto:${TRAINING_CENTER_LOCATION.email}`}
                      className="inline-flex items-center gap-2.5 hover:text-blue-700 transition-colors"
                    >
                      <Mail className="w-4 h-4 text-blue-700 shrink-0" />
                      <span>{TRAINING_CENTER_LOCATION.email}</span>
                    </a>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 pt-2">
                  <a
                    href={TRAINING_CENTER_LOCATION.mapsShortUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold transition whitespace-nowrap"
                  >
                    <MapPin className="w-4 h-4 shrink-0" />
                    <span>{tr("Buka Google Maps", "Open Google Maps")}</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0 opacity-85" />
                  </a>
                  <a
                    href={TRAINING_CENTER_LOCATION.whatsappHref}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition whitespace-nowrap"
                  >
                    <MessageSquare className="w-4 h-4 shrink-0" />
                    <span>{tr("Chat WhatsApp", "Chat WhatsApp")}</span>
                  </a>
                  <a
                    href={`mailto:${TRAINING_CENTER_LOCATION.email}`}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-300 text-sm font-semibold transition whitespace-nowrap"
                  >
                    <Mail className="w-4 h-4 text-blue-700 shrink-0" />
                    <span>{tr("Email", "Email")}</span>
                  </a>
                </div>
              </div>

              <div className="lg:col-span-7 border-t lg:border-t-0 lg:border-l border-slate-200 bg-slate-100 flex flex-col">
                <div className="w-full h-72 sm:h-80 lg:h-[360px] flex-1">
                  <iframe
                    title={tr(
                      "Peta Lokasi Kantor Training Center Megavision Bandung",
                      "Megavision Bandung Training Center Office Map"
                    )}
                    src={TRAINING_CENTER_LOCATION.mapsEmbedUrl}
                    className="w-full h-full border-0"
                    loading="lazy"
                    allowFullScreen
                    referrerPolicy="no-referrer-when-downgrade"
                  />
                </div>
                <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600">
                  <span className="truncate">
                    {tr("Pratinjau Peta:", "Map Preview:")}{" "}
                    <a
                      href={TRAINING_CENTER_LOCATION.mapsShortUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-blue-700 hover:underline font-medium"
                    >
                      {TRAINING_CENTER_LOCATION.mapsShortUrl}
                    </a>
                  </span>
                  <a
                    href={TRAINING_CENTER_LOCATION.mapsShortUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:text-blue-800 shrink-0"
                  >
                    <span>{tr("Lihat Rute Lebih Besar", "Open Full Map Directions")}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 6. STRUCTURED FAQ */}
        <section id="faq" className="pt-6 pb-12 sm:pt-8 sm:pb-14">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-6 sm:p-9 lg:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <div className="lg:col-span-4 space-y-4">
                <div className="space-y-2">
                  <p className="text-xs font-bold uppercase tracking-widest text-blue-700">
                    {tr("Pusat Bantuan", "Help Center")}
                  </p>
                  <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
                    {tr("Pertanyaan Umum", "Frequently Asked Questions")}
                  </h2>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    {tr(
                      "Panduan singkat seputar penggunaan LMS, verifikasi sertifikat, dan bantuan akun peserta.",
                      "Quick answers on using the LMS, verifying certificates, and account assistance."
                    )}
                  </p>
                </div>

                <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2 text-xs text-slate-600">
                  <p className="font-bold text-slate-800">
                    {tr("Butuh Bantuan Admin?", "Need Admin Assistance?")}
                  </p>
                  <p>
                    WhatsApp:{" "}
                    <a
                      href={TRAINING_CENTER_LOCATION.whatsappHref}
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold text-emerald-700 hover:underline"
                    >
                      {TRAINING_CENTER_LOCATION.whatsappDisplay}
                    </a>
                  </p>
                  <p>
                    Email:{" "}
                    <a
                      href={`mailto:${TRAINING_CENTER_LOCATION.email}`}
                      className="font-semibold text-blue-700 hover:underline"
                    >
                      {TRAINING_CENTER_LOCATION.email}
                    </a>
                  </p>
                </div>
              </div>

              <div className="lg:col-span-8 space-y-3">
                {faqs.map((faq, idx) => {
                  const isOpen = openFaqIdx === idx;
                  return (
                    <div
                      key={idx}
                      className={`rounded-xl border transition-colors overflow-hidden ${
                        isOpen
                          ? "bg-white border-blue-200 shadow-xs"
                          : "bg-slate-50 border-slate-200 hover:bg-white"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                        aria-expanded={isOpen}
                        className="w-full text-left px-5 py-4 flex items-center justify-between gap-4 font-semibold text-sm sm:text-base text-slate-900 hover:text-blue-700 transition-colors"
                      >
                        <span>{faq.q}</span>
                        <ChevronRight
                          className={`w-5 h-5 text-slate-400 transition-transform duration-200 shrink-0 ${
                            isOpen ? "rotate-90 text-blue-700" : ""
                          }`}
                        />
                      </button>
                      {isOpen && (
                        <div className="px-5 pb-4 pt-3 text-sm text-slate-600 leading-relaxed border-t border-slate-100 bg-white">
                          {faq.a}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* 7. GROUNDED DARK ARCHITECTURAL FOOTER */}
      <footer className="bg-[#0F172A] text-slate-300 border-t border-slate-800 py-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-sm">
          <div className="space-y-1">
            <div className="font-bold text-white">
              PT Megavision Nusantara — Training Center Bandung
            </div>
            <div className="text-xs sm:text-sm text-slate-400">
              WhatsApp: {TRAINING_CENTER_LOCATION.whatsappDisplay} • {TRAINING_CENTER_LOCATION.email}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-sm font-medium">
            <a href="#cek-sertifikat" className="text-slate-300 hover:text-white transition">
              {tr("Cek Sertifikat", "Verify Certificate")}
            </a>
            <Link href="/certifications/verify" className="text-slate-300 hover:text-white transition">
              {tr("Sertifikat Pemateri", "Speaker Certs")}
            </Link>
            <a href="#cakupan-tc" className="text-slate-300 hover:text-white transition">
              {tr("Lokasi & Kontak", "Location & Contact")}
            </a>
            <a
              href={TRAINING_CENTER_LOCATION.whatsappHref}
              target="_blank"
              rel="noreferrer"
              className="text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1.5 transition"
            >
              <MessageSquare className="w-4 h-4" />
              <span>{tr("Bantuan WhatsApp", "WhatsApp Help")}</span>
            </a>
          </div>
        </div>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-6 pt-5 border-t border-slate-800 text-xs text-slate-400">
          @{mounted ? new Date().getFullYear() : 2026} Training Center Megavision
        </div>
      </footer>
    </div>
  );
}
