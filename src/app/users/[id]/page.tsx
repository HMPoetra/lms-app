"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  Activity,
  ArrowLeft,
  BookOpen,
  Briefcase,
  CheckCircle2,
  Edit3,
  KeyRound,
  Lock,
  Mail,
  Phone,
  Power,
  ShieldAlert,
  ShieldCheck,
  User,
} from "lucide-react";
import {
  ROLE_METADATA,
  useLMS,
} from "@/context/LMSContext";
import { ROLE_PERMISSIONS } from "@/lib/lms-rbac";
import { useFeedback } from "@/context/FeedbackContext";
import { formatSafeAuditJson } from "@/lib/lms-repository";
import { getAvatarGradient, getInitials } from "@/lib/meeting-types";
import { ActionLoading, dispatchNavigationStart } from "@/components/loading";
import {
  isUserProfileComplete,
  UserAccountStatusBadge,
  UserPageBreadcrumb,
  UserProfileStatusBadge,
  UserRoleBadge,
} from "@/components/users/UserStatusBadges";

type DetailTab =
  | "overview"
  | "account"
  | "permissions"
  | "employment"
  | "activity"
  | "learning";

export default function UserDetailPage() {
  const params = useParams();
  const userId = decodeURIComponent(String(params?.id || ""));
  const {
    currentUser,
    can,
    users,
    auditLogs,
    enrollments,
    learningAssignments,
    getCompanyName,
    getPlacementName,
    getPositionName,
    getLevelName,
    getUserDivision,
    getModuleTitle,
    toggleUserStatusDirect,
    anonymizeUserPdp,
  } = useLMS();
  const { notify, confirm } = useFeedback();

  const [activeTab, setActiveTab] = useState<DetailTab>("overview");
  const [revealedNik, setRevealedNik] = useState<string | null>(null);
  const [nikLoading, setNikLoading] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const [pdpBusy, setPdpBusy] = useState(false);

  const canManageUsers = can("manage_users");
  const canViewFullNik = can("view_full_nik");
  const canManageKepala = can("manage_kepala_admin_users");
  const canPdpErase = can("manage_pdp_privacy");

  const targetUser = useMemo(
    () => users.find((u) => u.id === userId) || null,
    [users, userId]
  );

  const userActivityLogs = useMemo(() => {
    if (!targetUser) return [];
    return auditLogs
      .filter((l) => l.entityId === targetUser.id || l.userId === targetUser.id)
      .slice(0, 40);
  }, [auditLogs, targetUser]);

  const userEnrollments = useMemo(() => {
    if (!targetUser) return [];
    return enrollments.filter((e) => e.traineeId === targetUser.id);
  }, [enrollments, targetUser]);

  const userAssignments = useMemo(() => {
    if (!targetUser) return [];
    return learningAssignments.filter((a) => a.userId === targetUser.id);
  }, [learningAssignments, targetUser]);

  if (!canManageUsers) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-3">
        <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
        <h1 className="text-lg font-bold text-slate-900">Akses Detail Pengguna Terbatas</h1>
        <p className="text-xs text-slate-600">
          Hanya Admin Operasional dan Kepala Admin yang diizinkan mengakses halaman detail akun pengguna.
        </p>
      </div>
    );
  }

  if (!targetUser) {
    return (
      <div className="max-w-3xl mx-auto bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-4">
        <User className="w-10 h-10 text-slate-400 mx-auto" />
        <h1 className="text-lg font-bold text-slate-900">Pengguna Tidak Ditemukan</h1>
        <p className="text-xs text-slate-500">ID akun ({userId}) tidak tersedia atau telah dihapus.</p>
        <Link
          href="/users"
          onClick={() => dispatchNavigationStart("/users")}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Kembali ke Daftar Pengguna</span>
        </Link>
      </div>
    );
  }

  const canModifyTarget =
    targetUser.role !== "kepala_admin" || canManageKepala;
  const isSelf = targetUser.id === currentUser.id;
  const profileComplete = isUserProfileComplete(targetUser);
  const rolePermissions = ROLE_PERMISSIONS[targetUser.role] || [];
  const genderLabel =
    targetUser.gender === "Male"
      ? "Laki-laki (Male)"
      : targetUser.gender === "Female"
        ? "Perempuan (Female)"
        : "Belum Diisi";

  const handleToggleNik = async () => {
    if (revealedNik) {
      setRevealedNik(null);
      return;
    }
    setNikLoading(true);
    try {
      const res = await fetch(
        `/api/profile/nik?userId=${encodeURIComponent(targetUser.id)}`,
        { credentials: "same-origin" }
      );
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        fullNik?: string;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.fullNik) {
        notify({
          type: "error",
          title: "Gagal Membaca NIK",
          message: json.error || "NIK belum diisi atau akses ditolak.",
          category: "Keamanan PII",
        });
        return;
      }
      setRevealedNik(json.fullNik);
    } finally {
      setNikLoading(false);
    }
  };

  const handleToggleActive = async () => {
    const label = targetUser.isActive ? "Nonaktifkan" : "Aktifkan";
    const ok = await confirm({
      title: `${label} Akun ${targetUser.fullName}?`,
      message: targetUser.isActive
        ? "Pengguna tidak akan bisa masuk ke LMS dan sesi aktifnya diinvalidasi."
        : "Pengguna akan diaktifkan kembali dan dapat masuk sesuai role.",
      confirmLabel: label,
      cancelLabel: "Batal",
      variant: targetUser.isActive ? "warning" : "default",
    });
    if (!ok) return;
    setStatusBusy(true);
    try {
      const res = await toggleUserStatusDirect(targetUser.id);
      if (!res.ok) {
        notify({
          type: "error",
          title: "Gagal Mengubah Status",
          message: res.error || "Operasi gagal.",
          category: "Manajemen Pengguna",
        });
        return;
      }
      notify({
        type: "success",
        title: "Status Diperbarui",
        message: `Akun berhasil di-${label.toLowerCase()}.`,
        category: "Manajemen Pengguna",
      });
    } finally {
      setStatusBusy(false);
    }
  };

  const handlePdpAnonymize = async () => {
    const ok = await confirm({
      title: `Anonimkan Data Pribadi ${targetUser.fullName}?`,
      message:
        "Sesuai UU PDP No. 27/2022, seluruh identitas sensitif (Nama, Email, NIK, Telepon, Foto, Google Link) akan dianonimkan permanen dan akun disuspensi.",
      confirmLabel: "Anonimkan Permanen",
      cancelLabel: "Batal",
      variant: "danger",
    });
    if (!ok) return;
    setPdpBusy(true);
    try {
      const res = await anonymizeUserPdp(targetUser.id);
      if (!res.ok) {
        notify({
          type: "error",
          title: "Gagal Anonimisasi UU PDP",
          message: res.error || "Operasi ditolak.",
          category: "UU PDP",
        });
        return;
      }
      notify({
        type: "success",
        title: "Anonimisasi UU PDP Selesai",
        message: "Data pribadi sensitif telah dihapus/dianonimkan.",
        category: "UU PDP",
      });
    } finally {
      setPdpBusy(false);
    }
  };

  const tabs: Array<{ id: DetailTab; label: string }> = [
    { id: "overview", label: "Overview" },
    { id: "account", label: "Account Information" },
    { id: "permissions", label: "Role & Permission" },
    { id: "employment", label: "Employment Information" },
    { id: "activity", label: `Account Activity (${userActivityLogs.length})` },
    { id: "learning", label: `Learning Overview (${userEnrollments.length})` },
  ];

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Header Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-5">
        <UserPageBreadcrumb
          items={[
            { label: "Beranda", href: "/dashboard" },
            { label: "Manajemen Pengguna", href: "/users" },
            { label: targetUser.fullName },
          ]}
        />

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            {targetUser.profilePhotoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={targetUser.profilePhotoUrl}
                alt={targetUser.fullName}
                className="w-16 h-16 rounded-2xl object-cover border border-slate-200 shrink-0"
              />
            ) : (
              <div
                className={`w-16 h-16 rounded-2xl bg-gradient-to-br ${getAvatarGradient(
                  targetUser.id
                )} text-white font-bold text-lg flex items-center justify-center shrink-0`}
              >
                {getInitials(targetUser.fullName)}
              </div>
            )}

            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold text-slate-900 truncate">
                  {targetUser.fullName}
                </h1>
                <UserRoleBadge role={targetUser.role} />
                <UserAccountStatusBadge
                  isActive={targetUser.isActive}
                  accountStatus={targetUser.accountStatus}
                />
                <UserProfileStatusBadge user={targetUser} />
              </div>
              <p className="text-xs text-slate-500">
                {targetUser.username ? `@${targetUser.username} • ` : ""}
                {targetUser.email} • ID: <span className="font-mono">{targetUser.id}</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Link
              href="/users"
              onClick={() => dispatchNavigationStart("/users")}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Daftar Pengguna</span>
            </Link>
            {canModifyTarget && (
              <Link
                href={`/users/${encodeURIComponent(targetUser.id)}/edit`}
                onClick={() =>
                  dispatchNavigationStart(`/users/${encodeURIComponent(targetUser.id)}/edit`)
                }
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Edit Pengguna</span>
              </Link>
            )}
            {canModifyTarget && !isSelf && (
              <button
                type="button"
                disabled={statusBusy}
                onClick={() => void handleToggleActive()}
                className={`px-3.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 ${
                  targetUser.isActive
                    ? "border-slate-200 bg-white hover:bg-amber-50 text-slate-700"
                    : "border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700"
                }`}
              >
                {statusBusy ? (
                  <ActionLoading inline label="Memproses..." />
                ) : (
                  <>
                    <Power className="w-3.5 h-3.5" />
                    <span>{targetUser.isActive ? "Nonaktifkan" : "Aktifkan"}</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Tab Bar */}
        <div className="flex items-center gap-1.5 overflow-x-auto pt-2 border-t border-slate-100">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
                activeTab === tab.id
                  ? "bg-slate-900 text-white"
                  : "bg-slate-50 text-slate-600 hover:bg-slate-100"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Tab Content */}
      {activeTab === "overview" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <User className="w-4 h-4 text-blue-600" />
              <span>Personal Information</span>
            </h2>
            <dl className="space-y-3 text-xs">
              <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                <dt className="text-slate-500">NIK</dt>
                <dd className="font-mono font-semibold text-slate-900 text-right">
                  {revealedNik || targetUser.nikMasked || (
                    <span className="font-sans italic text-slate-400 font-normal">Belum Diisi</span>
                  )}
                </dd>
              </div>
              <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                <dt className="text-slate-500">Nama Lengkap</dt>
                <dd className="font-semibold text-slate-900 text-right">{targetUser.fullName}</dd>
              </div>
              <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                <dt className="text-slate-500">Username</dt>
                <dd className="font-mono text-slate-800 text-right">
                  {targetUser.username ? `@${targetUser.username}` : "-"}
                </dd>
              </div>
              <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                <dt className="text-slate-500">Gender</dt>
                <dd className="text-slate-800 text-right">{genderLabel}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Nomor Telepon</dt>
                <dd className="text-slate-800 text-right">
                  {targetUser.phoneNumber || (
                    <span className="italic text-slate-400">Belum Diisi</span>
                  )}
                </dd>
              </div>
            </dl>

            {targetUser.nikMasked && canViewFullNik && (
              <button
                type="button"
                disabled={nikLoading}
                onClick={() => void handleToggleNik()}
                className="px-3.5 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5"
              >
                {nikLoading ? (
                  <ActionLoading inline label="Mendekripsi..." />
                ) : (
                  <>
                    <Lock className="w-3.5 h-3.5" />
                    <span>{revealedNik ? "Sembunyikan NIK Lengkap" : "Lihat NIK Lengkap (Audited)"}</span>
                  </>
                )}
              </button>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-emerald-600" />
              <span>Employment &amp; Account Summary</span>
            </h2>
            <dl className="space-y-3 text-xs">
              <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                <dt className="text-slate-500">Company</dt>
                <dd className="font-semibold text-slate-900 text-right">
                  {getCompanyName(targetUser.companyId)}
                </dd>
              </div>
              <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                <dt className="text-slate-500">Placement (System Operasi)</dt>
                <dd className="font-semibold text-slate-900 text-right">
                  {getPlacementName(targetUser.placementId)}
                </dd>
              </div>
              <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                <dt className="text-slate-500">Job Position</dt>
                <dd className="font-semibold text-slate-900 text-right">
                  {getPositionName(targetUser.jobPositionId)}
                </dd>
              </div>
              <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                <dt className="text-slate-500">Job Level</dt>
                <dd className="font-semibold text-slate-900 text-right">
                  {getLevelName(targetUser.jobLevelId)}
                </dd>
              </div>
              <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                <dt className="text-slate-500">Status Profil</dt>
                <dd className="text-right">
                  <UserProfileStatusBadge user={targetUser} />
                </dd>
              </div>
              <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
                <dt className="text-slate-500">Tanggal Dibuat</dt>
                <dd className="text-slate-800 text-right">{targetUser.createdAt || "-"}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Last Login</dt>
                <dd className="text-slate-800 text-right">
                  {targetUser.lastLoginAt || "Belum pernah login"}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      )}

      {activeTab === "account" && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-5">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-blue-600" />
            <span>Informasi Akun &amp; Autentikasi</span>
          </h2>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <dt className="text-slate-500 flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5" /> Email Login
              </dt>
              <dd className="font-mono font-semibold text-slate-900 mt-1">{targetUser.email}</dd>
              <div className="text-[11px] text-slate-500 mt-1">
                {targetUser.emailVerifiedAt
                  ? `Terverifikasi (${targetUser.emailVerifiedAt})`
                  : "Menunggu verifikasi email"}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <dt className="text-slate-500 flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5" /> Username &amp; Kontak
              </dt>
              <dd className="font-mono font-semibold text-slate-900 mt-1">
                {targetUser.username || "-"}
              </dd>
              <div className="text-[11px] text-slate-500 mt-1">
                WA: {targetUser.phoneNumber || "Belum Diisi"}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <dt className="text-slate-500">Status Onboarding &amp; UU PDP</dt>
              <dd className="font-semibold text-slate-900 mt-1">
                {targetUser.accountStatus || (profileComplete ? "Active" : "Pending Profile Completion")}
              </dd>
              <div className="text-[11px] text-slate-500 mt-1">
                {targetUser.pdpConsentAt
                  ? `Persetujuan UU PDP: ${targetUser.pdpConsentAt}`
                  : "Belum menyetujui UU PDP (menunggu onboarding)"}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <dt className="text-slate-500">Integrasi Google OAuth &amp; Sandi</dt>
              <dd className="font-semibold text-slate-900 mt-1">
                {targetUser.googleConnected
                  ? `Tertaut: ${targetUser.googleEmail}`
                  : "Belum terhubung ke Google"}
              </dd>
              <div className="text-[11px] text-slate-500 mt-1">
                Sandi Lokal: {targetUser.hasLocalPassword !== false ? "Aktif (Argon2id Hash)" : "Tidak aktif"}
              </div>
            </div>
          </dl>

          {canPdpErase && !isSelf && !targetUser.anonymizedAt && canModifyTarget && (
            <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
              <p className="text-xs text-slate-500">
                Anonimisasi UU PDP akan menghapus PII sensitif secara permanen sesuai UU No. 27 Tahun 2022.
              </p>
              <button
                type="button"
                disabled={pdpBusy}
                onClick={() => void handlePdpAnonymize()}
                className="px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold shrink-0"
              >
                {pdpBusy ? <ActionLoading inline label="Memproses..." /> : "Anonimkan Data (UU PDP)"}
              </button>
            </div>
          )}
        </div>
      )}

      {activeTab === "permissions" && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-blue-600" />
                <span>Role &amp; Matriks Permission Efektif</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {ROLE_METADATA[targetUser.role]?.summary}
              </p>
            </div>
            <UserRoleBadge role={targetUser.role} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
            {rolePermissions.map((perm) => (
              <div
                key={perm}
                className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-mono text-[11px] text-slate-700 flex items-center gap-2"
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>{perm}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === "employment" && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4">
          <h2 className="text-sm font-bold text-slate-900">Informasi Kepegawaian &amp; Organisasi</h2>
          {!profileComplete && (
            <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-800">
              Profil kepegawaian belum lengkap (`Incomplete`). Pengguna akan diminta mengisi field ini saat login pertama di{" "}
              <code className="font-mono">/profile/complete</code>.
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
              <div className="text-slate-500">Company (Perusahaan)</div>
              <div className="font-bold text-slate-900 mt-1">{getCompanyName(targetUser.companyId)}</div>
            </div>
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
              <div className="text-slate-500">Placement (System Operasi)</div>
              <div className="font-bold text-slate-900 mt-1">{getPlacementName(targetUser.placementId)}</div>
            </div>
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
              <div className="text-slate-500">Job Position (Jabatan)</div>
              <div className="font-bold text-slate-900 mt-1">{getPositionName(targetUser.jobPositionId)}</div>
            </div>
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
              <div className="text-slate-500">Department / Divisi</div>
              <div className="font-bold text-slate-900 mt-1">{getUserDivision(targetUser)}</div>
            </div>
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 sm:col-span-2">
              <div className="text-slate-500">Job Level (Level Jabatan)</div>
              <div className="font-bold text-slate-900 mt-1">{getLevelName(targetUser.jobLevelId)}</div>
            </div>
          </div>
        </div>
      )}

      {activeTab === "activity" && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Activity className="w-4 h-4 text-blue-600" />
            <span>Riwayat Aktivitas &amp; Audit Akun</span>
          </h2>
          {userActivityLogs.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              Belum ada aktivitas audit yang tercatat untuk akun ini.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {userActivityLogs.map((log) => (
                <div key={log.id} className="py-3 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{log.actionType}</span>
                    <span className="text-[11px] text-slate-500 font-mono">{log.createdAt}</span>
                  </div>
                  <div className="text-[11px] text-slate-600">
                    Oleh: <strong>{log.userName}</strong> ({log.userRole}) • Tabel: {log.targetTable}
                  </div>
                  <pre className="text-[10px] bg-slate-50 border border-slate-200 rounded-lg p-2 overflow-x-auto text-slate-600">
                    {formatSafeAuditJson(log.newValues)}
                  </pre>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === "learning" && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-blue-600" />
                <span>Ringkasan Pelatihan (Dari Modul Training Management)</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Data ini diambil secara relasional dari Training Management dan terpisah dari identitas akun inti.
              </p>
            </div>
            <Link
              href={`/users-data?search=${encodeURIComponent(targetUser.fullName)}`}
              onClick={() =>
                dispatchNavigationStart(`/users-data?search=${encodeURIComponent(targetUser.fullName)}`)
              }
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 shrink-0"
            >
              Kelola di Peserta Training
            </Link>
          </div>

          {userEnrollments.length === 0 && userAssignments.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              Pengguna belum terdaftar atau belum memiliki penugasan program pelatihan.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <th className="py-2.5 px-3">Modul Pelatihan</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Nilai Akhir</th>
                    <th className="py-2.5 px-3">Tanggal Daftar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {userEnrollments.map((enr) => (
                    <tr key={enr.id}>
                      <td className="py-2.5 px-3 font-medium text-slate-900">
                        {getModuleTitle(enr.moduleId)}
                      </td>
                      <td className="py-2.5 px-3">{enr.status}</td>
                      <td className="py-2.5 px-3 font-semibold tabular-nums">{enr.finalGrade}</td>
                      <td className="py-2.5 px-3 text-slate-500">{enr.enrolledAt}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
