"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  GraduationCap,
  Hourglass,
  Lock,
  Plus,
  Printer,
  RotateCcw,
  ShieldCheck,
  SquarePen,
  Trash2,
} from "lucide-react";
import { QrCodeSvg } from "@/components/QrCodeSvg";
import { useFeedback } from "@/context/FeedbackContext";
import { dispatchNavigationStart } from "@/components/LoadingIndicators";
import {
  buildTraineeModuleTranscript,
  formatCertificateSerial,
  getGradeLetterAndPredicate,
  QUIZ_CATEGORIES,
  QuizCategory,
  useLMS,
} from "@/context/LMSContext";

type DocumentFocusView = "all" | "certificate" | "raport" | "transcript";

export default function TraineeModuleDocumentDetailPage() {
  const params = useParams();
  const enrollmentIdParam = Number(params?.enrollmentId);

  const {
    currentUser,
    users,
    can,
    modules,
    materials,
    quizPackages,
    moduleWeights,
    moduleEnabledCategories,
    assessmentSubmissions,
    schedules,
    enrollments,
    getQuizPackagesForModule,
    getCompanyName,
    getPlacementName,
    getPositionName,
    getTrainingTitle,
    getUserName,
    updateEnrollmentQuizScore,
    updateTranscriptCategoryLabel,
    upsertManualTranscriptEntry,
    deleteManualTranscriptEntry,
  } = useLMS();
  const { notify } = useFeedback();

  const kepalaAdminSigner = useMemo(
    () =>
      users.find((u) => u.role === "kepala_admin" && u.isActive)?.fullName ||
      "Kepala Admin TC",
    [users]
  );

  const canManageTranscript = can("grade_manual") || can("simulate_transcript");

  const [docSection, setDocSection] = useState<DocumentFocusView>("all");
  const [showAddManualBox, setShowAddManualBox] = useState(false);
  const [manualTitle, setManualTitle] = useState("");
  const [manualCategory, setManualCategory] = useState<QuizCategory | "Manual Lainnya">("Tugas");
  const [manualWeight, setManualWeight] = useState<number>(20);
  const [manualScore, setManualScore] = useState<number>(85);
  const [manualNote, setManualNote] = useState("");
  const [editingRowKey, setEditingRowKey] = useState<string | null>(null);
  const [draftRowTitle, setDraftRowTitle] = useState("");
  const [draftRowScore, setDraftRowScore] = useState<number>(0);
  const [draftRowWeight, setDraftRowWeight] = useState<number>(0);
  const [draftRowNote, setDraftRowNote] = useState("");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const sec = new URLSearchParams(window.location.search).get("section");
    if (sec === "certificate" || sec === "raport" || sec === "transcript") {
      setDocSection(sec);
    }
  }, []);

  const targetEnrollment = useMemo(
    () => enrollments.find((e) => e.id === enrollmentIdParam) || null,
    [enrollments, enrollmentIdParam]
  );

  const isOwnedOrAllowed = useMemo(() => {
    if (!targetEnrollment) return false;
    if (currentUser.role !== "trainee") return true;
    return targetEnrollment.traineeId === currentUser.id;
  }, [targetEnrollment, currentUser]);

  const entry = useMemo(() => {
    if (!targetEnrollment || !isOwnedOrAllowed) return null;
    const summary = buildTraineeModuleTranscript({
      enrollments: [targetEnrollment],
      modules,
      materials,
      quizPackages,
      moduleWeights,
      moduleEnabledCategories,
      submissions: assessmentSubmissions,
      schedules,
    });
    return summary.workedEntries[0] || summary.unstartedEntries[0] || null;
  }, [
    targetEnrollment,
    isOwnedOrAllowed,
    modules,
    materials,
    quizPackages,
    moduleWeights,
    moduleEnabledCategories,
    assessmentSubmissions,
    schedules,
  ]);

  const showToast = (msg: string) => {
    notify({
      type: "success",
      title: "Transkrip Modul",
      message: msg,
      category: "Transkrip",
    });
  };

  if (!targetEnrollment || !isOwnedOrAllowed || !entry) {
    return (
      <div className="w-full max-w-none py-8">
        <div className="bg-white rounded-2xl p-8 border border-slate-200 shadow-sm text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center mx-auto">
            <GraduationCap className="w-6 h-6 text-slate-400" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-bold text-slate-900">
              Dokumen Transkrip Modul Tidak Ditemukan
            </h1>
            <p className="text-xs text-slate-500">
              Data modul peserta tidak tersedia atau bukan milik akun yang sedang aktif.
            </p>
          </div>
          <Link
            href="/trainee-portal?tab=grades"
            onClick={() => dispatchNavigationStart("/trainee-portal?tab=grades")}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Kembali ke Daftar Modul Transkrip</span>
          </Link>
        </div>
      </div>
    );
  }

  const enr = entry.enrollment;
  const mod = entry.module;
  const isRevoked = enr.certificateStatus === "revoked";
  const isCertEligible = Boolean(!isRevoked && entry.canPrintCertificate);
  const serialNumber = enr.certificateNumber || formatCertificateSerial(enr.id);
  const trainerName = getUserName(enr.trainerId);
  const companyName = getCompanyName(enr.companyId);
  const placementName = getPlacementName(enr.placementId);
  const positionName = getPositionName(enr.jobPositionId);
  const trainingTitle = getTrainingTitle(enr.trainingNameId);

  const activeItems = entry.evaluationRows.filter(
    (r) => r.rawWeight > 0 || r.kind === "manual"
  );
  const passedEvalCount = activeItems.filter((r) => r.score >= entry.passingGrade).length;

  const showCertificate = docSection === "all" || docSection === "certificate";
  const showRaport = docSection === "all" || docSection === "raport";
  const showTranscript = docSection === "all" || docSection === "transcript";

  return (
    <div className="space-y-6">
      {/* Top Back Bar & Hero Summary */}
      <div className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200/90 shadow-sm space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/trainee-portal?tab=grades"
            onClick={() => dispatchNavigationStart("/trainee-portal?tab=grades")}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Kembali ke Daftar Card Modul</span>
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            {isCertEligible ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-600 text-white text-xs font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Lulus &amp; E-Sertifikat Aktif</span>
              </span>
            ) : entry.eligibility.hasPendingReview ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-700 text-xs font-semibold">
                <Hourglass className="w-3.5 h-3.5" />
                <span>Menunggu Koreksi Trainer</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-700 text-xs font-medium">
                <Clock className="w-3.5 h-3.5" />
                <span>{enr.status} • Syarat Sertifikat Belum Lengkap</span>
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-t border-slate-100 pt-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                {mod?.moduleCode || `MOD-${enr.moduleId}`}
              </span>
              <span className="text-xs text-slate-500">
                {trainingTitle} • {enr.method} • {enr.hours} Jam
              </span>
            </div>
            <h1 className="text-lg sm:text-2xl font-bold text-slate-900 tracking-tight">
              {mod?.moduleTitle || `Modul #${enr.moduleId}`}
            </h1>
            <p className="text-xs text-slate-500">
              Peserta: <strong className="text-slate-800">{enr.fullName}</strong> • Instruktur:{" "}
              <strong className="text-slate-800">{trainerName}</strong> • Progres:{" "}
              <strong className="text-blue-600 tabular-nums">
                {entry.completedItemsCount}/{entry.totalItemsCount} ({entry.progressPercent}%)
              </strong>
            </p>
          </div>

          <div className="flex items-center gap-3 bg-slate-50 border border-slate-200/80 rounded-2xl p-3.5 shrink-0">
            <div className="text-right">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Nilai Akhir
              </div>
              <div className="text-2xl font-bold text-slate-900 tabular-nums leading-tight">
                {entry.finalGrade.toFixed(2)}
              </div>
              <div className="text-[11px] text-slate-500">KKM {entry.passingGrade}</div>
            </div>
            <div
              className={`px-3.5 py-2 rounded-xl border text-center ${
                entry.letter === "A"
                  ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                  : entry.letter === "B"
                    ? "bg-blue-50 border-blue-200 text-blue-700"
                    : entry.letter === "C"
                      ? "bg-amber-50 border-amber-200 text-amber-700"
                      : "bg-rose-50 border-rose-200 text-rose-700"
              }`}
            >
              <div className="text-lg font-extrabold leading-none">{entry.letter}</div>
              <div className="text-[10px] font-semibold mt-0.5">{entry.predicate}</div>
            </div>
          </div>
        </div>

        {/* Switcher Pills for Certificate / Raport / Transcript */}
        <div className="bg-slate-100/90 border border-slate-200/80 p-1 rounded-xl flex flex-wrap gap-1">
          {(
            [
              { id: "all", label: "Semua Isi Dokumen (3)", icon: GraduationCap },
              { id: "certificate", label: "Isi Sertifikat", icon: Award },
              { id: "raport", label: "Isi Raport", icon: FileText },
              { id: "transcript", label: "Transkrip Nilai", icon: BookOpen },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = docSection === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setDocSection(tab.id)}
                className={`flex-1 min-w-[130px] px-3 py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition ${
                  active
                    ? "bg-white text-blue-700 shadow-sm"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* SECTION 1: ISI E-SERTIFIKAT */}
      {showCertificate && (
        <section className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200/90 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center shrink-0">
                <Award className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Isi E-Sertifikat Kompetensi
                </h2>
                <p className="text-xs text-slate-500">
                  Sertifikat resmi terverifikasi jika seluruh materi, quiz, ujian, dan KKM telah terpenuhi.
                </p>
              </div>
            </div>

            {isCertEligible && (
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/?serial=${encodeURIComponent(serialNumber)}`}
                  target="_blank"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 text-blue-700 border border-slate-200 text-xs font-semibold transition"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Verifikasi Publik</span>
                </Link>
                <button
                  type="button"
                  onClick={() =>
                    window.open(`/print/certificate?enrollmentId=${enr.id}`, "_blank")
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-semibold transition"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Cetak Sertifikat / PDF</span>
                </button>
              </div>
            )}
          </div>

          {isRevoked ? (
            <div className="p-5 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-900 space-y-2">
              <div className="flex items-center gap-2 font-bold text-sm">
                <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
                <span>E-Sertifikat Telah Dicabut (Revoked)</span>
              </div>
              <p>
                Sertifikat <strong>{serialNumber}</strong> atas nama{" "}
                <strong>{enr.fullName}</strong> dicabut pada{" "}
                <span className="font-mono">{enr.certificateRevokedAt || "-"}</span>.
                Alasan: {enr.certificateRevokedReason || "Ditarik oleh Admin TC."}
              </p>
            </div>
          ) : isCertEligible ? (
            <div className="bg-slate-50/70 rounded-2xl border border-slate-200/80 p-3 sm:p-4">
              <div className="border-[5px] border-double border-blue-900 rounded-xl p-6 sm:p-10 relative text-center space-y-4 bg-gradient-to-b from-white via-blue-50/20 to-white overflow-hidden">
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-[0.03]">
                  <img
                    src="/logo.png"
                    alt="Watermark"
                    className="w-72 h-72 object-contain"
                  />
                </div>

                <div className="w-16 h-16 mx-auto flex items-center justify-center relative">
                  <img
                    src="/logo.png"
                    alt="MEGAVISION Training Center"
                    className="w-full h-full object-contain"
                  />
                </div>

                <div className="inline-flex items-center gap-2 px-4 py-1 rounded-full bg-blue-50 text-blue-900 text-[11px] font-bold uppercase tracking-widest border border-blue-200">
                  <ShieldCheck className="w-3.5 h-3.5 text-amber-500" />
                  MEGAVISION TRAINING CENTER • SERTIFIKAT KOMPETENSI RESMI
                </div>

                <div className="space-y-0.5">
                  <h3 className="text-2xl sm:text-3xl font-serif font-black text-slate-900 tracking-wider uppercase">
                    CERTIFICATE OF COMPLETION
                  </h3>
                  <p className="text-xs font-mono text-slate-500">
                    Nomor Seri Kredensial:{" "}
                    <strong className="text-slate-800">{serialNumber}</strong> • Terbit:{" "}
                    <span className="text-slate-700">
                      {enr.certificateIssuedAt || enr.enrolledAt}
                    </span>
                  </p>
                </div>

                <p className="text-xs text-slate-500 pt-1 font-serif italic">
                  Diberikan dengan bangga kepada:
                </p>

                <div className="text-2xl sm:text-3xl font-serif font-black text-blue-800 underline decoration-amber-400 underline-offset-8">
                  {enr.fullName}
                </div>
                <p className="text-xs text-slate-600 font-semibold tracking-wide">
                  {companyName}
                </p>

                <p className="text-xs sm:text-sm text-slate-700 w-full max-w-none pt-1 leading-relaxed">
                  Telah menyelesaikan seluruh modul materi wajib, lulus quiz, dan ujian
                  evaluasi pada modul:{" "}
                  <strong className="text-slate-900 font-bold">
                    {mod?.moduleTitle || "Sertifikasi Kompetensi Teknis 2026"}
                  </strong>{" "}
                  dengan nilai akhir{" "}
                  <strong className="text-slate-900 tabular-nums">
                    {entry.finalGrade.toFixed(2)}
                  </strong>{" "}
                  ({entry.letter}) dan predikat{" "}
                  <span className="text-emerald-700 font-bold">{entry.predicate}</span>.
                </p>

                <div className="inline-block px-6 py-2 rounded-full bg-emerald-600 text-white font-bold text-xs uppercase tracking-wide">
                  STATUS: LULUS TERVERIFIKASI • SKKNI 2026
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 pt-5 w-full max-w-none text-xs text-slate-700 border-t border-slate-200 items-end">
                  <div>
                    <div className="h-10 flex items-center justify-center">
                      <div className="font-serif italic text-sm text-blue-900 font-bold border-b border-slate-300 px-3 pb-0.5">
                        {kepalaAdminSigner}
                      </div>
                    </div>
                    <div className="font-bold text-slate-900 mt-1">
                      {kepalaAdminSigner}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      Kepala Admin LMS &amp; TC
                    </div>
                  </div>

                  <div className="flex flex-col items-center justify-center">
                    <div className="w-16 h-16 p-1 bg-white border border-slate-200 rounded-lg flex items-center justify-center">
                      <QrCodeSvg
                        value={
                          typeof window !== "undefined"
                            ? `${window.location.origin}/?serial=${encodeURIComponent(serialNumber)}`
                            : serialNumber
                        }
                        size={56}
                      />
                    </div>
                    <span className="text-[9px] font-mono text-slate-500 mt-1 uppercase">
                      {serialNumber}
                    </span>
                  </div>

                  <div>
                    <div className="h-10 flex items-center justify-center">
                      <div className="font-serif italic text-sm text-blue-900 font-bold border-b border-slate-300 px-3 pb-0.5">
                        {trainerName}
                      </div>
                    </div>
                    <div className="font-bold text-slate-900 mt-1">{trainerName}</div>
                    <div className="text-[10px] text-slate-500">
                      Certified Lead Trainer
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="p-5 sm:p-6 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-white border border-amber-200 flex items-center justify-center shrink-0">
                    <Lock className="w-5 h-5 text-amber-600" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      E-Sertifikat Belum Terbuka (Syarat Belum Terpenuhi)
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                      Sertifikat akan otomatis muncul di halaman ini setelah seluruh materi modul selesai, quiz &amp; ujian lulus, dan nilai memenuhi KKM {entry.passingGrade}.
                    </p>
                  </div>
                </div>
                <Link
                  href="/trainee-portal?tab=learn"
                  onClick={() => dispatchNavigationStart("/trainee-portal?tab=learn")}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shrink-0 transition"
                >
                  <span>Lanjutkan Materi &amp; Quiz</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {entry.eligibility.requirements.map((req) => (
                  <div
                    key={req.key}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white border border-slate-200/80 text-xs"
                  >
                    <span
                      className={`inline-flex items-center gap-1.5 font-medium ${
                        req.met ? "text-emerald-700" : "text-amber-700"
                      }`}
                    >
                      {req.met ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <Clock className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>{req.label}</span>
                    </span>
                    <span className="text-[11px] text-slate-500 text-right shrink-0">
                      {req.detail}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* SECTION 2: ISI RAPORT NILAI */}
      {showRaport && (
        <section className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200/90 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Isi Raport Hasil Evaluasi Kompetensi
                </h2>
                <p className="text-xs text-slate-500">
                  Ringkasan rapor resmi peserta lengkap dengan identitas unit, yudisium, dan tanda tangan pengesahan.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                window.open(`/print/raport?enrollmentId=${enr.id}`, "_blank")
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Cetak Raport / PDF</span>
            </button>
          </div>

          {/* Official Raport Card */}
          <div className="rounded-2xl border border-slate-200 p-5 sm:p-7 space-y-5 bg-white">
            {/* Kop Raport */}
            <div className="border-b-2 border-slate-200 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3.5">
                <img
                  src="/logo.png"
                  alt="MEGAVISION Logo"
                  className="w-12 h-12 object-contain shrink-0"
                />
                <div>
                  <div className="font-bold text-base text-slate-900 leading-tight">
                    PT MEGAVISION NUSANTARA
                  </div>
                  <div className="text-[11px] font-bold text-blue-700 uppercase tracking-wider">
                    MEGAVISION TRAINING CENTER INDONESIA
                  </div>
                </div>
              </div>
              <div className="sm:text-right">
                <span className="inline-block px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold uppercase tracking-wider">
                  RAPORT RESMI LMS
                </span>
                <div className="font-mono text-xs font-semibold text-slate-600 mt-1">
                  No. Reg: REG/TC-MV/2026/{String(enr.id).padStart(4, "0")}
                </div>
              </div>
            </div>

            {/* Identitas Peserta */}
            <div className="bg-slate-50 rounded-xl p-4 border border-slate-200/80 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="space-y-1.5">
                <div className="flex justify-between border-b border-slate-200/70 pb-1">
                  <span className="text-slate-500">Nama Lengkap Trainee:</span>
                  <strong className="text-slate-900">{enr.fullName}</strong>
                </div>
                <div className="flex justify-between border-b border-slate-200/70 pb-1">
                  <span className="text-slate-500">Jabatan / Posisi:</span>
                  <strong className="text-slate-900">{positionName}</strong>
                </div>
                <div className="flex justify-between border-b border-slate-200/70 pb-1">
                  <span className="text-slate-500">System Operasi:</span>
                  <strong className="text-slate-900">{placementName}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Perusahaan Mitra:</span>
                  <strong className="text-slate-900">{companyName}</strong>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between border-b border-slate-200/70 pb-1">
                  <span className="text-slate-500">Kode Modul:</span>
                  <strong className="font-mono text-blue-700">
                    {mod?.moduleCode || "-"}
                  </strong>
                </div>
                <div className="flex justify-between border-b border-slate-200/70 pb-1">
                  <span className="text-slate-500">Metode &amp; Durasi:</span>
                  <strong className="text-slate-900">
                    {enr.method} • {enr.hours} Jam
                  </strong>
                </div>
                <div className="flex justify-between border-b border-slate-200/70 pb-1">
                  <span className="text-slate-500">Standar KKM:</span>
                  <strong className="text-emerald-700">≥ {entry.passingGrade}.00</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Tanggal Terdaftar:</span>
                  <strong className="text-slate-900">{enr.enrolledAt}</strong>
                </div>
              </div>
            </div>

            {/* Yudisium KPIs */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-center text-xs">
              <div className="p-3 rounded-xl bg-blue-50 border border-blue-200">
                <div className="text-[10px] font-bold uppercase text-blue-700">
                  Nilai Akhir
                </div>
                <div className="text-xl font-bold text-blue-900 font-mono mt-0.5">
                  {entry.finalGrade.toFixed(2)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                <div className="text-[10px] font-bold uppercase text-amber-800">
                  Huruf &amp; Predikat
                </div>
                <div className="text-xl font-bold text-amber-900 font-mono mt-0.5">
                  {entry.letter}
                </div>
                <div className="text-[10px] font-semibold text-amber-700 truncate">
                  {entry.predicate}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                <div className="text-[10px] font-bold uppercase text-emerald-800">
                  Status Yudisium
                </div>
                <div className="text-sm font-bold text-emerald-800 mt-1">
                  {enr.isPassed ? "LULUS KOMPETEN" : "BELUM KOMPETEN"}
                </div>
                <div className="text-[10px] text-emerald-700">
                  {passedEvalCount}/{activeItems.length} Komponen Lulus
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-100 border border-slate-200">
                <div className="text-[10px] font-bold uppercase text-slate-600">
                  Status Modul
                </div>
                <div className="text-sm font-bold text-slate-900 mt-1">
                  {enr.status}
                </div>
                <div className="text-[10px] text-slate-500">{enr.hours} Jam</div>
              </div>
            </div>

            {/* Ringkasan Tabel Komponen Raport */}
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <th className="py-2.5 px-3 text-center w-10">No</th>
                    <th className="py-2.5 px-3">Komponen &amp; Judul Quiz / Tugas</th>
                    <th className="py-2.5 px-3 text-center">Bobot</th>
                    <th className="py-2.5 px-3 text-center">Nilai</th>
                    <th className="py-2.5 px-3 text-center">Kontribusi</th>
                    <th className="py-2.5 px-3 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {entry.evaluationRows.map((row, idx) => {
                    const inactive = row.rawWeight === 0 && row.kind !== "manual";
                    const passed = inactive || row.score >= entry.passingGrade;
                    return (
                      <tr key={row.rowKey}>
                        <td className="py-2.5 px-3 text-center text-slate-500 font-semibold">
                          {idx + 1}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-900">
                            {row.displayTitle}
                          </div>
                          {row.displayTitle !== row.categoryLabel && (
                            <div className="text-[10px] text-slate-500">
                              {row.kind === "manual"
                                ? `Manual • ${row.categoryLabel}`
                                : `Kategori: ${row.categoryLabel}`}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono">
                          {row.effectiveWeightPct}%
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-900">
                          {row.isPendingReview ? "Menunggu" : row.score}
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono font-semibold text-blue-700">
                          {row.contribution.toFixed(2)}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              inactive
                                ? "bg-slate-100 text-slate-500"
                                : passed
                                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                  : "bg-rose-50 text-rose-700 border border-rose-200"
                            }`}
                          >
                            {inactive ? "NONAKTIF" : passed ? "LULUS" : "REMEDIAL"}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pengesahan & Catatan */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100 text-xs">
              <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200/80 space-y-1">
                <div className="font-bold text-blue-800">
                  Catatan Evaluasi Instruktur:
                </div>
                <p className="text-slate-700 italic leading-relaxed">
                  &ldquo;
                  {enr.trainerFeedback ||
                    "Peserta mengikuti evaluasi sesuai standar kompetensi Megavision Training Center."}
                  &rdquo;
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3 text-center bg-slate-50 p-3.5 rounded-xl border border-slate-200/80">
                <div>
                  <div className="text-[10px] text-slate-500">Instruktur Utama</div>
                  <div className="font-serif italic text-sm text-blue-900 font-bold my-2">
                    {trainerName}
                  </div>
                  <div className="font-semibold text-slate-900 text-[11px] truncate">
                    {trainerName}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">Kepala TC</div>
                  <div className="font-serif italic text-sm text-blue-900 font-bold my-2">
                    {kepalaAdminSigner}
                  </div>
                  <div className="font-semibold text-slate-900 text-[11px] truncate">
                    {kepalaAdminSigner}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* SECTION 3: TRANSKRIP NILAI RINCI & VALIDASI */}
      {showTranscript && (
        <section className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200/90 shadow-sm space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
                <BookOpen className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Transkrip Nilai Rinci &amp; Komponen Evaluasi
                </h2>
                <p className="text-xs text-slate-500">
                  Rincian bobot kategori quiz/tugas, judul kustom, nilai manual, ujian akhir, dan validasi kelulusan.
                </p>
              </div>
            </div>

            {canManageTranscript && (
              <button
                type="button"
                onClick={() => {
                  setShowAddManualBox((v) => !v);
                  setEditingRowKey(null);
                }}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition shrink-0 ${
                  showAddManualBox
                    ? "bg-blue-600 text-white border-blue-600"
                    : "bg-blue-50 hover:bg-blue-100 text-blue-700 border-blue-200"
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah Nilai Manual</span>
              </button>
            )}
          </div>

          {canManageTranscript && showAddManualBox && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const res = upsertManualTranscriptEntry(enr.id, {
                  title: manualTitle,
                  category: manualCategory,
                  weight: manualWeight,
                  score: manualScore,
                  note: manualNote,
                });
                if (!res.ok) {
                  notify({
                    type: "error",
                    title: "Gagal Menambah Nilai Manual",
                    message: res.error || "Periksa kembali isian form.",
                    category: "Transkrip",
                  });
                  return;
                }
                setManualTitle("");
                setManualNote("");
                setShowAddManualBox(false);
                showToast("Item nilai manual berhasil ditambahkan ke transkrip.");
              }}
              className="p-4 rounded-xl bg-blue-50/60 border border-blue-200 space-y-3 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-900">
                  Tambah Nilai Manual / Penilaian Tambahan
                </span>
                <span className="text-[11px] text-slate-500">
                  Langsung tersinkron ke Transkrip &amp; Raport Nilai
                </span>
              </div>

              {(() => {
                const modPkgs = getQuizPackagesForModule(enr.moduleId);
                if (modPkgs.length === 0) return null;
                return (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-600 font-medium">
                      Pilih cepat judul modul:
                    </span>
                    {modPkgs.map((pkg) => (
                      <button
                        key={pkg.id}
                        type="button"
                        onClick={() => {
                          setManualTitle(pkg.title);
                          setManualCategory(pkg.category);
                        }}
                        className="px-2.5 py-1 rounded-full bg-white hover:bg-blue-100 border border-blue-200 text-[11px] font-medium text-blue-700 transition"
                      >
                        {pkg.title}
                      </button>
                    ))}
                  </div>
                );
              })()}

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <div className="sm:col-span-5">
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Judul Quiz / Tugas / Penilaian *
                  </label>
                  <input
                    type="text"
                    value={manualTitle}
                    onChange={(e) => setManualTitle(e.target.value)}
                    placeholder="Misal: Praktik Lapangan Splicing"
                    required
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium outline-none focus:border-blue-500"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Kategori
                  </label>
                  <select
                    value={manualCategory}
                    onChange={(e) =>
                      setManualCategory(
                        e.target.value as QuizCategory | "Manual Lainnya"
                      )
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium outline-none focus:border-blue-500"
                  >
                    {QUIZ_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                    <option value="Manual Lainnya">Manual Lainnya</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Bobot (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={manualWeight}
                    onChange={(e) => setManualWeight(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-center outline-none focus:border-blue-500"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Nilai (0–100)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={manualScore}
                    onChange={(e) => setManualScore(Number(e.target.value))}
                    required
                    className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-bold text-center outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                <input
                  type="text"
                  value={manualNote}
                  onChange={(e) => setManualNote(e.target.value)}
                  placeholder="Catatan evaluasi (opsional)..."
                  className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500"
                />
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowAddManualBox(false)}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold"
                  >
                    Simpan Nilai Manual
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Detailed Evaluation Matrix */}
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold text-xs">
                  <th className="py-3 px-4">Komponen &amp; Judul Quiz / Tugas</th>
                  <th className="py-3 px-4 text-center">Status di Modul</th>
                  <th className="py-3 px-4 text-center">Bobot</th>
                  <th className="py-3 px-4 text-center">Skor</th>
                  <th className="py-3 px-4 text-center">Kontribusi</th>
                  {canManageTranscript && (
                    <th className="py-3 px-4 text-right">Customize</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {entry.evaluationRows.map((row) => {
                  const isEditingThisRow = editingRowKey === row.rowKey;
                  const isManual = row.kind === "manual";
                  return (
                    <tr key={row.rowKey} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 min-w-[230px]">
                        {isEditingThisRow ? (
                          <div className="space-y-2">
                            <input
                              type="text"
                              value={draftRowTitle}
                              onChange={(e) => setDraftRowTitle(e.target.value)}
                              placeholder={`Judul kustom untuk ${row.categoryLabel}...`}
                              className="w-full rounded-xl border border-blue-300 bg-white px-2.5 py-1.5 text-xs font-semibold outline-none focus:ring-2 focus:ring-blue-500/20"
                            />
                            {!isManual && row.packageTitles.length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                {row.packageTitles.map((pt) => (
                                  <button
                                    key={pt}
                                    type="button"
                                    onClick={() => setDraftRowTitle(pt)}
                                    className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 hover:bg-blue-50 text-slate-700 border border-slate-200"
                                  >
                                    Pakai: {pt}
                                  </button>
                                ))}
                                <button
                                  type="button"
                                  onClick={() => setDraftRowTitle("")}
                                  className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
                                >
                                  <RotateCcw className="w-2.5 h-2.5" />
                                  Reset Default
                                </button>
                              </div>
                            )}
                            {isManual && (
                              <input
                                type="text"
                                value={draftRowNote}
                                onChange={(e) => setDraftRowNote(e.target.value)}
                                placeholder="Catatan penilaian..."
                                className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-[11px] outline-none"
                              />
                            )}
                          </div>
                        ) : (
                          <div>
                            <div className="font-semibold text-slate-900">
                              {row.displayTitle}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 mt-1">
                              <span
                                className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${
                                  isManual
                                    ? "bg-purple-50 text-purple-700 border-purple-200"
                                    : "bg-slate-100 text-slate-600 border-slate-200"
                                }`}
                              >
                                {isManual
                                  ? `Manual • ${row.categoryLabel}`
                                  : row.categoryLabel}
                              </span>
                              {row.isCustomTitle && !isManual && (
                                <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                                  Judul Kustom
                                </span>
                              )}
                              {row.isPendingReview && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                                  <Hourglass className="w-2.5 h-2.5" />
                                  Menunggu Koreksi Trainer
                                </span>
                              )}
                            </div>
                            {row.manualEntry?.note && (
                              <div className="text-[11px] text-slate-500 mt-1">
                                Catatan: {row.manualEntry.note}
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 text-center">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
                            isManual
                              ? "bg-purple-50 border-purple-200 text-purple-700"
                              : row.isActiveInModule
                                ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                                : "bg-slate-100 border-slate-200 text-slate-500"
                          }`}
                        >
                          {isManual
                            ? "Tambahan Manual"
                            : row.isActiveInModule
                              ? "Aktif"
                              : "Nonaktif"}
                        </span>
                      </td>

                      <td className="py-3 px-4 text-center font-medium tabular-nums">
                        {isEditingThisRow && isManual ? (
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={draftRowWeight}
                            onChange={(e) => setDraftRowWeight(Number(e.target.value))}
                            className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-xs font-bold text-center"
                          />
                        ) : (
                          <span>
                            {row.effectiveWeightPct}%
                            {row.rawWeight !== row.effectiveWeightPct && (
                              <span className="block text-[10px] text-slate-400">
                                (dasar {row.rawWeight}%)
                              </span>
                            )}
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-center font-bold text-slate-900 tabular-nums">
                        {isEditingThisRow ? (
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={draftRowScore}
                            onChange={(e) => setDraftRowScore(Number(e.target.value))}
                            className="w-16 rounded-lg border border-blue-300 px-2 py-1 text-xs font-bold text-center"
                          />
                        ) : row.isPendingReview ? (
                          "Menunggu"
                        ) : (
                          row.score
                        )}
                      </td>

                      <td className="py-3 px-4 text-center text-blue-600 font-semibold tabular-nums">
                        {row.contribution.toFixed(2)}
                      </td>

                      {canManageTranscript && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {isEditingThisRow ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  if (isManual && row.manualEntry) {
                                    upsertManualTranscriptEntry(enr.id, {
                                      id: row.manualEntry.id,
                                      title: draftRowTitle || row.displayTitle,
                                      category: row.manualEntry.category,
                                      weight: draftRowWeight,
                                      score: draftRowScore,
                                      note: draftRowNote,
                                    });
                                    showToast("Nilai manual diperbarui.");
                                  } else if (!isManual) {
                                    updateTranscriptCategoryLabel(
                                      enr.moduleId,
                                      row.category as QuizCategory,
                                      draftRowTitle,
                                      enr.id
                                    );
                                    updateEnrollmentQuizScore(
                                      enr.id,
                                      row.category as QuizCategory,
                                      draftRowScore
                                    );
                                    showToast(
                                      `Judul & nilai ${row.categoryLabel} diperbarui.`
                                    );
                                  }
                                  setEditingRowKey(null);
                                }}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold"
                              >
                                Simpan
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingRowKey(null)}
                                className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-slate-600 text-[11px]"
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingRowKey(row.rowKey);
                                  setDraftRowTitle(row.displayTitle);
                                  setDraftRowScore(row.score);
                                  setDraftRowWeight(row.rawWeight);
                                  setDraftRowNote(row.manualEntry?.note || "");
                                }}
                                className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-blue-50 text-slate-600 hover:text-blue-600 transition"
                                title="Customize judul / ubah nilai manual"
                              >
                                <SquarePen className="w-3.5 h-3.5" />
                              </button>
                              {isManual && row.manualEntry && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    deleteManualTranscriptEntry(
                                      enr.id,
                                      row.manualEntry!.id
                                    );
                                    showToast("Item nilai manual dihapus.");
                                  }}
                                  className="p-1.5 rounded-lg border border-slate-200 bg-rose-50 hover:bg-rose-100 text-rose-600 transition"
                                  title="Hapus nilai manual"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 border-t border-slate-200 font-bold">
                  <td colSpan={3} className="py-3 px-4 text-right text-xs text-slate-700">
                    Nilai Akhir Tertimbang (KKM {entry.passingGrade}):
                  </td>
                  <td className="py-3 px-4 text-center text-base text-blue-600 tabular-nums">
                    {entry.finalGrade.toFixed(2)}
                  </td>
                  <td
                    colSpan={canManageTranscript ? 2 : 1}
                    className="py-3 px-4 text-center"
                  >
                    <span
                      className={`inline-block px-3 py-1 rounded-full text-[11px] font-semibold border ${
                        isCertEligible
                          ? "bg-emerald-600 border-emerald-600 text-white"
                          : "bg-amber-50 border-amber-200 text-amber-700"
                      }`}
                    >
                      {isCertEligible
                        ? "Lulus & Bersertifikat"
                        : `${enr.status} (${enr.isPassed ? "Lulus Nilai" : "Belum Lulus"})`}
                    </span>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {enr.finalExamScore !== undefined && (
            <div className="p-4 rounded-xl bg-slate-900 text-white text-xs flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-medium text-amber-400">
                  Hasil Ujian Akhir Modul
                </div>
                <div className="font-bold text-sm mt-0.5">
                  {enr.finalExamTitle || "Ujian Akhir Modul"}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-lg font-bold tabular-nums">
                  {enr.finalExamScore} / 100
                </span>
                <span
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold ${
                    enr.finalExamPassed
                      ? "bg-emerald-600 text-white"
                      : "bg-rose-600 text-white"
                  }`}
                >
                  {enr.finalExamPassed ? "Lulus Ujian" : "Belum Lulus"}
                </span>
              </div>
            </div>
          )}

          {/* Checklist Syarat Kelulusan */}
          {entry.eligibility.requirements.length > 0 && (
            <div className="pt-2 border-t border-slate-100 space-y-2.5">
              <div className="text-xs font-semibold text-slate-700">
                Validasi Kelulusan &amp; E-Sertifikat Modul Ini
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {entry.eligibility.requirements.map((req) => (
                  <div
                    key={req.key}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50/80 border border-slate-200/80 text-xs"
                  >
                    <span
                      className={`inline-flex items-center gap-1.5 font-medium ${
                        req.met ? "text-emerald-700" : "text-amber-700"
                      }`}
                    >
                      {req.met ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <Clock className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>{req.label}</span>
                    </span>
                    <span className="text-[11px] text-slate-500 text-right shrink-0">
                      {req.detail}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
