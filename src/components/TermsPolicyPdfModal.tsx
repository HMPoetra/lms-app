"use client";

import React, { useEffect, useState } from "react";
import { Download, ExternalLink, FileText, X } from "lucide-react";
import { ModalPortal } from "@/components/ui/ModalPortal";
import { OpenBookAnimation } from "@/components/loading";

interface TermsPolicyPdfModalProps {
  open: boolean;
  onClose: () => void;
}

export const TermsPolicyPdfModal: React.FC<TermsPolicyPdfModalProps> = ({
  open,
  onClose,
}) => {
  const [iframeLoaded, setIframeLoaded] = useState(false);

  useEffect(() => {
    if (open) setIframeLoaded(false);
  }, [open]);

  if (!open) return null;

  return (
    <ModalPortal
      open={open}
      onClose={onClose}
      closeOnBackdrop
      closeOnEscape
      scrollInContent
      zIndex={80}
      role="dialog"
      aria-modal="true"
      aria-label="Syarat & Ketentuan serta Kebijakan Privasi (PDF)"
    >
      <div
        className="w-full max-w-4xl h-[86dvh] bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                Syarat &amp; Ketentuan serta Kebijakan Privasi
              </h2>
              <p className="text-[11px] text-slate-500 truncate">
                Pratinjau Dokumen Resmi (PDF) — MEGAVISION Training Center LMS
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href="/api/terms-policy/pdf?download=1"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Unduh PDF</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup pratinjau PDF"
              className="w-9 h-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 hover:text-slate-900 flex items-center justify-center transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Embedded PDF Viewer */}
        <div className="relative flex-1 bg-slate-100 min-h-0">
          {!iframeLoaded && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-slate-100 text-slate-600 text-xs font-medium z-10 pointer-events-none">
              <OpenBookAnimation size="sm" />
              <span>Memuat dokumen PDF...</span>
            </div>
          )}
          <iframe
            src="/api/terms-policy/pdf#view=FitH"
            title="Syarat & Ketentuan serta Kebijakan Privasi (PDF)"
            onLoad={() => setIframeLoaded(true)}
            className="w-full h-full border-0"
          />
        </div>

        {/* Footer */}
        <div className="shrink-0 px-4 sm:px-5 py-2.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2 text-xs">
          <a
            href="/api/terms-policy/pdf"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-slate-500 hover:text-blue-600 font-medium"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Buka PDF di tab baru jika pratinjau tidak muncul</span>
          </a>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-semibold transition"
          >
            Tutup
          </button>
        </div>
      </div>
    </ModalPortal>
  );
};
