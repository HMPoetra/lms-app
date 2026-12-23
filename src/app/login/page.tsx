"use client";

import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  LogIn,
  Mail,
} from "lucide-react";
import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useFeedback } from "@/context/FeedbackContext";
import { useLanguage } from "@/context/LanguageContext";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { ActionLoading } from "@/components/loading";
import { validateLoginInput } from "@/lib/lms-validation";
import {
  useLMS,
  UserAccount,
  UserRole,
  ROLE_DEFAULT_ROUTES,
} from "@/context/LMSContext";
import { dispatchNavigationStart } from "@/components/LoadingIndicators";
import { isRouteAllowedForRole } from "@/lib/lms-rbac";
import { TurnstileWidget } from "@/components/integrations/TurnstileWidget";

const REMEMBERED_IDENTIFIER_STORAGE_KEY = "mv_lms_remembered_identifier_v1";

function resolveSafePostLoginRoute(rawNext: string | null, role: UserRole): string {
  const fallback = ROLE_DEFAULT_ROUTES[role] || "/dashboard";
  if (!rawNext) return fallback;
  const trimmed = rawNext.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    trimmed.startsWith("/api/") ||
    trimmed === "/login" ||
    trimmed.startsWith("/login?")
  ) {
    return fallback;
  }
  const pathOnly = trimmed.split(/[?#]/)[0] || "/";
  if (pathOnly.startsWith("/print/") || isRouteAllowedForRole(role, pathOnly)) {
    return trimmed;
  }
  return fallback;
}

const ROLE_LABELS: Record<UserRole, { id: string; en: string }> = {
  trainee: { id: "Peserta", en: "Learner" },
  trainer: { id: "Trainer", en: "Trainer" },
  admin: { id: "Admin", en: "Admin" },
  kepala_admin: { id: "Kepala Admin", en: "Head Admin" },
};

export default function LoginPage() {
  const { loginWithRole, isAuthenticated, isStoreHydrated, currentUser } = useLMS();
  const { notify } = useFeedback();
  const { tr } = useLanguage();

  const [email, setEmail] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [rememberMe, setRememberMe] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState<
    "session_expired" | "password_changed" | null
  >(null);
  const [currentYear, setCurrentYear] = useState<number>(2026);
  const [redirectNext, setRedirectNext] = useState<string | null>(null);
  const [googleOAuthEnabled, setGoogleOAuthEnabled] = useState<boolean>(false);
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string>("");
  const [turnstileToken, setTurnstileToken] = useState<string>("");

  useEffect(() => {
    setCurrentYear(new Date().getFullYear());
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      const nxt = sp.get("next");
      if (nxt) setRedirectNext(nxt);
      const reason = sp.get("reason");
      if (reason === "session_expired" || reason === "password_changed") {
        setSessionExpiredNotice(reason);
      }
      const gErr = sp.get("google_error");
      if (gErr) setErrorMsg(gErr);

      // Secure Remember-Identifier ONLY (strictly purge any legacy password keys)
      try {
        window.localStorage.removeItem("megavision_lms_password");
        window.sessionStorage.removeItem("megavision_lms_password");
        const savedRaw = window.localStorage.getItem(REMEMBERED_IDENTIFIER_STORAGE_KEY);
        if (savedRaw) {
          const parsed = JSON.parse(savedRaw) as { identifier?: string; remember?: boolean };
          if (parsed?.remember && typeof parsed.identifier === "string" && parsed.identifier) {
            setEmail(parsed.identifier);
            setRememberMe(true);
          }
        }
      } catch {
        // ignore storage restrictions
      }
    }

    fetch("/api/auth/config", { cache: "no-store" })
      .then((r) => r.json())
      .then((cfg: { ok?: boolean; googleOAuthEnabled?: boolean; turnstileSiteKey?: string }) => {
        if (cfg?.ok) {
          setGoogleOAuthEnabled(Boolean(cfg.googleOAuthEnabled));
          if (cfg.turnstileSiteKey) setTurnstileSiteKey(cfg.turnstileSiteKey);
        }
      })
      .catch(() => undefined);
  }, []);

  // If user already holds an active verified session, automatically forward away from /login
  useEffect(() => {
    if (!isStoreHydrated || !isAuthenticated || currentUser.id === "guest" || loading) {
      return;
    }
    if (
      currentUser.accountStatus === "Pending Profile Completion" ||
      currentUser.profileStatus === "Incomplete"
    ) {
      dispatchNavigationStart("/profile/complete");
      window.location.replace("/profile/complete");
      return;
    }
    const nextParam =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("next")
        : null;
    const targetRoute = resolveSafePostLoginRoute(nextParam, currentUser.role);
    dispatchNavigationStart(targetRoute);
    window.location.replace(targetRoute);
  }, [isStoreHydrated, isAuthenticated, currentUser.id, currentUser.role, currentUser.accountStatus, loading]);

  const executeLogin = async (targetEmail: string, checkPassword?: string) => {
    setErrorMsg("");
    const normalizedIdentifier = targetEmail.trim().toLowerCase();
    const validated = validateLoginInput({
      email: normalizedIdentifier,
      password: checkPassword ?? "",
    });
    if (!validated.ok || !validated.data) {
      const msg =
        validated.error ||
        tr("Periksa kembali email/username dan kata sandi Anda.", "Please check your identifier and password.");
      setErrorMsg(msg);
      return;
    }

    if (turnstileSiteKey && !turnstileToken) {
      setErrorMsg("Mohon selesaikan verifikasi keamanan Cloudflare Turnstile terlebih dahulu.");
      return;
    }

    // Store ONLY login identifier when Remember Me is enabled — NEVER password
    if (typeof window !== "undefined") {
      try {
        if (rememberMe) {
          window.localStorage.setItem(
            REMEMBERED_IDENTIFIER_STORAGE_KEY,
            JSON.stringify({ identifier: validated.data.email, remember: true })
          );
        } else {
          window.localStorage.removeItem(REMEMBERED_IDENTIFIER_STORAGE_KEY);
        }
      } catch {
        // ignore storage errors
      }
    }

    setLoading(true);
    try {
      const res = await loginWithRole(
        undefined,
        validated.data.email,
        validated.data.password,
        rememberMe,
        turnstileToken || undefined
      );
      if (!res || !res.ok) {
        const msg =
          res?.error || tr("Email/username atau kata sandi salah.", "Incorrect credentials.");
        setErrorMsg(msg);
        setLoading(false);
        return;
      }

      const loggedUser = res.data as UserAccount | undefined;
      const resolvedRole: UserRole = loggedUser?.role || "trainee";
      const roleLabel = ROLE_LABELS[resolvedRole];
      notify({
        type: "success",
        title: tr("Berhasil Masuk", "Signed In"),
        message: tr(
          `Selamat datang, ${loggedUser?.fullName || roleLabel.id}.`,
          `Welcome, ${loggedUser?.fullName || roleLabel.en}.`
        ),
        category: "Auth",
      });

      const nextParam =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("next")
          : null;
      const targetRoute =
        loggedUser?.accountStatus === "Pending Profile Completion" ||
        loggedUser?.profileStatus === "Incomplete"
          ? "/profile/complete"
          : resolveSafePostLoginRoute(nextParam, resolvedRole);
      dispatchNavigationStart(targetRoute);

      // Use clean full-document navigation so browser sends the new HttpOnly cookie directly
      // without hitting any stale Next.js App Router unauthenticated RSC redirect cache on CDN/Edge.
      if (typeof window !== "undefined") {
        window.location.replace(targetRoute);
        setTimeout(() => {
          setLoading(false);
        }, 6000);
      }
    } catch {
      setErrorMsg(
        tr(
          "Tidak dapat terhubung ke server. Periksa koneksi internet Anda.",
          "Could not connect to server. Please check your internet connection."
        )
      );
      setLoading(false);
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void executeLogin(email, password);
  };

  return (
    <div className="min-h-[100dvh] bg-slate-50 text-slate-900 flex flex-col justify-between p-4 sm:p-6">
      <header className="max-w-lg w-full mx-auto flex items-center justify-between gap-3 py-1">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900 transition"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{tr("Beranda", "Home")}</span>
        </Link>
        <LanguageSwitcher compact />
      </header>

      <main className="max-w-lg w-full mx-auto my-6">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8 space-y-6">
          <div className="text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl border border-slate-200 bg-slate-50 p-2 flex items-center justify-center mx-auto">
              <img
                src="/logo.png"
                alt="MEGAVISION Logo"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="space-y-1">
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                {tr("Masuk ke Akun", "Sign In")}
              </h1>
              <p className="text-sm text-slate-600">
                {tr(
                  "Masukkan email dan kata sandi akun yang terdaftar. Peran dan dashboard akan diarahkan otomatis.",
                  "Enter your registered email and password. Your role and portal will open automatically."
                )}
              </p>
            </div>
          </div>

          {!errorMsg && redirectNext && (redirectNext.startsWith("/quiz/play/") || redirectNext.startsWith("/meetings/")) && (
            <div className="p-3.5 rounded-xl border border-blue-200 bg-blue-50 text-blue-900 text-xs sm:text-sm font-medium">
              {redirectNext.startsWith("/quiz/play/")
                ? tr(
                    "Silakan masuk dengan akun LMS Anda untuk melanjutkan mengerjakan Quiz / Games / TTS dari kode tersebut.",
                    "Please sign in with your LMS account to continue to the Quiz / Games / Crossword."
                  )
                : tr(
                    "Silakan masuk dengan akun LMS Anda untuk bergabung ke ruang Kelas Online.",
                    "Please sign in with your LMS account to join the Online Class room."
                  )}
            </div>
          )}

          {sessionExpiredNotice && !errorMsg && (
            <div
              role="status"
              className="p-3.5 rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-xs sm:text-sm font-medium flex items-start gap-2.5"
            >
              <Clock className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <span>
                {sessionExpiredNotice === "password_changed"
                  ? tr(
                      "Kata sandi Anda telah diperbarui. Demi keamanan, seluruh sesi aktif diinvalidasi — silakan masuk kembali dengan kata sandi baru.",
                      "Your password was changed. Active sessions have been invalidated for security — please sign in with your new password."
                    )
                  : tr(
                      "Sesi login 24 jam Anda telah berakhir. Identitas login Anda tetap diingat; silakan masukkan kata sandi kembali.",
                      "Your 24-hour login session has expired. Please re-authenticate to continue."
                    )}
              </span>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="p-3.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-sm font-medium flex items-start gap-2.5"
            >
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleFormSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="login-email" className="block text-sm font-semibold text-slate-800">
                {tr("Email atau Username", "Email or Username")}
              </label>
              <div className="relative">
                <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 w-5 h-5" />
                <input
                  id="login-email"
                  name="username"
                  type="text"
                  inputMode="email"
                  required
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@lms.id atau username"
                  className="w-full pl-11 pr-4 py-3 rounded-xl bg-white border border-slate-300 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 outline-none transition"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="login-password" className="block text-sm font-semibold text-slate-800">
                {tr("Kata Sandi", "Password")}
              </label>
              <div className="relative">
                <KeyRound className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 w-5 h-5" />
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={tr("Masukkan kata sandi", "Enter password")}
                  className="w-full pl-11 pr-12 py-3 rounded-xl bg-white border border-slate-300 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 outline-none transition"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={
                    showPassword
                      ? tr("Sembunyikan kata sandi", "Hide password")
                      : tr("Lihat kata sandi", "Show password")
                  }
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition"
                >
                  {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
            </div>

            <label className="flex items-center gap-2.5 cursor-pointer select-none text-sm text-slate-700 pt-0.5">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 accent-blue-600"
              />
              <span>{tr("Ingat Saya Pada Perangkat Ini", "Remember Me on This Device")}</span>
            </label>

            {turnstileSiteKey && (
              <TurnstileWidget
                siteKey={turnstileSiteKey}
                onToken={setTurnstileToken}
              />
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold py-3.5 px-4 rounded-xl shadow-sm transition disabled:opacity-70 text-base"
            >
              {loading ? (
                <ActionLoading
                  inline
                  tone="dark"
                  label={tr("Sedang Masuk...", "Signing In...")}
                />
              ) : (
                <>
                  <LogIn className="w-5 h-5 shrink-0" />
                  <span>{tr("Masuk", "Sign In")}</span>
                </>
              )}
            </button>

            <div className="relative py-1">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-slate-200" />
              </div>
              <div className="relative flex justify-center text-xs">
                <span className="bg-white px-2.5 text-slate-400">
                  {tr("atau", "or")}
                </span>
              </div>
            </div>

            <a
              href={`/api/auth/google/start?mode=login${redirectNext ? `&next=${encodeURIComponent(redirectNext)}` : ""}`}
              className="w-full flex items-center justify-center gap-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold py-3 px-4 text-sm transition"
            >
              <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-slate-100 text-xs font-bold text-slate-700 border border-slate-200">
                G
              </span>
              <span>Continue with Google</span>
            </a>
            {!googleOAuthEnabled && (
              <p className="text-[11px] text-center text-slate-400">
                {tr(
                  "Akun Google hanya berlaku untuk akun LMS yang sudah dihubungkan di Profil Saya.",
                  "Google Sign-In works after connecting Google in Profile Settings."
                )}
              </p>
            )}
          </form>

          <div className="pt-4 border-t border-slate-100 text-center space-y-2">
            <p className="text-xs text-slate-500">
              {tr(
                "Punya Kode Unik atau QR Barcode Quiz / Games / TTS?",
                "Have a Unique Code or QR Barcode for Quiz / Games / Crossword?"
              )}
            </p>
            <Link
              href="/quiz/play"
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-purple-50 hover:bg-purple-100 border border-purple-200 text-purple-800 text-xs font-bold transition"
            >
              <span>
                {tr(
                  "Masuk Pakai Kode Unik atau Scan QR Barcode",
                  "Enter Unique Code or Scan QR Barcode"
                )}
              </span>
            </Link>
            <p className="text-[11px] text-slate-400">
              {tr(
                "Semua peserta wajib masuk ke akun LMS sebelum mengerjakan.",
                "All participants must sign in to an LMS account before starting."
              )}
            </p>
          </div>
        </div>
      </main>

      <footer className="max-w-lg w-full mx-auto py-2 text-center text-xs text-slate-500">
        @{currentYear} Training Center Megavision
      </footer>
    </div>
  );
}
