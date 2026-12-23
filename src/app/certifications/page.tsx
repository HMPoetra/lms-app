"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ActionLoading } from "@/components/loading";
import {
  Award,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileBadge2,
  History,
  Image as ImageIcon,
  Link2,
  Pencil,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  UserCheck,
  X,
  XCircle,
} from "lucide-react";
import { withCsrfHeaders } from "@/lib/client-csrf";
import { useLMS } from "@/context/LMSContext";
import { useFeedback } from "@/context/FeedbackContext";
import type { TrainerCertificationRecord } from "@/lib/lms-types";
import type { TrainerCertificationEligibilityDTO } from "@/lib/server-trainer-cert-service";
import {
  formatCertDateId,
  normalizeTrainerCertSignerName,
} from "@/lib/certificate-format";
import { ModalPortal } from "@/components/ui/ModalPortal";
import { TrainerCertificateCardPreview } from "@/components/certifications/TrainerCertificateCardPreview";
import {
  renderTrainerCertificateToPngDataUrl,
  triggerPngDownload,
} from "@/lib/trainer-cert-png";

export default function TrainerCertificationsPage() {
  const { currentUser, can, refreshStateFromServer } = useLMS();
  const { notify } = useFeedback();

  const [certificates, setCertificates] = useState<TrainerCertificationRecord[]>([]);
  const [eligibility, setEligibility] = useState<TrainerCertificationEligibilityDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [mutating, setMutating] = useState(false);

  const [activeTab, setActiveTab] = useState<"certificates" | "eligibility" | "verify">(
    "certificates"
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "valid" | "revoked">("all");

  const [previewCert, setPreviewCert] = useState<TrainerCertificationRecord | null>(null);
  const [pngExportingId, setPngExportingId] = useState<string | null>(null);

  const [revokeModalCert, setRevokeModalCert] =
    useState<TrainerCertificationRecord | null>(null);
  const [revokeReason, setRevokeReason] = useState("");

  const [verifyInput, setVerifyInput] = useState("");
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [verifyResult, setVerifyResult] = useState<{
    found: boolean;
    valid: boolean;
    status: "valid" | "revoked" | "not_found";
    certificate?: TrainerCertificationRecord;
  } | null>(null);

  const loadData = useCallback(async () => {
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
        eligibility?: TrainerCertificationEligibilityDTO[];
      };
      if (!res.ok || !json.ok) {
        notify({
          type: "error",
          title: "Gagal Memuat Sertifikasi Pemateri",
          message: json.error || "Periksa koneksi atau hak akses Anda.",
        });
        return;
      }
      setCertificates(json.certificates || []);
      setEligibility(json.eligibility || []);
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const canIssue = can("issue_trainer_certificate");
  const canRevoke = can("revoke_trainer_certificate");

  const filteredCertificates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return certificates.filter((c) => {
      if (statusFilter !== "all" && c.status !== statusFilter) return false;
      if (q) {
        const hay = `${c.trainerName} ${c.certificateNumber} ${c.verificationCode} ${c.programTitle} ${c.materialTitle} ${c.positionTitle}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [certificates, statusFilter, searchQuery]);

  const handleDownloadAndSavePng = async (cert: TrainerCertificationRecord) => {
    setPngExportingId(cert.id);
    try {
      const rendered = await renderTrainerCertificateToPngDataUrl(cert);
      const safeNum = cert.certificateNumber.replace(/[^a-zA-Z0-9_-]/g, "_");
      triggerPngDownload(rendered.dataUrl, `sertifikat-pemateri-${safeNum}.png`);

      if (canIssue || cert.trainerId === currentUser?.id) {
        const res = await fetch("/api/trainer-certificates", {
          method: "POST",
          credentials: "same-origin",
          headers: withCsrfHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            operation: "save_image",
            certId: cert.id,
            imageDataUrl: rendered.dataUrl,
            width: rendered.width,
            height: rendered.height,
          }),
        });
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          certificate?: TrainerCertificationRecord;
        };
        if (res.ok && json.ok && json.certificate) {
          setPreviewCert((prev) => (prev?.id === cert.id ? json.certificate! : prev));
          await loadData();
          notify({
            type: "success",
            title: "PNG Diunduh & Tersimpan",
            message: `Gambar sertifikat ${cert.certificateNumber} (1600×900) disimpan ke database.`,
          });
          return;
        }
      }
      notify({
        type: "success",
        title: "PNG Sertifikat Diunduh",
        message: `File PNG 16:9 untuk ${cert.certificateNumber} berhasil diunduh.`,
      });
    } catch {
      notify({
        type: "error",
        title: "Gagal Mengekspor PNG",
        message: "Terjadi kesalahan saat merender gambar sertifikat.",
      });
    } finally {
      setPngExportingId(null);
    }
  };

  const handleAutoGenerate = async () => {
    setMutating(true);
    try {
      const res = await fetch("/api/trainer-certificates", {
        method: "POST",
        credentials: "same-origin",
        headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ operation: "auto_generate" }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        issuedCount?: number;
        skippedCount?: number;
      };
      if (!res.ok || !json.ok) {
        notify({
          type: "error",
          title: "Generate Otomatis Gagal",
          message: json.error || "Tidak dapat menerbitkan sertifikat otomatis.",
        });
        return;
      }
      notify({
        type: json.issuedCount ? "success" : "info",
        title: "Generate Otomatis Selesai",
        message: `${json.issuedCount || 0} sertifikat baru diterbitkan (${json.skippedCount || 0} dilewati karena sudah memiliki sertifikat aktif atau belum memenuhi syarat).`,
      });
      await Promise.all([loadData(), refreshStateFromServer({ silent: true })]);
    } finally {
      setMutating(false);
    }
  };

  const handleRevokeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revokeModalCert) return;
    if (revokeReason.trim().length < 5) {
      notify({
        type: "warning",
        message: "Alasan pembatalan minimal 5 karakter wajib diisi.",
      });
      return;
    }
    setMutating(true);
    try {
      const res = await fetch("/api/trainer-certificates", {
        method: "POST",
        credentials: "same-origin",
        headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          operation: "revoke",
          certId: revokeModalCert.id,
          reason: revokeReason.trim(),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        notify({
          type: "error",
          title: "Pembatalan Gagal",
          message: json.error || "Gagal membatalkan sertifikat.",
        });
        return;
      }
      notify({
        type: "warning",
        title: "Sertifikat Dibatalkan (Revoked)",
        message: `Sertifikat ${revokeModalCert.certificateNumber} kini tidak valid saat diverifikasi.`,
      });
      setRevokeModalCert(null);
      setRevokeReason("");
      await Promise.all([loadData(), refreshStateFromServer({ silent: true })]);
    } finally {
      setMutating(false);
    }
  };

  const handleInlineVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = verifyInput.trim();
    if (!clean) return;
    setVerifyLoading(true);
    try {
      const res = await fetch(
        `/api/trainer-certificates/verify?code=${encodeURIComponent(clean)}`,
        { cache: "no-store" }
      );
      const json = await res.json();
      setVerifyResult(json);
    } finally {
      setVerifyLoading(false);
    }
  };

  const validCount = certificates.filter((c) => c.status === "valid").length;
  const revokedCount = certificates.filter((c) => c.status === "revoked").length;
  const eligibleCount = eligibility.filter((e) => e.eligible).length;

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center shrink-0">
            <FileBadge2 className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">
              Sertifikasi Pemateri &amp; Trainer
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              {currentUser?.role === "trainer"
                ? "Pantau kelayakan pengajaran Anda, pratinjau, unduh PDF resmi, dan riwayat sertifikat instruktur."
                : "Penerbitan otomatis & manajemen sertifikat digital untuk Trainer/Pemateri berbasis aktivitas pelatihan yang telah disetujui."}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
          >
            {loading ? (
              <ActionLoading inline label="Memuat Ulang..." />
            ) : (
              <>
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Muat Ulang</span>
              </>
            )}
          </button>
          {canIssue && (
            <>
              <Link
                href="/certifications/create"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold transition"
              >
                <Plus className="w-3.5 h-3.5" />
                Buat Sertifikat Custom / Link
              </Link>
              <button
                type="button"
                onClick={() => void handleAutoGenerate()}
                disabled={mutating || eligibleCount === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Generate Otomatis ({eligibleCount} Eligible)
              </button>
            </>
          )}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Total Sertifikat Terbit</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
            {certificates.length}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Status Valid</p>
          <p className="mt-1 text-2xl font-bold text-emerald-600 tabular-nums">{validCount}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Dibatalkan (Revoked)</p>
          <p className="mt-1 text-2xl font-bold text-rose-600 tabular-nums">{revokedCount}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Trainer Memenuhi Syarat</p>
          <p className="mt-1 text-2xl font-bold text-blue-600 tabular-nums">{eligibleCount}</p>
        </div>
      </div>

      {/* Controls */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("certificates")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition ${
              activeTab === "certificates"
                ? "bg-blue-600 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200/70"
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Daftar &amp; Riwayat ({filteredCertificates.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("eligibility")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition ${
              activeTab === "eligibility"
                ? "bg-blue-600 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200/70"
            }`}
          >
            <UserCheck className="w-3.5 h-3.5" />
            Audit Kelayakan ({eligibility.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("verify")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition ${
              activeTab === "verify"
                ? "bg-blue-600 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200/70"
            }`}
          >
            <QrCode className="w-3.5 h-3.5" />
            Verifikasi Sertifikat
          </button>
        </div>

        {activeTab === "certificates" && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama, nomor, program..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as "all" | "valid" | "revoked")}
              aria-label="Filter status sertifikat"
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700"
            >
              <option value="all">Semua Status</option>
              <option value="valid">Valid Saja</option>
              <option value="revoked">Revoked Saja</option>
            </select>
          </div>
        )}
      </div>

      {/* Tab 1: Issued Certificates */}
      {activeTab === "certificates" && (
        loading ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
            Memuat data sertifikat...
          </div>
        ) : filteredCertificates.length === 0 ? (
          <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-12 text-center space-y-2">
            <Award className="w-8 h-8 text-slate-400 mx-auto" />
            <h3 className="text-sm font-semibold text-slate-900">
              Belum ada sertifikat pemateri pada filter ini
            </h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Buka tab &ldquo;Audit Kelayakan&rdquo; untuk memeriksa Trainer yang memenuhi syarat atau klik Generate Otomatis.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredCertificates.map((cert) => {
              const isRevoked = cert.status === "revoked";
              return (
                <div
                  key={cert.id}
                  className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-800 border border-slate-200">
                        {cert.certificateNumber}
                      </span>
                      <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                        QR: {cert.verificationCode}
                      </span>
                      <span
                        className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${
                          isRevoked
                            ? "bg-rose-50 text-rose-700 border-rose-200"
                            : "bg-emerald-50 text-emerald-700 border-emerald-200"
                        }`}
                      >
                        {isRevoked ? "Dibatalkan (Revoked)" : "Valid"}
                      </span>
                    </div>

                    <h3 className="text-base font-bold text-slate-900">
                      {cert.trainerName}{" "}
                      {cert.positionTitle ? (
                        <span className="text-xs font-medium text-slate-500">
                          ({cert.positionTitle})
                        </span>
                      ) : null}
                    </h3>

                    <p className="text-xs text-slate-600 flex flex-wrap items-center gap-1.5">
                      <span>
                        Program: <strong className="text-slate-800">{cert.programTitle}</strong>
                      </span>
                      {cert.programUrl && (
                        <a
                          href={cert.programUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:underline"
                        >
                          <Link2 className="w-3 h-3" />
                          Tautan
                        </a>
                      )}
                      <span>· Materi:</span>
                      <strong className="text-slate-800">{cert.materialTitle}</strong>
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Pematerian: {formatCertDateId(cert.trainingDate)} ·
                      Penandatangan: {normalizeTrainerCertSignerName(cert.signerName)} · Terbit:{" "}
                      {formatCertDateId(cert.issuedAt)}
                    </p>
                    {isRevoked && (
                      <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-1.5 mt-1">
                        Dibatalkan oleh {cert.revokedByName || "Head Admin"}:{" "}
                        {cert.revokedReason || "-"}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setPreviewCert(cert)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Preview
                    </button>
                    <a
                      href={`/api/trainer-certificates/${encodeURIComponent(cert.id)}/pdf`}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Unduh PDF
                    </a>
                    <button
                      type="button"
                      disabled={pngExportingId === cert.id}
                      onClick={() => handleDownloadAndSavePng(cert)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 disabled:opacity-50"
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      {pngExportingId === cert.id ? "Menyimpan..." : "Unduh PNG"}
                    </button>
                    <Link
                      href={`/print/trainer-certificate?id=${encodeURIComponent(cert.id)}`}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Cetak
                    </Link>
                    {canIssue && cert.status === "valid" && (
                      <Link
                        href={`/certifications/${encodeURIComponent(cert.id)}/edit`}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Edit
                      </Link>
                    )}
                    {canRevoke && cert.status === "valid" && (
                      <button
                        type="button"
                        onClick={() => {
                          setRevokeModalCert(cert);
                          setRevokeReason("");
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Revoke
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}

      {/* Tab 2: Eligibility Audit */}
      {activeTab === "eligibility" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {eligibility.map((elig) => (
            <div
              key={elig.trainerId}
              className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between space-y-4"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">{elig.trainerName}</h3>
                    <p className="text-xs text-slate-500">
                      {elig.positionTitle} · {elig.existingValidCount} sertifikat aktif
                    </p>
                  </div>
                  <span
                    className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border ${
                      elig.eligible
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                        : "bg-slate-100 text-slate-600 border-slate-200"
                    }`}
                  >
                    {elig.eligible ? "Memenuhi Syarat" : "Belum Memenuhi Syarat"}
                  </span>
                </div>

                <div className="space-y-1.5">
                  {elig.requirements.map((req) => (
                    <div
                      key={req.key}
                      className="flex items-center justify-between gap-2 text-xs px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80"
                    >
                      <span className="flex items-center gap-2 text-slate-700">
                        {req.met ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        )}
                        {req.label}
                      </span>
                      <span className="font-semibold text-slate-900 tabular-nums shrink-0">
                        {req.current} / {req.required}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {canIssue && (
                elig.eligible ? (
                  <Link
                    href={`/certifications/create?trainerId=${encodeURIComponent(elig.trainerId)}`}
                    className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition text-center block"
                  >
                    Terbitkan Sertifikat Pemateri
                  </Link>
                ) : (
                  <button
                    type="button"
                    disabled
                    className="w-full py-2.5 rounded-xl bg-slate-900 text-white text-xs font-semibold opacity-40 cursor-not-allowed"
                  >
                    Lengkapi Modul Approved &amp; Pelaksanaan Sesi
                  </button>
                )
              )}
            </div>
          ))}
        </div>
      )}

      {/* Tab 3: Inline Verifier */}
      {activeTab === "verify" && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 max-w-2xl space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Verifikasi Keaslian Sertifikat Pemateri
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Uji validitas berdasarkan Nomor Sertifikat atau Kode QR verifikasi.
              </p>
            </div>
            <Link
              href="/certifications/verify"
              target="_blank"
              className="text-xs font-semibold text-blue-600 hover:underline"
            >
              Halaman Verifikasi Publik ↗
            </Link>
          </div>

          <form onSubmit={handleInlineVerify} className="flex gap-2">
            <input
              type="text"
              value={verifyInput}
              onChange={(e) => setVerifyInput(e.target.value)}
              placeholder="Masukkan nomor sertifikat atau kode verifikasi QR"
              className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
            <button
              type="submit"
              disabled={verifyLoading || !verifyInput.trim()}
              className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-50"
            >
              {verifyLoading ? "Mengecek..." : "Periksa"}
            </button>
          </form>

          {verifyResult && (
            <div
              className={`rounded-xl border p-4 text-xs space-y-1.5 ${
                verifyResult.valid
                  ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                  : "bg-rose-50 border-rose-200 text-rose-900"
              }`}
            >
              <div className="font-bold flex items-center gap-1.5">
                {verifyResult.valid ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                ) : (
                  <ShieldAlert className="w-4 h-4 text-rose-600" />
                )}
                {verifyResult.status === "valid"
                  ? "VALID — Sertifikat Terdaftar & Aktif"
                  : verifyResult.status === "revoked"
                    ? "TIDAK VALID — Sertifikat Telah Dibatalkan (Revoked)"
                    : "TIDAK DITEMUKAN"}
              </div>
              {verifyResult.certificate && (
                <p className="text-slate-700">
                  {verifyResult.certificate.trainerName} —{" "}
                  {verifyResult.certificate.programTitle} ({verifyResult.certificate.materialTitle})
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* Preview Modal */}
      {previewCert && (
        <ModalPortal onClick={() => setPreviewCert(null)} zIndex={140}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl bg-slate-50 rounded-2xl border border-slate-200 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
          >
            <div className="px-5 py-3.5 bg-white border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-bold text-slate-900">
                  {previewCert.certificateNumber}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {previewCert.programUrl && (
                  <a
                    href={previewCert.programUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Buka Program
                  </a>
                )}
                {previewCert.certificateImageUrl && (
                  <a
                    href={previewCert.certificateImageUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    Lihat Gambar DB
                  </a>
                )}
                <button
                  type="button"
                  disabled={pngExportingId === previewCert.id}
                  onClick={() => handleDownloadAndSavePng(previewCert)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold disabled:opacity-50"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  {pngExportingId === previewCert.id ? "Menyimpan..." : "Unduh PNG 16:9"}
                </button>
                <Link
                  href={`/print/trainer-certificate?id=${encodeURIComponent(previewCert.id)}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Mode Cetak
                </Link>
                <a
                  href={`/api/trainer-certificates/${encodeURIComponent(previewCert.id)}/pdf`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                >
                  <Download className="w-3.5 h-3.5" />
                  Unduh PDF 16:9
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewCert(null)}
                  aria-label="Tutup pratinjau sertifikat"
                  className="p-1.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-600"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-4 sm:p-6 overflow-y-auto">
              <TrainerCertificateCardPreview cert={previewCert} compact />
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Revoke Modal */}
      {revokeModalCert && (
        <ModalPortal onClick={() => !mutating && setRevokeModalCert(null)} zIndex={140}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
          >
            <form onSubmit={handleRevokeSubmit}>
              <div className="p-5 border-b border-slate-200">
                <h2 className="text-base font-bold text-rose-800">
                  Batalkan (Revoke) Sertifikat Pemateri
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  {revokeModalCert.certificateNumber} — {revokeModalCert.trainerName}
                </p>
              </div>
              <div className="p-5 space-y-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Alasan Pembatalan Resmi *
                </label>
                <textarea
                  rows={3}
                  required
                  value={revokeReason}
                  onChange={(e) => setRevokeReason(e.target.value)}
                  placeholder="Tuliskan alasan pembatalan sertifikat..."
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200"
                />
              </div>
              <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={mutating}
                  onClick={() => setRevokeModalCert(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={mutating}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-50"
                >
                  {mutating ? "Membatalkan..." : "Konfirmasi Revoke"}
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}
