"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Briefcase,
  Building2,
  Eye,
  FileText,
  Layers,
  Library,
  Lock,
  Paperclip,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Video,
  X,
} from "lucide-react";
import { withCsrfHeaders } from "@/lib/client-csrf";
import { LibraryItemFormModal } from "@/components/library/LibraryItemFormModal";
import { ContentLoading, dispatchNavigationStart } from "@/components/loading";
import { useFeedback } from "@/context/FeedbackContext";
import { useLanguage } from "@/context/LanguageContext";
import { useLMS } from "@/context/LMSContext";
import { getApprovalBadgeMeta, normalizeApprovalStatus } from "@/lib/lms-approval";
import {
  getDistinctLibraryCategories,
  isLibraryCategory,
  LIBRARY_ALL_DIVISIONS_LABEL,
  LIBRARY_CATEGORY_META,
  LibraryCategory,
  LibraryCategoryCounts,
  LibraryItemRecord,
  LibraryTabFilter,
} from "@/lib/library-types";

const EMPTY_COUNTS: LibraryCategoryCounts = {
  all: 0,
  video: 0,
  pdf: 0,
  modul_kerja: 0,
  tutorial: 0,
};

const TAB_CONFIG: Array<{
  id: LibraryTabFilter;
  labelId: string;
  labelEn: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "all", labelId: "Semua", labelEn: "All", icon: Layers },
  { id: "video", labelId: "Video Tutorial", labelEn: "Video Tutorials", icon: Video },
  { id: "pdf", labelId: "Dokumen PDF", labelEn: "PDF Documents", icon: FileText },
  { id: "modul_kerja", labelId: "Modul Kerja", labelEn: "Work Modules", icon: Briefcase },
  { id: "tutorial", labelId: "Tutorial", labelEn: "Tutorials", icon: BookOpen },
];

const CATEGORY_ICON_MAP: Record<
  LibraryCategory,
  React.ComponentType<{ className?: string }>
> = {
  video: Video,
  pdf: FileText,
  modul_kerja: Briefcase,
  tutorial: BookOpen,
};

