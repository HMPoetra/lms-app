"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Briefcase,
  Building2,
  Calendar,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  FileText,
  Layers,
  Lock,
  Paperclip,
  Pencil,
  Pin,
  RefreshCw,
  Square,
  Tag,
  Trash2,
  User,
  Video,
} from "lucide-react";
import { InAppMaterialViewer } from "@/components/InAppMaterialViewer";
import { LibraryItemFormModal } from "@/components/library/LibraryItemFormModal";
import { dispatchNavigationStart } from "@/components/LoadingIndicators";
import { useFeedback } from "@/context/FeedbackContext";
import { useLanguage } from "@/context/LanguageContext";
import { useLMS } from "@/context/LMSContext";
import {
  ALLOWED_LIBRARY_CATEGORIES,
  getDistinctLibraryCategories,
  LIBRARY_ALL_DIVISIONS_LABEL,
  LIBRARY_CATEGORY_META,
  LibraryCategory,
  LibraryItemRecord,
  LibraryResourceItem,
  resolveLibraryViewerContentType,
} from "@/lib/library-types";

const CATEGORY_ICON_MAP: Record<
  LibraryCategory,
  React.ComponentType<{ className?: string }>
> = {
  video: Video,
  pdf: FileText,
  modul_kerja: Briefcase,
  tutorial: BookOpen,
};

