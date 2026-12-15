"use client";

import {
  ArrowRight,
  Award,
  Bell,
  BookOpen,
  CalendarRange,
  ChevronLeft,
  Database,
  Gamepad2,
  Globe,
  GraduationCap,
  Home,
  LayoutDashboard,
  LayoutGrid,
  Library,
  Lock,
  LogIn,
  LogOut,
  Menu,
  Radio,
  RefreshCw,
  Settings,
  ShieldAlert,
  UserCog,
  Users,
  Video,
  X,
} from "lucide-react";
import { useFeedback } from "@/context/FeedbackContext";
import { useLanguage } from "@/context/LanguageContext";
import { translateIdToEn } from "@/lib/i18n-dictionary";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { PageTransitionFrame, ScrollProgressRule } from "@/components/motion/MotionPrimitives";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  useLMS,
  buildTraineeModuleTranscript,
  buildUnifiedModuleQueue,
  isUnifiedQueueItemCompleted,
  UserRole,
  ROLE_ROUTE_PERMISSIONS,
  ROLE_DEFAULT_ROUTES,
  ROLE_METADATA,
} from "@/context/LMSContext";
import { PageLoadingView } from "@/components/PageLoadingView";
import { dispatchNavigationStart } from "@/components/LoadingIndicators";
import { isPublicQuizCodeEntryPage } from "@/lib/public-routes";
import {
  REPOSITORY_GROUPS,
  canAccessRepositoryGroup,
} from "@/lib/lms-repository";

