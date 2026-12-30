"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRightLeft,
  Award,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Eye,
  FileBadge2,
  FolderOpen,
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
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { ActionLoading, dispatchNavigationStart } from "@/components/loading";
import { PageLoadingView } from "@/components/PageLoadingView";
import { ModalPortal } from "@/components/ui/ModalPortal";
import { TrainerCertificateCardPreview } from "@/components/certifications/TrainerCertificateCardPreview";
import {
  TrainerCertGroupModal,
  type TrainerCertGroupFormPayload,
} from "@/components/certifications/TrainerCertGroupModal";
import { useLMS } from "@/context/LMSContext";
import { useFeedback } from "@/context/FeedbackContext";
import { withCsrfHeaders } from "@/lib/client-csrf";
import type {
  TrainerCertificateGroupRecord,
  TrainerCertificationRecord,
} from "@/lib/lms-types";
import type { TrainerCertGroupSummaryDTO } from "@/lib/server-trainer-cert-groups-store";
import {
  compareTrainerCertSerialDesc,
  formatCertDateId,
  getTrainerCertCategoryBadgeClass,
  normalizeTrainerCertCategory,
  normalizeTrainerCertSignerName,
} from "@/lib/certificate-format";
import {
  buildTrainerCertFilename,
  downloadTrainerCertificatePdf,
  renderTrainerCertificateToPngDataUrl,
  triggerPngDownload,
} from "@/lib/trainer-cert-png";