function formatDisplayDate(raw: string): string {
  if (!raw) return "";
  const datePart = raw.split(" ")[0]?.split("T")[0] || raw;
  const parts = datePart.split("-");
  if (parts.length !== 3) return datePart;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export default function LibraryDetailPage() {
  const params = useParams();
  const router = useRouter();
  const { tr } = useLanguage();
  const { notify, confirm } = useFeedback();
  const { currentUser } = useLMS();

  const rawId = Array.isArray(params?.id) ? params.id[0] : params?.id;
  const itemId = rawId && /^\d+$/.test(rawId) ? Number(rawId) : null;

  const [item, setItem] = useState<LibraryItemRecord | null>(null);
  const [relatedItems, setRelatedItems] = useState<LibraryItemRecord[]>([]);
  const [divisions, setDivisions] = useState<string[]>([LIBRARY_ALL_DIVISIONS_LABEL]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [activeResourceIdx, setActiveResourceIdx] = useState<number | null>(0);

  const trackedViewForIdRef = useRef<number | null>(null);
  const itemRowRefs = useRef<Record<number, HTMLDivElement | null>>({});

  const fetchItem = useCallback(
    async (allowTrackView: boolean) => {
      if (!itemId) {
        setLoading(false);
        setErrorMsg(tr("Materi pustaka tidak ditemukan.", "Library resource not found."));
        return;
      }

      setLoading(true);
      setErrorMsg(null);
      try {
        const shouldTrack =
          allowTrackView && trackedViewForIdRef.current !== itemId;
        if (shouldTrack) {
          trackedViewForIdRef.current = itemId;
        }
        const qs = shouldTrack ? "?trackView=1" : "";
        const res = await fetch(`/api/library/${itemId}${qs}`, {
          method: "GET",
          cache: "no-store",
        });
        const data = (await res.json()) as {
          ok?: boolean;
          item?: LibraryItemRecord;
          relatedItems?: LibraryItemRecord[];
          divisions?: string[];
          error?: string;
        };

        if (!res.ok || !data.ok || !data.item) {
          setItem(null);
          setErrorMsg(
            data.error ||
              tr("Gagal memuat materi pustaka.", "Failed to load library resource.")
          );
          return;
        }

        setItem(data.item);
        const total = Array.isArray(data.item.resources) ? data.item.resources.length : 0;
        if (typeof window !== "undefined") {
          const rawItemParam = new URLSearchParams(window.location.search).get("item");
          const itemParam = rawItemParam !== null ? Number(rawItemParam) : NaN;
          if (Number.isInteger(itemParam) && itemParam >= 0 && itemParam < total) {
            setActiveResourceIdx(itemParam);
          } else {
            setActiveResourceIdx(total > 0 ? 0 : null);
          }
        } else {
          setActiveResourceIdx(total > 0 ? 0 : null);
        }
        setRelatedItems(Array.isArray(data.relatedItems) ? data.relatedItems : []);
        setDivisions(
          Array.isArray(data.divisions) && data.divisions.length > 0
            ? data.divisions
            : [LIBRARY_ALL_DIVISIONS_LABEL]
        );
      } catch {
        setErrorMsg(
          tr(
            "Gangguan jaringan saat memuat materi. Coba lagi.",
            "Network error while loading resource. Please retry."
          )
        );
      } finally {
        setLoading(false);
      }
    },
    [itemId, tr]
  );

  useEffect(() => {
    void fetchItem(true);
  }, [fetchItem]);

  const canPin =
    currentUser?.role === "kepala_admin" || currentUser?.role === "admin";

  const handleDelete = async () => {
    if (!item) return;
    const ok = await confirm({
      title: tr("Hapus Materi Pustaka?", "Delete Library Resource?"),
      message: tr(
        `Materi "${item.title}" akan dihapus secara permanen dari Pustaka Kerja.`,
        `"${item.title}" will be permanently removed from Work Library.`
      ),
      confirmLabel: tr("Ya, Hapus", "Yes, Delete"),
      cancelLabel: tr("Batal", "Cancel"),
      variant: "danger",
    });
    if (!ok) return;

    setDeleting(true);
    try {
      const res = await fetch(`/api/library/${item.id}`, { method: "DELETE" });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        notify({
          type: "error",
          title: tr("Gagal Menghapus", "Delete Failed"),
          message:
            data.error ||
            tr("Tidak dapat menghapus materi ini.", "Could not delete this resource."),
          category: "Library",
        });
        return;
      }

      notify({
        type: "info",
        title: tr("Materi Dihapus", "Resource Deleted"),
        message: item.title,
        category: "Library",
      });
      router.push("/library");
    } catch {
      notify({
        type: "error",
        title: tr("Gagal Menghapus", "Delete Failed"),
        message: tr("Gangguan jaringan. Coba lagi.", "Network error. Please retry."),
        category: "Library",
      });
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="w-full max-w-none space-y-5 animate-pulse">
        <div className="h-10 w-48 rounded-xl bg-slate-200/70" />
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
          <div className="flex gap-2">
            <div className="h-6 w-28 rounded-full bg-slate-100" />
            <div className="h-6 w-32 rounded-full bg-slate-100" />
          </div>
          <div className="h-8 w-3/4 rounded bg-slate-100" />
          <div className="h-4 w-full rounded bg-slate-100" />
          <div className="h-4 w-2/3 rounded bg-slate-100" />
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 h-64" />
      </div>
    );
  }

  if (errorMsg || !item) {
    return (
      <div className="w-full max-w-none space-y-4 py-6">
        <Link
          href="/library"
          onClick={() => dispatchNavigationStart("/library")}
          className="min-h-[44px] inline-flex items-center gap-2 text-sm font-semibold text-slate-700 hover:text-blue-700 transition"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{tr("Kembali ke Pustaka Kerja", "Back to Work Library")}</span>
        </Link>

        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-slate-900">
            {tr("Materi Tidak Dapat Dibuka", "Cannot Open Resource")}
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            {errorMsg ||
              tr("Materi tidak ditemukan.", "Resource could not be found.")}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
            <Link
              href="/library"
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center gap-2 transition"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{tr("Lihat Semua Pustaka", "Browse Library")}</span>
            </Link>
            {itemId && (
              <button
                type="button"
                onClick={() => void fetchItem(false)}
                className="min-h-[44px] px-5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold inline-flex items-center gap-2 transition"
              >
                <RefreshCw className="w-4 h-4" />
                <span>{tr("Coba Lagi", "Try Again")}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const categories = getDistinctLibraryCategories(item);
  const resources: LibraryResourceItem[] = Array.isArray(item.resources)
    ? item.resources
    : [];
  const hasResources = resources.length > 0;

  const orderedSections = ALLOWED_LIBRARY_CATEGORIES.map((catId) => ({
    catId,
    entries: resources
      .map((res, idx) => ({ res, idx }))
      .filter((entry) => entry.res.category === catId),
  })).filter((sec) => sec.entries.length > 0);

  const orderedGlobalIndices = orderedSections.flatMap((sec) =>
    sec.entries.map((entry) => entry.idx)
  );

  const jumpToResource = (targetIdx: number) => {
    setActiveResourceIdx(targetIdx);
    if (typeof window !== "undefined") {
      requestAnimationFrame(() => {
        itemRowRefs.current[targetIdx]?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      });
    }
  };

  const renderGuideContent = (rawBody: string, category: LibraryCategory) => {
    const lines = rawBody ? rawBody.split("\n") : [];
    if (lines.length === 0) return null;
    return (
      <div className="pt-3 border-t border-slate-200/80 space-y-2.5">
        <h4 className="text-xs sm:text-sm font-bold text-slate-900">
          {category === "video"
            ? tr("Ringkasan & Langkah Video", "Video Summary & Steps")
            : category === "pdf"
              ? tr("Poin Penting Dokumen", "Key Document Points")
              : tr("Panduan & Langkah Kerja", "Guide & Work Steps")}
        </h4>
        <div className="space-y-2 text-xs sm:text-sm text-slate-700 leading-relaxed">
          {lines.map((rawLine, lineIdx) => {
            const line = rawLine.trim();
            if (!line) return <div key={lineIdx} className="h-1" />;
            if (line.startsWith("[ ] ")) {
              return (
                <div
                  key={lineIdx}
                  className="flex items-start gap-2 rounded-xl bg-white border border-slate-200/90 px-3 py-2"
                >
                  <Square className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                  <span>{line.slice(4)}</span>
                </div>
              );
            }
            if (line.startsWith("[x] ") || line.startsWith("[X] ")) {
              return (
                <div
                  key={lineIdx}
                  className="flex items-start gap-2 rounded-xl bg-emerald-50 border border-emerald-200/80 px-3 py-2 text-emerald-900"
                >
                  <CheckSquare className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{line.slice(4)}</span>
                </div>
              );
            }
            if (/^\d+\.\s+/.test(line)) {
              const match = line.match(/^(\d+\.)\s+(.*)$/);
              if (match) {
                return (
                  <div key={lineIdx} className="flex items-start gap-2">
                    <span className="font-bold text-blue-600 tabular-nums shrink-0 min-w-[1.35rem]">
                      {match[1]}
                    </span>
                    <span>{match[2]}</span>
                  </div>
                );
              }
            }
            if (line.endsWith(":") && line.length <= 64) {
              return (
                <div key={lineIdx} className="text-xs sm:text-sm font-bold text-slate-900 pt-1">
                  {line}
                </div>
              );
            }
            return <p key={lineIdx}>{line}</p>;
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="w-full max-w-none space-y-6">
      {/* Top Back Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/library"
          onClick={() => dispatchNavigationStart("/library")}
          className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 inline-flex items-center gap-2 transition"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{tr("Kembali ke Pustaka Kerja", "Back to Work Library")}</span>
        </Link>

        {(item.canEdit || item.canDelete) && (
          <div className="flex flex-wrap items-center gap-2">
            {item.canEdit && (
              <>
                <Link
                  href={`/library/${item.id}/manage`}
                  onClick={() => dispatchNavigationStart(`/library/${item.id}/manage`)}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center gap-2 transition shadow-xs"
                >
                  <Layers className="w-4 h-4" />
                  <span>{tr("Kelola Bahan Ajar", "Manage Materials")}</span>
                </Link>
                <button
                  type="button"
                  onClick={() => setEditOpen(true)}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold inline-flex items-center gap-2 transition"
                >
                  <Pencil className="w-4 h-4" />
                  <span>{tr("Edit Info", "Edit Info")}</span>
                </button>
              </>
            )}
            {item.canDelete && (
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleDelete()}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 hover:border-rose-300 text-rose-600 hover:text-rose-700 text-sm font-semibold inline-flex items-center gap-2 transition disabled:opacity-50"
              >
                <Trash2 className="w-4 h-4" />
                <span>{tr("Hapus", "Delete")}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Main Header Card */}
      <article className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-7 space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          {categories.length === 0 ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full border border-slate-200 bg-slate-100 text-slate-600">
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span>{tr("Belum Ada Bahan Ajar", "No Materials Yet")}</span>
            </span>
          ) : (
            categories.map((catId) => {
              const catMeta = LIBRARY_CATEGORY_META[catId];
              const CatIcon = CATEGORY_ICON_MAP[catId];
              return (
                <span
                  key={catId}
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full border ${catMeta.badgeClass}`}
                >
                  <CatIcon className="w-3.5 h-3.5 shrink-0" />
                  <span>{tr(catMeta.labelId, catMeta.labelEn)}</span>
                </span>
              );
            })
          )}

          <span className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
            <Building2 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span>
              {item.division === LIBRARY_ALL_DIVISIONS_LABEL
                ? tr("Semua Divisi", "All Divisions")
                : item.division}
            </span>
          </span>

          {item.isPinned && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
              <Pin className="w-3 h-3 shrink-0" />
              <span>{tr("Disematkan", "Pinned")}</span>
            </span>
          )}

          {item.restrictedToDivision && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full bg-slate-800 text-white">
              <Lock className="w-3 h-3 shrink-0" />
              <span>{tr("Khusus Divisi", "Division Only")}</span>
            </span>
          )}
        </div>

        <div className="space-y-2.5">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight leading-snug">
            {item.title}
          </h1>
          {item.description && (
            <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
              {item.description}
            </p>
          )}
        </div>

        {/* Metadata Bar */}
        <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs sm:text-sm text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <User className="w-4 h-4 text-slate-400 shrink-0" />
              <span>{item.createdByName}</span>
            </span>
            <span className="inline-flex items-center gap-1.5 tabular-nums font-semibold text-blue-700">
              <Layers className="w-4 h-4 text-blue-600 shrink-0" />
              <span>
                {resources.length} {tr("Bahan Ajar", "Materials")}
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
              <span>{formatDisplayDate(item.updatedAt)}</span>
            </span>
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <Eye className="w-4 h-4 text-slate-400 shrink-0" />
              <span>
                {item.viewCount} {tr("dilihat", "views")}
              </span>
            </span>
          </div>
        </div>
      </article>

      {/* Empty state if topic has no materials yet */}
      {!hasResources && (
        <section className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center mx-auto">
            <Layers className="w-6 h-6" />
          </div>
          <h2 className="text-base font-bold text-slate-900">
            {tr("Belum Ada Bahan Ajar di Pustaka Ini", "No Teaching Materials Added Yet")}
          </h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            {tr(
              "Pengelola dapat menambahkan Video Tutorial, Dokumen PDF, Modul Kerja, dan Tutorial pada halaman pengelolaan.",
              "Managers can add Tutorial Videos, PDF Documents, Work Modules, and Tutorials on the management page."
            )}
          </p>
          {item.canEdit && (
            <div className="pt-1">
              <Link
                href={`/library/${item.id}/manage`}
                onClick={() => dispatchNavigationStart(`/library/${item.id}/manage`)}
                className="min-h-[42px] px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center gap-2 transition"
              >
                <Layers className="w-4 h-4" />
                <span>{tr("Kelola Bahan Ajar Sekarang", "Manage Teaching Materials")}</span>
              </Link>
            </div>
          )}
        </section>
      )}

      {/* Section Cards with Inline Accordion Preview per Clicked Title */}
      {hasResources && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
              <Layers className="w-5 h-5 text-blue-600 shrink-0" />
              <span>
                {tr("Bagian Materi Pustaka", "Material Sections")} ({resources.length})
              </span>
            </h2>
            <span className="text-xs text-slate-500">
              {tr("Klik judul materi untuk membuka preview langsung", "Click any title to open its inline preview")}
            </span>
          </div>

          <div className="space-y-4">
            {orderedSections.map(({ catId, entries }) => {
              const catMeta = LIBRARY_CATEGORY_META[catId];
              const CatIcon = CATEGORY_ICON_MAP[catId];
              return (
                <div
                  key={catId}
                  data-library-detail-section={catId}
                  className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-5 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${catMeta.iconBgClass}`}
                      >
                        <CatIcon className="w-4 h-4" />
                      </div>
                      <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                        {tr(`Bagian ${catMeta.labelId}`, `${catMeta.labelEn}`)}
                      </h3>
                    </div>
                    <span
                      className={`text-xs font-bold px-2.5 py-0.5 rounded-full border tabular-nums ${catMeta.badgeClass}`}
                    >
                      {entries.length}
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {entries.map(({ res, idx }, localPos) => {
                      const selected = activeResourceIdx === idx;
                      const displayPos = orderedGlobalIndices.indexOf(idx);
                      const prevGlobalIdx =
                        displayPos > 0 ? orderedGlobalIndices[displayPos - 1] : null;
                      const nextGlobalIdx =
                        displayPos >= 0 && displayPos < orderedGlobalIndices.length - 1
                          ? orderedGlobalIndices[displayPos + 1]
                          : null;
                      const resViewerType = resolveLibraryViewerContentType(
                        res.category,
                        res.contentUrl,
                        res.fileName
                      );

                      return (
                        <div
                          key={res.id || idx}
                          ref={(el) => {
                            itemRowRefs.current[idx] = el;
                          }}
                          data-resource-idx={idx}
                          className={`scroll-mt-20 rounded-xl border transition overflow-hidden ${
                            selected
                              ? "border-blue-500 bg-blue-50/40 ring-1 ring-blue-500/15"
                              : "border-slate-200 bg-slate-50/60 hover:bg-slate-100/70"
                          }`}
                        >
                          <button
                            type="button"
                            aria-expanded={selected}
                            onClick={() =>
                              setActiveResourceIdx((cur) => (cur === idx ? null : idx))
                            }
                            className="w-full p-3 sm:p-3.5 text-left flex items-center gap-2.5 sm:gap-3"
                          >
                            <span
                              className={`w-6 h-6 sm:w-7 sm:h-7 rounded-lg text-xs font-bold flex items-center justify-center shrink-0 tabular-nums ${
                                selected
                                  ? "bg-blue-600 text-white"
                                  : "bg-white border border-slate-200 text-slate-700"
                              }`}
                            >
                              {localPos + 1}
                            </span>
                            <span
                              className={`text-xs sm:text-sm font-semibold flex-1 min-w-0 leading-snug ${
                                selected ? "text-blue-900" : "text-slate-900"
                              }`}
                            >
                              {res.title || res.fileName || tr(catMeta.labelId, catMeta.labelEn)}
                            </span>
                            {res.contentUrl && (
                              <Paperclip className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                            )}
                            {selected ? (
                              <ChevronUp className="w-4 h-4 text-blue-600 shrink-0" />
                            ) : (
                              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                            )}
                          </button>

                          {/* Inline Preview Directly Beneath Clicked Title */}
                          {selected && (
                            <div
                              data-inline-preview-for={idx}
                              className="px-3 pb-3 sm:px-4 sm:pb-4 pt-2.5 border-t border-blue-200/70 bg-white space-y-4"
                            >
                              {res.contentUrl ? (
                                <div className="space-y-3 min-w-0">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    {res.fileName ? (
                                      <span className="text-xs text-slate-500 truncate max-w-full sm:max-w-[65%]">
                                        {res.fileName}
                                      </span>
                                    ) : (
                                      <span className="text-xs font-medium text-slate-500">
                                        {tr(catMeta.labelId, catMeta.labelEn)}
                                      </span>
                                    )}
                                    <a
                                      href={res.contentUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold inline-flex items-center gap-1.5 transition shrink-0"
                                    >
                                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                                      <span>
                                        {res.category === "video"
                                          ? tr("Buka Video", "Open Video")
                                          : tr("Buka / Unduh", "Open / Download")}
                                      </span>
                                    </a>
                                  </div>

                                  <InAppMaterialViewer
                                    key={`${res.id}-${idx}`}
                                    url={res.contentUrl}
                                    title={res.fileName || res.title || item.title}
                                    contentType={resViewerType}
                                    userId={currentUser?.id ?? null}
                                  />
                                </div>
                              ) : (res.category === "video" || res.category === "pdf") ? (
                                <div className="bg-slate-50 rounded-xl border border-dashed border-slate-300 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                  <div className="text-xs sm:text-sm text-slate-600">
                                    {res.category === "video"
                                      ? tr(
                                          "Tautan video belum dilampirkan untuk materi ini.",
                                          "No video link attached for this material yet."
                                        )
                                      : tr(
                                          "Berkas PDF belum diunggah untuk materi ini.",
                                          "No PDF file uploaded for this material yet."
                                        )}
                                  </div>
                                  {item.canEdit && (
                                    <Link
                                      href={`/library/${item.id}/manage`}
                                      onClick={() =>
                                        dispatchNavigationStart(`/library/${item.id}/manage`)
                                      }
                                      className="px-3.5 py-2 rounded-xl bg-white border border-slate-300 hover:bg-blue-50 text-xs font-semibold text-slate-800 hover:text-blue-700 whitespace-nowrap shrink-0 inline-flex items-center transition"
                                    >
                                      {res.category === "video"
                                        ? tr("Pasang Link Video", "Attach Video Link")
                                        : tr("Unggah File PDF", "Upload PDF File")}
                                    </Link>
                                  )}
                                </div>
                              ) : null}

                              {renderGuideContent(res.contentBody, res.category)}

                              {/* Backward / Next Navigation Controls Under Inline Preview */}
                              <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                                <button
                                  type="button"
                                  disabled={prevGlobalIdx === null}
                                  onClick={() => {
                                    if (prevGlobalIdx !== null) jumpToResource(prevGlobalIdx);
                                  }}
                                  className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 transition"
                                >
                                  <ArrowLeft className="w-4 h-4 shrink-0" />
                                  <span>{tr("Sebelumnya", "Backward")}</span>
                                </button>

                                <span className="text-xs font-semibold text-slate-500 tabular-nums">
                                  {displayPos + 1} / {orderedGlobalIndices.length}
                                </span>

                                <button
                                  type="button"
                                  disabled={nextGlobalIdx === null}
                                  onClick={() => {
                                    if (nextGlobalIdx !== null) jumpToResource(nextGlobalIdx);
                                  }}
                                  className="min-h-[40px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 disabled:bg-slate-300 transition shadow-2xs"
                                >
                                  <span>
                                    {tr("Lanjut ke Bagian Berikutnya", "Next Section")}
                                  </span>
                                  <ArrowRight className="w-4 h-4 shrink-0" />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Tags */}
      {item.tags.length > 0 && (
        <section className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-500 inline-flex items-center gap-1 mr-1">
            <Tag className="w-3.5 h-3.5" />
            {tr("Kata kunci:", "Tags:")}
          </span>
          {item.tags.map((tag) => (
            <Link
              key={tag}
              href={`/library?search=${encodeURIComponent(tag)}`}
              onClick={() =>
                dispatchNavigationStart(`/library?search=${encodeURIComponent(tag)}`)
              }
              className="px-3 py-1 rounded-full bg-white border border-slate-200 hover:border-blue-300 hover:text-blue-700 text-xs font-medium text-slate-700 transition"
            >
              #{tag}
            </Link>
          ))}
        </section>
      )}

      {/* Related Resources */}
      {relatedItems.length > 0 && (
        <section className="space-y-3 pt-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              {tr("Pustaka Terkait", "Related Resources")}
            </h2>
            <Link
              href="/library"
              className="text-xs sm:text-sm font-semibold text-blue-600 hover:text-blue-700 inline-flex items-center gap-1"
            >
              <span>{tr("Lihat Semua", "View All")}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {relatedItems.map((rel) => {
              const relMeta = LIBRARY_CATEGORY_META[rel.category];
              const RelIcon = CATEGORY_ICON_MAP[rel.category];
              const relHref = `/library/${rel.id}`;
              return (
                <Link
                  key={rel.id}
                  href={relHref}
                  onClick={() => dispatchNavigationStart(relHref)}
                  className="group bg-white rounded-2xl border border-slate-200 hover:border-blue-300 hover:shadow-xs p-4 space-y-2 transition"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${relMeta.badgeClass}`}
                    >
                      <RelIcon className="w-3 h-3 shrink-0" />
                      <span>{tr(relMeta.labelId, relMeta.labelEn)}</span>
                    </span>
                    <span className="text-[11px] text-slate-500 truncate">
                      {rel.division === LIBRARY_ALL_DIVISIONS_LABEL
                        ? tr("Semua Divisi", "All Divisions")
                        : rel.division}
                    </span>
                  </div>
                  <div className="text-sm font-bold text-slate-900 group-hover:text-blue-700 leading-snug line-clamp-2 transition-colors">
                    {rel.title}
                  </div>
                  <div className="text-xs text-slate-500 flex items-center justify-between pt-1">
                    <span className="tabular-nums">
                      {Array.isArray(rel.resources) ? rel.resources.length : 1}{" "}
                      {tr("bahan ajar", "materials")}
                    </span>
                    <span className="text-blue-600 font-semibold inline-flex items-center gap-1">
                      {tr("Buka", "Open")}
                      <ArrowRight className="w-3 h-3" />
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* Edit Modal */}
      <LibraryItemFormModal
        open={editOpen}
        mode="edit"
        initialItem={item}
        divisions={divisions}
        canPin={canPin}
        onClose={() => setEditOpen(false)}
        onSaved={(saved) => {
          setEditOpen(false);
          setItem(saved);
          void fetchItem(false);
        }}
      />
    </div>
  );
}
