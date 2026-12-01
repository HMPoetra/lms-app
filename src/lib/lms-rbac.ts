import { UserRole } from "./lms-types";

export type LMSPermission =
  | "view_dashboard"
  | "view_repository"
  | "manage_module"
  | "approve_module"
  | "archive_module"
  | "manage_quiz"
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
  | "manage_training_programs"
  | "manage_users"
  | "manage_kepala_admin_users"
  | "view_audit_logs"
  | "reset_demo_data"
  | "access_trainee_portal"
  | "preview_trainee_portal"
  | "submit_assessment_as_trainee"
  | "manage_certificates";

export const ROLE_PERMISSIONS: Record<UserRole, LMSPermission[]> = {
  kepala_admin: [
    "view_dashboard",
    "view_repository",
    "manage_module",
    "approve_module",
    "archive_module",
    "manage_quiz",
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
    "manage_training_programs",
    "manage_users",
    "manage_kepala_admin_users",
    "view_audit_logs",
    "reset_demo_data",
    "access_trainee_portal",
    "preview_trainee_portal",
    "manage_certificates",
  ],
  admin: [
    "view_repository",
    "manage_schedule",
    "mark_attendance",
    "manage_enrollments",
    "simulate_transcript",
    "manage_reports",
    "manage_master_data",
    "manage_training_programs",
    "manage_users",
    "view_audit_logs",
    "manage_certificates",
  ],
  trainer: [
    "manage_module",
    "manage_training_programs",
    "archive_module",
    "manage_quiz",
    "grade_manual",
    "manage_schedule",
    "mark_attendance",
    "manage_enrollments",
    "simulate_transcript",
    "manage_reports",
  ],
  trainee: ["access_trainee_portal", "submit_assessment_as_trainee"],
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
    "/repository",
    "/repository/users",
    "/schedule",
    "/modules",
    "/quiz",
    "/users-data",
    "/settings",
    "/trainee-portal",
  ],
  admin: [
    "/repository",
    "/repository/users",
    "/users-data",
    "/schedule",
    "/settings",
  ],
  trainer: ["/modules", "/quiz", "/schedule", "/users-data"],
  trainee: ["/trainee-portal"],
};

export const ROLE_DEFAULT_ROUTES: Record<UserRole, string> = {
  kepala_admin: "/dashboard",
  admin: "/users-data",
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
      "Verifikasi Modul, Preview Trainee, Konfigurasi Global & Reset Demo",
    defaultRoute: "/dashboard",
  },
  admin: {
    label: "Admin Operasional",
    badgeClass: "bg-blue-600 text-white border-blue-400",
    summary:
      "CRUD Data Peserta & Trainer (15 Kolom), Jadwal Pelatihan, Master Select Box & Log Audit",
    defaultRoute: "/users-data",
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
  const routes = ROLE_ROUTE_PERMISSIONS[role] || [];
  return routes.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`)
  );
}
