import { UserRole } from "./lms-types";

export type LMSPermission =
  | "view_dashboard"
  | "view_repository"
  | "manage_module"
  | "approve_module"
  | "submit_for_approval"
  | "review_approval"
  | "approve_program"
  | "approve_assessment"
  | "approve_library"
  | "archive_module"
  | "manage_quiz"
  | "manage_assessment_distribution"
  | "grade_manual"
  | "manage_schedule"
  | "mark_attendance"
  | "override_schedule_unapproved_module"
  | "manage_enrollments"
  | "simulate_transcript"
  | "manage_reports"
  | "approve_report"
  | "delete_approved_report"
  | "manage_master_data"
  | "delete_master_data"
  | "manage_training_programs"
  | "manage_users"
  | "manage_kepala_admin_users"
  | "view_audit_logs"
  | "view_full_nik"
  | "manage_pdp_privacy"
  | "access_trainee_portal"
  | "preview_trainee_portal"
  | "submit_assessment_as_trainee"
  | "manage_certificates"
  | "issue_trainer_certificate"
  | "revoke_trainer_certificate"
  | "access_virtual_meeting"
  | "create_virtual_meeting"
  | "moderate_virtual_meeting"
  | "access_library"
  | "manage_library"
  | "use_ai_chatbot"
  | "manage_kb_index";

export const ROLE_PERMISSIONS: Record<UserRole, LMSPermission[]> = {
  kepala_admin: [
    "view_dashboard",
    "view_repository",
    "manage_module",
    "approve_module",
    "submit_for_approval",
    "review_approval",
    "approve_program",
    "approve_assessment",
    "approve_library",
    "archive_module",
    "manage_quiz",
    "manage_assessment_distribution",
    "grade_manual",
    "manage_schedule",
    "mark_attendance",
    "override_schedule_unapproved_module",
    "manage_enrollments",
    "simulate_transcript",
    "manage_reports",
    "approve_report",
    "delete_approved_report",
    "manage_master_data",
    "delete_master_data",
    "manage_training_programs",
    "manage_users",
    "manage_kepala_admin_users",
    "view_audit_logs",
    "view_full_nik",
    "manage_pdp_privacy",
    "access_trainee_portal",
    "preview_trainee_portal",
    "manage_certificates",
    "issue_trainer_certificate",
    "revoke_trainer_certificate",
    "access_virtual_meeting",
    "create_virtual_meeting",
    "moderate_virtual_meeting",
    "access_library",
    "manage_library",
    "use_ai_chatbot",
    "manage_kb_index",
  ],
  admin: [
    "view_dashboard",
    "view_repository",
    "manage_module",
    "submit_for_approval",
    "archive_module",
    "manage_quiz",
    "manage_assessment_distribution",
    "manage_schedule",
    "mark_attendance",
    "manage_enrollments",
    "simulate_transcript",
    "manage_reports",
    "manage_master_data",
    "manage_training_programs",
    "manage_users",
    "view_audit_logs",
    "manage_pdp_privacy",
    "manage_certificates",
    "issue_trainer_certificate",
    "access_virtual_meeting",
    "create_virtual_meeting",
    "moderate_virtual_meeting",
    "access_library",
    "manage_library",
    "use_ai_chatbot",
    "manage_kb_index",
  ],
  trainer: [
    "manage_module",
    "submit_for_approval",
    "manage_training_programs",
    "archive_module",
    "manage_quiz",
    "manage_assessment_distribution",
    "grade_manual",
    "manage_schedule",
    "mark_attendance",
    "manage_enrollments",
    "simulate_transcript",
    "manage_reports",
    "access_virtual_meeting",
    "create_virtual_meeting",
    "moderate_virtual_meeting",
    "access_library",
    "manage_library",
    "use_ai_chatbot",
  ],
  trainee: [
    "access_trainee_portal",
    "submit_assessment_as_trainee",
    "access_virtual_meeting",
    "access_library",
    "use_ai_chatbot",
  ],
};

export function hasPermission(
  role: UserRole | undefined | null,
  permission: LMSPermission
): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

export const ROLE_ROUTE_PERMISSIONS: Record<UserRole, string[]> = {
  kepala_admin: [
    "/dashboard",
    "/approval",
    "/repository",
    "/repository/users",
    "/users",
    "/schedule",
    "/meetings",
    "/kelas-online-local",
    "/library",
    "/modules",
    "/quiz",
    "/assessments",
    "/certifications",
    "/assistant",
    "/users-data",
    "/settings",
    "/trainee-portal",
    "/profile",
  ],
  admin: [
    "/dashboard",
    "/repository",
    "/repository/users",
    "/users",
    "/users-data",
    "/schedule",
    "/meetings",
    "/kelas-online-local",
    "/library",
    "/modules",
    "/quiz",
    "/assessments",
    "/certifications",
    "/assistant",
    "/settings",
    "/profile",
  ],
  trainer: [
    "/modules",
    "/quiz",
    "/assessments",
    "/certifications",
    "/schedule",
    "/meetings",
    "/kelas-online-local",
    "/library",
    "/assistant",
    "/users-data",
    "/profile",
  ],
  trainee: ["/trainee-portal", "/library", "/meetings", "/kelas-online-local", "/assistant", "/profile"],
};

export const ROLE_DEFAULT_ROUTES: Record<UserRole, string> = {
  kepala_admin: "/dashboard",
  admin: "/dashboard",
  trainer: "/modules",
  trainee: "/trainee-portal",
};

export const ROLE_METADATA: Record<
  UserRole,
  { label: string; badgeClass: string; summary: string; defaultRoute: string }
> = {
  kepala_admin: {
    label: "Kepala Admin",
    badgeClass: "bg-purple-600 text-white border-purple-400",
    summary:
      "Verifikasi Modul, Preview Trainee, Konfigurasi Global & Pusat Data",
    defaultRoute: "/dashboard",
  },
  admin: {
    label: "Admin Operasional",
    badgeClass: "bg-blue-600 text-white border-blue-400",
    summary:
      "Beranda Analitik Training, CRUD Data Peserta & Trainer (15 Kolom), Jadwal Pelatihan, Master Select Box & Log Audit",
    defaultRoute: "/dashboard",
  },
  trainer: {
    label: "Trainer / Instruktur",
    badgeClass: "bg-emerald-600 text-white border-emerald-400",
    summary:
      "CRUD Modul & Materi, Bobot Dinamis Quiz/TTS/Games, Grading & Monitoring Evaluasi",
    defaultRoute: "/modules",
  },
  trainee: {
    label: "Trainee / Peserta",
    badgeClass: "bg-cyan-600 text-white border-cyan-400",
    summary:
      "Akses Modul Belajar, Simulasi Kuis/TTS/Games, Transkrip Nilai & Unduh E-Sertifikat",
    defaultRoute: "/trainee-portal",
  },
};

export function isRouteAllowedForRole(
  role: UserRole | undefined | null,
  pathname: string | null
): boolean {
  if (!role || !pathname) return false;
  if (
    pathname === "/complete-profile" ||
    pathname.startsWith("/complete-profile/") ||
    pathname === "/profile/complete" ||
    pathname.startsWith("/profile/complete/")
  ) {
    return role in ROLE_ROUTE_PERMISSIONS;
  }
  if (pathname === "/quiz/play" || pathname.startsWith("/quiz/play/")) {
    return role in ROLE_ROUTE_PERMISSIONS;
  }
  const routes = ROLE_ROUTE_PERMISSIONS[role] || [];
  return routes.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`)
  );
}
