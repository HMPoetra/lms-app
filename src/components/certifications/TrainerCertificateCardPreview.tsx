"use client";

import React from "react";
import { ExternalLink } from "lucide-react";
import { QrCodeSvg } from "@/components/QrCodeSvg";
import type { TrainerCertificationRecord } from "@/lib/lms-types";
import {
  CERT_BG_POLYGONS,
  CERT_CANVAS_HEIGHT,
  CERT_CANVAS_WIDTH,
  resolveTrainerCertDisplay,
} from "@/lib/certificate-format";

interface TrainerCertificateCardPreviewProps {
  cert: TrainerCertificationRecord;
  compact?: boolean;
  className?: string;
}

export const TrainerCertificateCardPreview: React.FC<TrainerCertificateCardPreviewProps> = ({
  cert,
  compact = false,
  className = "",
}) => {
  const isRevoked = cert.status === "revoked";
  const d = resolveTrainerCertDisplay(cert);
  const verifyUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/certifications/verify?code=${encodeURIComponent(cert.verificationCode)}`
      : `/certifications/verify?code=${encodeURIComponent(cert.verificationCode)}`;

  const resolvedProgramHref = d.programUrl || undefined;

  return (
    <div
      className={`relative w-full aspect-[16/9] bg-white rounded-xl border ${
        isRevoked ? "border-rose-300" : "border-slate-200"
      } overflow-hidden shadow-sm print:rounded-none print:border-0 print:shadow-none select-none ${className}`}
      style={{
        containerType: "inline-size",
        fontFamily: "var(--font-sans)",
      }}
    >
      {/* Layer 0: Exact 16:9 Geometric Chevron Corner Background */}
      <svg
        viewBox={`0 0 ${CERT_CANVAS_WIDTH} ${CERT_CANVAS_HEIGHT}`}
        preserveAspectRatio="none"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 w-full h-full"
      >
        <rect width={CERT_CANVAS_WIDTH} height={CERT_CANVAS_HEIGHT} fill="#FFFFFF" />
        {CERT_BG_POLYGONS.map((poly) => (
          <path key={poly.id} d={poly.svgPath} fill={poly.colorHex} />
        ))}
      </svg>

      {/* Scaled Typography Layer matching 1600x900 proportions at every viewport */}
      <div
        className="relative z-10 w-full h-full flex flex-col justify-between text-[#0F172A]"
        style={{
          fontSize: compact ? "clamp(7px, 1.48cqw, 16px)" : "clamp(8px, 1.52cqw, 17px)",
        }}
      >
        {/* Top Brand + Header Row */}
        <div className="flex items-start justify-between px-[3.2%] pt-[2.6%] gap-[2em]">
          {/* Left: Official MEGAVISION Logo + Organization Name */}
          <div className="flex items-center gap-[1.05em] min-w-0">
            {/* eslint-disable-next-line @next/next/next-image, @next/next/no-img-element */}
            <img
              src="/megavision-logo.png"
              alt="MEGAVISION Cable TV & Broadband Internet"
              className="h-[3.85em] w-auto object-contain shrink-0"
            />

            <span
              className="text-[1.16em] font-bold tracking-tight text-slate-900 leading-tight truncate"
              style={{ fontFamily: "var(--font-display)" }}
            >
              {d.organizationName}
            </span>
          </div>

          {/* Right: Italic Certificate Subtitle + Serial Number */}
          <div className="text-right shrink-0 leading-snug pt-[0.25em]">
            <p
              className="text-[1.08em] italic font-normal text-slate-900"
              style={{ fontFamily: "var(--font-display)" }}
            >
              {d.certificateSubtitle}
            </p>
            <p className="text-[1.02em] italic font-medium text-slate-900 font-mono tracking-tight">
              {d.certificateNumber}
            </p>
          </div>
        </div>

        {/* Display Hero Title: CERTIFICATE */}
        <div className="text-center -mt-[1.4em]">
          <h2
            className="text-[3.7em] font-extrabold uppercase tracking-[0.06em] leading-none text-black"
            style={{ fontFamily: "var(--font-display)" }}
          >
            CERTIFICATE
          </h2>
        </div>

        {/* Center Recipient, Ornamental Divider & Program Details */}
        <div className="px-[13%] text-center flex flex-col items-center justify-center space-y-[0.35em]">
          <p
            className="text-[2.2em] font-semibold tracking-tight leading-tight text-slate-950"
            style={{ fontFamily: "var(--font-display)" }}
          >
            {d.recipientName}
          </p>

          {/* Ornamental Flourish Rule SVG */}
          <svg
            viewBox="0 0 640 24"
            aria-hidden="true"
            className="w-[34em] max-w-[92%] h-[1.1em] my-[0.15em]"
          >
            <line x1="65" y1="12" x2="575" y2="12" stroke="#0F172A" strokeWidth="1.5" />
            {/* Left diamond-scroll flourish */}
            <path
              d="M 18 12 Q 30 7 42 12 Q 52 16 64 12 Q 52 8 42 12 Q 30 17 18 12 Z"
              fill="#0F172A"
            />
            <polygon points="56,12 63,8 70,12 63,16" fill="#0F172A" />
            <circle cx="80" cy="12" r="2.2" fill="#0F172A" />
            {/* Center dot accent */}
            <polygon points="315,12 320,8 325,12 320,16" fill="#0F172A" />
            {/* Right diamond-scroll flourish */}
            <circle cx="560" cy="12" r="2.2" fill="#0F172A" />
            <polygon points="570,12 577,8 584,12 577,16" fill="#0F172A" />
            <path
              d="M 622 12 Q 610 7 598 12 Q 588 16 576 12 Q 588 8 598 12 Q 610 17 622 12 Z"
              fill="#0F172A"
            />
          </svg>

          <p
            className="text-[1.14em] font-bold uppercase tracking-wide text-slate-950 leading-snug pt-[0.2em]"
            style={{ fontFamily: "var(--font-display)" }}
          >
            {d.materialAndDateLine}
          </p>

          <p className="text-[1.06em] font-medium uppercase tracking-wide text-slate-900 leading-snug">
            {d.roleAndProgramLine}
          </p>

          {/* Supplemental Spec Details: Jabatan & Durasi */}
          <div className="flex flex-wrap items-center justify-center gap-x-[0.8em] gap-y-[0.2em] text-[0.78em] font-medium text-slate-600 pt-[0.15em]">
            <span>{d.positionTitle}</span>
            <span aria-hidden="true">•</span>
            <span>Durasi Pelatihan: {d.durationHours} Jam</span>
            {resolvedProgramHref && (
              <a
                href={resolvedProgramHref}
                target="_blank"
                rel="noopener noreferrer"
                className="no-print inline-flex items-center gap-[0.25em] text-blue-700 hover:underline font-semibold"
              >
                <ExternalLink className="w-[0.9em] h-[0.9em]" />
                <span>Tautan Program</span>
              </a>
            )}
          </div>
        </div>

        {/* Bottom Section: Centered Organizer + Signer, Bottom-Right QR safe from chevron */}
        <div className="relative px-[13%] pb-[3.2%] flex items-end justify-center">
          {/* Center: Organized by + Signer Signature Block */}
          <div className="text-center space-y-[0.95em]">
            <div className="text-[0.9em] leading-snug text-slate-900">
              <p>{d.organizerLabel}</p>
              <p className="font-medium">{d.organizerText}</p>
              <p>({d.issuedDateFormatted})</p>
            </div>

            <div className="pt-[0.8em]">
              <p
                className="text-[1.06em] font-bold uppercase tracking-wide text-slate-950"
                style={{ fontFamily: "var(--font-display)" }}
              >
                {d.signerName}
              </p>
              <div className="w-[14.5em] h-[1.5px] bg-slate-900 mx-auto my-[0.22em]" />
              <p className="text-[0.95em] italic text-slate-800">{d.signerTitle}</p>
            </div>
          </div>

          {/* Bottom-Right: QR Verification Block tucked neatly inside chevron clearance */}
          <div className="absolute right-[10.4%] bottom-[2.2em] flex flex-col items-center text-center">
            <div className="inline-flex flex-col items-center bg-white/95 border border-slate-200 rounded-lg p-[0.42em] shadow-sm">
              <QrCodeSvg value={verifyUrl} size={compact ? 64 : 76} className="w-[4.7em] h-[4.7em]" />
              <span className="mt-[0.28em] font-mono text-[0.55em] font-bold text-slate-800 tracking-tight">
                {cert.verificationCode}
              </span>
              <span className="text-[0.5em] font-medium text-slate-500">
                Scan QR Verifikasi
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* High-Contrast Revoked Stamp */}
      {isRevoked && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-white/55 pointer-events-none px-8">
          <div className="border-4 border-rose-700 bg-rose-50/95 px-6 py-3 rounded-xl text-center shadow-sm">
            <p className="text-lg sm:text-2xl font-extrabold tracking-widest text-rose-800 uppercase">
              REVOKED • SERTIFIKAT DIBATALKAN
            </p>
            <p className="text-xs font-medium text-rose-700 mt-1">
              Alasan: {cert.revokedReason || "-"} ({cert.revokedAt?.slice(0, 10) || "-"})
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
