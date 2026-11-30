import {
  AuditLogItem,
  LMSStoreSnapshot,
  QuizCategory,
  UserRole,
} from "./lms-types";
import { hasPermission, LMSPermission } from "./lms-rbac";

export type RepositoryGroupId =
  | "overview"
  | "master"
  | "users"
  | "curriculum"
  | "evaluations"
  | "operations"
  | "governance";

export type MasterCategorySlug =
  | "companies"
  | "placements"
  | "positions"
  | "levels"
  | "programs";

export interface RepositoryGroupMeta {
  id: RepositoryGroupId;
  href: string;
  label: string;
  shortLabel: string;
  description: string;
  requiredPermissions: LMSPermission[];
  accentClass: string;
}

export const REPOSITORY_GROUPS: RepositoryGroupMeta[] = [
  {
    id: "overview",
    href: "/repository",
    label: "Dashboard Repository",
    shortLabel: "Ringkasan",
    description:
      "Pusat kendali seluruh data LMS, distribusi kategori, pencarian global, dan item prioritas tindakan.",
    requiredPermissions: ["view_repository"],
    accentClass: "text-blue-600 bg-blue-50 border-blue-200",
  },
  {
    id: "master",
    href: "/repository/master/companies",
    label: "Master Data",
    shortLabel: "Master Data",
    description:
      "Data referensi inti: Perusahaan, Lokasi Penempatan, Jabatan, Level Jabatan, dan Program Pelatihan.",
    requiredPermissions: ["manage_master_data", "manage_training_programs"],
    accentClass: "text-purple-700 bg-purple-50 border-purple-200",
  },
  {
    id: "users",
    href: "/repository/users",
    label: "Pengguna & Hak Akses",
    shortLabel: "Pengguna",
    description:
      "Kelola akun Kepala Admin, Admin, Trainer, Trainee, penempatan perusahaan, jabatan, serta relasi batch.",
    requiredPermissions: ["manage_users"],
    accentClass: "text-indigo-700 bg-indigo-50 border-indigo-200",
  },
  {
    id: "curriculum",
    href: "/repository/curriculum",
    label: "Kurikulum & Pembelajaran",
    shortLabel: "Kurikulum",
    description:
      "Modul pelatihan, materi pembelajaran, sekolah berjenjang, bobot kategori penilaian, dan lifecycle verifikasi.",
    requiredPermissions: ["manage_module", "view_dashboard"],
    accentClass: "text-sky-700 bg-sky-50 border-sky-200",
  },
  {
    id: "evaluations",
    href: "/repository/evaluations",
    label: "Bank Soal & Evaluasi",
    shortLabel: "Bank Soal",
    description:
      "Paket quiz, Pilihan Ganda, Esai, Tugas/Studi Kasus, Teka-Teki Silang, Games SOP, dan pemakaian per modul.",
    requiredPermissions: ["manage_quiz", "view_dashboard"],
    accentClass: "text-orange-700 bg-orange-50 border-orange-200",
  },
  {
    id: "operations",
    href: "/repository/operations",
    label: "Operasional Pelatihan",
    shortLabel: "Operasional",
    description:
      "Jadwal batch, enrollment peserta, presensi, riwayat pengumpulan evaluasi, catatan belajar, dan E-Sertifikat.",
    requiredPermissions: [
      "manage_enrollments",
      "manage_schedule",
      "manage_certificates",
    ],
    accentClass: "text-emerald-700 bg-emerald-50 border-emerald-200",
  },
  {
    id: "governance",
    href: "/repository/governance",
    label: "Laporan & Audit",
    shortLabel: "Laporan & Audit",
    description:
      "Laporan pelatihan, Weekly Report Training Center, proses verifikasi, serta jejak audit aktivitas immutable.",
    requiredPermissions: ["manage_reports", "view_audit_logs"],
    accentClass: "text-slate-800 bg-slate-100 border-slate-300",
  },
];

export interface MasterCategoryMeta {
  slug: MasterCategorySlug;
  href: string;
  label: string;
  singularLabel: string;
  description: string;
  trainerAllowed: boolean;
}

export const MASTER_CATEGORIES: MasterCategoryMeta[] = [
  {
    slug: "companies",
    href: "/repository/master/companies",
    label: "Perusahaan",
    singularLabel: "Perusahaan",
    description:
      "Daftar perusahaan mitra & entitas operasional yang menaungi akun pengguna serta peserta pelatihan.",
    trainerAllowed: false,
  },
  {
    slug: "placements",
    href: "/repository/master/placements",
    label: "Lokasi & Penempatan",
    singularLabel: "Lokasi",
    description:
      "Wilayah Training Center & area operasional lapangan yang terhubung dengan pengguna, batch, dan laporan.",
    trainerAllowed: false,
  },
  {
    slug: "positions",
    href: "/repository/master/positions",
    label: "Jabatan",
    singularLabel: "Jabatan",
    description:
      "Katalog posisi fungsional & departemen untuk pemetaan kompetensi peserta serta target pelatihan.",
    trainerAllowed: false,
  },
  {
    slug: "levels",
    href: "/repository/master/levels",
    label: "Level Jabatan",
    singularLabel: "Level",
    description:
      "Struktur jenjang peringkat karier (`levelRank`) untuk segmentasi tingkat kompetensi kurikulum.",
    trainerAllowed: false,
  },
  {
    slug: "programs",
    href: "/repository/master/programs",
    label: "Master Program Pelatihan",
    singularLabel: "Program Pelatihan",
    description:
      "Standar nama program pelatihan (`TRN-*`) beserta metode pelaksanaan bawaan untuk pembuatan modul & batch.",
    trainerAllowed: true,
  },
];

