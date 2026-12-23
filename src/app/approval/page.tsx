"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Archive,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  ExternalLink,
  Eye,
  Filter,
  FolderKanban,
  History,
  Library,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { useLMS } from "@/context/LMSContext";
import { useFeedback } from "@/context/FeedbackContext";
import { getApprovalBadgeMeta, requiresApprovalReason } from "@/lib/lms-approval";
import type { ApprovalEntityType, ApprovalHistoryEntry, ApprovalStatus } from "@/lib/lms-types";
import { withCsrfHeaders } from "@/lib/client-csrf";
import type { UnifiedApprovalQueueItem } from "@/app/api/approval/route";
import { ModalPortal } from "@/components/ui/ModalPortal";
import { ActionLoading } from "@/components/loading";

interface ApprovalSummaryStats {
  total: number;
  draft: number;
  pendingApproval: number;
  underReview: number;
  revisionRequired: number;
  approved: number;
  rejected: number;
  archived: number;
  pendingActionCount: number;
}

const ENTITY_TYPE_META: Record<
  ApprovalEntityType,
  { label: string; badgeClass: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  module: {
    label: "Modul Pelatihan",
    badgeClass: "bg-blue-50 text-blue-700 border-blue-200",
    Icon: BookOpen,
  },
  program: {
    label: "Future Leader",
    badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
    Icon: FolderKanban,
  },
  quiz: {
    label: "Assessment / Quiz",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
    Icon: ClipboardCheck,
  },
  library: {
    label: "Pustaka Kerja",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
    Icon: Library,
  },
  material: {
    label: "Materi Pembelajaran",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    Icon: BookOpen,
  },
};

