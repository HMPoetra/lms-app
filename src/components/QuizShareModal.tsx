"use client";

import React, { useMemo, useState } from "react";
import {
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  QrCode,
  Sparkles,
  X,
} from "lucide-react";
import Link from "next/link";
import type { ModuleQuizPackage } from "@/lib/lms-types";
import { deriveQuizShareCode } from "@/lib/lms-engine";
import { generateQrMatrix } from "@/lib/qr-code";

interface QuizShareModalProps {
  pkg: ModuleQuizPackage | null;
  onClose: () => void;
}

export const QuizShareModal: React.FC<QuizShareModalProps> = ({ pkg, onClose }) => {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const shareCode = useMemo(
    () => (pkg ? deriveQuizShareCode(pkg.id, pkg.shareCode) : ""),
    [pkg]
  );

  const shareUrl = useMemo(() => {
    if (!shareCode) return "";
    if (typeof window === "undefined") return `/quiz/play/${encodeURIComponent(shareCode)}`;
    return `${window.location.origin}/quiz/play/${encodeURIComponent(shareCode)}`;
  }, [shareCode]);

  const qrData = useMemo(() => {
    if (!shareUrl) return null;
    return { matrix: generateQrMatrix(shareUrl) };
  }, [shareUrl]);

  if (!pkg) return null;

  const handleCopy = async (text: string, type: "code" | "url") => {
    try {
      await navigator.clipboard.writeText(text);
      if (type === "code") {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 2000);
      } else {
        setCopiedUrl(true);
        setTimeout(() => setCopiedUrl(false), 2000);
      }
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadQrPng = () => {
    if (!qrData) return;
    const scale = 12;
    const fullSize = qrData.matrix.size + 8;
    const canvas = document.createElement("canvas");
    canvas.width = fullSize * scale;
    canvas.height = fullSize * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#0f172a";

    for (let r = 0; r < qrData.matrix.size; r += 1) {
      for (let c = 0; c < qrData.matrix.size; c += 1) {
        if (qrData.matrix.modules[r][c]) {
          ctx.fillRect((c + 4) * scale, (r + 4) * scale, scale, scale);
        }
      }
    }

    const link = document.createElement("a");
    link.download = `QR-${shareCode}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-start sm:items-center justify-center p-3 sm:p-5 overflow-y-auto"
    >
      <div className="bg-white border border-slate-200 rounded-2xl w-[min(96vw,980px)] max-w-none shadow-2xl overflow-hidden max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2.5rem)] flex flex-col my-auto">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 bg-slate-50/70">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center shrink-0">
              <QrCode className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900 truncate">
                Bagikan {pkg.category} Tanpa Login
              </h2>
              <p className="text-[11px] text-slate-500 truncate">{pkg.title}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* QR Barcode Preview */}
          {qrData && (
            <div className="flex flex-col items-center gap-2.5 p-4 rounded-2xl bg-slate-50 border border-slate-200">
              <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs w-48 h-48">
                <svg
                  viewBox={`0 0 ${qrData.matrix.size + 8} ${qrData.matrix.size + 8}`}
                  className="w-full h-full"
                  shapeRendering="crispEdges"
                >
                  <rect
                    width={qrData.matrix.size + 8}
                    height={qrData.matrix.size + 8}
                    fill="#ffffff"
                  />
                  <g fill="#0f172a">
                    {qrData.matrix.modules.map((row, r) =>
                      row.map((dark, c) =>
                        dark ? (
                          <rect
                            key={`${r}-${c}`}
                            x={c + 4}
                            y={r + 4}
                            width={1}
                            height={1}
                          />
                        ) : null
                      )
                    )}
                  </g>
                </svg>
              </div>
              <p className="text-[11px] text-slate-600 text-center">
                Peserta dapat memindai Barcode QR ini langsung dari kamera HP atau melalui{" "}
                <span className="font-semibold text-purple-700">/quiz/play</span> tanpa perlu login.
              </p>
              <button
                type="button"
                onClick={handleDownloadQrPng}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-semibold text-slate-700 transition"
              >
                <Download className="w-3.5 h-3.5 text-purple-600" />
                <span>Unduh QR Barcode (PNG)</span>
              </button>
            </div>
          )}

          {/* Unique Code Box */}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Kode Unik Akses Peserta
            </label>
            <div className="flex items-center gap-2">
              <div className="flex-1 px-3.5 py-2.5 rounded-xl bg-purple-50 border border-purple-200 font-mono text-base font-extrabold tracking-widest text-purple-900 text-center select-all">
                {shareCode}
              </div>
              <button
                type="button"
                onClick={() => handleCopy(shareCode, "code")}
                className="px-3.5 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition shrink-0"
              >
                {copiedCode ? <CheckCircle2 className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copiedCode ? "Tersalin" : "Salin Kode"}</span>
              </button>
            </div>
          </div>

          {/* Direct Share Link */}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Tautan Langsung Tanpa Login
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={shareUrl}
                onFocus={(e) => e.currentTarget.select()}
                className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-mono text-xs text-slate-700 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleCopy(shareUrl, "url")}
                className="px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition shrink-0"
              >
                {copiedUrl ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedUrl ? "Disalin" : "Salin Link"}</span>
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-100">
            <div className="inline-flex items-center gap-1.5 text-[11px] text-emerald-700 font-medium">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Nilai otomatis tersimpan ke Supabase</span>
            </div>
            <Link
              href={`/quiz/play/${encodeURIComponent(shareCode)}`}
              target="_blank"
              className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:text-blue-700"
            >
              <span>Buka Halaman</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};
