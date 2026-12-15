"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  Briefcase,
  Building2,
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  Layers,
  MapPin,
  RotateCcw,
  ShieldAlert,
  SquarePen,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  BulkMasterImportRowInput,
  TrainingMethod,
  useLMS,
} from "@/context/LMSContext";
import { useFeedback } from "@/context/FeedbackContext";
import {
  canAccessMasterCategory,
  getEntityRelationSummary,
  MASTER_CATEGORIES,
  MasterCategorySlug,
  paginateItems,
} from "@/lib/lms-repository";
import { parseDelimitedText, sanitizeCsvCell } from "@/lib/lms-validation";
import {
  DetailFieldItem,
  RepositoryColumn,
  RepositoryDataTable,
  RepositoryDetailDrawer,
  RepositoryModalForm,
  RepositoryShellHeader,
  RepositoryStatusBadge,
  RepositoryToolbar,
} from "@/components/repository";

interface UnifiedMasterRow {
  id: number;
  codeOrMeta: string;
  secondaryLabel: string;
  title: string;
  isActive: boolean;
  defaultMethod?: TrainingMethod;
  levelRank?: number;
  relationCount: number;
  relationSummaryText: string;
}

const CATEGORY_BULK_SAMPLE: Record<MasterCategorySlug, string> = {
  companies: [
    "Kode,Nama Perusahaan,Status",
    "CMP-MNV,PT Megavision Nusantara Timur,Aktif",
    "CMP-FBR,PT Fiber Optik Mitra Indonesia,Aktif",
  ].join("\n"),
  placements: [
    "Nama System Operasi,Region / Wilayah,Status",
    "Bandung Barat (Padalarang),Jawa Barat,Aktif",
    "Bekasi Timur,Jabodetabek,Aktif",
  ].join("\n"),
  positions: [
    "Nama Jabatan,Department,Status",
    "Fiber Optic Splicer Senior,Field Operations,Aktif",
    "NOC Monitoring Engineer,Network Operations,Aktif",
  ].join("\n"),
  levels: [
    "Rank,Nama Level Jabatan,Status",
    "6,Principal Specialist,Aktif",
    "7,Area Supervisor,Aktif",
  ].join("\n"),
  programs: [
    "Kode Program,Judul Program Pelatihan,Metode,Status",
    "TRN-FTTH-20,Terminasi ODP & Troubleshooting Dropcore,Offline,Aktif",
    "TRN-NOC-21,Monitoring GPON & Penanganan Gangguan Massal,Hybrid,Aktif",
  ].join("\n"),
};

interface ParsedMasterBulkRow {
  rowNum: number;
  status: "valid" | "skip_duplicate" | "error";
  reason?: string;
  payload: BulkMasterImportRowInput;
}

const CATEGORY_ICON: Record<MasterCategorySlug, React.ReactNode> = {
  companies: <Building2 className="w-5 h-5" />,
  placements: <MapPin className="w-5 h-5" />,
  positions: <Briefcase className="w-5 h-5" />,
  levels: <Layers className="w-5 h-5" />,
  programs: <Layers className="w-5 h-5 text-purple-600" />,
};