export default function ApprovalCenterPage() {
  const { currentUser, refreshStateFromServer, refreshServerNotifications } = useLMS();
  const { notify } = useFeedback();

  const [items, setItems] = useState<UnifiedApprovalQueueItem[]>([]);
  const [histories, setHistories] = useState<ApprovalHistoryEntry[]>([]);
  const [summary, setSummary] = useState<ApprovalSummaryStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [activeTab, setActiveTab] = useState<"queue" | "history">("queue");
  const [entityFilter, setEntityFilter] = useState<"all" | ApprovalEntityType>("all");
  const [statusFilter, setStatusFilter] = useState<"actionable" | "all" | ApprovalStatus>("actionable");
  const [searchQuery, setSearchQuery] = useState("");

  const [decisionModal, setDecisionModal] = useState<{
    item: UnifiedApprovalQueueItem;
    operation: "start_review" | "decide" | "restore_draft";
    toStatus: ApprovalStatus;
  } | null>(null);
  const [decisionReason, setDecisionReason] = useState("");
  const [decisionNotes, setDecisionNotes] = useState("");

  const loadQueue = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/approval", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        items?: UnifiedApprovalQueueItem[];
        histories?: ApprovalHistoryEntry[];
        summary?: ApprovalSummaryStats;
      };
      if (!res.ok || !json.ok) {
        notify({
          type: "error",
          title: "Gagal Memuat Antrean Approval",
          message: json.error || "Periksa koneksi ke server LMS.",
        });
        return;
      }
      setItems(json.items || []);
      setHistories(json.histories || []);
      setSummary(json.summary || null);
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items
      .filter((item) => {
        if (entityFilter !== "all" && item.entityType !== entityFilter) return false;
        if (statusFilter === "actionable") {
          if (
            item.approvalStatus !== "Pending Approval" &&
            item.approvalStatus !== "Under Review"
          ) {
            return false;
          }
        } else if (statusFilter !== "all" && item.approvalStatus !== statusFilter) {
          return false;
        }
        if (q) {
          const hay = `${item.title} ${item.subtitle} ${item.ownerName} ${item.submittedByName || ""} ${item.categoryLabel}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const rank = (s: ApprovalStatus) =>
          s === "Pending Approval" ? 0 : s === "Under Review" ? 1 : s === "Revision Required" ? 2 : s === "Draft" ? 3 : 4;
        return rank(a.approvalStatus) - rank(b.approvalStatus);
      });
  }, [items, entityFilter, statusFilter, searchQuery]);

  const filteredHistories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return histories.filter((h) => {
      if (entityFilter !== "all" && h.entityType !== entityFilter) return false;
      if (q) {
        const hay = `${h.entityTitle} ${h.actorName} ${h.fromStatus} ${h.toStatus} ${h.reason || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [histories, entityFilter, searchQuery]);

  const openDecisionModal = (
    item: UnifiedApprovalQueueItem,
    operation: "start_review" | "decide" | "restore_draft",
    toStatus: ApprovalStatus
  ) => {
    setDecisionModal({ item, operation, toStatus });
    setDecisionReason("");
    setDecisionNotes("");
  };

  const handleConfirmDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decisionModal) return;
    const { item, operation, toStatus } = decisionModal;

    if (requiresApprovalReason(toStatus) && decisionReason.trim().length < 5) {
      notify({
        type: "warning",
        message: "Alasan penolakan atau instruksi revisi minimal 5 karakter wajib diisi.",
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/approval", {
        method: "POST",
        credentials: "same-origin",
        headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          operation,
          entityType: item.entityType,
          entityId: item.entityId,
          toStatus,
          reason: decisionReason.trim(),
          notes: decisionNotes.trim(),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        notify({
          type: "error",
          title: "Keputusan Gagal Disimpan",
          message: json.error || "Terjadi kesalahan saat memperbarui status approval.",
        });
        return;
      }
      notify({
        type: toStatus === "Approved" ? "success" : toStatus === "Rejected" ? "warning" : "info",
        title: "Status Persetujuan Diperbarui",
        message: `"${item.title}" diubah menjadi ${toStatus}.`,
      });
      setDecisionModal(null);
      await Promise.all([
        loadQueue(),
        refreshStateFromServer({ silent: true }),
        refreshServerNotifications(),
      ]);
    } finally {
      setSubmitting(false);
    }
  };

  const isHeadAdmin = currentUser?.role === "kepala_admin";

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-bold text-slate-900 tracking-tight">
                Head Admin Approval Center
              </h1>
              <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                Governance & Publikasi
              </span>
            </div>
            <p className="text-sm text-slate-600 mt-1">
              Otorisasi terpusat sebelum Modul Pelatihan, Program Megavision Future Leader, Assessment, dan Pustaka Kerja dibuka untuk Trainee.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadQueue()}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition disabled:opacity-50"
          >
            {loading ? (
              <ActionLoading inline label="Memuat Ulang Antrean..." />
            ) : (
              <>
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Muat Ulang Antrean</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* KPI Metrics */}
      {summary && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <p className="text-xs font-medium text-slate-500">Menunggu Keputusan</p>
            <p className="mt-1 text-2xl font-bold text-amber-600 tabular-nums">
              {summary.pendingActionCount}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              {summary.pendingApproval} Pending · {summary.underReview} Under Review
            </p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <p className="text-xs font-medium text-slate-500">Approved (Aktif)</p>
            <p className="mt-1 text-2xl font-bold text-emerald-600 tabular-nums">
              {summary.approved}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">Dapat diakses Trainee</p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <p className="text-xs font-medium text-slate-500">Perlu Revisi</p>
            <p className="mt-1 text-2xl font-bold text-orange-600 tabular-nums">
              {summary.revisionRequired}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">Dikembalikan ke pembuat</p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <p className="text-xs font-medium text-slate-500">Ditolak</p>
            <p className="mt-1 text-2xl font-bold text-rose-600 tabular-nums">
              {summary.rejected}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">Tercatat dengan alasan</p>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4 col-span-2 lg:col-span-1">
            <p className="text-xs font-medium text-slate-500">Draft & Diarsipkan</p>
            <p className="mt-1 text-2xl font-bold text-slate-700 tabular-nums">
              {summary.draft + summary.archived}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              {summary.draft} Draft · {summary.archived} Arsip
            </p>
          </div>
        </div>
      )}

      {/* Navigation Tabs + Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("queue")}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition ${activeTab === "queue"
                  ? "bg-blue-600 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200/70"
                }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Antrean Persetujuan ({filteredItems.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("history")}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition ${activeTab === "history"
                  ? "bg-blue-600 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200/70"
                }`}
            >
              <History className="w-3.5 h-3.5" />
              Riwayat Approval ({filteredHistories.length})
            </button>
          </div>

          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari judul, pengaju, modul..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500 inline-flex items-center gap-1 mr-1">
            <Filter className="w-3.5 h-3.5" /> Entitas:
          </span>
          {(["all", "module", "program", "quiz", "library"] as const).map((et) => (
            <button
              key={et}
              type="button"
              onClick={() => setEntityFilter(et)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition ${entityFilter === et
                  ? "bg-slate-900 text-white border-slate-900"
                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                }`}
            >
              {et === "all" ? "Semua Entitas" : ENTITY_TYPE_META[et].label}
            </button>
          ))}

          {activeTab === "queue" && (
            <>
              <span className="text-xs font-medium text-slate-500 ml-2">Status:</span>
              <select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as "actionable" | "all" | ApprovalStatus)
                }
                aria-label="Filter status persetujuan"
                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              >
                <option value="actionable">Butuh Keputusan (Pending & Review)</option>
                <option value="all">Semua Status</option>
                <option value="Pending Approval">Pending Approval</option>
                <option value="Under Review">Under Review</option>
                <option value="Revision Required">Revision Required</option>
                <option value="Approved">Approved</option>
                <option value="Rejected">Rejected</option>
                <option value="Draft">Draft</option>
                <option value="Archived">Archived</option>
              </select>
            </>
          )}
        </div>
      </div>

      {/* Queue View */}
      {activeTab === "queue" ? (
        loading ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
            Memuat antrean persetujuan...
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-12 text-center space-y-2">
            <ShieldCheck className="w-8 h-8 text-slate-400 mx-auto" />
            <h3 className="text-sm font-semibold text-slate-900">
              Tidak ada item pada filter ini
            </h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Ubah filter status menjadi &ldquo;Semua Status&rdquo; untuk memeriksa seluruh modul, program Future Leader, assessment, atau pustaka kerja.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredItems.map((item) => {
              const typeMeta = ENTITY_TYPE_META[item.entityType];
              const badgeMeta = getApprovalBadgeMeta(item.approvalStatus);
              const TypeIcon = typeMeta.Icon;

              return (
                <div
                  key={item.key}
                  className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:border-slate-300 transition"
                >
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${typeMeta.badgeClass}`}
                      >
                        <TypeIcon className="w-3 h-3" />
                        {typeMeta.label}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${badgeMeta.badgeClass}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${badgeMeta.dotClass}`} />
                        {badgeMeta.label}
                      </span>
                      {item.submittedAt && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                          <Clock className="w-3 h-3" />
                          Diajukan: {item.submittedAt.slice(0, 16).replace("T", " ")}
                        </span>
                      )}
                    </div>

                    <div>
                      <h3 className="text-base font-bold text-slate-900 leading-snug">
                        {item.title}
                      </h3>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {item.subtitle} · Pemilik: <span className="font-medium text-slate-800">{item.ownerName}</span>
                        {item.submittedByName ? ` · Pengaju: ${item.submittedByName}` : ""}
                      </p>
                    </div>

                    {(item.rejectionReason || item.approvalNotes) && (
                      <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-700">
                        <span className="font-semibold text-slate-800">
                          {item.rejectionReason ? "Catatan Revisi / Penolakan: " : "Catatan: "}
                        </span>
                        {item.rejectionReason || item.approvalNotes}
                      </div>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Link
                      href={item.actionUrl}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Periksa Item
                    </Link>

                    {isHeadAdmin && (
                      <>
                        {item.approvalStatus === "Pending Approval" && (
                          <button
                            type="button"
                            onClick={() =>
                              openDecisionModal(item, "start_review", "Under Review")
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold transition"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Mulai Review
                          </button>
                        )}

                        {item.approvalStatus !== "Approved" && (
                          <button
                            type="button"
                            onClick={() => openDecisionModal(item, "decide", "Approved")}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Approve
                          </button>
                        )}

                        {item.approvalStatus !== "Revision Required" &&
                          item.approvalStatus !== "Archived" && (
                            <button
                              type="button"
                              onClick={() =>
                                openDecisionModal(item, "decide", "Revision Required")
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-orange-200 bg-orange-50 hover:bg-orange-100 text-orange-700 text-xs font-semibold transition"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              Revisi
                            </button>
                          )}

                        {item.approvalStatus !== "Rejected" &&
                          item.approvalStatus !== "Archived" && (
                            <button
                              type="button"
                              onClick={() => openDecisionModal(item, "decide", "Rejected")}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold transition"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              Tolak
                            </button>
                          )}

                        {item.approvalStatus !== "Archived" && (
                          <button
                            type="button"
                            onClick={() => openDecisionModal(item, "decide", "Archived")}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-xs font-medium transition"
                            title="Arsipkan"
                          >
                            <Archive className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : (
        /* History Tab */
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          {filteredHistories.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Belum ada riwayat perubahan persetujuan tercatat.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-4">Waktu</th>
                    <th className="py-3 px-4">Entitas</th>
                    <th className="py-3 px-4">Perubahan Status</th>
                    <th className="py-3 px-4">Aktor</th>
                    <th className="py-3 px-4">Catatan / Alasan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredHistories.map((h) => {
                    const tMeta = ENTITY_TYPE_META[h.entityType] || ENTITY_TYPE_META.module;
                    const fromMeta = getApprovalBadgeMeta(h.fromStatus);
                    const toMeta = getApprovalBadgeMeta(h.toStatus);
                    return (
                      <tr key={h.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 text-slate-500 whitespace-nowrap tabular-nums">
                          {h.createdAt.slice(0, 16).replace("T", " ")}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{h.entityTitle}</div>
                          <div className="text-[11px] text-slate-500">{tMeta.label}</div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-medium border ${fromMeta.badgeClass}`}
                            >
                              {fromMeta.label}
                            </span>
                            <span className="text-slate-400">→</span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${toMeta.badgeClass}`}
                            >
                              {toMeta.label}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-800">{h.actorName}</div>
                          <div className="text-[11px] text-slate-500">{h.actorRole}</div>
                        </td>
                        <td className="py-3 px-4 text-slate-600 max-w-sm">
                          {h.reason || "-"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Decision Confirmation Modal */}
      {decisionModal && (
        <ModalPortal onClick={() => !submitting && setDecisionModal(null)} zIndex={140}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
          >
            <form onSubmit={handleConfirmDecision}>
              <div className="p-5 sm:p-6 border-b border-slate-200">
                <p className="text-xs font-semibold uppercase tracking-wider text-blue-600">
                  Konfirmasi Keputusan Head Admin
                </p>
                <h2 className="mt-1 text-lg font-bold text-slate-900">
                  {decisionModal.item.title}
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  Status akan diubah dari{" "}
                  <span className="font-semibold">{decisionModal.item.approvalStatus}</span> menjadi{" "}
                  <span className="font-semibold text-slate-900">{decisionModal.toStatus}</span>.
                </p>
              </div>

              <div className="p-5 sm:p-6 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {requiresApprovalReason(decisionModal.toStatus)
                      ? "Alasan Penolakan / Instruksi Revisi *"
                      : "Catatan Keputusan (Opsional)"}
                  </label>
                  <textarea
                    rows={3}
                    required={requiresApprovalReason(decisionModal.toStatus)}
                    value={decisionReason}
                    onChange={(e) => setDecisionReason(e.target.value)}
                    placeholder={
                      requiresApprovalReason(decisionModal.toStatus)
                        ? "Tuliskan detail poin perbaikan atau alasan penolakan yang jelas untuk Admin/Trainer..."
                        : "Tambahkan catatan pemeriksaan jika diperlukan..."
                    }
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="px-5 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setDecisionModal(null)}
                  className="px-4 py-2 text-xs font-medium rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`px-4 py-2 text-xs font-semibold rounded-xl text-white transition disabled:opacity-50 ${decisionModal.toStatus === "Approved"
                      ? "bg-emerald-600 hover:bg-emerald-700"
                      : decisionModal.toStatus === "Rejected"
                        ? "bg-rose-600 hover:bg-rose-700"
                        : decisionModal.toStatus === "Revision Required"
                          ? "bg-orange-600 hover:bg-orange-700"
                          : "bg-blue-600 hover:bg-blue-700"
                    }`}
                >
                  {submitting ? "Menyimpan..." : `Tetapkan ${decisionModal.toStatus}`}
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}
