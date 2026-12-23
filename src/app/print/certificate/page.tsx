"use client";

import {
  AlertTriangle,
  BadgeCheck,
  Lock,
  Printer,
  ShieldCheck,
  X,
} from "lucide-react";
import { QrCodeSvg } from "@/components/QrCodeSvg";

import React, { Suspense, useMemo } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  useLMS,
  formatCertificateSerial,
  getGradeLetterAndPredicate,
} from "@/context/LMSContext";
import { PageLoadingView } from "@/components/PageLoadingView";

function CertificatePrintContent() {
  const searchParams = useSearchParams();
  const enrollmentIdParam = Number(searchParams.get("enrollmentId") || 0);
  const userIdParam = searchParams.get("userId") || "";
  const serialParam = (searchParams.get("serial") || "").trim();
  const nameParam = (searchParams.get("name") || "").trim();

  const {
    isStoreHydrated,
    isAuthenticated,
    currentUser,
    users,
    enrollments,
    modules,
    evaluateEnrollmentEligibility,
    getCompanyName,
    getUserName,
  } = useLMS();

  const kepalaAdminSigner = useMemo(
    () =>
      users.find((u) => u.role === "kepala_admin" && u.isActive)?.fullName ||
      "Kepala Admin TC",
    [users]
  );

  const enrollment = useMemo(() => {
    if (enrollmentIdParam > 0) {
      return enrollments.find((e) => e.id === enrollmentIdParam) || null;
    }
    if (serialParam) {
      const bySerial = enrollments.find(
        (e) =>
          e.certificateNumber &&
          e.certificateNumber.toUpperCase() === serialParam.toUpperCase()
      );
      if (bySerial) return bySerial;
    }
    if (userIdParam) {
      return enrollments.find((e) => e.traineeId === userIdParam) || null;
    }
    if (nameParam && currentUser.role !== "trainee") {
      const byName = enrollments.find(
        (e) => e.fullName.toLowerCase() === nameParam.toLowerCase()
      );
      if (byName) return byName;
    }
    return (
      enrollments.find((e) => e.traineeId === currentUser.id) ||
      (currentUser.role !== "trainee" ? enrollments[0] : null) ||
      null
    );
  }, [enrollmentIdParam, serialParam, userIdParam, nameParam, enrollments, currentUser]);

  if (!isStoreHydrated) {
    return (
      <PageLoadingView
        variant="print"
        fullScreen
        title="Menyiapkan Dokumen E-Sertifikat Resmi..."
        subtitle="Memverifikasi kelulusan peserta dari Unified Store LMS..."
      />
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl p-8 max-w-md w-full text-center border border-slate-200 shadow-lg space-y-4">
          <Lock className="w-10 h-10 text-amber-500 mx-auto" />
          <h1 className="text-lg font-black text-slate-900">Sesi Login Diperlukan</h1>
          <p className="text-xs text-slate-600">
            Silakan masuk ke Portal LMS untuk mengakses dokumen cetak E-Sertifikat resmi.
          </p>
          <Link
            href="/login"
            className="inline-block px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
          >
            Masuk ke Portal LMS
          </Link>
        </div>
      </div>
    );
  }

  if (!enrollment) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl p-8 max-w-md w-full text-center border border-slate-200 shadow-lg space-y-4">
          <Lock className="w-10 h-10 text-slate-400 mx-auto" />
          <h1 className="text-lg font-black text-slate-900">Data Peserta Tidak Ditemukan</h1>
          <p className="text-xs text-slate-500">
            Enrollment peserta tidak ditemukan dalam sistem LMS.
          </p>
          <button
            onClick={() => window.close()}
            className="px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold"
          >
            Tutup Jendela
          </button>
        </div>
      </div>
    );
  }

  if (currentUser.role === "trainee" && enrollment.traineeId !== currentUser.id) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl p-8 max-w-md w-full text-center border border-rose-200 shadow-lg space-y-4">
          <Lock className="w-10 h-10 text-rose-500 mx-auto" />
          <h1 className="text-lg font-black text-slate-900">Akses Ditolak (403)</h1>
          <p className="text-xs text-slate-600">
            Akun Trainee hanya berwenang mencetak E-Sertifikat atas namanya sendiri.
          </p>
          <Link
            href="/trainee-portal"
            className="inline-block px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold"
          >
            Kembali ke Portal Trainee
          </Link>
        </div>
      </div>
    );
  }

  const mod = modules.find((m) => m.id === enrollment.moduleId);
  const eligibility = evaluateEnrollmentEligibility(enrollment.id);
  const isRevoked = enrollment.certificateStatus === "revoked";
  const isEligible = Boolean(!isRevoked && eligibility?.isEligibleForCertificate);

  if (isRevoked) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl p-8 max-w-md w-full text-center border border-rose-200 shadow-lg space-y-4">
          <AlertTriangle className="w-10 h-10 text-rose-600 mx-auto" />
          <h1 className="text-lg font-black text-rose-800">
            E-Sertifikat Telah Dicabut (Revoked)
          </h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            Sertifikat <strong>{enrollment.certificateNumber}</strong> atas nama{" "}
            <strong>{enrollment.fullName}</strong> berstatus <strong>REVOKED</strong> pada{" "}
            <span className="font-mono">{enrollment.certificateRevokedAt || "-"}</span>.
            <br />
            Alasan: {enrollment.certificateRevokedReason || "Ditarik oleh Admin TC."}
          </p>
          <button
            onClick={() => window.close()}
            className="px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold"
          >
            Tutup Jendela
          </button>
        </div>
      </div>
    );
  }

  if (!isEligible) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl p-8 max-w-lg w-full text-center border border-amber-200 shadow-lg space-y-4">
          <Lock className="w-10 h-10 text-amber-500 mx-auto" />
          <h1 className="text-lg font-black text-slate-900">
            E-Sertifikat Belum Dapat Diterbitkan
          </h1>
          <p className="text-xs text-slate-600 leading-relaxed">
            Peserta <strong>{enrollment.fullName}</strong> belum memenuhi seluruh syarat kelulusan aktual untuk modul{" "}
            <strong>{mod?.moduleTitle || "Pelatihan"}</strong>.
          </p>
          {eligibility && (
            <div className="text-left bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-1.5 text-xs">
              {eligibility.requirements.map((req) => (
                <div key={req.key} className="flex items-start justify-between gap-2">
                  <span className={req.met ? "text-emerald-700 font-semibold" : "text-rose-700 font-bold"}>
                    {req.met ? "✓" : "✕"} {req.label}
                  </span>
                  <span className="text-slate-500 text-right">{req.detail}</span>
                </div>
              ))}
            </div>
          )}
          <button
            onClick={() => window.close()}
            className="px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold"
          >
            Tutup Jendela
          </button>
        </div>
      </div>
    );
  }

  const { predicate } = getGradeLetterAndPredicate(enrollment.finalGrade);

  const serialNumber =
    enrollment.certificateNumber || formatCertificateSerial(enrollment.id);
  const courseTitle = mod?.moduleTitle || "Sertifikasi Kompetensi Teknis 2026";
  const trainerName = getUserName(enrollment.trainerId);
  const companyName = getCompanyName(enrollment.companyId);

  return (
    <div className="min-h-screen bg-slate-100 py-6 px-4 print:bg-white print:p-0 print:m-0">
      {/* ACTION BAR ATAS (PRINT: HIDDEN) */}
      <div className="no-print max-w-5xl mx-auto mb-6 bg-slate-900 text-white rounded-2xl p-4 shadow-lg flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center font-bold text-sm shadow-sm">
            <BadgeCheck />
          </div>
          <div>
            <div className="text-sm font-black tracking-wide text-white">
              Pratinjau E-Sertifikat Resmi (Print Mode)
            </div>
            <div className="text-xs text-slate-300">
              Format cetak A4 Landscape. Data diambil langsung dari status kelulusan peserta.
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => window.print()}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs shadow-md transition cursor-pointer"
          >
            <Printer />
            <span>Cetak Sertifikat / Simpan PDF</span>
          </button>
          <button
            onClick={() => window.close()}
            className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs border border-slate-700 transition cursor-pointer"
          >
            <X />
            <span>Tutup Jendela</span>
          </button>
        </div>
      </div>

      {/* DOKUMEN UTAMA SERTIFIKAT */}
      <div className="max-w-5xl mx-auto bg-white rounded-2xl border border-slate-200/90 p-3 sm:p-4 shadow-xl print:rounded-2xl print:border-none print:shadow-none print:p-0 print:m-0">
        <div className="border-[6px] border-double border-blue-900 rounded-xl print:rounded-xl p-8 sm:p-12 relative text-center space-y-6 bg-gradient-to-b from-white via-blue-50/15 to-white print:bg-white">
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-[0.03]">
            <img src="/logo.png" alt="Watermark" className="w-96 h-96 object-contain" />
          </div>

          <div className="w-20 h-20 mx-auto flex items-center justify-center">
            <img
              src="/logo.png"
              alt="MEGAVISION Training Center"
              className="w-full h-full object-contain filter drop-shadow-sm"
            />
          </div>

          <div className="inline-flex items-center gap-2 px-5 py-1 rounded-full bg-blue-50 text-blue-900 text-xs font-black uppercase tracking-widest border border-blue-200">
            <ShieldCheck className="w-4 h-4 text-amber-500" />
            MEGAVISION TRAINING CENTER • SERTIFIKAT KOMPETENSI RESMI
          </div>

          <div className="space-y-1">
            <h2 className="text-3xl sm:text-4xl font-serif font-black text-slate-900 tracking-wider uppercase">
              CERTIFICATE OF COMPLETION
            </h2>
            <p className="text-xs font-mono text-slate-500">
              Nomor Seri Kredensial:{" "}
              <span className="font-bold text-slate-800">{serialNumber}</span>
            </p>
          </div>

          <p className="text-sm text-slate-500 pt-2 font-serif italic">
            Diberikan dengan bangga kepada:
          </p>

          <div className="text-3xl sm:text-4xl font-serif font-black text-blue-800 underline decoration-amber-400 underline-offset-8">
            {enrollment.fullName}
          </div>
          <p className="text-xs text-slate-600 font-semibold tracking-wide">
            {companyName}
          </p>

          <p className="text-sm text-slate-700 max-w-2xl mx-auto pt-2 leading-relaxed">
            Telah menyelesaikan seluruh materi wajib, kuis, dan ujian evaluasi pada modul:{" "}
            <strong className="text-slate-900 font-black">{courseTitle}</strong>{" "}
            dengan nilai akhir{" "}
            <strong className="text-slate-900">{enrollment.finalGrade.toFixed(2)}</strong> dan predikat{" "}
            <span className="text-emerald-700 font-bold">{predicate}</span>.
          </p>

          <div className="inline-block px-8 py-2.5 rounded-full bg-emerald-600 text-white font-extrabold text-sm sm:text-base shadow-sm uppercase tracking-wide">
            STATUS: LULUS TERVERIFIKASI • SKKNI 2026
          </div>

          <div className="grid grid-cols-3 gap-6 pt-6 max-w-2xl mx-auto text-xs text-slate-700 border-t border-slate-200 items-end">
            <div>
              <div className="h-14 flex items-center justify-center">
                <div className="font-serif italic text-base text-blue-900 font-bold border-b border-slate-400 px-4 pb-0.5">
                  {kepalaAdminSigner}
                </div>
              </div>
              <div className="font-bold text-slate-900 mt-1">{kepalaAdminSigner}</div>
              <div className="text-[10px] text-slate-500">Kepala Admin LMS &amp; TC</div>
            </div>

            <div className="flex flex-col items-center justify-center">
              <div className="w-20 h-20 p-1.5 bg-white border border-slate-200 rounded-lg shadow-sm flex items-center justify-center">
                <QrCodeSvg
                  value={
                    typeof window !== "undefined"
                      ? `${window.location.origin}/?serial=${encodeURIComponent(serialNumber)}`
                      : serialNumber
                  }
                  size={68}
                />
              </div>
              <span className="text-[9px] font-mono text-slate-500 mt-1 uppercase">
                {serialNumber}
              </span>
              <Link
                href={`/?serial=${encodeURIComponent(serialNumber)}`}
                target="_blank"
                className="no-print text-[10px] font-bold text-blue-700 hover:underline mt-0.5"
              >
                Verifikasi Publik Online ↗
              </Link>
            </div>

            <div>
              <div className="h-14 flex items-center justify-center">
                <div className="font-serif italic text-base text-blue-900 font-bold border-b border-slate-400 px-4 pb-0.5">
                  {trainerName}
                </div>
              </div>
              <div className="font-bold text-slate-900 mt-1">{trainerName}</div>
              <div className="text-[10px] text-slate-500">Certified Lead Trainer</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function PrintCertificatePage() {
  return (
    <Suspense
      fallback={
        <PageLoadingView
          variant="print"
          fullScreen
          title="Memuat Dokumen E-Sertifikat..."
          subtitle="Menyiapkan lembar cetak e-sertifikat resmi MEGAVISION TC..."
        />
      }
    >
      <CertificatePrintContent />
    </Suspense>
  );
}
