"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  Download,
  Image as ImageIcon,
  Lock,
  Printer,
} from "lucide-react";
import { useLMS } from "@/context/LMSContext";
import type { TrainerCertificationRecord } from "@/lib/lms-types";
import { withCsrfHeaders } from "@/lib/client-csrf";
import { TrainerCertificateCardPreview } from "@/components/certifications/TrainerCertificateCardPreview";
import { PageLoadingView } from "@/components/PageLoadingView";
import {
  renderTrainerCertificateToPngDataUrl,
  triggerPngDownload,
} from "@/lib/trainer-cert-png";

function PrintTrainerCertificateContent() {
  const searchParams = useSearchParams();
  const certId = searchParams.get("id") || "";

  const { isAuthenticated, isStoreHydrated } = useLMS();
  const [cert, setCert] = useState<TrainerCertificationRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingPng, setSavingPng] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!isStoreHydrated || !isAuthenticated) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const res = await fetch("/api/trainer-certificates", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        });
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          certificates?: TrainerCertificationRecord[];
        };
        if (!active) return;
        if (!res.ok || !json.ok) {
          setErrorMsg(json.error || "Gagal memuat data sertifikat pemateri.");
          return;
        }
        const found = (json.certificates || []).find((c) => c.id === certId) || null;
        if (!found) {
          setErrorMsg("Sertifikat pemateri tidak ditemukan atau tidak termasuk cakupan akses Anda.");
          return;
        }
        setCert(found);
      } catch {
        if (active) setErrorMsg("Koneksi ke server gagal saat memuat sertifikat.");
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [certId, isAuthenticated, isStoreHydrated]);

  if (!isStoreHydrated || loading) {
    return (
      <PageLoadingView
        variant="print"
        fullScreen
        title="Menyiapkan Sertifikat Pemateri..."
        subtitle="Memuat template sertifikat 16:9 dan QR verifikasi..."
      />
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl p-8 max-w-md w-full text-center border border-slate-200 shadow-sm space-y-4">
          <Lock className="w-10 h-10 text-amber-500 mx-auto" />
          <h1 className="text-lg font-bold text-slate-900">Sesi Login Diperlukan</h1>
          <p className="text-xs text-slate-600">
            Silakan masuk ke LMS untuk mencetak Sertifikat Pemateri resmi.
          </p>
          <Link
            href="/login"
            className="inline-block px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
          >
            Masuk ke LMS
          </Link>
        </div>
      </div>
    );
  }

  if (errorMsg || !cert) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl p-8 max-w-md w-full text-center border border-slate-200 shadow-sm space-y-4">
          <AlertTriangle className="w-10 h-10 text-rose-500 mx-auto" />
          <h1 className="text-lg font-bold text-slate-900">Tidak Dapat Menampilkan Sertifikat</h1>
          <p className="text-xs text-slate-600">{errorMsg || "Data tidak ditemukan."}</p>
          <Link
            href="/certifications"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Kembali ke Sertifikasi
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 py-6 px-4 print:bg-white print:p-0 print:m-0">
      <style jsx global>{`
        @media print {
          @page {
            size: landscape;
            margin: 6mm;
          }
          body {
            background: #ffffff !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
        }
      `}</style>

      {/* Top Controls (hidden when printed) */}
      <div className="no-print max-w-[1120px] mx-auto mb-5 bg-slate-900 text-white rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
            <BadgeCheck className="w-5 h-5" />
          </div>
          <div>
            <p className="text-sm font-bold text-white">
              Pratinjau Cetak Sertifikat Pemateri (16:9 Widescreen)
            </p>
            <p className="text-xs text-slate-300">
              {cert.certificateNumber} • {cert.trainerName}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/certifications"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Kembali
          </Link>
          <a
            href={`/api/trainer-certificates/${encodeURIComponent(cert.id)}/pdf`}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
          >
            <Download className="w-3.5 h-3.5" />
            Unduh PDF Resmi
          </a>
          <button
            type="button"
            disabled={savingPng}
            onClick={async () => {
              setSavingPng(true);
              try {
                const resImg = await renderTrainerCertificateToPngDataUrl(cert);
                const safeNum = cert.certificateNumber.replace(/[^a-zA-Z0-9_-]/g, "_");
                triggerPngDownload(resImg.dataUrl, `sertifikat-pemateri-${safeNum}.png`);
                await fetch("/api/trainer-certificates", {
                  method: "POST",
                  credentials: "same-origin",
                  headers: withCsrfHeaders({ "Content-Type": "application/json" }),
                  body: JSON.stringify({
                    operation: "save_image",
                    certId: cert.id,
                    imageDataUrl: resImg.dataUrl,
                    width: resImg.width,
                    height: resImg.height,
                  }),
                }).catch(() => undefined);
              } finally {
                setSavingPng(false);
              }
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-700 hover:bg-slate-600 text-white text-xs font-semibold border border-slate-600 disabled:opacity-50"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            {savingPng ? "Menyimpan..." : "Unduh PNG 16:9"}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Cetak / Simpan PDF
          </button>
        </div>
      </div>

      {/* Main 16:9 Certificate Print Frame */}
      <div className="max-w-[1120px] mx-auto print:max-w-none print:w-full">
        <TrainerCertificateCardPreview cert={cert} />
      </div>
    </div>
  );
}

export default function PrintTrainerCertificatePage() {
  return (
    <Suspense
      fallback={
        <PageLoadingView
          variant="print"
          fullScreen
          title="Menyiapkan Dokumen Sertifikat..."
          subtitle="Memuat modul cetak..."
        />
      }
    >
      <PrintTrainerCertificateContent />
    </Suspense>
  );
}
