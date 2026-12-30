"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ActionLoading } from "@/components/loading";
import {
  ChevronLeft,
  ChevronRight,
  Award,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileBadge2,
  History,
  Image as ImageIcon,
  Layers,
  Link2,
  Pencil,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Tag,
  Trash2,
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
  compareTrainerCertSerialDesc,
  formatCertDateId,
  getTrainerCertCategoryBadgeClass,
  mergeTrainerCertCategories,
  normalizeTrainerCertCategory,
  normalizeTrainerCertSignerName,
} from "@/lib/certificate-format";
import { ModalPortal } from "@/components/ui/ModalPortal";
import { TrainerCertificateCardPreview } from "@/components/certifications/TrainerCertificateCardPreview";
import {
  buildTrainerCertFilename,
  downloadTrainerCertificatePdf,
  renderTrainerCertificateToPngDataUrl,
  triggerPngDownload,
} from "@/lib/trainer-cert-png";

export default function TrainerCertificationsPage() {
  const { currentUser, can, refreshStateFromServer } = useLMS();
  const { notify } = useFeedback();

  const [certificates, setCertificates] = useState<TrainerCertificationRecord[]>([]);
  const [serverCategories, setServerCategories] = useState<string[]>([]);
  const [eligibility, setEligibility] = useState<TrainerCertificationEligibilityDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [mutating, setMutating] = useState(false);

  const [activeTab, setActiveTab] = useState<"certificates" | "eligibility" | "verify">(
    "certificates"
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "valid" | "revoked">("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [pageSize, setPageSize] = useState<number>(10);
  const [currentPage, setCurrentPage] = useState<number>(1);

  const [previewCert, setPreviewCert] = useState<TrainerCertificationRecord | null>(null);
  const [pngExportingId, setPngExportingId] = useState<string | null>(null);
  const [pdfExportingId, setPdfExportingId] = useState<string | null>(null);

  const [revokeModalCert, setRevokeModalCert] =
    useState<TrainerCertificationRecord | null>(null);
  const [revokeReason, setRevokeReason] = useState("");
  const [deleteModalCert, setDeleteModalCert] =
    useState<TrainerCertificationRecord | null>(null);
  const [qrTogglingId, setQrTogglingId] = useState<string | null>(null);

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
        categories?: string[];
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
      setServerCategories(json.categories || []);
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
  const canDelete = can("delete_trainer_certificate");

  const availableCategories = useMemo(
    () =>
      mergeTrainerCertCategories([
        ...serverCategories,
        ...certificates.map((c) => c.category),
      ]),
    [serverCategories, certificates]
  );

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of certificates) {
      const cat = normalizeTrainerCertCategory(c.category);
      map.set(cat, (map.get(cat) || 0) + 1);
    }
    return map;
  }, [certificates]);

  const filteredCertificates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const catQ = categoryFilter.trim().toLowerCase();
    return certificates
      .filter((c) => {
        if (statusFilter !== "all" && c.status !== statusFilter) return false;
        const certCat = normalizeTrainerCertCategory(c.category);
        if (catQ && catQ !== "all" && certCat.toLowerCase() !== catQ) return false;
        if (q) {
          const hay = `${c.trainerName} ${certCat} ${c.certificateNumber} ${c.verificationCode} ${c.programTitle} ${c.materialTitle} ${c.positionTitle}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort(compareTrainerCertSerialDesc);
  }, [certificates, statusFilter, categoryFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredCertificates.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedCertificates = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredCertificates.slice(start, start + pageSize);
  }, [filteredCertificates, safePage, pageSize]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, statusFilter, categoryFilter, pageSize]);

  const hasActiveFilters =
    searchQuery.trim() !== "" || statusFilter !== "all" || categoryFilter !== "all";

  const formatShortDate = (raw?: string | null) => {
    const clean = String(raw || "").slice(0, 10);
    const m = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return formatCertDateId(raw);
    const shortMonths = [
      "Jan", "Feb", "Mar", "Apr", "Mei", "Jun",
      "Jul", "Agu", "Sep", "Okt", "Nov", "Des",
    ];
    return `${Number(m[3])} ${shortMonths[Number(m[2]) - 1] || m[2]} ${m[1]}`;
  };

  const handleDownloadPdf = async (cert: TrainerCertificationRecord) => {
    setPdfExportingId(cert.id);
    try {
      const filename = buildTrainerCertFilename(cert, "pdf");
      const out = await downloadTrainerCertificatePdf(cert.id, filename);
      if (!out.ok) {
        notify({
          type: "error",
          title: "Gagal Mengunduh PDF",
          message: out.error || "Tidak dapat mengunduh file PDF sertifikat.",
        });
        return;
      }
      notify({
        type: "success",
        title: "PDF Sertifikat Diunduh",
        message: `${filename} berhasil diunduh.`,
      });
    } finally {
      setPdfExportingId(null);
    }
  };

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

  const handleToggleQr = async (cert: TrainerCertificationRecord) => {
    const nextShowQr = cert.showQrCode === false;
    setQrTogglingId(cert.id);
    try {
      const res = await fetch("/api/trainer-certificates", {
        method: "POST",
        credentials: "same-origin",
        headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          operation: "toggle_qr",
          certId: cert.id,
          showQrCode: nextShowQr,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        certificate?: TrainerCertificationRecord;
      };
      if (!res.ok || !json.ok || !json.certificate) {
        notify({
          type: "error",
          title: "Gagal Mengubah Status QR",
          message: json.error || "Tidak dapat memperbarui visibilitas QR sertifikat.",
        });
        return;
      }
      setCertificates((prev) =>
        prev.map((item) => (item.id === cert.id ? json.certificate! : item))
      );
      setPreviewCert((prev) => (prev?.id === cert.id ? json.certificate! : prev));
      notify({
        type: "success",
        title: nextShowQr ? "QR Verifikasi Diaktifkan (ON)" : "QR Verifikasi Dinonaktifkan (OFF)",
        message: `Sertifikat ${cert.certificateNumber} kini ${nextShowQr ? "menampilkan" : "menyembunyikan"} QR Code.`,
      });
    } finally {
      setQrTogglingId(null);
    }
  };

  const handleDeleteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteModalCert) return;
    setMutating(true);
    try {
      const targetId = deleteModalCert.id;
      const targetNumber = deleteModalCert.certificateNumber;
      const res = await fetch("/api/trainer-certificates", {
        method: "POST",
        credentials: "same-origin",
        headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          operation: "delete",
          certId: targetId,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        notify({
          type: "error",
          title: "Gagal Menghapus Sertifikat",
          message: json.error || "Hanya Head Admin yang dapat menghapus sertifikat beserta QR.",
        });
        return;
      }
      notify({
        type: "warning",
        title: "Sertifikat & QR Dihapus Permanen",
        message: `Sertifikat ${targetNumber} dan kode QR verifikasinya telah dihapus permanen dari sistem.`,
      });
      setDeleteModalCert(null);
      setPreviewCert((prev) => (prev?.id === targetId ? null : prev));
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
              <Link
                href="/certifications/bulk"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold transition"
              >
                <Layers className="w-3.5 h-3.5" />
                Mode Bulk Sertifikat
              </Link>
              <button
                type="button"
                onClick={() => void handleAutoGenerate()}
                disabled={mutating || eligibleCount === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition disabled:opacity-50"
              >
                {mutating ? (
                  <ActionLoading inline label="Memproses..." />
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    Generate Otomatis ({eligibleCount} Eligible)
                  </>
                )}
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

      {/* Controls — Row 1: Tabs, Row 2: Search & Filters (never wraps awkwardly) */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 pt-3 pb-0 border-b border-slate-200 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab("certificates")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold border-b-2 transition whitespace-nowrap ${
              activeTab === "certificates"
                ? "border-blue-600 text-blue-700 bg-blue-50/50 rounded-t-lg"
                : "border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50 rounded-t-lg"
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Daftar &amp; Riwayat ({filteredCertificates.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("eligibility")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold border-b-2 transition whitespace-nowrap ${
              activeTab === "eligibility"
                ? "border-blue-600 text-blue-700 bg-blue-50/50 rounded-t-lg"
                : "border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50 rounded-t-lg"
            }`}
          >
            <UserCheck className="w-3.5 h-3.5" />
            Audit Kelayakan ({eligibility.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("verify")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold border-b-2 transition whitespace-nowrap ${
              activeTab === "verify"
                ? "border-blue-600 text-blue-700 bg-blue-50/50 rounded-t-lg"
                : "border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50 rounded-t-lg"
            }`}
          >
            <QrCode className="w-3.5 h-3.5" />
            Verifikasi Sertifikat
          </button>
        </div>

        {activeTab === "certificates" && (
          <div className="p-3.5 bg-slate-50/50 flex flex-col md:flex-row md:items-center gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama pemateri, nomor seri, kategori, program, atau materi..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
              <div className="relative inline-flex items-center">
                <Tag className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  aria-label="Filter kategori sertifikat"
                  className="pl-8 pr-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 max-w-[230px]"
                >
                  <option value="all">Semua Kategori ({certificates.length})</option>
                  {availableCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat} ({categoryCounts.get(cat) || 0})
                    </option>
                  ))}
                </select>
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
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setCategoryFilter("all");
                    setStatusFilter("all");
                  }}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-600 transition whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Tab 1: Issued Certificates — Clean Enterprise Data Table */}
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
              {hasActiveFilters
                ? "Ubah kata kunci pencarian, kategori, atau status untuk melihat sertifikat lainnya."
                : "Buka tab \"Audit Kelayakan\" untuk memeriksa Trainer yang memenuhi syarat atau klik Buat Sertifikat."}
            </p>
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse table-fixed min-w-[980px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="px-1.5 py-3 w-[34px] text-center">No</th>
                    <th className="px-2 py-3 w-[150px]">No. Seri &amp; QR</th>
                    <th className="px-2 py-3 w-[118px]">Pemateri</th>
                    <th className="px-2 py-3 w-[124px]">Kategori</th>
                    <th className="px-2 py-3">Program &amp; Materi</th>
                    <th className="px-2 py-3 w-[104px]">Tanggal</th>
                    <th className="px-1.5 py-3 w-[68px] text-center">Status</th>
                    <th className="px-2 py-3 w-[252px] text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {paginatedCertificates.map((cert, idx) => {
                    const isRevoked = cert.status === "revoked";
                    const rowNumber = (safePage - 1) * pageSize + idx + 1;
                    const certCategory = normalizeTrainerCertCategory(cert.category);
                    return (
                      <tr
                        key={cert.id}
                        className={`align-middle transition-colors ${
                          isRevoked ? "bg-rose-50/25 hover:bg-rose-50/45" : "hover:bg-slate-50/80"
                        }`}
                      >
                        <td className="px-2 py-2.5 text-center text-slate-400 font-medium tabular-nums">
                          {rowNumber}
                        </td>

                        <td className="px-2.5 py-2.5 whitespace-nowrap overflow-hidden">
                          <div className="font-mono font-bold text-slate-900 text-[11px] truncate" title={cert.certificateNumber}>
                            {cert.certificateNumber}
                          </div>
                          <div className="mt-1 flex items-center gap-1">
                            {canIssue && !isRevoked ? (
                              <button
                                type="button"
                                disabled={qrTogglingId === cert.id}
                                onClick={() => void handleToggleQr(cert)}
                                title={
                                  cert.showQrCode === false
                                    ? "Klik untuk mengaktifkan QR Code"
                                    : "Klik untuk menonaktifkan QR Code"
                                }
                                className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[9px] font-bold transition disabled:opacity-50 shrink-0 ${
                                  cert.showQrCode === false
                                    ? "bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100"
                                    : "bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100"
                                }`}
                              >
                                <QrCode className="w-2.5 h-2.5" />
                                {qrTogglingId === cert.id
                                  ? "..."
                                  : cert.showQrCode === false
                                    ? "OFF"
                                    : "ON"}
                              </button>
                            ) : (
                              <span
                                className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[9px] font-bold shrink-0 ${
                                  cert.showQrCode === false
                                    ? "bg-amber-50 border-amber-200 text-amber-800"
                                    : "bg-slate-100 border-slate-200 text-slate-600"
                                }`}
                              >
                                <QrCode className="w-2.5 h-2.5" />
                                {cert.showQrCode === false ? "OFF" : "ON"}
                              </span>
                            )}
                            <span
                              className="font-mono text-[9.5px] text-slate-500 truncate"
                              title={cert.verificationCode}
                            >
                              {cert.verificationCode}
                            </span>
                          </div>
                        </td>

                        <td className="px-2.5 py-2.5 overflow-hidden">
                          <div
                            className="font-semibold text-slate-900 leading-snug truncate"
                            title={cert.trainerName}
                          >
                            {cert.trainerName}
                          </div>
                          {cert.positionTitle ? (
                            <div
                              className="text-[10.5px] text-slate-500 truncate"
                              title={cert.positionTitle}
                            >
                              {cert.positionTitle}
                            </div>
                          ) : null}
                        </td>

                        <td className="px-2.5 py-2.5 overflow-hidden">
                          <span
                            title={certCategory}
                            className={`inline-flex items-center max-w-full px-2 py-0.5 rounded-full text-[10px] font-semibold border truncate ${getTrainerCertCategoryBadgeClass(certCategory)}`}
                          >
                            <span className="truncate">{certCategory}</span>
                          </span>
                        </td>

                        <td className="px-2.5 py-2.5 overflow-hidden">
                          <div className="flex items-center gap-1 min-w-0">
                            <span
                              className="font-semibold text-slate-800 truncate"
                              title={cert.programTitle}
                            >
                              {cert.programTitle}
                            </span>
                            {cert.programUrl && (
                              <a
                                href={cert.programUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Buka tautan program"
                                className="inline-flex items-center text-blue-600 hover:text-blue-700 shrink-0"
                              >
                                <Link2 className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                          <div
                            className="text-[10.5px] text-slate-500 truncate mt-0.5"
                            title={cert.materialTitle}
                          >
                            {cert.materialTitle}
                          </div>
                          <div className="text-[9.5px] text-slate-400 mt-0.5 truncate">
                            TTD: {normalizeTrainerCertSignerName(cert.signerName)}
                          </div>
                        </td>

                        <td className="px-2.5 py-2.5 whitespace-nowrap tabular-nums">
                          <div
                            className="text-[10.5px] text-slate-700"
                            title={`Pematerian: ${formatCertDateId(cert.trainingDate)}`}
                          >
                            <span className="text-slate-400">M:</span>{" "}
                            {formatShortDate(cert.trainingDate)}
                          </div>
                          <div
                            className="text-[10.5px] text-slate-500 mt-0.5"
                            title={`Terbit: ${formatCertDateId(cert.issuedAt)}`}
                          >
                            <span className="text-slate-400">T:</span>{" "}
                            {formatShortDate(cert.issuedAt)}
                          </div>
                        </td>

                        <td className="px-2 py-2.5 text-center">
                          <span
                            title={
                              isRevoked
                                ? `Dibatalkan oleh ${cert.revokedByName || "Head Admin"}: ${cert.revokedReason || "-"}`
                                : "Sertifikat aktif dan valid"
                            }
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border whitespace-nowrap ${
                              isRevoked
                                ? "bg-rose-50 text-rose-700 border-rose-200"
                                : "bg-emerald-50 text-emerald-700 border-emerald-200"
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                isRevoked ? "bg-rose-500" : "bg-emerald-500"
                              }`}
                            />
                            {isRevoked ? "Revoked" : "Valid"}
                          </span>
                        </td>

                        <td className="px-2 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => setPreviewCert(cert)}
                              title="Pratinjau sertifikat"
                              aria-label={`Pratinjau ${cert.certificateNumber}`}
                              className="h-7 w-[26px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 transition"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={pdfExportingId === cert.id}
                              onClick={() => void handleDownloadPdf(cert)}
                              title="Unduh PDF 16:9"
                              aria-label={`Unduh PDF ${cert.certificateNumber}`}
                              className="h-7 px-1.5 inline-flex items-center gap-0.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-semibold disabled:opacity-50 transition"
                            >
                              {pdfExportingId === cert.id ? (
                                <ActionLoading inline label="..." />
                              ) : (
                                <>
                                  <Download className="w-3 h-3" />
                                  <span>PDF</span>
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={pngExportingId === cert.id}
                              onClick={() => handleDownloadAndSavePng(cert)}
                              title="Unduh & simpan PNG 16:9"
                              aria-label={`Unduh PNG ${cert.certificateNumber}`}
                              className="h-7 w-[26px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 disabled:opacity-50 transition"
                            >
                              {pngExportingId === cert.id ? (
                                <ActionLoading inline label="" />
                              ) : (
                                <ImageIcon className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <Link
                              href={`/print/trainer-certificate?id=${encodeURIComponent(cert.id)}`}
                              title="Mode cetak"
                              aria-label={`Cetak ${cert.certificateNumber}`}
                              className="h-7 w-[26px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 transition"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </Link>
                            {canIssue && !isRevoked && (
                              <Link
                                href={`/certifications/${encodeURIComponent(cert.id)}/edit`}
                                title="Edit sertifikat"
                                aria-label={`Edit ${cert.certificateNumber}`}
                                className="h-7 w-[26px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 transition"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </Link>
                            )}
                            {canRevoke && !isRevoked && (
                              <button
                                type="button"
                                onClick={() => {
                                  setRevokeModalCert(cert);
                                  setRevokeReason("");
                                }}
                                title="Batalkan (Revoke) sertifikat"
                                aria-label={`Revoke ${cert.certificateNumber}`}
                                className="h-7 w-[26px] inline-flex items-center justify-center rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 transition"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                disabled={mutating}
                                onClick={() => setDeleteModalCert(cert)}
                                title="Hapus permanen sertifikat & QR (Head Admin)"
                                aria-label={`Hapus permanen ${cert.certificateNumber}`}
                                className="h-7 w-[26px] inline-flex items-center justify-center rounded-lg border border-red-200 bg-red-600 hover:bg-red-700 text-white disabled:opacity-50 transition"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            <div className="px-4 py-3 bg-slate-50/70 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-600">
              <div className="flex flex-wrap items-center gap-3">
                <span>
                  Menampilkan{" "}
                  <strong className="text-slate-900 tabular-nums">
                    {(safePage - 1) * pageSize + 1}–
                    {Math.min(safePage * pageSize, filteredCertificates.length)}
                  </strong>{" "}
                  dari{" "}
                  <strong className="text-slate-900 tabular-nums">
                    {filteredCertificates.length}
                  </strong>{" "}
                  sertifikat
                </span>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
                  Baris:
                  <select
                    value={pageSize}
                    onChange={(e) => setPageSize(Number(e.target.value))}
                    className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700"
                  >
                    <option value={10}>10</option>
                    <option value={25}>25</option>
                    <option value={50}>50</option>
                  </select>
                </label>
              </div>

              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-semibold disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Sebelumnya</span>
                </button>
                <span className="px-2.5 font-semibold text-slate-700 tabular-nums">
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-semibold disabled:opacity-40"
                >
                  <span>Berikutnya</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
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
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${getTrainerCertCategoryBadgeClass(previewCert.category)}`}
                >
                  {normalizeTrainerCertCategory(previewCert.category)}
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
                <button
                  type="button"
                  disabled={pdfExportingId === previewCert.id}
                  onClick={() => void handleDownloadPdf(previewCert)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-50"
                >
                  {pdfExportingId === previewCert.id ? (
                    <ActionLoading inline label="PDF..." />
                  ) : (
                    <>
                      <Download className="w-3.5 h-3.5" />
                      Unduh PDF 16:9
                    </>
                  )}
                </button>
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
                  {mutating ? <ActionLoading inline label="Membatalkan..." /> : "Konfirmasi Revoke"}
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}

      {/* Head Admin Permanent Delete Modal */}
      {deleteModalCert && (
        <ModalPortal onClick={() => !mutating && setDeleteModalCert(null)} zIndex={140}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white rounded-2xl border border-red-200 shadow-2xl overflow-hidden"
          >
            <form onSubmit={handleDeleteSubmit}>
              <div className="p-5 border-b border-red-100 bg-red-50/70">
                <h2 className="text-base font-bold text-red-800 flex items-center gap-2">
                  <Trash2 className="w-4 h-4 shrink-0" />
                  Hapus Permanen Sertifikat &amp; QR Code
                </h2>
                <p className="text-xs text-red-700 mt-1">
                  {deleteModalCert.certificateNumber} — {deleteModalCert.trainerName}
                </p>
              </div>
              <div className="p-5 space-y-2 text-xs text-slate-700 leading-relaxed">
                <p>
                  Tindakan khusus <strong>Head Admin</strong> ini akan menghapus permanen data sertifikat beserta gambar tersimpan dan kode verifikasi QR (
                  <span className="font-mono font-bold text-slate-900">
                    {deleteModalCert.verificationCode}
                  </span>
                  ) dari basis data LMS.
                </p>
                <p className="text-red-700 font-semibold">
                  QR Code tidak akan dapat diverifikasi lagi dan tindakan ini tidak dapat dikembalikan.
                </p>
              </div>
              <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={mutating}
                  onClick={() => setDeleteModalCert(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={mutating}
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold disabled:opacity-50"
                >
                  {mutating ? <ActionLoading inline label="Menghapus..." /> : "Hapus Permanen"}
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}