export function canAccessRepositoryGroup(
  role: UserRole | null | undefined,
  groupId: RepositoryGroupId
): boolean {
  if (!role || role === "trainee" || role === "trainer") return false;
  if (!hasPermission(role, "view_repository")) return false;
  if (role === "kepala_admin") return true;
  const meta = REPOSITORY_GROUPS.find((g) => g.id === groupId);
  if (!meta) return false;
  return meta.requiredPermissions.some((perm) => hasPermission(role, perm));
}

export function canAccessMasterCategory(
  role: UserRole | null | undefined,
  slug: MasterCategorySlug
): boolean {
  if (!role || role === "trainee" || role === "trainer") return false;
  if (!hasPermission(role, "view_repository")) return false;
  if (hasPermission(role, "manage_master_data")) return true;
  if (slug === "programs" && hasPermission(role, "manage_training_programs")) {
    return true;
  }
  return false;
}

const SENSITIVE_AUDIT_KEYS = new Set([
  "password",
  "passwordHash",
  "token",
  "sessionToken",
  "secret",
  "authSecret",
  "apiKey",
]);

/**
 * Strips sensitive fields recursively before persisting audit log JSON payloads.
 */
export function sanitizeAuditPayload(
  obj: Record<string, unknown> | null | undefined
): Record<string, unknown> {
  if (!obj || typeof obj !== "object") return {};
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SENSITIVE_AUDIT_KEYS.has(k)) {
      continue;
    }
    if (Array.isArray(v)) {
      clean[k] = v.map((item) =>
        item && typeof item === "object" && !Array.isArray(item)
          ? sanitizeAuditPayload(item as Record<string, unknown>)
          : item
      );
    } else if (v && typeof v === "object") {
      clean[k] = sanitizeAuditPayload(v as Record<string, unknown>);
    } else {
      clean[k] = v;
    }
  }
  return clean;
}

/**
 * Redacts any legacy password/token JSON keys when inspecting historical audit entries.
 */
export function formatSafeAuditJson(rawJson: string | undefined): string {
  if (!rawJson || !rawJson.trim()) return "{}";
  try {
    const parsed = JSON.parse(rawJson);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return JSON.stringify(
        sanitizeAuditPayload(parsed as Record<string, unknown>),
        null,
        2
      );
    }
    return JSON.stringify(parsed, null, 2);
  } catch {
    return rawJson;
  }
}

export interface RepositorySearchEntry {
  uid: string;
  groupId: Exclude<RepositoryGroupId, "overview">;
  entityType: string;
  entityLabel: string;
  recordId: string;
  codeOrKey: string;
  name: string;
  status: string;
  isArchived: boolean;
  needsAction: boolean;
  relationsText: string;
  targetHref: string;
  updatedAt?: string;
}

export interface RepositoryCategorySummary {
  groupId: Exclude<RepositoryGroupId, "overview">;
  label: string;
  href: string;
  total: number;
  active: number;
  archived: number;
  needsAction: number;
  accessible: boolean;
  breakdown: { key: string; label: string; count: number; href: string }[];
}

export interface RepositoryDashboardMetrics {
  totalRecords: number;
  totalCategories: number;
  activeRecords: number;
  archivedRecords: number;
  needsActionCount: number;
  recentAuditCount: number;
  categorySummaries: RepositoryCategorySummary[];
}

