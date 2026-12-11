"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Clock,
  ExternalLink,
  Printer,
  QrCode,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  CompletionAndCertificateEvaluation,
  formatCertificateSerial,
  getGradeLetterAndPredicate,
  ModuleItem,
  useLMS,
  UserTrainingEnrollment,
} from "@/context/LMSContext";

interface CertificateInspectorModalProps {
  enrollment: UserTrainingEnrollment;
  module?: ModuleItem;
  eligibility: CompletionAndCertificateEvaluation;
  companyName: string;
  trainerName: string;
  onClose: () => void;
}

/**
 * Interactive modal to inspect a trainee's verified E-Certificate along with the full
 * requirement checklist (materials, quizzes, final exam, KKM, attendance).
 */
export const CertificateInspectorModal: React.FC<CertificateInspectorModalProps> = ({
  enrollment,
  module,
  eligibility,
  companyName,
  trainerName,
  onClose,
}) => {
  const { users } = useLMS();
  const kepalaAdminSigner =
    users.find((u) => u.role === "kepala_admin" && u.isActive)?.fullName ||
    "Kepala Admin TC";

  useEffect(() => {
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const isRevoked = enrollment.certificateStatus === "revoked";
  const isEligible = Boolean(!isRevoked && eligibility.isEligibleForCertificate);
  const serialNumber =
    enrollment.certificateNumber || formatCertificateSerial(enrollment.id);
  const courseTitle = module?.moduleTitle || "Sertifikasi Kompetensi Teknis 2026";
  const { letter, predicate } = getGradeLetterAndPredicate(eligibility.finalGrade);

  return (
    <div
      className="fixed inset-0 z-[110] bg-slate-950/60 backdrop-blur-xs flex items-start sm:items-center justify-center p-3 sm:p-5 overflow-y-auto"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Inspect E-Sertifikat ${enrollment.fullName}`}
    >
      <div
        className="w-full max-w-none bg-white/95 backdrop-blur-sm rounded-3xl border border-slate-200/80 shadow-[0_24px_80px_-28px_rgba(15,23,42,0.45)] overflow-hidden my-auto max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2.5rem)] flex flex-col"
        onClick={(ev) => ev.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-5 sm:px-6 py-4 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center shrink-0">
              <Award className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm sm:text-base font-bold tracking-tight truncate">
                  Inspect E-Sertifikat Resmi
                </h2>
                {isRevoked ? (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-200 border border-rose-400/40">
                    REVOKED
                  </span>
                ) : isEligible ? (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200 border border-emerald-400/40">
                    TERVERIFIKASI
                  </span>
                ) : (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-200 border border-amber-400/40">
                    BELUM MEMENUHI SYARAT
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-300 font-mono truncate">
                {serialNumber} â€¢ Terbit:{" "}
                {enrollment.certificateIssuedAt || enrollment.enrolledAt}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition"
            title="Tutup Inspector"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5 bg-slate-50/70">
          {isRevoked && (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <strong className="font-bold block">
                  Sertifikat Ini Telah Dicabut (Revoked)
                </strong>
                <span>
                  Dicabut pada {enrollment.certificateRevokedAt || "-"} â€¢ Alasan:{" "}
                  {enrollment.certificateRevokedReason || "Ditarik oleh Admin TC."}
                </span>
              </div>
            </div>
          )}

          {/* Visual E-Certificate Preview */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-2.5 sm:p-3 shadow-sm">
            <div className="border-[5px] border-double border-blue-900 rounded-xl p-6 sm:p-9 relative text-center space-y-4 bg-gradient-to-b from-white via-blue-50/15 to-white overflow-hidden">
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-[0.03]">
                <img
                  src="/logo.png"
                  alt="Watermark"
                  className="w-72 h-72 object-contain"
                />
              </div>

              <div className="w-14 h-14 mx-auto flex items-center justify-center relative">
                <img
                  src="/logo.png"
                  alt="MEGAVISION Training Center"
                  className="w-full h-full object-contain"
                />
              </div>

              <div className="inline-flex items-center gap-2 px-4 py-1 rounded-full bg-blue-50 text-blue-900 text-[11px] font-bold uppercase tracking-widest border border-blue-200">
                <ShieldCheck className="w-3.5 h-3.5 text-amber-500" />
                MEGAVISION TRAINING CENTER â€¢ SERTIFIKAT KOMPETENSI RESMI
              </div>

              <div className="space-y-0.5">
                <h3 className="text-2xl sm:text-3xl font-serif font-black text-slate-900 tracking-wider uppercase">
                  CERTIFICATE OF COMPLETION
                </h3>
                <p className="text-xs font-mono text-slate-500">
                  Nomor Seri Kredensial:{" "}
                  <strong className="text-slate-800">{serialNumber}</strong>
                </p>
              </div>

              <p className="text-xs text-slate-500 pt-1 font-serif italic">
                Diberikan dengan bangga kepada:
              </p>

              <div className="text-2xl sm:text-3xl font-serif font-black text-blue-800 underline decoration-amber-400 underline-offset-8">
                {enrollment.fullName}
              </div>
              <p className="text-xs text-slate-600 font-semibold tracking-wide">
                {companyName}
              </p>

              <p className="text-xs sm:text-sm text-slate-700 max-w-2xl mx-auto pt-1 leading-relaxed">
                Telah menyelesaikan seluruh modul materi wajib, lulus quiz, dan evaluasi
                pada modul:{" "}
                <strong className="text-slate-900 font-bold">{courseTitle}</strong>{" "}
                dengan nilai akhir{" "}
                <strong className="text-slate-900 tabular-nums">
                  {eligibility.finalGrade.toFixed(2)}
                </strong>{" "}
                ({letter}) dan predikat{" "}
                <span className="text-emerald-700 font-bold">{predicate}</span>.
              </p>

              <div
                className={`inline-block px-6 py-2 rounded-full font-bold text-xs uppercase tracking-wide ${
                  isEligible
                    ? "bg-emerald-600 text-white"
                    : "bg-slate-200 text-slate-600"
                }`}
              >
                {isRevoked
                  ? "STATUS: DICABUT (REVOKED)"
                  : isEligible
                    ? "STATUS: LULUS TERVERIFIKASI â€¢ SKKNI 2026"
                    : "STATUS: BELUM TERVERIFIKASI"}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 pt-5 max-w-2xl mx-auto text-xs text-slate-700 border-t border-slate-200 items-end">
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
                  <div className="w-12 h-12 p-1 bg-white border border-slate-200 rounded-lg flex items-center justify-center">
                    <QrCode className="w-8 h-8 text-slate-800" />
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

          {/* Audit Persyaratan Kelulusan */}
          <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 space-y-3">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
              <div className="text-xs font-bold text-slate-900">
                Audit Pemenuhan Syarat Kelulusan &amp; Penerbitan Sertifikat
              </div>
              <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full tabular-nums">
                {eligibility.requirements.filter((r) => r.met).length}/
                {eligibility.requirements.length} Terpenuhi
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {eligibility.requirements.map((req) => (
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
        </div>

        {/* Footer Actions */}
        <div className="px-5 sm:px-6 py-3.5 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <Link
            href={`/?serial=${encodeURIComponent(serialNumber)}`}
            target="_blank"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 text-blue-700 border border-slate-200 text-xs font-semibold transition"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Verifikasi Kredensial Publik</span>
          </Link>

          <div className="flex items-center gap-2">
            {isEligible && (
              <button
                type="button"
                onClick={() =>
                  window.open(
                    `/print/certificate?enrollmentId=${enrollment.id}`,
                    "_blank"
                  )
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-semibold transition"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Cetak / Simpan PDF</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition"
            >
              Tutup
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

