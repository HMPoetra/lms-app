"use client";

import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Crown,
  Database,
  Eye,
  EyeOff,
  Globe,
  GraduationCap,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  Mail,
  Presentation,
  Settings2,
  ShieldCheck,
  Zap,
} from "lucide-react";
import { useFeedback } from "@/context/FeedbackContext";
import { PageTransitionFrame } from "@/components/motion/MotionPrimitives";
import { validateLoginInput } from "@/lib/lms-validation";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useLMS,
  UserRole,
  ROLE_METADATA,
  ROLE_DEFAULT_ROUTES,
} from "@/context/LMSContext";
import { dispatchNavigationStart } from "@/components/LoadingIndicators";

interface RolePresetData {
  name: string;
  email: string;
  title: string;
  desc: string;
  badgeBg: string;
}

const USER_PRESETS: Record<UserRole, RolePresetData> = {
  kepala_admin: {
    name: "Ir. Hendra Wijaya, M.T.",
    email: "hendra.wijaya@lms-ops.id",
    title: "Kepala Admin",
    desc: "Akses Penuh: Verifikasi Modul & Weekly Report TC, Preview Portal Trainee, Konfigurasi Global & Reset Demo",
    badgeBg: "bg-purple-50 text-purple-700 border-purple-200",
  },
  admin: {
    name: "Siti Nurhaliza Putri",
    email: "siti.admin@lms-ops.id",
    title: "Admin Operasional",
    desc: "Akses Operasional: Matriks Peserta & Trainer (15 Kolom), Jadwal & Presensi Batch, Master Select Box, Log Audit",
    badgeBg: "bg-blue-50 text-megavision-blue-700 border-blue-200",
  },
  trainer: {
    name: "Budi Santoso, S.T.",
    email: "budi.trainer@lms-ops.id",
    title: "Trainer / Instruktur",
    desc: "Akses Instruktur: CRUD Modul & Silabus, Bank Soal, TTS & Games, Atur Bobot Dinamis, Penilaian Peserta",
    badgeBg: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  trainee: {
    name: "Rizky Ramadhan",
    email: "rizky.trainee@lms-ops.id",
    title: "Trainee / Peserta",
    desc: "Akses Peserta: Modul Belajar, Mengerjakan Kuis Teori, TTS Teknis & Games SOP, Transkrip & E-Sertifikat",
    badgeBg: "bg-cyan-50 text-cyan-700 border-cyan-200",
  },
};

export default function LoginPage() {
  const router = useRouter();
  const { loginWithRole } = useLMS();

  const [selectedRole, setSelectedRole] = useState<UserRole>("kepala_admin");
  const [email, setEmail] = useState<string>(USER_PRESETS.kepala_admin.email);
  const [password, setPassword] = useState<string>("Password123!");
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [rememberMe, setRememberMe] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>("");

  // When changing role preset, update email automatically
  const handleRoleSelect = (role: UserRole) => {
    setSelectedRole(role);
    setEmail(USER_PRESETS[role].email);
    setErrorMsg("");
  };

  const { notify } = useFeedback();

  const roleLucideMap: Record<UserRole, React.ComponentType<{ className?: string }>> = {
    kepala_admin: Crown,
    admin: Settings2,
    trainer: Presentation,
    trainee: GraduationCap,
  };

  const executeLogin = async (role: UserRole, targetEmail: string, checkPassword?: string) => {
    setErrorMsg("");
    const validated = validateLoginInput({
      role,
      email: targetEmail,
      password: checkPassword ?? "",
    });
    if (!validated.ok || !validated.data) {
      const msg = validated.error || "Format login tidak valid.";
      setErrorMsg(msg);
      notify({
        type: "error",
        title: "Validasi Kredensial",
        message: msg,
        category: "Auth",
      });
      return;
    }

    setLoading(true);
    try {
      const res = await loginWithRole(
        validated.data.role,
        validated.data.email,
        validated.data.password,
        rememberMe
      );
      if (!res || !res.ok) {
        const msg = res?.error || "Email atau kata sandi salah.";
        setErrorMsg(msg);
        notify({
          type: "error",
          title: "Autentikasi Gagal",
          message: msg,
          category: "Auth",
        });
        setLoading(false);
        return;
      }

      notify({
        type: "success",
        title: "Autentikasi Berhasil",
        message: `Masuk sebagai ${USER_PRESETS[role].title}. Mengalihkan ke workspace...`,
        category: "Auth",
      });

      const targetRoute = ROLE_DEFAULT_ROUTES[role] || "/dashboard";
      dispatchNavigationStart(targetRoute);
      setTimeout(() => {
        router.push(targetRoute);
      }, 220);
    } catch {
      setErrorMsg("Gagal terhubung ke server autentikasi. Periksa koneksi Anda.");
      setLoading(false);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void executeLogin(selectedRole, email, password);
  };

  const handleQuickLogin = (role: UserRole) => {
    handleRoleSelect(role);
    setPassword("Password123!");
    void executeLogin(role, USER_PRESETS[role].email, "Password123!");
  };

  const activePreset = USER_PRESETS[selectedRole];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col justify-between p-4 sm:p-6 lg:p-8">
      {/* Minimal Top Bar */}
      <header className="max-w-5xl w-full mx-auto flex items-center justify-between py-3 px-5 rounded-2xl bg-white/90 backdrop-blur-md border border-slate-200/90 shadow-xs">
        <Link href="/" className="flex items-center gap-3 group">
          <div className="w-9 h-9 rounded-xl border border-slate-200 bg-slate-50 p-1.5 flex items-center justify-center shrink-0">
            <img
              src="/logo.png"
              alt="MEGAVISION Logo"
              className="w-full h-full object-contain"
            />
          </div>
          <div>
            <div className="font-display font-bold text-sm tracking-tight text-slate-900 leading-none">
              MEGAVISION
            </div>
            <div className="text-[11px] font-medium text-blue-600 mt-0.5">
              Training Center LMS
            </div>
          </div>
        </Link>

        <div className="flex items-center gap-3">
          <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-slate-200 bg-slate-50 text-xs text-slate-600">
            <Database className="w-3.5 h-3.5 text-emerald-600" />
            <span className="font-medium">Single Store Sync</span>
          </div>

          <Link
            href="/"
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium border border-slate-200 transition"
          >
            <Globe className="w-3.5 h-3.5 text-blue-600" />
            <span className="hidden sm:inline">Portal Publik</span>
            <span className="sm:hidden">Publik</span>
          </Link>
        </div>
      </header>

      {/* Main Centered Minimalist Login Card */}
      <PageTransitionFrame routeKey="login-view" className="max-w-5xl w-full mx-auto my-6">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-lg overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          {/* LEFT COLUMN: Role Preset Selector (5 Cols) */}
          <div className="lg:col-span-5 bg-slate-50/70 p-6 sm:p-8 border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-50 border border-blue-200/70 text-blue-700 text-[11px] font-medium">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>4 Peran Operasional</span>
              </div>

              <div>
                <h1 className="text-xl font-bold text-slate-900 leading-tight">
                  Pilih Profil Akses
                </h1>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Setiap peran memiliki isolasi rute, hak persetujuan, evaluasi, serta transkrip tersendiri:
                </p>
              </div>

              <div className="space-y-2 pt-1">
                {(
                  [
                    "kepala_admin",
                    "admin",
                    "trainer",
                    "trainee",
                  ] as UserRole[]
                ).map((role) => {
                  const isSelected = selectedRole === role;
                  const preset = USER_PRESETS[role];
                  const RoleIcon = roleLucideMap[role] || ShieldCheck;

                  return (
                    <button
                      type="button"
                      key={role}
                      onClick={() => handleRoleSelect(role)}
                      className={`w-full text-left p-3 rounded-xl border transition-all flex items-center justify-between group ${
                        isSelected
                          ? "bg-white border-blue-500 ring-2 ring-blue-500/15 shadow-xs"
                          : "bg-white/70 border-slate-200 hover:border-slate-300 hover:bg-white"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0 pr-2">
                        <div
                          className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 transition ${
                            isSelected
                              ? "bg-blue-600 border-blue-600 text-white"
                              : "bg-slate-50 border-slate-200 text-slate-500 group-hover:text-slate-900"
                          }`}
                        >
                          <RoleIcon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-slate-900">
                              {preset.title}
                            </span>
                            {isSelected && (
                              <CheckCircle2 className="text-emerald-600 w-3.5 h-3.5 shrink-0" />
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate mt-0.5">
                            {preset.name}
                          </div>
                        </div>
                      </div>

                      <ChevronRight
                        className={`w-4 h-4 transition shrink-0 ${
                          isSelected
                            ? "text-blue-600 translate-x-0.5"
                            : "text-slate-400 group-hover:text-slate-700"
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-slate-400">
                  Cakupan Hak Akses
                </span>
                <span className="text-[11px] font-semibold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-full">
                  {activePreset.title}
                </span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {activePreset.desc}
              </p>
            </div>
          </div>

          {/* RIGHT COLUMN: Authenticated Form (7 Cols) */}
          <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-between space-y-8 bg-white">
            <div className="space-y-6">
              <div className="space-y-2 border-b border-slate-100 pb-4">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 text-[11px] font-medium border border-amber-200/70">
                  <Lock className="w-3 h-3" />
                  <span>Proteksi Sesi Terenkripsi</span>
                </div>
                <h2 className="text-2xl font-bold text-slate-900 tracking-tight">
                  Masuk ke Workspace LMS
                </h2>
                <p className="text-xs text-slate-500">
                  Masukkan kredensial akun peran terpilih untuk melanjutkan sesi kerja.
                </p>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-xs font-medium flex items-center gap-2.5"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <form onSubmit={handleFormSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 flex items-center justify-between">
                    <span>Alamat Email</span>
                    <span className="text-[11px] font-normal text-slate-400">
                      Preset otomatis aktif
                    </span>
                  </label>
                  <div className="relative">
                    <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="nama@lms-ops.id"
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-medium text-slate-900 focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 outline-none transition"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-700">
                      Kata Sandi
                    </label>
                    <span className="text-[11px] text-blue-600 font-medium">
                      Demo: Password123!
                    </span>
                  </div>
                  <div className="relative">
                    <KeyRound className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••••••"
                      className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-medium text-slate-900 focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 outline-none transition"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label="Toggle visibilitas sandi"
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer select-none text-slate-600">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 accent-blue-600"
                    />
                    <span>Pertahankan sesi pada peramban ini</span>
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold py-3 px-4 rounded-xl shadow-xs transition disabled:opacity-70 text-xs sm:text-sm"
                >
                  {loading ? (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <LogIn className="w-4 h-4 shrink-0" />
                  )}
                  <span>
                    {loading
                      ? "Memverifikasi Sesi..."
                      : `Masuk sebagai ${activePreset.title}`}
                  </span>
                </button>
              </form>

              <div className="pt-2">
                <div className="text-[11px] font-medium text-slate-500 mb-2 flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-amber-500" />
                  <span>Masuk cepat simulasi peran:</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      "kepala_admin",
                      "admin",
                      "trainer",
                      "trainee",
                    ] as UserRole[]
                  ).map((r) => {
                    const preset = USER_PRESETS[r];
                    return (
                      <button
                        key={r}
                        type="button"
                        onClick={() => handleQuickLogin(r)}
                        className={`text-xs font-medium px-3 py-1.5 rounded-lg border transition ${
                          selectedRole === r
                            ? "bg-slate-900 text-white border-slate-900 shadow-xs"
                            : "bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200"
                        }`}
                      >
                        {preset.title}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                Audit logging aktif
              </span>
              <Link
                href="/"
                className="font-medium text-blue-600 hover:text-blue-700 hover:underline flex items-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Kembali ke Beranda
              </Link>
            </div>
          </div>
        </div>
      </PageTransitionFrame>

      <footer className="max-w-5xl w-full mx-auto py-3 text-center text-xs text-slate-400">
        &copy; 2026 PT Megavision Nusantara • Training Center LMS
      </footer>
    </div>
  );
}
