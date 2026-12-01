"use client";

import Link from "next/link";
import {
  AlertTriangle,
  Archive,
  BookOpen,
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
  RefreshCw,
  Search,
  Settings,
  SquarePen,
  Trash2,
  Users,
  X,
} from "lucide-react";

import React, { useEffect, useMemo, useState } from "react";
import { useFeedback } from "@/context/FeedbackContext";
import { MasterTrainingProgramCard } from "@/components/MasterTrainingProgramCard";
import {
  useLMS,
  TrainingMethod,
  UserRole,
  GenderType,
  AuditLogItem,
  ROLE_METADATA,
} from "@/context/LMSContext";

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
    addUserAccount,
    updateUserAccount,
    toggleUserStatus,
    deleteUserAccount,
    resetDemoData,
    getCompanyName,
    getPlacementName,
  } = useLMS();

  const { notify, confirm } = useFeedback();
  const [activeTab, setActiveTab] = useState<"MASTER" | "USERS" | "AUDIT">(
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

  // User/Trainer/Admin Form + Filter + Edit States
  const [uName, setUName] = useState("");
  const [uEmail, setUEmail] = useState("");
  const [uPhone, setUPhone] = useState("0813");
  const [uRole, setURole] = useState<UserRole>("trainer");
  const [uCompanyId, setUCompanyId] = useState<number>(companies[0]?.id || 1);
  const [uPlacementId, setUPlacementId] = useState<number>(placements[0]?.id || 1);
  const [uPositionId, setUPositionId] = useState<number>(jobPositions[0]?.id || 1);
  const [uLevelId, setULevelId] = useState<number>(jobLevels[0]?.id || 1);

  useEffect(() => {
    if (companies.length > 0 && !companies.some((c) => c.id === uCompanyId)) {
      setUCompanyId(companies[0].id);
    }
    if (placements.length > 0 && !placements.some((p) => p.id === uPlacementId)) {
      setUPlacementId(placements[0].id);
    }
    if (jobPositions.length > 0 && !jobPositions.some((p) => p.id === uPositionId)) {
      setUPositionId(jobPositions[0].id);
    }
    if (jobLevels.length > 0 && !jobLevels.some((l) => l.id === uLevelId)) {
      setULevelId(jobLevels[0].id);
    }
  }, [
    companies,
    placements,
    jobPositions,
    jobLevels,
    uCompanyId,
    uPlacementId,
    uPositionId,
    uLevelId,
  ]);

  const [userSearch, setUserSearch] = useState("");
  const [userRoleFilter, setUserRoleFilter] = useState<string>("ALL");
  const [editingUserModal, setEditingUserModal] = useState<{
    id: string;
    fullName: string;
    email: string;
    phoneNumber: string;
    role: UserRole;
    gender: GenderType;
    companyId: number;
    placementId: number;
    jobPositionId: number;
    jobLevelId: number;
  } | null>(null);

  // Audit Log Filter & Detail Modal States
  const [auditSearch, setAuditSearch] = useState("");
  const [auditTableFilter, setAuditTableFilter] = useState("ALL");
  const [selectedAuditItem, setSelectedAuditItem] =
    useState<AuditLogItem | null>(null);

  const handleResetDemo = async () => {
    const accepted = await confirm({
      title: "Reset Seluruh Data ke Kondisi Demo Awal?",
      message:
        "Seluruh perubahan data peserta, modul, jadwal, penilaian kuis, laporan, dan log audit yang tersimpan di database server akan dikembalikan ke baseline demo awal.",
      confirmLabel: "Ya, Reset Data Demo",
      cancelLabel: "Batal",
      variant: "danger",
    });
    if (!accepted) {
      return;
    }
    const res = await resetDemoData();
    if (res.ok) {
      showFeedback("success", "Seluruh data berhasil dikembalikan ke kondisi demo awal.");
    } else if (res.error) {
      showFeedback("error", res.error);
    }
  };

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (userRoleFilter !== "ALL" && u.role !== userRoleFilter) return false;
      if (!q) return true;
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.phoneNumber.toLowerCase().includes(q) ||
        getPlacementName(u.placementId).toLowerCase().includes(q)
      );
    });
  }, [users, userSearch, userRoleFilter, getPlacementName]);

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
          {currentUser.role === "kepala_admin" && (
            <button
              onClick={handleResetDemo}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white shadow-sm transition"
            >
              <RefreshCw className="w-3.5 h-3.5" />{" "}
              Reset Data Demo
            </button>
          )}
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
          onClick={() => setActiveTab("USERS")}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition ${activeTab === "USERS"
            ? "bg-blue-600 text-white shadow-sm"
            : "text-slate-600 hover:bg-slate-100"
            }`}
        >
          <Users className="w-3.5 h-3.5" /> Manajemen Akun ({users.length})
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
      </div>

      {/* Inline Edit Banner if Editing Master */}
      {activeTab === "MASTER" && editingMaster && (
        <form
          onSubmit={handleSaveMasterEdit}
          className="bg-blue-50/70 border border-blue-200 rounded-2xl p-4 sm:p-5 flex flex-wrap items-end gap-3 text-xs shadow-xs"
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
                    ? "Departemen"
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
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* 1. Master Placement */}
          <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm flex flex-col justify-between space-y-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2 mb-3">
                <MapPin className="w-3.5 h-3.5 text-rose-500" />
                Master Placement ({placements.filter((p) => p.isActive).length}/{placements.length} Aktif)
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
                        title="Edit Placement"
                      >
                        <SquarePen className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const r = toggleMasterPlacementStatus(p.id);
                          if (!r.ok && r.error) showFeedback("error", r.error);
                        }}
                        className={`px-2 py-1 rounded border text-[10px] font-bold ${p.isActive
                          ? "bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100"
                          : "bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100"
                          }`}
                      >
                        <Archive className="w-2.5 h-2.5 mr-1" />
                        {p.isActive ? "Arsip" : "Aktifkan"}
                      </button>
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
                  showFeedback("success", "Placement baru ditambahkan.");
                } else {
                  showFeedback("error", res.error || "Gagal menambah placement.");
                }
              }}
              className="pt-3 border-t border-slate-200 space-y-2 text-xs"
            >
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Nama Kota/Placement baru..."
                  value={placeName}
                  onChange={(e) => setPlaceName(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5"
                  required
                />
                <input
                  type="text"
                  placeholder="Region (Jabar/Jabodetabek)"
                  value={placeRegion}
                  onChange={(e) => setPlaceRegion(e.target.value)}
                  className="w-40 rounded-lg border border-slate-200 px-2.5 py-1.5"
                />
                <button
                  type="submit"
                  className="bg-blue-600 hover:bg-blue-700 text-white font-semibold px-3 py-1.5 rounded-lg flex items-center gap-1"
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
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Nama Posisi baru..."
                  value={posName}
                  onChange={(e) => setPosName(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5"
                  required
                />
                <input
                  type="text"
                  placeholder="Departemen"
                  value={posDept}
                  onChange={(e) => setPosDept(e.target.value)}
                  className="w-36 rounded-lg border border-slate-200 px-2.5 py-1.5"
                />
                <button
                  type="submit"
                  className="bg-blue-600 hover:bg-blue-700 text-white font-semibold px-3 py-1.5 rounded-lg flex items-center gap-1"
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
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Kode (CMP-XX)"
                  value={compCode}
                  onChange={(e) => setCompCode(e.target.value)}
                  className="w-28 rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono"
                />
                <input
                  type="text"
                  placeholder="Nama PT / Mitra baru..."
                  value={compName}
                  onChange={(e) => setCompName(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5"
                  required
                />
                <button
                  type="submit"
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-3 py-1.5 rounded-lg flex items-center gap-1"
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
      )}

      {/* TAB 2: USER ACCOUNTS */}
      {activeTab === "USERS" && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Daftar Akun Sistem (Kepala Admin, Admin, Trainer &amp; Trainee)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Hanya Kepala Admin yang berwenang menambah/mengubah akun Kepala Admin. Untuk{" "}
                <Link href="/repository/users" className="text-blue-600 font-semibold hover:underline">
                  Input Bulk CSV, Filter Organisasi &amp; Aksi Massal buka menu Kelola Data User
                </Link>
                .
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Cari nama, email, placement..."
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs w-56"
                />
              </div>
              <select
                value={userRoleFilter}
                onChange={(e) => setUserRoleFilter(e.target.value)}
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold"
              >
                <option value="ALL">Semua Role</option>
                <option value="kepala_admin">Kepala Admin</option>
                <option value="admin">Admin</option>
                <option value="trainer">Trainer</option>
                <option value="trainee">Trainee</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-xs font-semibold">
                <tr>
                  <th className="px-4 py-3">Nama Lengkap</th>
                  <th className="px-4 py-3">Email &amp; No HP</th>
                  <th className="px-4 py-3">Role / Hak Akses</th>
                  <th className="px-4 py-3">Unit &amp; Perusahaan</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUsers.map((u) => {
                  const isLockedKepalaAdmin =
                    u.role === "kepala_admin" &&
                    currentUser.role !== "kepala_admin";
                  return (
                    <tr key={u.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-bold text-slate-900">
                        {u.fullName}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        <div>{u.email}</div>
                        <div className="text-[11px] font-mono text-slate-400">
                          {u.phoneNumber}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-bold uppercase ${ROLE_METADATA[u.role]?.badgeClass ||
                            "bg-slate-100 text-slate-800"
                            }`}
                        >
                          {ROLE_METADATA[u.role]?.label || u.role}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        <div className="font-semibold">
                          {getPlacementName(u.placementId)}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {getCompanyName(u.companyId)}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${u.isActive
                            ? "bg-emerald-100 text-emerald-700"
                            : "bg-slate-200 text-slate-600"
                            }`}
                        >
                          {u.isActive ? "Aktif" : "Nonaktif"}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          disabled={isLockedKepalaAdmin}
                          onClick={() =>
                            setEditingUserModal({
                              id: u.id,
                              fullName: u.fullName,
                              email: u.email,
                              phoneNumber: u.phoneNumber,
                              role: u.role,
                              gender: u.gender,
                              companyId: u.companyId,
                              placementId: u.placementId,
                              jobPositionId: u.jobPositionId,
                              jobLevelId: u.jobLevelId,
                            })
                          }
                          className="text-xs px-2.5 py-1 rounded border border-blue-200 text-blue-700 hover:bg-blue-50 font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={isLockedKepalaAdmin || u.id === currentUser.id}
                          onClick={() => {
                            const res = toggleUserStatus(u.id);
                            if (!res.ok && res.error) {
                              showFeedback("error", res.error);
                            }
                          }}
                          className="text-xs px-2.5 py-1 rounded border border-slate-200 hover:bg-slate-100 font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          {u.isActive ? "Nonaktifkan" : "Aktifkan"}
                        </button>
                        <button
                          type="button"
                          disabled={isLockedKepalaAdmin || u.id === currentUser.id}
                          onClick={async () => {
                            const ok = await confirm({
                              title: `Hapus Permanen Akun ${u.fullName}?`,
                              message: `Akun ${u.email} beserta enrollment miliknya akan dihapus permanen.`,
                              confirmLabel: "Ya, Hapus Permanen",
                              variant: "danger",
                            });
                            if (!ok) return;
                            const res = await deleteUserAccount(u.id);
                            if (res.ok) {
                              showFeedback("success", `Akun ${u.fullName} berhasil dihapus permanen.`);
                            } else if (res.error) {
                              showFeedback("error", res.error);
                            }
                          }}
                          title="Hapus Akun Permanen"
                          className="text-xs p-1.5 rounded border border-rose-200 text-rose-700 hover:bg-rose-50 font-semibold disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center align-middle"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Add New User Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const res = addUserAccount({
                fullName: uName.trim(),
                email: uEmail.trim(),
                phoneNumber: uPhone.trim() || "0812",
                role: uRole,
                gender: "Male",
                companyId: uCompanyId,
                placementId: uPlacementId,
                jobPositionId: uPositionId,
                jobLevelId: uLevelId,
                isActive: true,
                password: "Password123!",
              });
              if (res.ok) {
                setUName("");
                setUEmail("");
                showFeedback(
                  "success",
                  "Akun baru berhasil dibuat (kata sandi default demo: Password123!)."
                );
              } else {
                showFeedback("error", res.error || "Gagal membuat akun.");
              }
            }}
            className="p-5 bg-slate-50 border-t border-slate-200 space-y-3 text-xs"
          >
            <div className="font-bold text-slate-800">Tambah Akun Baru ke Sistem</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <input
                type="text"
                placeholder="Nama Lengkap"
                value={uName}
                onChange={(e) => setUName(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2"
                required
              />
              <input
                type="email"
                placeholder="Email Akun"
                value={uEmail}
                onChange={(e) => setUEmail(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2"
                required
              />
              <input
                type="text"
                placeholder="No HP"
                value={uPhone}
                onChange={(e) => setUPhone(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2"
              />
              <select
                value={uRole}
                onChange={(e) => setURole(e.target.value as UserRole)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 font-semibold"
              >
                <option value="trainer">Trainer</option>
                <option value="admin">Admin</option>
                <option value="trainee">Trainee</option>
                {currentUser.role === "kepala_admin" && (
                  <option value="kepala_admin">Kepala Admin</option>
                )}
              </select>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 items-center">
              <select
                value={uCompanyId}
                onChange={(e) => setUCompanyId(Number(e.target.value))}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-2"
              >
                {companies
                  .filter((c) => c.isActive)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.companyName}
                    </option>
                  ))}
              </select>
              <select
                value={uPlacementId}
                onChange={(e) => setUPlacementId(Number(e.target.value))}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-2"
              >
                {placements
                  .filter((p) => p.isActive)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.placementName}
                    </option>
                  ))}
              </select>
              <select
                value={uPositionId}
                onChange={(e) => setUPositionId(Number(e.target.value))}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-2"
              >
                {jobPositions
                  .filter((jp) => jp.isActive)
                  .map((jp) => (
                    <option key={jp.id} value={jp.id}>
                      {jp.positionName}
                    </option>
                  ))}
              </select>
              <select
                value={uLevelId}
                onChange={(e) => setULevelId(Number(e.target.value))}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-2"
              >
                {jobLevels
                  .filter((jl) => jl.isActive)
                  .map((jl) => (
                    <option key={jl.id} value={jl.id}>
                      {jl.levelName}
                    </option>
                  ))}
              </select>
              <button
                type="submit"
                className="bg-blue-600 hover:bg-blue-700 text-white font-bold px-4 py-2 rounded-lg"
              >
                + Tambah Akun
              </button>
            </div>
          </form>
        </div>
      )}

      {/* TAB 3: AUDIT LOGS */}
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
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Cari aktor, aksi, entitas..."
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 w-56"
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
                        className="px-2.5 py-1 rounded border border-slate-200 hover:bg-slate-100 text-slate-700 font-semibold text-[11px]"
                      >
                        <Eye className="w-3 h-3 mr-1" />
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* EDIT USER MODAL */}
      {editingUserModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingUserModal(null);
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const res = updateUserAccount(editingUserModal.id, {
                fullName: editingUserModal.fullName,
                email: editingUserModal.email,
                phoneNumber: editingUserModal.phoneNumber,
                role: editingUserModal.role,
                gender: editingUserModal.gender,
                companyId: editingUserModal.companyId,
                placementId: editingUserModal.placementId,
                jobPositionId: editingUserModal.jobPositionId,
                jobLevelId: editingUserModal.jobLevelId,
              });
              if (res.ok) {
                showFeedback("success", "Profil akun diperbarui & disinkronkan.");
                setEditingUserModal(null);
              } else {
                showFeedback("error", res.error || "Gagal menyimpan perubahan akun.");
              }
            }}
            className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 border border-slate-200 shadow-2xl text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                Edit Akun Sistem
              </h3>
              <button
                type="button"
                onClick={() => setEditingUserModal(null)}
                className="text-slate-400 hover:text-slate-700 font-bold"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Nama Lengkap</label>
                <input
                  type="text"
                  required
                  value={editingUserModal.fullName}
                  onChange={(e) =>
                    setEditingUserModal({ ...editingUserModal, fullName: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={editingUserModal.email}
                  onChange={(e) =>
                    setEditingUserModal({ ...editingUserModal, email: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Nomor HP</label>
                <input
                  type="text"
                  value={editingUserModal.phoneNumber}
                  onChange={(e) =>
                    setEditingUserModal({
                      ...editingUserModal,
                      phoneNumber: e.target.value,
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Role</label>
                <select
                  value={editingUserModal.role}
                  onChange={(e) =>
                    setEditingUserModal({
                      ...editingUserModal,
                      role: e.target.value as UserRole,
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 font-semibold"
                >
                  <option value="trainer">Trainer</option>
                  <option value="admin">Admin</option>
                  <option value="trainee">Trainee</option>
                  {currentUser.role === "kepala_admin" && (
                    <option value="kepala_admin">Kepala Admin</option>
                  )}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Perusahaan</label>
                <select
                  value={editingUserModal.companyId}
                  onChange={(e) =>
                    setEditingUserModal({
                      ...editingUserModal,
                      companyId: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                >
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.companyName} {!c.isActive ? "(Arsip)" : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Placement</label>
                <select
                  value={editingUserModal.placementId}
                  onChange={(e) =>
                    setEditingUserModal({
                      ...editingUserModal,
                      placementId: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                >
                  {placements.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.placementName} {!p.isActive ? "(Arsip)" : ""}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setEditingUserModal(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 font-semibold"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold"
              >
                Simpan Perubahan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* AUDIT INSPECT MODAL */}
      {selectedAuditItem && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedAuditItem(null);
          }}
        >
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
        </div>
      )}
    </div>
  );
}
