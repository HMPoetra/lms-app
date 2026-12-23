"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Eye,
  Gamepad2,
  Plus,
  ShieldAlert,
  SquarePen,
  Trash2,
} from "lucide-react";
import {
  CaseStudyTask,
  CrosswordClueItem,
  EssayPrompt,
  ModuleQuizPackage,
  MultipleChoiceQuestion,
  QUIZ_CATEGORIES,
  SopGameChallenge,
  useLMS,
} from "@/context/LMSContext";
import { useFeedback } from "@/context/FeedbackContext";
import {
  canAccessRepositoryGroup,
  getEntityRelationSummary,
  paginateItems,
} from "@/lib/lms-repository";
import {
  RepositoryColumn,
  RepositoryDataTable,
  RepositoryDetailDrawer,
  RepositoryModalForm,
  RepositoryShellHeader,
  RepositoryStatusBadge,
  RepositoryToolbar,
} from "@/components/repository";
import { dispatchNavigationStart } from "@/components/LoadingIndicators";
import { OptionalDurationField } from "@/components/OptionalDurationField";
import { formatOptionalMinutes } from "@/lib/lms-audience";

type EvalTab = "packages" | "mc" | "essay" | "tasks" | "tts" | "games";

export default function RepositoryEvaluationsPage() {
  const store = useLMS();
  const { notify, confirm } = useFeedback();
  const {
    currentUser,
    isStoreHydrated,
    modules,
    quizPackages,
    mcQuestions,
    essayPrompts,
    caseTasks,
    crosswordClues,
    sopGames,
    assessmentSubmissions,
    getModuleTitle,
    getUserName,
    updateQuizPackageModules,
    deleteQuizPackage,
    deleteMcQuestion,
    deleteEssayPrompt,
    deleteCaseTask,
    deleteCrosswordClue,
  } = store;

  const allowed = canAccessRepositoryGroup(currentUser.role, "evaluations");
  const canEdit = store.can("manage_quiz");

  const [tab, setTab] = useState<EvalTab>("packages");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [moduleFilter, setModuleFilter] = useState("ALL");
  const [sortBy, setSortBy] = useState("id");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [detailPkgId, setDetailPkgId] = useState<string | null>(null);
  const [editPkg, setEditPkg] = useState<ModuleQuizPackage | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftMinutes, setDraftMinutes] = useState(25);
  const [draftKkm, setDraftKkm] = useState(75);
  const [draftLinkedModIds, setDraftLinkedModIds] = useState<number[]>([]);
  const [initialSig, setInitialSig] = useState("");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const p = new URLSearchParams(window.location.search);
    const t = p.get("tab") as EvalTab | null;
    if (t && ["packages", "mc", "essay", "tasks", "tts", "games"].includes(t)) {
      setTab(t);
    }
    const insp = p.get("inspect");
    if (insp && (!t || t === "packages")) {
      setDetailPkgId(insp);
    }
  }, []);

  const snapshot = useMemo(
    () => ({
      schemaVersion: 2,
      users: store.users,
      companies: store.companies,
      placements: store.placements,
      jobPositions: store.jobPositions,
      jobLevels: store.jobLevels,
      trainingNames: store.trainingNames,
      modules: store.modules,
      materials: store.materials,
      moduleEnabledCategories: store.moduleEnabledCategories,
      moduleWeights: store.moduleWeights,
      moduleWeightModes: store.moduleWeightModes,
      schedules: store.schedules,
      quizPackages: store.quizPackages,
      mcQuestions: store.mcQuestions,
      essayPrompts: store.essayPrompts,
      caseTasks: store.caseTasks,
      crosswordClues: store.crosswordClues,
      sopGames: store.sopGames,
      assessmentSubmissions: store.assessmentSubmissions,
      enrollments: store.enrollments,
      reports: store.reports,
      auditLogs: store.auditLogs,
      tieredPrograms: store.tieredPrograms,
      personalNotesByUserMaterial: store.personalNotesByUserMaterial,
    }),
    [store]
  );

  const countItemsForPackage = (pkg: ModuleQuizPackage): number => {
    switch (pkg.category) {
      case "Pilihan Ganda":
        return mcQuestions.filter((q) => q.quizPackageId === pkg.id).length;
      case "Esay":
        return essayPrompts.filter((e) => e.quizPackageId === pkg.id).length;
      case "Tugas":
        return caseTasks.filter((t) => t.quizPackageId === pkg.id).length;
      case "Teka Teki Silang":
        return crosswordClues.filter((c) => c.quizPackageId === pkg.id).length;
      case "Games":
        return sopGames.filter((g) => g.quizPackageId === pkg.id).length;
    }
  };

  const countSubsForPackage = (pkgId: string): number =>
    assessmentSubmissions.filter((s) => s.quizPackageId === pkgId).length;

  const filteredPackages = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = quizPackages.filter((p) => {
      if (statusFilter !== "ALL" && p.category !== statusFilter) return false;
      if (
        moduleFilter !== "ALL" &&
        !p.linkedModuleIds.includes(Number(moduleFilter)) &&
        String(p.moduleId) !== moduleFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.linkedModuleIds.some((mid) => getModuleTitle(mid).toLowerCase().includes(q))
      );
    });
    const sorted = [...list].sort((a, b) =>
      sortBy === "title"
        ? a.title.localeCompare(b.title)
        : sortBy === "count"
          ? countItemsForPackage(a) - countItemsForPackage(b)
          : a.id.localeCompare(b.id)
    );
    return sortDir === "desc" ? sorted.reverse() : sorted;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quizPackages, search, statusFilter, moduleFilter, sortBy, sortDir, mcQuestions, essayPrompts, caseTasks, crosswordClues, sopGames]);

  const filteredMc = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mcQuestions.filter((item) => {
      if (moduleFilter !== "ALL" && String(item.moduleId) !== moduleFilter) return false;
      if (!q) return true;
      return (
        item.question.toLowerCase().includes(q) ||
        getModuleTitle(item.moduleId).toLowerCase().includes(q)
      );
    });
  }, [mcQuestions, search, moduleFilter, getModuleTitle]);

  const filteredEssay = useMemo(() => {
    const q = search.trim().toLowerCase();
    return essayPrompts.filter((item) => {
      if (moduleFilter !== "ALL" && String(item.moduleId) !== moduleFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.prompt.toLowerCase().includes(q)
      );
    });
  }, [essayPrompts, search, moduleFilter]);

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return caseTasks.filter((item) => {
      if (moduleFilter !== "ALL" && String(item.moduleId) !== moduleFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.scenario.toLowerCase().includes(q)
      );
    });
  }, [caseTasks, search, moduleFilter]);

  const filteredTts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return crosswordClues.filter((item) => {
      if (moduleFilter !== "ALL" && String(item.moduleId) !== moduleFilter) return false;
      if (!q) return true;
      return (
        item.word.toLowerCase().includes(q) ||
        item.clue.toLowerCase().includes(q)
      );
    });
  }, [crosswordClues, search, moduleFilter]);

  const filteredGames = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sopGames.filter((item) => {
      if (moduleFilter !== "ALL" && String(item.moduleId) !== moduleFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
  }, [sopGames, search, moduleFilter]);

  const pagedPkgs = useMemo(
    () => paginateItems(filteredPackages, page, pageSize),
    [filteredPackages, page, pageSize]
  );
  const pagedMc = useMemo(
    () => paginateItems(filteredMc, page, pageSize),
    [filteredMc, page, pageSize]
  );
  const pagedEssay = useMemo(
    () => paginateItems(filteredEssay, page, pageSize),
    [filteredEssay, page, pageSize]
  );
  const pagedTasks = useMemo(
    () => paginateItems(filteredTasks, page, pageSize),
    [filteredTasks, page, pageSize]
  );
  const pagedTts = useMemo(
    () => paginateItems(filteredTts, page, pageSize),
    [filteredTts, page, pageSize]
  );
  const pagedGames = useMemo(
    () => paginateItems(filteredGames, page, pageSize),
    [filteredGames, page, pageSize]
  );

  const detailPkg = useMemo(
    () => (detailPkgId ? quizPackages.find((p) => p.id === detailPkgId) || null : null),
    [quizPackages, detailPkgId]
  );
  const detailRel = useMemo(
    () =>
      detailPkg
        ? getEntityRelationSummary(snapshot, "quizPackage", detailPkg.id)
        : null,
    [snapshot, detailPkg]
  );

  const openEditPkgModal = (pkg: ModuleQuizPackage) => {
    setEditPkg(pkg);
    setDraftTitle(pkg.title);
    setDraftMinutes(pkg.estimatedMinutes);
    setDraftKkm(pkg.passingGrade);
    setDraftLinkedModIds(pkg.linkedModuleIds);
    setInitialSig(
      `${pkg.title}|${pkg.estimatedMinutes}|${pkg.passingGrade}|${pkg.linkedModuleIds.join(",")}`
    );
  };

  const handleDeletePkg = async (pkg: ModuleQuizPackage) => {
    const usedCount = countSubsForPackage(pkg.id);
    if (usedCount > 0) {
      notify({
        type: "warning",
        title: "Paket Sedang Digunakan",
        message: `Paket "${pkg.title}" memiliki ${usedCount} pengerjaan peserta. Penghapusan diblokir demi integritas nilai.`,
        category: "Bank Soal",
      });
      return;
    }
    const ok = await confirm({
      title: `Hapus Paket "${pkg.title}"?`,
      message:
        "Seluruh butir soal/clue pada paket yang belum pernah dikerjakan peserta ini akan ikut dihapus.",
      confirmLabel: "Ya, Hapus Paket",
      variant: "danger",
    });
    if (!ok) return;
    const res = deleteQuizPackage(pkg.id);
    if (res && !res.ok && res.error) {
      notify({
        type: "error",
        title: "Hapus Ditolak",
        message: res.error,
        category: "Bank Soal",
      });
    } else {
      notify({
        type: "success",
        title: "Paket Dihapus",
        message: `Paket evaluasi "${pkg.title}" telah dihapus.`,
        category: "Bank Soal",
      });
    }
  };

  if (!allowed) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-2">
        <ShieldAlert className="w-8 h-8 text-rose-500 mx-auto" />
        <h2 className="text-base font-bold text-slate-900">
          Akses Bank Soal &amp; Evaluasi Dibatasi
        </h2>
        <p className="text-xs text-slate-500">
          Hanya Trainer, Admin, atau Kepala Admin yang dapat meninjau Pusat Data evaluasi.
        </p>
      </div>
    );
  }

  const resetFilters = () => {
    setSearch("");
    setStatusFilter("ALL");
    setModuleFilter("ALL");
    setPage(1);
  };

  const pkgColumns: RepositoryColumn<ModuleQuizPackage>[] = [
    {
      key: "id",
      header: "ID & Kategori",
      render: (p) => (
        <div>
          <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
            {p.id}
          </span>
          <div className="text-[11px] font-semibold text-blue-700 mt-0.5">
            {p.category}
          </div>
        </div>
      ),
    },
    {
      key: "title",
      header: "Judul Paket & Modul Terkait",
      render: (p) => (
        <div className="min-w-[200px]">
          <div className="font-semibold text-slate-900">{p.title}</div>
          <div className="text-[11px] text-slate-500">
            Modul: {p.linkedModuleIds.map((mid) => getModuleTitle(mid)).join(", ") || "-"}
          </div>
        </div>
      ),
    },
    {
      key: "counts",
      header: "Soal & KKM",
      render: (p) => (
        <span className="font-medium text-slate-700 tabular-nums">
          {[
            `${countItemsForPackage(p)} Butir`,
            formatOptionalMinutes(p.estimatedMinutes, "short"),
            `KKM ${p.passingGrade}`,
          ]
            .filter(Boolean)
            .join(" • ")}
        </span>
      ),
    },
    {
      key: "usage",
      header: "Status Penggunaan",
      render: (p) => {
        const subs = countSubsForPackage(p.id);
        return (
          <div className="flex items-center gap-1.5">
            <RepositoryStatusBadge status={subs > 0 ? "Digunakan" : "Siap Pakai"} />
            <span className="text-[11px] text-slate-500 tabular-nums">({subs}x)</span>
          </div>
        );
      },
    },
  ];

  const mcColumns: RepositoryColumn<MultipleChoiceQuestion>[] = [
    { key: "id", header: "ID", render: (q) => <span className="font-mono">#{q.id}</span> },
    {
      key: "q",
      header: "Pertanyaan Pilihan Ganda",
      render: (q) => <span className="font-semibold text-slate-900">{q.question}</span>,
    },
    {
      key: "mod",
      header: "Modul Terkait",
      render: (q) => <span className="text-slate-600">{getModuleTitle(q.moduleId)}</span>,
    },
    {
      key: "ans",
      header: "Kunci",
      render: (q) => (
        <span className="font-semibold text-emerald-700">{q.options[q.correctIndex]}</span>
      ),
    },
  ];

  const essayColumns: RepositoryColumn<EssayPrompt>[] = [
    { key: "id", header: "ID", render: (e) => <span className="font-mono">#{e.id}</span> },
    {
      key: "title",
      header: "Judul & Prompt Esai",
      render: (e) => (
        <div>
          <div className="font-semibold text-slate-900">{e.title}</div>
          <div className="text-[11px] text-slate-500 line-clamp-2 max-w-md">{e.prompt}</div>
        </div>
      ),
    },
    {
      key: "rubric",
      header: "Kata Kunci Rubrik",
      render: (e) => (
        <div className="flex flex-wrap gap-1">
          {e.rubricKeywords.map((kw, i) => (
            <span key={i} className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 text-[10px] font-medium">
              {kw}
            </span>
          ))}
        </div>
      ),
    },
  ];

  const taskColumns: RepositoryColumn<CaseStudyTask>[] = [
    { key: "id", header: "ID", render: (t) => <span className="font-mono">#{t.id}</span> },
    {
      key: "title",
      header: "Judul Studi Kasus / Tugas",
      render: (t) => (
        <div>
          <div className="font-semibold text-slate-900">{t.title}</div>
          <div className="text-[11px] text-slate-500 line-clamp-2 max-w-md">{t.scenario}</div>
        </div>
      ),
    },
    {
      key: "deliv",
      header: "Deliverables",
      render: (t) => <span className="text-slate-700">{t.deliverables.length} item eviden</span>,
    },
  ];

  const ttsColumns: RepositoryColumn<CrosswordClueItem>[] = [
    {
      key: "num",
      header: "No & Arah",
      render: (c) => (
        <span className="font-mono font-bold">
          #{c.number} {c.direction}
        </span>
      ),
    },
    {
      key: "word",
      header: "Jawaban Kata",
      render: (c) => (
        <span className="font-mono font-bold px-2 py-0.5 rounded bg-orange-50 text-orange-800 border border-orange-200">
          {c.word}
        </span>
      ),
    },
    {
      key: "clue",
      header: "Petunjuk Clue",
      render: (c) => <span className="text-slate-700">{c.clue}</span>,
    },
  ];

  const gameColumns: RepositoryColumn<SopGameChallenge>[] = [
    { key: "id", header: "ID", render: (g) => <span className="font-mono">#{g.id}</span> },
    {
      key: "title",
      header: "Skenario Games Urutan SOP",
      render: (g) => (
        <div>
          <div className="font-semibold text-slate-900">{g.title}</div>
          <div className="text-[11px] text-slate-500">{g.description}</div>
        </div>
      ),
    },
    {
      key: "steps",
      header: "Jumlah Langkah",
      render: (g) => <span className="font-semibold tabular-nums">{g.orderedSteps.length} langkah SOP</span>,
    },
  ];

  const totalByTab =
    tab === "packages"
      ? filteredPackages.length
      : tab === "mc"
        ? filteredMc.length
        : tab === "essay"
          ? filteredEssay.length
          : tab === "tasks"
            ? filteredTasks.length
            : tab === "tts"
              ? filteredTts.length
              : filteredGames.length;

  return (
    <div className="space-y-5">
      <RepositoryShellHeader
        breadcrumbs={[{ label: "Bank Soal & Evaluasi" }]}
        title="Bank Soal & Evaluasi"
        description="Pusat pengelolaan paket Quiz & Games, butir Pilihan Ganda, Esai Analitis, Tugas Studi Kasus, Teka-Teki Silang 2D, dan Games Urutan SOP."
        totalCount={totalByTab}
        icon={<Gamepad2 className="w-5 h-5" />}
        primaryAction={
          canEdit
            ? {
                label: "Buat Paket Evaluasi Baru",
                href: "/quiz/create",
                icon: <Plus className="w-3.5 h-3.5" />,
              }
            : undefined
        }
        tabs={[
          { key: "packages", label: "Paket Quiz & Games", count: quizPackages.length },
          { key: "mc", label: "Pilihan Ganda", count: mcQuestions.length },
          { key: "essay", label: "Esai", count: essayPrompts.length },
          { key: "tasks", label: "Studi Kasus", count: caseTasks.length },
          { key: "tts", label: "Clue TTS", count: crosswordClues.length },
          { key: "games", label: "Games SOP", count: sopGames.length },
        ]}
        activeTabKey={tab}
        onSelectTab={(k) => {
          setTab(k as EvalTab);
          resetFilters();
        }}
      />

      <RepositoryToolbar
        search={search}
        onSearchChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
        searchPlaceholder="Cari judul paket, pertanyaan, kata kunci, atau modul terkait..."
        statusFilter={tab === "packages" ? statusFilter : undefined}
        onStatusFilterChange={
          tab === "packages"
            ? (val) => {
                setStatusFilter(val);
                setPage(1);
              }
            : undefined
        }
        statusOptions={
          tab === "packages"
            ? [
                { value: "ALL", label: "Semua Kategori" },
                ...QUIZ_CATEGORIES.map((c) => ({ value: c, label: c })),
              ]
            : undefined
        }
        relationLabel="Modul"
        relationFilter={moduleFilter}
        onRelationFilterChange={(val) => {
          setModuleFilter(val);
          setPage(1);
        }}
        relationOptions={[
          { value: "ALL", label: "Semua Modul" },
          ...modules.map((m) => ({
            value: String(m.id),
            label: `${m.moduleCode} — ${m.moduleTitle}`,
          })),
        ]}
        sortBy={tab === "packages" ? sortBy : undefined}
        onSortByChange={tab === "packages" ? setSortBy : undefined}
        sortOptions={
          tab === "packages"
            ? [
                { value: "id", label: "ID" },
                { value: "title", label: "Judul Paket" },
                { value: "count", label: "Jumlah Soal" },
              ]
            : undefined
        }
        sortDir={sortDir}
        onSortDirToggle={
          tab === "packages"
            ? () => setSortDir((d) => (d === "asc" ? "desc" : "asc"))
            : undefined
        }
        pageSize={pageSize}
        onPageSizeChange={(sz) => {
          setPageSize(sz);
          setPage(1);
        }}
        onResetFilters={resetFilters}
        hasActiveFilters={Boolean(search) || statusFilter !== "ALL" || moduleFilter !== "ALL"}
      />

      {tab === "packages" && (
        <RepositoryDataTable
          rows={pagedPkgs.slice}
          columns={pkgColumns}
          keyExtractor={(p) => p.id}
          totalItems={pagedPkgs.totalItems}
          currentPage={pagedPkgs.currentPage}
          totalPages={pagedPkgs.totalPages}
          startIndex={pagedPkgs.startIndex}
          endIndex={pagedPkgs.endIndex}
          onPageChange={setPage}
          isLoading={!isStoreHydrated}
          onRowClick={(p) => setDetailPkgId(p.id)}
          onResetFilters={resetFilters}
          renderRowActions={(p) => (
            <>
              <button
                type="button"
                onClick={() => setDetailPkgId(p.id)}
                className="px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold inline-flex items-center gap-1"
              >
                <Eye className="w-3 h-3" />
                <span>Detail</span>
              </button>
              {canEdit && (
                <>
                  <button
                    type="button"
                    onClick={() => openEditPkgModal(p)}
                    className="p-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700"
                    title="Edit Relasi & Pengaturan"
                  >
                    <SquarePen className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeletePkg(p)}
                    className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700"
                    title="Hapus Paket"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </>
          )}
        />
      )}

      {tab === "mc" && (
        <RepositoryDataTable
          rows={pagedMc.slice}
          columns={mcColumns}
          keyExtractor={(q) => q.id}
          totalItems={pagedMc.totalItems}
          currentPage={pagedMc.currentPage}
          totalPages={pagedMc.totalPages}
          startIndex={pagedMc.startIndex}
          endIndex={pagedMc.endIndex}
          onPageChange={setPage}
          isLoading={!isStoreHydrated}
          onResetFilters={resetFilters}
          renderRowActions={(q) =>
            canEdit && (
              <button
                type="button"
                onClick={async () => {
                  const ok = await confirm({
                    title: `Hapus Soal PG #${q.id}?`,
                    message: "Butir soal akan dihapus dari bank soal modul.",
                    confirmLabel: "Hapus",
                    variant: "danger",
                  });
                  if (ok) deleteMcQuestion(q.id);
                }}
                className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )
          }
        />
      )}

      {tab === "essay" && (
        <RepositoryDataTable
          rows={pagedEssay.slice}
          columns={essayColumns}
          keyExtractor={(e) => e.id}
          totalItems={pagedEssay.totalItems}
          currentPage={pagedEssay.currentPage}
          totalPages={pagedEssay.totalPages}
          startIndex={pagedEssay.startIndex}
          endIndex={pagedEssay.endIndex}
          onPageChange={setPage}
          isLoading={!isStoreHydrated}
          onResetFilters={resetFilters}
          renderRowActions={(e) =>
            canEdit && (
              <button
                type="button"
                onClick={async () => {
                  const ok = await confirm({
                    title: `Hapus Soal Esai "${e.title}"?`,
                    message: "Prompt dan rubrik akan dihapus dari bank soal.",
                    confirmLabel: "Hapus",
                    variant: "danger",
                  });
                  if (ok) deleteEssayPrompt(e.id);
                }}
                className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )
          }
        />
      )}

      {tab === "tasks" && (
        <RepositoryDataTable
          rows={pagedTasks.slice}
          columns={taskColumns}
          keyExtractor={(t) => t.id}
          totalItems={pagedTasks.totalItems}
          currentPage={pagedTasks.currentPage}
          totalPages={pagedTasks.totalPages}
          startIndex={pagedTasks.startIndex}
          endIndex={pagedTasks.endIndex}
          onPageChange={setPage}
          isLoading={!isStoreHydrated}
          onResetFilters={resetFilters}
          renderRowActions={(t) =>
            canEdit && (
              <button
                type="button"
                onClick={async () => {
                  const ok = await confirm({
                    title: `Hapus Studi Kasus "${t.title}"?`,
                    message: "Skenario tugas akan dihapus.",
                    confirmLabel: "Hapus",
                    variant: "danger",
                  });
                  if (ok) deleteCaseTask(t.id);
                }}
                className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )
          }
        />
      )}

      {tab === "tts" && (
        <RepositoryDataTable
          rows={pagedTts.slice}
          columns={ttsColumns}
          keyExtractor={(c) => c.id}
          totalItems={pagedTts.totalItems}
          currentPage={pagedTts.currentPage}
          totalPages={pagedTts.totalPages}
          startIndex={pagedTts.startIndex}
          endIndex={pagedTts.endIndex}
          onPageChange={setPage}
          isLoading={!isStoreHydrated}
          onResetFilters={resetFilters}
          renderRowActions={(c) =>
            canEdit && (
              <button
                type="button"
                onClick={async () => {
                  const ok = await confirm({
                    title: `Hapus Clue TTS "${c.word}"?`,
                    message: "Petunjuk TTS akan dihapus.",
                    confirmLabel: "Hapus",
                    variant: "danger",
                  });
                  if (ok) deleteCrosswordClue(c.id);
                }}
                className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )
          }
        />
      )}

      {tab === "games" && (
        <RepositoryDataTable
          rows={pagedGames.slice}
          columns={gameColumns}
          keyExtractor={(g) => g.id}
          totalItems={pagedGames.totalItems}
          currentPage={pagedGames.currentPage}
          totalPages={pagedGames.totalPages}
          startIndex={pagedGames.startIndex}
          endIndex={pagedGames.endIndex}
          onPageChange={setPage}
          isLoading={!isStoreHydrated}
          onResetFilters={resetFilters}
          renderRowActions={(g) => {
            const targetPkgId =
              g.quizPackageId ||
              quizPackages.find(
                (p) =>
                  p.category === "Games" &&
                  (p.moduleId === g.moduleId || p.linkedModuleIds?.includes(g.moduleId))
              )?.id;
            if (!canEdit || !targetPkgId) {
              return (
                <span className="text-[11px] font-semibold text-slate-400">
                  {targetPkgId ? "Lihat Saja" : "Belum Ditautkan Paket"}
                </span>
              );
            }
            return (
              <Link
                href={`/quiz/${targetPkgId}`}
                onClick={() => dispatchNavigationStart(`/quiz/${targetPkgId}`)}
                className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-blue-600 text-white text-[11px] font-semibold"
              >
                Kelola di Builder
              </Link>
            );
          }}
        />
      )}

      <RepositoryDetailDrawer
        open={Boolean(detailPkg)}
        onClose={() => setDetailPkgId(null)}
        title={detailPkg?.title || ""}
        subtitle={detailPkg ? `${detailPkg.category} • Pembuat: ${getUserName(detailPkg.createdBy)}` : ""}
        recordId={detailPkg?.id || ""}
        status={
          detailPkg
            ? countSubsForPackage(detailPkg.id) > 0
              ? "Digunakan"
              : "Siap Pakai"
            : undefined
        }
        generalFields={
          detailPkg
            ? [
                { label: "Kategori Evaluasi", value: detailPkg.category },
                {
                  label: formatOptionalMinutes(detailPkg.estimatedMinutes, "lower")
                    ? "Jumlah Soal & Durasi"
                    : "Jumlah Soal",
                  value: [
                    `${countItemsForPackage(detailPkg)} butir`,
                    formatOptionalMinutes(detailPkg.estimatedMinutes, "lower"),
                  ]
                    .filter(Boolean)
                    .join(" • "),
                },
                { label: "Standar KKM", value: `${detailPkg.passingGrade} / 100` },
                {
                  label: "Batas Percobaan",
                  value: detailPkg.attemptLimit ? `${detailPkg.attemptLimit}x` : "Tidak Dibatasi",
                },
                { label: "Deskripsi", value: detailPkg.description || "-", fullWidth: true },
              ]
            : []
        }
        relations={
          detailRel?.links.map((l) => ({
            label: l.label,
            count: l.count,
            href: l.href,
            description: "Relasi paket evaluasi dengan modul dan pengumpulan peserta.",
          })) || []
        }
        auditLogs={detailRel?.matchingAuditLogs || []}
        footerActions={
          detailPkg && (
            <>
              {canEdit && (
                <Link
                  href={`/quiz/${detailPkg.id}`}
                  onClick={() => dispatchNavigationStart(`/quiz/${detailPkg.id}`)}
                  className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-blue-600 text-white text-xs font-semibold"
                >
                  Buka Builder Soal
                </Link>
              )}
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    const target = detailPkg;
                    setDetailPkgId(null);
                    openEditPkgModal(target);
                  }}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                >
                  Edit Relasi Modul
                </button>
              )}
            </>
          )
        }
      />

      <RepositoryModalForm
        open={Boolean(editPkg)}
        onClose={() => setEditPkg(null)}
        title={`Edit Pengaturan Paket (${editPkg?.id || ""})`}
        subtitle="Hubungkan paket ke satu atau beberapa modul kurikulum sekaligus perbarui KKM & durasi."
        onSubmit={(e) => {
          e.preventDefault();
          if (!editPkg) return;
          updateQuizPackageModules(editPkg.id, draftLinkedModIds, {
            title: draftTitle,
            estimatedMinutes: draftMinutes,
            passingGrade: draftKkm,
          });
          setEditPkg(null);
          notify({
            type: "success",
            title: "Paket Evaluasi Diperbarui",
            message: `Pengaturan "${draftTitle}" berhasil disinkronkan.`,
            category: "Bank Soal",
          });
        }}
        submitLabel="Simpan Paket"
        isDirty={
          Boolean(editPkg) &&
          `${draftTitle}|${draftMinutes}|${draftKkm}|${draftLinkedModIds.join(",")}` !==
            initialSig
        }
      >
        <div className="space-y-4">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Judul Paket Evaluasi <span className="text-rose-600">*</span>
            </label>
            <input
              type="text"
              required
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <OptionalDurationField
              label="Estimasi Durasi (Menit)"
              labelClassName="block font-semibold text-slate-700"
              value={draftMinutes}
              onChange={(v) => setDraftMinutes(Number(v))}
              defaultEnabledValue={25}
              minWhenEnabled={1}
              max={300}
              accentColor="blue"
              inputClassName="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold bg-white"
            />
            <div>
              <label className="block font-semibold text-slate-700 mb-1">KKM</label>
              <input
                type="number"
                min={0}
                max={100}
                value={draftKkm}
                onChange={(e) => setDraftKkm(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold"
              />
            </div>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1.5">
              Modul Terhubung
            </label>
            <div className="flex flex-wrap gap-1.5">
              {modules.map((m) => {
                const active = draftLinkedModIds.includes(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() =>
                      setDraftLinkedModIds((prev) =>
                        prev.includes(m.id)
                          ? prev.length > 1
                            ? prev.filter((id) => id !== m.id)
                            : prev
                          : [...prev, m.id]
                      )
                    }
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition ${
                      active
                        ? "bg-blue-600 border-blue-600 text-white"
                        : "bg-slate-50 border-slate-200 text-slate-700"
                    }`}
                  >
                    {m.moduleCode}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </RepositoryModalForm>
    </div>
  );
}