export function buildRepositoryGlobalIndex(
  snapshot: LMSStoreSnapshot,
  role: UserRole
): RepositorySearchEntry[] {
  if (role === "trainee") return [];
  const entries: RepositorySearchEntry[] = [];

  const companyNameMap = new Map(
    snapshot.companies.map((c) => [c.id, c.companyName])
  );
  const placementNameMap = new Map(
    snapshot.placements.map((p) => [p.id, p.placementName])
  );
  const positionNameMap = new Map(
    snapshot.jobPositions.map((p) => [p.id, p.positionName])
  );
  const moduleMap = new Map(snapshot.modules.map((m) => [m.id, m]));
  const userNameMap = new Map(snapshot.users.map((u) => [u.id, u.fullName]));
  const trainingMap = new Map(
    snapshot.trainingNames.map((t) => [t.id, `${t.trainingCode} - ${t.trainingTitle}`])
  );

  // Master Data
  if (canAccessMasterCategory(role, "companies")) {
    snapshot.companies.forEach((c) => {
      const userRefs = snapshot.users.filter((u) => u.companyId === c.id).length;
      entries.push({
        uid: `company:${c.id}`,
        groupId: "master",
        entityType: "companies",
        entityLabel: "Perusahaan",
        recordId: String(c.id),
        codeOrKey: c.companyCode,
        name: c.companyName,
        status: c.isActive ? "Aktif" : "Diarsipkan",
        isArchived: !c.isActive,
        needsAction: false,
        relationsText: `${userRefs} Pengguna`,
        targetHref: `/repository/master/companies?inspect=${c.id}`,
      });
    });
  }

  if (canAccessMasterCategory(role, "placements")) {
    snapshot.placements.forEach((p) => {
      const userRefs = snapshot.users.filter((u) => u.placementId === p.id).length;
      const schedRefs = snapshot.schedules.filter((s) => s.placementId === p.id).length;
      entries.push({
        uid: `placement:${p.id}`,
        groupId: "master",
        entityType: "placements",
        entityLabel: "Lokasi Penempatan",
        recordId: String(p.id),
        codeOrKey: p.region,
        name: p.placementName,
        status: p.isActive ? "Aktif" : "Diarsipkan",
        isArchived: !p.isActive,
        needsAction: false,
        relationsText: `${userRefs} Pengguna • ${schedRefs} Batch`,
        targetHref: `/repository/master/placements?inspect=${p.id}`,
      });
    });
  }

  if (canAccessMasterCategory(role, "positions")) {
    snapshot.jobPositions.forEach((jp) => {
      const userRefs = snapshot.users.filter((u) => u.jobPositionId === jp.id).length;
      entries.push({
        uid: `position:${jp.id}`,
        groupId: "master",
        entityType: "positions",
        entityLabel: "Jabatan",
        recordId: String(jp.id),
        codeOrKey: jp.department,
        name: jp.positionName,
        status: jp.isActive ? "Aktif" : "Diarsipkan",
        isArchived: !jp.isActive,
        needsAction: false,
        relationsText: `${jp.department} • ${userRefs} Pengguna`,
        targetHref: `/repository/master/positions?inspect=${jp.id}`,
      });
    });
  }

  if (canAccessMasterCategory(role, "levels")) {
    snapshot.jobLevels.forEach((jl) => {
      const userRefs = snapshot.users.filter((u) => u.jobLevelId === jl.id).length;
      entries.push({
        uid: `level:${jl.id}`,
        groupId: "master",
        entityType: "levels",
        entityLabel: "Level Jabatan",
        recordId: String(jl.id),
        codeOrKey: `Rank ${jl.levelRank}`,
        name: jl.levelName,
        status: jl.isActive ? "Aktif" : "Diarsipkan",
        isArchived: !jl.isActive,
        needsAction: false,
        relationsText: `${userRefs} Pengguna`,
        targetHref: `/repository/master/levels?inspect=${jl.id}`,
      });
    });
  }

  if (canAccessMasterCategory(role, "programs")) {
    snapshot.trainingNames.forEach((tn) => {
      const modRefs = snapshot.modules.filter((m) => m.trainingNameId === tn.id).length;
      entries.push({
        uid: `program:${tn.id}`,
        groupId: "master",
        entityType: "programs",
        entityLabel: "Master Program Pelatihan",
        recordId: String(tn.id),
        codeOrKey: tn.trainingCode,
        name: tn.trainingTitle,
        status: tn.isActive ? "Aktif" : "Diarsipkan",
        isArchived: !tn.isActive,
        needsAction: false,
        relationsText: `${tn.defaultMethod} • ${modRefs} Modul`,
        targetHref: `/repository/master/programs?inspect=${tn.id}`,
      });
    });
  }

  // Users
  if (canAccessRepositoryGroup(role, "users")) {
    snapshot.users.forEach((u) => {
      const co = companyNameMap.get(u.companyId) || "-";
      const pl = placementNameMap.get(u.placementId) || "-";
      const pos = positionNameMap.get(u.jobPositionId) || "-";
      entries.push({
        uid: `user:${u.id}`,
        groupId: "users",
        entityType: "users",
        entityLabel: "Pengguna",
        recordId: u.id,
        codeOrKey: u.role.toUpperCase(),
        name: u.fullName,
        status: u.isActive ? "Aktif" : "Nonaktif",
        isArchived: !u.isActive,
        needsAction: false,
        relationsText: `${u.email} • ${co} • ${pl} • ${pos}`,
        targetHref: `/repository/users?inspect=${encodeURIComponent(u.id)}`,
        updatedAt: u.createdAt,
      });
    });
  }

  // Curriculum
  if (canAccessRepositoryGroup(role, "curriculum")) {
    snapshot.modules.forEach((m) => {
      const matCount = snapshot.materials.filter((mat) => mat.moduleId === m.id).length;
      const pkgCount = snapshot.quizPackages.filter(
        (p) => p.moduleId === m.id || p.linkedModuleIds.includes(m.id)
      ).length;
      const trnTitle = trainingMap.get(m.trainingNameId) || "";
      entries.push({
        uid: `module:${m.id}`,
        groupId: "curriculum",
        entityType: "modules",
        entityLabel: "Modul Pelatihan",
        recordId: String(m.id),
        codeOrKey: m.moduleCode,
        name: m.moduleTitle,
        status: m.verificationStatus,
        isArchived: m.verificationStatus === "Archived",
        needsAction:
          m.verificationStatus === "Pending Verification" ||
          m.verificationStatus === "Rejected",
        relationsText: `${trnTitle} • ${matCount} Materi • ${pkgCount} Evaluasi • Owner: ${userNameMap.get(m.ownerTrainerId || m.createdBy) || "-"
          }`,
        targetHref: `/repository/curriculum?tab=modules&inspect=${m.id}`,
        updatedAt: m.createdAt,
      });
    });

    snapshot.materials.forEach((mat) => {
      const mod = moduleMap.get(mat.moduleId);
      entries.push({
        uid: `material:${mat.id}`,
        groupId: "curriculum",
        entityType: "materials",
        entityLabel: "Materi Pembelajaran",
        recordId: String(mat.id),
        codeOrKey: `${mod?.moduleCode || "MOD"} #${mat.sequenceOrder}`,
        name: mat.materialTitle,
        status: mat.isMandatory === false ? "Opsional" : "Wajib",
        isArchived: mod?.verificationStatus === "Archived",
        needsAction: false,
        relationsText: `${mat.contentType} • ${mod?.moduleTitle || ""}`,
        targetHref: `/repository/curriculum?tab=materials&inspect=${mat.id}`,
      });
    });

    (snapshot.tieredPrograms || []).forEach((prog) => {
      entries.push({
        uid: `tiered:${prog.id}`,
        groupId: "curriculum",
        entityType: "tieredPrograms",
        entityLabel: "Program Sekolah Berjenjang",
        recordId: String(prog.id),
        codeOrKey: prog.programCode,
        name: prog.title,
        status: prog.status,
        isArchived: prog.status === "Archived",
        needsAction: prog.status === "Draft",
        relationsText: `${prog.sessions.length} Sesi • ${prog.targetLevel}`,
        targetHref: `/repository/curriculum?tab=programs&inspect=${prog.id}`,
        updatedAt: prog.updatedAt,
      });
    });
  }

  // Evaluations
  if (canAccessRepositoryGroup(role, "evaluations")) {
    snapshot.quizPackages.forEach((pkg) => {
      const modNames = pkg.linkedModuleIds
        .map((mid) => moduleMap.get(mid)?.moduleCode)
        .filter(Boolean)
        .join(", ");
      const subRefs = snapshot.assessmentSubmissions.filter(
        (s) => s.quizPackageId === pkg.id
      ).length;
      entries.push({
        uid: `quizpkg:${pkg.id}`,
        groupId: "evaluations",
        entityType: "quizPackages",
        entityLabel: `Paket ${pkg.category}`,
        recordId: pkg.id,
        codeOrKey: pkg.category,
        name: pkg.title,
        status: subRefs > 0 ? "Digunakan" : "Siap Pakai",
        isArchived: false,
        needsAction: false,
        relationsText: `Modul: ${modNames || "-"} • ${subRefs} Pengerjaan`,
        targetHref: `/repository/evaluations?tab=packages&inspect=${encodeURIComponent(
          pkg.id
        )}`,
        updatedAt: pkg.createdAt,
      });
    });
  }

  // Operations
  if (canAccessRepositoryGroup(role, "operations")) {
    snapshot.schedules.forEach((sch) => {
      const mod = moduleMap.get(sch.moduleId);
      const pl = placementNameMap.get(sch.placementId) || "-";
      const trainer = userNameMap.get(sch.trainerId) || "-";
      entries.push({
        uid: `schedule:${sch.id}`,
        groupId: "operations",
        entityType: "schedules",
        entityLabel: "Jadwal Batch",
        recordId: String(sch.id),
        codeOrKey: sch.batchCode,
        name: `${mod?.moduleCode || "MOD"} — ${mod?.moduleTitle || sch.batchCode}`,
        status: sch.scheduleStatus,
        isArchived: sch.scheduleStatus === "Cancelled",
        needsAction: sch.scheduleStatus === "Pending",
        relationsText: `${sch.method} • ${pl} • ${trainer} • ${(sch.participantEnrollmentIds || []).length
          }/${sch.maxQuota} Peserta`,
        targetHref: `/repository/operations?tab=schedules&inspect=${sch.id}`,
        updatedAt: sch.startDate,
      });
    });

    snapshot.enrollments.forEach((enr) => {
      const mod = moduleMap.get(enr.moduleId);
      const pendingCert =
        enr.status === "Completed" &&
        (!enr.certificateNumber || enr.certificateStatus === "revoked");
      entries.push({
        uid: `enrollment:${enr.id}`,
        groupId: "operations",
        entityType: "enrollments",
        entityLabel: "Enrollment Peserta",
        recordId: String(enr.id),
        codeOrKey: enr.certificateNumber || `ENR-${enr.id}`,
        name: enr.fullName,
        status: enr.status,
        isArchived: enr.status === "Cancelled" || enr.status === "Suspended",
        needsAction: enr.status === "Pending" || pendingCert,
        relationsText: `${mod?.moduleCode || "MOD"} • Nilai: ${enr.finalGrade.toFixed(
          1
        )} • ${getSafeCompanyOrPl(companyNameMap.get(enr.companyId), placementNameMap.get(enr.placementId))}`,
        targetHref: `/repository/operations?tab=enrollments&inspect=${enr.id}`,
        updatedAt: enr.enrolledAt,
      });
    });

    snapshot.assessmentSubmissions.forEach((sub) => {
      const mod = moduleMap.get(sub.moduleId);
      entries.push({
        uid: `submission:${sub.id}`,
        groupId: "operations",
        entityType: "assessmentSubmissions",
        entityLabel: "Pengumpulan Evaluasi",
        recordId: String(sub.id),
        codeOrKey: sub.category,
        name: `${sub.participantName} — ${sub.category}`,
        status:
          sub.reviewStatus === "pending_review"
            ? "Menunggu Koreksi"
            : sub.reviewStatus === "graded"
              ? "Terkoreksi Manual"
              : "Skor Otomatis",
        isArchived: false,
        needsAction: sub.reviewStatus === "pending_review",
        relationsText: `${mod?.moduleCode || "MOD"} • Skor ${sub.score}`,
        targetHref: `/repository/operations?tab=submissions&inspect=${sub.id}`,
        updatedAt: sub.submittedAt,
      });
    });
  }

  // Governance
  if (canAccessRepositoryGroup(role, "governance")) {
    snapshot.reports.forEach((rep) => {
      entries.push({
        uid: `report:${rep.id}`,
        groupId: "governance",
        entityType: "reports",
        entityLabel: rep.isWeeklyTcReport ? "Weekly Report TC" : "Laporan Pelatihan",
        recordId: String(rep.id),
        codeOrKey: rep.batchCode || rep.moduleCode || `RPT-${rep.id}`,
        name: rep.reportTitle,
        status: rep.verificationStatus,
        isArchived: rep.verificationStatus === "Archived",
        needsAction: rep.verificationStatus === "Pending Verification",
        relationsText: `${rep.moduleCode} • ${placementNameMap.get(rep.placementId) || "-"} • ${rep.totalParticipants
          } Peserta`,
        targetHref: `/repository/governance?tab=reports&inspect=${rep.id}`,
        updatedAt: rep.reportDate,
      });
    });
  }

  return entries;
}

