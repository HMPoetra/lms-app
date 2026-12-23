"use client";

import Link from "next/link";
import {
  AlertTriangle,
  Archive,
  ArrowUpRight,
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  Database,
  Eye,
  History,
  Layers,
  MapPin,
  Plus,
  Search,
  Settings,
  SquarePen,
  Trash2,
  Users,
  X,
} from "lucide-react";

import React, { useMemo, useState } from "react";
import { useFeedback } from "@/context/FeedbackContext";
import { MasterTrainingProgramCard } from "@/components/MasterTrainingProgramCard";
import {
  useLMS,
  MasterCategoryKey,
  TrainingMethod,
  AuditLogItem,
  ROLE_METADATA,
} from "@/context/LMSContext";
import { ModalPortal } from "@/components/ui/ModalPortal";

export default function SettingsMasterAuditPage() {
  const {
    currentUser,
    can,
    companies,
    placements,
    jobPositions,
    jobLevels,
    trainingNames,
    users,
    modules,
    schedules,
    enrollments,
    auditLogs,
    addMasterCompany,
    updateMasterCompany,
    toggleMasterCompanyStatus,
    addMasterPlacement,
    updateMasterPlacement,
    toggleMasterPlacementStatus,
    addMasterJobPosition,
    updateMasterJobPosition,
    toggleMasterJobPositionStatus,
    addMasterJobLevel,
    updateMasterJobLevel,
    toggleMasterJobLevelStatus,
    deleteMasterItem,
  } = useLMS();

  const { notify, confirm } = useFeedback();
  const [activeTab, setActiveTab] = useState<"MASTER" | "AUDIT">(
    "MASTER"
  );
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const showFeedback = (type: "success" | "error", text: string) => {
    setFeedback({ type, text });
    notify({
      type,
      title: type === "error" ? "Validasi Pengaturan" : "Pengaturan Disimpan",
      message: text,
      category: "Master & Audit",
    });
    setTimeout(() => setFeedback(null), 4500);
  };

  // Master Data Create States
  const [compCode, setCompCode] = useState("");
  const [compName, setCompName] = useState("");

  const [placeName, setPlaceName] = useState("");
  const [placeRegion, setPlaceRegion] = useState("");

  const [posName, setPosName] = useState("");
  const [posDept, setPosDept] = useState("");

  const [lvlName, setLvlName] = useState("");
  const [lvlRank, setLvlRank] = useState<number>(5);

  // Inline Edit States for Master Data
  const [editingMaster, setEditingMaster] = useState<{
    kind: "company" | "placement" | "position" | "level";
    id: number;
    field1: string;
    field2: string;
  } | null>(null);

  const canDeleteMaster = can("delete_master_data");
  const [deleteMasterPending, setDeleteMasterPending] = useState<{
    category: MasterCategoryKey;
    id: number;
    title: string;
    refCount: number;
    reassignToId: number;
  } | null>(null);
  const [deleteMasterBusy, setDeleteMasterBusy] = useState(false);

  // Audit Log Filter & Detail Modal States
  const [auditSearch, setAuditSearch] = useState("");
  const [auditTableFilter, setAuditTableFilter] = useState("ALL");
  const [selectedAuditItem, setSelectedAuditItem] =
    useState<AuditLogItem | null>(null);

  const auditTableOptions = useMemo(() => {
    return Array.from(new Set(auditLogs.map((l) => l.targetTable))).sort();
  }, [auditLogs]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((l) => {
      if (auditTableFilter !== "ALL" && l.targetTable !== auditTableFilter) {
        return false;
      }
      if (!q) return true;
      return (
        l.userName.toLowerCase().includes(q) ||
        l.actionType.toLowerCase().includes(q) ||
        l.targetTable.toLowerCase().includes(q) ||
        (l.entityId || "").toLowerCase().includes(q) ||
        l.newValues.toLowerCase().includes(q) ||
        l.oldValues.toLowerCase().includes(q)
      );
    });
  }, [auditLogs, auditSearch, auditTableFilter]);

  const handleSaveMasterEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMaster) return;
    let res: { ok: boolean; error?: string } = { ok: false };
    if (editingMaster.kind === "company") {
      res = updateMasterCompany(editingMaster.id, {
        companyCode: editingMaster.field1,
        companyName: editingMaster.field2,
      });
    } else if (editingMaster.kind === "placement") {
      res = updateMasterPlacement(editingMaster.id, {
        placementName: editingMaster.field1,
        region: editingMaster.field2,
      });
    } else if (editingMaster.kind === "position") {
      res = updateMasterJobPosition(editingMaster.id, {
        positionName: editingMaster.field1,
        department: editingMaster.field2,
      });
    } else if (editingMaster.kind === "level") {
      res = updateMasterJobLevel(editingMaster.id, {
        levelName: editingMaster.field1,
        levelRank: Number(editingMaster.field2) || 1,
      });
    }

    if (res.ok) {
      showFeedback("success", "Perubahan Master Data tersimpan & disinkronkan ke seluruh sistem.");
      setEditingMaster(null);
    } else {
      showFeedback("error", res.error || "Gagal memperbarui Master Data.");
    }
  };

  const getMasterOptionsForCategory = (cat: MasterCategoryKey) => {
    if (cat === "companies") {
      return companies.map((c) => ({ id: c.id, label: `${c.companyCode} — ${c.companyName}`, isActive: c.isActive }));
    }
    if (cat === "placements") {
      return placements.map((p) => ({ id: p.id, label: `${p.placementName} (${p.region})`, isActive: p.isActive }));
    }
    if (cat === "positions") {
      return jobPositions.map((p) => ({ id: p.id, label: `${p.positionName} (${p.department})`, isActive: p.isActive }));
    }
    if (cat === "levels") {
      return jobLevels.map((l) => ({ id: l.id, label: `Rank ${l.levelRank} — ${l.levelName}`, isActive: l.isActive }));
    }
    return trainingNames.map((t) => ({ id: t.id, label: `${t.trainingCode} — ${t.trainingTitle}`, isActive: t.isActive }));
  };

  const requestDeleteMasterInSettings = async (
    category: MasterCategoryKey,
    id: number,
    title: string
  ) => {
    if (!canDeleteMaster) return;
    const options = getMasterOptionsForCategory(category).filter((o) => o.id !== id);
    if (options.length === 0) {
      showFeedback("error", "Minimal harus tersisa 1 record referensi aktif pada kategori ini.");
      return;
    }

    let refCount = 0;
    if (category === "companies") {
      refCount =
        users.filter((u) => u.companyId === id).length +
        enrollments.filter((e) => e.companyId === id).length;
    } else if (category === "placements") {
      refCount =
        users.filter((u) => u.placementId === id).length +
        schedules.filter((s) => s.placementId === id).length +
        enrollments.filter((e) => e.placementId === id).length;
    } else if (category === "positions") {
      refCount =
        users.filter((u) => u.jobPositionId === id).length +
        enrollments.filter((e) => e.jobPositionId === id).length;
    } else if (category === "levels") {
      refCount =
        users.filter((u) => u.jobLevelId === id).length +
        enrollments.filter((e) => e.jobLevelId === id).length;
    } else {
      refCount =
        modules.filter((m) => m.trainingNameId === id).length +
        schedules.filter((s) => s.trainingNameId === id).length +
        enrollments.filter((e) => e.trainingNameId === id).length;
    }

    if (refCount === 0) {
      const ok = await confirm({
        title: `Hapus Permanen "${title}"?`,
        message: "Data ini belum direferensikan di database dan akan dihapus permanen.",
        confirmLabel: "Ya, Hapus Permanen",
        variant: "danger",
      });
      if (!ok) return;
      setDeleteMasterBusy(true);
      try {
        const res = await deleteMasterItem(category, id);
        if (res.ok) {
          showFeedback("success", `Master Data "${title}" berhasil dihapus permanen.`);
        } else {
          showFeedback("error", res.error || "Gagal menghapus Master Data.");
        }
      } finally {
        setDeleteMasterBusy(false);
      }
      return;
    }

    const defaultRepl = options.find((o) => o.isActive)?.id || options[0].id;
    setDeleteMasterPending({
      category,
      id,
      title,
      refCount,
      reassignToId: defaultRepl,
    });
  };

  const confirmDeleteMasterWithReassign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteMasterPending) return;
    setDeleteMasterBusy(true);
    try {
      const res = await deleteMasterItem(
        deleteMasterPending.category,
        deleteMasterPending.id,
        deleteMasterPending.reassignToId
      );
      if (res.ok) {
        showFeedback(
          "success",
          `"${deleteMasterPending.title}" dihapus & ${deleteMasterPending.refCount} relasi dialihkan dengan aman.`
        );
        setDeleteMasterPending(null);
      } else {
        showFeedback("error", res.error || "Gagal menghapus dan mengalihkan relasi.");
      }
    } finally {
      setDeleteMasterBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white rounded-2xl p-4 sm:p-6 border border-slate-200 shadow-sm flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 flex items-start sm:items-center gap-2.5">
            <Settings className="text-xl sm:text-2xl text-blue-600 shrink-0 mt-0.5 sm:mt-0" />
            <span>Konfigurasi Sistem, Master Select Box &amp; Log Audit</span>
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Pusat Single Source of Truth untuk seluruh dropdown &amp; entitas sistem. Menonaktifkan (arsip) master menjaga data histori pelatihan tetap utuh.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="px-3 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold">
            Aktif sebagai: <strong className="uppercase">{ROLE_METADATA[currentUser.role].label}</strong>
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl text-xs font-bold flex items-center justify-between gap-2 border ${feedback.type === "error"
            ? "bg-rose-50 border-rose-200 text-rose-800"
            : "bg-emerald-50 border-emerald-200 text-emerald-800"
            }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === "error" ? <AlertTriangle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[11px] underline"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 bg-slate-100/90 p-1.5 rounded-2xl border border-slate-200/80 w-fit">
        <button
          onClick={() => setActiveTab("MASTER")}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition ${activeTab === "MASTER"
            ? "bg-blue-600 text-white shadow-sm"
            : "text-slate-600 hover:bg-slate-100"
            }`}
        >
          <Database className="w-3.5 h-3.5" /> Master Select Box (5
          Kategori)
        </button>
        <button
          onClick={() => setActiveTab("AUDIT")}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition ${activeTab === "AUDIT"
            ? "bg-blue-600 text-white shadow-sm"
            : "text-slate-600 hover:bg-slate-100"
            }`}
        >
          <History className="w-3.5 h-3.5" />{" "}
          Log Audit Sistem ({auditLogs.length})
        </button>
        <Link
          href="/repository/users"
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold text-indigo-700 bg-indigo-50/80 hover:bg-indigo-100 border border-indigo-200/80 transition"
          title="Buka pusat Kelola Data User (Input Manual, Bulk CSV, Status & Hapus)"
        >
          <Users className="w-3.5 h-3.5" />
          <span>Kelola Data User ({users.length})</span>
          <ArrowUpRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      {/* Inline Edit Banner if Editing Master */}
      {activeTab === "MASTER" && editingMaster && (
        <form
          onSubmit={handleSaveMasterEdit}
          className="bg-blue-50/70 border border-blue-200 rounded-2xl p-4 sm:p-5 flex flex-wrap items-end gap-3 text-xs shadow-sm"
        >
          <div className="font-bold text-blue-900 w-full">
            Mode Edit Master Data ({editingMaster.kind.toUpperCase()} #{editingMaster.id})
          </div>
          <div className="flex-1 min-w-[160px]">
            <label className="block font-semibold text-blue-800 mb-1">
              {editingMaster.kind === "company" ? "Kode" : "Nama Utama"}
            </label>
            <input
              type="text"
              required
              value={editingMaster.field1}
              onChange={(e) =>
                setEditingMaster({ ...editingMaster, field1: e.target.value })
              }
              className="w-full rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 font-semibold"
            />
          </div>
          <div className="flex-1 min-w-[180px]">
            <label className="block font-semibold text-blue-800 mb-1">
              {editingMaster.kind === "level"
                ? "Rank Numerik"
                : editingMaster.kind === "placement"
                  ? "Region / Wilayah"
                  : editingMaster.kind === "position"
                    ? "Department"
                    : "Nama Lengkap / Judul"}
            </label>
            <input
              type={editingMaster.kind === "level" ? "number" : "text"}
              required
              value={editingMaster.field2}
              onChange={(e) =>
                setEditingMaster({ ...editingMaster, field2: e.target.value })
              }
              className="w-full rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 font-semibold"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold flex items-center gap-1"
            >
              <Check className="w-3 h-3" /> Simpan
            </button>
            <button
              type="button"
              onClick={() => setEditingMaster(null)}
              className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 font-bold flex items-center gap-1"
            >
              <X className="w-3 h-3" /> Batal
            </button>
          </div>
        </form>
      )}

      {/* TAB 1: MASTER DATA */}
      {activeTab === "MASTER" && (
        <div className="space-y-4">
          <div className="bg-slate-900 text-white rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs space-y-0.5">
              <div className="font-bold flex items-center gap-2">
                <Database className="w-4 h-4 text-blue-400" />
                <span>Pengelolaan Master Data Lengkap (Tabel, Detail Relasi, Input Bulk CSV &amp; Hapus Massal)</span>
              </div>
              <p className="text-slate-300 text-[11px]">
                {canDeleteMaster
                  ? "Sebagai Kepala Admin, Anda memiliki hak CRUD penuh termasuk Hapus Permanen (single & bulk) dengan pengalihan relasi otomatis."
                  : "Anda dapat meninjau, menambah, mengubah, dan mengarsipkan 5 kategori referensi organisasi."}
              </p>
            </div>
            <Link
              href="/repository/master/companies"
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition shrink-0"
            >
              <span>Buka Halaman Master Data</span>
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* 1. Master Placement */}
            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm flex flex-col justify-between space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2 mb-3">
                  <MapPin className="w-3.5 h-3.5 text-rose-500" />
                  Master System Operasi ({placements.filter((p) => p.isActive).length}/{placements.length} Aktif)
                </h3>
                <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1 text-xs">
                  {placements.map((p) => (
                    <div
                      key={p.id}
                      className={`p-2 rounded-lg border flex items-center justify-between gap-2 ${p.isActive
                        ? "bg-slate-50 border-slate-200"
                        : "bg-slate-100/70 border-slate-200 opacity-70"
                        }`}
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-slate-800">{p.placementName}</span>
                        <span className="text-slate-400 ml-2">({p.region})</span>
                        {!p.isActive && (
                          <span className="ml-2 px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 text-[10px] font-bold">
                            Arsip
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setEditingMaster({
                              kind: "placement",
                              id: p.id,
                              field1: p.placementName,
                              field2: p.region,
                            })
                          }
                          className="px-2 py-1 rounded bg-white border border-slate-200 text-blue-700 hover:bg-blue-50 font-semibold"
                          title="Edit System Operasi"
                        >
                          <SquarePen className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const r = toggleMasterPlacementStatus(p.id);
                            if (!r.ok && r.error) showFeedback("error", r.error);
                          }}
                          className={`px-2 py-1 rounded border text-[10px] font-bold inline-flex items-center gap-1 ${p.isActive
                            ? "bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100"
                            : "bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100"
                            }`}
                        >
                          <Archive className="w-2.5 h-2.5 shrink-0" />
                          <span>{p.isActive ? "Arsip" : "Aktifkan"}</span>
                        </button>
                        {canDeleteMaster && (
                          <button
                            type="button"
                            disabled={deleteMasterBusy}
                            onClick={() => requestDeleteMasterInSettings("placements", p.id, p.placementName)}
                            className="px-2 py-1 rounded bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 font-semibold disabled:opacity-50"
                            title="Hapus Permanen System Operasi"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const res = addMasterPlacement(
                    placeName.trim(),
                    placeRegion.trim() || "Indonesia"
                  );
                  if (res.ok) {
                    setPlaceName("");
                    setPlaceRegion("");
                    showFeedback("success", "System Operasi baru ditambahkan.");
                  } else {
                    showFeedback("error", res.error || "Gagal menambah System Operasi.");
                  }
                }}
                className="pt-3 border-t border-slate-200 space-y-2 text-xs"
              >
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    placeholder="Nama Kota/System Operasi baru..."
                    value={placeName}
                    onChange={(e) => setPlaceName(e.target.value)}
                    className="flex-1 min-w-0 rounded-lg border border-slate-200 px-2.5 py-1.5"
                    required
                  />
                  <input
                    type="text"
                    placeholder="Region (Jabar/Jabodetabek)"
                    value={placeRegion}
                    onChange={(e) => setPlaceRegion(e.target.value)}
                    className="w-full sm:w-40 rounded-lg border border-slate-200 px-2.5 py-1.5"
                  />
                  <button
                    type="submit"
                    className="bg-blue-600 hover:bg-blue-700 text-white font-semibold px-3 py-1.5 rounded-lg flex items-center justify-center gap-1 shrink-0"
                  >
                    <Plus className="w-3 h-3" /> Tambah
                  </button>
                </div>
              </form>
            </div>

            {/* 2. Master Job Position */}
            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm flex flex-col justify-between space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2 mb-3">
                  <Briefcase className="w-3.5 h-3.5 text-blue-600" />
                  Master Posisi Jabatan ({jobPositions.filter((p) => p.isActive).length}/{jobPositions.length} Aktif)
                </h3>
                <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1 text-xs">
                  {jobPositions.map((jp) => (
                    <div
                      key={jp.id}
                      className={`p-2 rounded-lg border flex items-center justify-between gap-2 ${jp.isActive
                        ? "bg-slate-50 border-slate-200"
                        : "bg-slate-100/70 border-slate-200 opacity-70"
                        }`}
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-slate-800">{jp.positionName}</span>
                        <span className="text-slate-400 ml-2">({jp.department})</span>
                        {!jp.isActive && (
                          <span className="ml-2 px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 text-[10px] font-bold">
                            Arsip
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setEditingMaster({
                              kind: "position",
                              id: jp.id,
                              field1: jp.positionName,
                              field2: jp.department,
                            })
                          }
                          className="px-2 py-1 rounded bg-white border border-slate-200 text-blue-700 hover:bg-blue-50 font-semibold"
                        >
                          <SquarePen className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const r = toggleMasterJobPositionStatus(jp.id);
                            if (!r.ok && r.error) showFeedback("error", r.error);
                          }}
                          className={`px-2 py-1 rounded border text-[10px] font-bold ${jp.isActive
                            ? "bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100"
                            : "bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100"
                            }`}
                        >
                          {jp.isActive ? "Arsip" : "Aktifkan"}
                        </button>
                        {canDeleteMaster && (
                          <button
                            type="button"
                            disabled={deleteMasterBusy}
                            onClick={() => requestDeleteMasterInSettings("positions", jp.id, jp.positionName)}
                            className="px-2 py-1 rounded bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 font-semibold disabled:opacity-50"
                            title="Hapus Permanen Jabatan"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const res = addMasterJobPosition(
                    posName.trim(),
                    posDept.trim() || "Technical Operations"
                  );
                  if (res.ok) {
                    setPosName("");
                    setPosDept("");
                    showFeedback("success", "Posisi jabatan baru ditambahkan.");
                  } else {
                    showFeedback("error", res.error || "Gagal menambah posisi.");
                  }
                }}
                className="pt-3 border-t border-slate-200 space-y-2 text-xs"
              >
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    placeholder="Nama Posisi baru..."
                    value={posName}
                    onChange={(e) => setPosName(e.target.value)}
                    className="flex-1 min-w-0 rounded-lg border border-slate-200 px-2.5 py-1.5"
                    required
                  />
                  <input
                    type="text"
                    placeholder="Department"
                    value={posDept}
                    onChange={(e) => setPosDept(e.target.value)}
                    className="w-full sm:w-36 rounded-lg border border-slate-200 px-2.5 py-1.5"
                  />
                  <button
                    type="submit"
                    className="bg-blue-600 hover:bg-blue-700 text-white font-semibold px-3 py-1.5 rounded-lg flex items-center justify-center gap-1 shrink-0"
                  >
                    <Plus className="w-3 h-3" /> Tambah
                  </button>
                </div>
              </form>
            </div>

            {/* 3. Master Job Level */}
            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm flex flex-col justify-between space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2 mb-3">
                  <Layers className="w-3.5 h-3.5 text-amber-600" />
                  Master Level Jabatan ({jobLevels.filter((l) => l.isActive).length}/{jobLevels.length} Aktif)
                </h3>
                <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1 text-xs">
                  {jobLevels.map((jl) => (
                    <div
                      key={jl.id}
                      className={`p-2 rounded-lg border flex items-center justify-between gap-2 ${jl.isActive
                        ? "bg-slate-50 border-slate-200"
                        : "bg-slate-100/70 border-slate-200 opacity-70"
                        }`}
                    >
                      <div>
                        <span className="font-semibold text-slate-800">{jl.levelName}</span>
                        <span className="font-mono text-slate-400 ml-2">Rank {jl.levelRank}</span>
                        {!jl.isActive && (
                          <span className="ml-2 px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 text-[10px] font-bold">
                            Arsip
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setEditingMaster({
                              kind: "level",
                              id: jl.id,
                              field1: jl.levelName,
                              field2: String(jl.levelRank),
                            })
                          }
                          className="px-2 py-1 rounded bg-white border border-slate-200 text-blue-700 hover:bg-blue-50 font-semibold"
                        >
                          <SquarePen className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const r = toggleMasterJobLevelStatus(jl.id);
                            if (!r.ok && r.error) showFeedback("error", r.error);
                          }}
                          className={`px-2 py-1 rounded border text-[10px] font-bold ${jl.isActive
                            ? "bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100"
                            : "bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100"
                            }`}
                        >
                          {jl.isActive ? "Arsip" : "Aktifkan"}
                        </button>
                        {canDeleteMaster && (
                          <button
                            type="button"
                            disabled={deleteMasterBusy}
                            onClick={() => requestDeleteMasterInSettings("levels", jl.id, jl.levelName)}
                            className="px-2 py-1 rounded bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 font-semibold disabled:opacity-50"
                            title="Hapus Permanen Level"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const res = addMasterJobLevel(lvlName.trim(), lvlRank);
                  if (res.ok) {
                    setLvlName("");
                    showFeedback("success", "Level jabatan baru ditambahkan.");
                  } else {
                    showFeedback("error", res.error || "Gagal menambah level.");
                  }
                }}
                className="pt-3 border-t border-slate-200 space-y-2 text-xs"
              >
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Nama Level (misal: Lead Tech)"
                    value={lvlName}
                    onChange={(e) => setLvlName(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5"
                    required
                  />
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={lvlRank}
                    onChange={(e) => setLvlRank(Number(e.target.value))}
                    className="w-20 rounded-lg border border-slate-200 px-2.5 py-1.5"
                  />
                  <button
                    type="submit"
                    className="bg-amber-600 hover:bg-amber-700 text-white font-semibold px-3 py-1.5 rounded-lg flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" /> Tambah
                  </button>
                </div>
              </form>
            </div>

            {/* 4. Master Company */}
            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm flex flex-col justify-between space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2 mb-3">
                  <Building2 className="w-3.5 h-3.5 text-emerald-600" />
                  Master Company ({companies.filter((c) => c.isActive).length}/{companies.length} Aktif)
                </h3>
                <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1 text-xs">
                  {companies.map((c) => (
                    <div
                      key={c.id}
                      className={`p-2 rounded-lg border flex items-center justify-between gap-2 ${c.isActive
                        ? "bg-slate-50 border-slate-200"
                        : "bg-slate-100/70 border-slate-200 opacity-70"
                        }`}
                    >
                      <div className="min-w-0">
                        <span className="font-mono text-emerald-700 font-bold mr-2">
                          {c.companyCode}
                        </span>
                        <span className="font-semibold text-slate-800">{c.companyName}</span>
                        {!c.isActive && (
                          <span className="ml-2 px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 text-[10px] font-bold">
                            Arsip
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setEditingMaster({
                              kind: "company",
                              id: c.id,
                              field1: c.companyCode,
                              field2: c.companyName,
                            })
                          }
                          className="px-2 py-1 rounded bg-white border border-slate-200 text-blue-700 hover:bg-blue-50 font-semibold"
                        >
                          <SquarePen className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const r = toggleMasterCompanyStatus(c.id);
                            if (!r.ok && r.error) showFeedback("error", r.error);
                          }}
                          className={`px-2 py-1 rounded border text-[10px] font-bold ${c.isActive
                            ? "bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100"
                            : "bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100"
                            }`}
                        >
                          {c.isActive ? "Arsip" : "Aktifkan"}
                        </button>
                        {canDeleteMaster && (
                          <button
                            type="button"
                            disabled={deleteMasterBusy}
                            onClick={() => requestDeleteMasterInSettings("companies", c.id, c.companyName)}
                            className="px-2 py-1 rounded bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 font-semibold disabled:opacity-50"
                            title="Hapus Permanen Perusahaan"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const res = addMasterCompany(
                    compCode.trim() || `CMP-${companies.length + 1}`,
                    compName.trim()
                  );
                  if (res.ok) {
                    setCompCode("");
                    setCompName("");
                    showFeedback("success", "Perusahaan mitra baru ditambahkan.");
                  } else {
                    showFeedback("error", res.error || "Gagal menambah perusahaan.");
                  }
                }}
                className="pt-3 border-t border-slate-200 space-y-2 text-xs"
              >
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    placeholder="Kode (CMP-XX)"
                    value={compCode}
                    onChange={(e) => setCompCode(e.target.value)}
                    className="w-full sm:w-28 rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono"
                  />
                  <input
                    type="text"
                    placeholder="Nama PT / Mitra baru..."
                    value={compName}
                    onChange={(e) => setCompName(e.target.value)}
                    className="flex-1 min-w-0 rounded-lg border border-slate-200 px-2.5 py-1.5"
                    required
                  />
                  <button
                    type="submit"
                    className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-3 py-1.5 rounded-lg flex items-center justify-center gap-1 shrink-0"
                  >
                    <Plus className="w-3 h-3" /> Tambah
                  </button>
                </div>
              </form>
            </div>

            {/* 5. Master Training Name */}
            <div className="md:col-span-2">
              <MasterTrainingProgramCard
                canManage={can("manage_training_programs")}
                onFeedback={showFeedback}
              />
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: AUDIT LOGS */}
      {activeTab === "AUDIT" && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Rekam Jejak Perubahan &amp; Transaksi (Audit Trail)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Mencatat setiap aksi RBAC, perubahan nilai, sertifikat, jadwal batch, dan master data.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="relative flex-1 sm:flex-none">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Cari aktor, aksi, entitas..."
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 w-full sm:w-56"
                />
              </div>
              <select
                value={auditTableFilter}
                onChange={(e) => setAuditTableFilter(e.target.value)}
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold"
              >
                <option value="ALL">Semua Tabel ({auditLogs.length})</option>
                {auditTableOptions.map((tbl) => (
                  <option key={tbl} value={tbl}>
                    {tbl}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="overflow-x-auto max-h-[600px] overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-xs font-semibold sticky top-0">
                <tr>
                  <th className="px-4 py-3">Waktu</th>
                  <th className="px-4 py-3">Aktor (Role)</th>
                  <th className="px-4 py-3">Jenis Aksi</th>
                  <th className="px-4 py-3">Entitas Target</th>
                  <th className="px-4 py-3">Perubahan / Alasan</th>
                  <th className="px-4 py-3 text-right">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                {filteredAuditLogs.slice(0, 120).map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">
                      {log.createdAt}
                    </td>
                    <td className="px-4 py-2.5 font-sans">
                      <span className="font-bold text-slate-900">{log.userName}</span>{" "}
                      <span className="text-slate-400">({log.userRole})</span>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-bold">
                        {log.actionType}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      <div>{log.targetTable}</div>
                      {log.entityId && (
                        <div className="text-[10px] text-slate-400">ID: {log.entityId}</div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-slate-500 max-w-sm truncate">
                      {log.reason ? `[${log.reason}] ` : ""}
                      {log.newValues}
                    </td>
                    <td className="px-4 py-2.5 text-right font-sans">
                      <button
                        type="button"
                        onClick={() => setSelectedAuditItem(log)}
                        className="px-2.5 py-1 rounded border border-slate-200 hover:bg-slate-100 text-slate-700 font-semibold text-[11px] inline-flex items-center gap-1"
                      >
                        <Eye className="w-3 h-3" />
                        <span>Inspect</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* AUDIT INSPECT MODAL */}
      {selectedAuditItem && (
        <ModalPortal
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedAuditItem(null);
          }}
          role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 space-y-4 border border-slate-200 shadow-2xl text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-bold text-[10px]">
                  {selectedAuditItem.actionType}
                </span>
                <h3 className="text-base font-bold text-slate-900 mt-1">
                  Detail Log Audit #{selectedAuditItem.id}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAuditItem(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200">
              <div>
                <span className="text-slate-400 block">Aktor:</span>
                <strong className="text-slate-900">
                  {selectedAuditItem.userName} ({selectedAuditItem.userRole})
                </strong>
              </div>
              <div>
                <span className="text-slate-400 block">Waktu:</span>
                <strong className="font-mono text-slate-900">
                  {selectedAuditItem.createdAt}
                </strong>
              </div>
              <div>
                <span className="text-slate-400 block">Tabel / Entitas:</span>
                <strong className="font-mono text-slate-900">
                  {selectedAuditItem.targetTable}{" "}
                  {selectedAuditItem.entityId ? `(${selectedAuditItem.entityId})` : ""}
                </strong>
              </div>
              <div>
                <span className="text-slate-400 block">Alasan:</span>
                <strong className="text-slate-900">
                  {selectedAuditItem.reason || "-"}
                </strong>
              </div>
            </div>
            <div className="space-y-2">
              <div>
                <div className="font-bold text-slate-700 mb-1">Nilai Sebelumnya (oldValues):</div>
                <pre className="p-3 rounded-xl bg-slate-900 text-slate-200 font-mono text-[11px] overflow-x-auto">
                  {selectedAuditItem.oldValues || "{}"}
                </pre>
              </div>
              <div>
                <div className="font-bold text-slate-700 mb-1">Nilai Sesudahnya (newValues):</div>
                <pre className="p-3 rounded-xl bg-slate-900 text-emerald-300 font-mono text-[11px] overflow-x-auto">
                  {selectedAuditItem.newValues || "{}"}
                </pre>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {deleteMasterPending && (
        <ModalPortal
          onClick={(e) => {
            if (e.target === e.currentTarget && !deleteMasterBusy) setDeleteMasterPending(null);
          }}
          role="dialog" aria-modal="true">
          <form
            onSubmit={confirmDeleteMasterWithReassign}
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 border border-slate-200 shadow-2xl text-xs"
          >
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Hapus &amp; Alihkan Relasi Master Data
                </h3>
                <p className="text-slate-500 mt-0.5">
                  Item <strong>{deleteMasterPending.title}</strong> sedang dipakai oleh{" "}
                  <strong>{deleteMasterPending.refCount} relasi</strong> di database.
                </p>
              </div>
              <button
                type="button"
                disabled={deleteMasterBusy}
                onClick={() => setDeleteMasterPending(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1.5">
              <label className="block font-semibold text-slate-700">
                Pindahkan Relasi ke Data Pengganti <span className="text-rose-600">*</span>
              </label>
              <select
                required
                value={deleteMasterPending.reassignToId}
                onChange={(e) =>
                  setDeleteMasterPending({
                    ...deleteMasterPending,
                    reassignToId: Number(e.target.value),
                  })
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 bg-white font-medium text-slate-900"
              >
                {getMasterOptionsForCategory(deleteMasterPending.category)
                  .filter((o) => o.id !== deleteMasterPending.id)
                  .map((o) => (
                    <option key={o.id} value={o.id}>
                      [{o.isActive ? "Aktif" : "Arsip"}] {o.label}
                    </option>
                  ))}
              </select>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deleteMasterBusy}
                onClick={() => setDeleteMasterPending(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 font-semibold"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={deleteMasterBusy}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold disabled:opacity-50"
              >
                {deleteMasterBusy ? "Memproses..." : "Hapus & Pindahkan Relasi"}
              </button>
            </div>
          </form>
        </ModalPortal>
      )}
    </div>
  );
}
