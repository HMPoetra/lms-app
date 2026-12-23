import type {
  ApprovalStatus,
  ModuleItem,
  ModuleQuizPackage,
  TieredSchoolProgram,
  UserRole,
} from "./lms-types";

export const CANONICAL_APPROVAL_STATUSES: readonly ApprovalStatus[] = [
  "Draft",
  "Pending Approval",
  "Under Review",
  "Revision Required",
  "Approved",
  "Rejected",
  "Archived",
];

/**
 * Normalizes legacy status synonyms (e.g. "Pending Verification") into canonical statuses.
 */
export function normalizeApprovalStatus(
  raw: string | undefined | null,
  fallback: ApprovalStatus = "Draft"
): ApprovalStatus {
  const clean = String(raw || "").trim();
  if (clean === "Pending Verification") return "Pending Approval";
  if (
    clean === "Draft" ||
    clean === "Pending Approval" ||
    clean === "Under Review" ||
    clean === "Revision Required" ||
    clean === "Approved" ||
    clean === "Rejected" ||
    clean === "Archived" ||
    clean === "Done"
  ) {
    return clean;
  }
  return fallback;
}

export function isApprovedStatus(status: string | undefined | null): boolean {
  return normalizeApprovalStatus(status) === "Approved";
}

export function resolveModuleApprovalStatus(mod: Pick<ModuleItem, "verificationStatus">): ApprovalStatus {
  return normalizeApprovalStatus(mod.verificationStatus, "Draft");
}

export function resolveProgramApprovalStatus(
  program: Pick<TieredSchoolProgram, "approvalStatus" | "status">
): ApprovalStatus {
  if (program.approvalStatus) {
    return normalizeApprovalStatus(program.approvalStatus, "Draft");
  }
  if (program.status === "Active") return "Approved";
  if (program.status === "Archived") return "Archived";
  return "Draft";
}

export function resolveQuizPackageApprovalStatus(
  pkg: Pick<ModuleQuizPackage, "approvalStatus">
): ApprovalStatus {
  if (pkg.approvalStatus) {
    return normalizeApprovalStatus(pkg.approvalStatus, "Approved");
  }
  return "Approved";
}

export interface ApprovalBadgeMeta {
  label: string;
  badgeClass: string;
  dotClass: string;
  description: string;
}

export const APPROVAL_STATUS_META: Record<string, ApprovalBadgeMeta> = {
  Draft: {
    label: "Draft",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
    dotClass: "bg-slate-400",
    description: "Sedang disusun oleh Admin atau Trainer, belum diajukan.",
  },
  "Pending Approval": {
    label: "Menunggu Approval",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    dotClass: "bg-amber-500",
    description: "Telah diajukan dan menunggu pemeriksaan Head Admin.",
  },
  "Pending Verification": {
    label: "Menunggu Approval",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    dotClass: "bg-amber-500",
    description: "Telah diajukan dan menunggu pemeriksaan Head Admin.",
  },
  "Under Review": {
    label: "Sedang Diperiksa",
    badgeClass: "bg-blue-50 text-blue-700 border-blue-200",
    dotClass: "bg-blue-600",
    description: "Sedang ditinjau oleh Head Admin sebelum diputuskan.",
  },
  "Revision Required": {
    label: "Perlu Revisi",
    badgeClass: "bg-orange-50 text-orange-800 border-orange-200",
    dotClass: "bg-orange-500",
    description: "Dikembalikan Head Admin agar diperbaiki pembuat.",
  },
  Approved: {
    label: "Approved",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
    dotClass: "bg-emerald-600",
    description: "Disetujui Head Admin dan dapat diakses Trainee sesuai target.",
  },
  Rejected: {
    label: "Ditolak",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
    dotClass: "bg-rose-600",
    description: "Ditolak oleh Head Admin dengan catatan alasan.",
  },
  Archived: {
    label: "Diarsipkan",
    badgeClass: "bg-slate-100 text-slate-500 border-slate-200",
    dotClass: "bg-slate-400",
    description: "Dinonaktifkan / diarsipkan dari akses aktif.",
  },
  Done: {
    label: "Selesai (Legacy)",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
    dotClass: "bg-slate-500",
    description: "Status lama sebelum standarisasi approval Head Admin.",
  },
};

export function getApprovalBadgeMeta(status: string | undefined | null): ApprovalBadgeMeta {
  const normalized = normalizeApprovalStatus(status, "Draft");
  return APPROVAL_STATUS_META[normalized] || APPROVAL_STATUS_META.Draft;
}

export function canRoleDecideApproval(role: UserRole | undefined | null): boolean {
  return role === "kepala_admin";
}

export function requiresApprovalReason(targetStatus: ApprovalStatus): boolean {
  return targetStatus === "Rejected" || targetStatus === "Revision Required";
}

export function buildAcademicSnapshotHash(input: Record<string, unknown>): string {
  const str = JSON.stringify(input);
  let hash = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `h${(hash >>> 0).toString(16).padStart(8, "0")}`;
}