function getSafeCompanyOrPl(co?: string, pl?: string): string {
  return [co, pl].filter(Boolean).join(" • ") || "-";
}

export function searchRepositoryIndex(
  entries: RepositorySearchEntry[],
  query: string,
  filters?: { groupId?: RepositoryGroupId | "all"; status?: string }
): RepositorySearchEntry[] {
  const q = query.trim().toLowerCase();
  return entries.filter((item) => {
    if (
      filters?.groupId &&
      filters.groupId !== "all" &&
      filters.groupId !== "overview" &&
      item.groupId !== filters.groupId
    ) {
      return false;
    }
    if (filters?.status && filters.status !== "ALL") {
      if (filters.status === "NEEDS_ACTION" && !item.needsAction) return false;
      else if (filters.status === "ARCHIVED" && !item.isArchived) return false;
      else if (filters.status === "ACTIVE" && item.isArchived) return false;
      else if (
        filters.status !== "NEEDS_ACTION" &&
        filters.status !== "ARCHIVED" &&
        filters.status !== "ACTIVE" &&
        item.status !== filters.status
      ) {
        return false;
      }
    }
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      item.codeOrKey.toLowerCase().includes(q) ||
      item.recordId.toLowerCase().includes(q) ||
      item.entityLabel.toLowerCase().includes(q) ||
      item.status.toLowerCase().includes(q) ||
      item.relationsText.toLowerCase().includes(q)
    );
  });
}

