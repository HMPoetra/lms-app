"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  FileBadge2,
  Search,
  ShieldAlert,
  XCircle,
} from "lucide-react";

import { formatCertDateId, normalizeTrainerCertSignerName } from "@/lib/certificate-format";
import { ActionLoading, PageLoading } from "@/components/loading";

interface VerifyResult {
  found: boolean;
  valid: boolean;
  status: "valid" | "revoked" | "not_found";
  certificate?: {
    id: string;
    certificateNumber: string;
    verificationCode: string;
    trainerName: string;
    positionTitle: string;
    programTitle: string;
    programUrl?: string;
    materialTitle: string;
    trainingDate: string;
    durationHours: number;
    issuerName: string;
    signerName?: string;
    signerTitle?: string;
    organizationName?: string;
    organizerText?: string;
    issuedAt: string;
    status: "valid" | "revoked";
    revokedAt?: string;
    revokedReason?: string;
  };
}

function VerifyContent() {
  const searchParams = useSearchParams();
  const initialCode = searchParams.get("code") || searchParams.get("serial") || "";

  const [query, setQuery] = useState(initialCode);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<VerifyResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const runVerify = useCallback(async (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/trainer-certificates/verify?code=${encodeURIComponent(clean)}`,
        { cache: "no-store" }
      );
      const json = (await res.json()) as VerifyResult & { ok?: boolean; error?: string };
      if (!res.ok) {
        setErrorMsg(json.error || "Gagal memverifikasi kode sertifikat.");
        setResult(null);
        return;
      }
      setResult(json);
    } catch {
      setErrorMsg("Koneksi gagal saat memeriksa keaslian sertifikat.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialCode.trim()) {
      void runVerify(initialCode);
    }
  }, [initialCode, runVerify]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runVerify(query);
  };

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10 flex flex-col items-center">
      <div className="w-full max-w-2xl space-y-6">
        <div className="flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Kembali ke Beranda LMS
          </Link>
          <span className="text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-3 py-1 rounded-full">
            MEGAVISION TC Verification
          </span>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-sm space-y-5">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center shrink-0">
              <FileBadge2 className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">
                Verifikasi Sertifikat Pemateri / Trainer
              </h1>
              <p className="text-sm text-slate-600 mt-1">
                Masukkan nomor sertifikat atau kode verifikasi QR (contoh: <code>064/SER-TCD/XII/2026</code> atau <code>TC-...</code>).
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Nomor sertifikat atau kode verifikasi QR..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !query.trim()}
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition disabled:opacity-50 inline-flex items-center justify-center"
            >
              {loading ? (
                <ActionLoading inline tone="dark" label="Memeriksa..." />
              ) : (
                <span>Verifikasi</span>
              )}
            </button>
          </form>

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
              {errorMsg}
            </div>
          )}

          {result && (
            <div className="pt-2">
              {!result.found || !result.certificate ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 flex items-start gap-3">
                  <XCircle className="w-5 h-5 text-slate-500 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      Sertifikat Tidak Ditemukan
                    </p>
                    <p className="text-xs text-slate-600 mt-1">
                      Pastikan kode verifikasi atau nomor sertifikat ditulis dengan benar.
                    </p>
                  </div>
                </div>
              ) : result.status === "revoked" || !result.valid ? (
                <div className="rounded-xl border border-rose-300 bg-rose-50 p-5 space-y-3">
                  <div className="flex items-start gap-3">
                    <ShieldAlert className="w-6 h-6 text-rose-600 shrink-0" />
                    <div>
                      <p className="text-sm font-bold text-rose-900">
                        TIDAK VALID — SERTIFIKAT DIBATALKAN (REVOKED)
                      </p>
                      <p className="text-xs text-rose-700 mt-0.5">
                        Sertifikat ini pernah diterbitkan namun telah dibatalkan oleh pihak berwenang dan tidak berlaku lagi.
                      </p>
                    </div>
                  </div>
                  <div className="rounded-lg bg-white border border-rose-200 p-3.5 text-xs space-y-1.5 text-slate-700">
                    <div>No. Sertifikat: <strong>{result.certificate.certificateNumber}</strong></div>
                    <div>Nama Pemateri: <strong>{result.certificate.trainerName}</strong></div>
                    <div>Program: <strong>{result.certificate.programTitle}</strong></div>
                    <div>Alasan Pembatalan: <strong className="text-rose-700">{result.certificate.revokedReason || "-"}</strong></div>
                    <div>Tanggal Pembatalan: <strong>{result.certificate.revokedAt?.slice(0, 10) || "-"}</strong></div>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-emerald-300 bg-emerald-50/70 p-5 space-y-4">
                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
                    <div>
                      <p className="text-sm font-bold text-emerald-900">
                        SERTIFIKAT VALID &amp; TERVERIFIKASI
                      </p>
                      <p className="text-xs text-emerald-700 mt-0.5">
                        Terdaftar resmi di basis data MEGAVISION Training Center LMS.
                      </p>
                    </div>
                  </div>
                  <div className="rounded-xl bg-white border border-emerald-200 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <span className="text-slate-500 block">Nomor Sertifikat</span>
                      <strong className="font-mono text-slate-900">{result.certificate.certificateNumber}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Kode Verifikasi QR</span>
                      <strong className="font-mono text-slate-900">{result.certificate.verificationCode}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Nama Lengkap Pemateri</span>
                      <strong className="text-slate-900">{result.certificate.trainerName}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Jabatan / Posisi</span>
                      <strong className="text-slate-900">
                        {result.certificate.positionTitle || "-"}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Nama Program</span>
                      <strong className="text-slate-900">{result.certificate.programTitle}</strong>
                      {result.certificate.programUrl && (
                        <a
                          href={result.certificate.programUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block text-[11px] font-medium text-blue-600 hover:underline mt-0.5 break-all"
                        >
                          Tautan Program ↗
                        </a>
                      )}
                    </div>
                    <div>
                      <span className="text-slate-500 block">Judul / Materi Disampaikan</span>
                      <strong className="text-slate-900">{result.certificate.materialTitle}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Tanggal Pematerian</span>
                      <strong className="text-slate-900">
                        {formatCertDateId(result.certificate.trainingDate)}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Penerbit &amp; Tanggal Terbit</span>
                      <strong className="text-slate-900">
                        {normalizeTrainerCertSignerName(result.certificate.signerName)} •{" "}
                        {formatCertDateId(result.certificate.issuedAt)}
                      </strong>
                      {result.certificate.organizationName && (
                        <span className="block text-[11px] text-slate-500">
                          {result.certificate.organizationName}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function VerifyTrainerCertificatePage() {
  return (
    <Suspense
      fallback={
        <PageLoading
          fullScreen
          variant="workspace"
          title="Memuat Verifikator Sertifikat..."
          subtitle="Mempersiapkan pemeriksaan keaslian QR & nomor seri sertifikat..."
          statusText="Menyiapkan verifikator..."
        />
      }
    >
      <VerifyContent />
    </Suspense>
  );
}
