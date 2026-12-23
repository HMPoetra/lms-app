"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookOpen,
  Briefcase,
  Building2,
  ExternalLink,
  Eye,
  FileText,
  Layers,
  Lock,
  Paperclip,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Video,
} from "lucide-react";
import { LibraryItemFormModal } from "@/components/library/LibraryItemFormModal";
import { LibraryResourceFormModal } from "@/components/library/LibraryResourceFormModal";
import { ContentLoading, dispatchNavigationStart } from "@/components/loading";
import { useFeedback } from "@/context/FeedbackContext";
import { useLanguage } from "@/context/LanguageContext";
import { useLMS } from "@/context/LMSContext";
import { getApprovalBadgeMeta, normalizeApprovalStatus } from "@/lib/lms-approval";
import {
  ALLOWED_LIBRARY_CATEGORIES,
  LIBRARY_ALL_DIVISIONS_LABEL,
  LIBRARY_CATEGORY_META,
  LibraryCategory,
  LibraryItemRecord,
  LibraryResourceItem,
  resolveLibraryResourceDisplayTitle,
} from "@/lib/library-types";
import { withCsrfHeaders } from "@/lib/client-csrf";

const CATEGORY_ICON_MAP: Record<
  LibraryCategory,
  React.ComponentType<{ className?: string }>
> = {
  video: Video,
  pdf: FileText,
  modul_kerja: Briefcase,
  tutorial: BookOpen,
};

const SECTION_BORDER_TOP: Record<LibraryCategory, string> = {
  video: "border-t-4 border-t-blue-500",
  pdf: "border-t-4 border-t-rose-500",
  modul_kerja: "border-t-4 border-t-emerald-500",
  tutorial: "border-t-4 border-t-amber-500",
};