function formatShortDate(raw: string): string {
  if (!raw) return "";
  const datePart = raw.split(" ")[0]?.split("T")[0] || raw;
  const parts = datePart.split("-");
  if (parts.length !== 3) return datePart;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export default function LibraryPage() {
  const router = useRouter();
  const { tr } = useLanguage();
  const { notify, confirm } = useFeedback();
  const { currentUser, submitForApproval, decideApproval } = useLMS();

  const [activeTab, setActiveTab] = useState<LibraryTabFilter>("all");
  const [divisionFilter, setDivisionFilter] = useState<string>("all");
  const [searchInput, setSearchInput] = useState<string>("");
  const [debouncedSearch, setDebouncedSearch] = useState<string>("");
  const [urlHydrated, setUrlHydrated] = useState(false);

  const [items, setItems] = useState<LibraryItemRecord[]>([]);
  const [counts, setCounts] = useState<LibraryCategoryCounts>(EMPTY_COUNTS);
  const [divisions, setDivisions] = useState<string[]>([LIBRARY_ALL_DIVISIONS_LABEL]);
  const [actorDivision, setActorDivision] = useState<string>("");
  const [canManage, setCanManage] = useState(false);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<"create" | "edit">("create");
  const [editingItem, setEditingItem] = useState<LibraryItemRecord | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  // Read initial filters from URL without useSearchParams (keeps static prerender clean)
  useEffect(() => {
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      const tabParam = sp.get("tab");
      if (tabParam && isLibraryCategory(tabParam)) {
        setActiveTab(tabParam);
      }
      const divParam = sp.get("division");
      if (divParam && divParam.trim()) {
        setDivisionFilter(divParam.trim());
      }
      const searchParam = sp.get("search");
      if (searchParam && searchParam.trim()) {
        setSearchInput(searchParam.trim());
        setDebouncedSearch(searchParam.trim());
      }
    }
    setUrlHydrated(true);
  }, []);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 220);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Keep query string gently synchronized for shareable/bookmarkable tabs
  useEffect(() => {
    if (!urlHydrated || typeof window === "undefined") return;
    const sp = new URLSearchParams();
    if (activeTab !== "all") sp.set("tab", activeTab);
    if (divisionFilter && divisionFilter !== "all") sp.set("division", divisionFilter);
    if (debouncedSearch) sp.set("search", debouncedSearch);
    const qs = sp.toString();
    const targetUrl = qs ? `/library?${qs}` : "/library";
    if (`${window.location.pathname}${window.location.search}` !== targetUrl) {
      window.history.replaceState(null, "", targetUrl);
    }
  }, [activeTab, divisionFilter, debouncedSearch, urlHydrated]);

  const loadLibrary = useCallback(async () => {
    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setErrorMsg(null);

    try {
      const sp = new URLSearchParams();
      if (activeTab !== "all") sp.set("category", activeTab);
      if (divisionFilter && divisionFilter !== "all") sp.set("division", divisionFilter);
      if (debouncedSearch) sp.set("search", debouncedSearch);

      const res = await fetch(`/api/library?${sp.toString()}`, {
        method: "GET",
        cache: "no-store",
        signal: controller.signal,
      });
      const data = (await res.json()) as {
        ok?: boolean;
        items?: LibraryItemRecord[];
        counts?: LibraryCategoryCounts;
        divisions?: string[];
        actorDivision?: string;
        canManage?: boolean;
        error?: string;
      };

      if (!res.ok || !data.ok) {
        setErrorMsg(
          data.error ||
            tr("Gagal memuat daftar Pustaka Kerja.", "Failed to load Work Library.")
        );
        return;
      }

      setItems(Array.isArray(data.items) ? data.items : []);
      setCounts(data.counts || EMPTY_COUNTS);
      setDivisions(
        Array.isArray(data.divisions) && data.divisions.length > 0
          ? data.divisions
          : [LIBRARY_ALL_DIVISIONS_LABEL]
      );
      setActorDivision(data.actorDivision || "");
      setCanManage(Boolean(data.canManage));
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") return;
      setErrorMsg(
        tr(
          "Tidak dapat terhubung ke server. Coba muat ulang.",
          "Could not reach server. Please reload."
        )
      );
    } finally {
      if (abortRef.current === controller) {
        setLoading(false);
      }
    }
  }, [activeTab, divisionFilter, debouncedSearch, tr]);

  useEffect(() => {
    if (!urlHydrated) return;
    void loadLibrary();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadLibrary, urlHydrated]);

  const canPin =
    currentUser?.role === "kepala_admin" || currentUser?.role === "admin";

  const specificDivisions = useMemo(
    () =>
      divisions.filter(
        (d) => d.toLowerCase() !== LIBRARY_ALL_DIVISIONS_LABEL.toLowerCase()
      ),
    [divisions]
  );

  const hasActiveFilters =
    activeTab !== "all" || divisionFilter !== "all" || Boolean(debouncedSearch);

  const handleResetFilters = () => {
    setActiveTab("all");
    setDivisionFilter("all");
    setSearchInput("");
    setDebouncedSearch("");
  };

  const handleOpenCreate = () => {
    setModalMode("create");
    setEditingItem(null);
    setModalOpen(true);
  };

  const handleOpenEdit = (item: LibraryItemRecord) => {
    setModalMode("edit");
    setEditingItem(item);
    setModalOpen(true);
  };

  const handleDelete = async (item: LibraryItemRecord) => {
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

    setDeletingId(item.id);
    try {
      const res = await fetch(`/api/library/${item.id}`, { method: "DELETE", headers: withCsrfHeaders() });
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
      void loadLibrary();
    } catch {
      notify({
        type: "error",
        title: tr("Gagal Menghapus", "Delete Failed"),
        message: tr("Gangguan jaringan. Coba lagi.", "Network error. Please retry."),
        category: "Library",
      });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="w-full max-w-none space-y-5">
      {/* Page Header */}
      <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center shrink-0">
            <Library className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 tracking-tight leading-tight">
              {tr("Pustaka Kerja", "Work Library")}
            </h1>
            <p className="text-sm text-slate-600 mt-1 leading-relaxed">
              {tr(
                "Kumpulan video tutorial department, dokumen PDF, modul kerja, dan panduan praktis siap pakai.",
                "Department tutorial videos, PDF documents, work modules, and practical step-by-step guides."
              )}
            </p>
          </div>
        </div>

        {canManage && (
          <button
            type="button"
            onClick={handleOpenCreate}
            className="min-h-[44px] px-4 sm:px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm inline-flex items-center justify-center gap-2 shrink-0 whitespace-nowrap transition"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>{tr("Tambah Pustaka", "Add Resource")}</span>
          </button>
        )}
      </section>

      {/* Category Tabs */}
      <section aria-label={tr("Kategori Pustaka", "Library Categories")}>
        <div
          role="tablist"
          className="flex items-center gap-2 overflow-x-auto pb-1 -mx-1 px-1"
        >
          {TAB_CONFIG.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            const tabCount = counts[tab.id] ?? 0;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[44px] px-3.5 sm:px-4 py-2 rounded-xl border text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition ${
                  isActive
                    ? "bg-blue-600 border-blue-600 text-white shadow-sm"
                    : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300"
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive ? "text-white" : "text-slate-400"
                  }`}
                />
                <span>{tr(tab.labelId, tab.labelEn)}</span>
                <span
                  className={`text-xs font-bold px-2 py-0.5 rounded-full tabular-nums ${
                    isActive
                      ? "bg-white/20 text-white"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {tabCount}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Division Filter & Search Controls */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          {/* Search Input */}
          <div className="lg:col-span-6 relative">
            <label htmlFor="library-search" className="sr-only">
              {tr("Cari materi pustaka", "Search library resources")}
            </label>
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="library-search"
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={tr(
                "Cari judul, topik, kata kunci, atau penulis...",
                "Search title, topic, tags, or author..."
              )}
              className="w-full min-h-[44px] pl-10 pr-10 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput("");
                  setDebouncedSearch("");
                }}
                aria-label={tr("Hapus pencarian", "Clear search")}
                className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center absolute right-1.5 top-1/2 -translate-y-1/2 transition"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Division Select */}
          <div className="lg:col-span-6 flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setDivisionFilter("all")}
                className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-xs sm:text-sm font-semibold whitespace-nowrap transition ${
                  divisionFilter === "all"
                    ? "bg-slate-900 border-slate-900 text-white"
                    : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
                }`}
              >
                {tr("Semua Department", "All Departments")}
              </button>

              {actorDivision && (
                <button
                  type="button"
                  onClick={() => setDivisionFilter("mine")}
                  title={actorDivision}
                  className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-xs sm:text-sm font-semibold whitespace-nowrap transition ${
                    divisionFilter === "mine"
                      ? "bg-blue-50 border-blue-400 text-blue-700"
                      : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {tr("Department Saya", "My Department")}
                </button>
              )}
            </div>

            <div className="flex-1 min-w-0">
              <label htmlFor="library-division-select" className="sr-only">
                {tr("Pilih Department", "Select Department")}
              </label>
              <select
                id="library-division-select"
                value={
                  divisionFilter === "all" || divisionFilter === "mine"
                    ? ""
                    : divisionFilter
                }
                onChange={(e) => {
                  const val = e.target.value;
                  setDivisionFilter(val || "all");
                }}
                className="w-full max-w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-800 focus:border-blue-600 focus:outline-none"
              >
                <option value="">
                  {tr("Pilih department lain...", "Filter by department...")}
                </option>
                <option value="general">
                  {tr("Umum (Semua Department)", "General (All Departments)")}
                </option>
                {specificDivisions.map((div) => (
                  <option key={div} value={div}>
                    {div}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Active filter summary line */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 pt-0.5">
          <span>
            {loading
              ? tr("Memuat materi...", "Loading resources...")
              : tr(
                  `Menampilkan ${items.length} materi${
                    divisionFilter === "mine" && actorDivision
                      ? ` untuk department ${actorDivision} & umum`
                      : divisionFilter === "general"
                        ? " untuk kategori umum (semua department)"
                        : divisionFilter !== "all"
                          ? ` pada department ${divisionFilter}`
                          : ""
                  }.`,
                  `Showing ${items.length} resource${items.length === 1 ? "" : "s"}${
                    divisionFilter === "mine" && actorDivision
                      ? ` for ${actorDivision} & general`
                      : divisionFilter === "general"
                        ? " in general (all departments)"
                        : divisionFilter !== "all"
                          ? ` in ${divisionFilter}`
                          : ""
                  }.`
                )}
          </span>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="text-blue-600 hover:text-blue-700 font-semibold inline-flex items-center gap-1"
            >
              <X className="w-3.5 h-3.5" />
              <span>{tr("Reset Filter", "Reset Filters")}</span>
            </button>
          )}
        </div>
      </section>

      {/* Error Banner */}
      {errorMsg && (
        <div
          role="alert"
          className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 text-sm text-rose-800">
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadLibrary()}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-white border border-rose-200 text-rose-700 text-sm font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-rose-100 transition shrink-0"
          >
            <RefreshCw className="w-4 h-4" />
            <span>{tr("Coba Lagi", "Try Again")}</span>
          </button>
        </div>
      )}

      {/* Content Grid */}
      {loading ? (
        <ContentLoading
          size="md"
          title="Memuat Pustaka Kerja..."
          subtitle="Mengambil daftar dokumen SOP, panduan, dan media pembelajaran..."
          statusText="Memuat item Pustaka Kerja..."
        />
      ) : items.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 px-6 py-14 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
            <Library className="w-6 h-6" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h2 className="text-lg font-bold text-slate-900">
              {hasActiveFilters
                ? tr("Tidak ada materi yang cocok", "No matching resources found")
                : tr("Pustaka Kerja masih kosong", "Work Library is empty")}
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              {hasActiveFilters
                ? tr(
                    "Coba ubah kategori, pilih Semua Department, atau hapus kata kunci pencarian.",
                    "Try changing the category, selecting All Departments, or clearing your search."
                  )
                : tr(
                    "Tambahkan video tutorial, dokumen PDF, modul kerja, atau panduan langkah kerja pertama Anda.",
                    "Add your first tutorial video, PDF document, work module, or step-by-step guide."
                  )}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="min-h-[44px] px-5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold transition"
              >
                {tr("Tampilkan Semua", "Show All")}
              </button>
            )}
            {canManage && (
              <button
                type="button"
                onClick={handleOpenCreate}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center gap-2 transition"
              >
                <Plus className="w-4 h-4" />
                <span>{tr("Tambah Pustaka", "Add Resource")}</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {items.map((item) => {
            const categories = getDistinctLibraryCategories(item);
            const detailHref = `/library/${item.id}`;
            const resourceCount = Array.isArray(item.resources)
              ? item.resources.length
              : 1;
            const mediaCount = (item.resources || []).filter((r) => Boolean(r.contentUrl)).length;

            return (
              <article
                key={item.id}
                className="bg-white rounded-2xl border border-slate-200 hover:border-blue-300 hover:shadow-sm transition flex flex-col overflow-hidden"
              >
                <Link
                  href={detailHref}
                  onClick={() => dispatchNavigationStart(detailHref)}
                  className="group flex-1 p-5 flex flex-col gap-3 focus-visible:outline-none"
                >
                  {/* Top Badges */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {categories.length === 0 ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full border border-slate-200 bg-slate-100 text-slate-600 whitespace-nowrap">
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
                            className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full border whitespace-nowrap ${catMeta.badgeClass}`}
                          >
                            <CatIcon className="w-3.5 h-3.5 shrink-0" />
                            <span>{tr(catMeta.labelId, catMeta.labelEn)}</span>
                          </span>
                        );
                      })
                    )}

                    <span className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 border border-slate-200/80 whitespace-nowrap max-w-full">
                      <Building2 className="w-3 h-3 text-slate-500 shrink-0" />
                      <span className="truncate">
                        {item.division === LIBRARY_ALL_DIVISIONS_LABEL
                          ? tr("Semua Department", "All Departments")
                          : item.division}
                      </span>
                    </span>

                    {item.isPinned && (
                      <span
                        title={tr("Disematkan", "Pinned")}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap"
                      >
                        <Pin className="w-3 h-3 shrink-0" />
                        <span>{tr("Utama", "Pinned")}</span>
                      </span>
                    )}

                    {item.restrictedToDivision && (
                      <span
                        title={tr("Khusus department terkait", "Restricted to department")}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-800 text-white whitespace-nowrap"
                      >
                        <Lock className="w-3 h-3 shrink-0" />
                        <span>{tr("Khusus Department", "Department Only")}</span>
                      </span>
                    )}

                    {(() => {
                      const apStatus = normalizeApprovalStatus(item.approvalStatus, "Approved");
                      if (apStatus === "Approved" && !item.canEdit) return null;
                      const apMeta = getApprovalBadgeMeta(apStatus);
                      return (
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${apMeta.badgeClass}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${apMeta.dotClass}`} />
                          <span>{apMeta.label}</span>
                        </span>
                      );
                    })()}
                  </div>

                  {/* Title & Summary */}
                  <div className="space-y-1.5 flex-1">
                    <h2 className="text-base font-bold text-slate-900 leading-snug line-clamp-2 group-hover:text-blue-700 transition-colors">
                      {item.title}
                    </h2>
                    {item.description && (
                      <p className="text-sm text-slate-600 leading-relaxed line-clamp-2">
                        {item.description}
                      </p>
                    )}
                  </div>

                  {/* Metadata Strip */}
                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs text-slate-500">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
                      <span className="inline-flex items-center gap-1 tabular-nums whitespace-nowrap font-medium text-slate-700">
                        <Layers className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                        {resourceCount} {tr("Bahan Ajar", "Materials")}
                      </span>
                      <span className="inline-flex items-center gap-1 tabular-nums whitespace-nowrap">
                        <Eye className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        {item.viewCount}
                      </span>
                      {mediaCount > 0 && (
                        <span className="inline-flex items-center gap-1 text-blue-600 font-medium whitespace-nowrap tabular-nums">
                          <Paperclip className="w-3.5 h-3.5 shrink-0" />
                          {mediaCount > 1
                            ? tr(`${mediaCount} Tautan/Berkas`, `${mediaCount} Files/Links`)
                            : item.category === "video"
                              ? tr("Video", "Video")
                              : tr("Berkas", "File")}
                        </span>
                      )}
                    </div>

                    <span className="inline-flex items-center gap-1 text-blue-600 font-semibold whitespace-nowrap shrink-0 group-hover:translate-x-0.5 transition-transform">
                      <span>{tr("Buka", "Open")}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </Link>

                {/* Manager Controls (kept outside <Link> for clean accessibility) */}
                {(item.canEdit || item.canDelete) && (
                  <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-slate-500 truncate">
                      {formatShortDate(item.updatedAt)}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {(() => {
                        const apSt = normalizeApprovalStatus(item.approvalStatus, "Approved");
                        if (
                          item.canEdit &&
                          (apSt === "Draft" || apSt === "Revision Required" || apSt === "Rejected")
                        ) {
                          return (
                            <button
                              type="button"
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
                                void loadLibrary();
                              }}
                              className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-semibold inline-flex items-center gap-1 transition"
                            >
                              <span>{tr("Ajukan Approval", "Submit Approval")}</span>
                            </button>
                          );
                        }
                        if (currentUser?.role === "kepala_admin" && apSt !== "Approved") {
                          return (
                            <button
                              type="button"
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
                                void loadLibrary();
                              }}
                              className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold inline-flex items-center gap-1 transition"
                            >
                              <span>Approve</span>
                            </button>
                          );
                        }
                        return null;
                      })()}
                      {item.canEdit && (
                        <>
                          <Link
                            href={`/library/${item.id}/manage`}
                            onClick={() => dispatchNavigationStart(`/library/${item.id}/manage`)}
                            className="min-h-[36px] px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 font-semibold inline-flex items-center gap-1.5 transition"
                          >
                            <Layers className="w-3.5 h-3.5" />
                            <span>{tr("Kelola Bahan", "Materials")}</span>
                          </Link>
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(item)}
                            className="min-h-[36px] px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-semibold inline-flex items-center gap-1 transition"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>{tr("Info", "Info")}</span>
                          </button>
                        </>
                      )}
                      {item.canDelete && (
                        <button
                          type="button"
                          disabled={deletingId === item.id}
                          onClick={() => void handleDelete(item)}
                          className="min-h-[36px] px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-300 text-slate-700 hover:text-rose-700 font-semibold inline-flex items-center gap-1 transition disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{tr("Hapus", "Delete")}</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      <LibraryItemFormModal
        open={modalOpen}
        mode={modalMode}
        initialItem={editingItem}
        defaultCategory={activeTab === "all" ? "video" : activeTab}
        divisions={divisions}
        canPin={canPin}
        onClose={() => setModalOpen(false)}
        onSaved={(saved) => {
          setModalOpen(false);
          if (modalMode === "create") {
            const target = `/library/${saved.id}/manage`;
            dispatchNavigationStart(target);
            router.push(target);
          } else {
            void loadLibrary();
          }
        }}
      />
    </div>
  );
}
