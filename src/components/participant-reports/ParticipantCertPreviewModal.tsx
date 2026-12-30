"use client";

import React from "react";
import { Award, Download, X } from "lucide-react";
import { ModalPortal } from "@/components/ui/ModalPortal";
import { QrCodeSvg } from "@/components/QrCodeSvg";
import {
  CERT_BG_POLYGONS,
  CERT_CANVAS_HEIGHT,
  CERT_CANVAS_WIDTH,
  formatCertDateId,
} from "@/lib/certificate-format";
import type {
  ParticipantComputedMetrics,
  ParticipantReportEntry,
  ParticipantReportProgram,
} from "@/lib/participant-reports-types";

interface ParticipantCertPreviewModalProps {
  open: boolean;
  program: ParticipantReportProgram;
  entry: ParticipantReportEntry;
  metrics: ParticipantComputedMetrics;
  onClose: () => void;
}

export const ParticipantCertPreviewModal: React.FC<ParticipantCertPreviewModalProps> = ({
  open,
  program,
  entry,
  metrics,
  onClose,
}) => {
  if (!open) return null;

  const cfg = program.scoringConfig;
  const pdfHref = `/api/participant-reports/${encodeURIComponent(program.id)}/entries/${encodeURIComponent(entry.id)}/certificate-pdf`;
  const verifyUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/?serial=${encodeURIComponent(entry.certificateNumber || entry.verificationCode || entry.id)}#cek-sertifikat`
      : `/?serial=${encodeURIComponent(entry.certificateNumber || entry.id)}`;
  const isRevoked = entry.certificateStatus === "revoked";
  const subParts = [entry.jobLevel, entry.soName ? `SO ${entry.soName}` : ""].filter(Boolean);

  return (
    <ModalPortal onClick={onClose} role="dialog" aria-modal="true" zIndex={120}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[calc(100dvh-2rem)]"
      >
        <div className="px-5 py-3.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Award className="w-5 h-5 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold truncate">
                Sertifikat Peserta — {entry.fullName}
              </h2>
              <p className="text-[11px] text-slate-300 font-mono truncate">
                {entry.certificateNumber || "DRAFT PREVIEW (Belum Diterbitkan)"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={pdfHref}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Unduh PDF 16:9</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 sm:p-6 overflow-y-auto bg-slate-100 flex items-center justify-center">
          <div
            className="relative w-full max-w-4xl bg-white border border-slate-300 shadow-md overflow-hidden select-none"
            style={{ aspectRatio: "16 / 9" }}
          >
            {/* Geometric Corner Polygons */}
            <svg
              viewBox={`0 0 ${CERT_CANVAS_WIDTH} ${CERT_CANVAS_HEIGHT}`}
              className="absolute inset-0 w-full h-full pointer-events-none"
              preserveAspectRatio="none"
            >
              {CERT_BG_POLYGONS.map((poly) => (
                <path key={poly.id} d={poly.svgPath} fill={poly.colorHex} />
              ))}
            </svg>

            {/* Content Layer */}
            <div className="relative z-10 w-full h-full flex flex-col justify-between px-[3.5%] py-[3.2%]">
              {/* Top Header */}
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-2.5 sm:gap-3">
                  <img
                    src="/megavision-logo.png"
                    alt="MEGAVISION"
                    className="h-7 sm:h-10 w-auto object-contain"
                  />
                  <span className="font-bold text-slate-900 text-xs sm:text-sm md:text-base">
                    {cfg.organizationName}
                  </span>
                </div>
                <div className="text-center italic text-slate-900 shrink-0 pr-1">
                  <div className="text-[10px] sm:text-xs md:text-sm leading-tight">
                    {cfg.certificateSubtitle}
                  </div>
                  <div className="text-[9px] sm:text-[11px] md:text-xs text-slate-700 leading-tight">
                    ({entry.certificateNumber || "DRAFT PREVIEW"})
                  </div>
                </div>
              </div>

              {/* Center Body */}
              <div className="text-center space-y-1.5 sm:space-y-2.5 -mt-2 px-[8%]">
                <div className="font-black tracking-tight text-black text-2xl sm:text-4xl md:text-5xl leading-none">
                  CERTIFICATE
                </div>

                <div className="pt-2 sm:pt-3 font-bold text-slate-900 text-lg sm:text-2xl md:text-3xl leading-tight">
                  {entry.fullName}
                </div>

                <div className="mx-auto w-[62%] h-[1.5px] bg-slate-900" />

                {subParts.length > 0 && (
                  <div className="text-[10px] sm:text-xs text-slate-600 font-medium">
                    {subParts.join("  •  ")}
                  </div>
                )}

                <div className="pt-0.5 text-[9px] sm:text-[11px] font-bold tracking-wide text-slate-700 uppercase">
                  {cfg.roleStatement}
                </div>
                <div className="text-[10px] sm:text-xs md:text-sm font-bold text-slate-900 uppercase leading-snug">
                  {program.subtitle || program.title}
                </div>

                <div className="pt-1 flex justify-center">
                  <span className="inline-flex items-center px-3 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold text-[9px] sm:text-[11px] tracking-wide">
                    FINAL SCORE: {metrics.finalScore.toFixed(1)} / 100 &nbsp;|&nbsp;{" "}
                    {metrics.category.toUpperCase()} &nbsp;|&nbsp; STATUS:{" "}
                    {metrics.status.toUpperCase()}
                  </span>
                </div>

                <div className="pt-1 text-[9px] sm:text-[11px] text-slate-700 leading-snug">
                  <div>Organized by:</div>
                  <div className="font-bold text-slate-900">{cfg.organizerText}</div>
                  <div className="text-slate-600">
                    ({formatCertDateId(entry.certificateIssuedAt || new Date().toISOString().slice(0, 10))})
                  </div>
                </div>
              </div>

              {/* Bottom Signature */}
              <div className="flex flex-col items-center pb-0.5">
                <div className="font-bold text-slate-900 text-[11px] sm:text-xs md:text-sm border-b border-slate-900 px-6 pb-0.5">
                  {cfg.signerName}
                </div>
                <div className="italic text-slate-600 text-[9px] sm:text-[11px] pt-0.5">
                  {cfg.signerTitle}
                </div>
              </div>
            </div>

            {/* Bottom-right QR tucked cleanly inside chevron */}
            {entry.certificateShowQr && entry.certificateStatus !== "not_issued" && (
              <div className="absolute right-[13%] bottom-[6.5%] z-20 bg-white border border-slate-300 rounded-md p-1.5 text-center shadow-sm">
                <QrCodeSvg value={verifyUrl} size={62} />
                <div className="font-mono text-[7px] font-bold text-slate-700 mt-0.5">
                  {entry.verificationCode}
                </div>
                <div className="text-[6.5px] text-slate-500">Scan Verifikasi</div>
              </div>
            )}

            {isRevoked && (
              <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none">
                <div className="px-6 py-2 bg-white/90 border-2 border-rose-700 text-rose-700 font-black text-lg sm:text-2xl tracking-widest">
                  REVOKED / DIBATALKAN
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
};