export default function TrainerCertGroupDetailPage() {
  const params = useParams<{ groupId: string }>();
  const router = useRouter();
  const groupId =
    typeof params?.groupId === "string" ? decodeURIComponent(params.groupId) : "";

  const { currentUser, can, refreshStateFromServer } = useLMS();
  const { notify, confirm } = useFeedback();

  const canIssue = can("issue_trainer_certificate");
  const canRevoke = can("revoke_trainer_certificate");
  const canDelete = can("delete_trainer_certificate");
  const isTrainee = currentUser?.role === "trainee";

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mutating, setMutating] = useState(false);

  const [group, setGroup] = useState<TrainerCertGroupSummaryDTO | null>(null);
  const [allGroups, setAllGroups] = useState<TrainerCertGroupSummaryDTO[]>([]);
  const [certificates, setCertificates] = useState<TrainerCertificationRecord[]>([]);
  const [categories, setCategories] = useState<string[]>([]);

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "valid" | "revoked">("all");
  const [pageSize, setPageSize] = useState<number>(10);
  const [currentPage, setCurrentPage] = useState<number>(1);

  const [previewCert, setPreviewCert] = useState<TrainerCertificationRecord | null>(null);
  const [pngExportingId, setPngExportingId] = useState<string | null>(null);
  const [pdfExportingId, setPdfExportingId] = useState<string | null>(null);
  const [qrTogglingId, setQrTogglingId] = useState<string | null>(null);

  const [editGroupOpen, setEditGroupOpen] = useState(false);
  const [moveModalCert, setMoveModalCert] =
    useState<TrainerCertificationRecord | null>(null);
  const [moveTargetGroupId, setMoveTargetGroupId] = useState<string>("");

  const [revokeModalCert, setRevokeModalCert] =
    useState<TrainerCertificationRecord | null>(null);
  const [revokeReason, setRevokeReason] = useState("");
  const [deleteModalCert, setDeleteModalCert] =
    useState<TrainerCertificationRecord | null>(null);

  const loadGroupData = useCallback(async () => {
    if (!groupId || isTrainee) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(
        `/api/trainer-certificates/groups?groupId=${encodeURIComponent(groupId)}`,
        {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        }
      );
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        group?: TrainerCertGroupSummaryDTO;
        groups?: TrainerCertGroupSummaryDTO[];
        certificates?: TrainerCertificationRecord[];
        categories?: string[];
      };
      if (!res.ok || !json.ok || !json.group) {
        setLoadError(json.error || "Judul Sertifikat tidak ditemukan.");
        setGroup(null);
        return;
      }
      setGroup(json.group);
      setAllGroups(json.groups || []);
      setCertificates(json.certificates || []);
      setCategories(json.categories || []);
    } catch {
      setLoadError("Gagal terhubung ke server saat memuat isi Judul Sertifikat.");
    } finally {
      setLoading(false);
    }
  }, [groupId, isTrainee]);

  useEffect(() => {
    void loadGroupData();
  }, [loadGroupData]);

  const filteredCertificates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return certificates
      .filter((c) => {
        if (statusFilter !== "all" && c.status !== statusFilter) return false;
        if (q) {
          const hay = `${c.trainerName} ${c.certificateNumber} ${c.verificationCode} ${c.programTitle} ${c.materialTitle} ${c.positionTitle}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort(compareTrainerCertSerialDesc);
  }, [certificates, statusFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredCertificates.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedCertificates = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredCertificates.slice(start, start + pageSize);
  }, [filteredCertificates, safePage, pageSize]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, statusFilter, pageSize]);

  const hasActiveFilters = searchQuery.trim() !== "" || statusFilter !== "all";
  const validCount = certificates.filter((c) => c.status === "valid").length;
  const revokedCount = certificates.filter((c) => c.status === "revoked").length;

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

  const handleSaveGroup = async (payload: TrainerCertGroupFormPayload) => {
    if (!group) return;
    setMutating(true);
    try {
      const res = await fetch("/api/trainer-certificates/groups", {
        method: "POST",
        credentials: "same-origin",
        headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          operation: "update_group",
          groupId: group.id,
          ...payload,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        group?: TrainerCertificateGroupRecord;
      };
      if (!res.ok || !json.ok) {
        notify({
          type: "error",
          title: "Gagal Memperbarui Judul",
          message: json.error || "Periksa kembali data Judul Sertifikat.",
        });
        return;
      }
      setEditGroupOpen(false);
      notify({
        type: "success",
        title: "Judul Sertifikat Diperbarui",
        message: `Perubahan pada "${payload.title}" berhasil disimpan.`,
      });
      await loadGroupData();
    } finally {
      setMutating(false);
    }
  };

  const handleDeleteGroup = async () => {
    if (!group) return;
    const ok = await confirm({
      title: `Hapus Judul "${group.title}"?`,
      message:
        certificates.length > 0
          ? `Judul ini berisi ${certificates.length} sertifikat. Sertifikat di dalamnya tidak dihapus permanen, melainkan akan dikelompokkan kembali berdasarkan kategorinya.`
          : "Judul Sertifikat kosong ini akan dihapus permanen.",
      confirmLabel: "Ya, Hapus Judul",
      cancelLabel: "Batal",
      variant: "danger",
    });
    if (!ok) return;

    setMutating(true);
    try {
      const res = await fetch("/api/trainer-certificates/groups", {
        method: "POST",
        credentials: "same-origin",
        headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          operation: "delete_group",
          groupId: group.id,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        notify({
          type: "error",
          title: "Gagal Menghapus Judul",
          message: json.error || "Tidak dapat menghapus Judul Sertifikat.",
        });
        return;
      }
      notify({
        type: "success",
        title: "Judul Sertifikat Dihapus",
        message: `"${group.title}" berhasil dihapus.`,
      });
      dispatchNavigationStart("/certifications?tab=pemateri");
      router.push("/certifications?tab=pemateri");
    } finally {
      setMutating(false);
    }
  };

  const handleMoveCertSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moveModalCert || !moveTargetGroupId || moveTargetGroupId === groupId) return;
    setMutating(true);
    try {
      const res = await fetch("/api/trainer-certificates/groups", {
        method: "POST",
        credentials: "same-origin",
        headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          operation: "move_cert_to_group",
          certId: moveModalCert.id,
          groupId: moveTargetGroupId,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        notify({
          type: "error",
          title: "Gagal Memindahkan Sertifikat",
          message: json.error || "Tidak dapat memindahkan sertifikat.",
        });
        return;
      }
      const targetName =
        allGroups.find((g) => g.id === moveTargetGroupId)?.title || "Judul tujuan";
      notify({
        type: "success",
        title: "Sertifikat Dipindahkan",
        message: `${moveModalCert.certificateNumber} dipindahkan ke "${targetName}".`,
      });
      setMoveModalCert(null);
      setMoveTargetGroupId("");
      await loadGroupData();
    } finally {
      setMutating(false);
    }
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
          await loadGroupData();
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
          message: json.error || "Tidak dapat memperbarui visibilitas QR.",
        });
        return;
      }
      setCertificates((prev) =>
        prev.map((item) => (item.id === cert.id ? json.certificate! : item))
      );
      setPreviewCert((prev) => (prev?.id === cert.id ? json.certificate! : prev));
      notify({
        type: "success",
        title: nextShowQr ? "QR Diaktifkan (ON)" : "QR Dinonaktifkan (OFF)",
        message: `Sertifikat ${cert.certificateNumber} diperbarui.`,
      });
    } finally {
      setQrTogglingId(null);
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
        message: `Sertifikat ${revokeModalCert.certificateNumber} tidak valid saat diverifikasi.`,
      });
      setRevokeModalCert(null);
      setRevokeReason("");
      await Promise.all([loadGroupData(), refreshStateFromServer({ silent: true })]);
    } finally {
      setMutating(false);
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
        message: `Sertifikat ${targetNumber} telah dihapus permanen.`,
      });
      setDeleteModalCert(null);
      setPreviewCert((prev) => (prev?.id === targetId ? null : prev));
      await Promise.all([loadGroupData(), refreshStateFromServer({ silent: true })]);
    } finally {
      setMutating(false);
    }
  };

  if (isTrainee) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 max-w-xl mx-auto text-center space-y-4">
        <ShieldAlert className="w-10 h-10 text-rose-600 mx-auto" />
        <h1 className="text-lg font-bold text-slate-900">Akses Terbatas</h1>
        <p className="text-xs text-slate-600">
          Bagian Sertifikat Pemateri hanya dapat diakses oleh Trainer, Admin, dan Kepala Admin.
        </p>
        <Link
          href="/certifications?tab=participants"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Buka Sertifikat &amp; Rapor Peserta
        </Link>
      </div>
    );
  }

  if (loading) {
    return (
      <PageLoadingView
        variant="workspace"
        title="Memuat Isi Judul Sertifikat..."
        subtitle="Mengambil daftar sertifikat pemateri pada kelompok ini..."
      />
    );
  }

  if (loadError || !group) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 max-w-xl mx-auto text-center space-y-4">
        <ShieldAlert className="w-10 h-10 text-rose-600 mx-auto" />
        <h1 className="text-lg font-bold text-slate-900">Judul Sertifikat Tidak Ditemukan</h1>
        <p className="text-xs text-slate-600">{loadError || "Data judul tidak tersedia."}</p>
        <Link
          href="/certifications?tab=pemateri"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Kembali ke Daftar Judul
        </Link>
      </div>
    );
  }

  const otherGroups = allGroups.filter((g) => g.id !== group.id);
  const canDeleteGroup = canDelete || currentUser?.role === "admin";

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      {/* Header & Breadcrumb */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
        <nav className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
          <Link
            href="/certifications"
            onClick={() => dispatchNavigationStart("/certifications")}
            className="hover:text-blue-700 font-medium"
          >
            Sertifikat &amp; Rapor
          </Link>
          <span>/</span>
          <Link
            href="/certifications?tab=pemateri"
            onClick={() => dispatchNavigationStart("/certifications?tab=pemateri")}
            className="hover:text-blue-700 font-medium"
          >
            Sertifikat Pemateri
          </Link>
          <span>/</span>
          <span className="text-slate-900 font-semibold truncate max-w-[320px]">
            {group.title}
          </span>
        </nav>

        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center shrink-0">
              <FolderOpen className="w-5 h-5" />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold text-slate-900 tracking-tight break-words">
                  {group.title}
                </h1>
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${getTrainerCertCategoryBadgeClass(group.category)}`}
                >
                  {normalizeTrainerCertCategory(group.category)}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-600">
                {group.description ||
                  "Kelola seluruh sertifikat pemateri yang terdaftar di bawah Judul Sertifikat ini."}
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-slate-500">
                <span>
                  Default TTD:{" "}
                  <strong className="text-slate-800">
                    {normalizeTrainerCertSignerName(group.defaultSignerName)}
                  </strong>
                </span>
                <span>•</span>
                <span>
                  Default QR:{" "}
                  <strong className="text-slate-800">
                    {group.defaultShowQr === false ? "OFF" : "ON"}
                  </strong>
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Link
              href="/certifications?tab=pemateri"
              onClick={() => dispatchNavigationStart("/certifications?tab=pemateri")}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Kembali ke Daftar Judul
            </Link>
            <button
              type="button"
              onClick={() => void loadGroupData()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              Muat Ulang
            </button>
            {canIssue && (
              <>
                <button
                  type="button"
                  onClick={() => setEditGroupOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  Edit Judul
                </button>
                <Link
                  href={`/certifications/create?groupId=${encodeURIComponent(group.id)}`}
                  onClick={() =>
                    dispatchNavigationStart(
                      `/certifications/create?groupId=${encodeURIComponent(group.id)}`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Terbitkan Sertifikat
                </Link>
                <Link
                  href={`/certifications/bulk?groupId=${encodeURIComponent(group.id)}`}
                  onClick={() =>
                    dispatchNavigationStart(
                      `/certifications/bulk?groupId=${encodeURIComponent(group.id)}`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold transition"
                >
                  <Layers className="w-3.5 h-3.5" />
                  Terbitkan Bulk
                </Link>
              </>
            )}
            {canDeleteGroup && (
              <button
                type="button"
                disabled={mutating}
                onClick={() => void handleDeleteGroup()}
                title="Hapus Judul Sertifikat"
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Hapus Judul
              </button>
            )}
          </div>
        </div>
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-3 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <p className="text-xs font-medium text-slate-500">Total di Judul Ini</p>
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
      </div>

      {/* Search & Status Filter */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 flex flex-col sm:flex-row sm:items-center gap-2.5">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari nama pemateri, nomor seri, program, atau materi dalam judul ini..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50/50 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          />
        </div>
        <div className="flex items-center gap-2 shrink-0">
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
                setStatusFilter("all");
              }}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-600"
            >
              <RotateCcw className="w-3 h-3" />
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Table of Certificates in This Group */}
      {filteredCertificates.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-12 text-center space-y-3">
          <Award className="w-9 h-9 text-slate-400 mx-auto" />
          <h3 className="text-sm font-semibold text-slate-900">
            {hasActiveFilters
              ? "Tidak ada sertifikat yang cocok dengan filter"
              : "Belum ada sertifikat di dalam Judul Sertifikat ini"}
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {hasActiveFilters
              ? "Ubah kata kunci pencarian atau reset filter status."
              : "Terbitkan sertifikat baru secara satuan atau bulk langsung ke dalam judul ini."}
          </p>
          {canIssue && !hasActiveFilters && (
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              <Link
                href={`/certifications/create?groupId=${encodeURIComponent(group.id)}`}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                Terbitkan Sertifikat
              </Link>
              <Link
                href={`/certifications/bulk?groupId=${encodeURIComponent(group.id)}`}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold"
              >
                <Layers className="w-3.5 h-3.5" />
                Terbitkan Bulk
              </Link>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse table-fixed min-w-[960px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="px-1.5 py-3 w-[36px] text-center">No</th>
                  <th className="px-2.5 py-3 w-[160px]">No. Seri &amp; QR</th>
                  <th className="px-2.5 py-3 w-[150px]">Pemateri</th>
                  <th className="px-2.5 py-3">Program &amp; Materi</th>
                  <th className="px-2.5 py-3 w-[112px]">Tanggal</th>
                  <th className="px-2 py-3 w-[74px] text-center">Status</th>
                  <th className="px-2.5 py-3 w-[280px] text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {paginatedCertificates.map((cert, idx) => {
                  const isRevoked = cert.status === "revoked";
                  const rowNumber = (safePage - 1) * pageSize + idx + 1;
                  return (
                    <tr
                      key={cert.id}
                      className={`align-middle transition-colors ${
                        isRevoked
                          ? "bg-rose-50/25 hover:bg-rose-50/45"
                          : "hover:bg-slate-50/80"
                      }`}
                    >
                      <td className="px-1.5 py-2.5 text-center text-slate-400 font-medium tabular-nums">
                        {rowNumber}
                      </td>
                      <td className="px-2.5 py-2.5 whitespace-nowrap overflow-hidden">
                        <div
                          className="font-mono font-bold text-slate-900 text-[11px] truncate"
                          title={cert.certificateNumber}
                        >
                          {cert.certificateNumber}
                        </div>
                        <div className="mt-1 flex items-center gap-1">
                          {canIssue && !isRevoked ? (
                            <button
                              type="button"
                              disabled={qrTogglingId === cert.id}
                              onClick={() => void handleToggleQr(cert)}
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
                        <div className="text-[10.5px] text-slate-700">
                          <span className="text-slate-400">M:</span>{" "}
                          {formatShortDate(cert.trainingDate)}
                        </div>
                        <div className="text-[10.5px] text-slate-500 mt-0.5">
                          <span className="text-slate-400">T:</span>{" "}
                          {formatShortDate(cert.issuedAt)}
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-center">
                        <span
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
                      <td className="px-2.5 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setPreviewCert(cert)}
                            title="Pratinjau sertifikat"
                            className="h-7 w-[26px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={pdfExportingId === cert.id}
                            onClick={() => void handleDownloadPdf(cert)}
                            title="Unduh PDF 16:9"
                            className="h-7 px-1.5 inline-flex items-center gap-0.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-semibold disabled:opacity-50"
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
                            onClick={() => void handleDownloadAndSavePng(cert)}
                            title="Unduh & simpan PNG 16:9"
                            className="h-7 w-[26px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 disabled:opacity-50"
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
                            className="h-7 w-[26px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </Link>
                          {canIssue && !isRevoked && (
                            <Link
                              href={`/certifications/${encodeURIComponent(cert.id)}/edit`}
                              title="Edit sertifikat"
                              className="h-7 w-[26px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </Link>
                          )}
                          {canIssue && otherGroups.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setMoveModalCert(cert);
                                setMoveTargetGroupId(otherGroups[0]?.id || "");
                              }}
                              title="Pindah ke Judul Sertifikat lain"
                              className="h-7 w-[26px] inline-flex items-center justify-center rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700"
                            >
                              <ArrowRightLeft className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canRevoke && !isRevoked && (
                            <button
                              type="button"
                              onClick={() => {
                                setRevokeModalCert(cert);
                                setRevokeReason("");
                              }}
                              title="Batalkan (Revoke) sertifikat"
                              className="h-7 w-[26px] inline-flex items-center justify-center rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              disabled={mutating}
                              onClick={() => setDeleteModalCert(cert)}
                              title="Hapus permanen sertifikat & QR"
                              className="h-7 w-[26px] inline-flex items-center justify-center rounded-lg border border-red-200 bg-red-600 hover:bg-red-700 text-white disabled:opacity-50"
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
              <select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700"
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
              </select>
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
      )}

      {/* Edit Group Modal */}
      <TrainerCertGroupModal
        open={editGroupOpen}
        mode="edit"
        group={group}
        categories={categories}
        saving={mutating}
        onClose={() => setEditGroupOpen(false)}
        onSubmit={handleSaveGroup}
      />

      {/* Move Certificate to Another Group Modal */}
      {moveModalCert && (
        <ModalPortal onClick={() => !mutating && setMoveModalCert(null)} zIndex={140}>
          <form
            onSubmit={handleMoveCertSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
          >
            <div className="p-5 border-b border-slate-200">
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <ArrowRightLeft className="w-4 h-4 text-indigo-600" />
                Pindahkan ke Judul Sertifikat Lain
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                {moveModalCert.certificateNumber} — {moveModalCert.trainerName}
              </p>
            </div>
            <div className="p-5 space-y-2 text-xs">
              <label className="block font-semibold text-slate-700">
                Pilih Judul Sertifikat Tujuan *
              </label>
              <select
                required
                value={moveTargetGroupId}
                onChange={(e) => setMoveTargetGroupId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white"
              >
                {otherGroups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.title} ({g.category}) — {g.totalCount} sertifikat
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-500">
                Kategori sertifikat akan ikut diselaraskan dengan kategori Judul Sertifikat tujuan.
              </p>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                disabled={mutating}
                onClick={() => setMoveModalCert(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={mutating || !moveTargetGroupId}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                {mutating ? <ActionLoading inline label="Memindahkan..." /> : "Pindahkan"}
              </button>
            </div>
          </form>
        </ModalPortal>
      )}

      {/* Preview Modal */}
      {previewCert && (
        <ModalPortal onClick={() => setPreviewCert(null)} zIndex={140}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl bg-slate-50 rounded-2xl border border-slate-200 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
          >
            <div className="px-5 py-3.5 bg-white border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <FileBadge2 className="w-4 h-4 text-blue-600 shrink-0" />
                <span className="font-mono text-xs font-bold text-slate-900 truncate">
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
                <button
                  type="button"
                  disabled={pngExportingId === previewCert.id}
                  onClick={() => void handleDownloadAndSavePng(previewCert)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold disabled:opacity-50"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  Unduh PNG
                </button>
                <Link
                  href={`/print/trainer-certificate?id=${encodeURIComponent(previewCert.id)}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Cetak
                </Link>
                <button
                  type="button"
                  disabled={pdfExportingId === previewCert.id}
                  onClick={() => void handleDownloadPdf(previewCert)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  Unduh PDF
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewCert(null)}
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

      {/* Permanent Delete Modal */}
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
                  Tindakan ini akan menghapus permanen sertifikat beserta kode verifikasi QR (
                  <span className="font-mono font-bold text-slate-900">
                    {deleteModalCert.verificationCode}
                  </span>
                  ).
                </p>
                <p className="text-red-700 font-semibold">
                  Tindakan ini tidak dapat dibatalkan.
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
