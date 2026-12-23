"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowUpDown,
  CheckCircle2,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  KeyRound,
  Plus,
  Power,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import { UserAccount, UserRole, useLMS } from "@/context/LMSContext";
import { useFeedback } from "@/context/FeedbackContext";
import { sanitizeCsvCell } from "@/lib/lms-validation";
import { buildXlsxWorkbookFromRows } from "@/lib/spreadsheet-io";
import { ActionLoading, dispatchNavigationStart } from "@/components/loading";
import { ModalPortal } from "@/components/ui/ModalPortal";
import {
  isUserProfileComplete,
  UserAccountStatusBadge,
  UserPageBreadcrumb,
  UserProfileStatusBadge,
  UserRoleBadge,
} from "./UserStatusBadges";

type SortKey = "created_desc" | "name_asc" | "name_desc" | "last_login_desc";

export interface UserDirectoryViewProps {
  initialRoleFilter?: UserRole | "ALL";
  breadcrumbItems?: Array<{ label: string; href?: string }>;
  title?: string;
  subtitle?: string;
}

export const UserDirectoryView: React.FC<UserDirectoryViewProps> = ({
  initialRoleFilter = "ALL",
  breadcrumbItems = [
    { label: "Beranda", href: "/dashboard" },
    { label: "Manajemen Pengguna" },
  ],
  title = "Manajemen Pengguna & Data Peserta",
  subtitle = "Pusat pengelolaan identitas akun, NIK terenkripsi, hak akses role, status kelengkapan profil, serta status aktif pengguna.",
}) => {
  const {
    currentUser,
    can,
    users,
    companies,
    placements,
    jobPositions,
    jobLevels,
    getCompanyName,
    getPlacementName,
    getPositionName,
    getLevelName,
    toggleUserStatusDirect,
    updateUserAccountDirect,
    bulkUpdateUserStatus,
    deleteUserAccount,
    bulkDeleteUsers,
  } = useLMS();
  const { notify, confirm } = useFeedback();

  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<UserRole | "ALL">(initialRoleFilter);
  const [genderFilter, setGenderFilter] = useState<"ALL" | "Male" | "Female" | "UNSET">("ALL");
  const [companyFilter, setCompanyFilter] = useState<string>("ALL");
  const [placementFilter, setPlacementFilter] = useState<string>("ALL");
  const [positionFilter, setPositionFilter] = useState<string>("ALL");
  const [levelFilter, setLevelFilter] = useState<string>("ALL");
  const [accountStatusFilter, setAccountStatusFilter] = useState<"ALL" | "ACTIVE" | "INACTIVE" | "SUSPENDED">("ALL");
  const [profileStatusFilter, setProfileStatusFilter] = useState<"ALL" | "Complete" | "Incomplete">("ALL");
  const [sortBy, setSortBy] = useState<SortKey>("created_desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  // Reset Password compact modal (strictly for Admin action when resetting password)
  const [resetTarget, setResetTarget] = useState<UserAccount | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState("");
  const [resetConfirmVal, setResetConfirmVal] = useState("");
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetSubmitting, setResetSubmitting] = useState(false);

  const canManageUsers = can("manage_users");
  const canManageKepala = can("manage_kepala_admin_users");

  const stats = useMemo(() => {
    const total = users.length;
    const active = users.filter((u) => u.isActive && u.accountStatus !== "Suspended").length;
    const complete = users.filter((u) => isUserProfileComplete(u)).length;
    const incomplete = total - complete;
    return { total, active, complete, incomplete };
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = users.filter((u) => {
      if (roleFilter !== "ALL" && u.role !== roleFilter) return false;
      if (genderFilter === "UNSET") {
        if (u.gender === "Male" || u.gender === "Female") return false;
      } else if (genderFilter !== "ALL" && u.gender !== genderFilter) {
        return false;
      }
      if (companyFilter !== "ALL" && String(u.companyId || 0) !== companyFilter) return false;
      if (placementFilter !== "ALL" && String(u.placementId || 0) !== placementFilter) return false;
      if (positionFilter !== "ALL" && String(u.jobPositionId || 0) !== positionFilter) return false;
      if (levelFilter !== "ALL" && String(u.jobLevelId || 0) !== levelFilter) return false;

      if (accountStatusFilter === "ACTIVE" && (!u.isActive || u.accountStatus === "Suspended")) {
        return false;
      }
      if (accountStatusFilter === "INACTIVE" && (u.isActive || u.accountStatus === "Suspended")) {
        return false;
      }
      if (accountStatusFilter === "SUSPENDED" && u.accountStatus !== "Suspended") {
        return false;
      }

      const complete = isUserProfileComplete(u);
      if (profileStatusFilter === "Complete" && !complete) return false;
      if (profileStatusFilter === "Incomplete" && complete) return false;

      if (q) {
        const hay = [
          u.fullName,
          u.username || "",
          u.email,
          u.nikMasked || "",
          u.phoneNumber || "",
          getCompanyName(u.companyId),
          getPlacementName(u.placementId),
          getPositionName(u.jobPositionId),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === "name_asc") return a.fullName.localeCompare(b.fullName);
      if (sortBy === "name_desc") return b.fullName.localeCompare(a.fullName);
      if (sortBy === "last_login_desc") {
        return String(b.lastLoginAt || "").localeCompare(String(a.lastLoginAt || ""));
      }
      return String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
    });
  }, [
    users,
    searchQuery,
    roleFilter,
    genderFilter,
    companyFilter,
    placementFilter,
    positionFilter,
    levelFilter,
    accountStatusFilter,
    profileStatusFilter,
    sortBy,
    getCompanyName,
    getPlacementName,
    getPositionName,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedUsers = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredUsers.slice(start, start + pageSize);
  }, [filteredUsers, safePage, pageSize]);

  const isRowSelectable = (u: UserAccount) => {
    if (u.id === currentUser.id) return false;
    if (u.role === "kepala_admin" && !canManageKepala) return false;
    return true;
  };

  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectPage = () => {
    const selectablePageIds = paginatedUsers.filter(isRowSelectable).map((u) => u.id);
    const allSelected =
      selectablePageIds.length > 0 && selectablePageIds.every((id) => selectedIds.has(id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        selectablePageIds.forEach((id) => next.delete(id));
      } else {
        selectablePageIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const buildExportRows = () =>
    filteredUsers.map((u, idx) => {
      const genderLabel =
        u.gender === "Male" ? "Laki-laki" : u.gender === "Female" ? "Perempuan" : "Belum Diisi";
      const profileLabel = isUserProfileComplete(u) ? "Complete" : "Incomplete";
      const accountLabel =
        u.accountStatus === "Suspended" ? "Suspended" : u.isActive ? "Aktif" : "Nonaktif";
      return [
        idx + 1,
        u.nikMasked || "Belum Diisi",
        u.fullName,
        u.username || "-",
        u.email,
        genderLabel,
        u.jobPositionId && u.jobPositionId > 0 ? getPositionName(u.jobPositionId) : "Belum Diisi",
        u.jobLevelId && u.jobLevelId > 0 ? getLevelName(u.jobLevelId) : "Belum Diisi",
        u.placementId && u.placementId > 0 ? getPlacementName(u.placementId) : "Belum Diisi",
        u.companyId && u.companyId > 0 ? getCompanyName(u.companyId) : "Belum Diisi",
        u.role,
        accountLabel,
        profileLabel,
        u.createdAt || "-",
        u.lastLoginAt || "-",
      ];
    });

  const handleExportCsv = () => {
    const headers = [
      "No",
      "NIK (Masked)",
      "Nama Lengkap",
      "Username",
      "Email",
      "Gender",
      "Job Position",
      "Job Level",
      "Placement (System Operasi)",
      "Company",
      "Role",
      "Status Akun",
      "Status Profil",
      "Tanggal Dibuat",
      "Last Login",
    ];
    const csv = [
      headers.map(sanitizeCsvCell).join(","),
      ...buildExportRows().map((row) => row.map(sanitizeCsvCell).join(",")),
    ].join("\n");
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `data-pengguna-lms-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportXlsx = () => {
    const headers = [
      "No",
      "NIK (Masked)",
      "Nama Lengkap",
      "Username",
      "Email",
      "Gender",
      "Job Position",
      "Job Level",
      "Placement (System Operasi)",
      "Company",
      "Role",
      "Status Akun",
      "Status Profil",
      "Tanggal Dibuat",
      "Last Login",
    ];
    const bytes = buildXlsxWorkbookFromRows("Data Pengguna", headers, buildExportRows());
    const blob = new Blob([new Uint8Array(bytes)], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `data-pengguna-lms-${new Date().toISOString().slice(0, 10)}.xlsx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleToggleUserStatus = async (u: UserAccount) => {
    const nextActionLabel = u.isActive ? "Nonaktifkan" : "Aktifkan";
    const ok = await confirm({
      title: `${nextActionLabel} Akun Pengguna?`,
      message: u.isActive
        ? `Akun ${u.fullName} (@${u.username || u.email}) tidak akan dapat login dan sesi aktifnya langsung diakhiri.`
        : `Akun ${u.fullName} akan diaktifkan kembali dan diizinkan login ke LMS.`,
      confirmLabel: nextActionLabel,
      cancelLabel: "Batal",
      variant: u.isActive ? "warning" : "default",
    });
    if (!ok) return;
    setBusyUserId(u.id);
    try {
      const res = await toggleUserStatusDirect(u.id);
      if (!res.ok) {
        notify({
          type: "error",
          title: "Gagal Mengubah Status Akun",
          message: res.error || "Terjadi kesalahan saat memperbarui status pengguna.",
          category: "Manajemen Pengguna",
        });
        return;
      }
      notify({
        type: "success",
        title: "Status Akun Diperbarui",
        message: `${u.fullName} berhasil di-${nextActionLabel.toLowerCase()}.`,
        category: "Manajemen Pengguna",
      });
    } finally {
      setBusyUserId(null);
    }
  };

  const handleDeleteUser = async (u: UserAccount) => {
    const ok = await confirm({
      title: `Hapus Akun ${u.fullName}?`,
      message:
        "Tindakan ini menghapus akun pengguna serta data terkait sesuai kebijakan integritas database. Pertimbangkan untuk menonaktifkan atau menganonimkan akun jika riwayat audit diperlukan.",
      confirmLabel: "Hapus Permanen",
      cancelLabel: "Batal",
      variant: "danger",
    });
    if (!ok) return;
    setBusyUserId(u.id);
    try {
      const res = await deleteUserAccount(u.id);
      if (!res.ok) {
        notify({
          type: "error",
          title: "Gagal Menghapus Akun",
          message: res.error || "Tidak dapat menghapus pengguna.",
          category: "Manajemen Pengguna",
        });
        return;
      }
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(u.id);
        return next;
      });
      notify({
        type: "success",
        title: "Akun Dihapus",
        message: `Akun ${u.fullName} berhasil dihapus.`,
        category: "Manajemen Pengguna",
      });
    } finally {
      setBusyUserId(null);
    }
  };

  const handleBulkStatus = async (targetActive: boolean) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    const ok = await confirm({
      title: `${targetActive ? "Aktifkan" : "Nonaktifkan"} ${ids.length} Akun Terpilih?`,
      message: targetActive
        ? "Seluruh akun terpilih akan dapat melakukan login ke sistem LMS."
        : "Seluruh akun terpilih akan dinonaktifkan dan sesi aktifnya diinvalidasi.",
      confirmLabel: targetActive ? "Aktifkan Semua" : "Nonaktifkan Semua",
      cancelLabel: "Batal",
      variant: targetActive ? "default" : "warning",
    });
    if (!ok) return;
    setBulkBusy(true);
    try {
      const res = await bulkUpdateUserStatus(ids, targetActive);
      if (!res.ok) {
        notify({
          type: "error",
          title: "Bulk Status Gagal",
          message: res.error || "Gagal memperbarui status akun secara massal.",
          category: "Manajemen Pengguna",
        });
        return;
      }
      setSelectedIds(new Set());
      notify({
        type: "success",
        title: "Status Massal Diperbarui",
        message: `${res.data?.updatedCount ?? ids.length} akun berhasil diperbarui.`,
        category: "Manajemen Pengguna",
      });
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkDelete = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    const ok = await confirm({
      title: `Hapus Permanen ${ids.length} Akun Terpilih?`,
      message:
        "Seluruh akun yang dipilih beserta data kepesertaannya akan dihapus permanen dan tidak dapat dipulihkan.",
      confirmLabel: "Hapus Terpilih",
      cancelLabel: "Batal",
      variant: "danger",
    });
    if (!ok) return;
    setBulkBusy(true);
    try {
      const res = await bulkDeleteUsers(ids);
      if (!res.ok) {
        notify({
          type: "error",
          title: "Bulk Delete Gagal",
          message: res.error || "Gagal menghapus akun terpilih.",
          category: "Manajemen Pengguna",
        });
        return;
      }
      setSelectedIds(new Set());
      notify({
        type: "success",
        title: "Penghapusan Massal Selesai",
        message: `${res.data?.deletedCount ?? ids.length} akun berhasil dihapus.`,
        category: "Manajemen Pengguna",
      });
    } finally {
      setBulkBusy(false);
    }
  };

  const submitResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setResetError(null);
    if (resetPasswordVal.trim().length < 6) {
      setResetError("Kata sandi baru minimal 6 karakter.");
      return;
    }
    if (resetPasswordVal.trim() !== resetConfirmVal.trim()) {
      setResetError("Konfirmasi kata sandi tidak cocok.");
      return;
    }
    setResetSubmitting(true);
    try {
      const res = await updateUserAccountDirect(resetTarget.id, {
        password: resetPasswordVal.trim(),
      });
      if (!res.ok) {
        setResetError(res.error || "Gagal mengatur ulang kata sandi.");
        return;
      }
      notify({
        type: "success",
        title: "Kata Sandi Diperbarui",
        message: `Kata sandi baru untuk ${resetTarget.fullName} berhasil disimpan dan sesi lama telah dicabut.`,
        category: "Keamanan Akun",
      });
      setResetTarget(null);
      setResetPasswordVal("");
      setResetConfirmVal("");
    } finally {
      setResetSubmitting(false);
    }
  };

  if (!canManageUsers) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-3">
        <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
        <h1 className="text-lg font-bold text-slate-900">Akses Manajemen Pengguna Terbatas</h1>
        <p className="text-xs text-slate-600 max-w-md mx-auto">
          Halaman Manajemen Pengguna &amp; Akun hanya tersedia untuk Admin Operasional dan Kepala Admin.
          Untuk data peserta pelatihan, buka menu Peserta Training.
        </p>
        <Link
          href="/users-data"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold"
        >
          Buka Peserta Training
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6 w-full max-w-none">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4">
        <UserPageBreadcrumb items={breadcrumbItems} />

        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
                {title}
              </h1>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                <Users className="w-3 h-3 text-blue-600" />
                User Management Domain
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 max-w-3xl">{subtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportCsv}
              className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition"
            >
              <Download className="w-3.5 h-3.5 text-slate-500" />
              <span>Ekspor CSV</span>
            </button>
            <button
              type="button"
              onClick={handleExportXlsx}
              className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              <span>Ekspor XLSX</span>
            </button>
            <Link
              href="/users/bulk"
              onClick={() => dispatchNavigationStart("/users/bulk")}
              className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 transition"
            >
              <Upload className="w-3.5 h-3.5 text-blue-600" />
              <span>Input / Import Massal</span>
            </Link>
            <Link
              href="/users/create"
              onClick={() => dispatchNavigationStart("/users/create")}
              className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold shadow-sm inline-flex items-center gap-1.5 transition"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Pengguna</span>
            </Link>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-slate-100">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[11px] text-slate-500 font-medium">Total Akun Pengguna</div>
            <div className="text-xl font-bold text-slate-900 tabular-nums mt-0.5">{stats.total}</div>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5">
            <div className="text-[11px] text-emerald-700 font-medium">Akun Aktif</div>
            <div className="text-xl font-bold text-emerald-800 tabular-nums mt-0.5">{stats.active}</div>
          </div>
          <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3.5">
            <div className="text-[11px] text-blue-700 font-medium">Profil Complete</div>
            <div className="text-xl font-bold text-blue-800 tabular-nums mt-0.5">{stats.complete}</div>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5">
            <div className="text-[11px] text-amber-800 font-medium">Profil Incomplete (Menunggu Onboarding)</div>
            <div className="text-xl font-bold text-amber-900 tabular-nums mt-0.5">{stats.incomplete}</div>
          </div>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-3">
        <div className="flex flex-col lg:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Cari berdasarkan NIK (masked), Nama Lengkap, Username, atau Email..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value as UserRole | "ALL");
                setPage(1);
              }}
              aria-label="Filter Role"
              className="px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-medium bg-white text-slate-700"
            >
              <option value="ALL">Semua Role</option>
              <option value="kepala_admin">Kepala Admin</option>
              <option value="admin">Admin Operasional</option>
              <option value="trainer">Trainer</option>
              <option value="trainee">Trainee</option>
            </select>

            <select
              value={accountStatusFilter}
              onChange={(e) => {
                setAccountStatusFilter(e.target.value as typeof accountStatusFilter);
                setPage(1);
              }}
              aria-label="Filter Status Akun"
              className="px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-medium bg-white text-slate-700"
            >
              <option value="ALL">Status Akun: Semua</option>
              <option value="ACTIVE">Aktif</option>
              <option value="INACTIVE">Nonaktif</option>
              <option value="SUSPENDED">Suspended</option>
            </select>

            <select
              value={profileStatusFilter}
              onChange={(e) => {
                setProfileStatusFilter(e.target.value as typeof profileStatusFilter);
                setPage(1);
              }}
              aria-label="Filter Status Profil"
              className="px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-medium bg-white text-slate-700"
            >
              <option value="ALL">Status Profil: Semua</option>
              <option value="Complete">Profil Complete</option>
              <option value="Incomplete">Profil Incomplete</option>
            </select>

            <div className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-600">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortKey)}
                aria-label="Urutkan"
                className="bg-transparent text-xs font-semibold text-slate-700 outline-none"
              >
                <option value="created_desc">Terbaru Dibuat</option>
                <option value="name_asc">Nama (A - Z)</option>
                <option value="name_desc">Nama (Z - A)</option>
                <option value="last_login_desc">Last Login Terbaru</option>
              </select>
            </div>
          </div>
        </div>

        {/* Master Data Filters */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          <select
            value={genderFilter}
            onChange={(e) => {
              setGenderFilter(e.target.value as typeof genderFilter);
              setPage(1);
            }}
            aria-label="Filter Gender"
            className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white text-slate-700"
          >
            <option value="ALL">Gender: Semua</option>
            <option value="Male">Laki-laki (Male)</option>
            <option value="Female">Perempuan (Female)</option>
            <option value="UNSET">Belum Diisi</option>
          </select>

          <select
            value={positionFilter}
            onChange={(e) => {
              setPositionFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter Job Position"
            className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white text-slate-700"
          >
            <option value="ALL">Job Position: Semua</option>
            {jobPositions.map((jp) => (
              <option key={jp.id} value={String(jp.id)}>
                {jp.positionName}
              </option>
            ))}
          </select>

          <select
            value={levelFilter}
            onChange={(e) => {
              setLevelFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter Job Level"
            className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white text-slate-700"
          >
            <option value="ALL">Job Level: Semua</option>
            {jobLevels.map((jl) => (
              <option key={jl.id} value={String(jl.id)}>
                {jl.levelName}
              </option>
            ))}
          </select>

          <select
            value={placementFilter}
            onChange={(e) => {
              setPlacementFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter Placement"
            className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white text-slate-700"
          >
            <option value="ALL">Placement: Semua</option>
            {placements.map((pl) => (
              <option key={pl.id} value={String(pl.id)}>
                {pl.placementName}
              </option>
            ))}
          </select>

          <select
            value={companyFilter}
            onChange={(e) => {
              setCompanyFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter Company"
            className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-white text-slate-700 col-span-2 sm:col-span-1"
          >
            <option value="ALL">Company: Semua</option>
            {companies.map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.companyName}
              </option>
            ))}
          </select>
        </div>

        {/* Bulk Selection Bar */}
        {selectedIds.size > 0 && (
          <div className="rounded-xl border border-blue-200 bg-blue-50/80 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-blue-900">
              {selectedIds.size} pengguna dipilih
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void handleBulkStatus(true)}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-60"
              >
                {bulkBusy ? <ActionLoading inline tone="dark" label="Memproses..." /> : "Aktifkan Terpilih"}
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void handleBulkStatus(false)}
                className="px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-60"
              >
                Nonaktifkan Terpilih
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void handleBulkDelete()}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-60"
              >
                Hapus Terpilih
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700"
              >
                Batal Pilih
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Data Table: Strictly Identity & Profile Oriented (No Training Matrix Columns) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="py-3 px-3 w-10">
                  <input
                    type="checkbox"
                    aria-label="Pilih semua pengguna di halaman ini"
                    checked={
                      paginatedUsers.some(isRowSelectable) &&
                      paginatedUsers.filter(isRowSelectable).every((u) => selectedIds.has(u.id))
                    }
                    onChange={toggleSelectPage}
                    className="rounded border-slate-300 text-blue-600"
                  />
                </th>
                <th className="py-3 px-3 w-12">No</th>
                <th className="py-3 px-3">NIK</th>
                <th className="py-3 px-3">Nama Lengkap</th>
                <th className="py-3 px-3">Username</th>
                <th className="py-3 px-3">Gender</th>
                <th className="py-3 px-3">Job Position</th>
                <th className="py-3 px-3">Job Level</th>
                <th className="py-3 px-3">Placement</th>
                <th className="py-3 px-3">Company</th>
                <th className="py-3 px-3">Status &amp; Aktivitas</th>
                <th className="py-3 px-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedUsers.length === 0 ? (
                <tr>
                  <td colSpan={12} className="py-12 px-4 text-center text-slate-500">
                    Tidak ada pengguna yang sesuai dengan filter pencarian saat ini.
                  </td>
                </tr>
              ) : (
                paginatedUsers.map((u, i) => {
                  const rowNum = (safePage - 1) * pageSize + i + 1;
                  const genderLabel =
                    u.gender === "Male"
                      ? "Laki-laki"
                      : u.gender === "Female"
                        ? "Perempuan"
                        : null;
                  const posName = u.jobPositionId && u.jobPositionId > 0 ? getPositionName(u.jobPositionId) : null;
                  const lvlName = u.jobLevelId && u.jobLevelId > 0 ? getLevelName(u.jobLevelId) : null;
                  const plName = u.placementId && u.placementId > 0 ? getPlacementName(u.placementId) : null;
                  const coName = u.companyId && u.companyId > 0 ? getCompanyName(u.companyId) : null;
                  const selectable = isRowSelectable(u);
                  const canEditRow = u.role !== "kepala_admin" || canManageKepala;

                  return (
                    <tr key={u.id} className="hover:bg-slate-50/70 transition align-top">
                      <td className="py-3 px-3">
                        <input
                          type="checkbox"
                          disabled={!selectable}
                          checked={selectedIds.has(u.id)}
                          onChange={() => toggleSelectRow(u.id)}
                          aria-label={`Pilih ${u.fullName}`}
                          className="rounded border-slate-300 text-blue-600 disabled:opacity-40"
                        />
                      </td>
                      <td className="py-3 px-3 text-slate-500 tabular-nums">{rowNum}</td>
                      <td className="py-3 px-3 font-mono whitespace-nowrap">
                        {u.nikMasked ? (
                          <span className="inline-flex items-center gap-1 text-slate-800 font-medium">
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            {u.nikMasked}
                          </span>
                        ) : (
                          <span className="text-slate-400 italic font-sans">Belum Diisi</span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-slate-900">{u.fullName}</div>
                        <div className="text-[11px] text-slate-500">{u.email}</div>
                        <div className="mt-1">
                          <UserRoleBadge role={u.role} />
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-700 whitespace-nowrap">
                        {u.username ? `@${u.username}` : <span className="text-slate-400 italic font-sans">-</span>}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {genderLabel || <span className="text-slate-400 italic">Belum Diisi</span>}
                      </td>
                      <td className="py-3 px-3">
                        {posName ? (
                          <div>
                            <div className="font-medium text-slate-800">{posName}</div>
                            {u.division && (
                              <div className="text-[11px] text-slate-500">{u.division}</div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400 italic">Belum Diisi</span>
                        )}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {lvlName || <span className="text-slate-400 italic">Belum Diisi</span>}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {plName || <span className="text-slate-400 italic">Belum Diisi</span>}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {coName || <span className="text-slate-400 italic">Belum Diisi</span>}
                      </td>
                      <td className="py-3 px-3 space-y-1.5 whitespace-nowrap">
                        <div className="flex flex-wrap items-center gap-1">
                          <UserAccountStatusBadge isActive={u.isActive} accountStatus={u.accountStatus} />
                          <UserProfileStatusBadge user={u} />
                        </div>
                        <div className="text-[10px] text-slate-500">
                          Dibuat: {u.createdAt || "-"}
                          {u.lastLoginAt ? ` • Login: ${u.lastLoginAt}` : " • Belum pernah login"}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          <Link
                            href={`/users/${encodeURIComponent(u.id)}`}
                            onClick={() => dispatchNavigationStart(`/users/${encodeURIComponent(u.id)}`)}
                            title="Detail Pengguna"
                            className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 transition"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </Link>
                          {canEditRow && (
                            <>
                              <Link
                                href={`/users/${encodeURIComponent(u.id)}/edit`}
                                onClick={() =>
                                  dispatchNavigationStart(`/users/${encodeURIComponent(u.id)}/edit`)
                                }
                                title="Edit Pengguna"
                                className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-blue-50 hover:text-blue-700 text-slate-700 transition"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </Link>
                              <button
                                type="button"
                                disabled={busyUserId === u.id}
                                onClick={() => {
                                  setResetTarget(u);
                                  setResetPasswordVal("");
                                  setResetConfirmVal("");
                                  setResetError(null);
                                }}
                                title="Reset Kata Sandi"
                                className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-amber-50 hover:text-amber-700 text-slate-700 transition"
                              >
                                <KeyRound className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          {selectable && (
                            <>
                              <button
                                type="button"
                                disabled={busyUserId === u.id}
                                onClick={() => void handleToggleUserStatus(u)}
                                title={u.isActive ? "Nonaktifkan Akun" : "Aktifkan Akun"}
                                className={`p-1.5 rounded-lg border transition ${
                                  u.isActive
                                    ? "border-slate-200 bg-white hover:bg-amber-50 text-slate-600 hover:text-amber-700"
                                    : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                }`}
                              >
                                {busyUserId === u.id ? (
                                  <ActionLoading inline label="" />
                                ) : u.isActive ? (
                                  <Power className="w-3.5 h-3.5" />
                                ) : (
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                disabled={busyUserId === u.id}
                                onClick={() => void handleDeleteUser(u)}
                                title="Hapus Pengguna"
                                className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 text-slate-600 hover:text-rose-700 transition"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-600">
          <div className="flex items-center gap-2">
            <span>
              Menampilkan{" "}
              <strong className="text-slate-900">
                {filteredUsers.length === 0 ? 0 : (safePage - 1) * pageSize + 1}
              </strong>{" "}
              -{" "}
              <strong className="text-slate-900">
                {Math.min(safePage * pageSize, filteredUsers.length)}
              </strong>{" "}
              dari <strong className="text-slate-900">{filteredUsers.length}</strong> pengguna
            </span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              aria-label="Jumlah baris per halaman"
              className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs font-medium"
            >
              <option value={10}>10 / hal</option>
              <option value={25}>25 / hal</option>
              <option value={50}>50 / hal</option>
              <option value={100}>100 / hal</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 font-semibold disabled:opacity-40"
            >
              Sebelumnya
            </button>
            <span className="font-semibold text-slate-800">
              Hal {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 font-semibold disabled:opacity-40"
            >
              Berikutnya
            </button>
          </div>
        </div>
      </div>

      {/* Reset Password Dialog */}
      {resetTarget && (
        <ModalPortal closeOnEscape onClose={() => setResetTarget(null)}>
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Reset Kata Sandi Pengguna</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Atur ulang kata sandi untuk <strong>{resetTarget.fullName}</strong> (
                  {resetTarget.email}). Sesi login aktif pengguna akan dicabut.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {resetError && (
              <div className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-xs text-rose-700 font-medium">
                {resetError}
              </div>
            )}

            <form onSubmit={submitResetPassword} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Kata Sandi Baru (Min. 6 Karakter)
                </label>
                <input
                  type="password"
                  required
                  value={resetPasswordVal}
                  onChange={(e) => setResetPasswordVal(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Konfirmasi Kata Sandi Baru
                </label>
                <input
                  type="password"
                  required
                  value={resetConfirmVal}
                  onChange={(e) => setResetConfirmVal(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm outline-none focus:border-blue-600"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={resetSubmitting}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold disabled:opacity-60"
                >
                  {resetSubmitting ? (
                    <ActionLoading inline tone="dark" label="Menyimpan..." />
                  ) : (
                    "Simpan Kata Sandi Baru"
                  )}
                </button>
              </div>
            </form>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};
