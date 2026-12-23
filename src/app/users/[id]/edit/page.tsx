"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Briefcase,
  KeyRound,
  Save,
  ShieldAlert,
  User,
} from "lucide-react";
import {
  GenderType,
  ROLE_METADATA,
  UserRole,
  useLMS,
} from "@/context/LMSContext";
import { useFeedback } from "@/context/FeedbackContext";
import {
  ALLOWED_USER_ROLES,
  validateEmail,
  validateIndonesianWhatsApp,
  validateUsernameInput,
} from "@/lib/lms-validation";
import { ActionLoading, dispatchNavigationStart } from "@/components/loading";
import { SearchableSelect } from "@/components/repository/RepositoryModalForm";
import { UserPageBreadcrumb } from "@/components/users/UserStatusBadges";

export default function EditUserPage() {
  const params = useParams();
  const router = useRouter();
  const userId = decodeURIComponent(String(params?.id || ""));
  const {
    can,
    users,
    companies,
    placements,
    jobPositions,
    jobLevels,
    updateUserAccountDirect,
  } = useLMS();
  const { notify } = useFeedback();

  const canManageUsers = can("manage_users");
  const canManageKepala = can("manage_kepala_admin_users");

  const targetUser = useMemo(
    () => users.find((u) => u.id === userId) || null,
    [users, userId]
  );

  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [role, setRole] = useState<UserRole>("trainee");
  const [isActive, setIsActive] = useState(true);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  // Optional Master Data Employment Information
  const [gender, setGender] = useState<GenderType | "">("");
  const [companyId, setCompanyId] = useState<number>(0);
  const [placementId, setPlacementId] = useState<number>(0);
  const [jobPositionId, setJobPositionId] = useState<number>(0);
  const [jobLevelId, setJobLevelId] = useState<number>(0);
  const [division, setDivision] = useState("");

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!targetUser) return;
    setFullName(targetUser.fullName || "");
    setUsername(targetUser.username || "");
    setEmail(targetUser.email || "");
    setPhoneNumber(targetUser.phoneNumber || "");
    setRole(targetUser.role);
    setIsActive(Boolean(targetUser.isActive));
    setGender(
      targetUser.gender === "Male" || targetUser.gender === "Female"
        ? targetUser.gender
        : ""
    );
    setCompanyId(Number(targetUser.companyId || 0));
    setPlacementId(Number(targetUser.placementId || 0));
    setJobPositionId(Number(targetUser.jobPositionId || 0));
    setJobLevelId(Number(targetUser.jobLevelId || 0));
    setDivision(targetUser.division || "");
  }, [targetUser]);

  if (!canManageUsers) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-8 text-center space-y-3">
        <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
        <h1 className="text-lg font-bold text-slate-900">Akses Ditolak</h1>
      </div>
    );
  }

  if (!targetUser) {
    return (
      <div className="max-w-3xl mx-auto bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-4">
        <User className="w-10 h-10 text-slate-400 mx-auto" />
        <h1 className="text-lg font-bold text-slate-900">Pengguna Tidak Ditemukan</h1>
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

  const canChangeRole = canManageKepala;
  const blockedKepalaEdit = targetUser.role === "kepala_admin" && !canManageKepala;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const errs: Record<string, string> = {};

    if (fullName.trim().length < 2) {
      errs.fullName = "Nama lengkap minimal 2 karakter.";
    }
    if (username.trim()) {
      const uRes = validateUsernameInput(username);
      if (!uRes.ok || !uRes.data) {
        errs.username = uRes.error || "Username tidak valid.";
      } else if (
        users.some(
          (u) => u.id !== targetUser.id && (u.username || "").toLowerCase() === uRes.data
        )
      ) {
        errs.username = `Username "${uRes.data}" sudah digunakan.`;
      }
    }
    const emailRes = validateEmail(email);
    if (!emailRes.ok || !emailRes.data) {
      errs.email = emailRes.error || "Email tidak valid.";
    } else if (
      users.some((u) => u.id !== targetUser.id && u.email.toLowerCase() === emailRes.data)
    ) {
      errs.email = `Email "${emailRes.data}" sudah digunakan akun lain.`;
    }
    if (phoneNumber.trim()) {
      const waRes = validateIndonesianWhatsApp(phoneNumber, { required: false });
      if (!waRes.ok) {
        errs.phoneNumber = waRes.error || "Format nomor telepon tidak valid.";
      }
    }
    if (newPassword.trim()) {
      if (newPassword.trim().length < 6) {
        errs.newPassword = "Kata sandi baru minimal 6 karakter.";
      } else if (newPassword.trim() !== confirmPassword.trim()) {
        errs.confirmPassword = "Konfirmasi kata sandi baru tidak cocok.";
      }
    }

    if (Object.keys(errs).length > 0 || !emailRes.data) {
      setFieldErrors(errs);
      setFormError(Object.values(errs)[0]);
      return;
    }

    setFieldErrors({});
    setSaving(true);
    try {
      const res = await updateUserAccountDirect(targetUser.id, {
        fullName: fullName.trim(),
        username: username.trim() || undefined,
        email: emailRes.data,
        phoneNumber: phoneNumber.trim(),
        ...(canChangeRole ? { role } : {}),
        isActive,
        gender: gender ? gender : null,
        companyId,
        placementId,
        jobPositionId,
        jobLevelId,
        division: division.trim() || undefined,
        ...(newPassword.trim() ? { password: newPassword.trim() } : {}),
      });

      if (!res.ok) {
        setFormError(res.error || "Gagal menyimpan perubahan akun pengguna.");
        return;
      }

      notify({
        type: "success",
        title: "Akun Pengguna Diperbarui",
        message: `Perubahan profil & akun untuk ${fullName.trim()} berhasil disimpan.`,
        category: "Manajemen Pengguna",
      });

      const detailHref = `/users/${encodeURIComponent(targetUser.id)}`;
      dispatchNavigationStart(detailHref);
      router.push(detailHref);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-3">
        <UserPageBreadcrumb
          items={[
            { label: "Beranda", href: "/dashboard" },
            { label: "Manajemen Pengguna", href: "/users" },
            { label: targetUser.fullName, href: `/users/${encodeURIComponent(targetUser.id)}` },
            { label: "Edit Pengguna" },
          ]}
        />
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900">Edit Akun Pengguna</h1>
            <p className="text-xs text-slate-600 mt-0.5">
              Perbarui identitas, status aktif, role, serta data kepegawaian tanpa mencampur konfigurasi pelatihan.
            </p>
          </div>
          <Link
            href={`/users/${encodeURIComponent(targetUser.id)}`}
            onClick={() => dispatchNavigationStart(`/users/${encodeURIComponent(targetUser.id)}`)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Kembali ke Detail</span>
          </Link>
        </div>
      </div>

      {blockedKepalaEdit && (
        <div className="p-4 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-800 font-medium">
          Hanya Kepala Admin yang memiliki izin mengubah akun Kepala Admin.
        </div>
      )}

      {formError && (
        <div
          role="alert"
          className="p-4 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs sm:text-sm font-medium flex items-start gap-2.5"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
          <span>{formError}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <User className="w-4 h-4 text-blue-600" />
            <span>Identitas Akun &amp; Role</span>
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nama Lengkap <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                required
                disabled={blockedKepalaEdit}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm outline-none focus:border-blue-600 disabled:bg-slate-50"
              />
              {fieldErrors.fullName && (
                <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.fullName}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Username
              </label>
              <input
                type="text"
                disabled={blockedKepalaEdit}
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase())}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-mono outline-none focus:border-blue-600 disabled:bg-slate-50"
              />
              {fieldErrors.username && (
                <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.username}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Email <span className="text-rose-600">*</span>
              </label>
              <input
                type="email"
                required
                disabled={blockedKepalaEdit}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm outline-none focus:border-blue-600 disabled:bg-slate-50"
              />
              {fieldErrors.email && (
                <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.email}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nomor Telepon / WhatsApp
              </label>
              <input
                type="tel"
                disabled={blockedKepalaEdit}
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm outline-none focus:border-blue-600 disabled:bg-slate-50"
              />
              {fieldErrors.phoneNumber && (
                <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.phoneNumber}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Role Pengguna
              </label>
              <select
                disabled={!canChangeRole}
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm outline-none focus:border-blue-600 disabled:bg-slate-100"
              >
                {ALLOWED_USER_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_METADATA[r]?.label || r}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Status Akun
              </label>
              <select
                disabled={blockedKepalaEdit}
                value={isActive ? "Aktif" : "Nonaktif"}
                onChange={(e) => setIsActive(e.target.value === "Aktif")}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm outline-none focus:border-blue-600 disabled:bg-slate-100"
              >
                <option value="Aktif">Aktif</option>
                <option value="Nonaktif">Nonaktif</option>
              </select>
            </div>
          </div>
        </section>

        <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Briefcase className="w-4 h-4 text-emerald-600" />
            <span>Informasi Kepegawaian (Administrasi)</span>
          </h2>
          <p className="text-xs text-slate-500">
            Biarkan kosong bila masih menunggu pengguna melengkapinya saat login pertama.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Gender</label>
              <select
                disabled={blockedKepalaEdit}
                value={gender}
                onChange={(e) => setGender(e.target.value as GenderType | "")}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm outline-none focus:border-blue-600 disabled:bg-slate-100"
              >
                <option value="">Belum Diisi</option>
                <option value="Male">Laki-laki (Male)</option>
                <option value="Female">Perempuan (Female)</option>
              </select>
            </div>

            <div>
              <SearchableSelect
                label="Company"
                value={companyId ? String(companyId) : ""}
                placeholder="Belum Diisi / Pilih Perusahaan..."
                options={companies.map((c) => ({
                  value: String(c.id),
                  label: `${c.companyName} (${c.companyCode})`,
                }))}
                onChange={(v) => setCompanyId(Number(v) || 0)}
                disabled={blockedKepalaEdit}
              />
            </div>

            <div>
              <SearchableSelect
                label="Placement (System Operasi)"
                value={placementId ? String(placementId) : ""}
                placeholder="Belum Diisi / Pilih Placement..."
                options={placements.map((p) => ({
                  value: String(p.id),
                  label: `${p.placementName}${p.region ? ` — ${p.region}` : ""}`,
                }))}
                onChange={(v) => setPlacementId(Number(v) || 0)}
                disabled={blockedKepalaEdit}
              />
            </div>

            <div>
              <SearchableSelect
                label="Job Position"
                value={jobPositionId ? String(jobPositionId) : ""}
                placeholder="Belum Diisi / Pilih Jabatan..."
                options={jobPositions.map((jp) => ({
                  value: String(jp.id),
                  label: jp.positionName,
                  hint: jp.department,
                }))}
                onChange={(v) => setJobPositionId(Number(v) || 0)}
                disabled={blockedKepalaEdit}
              />
            </div>

            <div>
              <SearchableSelect
                label="Job Level"
                value={jobLevelId ? String(jobLevelId) : ""}
                placeholder="Belum Diisi / Pilih Job Level..."
                options={jobLevels.map((jl) => ({
                  value: String(jl.id),
                  label: jl.levelName,
                }))}
                onChange={(v) => setJobLevelId(Number(v) || 0)}
                disabled={blockedKepalaEdit}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Department / Divisi (Opsional)
              </label>
              <input
                type="text"
                disabled={blockedKepalaEdit}
                value={division}
                onChange={(e) => setDivision(e.target.value)}
                placeholder="Otomatis mengikuti Job Position bila kosong"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm outline-none focus:border-blue-600 disabled:bg-slate-50"
              />
            </div>
          </div>
        </section>

        <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-slate-600" />
            <span>Reset Kata Sandi (Opsional)</span>
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Kata Sandi Baru
              </label>
              <input
                type="password"
                disabled={blockedKepalaEdit}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Biarkan kosong jika tidak diubah"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm outline-none focus:border-blue-600 disabled:bg-slate-50"
              />
              {fieldErrors.newPassword && (
                <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.newPassword}</p>
              )}
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Konfirmasi Kata Sandi Baru
              </label>
              <input
                type="password"
                disabled={blockedKepalaEdit}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Ulangi kata sandi baru"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm outline-none focus:border-blue-600 disabled:bg-slate-50"
              />
              {fieldErrors.confirmPassword && (
                <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.confirmPassword}</p>
              )}
            </div>
          </div>
        </section>

        <div className="flex justify-end gap-2.5">
          <Link
            href={`/users/${encodeURIComponent(targetUser.id)}`}
            onClick={() => dispatchNavigationStart(`/users/${encodeURIComponent(targetUser.id)}`)}
            className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold"
          >
            Batal
          </Link>
          <button
            type="submit"
            disabled={saving || blockedKepalaEdit}
            className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold shadow-sm inline-flex items-center gap-2 disabled:opacity-60"
          >
            {saving ? (
              <ActionLoading inline tone="dark" label="Menyimpan..." />
            ) : (
              <>
                <Save className="w-4 h-4" />
                <span>Simpan Perubahan</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