export default function LibraryManageResourcesPage() {
  const params = useParams();
  const { tr } = useLanguage();
  const { notify, confirm } = useFeedback();
  const { currentUser, submitForApproval, decideApproval } = useLMS();

  const rawId = Array.isArray(params?.id) ? params.id[0] : params?.id;
  const itemId = rawId && /^\d+$/.test(rawId) ? Number(rawId) : null;

  const [item, setItem] = useState<LibraryItemRecord | null>(null);
  const [divisions, setDivisions] = useState<string[]>([LIBRARY_ALL_DIVISIONS_LABEL]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mutating, setMutating] = useState(false);

  const [metaModalOpen, setMetaModalOpen] = useState(false);
  const [resModalOpen, setResModalOpen] = useState(false);
  const [resModalMode, setResModalMode] = useState<"create" | "edit">("create");
  const [resInitialCategory, setResInitialCategory] = useState<LibraryCategory>("video");
  const [resEditIndex, setResEditIndex] = useState<number | null>(null);

  const fetchItem = useCallback(async () => {
    if (!itemId) {
      setLoading(false);
      setErrorMsg(tr("Materi pustaka tidak ditemukan.", "Library entry not found."));
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/library/${itemId}`, {
        method: "GET",
        cache: "no-store",
      });
      const data = (await res.json()) as {
        ok?: boolean;
        item?: LibraryItemRecord;
        divisions?: string[];
        error?: string;
      };

      if (!res.ok || !data.ok || !data.item) {
        setItem(null);
        setErrorMsg(
          data.error ||
          tr("Gagal memuat materi pustaka.", "Failed to load library entry.")
        );
        return;
      }

      setItem(data.item);
      setDivisions(
        Array.isArray(data.divisions) && data.divisions.length > 0
          ? data.divisions
          : [LIBRARY_ALL_DIVISIONS_LABEL]
      );
    } catch {
      setErrorMsg(
        tr(
          "Gangguan jaringan saat memuat pustaka. Coba lagi.",
          "Network error while loading library entry. Please retry."
        )
      );
    } finally {
      setLoading(false);
    }
  }, [itemId, tr]);

  useEffect(() => {
    void fetchItem();
  }, [fetchItem]);

  const canPin =
    currentUser?.role === "kepala_admin" || currentUser?.role === "admin";

  const persistResources = async (
    nextResources: LibraryResourceItem[],
    successMsg?: string
  ) => {
    if (!item) return;
    setMutating(true);
    try {
      const res = await fetch(`/api/library/${item.id}`, {
        method: "PATCH", headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ resources: nextResources }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        item?: LibraryItemRecord;
        error?: string;
      };

      if (!res.ok || !data.ok || !data.item) {
        notify({
          type: "error",
          title: tr("Gagal Memperbarui", "Update Failed"),
          message:
            data.error ||
            tr("Tidak dapat menyimpan perubahan bahan ajar.", "Failed to save material changes."),
          category: "Library",
        });
        return;
      }

      setItem(data.item);
      if (successMsg) {
        notify({
          type: "success",
          title: tr("Daftar Bahan Ajar Diperbarui", "Materials Updated"),
          message: successMsg,
          category: "Library",
        });
      }
    } catch {
      notify({
        type: "error",
        title: tr("Gangguan Jaringan", "Network Error"),
        message: tr("Silakan coba beberapa saat lagi.", "Please try again."),
        category: "Library",
      });
    } finally {
      setMutating(false);
    }
  };

  const handleOpenAddForCategory = (cat: LibraryCategory) => {
    setResModalMode("create");
    setResInitialCategory(cat);
    setResEditIndex(null);
    setResModalOpen(true);
  };

  const handleOpenEditResource = (globalIdx: number) => {
    if (!item) return;
    const target = item.resources[globalIdx];
    if (!target) return;
    setResModalMode("edit");
    setResInitialCategory(target.category);
    setResEditIndex(globalIdx);
    setResModalOpen(true);
  };

  const handleMoveWithinCategory = async (
    cat: LibraryCategory,
    catEntries: Array<{ resource: LibraryResourceItem; globalIdx: number }>,
    posInCat: number,
    delta: -1 | 1
  ) => {
    if (!item) return;
    const targetPos = posInCat + delta;
    if (targetPos < 0 || targetPos >= catEntries.length) return;
    const fromGlobal = catEntries[posInCat].globalIdx;
    const toGlobal = catEntries[targetPos].globalIdx;
    const nextResources = [...item.resources];
    const tmp = nextResources[fromGlobal];
    nextResources[fromGlobal] = nextResources[toGlobal];
    nextResources[toGlobal] = tmp;
    await persistResources(
      nextResources,
      tr(
        `Urutan ${LIBRARY_CATEGORY_META[cat].labelId} diperbarui.`,
        `${LIBRARY_CATEGORY_META[cat].labelEn} order updated.`
      )
    );
  };

  const handleDeleteResource = async (globalIdx: number) => {
    if (!item) return;
    const target = item.resources[globalIdx];
    if (!target) return;

    const ok = await confirm({
      title: tr("Hapus Bahan Ajar?", "Remove Material?"),
      message: tr(
        `Bahan ajar "${target.title}" akan dihapus dari topik "${item.title}".`,
        `"${target.title}" will be removed from "${item.title}".`
      ),
      confirmLabel: tr("Ya, Hapus", "Yes, Remove"),
      cancelLabel: tr("Batal", "Cancel"),
      variant: "danger",
    });
    if (!ok) return;

    const nextResources = item.resources.filter((_, idx) => idx !== globalIdx);
    await persistResources(
      nextResources,
      tr(`"${target.title}" dihapus.`, `"${target.title}" removed.`)
    );
  };

  if (loading) {
    return (
      <ContentLoading
        size="lg"
        title="Memuat Manajemen Bahan Ajar..."
        subtitle="Menyiapkan daftar sumber pustaka untuk dikelola..."
        statusText="Memuat bahan ajar..."
      />
    );
  }

  if (errorMsg || !item) {
    return (
      <div className="w-full max-w-none py-8 space-y-4">
        <Link
          href="/library"
          onClick={() => dispatchNavigationStart("/library")}
          className="min-h-[44px] inline-flex items-center gap-2 text-sm font-semibold text-slate-700 hover:text-blue-700 transition"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{tr("Kembali ke Pustaka Kerja", "Back to Work Library")}</span>
        </Link>
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-4">
          <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
          <h1 className="text-xl font-bold text-slate-900">
            {tr("Tidak Dapat Memuat Halaman Pengelolaan", "Unable to Load Manager")}
          </h1>
          <p className="text-sm text-slate-600">{errorMsg}</p>
          {itemId && (
            <button
              type="button"
              onClick={() => void fetchItem()}
              className="min-h-[42px] px-5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold inline-flex items-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              <span>{tr("Muat Ulang", "Reload")}</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!item.canEdit) {
    return (
      <div className="w-full max-w-none py-10">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-4">
          <ShieldAlert className="w-10 h-10 text-amber-500 mx-auto" />
          <h1 className="text-xl font-bold text-slate-900">
            {tr("Akses Pengelolaan Terbatas", "Restricted Management Access")}
          </h1>
          <p className="text-sm text-slate-600">
            {tr(
              "Hanya Kepala Admin, Admin Operasional, atau Trainer pemilik materi yang dapat mengelola daftar bahan ajar ini.",
              "Only Head Admin, Operational Admin, or the owning Trainer can manage materials here."
            )}
          </p>
          <Link
            href={`/library/${item.id}`}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center gap-2"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{tr("Buka Halaman Materi", "Open Material Page")}</span>
          </Link>
        </div>
      </div>
    );
  }

  const allResources = Array.isArray(item.resources) ? item.resources : [];

  return (
    <div className="w-full max-w-none space-y-6">
      {/* Top Action Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/library"
          onClick={() => dispatchNavigationStart("/library")}
          className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 inline-flex items-center gap-2 transition"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{tr("Kembali ke Pustaka Kerja", "Back to Work Library")}</span>
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          {(() => {
            const apSt = normalizeApprovalStatus(item.approvalStatus, "Approved");
            if (
              item.canEdit &&
              (apSt === "Draft" || apSt === "Revision Required" || apSt === "Rejected")
            ) {
              return (
                <button
                  type="button"
                  disabled={mutating}
                  onClick={async () => {
                    const r = await submitForApproval({
                      entityType: "library",
                      entityId: item.id,
                    });
                    if (!r.ok) {
                      notify({ type: "error", message: r.error || "Gagal mengajukan." });
                      return;
                    }
                    notify({ type: "success", message: `"${item.title}" diajukan ke Head Admin.` });
                    void fetchItem();
                  }}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-sm font-semibold inline-flex items-center gap-2 transition"
                >
                  <span>{tr("Ajukan Approval", "Submit Approval")}</span>
                </button>
              );
            }
            if (currentUser?.role === "kepala_admin" && apSt !== "Approved") {
              return (
                <button
                  type="button"
                  disabled={mutating}
                  onClick={async () => {
                    const r = await decideApproval({
                      entityType: "library",
                      entityId: item.id,
                      toStatus: "Approved",
                    });
                    if (!r.ok) {
                      notify({ type: "error", message: r.error || "Gagal menyetujui." });
                      return;
                    }
                    notify({ type: "success", message: `"${item.title}" disetujui (Approved).` });
                    void fetchItem();
                  }}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold inline-flex items-center gap-2 transition"
                >
                  <span>Approve</span>
                </button>
              );
            }
            return null;
          })()}
          <button
            type="button"
            onClick={() => setMetaModalOpen(true)}
            className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold inline-flex items-center gap-2 transition"
          >
            <Pencil className="w-4 h-4 text-slate-500" />
            <span>{tr("Edit Info Pustaka", "Edit Entry Info")}</span>
          </button>

          <Link
            href={`/library/${item.id}`}
            onClick={() => dispatchNavigationStart(`/library/${item.id}`)}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold inline-flex items-center gap-2 transition"
          >
            <Eye className="w-4 h-4" />
            <span>{tr("Lihat Tampilan Belajar", "Preview Learner View")}</span>
          </Link>
        </div>
      </div>

      {/* Topic Info Summary Header */}
      <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                <Layers className="w-3.5 h-3.5" />
                <span>{tr("Pengelolaan Daftar Bahan Ajar", "Teaching Materials Manager")}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                <Building2 className="w-3.5 h-3.5 text-slate-500" />
                <span>
                  {item.division === LIBRARY_ALL_DIVISIONS_LABEL
                    ? tr("Semua Department", "All Departments")
                    : item.division}
                </span>
              </span>
              {item.isPinned && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
                  <Pin className="w-3 h-3" />
                  <span>{tr("Disematkan", "Pinned")}</span>
                </span>
              )}
              {item.restrictedToDivision && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-800 text-white">
                  <Lock className="w-3 h-3" />
                  <span>{tr("Khusus Department", "Department Only")}</span>
                </span>
              )}
              {(() => {
                const apSt = normalizeApprovalStatus(item.approvalStatus, "Approved");
                const apMeta = getApprovalBadgeMeta(apSt);
                return (
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full border ${apMeta.badgeClass}`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${apMeta.dotClass}`} />
                    <span>{apMeta.label}</span>
                  </span>
                );
              })()}
            </div>

            <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 leading-snug">
              {item.title}
            </h1>
            {item.description && (
              <p className="text-sm text-slate-600 leading-relaxed max-w-3xl">
                {item.description}
              </p>
            )}
            {item.rejectionReason && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
                <span className="font-semibold">Catatan Head Admin: </span>
                {item.rejectionReason}
              </div>
            )}
          </div>

          <div className="shrink-0 rounded-xl bg-slate-50 border border-slate-200/80 px-4 py-3 text-center min-w-[140px]">
            <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
              {tr("Total Bahan Ajar", "Total Materials")}
            </div>
            <div className="text-2xl font-bold text-blue-600 tabular-nums mt-0.5">
              {allResources.length}
            </div>
          </div>
        </div>
      </section>

      {/* Dedicated Card Per Material Section (Video Tutorial, Dokumen PDF, Modul Kerja, Tutorial) */}
      <section
        aria-label={tr("Card Khusus per Bagian Materi", "Section Cards by Material Type")}
        className="grid grid-cols-1 xl:grid-cols-2 gap-5"
      >
        {ALLOWED_LIBRARY_CATEGORIES.map((catId) => {
          const meta = LIBRARY_CATEGORY_META[catId];
          const Icon = CATEGORY_ICON_MAP[catId];
          const catEntries = allResources
            .map((resource, globalIdx) => ({ resource, globalIdx }))
            .filter((entry) => entry.resource.category === catId);

          return (
            <div
              key={catId}
              data-library-section={catId}
              className={`bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col overflow-hidden ${SECTION_BORDER_TOP[catId]}`}
            >
              {/* Card Section Header */}
              <div className="p-4 sm:p-5 border-b border-slate-100 flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${meta.iconBgClass}`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-bold text-slate-900">
                        {tr(`Bagian ${meta.labelId}`, `${meta.labelEn} Section`)}
                      </h2>
                      <span
                        className={`text-xs font-bold px-2.5 py-0.5 rounded-full border tabular-nums ${meta.badgeClass}`}
                      >
                        {catEntries.length} {tr("item", "items")}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5 leading-snug">
                      {tr(meta.shortDescId, meta.shortDescEn)}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={mutating}
                  onClick={() => handleOpenAddForCategory(catId)}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap transition disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{tr("Tambah", "Add")}</span>
                </button>
              </div>

              {/* Card Body: List of Resources in this Section */}
              <div className="p-4 sm:p-5 flex-1 space-y-3 bg-slate-50/40">
                {catEntries.length === 0 ? (
                  <div className="h-full min-h-[132px] rounded-xl border border-dashed border-slate-300 bg-white p-5 flex flex-col items-center justify-center text-center gap-2.5">
                    <p className="text-xs sm:text-sm text-slate-500">
                      {tr(
                        `Belum ada bahan ajar di bagian ${meta.labelId}.`,
                        `No ${meta.labelEn.toLowerCase()} added yet.`
                      )}
                    </p>
                    <button
                      type="button"
                      disabled={mutating}
                      onClick={() => handleOpenAddForCategory(catId)}
                      className="min-h-[36px] px-3.5 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-blue-50 hover:border-blue-300 text-xs font-semibold text-slate-700 hover:text-blue-700 inline-flex items-center gap-1.5 transition"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{tr(`Tambah ${meta.labelId}`, `Add ${meta.labelEn}`)}</span>
                    </button>
                  </div>
                ) : (
                  catEntries.map(({ resource, globalIdx }, posInCat) => (
                    <div
                      key={resource.id || globalIdx}
                      className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5 hover:border-blue-200 transition"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span className="w-6 h-6 rounded-lg bg-slate-900 text-white text-xs font-bold flex items-center justify-center shrink-0 tabular-nums mt-0.5">
                            {posInCat + 1}
                          </span>
                          <div className="min-w-0 space-y-1">
                            <div className="text-sm font-bold text-slate-900 leading-snug">
                              {resolveLibraryResourceDisplayTitle(
                                resource,
                                catEntries.length > 1
                                  ? `${tr(meta.labelId, meta.labelEn)} ${posInCat + 1}`
                                  : tr(meta.labelId, meta.labelEn)
                              )}
                            </div>
                            {resource.contentUrl && (
                              <a
                                href={resource.contentUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline max-w-full"
                              >
                                <Paperclip className="w-3 h-3 shrink-0" />
                                <span className="truncate">
                                  {tr("Lihat Isi Materi", "Open Content")}
                                </span>
                                <ExternalLink className="w-3 h-3 shrink-0" />
                              </a>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={mutating || posInCat === 0}
                            onClick={() =>
                              void handleMoveWithinCategory(catId, catEntries, posInCat, -1)
                            }
                            title={tr("Geser naik", "Move up")}
                            className="w-8 h-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 flex items-center justify-center disabled:opacity-35 transition"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={mutating || posInCat === catEntries.length - 1}
                            onClick={() =>
                              void handleMoveWithinCategory(catId, catEntries, posInCat, 1)
                            }
                            title={tr("Geser turun", "Move down")}
                            className="w-8 h-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 flex items-center justify-center disabled:opacity-35 transition"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {resource.contentBody && (
                        <p className="text-xs text-slate-600 line-clamp-2 bg-slate-50 rounded-lg px-2.5 py-2 border border-slate-100">
                          {resource.contentBody}
                        </p>
                      )}

                      <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <Link
                          href={`/library/${item.id}?item=${globalIdx}`}
                          onClick={() =>
                            dispatchNavigationStart(`/library/${item.id}?item=${globalIdx}`)
                          }
                          className="inline-flex items-center gap-1 text-blue-600 hover:underline font-semibold"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>{tr("Pratinjau", "Preview")}</span>
                        </Link>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={mutating}
                            onClick={() => handleOpenEditResource(globalIdx)}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-blue-50 hover:border-blue-300 text-slate-700 hover:text-blue-700 font-semibold inline-flex items-center gap-1 transition"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>{tr("Edit", "Edit")}</span>
                          </button>
                          <button
                            type="button"
                            disabled={mutating}
                            onClick={() => void handleDeleteResource(globalIdx)}
                            className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-rose-600 font-semibold inline-flex items-center gap-1 transition"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>{tr("Hapus", "Delete")}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          );
        })}
      </section>

      {/* Edit Metadata Modal */}
      <LibraryItemFormModal
        open={metaModalOpen}
        mode="edit"
        initialItem={item}
        divisions={divisions}
        canPin={canPin}
        onClose={() => setMetaModalOpen(false)}
        onSaved={(saved) => {
          setMetaModalOpen(false);
          setItem(saved);
        }}
      />

      {/* Add / Edit Single Teaching Material Modal */}
      <LibraryResourceFormModal
        open={resModalOpen}
        mode={resModalMode}
        parentItem={item}
        initialCategory={resInitialCategory}
        editIndex={resEditIndex}
        onClose={() => setResModalOpen(false)}
        onSaved={(updated) => {
          setResModalOpen(false);
          setItem(updated);
        }}
      />
    </div>
  );
}