export function computeRepositoryMetrics(
  snapshot: LMSStoreSnapshot,
  role: UserRole
): RepositoryDashboardMetrics {
  const index = buildRepositoryGlobalIndex(snapshot, role);

  const countMasterActive =
    (canAccessMasterCategory(role, "companies")
      ? snapshot.companies.filter((c) => c.isActive).length
      : 0) +
    (canAccessMasterCategory(role, "placements")
      ? snapshot.placements.filter((p) => p.isActive).length
      : 0) +
    (canAccessMasterCategory(role, "positions")
      ? snapshot.jobPositions.filter((jp) => jp.isActive).length
      : 0) +
    (canAccessMasterCategory(role, "levels")
      ? snapshot.jobLevels.filter((jl) => jl.isActive).length
      : 0) +
    (canAccessMasterCategory(role, "programs")
      ? snapshot.trainingNames.filter((t) => t.isActive).length
      : 0);

  const countMasterTotal =
    (canAccessMasterCategory(role, "companies") ? snapshot.companies.length : 0) +
    (canAccessMasterCategory(role, "placements") ? snapshot.placements.length : 0) +
    (canAccessMasterCategory(role, "positions") ? snapshot.jobPositions.length : 0) +
    (canAccessMasterCategory(role, "levels") ? snapshot.jobLevels.length : 0) +
    (canAccessMasterCategory(role, "programs") ? snapshot.trainingNames.length : 0);

  const masterSummary: RepositoryCategorySummary = {
    groupId: "master",
    label: "Master Data",
    href: canAccessMasterCategory(role, "companies")
      ? "/repository/master/companies"
      : "/repository/master/programs",
    total: countMasterTotal,
    active: countMasterActive,
    archived: countMasterTotal - countMasterActive,
    needsAction: 0,
    accessible: canAccessRepositoryGroup(role, "master"),
    breakdown: [
      ...(canAccessMasterCategory(role, "companies")
        ? [
          {
            key: "companies",
            label: "Perusahaan",
            count: snapshot.companies.length,
            href: "/repository/master/companies",
          },
        ]
        : []),
      ...(canAccessMasterCategory(role, "placements")
        ? [
          {
            key: "placements",
            label: "Lokasi",
            count: snapshot.placements.length,
            href: "/repository/master/placements",
          },
        ]
        : []),
      ...(canAccessMasterCategory(role, "positions")
        ? [
          {
            key: "positions",
            label: "Jabatan",
            count: snapshot.jobPositions.length,
            href: "/repository/master/positions",
          },
        ]
        : []),
      ...(canAccessMasterCategory(role, "levels")
        ? [
          {
            key: "levels",
            label: "Level Jabatan",
            count: snapshot.jobLevels.length,
            href: "/repository/master/levels",
          },
        ]
        : []),
      ...(canAccessMasterCategory(role, "programs")
        ? [
          {
            key: "programs",
            label: "Program Pelatihan",
            count: snapshot.trainingNames.length,
            href: "/repository/master/programs",
          },
        ]
        : []),
    ],
  };

  const usersSummary: RepositoryCategorySummary = {
    groupId: "users",
    label: "Pengguna & Hak Akses",
    href: "/repository/users",
    total: snapshot.users.length,
    active: snapshot.users.filter((u) => u.isActive).length,
    archived: snapshot.users.filter((u) => !u.isActive).length,
    needsAction: 0,
    accessible: canAccessRepositoryGroup(role, "users"),
    breakdown: [
      {
        key: "kepala_admin",
        label: "Kepala Admin",
        count: snapshot.users.filter((u) => u.role === "kepala_admin").length,
        href: "/repository/users?role=kepala_admin",
      },
      {
        key: "admin",
        label: "Admin Operasional",
        count: snapshot.users.filter((u) => u.role === "admin").length,
        href: "/repository/users?role=admin",
      },
      {
        key: "trainer",
        label: "Trainer",
        count: snapshot.users.filter((u) => u.role === "trainer").length,
        href: "/repository/users?role=trainer",
      },
      {
        key: "trainee",
        label: "Trainee",
        count: snapshot.users.filter((u) => u.role === "trainee").length,
        href: "/repository/users?role=trainee",
      },
    ],
  };

  const tieredList = snapshot.tieredPrograms || [];
  const currArchived =
    snapshot.modules.filter((m) => m.verificationStatus === "Archived").length +
    tieredList.filter((p) => p.status === "Archived").length;
  const currTotal =
    snapshot.modules.length + snapshot.materials.length + tieredList.length;
  const currNeedsAction =
    snapshot.modules.filter(
      (m) =>
        m.verificationStatus === "Pending Verification" ||
        m.verificationStatus === "Rejected"
    ).length + tieredList.filter((p) => p.status === "Draft").length;

  const curriculumSummary: RepositoryCategorySummary = {
    groupId: "curriculum",
    label: "Kurikulum & Pembelajaran",
    href: "/repository/curriculum",
    total: currTotal,
    active: currTotal - currArchived,
    archived: currArchived,
    needsAction: currNeedsAction,
    accessible: canAccessRepositoryGroup(role, "curriculum"),
    breakdown: [
      {
        key: "modules",
        label: "Modul",
        count: snapshot.modules.length,
        href: "/repository/curriculum?tab=modules",
      },
      {
        key: "materials",
        label: "Materi",
        count: snapshot.materials.length,
        href: "/repository/curriculum?tab=materials",
      },
      {
        key: "programs",
        label: "Sekolah Berjenjang",
        count: tieredList.length,
        href: "/repository/curriculum?tab=programs",
      },
      {
        key: "weights",
        label: "Konfig Bobot",
        count: Object.keys(snapshot.moduleWeights || {}).length,
        href: "/repository/curriculum?tab=weights",
      },
    ],
  };

  const evalTotal =
    snapshot.quizPackages.length +
    snapshot.mcQuestions.length +
    snapshot.essayPrompts.length +
    snapshot.caseTasks.length +
    snapshot.crosswordClues.length +
    snapshot.sopGames.length;

  const evaluationsSummary: RepositoryCategorySummary = {
    groupId: "evaluations",
    label: "Bank Soal & Evaluasi",
    href: "/repository/evaluations",
    total: evalTotal,
    active: evalTotal,
    archived: 0,
    needsAction: 0,
    accessible: canAccessRepositoryGroup(role, "evaluations"),
    breakdown: [
      {
        key: "packages",
        label: "Paket Quiz & Games",
        count: snapshot.quizPackages.length,
        href: "/repository/evaluations?tab=packages",
      },
      {
        key: "mc",
        label: "Pilihan Ganda",
        count: snapshot.mcQuestions.length,
        href: "/repository/evaluations?tab=mc",
      },
      {
        key: "essay",
        label: "Esai",
        count: snapshot.essayPrompts.length,
        href: "/repository/evaluations?tab=essay",
      },
      {
        key: "tasks",
        label: "Studi Kasus",
        count: snapshot.caseTasks.length,
        href: "/repository/evaluations?tab=tasks",
      },
      {
        key: "tts",
        label: "Clue TTS",
        count: snapshot.crosswordClues.length,
        href: "/repository/evaluations?tab=tts",
      },
      {
        key: "games",
        label: "Games SOP",
        count: snapshot.sopGames.length,
        href: "/repository/evaluations?tab=games",
      },
    ],
  };

  const personalNotesCount = Object.values(
    snapshot.personalNotesByUserMaterial || {}
  ).reduce((acc, rec) => acc + Object.keys(rec || {}).length, 0);
  const certIssuedCount = snapshot.enrollments.filter(
    (e) => Boolean(e.certificateNumber)
  ).length;
  const opsArchived =
    snapshot.schedules.filter((s) => s.scheduleStatus === "Cancelled").length +
    snapshot.enrollments.filter(
      (e) => e.status === "Cancelled" || e.status === "Suspended"
    ).length;
  const opsTotal =
    snapshot.schedules.length +
    snapshot.enrollments.length +
    snapshot.assessmentSubmissions.length +
    personalNotesCount;
  const opsNeedsAction =
    snapshot.schedules.filter((s) => s.scheduleStatus === "Pending").length +
    snapshot.assessmentSubmissions.filter((s) => s.reviewStatus === "pending_review")
      .length;

  const operationsSummary: RepositoryCategorySummary = {
    groupId: "operations",
    label: "Operasional Pelatihan",
    href: "/repository/operations",
    total: opsTotal,
    active: opsTotal - opsArchived,
    archived: opsArchived,
    needsAction: opsNeedsAction,
    accessible: canAccessRepositoryGroup(role, "operations"),
    breakdown: [
      {
        key: "schedules",
        label: "Jadwal Batch",
        count: snapshot.schedules.length,
        href: "/repository/operations?tab=schedules",
      },
      {
        key: "enrollments",
        label: "Enrollment",
        count: snapshot.enrollments.length,
        href: "/repository/operations?tab=enrollments",
      },
      {
        key: "submissions",
        label: "Riwayat Evaluasi",
        count: snapshot.assessmentSubmissions.length,
        href: "/repository/operations?tab=submissions",
      },
      {
        key: "certificates",
        label: "E-Sertifikat",
        count: certIssuedCount,
        href: "/repository/operations?tab=certificates",
      },
    ],
  };

  const repArchived = snapshot.reports.filter(
    (r) => r.verificationStatus === "Archived"
  ).length;
  const auditVisibleCount = hasPermission(role, "view_audit_logs")
    ? snapshot.auditLogs.length
    : 0;
  const govTotal = snapshot.reports.length + auditVisibleCount;
  const govNeedsAction = snapshot.reports.filter(
    (r) => r.verificationStatus === "Pending Verification"
  ).length;

  const governanceSummary: RepositoryCategorySummary = {
    groupId: "governance",
    label: "Laporan & Audit",
    href: "/repository/governance",
    total: govTotal,
    active: govTotal - repArchived,
    archived: repArchived,
    needsAction: govNeedsAction,
    accessible: canAccessRepositoryGroup(role, "governance"),
    breakdown: [
      {
        key: "reports",
        label: "Laporan & Weekly TC",
        count: snapshot.reports.length,
        href: "/repository/governance?tab=reports",
      },
      ...(hasPermission(role, "view_audit_logs")
        ? [
          {
            key: "audit",
            label: "Log Audit",
            count: snapshot.auditLogs.length,
            href: "/repository/governance?tab=audit",
          },
        ]
        : []),
    ],
  };

  const allSummaries = [
    masterSummary,
    usersSummary,
    curriculumSummary,
    evaluationsSummary,
    operationsSummary,
    governanceSummary,
  ].filter((s) => s.accessible);

  const totalRecords = allSummaries.reduce((acc, s) => acc + s.total, 0);
  const activeRecords = allSummaries.reduce((acc, s) => acc + s.active, 0);
  const archivedRecords = allSummaries.reduce((acc, s) => acc + s.archived, 0);
  const needsActionCount = index.filter((item) => item.needsAction).length;
  const totalCategories = allSummaries.reduce(
    (acc, s) => acc + s.breakdown.length,
    0
  );

  return {
    totalRecords,
    totalCategories,
    activeRecords,
    archivedRecords,
    needsActionCount,
    recentAuditCount: auditVisibleCount,
    categorySummaries: allSummaries,
  };
}

