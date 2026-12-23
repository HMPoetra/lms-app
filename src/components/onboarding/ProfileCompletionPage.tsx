"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Building2,
  Camera,
  CheckCircle2,
  KeyRound,
  LogOut,
  Mail,
  Phone,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from "lucide-react";
import {
  GenderType,
  ROLE_DEFAULT_ROUTES,
  ROLE_METADATA,
  useLMS,
} from "@/context/LMSContext";
import { useFeedback } from "@/context/FeedbackContext";
import { useLanguage } from "@/context/LanguageContext";
import { withCsrfHeaders } from "@/lib/client-csrf";
import {
  validateEmail,
  validateIndonesianWhatsApp,
  validateNikInput,
  validateOnboardingMasterProfileInput,
  validateUsernameInput,
} from "@/lib/lms-validation";
import { ActionLoading, dispatchNavigationStart, PageLoading } from "@/components/loading";
import { uploadWithRealProgress } from "@/lib/loading-manager";
import { SearchableSelect } from "@/components/repository/RepositoryModalForm";

export const ProfileCompletionPage: React.FC = () => {
  const {
    currentUser,
    isAuthenticated,
    isStoreHydrated,
    companies,
    placements,
    jobPositions,
    jobLevels,
    logout,
    applyAuthenticatedUserAndSnapshot,
  } = useLMS();
  const { notify } = useFeedback();
  const { tr } = useLanguage();

  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [gender, setGender] = useState<GenderType | "">("");
  const [companyId, setCompanyId] = useState<number>(0);
  const [placementId, setPlacementId] = useState<number>(0);
  const [jobPositionId, setJobPositionId] = useState<number>(0);
  const [jobLevelId, setJobLevelId] = useState<number>(0);
  const [nik, setNik] = useState("");
  const [email, setEmail] = useState("");
  const [emailCode, setEmailCode] = useState("");
  const [devCodeHint, setDevCodeHint] = useState<string | null>(null);
  const [emailSending, setEmailSending] = useState(false);
  const [emailSentMsg, setEmailSentMsg] = useState<string | null>(null);
  const [phoneNumber, setPhoneNumber] = useState("");
  const [profilePhotoUrl, setProfilePhotoUrl] = useState("");
  const [photoUploading, setPhotoUploading] = useState(false);
  const [photoProgress, setPhotoProgress] = useState(0);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pdpConsent, setPdpConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [googleStatusBanner, setGoogleStatusBanner] = useState<string | null>(null);

  const activeCompanies = useMemo(
    () => companies.filter((c) => c.isActive !== false),
    [companies]
  );
  const activePlacements = useMemo(
    () => placements.filter((p) => p.isActive !== false),
    [placements]
  );
  const activePositions = useMemo(
    () => jobPositions.filter((jp) => jp.isActive !== false),
    [jobPositions]
  );
  const activeLevels = useMemo(
    () => [...jobLevels].filter((jl) => jl.isActive !== false).sort((a, b) => a.levelRank - b.levelRank),
    [jobLevels]
  );

  const missingMasterCatalogs = useMemo(() => {
    const missing: string[] = [];
    if (activeCompanies.length === 0) missing.push("Perusahaan");
    if (activePlacements.length === 0) missing.push("System Operasi / Placement");
    if (activePositions.length === 0) missing.push("Job Position");
    if (activeLevels.length === 0) missing.push("Job Level");
    return missing;
  }, [activeCompanies.length, activePlacements.length, activePositions.length, activeLevels.length]);

  useEffect(() => {
    if (!currentUser || currentUser.id === "guest") return;
    setFullName(currentUser.fullName || "");
    setUsername(currentUser.username || "");
    setEmail(currentUser.email || "");
    setPhoneNumber(currentUser.phoneNumber || "");
    setProfilePhotoUrl(currentUser.profilePhotoUrl || "");
    if (currentUser.gender === "Male" || currentUser.gender === "Female") {
      setGender(currentUser.gender);
    }
    if (currentUser.companyId && currentUser.companyId > 0) {
      setCompanyId(currentUser.companyId);
    }
    if (currentUser.placementId && currentUser.placementId > 0) {
      setPlacementId(currentUser.placementId);
    }
    if (currentUser.jobPositionId && currentUser.jobPositionId > 0) {
      setJobPositionId(currentUser.jobPositionId);
    }
    if (currentUser.jobLevelId && currentUser.jobLevelId > 0) {
      setJobLevelId(currentUser.jobLevelId);
    }
  }, [currentUser]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const gOk = sp.get("google_connected");
    const gErr = sp.get("google_error");
    const gEmail = sp.get("google_email");
    if (gOk === "1") {
      setGoogleStatusBanner(
        `Akun Google (${gEmail || "terverifikasi"}) berhasil dihubungkan.`
      );
    } else if (gErr) {
      setErrorMsg(gErr);
    }
  }, []);

  useEffect(() => {
    if (!isStoreHydrated) return;
    if (!isAuthenticated || currentUser.id === "guest") {
      window.location.replace("/login?next=/profile/complete");
      return;
    }
    const needsOnboarding =
      currentUser.accountStatus === "Pending Profile Completion" ||
      currentUser.profileStatus === "Incomplete";
    if (!needsOnboarding) {
      const target = ROLE_DEFAULT_ROUTES[currentUser.role] || "/dashboard";
      dispatchNavigationStart(target);
      window.location.replace(target);
    }
  }, [isStoreHydrated, isAuthenticated, currentUser]);

  const handleSendEmailCode = async () => {
    setErrorMsg(null);
    setEmailSentMsg(null);
    const eCheck = validateEmail(email);
    if (!eCheck.ok || !eCheck.data) {
      setFieldErrors((prev) => ({ ...prev, email: eCheck.error || "Format email tidak valid." }));
      setErrorMsg(eCheck.error || "Format email tidak valid.");
      return;
    }
    setEmailSending(true);
    try {
      const res = await fetch("/api/auth/email-verification", {
        method: "POST",
        credentials: "same-origin",
        headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ email: eCheck.data }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        devVerificationCode?: string;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setErrorMsg(json.error || "Gagal mengirim kode verifikasi email.");
        return;
      }
      setEmailSentMsg(json.message || "Kode verifikasi 6 digit telah dikirim.");
      if (json.devVerificationCode) {
        setDevCodeHint(json.devVerificationCode);
      }
      notify({
        type: "info",
        title: tr("Kode Verifikasi Dikirim", "Verification Code Sent"),
        message: json.message || "Periksa kotak masuk email Anda.",
        category: "Onboarding",
      });
    } catch {
      setErrorMsg("Gagal menghubungi server untuk mengirim kode verifikasi email.");
    } finally {
      setEmailSending(false);
    }
  };

  const handlePhotoUpload = async (file: File) => {
    setErrorMsg(null);
    const allowedTypes = new Set([
      "image/jpeg",
      "image/jpg",
      "image/png",
      "image/webp",
    ]);
    if (!allowedTypes.has(file.type.toLowerCase())) {
      setErrorMsg("Foto profil wajib berformat JPG, JPEG, PNG, atau WebP.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg("Ukuran foto profil maksimal 5 MB.");
      return;
    }
    setPhotoUploading(true);
    setPhotoProgress(0);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const { ok, data: json } = await uploadWithRealProgress<{
        ok?: boolean;
        url?: string;
        error?: string;
      }>({
        url: "/api/profile/avatar",
        formData: fd,
        headers: withCsrfHeaders(),
        title: tr("Mengunggah Foto Profil", "Uploading Profile Photo"),
        scope: "onboarding:avatar",
        blocking: false,
        onProgress: (pct) => setPhotoProgress(pct),
      });
      if (!ok || !json.ok || !json.url) {
        setErrorMsg(json.error || "Gagal mengunggah foto profil.");
        return;
      }
      setProfilePhotoUrl(json.url);
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next.profilePhotoUrl;
        return next;
      });
      notify({
        type: "success",
        title: tr("Foto Profil Terunggah", "Profile Photo Uploaded"),
        message: tr("Foto profil siap digunakan untuk aktivasi akun.", "Photo ready for activation."),
        category: "Onboarding",
      });
    } catch {
      setErrorMsg("Gagal mengunggah foto profil.");
    } finally {
      setPhotoUploading(false);
    }
  };

  const handleCompleteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const nextErrs: Record<string, string> = {};

    const masterRes = validateOnboardingMasterProfileInput({
      gender,
      companyId,
      placementId,
      jobPositionId,
      jobLevelId,
      companies: activeCompanies,
      placements: activePlacements,
      jobPositions: activePositions,
      jobLevels: activeLevels,
    });
    if (!masterRes.ok || !masterRes.data) {
      Object.assign(nextErrs, masterRes.fieldErrors || {});
    }

    if (fullName.trim().length < 2) {
      nextErrs.fullName = "Nama lengkap minimal 2 karakter.";
    }
    if (username.trim()) {
      const uCheck = validateUsernameInput(username);
      if (!uCheck.ok) {
        nextErrs.username = uCheck.error || "Username tidak valid.";
      }
    }
    const nikRes = validateNikInput(nik);
    if (!nikRes.ok || !nikRes.data) {
      nextErrs.nik = nikRes.error || "NIK 16 digit tidak valid.";
    }
    const emailRes = validateEmail(email);
    if (!emailRes.ok || !emailRes.data) {
      nextErrs.email = emailRes.error || "Email tidak valid.";
    }
    const emailAlreadyVerified =
      Boolean(currentUser.emailVerifiedAt) &&
      emailRes.data !== undefined &&
      currentUser.email.toLowerCase() === emailRes.data;
    if (!emailAlreadyVerified && !/^\d{6}$/.test(emailCode.trim())) {
      nextErrs.emailCode = "Masukkan 6 digit kode verifikasi email terlebih dahulu.";
    }
    const waRes = validateIndonesianWhatsApp(phoneNumber, { required: true });
    if (!waRes.ok || !waRes.data) {
      nextErrs.phoneNumber = waRes.error || "Nomor WhatsApp Indonesia wajib valid.";
    }
    if (!profilePhotoUrl.trim()) {
      nextErrs.profilePhotoUrl = "Mohon unggah foto profil (JPG/JPEG/PNG/WebP).";
    }
    if (newPassword.trim()) {
      if (newPassword.trim().length < 6) {
        nextErrs.newPassword = "Kata sandi baru minimal 6 karakter.";
      } else if (newPassword.trim() !== confirmPassword.trim()) {
        nextErrs.confirmPassword = "Konfirmasi kata sandi baru tidak cocok.";
      }
    }
    if (!pdpConsent) {
      nextErrs.pdpConsent =
        "Harap centang persetujuan pemrosesan & pelindungan data pribadi (UU PDP No. 27 Tahun 2022).";
    }

    if (Object.keys(nextErrs).length > 0 || !masterRes.data || !nikRes.data || !emailRes.data || !waRes.data) {
      setFieldErrors(nextErrs);
      setErrorMsg(
        masterRes.ok
          ? Object.values(nextErrs)[0] || "Periksa kembali kelengkapan profil Anda."
          : masterRes.error || Object.values(nextErrs)[0] || "Data profil belum lengkap."
      );
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const res = await fetch("/api/profile/complete", {
        method: "POST",
        credentials: "same-origin",
        headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          fullName: fullName.trim(),
          username: username.trim() || undefined,
          gender: masterRes.data.gender,
          companyId: masterRes.data.companyId,
          placementId: masterRes.data.placementId,
          jobPositionId: masterRes.data.jobPositionId,
          jobLevelId: masterRes.data.jobLevelId,
          nik: nikRes.data,
          email: emailRes.data,
          emailVerificationCode: emailCode.trim() || undefined,
          phoneNumber: waRes.data,
          profilePhotoUrl: profilePhotoUrl.trim(),
          ...(newPassword.trim() ? { newPassword: newPassword.trim() } : {}),
          pdpConsentAccepted: true,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        user?: typeof currentUser;
        snapshot?: Parameters<typeof applyAuthenticatedUserAndSnapshot>[0]["snapshot"];
        expiresAtUnix?: number;
      };
      if (!res.ok || !json.ok || !json.user) {
        setErrorMsg(json.error || "Aktivasi akun gagal. Periksa kembali data Anda.");
        setSubmitting(false);
        return;
      }

      applyAuthenticatedUserAndSnapshot({
        user: json.user,
        snapshot: json.snapshot,
        expiresAtUnix: json.expiresAtUnix,
      });

      notify({
        type: "success",
        title: tr("Profil Lengkap & Akun Aktif", "Account Activated"),
        message: tr(
          "Selamat datang di MEGAVISION LMS! Mengarahkan ke portal utama...",
          "Welcome to MEGAVISION LMS! Redirecting to your portal..."
        ),
        category: "Onboarding",
      });

      const target = ROLE_DEFAULT_ROUTES[json.user.role] || "/dashboard";
      dispatchNavigationStart(target);
      window.location.replace(target);
    } catch {
      setErrorMsg("Gagal terhubung ke server saat mengaktifkan profil.");
      setSubmitting(false);
    }
  };

  if (!isStoreHydrated || !isAuthenticated || currentUser.id === "guest") {
    return (
      <PageLoading
        fullScreen
        variant="workspace"
        title="Memverifikasi status aktivasi akun..."
        subtitle="Menghubungkan sesi onboarding dan data kepegawaian Anda..."
        statusText="Memeriksa status aktivasi akun..."
      />
    );
  }

  const emailAlreadyVerified =
    Boolean(currentUser.emailVerifiedAt) &&
    currentUser.email.toLowerCase() === email.trim().toLowerCase();

  const selectedPosDept =
    activePositions.find((p) => p.id === jobPositionId)?.department || "";

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 py-8 px-4 sm:px-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl border border-slate-200 bg-slate-50 p-1.5 shrink-0">
              <img src="/logo.png" alt="MEGAVISION" className="w-full h-full object-contain" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                  <Sparkles className="w-3 h-3" />
                  Profile Completion • Incomplete
                </span>
                <span className="text-xs text-slate-500">
                  {ROLE_METADATA[currentUser.role]?.label}
                </span>
              </div>
              <h1 className="text-xl font-bold text-slate-900 mt-1">
                {tr("Lengkapi Profil Anda (First Login)", "Complete Your Profile (First Login)")}
              </h1>
              <p className="text-xs text-slate-600 mt-0.5">
                {tr(
                  "Akun baru wajib melengkapi profil kepegawaian (Gender, Jabatan, Level, Penempatan, Perusahaan) serta verifikasi identitas sebelum masuk ke dashboard LMS.",
                  "New accounts must complete employment details and identity verification before accessing the LMS."
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={async () => {
              await logout();
              window.location.replace("/login");
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{tr("Keluar", "Sign Out")}</span>
          </button>
        </div>

        {missingMasterCatalogs.length > 0 && (
          <div
            role="alert"
            className="p-4 rounded-2xl border border-amber-300 bg-amber-50 text-amber-900 text-xs sm:text-sm space-y-1.5"
          >
            <div className="font-bold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              <span>Data Master Belum Tersedia</span>
            </div>
            <p className="leading-relaxed">
              Master Data LMS untuk kategori berikut belum memiliki data aktif:{" "}
              <strong>{missingMasterCatalogs.join(", ")}</strong>. Silakan hubungi Admin atau
              Kepala Admin untuk menambahkan Master Data terlebih dahulu sebelum melengkapi profil.
            </p>
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="p-4 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs sm:text-sm font-medium flex items-start gap-2.5"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
            <span>{errorMsg}</span>
          </div>
        )}

        {googleStatusBanner && (
          <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-medium flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{googleStatusBanner}</span>
          </div>
        )}

        <form
          onSubmit={handleCompleteSubmit}
          className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-7"
        >
          {/* Bagian 1: Data Kepegawaian & Master Data Wajib */}
          <div className="space-y-4 pb-6 border-b border-slate-100">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Building2 className="w-4 h-4 text-blue-600" />
                <span>1. Profil Organisasi &amp; Kepegawaian (Dari Master Data LMS)</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Seluruh pilihan berikut bersumber langsung dari Master Data resmi perusahaan di database.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Gender / Jenis Kelamin <span className="text-rose-600">*</span>
                </label>
                <select
                  required
                  value={gender}
                  onChange={(e) => setGender(e.target.value as GenderType | "")}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm outline-none focus:border-blue-600"
                >
                  <option value="">-- Pilih Gender --</option>
                  <option value="Male">Laki-laki (Male)</option>
                  <option value="Female">Perempuan (Female)</option>
                </select>
                {fieldErrors.gender && (
                  <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.gender}</p>
                )}
              </div>

              <div>
                <SearchableSelect
                  label="Company (Perusahaan)"
                  required
                  value={companyId ? String(companyId) : ""}
                  placeholder="Pilih perusahaan aktif..."
                  options={activeCompanies.map((c) => ({
                    value: String(c.id),
                    label: `${c.companyName} (${c.companyCode})`,
                  }))}
                  onChange={(val) => setCompanyId(Number(val) || 0)}
                />
                {fieldErrors.companyId && (
                  <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.companyId}</p>
                )}
              </div>

              <div>
                <SearchableSelect
                  label="Placement (System Operasi)"
                  required
                  value={placementId ? String(placementId) : ""}
                  placeholder="Pilih lokasi System Operasi..."
                  options={activePlacements.map((p) => ({
                    value: String(p.id),
                    label: `${p.placementName}${p.region ? ` — ${p.region}` : ""}`,
                  }))}
                  onChange={(val) => setPlacementId(Number(val) || 0)}
                />
                {fieldErrors.placementId && (
                  <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.placementId}</p>
                )}
              </div>

              <div>
                <SearchableSelect
                  label="Job Position (Jabatan)"
                  required
                  value={jobPositionId ? String(jobPositionId) : ""}
                  placeholder="Pilih jabatan..."
                  options={activePositions.map((jp) => ({
                    value: String(jp.id),
                    label: jp.positionName,
                    hint: `Department: ${jp.department}`,
                  }))}
                  onChange={(val) => setJobPositionId(Number(val) || 0)}
                />
                {selectedPosDept && (
                  <p className="text-[11px] text-slate-500 mt-1">
                    Department terhubung: <strong className="text-slate-700">{selectedPosDept}</strong>
                  </p>
                )}
                {fieldErrors.jobPositionId && (
                  <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.jobPositionId}</p>
                )}
              </div>

              <div className="sm:col-span-2">
                <SearchableSelect
                  label="Job Level (Level Jabatan)"
                  required
                  value={jobLevelId ? String(jobLevelId) : ""}
                  placeholder="Pilih level jabatan..."
                  options={activeLevels.map((jl) => ({
                    value: String(jl.id),
                    label: `${jl.levelName} (Rank ${jl.levelRank})`,
                  }))}
                  onChange={(val) => setJobLevelId(Number(val) || 0)}
                />
                {fieldErrors.jobLevelId && (
                  <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.jobLevelId}</p>
                )}
              </div>
            </div>
          </div>

          {/* Bagian 2: Foto Profil */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 pb-5 border-b border-slate-100">
            <div className="w-20 h-20 rounded-2xl border border-slate-200 bg-slate-100 overflow-hidden flex items-center justify-center shrink-0">
              {profilePhotoUrl ? (
                <img
                  src={profilePhotoUrl}
                  alt="Preview Foto Profil"
                  className="w-full h-full object-cover"
                />
              ) : (
                <Camera className="w-7 h-7 text-slate-400" />
              )}
            </div>
            <div className="space-y-1.5 flex-1">
              <p className="text-sm font-semibold text-slate-900">
                2. Foto Profil Resmi <span className="text-rose-600">*</span>
              </p>
              <p className="text-xs text-slate-500">
                Format JPG, JPEG, PNG, atau WebP maksimal 5 MB. Digunakan untuk identitas kelas &amp; sertifikat.
              </p>
              {fieldErrors.profilePhotoUrl && (
                <p className="text-[11px] text-rose-600">{fieldErrors.profilePhotoUrl}</p>
              )}
              <div className="pt-1 flex items-center gap-2.5">
                <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer">
                  {photoUploading ? (
                    <ActionLoading inline label="Mengunggah" progress={photoProgress} />
                  ) : (
                    <>
                      <Camera className="w-3.5 h-3.5 text-blue-600" />
                      <span>{profilePhotoUrl ? "Ganti Foto" : "Unggah Foto Profil"}</span>
                    </>
                  )}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                    className="hidden"
                    disabled={photoUploading}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handlePhotoUpload(f);
                      e.target.value = "";
                    }}
                  />
                </label>
                {profilePhotoUrl && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Foto siap
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Bagian 3: Identitas & Kontak */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nama Lengkap <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm outline-none focus:border-blue-600"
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
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase())}
                placeholder="huruf kecil, angka, titik"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-mono outline-none focus:border-blue-600"
              />
              {fieldErrors.username && (
                <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.username}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                NIK (16 Digit KTP) <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={16}
                required
                value={nik}
                onChange={(e) => setNik(e.target.value.replace(/\D/g, "").slice(0, 16))}
                placeholder="16 digit NIK sesuai KTP"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-mono outline-none focus:border-blue-600"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                NIK disimpan terenkripsi AES-256-GCM dan dimasking pada tampilan umum.
              </p>
              {fieldErrors.nik && (
                <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.nik}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Nomor WhatsApp Aktif <span className="text-rose-600">*</span>
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  required
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  placeholder="0812xxxxxxxx atau +62812xxxxxxxx"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm outline-none focus:border-blue-600"
                />
              </div>
              {fieldErrors.phoneNumber && (
                <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.phoneNumber}</p>
              )}
            </div>
          </div>

          {/* Verifikasi Kepemilikan Email */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                <Mail className="w-4 h-4 text-blue-600" />
                <span>Email Akun &amp; Verifikasi Kepemilikan</span>
              </div>
              {emailAlreadyVerified && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                  <CheckCircle2 className="w-3 h-3" />
                  Terverifikasi
                </span>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <div className="flex-1">
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm outline-none focus:border-blue-600"
                />
              </div>
              <button
                type="button"
                disabled={emailSending || emailAlreadyVerified}
                onClick={handleSendEmailCode}
                className="px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
              >
                {emailSending ? (
                  <ActionLoading inline tone="dark" label="Mengirim Kode..." />
                ) : (
                  <span>{emailAlreadyVerified ? "Sudah Terverifikasi" : "Kirim Kode Verifikasi"}</span>
                )}
              </button>
            </div>
            {fieldErrors.email && (
              <p className="text-[11px] text-rose-600">{fieldErrors.email}</p>
            )}

            {!emailAlreadyVerified && (
              <div className="space-y-1.5">
                <label className="block text-[11px] font-semibold text-slate-600">
                  Kode Verifikasi Email (6 Digit)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={emailCode}
                  onChange={(e) => setEmailCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="Masukkan 6 digit kode dari email"
                  className="w-full sm:w-64 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm font-mono tracking-widest outline-none focus:border-blue-600"
                />
                {fieldErrors.emailCode && (
                  <p className="text-[11px] text-rose-600">{fieldErrors.emailCode}</p>
                )}
                {emailSentMsg && <p className="text-[11px] text-emerald-700">{emailSentMsg}</p>}
                {devCodeHint && (
                  <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                    Mode Lokal (SMTP belum diatur): gunakan kode verifikasi{" "}
                    <strong className="font-mono">{devCodeHint}</strong>
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Ganti Password Awal (Opsional) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                <span className="inline-flex items-center gap-1">
                  <KeyRound className="w-3.5 h-3.5 text-slate-500" />
                  Ubah Kata Sandi Awal (Opsional)
                </span>
              </label>
              <input
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimal 6 karakter"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm outline-none focus:border-blue-600"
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
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Ulangi kata sandi baru"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm outline-none focus:border-blue-600"
              />
              {fieldErrors.confirmPassword && (
                <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.confirmPassword}</p>
              )}
            </div>
          </div>

          {/* Google Account Connect */}
          <div className="p-4 rounded-xl border border-slate-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-xs font-bold text-slate-900">
                Hubungkan Akun Google (Opsional)
              </p>
              <p className="text-[11px] text-slate-500">
                {currentUser.googleConnected
                  ? `Terhubung dengan ${currentUser.googleEmail}`
                  : "Anda dapat menautkan akun Google terverifikasi untuk masuk dengan sekali klik."}
              </p>
            </div>
            {currentUser.googleConnected ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Google Connected
              </span>
            ) : (
              <a
                href="/api/auth/google/start?mode=connect&next=/profile/complete"
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-800 shrink-0"
              >
                <span>Connect Google Account</span>
              </a>
            )}
          </div>

          {/* UU PDP Consent */}
          <label className="flex items-start gap-2.5 p-3.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
            <input
              type="checkbox"
              checked={pdpConsent}
              onChange={(e) => setPdpConsent(e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-600"
            />
            <span className="text-xs text-slate-700 leading-relaxed">
              Saya menyetujui pemrosesan, enkripsi penyimpanan (AES-256-GCM), dan tata kelola privasi data pribadi (NIK, Email, Nomor WhatsApp, Foto Profil, Data Kepegawaian) oleh MEGAVISION Training Center LMS sesuai ketentuan{" "}
              <strong>UU No. 27 Tahun 2022 tentang Pelindungan Data Pribadi (UU PDP)</strong>.
            </span>
          </label>
          {fieldErrors.pdpConsent && (
            <p className="text-[11px] text-rose-600 -mt-4">{fieldErrors.pdpConsent}</p>
          )}

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <div className="inline-flex items-center gap-1.5 text-xs text-slate-500">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>Enkripsi AES-256-GCM &amp; Sesi Aktif 24 Jam</span>
            </div>
            <button
              type="submit"
              disabled={submitting || missingMasterCatalogs.length > 0}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold shadow-sm disabled:opacity-60 transition"
            >
              {submitting ? (
                <ActionLoading inline tone="dark" label="Mengaktifkan..." />
              ) : (
                <>
                  <UserCheck className="w-4 h-4" />
                  <span>Aktifkan Akun &amp; Masuk Portal</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