export default function RepositoryMasterCategoryPage() {
  const params = useParams();
  const rawSlug = String(params?.category || "companies") as MasterCategorySlug;
  const slug: MasterCategorySlug = MASTER_CATEGORIES.some((c) => c.slug === rawSlug)
    ? rawSlug
    : "companies";

  const store = useLMS();
  const { notify, confirm } = useFeedback();
  const { currentUser, isStoreHydrated, can } = store;

  const meta = MASTER_CATEGORIES.find((m) => m.slug === slug) || MASTER_CATEGORIES[0];
  const hasCategoryAccess = canAccessMasterCategory(currentUser.role, slug);
  const canDeleteMaster = can("delete_master_data");

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [sortBy, setSortBy] = useState("id");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);

  const [detailRowId, setDetailRowId] = useState<number | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [field1, setField1] = useState("");
  const [field2, setField2] = useState("");
  const [method, setMethod] = useState<TrainingMethod>("Offline");
  const [initialSignature, setInitialSignature] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  // Delete + FK Reassignment Modal state (for Kepala Admin)
  const [deleteTargetIds, setDeleteTargetIds] = useState<number[] | null>(null);
  const [reassignToId, setReassignToId] = useState<number>(0);
  const [deletingBusy, setDeletingBusy] = useState(false);

  // Bulk CSV Import Modal state
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkRawText, setBulkRawText] = useState("");
  const [bulkImporting, setBulkImporting] = useState(false);

  useEffect(() => {
    setSelectedIds([]);
    setDeleteTargetIds(null);
    setBulkModalOpen(false);
    setBulkRawText("");
    if (typeof window === "undefined") return;
    const insp = Number(new URLSearchParams(window.location.search).get("inspect"));
    if (insp) setDetailRowId(insp);
  }, [slug]);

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

  const relationEntityKey =
    slug === "companies"
      ? "company"
      : slug === "placements"
        ? "placement"
        : slug === "positions"
          ? "position"
          : slug === "levels"
            ? "level"
            : "program";

  const rows: UnifiedMasterRow[] = useMemo(() => {
    if (slug === "companies") {
      return store.companies.map((c) => {
        const rel = getEntityRelationSummary(snapshot, "company", c.id);
        return {
          id: c.id,
          codeOrMeta: c.companyCode,
          secondaryLabel: "Kode Perusahaan",
          title: c.companyName,
          isActive: c.isActive,
          relationCount: rel.totalReferences,
          relationSummaryText: rel.links.map((l) => `${l.count} ${l.label}`).join(" • "),
        };
      });
    }
    if (slug === "placements") {
      return store.placements.map((p) => {
        const rel = getEntityRelationSummary(snapshot, "placement", p.id);
        return {
          id: p.id,
          codeOrMeta: p.region,
          secondaryLabel: "Wilayah / Region",
          title: p.placementName,
          isActive: p.isActive,
          relationCount: rel.totalReferences,
          relationSummaryText: rel.links
            .filter((l) => l.count > 0)
            .map((l) => `${l.count} ${l.label}`)
            .join(" • ") || "Belum ada relasi",
        };
      });
    }
    if (slug === "positions") {
      return store.jobPositions.map((jp) => {
        const rel = getEntityRelationSummary(snapshot, "position", jp.id);
        return {
          id: jp.id,
          codeOrMeta: jp.department,
          secondaryLabel: "Department",
          title: jp.positionName,
          isActive: jp.isActive,
          relationCount: rel.totalReferences,
          relationSummaryText: rel.links
            .filter((l) => l.count > 0)
            .map((l) => `${l.count} ${l.label}`)
            .join(" • ") || "Belum ada relasi",
        };
      });
    }
    if (slug === "levels") {
      return store.jobLevels.map((jl) => {
        const rel = getEntityRelationSummary(snapshot, "level", jl.id);
        return {
          id: jl.id,
          codeOrMeta: `Rank ${jl.levelRank}`,
          secondaryLabel: "Peringkat",
          title: jl.levelName,
          levelRank: jl.levelRank,
          isActive: jl.isActive,
          relationCount: rel.totalReferences,
          relationSummaryText: rel.links
            .filter((l) => l.count > 0)
            .map((l) => `${l.count} ${l.label}`)
            .join(" • ") || "Belum ada relasi",
        };
      });
    }
    return store.trainingNames.map((t) => {
      const rel = getEntityRelationSummary(snapshot, "program", t.id);
      return {
        id: t.id,
        codeOrMeta: t.trainingCode,
        secondaryLabel: t.defaultMethod,
        title: t.trainingTitle,
        defaultMethod: t.defaultMethod,
        isActive: t.isActive,
        relationCount: rel.totalReferences,
        relationSummaryText: rel.links
          .filter((l) => l.count > 0)
          .map((l) => `${l.count} ${l.label}`)
          .join(" • ") || "Belum dipakai modul",
      };
    });
  }, [slug, store.companies, store.placements, store.jobPositions, store.jobLevels, store.trainingNames, snapshot]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = rows.filter((r) => {
      if (statusFilter === "ACTIVE" && !r.isActive) return false;
      if (statusFilter === "ARCHIVED" && r.isActive) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.codeOrMeta.toLowerCase().includes(q) ||
        String(r.id).includes(q) ||
        r.relationSummaryText.toLowerCase().includes(q)
      );
    });
    const sorted = [...list].sort((a, b) => {
      if (sortBy === "title") return a.title.localeCompare(b.title);
      if (sortBy === "code") return a.codeOrMeta.localeCompare(b.codeOrMeta);
      if (sortBy === "relations") return a.relationCount - b.relationCount;
      return a.id - b.id;
    });
    return sortDir === "desc" ? sorted.reverse() : sorted;
  }, [rows, search, statusFilter, sortBy, sortDir]);

  const paged = useMemo(
    () => paginateItems(filtered, page, pageSize),
    [filtered, page, pageSize]
  );

  const detailRow = useMemo(
    () => (detailRowId !== null ? rows.find((r) => r.id === detailRowId) || null : null),
    [rows, detailRowId]
  );

  const detailRelation = useMemo(
    () =>
      detailRow
        ? getEntityRelationSummary(snapshot, relationEntityKey, detailRow.id)
        : null,
    [snapshot, relationEntityKey, detailRow]
  );

  const openCreateModal = () => {
    setEditingId(null);
    setFormError(null);
    const nextCode =
      slug === "companies"
        ? `CMP-${String(rows.length + 1).padStart(2, "0")}`
        : slug === "programs"
          ? `TRN-${String(rows.length + 1).padStart(2, "0")}`
          : slug === "levels"
            ? String(rows.length + 1)
            : "";
    const defTitle = "";
    const defMethod: TrainingMethod = "Offline";
    setField1(nextCode);
    setField2(defTitle);
    setMethod(defMethod);
    setInitialSignature(`${nextCode}|${defTitle}|${defMethod}`);
    setModalOpen(true);
  };

  const openEditModal = (row: UnifiedMasterRow) => {
    setEditingId(row.id);
    setFormError(null);
    const f1 =
      slug === "levels"
        ? String(row.levelRank || 1)
        : slug === "placements" || slug === "positions"
          ? row.title
          : row.codeOrMeta;
    const f2 =
      slug === "placements" || slug === "positions" ? row.codeOrMeta : row.title;
    const m: TrainingMethod = row.defaultMethod || "Offline";
    setField1(f1);
    setField2(f2);
    setMethod(m);
    setInitialSignature(`${f1}|${f2}|${m}`);
    setModalOpen(true);
  };

  const handleToggleArchive = async (row: UnifiedMasterRow) => {
    if (row.isActive && row.relationCount > 0) {
      const ok = await confirm({
        title: `Arsipkan ${meta.singularLabel} "${row.title}"?`,
        message: `Data ini sedang direferensikan oleh ${row.relationCount} record terkait (${row.relationSummaryText}). Mengarsipkan data menjaga histori tetap aman namun menyembunyikannya dari form input baru.`,
        confirmLabel: "Ya, Arsipkan",
        variant: "warning",
      });
      if (!ok) return;
    }

    const res =
      slug === "companies"
        ? store.toggleMasterCompanyStatus(row.id)
        : slug === "placements"
          ? store.toggleMasterPlacementStatus(row.id)
          : slug === "positions"
            ? store.toggleMasterJobPositionStatus(row.id)
            : slug === "levels"
              ? store.toggleMasterJobLevelStatus(row.id)
              : store.toggleMasterTrainingNameStatus(row.id);

    if (res.ok) {
      notify({
        type: "success",
        title: row.isActive ? "Data Diarsipkan" : "Data Diaktifkan",
        message: `${meta.singularLabel} "${row.title}" berhasil diperbarui.`,
        category: "Master Data",
      });
    } else {
      notify({
        type: "error",
        title: "Operasi Gagal",
        message: res.error || "Gagal mengubah status data.",
        category: "Master Data",
      });
    }
  };

  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    let res: { ok: boolean; error?: string } = { ok: false };

    if (slug === "companies") {
      res =
        editingId !== null
          ? store.updateMasterCompany(editingId, { companyCode: field1, companyName: field2 })
          : store.addMasterCompany(field1, field2);
    } else if (slug === "placements") {
      res =
        editingId !== null
          ? store.updateMasterPlacement(editingId, { placementName: field1, region: field2 })
          : store.addMasterPlacement(field1, field2);
    } else if (slug === "positions") {
      res =
        editingId !== null
          ? store.updateMasterJobPosition(editingId, { positionName: field1, department: field2 })
          : store.addMasterJobPosition(field1, field2);
    } else if (slug === "levels") {
      const rankNum = Number(field1);
      if (isNaN(rankNum) || rankNum < 1) {
        setFormError("Peringkat (Rank) wajib berupa angka minimal 1.");
        return;
      }
      res =
        editingId !== null
          ? store.updateMasterJobLevel(editingId, { levelRank: rankNum, levelName: field2 })
          : store.addMasterJobLevel(field2, rankNum);
    } else {
      res =
        editingId !== null
          ? store.updateMasterTrainingName(editingId, {
              trainingCode: field1,
              trainingTitle: field2,
              defaultMethod: method,
            })
          : store.addMasterTrainingName(field1, field2, method);
    }

    if (res.ok) {
      setModalOpen(false);
      notify({
        type: "success",
        title: editingId !== null ? "Master Data Diperbarui" : "Master Data Ditambahkan",
        message: `${meta.singularLabel} berhasil disimpan dan disinkronkan ke seluruh sistem.`,
        category: "Master Data",
      });
    } else {
      setFormError(res.error || "Validasi input gagal.");
    }
  };

  const validIdSet = useMemo(() => new Set(rows.map((r) => r.id)), [rows]);
  const effectiveSelectedIds = useMemo(
    () => selectedIds.filter((id) => validIdSet.has(id)),
    [selectedIds, validIdSet]
  );

  const deleteTargetRows = useMemo(() => {
    if (!deleteTargetIds || deleteTargetIds.length === 0) return [];
    const set = new Set(deleteTargetIds);
    return rows.filter((r) => set.has(r.id));
  }, [deleteTargetIds, rows]);

  const deleteTotalRefs = useMemo(
    () => deleteTargetRows.reduce((sum, r) => sum + r.relationCount, 0),
    [deleteTargetRows]
  );

  const replacementCandidates = useMemo(() => {
    if (!deleteTargetIds || deleteTargetIds.length === 0) return [];
    const set = new Set(deleteTargetIds);
    return rows
      .filter((r) => !set.has(r.id))
      .sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.id - b.id);
  }, [deleteTargetIds, rows]);

  const openDeleteFlow = async (targetIds: number[]) => {
    if (!canDeleteMaster || targetIds.length === 0) return;
    const uniqueIds = Array.from(new Set(targetIds));
    const candidates = rows.filter((r) => !uniqueIds.includes(r.id));
    if (candidates.length === 0) {
      notify({
        type: "error",
        title: "Penghapusan Ditolak",
        message: `Minimal harus tersisa 1 data ${meta.singularLabel} aktif agar relasi sistem tetap valid.`,
        category: "Master Data",
      });
      return;
    }

    const targetList = rows.filter((r) => uniqueIds.includes(r.id));
    const totalRefs = targetList.reduce((acc, r) => acc + r.relationCount, 0);

    if (totalRefs === 0) {
      const label =
        targetList.length === 1
          ? `${meta.singularLabel} "${targetList[0].title}"`
          : `${targetList.length} data ${meta.singularLabel}`;
      const ok = await confirm({
        title: `Hapus Permanen ${label}?`,
        message:
          "Data ini belum memiliki relasi aktif dan akan dihapus permanen dari database.",
        confirmLabel: "Ya, Hapus Permanen",
        variant: "danger",
      });
      if (!ok) return;

      setDeletingBusy(true);
      try {
        const res =
          uniqueIds.length === 1
            ? await store.deleteMasterItem(slug, uniqueIds[0])
            : await store.bulkDeleteMasterItems(slug, uniqueIds);
        if (res.ok) {
          setSelectedIds((prev) => prev.filter((id) => !uniqueIds.includes(id)));
          if (detailRowId !== null && uniqueIds.includes(detailRowId)) {
            setDetailRowId(null);
          }
          notify({
            type: "success",
            title: "Master Data Dihapus",
            message: `${res.data?.deletedCount ?? uniqueIds.length} data ${meta.singularLabel.toLowerCase()} dihapus permanen.`,
            category: "Master Data",
          });
        } else {
          notify({
            type: "error",
            title: "Gagal Menghapus",
            message: res.error || "Terjadi kesalahan saat menghapus data.",
            category: "Master Data",
          });
        }
      } finally {
        setDeletingBusy(false);
      }
      return;
    }

    const defaultRepl =
      candidates.find((c) => c.isActive)?.id || candidates[0].id;
    setReassignToId(defaultRepl);
    setDeleteTargetIds(uniqueIds);
  };

  const handleConfirmDeleteWithReassign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTargetIds || deleteTargetIds.length === 0) return;
    setDeletingBusy(true);
    try {
      const res =
        deleteTargetIds.length === 1
          ? await store.deleteMasterItem(slug, deleteTargetIds[0], reassignToId)
          : await store.bulkDeleteMasterItems(slug, deleteTargetIds, reassignToId);
      if (res.ok) {
        const targetSet = new Set(deleteTargetIds);
        setSelectedIds((prev) => prev.filter((id) => !targetSet.has(id)));
        if (detailRowId !== null && targetSet.has(detailRowId)) {
          setDetailRowId(null);
        }
        setDeleteTargetIds(null);
        notify({
          type: "success",
          title: "Data Dihapus & Relasi Dialihkan",
          message: `${res.data?.deletedCount ?? 1} data dihapus; ${res.data?.reassignedCount ?? 0} relasi dipindahkan dengan aman.`,
          category: "Master Data",
        });
      } else {
        notify({
          type: "error",
          title: "Gagal Menghapus",
          message: res.error || "Gagal memindahkan relasi atau menghapus data.",
          category: "Master Data",
        });
      }
    } finally {
      setDeletingBusy(false);
    }
  };

  const handleBulkStatus = async (targetActive: boolean) => {
    if (effectiveSelectedIds.length === 0) return;
    const ok = await confirm({
      title: `${targetActive ? "Aktifkan" : "Arsipkan"} ${effectiveSelectedIds.length} Data Terpilih?`,
      message: targetActive
        ? `Seluruh data ${meta.singularLabel.toLowerCase()} terpilih akan diaktifkan kembali pada dropdown sistem.`
        : `Data terpilih akan diarsipkan dan disembunyikan dari form input baru tanpa merusak histori.`,
      confirmLabel: `Ya, ${targetActive ? "Aktifkan" : "Arsipkan"}`,
      variant: targetActive ? "default" : "warning",
    });
    if (!ok) return;

    setBulkBusy(true);
    try {
      const res = await store.bulkToggleMasterStatus(
        slug,
        effectiveSelectedIds,
        targetActive
      );
      if (res.ok) {
        setSelectedIds([]);
        notify({
          type: "success",
          title: "Pembaruan Massal Berhasil",
          message: `${res.data?.updatedCount ?? 0} record diperbarui statusnya.`,
          category: "Master Data",
        });
      } else {
        notify({
          type: "error",
          title: "Pembaruan Massal Gagal",
          message: res.error || "Gagal mengubah status massal.",
          category: "Master Data",
        });
      }
    } finally {
      setBulkBusy(false);
    }
  };

  const parsedBulkRows = useMemo<ParsedMasterBulkRow[]>(() => {
    const raw = bulkRawText.trim();
    if (!raw) return [];
    const matrix = parseDelimitedText(raw).filter((row) =>
      row.some((c) => c.trim().length > 0)
    );
    if (matrix.length === 0) return [];

    const firstLower = matrix[0].map((c) => c.trim().toLowerCase());
    const looksLikeHeader = firstLower.some((c) =>
      ["kode", "code", "nama", "name", "rank", "judul", "title", "region", "departemen", "department", "system", "operasi"].some(
        (kw) => c.includes(kw)
      )
    );
    const dataRows = looksLikeHeader ? matrix.slice(1) : matrix;

    const existingCompanyCodes = new Set(
      store.companies.map((c) => c.companyCode.toUpperCase())
    );
    const existingProgramCodes = new Set(
      store.trainingNames.map((t) => t.trainingCode.toUpperCase())
    );
    const existingPlacements = new Set(
      store.placements.map((p) => `${p.placementName.toLowerCase()}|${p.region.toLowerCase()}`)
    );
    const existingPositions = new Set(
      store.jobPositions.map((p) => `${p.positionName.toLowerCase()}|${p.department.toLowerCase()}`)
    );
    const existingLevels = new Set(
      store.jobLevels.map((l) => l.levelName.toLowerCase())
    );
    const batchSeen = new Set<string>();

    return dataRows.slice(0, 250).map((cols, idx) => {
      const rowNum = looksLikeHeader ? idx + 2 : idx + 1;
      const c0 = (cols[0] || "").trim();
      const c1 = (cols[1] || "").trim();
      const c2 = (cols[2] || "").trim();
      const c3 = (cols[3] || "").trim();

      const resolveStatus = (s: string): boolean => {
        const l = s.trim().toLowerCase();
        return !["arsip", "nonaktif", "non-aktif", "inactive", "false", "0"].includes(l);
      };

      if (slug === "companies") {
        const code = c0.toUpperCase();
        const name = c1;
        const isActive = resolveStatus(c2);
        const payload: BulkMasterImportRowInput = { field1: code, field2: name, isActive };
        if (!code || !name) {
          return { rowNum, status: "error", reason: "Kode & Nama wajib diisi.", payload };
        }
        if (existingCompanyCodes.has(code) || batchSeen.has(code)) {
          return { rowNum, status: "skip_duplicate", reason: `Kode "${code}" sudah ada.`, payload };
        }
        batchSeen.add(code);
        return { rowNum, status: "valid", payload };
      }

      if (slug === "placements") {
        const name = c0;
        const region = c1 || "Indonesia";
        const isActive = resolveStatus(c2);
        const payload: BulkMasterImportRowInput = { field1: name, field2: region, isActive };
        if (!name) {
          return { rowNum, status: "error", reason: "Nama System Operasi wajib diisi.", payload };
        }
        const key = `${name.toLowerCase()}|${region.toLowerCase()}`;
        if (existingPlacements.has(key) || batchSeen.has(key)) {
          return { rowNum, status: "skip_duplicate", reason: `System Operasi "${name}" sudah ada.`, payload };
        }
        batchSeen.add(key);
        return { rowNum, status: "valid", payload };
      }

      if (slug === "positions") {
        const name = c0;
        const dept = c1 || "Technical Operations";
        const isActive = resolveStatus(c2);
        const payload: BulkMasterImportRowInput = { field1: name, field2: dept, isActive };
        if (!name) {
          return { rowNum, status: "error", reason: "Nama jabatan wajib diisi.", payload };
        }
        const key = `${name.toLowerCase()}|${dept.toLowerCase()}`;
        if (existingPositions.has(key) || batchSeen.has(key)) {
          return { rowNum, status: "skip_duplicate", reason: `Jabatan "${name}" sudah ada.`, payload };
        }
        batchSeen.add(key);
        return { rowNum, status: "valid", payload };
      }

      if (slug === "levels") {
        const rank = Number(c0);
        const levelName = c1;
        const isActive = resolveStatus(c2);
        const payload: BulkMasterImportRowInput = {
          field1: Number.isFinite(rank) ? String(rank) : c0,
          field2: levelName,
          isActive,
        };
        if (!levelName || !Number.isFinite(rank) || rank < 1) {
          return { rowNum, status: "error", reason: "Rank (>= 1) & Nama Level wajib valid.", payload };
        }
        const key = levelName.toLowerCase();
        if (existingLevels.has(key) || batchSeen.has(key)) {
          return { rowNum, status: "skip_duplicate", reason: `Level "${levelName}" sudah ada.`, payload };
        }
        batchSeen.add(key);
        return { rowNum, status: "valid", payload };
      }

      // programs
      const code = c0.toUpperCase();
      const title = c1;
      const methodNorm =
        c2 === "Online" || c2 === "Hybrid" ? (c2 as TrainingMethod) : "Offline";
      const isActive = resolveStatus(c3);
      const payload: BulkMasterImportRowInput = {
        field1: code,
        field2: title,
        method: methodNorm,
        isActive,
      };
      if (!code || !title) {
        return { rowNum, status: "error", reason: "Kode & Judul program wajib diisi.", payload };
      }
      if (existingProgramCodes.has(code) || batchSeen.has(code)) {
        return { rowNum, status: "skip_duplicate", reason: `Kode "${code}" sudah ada.`, payload };
      }
      batchSeen.add(code);
      return { rowNum, status: "valid", payload };
    });
  }, [bulkRawText, slug, store.companies, store.placements, store.jobPositions, store.jobLevels, store.trainingNames]);

  const validBulkRows = useMemo(
    () => parsedBulkRows.filter((r) => r.status === "valid").map((r) => r.payload),
    [parsedBulkRows]
  );

  const handleDownloadBulkTemplate = () => {
    const blob = new Blob([`\uFEFF${CATEGORY_BULK_SAMPLE[slug]}`], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `template-master-${slug}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleUploadBulkFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setBulkRawText(text);
    } catch {
      notify({
        type: "error",
        title: "Gagal Membaca File",
        message: "Pastikan file CSV atau teks menggunakan encoding UTF-8.",
        category: "Master Data",
      });
    } finally {
      e.target.value = "";
    }
  };

  const handleSubmitBulkImport = async () => {
    if (validBulkRows.length === 0) return;
    setBulkImporting(true);
    try {
      const res = await store.importMasterBatch(slug, validBulkRows);
      if (res.ok) {
        setBulkModalOpen(false);
        setBulkRawText("");
        const skippedText =
          res.data?.skippedCount && res.data.skippedCount > 0
            ? ` (${res.data.skippedCount} dilewati)`
            : "";
        notify({
          type: "success",
          title: "Impor Bulk Berhasil",
          message: `${res.data?.importedCount ?? 0} ${meta.singularLabel.toLowerCase()} ditambahkan${skippedText}.`,
          category: "Master Data",
        });
      } else {
        notify({
          type: "error",
          title: "Impor Bulk Gagal",
          message: res.error || "Gagal memproses impor massal.",
          category: "Master Data",
        });
      }
    } finally {
      setBulkImporting(false);
    }
  };

  const exportMasterCsv = () => {
    const header = ["ID", "Atribut/Kode", `Nama ${meta.singularLabel}`, "Relasi", "Status"];
    const lines = filtered.map((r) => [
      sanitizeCsvCell(r.id),
      sanitizeCsvCell(r.defaultMethod ? `${r.codeOrMeta} (${r.defaultMethod})` : r.codeOrMeta),
      sanitizeCsvCell(r.title),
      sanitizeCsvCell(r.relationSummaryText),
      sanitizeCsvCell(r.isActive ? "Aktif" : "Diarsipkan"),
    ]);
    const csv = [`\uFEFF${header.join(",")}`, ...lines.map((l) => l.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `master-${slug}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const tabs = MASTER_CATEGORIES.filter((c) =>
    canAccessMasterCategory(currentUser.role, c.slug)
  ).map((c) => ({
    key: c.slug,
    label: c.label,
    href: c.href,
    count:
      c.slug === "companies"
        ? store.companies.length
        : c.slug === "placements"
          ? store.placements.length
          : c.slug === "positions"
            ? store.jobPositions.length
            : c.slug === "levels"
              ? store.jobLevels.length
              : store.trainingNames.length,
  }));

  if (!hasCategoryAccess) {
    return (
      <div className="bg-white rounded-2xl border border-amber-200 p-8 text-center space-y-3">
        <ShieldAlert className="w-8 h-8 text-amber-500 mx-auto" />
        <h2 className="text-base font-bold text-slate-900">
          Kategori Master Data Terbatas ({meta.label})
        </h2>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Sesuai aturan RBAC, Trainer berwenang mengelola <strong>Master Program Pelatihan</strong>, sedangkan kategori HR/Perusahaan dikelola oleh Admin Operasional &amp; Kepala Admin.
        </p>
        <Link
          href="/repository/master/programs"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold"
        >
          <span>Buka Master Program Pelatihan</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>
    );
  }

  const columns: RepositoryColumn<UnifiedMasterRow>[] = [
    {
      key: "id",
      header: "ID",
      widthClass: "w-16",
      render: (r) => (
        <span className="font-mono text-slate-500 font-semibold">#{r.id}</span>
      ),
    },
    {
      key: "code",
      header:
        slug === "companies"
          ? "Kode"
          : slug === "placements"
            ? "Region"
            : slug === "positions"
              ? "Department"
              : slug === "levels"
                ? "Rank"
                : "Kode & Metode",
      render: (r) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 whitespace-nowrap">
            {r.codeOrMeta}
          </span>
          {r.defaultMethod && (
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200">
              {r.defaultMethod}
            </span>
          )}
        </div>
      ),
    },
    {
      key: "title",
      header: `Nama ${meta.singularLabel}`,
      render: (r) => (
        <span className="font-semibold text-slate-900">{r.title}</span>
      ),
    },
    {
      key: "relations",
      header: "Relasi Terhubung",
      render: (r) => (
        <span className="text-[11px] text-slate-600">{r.relationSummaryText}</span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (r) => (
        <RepositoryStatusBadge status={r.isActive ? "Aktif" : "Diarsipkan"} />
      ),
    },
  ];

  const editingRow = editingId !== null ? rows.find((r) => r.id === editingId) : null;
  const generalDetailFields: DetailFieldItem[] = detailRow
    ? [
        { label: `Nama ${meta.singularLabel}`, value: detailRow.title, fullWidth: true },
        { label: detailRow.secondaryLabel, value: detailRow.codeOrMeta },
        {
          label: "Status Referensi",
          value: <RepositoryStatusBadge status={detailRow.isActive ? "Aktif" : "Diarsipkan"} />,
        },
        ...(detailRow.defaultMethod
          ? [{ label: "Metode Pelaksanaan Bawaan", value: detailRow.defaultMethod }]
          : []),
        {
          label: "Total Penggunaan di Sistem",
          value: `${detailRow.relationCount} record aktif/historis`,
        },
      ]
    : [];

  return (
    <div className="space-y-5">
      <RepositoryShellHeader
        breadcrumbs={[
          { label: "Master Data", href: "/repository/master/companies" },
          { label: meta.label },
        ]}
        title={`Master ${meta.label}`}
        description={meta.description}
        totalCount={rows.length}
        icon={CATEGORY_ICON[slug]}
        primaryAction={{
          label: `Tambah ${meta.singularLabel}`,
          onClick: openCreateModal,
        }}
        secondaryActions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setBulkModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold transition"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Input Bulk</span>
            </button>
            <button
              type="button"
              onClick={exportMasterCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Ekspor CSV</span>
            </button>
          </div>
        }
        tabs={tabs}
        activeTabKey={slug}
      />

      {canDeleteMaster && (
        <div className="bg-purple-50/80 border border-purple-200 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-purple-900">
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded-full bg-purple-600 text-white font-bold text-[10px]">
              Kepala Admin • Full CRUD
            </span>
            <span>
              Akses penuh tersedia: Tambah Manual &amp; Bulk CSV, Ubah Data, Aktif/Arsip Massal, serta{" "}
              <strong>Hapus Permanen</strong> dengan pengalihan relasi otomatis.
            </span>
          </div>
        </div>
      )}

      <RepositoryToolbar
        search={search}
        onSearchChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
        searchPlaceholder={`Cari nama, kode, ID, atau relasi ${meta.singularLabel.toLowerCase()}...`}
        statusFilter={statusFilter}
        onStatusFilterChange={(val) => {
          setStatusFilter(val);
          setPage(1);
        }}
        statusOptions={[
          { value: "ALL", label: "Semua Status" },
          { value: "ACTIVE", label: "Aktif" },
          { value: "ARCHIVED", label: "Diarsipkan" },
        ]}
        sortBy={sortBy}
        onSortByChange={setSortBy}
        sortOptions={[
          { value: "id", label: "ID" },
          { value: "title", label: "Nama" },
          { value: "code", label: "Kode / Atribut" },
          { value: "relations", label: "Jumlah Relasi" },
        ]}
        sortDir={sortDir}
        onSortDirToggle={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
        pageSize={pageSize}
        onPageSizeChange={(sz) => {
          setPageSize(sz);
          setPage(1);
        }}
        onResetFilters={() => {
          setSearch("");
          setStatusFilter("ALL");
          setSortBy("id");
          setSortDir("asc");
          setPage(1);
        }}
        hasActiveFilters={Boolean(search) || statusFilter !== "ALL"}
      />

      {/* Bulk Action Bar */}
      {effectiveSelectedIds.length > 0 && (
        <div className="bg-slate-900 text-white rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-sm">
          <div className="text-xs font-semibold flex items-center gap-2">
            <span className="px-2 py-0.5 rounded-full bg-blue-600 text-white font-bold tabular-nums">
              {effectiveSelectedIds.length}
            </span>
            <span>data {meta.singularLabel.toLowerCase()} dipilih</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => handleBulkStatus(true)}
              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Aktifkan Terpilih</span>
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => handleBulkStatus(false)}
              className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Archive className="w-3.5 h-3.5" />
              <span>Arsipkan Terpilih</span>
            </button>
            {canDeleteMaster && (
              <button
                type="button"
                disabled={bulkBusy || deletingBusy}
                onClick={() => openDeleteFlow(effectiveSelectedIds)}
                className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Hapus Permanen</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 font-semibold inline-flex items-center gap-1"
            >
              <X className="w-3.5 h-3.5" />
              <span>Batal</span>
            </button>
          </div>
        </div>
      )}

      <RepositoryDataTable
        rows={paged.slice}
        columns={columns}
        keyExtractor={(r) => r.id}
        totalItems={paged.totalItems}
        currentPage={paged.currentPage}
        totalPages={paged.totalPages}
        startIndex={paged.startIndex}
        endIndex={paged.endIndex}
        onPageChange={setPage}
        isLoading={!isStoreHydrated}
        selectedKeys={effectiveSelectedIds}
        onToggleRowSelect={(key) => {
          const numId = Number(key);
          setSelectedIds((prev) =>
            prev.includes(numId) ? prev.filter((id) => id !== numId) : [...prev, numId]
          );
        }}
        onToggleSelectAllVisible={(visibleKeys, allSelected) => {
          const visNums = visibleKeys.map((k) => Number(k));
          if (allSelected) {
            const visSet = new Set(visNums);
            setSelectedIds((prev) => prev.filter((id) => !visSet.has(id)));
          } else {
            setSelectedIds((prev) => Array.from(new Set([...prev, ...visNums])));
          }
        }}
        onRowClick={(r) => setDetailRowId(r.id)}
        onResetFilters={() => {
          setSearch("");
          setStatusFilter("ALL");
          setPage(1);
        }}
        renderRowActions={(r) => (
          <>
            <button
              type="button"
              onClick={() => setDetailRowId(r.id)}
              className="px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold inline-flex items-center gap-1"
              title="Lihat Detail"
            >
              <Eye className="w-3 h-3" />
              <span>Detail</span>
            </button>
            <button
              type="button"
              onClick={() => openEditModal(r)}
              className="p-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700"
              title="Edit Data"
            >
              <SquarePen className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleToggleArchive(r)}
              className={`px-2 py-1 rounded-lg border font-semibold inline-flex items-center gap-1 ${
                r.isActive
                  ? "border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800"
                  : "border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700"
              }`}
              title={r.isActive ? "Arsipkan" : "Aktifkan Kembali"}
            >
              {r.isActive ? (
                <>
                  <Archive className="w-3 h-3" />
                  <span>Arsip</span>
                </>
              ) : (
                <>
                  <RotateCcw className="w-3 h-3" />
                  <span>Aktifkan</span>
                </>
              )}
            </button>
            {canDeleteMaster && (
              <button
                type="button"
                disabled={deletingBusy}
                onClick={() => openDeleteFlow([r.id])}
                className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 disabled:opacity-50"
                title={`Hapus Permanen ${meta.singularLabel}`}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </>
        )}
      />

      {/* Detail Drawer */}
      <RepositoryDetailDrawer
        open={Boolean(detailRow)}
        onClose={() => setDetailRowId(null)}
        title={detailRow?.title || ""}
        subtitle={`Kategori Master Data: ${meta.label}`}
        recordId={detailRow ? String(detailRow.id) : ""}
        status={detailRow ? (detailRow.isActive ? "Aktif" : "Diarsipkan") : undefined}
        generalFields={generalDetailFields}
        relations={
          detailRelation?.links.map((l) => ({
            label: l.label,
            count: l.count,
            href: l.href,
            description: "Klik untuk meninjau record terkait di Pusat Data.",
          })) || []
        }
        auditLogs={detailRelation?.matchingAuditLogs || []}
        footerActions={
          detailRow && (
            <>
              <button
                type="button"
                onClick={() => {
                  const target = detailRow;
                  setDetailRowId(null);
                  openEditModal(target);
                }}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
              >
                Edit {meta.singularLabel}
              </button>
              <button
                type="button"
                onClick={() => handleToggleArchive(detailRow)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold"
              >
                {detailRow.isActive ? "Arsipkan Data" : "Aktifkan Kembali"}
              </button>
              {canDeleteMaster && (
                <button
                  type="button"
                  disabled={deletingBusy}
                  onClick={() => openDeleteFlow([detailRow.id])}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Hapus Permanen</span>
                </button>
              )}
            </>
          )
        }
      />

      {/* Add / Edit Modal Form */}
      <RepositoryModalForm
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editingId !== null
            ? `Ubah ${meta.singularLabel} #${editingId}`
            : `Tambah ${meta.singularLabel} Baru`
        }
        subtitle={`Data ${meta.singularLabel} akan tersinkronisasi langsung pada seluruh dropdown modul LMS.`}
        onSubmit={handleSaveForm}
        submitLabel={editingId !== null ? "Simpan Perubahan" : "Tambahkan Data"}
        isDirty={`${field1}|${field2}|${method}` !== initialSignature}
        usageWarning={
          editingRow && editingRow.relationCount > 0
            ? `Perhatian: Record ini sedang direferensikan oleh ${editingRow.relationCount} data terkait (${editingRow.relationSummaryText}). Perubahan nama/kode langsung tercermin di seluruh sistem.`
            : undefined
        }
        validationError={formError}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              {slug === "companies" || slug === "programs"
                ? "Kode Referensi"
                : slug === "levels"
                  ? "Peringkat Numerik (Rank)"
                  : `Nama ${meta.singularLabel}`}{" "}
              <span className="text-rose-600">*</span>
            </label>
            <input
              type={slug === "levels" ? "number" : "text"}
              min={slug === "levels" ? 1 : undefined}
              required
              value={field1}
              onChange={(e) => setField1(e.target.value)}
              placeholder={
                slug === "companies"
                  ? "CMP-LNK"
                  : slug === "programs"
                    ? "TRN-SEC-11"
                    : slug === "levels"
                      ? "1"
                      : `Masukkan nama ${meta.singularLabel.toLowerCase()}...`
              }
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              {slug === "placements"
                ? "Region / Wilayah"
                : slug === "positions"
                  ? "Department"
                  : slug === "levels"
                    ? "Nama Level Jabatan"
                    : `Nama / Judul ${meta.singularLabel}`}{" "}
              <span className="text-rose-600">*</span>
            </label>
            <input
              type="text"
              required
              value={field2}
              onChange={(e) => setField2(e.target.value)}
              placeholder={
                slug === "placements"
                  ? "Jabodetabek / Jawa Barat"
                  : slug === "positions"
                    ? "Field Operations"
                    : `Masukkan judul ${meta.singularLabel.toLowerCase()}...`
              }
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-blue-500"
            />
          </div>

          {slug === "programs" && (
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">
                Metode Pelaksanaan Bawaan <span className="text-rose-600">*</span>
              </label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value as TrainingMethod)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs bg-white outline-none focus:border-blue-500"
              >
                <option value="Offline">Offline (Tatap Muka / Praktik Lab)</option>
                <option value="Online">Online (Daring / Virtual Lab)</option>
                <option value="Hybrid">Hybrid (Gabungan Daring &amp; Tatap Muka)</option>
              </select>
            </div>
          )}
        </div>
      </RepositoryModalForm>

      {/* Delete + FK Reassignment Modal (Kepala Admin) */}
      <RepositoryModalForm
        open={Boolean(deleteTargetIds && deleteTargetIds.length > 0)}
        onClose={() => {
          if (!deletingBusy) setDeleteTargetIds(null);
        }}
        title={
          deleteTargetRows.length === 1
            ? `Hapus ${meta.singularLabel} "${deleteTargetRows[0]?.title}"?`
            : `Hapus ${deleteTargetRows.length} Data ${meta.singularLabel}?`
        }
        subtitle={`Data yang dihapus memiliki ${deleteTotalRefs} relasi aktif/historis di sistem. Pilih data pengganti agar integritas user, jadwal, modul, dan sertifikat tetap terjaga.`}
        onSubmit={handleConfirmDeleteWithReassign}
        submitLabel={deletingBusy ? "Memproses..." : "Hapus & Pindahkan Relasi"}
        submitDisabled={deletingBusy}
        submitVariant="danger"
        maxWidthClass="max-w-lg"
      >
        <div className="space-y-4 text-xs">
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 space-y-1.5">
            <div className="font-bold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>Ringkasan Item &amp; Relasi Terdampak ({deleteTotalRefs} record)</span>
            </div>
            <ul className="list-disc pl-5 space-y-0.5 text-[11px] text-rose-800 max-h-28 overflow-y-auto">
              {deleteTargetRows.map((row) => (
                <li key={row.id}>
                  <strong>{row.title}</strong> ({row.codeOrMeta}) — {row.relationSummaryText}
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-1.5">
            <label className="block font-semibold text-slate-700">
              Pindahkan Seluruh Relasi ke {meta.singularLabel} Pengganti{" "}
              <span className="text-rose-600">*</span>
            </label>
            <select
              required
              value={reassignToId}
              onChange={(e) => setReassignToId(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 bg-white text-xs font-medium text-slate-900 outline-none focus:border-blue-500"
            >
              {replacementCandidates.map((cand) => (
                <option key={cand.id} value={cand.id}>
                  [{cand.isActive ? "Aktif" : "Arsip"}] {cand.codeOrMeta} — {cand.title}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-slate-500">
              Seluruh user, enrollment, jadwal, dan modul yang memakai record di atas akan otomatis diperbarui ke pilihan pengganti sebelum data lama dihapus.
            </p>
          </div>
        </div>
      </RepositoryModalForm>

      {/* Bulk CSV Import Modal */}
      <RepositoryModalForm
        open={bulkModalOpen}
        onClose={() => {
          if (!bulkImporting) setBulkModalOpen(false);
        }}
        title={`Input Bulk Master ${meta.label}`}
        subtitle={`Tempel baris CSV atau unggah file .csv untuk menambahkan banyak data ${meta.singularLabel.toLowerCase()} sekaligus.`}
        onSubmit={(e) => {
          e.preventDefault();
          void handleSubmitBulkImport();
        }}
        submitLabel={
          bulkImporting
            ? "Mengimpor..."
            : `Impor ${validBulkRows.length} Data Valid`
        }
        submitDisabled={bulkImporting || validBulkRows.length === 0}
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="flex items-center gap-2 text-slate-700">
              <FileSpreadsheet className="w-4 h-4 text-indigo-600 shrink-0" />
              <span>
                Unduh template CSV atau gunakan tombol unggah file untuk mengisi kolom otomatis.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadBulkTemplate}
                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-semibold inline-flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Template CSV</span>
              </button>
              <label className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold inline-flex items-center gap-1 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>Pilih File CSV</span>
                <input
                  type="file"
                  accept=".csv,.txt"
                  onChange={handleUploadBulkFile}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          <textarea
            rows={5}
            value={bulkRawText}
            onChange={(e) => setBulkRawText(e.target.value)}
            placeholder={CATEGORY_BULK_SAMPLE[slug]}
            className="w-full rounded-xl border border-slate-200 px-3 py-2.5 font-mono text-[11px] outline-none focus:border-blue-500"
          />

          {parsedBulkRows.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-700">
                  Pratinjau Parsing ({parsedBulkRows.length} baris)
                </span>
                <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {validBulkRows.length} siap impor
                </span>
              </div>
              <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
                {parsedBulkRows.map((item) => (
                  <div
                    key={item.rowNum}
                    className="px-3 py-2 flex items-center justify-between gap-2 text-[11px]"
                  >
                    <div className="min-w-0 truncate">
                      <span className="font-mono text-slate-400 mr-2">#{item.rowNum}</span>
                      <span className="font-bold text-slate-800 mr-2">
                        {item.payload.field1 || "-"}
                      </span>
                      <span className="text-slate-600">{item.payload.field2 || "-"}</span>
                      {item.payload.method && (
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 font-semibold">
                          {item.payload.method}
                        </span>
                      )}
                    </div>
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded-full font-semibold ${
                        item.status === "valid"
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : item.status === "skip_duplicate"
                            ? "bg-amber-50 text-amber-800 border border-amber-200"
                            : "bg-rose-50 text-rose-700 border border-rose-200"
                      }`}
                    >
                      {item.status === "valid" ? "Siap Impor" : item.reason}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </RepositoryModalForm>
    </div>
  );
}