type TraineePortalSection = "dashboard" | "learn" | "grades";

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const pathname = usePathname();
  const router = useRouter();
  const {
    currentUser,
    isAuthenticated,
    isStoreHydrated,
    sessionCheckError,
    retrySessionHydration,
    logout,
    modules,
    materials,
    moduleWeights,
    moduleEnabledCategories,
    quizPackages,
    schedules,
    enrollments,
    reports,
    assessmentSubmissions,
    getQuizPackagesForModule,
    storageError,
    clearStorageError,
    actionNotice,
    clearActionNotice,
  } = useLMS();
  const { notify, confirm, unreadCount, setDrawerOpen } = useFeedback();
  const { language, t, tr } = useLanguage();
  const trAuto = (text: string) => (language === "en" ? translateIdToEn(text) : text);

  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const recheckedPathRef = useRef<string | null>(pathname || null);

  useEffect(() => {
    setMounted(true);
    try {
      setSidebarCollapsed(window.localStorage.getItem("lms_sidebar_collapsed") === "1");
    } catch {
      // ignore
    }
  }, []);

  const toggleSidebarCollapsed = () => {
    const next = !sidebarCollapsed;
    setSidebarCollapsed(next);
    try { window.localStorage.setItem("lms_sidebar_collapsed", next ? "1" : "0"); } catch {}
  };

  // Public Information Dashboard, Login Page, Quiz Code Entry, Authenticated Quiz Player, and Print Views render standalone without Workspace shell
  const isPrintRoute = pathname?.startsWith("/print");
  const isPublicRoute =
    !pathname ||
    pathname === "/" ||
    pathname === "/login" ||
    isPublicQuizCodeEntryPage(pathname) ||
    (isAuthenticated && Boolean(pathname?.startsWith("/quiz/play/")));

  useEffect(() => {
    if (isAuthenticated) {
      recheckedPathRef.current = null;
      return;
    }
    if (!mounted || !isStoreHydrated || sessionCheckError || isPublicRoute || isPrintRoute) {
      return;
    }
    const targetPath = pathname || "";
    if (targetPath && recheckedPathRef.current !== targetPath) {
      recheckedPathRef.current = targetPath;
      void retrySessionHydration();
    }
  }, [
    isAuthenticated,
    mounted,
    isStoreHydrated,
    sessionCheckError,
    isPublicRoute,
    isPrintRoute,
    pathname,
    retrySessionHydration,
  ]);
  if (isPublicRoute || isPrintRoute) {
    return <>{children}</>;
  }

  // Protected Workspace routes stay on branded loading view until BOTH mount and server session hydration complete
  if (!mounted || !isStoreHydrated) {
    return (
      <PageLoadingView
        variant={
          pathname?.startsWith("/quiz/")
            ? "quiz"
            : pathname?.startsWith("/modules/")
              ? "module"
              : "workspace"
        }
        fullScreen
        title={tr("Menyiapkan Workspace LMS...", "Preparing LMS Workspace...")}
        subtitle={tr(
          "Memverifikasi sesi peran aktif dan menyinkronkan data pelatihan MEGAVISION TC 2026...",
          "Verifying active role session and syncing MEGAVISION TC 2026 training data..."
        )}
      />
    );
  }

  // Calculate pending approvals for Kepala Admin indicator with null-safety
  const pendingModulesCount = (modules || []).filter(
    (m) => m?.verificationStatus === "Pending Verification"
  ).length;
  const pendingGradingCount = (assessmentSubmissions || []).filter(
    (s) => s?.reviewStatus === "pending_review"
  ).length;
  const totalPendingApprovals = pendingModulesCount;

  const navIconByHref: Record<string, React.ComponentType<{ className?: string }>> = {
    "/dashboard": currentUser?.role === "admin" ? Home : LayoutDashboard,
    "/repository": Database,
    "/schedule": CalendarRange,
    "/meetings": Video,
    "/kelas-online-local": Radio,
    "/library": Library,
    "/modules": BookOpen,
    "/quiz": Gamepad2,
    "/users-data": Users,
    "/trainee-portal": GraduationCap,
    "/settings": Settings,
    "/profile": UserCog,
  };

  const allNavItems = [
    {
      href: "/dashboard",
      label: currentUser?.role === "admin" ? tr("Beranda", "Home") : t("nav.dashboard"),
      badge:
        currentUser?.role === "kepala_admin" && totalPendingApprovals > 0
          ? totalPendingApprovals
          : undefined,
    },
    {
      href: "/trainee-portal",
      label: t("nav.traineePortal"),
    },
    {
      href: "/modules",
      label: t("nav.modules"),
      badge:
        pendingModulesCount + pendingGradingCount > 0
          ? pendingModulesCount + pendingGradingCount
          : undefined,
    },
    {
      href: "/schedule",
      label: t("nav.schedule"),
    },
    {
      href: "/meetings",
      label: t("nav.meetings"),
    },
    {
      href: "/kelas-online-local",
      label: tr("Kelas Online Local", "Local Online Class"),
    },
    {
      href: "/library",
      label: t("nav.library"),
    },
    {
      href: "/users-data",
      label: t("nav.usersData"),
    },
    {
      href: "/repository",
      label: t("nav.repository"),
      badge:
        totalPendingApprovals + pendingGradingCount > 0
          ? totalPendingApprovals + pendingGradingCount
          : undefined,
    },
    {
      href: "/settings",
      label: t("nav.settings"),
    },
    {
      href: "/profile",
      label: t("nav.profile"),
    },
  ];

  // Transient network/server failure during session check: allow retrying in place instead of falsely showing "Silakan Masuk Dulu"
  if (!isAuthenticated && sessionCheckError) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white max-w-none w-full p-7 sm:p-8 rounded-2xl border border-slate-200 shadow-sm text-center space-y-6">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto">
            <RefreshCw className="w-6 h-6" />
          </div>

          <div className="space-y-2">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              {tr("Gagal Memuat Halaman", "Failed to Load Page")}
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              {tr(
                sessionCheckError,
                "The connection to the server was interrupted while verifying your session. Please try again."
              )}
            </p>
          </div>

          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              onClick={() => void retrySessionHydration()}
              className="w-full flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold py-3 px-4 rounded-xl shadow-xs transition text-sm"
            >
              <RefreshCw className="w-4 h-4" />
              {tr("Coba Muat Ulang", "Try Again")}
            </button>

            <Link
              href="/"
              className="w-full flex items-center justify-center gap-2 bg-white hover:bg-slate-50 text-slate-700 font-medium py-3 px-4 rounded-xl border border-slate-200 transition text-sm"
            >
              <Globe className="w-4 h-4 text-slate-500" />
              {tr("Kembali ke Beranda", "Back to Home")}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // If definitively not authenticated (401), guard internal routes and preserve ?next=... return path
  if (!isAuthenticated) {
    const currentSearch = typeof window !== "undefined" ? window.location.search : "";
    const returnTarget = pathname ? `${pathname}${currentSearch}` : "";
    const loginHref =
      returnTarget && returnTarget.startsWith("/") && !returnTarget.startsWith("/login")
        ? `/login?next=${encodeURIComponent(returnTarget)}`
        : "/login";

    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white max-w-none w-full p-7 sm:p-8 rounded-2xl border border-slate-200 shadow-sm text-center space-y-6">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>

          <div className="space-y-2">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              {tr("Silakan Masuk Dulu", "Please Sign In First")}
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              {tr(
                "Masuk dengan akun Anda untuk membuka materi pelatihan, jadwal, dan sertifikat.",
                "Sign in with your account to access training materials, schedules, and certificates."
              )}
            </p>
          </div>

          <div className="space-y-2.5 pt-1">
            <Link
              href={loginHref}
              className="w-full flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold py-3 px-4 rounded-xl shadow-xs transition text-sm"
            >
              <LogIn className="w-4 h-4" />
              {tr("Masuk", "Sign In")}
            </Link>

            <Link
              href="/"
              className="w-full flex items-center justify-center gap-2 bg-white hover:bg-slate-50 text-slate-700 font-medium py-3 px-4 rounded-xl border border-slate-200 transition text-sm"
            >
              <Globe className="w-4 h-4 text-slate-500" />
              {tr("Kembali ke Beranda", "Back to Home")}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const activeRole: UserRole =
    isAuthenticated &&
    currentUser?.role &&
    ROLE_METADATA[currentUser.role]
      ? currentUser.role
      : "trainee";
  const roleMeta = ROLE_METADATA[activeRole] || ROLE_METADATA["trainee"];
  const userPermittedRoutes = ROLE_ROUTE_PERMISSIONS[activeRole] || [];
  const isRouteAllowed = (routes: string[], currentPath: string | null) => {
    if (!currentPath) return false;
    return routes.some(
      (route) => currentPath === route || currentPath.startsWith(`${route}/`)
    );
  };
  const isAuthorized = isRouteAllowed(userPermittedRoutes, pathname);
  const isTraineeLearnArea =
    pathname === "/trainee-portal/learn" ||
    Boolean(pathname?.startsWith("/trainee-portal/learn/"));
  const isTraineeGradesArea =
    pathname === "/trainee-portal/grades" ||
    Boolean(pathname?.startsWith("/trainee-portal/grades/"));
  const isTraineeTranscriptDetail = Boolean(
    pathname?.startsWith("/trainee-portal/transcript")
  );
  const isInTraineeArea =
    pathname === "/trainee-portal" ||
    isTraineeLearnArea ||
    isTraineeGradesArea ||
    isTraineeTranscriptDetail;
  const isInRepositoryArea =
    pathname === "/repository" || pathname?.startsWith("/repository/");
  const authorizedRepoGroups = REPOSITORY_GROUPS.filter((g) =>
    canAccessRepositoryGroup(activeRole, g.id)
  );
  const activeTraineeTabOnPage: TraineePortalSection =
    isTraineeGradesArea || isTraineeTranscriptDetail
      ? "grades"
      : isTraineeLearnArea
        ? "learn"
        : "dashboard";

  // Safe Trainee & User identity resolution (guards against null/undefined in SSR or state change)
  const userFullName =
    currentUser?.fullName ||
    (currentUser as any)?.name ||
    tr("Pengguna Megavision", "Megavision User");
  const userInitials = userFullName
    ? userFullName
      .split(" ")
      .filter(Boolean)
      .map((n: string) => n[0])
      .slice(0, 2)
      .join("")
      .toUpperCase()
    : "TC";

  // Filter sidebar nav items strictly based on role permissions
  const authorizedNavItems = allNavItems.filter((item) =>
    userPermittedRoutes.includes(item.href)
  );

  const traineeMatchedEnrollments = (enrollments || []).filter(
    (e) => Boolean(currentUser?.id) && e.traineeId === currentUser?.id
  );
  const traineePrimaryEnrollment = traineeMatchedEnrollments[0] || null;
  const traineeActiveModule = traineePrimaryEnrollment
    ? (modules || []).find((m) => m.id === traineePrimaryEnrollment.moduleId) || null
    : null;
  const traineeQueue = traineeActiveModule
    ? buildUnifiedModuleQueue({
        moduleId: traineeActiveModule.id,
        materials: materials || [],
        quizPackages: getQuizPackagesForModule(traineeActiveModule.id),
      })
    : [];
  const traineeSubmissions = traineePrimaryEnrollment
    ? (assessmentSubmissions || []).filter(
        (s) =>
          s.enrollmentId === traineePrimaryEnrollment.id ||
          (s.moduleId === traineePrimaryEnrollment.moduleId &&
            s.participantName.toLowerCase() ===
              traineePrimaryEnrollment.fullName.toLowerCase())
      )
    : [];
  const traineeCompletedQueueCount = traineePrimaryEnrollment
    ? traineeQueue.filter((item) =>
        isUnifiedQueueItemCompleted({
          item,
          completedMaterialIds: traineePrimaryEnrollment.completedMaterialIds || [],
          submissions: traineeSubmissions,
          enrollment: traineePrimaryEnrollment,
        })
      ).length
    : 0;

  const traineeTranscriptSummary = buildTraineeModuleTranscript({
    enrollments: traineeMatchedEnrollments,
    modules: modules || [],
    materials: materials || [],
    quizPackages: quizPackages || [],
    moduleWeights: moduleWeights || {},
    moduleEnabledCategories: moduleEnabledCategories || {},
    submissions: assessmentSubmissions || [],
    schedules: schedules || [],
  });

  const traineeSectionItems: {
    tab: TraineePortalSection;
    href: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: string;
  }[] = [
    {
      tab: "dashboard",
      href: "/trainee-portal",
      label: tr("Beranda", "Home"),
      icon: GraduationCap,
    },
    {
      tab: "learn",
      href: "/trainee-portal/learn",
      label: tr("Materi & Kuis", "Lessons & Quiz"),
      icon: BookOpen,
      badge:
        traineeQueue.length > 0
          ? `${traineeCompletedQueueCount}/${traineeQueue.length}`
          : undefined,
    },
    {
      tab: "grades",
      href: "/trainee-portal/grades",
      label: tr("Nilai & Sertifikat", "Grades & Certs"),
      icon: Award,
      badge:
        traineeTranscriptSummary.workedModulesCount > 0
          ? `${traineeTranscriptSummary.workedModulesCount}`
          : undefined,
    },
  ];

  const handleConfirmLogout = async () => {
    const ok = await confirm({
      title: tr("Keluar dari Akun?", "Sign Out?"),
      message: tr(
        "Apakah Anda yakin ingin keluar? Anda dapat masuk kembali kapan saja.",
        "Are you sure you want to sign out? You can sign back in anytime."
      ),
      confirmLabel: tr("Ya, Keluar", "Yes, Sign Out"),
      cancelLabel: tr("Batal", "Cancel"),
      variant: "warning",
    });
    if (!ok) return;
    await logout();
    notify({
      type: "info",
      title: tr("Berhasil Keluar", "Signed Out"),
      message: tr(
        "Anda sudah keluar dari akun MEGAVISION.",
        "You have been signed out of MEGAVISION."
      ),
      category: "Auth",
    });
    router.push("/login");
  };

  const mobileShortLabelByHref: Record<string, string> = {
    "/dashboard": activeRole === "admin" ? tr("Beranda", "Home") : "Dashboard",
    "/repository": tr("Pusat Data", "Data"),
    "/schedule": tr("Jadwal", "Schedule"),
    "/meetings": tr("Kelas Online", "Online Class"),
    "/kelas-online-local": tr("Kelas Local", "Local Class"),
    "/library": tr("Pustaka", "Library"),
    "/modules": tr("Modul", "Modules"),
    "/quiz": tr("Kuis", "Quiz"),
    "/users-data": tr("Peserta", "Learners"),
    "/trainee-portal": tr("Belajar", "Learn"),
    "/settings": tr("Setelan", "Settings"),
    "/profile": tr("Profil", "Profile"),
  };

  const mobileTraineeLabelByTab: Record<TraineePortalSection, string> = {
    dashboard: tr("Beranda", "Home"),
    learn: tr("Belajar", "Lessons"),
    grades: tr("Nilai", "Grades"),
  };

  const isNavHrefActive = (href: string) =>
    pathname === href || Boolean(pathname?.startsWith(`${href}/`));

  const useMobileOverflow = activeRole !== "trainee" && authorizedNavItems.length > 4;
  const primaryMobileNavItems = useMobileOverflow
    ? authorizedNavItems.slice(0, 4)
    : authorizedNavItems;
  const overflowMobileNavItems = useMobileOverflow
    ? authorizedNavItems.slice(4)
    : [];
  const isOverflowRouteActive = overflowMobileNavItems.some((item) =>
    isNavHrefActive(item.href)
  );
  const mobileNonTraineeColsClass =
    primaryMobileNavItems.length + 1 <= 2
      ? "grid-cols-2"
      : primaryMobileNavItems.length + 1 === 3
        ? "grid-cols-3"
        : primaryMobileNavItems.length + 1 === 4
          ? "grid-cols-4"
          : "grid-cols-5";
  const isTraineeMoreActive =
    mobileMoreOpen ||
    Boolean(pathname?.startsWith("/profile")) ||
    Boolean(pathname?.startsWith("/library"));

  const activePageTitle = (() => {
    if (isInTraineeArea) {
      if (isTraineeTranscriptDetail) return tr("Nilai & Sertifikat", "Grades & Certificate");
      return (
        traineeSectionItems.find((s) => s.tab === activeTraineeTabOnPage)?.label ||
        t("nav.traineePortal")
      );
    }
    if (
      pathname?.startsWith("/kelas-online-local/attendance") ||
      Boolean(pathname?.match(/^\/kelas-online-local\/[^/]+\/attendance$/))
    ) {
      return tr("Data Absensi Otomatis", "Auto Attendance Data");
    }
    const matched = allNavItems.find((item) => isNavHrefActive(item.href));
    if (matched) return matched.label;
    if (pathname?.startsWith("/quiz")) return tr("Kuis & Ujian", "Quiz & Exam");
    return "MEGAVISION";
  })();

  // Full-viewport immersive layout for Live Video Conference Room (Kelas Online & Kelas Online Local)
  const isLiveMeetingRoute = Boolean(
    pathname?.match(/^\/(?:meetings|kelas-online-local)\/[^/]+\/live$/)
  );
  if (isLiveMeetingRoute) {
    return <>{children}</>;
  }

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      <ScrollProgressRule />

      {/* Desktop Left Sidebar (hidden on mobile; mobile uses Bottom Navigation Bar + Menu Sheet) */}
      <aside className={`no-print hidden lg:flex lg:sticky lg:top-0 lg:h-screen z-30 shrink-0 flex-col border-r border-slate-200 bg-white shadow-[4px_0_16px_-12px_rgba(15,23,42,0.2)] transition-[width] duration-150 motion-reduce:transition-none ${sidebarCollapsed ? "w-[88px]" : "w-72 xl:w-80"}`}>
        {/* Brand Header */}
        <div className={`h-16 border-b border-white/50 flex items-center ${sidebarCollapsed ? "px-3 justify-center" : "px-4 justify-between"} gap-2`}>
          <div className={`flex items-center min-w-0 ${sidebarCollapsed ? "justify-center" : "gap-3"}`}>
            <div className="w-10 h-10 rounded-2xl border border-white/70 bg-white/70 backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_8px_20px_-12px_rgba(37,99,235,0.55)] p-1.5 flex items-center justify-center shrink-0">
              <img src="/logo.png" alt="MEGAVISION Logo" className="w-full h-full object-contain" />
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <div className="font-display font-bold text-sm tracking-tight text-slate-900 leading-none truncate">MEGAVISION</div>
                <div className="text-[11px] font-medium text-blue-600 mt-1 truncate">Training Center LMS</div>
              </div>
            )}
          </div>
          {!sidebarCollapsed && (
            <button type="button" onClick={toggleSidebarCollapsed} className="w-9 h-9 rounded-xl border border-white/70 bg-white/60 hover:bg-white/90 text-slate-500 hover:text-slate-800 shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_6px_14px_-10px_rgba(15,23,42,0.45)] flex items-center justify-center transition" title={tr("Kecilkan sidebar", "Collapse sidebar")} aria-label={tr("Kecilkan sidebar", "Collapse sidebar")}>
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
        </div>
        {sidebarCollapsed && (
          <div className="px-3 pt-3">
            <button type="button" onClick={toggleSidebarCollapsed} className="w-full h-10 rounded-xl border border-white/70 bg-white/60 hover:bg-white/90 text-slate-500 hover:text-slate-800 shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_6px_14px_-10px_rgba(15,23,42,0.45)] flex items-center justify-center transition" title={tr("Perluas sidebar", "Expand sidebar")} aria-label={tr("Perluas sidebar", "Expand sidebar")}>
              <Menu className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Role-Filtered Navigation Links */}
        <nav className={`flex-1 overflow-y-auto py-3 space-y-1 ${sidebarCollapsed ? "px-2" : "px-3"}`}>
          {activeRole === "trainee" ? (
            <>
              {traineeSectionItems.map((item) => {
                const isActive = isInTraineeArea && activeTraineeTabOnPage === item.tab;
                const NavIcon = item.icon;
                return (
                  <Link key={item.tab} href={item.href} onClick={() => { setMobileMoreOpen(false); dispatchNavigationStart(item.href); }} title={sidebarCollapsed ? item.label : undefined}
                    className={`group relative flex items-center rounded-xl text-sm transition-colors duration-150 motion-reduce:transition-none border ${sidebarCollapsed ? "justify-center px-2 py-3" : "justify-between px-3.5 py-3"} ${isActive ? "bg-blue-50 text-blue-700 font-semibold border-blue-100" : "bg-transparent text-slate-700 font-medium border-transparent hover:bg-slate-100"}`}>
                    {isActive && !sidebarCollapsed && <span className="absolute left-1.5 top-2.5 bottom-2.5 w-1 rounded-full bg-blue-600 shadow-[0_0_0_1px_rgba(255,255,255,0.7)]" />}
                    <div className={`flex items-center min-w-0 ${sidebarCollapsed ? "" : "gap-3 pl-0.5"}`}>
                      <span className={`shrink-0 flex items-center justify-center ${sidebarCollapsed ? "w-9 h-9 rounded-xl " + (isActive ? "bg-blue-50/80 shadow-[inset_0_1px_0_rgba(255,255,255,1),0_6px_12px_-10px_rgba(37,99,235,0.8)]" : "bg-white/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]") : ""}`}>
                        <NavIcon className={`w-[18px] h-[18px] ${isActive ? "text-blue-600" : "text-slate-500"}`} />
                      </span>
                      {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                    </div>
                  </Link>
                );
              })}
              <div className={`my-3 border-t border-white/50 ${sidebarCollapsed ? "mx-1" : "mx-2"}`} />
              {[{href:'/library',label:t('nav.library'),icon:Library,active:pathname?.startsWith('/library')},{href:'/meetings',label:t('nav.meetings'),icon:Video,active:Boolean(pathname?.startsWith('/meetings'))},{href:'/kelas-online-local',label:tr('Kelas Online Local','Local Online Class'),icon:Radio,active:Boolean(pathname?.startsWith('/kelas-online-local'))},{href:'/profile',label:t('nav.profile'),icon:UserCog,active:pathname?.startsWith('/profile')}].map((item)=>{
                const NavIcon=item.icon; const isActive=!!item.active; return (
                <Link key={item.href} href={item.href} onClick={() => { setMobileMoreOpen(false); dispatchNavigationStart(item.href); }} title={sidebarCollapsed ? item.label : undefined}
                  className={`group relative flex items-center rounded-xl text-sm transition-colors duration-150 motion-reduce:transition-none border ${sidebarCollapsed ? "justify-center px-2 py-3" : "justify-between px-3.5 py-3"} ${isActive ? "bg-blue-50 text-blue-700 font-semibold border-blue-100" : "bg-transparent text-slate-700 font-medium border-transparent hover:bg-slate-100"}`}>
                  {isActive && !sidebarCollapsed && <span className="absolute left-1.5 top-2.5 bottom-2.5 w-1 rounded-full bg-blue-600 shadow-[0_0_0_1px_rgba(255,255,255,0.7)]" />}
                  <div className={`flex items-center min-w-0 ${sidebarCollapsed ? "" : "gap-3 pl-0.5"}`}>
                    <span className={`shrink-0 flex items-center justify-center ${sidebarCollapsed ? "w-9 h-9 rounded-xl " + (isActive ? "bg-blue-50/80 shadow-[inset_0_1px_0_rgba(255,255,255,1),0_6px_12px_-10px_rgba(37,99,235,0.8)]" : "bg-white/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]") : ""}`}>
                      <NavIcon className={`w-[18px] h-[18px] ${isActive ? "text-blue-600" : "text-slate-500"}`} />
                    </span>
                    {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                  </div>
                </Link>
              );})}
              {traineeActiveModule && traineePrimaryEnrollment && !sidebarCollapsed && (
                <div className="mt-5 pt-4 border-t border-white/50 px-1 space-y-2">
                  <div className="text-xs font-medium text-slate-500 px-1">{tr("Sedang Dipelajari", "Currently Learning")}</div>
                  <div className="p-3.5 rounded-2xl bg-white/55 border border-white/70 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_10px_20px_-16px_rgba(15,23,42,0.35)] space-y-1.5">
                    <div className="text-xs font-semibold text-slate-900 leading-snug line-clamp-2">{traineeActiveModule.moduleTitle}</div>
                    <div className="text-xs text-slate-600 tabular-nums">{traineeCompletedQueueCount} / {traineeQueue.length} {tr("selesai", "completed")}</div>
                  </div>
                </div>
              )}
            </>
          ) : (
            authorizedNavItems.map((item) => {
              const NavIcon = navIconByHref[item.href] || Award;
              const isActive = isNavHrefActive(item.href);
              return (
                <div key={item.href} className="space-y-1">
                  <Link
                    href={item.href}
                    onClick={() => {
                      setMobileMoreOpen(false);
                      dispatchNavigationStart(item.href);
                    }}
                    title={sidebarCollapsed ? item.label : undefined}
                    className={`group relative flex items-center rounded-xl text-sm transition-colors duration-150 motion-reduce:transition-none border ${sidebarCollapsed ? "justify-center px-2 py-3" : "justify-between px-3.5 py-2.5"} ${isActive ? "bg-blue-50 text-blue-700 font-semibold border-blue-100" : "bg-transparent text-slate-700 font-medium border-transparent hover:bg-slate-100"}`}>
                    {isActive && !sidebarCollapsed && <span className="absolute left-1.5 top-2.5 bottom-2.5 w-1 rounded-full bg-blue-600 shadow-[0_0_0_1px_rgba(255,255,255,0.7)]" />}
                    <div className={`flex items-center min-w-0 ${sidebarCollapsed ? "" : "gap-3 pl-0.5"}`}>
                      <span className={`shrink-0 flex items-center justify-center ${sidebarCollapsed ? "w-9 h-9 rounded-xl " + (isActive ? "bg-blue-50/80 shadow-[inset_0_1px_0_rgba(255,255,255,1),0_6px_12px_-10px_rgba(37,99,235,0.8)]" : "bg-white/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]") : ""}`}>
                        <NavIcon className={`w-[18px] h-[18px] ${isActive ? "text-blue-600" : "text-slate-500"}`} />
                      </span>
                      {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                    </div>
                    {!sidebarCollapsed && item.badge !== undefined && (
                      <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full tabular-nums ${isActive ? "bg-blue-600 text-white shadow-sm" : "bg-amber-50/90 text-amber-700 border border-amber-200/80"}`}>{item.badge}</span>
                    )}
                    {sidebarCollapsed && item.badge !== undefined && (
                      <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-white text-[9px] font-bold flex items-center justify-center shadow">{item.badge}</span>
                    )}
                  </Link>
                  {item.href === "/repository" && isInRepositoryArea && authorizedRepoGroups.length > 0 && !sidebarCollapsed && (
                    <div className="ml-4 pl-2.5 border-l border-white/60 space-y-1 py-1">
                      {authorizedRepoGroups.map((grp) => {
                        const grpActive = grp.id === "overview" ? pathname === "/repository" : grp.id === "master" ? pathname?.startsWith("/repository/master") : pathname === grp.href || pathname?.startsWith(`${grp.href}/`);
                        return (
                          <Link key={grp.id} href={grp.href} onClick={() => { setMobileMoreOpen(false); dispatchNavigationStart(grp.href); }}
                            className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-[13px] transition-colors duration-150 motion-reduce:transition-none border ${grpActive ? "bg-blue-50 text-blue-700 font-semibold border-blue-100" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 border-transparent"}`}>
                            <span className="truncate">{grp.label}</span>

                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </nav>

        {/* Sidebar Footer: User Info + Logout */}
        <div className={`p-3 border-t border-white/50 ${sidebarCollapsed ? "space-y-2" : "space-y-2"}`}>
          <Link
            href="/profile"
            onClick={() => {
              setMobileMoreOpen(false);
              dispatchNavigationStart("/profile");
            }}
            title={sidebarCollapsed ? userFullName : t("shell.profileSecurity")}
            className={`group flex items-center rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 transition-colors duration-150 motion-reduce:transition-none ${sidebarCollapsed ? "justify-center p-2" : "gap-3 px-3 py-2.5"}`}>
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-slate-800 to-slate-900 text-white font-semibold text-xs flex items-center justify-center shrink-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.25),0_8px_14px_-10px_rgba(15,23,42,0.9)]">
              {userInitials}
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 truncate">{userFullName}</div>
                <div className="text-[11px] text-slate-500 truncate">{trAuto(roleMeta.label)}</div>
              </div>
            )}
          </Link>
          <button
            type="button"
            onClick={() => { void handleConfirmLogout(); }}
            title={t("shell.logout")}
            className={`w-full flex items-center rounded-2xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 hover:text-rose-700 text-sm font-semibold transition-colors duration-150 motion-reduce:transition-none ${sidebarCollapsed ? "justify-center p-2.5" : "justify-center gap-2 px-3 py-2.5"}`}
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>{t("shell.logout")}</span>}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Single-Row Clean Header (solid bg avoids GPU backdrop-blur scroll lag on low-spec devices) */}
        <header className="no-print sticky top-0 z-30 bg-white border-b border-slate-200">
          <div className="px-3 sm:px-5 lg:px-6 h-16 flex items-center justify-between gap-3">
            {/* Left: Mobile Brand / Desktop Current Page Title */}
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="flex items-center gap-2 shrink-0 lg:hidden"
              >
                <div className="w-8 h-8 rounded-lg border border-slate-200 bg-slate-50 p-1 flex items-center justify-center shrink-0">
                  <img
                    src="/logo.png"
                    alt="MEGAVISION Logo"
                    className="w-full h-full object-contain"
                  />
                </div>
                <span className="font-display font-bold text-sm tracking-tight text-slate-900 truncate max-w-[140px]">
                  {activePageTitle}
                </span>
              </div>

              <div className="hidden lg:flex items-center gap-2.5 min-w-0">
                <span className="font-display font-bold text-base text-slate-900 truncate">
                  {activePageTitle}
                </span>
                <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200/80 whitespace-nowrap">
                  {trAuto(roleMeta.label)}
                </span>
              </div>
            </div>

            {/* Right: Language Switcher & Notifications */}
            <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
              <LanguageSwitcher />
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                title={tr("Notifikasi", "Notifications")}
                aria-label={tr("Buka Notifikasi", "Open Notifications")}
                className="relative w-10 h-10 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center transition"
              >
                <Bell className="w-[18px] h-[18px]" />
                {(unreadCount > 0 ||
                  (currentUser?.role === "kepala_admin" && totalPendingApprovals > 0)) && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-blue-600 border-2 border-white text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {unreadCount > 0 ? unreadCount : totalPendingApprovals}
                  </span>
                )}
              </button>


            </div>
          </div>
        </header>

        {/* Page Content (includes safe bottom clearance for Mobile Bottom Navigation Bar across < lg viewports) */}
        <main className="flex-1 overflow-x-hidden px-3.5 pt-3.5 sm:px-5 sm:pt-5 lg:px-6 lg:pt-6 pb-[calc(6.5rem+env(safe-area-inset-bottom))] lg:pb-8">
          {isAuthorized ? (
            <PageTransitionFrame routeKey={pathname || "page"}>
              {children}
            </PageTransitionFrame>
          ) : (
            <div className="w-full my-12 bg-white rounded-2xl p-7 sm:p-8 border border-slate-200 shadow-sm text-center space-y-5">
              <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto">
                <ShieldAlert className="w-6 h-6" />
              </div>

              <div className="space-y-1.5">
                <h2 className="text-xl font-bold text-slate-900">
                  {tr("Halaman Tidak Tersedia", "Page Unavailable")}
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  {language === "en" ? (
                    <>
                      The <strong className="text-slate-900">{trAuto(roleMeta.label)}</strong> account does not have access to this page.
                    </>
                  ) : (
                    <>
                      Akun <strong className="text-slate-900">{roleMeta.label}</strong> tidak memiliki akses ke halaman ini.
                    </>
                  )}
                </p>
              </div>

              <div className="flex flex-col gap-2.5 pt-1">
                <Link
                  href={ROLE_DEFAULT_ROUTES[activeRole] || "/dashboard"}
                  className="w-full flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm shadow-xs transition"
                >
                  <span>{tr("Kembali ke Halaman Utama", "Back to Main Page")}</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>

                <Link
                  href="/login"
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium text-sm transition"
                >
                  {tr("Ganti Akun", "Switch Account")}
                </Link>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* MOBILE BOTTOM SHEET MENU (Overflow menus, quick tools & logout for all roles) */}
      {mobileMoreOpen && (
        <div
          className="no-print fixed inset-0 z-40 lg:hidden bg-slate-900/45 flex items-end"
          onClick={() => setMobileMoreOpen(false)}
        >
          <div
            className="w-full bg-white rounded-t-3xl border-t border-slate-200 p-4 pb-[calc(5.75rem+env(safe-area-inset-bottom))] shadow-2xl space-y-4 max-h-[75dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-slate-300 mx-auto" />
            <div className="flex items-center justify-between px-1">
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-900 truncate">
                  {userFullName}
                </div>
                <div className="text-xs text-slate-500 truncate">
                  {trAuto(roleMeta.label)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                className="w-9 h-9 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0"
                aria-label={tr("Tutup Menu", "Close Menu")}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {overflowMobileNavItems.length > 0 && (
              <div className="grid grid-cols-2 gap-2.5">
                {overflowMobileNavItems.map((item) => {
                  const NavIcon = navIconByHref[item.href] || Award;
                  const isActive = isNavHrefActive(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => {
                        setMobileMoreOpen(false);
                        dispatchNavigationStart(item.href);
                      }}
                      className={`p-3 rounded-2xl border text-left flex items-center gap-2.5 transition ${
                        isActive
                          ? "bg-blue-50 border-blue-300 text-blue-700 font-semibold"
                          : "bg-slate-50/70 border-slate-200 text-slate-700"
                      }`}
                    >
                      <NavIcon
                        className={`w-4 h-4 shrink-0 ${
                          isActive ? "text-blue-600" : "text-slate-500"
                        }`}
                      />
                      <span className="text-xs leading-tight flex-1">{item.label}</span>
                      {item.badge !== undefined && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800">
                          {item.badge}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            )}

            {activeRole === "trainee" && (
              <>
                <Link
                  href="/kelas-online-local"
                  onClick={() => {
                    setMobileMoreOpen(false);
                    dispatchNavigationStart("/kelas-online-local");
                  }}
                  className={`p-3.5 rounded-2xl border flex items-center gap-3 transition ${
                    pathname?.startsWith("/kelas-online-local")
                      ? "bg-blue-50 border-blue-300 text-blue-700"
                      : "bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100"
                  }`}
                >
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      pathname?.startsWith("/kelas-online-local")
                        ? "bg-blue-600 text-white"
                        : "bg-emerald-50 text-emerald-600 border border-emerald-100"
                    }`}
                  >
                    <Radio className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold leading-tight">
                      {tr("Kelas Online Local", "Local Online Class")}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5 truncate">
                      {tr(
                        "Tatap muka WebRTC lokal, background cam & absensi otomatis",
                        "Local WebRTC class, virtual cam background & auto attendance"
                      )}
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                </Link>
                <Link
                  href="/library"
                  onClick={() => {
                    setMobileMoreOpen(false);
                    dispatchNavigationStart("/library");
                  }}
                  className={`p-3.5 rounded-2xl border flex items-center gap-3 transition ${
                    pathname?.startsWith("/library")
                      ? "bg-blue-50 border-blue-300 text-blue-700"
                      : "bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100"
                  }`}
                >
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      pathname?.startsWith("/library")
                        ? "bg-blue-600 text-white"
                        : "bg-blue-50 text-blue-600 border border-blue-100"
                    }`}
                  >
                    <Library className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold leading-tight">
                      {t("nav.library")}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5 truncate">
                      {tr(
                        "Video tutorial, PDF, modul kerja & panduan",
                        "Video tutorials, PDFs, work modules & guides"
                      )}
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                </Link>
              </>
            )}

            {activeRole === "trainee" && traineeActiveModule && traineePrimaryEnrollment && (
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold text-slate-500">
                    {tr("Program Aktif Saya", "My Active Program")}
                  </span>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-blue-600 text-white">
                    {traineeActiveModule.moduleCode}
                  </span>
                </div>
                <div className="text-xs font-semibold text-slate-900 leading-snug line-clamp-2">
                  {traineeActiveModule.moduleTitle}
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  {tr(
                    `${traineeCompletedQueueCount} / ${traineeQueue.length} item selesai • KKM ${traineeActiveModule.passingGrade}`,
                    `${traineeCompletedQueueCount} / ${traineeQueue.length} items done • Pass ${traineeActiveModule.passingGrade}`
                  )}
                </div>
              </div>
            )}

            {isInRepositoryArea && authorizedRepoGroups.length > 0 && (
              <div className="pt-2 border-t border-slate-100 space-y-2">
                <div className="text-[11px] font-semibold text-slate-500 px-1">
                  {tr("Kategori Pusat Data", "Data Hub Categories")}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {authorizedRepoGroups.map((grp) => {
                    const grpActive =
                      grp.id === "overview"
                        ? pathname === "/repository"
                        : grp.id === "master"
                          ? pathname?.startsWith("/repository/master")
                          : pathname === grp.href;
                    return (
                      <Link
                        key={grp.id}
                        href={grp.href}
                        onClick={() => {
                          setMobileMoreOpen(false);
                          dispatchNavigationStart(grp.href);
                        }}
                        className={`p-2 rounded-xl border text-[11px] font-semibold truncate ${
                          grpActive
                            ? "bg-blue-600 border-blue-600 text-white"
                            : "bg-white border-slate-200 text-slate-700"
                        }`}
                      >
                        {trAuto(grp.label)}
                      </Link>
                    );
                  })}
                </div>
              </div>
            )}

            {activeRole !== "trainee" && isInTraineeArea && (
              <div className="pt-2 border-t border-slate-100 space-y-2">
                <div className="text-[11px] font-semibold text-slate-500 px-1">
                  {tr("Sub-Menu Portal Peserta", "Trainee Portal Sub-Menu")}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {traineeSectionItems.map((sec) => {
                    const subActive = activeTraineeTabOnPage === sec.tab;
                    const Icon = sec.icon;
                    return (
                      <Link
                        key={sec.tab}
                        href={sec.href}
                        onClick={() => {
                          setMobileMoreOpen(false);
                          dispatchNavigationStart(sec.href);
                        }}
                        className={`p-2.5 rounded-xl border text-[11px] font-semibold flex flex-col items-center gap-1 ${
                          subActive
                            ? "bg-blue-600 border-blue-600 text-white"
                            : "bg-white border-slate-200 text-slate-700"
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                        <span>{mobileTraineeLabelByTab[sec.tab]}</span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="pt-2 border-t border-slate-100 space-y-2.5">
              <div className="grid grid-cols-1 gap-2">
                <Link
                  href="/profile"
                  onClick={() => {
                    setMobileMoreOpen(false);
                    dispatchNavigationStart("/profile");
                  }}
                  className={`py-3 px-3 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition ${
                    pathname?.startsWith("/profile")
                      ? "bg-blue-600 text-white"
                      : "bg-blue-50 hover:bg-blue-100 text-blue-700"
                  }`}
                >
                  <UserCog className="w-4 h-4 shrink-0" />
                  <span className="truncate">{t("nav.profile")}</span>
                </Link>
              </div>
              <button
                type="button"
                onClick={() => {
                  setMobileMoreOpen(false);
                  void handleConfirmLogout();
                }}
                className="w-full py-3 px-3 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 text-sm font-semibold flex items-center justify-center gap-2 transition"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>{t("profile.logoutButton")}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* NATIVE MOBILE APP BOTTOM NAVIGATION BAR (< lg) */}
      <nav
        aria-label={tr("Navigasi Bawah Mobile", "Mobile Bottom Navigation")}
        className="no-print fixed bottom-0 inset-x-0 z-40 lg:hidden border-t border-white/70 bg-white/75 backdrop-blur-md shadow-[0_-8px_24px_-12px_rgba(15,23,42,0.28)] pb-[max(0.35rem,env(safe-area-inset-bottom))]"
      >
        {activeRole === "trainee" ? (
          <div className="grid grid-cols-5 h-16 w-full">
            {traineeSectionItems.map((item) => {
              const isActive =
                isInTraineeArea && activeTraineeTabOnPage === item.tab;
              const NavIcon = item.icon;
              return (
                <Link
                  key={item.tab}
                  href={item.href}
                  onClick={() => {
                    setMobileMoreOpen(false);
                    dispatchNavigationStart(item.href);
                  }}
                  aria-current={isActive ? "page" : undefined}
                  className={`relative flex flex-col items-center justify-center gap-1 px-1 transition-[transform,color] duration-200 motion-reduce:transition-none active:translate-y-0.5 active:scale-95 ${
                    isActive
                      ? "-translate-y-1 text-blue-700 font-semibold"
                      : "translate-y-0 text-slate-500 hover:text-slate-800 font-medium"
                  }`}
                >
                  {isActive && (
                    <span className="absolute top-0 w-8 h-0.5 rounded-full bg-blue-600" />
                  )}
                  <div className={`relative flex h-8 w-10 items-center justify-center rounded-xl border transition-[transform,background-color] duration-200 motion-reduce:transition-none ${
                    isActive
                      ? "border-white/80 bg-white/80 shadow-[inset_0_1px_0_rgba(255,255,255,1),0_6px_14px_-10px_rgba(37,99,235,0.65)]"
                      : "border-transparent bg-transparent"
                  }`}>
                    <NavIcon className="w-5 h-5" />
                    {item.badge !== undefined && (
                      <span
                        className={`absolute -top-1.5 -right-3 px-1.5 py-0 rounded-full text-[9px] font-bold leading-tight tabular-nums ${
                          isActive
                            ? "bg-blue-600 text-white"
                            : "bg-slate-200 text-slate-700"
                        }`}
                      >
                        {item.badge.replace(" Modul", "")}
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] leading-none truncate max-w-full">
                    {mobileTraineeLabelByTab[item.tab]}
                  </span>
                </Link>
              );
            })}
            <Link
              href="/meetings"
              onClick={() => {
                setMobileMoreOpen(false);
                dispatchNavigationStart("/meetings");
              }}
              aria-current={pathname?.startsWith("/meetings") ? "page" : undefined}
              className={`relative flex flex-col items-center justify-center gap-1 px-1 transition-[transform,color] duration-200 motion-reduce:transition-none active:translate-y-0.5 active:scale-95 ${
                pathname?.startsWith("/meetings")
                  ? "-translate-y-1 text-blue-700 font-semibold"
                  : "translate-y-0 text-slate-500 hover:text-slate-800 font-medium"
              }`}
            >
              {pathname?.startsWith("/meetings") && (
                <span className="absolute top-0 w-8 h-0.5 rounded-full bg-blue-600" />
              )}
              <span className={`flex h-8 w-10 items-center justify-center rounded-xl border ${
                pathname?.startsWith("/meetings")
                  ? "border-white/80 bg-white/80 shadow-[inset_0_1px_0_rgba(255,255,255,1),0_6px_14px_-10px_rgba(37,99,235,0.65)]"
                  : "border-transparent bg-transparent"
              }`}>
                <Video className="w-5 h-5" />
              </span>
              <span className="text-[10px] leading-none truncate max-w-full">
                {tr("Kelas Online", "Online Class")}
              </span>
            </Link>
            <button
              type="button"
              onClick={() => setMobileMoreOpen((v) => !v)}
              aria-expanded={mobileMoreOpen}
              className={`relative flex flex-col items-center justify-center gap-1 px-1 transition-[transform,color] duration-200 motion-reduce:transition-none active:translate-y-0.5 active:scale-95 ${
                isTraineeMoreActive
                  ? "-translate-y-1 text-blue-700 font-semibold"
                  : "translate-y-0 text-slate-500 hover:text-slate-800 font-medium"
              }`}
            >
              {isTraineeMoreActive && (
                <span className="absolute top-0 w-8 h-0.5 rounded-full bg-blue-600" />
              )}
              <span className={`flex h-8 w-10 items-center justify-center rounded-xl border ${
                isTraineeMoreActive
                  ? "border-white/80 bg-white/80 shadow-[inset_0_1px_0_rgba(255,255,255,1),0_6px_14px_-10px_rgba(37,99,235,0.65)]"
                  : "border-transparent bg-transparent"
              }`}>
                <LayoutGrid className="w-5 h-5" />
              </span>
              <span className="text-[10px] leading-none truncate max-w-full">
                {tr("Lainnya", "More")}
              </span>
            </button>
          </div>
        ) : (
          <div className={`grid h-16 w-full ${mobileNonTraineeColsClass}`}>
            {primaryMobileNavItems.map((item) => {
              const NavIcon = navIconByHref[item.href] || Award;
              const isActive = isNavHrefActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => {
                    setMobileMoreOpen(false);
                    dispatchNavigationStart(item.href);
                  }}
                  aria-current={isActive ? "page" : undefined}
                  className={`relative flex flex-col items-center justify-center gap-1 px-1 transition-[transform,color] duration-200 motion-reduce:transition-none active:translate-y-0.5 active:scale-95 ${
                    isActive
                      ? "-translate-y-1 text-blue-700 font-semibold"
                      : "translate-y-0 text-slate-500 hover:text-slate-800 font-medium"
                  }`}
                >
                  {isActive && (
                    <span className="absolute top-0 w-8 h-0.5 rounded-full bg-blue-600" />
                  )}
                  <div className={`relative flex h-8 w-10 items-center justify-center rounded-xl border transition-[transform,background-color] duration-200 motion-reduce:transition-none ${
                    isActive
                      ? "border-white/80 bg-white/80 shadow-[inset_0_1px_0_rgba(255,255,255,1),0_6px_14px_-10px_rgba(37,99,235,0.65)]"
                      : "border-transparent bg-transparent"
                  }`}>
                    <NavIcon className="w-5 h-5" />
                    {item.badge !== undefined && (
                      <span
                        className={`absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full text-[9px] font-bold flex items-center justify-center tabular-nums ${
                          isActive
                            ? "bg-blue-600 text-white"
                            : "bg-amber-500 text-white"
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] leading-none truncate max-w-full">
                    {mobileShortLabelByHref[item.href] || item.label}
                  </span>
                </Link>
              );
            })}

            <button
              type="button"
              onClick={() => setMobileMoreOpen((v) => !v)}
              aria-expanded={mobileMoreOpen}
              className={`relative flex flex-col items-center justify-center gap-1 px-1 transition-[transform,color] duration-200 motion-reduce:transition-none active:translate-y-0.5 active:scale-95 ${
                mobileMoreOpen || isOverflowRouteActive
                  ? "-translate-y-1 text-blue-700 font-semibold"
                  : "translate-y-0 text-slate-500 hover:text-slate-800 font-medium"
              }`}
            >
              {(mobileMoreOpen || isOverflowRouteActive) && (
                <span className="absolute top-0 w-8 h-0.5 rounded-full bg-blue-600" />
              )}
              <span className={`flex h-8 w-10 items-center justify-center rounded-xl border ${
                mobileMoreOpen || isOverflowRouteActive
                  ? "border-white/80 bg-white/80 shadow-[inset_0_1px_0_rgba(255,255,255,1),0_6px_14px_-10px_rgba(37,99,235,0.65)]"
                  : "border-transparent bg-transparent"
              }`}>
                <LayoutGrid className="w-5 h-5" />
              </span>
              <span className="text-[10px] leading-none">{tr("Lainnya", "More")}</span>
            </button>
          </div>
        )}
      </nav>
    </div>
  );
};