export interface EntityRelationSummary {
  totalReferences: number;
  links: { label: string; count: number; href?: string }[];
  matchingAuditLogs: AuditLogItem[];
}

export function getEntityRelationSummary(
  snapshot: LMSStoreSnapshot,
  entityType:
    | "company"
    | "placement"
    | "position"
    | "level"
    | "program"
    | "user"
    | "module"
    | "quizPackage"
    | "schedule"
    | "enrollment"
    | "report",
  id: string | number
): EntityRelationSummary {
  const strId = String(id);
  const numId = Number(id);
  const links: { label: string; count: number; href?: string }[] = [];
  let targetTableCandidates: string[] = [];

  switch (entityType) {
    case "company": {
      targetTableCandidates = ["master_companies"];
      const userCount = snapshot.users.filter((u) => u.companyId === numId).length;
      const enrCount = snapshot.enrollments.filter((e) => e.companyId === numId).length;
      links.push(
        { label: "Pengguna Terdaftar", count: userCount, href: "/repository/users" },
        {
          label: "Enrollment Pelatihan",
          count: enrCount,
          href: "/repository/operations?tab=enrollments",
        }
      );
      break;
    }
    case "placement": {
      targetTableCandidates = ["master_placements"];
      const userCount = snapshot.users.filter((u) => u.placementId === numId).length;
      const schCount = snapshot.schedules.filter((s) => s.placementId === numId).length;
      const enrCount = snapshot.enrollments.filter((e) => e.placementId === numId).length;
      const repCount = snapshot.reports.filter((r) => r.placementId === numId).length;
      links.push(
        { label: "Pengguna Area", count: userCount, href: "/repository/users" },
        {
          label: "Jadwal Batch",
          count: schCount,
          href: "/repository/operations?tab=schedules",
        },
        {
          label: "Enrollment Peserta",
          count: enrCount,
          href: "/repository/operations?tab=enrollments",
        },
        {
          label: "Laporan TC",
          count: repCount,
          href: "/repository/governance?tab=reports",
        }
      );
      break;
    }
    case "position": {
      targetTableCandidates = ["master_job_positions"];
      const userCount = snapshot.users.filter((u) => u.jobPositionId === numId).length;
      const enrCount = snapshot.enrollments.filter((e) => e.jobPositionId === numId).length;
      const repCount = snapshot.reports.filter((r) => r.jobPositionId === numId).length;
      links.push(
        { label: "Pemegang Jabatan", count: userCount, href: "/repository/users" },
        {
          label: "Peserta Pelatihan",
          count: enrCount,
          href: "/repository/operations?tab=enrollments",
        },
        { label: "Laporan Terkait", count: repCount, href: "/repository/governance" }
      );
      break;
    }
    case "level": {
      targetTableCandidates = ["master_job_levels"];
      const userCount = snapshot.users.filter((u) => u.jobLevelId === numId).length;
      const enrCount = snapshot.enrollments.filter((e) => e.jobLevelId === numId).length;
      links.push(
        { label: "Pengguna pada Level", count: userCount, href: "/repository/users" },
        {
          label: "Peserta pada Level",
          count: enrCount,
          href: "/repository/operations?tab=enrollments",
        }
      );
      break;
    }
    case "program": {
      targetTableCandidates = ["master_training_names"];
      const modCount = snapshot.modules.filter((m) => m.trainingNameId === numId).length;
      const schCount = snapshot.schedules.filter((s) => s.trainingNameId === numId).length;
      const enrCount = snapshot.enrollments.filter((e) => e.trainingNameId === numId).length;
      links.push(
        { label: "Modul Terhubung", count: modCount, href: "/repository/curriculum" },
        {
          label: "Jadwal Batch",
          count: schCount,
          href: "/repository/operations?tab=schedules",
        },
        {
          label: "Peserta Terdaftar",
          count: enrCount,
          href: "/repository/operations?tab=enrollments",
        }
      );
      break;
    }
    case "user": {
      targetTableCandidates = ["users"];
      const enrCount = snapshot.enrollments.filter(
        (e) => e.traineeId === strId || e.trainerId === strId
      ).length;
      const modCount = snapshot.modules.filter(
        (m) => m.ownerTrainerId === strId || m.createdBy === strId
      ).length;
      const schCount = snapshot.schedules.filter((s) => s.trainerId === strId).length;
      const repCount = snapshot.reports.filter(
        (r) => r.createdBy === strId || r.verifiedBy === strId
      ).length;
      links.push(
        {
          label: "Enrollment / Instruktur Peserta",
          count: enrCount,
          href: "/repository/operations?tab=enrollments",
        },
        { label: "Modul Dimiliki", count: modCount, href: "/repository/curriculum" },
        {
          label: "Batch Diampu",
          count: schCount,
          href: "/repository/operations?tab=schedules",
        },
        {
          label: "Laporan Dibuat/Verifikasi",
          count: repCount,
          href: "/repository/governance?tab=reports",
        }
      );
      break;
    }
    case "module": {
      targetTableCandidates = ["modules", "module_materials", "module_grading_weights"];
      const matCount = snapshot.materials.filter((m) => m.moduleId === numId).length;
      const pkgCount = snapshot.quizPackages.filter(
        (p) => p.moduleId === numId || p.linkedModuleIds.includes(numId)
      ).length;
      const progCount = (snapshot.tieredPrograms || []).filter((tp) =>
        tp.sessions.some((ses) => ses.moduleIds.includes(numId))
      ).length;
      const schCount = snapshot.schedules.filter((s) => s.moduleId === numId).length;
      const enrCount = snapshot.enrollments.filter((e) => e.moduleId === numId).length;
      const activeCatCount = (snapshot.moduleEnabledCategories[numId] || []).length;
      links.push(
        { label: "Materi Silabus", count: matCount, href: `/modules/${numId}` },
        {
          label: "Paket Evaluasi & Games",
          count: pkgCount,
          href: `/quiz?moduleId=${numId}`,
        },
        {
          label: "Program Sekolah Berjenjang",
          count: progCount,
          href: "/modules?section=programs",
        },
        { label: "Kategori Bobot Aktif", count: activeCatCount, href: `/quiz?moduleId=${numId}` },
        {
          label: "Jadwal Batch",
          count: schCount,
          href: `/schedule?moduleId=${numId}`,
        },
        {
          label: "Peserta Menggunakan Modul",
          count: enrCount,
          href: `/users-data?moduleId=${numId}`,
        }
      );
      break;
    }
    case "quizPackage": {
      targetTableCandidates = ["quiz_packages"];
      const pkg = snapshot.quizPackages.find((p) => p.id === strId);
      const qCount = pkg
        ? pkg.category === "Pilihan Ganda"
          ? snapshot.mcQuestions.filter((q) => q.quizPackageId === pkg.id).length
          : pkg.category === "Esay"
            ? snapshot.essayPrompts.filter((q) => q.quizPackageId === pkg.id).length
            : pkg.category === "Tugas"
              ? snapshot.caseTasks.filter((q) => q.quizPackageId === pkg.id).length
              : pkg.category === "Teka Teki Silang"
                ? snapshot.crosswordClues.filter((q) => q.quizPackageId === pkg.id).length
                : snapshot.sopGames.filter((q) => q.quizPackageId === pkg.id).length
        : 0;
      const subCount = snapshot.assessmentSubmissions.filter(
        (s) => s.quizPackageId === strId
      ).length;
      links.push(
        { label: "Modul Terhubung", count: pkg?.linkedModuleIds.length || 0, href: `/quiz/${strId}` },
        { label: "Butir Soal / Tantangan", count: qCount, href: `/quiz/${strId}` },
        {
          label: "Pengumpulan Jawaban Peserta",
          count: subCount,
          href: "/repository/operations?tab=submissions",
        }
      );
      break;
    }
    case "schedule": {
      targetTableCandidates = ["training_schedules"];
      const sch = snapshot.schedules.find((s) => s.id === numId);
      const partCount = sch?.participantEnrollmentIds?.length || 0;
      const attCount = Object.keys(sch?.attendanceMap || {}).length;
      const repCount = snapshot.reports.filter((r) => r.scheduleId === numId).length;
      links.push(
        { label: "Peserta Batch", count: partCount, href: `/schedule/${numId}` },
        { label: "Catatan Presensi", count: attCount, href: `/schedule/${numId}` },
        {
          label: "Laporan Pelatihan",
          count: repCount,
          href: "/repository/governance?tab=reports",
        }
      );
      break;
    }
    case "enrollment": {
      targetTableCandidates = ["user_enrollments", "user_training_enrollments"];
      const enr = snapshot.enrollments.find((e) => e.id === numId);
      const subCount = snapshot.assessmentSubmissions.filter(
        (s) => s.enrollmentId === numId
      ).length;
      const noteCount = Object.keys(
        (enr && snapshot.personalNotesByUserMaterial?.[enr.traineeId]) || {}
      ).length;
      links.push(
        {
          label: "Materi Diselesaikan",
          count: enr?.completedMaterialIds?.length || 0,
          href: `/trainee-portal/transcript/${numId}`,
        },
        {
          label: "Pengumpulan Evaluasi",
          count: subCount,
          href: "/repository/operations?tab=submissions",
        },
        { label: "Catatan Belajar", count: noteCount },
        {
          label: "Status E-Sertifikat",
          count: enr?.certificateNumber ? 1 : 0,
          href: `/trainee-portal/transcript/${numId}`,
        }
      );
      break;
    }
    case "report": {
      targetTableCandidates = ["training_reports"];
      const rep = snapshot.reports.find((r) => r.id === numId);
      links.push(
        { label: "Total Peserta Dilaporkan", count: rep?.totalParticipants || 0 },
        { label: "Dokumen Lampiran", count: rep?.documentationUrls?.length || 0 }
      );
      break;
    }
  }

  const totalReferences = links.reduce((sum, l) => sum + l.count, 0);
  const matchingAuditLogs = snapshot.auditLogs
    .filter(
      (log) =>
        targetTableCandidates.includes(log.targetTable) &&
        String(log.entityId || "") === strId
    )
    .slice(0, 12);

  return { totalReferences, links, matchingAuditLogs };
}

export function paginateItems<T>(
  items: T[],
  page: number,
  pageSize: number
): {
  slice: T[];
  totalItems: number;
  totalPages: number;
  currentPage: number;
  startIndex: number;
  endIndex: number;
} {
  const totalItems = items.length;
  const safeSize = Math.max(1, pageSize);
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const currentPage = Math.min(Math.max(1, page), totalPages);
  const startIndex = (currentPage - 1) * safeSize;
  const slice = items.slice(startIndex, startIndex + safeSize);
  const endIndex = startIndex + slice.length;
  return { slice, totalItems, totalPages, currentPage, startIndex, endIndex };
}
