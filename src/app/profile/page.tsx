"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Briefcase,
  Building2,
  CalendarDays,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Languages,
  Layers,
  LogOut,
  Mail,
  MapPin,
  Phone,
  RotateCcw,
  Save,
  User,
  UserCheck,
} from "lucide-react";
import {
  GenderType,
  ROLE_METADATA,
  useLMS,
} from "@/context/LMSContext";
import { useFeedback } from "@/context/FeedbackContext";
import { useLanguage } from "@/context/LanguageContext";
import { validateProfileUpdateInput } from "@/lib/lms-validation";
import { getAvatarGradient, getInitials } from "@/lib/meeting-types";

type ProfileTab = "personal" | "security" | "language";

export default function PersonalProfileSettingsPage() {
  const router = useRouter();
  const {
    currentUser,
    companies,
    placements,
    jobPositions,
    jobLevels,
    updateOwnProfile,
    logout,
    getCompanyName,
    getPlacementName,
    getPositionName,
    getPositionDepartment,
    getLevelName,
    getUserDivision,
  } = useLMS();
  const { notify, confirm } = useFeedback();
  const { language, setLanguage, t, tr } = useLanguage();

  const [activeTab, setActiveTab] = useState<ProfileTab>("personal");

  // Personal & Organization form state
  const [fullName, setFullName] = useState(currentUser?.fullName || "");
  const [phoneNumber, setPhoneNumber] = useState(currentUser?.phoneNumber || "");
  const [gender, setGender] = useState<GenderType>(currentUser?.gender || "Male");
  const [companyId, setCompanyId] = useState<number>(currentUser?.companyId || 1);
  const [placementId, setPlacementId] = useState<number>(currentUser?.placementId || 1);
  const [jobPositionId, setJobPositionId] = useState<number>(
    currentUser?.jobPositionId || 1
  );
  const [jobLevelId, setJobLevelId] = useState<number>(currentUser?.jobLevelId || 1);
  const [division, setDivision] = useState<string>(currentUser?.division || "");
  const [profilePhotoUrl, setProfilePhotoUrl] = useState<string>(currentUser?.profilePhotoUrl || "");
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSaved, setProfileSaved] = useState(false);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [photoBroken, setPhotoBroken] = useState(false);

  // Security / Password form state
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSaved, setPasswordSaved] = useState(false);

  useEffect(() => {
    if (!currentUser) return;
    setFullName(currentUser.fullName || "");
    setPhoneNumber(currentUser.phoneNumber || "");
    setGender(currentUser.gender || "Male");
    setCompanyId(currentUser.companyId || companies[0]?.id || 1);
    setPlacementId(currentUser.placementId || placements[0]?.id || 1);
    setJobPositionId(currentUser.jobPositionId || jobPositions[0]?.id || 1);
    setJobLevelId(currentUser.jobLevelId || jobLevels[0]?.id || 1);
    setDivision(currentUser.division || "");
    const localPhoto = typeof window !== "undefined" ? window.localStorage.getItem(`lms.profile.photo.${currentUser.id}`) || "" : "";
    setProfilePhotoUrl(currentUser.profilePhotoUrl || localPhoto || "");
  }, [currentUser, companies, placements, jobPositions, jobLevels]);

  const roleMeta =
    ROLE_METADATA[currentUser?.role || "trainee"] || ROLE_METADATA.trainee;

  const divisionSuggestions = useMemo(() => {
    const set = new Set<string>([
      "Network Operations",
      "Engineering & FTTH",
      "Training Center",
      "Customer Service",
      "Sales & Marketing",
      "IT & Systems",
      "HR & General Affairs",
      "Finance & Admin",
      "Quality Assurance",
    ]);
    jobPositions.forEach((jp) => {
      if (jp.department?.trim()) set.add(jp.department.trim());
    });
    if (currentUser?.division?.trim()) set.add(currentUser.division.trim());
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [jobPositions, currentUser?.division]);

  const resolvedPreviewDivision =
    division.trim() || getPositionDepartment(jobPositionId);

  const passwordStrength = useMemo(() => {
    const pw = newPassword;
    if (!pw) return { score: 0, label: "", barClass: "bg-slate-200 w-0" };
    let score = 0;
    if (pw.length >= 6) score += 1;
    if (pw.length >= 10) score += 1;
    if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
    if (/\d/.test(pw)) score += 1;
    if (/[^A-Za-z0-9]/.test(pw)) score += 1;

    if (score <= 2) {
      return {
        score,
        label: tr("Lemah", "Weak"),
        barClass: "bg-rose-500 w-1/3",
      };
    }
    if (score <= 3) {
      return {
        score,
        label: tr("Cukup Kuat", "Moderate"),
        barClass: "bg-amber-500 w-2/3",
      };
    }
    return {
      score,
      label: tr("Kuat", "Strong"),
      barClass: "bg-emerald-500 w-full",
    };
  }, [newPassword, tr]);

  const handleResetProfile = () => {
    if (!currentUser) return;
    setFullName(currentUser.fullName || "");
    setPhoneNumber(currentUser.phoneNumber || "");
    setGender(currentUser.gender || "Male");
    setCompanyId(currentUser.companyId || 1);
    setPlacementId(currentUser.placementId || 1);
    setJobPositionId(currentUser.jobPositionId || 1);
    setJobLevelId(currentUser.jobLevelId || 1);
    setDivision(currentUser.division || "");
    setProfileError(null);
    setProfileSaved(false);
  };

    const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    setProfileSaved(false);

    const validated = validateProfileUpdateInput({
      fullName,
      phoneNumber,
      division,
    });
    if (!validated.ok || !validated.data) {
      setProfileError(validated.error || tr("Input profil tidak valid.", "Invalid profile input."));
      return;
    }

    const res = updateOwnProfile({
      fullName: validated.data.fullName,
      phoneNumber: validated.data.phoneNumber,
      gender,
      companyId,
      placementId,
      jobPositionId,
      jobLevelId,
      division: validated.data.division ?? "",
      profilePhotoUrl: profilePhotoUrl || "",
    });
    if (!res.ok) {
      setProfileError(res.error || tr("Gagal memperbarui profil.", "Failed to update profile."));
      return;
    }
        try {
      if (currentUser) {
        const photoKey = `lms.profile.photo.${currentUser.id}`; if (profilePhotoUrl) window.localStorage.setItem(photoKey, profilePhotoUrl);
        else window.localStorage.removeItem(photoKey);
      }
    } catch {}

    setProfileSaved(true);
    notify({
      type: "success",
      title: t("profile.savedToastTitle"),
      message: `${validated.data.fullName} • ${getLevelName(jobLevelId)} • ${resolvedPreviewDivision}`,
      category: "Profil",
    });
  };

  const handleSavePassword = (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSaved(false);

    if (newPassword.trim().length < 6) {
      setPasswordError(t("profile.passwordTooShort"));
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError(t("profile.passwordMismatch"));
      return;
    }

    const res = updateOwnProfile({
      fullName: currentUser.fullName,
      phoneNumber: currentUser.phoneNumber,
      gender: currentUser.gender,
      password: newPassword.trim(),
    });
    if (!res.ok) {
      setPasswordError(res.error || tr("Gagal memperbarui kata sandi.", "Failed to update password."));
      return;
    }

    setNewPassword("");
    setConfirmPassword("");
    setPasswordSaved(true);
    notify({
      type: "success",
      title: t("profile.securityTitle"),
      message: t("profile.passwordUpdated"),
      category: "Keamanan",
    });
  };

  const handleLogout = async () => {
    const ok = await confirm({
      title: tr("Akhiri Sesi Operasional?", "End Active Session?"),
      message: tr(
        "Anda akan keluar dari portal LMS dan cookie sesi aman akan dihapus.",
        "You will be signed out of the LMS portal and your secure session cookie will be cleared."
      ),
      confirmLabel: tr("Keluar Sekarang", "Sign Out Now"),
      cancelLabel: t("common.cancel"),
      variant: "warning",
    });
    if (!ok) return;
    await logout();
    router.push("/login");
  };

  const sortedLevels = useMemo(
    () => [...jobLevels].sort((a, b) => a.levelRank - b.levelRank),
    [jobLevels]
  );

  const initials = getInitials(fullName || currentUser?.fullName || "U");
  const avatarGradient = getAvatarGradient(currentUser?.id || currentUser?.email || "user");
  const effectivePhotoUrl = (profilePhotoUrl || currentUser?.profilePhotoUrl || "").trim();

  const handleProfilePhotoUpload = async (file: File) => {
    if (!currentUser) return;
    setProfileError(null);
    if (!file.type.startsWith("image/")) {
      setProfileError(tr("File foto harus berupa gambar.", "Photo file must be an image."));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setProfileError(tr("Ukuran foto maksimal 5 MB.", "Maximum photo size is 5 MB."));
      return;
    }
    setPhotoUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("purpose", "profile_photo");
      const res = await fetch("/api/materials/upload", { method: "POST", body: fd, credentials: "include" });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; url?: string; error?: string };
      if (!res.ok || !json.ok || !json.url) {
        throw new Error(json.error || tr("Gagal mengunggah foto profil.", "Failed to upload profile photo."));
      }
      const url = json.url;
      setProfilePhotoUrl(url);
      try { window.localStorage.setItem(`lms.profile.photo.${currentUser.id}`, url); } catch {}
      const save = updateOwnProfile({ profilePhotoUrl: url });
      if (!save.ok) {
        // Keep local preview even if server profile field is not available yet.
        notify({
          type: "warning",
          title: tr("Foto Disimpan Lokal", "Photo Saved Locally"),
          message: tr(
            "Foto berhasil diunggah, tapi belum tersimpan ke profil server (kemungkinan kolom foto profil belum ada di database). Foto tetap tampil di perangkat ini.",
            "Photo uploaded, but could not be saved to server profile (profile photo column may be missing). It will still show on this device."
          ),
          category: "Profil",
        });
      } else {
        notify({
          type: "success",
          title: tr("Foto Profil Diperbarui", "Profile Photo Updated"),
          message: tr("Foto profil berhasil disimpan.", "Profile photo saved successfully."),
          category: "Profil",
        });
      }
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : tr("Gagal mengunggah foto profil.", "Failed to upload profile photo."));
      notify({
        type: "error",
        title: tr("Upload Foto Gagal", "Photo Upload Failed"),
        message: err instanceof Error ? err.message : tr("Gagal mengunggah foto profil.", "Failed to upload profile photo."),
        category: "Profil",
      });
    } finally {
      setPhotoUploading(false);
    }
  };

  const handleRemoveProfilePhoto = () => {
    if (!currentUser) return;
    setProfilePhotoUrl("");
    try { window.localStorage.removeItem(`lms.profile.photo.${currentUser.id}`); } catch {}
    const res = updateOwnProfile({ profilePhotoUrl: "" });
    notify({
      type: res.ok ? "success" : "warning",
      title: tr("Foto Profil", "Profile Photo"),
      message: res.ok
        ? tr("Foto profil dihapus.", "Profile photo removed.")
        : tr("Foto dihapus dari tampilan lokal. Simpan profil untuk sinkronisasi server bila tersedia.", "Photo removed locally. Save profile to sync server if available."),
      category: "Profil",
    });
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Hero Summary Card */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-5 sm:p-7 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="flex items-start sm:items-center gap-4 min-w-0">
            <div className="relative shrink-0">
              <div
                className={`w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-gradient-to-br ${avatarGradient} text-white font-bold text-xl sm:text-2xl flex items-center justify-center overflow-hidden shadow-md border border-white/60`}
                title={tr("Foto profil", "Profile photo")}
              >
                {effectivePhotoUrl && !photoBroken ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={effectivePhotoUrl}
                    alt={tr("Foto profil", "Profile photo")}
                    className="w-full h-full object-cover"
                    onError={() => setPhotoBroken(true)}
                    onLoad={() => setPhotoBroken(false)}
                  />
                ) : (
                  <span>{initials}</span>
                )}
              </div>
            </div>
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                  <UserCheck className="w-3 h-3" />
                  <span>{tr(roleMeta.label)}</span>
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                    currentUser?.isActive !== false
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : "bg-slate-100 text-slate-600 border-slate-200"
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      currentUser?.isActive !== false ? "bg-emerald-500" : "bg-slate-400"
                    }`}
                  />
                  {currentUser?.isActive !== false
                    ? t("profile.statusActive")
                    : t("profile.statusInactive")}
                </span>
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight truncate">
                {currentUser?.fullName}
              </h1>
              <p className="text-xs text-slate-500 truncate">{currentUser?.email}</p>
            </div>
          </div>

          <div className="flex flex-col sm:items-end gap-1.5 text-xs text-slate-500 shrink-0">
            <div className="inline-flex items-center gap-1.5">
              <CalendarDays className="w-4 h-4 text-slate-400" />
              <span>
                {t("profile.joinedDate")}:{" "}
                <strong className="text-slate-800">{currentUser?.createdAt || "-"}</strong>
              </span>
            </div>
          </div>
        </div>

        {/* Highlighted Organization Chips (Company, Placement, Position, Division, Job Level) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 pt-4 border-t border-slate-100 text-xs">
          <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-0.5">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 flex items-center gap-1">
              <Layers className="w-3 h-3 text-blue-600" />
              {t("profile.jobLevel")}
            </div>
            <div className="font-bold text-slate-900 truncate">
              {currentUser?.jobLevelId ? getLevelName(currentUser.jobLevelId) : "-"}
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-0.5">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 flex items-center gap-1">
              <Briefcase className="w-3 h-3 text-indigo-600" />
              {t("profile.division")}
            </div>
            <div className="font-bold text-slate-900 truncate">
              {getUserDivision(currentUser)}
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-0.5">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 flex items-center gap-1">
              <User className="w-3 h-3 text-emerald-600" />
              {t("profile.position")}
            </div>
            <div className="font-semibold text-slate-800 truncate">
              {currentUser?.jobPositionId ? getPositionName(currentUser.jobPositionId) : "-"}
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-0.5">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 flex items-center gap-1">
              <Building2 className="w-3 h-3 text-slate-500" />
              {t("profile.company")}
            </div>
            <div className="font-semibold text-slate-800 truncate">
              {currentUser?.companyId ? getCompanyName(currentUser.companyId) : "-"}
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-0.5 col-span-2 sm:col-span-1">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 flex items-center gap-1">
              <MapPin className="w-3 h-3 text-rose-500" />
              {t("profile.placement")}
            </div>
            <div className="font-semibold text-slate-800 truncate">
              {currentUser?.placementId ? getPlacementName(currentUser.placementId) : "-"}
            </div>
          </div>
        </div>
      </div>

      {/* Section Tabs */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
        <div className="p-2 border-b border-slate-100 bg-slate-50/70 grid grid-cols-1 sm:grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab("personal")}
            className={`py-2.5 px-4 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 transition ${
              activeTab === "personal"
                ? "bg-white text-blue-700 border border-slate-200 shadow-xs"
                : "text-slate-600 hover:bg-white/60 hover:text-slate-900"
            }`}
          >
            <User className="w-4 h-4" />
            <span>{t("profile.tabPersonal")}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("security")}
            className={`py-2.5 px-4 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 transition ${
              activeTab === "security"
                ? "bg-white text-blue-700 border border-slate-200 shadow-xs"
                : "text-slate-600 hover:bg-white/60 hover:text-slate-900"
            }`}
          >
            <KeyRound className="w-4 h-4" />
            <span>{t("profile.tabSecurity")}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("language")}
            className={`py-2.5 px-4 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 transition ${
              activeTab === "language"
                ? "bg-white text-blue-700 border border-slate-200 shadow-xs"
                : "text-slate-600 hover:bg-white/60 hover:text-slate-900"
            }`}
          >
            <Languages className="w-4 h-4" />
            <span>{t("profile.tabLanguage")}</span>
          </button>
        </div>

        {/* TAB 1: PERSONAL & ORGANIZATION */}
        {activeTab === "personal" && (
          <form onSubmit={handleSaveProfile} className="p-5 sm:p-7 space-y-6 text-xs">
            <div>
              <h2 className="text-base font-bold text-slate-900">{t("profile.pageTitle")}</h2>
              <p className="text-xs text-slate-500 mt-0.5">{t("profile.pageSubtitle")}</p>
            </div>

            {profileError && (
              <div className="p-3.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 font-medium">
                {profileError}
              </div>
            )}

            {profileSaved && (
              <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 font-medium flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{t("profile.savedBanner")}</span>
              </div>
            )}

            {/* Profile Photo */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div>
                  <div className="text-sm font-bold text-slate-800">Foto Profil</div>
                  <p className="text-[11px] text-slate-500 mt-1">Upload foto (JPG/PNG/WEBP/GIF, maks. 5 MB). Jika foto lama tidak tampil/kadaluarsa, upload ulang foto baru.</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <label className={`px-3 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition ${photoUploading ? 'opacity-60 pointer-events-none border-slate-200 bg-slate-100 text-slate-500' : 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100'}`}>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      disabled={photoUploading}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.currentTarget.value = '';
                        if (f) void handleProfilePhotoUpload(f);
                      }}
                    />
                    <span>{photoUploading ? 'Mengunggah...' : (effectivePhotoUrl ? 'Ganti Foto' : 'Upload Foto')}</span>
                  </label>
                  {effectivePhotoUrl ? (
                    <button
                      type="button"
                      onClick={handleRemoveProfilePhoto}
                      className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition"
                    >
                      Hapus Foto
                    </button>
                  ) : null}
                </div>
              </div>
              {effectivePhotoUrl ? (
                <div className="flex items-center gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={effectivePhotoUrl} alt="Preview foto profil" className="w-12 h-12 rounded-xl object-cover border border-slate-200 bg-white" onError={() => setPhotoBroken(true)} onLoad={() => setPhotoBroken(false)} />
                  <p className="text-[11px] text-slate-500 break-all min-w-0">{effectivePhotoUrl}</p>
                </div>
              ) : (
                <p className="text-[11px] text-slate-500">Belum ada foto profil. Avatar inisial akan digunakan.</p>
              )}
            </div>

            {/* Personal Identity */}
            <div className="space-y-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-100 pb-2">
                {t("profile.identitySection")}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">
                    {t("profile.fullName")} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={120}
                    value={fullName}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      setProfileSaved(false);
                    }}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 outline-none"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">
                    {t("profile.email")}
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      disabled
                      value={currentUser?.email || ""}
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-500 cursor-not-allowed"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">
                    {t("profile.phone")}
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={phoneNumber}
                      onChange={(e) => {
                        setPhoneNumber(e.target.value);
                        setProfileSaved(false);
                      }}
                      placeholder="0812xxxxxxxx"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">
                    {t("profile.gender")}
                  </label>
                  <select
                    value={gender}
                    onChange={(e) => {
                      setGender(e.target.value as GenderType);
                      setProfileSaved(false);
                    }}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm bg-white text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 outline-none"
                  >
                    <option value="Male">{t("profile.male")}</option>
                    <option value="Female">{t("profile.female")}</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Organization, Job Level & Division */}
            <div className="space-y-4 pt-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-100 pb-2">
                {t("profile.orgSection")}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">
                    {t("profile.jobLevel")}
                  </label>
                  <select
                    value={jobLevelId}
                    onChange={(e) => {
                      setJobLevelId(Number(e.target.value));
                      setProfileSaved(false);
                    }}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm bg-white text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 outline-none"
                  >
                    {sortedLevels.map((lvl) => (
                      <option key={lvl.id} value={lvl.id}>
                        {lvl.levelName} (Rank {lvl.levelRank})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">
                    {t("profile.division")}
                  </label>
                  <input
                    type="text"
                    autoComplete="off"
                    list="lms-division-suggestions"
                    maxLength={120}
                    value={division}
                    onChange={(e) => {
                      setDivision(e.target.value);
                      setProfileSaved(false);
                    }}
                    placeholder={t("profile.divisionPlaceholder")}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 outline-none"
                  />
                  <datalist id="lms-division-suggestions">
                    {divisionSuggestions.map((item) => (
                      <option key={item} value={item} />
                    ))}
                  </datalist>
                  <p className="text-[11px] text-slate-400 mt-1">
                    {t("profile.divisionHint")} (
                    <strong className="text-slate-600">
                      {getPositionDepartment(jobPositionId)}
                    </strong>
                    ).
                  </p>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">
                    {t("profile.position")}
                  </label>
                  <select
                    value={jobPositionId}
                    onChange={(e) => {
                      setJobPositionId(Number(e.target.value));
                      setProfileSaved(false);
                    }}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm bg-white text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 outline-none"
                  >
                    {jobPositions.map((jp) => (
                      <option key={jp.id} value={jp.id}>
                        {jp.positionName} â€” {jp.department}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">
                    {t("profile.company")}
                  </label>
                  <select
                    value={companyId}
                    onChange={(e) => {
                      setCompanyId(Number(e.target.value));
                      setProfileSaved(false);
                    }}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm bg-white text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 outline-none"
                  >
                    {companies.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.companyName} ({c.companyCode})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">
                    {t("profile.placement")}
                  </label>
                  <select
                    value={placementId}
                    onChange={(e) => {
                      setPlacementId(Number(e.target.value));
                      setProfileSaved(false);
                    }}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm bg-white text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 outline-none"
                  >
                    {placements.map((pl) => (
                      <option key={pl.id} value={pl.id}>
                        {pl.placementName} ({pl.region})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">
                    {t("profile.roleReadOnly")}
                  </label>
                  <input
                    type="text"
                    disabled
                    value={tr(roleMeta.label)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-500 cursor-not-allowed"
                  />
                  <p className="text-[11px] text-slate-400 mt-1">{t("profile.roleHint")}</p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-4 border-t border-slate-100">
              <button
                type="button"
                onClick={handleResetProfile}
                className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{t("profile.resetForm")}</span>
              </button>
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold shadow-sm inline-flex items-center gap-2 transition"
              >
                <Save className="w-4 h-4" />
                <span>{t("profile.saveProfile")}</span>
              </button>
            </div>
          </form>
        )}

        {/* TAB 2: SECURITY & PASSWORD */}
        {activeTab === "security" && (
          <div className="p-5 sm:p-7 space-y-6 text-xs">
            <form onSubmit={handleSavePassword} className="space-y-4 max-w-xl">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {t("profile.securityTitle")}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {t("profile.securitySubtitle")}
                </p>
              </div>

              {passwordError && (
                <div className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 font-medium">
                  {passwordError}
                </div>
              )}

              {passwordSaved && (
                <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 font-medium flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{t("profile.passwordUpdated")}</span>
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1.5">
                  {t("profile.newPassword")}
                </label>
                <div className="relative">
                  <input
                    type={showNewPw ? "text" : "password"}
                    autoComplete="new-password"
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      setPasswordSaved(false);
                    }}
                    placeholder={tr("Minimal 6 karakter", "Minimum 6 characters")}
                    className="w-full rounded-xl border border-slate-200 pl-3.5 pr-10 py-2.5 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPw((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    {showNewPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {newPassword && (
                  <div className="mt-2 space-y-1">
                    <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${passwordStrength.barClass}`}
                      />
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {tr("Kekuatan sandi", "Password strength")}:{" "}
                      <strong className="text-slate-700">{passwordStrength.label}</strong>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1.5">
                  {t("profile.confirmPassword")}
                </label>
                <div className="relative">
                  <input
                    type={showConfirmPw ? "text" : "password"}
                    autoComplete="new-password"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      setPasswordSaved(false);
                    }}
                    placeholder={tr("Ulangi kata sandi baru", "Repeat new password")}
                    className="w-full rounded-xl border border-slate-200 pl-3.5 pr-10 py-2.5 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPw((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    {showConfirmPw ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 shadow-sm transition"
              >
                <KeyRound className="w-4 h-4" />
                <span>{t("profile.savePassword")}</span>
              </button>
            </form>

            {/* Simple Sign Out Section */}
            <div className="pt-6 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="font-bold text-sm text-slate-900">
                  {t("profile.sessionTitle")}
                </div>
                <p className="text-xs text-slate-500">
                  {tr(
                    "Keluar dari akun Anda di perangkat ini.",
                    "Sign out of your account on this device."
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full sm:w-auto justify-center px-4 py-2.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white text-sm font-semibold inline-flex items-center gap-2 transition shrink-0"
              >
                <LogOut className="w-4 h-4" />
                <span>{t("profile.logoutButton")}</span>
              </button>
            </div>
          </div>
        )}

        {/* TAB 3: LANGUAGE & PREFERENCES */}
        {activeTab === "language" && (
          <div className="p-5 sm:p-7 space-y-5 text-xs">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {t("profile.languageTitle")}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 max-w-2xl leading-relaxed">
                {t("profile.languageSubtitle")}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-2xl" data-no-translate="true">
              <button
                type="button"
                onClick={() => {
                  setLanguage("id");
                  notify({
                    type: "success",
                    title: "Bahasa Diubah",
                    message: "Antarmuka kini menggunakan Bahasa Indonesia.",
                    category: "Preferensi",
                  });
                }}
                className={`p-5 rounded-2xl border-2 text-left transition space-y-2 ${
                  language === "id"
                    ? "border-blue-600 bg-blue-50/70 shadow-sm"
                    : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="w-9 h-9 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-black text-xs flex items-center justify-center">
                      ID
                    </span>
                    <div>
                      <div className="text-sm font-bold text-slate-900">Bahasa Indonesia</div>
                      <div className="text-[11px] text-slate-500">Indonesian (Default)</div>
                    </div>
                  </div>
                  {language === "id" && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-blue-600 text-white text-[10px] font-bold">
                      <Check className="w-3 h-3" />
                      Aktif
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Bahasa bawaan operasional MEGAVISION Training Center.
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setLanguage("en");
                  notify({
                    type: "success",
                    title: "Language Updated",
                    message: "Interface language switched to English.",
                    category: "Preferences",
                  });
                }}
                className={`p-5 rounded-2xl border-2 text-left transition space-y-2 ${
                  language === "en"
                    ? "border-blue-600 bg-blue-50/70 shadow-sm"
                    : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="w-9 h-9 rounded-xl bg-blue-100 border border-blue-200 text-blue-800 font-black text-xs flex items-center justify-center">
                      EN
                    </span>
                    <div>
                      <div className="text-sm font-bold text-slate-900">English</div>
                      <div className="text-[11px] text-slate-500">International English</div>
                    </div>
                  </div>
                  {language === "en" && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-blue-600 text-white text-[10px] font-bold">
                      <Check className="w-3 h-3" />
                      Active
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Instant English translation across navigation, pages, and labels.
                </p>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}











