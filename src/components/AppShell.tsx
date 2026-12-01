"use client";

import {
  ArrowRight,
  Award,
  Bell,
  BookOpen,
  CalendarRange,
  Database,
  Gamepad2,
  Globe,
  GraduationCap,
  KeyRound,
  LayoutDashboard,
  LayoutGrid,
  Lock,
  LogIn,
  LogOut,
  MapPin,
  Settings,
  ShieldAlert,
  SquarePen,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { motion } from "framer-motion";
import { useFeedback } from "@/context/FeedbackContext";
import { PageTransitionFrame, ScrollProgressRule } from "@/components/motion/MotionPrimitives";
import { validateProfileUpdateInput } from "@/lib/lms-validation";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  useLMS,
  buildTraineeModuleTranscript,
  buildUnifiedModuleQueue,
  isUnifiedQueueItemCompleted,
  UserRole,
  GenderType,
  ROLE_ROUTE_PERMISSIONS,
  ROLE_DEFAULT_ROUTES,
  ROLE_METADATA,
} from "@/context/LMSContext";
import { PageLoadingView } from "@/components/PageLoadingView";
import { dispatchNavigationStart } from "@/components/LoadingIndicators";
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
    logout,
    updateOwnProfile,
    getCompanyName,
    getPlacementName,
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
    isStoreHydrated,
    storageError,
    clearStorageError,
    actionNotice,
    clearActionNotice,
  } = useLMS();
  const { notify, confirm, unreadCount, setDrawerOpen } = useFeedback();

  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [repoNavExpanded, setRepoNavExpanded] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [traineeTab, setTraineeTab] = useState<TraineePortalSection>("dashboard");
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [profilePhone, setProfilePhone] = useState("");
  const [profileGender, setProfileGender] = useState<GenderType>("Male");
  const [profilePassword, setProfilePassword] = useState("");
  const [profileConfirmPassword, setProfileConfirmPassword] = useState("");
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSavedMsg, setProfileSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncFromLocation = () => {
      const param = new URLSearchParams(window.location.search).get("tab");
      if (param === "learn" || param === "quiz") {
        setTraineeTab("learn");
      } else if (param === "grades" || param === "transcript") {
        setTraineeTab("grades");
      } else {
        setTraineeTab("dashboard");
      }
    };
    const handleCustomTabChange = (ev: Event) => {
      const next = (ev as CustomEvent<string>).detail;
      if (next === "learn" || next === "quiz") {
        setTraineeTab("learn");
      } else if (next === "grades" || next === "transcript") {
        setTraineeTab("grades");
      } else {
        setTraineeTab("dashboard");
      }
    };
    syncFromLocation();
    window.addEventListener("popstate", syncFromLocation);
    window.addEventListener("lms:trainee-tab-change", handleCustomTabChange);
    return () => {
      window.removeEventListener("popstate", syncFromLocation);
      window.removeEventListener("lms:trainee-tab-change", handleCustomTabChange);
    };
  }, [pathname, mounted]);

  // Public Information Dashboard, Login Page, and Print Views render standalone without Workspace shell
  const isPrintRoute = pathname?.startsWith("/print");
  const isPublicRoute = !pathname || pathname === "/" || pathname === "/login";
  if (isPublicRoute || isPrintRoute) {
    return <>{children}</>;
  }

  // Protected Workspace routes render branded skeleton during client session hydration
  if (!mounted) {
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
        title="Menyiapkan Workspace LMS..."
        subtitle="Memverifikasi sesi peran aktif dan menyinkronkan data pelatihan MEGAVISION TC 2026..."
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
    "/dashboard": LayoutDashboard,
    "/repository": Database,
    "/repository/users": UserCheck,
    "/schedule": CalendarRange,
    "/modules": BookOpen,
    "/quiz": Gamepad2,
    "/users-data": Users,
    "/trainee-portal": GraduationCap,
    "/settings": Settings,
  };

  const allNavItems = [
    {
      href: "/dashboard",
      label: "Dashboard & Analitik",
      badge: totalPendingApprovals > 0 ? totalPendingApprovals : undefined,
    },
    {
      href: "/repository",
      label: "Repository Data",
      badge:
        totalPendingApprovals + pendingGradingCount > 0
          ? totalPendingApprovals + pendingGradingCount
          : undefined,
    },
    {
      href: "/repository/users",
      label: "Kelola Data User",
    },
    {
      href: "/schedule",
      label: "Jadwal Pelatihan 2026",
    },
    {
      href: "/modules",
      label: "Modul, Silabus & Evaluasi",
      badge:
        pendingModulesCount + pendingGradingCount > 0
          ? pendingModulesCount + pendingGradingCount
          : undefined,
    },
    {
      href: "/users-data",
      label: "Data Peserta (Matriks)",
    },
    {
      href: "/trainee-portal",
      label: "Portal Peserta & Matriks Nilai",
    },
    {
      href: "/settings",
      label: "Master Data & Log Audit",
    },
  ];

  // If not authenticated, guard internal routes and show Minimalist Auth Gate
  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white max-w-md w-full p-8 rounded-2xl border border-slate-200 shadow-lg text-left space-y-6">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-slate-50 border border-slate-200 p-1.5 flex items-center justify-center shrink-0">
                <img
                  src="/logo.png"
                  alt="MEGAVISION Training Center"
                  className="w-full h-full object-contain"
                />
              </div>
              <div>
                <div className="font-display font-bold text-base tracking-tight text-slate-900">
                  MEGAVISION
                </div>
                <div className="text-[11px] font-medium text-blue-600">
                  Training Center LMS
                </div>
              </div>
            </div>
            <span className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-slate-100 text-slate-600">
              Akses RBAC
            </span>
          </div>

          <div>
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">
              Sesi Autentikasi Diperlukan
            </h1>
            <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
              Rute internal ini dilindungi kontrol akses berbasis peran untuk 4 aktor operasional Training Center.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-600 space-y-1.5">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <Lock className="w-3.5 h-3.5 text-blue-600" />
              <span>Akses Terproteksi</span>
            </div>
            <p>
              Masuk untuk mengakses modul silabus, jadwal batch FTTH, arena kuis &amp; TTS, serta transkrip sertifikasi.
            </p>
          </div>

          <div className="space-y-2.5">
            <Link
              href="/login"
              className="w-full flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2.5 px-4 rounded-xl shadow-xs transition text-xs"
            >
              <LogIn className="w-4 h-4" />
              Masuk ke Halaman Login
            </Link>

            <Link
              href="/"
              className="w-full flex items-center justify-center gap-2 bg-white hover:bg-slate-50 text-slate-700 font-medium py-2.5 px-4 rounded-xl border border-slate-200 transition text-xs"
            >
              <Globe className="w-3.5 h-3.5 text-blue-600" />
              Lihat Dashboard Informasi Publik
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
  const isTraineePortal = pathname === "/trainee-portal";
  const isTraineeTranscriptDetail = pathname?.startsWith("/trainee-portal/transcript");
  const isInTraineeArea = isTraineePortal || isTraineeTranscriptDetail;
  const isInRepositoryArea =
    pathname === "/repository" || pathname?.startsWith("/repository/");
  const authorizedRepoGroups = REPOSITORY_GROUPS.filter((g) =>
    canAccessRepositoryGroup(activeRole, g.id)
  );
  const activeTraineeTabOnPage: TraineePortalSection = isTraineeTranscriptDetail
    ? "grades"
    : traineeTab;

  // Safe Trainee & User identity resolution (guards against null/undefined in SSR or state change)
  const userFullName =
    currentUser?.fullName || (currentUser as any)?.name || "Pengguna Megavision";
  const userEmail = currentUser?.email || "user@megavision.net.id";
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
      href: "/trainee-portal?tab=dashboard",
      label: "Ringkasan Belajar",
      icon: GraduationCap,
    },
    {
      tab: "learn",
      href: "/trainee-portal?tab=learn",
      label: "Materi, Silabus & Quiz",
      icon: BookOpen,
      badge:
        traineeQueue.length > 0
          ? `${traineeCompletedQueueCount}/${traineeQueue.length}`
          : undefined,
    },
    {
      tab: "grades",
      href: "/trainee-portal?tab=grades",
      label: "Transkrip & Sertifikat",
      icon: Award,
      badge:
        traineeTranscriptSummary.workedModulesCount > 0
          ? `${traineeTranscriptSummary.workedModulesCount} Modul`
          : undefined,
    },
  ];

  const handleSelectTraineeSection = (tab: TraineePortalSection) => {
    setTraineeTab(tab);
    setMobileMoreOpen(false);
    const targetUrl = `/trainee-portal?tab=${tab}`;
    if (isTraineePortal && typeof window !== "undefined") {
      window.history.replaceState(null, "", targetUrl);
      window.dispatchEvent(new CustomEvent("lms:trainee-tab-change", { detail: tab }));
      return;
    }
    dispatchNavigationStart(targetUrl);
    router.push(targetUrl);
  };

  const openProfileModal = () => {
    setProfileName(userFullName);
    setProfilePhone(currentUser?.phoneNumber || "");
    setProfileGender(currentUser?.gender || "Male");
    setProfilePassword("");
    setProfileConfirmPassword("");
    setProfileError(null);
    setProfileSavedMsg(null);
    setProfileModalOpen(true);
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    setProfileSavedMsg(null);
    const validated = validateProfileUpdateInput({
      fullName: profileName,
      phoneNumber: profilePhone,
      password: profilePassword,
    });
    if (!validated.ok || !validated.data) {
      setProfileError(validated.error || "Input profil tidak valid.");
      return;
    }
    if (profilePassword || profileConfirmPassword) {
      if (profilePassword !== profileConfirmPassword) {
        setProfileError("Konfirmasi password tidak cocok.");
        return;
      }
    }
    updateOwnProfile({
      fullName: validated.data.fullName,
      phoneNumber: validated.data.phoneNumber,
      gender: profileGender,
      ...(validated.data.password ? { password: validated.data.password } : {}),
    });
    setProfilePassword("");
    setProfileConfirmPassword("");
    setProfileSavedMsg("Profil & pengaturan akun berhasil diperbarui!");
    notify({
      type: "success",
      title: "Profil Diperbarui",
      message: `Identitas akun ${validated.data.fullName} telah disinkronkan.`,
      category: "Profil",
    });
  };

  const handleConfirmLogout = async () => {
    const ok = await confirm({
      title: "Akhiri Sesi Operasional?",
      message:
        "Anda akan keluar dari workspace peran aktif saat ini dan cookie sesi aman akan dihapus.",
      confirmLabel: "Keluar Sekarang",
      cancelLabel: "Lanjutkan Sesi",
      variant: "warning",
    });
    if (!ok) return;
    await logout();
    notify({
      type: "info",
      title: "Sesi Diakhiri",
      message: "Anda telah keluar dari portal LMS Megavision.",
      category: "Auth",
    });
    router.push("/login");
  };

  const mobileShortLabelByHref: Record<string, string> = {
    "/dashboard": "Analitik",
    "/repository": "Repository",
    "/repository/users": "Kelola User",
    "/schedule": "Jadwal",
    "/modules": "Modul",
    "/quiz": "Quiz",
    "/users-data": "Peserta",
    "/trainee-portal": "Portal",
    "/settings": "Setelan",
  };

  const mobileTraineeLabelByTab: Record<TraineePortalSection, string> = {
    dashboard: "Ringkasan",
    learn: "Materi & Quiz",
    grades: "Transkrip",
  };

  const isNavHrefActive = (href: string) =>
    href === "/repository"
      ? pathname === "/repository" ||
        (Boolean(pathname?.startsWith("/repository/")) &&
          !pathname?.startsWith("/repository/users"))
      : pathname === href || Boolean(pathname?.startsWith(`${href}/`));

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

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      <ScrollProgressRule />

      {/* Desktop Left Sidebar (hidden on mobile; mobile uses Bottom Navigation Bar) */}
      <aside className="no-print hidden lg:flex lg:static inset-y-0 left-0 z-50 w-64 xl:w-72 shrink-0 bg-white border-r border-slate-200 flex-col">
        {/* Clean Brand Header */}
        <div className="px-4 h-16 border-b border-slate-100 flex items-center justify-between">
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
              <div className="text-[11px] font-medium text-blue-600 mt-1">
                Training Center LMS
              </div>
            </div>
          </Link>
        </div>

        {/* Active Operator Card */}
        <div className="p-3.5 mx-3 mt-3 mb-2 rounded-xl bg-slate-50/80 border border-slate-200/80">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-[11px] font-medium text-slate-500">
              Operator Aktif
            </span>
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200/60 truncate">
              {roleMeta.label}
            </span>
          </div>
          <div className="text-xs font-semibold text-slate-900 truncate">
            {userFullName}
          </div>
          <div className="text-[11px] text-slate-500 truncate">{userEmail}</div>
          <button
            type="button"
            onClick={openProfileModal}
            className="mt-2.5 inline-flex items-center gap-1.5 text-[11px] font-semibold text-blue-600 hover:text-blue-700 hover:underline"
          >
            <SquarePen className="w-3 h-3" />
            <span>Profil &amp; Keamanan</span>
          </button>
        </div>

        {/* Public Portal Quick Link */}
        <div className="px-3 pb-2">
          <Link
            href="/"
            className="flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium bg-slate-50 hover:bg-blue-50 text-slate-700 hover:text-blue-700 border border-slate-200/80 transition-colors group"
          >
            <span className="flex items-center gap-2">
              <Globe className="w-3.5 h-3.5 text-blue-600" />
              Portal Publik
            </span>
            <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-blue-600 group-hover:translate-x-0.5 transition-all" />
          </Link>
        </div>

        {/* Role-Filtered Navigation Links */}
        <nav className="flex-1 overflow-y-auto px-3 py-2 space-y-1">
          <div className="px-2.5 pb-1.5 text-[11px] font-medium text-slate-400">
            Menu {roleMeta.label}
          </div>

          {activeRole === "trainee" ? (
            <>
              {traineeSectionItems.map((item) => {
                const isActive =
                  isInTraineeArea && activeTraineeTabOnPage === item.tab;
                const NavIcon = item.icon;
                return (
                  <button
                    key={item.tab}
                    type="button"
                    onClick={() => handleSelectTraineeSection(item.tab)}
                    className={`w-full text-left relative flex items-center justify-between px-3 py-2.5 rounded-xl text-xs transition-all ${
                      isActive
                        ? "bg-blue-50 text-blue-700 font-semibold"
                        : "bg-transparent text-slate-600 font-medium hover:bg-slate-50 hover:text-slate-900"
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="shell-nav-active-rail"
                        className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-full bg-blue-600"
                        transition={{ duration: 0.2 }}
                      />
                    )}
                    <div className="flex items-center gap-2.5 min-w-0 pl-1">
                      <NavIcon
                        className={`w-4 h-4 shrink-0 ${
                          isActive ? "text-blue-600" : "text-slate-400"
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </div>
                    {item.badge !== undefined && (
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 tabular-nums ${
                          isActive
                            ? "bg-blue-600 text-white"
                            : item.badge === "LULUS"
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}

              {traineeActiveModule && traineePrimaryEnrollment && (
                <div className="mt-4 pt-3 border-t border-slate-100 px-1 space-y-2">
                  <div className="text-[11px] font-medium text-slate-400 px-1">
                    Program Aktif Saya
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-blue-600 text-white">
                        {traineeActiveModule.moduleCode}
                      </span>
                      <span className="text-[11px] font-medium text-slate-600 tabular-nums">
                        KKM {traineeActiveModule.passingGrade}
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-slate-900 leading-snug line-clamp-2">
                      {traineeActiveModule.moduleTitle}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      {traineeCompletedQueueCount} / {traineeQueue.length} item selesai
                    </div>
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
                    onClick={() => setMobileMoreOpen(false)}
                    className={`relative flex items-center justify-between px-3 py-2.5 rounded-xl text-xs transition-all ${
                      isActive
                        ? "bg-blue-50 text-blue-700 font-semibold"
                        : "bg-transparent text-slate-600 font-medium hover:bg-slate-50 hover:text-slate-900"
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="shell-nav-active-rail"
                        className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-full bg-blue-600"
                        transition={{ duration: 0.2 }}
                      />
                    )}
                    <div className="flex items-center gap-2.5 min-w-0 pl-1">
                      <NavIcon
                        className={`w-4 h-4 shrink-0 ${
                          isActive ? "text-blue-600" : "text-slate-400"
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </div>
                    {item.badge !== undefined && (
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full tabular-nums ${
                          isActive
                            ? "bg-blue-600 text-white"
                            : "bg-amber-50 text-amber-700 border border-amber-200"
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </Link>

                  {item.href === "/repository" &&
                    (isInRepositoryArea || repoNavExpanded) &&
                    authorizedRepoGroups.length > 0 && (
                      <div className="ml-4 pl-2.5 border-l border-slate-200 space-y-1 py-1">
                        {authorizedRepoGroups.map((grp) => {
                          const grpActive =
                            grp.id === "overview"
                              ? pathname === "/repository"
                              : grp.id === "master"
                                ? pathname?.startsWith("/repository/master")
                                : pathname === grp.href ||
                                  pathname?.startsWith(`${grp.href}/`);
                          return (
                            <Link
                              key={grp.id}
                              href={grp.href}
                              onClick={() => setMobileMoreOpen(false)}
                              className={`block px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-colors truncate ${
                                grpActive
                                  ? "bg-blue-600 text-white"
                                  : "bg-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                              }`}
                            >
                              {grp.label}
                            </Link>
                          );
                        })}
                      </div>
                    )}

                  {item.href === "/repository" && !isInRepositoryArea && (
                    <button
                      type="button"
                      onClick={() => setRepoNavExpanded((v) => !v)}
                      className="ml-4 pl-2.5 text-[10px] font-medium text-slate-400 hover:text-blue-600 py-0.5 block"
                    >
                      {repoNavExpanded
                        ? `Tutup ${authorizedRepoGroups.length} kategori repository`
                        : `Lihat ${authorizedRepoGroups.length} kategori repository...`}
                    </button>
                  )}

                  {item.href === "/trainee-portal" && isInTraineeArea && (
                    <div className="ml-4 pl-2.5 border-l border-slate-200 space-y-1 py-1">
                      {traineeSectionItems.map((sec) => {
                        const subActive = activeTraineeTabOnPage === sec.tab;
                        return (
                          <button
                            key={sec.tab}
                            type="button"
                            onClick={() => handleSelectTraineeSection(sec.tab)}
                            className={`w-full text-left px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-colors flex items-center justify-between ${
                              subActive
                                ? "bg-blue-600 text-white"
                                : "bg-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                            }`}
                          >
                            <span className="truncate">{sec.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </nav>

        {/* Store Telemetry Status */}
        <div className="p-3.5 border-t border-slate-100 bg-slate-50/70 text-xs text-slate-500 space-y-1">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[11px] font-medium text-slate-700">
              <Database className="w-3.5 h-3.5 text-emerald-600" />
              Sinkronisasi Data
            </span>
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700">
              {isStoreHydrated ? "Aktif" : "Init"}
            </span>
          </div>
          <div className="text-[11px] leading-snug text-slate-400">
            Persistensi lintas 4 peran aktif pada browser.
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean Minimalist Translucent Header */}
        <header className="no-print sticky top-0 z-30 bg-white/85 backdrop-blur-md border-b border-slate-200">
          <div className="px-3 sm:px-5 lg:px-6 py-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            {/* Left: Mobile Brand & Desktop Status (No hamburger drawer on mobile) */}
            <div className="flex items-center gap-2.5 min-w-0 lg:order-1 lg:hidden xl:flex">
              <Link
                href="/"
                className="flex items-center gap-2.5 group shrink-0 lg:hidden"
              >
                <div className="w-8 h-8 rounded-lg border border-slate-200 bg-slate-50 p-1 flex items-center justify-center shrink-0">
                  <img
                    src="/logo.png"
                    alt="MEGAVISION Logo"
                    className="w-full h-full object-contain"
                  />
                </div>
                <div className="whitespace-nowrap">
                  <div className="font-display font-bold text-sm tracking-tight text-slate-900 flex items-center gap-1.5 leading-none">
                    <span>MEGAVISION</span>
                    <span className="text-[10px] font-semibold text-blue-700 px-1.5 py-0.5 rounded-md bg-blue-50">
                      TC
                    </span>
                  </div>
                </div>
              </Link>

              <div className="hidden xl:flex items-center gap-2 text-xs min-w-0">
                <span className="hidden 2xl:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-slate-200 bg-slate-50 text-slate-600 text-[11px] font-medium whitespace-nowrap">
                  <MapPin className="w-3 h-3 text-rose-500" />
                  <span>TC Bandung Pusat</span>
                </span>

                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-emerald-50 border border-emerald-200/70 text-emerald-700 whitespace-nowrap">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  <span>Sistem Aktif</span>
                </span>
              </div>
            </div>

            {/* Right: Notifications Drawer, Profile & Logout */}
            <div className="flex items-center gap-2 sm:gap-2.5 shrink-0 ml-auto lg:ml-0 lg:order-3">
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                title="Buka Pusat Notifikasi & Aktivitas"
                aria-label="Buka Pusat Notifikasi"
                className="relative p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition"
              >
                <Bell className="w-4 h-4" />
                {(unreadCount > 0 ||
                  (currentUser?.role === "kepala_admin" && totalPendingApprovals > 0)) && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-blue-600 border-2 border-white text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                    {unreadCount > 0 ? unreadCount : totalPendingApprovals}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={openProfileModal}
                title="Klik untuk membuka Profil & Pengaturan Akun"
                className="flex items-center gap-2 min-w-0 px-2 py-1 rounded-xl hover:bg-slate-50 border border-transparent hover:border-slate-200 transition cursor-pointer"
              >
                <div className="w-8 h-8 rounded-full bg-slate-900 text-white font-semibold text-xs flex items-center justify-center shrink-0">
                  {userInitials}
                </div>
                <div className="text-left hidden sm:block leading-tight min-w-0">
                  <div className="text-xs font-semibold text-slate-900 truncate max-w-[130px] flex items-center gap-1">
                    <span className="truncate">{userFullName}</span>
                    <SquarePen className="w-3 h-3 text-slate-400 shrink-0" />
                  </div>
                  <div className="text-[10px] text-blue-600 font-medium whitespace-nowrap">
                    {currentUser?.role === "trainee" ? "Trainee" : roleMeta.label}
                  </div>
                </div>
              </button>

              <button
                onClick={handleConfirmLogout}
                title="Keluar / Akhiri Sesi"
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-200 text-rose-600 text-xs font-medium transition whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Logout</span>
              </button>
            </div>

            {/* Center: Authenticated Role Session Badge (Server Verified) */}
            <div className="w-full lg:w-auto lg:order-2 flex justify-start lg:justify-center min-w-0">
              <div className="flex items-center gap-2 bg-slate-100/90 px-3 py-1.5 rounded-xl border border-slate-200/80 text-xs">
                <UserCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span className="font-semibold text-slate-800 whitespace-nowrap">
                  {roleMeta.label}
                </span>
                <span className="text-slate-300">•</span>
                <Link
                  href="/login"
                  className="text-[11px] font-medium text-blue-600 hover:text-blue-700 hover:underline whitespace-nowrap"
                >
                  Ganti Akun
                </Link>
              </div>
            </div>
          </div>
        </header>

        {/* Page Content (includes safe bottom clearance for Mobile Bottom Navigation Bar) */}
        <main className="flex-1 overflow-x-hidden p-3.5 sm:p-4 lg:p-6 pb-24 lg:pb-6">
          {isAuthorized ? (
            <PageTransitionFrame routeKey={pathname || "page"}>
              {children}
            </PageTransitionFrame>
          ) : (
            <div className="max-w-xl mx-auto my-12 bg-white rounded-2xl p-8 border border-slate-200 shadow-lg text-left space-y-6">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <span className="text-xs font-medium text-rose-700 bg-rose-50 px-3 py-1 rounded-full border border-rose-200">
                  403 • Akses Terbatas
                </span>
                <ShieldAlert className="w-5 h-5 text-amber-500" />
              </div>

              <div>
                <h2 className="text-xl font-bold text-slate-900">
                  Akses Halaman Ini Dibatasi
                </h2>
                <p className="text-xs text-slate-500 mt-2 leading-relaxed">
                  Peran aktif Anda adalah{" "}
                  <span className="font-semibold text-slate-900">{roleMeta.label}</span>.
                  Rute <code className="bg-slate-100 px-2 py-0.5 rounded-md text-blue-700 font-mono text-xs">{pathname}</code> tidak termasuk dalam cakupan izin peran ini.
                </p>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1.5">
                <div className="font-semibold text-slate-900">
                  Daftar Rute yang Diizinkan ({roleMeta.label}):
                </div>
                <ul className="list-disc list-inside space-y-0.5">
                  {authorizedNavItems.map((n) => (
                    <li key={n.href}>
                      <span className="font-medium text-slate-800">{n.label}</span>{" "}
                      <span className="text-[11px] text-slate-400">({n.href})</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Link
                  href={ROLE_DEFAULT_ROUTES[activeRole] || "/dashboard"}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-xs transition"
                >
                  Buka Halaman Utama ({ROLE_DEFAULT_ROUTES[activeRole] || "/dashboard"})
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>

                <Link
                  href="/login"
                  className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium text-xs transition"
                >
                  Masuk Akun Lain
                </Link>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* MOBILE BOTTOM SHEET MENU (Overflow menus + quick tools for multi-menu roles) */}
      {mobileMoreOpen && (
        <div
          className="no-print fixed inset-0 z-40 lg:hidden bg-slate-900/40 backdrop-blur-xs flex items-end"
          onClick={() => setMobileMoreOpen(false)}
        >
          <div
            className="w-full bg-white rounded-t-3xl border-t border-slate-200 p-4 pb-24 shadow-2xl space-y-4 max-h-[75vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-slate-300 mx-auto" />
            <div className="flex items-center justify-between px-1">
              <div>
                <div className="text-xs font-bold text-slate-900">
                  Menu Lainnya • {roleMeta.label}
                </div>
                <div className="text-[11px] text-slate-500">
                  Akses menu, data, dan portal LMS
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                className="p-1.5 rounded-xl bg-slate-100 text-slate-600"
                aria-label="Tutup Menu Lainnya"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {overflowMobileNavItems.map((item) => {
                const NavIcon = navIconByHref[item.href] || Award;
                const isActive = isNavHrefActive(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMoreOpen(false)}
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

            {isInRepositoryArea && authorizedRepoGroups.length > 0 && (
              <div className="pt-2 border-t border-slate-100 space-y-2">
                <div className="text-[11px] font-semibold text-slate-500 px-1">
                  Kategori Repository Data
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
                        onClick={() => setMobileMoreOpen(false)}
                        className={`p-2 rounded-xl border text-[11px] font-semibold truncate ${
                          grpActive
                            ? "bg-blue-600 border-blue-600 text-white"
                            : "bg-white border-slate-200 text-slate-700"
                        }`}
                      >
                        {grp.label}
                      </Link>
                    );
                  })}
                </div>
              </div>
            )}

            {isInTraineeArea && (
              <div className="pt-2 border-t border-slate-100 space-y-2">
                <div className="text-[11px] font-semibold text-slate-500 px-1">
                  Sub-Menu Portal Peserta
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {traineeSectionItems.map((sec) => {
                    const subActive = activeTraineeTabOnPage === sec.tab;
                    const Icon = sec.icon;
                    return (
                      <button
                        key={sec.tab}
                        type="button"
                        onClick={() => handleSelectTraineeSection(sec.tab)}
                        className={`p-2.5 rounded-xl border text-[11px] font-semibold flex flex-col items-center gap-1 ${
                          subActive
                            ? "bg-blue-600 border-blue-600 text-white"
                            : "bg-white border-slate-200 text-slate-700"
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                        <span>{mobileTraineeLabelByTab[sec.tab]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="pt-2 border-t border-slate-100 flex items-center gap-2">
              <Link
                href="/"
                onClick={() => setMobileMoreOpen(false)}
                className="flex-1 py-2.5 px-3 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <Globe className="w-3.5 h-3.5 text-blue-600" />
                <span>Portal Publik</span>
              </Link>
              <button
                type="button"
                onClick={() => {
                  setMobileMoreOpen(false);
                  openProfileModal();
                }}
                className="flex-1 py-2.5 px-3 rounded-xl bg-blue-50 text-blue-700 text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <SquarePen className="w-3.5 h-3.5" />
                <span>Profil Akun</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* NATIVE MOBILE APP BOTTOM NAVIGATION BAR (< lg) */}
      <nav
        aria-label="Navigasi Bawah Mobile"
        className="no-print fixed bottom-0 inset-x-0 z-40 lg:hidden bg-white/95 backdrop-blur-md border-t border-slate-200 shadow-[0_-4px_20px_-6px_rgba(15,23,42,0.1)] pb-[max(0.35rem,env(safe-area-inset-bottom))]"
      >
        {activeRole === "trainee" ? (
          <div className="grid grid-cols-3 h-16 max-w-xl mx-auto">
            {traineeSectionItems.map((item) => {
              const isActive =
                isInTraineeArea && activeTraineeTabOnPage === item.tab;
              const NavIcon = item.icon;
              return (
                <button
                  key={item.tab}
                  type="button"
                  onClick={() => handleSelectTraineeSection(item.tab)}
                  className={`relative flex flex-col items-center justify-center gap-1 px-1 transition-colors ${
                    isActive
                      ? "text-blue-600 font-semibold"
                      : "text-slate-500 hover:text-slate-800 font-medium"
                  }`}
                >
                  {isActive && (
                    <span className="absolute top-0 w-8 h-0.5 rounded-full bg-blue-600" />
                  )}
                  <div className="relative">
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
                </button>
              );
            })}
          </div>
        ) : (
          <div
            className={`grid h-16 max-w-2xl mx-auto ${
              primaryMobileNavItems.length + (useMobileOverflow ? 1 : 0) <= 4
                ? "grid-cols-4"
                : "grid-cols-5"
            }`}
          >
            {primaryMobileNavItems.map((item) => {
              const NavIcon = navIconByHref[item.href] || Award;
              const isActive = isNavHrefActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMoreOpen(false)}
                  className={`relative flex flex-col items-center justify-center gap-1 px-1 transition-colors ${
                    isActive
                      ? "text-blue-600 font-semibold"
                      : "text-slate-500 hover:text-slate-800 font-medium"
                  }`}
                >
                  {isActive && (
                    <span className="absolute top-0 w-8 h-0.5 rounded-full bg-blue-600" />
                  )}
                  <div className="relative">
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

            {useMobileOverflow && (
              <button
                type="button"
                onClick={() => setMobileMoreOpen((v) => !v)}
                className={`relative flex flex-col items-center justify-center gap-1 px-1 transition-colors ${
                  mobileMoreOpen || isOverflowRouteActive
                    ? "text-blue-600 font-semibold"
                    : "text-slate-500 hover:text-slate-800 font-medium"
                }`}
              >
                {(mobileMoreOpen || isOverflowRouteActive) && (
                  <span className="absolute top-0 w-8 h-0.5 rounded-full bg-blue-600" />
                )}
                <LayoutGrid className="w-5 h-5" />
                <span className="text-[10px] leading-none">Lainnya</span>
              </button>
            )}
          </div>
        )}
      </nav>

      {/* MODAL PROFIL & KEAMANAN AKUN */}
      {profileModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={(e) => {
            if (e.target === e.currentTarget) setProfileModalOpen(false);
          }}
        >
          <form
            onSubmit={handleSaveProfile}
            className="bg-white rounded-2xl max-w-lg w-full overflow-hidden border border-slate-200 shadow-2xl my-6"
          >
            <div className="px-6 py-4 bg-white border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-blue-600 text-white flex items-center justify-center font-semibold text-sm">
                  {userInitials}
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-slate-900">
                    Profil &amp; Keamanan Akun
                  </h3>
                  <div className="text-xs text-slate-500">{userEmail}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setProfileModalOpen(false)}
                className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-500 text-[11px]">
                    Peran &amp; Unit Penempatan
                  </span>
                  <span className="text-[11px] px-2.5 py-0.5 rounded-full font-semibold bg-blue-50 text-blue-700 border border-blue-200/70">
                    {roleMeta.label}
                  </span>
                </div>
                <div className="text-slate-900 font-semibold">
                  {currentUser?.companyId ? getCompanyName(currentUser.companyId) : "PT Megavision Nusantara"} •{" "}
                  {currentUser?.placementId ? getPlacementName(currentUser.placementId) : "TC Pusat"}
                </div>
                <div className="text-[11px] text-slate-500">
                  Rute: {userPermittedRoutes.join(", ")}
                </div>
              </div>

              {profileError && (
                <div className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 font-medium">
                  {profileError}
                </div>
              )}

              {profileSavedMsg && (
                <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 font-medium">
                  {profileSavedMsg}
                </div>
              )}

              <div>
                <label className="block font-semibold text-xs text-slate-700 mb-1.5">
                  Nama Lengkap
                </label>
                <input
                  type="text"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-slate-900 bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 outline-none"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-xs text-slate-700 mb-1.5">
                    No. Handphone / WhatsApp
                  </label>
                  <input
                    type="text"
                    value={profilePhone}
                    onChange={(e) => setProfilePhone(e.target.value)}
                    placeholder="0812xxxxxxxx"
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-slate-900 bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-xs text-slate-700 mb-1.5">
                    Jenis Kelamin
                  </label>
                  <select
                    value={profileGender}
                    onChange={(e) => setProfileGender(e.target.value as GenderType)}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-slate-900 bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 outline-none"
                  >
                    <option value="Male">Laki-laki</option>
                    <option value="Female">Perempuan</option>
                  </select>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-blue-50/60 border border-blue-100 space-y-3">
                <div className="font-semibold text-slate-900 flex items-center gap-1.5 text-xs">
                  <KeyRound className="w-3.5 h-3.5 text-blue-600" />
                  <span>Ubah Password Akun (Opsional)</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">
                      Password Baru
                    </label>
                    <input
                      type="password"
                      value={profilePassword}
                      onChange={(e) => setProfilePassword(e.target.value)}
                      placeholder="Min. 6 karakter"
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white focus:border-blue-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">
                      Konfirmasi Password
                    </label>
                    <input
                      type="password"
                      value={profileConfirmPassword}
                      onChange={(e) => setProfileConfirmPassword(e.target.value)}
                      placeholder="Ulangi password baru"
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white focus:border-blue-500 outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setProfileModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50"
              >
                Tutup
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs transition"
              >
                Simpan Perubahan Profil
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
