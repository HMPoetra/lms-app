import {
  ApprovalStatus,
  CaseStudyTask,
  CrosswordClueItem,
  DurationUnitType,
  EssayPrompt,
  GradingWeightsMap,
  LMSStoreSnapshot,
  MasterTrainingName,
  ModuleArenaWeightConfig,
  ModuleItem,
  ModuleMaterial,
  ModuleQuizPackage,
  MultipleChoiceQuestion,
  ParticipantInvitationRule,
  QuizCategory,
  SopGameChallenge,
  TieredProgramSession,
  TieredSchoolProgram,
  TieredSessionSyllabusComponent,
  TrainingMethod,
  TrainingSchedule,
  UserAccount,
  UserRole,
  UserTrainingEnrollment,
} from "./lms-types";
import { hasPermission } from "./lms-rbac";
import {
  computeCategoryWeightsFromCounts,
  computeModuleCategoryCounts,
  convertDurationToHours,
  DEFAULT_MODULE_WEIGHT_CONFIG,
  DEFAULT_ZERO_WEIGHTS,
  deriveQuizShareCode,
  distributeWeightsTo100,
  formatDateTimeNow,
  normalizeTieredProgramSessions,
  normalizeWeightsForActiveCategories,
  QUIZ_CATEGORIES,
} from "./lms-engine";
import {
  ALLOWED_USER_ROLES,
  appendDefaultEmailDomain,
  buildAutoEmailFromName,
  sanitizePlainText,
  validateApprovalStatus,
  validateEmail,
  validateModuleInput,
  validateProfileUpdateInput,
  validateSafeUrl,
  validateScheduleInput,
} from "./lms-validation";
import {
  computeEndTimeFromStart,
  normalizeInvitationRule,
  resolveInvitedUsersFromRule,
} from "./lms-audience";
import { hashPasswordScrypt } from "./server-security";
import {
  appendAuditInSnapshot,
  reconcileModuleEnrollmentsInSnapshot,
  reconcileSingleEnrollmentInSnapshot,
  ServerActionOutcome,
  syncCategoriesAndWeightsInSnapshot,
} from "./server-reconcile";

export type { ServerActionOutcome };

function fail(error: string): ServerActionOutcome {
  return { ok: false, error };
}

interface SyllabusScheduleInput {
  enabled?: boolean;
  startDate?: string;
  endDate?: string;
  startTime?: string;
  endTime?: string;
  method?: TrainingMethod;
  roomOrLink?: string;
  placementId?: number;
  maxQuota?: number;
  batchPrefix?: string;
  sessionTitleLabel?: string;
}

function appendSyllabusAutoScheduleToSnapshot(params: {
  snap: LMSStoreSnapshot;
  actor: UserAccount;
  moduleId: number;
  componentTitle: string;
  contentType: string;
  durationMinutes: number;
  scheduleInput?: SyllabusScheduleInput | null;
}): { snap: LMSStoreSnapshot; schedule?: TrainingSchedule; error?: string } {
  const { snap, actor, moduleId, componentTitle, contentType, durationMinutes, scheduleInput } = params;
  if (!scheduleInput || scheduleInput.enabled === false) {
    return { snap };
  }
  const startDate = String(scheduleInput.startDate || "").trim();
  const startTime = String(scheduleInput.startTime || "").trim();
  if (!startDate || !startTime) {
    return { snap };
  }
  const targetMod = snap.modules.find((m) => m.id === moduleId);
  if (!targetMod) {
    return { snap, error: "Modul acuan untuk pembuatan jadwal otomatis tidak ditemukan." };
  }
  const endDate = String(scheduleInput.endDate || startDate).trim() || startDate;
  const rawEndTime = String(scheduleInput.endTime || "").trim();
  const endTime =
    rawEndTime && (!startDate || startDate !== endDate || rawEndTime > startTime)
      ? rawEndTime
      : computeEndTimeFromStart(startTime, durationMinutes);
  const method: TrainingMethod =
    scheduleInput.method && ["Online", "Offline", "Hybrid"].includes(scheduleInput.method)
      ? scheduleInput.method
      : contentType === "Kelas Online" || contentType === "Virtual Meeting"
        ? "Online"
        : "Online";
  const prefixLabel = scheduleInput.sessionTitleLabel
    ? `[${sanitizePlainText(scheduleInput.sessionTitleLabel, 60)}] `
    : "";
  const defaultRoom = `${prefixLabel}${sanitizePlainText(componentTitle, 120)} (${sanitizePlainText(contentType, 32)})`;
  const roomOrLink = sanitizePlainText(scheduleInput.roomOrLink || defaultRoom, 240) || defaultRoom;

  const valid = validateScheduleInput({
    moduleId: targetMod.id,
    trainerId: targetMod.ownerTrainerId || actor.id,
    method,
    roomOrLink,
    startDate,
    endDate,
    startTime,
    endTime,
    maxQuota: scheduleInput.maxQuota ?? 50,
  });
  if (!valid.ok || !valid.data) {
    return { snap, error: valid.error || "Data tanggal/waktu jadwal silabus tidak valid." };
  }

  const nextId = snap.schedules.reduce((mx, s) => Math.max(mx, s.id), 0) + 1;
  const rawPrefix = sanitizePlainText(scheduleInput.batchPrefix || `SLB-${targetMod.moduleCode}`, 36)
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, "");
  let batchCode = `${rawPrefix || "SLB"}-${String(nextId).padStart(3, "0")}`;
  if (snap.schedules.some((s) => s.batchCode.toUpperCase() === batchCode)) {
    batchCode = `${rawPrefix || "SLB"}-${nextId}-${String(Date.now()).slice(-3)}`;
  }

  const moduleParticipantIds = snap.enrollments
    .filter((e) => e.moduleId === targetMod.id && e.status !== "Cancelled")
    .slice(0, valid.data.maxQuota)
    .map((e) => e.id);
  const totalHours = Math.max(0.5, Number((Math.max(15, durationMinutes) / 60).toFixed(1)));
  const createdSchedule: TrainingSchedule = {
    id: nextId,
    batchCode,
    trainingNameId: targetMod.trainingNameId,
    moduleId: targetMod.id,
    trainerId: valid.data.trainerId,
    placementId: Number(scheduleInput.placementId || actor.placementId || snap.placements[0]?.id || 1),
    method: valid.data.method,
    startDate: valid.data.startDate,
    endDate: valid.data.endDate,
    startTime: valid.data.startTime,
    endTime: valid.data.endTime,
    durationValue: Math.max(1, Math.round(durationMinutes / 60) || 1),
    durationUnit: "Hour",
    totalHours,
    roomOrLink: valid.data.roomOrLink,
    maxQuota: valid.data.maxQuota,
    scheduleStatus: "On Progress",
    participantEnrollmentIds: moduleParticipantIds,
    attendanceMap: {},
    attendanceByDate: {},
    attendanceHistory: [],
    overrideUnapprovedReason:
      targetMod.verificationStatus !== "Approved" ? "AUTO_SYLLABUS" : undefined,
    overrideApprovedBy:
      targetMod.verificationStatus !== "Approved" ? actor.fullName : undefined,
  };

  let nextSnap: LMSStoreSnapshot = {
    ...snap,
    schedules: [...snap.schedules, createdSchedule],
  };
  nextSnap = {
    ...nextSnap,
    auditLogs: appendAuditInSnapshot(
      nextSnap,
      actor,
      "ADD_SYLLABUS_SCHEDULE",
      "training_schedules",
      {},
      createdSchedule as unknown as Record<string, unknown>,
      String(nextId),
      `Otomatis dari Tambah & Sisipkan Komponen Silabus: ${componentTitle}`
    ),
  };
  return { snap: nextSnap, schedule: createdSchedule };
}

function autoEnrollMatchedUsersForModulesInSnapshot(params: {
  snap: LMSStoreSnapshot;
  moduleIds: number[];
  rule: ParticipantInvitationRule;
  actor: UserAccount;
  allocateCertSeq: () => number;
  allowAllModeAutoEnroll?: boolean;
}): { snap: LMSStoreSnapshot; createdCount: number } {
  const { snap, moduleIds, rule, actor, allocateCertSeq, allowAllModeAutoEnroll = false } = params;
  if (rule.mode !== "targeted" && !allowAllModeAutoEnroll) {
    return { snap, createdCount: 0 };
  }
  const uniqueModIds = Array.from(new Set(moduleIds.filter((id) => Number.isInteger(id) && id > 0)));
  if (uniqueModIds.length === 0) {
    return { snap, createdCount: 0 };
  }

  const matchedUsers = resolveInvitedUsersFromRule({
    rule,
    users: snap.users,
    jobPositions: snap.jobPositions,
  }).map((m) => m.user);
  if (matchedUsers.length === 0) {
    return { snap, createdCount: 0 };
  }

  let nextEnrId = snap.enrollments.reduce((mx, e) => Math.max(mx, e.id), 0);
  const nextEnrollments = [...snap.enrollments];
  const addedEnrollmentIdsByMod = new Map<number, number[]>();
  let createdCount = 0;
  const todayStr = formatDateTimeNow().slice(0, 10);

  for (const modId of uniqueModIds) {
    const mod = snap.modules.find((m) => m.id === modId);
    if (!mod) continue;
    for (const user of matchedUsers) {
      const already = nextEnrollments.some(
        (e) => e.traineeId === user.id && e.moduleId === modId && e.status !== "Cancelled"
      );
      if (already) continue;
      nextEnrId += 1;
      const draft: UserTrainingEnrollment = {
        id: nextEnrId,
        traineeId: user.id,
        fullName: user.fullName,
        phoneNumber: user.phoneNumber || "-",
        jobPositionId: user.jobPositionId || snap.jobPositions[0]?.id || 1,
        jobLevelId: user.jobLevelId || snap.jobLevels[0]?.id || 1,
        placementId: user.placementId || snap.placements[0]?.id || 1,
        gender: user.gender || "Male",
        companyId: user.companyId || snap.companies[0]?.id || 1,
        trainingNameId: mod.trainingNameId,
        method: "Online",
        status: "On Progress",
        trainerId: mod.ownerTrainerId || actor.id,
        durationValue: mod.standardHours || 8,
        durationUnit: "Hour",
        hours: mod.standardHours || 8,
        moduleId: mod.id,
        finalGrade: 0,
        quizScores: { ...DEFAULT_ZERO_WEIGHTS },
        completedMaterialIds: [],
        materialNotes: {},
        proctoringViolations: [],
        isPassed: false,
        enrolledAt: todayStr,
      };
      const rec = reconcileSingleEnrollmentInSnapshot({
        enrollment: draft,
        snap,
        actor,
        allocateCertSeq,
      });
      nextEnrollments.push(rec.enrollment);
      createdCount += 1;
      const list = addedEnrollmentIdsByMod.get(modId) || [];
      list.push(rec.enrollment.id);
      addedEnrollmentIdsByMod.set(modId, list);
    }
  }

  if (createdCount === 0) {
    return { snap, createdCount: 0 };
  }

  const nextSchedules = snap.schedules.map((s) => {
    const added = addedEnrollmentIdsByMod.get(s.moduleId);
    if (!added || added.length === 0 || s.scheduleStatus === "Cancelled") return s;
    if (s.overrideUnapprovedReason !== "AUTO_SYLLABUS" && !s.batchCode.startsWith("SLB-") && !s.batchCode.startsWith("MFL-")) {
      return s;
    }
    const existingIds = new Set(s.participantEnrollmentIds || []);
    const merged = [...(s.participantEnrollmentIds || [])];
    for (const eid of added) {
      if (!existingIds.has(eid) && merged.length < s.maxQuota) {
        merged.push(eid);
        existingIds.add(eid);
      }
    }
    return { ...s, participantEnrollmentIds: merged };
  });

  return {
    snap: {
      ...snap,
      enrollments: nextEnrollments,
      schedules: nextSchedules,
    },
    createdCount,
  };
}

function canEditModuleScope(actor: UserAccount, mod: ModuleItem): boolean {
  if (actor.role === "kepala_admin") return true;
  if (!hasPermission(actor.role, "manage_module")) return false;
  return mod.ownerTrainerId === actor.id || mod.createdBy === actor.id;
}

function canManageCurriculumForModule(
  actor: UserAccount,
  snap: LMSStoreSnapshot,
  moduleId: number
): boolean {
  if (actor.role === "kepala_admin") return true;
  const mod = snap.modules.find((m) => m.id === moduleId);
  if (!mod) return false;
  if (
    !hasPermission(actor.role, "manage_quiz") &&
    !hasPermission(actor.role, "manage_module")
  ) {
    return false;
  }
  return mod.ownerTrainerId === actor.id || mod.createdBy === actor.id;
}

function normalizeOptionalModuleId(raw: unknown): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

function resolveQuizItemModuleId(
  snap: LMSStoreSnapshot,
  rawModuleId: unknown,
  quizPackageId?: string
): number {
  const pkg = quizPackageId
    ? snap.quizPackages.find((x) => x.id === quizPackageId)
    : undefined;
  if (pkg) {
    const cleanLinked = (pkg.linkedModuleIds || []).filter((id) => id > 0);
    if (cleanLinked.length === 0 && pkg.moduleId <= 0) return 0;
    const candidate = normalizeOptionalModuleId(rawModuleId);
    if (candidate > 0 && (candidate === pkg.moduleId || cleanLinked.includes(candidate))) {
      return candidate;
    }
    return pkg.moduleId > 0 ? pkg.moduleId : cleanLinked[0] || 0;
  }
  return normalizeOptionalModuleId(rawModuleId);
}

function canManageQuizItemScope(
  actor: UserAccount,
  snap: LMSStoreSnapshot,
  moduleId: number,
  quizPackageId?: string
): boolean {
  if (actor.role === "kepala_admin") return true;
  if (!hasPermission(actor.role, "manage_quiz")) return false;
  const pkg = quizPackageId
    ? snap.quizPackages.find((x) => x.id === quizPackageId)
    : undefined;
  if (pkg) {
    if (pkg.createdBy === actor.id) return true;
    const linked = (pkg.linkedModuleIds || []).filter((id) => id > 0);
    if (linked.length > 0) {
      return linked.some((mid) => canManageCurriculumForModule(actor, snap, mid));
    }
    if (pkg.moduleId > 0) {
      return canManageCurriculumForModule(actor, snap, pkg.moduleId);
    }
    return false;
  }
  if (!Number.isInteger(moduleId) || moduleId <= 0) {
    return true;
  }
  return canManageCurriculumForModule(actor, snap, moduleId);
}

function parseFinitePositiveWeight(raw: unknown): number | null {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return null;
  return n;
}

const MAX_BULK_IMPORT_USERS = 200;

function resolveMasterRefId<T extends { id: number; isActive?: boolean }>(
  items: T[],
  rawValue: unknown,
  matchers: Array<(item: T, qLower: string) => boolean>
): number {
  const fallback = items.find((i) => i.isActive !== false)?.id || items[0]?.id || 1;
  if (rawValue === undefined || rawValue === null) return fallback;
  if (typeof rawValue === "number" && Number.isFinite(rawValue)) {
    const found = items.find((i) => i.id === rawValue);
    if (found) return found.id;
  }
  const str = String(rawValue).trim();
  if (!str) return fallback;
  const num = Number(str);
  if (Number.isFinite(num) && String(num) === str) {
    const byId = items.find((i) => i.id === num);
    if (byId) return byId.id;
  }
  const qLower = str.toLowerCase();
  const matched = items.find((item) => matchers.some((fn) => fn(item, qLower)));
  return matched ? matched.id : fallback;
}

function normalizeBulkUserRole(raw: unknown): UserRole | null {
  if (typeof raw !== "string") return null;
  const norm = raw.trim().toLowerCase().replace(/\s+/g, "_");
  if (norm === "kepala_admin" || norm === "head_admin" || norm === "kepala") {
    return "kepala_admin";
  }
  if (norm === "admin" || norm === "admin_operasional") return "admin";
  if (norm === "trainer" || norm === "instruktur") return "trainer";
  if (norm === "trainee" || norm === "peserta" || norm === "user") return "trainee";
  return ALLOWED_USER_ROLES.includes(norm as UserRole) ? (norm as UserRole) : null;
}

function normalizeUserGender(raw: unknown): UserAccount["gender"] {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (s === "female" || s === "p" || s === "perempuan" || s === "wanita") {
    return "Female";
  }
  return "Male";
}

function cleanupDeletedUsersFromSnapshot(
  snap: LMSStoreSnapshot,
  deletedIds: Set<string>,
  actor: UserAccount
): { nextSnap: LMSStoreSnapshot; removedEnrollments: number } {
  const remainingUsers = snap.users.filter((u) => !deletedIds.has(u.id));
  const fallbackAdminId =
    remainingUsers.find((u) => u.id === actor.id)?.id ||
    remainingUsers.find((u) => u.role === "kepala_admin" && u.isActive)?.id ||
    remainingUsers.find((u) => u.role === "admin" && u.isActive)?.id ||
    remainingUsers[0]?.id ||
    actor.id;
  const fallbackTrainerId =
    remainingUsers.find((u) => u.role === "trainer" && u.isActive)?.id ||
    fallbackAdminId;

  const removedEnrollmentIds = new Set<number>();
  const remainingEnrollments = snap.enrollments
    .filter((enr) => {
      if (deletedIds.has(enr.traineeId)) {
        removedEnrollmentIds.add(enr.id);
        return false;
      }
      return true;
    })
    .map((enr) =>
      deletedIds.has(enr.trainerId) ? { ...enr, trainerId: fallbackTrainerId } : enr
    );

  const nextSchedules = snap.schedules.map((sch) => {
    const nextParticipants = (sch.participantEnrollmentIds || []).filter(
      (eid) => !removedEnrollmentIds.has(eid)
    );
    const nextAttMap = { ...(sch.attendanceMap || {}) };
    for (const eid of removedEnrollmentIds) {
      delete nextAttMap[eid];
    }
    const nextAttByDate: NonNullable<typeof sch.attendanceByDate> = {};
    for (const [dt, byEnr] of Object.entries(sch.attendanceByDate || {})) {
      const cleanedDay = { ...byEnr };
      for (const eid of removedEnrollmentIds) {
        delete cleanedDay[eid];
      }
      if (Object.keys(cleanedDay).length > 0) {
        nextAttByDate[dt] = cleanedDay;
      }
    }
    const nextHistory = (sch.attendanceHistory || [])
      .filter((h) => !removedEnrollmentIds.has(h.enrollmentId))
      .map((h) =>
        deletedIds.has(h.changedBy) ? { ...h, changedBy: fallbackAdminId } : h
      );
    return {
      ...sch,
      trainerId: deletedIds.has(sch.trainerId) ? fallbackTrainerId : sch.trainerId,
      participantEnrollmentIds: nextParticipants,
      attendanceMap: nextAttMap,
      attendanceByDate: nextAttByDate,
      attendanceHistory: nextHistory,
    };
  });

  const nextModules = snap.modules.map((mod) => ({
    ...mod,
    ownerTrainerId:
      mod.ownerTrainerId && deletedIds.has(mod.ownerTrainerId)
        ? fallbackTrainerId
        : mod.ownerTrainerId,
    createdBy: deletedIds.has(mod.createdBy) ? fallbackAdminId : mod.createdBy,
    verifiedBy:
      mod.verifiedBy && deletedIds.has(mod.verifiedBy) ? undefined : mod.verifiedBy,
  }));

  const nextTieredPrograms = (snap.tieredPrograms || []).map((tp) =>
    deletedIds.has(tp.ownerTrainerId)
      ? { ...tp, ownerTrainerId: fallbackTrainerId }
      : tp
  );

  const nextSubmissions = snap.assessmentSubmissions.filter((sub) => {
    if (sub.enrollmentId !== undefined && removedEnrollmentIds.has(sub.enrollmentId)) {
      return false;
    }
    return true;
  });

  const nextAttemptSessions = (snap.quizAttemptSessions || []).filter(
    (sess) =>
      !deletedIds.has(sess.traineeId) && !removedEnrollmentIds.has(sess.enrollmentId)
  );

  const nextNotes = { ...(snap.personalNotesByUserMaterial || {}) };
  for (const uid of deletedIds) {
    delete nextNotes[uid];
  }

  const nextReports = snap.reports.map((rep) => ({
    ...rep,
    createdBy: deletedIds.has(rep.createdBy) ? fallbackAdminId : rep.createdBy,
    verifiedBy:
      rep.verifiedBy && deletedIds.has(rep.verifiedBy) ? undefined : rep.verifiedBy,
  }));

  return {
    nextSnap: {
      ...snap,
      users: remainingUsers,
      enrollments: remainingEnrollments,
      schedules: nextSchedules,
      modules: nextModules,
      tieredPrograms: nextTieredPrograms,
      assessmentSubmissions: nextSubmissions,
      quizAttemptSessions: nextAttemptSessions,
      personalNotesByUserMaterial: nextNotes,
      reports: nextReports,
    },
    removedEnrollments: removedEnrollmentIds.size,
  };
}

type MasterCategoryKey =
  | "companies"
  | "placements"
  | "positions"
  | "levels"
  | "programs";

interface MasterCategoryDescriptor {
  label: string;
  table: string;
  auditTag: string;
}

const MASTER_CATEGORY_META: Record<MasterCategoryKey, MasterCategoryDescriptor> = {
  companies: {
    label: "Perusahaan",
    table: "master_companies",
    auditTag: "COMPANY",
  },
  placements: {
    label: "System Operasi",
    table: "master_placements",
    auditTag: "PLACEMENT",
  },
  positions: {
    label: "Jabatan",
    table: "master_positions",
    auditTag: "POSITION",
  },
  levels: {
    label: "Level Jabatan",
    table: "master_levels",
    auditTag: "LEVEL",
  },
  programs: {
    label: "Program Pelatihan",
    table: "master_training_names",
    auditTag: "TRAINING_NAME",
  },
};

function parseMasterCategory(raw: unknown): MasterCategoryKey | null {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (
    s === "companies" ||
    s === "placements" ||
    s === "positions" ||
    s === "levels" ||
    s === "programs"
  ) {
    return s;
  }
  return null;
}

function getMasterListByCategory(
  snap: LMSStoreSnapshot,
  category: MasterCategoryKey
): Array<{ id: number; isActive: boolean }> {
  if (category === "companies") return snap.companies;
  if (category === "placements") return snap.placements;
  if (category === "positions") return snap.jobPositions;
  if (category === "levels") return snap.jobLevels;
  return snap.trainingNames;
}

function countMasterReferences(
  snap: LMSStoreSnapshot,
  category: MasterCategoryKey,
  idSet: Set<number>
): number {
  let total = 0;
  if (category === "companies") {
    total += snap.users.filter((u) => idSet.has(u.companyId)).length;
    total += snap.enrollments.filter((e) => idSet.has(e.companyId)).length;
  } else if (category === "placements") {
    total += snap.users.filter((u) => idSet.has(u.placementId)).length;
    total += snap.schedules.filter((s) => idSet.has(s.placementId)).length;
    total += snap.enrollments.filter((e) => idSet.has(e.placementId)).length;
  } else if (category === "positions") {
    total += snap.users.filter((u) => idSet.has(u.jobPositionId)).length;
    total += snap.enrollments.filter((e) => idSet.has(e.jobPositionId)).length;
  } else if (category === "levels") {
    total += snap.users.filter((u) => idSet.has(u.jobLevelId)).length;
    total += snap.enrollments.filter((e) => idSet.has(e.jobLevelId)).length;
  } else {
    total += snap.modules.filter((m) => idSet.has(m.trainingNameId)).length;
    total += snap.schedules.filter((s) => idSet.has(s.trainingNameId)).length;
    total += snap.enrollments.filter((e) => idSet.has(e.trainingNameId)).length;
  }
  return total;
}

function reassignMasterReferencesInSnapshot(
  snap: LMSStoreSnapshot,
  category: MasterCategoryKey,
  deletedIds: Set<number>,
  reassignToId: number
): LMSStoreSnapshot {
  if (category === "companies") {
    return {
      ...snap,
      users: snap.users.map((u) =>
        deletedIds.has(u.companyId) ? { ...u, companyId: reassignToId } : u
      ),
      enrollments: snap.enrollments.map((e) =>
        deletedIds.has(e.companyId) ? { ...e, companyId: reassignToId } : e
      ),
    };
  }
  if (category === "placements") {
    return {
      ...snap,
      users: snap.users.map((u) =>
        deletedIds.has(u.placementId) ? { ...u, placementId: reassignToId } : u
      ),
      schedules: snap.schedules.map((s) =>
        deletedIds.has(s.placementId) ? { ...s, placementId: reassignToId } : s
      ),
      enrollments: snap.enrollments.map((e) =>
        deletedIds.has(e.placementId) ? { ...e, placementId: reassignToId } : e
      ),
    };
  }
  if (category === "positions") {
    return {
      ...snap,
      users: snap.users.map((u) =>
        deletedIds.has(u.jobPositionId) ? { ...u, jobPositionId: reassignToId } : u
      ),
      enrollments: snap.enrollments.map((e) =>
        deletedIds.has(e.jobPositionId) ? { ...e, jobPositionId: reassignToId } : e
      ),
    };
  }
  if (category === "levels") {
    return {
      ...snap,
      users: snap.users.map((u) =>
        deletedIds.has(u.jobLevelId) ? { ...u, jobLevelId: reassignToId } : u
      ),
      enrollments: snap.enrollments.map((e) =>
        deletedIds.has(e.jobLevelId) ? { ...e, jobLevelId: reassignToId } : e
      ),
    };
  }
  return {
    ...snap,
    modules: snap.modules.map((m) =>
      deletedIds.has(m.trainingNameId) ? { ...m, trainingNameId: reassignToId } : m
    ),
    schedules: snap.schedules.map((s) =>
      deletedIds.has(s.trainingNameId) ? { ...s, trainingNameId: reassignToId } : s
    ),
    enrollments: snap.enrollments.map((e) =>
      deletedIds.has(e.trainingNameId) ? { ...e, trainingNameId: reassignToId } : e
    ),
  };
}

/**
 * Deletes one or more master records safely, reassigning active FK references if requested by Kepala Admin.
 */
function deleteMasterRecordsInSnapshot(params: {
  snap: LMSStoreSnapshot;
  actor: UserAccount;
  category: MasterCategoryKey;
  rawIds: number[];
  reassignToId?: number;
}): ServerActionOutcome {
  const { snap, actor, category, rawIds, reassignToId } = params;
  if (!hasPermission(actor.role, "delete_master_data")) {
    return fail("Hanya Kepala Admin yang berwenang menghapus permanen Master Data.");
  }

  const meta = MASTER_CATEGORY_META[category];
  const currentList = getMasterListByCategory(snap, category);
  const existingMap = new Map(currentList.map((item) => [item.id, item]));
  const deletedIdSet = new Set(
    rawIds.map((n) => Number(n)).filter((n) => Number.isFinite(n) && existingMap.has(n))
  );

  if (deletedIdSet.size === 0) {
    return fail(`Data ${meta.label} yang akan dihapus tidak ditemukan.`);
  }

  const remaining = currentList.filter((item) => !deletedIdSet.has(item.id));
  if (remaining.length === 0) {
    return fail(
      `Minimal harus tersisa 1 data ${meta.label} agar integritas relasi pengguna, jadwal, dan modul tetap terjaga.`
    );
  }

  const refCount = countMasterReferences(snap, category, deletedIdSet);
  let nextSnap = snap;
  let resolvedReassignId: number | undefined;

  if (refCount > 0) {
    const candidateId = Number(reassignToId);
    const validTarget = remaining.find((item) => item.id === candidateId);
    if (!validTarget) {
      return fail(
        `Data ini masih digunakan oleh ${refCount} relasi aktif/historis. Pilih data ${meta.label} pengganti terlebih dahulu sebelum menghapus permanen.`
      );
    }
    resolvedReassignId = validTarget.id;
    nextSnap = reassignMasterReferencesInSnapshot(
      nextSnap,
      category,
      deletedIdSet,
      resolvedReassignId
    );
  }

  const removedItems = currentList.filter((item) => deletedIdSet.has(item.id));
  if (category === "companies") {
    nextSnap = {
      ...nextSnap,
      companies: nextSnap.companies.filter((c) => !deletedIdSet.has(c.id)),
    };
  } else if (category === "placements") {
    nextSnap = {
      ...nextSnap,
      placements: nextSnap.placements.filter((p) => !deletedIdSet.has(p.id)),
    };
  } else if (category === "positions") {
    nextSnap = {
      ...nextSnap,
      jobPositions: nextSnap.jobPositions.filter((p) => !deletedIdSet.has(p.id)),
    };
  } else if (category === "levels") {
    nextSnap = {
      ...nextSnap,
      jobLevels: nextSnap.jobLevels.filter((l) => !deletedIdSet.has(l.id)),
    };
  } else {
    nextSnap = {
      ...nextSnap,
      trainingNames: nextSnap.trainingNames.filter((t) => !deletedIdSet.has(t.id)),
    };
  }

  const actionType =
    deletedIdSet.size > 1
      ? `BULK_DELETE_MASTER_${meta.auditTag}`
      : `DELETE_MASTER_${meta.auditTag}`;
  const entityId =
    deletedIdSet.size === 1
      ? String(Array.from(deletedIdSet)[0])
      : Array.from(deletedIdSet).join(",");

  nextSnap = {
    ...nextSnap,
    auditLogs: appendAuditInSnapshot(
      nextSnap,
      actor,
      actionType,
      meta.table,
      removedItems.length === 1
        ? (removedItems[0] as unknown as Record<string, unknown>)
        : { deletedItems: removedItems },
      {
        deletedCount: removedItems.length,
        reassignedToId: resolvedReassignId ?? null,
        reassignedCount: refCount,
      },
      entityId
    ),
  };

  return {
    ok: true,
    data: {
      deletedCount: removedItems.length,
      reassignedCount: refCount,
      reassignedToId: resolvedReassignId ?? null,
    },
    nextSnap,
  };
}

export function handleCurriculumAndMasterAction(params: {
  action: string;
  payload: Record<string, unknown>;
  snap: LMSStoreSnapshot;
  actor: UserAccount;
  passwordHashes: Map<string, string>;
  allocateCertSeq: () => number;
}): ServerActionOutcome | null {
  const { action, payload, snap, actor, passwordHashes, allocateCertSeq } = params;
  const p = payload;
  const audit = (
    s: LMSStoreSnapshot,
    actionType: string,
    table: string,
    oldObj: object,
    newObj: object,
    entityId?: string,
    reason?: string
  ) => appendAuditInSnapshot(s, actor, actionType, table, oldObj, newObj, entityId, reason);

  switch (action) {
    /* ------------------- MASTER DATA ------------------- */
    case "ADD_COMPANY": {
      if (!hasPermission(actor.role, "manage_master_data")) {
        return fail("Anda tidak memiliki izin mengelola data perusahaan.");
      }
      const companyCode = sanitizePlainText(p.code, 32).toUpperCase();
      const companyName = sanitizePlainText(p.name, 160);
      if (!companyCode || !companyName) {
        return fail("Kode dan nama perusahaan wajib diisi.");
      }
      if (snap.companies.some((c) => c.companyCode.toUpperCase() === companyCode)) {
        return fail(`Kode perusahaan "${companyCode}" sudah terdaftar.`);
      }
      const nextId = snap.companies.reduce((mx, c) => Math.max(mx, c.id), 0) + 1;
      const created = { id: nextId, companyCode, companyName, isActive: true };
      let nextSnap: LMSStoreSnapshot = { ...snap, companies: [...snap.companies, created] };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "ADD_MASTER_COMPANY", "master_companies", {}, created, String(nextId)) };
      return { ok: true, data: created, nextSnap };
    }
    case "UPDATE_COMPANY": {
      if (!hasPermission(actor.role, "manage_master_data")) return fail("Izin ditolak.");
      const id = Number(p.id);
      const existing = snap.companies.find((c) => c.id === id);
      if (!existing) return fail("Perusahaan tidak ditemukan.");
      const patch = (p.patch || {}) as Record<string, unknown>;
      const nextCode =
        patch.companyCode !== undefined
          ? sanitizePlainText(patch.companyCode, 32).toUpperCase()
          : existing.companyCode;
      const nextName =
        patch.companyName !== undefined
          ? sanitizePlainText(patch.companyName, 160)
          : existing.companyName;
      if (!nextCode || !nextName) return fail("Kode dan nama perusahaan wajib diisi.");
      if (snap.companies.some((c) => c.id !== id && c.companyCode.toUpperCase() === nextCode)) {
        return fail(`Kode perusahaan "${nextCode}" sudah digunakan.`);
      }
      const updated = {
        ...existing,
        companyCode: nextCode,
        companyName: nextName,
        isActive: patch.isActive !== undefined ? Boolean(patch.isActive) : existing.isActive,
      };
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        companies: snap.companies.map((c) => (c.id === id ? updated : c)),
      };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "UPDATE_MASTER_COMPANY", "master_companies", existing, updated, String(id)) };
      return { ok: true, data: updated, nextSnap };
    }
    case "TOGGLE_COMPANY_STATUS": {
      if (!hasPermission(actor.role, "manage_master_data")) return fail("Izin ditolak.");
      const id = Number(p.id);
      const existing = snap.companies.find((c) => c.id === id);
      if (!existing) return fail("Perusahaan tidak ditemukan.");
      const updated = { ...existing, isActive: !existing.isActive };
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        companies: snap.companies.map((c) => (c.id === id ? updated : c)),
      };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "TOGGLE_MASTER_COMPANY", "master_companies", existing, updated, String(id)) };
      return { ok: true, data: updated, nextSnap };
    }

    case "ADD_PLACEMENT": {
      if (!hasPermission(actor.role, "manage_master_data")) return fail("Izin ditolak.");
      const placementName = sanitizePlainText(p.name, 160);
      const region = sanitizePlainText(p.region, 120);
      if (!placementName || !region) return fail("Nama System Operasi dan wilayah wajib diisi.");
      const nextId = snap.placements.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
      const created = { id: nextId, placementName, region, isActive: true };
      let nextSnap: LMSStoreSnapshot = { ...snap, placements: [...snap.placements, created] };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "ADD_MASTER_PLACEMENT", "master_placements", {}, created, String(nextId)) };
      return { ok: true, data: created, nextSnap };
    }
    case "UPDATE_PLACEMENT": {
      if (!hasPermission(actor.role, "manage_master_data")) return fail("Izin ditolak.");
      const id = Number(p.id);
      const existing = snap.placements.find((x) => x.id === id);
      if (!existing) return fail("System Operasi tidak ditemukan.");
      const patch = (p.patch || {}) as Record<string, unknown>;
      const placementName = patch.placementName !== undefined ? sanitizePlainText(patch.placementName, 160) : existing.placementName;
      const region = patch.region !== undefined ? sanitizePlainText(patch.region, 120) : existing.region;
      if (!placementName || !region) return fail("Nama System Operasi dan wilayah wajib diisi.");
      const updated = { ...existing, placementName, region, isActive: patch.isActive !== undefined ? Boolean(patch.isActive) : existing.isActive };
      let nextSnap: LMSStoreSnapshot = { ...snap, placements: snap.placements.map((x) => (x.id === id ? updated : x)) };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "UPDATE_MASTER_PLACEMENT", "master_placements", existing, updated, String(id)) };
      return { ok: true, data: updated, nextSnap };
    }
    case "TOGGLE_PLACEMENT_STATUS": {
      if (!hasPermission(actor.role, "manage_master_data")) return fail("Izin ditolak.");
      const id = Number(p.id);
      const existing = snap.placements.find((x) => x.id === id);
      if (!existing) return fail("System Operasi tidak ditemukan.");
      const updated = { ...existing, isActive: !existing.isActive };
      let nextSnap: LMSStoreSnapshot = { ...snap, placements: snap.placements.map((x) => (x.id === id ? updated : x)) };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "TOGGLE_MASTER_PLACEMENT", "master_placements", existing, updated, String(id)) };
      return { ok: true, data: updated, nextSnap };
    }

    case "ADD_POSITION": {
      if (!hasPermission(actor.role, "manage_master_data")) return fail("Izin ditolak.");
      const positionName = sanitizePlainText(p.name, 160);
      const department = sanitizePlainText(p.department, 120);
      if (!positionName || !department) return fail("Nama jabatan dan department wajib diisi.");
      const nextId = snap.jobPositions.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
      const created = { id: nextId, positionName, department, isActive: true };
      let nextSnap: LMSStoreSnapshot = { ...snap, jobPositions: [...snap.jobPositions, created] };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "ADD_MASTER_POSITION", "master_positions", {}, created, String(nextId)) };
      return { ok: true, data: created, nextSnap };
    }
    case "UPDATE_POSITION": {
      if (!hasPermission(actor.role, "manage_master_data")) return fail("Izin ditolak.");
      const id = Number(p.id);
      const existing = snap.jobPositions.find((x) => x.id === id);
      if (!existing) return fail("Jabatan tidak ditemukan.");
      const patch = (p.patch || {}) as Record<string, unknown>;
      const positionName = patch.positionName !== undefined ? sanitizePlainText(patch.positionName, 160) : existing.positionName;
      const department = patch.department !== undefined ? sanitizePlainText(patch.department, 120) : existing.department;
      if (!positionName || !department) return fail("Nama jabatan dan department wajib diisi.");
      const updated = { ...existing, positionName, department, isActive: patch.isActive !== undefined ? Boolean(patch.isActive) : existing.isActive };
      let nextSnap: LMSStoreSnapshot = { ...snap, jobPositions: snap.jobPositions.map((x) => (x.id === id ? updated : x)) };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "UPDATE_MASTER_POSITION", "master_positions", existing, updated, String(id)) };
      return { ok: true, data: updated, nextSnap };
    }
    case "TOGGLE_POSITION_STATUS": {
      if (!hasPermission(actor.role, "manage_master_data")) return fail("Izin ditolak.");
      const id = Number(p.id);
      const existing = snap.jobPositions.find((x) => x.id === id);
      if (!existing) return fail("Jabatan tidak ditemukan.");
      const updated = { ...existing, isActive: !existing.isActive };
      let nextSnap: LMSStoreSnapshot = { ...snap, jobPositions: snap.jobPositions.map((x) => (x.id === id ? updated : x)) };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "TOGGLE_MASTER_POSITION", "master_positions", existing, updated, String(id)) };
      return { ok: true, data: updated, nextSnap };
    }

    case "ADD_LEVEL": {
      if (!hasPermission(actor.role, "manage_master_data")) return fail("Izin ditolak.");
      const levelName = sanitizePlainText(p.name, 120);
      const levelRank = Number(p.rank);
      if (!levelName || !Number.isFinite(levelRank) || levelRank < 1) return fail("Nama level dan peringkat (>= 1) wajib valid.");
      const nextId = snap.jobLevels.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
      const created = { id: nextId, levelName, levelRank, isActive: true };
      let nextSnap: LMSStoreSnapshot = { ...snap, jobLevels: [...snap.jobLevels, created] };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "ADD_MASTER_LEVEL", "master_levels", {}, created, String(nextId)) };
      return { ok: true, data: created, nextSnap };
    }
    case "UPDATE_LEVEL": {
      if (!hasPermission(actor.role, "manage_master_data")) return fail("Izin ditolak.");
      const id = Number(p.id);
      const existing = snap.jobLevels.find((x) => x.id === id);
      if (!existing) return fail("Level tidak ditemukan.");
      const patch = (p.patch || {}) as Record<string, unknown>;
      const levelName = patch.levelName !== undefined ? sanitizePlainText(patch.levelName, 120) : existing.levelName;
      const levelRank = patch.levelRank !== undefined ? Number(patch.levelRank) : existing.levelRank;
      if (!levelName || !Number.isFinite(levelRank) || levelRank < 1) return fail("Nama level dan peringkat wajib valid.");
      const updated = { ...existing, levelName, levelRank, isActive: patch.isActive !== undefined ? Boolean(patch.isActive) : existing.isActive };
      let nextSnap: LMSStoreSnapshot = { ...snap, jobLevels: snap.jobLevels.map((x) => (x.id === id ? updated : x)) };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "UPDATE_MASTER_LEVEL", "master_levels", existing, updated, String(id)) };
      return { ok: true, data: updated, nextSnap };
    }
    case "TOGGLE_LEVEL_STATUS": {
      if (!hasPermission(actor.role, "manage_master_data")) return fail("Izin ditolak.");
      const id = Number(p.id);
      const existing = snap.jobLevels.find((x) => x.id === id);
      if (!existing) return fail("Level tidak ditemukan.");
      const updated = { ...existing, isActive: !existing.isActive };
      let nextSnap: LMSStoreSnapshot = { ...snap, jobLevels: snap.jobLevels.map((x) => (x.id === id ? updated : x)) };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "TOGGLE_MASTER_LEVEL", "master_levels", existing, updated, String(id)) };
      return { ok: true, data: updated, nextSnap };
    }

    case "ADD_TRAINING_NAME": {
      if (!hasPermission(actor.role, "manage_training_programs")) {
        return fail("Anda tidak memiliki izin menambah Program Pelatihan.");
      }
      const trainingCode = sanitizePlainText(p.code, 32).toUpperCase();
      const trainingTitle = sanitizePlainText(p.title, 200);
      const defaultMethod = (String(p.method || "Offline") as TrainingMethod);
      if (!trainingCode || !trainingTitle) return fail("Kode dan judul program pelatihan wajib diisi.");
      if (!["Online", "Offline", "Hybrid"].includes(defaultMethod)) return fail("Metode pelatihan tidak valid.");
      if (snap.trainingNames.some((t) => t.trainingCode.toUpperCase() === trainingCode)) {
        return fail(`Kode program "${trainingCode}" sudah terdaftar.`);
      }
      const nextId = snap.trainingNames.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
      const created: MasterTrainingName = { id: nextId, trainingCode, trainingTitle, defaultMethod, isActive: true };
      let nextSnap: LMSStoreSnapshot = { ...snap, trainingNames: [...snap.trainingNames, created] };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "ADD_TRAINING_NAME", "master_training_names", {}, created as unknown as Record<string, unknown>, String(nextId)) };
      return { ok: true, data: created, nextSnap };
    }
    case "UPDATE_TRAINING_NAME": {
      if (!hasPermission(actor.role, "manage_training_programs")) return fail("Izin ditolak.");
      const id = Number(p.id);
      const existing = snap.trainingNames.find((x) => x.id === id);
      if (!existing) return fail("Program pelatihan tidak ditemukan.");
      const patch = (p.patch || {}) as Record<string, unknown>;
      const trainingCode = patch.trainingCode !== undefined ? sanitizePlainText(patch.trainingCode, 32).toUpperCase() : existing.trainingCode;
      const trainingTitle = patch.trainingTitle !== undefined ? sanitizePlainText(patch.trainingTitle, 200) : existing.trainingTitle;
      const defaultMethod = (patch.defaultMethod as TrainingMethod) || existing.defaultMethod;
      if (!trainingCode || !trainingTitle) return fail("Kode dan judul program wajib diisi.");
      if (snap.trainingNames.some((t) => t.id !== id && t.trainingCode.toUpperCase() === trainingCode)) {
        return fail(`Kode program "${trainingCode}" sudah digunakan.`);
      }
      const updated: MasterTrainingName = {
        ...existing,
        trainingCode,
        trainingTitle,
        defaultMethod,
        isActive: patch.isActive !== undefined ? Boolean(patch.isActive) : existing.isActive,
      };
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        trainingNames: snap.trainingNames.map((x) => (x.id === id ? updated : x)),
      };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "UPDATE_TRAINING_NAME", "master_training_names", existing as unknown as Record<string, unknown>, updated as unknown as Record<string, unknown>, String(id)) };
      return { ok: true, data: updated, nextSnap };
    }
    case "TOGGLE_TRAINING_NAME_STATUS": {
      if (!hasPermission(actor.role, "manage_training_programs")) return fail("Izin ditolak.");
      const id = Number(p.id);
      const existing = snap.trainingNames.find((x) => x.id === id);
      if (!existing) return fail("Program tidak ditemukan.");
      const updated = { ...existing, isActive: !existing.isActive };
      let nextSnap: LMSStoreSnapshot = { ...snap, trainingNames: snap.trainingNames.map((x) => (x.id === id ? updated : x)) };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "TOGGLE_TRAINING_NAME", "master_training_names", existing as unknown as Record<string, unknown>, updated as unknown as Record<string, unknown>, String(id)) };
      return { ok: true, data: updated, nextSnap };
    }
    case "DELETE_COMPANY":
    case "DELETE_PLACEMENT":
    case "DELETE_POSITION":
    case "DELETE_LEVEL":
    case "DELETE_TRAINING_NAME":
    case "DELETE_MASTER_ITEM": {
      const fallbackCatByAction: Record<string, MasterCategoryKey> = {
        DELETE_COMPANY: "companies",
        DELETE_PLACEMENT: "placements",
        DELETE_POSITION: "positions",
        DELETE_LEVEL: "levels",
        DELETE_TRAINING_NAME: "programs",
      };
      const category = parseMasterCategory(p.category) || fallbackCatByAction[action];
      if (!category) return fail("Kategori Master Data tidak valid.");
      const id = Number(p.id);
      const reassignToId = p.reassignToId !== undefined && p.reassignToId !== null ? Number(p.reassignToId) : undefined;
      return deleteMasterRecordsInSnapshot({
        snap,
        actor,
        category,
        rawIds: [id],
        reassignToId,
      });
    }
    case "BULK_DELETE_MASTER_ITEMS": {
      const category = parseMasterCategory(p.category);
      if (!category) return fail("Kategori Master Data tidak valid.");
      const rawIds = Array.isArray(p.ids) ? p.ids.map((v) => Number(v)) : [];
      const reassignToId = p.reassignToId !== undefined && p.reassignToId !== null ? Number(p.reassignToId) : undefined;
      return deleteMasterRecordsInSnapshot({
        snap,
        actor,
        category,
        rawIds,
        reassignToId,
      });
    }
    case "BULK_TOGGLE_MASTER_STATUS": {
      const category = parseMasterCategory(p.category);
      if (!category) return fail("Kategori Master Data tidak valid.");
      const canManage =
        category === "programs"
          ? hasPermission(actor.role, "manage_master_data") || hasPermission(actor.role, "manage_training_programs")
          : hasPermission(actor.role, "manage_master_data");
      if (!canManage) return fail("Anda tidak memiliki izin mengubah status Master Data.");
      const rawIds = Array.isArray(p.ids) ? p.ids.map((v) => Number(v)) : [];
      const idSet = new Set(rawIds.filter((n) => Number.isFinite(n)));
      if (idSet.size === 0) return fail("Pilih minimal 1 data yang akan diperbarui.");
      const targetActive = Boolean(p.isActive);
      const meta = MASTER_CATEGORY_META[category];

      let updatedCount = 0;
      let nextSnap = snap;
      const updateStatus = <T extends { id: number; isActive: boolean }>(list: T[]): T[] =>
        list.map((item) => {
          if (!idSet.has(item.id)) return item;
          if (item.isActive !== targetActive) updatedCount += 1;
          return { ...item, isActive: targetActive };
        });

      if (category === "companies") nextSnap = { ...snap, companies: updateStatus(snap.companies) };
      else if (category === "placements") nextSnap = { ...snap, placements: updateStatus(snap.placements) };
      else if (category === "positions") nextSnap = { ...snap, jobPositions: updateStatus(snap.jobPositions) };
      else if (category === "levels") nextSnap = { ...snap, jobLevels: updateStatus(snap.jobLevels) };
      else nextSnap = { ...snap, trainingNames: updateStatus(snap.trainingNames) };

      nextSnap = {
        ...nextSnap,
        auditLogs: audit(
          nextSnap,
          `BULK_STATUS_MASTER_${meta.auditTag}`,
          meta.table,
          { targetCount: idSet.size },
          { isActive: targetActive, updatedCount },
          Array.from(idSet).join(",")
        ),
      };
      return { ok: true, data: { updatedCount, totalSelected: idSet.size }, nextSnap };
    }
    case "IMPORT_MASTER_BATCH": {
      const category = parseMasterCategory(p.category);
      if (!category) return fail("Kategori Master Data tidak valid.");
      const canManage =
        category === "programs"
          ? hasPermission(actor.role, "manage_master_data") || hasPermission(actor.role, "manage_training_programs")
          : hasPermission(actor.role, "manage_master_data");
      if (!canManage) return fail("Anda tidak memiliki izin mengimpor Master Data.");
      const rawRows = Array.isArray(p.rows) ? p.rows : [];
      if (rawRows.length === 0) return fail("Daftar baris impor masih kosong.");
      if (rawRows.length > 250) return fail("Maksimal 250 baris per batch impor Master Data.");

      const meta = MASTER_CATEGORY_META[category];
      const warnings: string[] = [];
      let importedCount = 0;
      let skippedCount = 0;

      let nextSnap = snap;
      if (category === "companies") {
        const list = [...snap.companies];
        const codeSet = new Set(list.map((c) => c.companyCode.toUpperCase()));
        let nextId = list.reduce((mx, c) => Math.max(mx, c.id), 0) + 1;
        rawRows.forEach((raw, idx) => {
          const item = (raw || {}) as Record<string, unknown>;
          const companyCode = sanitizePlainText(item.field1, 32).toUpperCase();
          const companyName = sanitizePlainText(item.field2, 160);
          const isActive = item.isActive === undefined ? true : Boolean(item.isActive);
          if (!companyCode || !companyName) {
            skippedCount += 1;
            warnings.push(`Baris ${idx + 1}: kode & nama perusahaan wajib diisi.`);
            return;
          }
          if (codeSet.has(companyCode)) {
            skippedCount += 1;
            warnings.push(`Baris ${idx + 1}: kode "${companyCode}" sudah terdaftar.`);
            return;
          }
          codeSet.add(companyCode);
          list.push({ id: nextId++, companyCode, companyName, isActive });
          importedCount += 1;
        });
        nextSnap = { ...nextSnap, companies: list };
      } else if (category === "placements") {
        const list = [...snap.placements];
        const keySet = new Set(
          list.map((x) => `${x.placementName.toLowerCase()}|${x.region.toLowerCase()}`)
        );
        let nextId = list.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
        rawRows.forEach((raw, idx) => {
          const item = (raw || {}) as Record<string, unknown>;
          const placementName = sanitizePlainText(item.field1, 160);
          const region = sanitizePlainText(item.field2, 120) || "Indonesia";
          const isActive = item.isActive === undefined ? true : Boolean(item.isActive);
          if (!placementName) {
            skippedCount += 1;
            warnings.push(`Baris ${idx + 1}: nama System Operasi wajib diisi.`);
            return;
          }
          const dupKey = `${placementName.toLowerCase()}|${region.toLowerCase()}`;
          if (keySet.has(dupKey)) {
            skippedCount += 1;
            warnings.push(`Baris ${idx + 1}: System Operasi "${placementName} (${region})" sudah terdaftar.`);
            return;
          }
          keySet.add(dupKey);
          list.push({ id: nextId++, placementName, region, isActive });
          importedCount += 1;
        });
        nextSnap = { ...nextSnap, placements: list };
      } else if (category === "positions") {
        const list = [...snap.jobPositions];
        const keySet = new Set(
          list.map((x) => `${x.positionName.toLowerCase()}|${x.department.toLowerCase()}`)
        );
        let nextId = list.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
        rawRows.forEach((raw, idx) => {
          const item = (raw || {}) as Record<string, unknown>;
          const positionName = sanitizePlainText(item.field1, 160);
          const department = sanitizePlainText(item.field2, 120) || "Technical Operations";
          const isActive = item.isActive === undefined ? true : Boolean(item.isActive);
          if (!positionName) {
            skippedCount += 1;
            warnings.push(`Baris ${idx + 1}: nama jabatan wajib diisi.`);
            return;
          }
          const dupKey = `${positionName.toLowerCase()}|${department.toLowerCase()}`;
          if (keySet.has(dupKey)) {
            skippedCount += 1;
            warnings.push(`Baris ${idx + 1}: jabatan "${positionName}" sudah terdaftar.`);
            return;
          }
          keySet.add(dupKey);
          list.push({ id: nextId++, positionName, department, isActive });
          importedCount += 1;
        });
        nextSnap = { ...nextSnap, jobPositions: list };
      } else if (category === "levels") {
        const list = [...snap.jobLevels];
        const nameSet = new Set(list.map((x) => x.levelName.toLowerCase()));
        let nextId = list.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
        rawRows.forEach((raw, idx) => {
          const item = (raw || {}) as Record<string, unknown>;
          const levelRank = Number(item.field1);
          const levelName = sanitizePlainText(item.field2, 120);
          const isActive = item.isActive === undefined ? true : Boolean(item.isActive);
          if (!levelName || !Number.isFinite(levelRank) || levelRank < 1) {
            skippedCount += 1;
            warnings.push(`Baris ${idx + 1}: rank (>= 1) & nama level wajib valid.`);
            return;
          }
          if (nameSet.has(levelName.toLowerCase())) {
            skippedCount += 1;
            warnings.push(`Baris ${idx + 1}: level "${levelName}" sudah terdaftar.`);
            return;
          }
          nameSet.add(levelName.toLowerCase());
          list.push({ id: nextId++, levelRank, levelName, isActive });
          importedCount += 1;
        });
        nextSnap = { ...nextSnap, jobLevels: list };
      } else {
        const list = [...snap.trainingNames];
        const codeSet = new Set(list.map((x) => x.trainingCode.toUpperCase()));
        let nextId = list.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
        rawRows.forEach((raw, idx) => {
          const item = (raw || {}) as Record<string, unknown>;
          const trainingCode = sanitizePlainText(item.field1, 32).toUpperCase();
          const trainingTitle = sanitizePlainText(item.field2, 200);
          const rawMethod = String(item.method || "Offline").trim();
          const defaultMethod: TrainingMethod =
            rawMethod === "Online" || rawMethod === "Hybrid" ? rawMethod : "Offline";
          const isActive = item.isActive === undefined ? true : Boolean(item.isActive);
          if (!trainingCode || !trainingTitle) {
            skippedCount += 1;
            warnings.push(`Baris ${idx + 1}: kode & judul program wajib diisi.`);
            return;
          }
          if (codeSet.has(trainingCode)) {
            skippedCount += 1;
            warnings.push(`Baris ${idx + 1}: kode program "${trainingCode}" sudah terdaftar.`);
            return;
          }
          codeSet.add(trainingCode);
          list.push({ id: nextId++, trainingCode, trainingTitle, defaultMethod, isActive });
          importedCount += 1;
        });
        nextSnap = { ...nextSnap, trainingNames: list };
      }

      if (importedCount === 0) {
        return {
          ok: false,
          error: warnings[0] || "Tidak ada baris Master Data yang valid untuk diimpor.",
          warnings,
        };
      }

      nextSnap = {
        ...nextSnap,
        auditLogs: audit(
          nextSnap,
          `IMPORT_MASTER_${meta.auditTag}`,
          meta.table,
          {},
          { importedCount, skippedCount },
          undefined,
          `Bulk import ${importedCount} ${meta.label}`
        ),
      };

      return {
        ok: true,
        data: { importedCount, skippedCount },
        warnings: warnings.length > 0 ? warnings : undefined,
        nextSnap,
      };
    }

    /* ------------------- USERS & PROFILE ------------------- */
    case "UPDATE_OWN_PROFILE": {
      const validated = validateProfileUpdateInput(p);
      if (!validated.ok || !validated.data) return fail(validated.error || "Data profil tidak valid.");

      const existingActor = snap.users.find((u) => u.id === actor.id);
      if (!existingActor) return fail("Akun pengguna tidak ditemukan.");

      let nextCompanyId = existingActor.companyId;
      if (p.companyId !== undefined && p.companyId !== null && p.companyId !== "") {
        const cid = Number(p.companyId);
        if (!snap.companies.some((c) => c.id === cid)) {
          return fail("Perusahaan yang dipilih tidak ditemukan di master data.");
        }
        nextCompanyId = cid;
      }

      let nextPlacementId = existingActor.placementId;
      if (p.placementId !== undefined && p.placementId !== null && p.placementId !== "") {
        const pid = Number(p.placementId);
        if (!snap.placements.some((pl) => pl.id === pid)) {
          return fail("System Operasi yang dipilih tidak ditemukan di master data.");
        }
        nextPlacementId = pid;
      }

      let nextPositionId = existingActor.jobPositionId;
      if (p.jobPositionId !== undefined && p.jobPositionId !== null && p.jobPositionId !== "") {
        const jid = Number(p.jobPositionId);
        if (!snap.jobPositions.some((jp) => jp.id === jid)) {
          return fail("Jabatan yang dipilih tidak ditemukan di master data.");
        }
        nextPositionId = jid;
      }

      let nextLevelId = existingActor.jobLevelId;
      if (p.jobLevelId !== undefined && p.jobLevelId !== null && p.jobLevelId !== "") {
        const lid = Number(p.jobLevelId);
        if (!snap.jobLevels.some((jl) => jl.id === lid)) {
          return fail("Job Level yang dipilih tidak ditemukan di master data.");
        }
        nextLevelId = lid;
      }

      const nextDivision =
        validated.data.division !== undefined
          ? validated.data.division.trim() || undefined
          : existingActor.division;
      const nextGender =
        p.gender === "Male" || p.gender === "Female"
          ? (p.gender as UserAccount["gender"])
          : existingActor.gender;
      const nextPhoto =
        typeof p.profilePhotoUrl === "string"
          ? (p.profilePhotoUrl.trim() || undefined)
          : (p.profilePhotoUrl === null ? undefined : existingActor.profilePhotoUrl);

      const nextHashes = new Map<string, string>();
      if (validated.data.password) {
        nextHashes.set(actor.id, hashPasswordScrypt(validated.data.password));
      }
      const nextUsers = snap.users.map((u) =>
        u.id === actor.id
          ? {
            ...u,
            fullName: validated.data!.fullName,
            phoneNumber: validated.data!.phoneNumber,
            gender: nextGender,
            companyId: nextCompanyId,
            placementId: nextPlacementId,
            jobPositionId: nextPositionId,
            jobLevelId: nextLevelId,
            division: nextDivision,
            profilePhotoUrl: nextPhoto,
          }
          : u
      );
      const nextEnrollments = snap.enrollments.map((enr) =>
        enr.traineeId === actor.id
          ? {
            ...enr,
            fullName: validated.data!.fullName,
            phoneNumber: validated.data!.phoneNumber,
            gender: nextGender,
            companyId: nextCompanyId,
            placementId: nextPlacementId,
            jobPositionId: nextPositionId,
            jobLevelId: nextLevelId,
          }
          : enr
      );
      let nextSnap: LMSStoreSnapshot = { ...snap, users: nextUsers, enrollments: nextEnrollments };
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(
          nextSnap,
          "UPDATE_OWN_PROFILE",
          "users",
          {
            id: actor.id,
            fullName: existingActor.fullName,
            jobLevelId: existingActor.jobLevelId,
            division: existingActor.division || null,
          },
          {
            id: actor.id,
            fullName: validated.data.fullName,
            companyId: nextCompanyId,
            placementId: nextPlacementId,
            jobPositionId: nextPositionId,
            jobLevelId: nextLevelId,
            division: nextDivision || null,
            passwordChanged: Boolean(validated.data.password),
          },
          actor.id
        ),
      };
      return { ok: true, nextSnap, passwordHashes: nextHashes };
    }

    case "ADD_USER": {
      if (!hasPermission(actor.role, "manage_users")) return fail("Anda tidak memiliki izin menambah akun pengguna.");
      const u = (p.user || {}) as Partial<UserAccount>;
      const role = u.role as UserRole;
      if (!ALLOWED_USER_ROLES.includes(role)) return fail("Role pengguna tidak valid.");
      if (role === "kepala_admin" && !hasPermission(actor.role, "manage_kepala_admin_users")) {
        return fail("Hanya Kepala Admin yang dapat membuat akun Kepala Admin.");
      }
      const fullName = sanitizePlainText(u.fullName, 160);
      if (fullName.length < 2) return fail("Nama lengkap minimal 2 karakter.");
      const existingEmailSet = new Set(snap.users.map((x) => x.email.toLowerCase()));
      const rawEmailInput = typeof u.email === "string" ? u.email.trim() : "";
      const resolvedEmailInput = rawEmailInput
        ? appendDefaultEmailDomain(rawEmailInput)
        : buildAutoEmailFromName(fullName, existingEmailSet);
      const emailCheck = validateEmail(resolvedEmailInput);
      if (!emailCheck.ok || !emailCheck.data) return fail(emailCheck.error || "Email wajib valid.");
      if (existingEmailSet.has(emailCheck.data)) {
        return fail(`Email "${emailCheck.data}" sudah terdaftar.`);
      }

      if (typeof u.password === "string" && u.password.trim().length > 0 && u.password.trim().length < 6) {
        return fail("Kata sandi minimal 6 karakter.");
      }
      const rawPassword = typeof u.password === "string" && u.password.trim().length >= 6
        ? u.password.trim()
        : "Password123!";
      const id = `u-${role.split("_")[0]}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const nextHashes = new Map<string, string>();
      nextHashes.set(id, hashPasswordScrypt(rawPassword));

      const created: UserAccount = {
        id,
        fullName,
        email: emailCheck.data,
        phoneNumber: sanitizePlainText(u.phoneNumber, 32),
        role,
        gender: normalizeUserGender(u.gender),
        companyId: Number(u.companyId || snap.companies[0]?.id || 1),
        placementId: Number(u.placementId || snap.placements[0]?.id || 1),
        jobPositionId: Number(u.jobPositionId || snap.jobPositions[0]?.id || 1),
        jobLevelId: Number(u.jobLevelId || snap.jobLevels[0]?.id || 1),
        division: u.division ? sanitizePlainText(u.division, 120) || undefined : undefined,
        isActive: u.isActive !== false,
        createdAt: formatDateTimeNow().slice(0, 10),
      };
      let nextSnap: LMSStoreSnapshot = { ...snap, users: [...snap.users, created] };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "ADD_USER", "users", {}, created as unknown as Record<string, unknown>, id) };
      return { ok: true, data: created, nextSnap, passwordHashes: nextHashes };
    }

    case "IMPORT_USERS_BATCH": {
      if (!hasPermission(actor.role, "manage_users")) {
        return fail("Anda tidak memiliki izin mengimpor akun pengguna.");
      }
      const rawRows = p.rows;
      if (!Array.isArray(rawRows) || rawRows.length === 0) {
        return fail("Daftar user untuk impor massal kosong.");
      }
      if (rawRows.length > MAX_BULK_IMPORT_USERS) {
        return fail(`Maksimal ${MAX_BULK_IMPORT_USERS} baris akun per satu kali impor massal.`);
      }

      const existingEmails = new Set(snap.users.map((u) => u.email.toLowerCase()));
      const createdUsers: UserAccount[] = [];
      const nextHashes = new Map<string, string>();
      const warnings: string[] = [];
      let skippedCount = 0;
      const baseTs = Date.now();
      const todayStr = formatDateTimeNow().slice(0, 10);

      for (let idx = 0; idx < rawRows.length; idx++) {
        const row = (rawRows[idx] && typeof rawRows[idx] === "object" ? rawRows[idx] : {}) as Record<
          string,
          unknown
        >;
        const rowNum = idx + 1;
        const fullName = sanitizePlainText(row.fullName, 160);
        if (fullName.length < 2) {
          return fail(`Baris #${rowNum}: Nama lengkap wajib diisi minimal 2 karakter.`);
        }
        const rawRowEmail = typeof row.email === "string" ? row.email.trim() : "";
        const resolvedRowEmail = rawRowEmail
          ? appendDefaultEmailDomain(rawRowEmail)
          : buildAutoEmailFromName(fullName, existingEmails);
        const emailCheck = validateEmail(resolvedRowEmail);
        if (!emailCheck.ok || !emailCheck.data) {
          return fail(`Baris #${rowNum} (${fullName}): ${emailCheck.error || "Email wajib valid."}`);
        }
        if (existingEmails.has(emailCheck.data)) {
          skippedCount++;
          warnings.push(`Baris #${rowNum}: Email "${emailCheck.data}" sudah terdaftar dan dilewati.`);
          continue;
        }

        const role = normalizeBulkUserRole(row.role || "trainee");
        if (!role) {
          return fail(`Baris #${rowNum} (${emailCheck.data}): Role "${String(row.role || "")}" tidak dikenali.`);
        }
        if (role === "kepala_admin" && !hasPermission(actor.role, "manage_kepala_admin_users")) {
          return fail(`Baris #${rowNum} (${emailCheck.data}): Hanya Kepala Admin yang berwenang mengimpor akun Kepala Admin.`);
        }

        const rawPwStr = typeof row.password === "string" ? row.password.trim() : "";
        if (rawPwStr.length > 0 && rawPwStr.length < 6) {
          return fail(`Baris #${rowNum} (${emailCheck.data}): Kata sandi minimal 6 karakter.`);
        }
        const finalPw = rawPwStr.length >= 6 ? rawPwStr : "Password123!";

        const companyId = resolveMasterRefId(snap.companies, row.companyId ?? row.company, [
          (c, q) => c.companyName.toLowerCase() === q || c.companyCode.toLowerCase() === q,
        ]);
        const placementId = resolveMasterRefId(snap.placements, row.placementId ?? row.placement, [
          (pl, q) => pl.placementName.toLowerCase() === q || pl.region.toLowerCase() === q,
        ]);
        const jobPositionId = resolveMasterRefId(snap.jobPositions, row.jobPositionId ?? row.jobPosition, [
          (jp, q) => jp.positionName.toLowerCase() === q,
        ]);
        const jobLevelId = resolveMasterRefId(snap.jobLevels, row.jobLevelId ?? row.jobLevel, [
          (jl, q) => jl.levelName.toLowerCase() === q,
        ]);

        const statusRaw = typeof row.isActive === "string" ? row.isActive.trim().toLowerCase() : row.isActive;
        const isActive =
          statusRaw === false ||
            statusRaw === 0 ||
            statusRaw === "false" ||
            statusRaw === "0" ||
            statusRaw === "nonaktif" ||
            statusRaw === "inactive" ||
            statusRaw === "tidak"
            ? false
            : true;

        const id = `u-${role.split("_")[0]}-${baseTs}-${idx}-${Math.floor(Math.random() * 1000)}`;
        nextHashes.set(id, hashPasswordScrypt(finalPw));
        existingEmails.add(emailCheck.data);

        createdUsers.push({
          id,
          fullName,
          email: emailCheck.data,
          phoneNumber: sanitizePlainText(row.phoneNumber, 32) || "0812",
          role,
          gender: normalizeUserGender(row.gender),
          companyId,
          placementId,
          jobPositionId,
          jobLevelId,
          isActive,
          createdAt: todayStr,
        });
      }

      if (createdUsers.length === 0) {
        return fail(
          warnings[0] || "Tidak ada akun baru valid untuk diimpor (seluruh email sudah terdaftar)."
        );
      }

      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        users: [...snap.users, ...createdUsers],
      };
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(
          nextSnap,
          "IMPORT_USERS_BATCH",
          "users",
          {},
          {
            importedCount: createdUsers.length,
            skippedCount,
            emails: createdUsers.slice(0, 10).map((x) => x.email),
          }
        ),
      };
      return {
        ok: true,
        warnings: warnings.length > 0 ? warnings : undefined,
        data: {
          importedCount: createdUsers.length,
          skippedCount,
          users: createdUsers,
        },
        nextSnap,
        passwordHashes: nextHashes,
      };
    }

    case "UPDATE_USER": {
      if (!hasPermission(actor.role, "manage_users")) return fail("Izin ditolak.");
      const userId = String(p.userId || "");
      const existing = snap.users.find((u) => u.id === userId);
      if (!existing) return fail("Akun pengguna tidak ditemukan.");
      const patch = (p.patch || {}) as Partial<UserAccount>;
      if (existing.role === "kepala_admin" && !hasPermission(actor.role, "manage_kepala_admin_users")) {
        return fail("Hanya Kepala Admin yang berwenang mengubah akun Kepala Admin.");
      }
      if (patch.role && !hasPermission(actor.role, "manage_kepala_admin_users")) {
        if (patch.role === "kepala_admin" || (actor.role === "admin" && patch.role !== existing.role)) {
          return fail("Hanya Kepala Admin yang dapat menaikkan/mengubah role antar tingkat akses.");
        }
      }
      if (
        patch.isActive === false &&
        userId === actor.id
      ) {
        return fail("Anda tidak dapat menonaktifkan akun Anda sendiri.");
      }
      if (
        existing.role === "kepala_admin" &&
        existing.isActive &&
        (patch.isActive === false || (patch.role && patch.role !== "kepala_admin"))
      ) {
        const otherActiveKepala = snap.users.filter(
          (u) => u.id !== userId && u.role === "kepala_admin" && u.isActive
        ).length;
        if (otherActiveKepala === 0) {
          return fail("Sistem wajib memiliki minimal 1 akun Kepala Admin yang aktif.");
        }
      }
      let nextEmail = existing.email;
      if (patch.email !== undefined) {
        const emailRes = validateEmail(patch.email);
        if (!emailRes.ok || !emailRes.data) return fail(emailRes.error || "Email tidak valid.");
        if (snap.users.some((u) => u.id !== userId && u.email.toLowerCase() === emailRes.data)) {
          return fail(`Email "${emailRes.data}" sudah digunakan.`);
        }
        nextEmail = emailRes.data;
      }
      if (typeof patch.password === "string" && patch.password.trim().length > 0 && patch.password.trim().length < 6) {
        return fail("Kata sandi baru minimal 6 karakter.");
      }
      const nextHashes = new Map<string, string>();
      if (typeof patch.password === "string" && patch.password.trim().length >= 6) {
        nextHashes.set(userId, hashPasswordScrypt(patch.password.trim()));
      }
      const nextFullName =
        patch.fullName !== undefined ? sanitizePlainText(patch.fullName, 160) : existing.fullName;
      if (nextFullName.length < 2) {
        return fail("Nama lengkap minimal 2 karakter.");
      }
      const updated: UserAccount = {
        ...existing,
        fullName: nextFullName,
        email: nextEmail,
        phoneNumber: patch.phoneNumber !== undefined ? sanitizePlainText(patch.phoneNumber, 32) : existing.phoneNumber,
        role: patch.role && ALLOWED_USER_ROLES.includes(patch.role) ? patch.role : existing.role,
        gender: patch.gender ? normalizeUserGender(patch.gender) : existing.gender,
        companyId: patch.companyId !== undefined ? Number(patch.companyId) : existing.companyId,
        placementId: patch.placementId !== undefined ? Number(patch.placementId) : existing.placementId,
        jobPositionId: patch.jobPositionId !== undefined ? Number(patch.jobPositionId) : existing.jobPositionId,
        jobLevelId: patch.jobLevelId !== undefined ? Number(patch.jobLevelId) : existing.jobLevelId,
        division:
          patch.division !== undefined
            ? sanitizePlainText(patch.division, 120) || undefined
            : existing.division,
        isActive: patch.isActive !== undefined ? Boolean(patch.isActive) : existing.isActive,
      };
      delete updated.password;
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        users: snap.users.map((u) => (u.id === userId ? updated : u)),
      };
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(
          nextSnap,
          "UPDATE_USER",
          "users",
          existing as unknown as Record<string, unknown>,
          { ...updated, passwordChanged: nextHashes.size > 0 } as unknown as Record<string, unknown>,
          userId
        ),
      };
      return { ok: true, data: updated, nextSnap, passwordHashes: nextHashes };
    }

    case "TOGGLE_USER_STATUS": {
      if (!hasPermission(actor.role, "manage_users")) return fail("Izin ditolak.");
      const userId = String(p.userId || "");
      if (userId === actor.id) return fail("Anda tidak dapat menonaktifkan akun Anda sendiri.");
      const existing = snap.users.find((u) => u.id === userId);
      if (!existing) return fail("Akun tidak ditemukan.");
      if (existing.role === "kepala_admin" && !hasPermission(actor.role, "manage_kepala_admin_users")) {
        return fail("Hanya Kepala Admin yang berwenang mengubah status Kepala Admin.");
      }
      if (existing.role === "kepala_admin" && existing.isActive) {
        const otherActiveKepala = snap.users.filter(
          (u) => u.id !== userId && u.role === "kepala_admin" && u.isActive
        ).length;
        if (otherActiveKepala === 0) {
          return fail("Sistem wajib memiliki minimal 1 akun Kepala Admin yang aktif.");
        }
      }
      const updated = { ...existing, isActive: !existing.isActive };
      let nextSnap: LMSStoreSnapshot = { ...snap, users: snap.users.map((u) => (u.id === userId ? updated : u)) };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "TOGGLE_USER_STATUS", "users", { isActive: existing.isActive }, { isActive: updated.isActive }, userId) };
      return { ok: true, data: updated, nextSnap };
    }

    case "BULK_UPDATE_USER_STATUS": {
      if (!hasPermission(actor.role, "manage_users")) {
        return fail("Anda tidak memiliki izin mengubah status akun pengguna.");
      }
      const rawIds = Array.isArray(p.userIds) ? p.userIds : [];
      const targetIds = Array.from(new Set(rawIds.map((x) => String(x || "").trim()).filter(Boolean)));
      if (targetIds.length === 0) return fail("Pilih minimal satu akun pengguna.");
      if (typeof p.isActive !== "boolean") return fail("Status target aktif/nonaktif tidak valid.");
      const nextActive = p.isActive;
      const warnings: string[] = [];

      const validTargetSet = new Set<string>();
      for (const uid of targetIds) {
        const u = snap.users.find((x) => x.id === uid);
        if (!u) continue;
        if (uid === actor.id && !nextActive) {
          warnings.push("Akun Anda sendiri dilewati agar tidak menonaktifkan sesi aktif.");
          continue;
        }
        if (u.role === "kepala_admin" && !hasPermission(actor.role, "manage_kepala_admin_users")) {
          return fail("Admin Operasional tidak berwenang mengubah status akun Kepala Admin.");
        }
        validTargetSet.add(uid);
      }

      if (!nextActive) {
        const remainingActiveKepala = snap.users.filter(
          (u) => u.role === "kepala_admin" && u.isActive && !validTargetSet.has(u.id)
        ).length;
        if (remainingActiveKepala === 0) {
          return fail("Sistem wajib menyisakan minimal 1 akun Kepala Admin yang aktif.");
        }
      }

      let updatedCount = 0;
      const nextUsers = snap.users.map((u) => {
        if (!validTargetSet.has(u.id) || u.isActive === nextActive) return u;
        updatedCount++;
        return { ...u, isActive: nextActive };
      });
      if (updatedCount === 0) {
        return fail(warnings[0] || "Tidak ada perubahan status akun yang diperlukan.");
      }

      let nextSnap: LMSStoreSnapshot = { ...snap, users: nextUsers };
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(
          nextSnap,
          "BULK_UPDATE_USER_STATUS",
          "users",
          {},
          { userIds: Array.from(validTargetSet), isActive: nextActive, updatedCount }
        ),
      };
      return {
        ok: true,
        warnings: warnings.length > 0 ? warnings : undefined,
        data: { updatedCount, skippedCount: targetIds.length - updatedCount },
        nextSnap,
      };
    }

    case "DELETE_USER":
    case "BULK_DELETE_USERS": {
      if (!hasPermission(actor.role, "manage_users")) {
        return fail("Anda tidak memiliki izin menghapus akun pengguna.");
      }
      const rawIds =
        action === "DELETE_USER"
          ? [p.userId]
          : Array.isArray(p.userIds)
            ? p.userIds
            : [];
      const targetIds = Array.from(new Set(rawIds.map((x) => String(x || "").trim()).filter(Boolean)));
      if (targetIds.length === 0) return fail("Pilih minimal satu akun pengguna untuk dihapus.");
      if (targetIds.includes(actor.id)) {
        return fail("Anda tidak dapat menghapus akun Anda sendiri yang sedang login.");
      }

      const targets: UserAccount[] = [];
      for (const uid of targetIds) {
        const u = snap.users.find((x) => x.id === uid);
        if (!u) return fail(`Akun pengguna (${uid}) tidak ditemukan.`);
        if (u.role === "kepala_admin" && !hasPermission(actor.role, "manage_kepala_admin_users")) {
          return fail("Hanya Kepala Admin yang berwenang menghapus akun Kepala Admin.");
        }
        targets.push(u);
      }

      const delSet = new Set(targetIds);
      const remainingActiveKepala = snap.users.filter(
        (u) => !delSet.has(u.id) && u.role === "kepala_admin" && u.isActive
      ).length;
      if (remainingActiveKepala === 0) {
        return fail("Sistem wajib memiliki minimal 1 akun Kepala Admin yang aktif.");
      }

      const { nextSnap: cleanedSnap, removedEnrollments } = cleanupDeletedUsersFromSnapshot(
        snap,
        delSet,
        actor
      );
      const nextSnap: LMSStoreSnapshot = {
        ...cleanedSnap,
        auditLogs: audit(
          cleanedSnap,
          action,
          "users",
          {
            deletedUsers: targets.map((t) => ({ id: t.id, email: t.email, role: t.role })),
          },
          { deletedCount: targets.length, removedEnrollments },
          targets.length === 1 ? targets[0].id : undefined
        ),
      };
      return {
        ok: true,
        data: { deletedCount: targets.length, removedEnrollments },
        nextSnap,
      };
    }

    /* ------------------- MODULES & MATERIALS ------------------- */
    case "ADD_MODULE": {
      if (!hasPermission(actor.role, "manage_module")) return fail("Anda tidak memiliki izin membuat modul.");
      const m = (p.module || {}) as Partial<ModuleItem>;
      const valid = validateModuleInput({
        moduleTitle: m.moduleTitle,
        syllabusSummary: m.syllabusSummary,
        standardHours: m.standardHours,
        passingGrade: m.passingGrade,
      });
      if (!valid.ok || !valid.data) return fail(valid.error || "Data modul tidak valid.");
      const code = sanitizePlainText(m.moduleCode, 32).toUpperCase() || `MOD-${Date.now().toString().slice(-4)}`;
      if (snap.modules.some((x) => x.moduleCode.toUpperCase() === code)) {
        return fail(`Kode modul "${code}" sudah terdaftar.`);
      }
      const nextId = snap.modules.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
      const canApprove = hasPermission(actor.role, "approve_module");
      const status: ApprovalStatus = canApprove && m.verificationStatus === "Approved"
        ? "Approved"
        : m.verificationStatus === "Done"
          ? "Done"
          : m.verificationStatus === "Draft"
            ? "Draft"
            : "Pending Verification";

      const created: ModuleItem = {
        id: nextId,
        moduleCode: code,
        trainingNameId: Number(m.trainingNameId || snap.trainingNames[0]?.id || 1),
        moduleTitle: valid.data.moduleTitle,
        syllabusSummary: valid.data.syllabusSummary,
        learningObjectives: m.learningObjectives ? sanitizePlainText(m.learningObjectives, 800) : undefined,
        category: m.category ? sanitizePlainText(m.category, 80) : undefined,
        level: m.level ? sanitizePlainText(m.level, 64) : undefined,
        version: 1,
        ownerTrainerId: m.ownerTrainerId || actor.id,
        prerequisiteModuleIds: Array.isArray(m.prerequisiteModuleIds)
          ? m.prerequisiteModuleIds.map(Number).filter((x) => Number.isInteger(x) && x !== nextId)
          : [],
        totalMaterials: 0,
        standardHours: valid.data.standardHours,
        passingGrade: valid.data.passingGrade,
        createdBy: actor.id,
        verificationStatus: status,
        verifiedBy: status === "Approved" ? actor.id : undefined,
        verifiedAt: status === "Approved" ? formatDateTimeNow().slice(0, 10) : undefined,
        createdAt: formatDateTimeNow().slice(0, 10),
        lockTaskUntilMaterialsCompleted: Boolean(m.lockTaskUntilMaterialsCompleted),
      };
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        modules: [...snap.modules, created],
        moduleEnabledCategories: { ...snap.moduleEnabledCategories, [nextId]: [] },
        moduleWeights: { ...snap.moduleWeights, [nextId]: { ...DEFAULT_ZERO_WEIGHTS } },
        moduleWeightModes: { ...snap.moduleWeightModes, [nextId]: { ...DEFAULT_MODULE_WEIGHT_CONFIG } },
      };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "ADD_MODULE", "modules", {}, created as unknown as Record<string, unknown>, String(nextId)) };
      return { ok: true, data: created, nextSnap };
    }

    case "UPDATE_MODULE": {
      const id = Number(p.id);
      const existing = snap.modules.find((m) => m.id === id);
      if (!existing) return fail("Modul tidak ditemukan.");
      if (!canEditModuleScope(actor, existing)) {
        return fail("Anda tidak memiliki hak mengedit modul ini.");
      }
      const patch = (p.patch || {}) as Partial<ModuleItem>;
      const canApprove = hasPermission(actor.role, "approve_module");
      if (patch.verificationStatus === "Approved" && existing.verificationStatus !== "Approved" && !canApprove) {
        return fail("Hanya Kepala Admin yang berwenang menyetujui modul.");
      }

      const nextTitle = patch.moduleTitle !== undefined ? sanitizePlainText(patch.moduleTitle, 180) : existing.moduleTitle;
      const nextHours = patch.standardHours !== undefined ? Number(patch.standardHours) : existing.standardHours;
      const nextKkm = patch.passingGrade !== undefined ? Number(patch.passingGrade) : existing.passingGrade;
      const valid = validateModuleInput({
        moduleTitle: nextTitle,
        syllabusSummary: patch.syllabusSummary ?? existing.syllabusSummary,
        standardHours: nextHours,
        passingGrade: nextKkm,
      });
      if (!valid.ok || !valid.data) return fail(valid.error || "Perubahan modul tidak valid.");

      const nextPrereqs = Array.isArray(patch.prerequisiteModuleIds)
        ? patch.prerequisiteModuleIds.map(Number).filter((x) => Number.isInteger(x) && x !== id)
        : existing.prerequisiteModuleIds;
      const nextLockTask =
        patch.lockTaskUntilMaterialsCompleted !== undefined
          ? Boolean(patch.lockTaskUntilMaterialsCompleted)
          : existing.lockTaskUntilMaterialsCompleted;
      const prereqsChanged =
        JSON.stringify(nextPrereqs || []) !== JSON.stringify(existing.prerequisiteModuleIds || []);
      const lockTaskChanged = nextLockTask !== Boolean(existing.lockTaskUntilMaterialsCompleted);

      // If non-KepalaAdmin alters critical academic rules on an already Approved module, require re-verification
      const academicChanged =
        existing.verificationStatus === "Approved" &&
        (valid.data.moduleTitle !== existing.moduleTitle ||
          valid.data.passingGrade !== existing.passingGrade ||
          valid.data.standardHours !== existing.standardHours ||
          valid.data.syllabusSummary !== existing.syllabusSummary ||
          prereqsChanged ||
          lockTaskChanged);
      const nextStatus: ApprovalStatus =
        patch.verificationStatus !== undefined
          ? patch.verificationStatus
          : academicChanged && !canApprove
            ? "Pending Verification"
            : existing.verificationStatus;

      const updated: ModuleItem = {
        ...existing,
        moduleCode: patch.moduleCode ? sanitizePlainText(patch.moduleCode, 32).toUpperCase() : existing.moduleCode,
        trainingNameId: patch.trainingNameId !== undefined ? Number(patch.trainingNameId) : existing.trainingNameId,
        moduleTitle: valid.data.moduleTitle,
        syllabusSummary: valid.data.syllabusSummary,
        learningObjectives:
          patch.learningObjectives !== undefined
            ? sanitizePlainText(patch.learningObjectives, 1200)
            : existing.learningObjectives,
        category: patch.category !== undefined ? sanitizePlainText(patch.category, 80) : existing.category,
        level: patch.level !== undefined ? sanitizePlainText(patch.level, 60) : existing.level,
        ownerTrainerId:
          patch.ownerTrainerId !== undefined && actor.role === "kepala_admin"
            ? String(patch.ownerTrainerId)
            : existing.ownerTrainerId,
        standardHours: valid.data.standardHours,
        passingGrade: valid.data.passingGrade,
        version: (existing.version || 1) + (academicChanged ? 1 : 0),
        verificationStatus: nextStatus,
        lockTaskUntilMaterialsCompleted: nextLockTask,
        prerequisiteModuleIds: nextPrereqs,
        transcriptCategoryLabels:
          patch.transcriptCategoryLabels !== undefined
            ? patch.transcriptCategoryLabels
            : existing.transcriptCategoryLabels,
      };
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        modules: snap.modules.map((m) => (m.id === id ? updated : m)),
      };
      nextSnap = reconcileModuleEnrollmentsInSnapshot({
        snap: nextSnap,
        moduleId: id,
        actor,
        allocateCertSeq,
        grandfatherCompleted: true,
      });
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(nextSnap, "UPDATE_MODULE", "modules", existing as unknown as Record<string, unknown>, updated as unknown as Record<string, unknown>, String(id)),
      };
      return { ok: true, data: updated, nextSnap };
    }

    case "DELETE_MODULE": {
      if (!hasPermission(actor.role, "archive_module")) return fail("Izin ditolak.");
      const id = Number(p.id);
      const existing = snap.modules.find((m) => m.id === id);
      if (!existing) return fail("Modul tidak ditemukan.");
      if (!canEditModuleScope(actor, existing)) return fail("Anda hanya dapat menghapus modul milik Anda sendiri.");

      const linkedEnr = snap.enrollments.filter((e) => e.moduleId === id).length;
      const linkedSched = snap.schedules.filter((s) => s.moduleId === id).length;
      if (linkedEnr > 0 || linkedSched > 0) {
        return fail(
          `Modul tidak dapat dihapus permanen karena masih memiliki ${linkedEnr} enrollment & ${linkedSched} jadwal batch. Gunakan status Archived.`
        );
      }
      const deletedMatIds = new Set(snap.materials.filter((m) => m.moduleId === id).map((m) => m.id));
      const nextNotes = { ...(snap.personalNotesByUserMaterial || {}) };
      for (const uid of Object.keys(nextNotes)) {
        const cleanedUserNotes = { ...nextNotes[uid] };
        deletedMatIds.forEach((mid) => delete cleanedUserNotes[mid]);
        nextNotes[uid] = cleanedUserNotes;
      }

      const nextPackages = snap.quizPackages
        .map((pkg) => {
          const remaining = (pkg.linkedModuleIds || [pkg.moduleId]).filter((mid) => mid !== id);
          if (remaining.length === 0) return null;
          return {
            ...pkg,
            linkedModuleIds: remaining,
            moduleId: pkg.moduleId === id ? remaining[0] : pkg.moduleId,
          };
        })
        .filter((x): x is ModuleQuizPackage => x !== null);
      const survivingPkgIds = new Set(nextPackages.map((x) => x.id));

      const nextTiered = (snap.tieredPrograms || []).map((tp) => ({
        ...tp,
        sessions: normalizeTieredProgramSessions(
          (tp.sessions || []).map((ses) => ({
            ...ses,
            moduleIds: (ses.moduleIds || []).filter((mid) => mid !== id),
            quizPackageIds: (ses.quizPackageIds || []).filter((pid) => survivingPkgIds.has(pid)),
          }))
        ),
      }));

      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        modules: snap.modules.filter((m) => m.id !== id),
        materials: snap.materials.filter((m) => m.moduleId !== id),
        quizPackages: nextPackages,
        mcQuestions: snap.mcQuestions.filter((q) => q.moduleId !== id || (q.quizPackageId && survivingPkgIds.has(q.quizPackageId))),
        essayPrompts: snap.essayPrompts.filter((e) => e.moduleId !== id || (e.quizPackageId && survivingPkgIds.has(e.quizPackageId))),
        caseTasks: snap.caseTasks.filter((t) => t.moduleId !== id || (t.quizPackageId && survivingPkgIds.has(t.quizPackageId))),
        crosswordClues: snap.crosswordClues.filter((c) => c.moduleId !== id || (c.quizPackageId && survivingPkgIds.has(c.quizPackageId))),
        sopGames: snap.sopGames.filter((g) => g.moduleId !== id || (g.quizPackageId && survivingPkgIds.has(g.quizPackageId))),
        tieredPrograms: nextTiered,
        personalNotesByUserMaterial: nextNotes,
      };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "DELETE_MODULE", "modules", { id, moduleCode: existing.moduleCode }, {}, String(id)) };
      return { ok: true, nextSnap };
    }

    case "VERIFY_MODULE": {
      const id = Number(p.id);
      const existing = snap.modules.find((m) => m.id === id);
      if (!existing) return fail("Modul tidak ditemukan.");
      const statusCheck = validateApprovalStatus(p.status);
      if (!statusCheck.ok || !statusCheck.data) return fail(statusCheck.error || "Status tidak valid.");
      if (statusCheck.data === "Approved" || statusCheck.data === "Rejected") {
        if (!hasPermission(actor.role, "approve_module")) {
          return fail("Hanya Kepala Admin yang dapat memverifikasi modul.");
        }
      } else if (!canEditModuleScope(actor, existing)) {
        return fail("Anda tidak memiliki hak mengubah status modul ini.");
      }
      const reason = sanitizePlainText(p.rejectionReason, 500);
      if (statusCheck.data === "Rejected" && !reason) {
        return fail("Alasan penolakan wajib diisi saat menolak modul.");
      }
      const updated: ModuleItem = {
        ...existing,
        verificationStatus: statusCheck.data,
        verifiedBy: actor.id,
        verifiedAt: formatDateTimeNow().slice(0, 10),
        rejectionReason: statusCheck.data === "Rejected" ? reason : undefined,
      };
      let nextSnap: LMSStoreSnapshot = { ...snap, modules: snap.modules.map((m) => (m.id === id ? updated : m)) };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "VERIFY_MODULE", "modules", { verificationStatus: existing.verificationStatus }, { verificationStatus: statusCheck.data, rejectionReason: reason }, String(id)) };
      return { ok: true, data: updated, nextSnap };
    }

    case "ADD_MATERIAL": {
      const m = (p.material || {}) as Omit<ModuleMaterial, "id">;
      const mod = snap.modules.find((x) => x.id === Number(m.moduleId));
      if (!mod) return fail("Modul tidak ditemukan.");
      if (!canEditModuleScope(actor, mod)) return fail("Anda tidak memiliki hak menambah materi pada modul ini.");
      const title = sanitizePlainText(m.materialTitle, 200);
      if (!title) return fail("Judul materi wajib diisi.");
      let cleanUrl = "";
      if (m.contentUrl && m.contentUrl.trim()) {
        const urlCheck = validateSafeUrl(m.contentUrl);
        if (!urlCheck.ok) return fail(urlCheck.error || "URL materi tidak valid.");
        cleanUrl = urlCheck.data!;
      }
      const nextId = snap.materials.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
      const existingModMats = snap.materials
        .filter((mm) => mm.moduleId === mod.id)
        .sort((a, b) => a.sequenceOrder - b.sequenceOrder);
      const requestedOrder = Math.max(
        1,
        Math.min(
          existingModMats.length + 1,
          Math.floor(Number(m.sequenceOrder || existingModMats.length + 1))
        )
      );
      const schedulePayload = (p.schedule || null) as SyllabusScheduleInput | null;
      const durationMinutes = Math.max(1, Number(m.estimatedMinutes || 30));
      let nextSnapForSched = snap;
      let createdSchedule: TrainingSchedule | undefined;
      if (schedulePayload && schedulePayload.enabled !== false && schedulePayload.startDate && schedulePayload.startTime) {
        const schedRes = appendSyllabusAutoScheduleToSnapshot({
          snap,
          actor,
          moduleId: mod.id,
          componentTitle: title,
          contentType: String(m.contentType || "PDF"),
          durationMinutes,
          scheduleInput: schedulePayload,
        });
        if (schedRes.error) return fail(schedRes.error);
        nextSnapForSched = schedRes.snap;
        createdSchedule = schedRes.schedule;
      }

      const created: ModuleMaterial = {
        ...m,
        id: nextId,
        moduleId: mod.id,
        materialTitle: title,
        contentUrl: cleanUrl,
        description: m.description ? sanitizePlainText(m.description, 800) : undefined,
        contentBody: m.contentBody ? sanitizePlainText(m.contentBody, 8000) : undefined,
        zoomMeetingTitle: m.zoomMeetingTitle
          ? sanitizePlainText(m.zoomMeetingTitle, 200)
          : undefined,
        sequenceOrder: requestedOrder,
        estimatedMinutes: durationMinutes,
        ...(createdSchedule
          ? {
              scheduleDate: createdSchedule.startDate,
              scheduleStartTime: createdSchedule.startTime,
              scheduleEndTime: createdSchedule.endTime,
              scheduleId: createdSchedule.id,
            }
          : {}),
      };
      const otherMaterials = nextSnapForSched.materials.filter((mm) => mm.moduleId !== mod.id);
      const reorderedModMats = [
        ...existingModMats.slice(0, requestedOrder - 1),
        created,
        ...existingModMats.slice(requestedOrder - 1),
      ].map((item, idx) => ({ ...item, sequenceOrder: idx + 1 }));
      const nextMaterials = [...otherMaterials, ...reorderedModMats];
      let nextSnap: LMSStoreSnapshot = {
        ...nextSnapForSched,
        materials: nextMaterials,
        modules: nextSnapForSched.modules.map((x) =>
          x.id === mod.id
            ? { ...x, totalMaterials: nextMaterials.filter((mm) => mm.moduleId === mod.id).length }
            : x
        ),
      };
      nextSnap = reconcileModuleEnrollmentsInSnapshot({ snap: nextSnap, moduleId: mod.id, actor, allocateCertSeq, grandfatherCompleted: true });
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "ADD_MATERIAL", "module_materials", {}, created as unknown as Record<string, unknown>, String(nextId)) };
      return { ok: true, data: { material: created, schedule: createdSchedule }, nextSnap };
    }

    case "UPDATE_MATERIAL": {
      const id = Number(p.id);
      const existing = snap.materials.find((x) => x.id === id);
      if (!existing) return fail("Materi tidak ditemukan.");
      const mod = snap.modules.find((m) => m.id === existing.moduleId);
      if (!mod || !canEditModuleScope(actor, mod)) return fail("Izin ditolak.");
      const patch = (p.patch || {}) as Partial<ModuleMaterial>;
      let nextUrl = existing.contentUrl;
      if (patch.contentUrl !== undefined && patch.contentUrl.trim()) {
        const urlCheck = validateSafeUrl(patch.contentUrl);
        if (!urlCheck.ok) return fail(urlCheck.error || "URL tidak valid.");
        nextUrl = urlCheck.data!;
      }
      const updated: ModuleMaterial = {
        ...existing,
        materialTitle: patch.materialTitle !== undefined ? sanitizePlainText(patch.materialTitle, 200) : existing.materialTitle,
        contentType: patch.contentType ?? existing.contentType,
        contentUrl: nextUrl,
        description: patch.description !== undefined ? sanitizePlainText(patch.description, 1000) : existing.description,
        contentBody: patch.contentBody !== undefined ? sanitizePlainText(patch.contentBody, 8000) : existing.contentBody,
        sequenceOrder: patch.sequenceOrder !== undefined ? Math.max(1, Math.floor(Number(patch.sequenceOrder))) : existing.sequenceOrder,
        estimatedMinutes: patch.estimatedMinutes !== undefined ? Math.max(1, Math.floor(Number(patch.estimatedMinutes))) : existing.estimatedMinutes,
        isMandatory: patch.isMandatory !== undefined ? Boolean(patch.isMandatory) : existing.isMandatory,
        quizId: patch.quizId !== undefined ? patch.quizId : existing.quizId,
        isExam: patch.isExam !== undefined ? Boolean(patch.isExam) : existing.isExam,
        requiresAllPriorCompleted: patch.requiresAllPriorCompleted !== undefined ? Boolean(patch.requiresAllPriorCompleted) : existing.requiresAllPriorCompleted,
        quizLockType: patch.quizLockType !== undefined ? patch.quizLockType : existing.quizLockType,
        quizIsManuallyUnlocked: patch.quizIsManuallyUnlocked !== undefined ? Boolean(patch.quizIsManuallyUnlocked) : existing.quizIsManuallyUnlocked,
        requiredMaterialTitle: patch.requiredMaterialTitle !== undefined ? sanitizePlainText(patch.requiredMaterialTitle, 200) : existing.requiredMaterialTitle,
        zoomMeetingTitle: patch.zoomMeetingTitle !== undefined ? sanitizePlainText(patch.zoomMeetingTitle, 200) : existing.zoomMeetingTitle,
        examGatingMode: patch.examGatingMode !== undefined ? patch.examGatingMode : existing.examGatingMode,
        requiredCheckpointOrder: patch.requiredCheckpointOrder !== undefined ? Number(patch.requiredCheckpointOrder) : existing.requiredCheckpointOrder,
        requiredCheckpointTitle: patch.requiredCheckpointTitle !== undefined ? sanitizePlainText(patch.requiredCheckpointTitle, 200) : existing.requiredCheckpointTitle,
        passingGrade: patch.passingGrade !== undefined && Number.isFinite(Number(patch.passingGrade)) ? Math.min(100, Math.max(40, Math.round(Number(patch.passingGrade)))) : existing.passingGrade,
      };
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        materials: snap.materials.map((x) => (x.id === id ? updated : x)),
      };
      nextSnap = reconcileModuleEnrollmentsInSnapshot({ snap: nextSnap, moduleId: mod.id, actor, allocateCertSeq, grandfatherCompleted: true });
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "UPDATE_MATERIAL", "module_materials", existing as unknown as Record<string, unknown>, updated as unknown as Record<string, unknown>, String(id)) };
      return { ok: true, data: updated, nextSnap };
    }

    case "DELETE_MATERIAL": {
      const id = Number(p.id);
      const existing = snap.materials.find((x) => x.id === id);
      if (!existing) return fail("Materi tidak ditemukan.");
      const mod = snap.modules.find((m) => m.id === existing.moduleId);
      if (!mod || !canEditModuleScope(actor, mod)) return fail("Izin ditolak.");
      const nextMats = snap.materials.filter((x) => x.id !== id);
      const nextNotes = { ...(snap.personalNotesByUserMaterial || {}) };
      for (const uid of Object.keys(nextNotes)) {
        const copy = { ...nextNotes[uid] };
        delete copy[id];
        nextNotes[uid] = copy;
      }
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        materials: nextMats,
        personalNotesByUserMaterial: nextNotes,
        modules: snap.modules.map((m) =>
          m.id === mod.id
            ? { ...m, totalMaterials: nextMats.filter((x) => x.moduleId === mod.id).length }
            : m
        ),
        enrollments: snap.enrollments.map((e) =>
          e.moduleId === mod.id
            ? { ...e, completedMaterialIds: (e.completedMaterialIds || []).filter((mid) => mid !== id) }
            : e
        ),
      };
      nextSnap = reconcileModuleEnrollmentsInSnapshot({ snap: nextSnap, moduleId: mod.id, actor, allocateCertSeq, grandfatherCompleted: true });
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "DELETE_MATERIAL", "module_materials", { id, title: existing.materialTitle }, {}, String(id)) };
      return { ok: true, nextSnap };
    }

    case "REORDER_MATERIALS": {
      const moduleId = Number(p.moduleId);
      const orderedIds = Array.isArray(p.orderedMaterialIds) ? p.orderedMaterialIds.map(Number) : [];
      const mod = snap.modules.find((m) => m.id === moduleId);
      if (!mod || !canEditModuleScope(actor, mod)) return fail("Izin ditolak.");
      const rankMap = new Map<number, number>();
      orderedIds.forEach((mid, idx) => rankMap.set(mid, idx + 1));
      const nextMaterials = snap.materials.map((m) =>
        m.moduleId === moduleId && rankMap.has(m.id)
          ? { ...m, sequenceOrder: rankMap.get(m.id)! }
          : m
      );
      let nextSnap: LMSStoreSnapshot = { ...snap, materials: nextMaterials };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "REORDER_MATERIALS", "module_materials", {}, { moduleId, orderedIds }, String(moduleId)) };
      return { ok: true, nextSnap };
    }

    case "INSERT_QUIZ_AS_MATERIAL": {
      const moduleId = Number(p.moduleId);
      const mod = snap.modules.find((m) => m.id === moduleId);
      if (!mod || !canEditModuleScope(actor, mod)) return fail("Izin ditolak.");
      const q = (p.quizData || {}) as Record<string, unknown>;
      const title = sanitizePlainText(q.title, 200);
      if (!title) return fail("Judul kuis sisipan wajib diisi.");
      const nextId = snap.materials.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
      const quizId = q.quizId !== undefined ? String(q.quizId) : String(moduleId);
      const durationMinutes = Math.max(5, Number(q.durationMinutes || 25));
      const schedulePayload = (p.schedule || null) as SyllabusScheduleInput | null;
      let nextSnapForSched = snap;
      let createdSchedule: TrainingSchedule | undefined;
      if (schedulePayload && schedulePayload.enabled !== false && schedulePayload.startDate && schedulePayload.startTime) {
        const schedRes = appendSyllabusAutoScheduleToSnapshot({
          snap,
          actor,
          moduleId,
          componentTitle: title,
          contentType: "Quiz",
          durationMinutes,
          scheduleInput: schedulePayload,
        });
        if (schedRes.error) return fail(schedRes.error);
        nextSnapForSched = schedRes.snap;
        createdSchedule = schedRes.schedule;
      }
      const created: ModuleMaterial = {
        id: nextId,
        moduleId,
        materialTitle: title,
        contentType: "Quiz",
        contentUrl: `/quiz/${encodeURIComponent(quizId)}?moduleId=${moduleId}`,
        sequenceOrder: Math.max(1, Number(q.sequenceOrder || 1)),
        estimatedMinutes: durationMinutes,
        isMandatory: true,
        quizId,
        quizLockType: (q.quizLockType as ModuleMaterial["quizLockType"]) || "none",
        quizIsManuallyUnlocked: Boolean(q.quizIsManuallyUnlocked),
        requiredMaterialTitle: q.requiredMaterialTitle ? sanitizePlainText(q.requiredMaterialTitle, 200) : undefined,
        zoomMeetingTitle: q.zoomMeetingTitle ? sanitizePlainText(q.zoomMeetingTitle, 200) : undefined,
        ...(createdSchedule
          ? {
              scheduleDate: createdSchedule.startDate,
              scheduleStartTime: createdSchedule.startTime,
              scheduleEndTime: createdSchedule.endTime,
              scheduleId: createdSchedule.id,
            }
          : {}),
      };
      const nextMats = [...nextSnapForSched.materials, created];
      let nextSnap: LMSStoreSnapshot = {
        ...nextSnapForSched,
        materials: nextMats,
        modules: nextSnapForSched.modules.map((m) =>
          m.id === moduleId ? { ...m, totalMaterials: nextMats.filter((x) => x.moduleId === moduleId).length } : m
        ),
      };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "INSERT_QUIZ_MATERIAL", "module_materials", {}, created as unknown as Record<string, unknown>, String(nextId)) };
      return { ok: true, data: { material: created, schedule: createdSchedule }, nextSnap };
    }

    case "TOGGLE_MATERIAL_QUIZ_LOCK": {
      const materialId = Number(p.materialId);
      const existing = snap.materials.find((m) => m.id === materialId);
      if (!existing) return fail("Materi kuis tidak ditemukan.");
      const mod = snap.modules.find((m) => m.id === existing.moduleId);
      if (!mod || !canEditModuleScope(actor, mod)) return fail("Hanya instruktur pemilik modul atau Kepala Admin yang dapat mengubah kunci kuis.");
      const updated = { ...existing, quizIsManuallyUnlocked: !existing.quizIsManuallyUnlocked };
      let nextSnap: LMSStoreSnapshot = { ...snap, materials: snap.materials.map((m) => (m.id === materialId ? updated : m)) };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "TOGGLE_QUIZ_LOCK", "module_materials", { quizIsManuallyUnlocked: existing.quizIsManuallyUnlocked }, { quizIsManuallyUnlocked: updated.quizIsManuallyUnlocked }, String(materialId)) };
      return { ok: true, nextSnap };
    }

    case "INSERT_EXAM_AS_MATERIAL": {
      const moduleId = Number(p.moduleId);
      const mod = snap.modules.find((m) => m.id === moduleId);
      if (!mod || !canEditModuleScope(actor, mod)) return fail("Izin ditolak.");
      const e = (p.examData || {}) as Record<string, unknown>;
      const title = sanitizePlainText(e.title, 200);
      if (!title) return fail("Judul ujian wajib diisi.");
      const nextId = snap.materials.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
      const maxSeq = snap.materials.filter((m) => m.moduleId === moduleId).reduce((mx, m) => Math.max(mx, m.sequenceOrder), 0);
      const examKkm = Math.min(100, Math.max(40, Number(e.passingGrade || mod.passingGrade || 80)));
      const examId = e.examId ? String(e.examId) : `exam-${moduleId}-${nextId}`;
      const durationMinutes = Math.max(10, Number(e.durationMinutes || 60));
      const schedulePayload = (p.schedule || null) as SyllabusScheduleInput | null;
      let nextSnapForSched = snap;
      let createdSchedule: TrainingSchedule | undefined;
      if (schedulePayload && schedulePayload.enabled !== false && schedulePayload.startDate && schedulePayload.startTime) {
        const schedRes = appendSyllabusAutoScheduleToSnapshot({
          snap,
          actor,
          moduleId,
          componentTitle: title,
          contentType: "Exam",
          durationMinutes,
          scheduleInput: schedulePayload,
        });
        if (schedRes.error) return fail(schedRes.error);
        nextSnapForSched = schedRes.snap;
        createdSchedule = schedRes.schedule;
      }
      const created: ModuleMaterial = {
        id: nextId,
        moduleId,
        materialTitle: title,
        contentType: "Exam",
        contentUrl: `/quiz/${encodeURIComponent(examId)}?moduleId=${moduleId}`,
        sequenceOrder: maxSeq + 1,
        estimatedMinutes: durationMinutes,
        isMandatory: true,
        isExam: true,
        quizId: examId,
        passingGrade: examKkm,
        requiresAllPriorCompleted: e.requiresAllPriorCompleted !== false,
        examGatingMode: (e.examGatingMode as ModuleMaterial["examGatingMode"]) || (e.requiresAllPriorCompleted === false ? "none" : "all"),
        requiredCheckpointOrder: e.requiredCheckpointOrder ? Number(e.requiredCheckpointOrder) : undefined,
        requiredCheckpointTitle: e.requiredCheckpointTitle ? sanitizePlainText(e.requiredCheckpointTitle, 200) : undefined,
        ...(createdSchedule
          ? {
              scheduleDate: createdSchedule.startDate,
              scheduleStartTime: createdSchedule.startTime,
              scheduleEndTime: createdSchedule.endTime,
              scheduleId: createdSchedule.id,
            }
          : {}),
      };
      const nextMats = [...nextSnapForSched.materials, created];
      let nextSnap: LMSStoreSnapshot = {
        ...nextSnapForSched,
        materials: nextMats,
        modules: nextSnapForSched.modules.map((m) =>
          m.id === moduleId ? { ...m, totalMaterials: nextMats.filter((x) => x.moduleId === moduleId).length } : m
        ),
      };
      nextSnap = reconcileModuleEnrollmentsInSnapshot({ snap: nextSnap, moduleId, actor, allocateCertSeq, grandfatherCompleted: true });
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "INSERT_EXAM_MATERIAL", "module_materials", {}, created as unknown as Record<string, unknown>, String(nextId)) };
      return { ok: true, data: { material: created, schedule: createdSchedule }, nextSnap };
    }

    case "UPDATE_MODULE_AUDIENCE": {
      const moduleId = Number(p.moduleId);
      const existing = snap.modules.find((m) => m.id === moduleId);
      if (!existing) return fail("Modul tidak ditemukan.");
      if (!canEditModuleScope(actor, existing)) {
        return fail("Anda tidak memiliki hak mengatur undangan peserta pada modul ini.");
      }
      const normalizedRule: ParticipantInvitationRule = {
        ...normalizeInvitationRule(p.invitedAudience),
        updatedAt: formatDateTimeNow(),
        updatedBy: actor.fullName,
      };
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        modules: snap.modules.map((m) =>
          m.id === moduleId ? { ...m, invitedAudience: normalizedRule } : m
        ),
      };
      let enrolledCount = 0;
      if (p.autoEnrollMatched !== false) {
        const enrollRes = autoEnrollMatchedUsersForModulesInSnapshot({
          snap: nextSnap,
          moduleIds: [moduleId],
          rule: normalizedRule,
          actor,
          allocateCertSeq,
          allowAllModeAutoEnroll: Boolean(p.allowAllModeAutoEnroll),
        });
        nextSnap = enrollRes.snap;
        enrolledCount = enrollRes.createdCount;
      }
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(
          nextSnap,
          "UPDATE_MODULE_AUDIENCE",
          "modules",
          { invitedAudience: existing.invitedAudience || null },
          { invitedAudience: normalizedRule, enrolledCount },
          String(moduleId)
        ),
      };
      return { ok: true, data: { invitedAudience: normalizedRule, enrolledCount }, nextSnap };
    }

    case "UPDATE_MATERIAL_EXAM_GATING": {
      const materialId = Number(p.materialId);
      const existing = snap.materials.find((m) => m.id === materialId);
      if (!existing) return fail("Materi ujian tidak ditemukan.");
      const mod = snap.modules.find((m) => m.id === existing.moduleId);
      if (!mod || !canEditModuleScope(actor, mod)) return fail("Izin ditolak.");
      const gating = (p.gating || {}) as Record<string, unknown>;
      const updated: ModuleMaterial = {
        ...existing,
        requiresAllPriorCompleted: gating.requiresAllPriorCompleted !== undefined ? Boolean(gating.requiresAllPriorCompleted) : existing.requiresAllPriorCompleted,
        examGatingMode: (gating.examGatingMode as ModuleMaterial["examGatingMode"]) || existing.examGatingMode,
        requiredCheckpointOrder: gating.requiredCheckpointOrder !== undefined ? Number(gating.requiredCheckpointOrder) : existing.requiredCheckpointOrder,
        requiredCheckpointTitle: gating.requiredCheckpointTitle !== undefined ? sanitizePlainText(gating.requiredCheckpointTitle, 200) : existing.requiredCheckpointTitle,
      };
      let nextSnap: LMSStoreSnapshot = { ...snap, materials: snap.materials.map((m) => (m.id === materialId ? updated : m)) };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "UPDATE_EXAM_GATING", "module_materials", existing as unknown as Record<string, unknown>, updated as unknown as Record<string, unknown>, String(materialId)) };
      return { ok: true, nextSnap };
    }

    case "TOGGLE_MODULE_TASK_LOCK": {
      const moduleId = Number(p.moduleId);
      const mod = snap.modules.find((m) => m.id === moduleId);
      if (!mod || !canEditModuleScope(actor, mod)) return fail("Izin ditolak.");
      const updated = { ...mod, lockTaskUntilMaterialsCompleted: !mod.lockTaskUntilMaterialsCompleted };
      let nextSnap: LMSStoreSnapshot = { ...snap, modules: snap.modules.map((m) => (m.id === moduleId ? updated : m)) };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "TOGGLE_MODULE_LOCK", "modules", { lockTaskUntilMaterialsCompleted: mod.lockTaskUntilMaterialsCompleted }, { lockTaskUntilMaterialsCompleted: updated.lockTaskUntilMaterialsCompleted }, String(moduleId)) };
      return { ok: true, nextSnap };
    }

    /* ------------------- TIERED PROGRAMS ------------------- */
    case "ADD_TIERED_PROGRAM": {
      if (!hasPermission(actor.role, "manage_module")) return fail("Izin ditolak.");
      const prog = (p.program || {}) as Omit<TieredSchoolProgram, "id" | "createdAt" | "updatedAt">;
      const title = sanitizePlainText(prog.title, 200);
      const code = sanitizePlainText(prog.programCode, 32).toUpperCase();
      if (!title || !code) return fail("Kode dan judul program Megavision Future Leader wajib diisi.");
      const nextId = (snap.tieredPrograms || []).reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
      const now = formatDateTimeNow().slice(0, 10);
      const created: TieredSchoolProgram = {
        ...prog,
        id: nextId,
        programCode: code,
        title,
        description: sanitizePlainText(prog.description, 1000),
        ownerTrainerId: prog.ownerTrainerId || actor.id,
        createdBy: actor.id,
        sessions: normalizeTieredProgramSessions(prog.sessions || []),
        createdAt: now,
        updatedAt: now,
      };
      let nextSnap: LMSStoreSnapshot = { ...snap, tieredPrograms: [...(snap.tieredPrograms || []), created] };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "ADD_TIERED_PROGRAM", "tiered_school_programs", {}, { id: nextId, title, code }, String(nextId)) };
      return { ok: true, data: created, nextSnap };
    }
    case "UPDATE_TIERED_PROGRAM": {
      if (!hasPermission(actor.role, "manage_module")) return fail("Izin ditolak.");
      const id = Number(p.id);
      const existing = (snap.tieredPrograms || []).find((x) => x.id === id);
      if (!existing) return fail("Program tidak ditemukan.");
      if (actor.role !== "kepala_admin" && existing.ownerTrainerId !== actor.id && existing.createdBy !== actor.id) {
        return fail("Anda hanya dapat mengedit program Megavision Future Leader milik Anda sendiri.");
      }
      const patch = (p.patch || {}) as Partial<TieredSchoolProgram>;
      const updated: TieredSchoolProgram = {
        ...existing,
        programCode: patch.programCode !== undefined ? sanitizePlainText(patch.programCode, 48).toUpperCase() : existing.programCode,
        title: patch.title !== undefined ? sanitizePlainText(patch.title, 200) : existing.title,
        description: patch.description !== undefined ? sanitizePlainText(patch.description, 1000) : existing.description,
        category: patch.category !== undefined ? sanitizePlainText(patch.category, 80) : existing.category,
        targetLevel: patch.targetLevel !== undefined ? sanitizePlainText(patch.targetLevel, 80) : existing.targetLevel,
        status: patch.status !== undefined ? patch.status : existing.status,
        allowPeriodicSessionAdd:
          patch.allowPeriodicSessionAdd !== undefined
            ? Boolean(patch.allowPeriodicSessionAdd)
            : existing.allowPeriodicSessionAdd,
        sessions: patch.sessions ? normalizeTieredProgramSessions(patch.sessions) : existing.sessions,
        updatedAt: formatDateTimeNow().slice(0, 10),
      };
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        tieredPrograms: (snap.tieredPrograms || []).map((x) => (x.id === id ? updated : x)),
      };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "UPDATE_TIERED_PROGRAM", "tiered_school_programs", { title: existing.title }, { title: updated.title, status: updated.status }, String(id)) };
      return { ok: true, data: updated, nextSnap };
    }
    case "DELETE_TIERED_PROGRAM": {
      if (!hasPermission(actor.role, "archive_module")) return fail("Izin ditolak.");
      const id = Number(p.id);
      const existing = (snap.tieredPrograms || []).find((x) => x.id === id);
      if (!existing) return fail("Program tidak ditemukan.");
      if (actor.role !== "kepala_admin" && existing.ownerTrainerId !== actor.id && existing.createdBy !== actor.id) {
        return fail("Izin ditolak.");
      }
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        tieredPrograms: (snap.tieredPrograms || []).filter((x) => x.id !== id),
      };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "DELETE_TIERED_PROGRAM", "tiered_school_programs", { id, title: existing.title }, {}, String(id)) };
      return { ok: true, nextSnap };
    }
    case "ADD_TIERED_SESSION": {
      if (!hasPermission(actor.role, "manage_module")) return fail("Izin ditolak.");
      const programId = Number(p.programId);
      const existing = (snap.tieredPrograms || []).find((x) => x.id === programId);
      if (!existing) return fail("Program tidak ditemukan.");
      if (actor.role !== "kepala_admin" && existing.ownerTrainerId !== actor.id && existing.createdBy !== actor.id) {
        return fail("Izin ditolak.");
      }
      const ses = (p.session || {}) as Omit<TieredProgramSession, "id" | "sessionNumber">;
      if (ses.status === "Published") {
        const unapproved = (ses.moduleIds || []).filter((mid) => {
          const m = snap.modules.find((mod) => mod.id === mid);
          return m && m.verificationStatus !== "Approved";
        });
        if (unapproved.length > 0) {
          return fail("Sesi Published hanya boleh menautkan modul berstatus Approved.");
        }
      }
      const newSession: TieredProgramSession = {
        ...ses,
        id: `psb-${programId}-ses-${Date.now()}`,
        sessionNumber: (existing.sessions || []).length + 1,
        title: sanitizePlainText(ses.title, 200),
      };
      const updated = {
        ...existing,
        sessions: normalizeTieredProgramSessions([...(existing.sessions || []), newSession]),
        updatedAt: formatDateTimeNow().slice(0, 10),
      };
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        tieredPrograms: (snap.tieredPrograms || []).map((x) => (x.id === programId ? updated : x)),
      };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "ADD_TIERED_SESSION", "tiered_school_programs", {}, { programId, sessionTitle: newSession.title }, String(programId)) };
      return { ok: true, data: newSession, nextSnap };
    }
    case "UPDATE_TIERED_SESSION": {
      if (!hasPermission(actor.role, "manage_module")) return fail("Izin ditolak.");
      const programId = Number(p.programId);
      const sessionId = String(p.sessionId || "");
      const existing = (snap.tieredPrograms || []).find((x) => x.id === programId);
      if (!existing) return fail("Program tidak ditemukan.");
      if (actor.role !== "kepala_admin" && existing.ownerTrainerId !== actor.id && existing.createdBy !== actor.id) {
        return fail("Izin ditolak.");
      }
      const patch = (p.patch || {}) as Partial<TieredProgramSession>;
      const targetSes = (existing.sessions || []).find((s) => s.id === sessionId);
      if (!targetSes) return fail("Sesi tidak ditemukan.");
      const nextStatus = patch.status || targetSes.status;
      const nextModIds = patch.moduleIds !== undefined ? patch.moduleIds : targetSes.moduleIds;
      if (nextStatus === "Published") {
        const unapproved = nextModIds.filter((mid) => {
          const m = snap.modules.find((mod) => mod.id === mid);
          return m && m.verificationStatus !== "Approved";
        });
        if (unapproved.length > 0) {
          return fail("Sesi Published hanya boleh menggunakan modul berstatus Approved.");
        }
      }
      const updated = {
        ...existing,
        sessions: normalizeTieredProgramSessions(
          existing.sessions.map((s) =>
            s.id === sessionId
              ? {
                ...s,
                title: patch.title !== undefined ? sanitizePlainText(patch.title, 200) : s.title,
                description: patch.description !== undefined ? sanitizePlainText(patch.description, 800) : s.description,
                estimatedHours: patch.estimatedHours !== undefined ? Math.max(1, Number(patch.estimatedHours)) : s.estimatedHours,
                status: nextStatus,
                releasedAt: patch.releasedAt !== undefined ? patch.releasedAt : s.releasedAt,
                moduleIds: nextModIds,
                quizPackageIds: patch.quizPackageIds !== undefined ? patch.quizPackageIds : s.quizPackageIds,
                caseStudies: patch.caseStudies !== undefined ? patch.caseStudies : s.caseStudies,
                provisions: patch.provisions !== undefined ? patch.provisions : s.provisions,
              }
              : s
          )
        ),
        updatedAt: formatDateTimeNow().slice(0, 10),
      };
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        tieredPrograms: (snap.tieredPrograms || []).map((x) => (x.id === programId ? updated : x)),
      };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "UPDATE_TIERED_SESSION", "tiered_school_programs", { sessionId }, { sessionId, status: nextStatus }, String(programId)) };
      return { ok: true, nextSnap };
    }
    case "DELETE_TIERED_SESSION": {
      if (!hasPermission(actor.role, "manage_module")) return fail("Izin ditolak.");
      const programId = Number(p.programId);
      const sessionId = String(p.sessionId || "");
      const existing = (snap.tieredPrograms || []).find((x) => x.id === programId);
      if (!existing) return fail("Program tidak ditemukan.");
      if (actor.role !== "kepala_admin" && existing.ownerTrainerId !== actor.id && existing.createdBy !== actor.id) {
        return fail("Izin ditolak.");
      }
      const updated = {
        ...existing,
        sessions: normalizeTieredProgramSessions(existing.sessions.filter((s) => s.id !== sessionId)),
        updatedAt: formatDateTimeNow().slice(0, 10),
      };
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        tieredPrograms: (snap.tieredPrograms || []).map((x) => (x.id === programId ? updated : x)),
      };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "DELETE_TIERED_SESSION", "tiered_school_programs", { sessionId }, {}, String(programId)) };
      return { ok: true, nextSnap };
    }
    case "REORDER_TIERED_SESSIONS": {
      if (!hasPermission(actor.role, "manage_module")) return fail("Izin ditolak.");
      const programId = Number(p.programId);
      const orderedIds = Array.isArray(p.orderedSessionIds) ? p.orderedSessionIds.map(String) : [];
      const existing = (snap.tieredPrograms || []).find((x) => x.id === programId);
      if (!existing) return fail("Program tidak ditemukan.");
      if (actor.role !== "kepala_admin" && existing.ownerTrainerId !== actor.id && existing.createdBy !== actor.id) {
        return fail("Izin ditolak.");
      }
      const map = new Map(existing.sessions.map((s) => [s.id, s]));
      const reordered = orderedIds
        .map((id, idx) => {
          const item = map.get(id);
          return item ? { ...item, sessionNumber: idx + 1 } : null;
        })
        .filter((x): x is TieredProgramSession => x !== null);
      const remaining = existing.sessions.filter((s) => !orderedIds.includes(s.id));
      const updated = {
        ...existing,
        sessions: normalizeTieredProgramSessions([...reordered, ...remaining]),
        updatedAt: formatDateTimeNow().slice(0, 10),
      };
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        tieredPrograms: (snap.tieredPrograms || []).map((x) => (x.id === programId ? updated : x)),
      };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "REORDER_TIERED_SESSIONS", "tiered_school_programs", {}, { orderedIds }, String(programId)) };
      return { ok: true, nextSnap };
    }

    case "UPDATE_TIERED_PROGRAM_AUDIENCE": {
      if (!hasPermission(actor.role, "manage_module")) return fail("Izin ditolak.");
      const programId = Number(p.programId);
      const sessionId = p.sessionId ? String(p.sessionId) : "";
      const existing = (snap.tieredPrograms || []).find((x) => x.id === programId);
      if (!existing) return fail("Program tidak ditemukan.");
      if (actor.role !== "kepala_admin" && existing.ownerTrainerId !== actor.id && existing.createdBy !== actor.id) {
        return fail("Izin ditolak.");
      }
      const normalizedRule: ParticipantInvitationRule = {
        ...normalizeInvitationRule(p.invitedAudience),
        updatedAt: formatDateTimeNow(),
        updatedBy: actor.fullName,
      };
      const updated: TieredSchoolProgram = sessionId
        ? {
            ...existing,
            sessions: normalizeTieredProgramSessions(
              (existing.sessions || []).map((s) =>
                s.id === sessionId ? { ...s, invitedAudience: normalizedRule } : s
              )
            ),
            updatedAt: formatDateTimeNow().slice(0, 10),
          }
        : {
            ...existing,
            invitedAudience: normalizedRule,
            updatedAt: formatDateTimeNow().slice(0, 10),
          };
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        tieredPrograms: (snap.tieredPrograms || []).map((x) => (x.id === programId ? updated : x)),
      };

      const targetModIds = new Set<number>();
      if (existing.linkedModuleId) targetModIds.add(existing.linkedModuleId);
      for (const s of existing.sessions || []) {
        if (!sessionId || s.id === sessionId) {
          for (const mid of s.moduleIds || []) targetModIds.add(mid);
        }
      }
      let enrolledCount = 0;
      if (p.autoEnrollMatched !== false && targetModIds.size > 0) {
        const enrollRes = autoEnrollMatchedUsersForModulesInSnapshot({
          snap: nextSnap,
          moduleIds: Array.from(targetModIds),
          rule: normalizedRule,
          actor,
          allocateCertSeq,
          allowAllModeAutoEnroll: Boolean(p.allowAllModeAutoEnroll),
        });
        nextSnap = enrollRes.snap;
        enrolledCount = enrollRes.createdCount;
      }

      nextSnap = {
        ...nextSnap,
        auditLogs: audit(
          nextSnap,
          "UPDATE_TIERED_AUDIENCE",
          "tiered_school_programs",
          { programId, sessionId: sessionId || null },
          { invitedAudience: normalizedRule, enrolledCount },
          String(programId)
        ),
      };
      return { ok: true, data: { invitedAudience: normalizedRule, enrolledCount }, nextSnap };
    }

    case "ADD_TIERED_SYLLABUS_COMPONENT": {
      if (!hasPermission(actor.role, "manage_module")) return fail("Izin ditolak.");
      const programId = Number(p.programId);
      const sessionId = String(p.sessionId || "");
      const existing = (snap.tieredPrograms || []).find((x) => x.id === programId);
      if (!existing) return fail("Program Megavision Future Leader tidak ditemukan.");
      if (actor.role !== "kepala_admin" && existing.ownerTrainerId !== actor.id && existing.createdBy !== actor.id) {
        return fail("Izin ditolak.");
      }
      const targetSes = (existing.sessions || []).find((s) => s.id === sessionId);
      if (!targetSes) return fail("Sesi program tidak ditemukan.");

      const compRaw = (p.component || {}) as Partial<TieredSessionSyllabusComponent>;
      const title = sanitizePlainText(compRaw.title, 200);
      if (!title) return fail("Judul komponen silabus wajib diisi.");
      const kind = (compRaw.kind || "material") as TieredSessionSyllabusComponent["kind"];
      const contentType = compRaw.contentType || "PDF";
      const cleanUrl = compRaw.contentUrl ? String(compRaw.contentUrl).trim() : "";
      if (cleanUrl && !cleanUrl.startsWith("#")) {
        const urlCheck = validateSafeUrl(cleanUrl);
        if (!urlCheck.ok) return fail(urlCheck.error || "URL komponen tidak valid.");
      }

      const durationMinutes = Math.max(1, Number(compRaw.estimatedMinutes || 30));
      const existingComps = [...(targetSes.syllabusComponents || [])].sort(
        (a, b) => a.sequenceOrder - b.sequenceOrder
      );
      const requestedOrder = Math.max(
        1,
        Math.min(
          existingComps.length + 1,
          Math.floor(Number(compRaw.sequenceOrder || existingComps.length + 1))
        )
      );

      let workingSnap = snap;
      let resolvedModId = Number(
        compRaw.moduleId ||
          existing.linkedModuleId ||
          targetSes.moduleIds?.[0] ||
          workingSnap.modules.find((m) => m.ownerTrainerId === actor.id || m.createdBy === actor.id)?.id ||
          workingSnap.modules[0]?.id ||
          0
      );

      const schedulePayload = (p.schedule || null) as SyllabusScheduleInput | null;
      const wantsSchedule = Boolean(
        schedulePayload &&
          schedulePayload.enabled !== false &&
          schedulePayload.startDate &&
          schedulePayload.startTime
      );

      // Ensure a valid Module exists if auto-schedule is enabled (schedules.module_id has NOT NULL FK)
      if (wantsSchedule && resolvedModId <= 0) {
        const nextModId = workingSnap.modules.reduce((mx, m) => Math.max(mx, m.id), 0) + 1;
        const baseCode = sanitizePlainText(`MFL-${existing.programCode}`, 28).toUpperCase();
        const modCode = workingSnap.modules.some((m) => m.moduleCode.toUpperCase() === baseCode)
          ? `${baseCode.slice(0, 22)}-${nextModId}`
          : baseCode;
        const backingModule: ModuleItem = {
          id: nextModId,
          moduleCode: modCode,
          trainingNameId: workingSnap.trainingNames[0]?.id || 1,
          moduleTitle: `Modul ${existing.title}`.slice(0, 180),
          syllabusSummary: existing.description || `Modul pendukung ${existing.title}`,
          ownerTrainerId: existing.ownerTrainerId || actor.id,
          prerequisiteModuleIds: [],
          totalMaterials: 0,
          standardHours: Math.max(1, targetSes.estimatedHours || 8),
          passingGrade: 75,
          createdBy: actor.id,
          verificationStatus:
            hasPermission(actor.role, "approve_module") ? "Approved" : "Pending Verification",
          createdAt: formatDateTimeNow().slice(0, 10),
        };
        resolvedModId = nextModId;
        workingSnap = {
          ...workingSnap,
          modules: [...workingSnap.modules, backingModule],
          moduleEnabledCategories: { ...workingSnap.moduleEnabledCategories, [nextModId]: [] },
          moduleWeights: { ...workingSnap.moduleWeights, [nextModId]: { ...DEFAULT_ZERO_WEIGHTS } },
          moduleWeightModes: {
            ...workingSnap.moduleWeightModes,
            [nextModId]: { ...DEFAULT_MODULE_WEIGHT_CONFIG },
          },
        };
      }

      let createdSchedule: TrainingSchedule | undefined;
      if (wantsSchedule && resolvedModId > 0) {
        const schedRes = appendSyllabusAutoScheduleToSnapshot({
          snap: workingSnap,
          actor,
          moduleId: resolvedModId,
          componentTitle: title,
          contentType: String(contentType),
          durationMinutes,
          scheduleInput: {
            ...schedulePayload,
            batchPrefix: schedulePayload?.batchPrefix || `MFL-S${targetSes.sessionNumber}`,
            sessionTitleLabel: `${existing.programCode} Sesi #${targetSes.sessionNumber}`,
          },
        });
        if (schedRes.error) return fail(schedRes.error);
        workingSnap = schedRes.snap;
        createdSchedule = schedRes.schedule;
      }

      let linkedMaterialId = compRaw.materialId;
      if (p.syncToModule && resolvedModId > 0) {
        const targetMod = workingSnap.modules.find((m) => m.id === resolvedModId);
        if (targetMod) {
          const nextMatId = workingSnap.materials.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
          const existingModMats = workingSnap.materials
            .filter((mm) => mm.moduleId === resolvedModId)
            .sort((a, b) => a.sequenceOrder - b.sequenceOrder);
          const createdMat: ModuleMaterial = {
            id: nextMatId,
            moduleId: resolvedModId,
            materialTitle: title,
            contentType,
            contentUrl: cleanUrl || `#mfl-comp-${nextMatId}`,
            description: compRaw.description ? sanitizePlainText(compRaw.description, 800) : undefined,
            contentBody: compRaw.contentBody ? sanitizePlainText(compRaw.contentBody, 8000) : undefined,
            sequenceOrder: existingModMats.length + 1,
            estimatedMinutes: durationMinutes,
            isMandatory: compRaw.isMandatory !== false,
            quizId: compRaw.quizId,
            isExam: kind === "exam",
            quizLockType: compRaw.quizLockType,
            quizIsManuallyUnlocked: compRaw.quizIsManuallyUnlocked,
            requiredMaterialTitle: compRaw.requiredMaterialTitle,
            zoomMeetingTitle: compRaw.zoomMeetingTitle,
            examGatingMode: compRaw.examGatingMode,
            requiredCheckpointOrder: compRaw.requiredCheckpointOrder,
            requiredCheckpointTitle: compRaw.requiredCheckpointTitle,
            passingGrade: compRaw.passingGrade,
            ...(createdSchedule
              ? {
                  scheduleDate: createdSchedule.startDate,
                  scheduleStartTime: createdSchedule.startTime,
                  scheduleEndTime: createdSchedule.endTime,
                  scheduleId: createdSchedule.id,
                }
              : {}),
          };
          linkedMaterialId = nextMatId;
          const nextMats = [...workingSnap.materials, createdMat];
          workingSnap = {
            ...workingSnap,
            materials: nextMats,
            modules: workingSnap.modules.map((x) =>
              x.id === resolvedModId
                ? { ...x, totalMaterials: nextMats.filter((mm) => mm.moduleId === resolvedModId).length }
                : x
            ),
          };
        }
      }

      const compId = `mflc-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const newComp: TieredSessionSyllabusComponent = {
        id: compId,
        kind,
        title,
        contentType,
        contentUrl: cleanUrl || undefined,
        description: compRaw.description ? sanitizePlainText(compRaw.description, 800) : undefined,
        contentBody: compRaw.contentBody ? sanitizePlainText(compRaw.contentBody, 8000) : undefined,
        sequenceOrder: requestedOrder,
        estimatedMinutes: durationMinutes,
        isMandatory: compRaw.isMandatory !== false,
        moduleId: resolvedModId > 0 ? resolvedModId : undefined,
        materialId: linkedMaterialId,
        quizId: compRaw.quizId ? String(compRaw.quizId) : undefined,
        passingGrade: compRaw.passingGrade,
        examGatingMode: compRaw.examGatingMode,
        requiredCheckpointOrder: compRaw.requiredCheckpointOrder,
        requiredCheckpointTitle: compRaw.requiredCheckpointTitle,
        quizLockType: compRaw.quizLockType,
        quizIsManuallyUnlocked: compRaw.quizIsManuallyUnlocked,
        requiredMaterialTitle: compRaw.requiredMaterialTitle,
        zoomMeetingTitle: compRaw.zoomMeetingTitle,
        ...(createdSchedule
          ? {
              scheduleDate: createdSchedule.startDate,
              scheduleEndDate: createdSchedule.endDate,
              scheduleStartTime: createdSchedule.startTime,
              scheduleEndTime: createdSchedule.endTime,
              scheduleMethod: createdSchedule.method,
              scheduleId: createdSchedule.id,
            }
          : {}),
      };

      const reorderedComps = [
        ...existingComps.slice(0, requestedOrder - 1),
        newComp,
        ...existingComps.slice(requestedOrder - 1),
      ].map((c, idx) => ({ ...c, sequenceOrder: idx + 1 }));

      const nextModIds =
        resolvedModId > 0 && !targetSes.moduleIds.includes(resolvedModId) && p.syncToModule
          ? [...targetSes.moduleIds, resolvedModId]
          : targetSes.moduleIds;
      const nextQuizIds =
        kind === "quiz" && newComp.quizId && !targetSes.quizPackageIds.includes(newComp.quizId)
          ? [...targetSes.quizPackageIds, newComp.quizId]
          : targetSes.quizPackageIds;

      const updatedProgram: TieredSchoolProgram = {
        ...existing,
        linkedModuleId: existing.linkedModuleId || (resolvedModId > 0 && p.syncToModule ? resolvedModId : existing.linkedModuleId),
        sessions: normalizeTieredProgramSessions(
          existing.sessions.map((s) =>
            s.id === sessionId
              ? {
                  ...s,
                  moduleIds: nextModIds,
                  quizPackageIds: nextQuizIds,
                  syllabusComponents: reorderedComps,
                }
              : s
          )
        ),
        updatedAt: formatDateTimeNow().slice(0, 10),
      };

      let nextSnap: LMSStoreSnapshot = {
        ...workingSnap,
        tieredPrograms: (workingSnap.tieredPrograms || []).map((x) =>
          x.id === programId ? updatedProgram : x
        ),
      };
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(
          nextSnap,
          "ADD_TIERED_SYLLABUS_COMPONENT",
          "tiered_school_programs",
          {},
          { programId, sessionId, component: newComp, scheduleId: createdSchedule?.id },
          String(programId)
        ),
      };
      return { ok: true, data: { component: newComp, schedule: createdSchedule }, nextSnap };
    }

    case "DELETE_TIERED_SYLLABUS_COMPONENT": {
      if (!hasPermission(actor.role, "manage_module")) return fail("Izin ditolak.");
      const programId = Number(p.programId);
      const sessionId = String(p.sessionId || "");
      const componentId = String(p.componentId || "");
      const existing = (snap.tieredPrograms || []).find((x) => x.id === programId);
      if (!existing) return fail("Program tidak ditemukan.");
      if (actor.role !== "kepala_admin" && existing.ownerTrainerId !== actor.id && existing.createdBy !== actor.id) {
        return fail("Izin ditolak.");
      }
      const updated: TieredSchoolProgram = {
        ...existing,
        sessions: normalizeTieredProgramSessions(
          existing.sessions.map((s) =>
            s.id === sessionId
              ? {
                  ...s,
                  syllabusComponents: (s.syllabusComponents || [])
                    .filter((c) => c.id !== componentId)
                    .map((c, idx) => ({ ...c, sequenceOrder: idx + 1 })),
                }
              : s
          )
        ),
        updatedAt: formatDateTimeNow().slice(0, 10),
      };
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        tieredPrograms: (snap.tieredPrograms || []).map((x) => (x.id === programId ? updated : x)),
      };
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(
          nextSnap,
          "DELETE_TIERED_SYLLABUS_COMPONENT",
          "tiered_school_programs",
          { programId, sessionId, componentId },
          {},
          String(programId)
        ),
      };
      return { ok: true, nextSnap };
    }

    case "UPDATE_TIERED_SYLLABUS_COMPONENT": {
      if (!hasPermission(actor.role, "manage_module")) return fail("Izin ditolak.");
      const programId = Number(p.programId);
      const sessionId = String(p.sessionId || "");
      const componentId = String(p.componentId || "");
      const patch = (p.patch || {}) as Partial<TieredSessionSyllabusComponent>;
      const existing = (snap.tieredPrograms || []).find((x) => x.id === programId);
      if (!existing) return fail("Program tidak ditemukan.");
      if (actor.role !== "kepala_admin" && existing.ownerTrainerId !== actor.id && existing.createdBy !== actor.id) {
        return fail("Izin ditolak.");
      }
      const updated: TieredSchoolProgram = {
        ...existing,
        sessions: normalizeTieredProgramSessions(
          existing.sessions.map((s) =>
            s.id === sessionId
              ? {
                  ...s,
                  syllabusComponents: (s.syllabusComponents || []).map((c) =>
                    c.id === componentId
                      ? {
                          ...c,
                          ...patch,
                          title:
                            patch.title !== undefined
                              ? sanitizePlainText(patch.title, 200) || c.title
                              : c.title,
                          description:
                            patch.description !== undefined
                              ? sanitizePlainText(patch.description, 800)
                              : c.description,
                          estimatedMinutes:
                            patch.estimatedMinutes !== undefined
                              ? Math.max(1, Number(patch.estimatedMinutes) || 15)
                              : c.estimatedMinutes,
                        }
                      : c
                  ),
                }
              : s
          )
        ),
        updatedAt: formatDateTimeNow().slice(0, 10),
      };
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        tieredPrograms: (snap.tieredPrograms || []).map((x) => (x.id === programId ? updated : x)),
      };
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(
          nextSnap,
          "UPDATE_TIERED_SYLLABUS_COMPONENT",
          "tiered_school_programs",
          { componentId },
          { componentId, patch },
          String(programId)
        ),
      };
      return { ok: true, nextSnap };
    }

    case "REORDER_TIERED_SYLLABUS_COMPONENTS": {
      if (!hasPermission(actor.role, "manage_module")) return fail("Izin ditolak.");
      const programId = Number(p.programId);
      const sessionId = String(p.sessionId || "");
      const orderedIds = Array.isArray(p.orderedIds) ? p.orderedIds.map(String) : [];
      const existing = (snap.tieredPrograms || []).find((x) => x.id === programId);
      if (!existing) return fail("Program tidak ditemukan.");
      if (actor.role !== "kepala_admin" && existing.ownerTrainerId !== actor.id && existing.createdBy !== actor.id) {
        return fail("Izin ditolak.");
      }
      const rank = new Map(orderedIds.map((id, idx) => [id, idx + 1]));
      const updated: TieredSchoolProgram = {
        ...existing,
        sessions: normalizeTieredProgramSessions(
          existing.sessions.map((s) =>
            s.id === sessionId
              ? {
                  ...s,
                  syllabusComponents: [...(s.syllabusComponents || [])]
                    .sort((a, b) => (rank.get(a.id) ?? 999) - (rank.get(b.id) ?? 999))
                    .map((c, idx) => ({ ...c, sequenceOrder: idx + 1 })),
                }
              : s
          )
        ),
        updatedAt: formatDateTimeNow().slice(0, 10),
      };
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        tieredPrograms: (snap.tieredPrograms || []).map((x) => (x.id === programId ? updated : x)),
      };
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(
          nextSnap,
          "REORDER_TIERED_SYLLABUS_COMPONENTS",
          "tiered_school_programs",
          {},
          { sessionId, orderedIds },
          String(programId)
        ),
      };
      return { ok: true, nextSnap };
    }

    /* ------------------- QUIZ PACKAGES, QUESTIONS & WEIGHTS ------------------- */
    case "CREATE_QUIZ_PACKAGE": {
      if (!hasPermission(actor.role, "manage_quiz")) {
        return fail("Anda tidak memiliki izin membuat paket evaluasi.");
      }
      const title = sanitizePlainText(p.title, 200);
      const category = p.category as QuizCategory;
      const linkedModuleIds = Array.isArray(p.linkedModuleIds)
        ? Array.from(new Set(p.linkedModuleIds.map(Number).filter((x) => Number.isInteger(x) && x > 0)))
        : [];
      if (!title || !QUIZ_CATEGORIES.includes(category)) {
        return fail("Judul dan kategori evaluasi wajib diisi.");
      }
      if (
        linkedModuleIds.length > 0 &&
        !linkedModuleIds.every((mid) => canManageCurriculumForModule(actor, snap, mid))
      ) {
        return fail("Anda hanya dapat mengaitkan paket evaluasi ke modul milik Anda sendiri.");
      }
      const requestedId =
        typeof p.id === "string" && /^qpkg-[A-Za-z0-9_-]{4,64}$/.test(p.id)
          ? p.id
          : "";
      const pkgId =
        requestedId && !snap.quizPackages.some((x) => x.id === requestedId)
          ? requestedId
          : `qpkg-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const primaryModuleId = linkedModuleIds[0] || 0;
      const created: ModuleQuizPackage = {
        id: pkgId,
        moduleId: primaryModuleId,
        linkedModuleIds,
        category,
        title,
        description: p.description ? sanitizePlainText(p.description, 800) : undefined,
        instructions: p.instructions ? sanitizePlainText(p.instructions, 800) : undefined,
        estimatedMinutes: Math.min(300, Math.max(5, Number(p.estimatedMinutes || 25))),
        passingGrade: Math.min(100, Math.max(40, Number(p.passingGrade || 75))),
        attemptLimit: Math.max(0, Math.floor(Number(p.attemptLimit || 0))),
        shareCode: deriveQuizShareCode(pkgId, typeof p.shareCode === "string" ? p.shareCode : undefined),
        createdBy: actor.id,
        createdAt: formatDateTimeNow().slice(0, 10),
      };
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        quizPackages: [...snap.quizPackages, created],
      };
      if (linkedModuleIds.length > 0) {
        nextSnap = syncCategoriesAndWeightsInSnapshot(nextSnap, linkedModuleIds, actor, {
          auditReason: `Paket evaluasi "${title}" dibuat`,
        });
      }
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "CREATE_QUIZ_PACKAGE", "quiz_packages", {}, created as unknown as Record<string, unknown>, created.id) };
      return { ok: true, data: created, nextSnap };
    }

    case "DUPLICATE_QUIZ_PACKAGE": {
      if (!hasPermission(actor.role, "manage_quiz")) {
        return fail("Anda tidak memiliki izin menduplikat paket evaluasi.");
      }
      const sourceId = String(p.sourceQuizPackageId || "");
      const source = snap.quizPackages.find((x) => x.id === sourceId);
      if (!source) return fail("Paket kuis sumber tidak ditemukan.");

      const newTitle =
        sanitizePlainText(p.title, 200) || `${source.title} (Salinan)`;
      const linkedModuleIds = Array.isArray(p.linkedModuleIds)
        ? Array.from(
            new Set(
              p.linkedModuleIds
                .map(Number)
                .filter((x) => Number.isInteger(x) && x > 0 && snap.modules.some((m) => m.id === x))
            )
          )
        : [];
      if (
        linkedModuleIds.length > 0 &&
        !linkedModuleIds.every((mid) => canManageCurriculumForModule(actor, snap, mid))
      ) {
        return fail("Anda hanya dapat mengaitkan salinan kuis ke modul milik Anda sendiri.");
      }

      const rawTargets = Array.isArray(p.targetTieredSessions) ? p.targetTieredSessions : [];
      const tieredTargets = rawTargets
        .map((t) => {
          const obj = (t || {}) as { programId?: unknown; sessionId?: unknown };
          return { programId: Number(obj.programId), sessionId: String(obj.sessionId || "") };
        })
        .filter((t) => Number.isInteger(t.programId) && t.programId > 0 && t.sessionId);
      for (const t of tieredTargets) {
        const prog = (snap.tieredPrograms || []).find((x) => x.id === t.programId);
        if (!prog || !prog.sessions.some((s) => s.id === t.sessionId)) {
          return fail("Sesi program tujuan tidak ditemukan.");
        }
        if (
          actor.role !== "kepala_admin" &&
          prog.ownerTrainerId !== actor.id &&
          prog.createdBy !== actor.id
        ) {
          return fail(`Anda tidak berwenang menambah kuis ke program "${prog.title}".`);
        }
      }

      const newPkgId = `qpkg-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
      const primaryModuleId = linkedModuleIds[0] || 0;
      const created: ModuleQuizPackage = {
        ...source,
        id: newPkgId,
        moduleId: primaryModuleId,
        linkedModuleIds,
        title: newTitle,
        shareCode: deriveQuizShareCode(newPkgId, undefined),
        createdBy: actor.id,
        createdAt: formatDateTimeNow().slice(0, 10),
      };

      const belongsToSource = (item: { quizPackageId?: string; moduleId: number }) =>
        item.quizPackageId === source.id;

      let nextMcId = snap.mcQuestions.reduce((mx, x) => Math.max(mx, x.id), 0);
      const clonedMc = snap.mcQuestions.filter(belongsToSource).map((q) => ({
        ...q,
        options: [...q.options],
        id: ++nextMcId,
        moduleId: primaryModuleId,
        quizPackageId: newPkgId,
      }));
      let nextEssayId = snap.essayPrompts.reduce((mx, x) => Math.max(mx, x.id), 0);
      const clonedEssays = snap.essayPrompts.filter(belongsToSource).map((e) => ({
        ...e,
        rubricKeywords: [...(e.rubricKeywords || [])],
        id: ++nextEssayId,
        moduleId: primaryModuleId,
        quizPackageId: newPkgId,
      }));
      let nextTaskId = snap.caseTasks.reduce((mx, x) => Math.max(mx, x.id), 0);
      const clonedTasks = snap.caseTasks.filter(belongsToSource).map((t) => ({
        ...t,
        deliverables: [...(t.deliverables || [])],
        id: ++nextTaskId,
        moduleId: primaryModuleId,
        quizPackageId: newPkgId,
      }));
      let nextClueId = snap.crosswordClues.reduce((mx, x) => Math.max(mx, x.id), 0);
      const clonedClues = snap.crosswordClues.filter(belongsToSource).map((c) => ({
        ...c,
        id: ++nextClueId,
        moduleId: primaryModuleId,
        quizPackageId: newPkgId,
      }));
      let nextGameId = snap.sopGames.reduce((mx, x) => Math.max(mx, x.id), 0);
      const clonedGames = snap.sopGames.filter(belongsToSource).map((g) => ({
        ...g,
        orderedSteps: [...(g.orderedSteps || [])],
        stepWeights: g.stepWeights ? [...g.stepWeights] : undefined,
        id: ++nextGameId,
        moduleId: primaryModuleId,
        quizPackageId: newPkgId,
      }));

      const totalCloned =
        clonedMc.length + clonedEssays.length + clonedTasks.length + clonedClues.length + clonedGames.length;

      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        quizPackages: [...snap.quizPackages, created],
        mcQuestions: [...snap.mcQuestions, ...clonedMc],
        essayPrompts: [...snap.essayPrompts, ...clonedEssays],
        caseTasks: [...snap.caseTasks, ...clonedTasks],
        crosswordClues: [...snap.crosswordClues, ...clonedClues],
        sopGames: [...snap.sopGames, ...clonedGames],
      };

      if (tieredTargets.length > 0) {
        nextSnap = {
          ...nextSnap,
          tieredPrograms: (nextSnap.tieredPrograms || []).map((tp) => {
            const forProg = tieredTargets.filter((t) => t.programId === tp.id);
            if (forProg.length === 0) return tp;
            return {
              ...tp,
              updatedAt: formatDateTimeNow().slice(0, 10),
              sessions: normalizeTieredProgramSessions(
                tp.sessions.map((s) =>
                  forProg.some((t) => t.sessionId === s.id)
                    ? {
                        ...s,
                        quizPackageIds: Array.from(new Set([...(s.quizPackageIds || []), newPkgId])),
                        moduleIds: Array.from(new Set([...(s.moduleIds || []), ...linkedModuleIds])),
                      }
                    : s
                )
              ),
            };
          }),
        };
      }

      if (linkedModuleIds.length > 0) {
        nextSnap = syncCategoriesAndWeightsInSnapshot(nextSnap, linkedModuleIds, actor, {
          auditReason: `Paket evaluasi "${newTitle}" diduplikat dari "${source.title}"`,
        });
        for (const mid of linkedModuleIds) {
          nextSnap = reconcileModuleEnrollmentsInSnapshot({
            snap: nextSnap,
            moduleId: mid,
            actor,
            allocateCertSeq,
            grandfatherCompleted: true,
          });
        }
      }
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(
          nextSnap,
          "DUPLICATE_QUIZ_PACKAGE",
          "quiz_packages",
          { sourceQuizPackageId: source.id },
          { id: newPkgId, title: newTitle, totalItems: totalCloned, linkedModuleIds, tieredTargets },
          newPkgId
        ),
      };
      return { ok: true, data: { ...created, totalItems: totalCloned }, nextSnap };
    }

    case "UPDATE_QUIZ_PACKAGE_MODULES": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const pkgId = String(p.quizPackageId || "");
      const existing = snap.quizPackages.find((x) => x.id === pkgId);
      if (!existing) return fail("Paket quiz tidak ditemukan.");
      const prevLinked = (existing.linkedModuleIds || []).filter((x) => Number.isInteger(x) && x > 0);
      const linked = Array.isArray(p.linkedModuleIds)
        ? Array.from(new Set(p.linkedModuleIds.map(Number).filter((x) => Number.isInteger(x) && x > 0)))
        : prevLinked;
      const ownsExistingLinked =
        prevLinked.length > 0 &&
        prevLinked.every((mid) => canManageCurriculumForModule(actor, snap, mid));
      if (
        actor.role !== "kepala_admin" &&
        existing.createdBy !== actor.id &&
        !ownsExistingLinked
      ) {
        return fail("Anda tidak berwenang mengubah paket evaluasi modul lain.");
      }
      const newlyAddedMods = linked.filter((mid) => !prevLinked.includes(mid));
      if (
        newlyAddedMods.length > 0 &&
        !newlyAddedMods.every((mid) => canManageCurriculumForModule(actor, snap, mid))
      ) {
        return fail("Anda hanya dapat mengaitkan paket evaluasi ke modul milik Anda sendiri.");
      }
      const meta = (p.metaPatch || {}) as Partial<ModuleQuizPackage>;
      const nextModuleId =
        linked.length === 0
          ? 0
          : linked.includes(existing.moduleId)
            ? existing.moduleId
            : linked[0];
      const updated: ModuleQuizPackage = {
        ...existing,
        linkedModuleIds: linked,
        moduleId: nextModuleId,
        title: meta.title !== undefined ? sanitizePlainText(meta.title, 200) : existing.title,
        description: meta.description !== undefined ? sanitizePlainText(meta.description, 800) : existing.description,
        instructions: meta.instructions !== undefined ? sanitizePlainText(meta.instructions, 800) : existing.instructions,
        estimatedMinutes: meta.estimatedMinutes !== undefined ? Math.min(300, Math.max(5, Number(meta.estimatedMinutes))) : existing.estimatedMinutes,
        passingGrade: meta.passingGrade !== undefined ? Math.min(100, Math.max(40, Number(meta.passingGrade))) : existing.passingGrade,
        attemptLimit: meta.attemptLimit !== undefined ? Math.max(0, Math.floor(Number(meta.attemptLimit))) : existing.attemptLimit,
      };
      const affectedMods = Array.from(new Set([...prevLinked, ...linked])).filter((mid) => mid > 0);
      const syncChildModuleId = existing.moduleId !== nextModuleId;
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        quizPackages: snap.quizPackages.map((x) => (x.id === pkgId ? updated : x)),
        mcQuestions: syncChildModuleId
          ? snap.mcQuestions.map((q) => (q.quizPackageId === pkgId ? { ...q, moduleId: nextModuleId } : q))
          : snap.mcQuestions,
        essayPrompts: syncChildModuleId
          ? snap.essayPrompts.map((e) => (e.quizPackageId === pkgId ? { ...e, moduleId: nextModuleId } : e))
          : snap.essayPrompts,
        caseTasks: syncChildModuleId
          ? snap.caseTasks.map((t) => (t.quizPackageId === pkgId ? { ...t, moduleId: nextModuleId } : t))
          : snap.caseTasks,
        crosswordClues: syncChildModuleId
          ? snap.crosswordClues.map((c) => (c.quizPackageId === pkgId ? { ...c, moduleId: nextModuleId } : c))
          : snap.crosswordClues,
        sopGames: syncChildModuleId
          ? snap.sopGames.map((gItem) => (gItem.quizPackageId === pkgId ? { ...gItem, moduleId: nextModuleId } : gItem))
          : snap.sopGames,
      };
      if (affectedMods.length > 0) {
        nextSnap = syncCategoriesAndWeightsInSnapshot(nextSnap, affectedMods, actor);
        for (const mid of affectedMods) {
          nextSnap = reconcileModuleEnrollmentsInSnapshot({ snap: nextSnap, moduleId: mid, actor, allocateCertSeq, grandfatherCompleted: true });
        }
      }
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "UPDATE_QUIZ_PACKAGE", "quiz_packages", existing as unknown as Record<string, unknown>, updated as unknown as Record<string, unknown>, pkgId) };
      return { ok: true, data: updated, nextSnap };
    }

    case "DELETE_QUIZ_PACKAGE": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const pkgId = String(p.quizPackageId || "");
      const unlinkModId = p.unlinkFromModuleId !== undefined ? Number(p.unlinkFromModuleId) : undefined;
      const target = snap.quizPackages.find((x) => x.id === pkgId);
      if (!target) return fail("Paket evaluasi tidak ditemukan.");
      const targetLinked = (target.linkedModuleIds || []).filter((mid) => mid > 0);
      const ownsAllTargetLinked =
        targetLinked.length > 0 &&
        targetLinked.every((mid) => canManageCurriculumForModule(actor, snap, mid));
      if (
        actor.role !== "kepala_admin" &&
        target.createdBy !== actor.id &&
        !ownsAllTargetLinked
      ) {
        return fail("Anda hanya dapat menghapus atau melepas paket evaluasi milik Anda sendiri.");
      }

      if (unlinkModId !== undefined && unlinkModId > 0 && targetLinked.length > 1) {
        const remaining = targetLinked.filter((id) => id !== unlinkModId);
        return handleCurriculumAndMasterAction({
          action: "UPDATE_QUIZ_PACKAGE_MODULES",
          payload: { quizPackageId: pkgId, linkedModuleIds: remaining },
          snap,
          actor,
          passwordHashes,
          allocateCertSeq,
        });
      }

      const usedSubs = snap.assessmentSubmissions.filter((s) => s.quizPackageId === pkgId).length;
      if (usedSubs > 0) {
        return fail(
          `Paket "${target.title}" sudah memiliki ${usedSubs} riwayat pengerjaan peserta sehingga tidak dapat dihapus permanen.`
        );
      }

      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        quizPackages: snap.quizPackages.filter((x) => x.id !== pkgId),
        mcQuestions: snap.mcQuestions.filter((q) => q.quizPackageId !== pkgId),
        essayPrompts: snap.essayPrompts.filter((e) => e.quizPackageId !== pkgId),
        caseTasks: snap.caseTasks.filter((t) => t.quizPackageId !== pkgId),
        crosswordClues: snap.crosswordClues.filter((c) => c.quizPackageId !== pkgId),
        sopGames: snap.sopGames.filter((g) => g.quizPackageId !== pkgId),
        materials: snap.materials.filter((m) => String(m.quizId || "") !== pkgId),
        tieredPrograms: (snap.tieredPrograms || []).map((tp) => ({
          ...tp,
          sessions: normalizeTieredProgramSessions(
            tp.sessions.map((s) => ({
              ...s,
              quizPackageIds: (s.quizPackageIds || []).filter((id) => id !== pkgId),
            }))
          ),
        })),
      };
      nextSnap = syncCategoriesAndWeightsInSnapshot(nextSnap, target.linkedModuleIds, actor);
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "DELETE_QUIZ_PACKAGE", "quiz_packages", { id: pkgId, title: target.title }, {}, pkgId) };
      return { ok: true, nextSnap };
    }

    case "ENABLE_MODULE_CATEGORY": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const moduleId = Number(p.moduleId);
      if (!canManageCurriculumForModule(actor, snap, moduleId)) return fail("Anda hanya dapat mengatur kategori modul milik Anda sendiri.");
      const category = p.category as QuizCategory;
      if (!QUIZ_CATEGORIES.includes(category)) return fail("Kategori tidak valid.");
      const current = snap.moduleEnabledCategories[moduleId] || [];
      if (current.includes(category)) return { ok: true, nextSnap: snap };
      const nextCats = QUIZ_CATEGORIES.filter((c) => current.includes(c) || c === category);
      const nextWeights = normalizeWeightsForActiveCategories(snap.moduleWeights[moduleId], nextCats, category);
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        moduleEnabledCategories: { ...snap.moduleEnabledCategories, [moduleId]: nextCats },
        moduleWeights: { ...snap.moduleWeights, [moduleId]: nextWeights },
      };
      nextSnap = reconcileModuleEnrollmentsInSnapshot({ snap: nextSnap, moduleId, actor, allocateCertSeq, grandfatherCompleted: true });
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "ENABLE_MODULE_CATEGORY", "module_grading_weights", snap.moduleWeights[moduleId] || {}, nextWeights, String(moduleId)) };
      return { ok: true, nextSnap };
    }

    case "REMOVE_MODULE_CATEGORY": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const moduleId = Number(p.moduleId);
      if (!canManageCurriculumForModule(actor, snap, moduleId)) return fail("Anda hanya dapat mengubah kategori modul milik Anda sendiri.");
      const category = p.category as QuizCategory;
      const current = snap.moduleEnabledCategories[moduleId] || [];
      const nextCats = current.filter((c) => c !== category);
      const nextWeights = normalizeWeightsForActiveCategories(snap.moduleWeights[moduleId], nextCats);
      // Unlink packages from this module without deleting questions shared with other modules
      const removedPkgIds = new Set<string>();
      const nextPackages = snap.quizPackages
        .map((pkg) => {
          if (pkg.category !== category) return pkg;
          if (!pkg.linkedModuleIds.includes(moduleId) && pkg.moduleId !== moduleId) return pkg;
          const remaining = pkg.linkedModuleIds.filter((id) => id !== moduleId);
          if (remaining.length === 0) {
            removedPkgIds.add(pkg.id);
            return null;
          }
          return { ...pkg, linkedModuleIds: remaining, moduleId: pkg.moduleId === moduleId ? remaining[0] : pkg.moduleId };
        })
        .filter((x): x is ModuleQuizPackage => x !== null);

      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        moduleEnabledCategories: { ...snap.moduleEnabledCategories, [moduleId]: nextCats },
        moduleWeights: { ...snap.moduleWeights, [moduleId]: nextWeights },
        quizPackages: nextPackages,
        mcQuestions: snap.mcQuestions.filter((q) => !(q.moduleId === moduleId && (!q.quizPackageId || removedPkgIds.has(q.quizPackageId)))),
        essayPrompts: snap.essayPrompts.filter((e) => !(e.moduleId === moduleId && (!e.quizPackageId || removedPkgIds.has(e.quizPackageId)))),
        caseTasks: snap.caseTasks.filter((t) => !(t.moduleId === moduleId && (!t.quizPackageId || removedPkgIds.has(t.quizPackageId)))),
        crosswordClues: snap.crosswordClues.filter((c) => !(c.moduleId === moduleId && (!c.quizPackageId || removedPkgIds.has(c.quizPackageId)))),
        sopGames: snap.sopGames.filter((g) => !(g.moduleId === moduleId && (!g.quizPackageId || removedPkgIds.has(g.quizPackageId)))),
      };
      nextSnap = reconcileModuleEnrollmentsInSnapshot({ snap: nextSnap, moduleId, actor, allocateCertSeq, grandfatherCompleted: true });
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "REMOVE_MODULE_CATEGORY", "module_grading_weights", snap.moduleWeights[moduleId] || {}, nextWeights, String(moduleId)) };
      return { ok: true, nextSnap };
    }

    case "UPDATE_MODULE_WEIGHTS": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Anda tidak memiliki izin mengatur bobot penilaian.");
      const moduleId = Number(p.moduleId);
      if (!canManageCurriculumForModule(actor, snap, moduleId)) return fail("Anda hanya dapat mengatur bobot modul milik Anda sendiri.");
      const weights = (p.weights || {}) as GradingWeightsMap;
      const activeCats = snap.moduleEnabledCategories[moduleId] || QUIZ_CATEGORIES.filter((c) => Number(weights[c] || 0) > 0);
      const cleaned: GradingWeightsMap = { ...DEFAULT_ZERO_WEIGHTS };
      let total = 0;
      for (const cat of activeCats) {
        const val = Math.max(0, Number(weights[cat] ?? 0));
        if (!Number.isFinite(val)) return fail("Nilai bobot harus angka valid.");
        cleaned[cat] = Math.round(val);
        total += cleaned[cat];
      }
      if (activeCats.length > 0 && total !== 100) {
        return fail(`Total bobot kategori aktif harus tepat 100% (saat ini ${total}%).`);
      }
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        moduleWeights: { ...snap.moduleWeights, [moduleId]: cleaned },
      };
      nextSnap = reconcileModuleEnrollmentsInSnapshot({ snap: nextSnap, moduleId, actor, allocateCertSeq, grandfatherCompleted: true });
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "UPDATE_GRADING_WEIGHTS", "module_grading_weights", snap.moduleWeights[moduleId] || {}, cleaned, String(moduleId)) };
      return { ok: true, data: { message: "Bobot penilaian berhasil diperbarui." }, nextSnap };
    }

    case "SET_MODULE_WEIGHT_MODE": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const moduleId = normalizeOptionalModuleId(p.moduleId);
      const patch = (p.patch || {}) as Partial<ModuleArenaWeightConfig>;
      if (moduleId === 0) {
        const prev = snap.moduleWeightModes[0] || { ...DEFAULT_MODULE_WEIGHT_CONFIG };
        const merged: ModuleArenaWeightConfig = { ...prev, ...patch };
        return {
          ok: true,
          data: { message: "Mode pembobotan paket mandiri diperbarui." },
          nextSnap: {
            ...snap,
            moduleWeightModes: { ...snap.moduleWeightModes, [0]: merged },
          },
        };
      }
      if (!canManageCurriculumForModule(actor, snap, moduleId)) return fail("Anda hanya dapat mengubah mode bobot modul milik Anda sendiri.");
      const prev = snap.moduleWeightModes[moduleId] || { ...DEFAULT_MODULE_WEIGHT_CONFIG };
      const merged: ModuleArenaWeightConfig = { ...prev, ...patch };
      let nextWeights = snap.moduleWeights;
      if (merged.categoryMode === "auto") {
        const cats = snap.moduleEnabledCategories[moduleId] || [];
        const counts = computeModuleCategoryCounts(
          moduleId,
          snap.quizPackages,
          snap.mcQuestions,
          snap.essayPrompts,
          snap.caseTasks,
          snap.crosswordClues,
          snap.sopGames
        );
        nextWeights = { ...snap.moduleWeights, [moduleId]: computeCategoryWeightsFromCounts(counts, cats) };
      }
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        moduleWeightModes: { ...snap.moduleWeightModes, [moduleId]: merged },
        moduleWeights: nextWeights,
      };
      nextSnap = reconcileModuleEnrollmentsInSnapshot({ snap: nextSnap, moduleId, actor, allocateCertSeq, grandfatherCompleted: true });
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "SET_WEIGHT_MODE", "module_weight_modes", prev as unknown as Record<string, unknown>, merged as unknown as Record<string, unknown>, String(moduleId)) };
      return { ok: true, data: { message: "Mode pembobotan berhasil diperbarui." }, nextSnap };
    }

    /* ------------------- QUESTION BANKS ------------------- */
    case "ADD_MC_QUESTION": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const q = (p.question || {}) as Omit<MultipleChoiceQuestion, "id">;
      const quizPackageId = q.quizPackageId ? String(q.quizPackageId) : undefined;
      const moduleId = resolveQuizItemModuleId(snap, q.moduleId, quizPackageId);
      if (!canManageQuizItemScope(actor, snap, moduleId, quizPackageId)) {
        return fail("Anda hanya dapat menambah soal untuk paket evaluasi atau modul milik Anda sendiri.");
      }
      const text = sanitizePlainText(q.question, 600);
      const cleanedOptions = Array.isArray(q.options)
        ? q.options.map((o) => sanitizePlainText(o, 300)).filter((o) => o.length > 0)
        : [];
      if (!text || !Array.isArray(q.options) || cleanedOptions.length < 2 || cleanedOptions.length > 26 || cleanedOptions.length !== q.options.length) {
        return fail("Pertanyaan dan minimal 2 opsi jawaban (maks. 26 opsi, tidak boleh kosong) wajib diisi.");
      }
      const nextId = snap.mcQuestions.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
      const created: MultipleChoiceQuestion = {
        ...q,
        id: nextId,
        moduleId,
        quizPackageId,
        question: text,
        options: cleanedOptions,
        correctIndex: Math.min(cleanedOptions.length - 1, Math.max(0, Math.floor(Number(q.correctIndex || 0)))),
      };
      let nextSnap: LMSStoreSnapshot = { ...snap, mcQuestions: [...snap.mcQuestions, created] };
      if (!p.skipCategorySync && created.moduleId > 0) nextSnap = syncCategoriesAndWeightsInSnapshot(nextSnap, [created.moduleId], actor);
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "ADD_MC_QUESTION", "mc_questions", {}, { id: nextId, moduleId: created.moduleId, quizPackageId, optionCount: cleanedOptions.length }, String(nextId)) };
      return { ok: true, data: created, nextSnap };
    }
    case "UPDATE_MC_QUESTION": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const id = Number(p.questionId);
      const existing = snap.mcQuestions.find((q) => q.id === id);
      if (!existing) return fail("Soal tidak ditemukan.");
      if (!canManageQuizItemScope(actor, snap, existing.moduleId, existing.quizPackageId)) {
        return fail("Anda hanya dapat mengubah soal pada paket evaluasi atau modul milik Anda sendiri.");
      }
      const patch = (p.patch || {}) as Partial<MultipleChoiceQuestion>;
      const nextQuestion =
        patch.question !== undefined ? sanitizePlainText(patch.question, 600) : existing.question;
      if (!nextQuestion) {
        return fail("Teks pertanyaan tidak boleh kosong.");
      }
      let nextOptions = existing.options;
      if (patch.options !== undefined) {
        if (!Array.isArray(patch.options)) {
          return fail("Format opsi jawaban tidak valid.");
        }
        const cleaned = patch.options.map((o) => sanitizePlainText(o, 300));
        if (cleaned.length < 2 || cleaned.length > 26 || cleaned.some((o) => o.length === 0)) {
          return fail("Minimal 2 opsi jawaban (maks. 26 opsi) dan setiap opsi wajib diisi.");
        }
        nextOptions = cleaned;
      }
      const rawCorrect =
        patch.correctIndex !== undefined ? Math.floor(Number(patch.correctIndex)) : existing.correctIndex;
      const nextCorrect = Math.min(
        nextOptions.length - 1,
        Math.max(0, Number.isFinite(rawCorrect) ? rawCorrect : 0)
      );
      let nextWeight = existing.weight;
      if (patch.weight !== undefined) {
        const w = parseFinitePositiveWeight(patch.weight);
        if (w === null) return fail("Bobot soal harus berupa angka >= 0 yang valid.");
        nextWeight = w;
      }
      const updated: MultipleChoiceQuestion = {
        ...existing,
        question: nextQuestion,
        options: nextOptions,
        correctIndex: nextCorrect,
        weight: nextWeight,
      };
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        mcQuestions: snap.mcQuestions.map((q) => (q.id === id ? updated : q)),
      };
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(
          nextSnap,
          "UPDATE_MC_QUESTION",
          "mc_questions",
          { id, optionCount: existing.options.length, correctIndex: existing.correctIndex },
          { id, optionCount: updated.options.length, correctIndex: updated.correctIndex },
          String(id)
        ),
      };
      return { ok: true, data: updated, nextSnap };
    }
    case "DELETE_MC_QUESTION": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const id = Number(p.questionId);
      const target = snap.mcQuestions.find((q) => q.id === id);
      if (!target) return fail("Soal tidak ditemukan.");
      if (!canManageQuizItemScope(actor, snap, target.moduleId, target.quizPackageId)) {
        return fail("Anda hanya dapat menghapus soal pada paket evaluasi atau modul milik Anda sendiri.");
      }
      let nextSnap: LMSStoreSnapshot = { ...snap, mcQuestions: snap.mcQuestions.filter((q) => q.id !== id) };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "DELETE_MC_QUESTION", "mc_questions", { id }, {}, String(id)) };
      return { ok: true, nextSnap };
    }
    case "UPDATE_MC_WEIGHT": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const id = Number(p.questionId);
      const target = snap.mcQuestions.find((q) => q.id === id);
      if (!target) return fail("Soal tidak ditemukan.");
      if (!canManageQuizItemScope(actor, snap, target.moduleId, target.quizPackageId)) {
        return fail("Izin ditolak untuk paket evaluasi atau modul ini.");
      }
      const w = parseFinitePositiveWeight(p.weight);
      if (w === null) return fail("Bobot soal harus berupa angka >= 0 yang valid.");
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        mcQuestions: snap.mcQuestions.map((q) => (q.id === id ? { ...q, weight: w } : q)),
      };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "UPDATE_MC_WEIGHT", "mc_questions", {}, { id, weight: w }, String(id)) };
      return { ok: true, nextSnap };
    }
    case "EQUALIZE_MC_WEIGHTS": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const pkgId = p.quizPackageId ? String(p.quizPackageId) : undefined;
      const moduleId = resolveQuizItemModuleId(snap, p.moduleId, pkgId);
      if (!canManageQuizItemScope(actor, snap, moduleId, pkgId)) {
        return fail("Izin ditolak untuk paket evaluasi atau modul ini.");
      }
      const targets = snap.mcQuestions.filter((q) =>
        pkgId ? q.quizPackageId === pkgId : moduleId > 0 ? q.moduleId === moduleId : q.moduleId === 0 && !q.quizPackageId
      );
      if (targets.length === 0) return { ok: true, nextSnap: snap };
      const raw = p.mode === "normalize" ? targets.map((q) => Math.max(0, Number(q.weight ?? 1))) : targets.map(() => 1);
      const dist = distributeWeightsTo100(raw);
      const map = new Map(targets.map((q, idx) => [q.id, dist[idx]]));
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        mcQuestions: snap.mcQuestions.map((q) => (map.has(q.id) ? { ...q, weight: map.get(q.id)! } : q)),
      };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "EQUALIZE_MC_WEIGHTS", "mc_questions", {}, { moduleId, pkgId }, String(moduleId)) };
      return { ok: true, nextSnap };
    }

    case "ADD_ESSAY_PROMPT": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const ep = (p.prompt || {}) as Omit<EssayPrompt, "id">;
      const quizPackageId = ep.quizPackageId ? String(ep.quizPackageId) : undefined;
      const moduleId = resolveQuizItemModuleId(snap, ep.moduleId, quizPackageId);
      if (!canManageQuizItemScope(actor, snap, moduleId, quizPackageId)) {
        return fail("Anda hanya dapat menambah esai untuk paket evaluasi atau modul milik Anda sendiri.");
      }
      const nextId = snap.essayPrompts.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
      const created: EssayPrompt = {
        ...ep,
        id: nextId,
        moduleId,
        quizPackageId,
        title: sanitizePlainText(ep.title, 200),
        prompt: sanitizePlainText(ep.prompt, 2000),
        rubricKeywords: Array.isArray(ep.rubricKeywords) ? ep.rubricKeywords.map((k) => sanitizePlainText(k, 80)).filter(Boolean) : [],
      };
      let nextSnap: LMSStoreSnapshot = { ...snap, essayPrompts: [...snap.essayPrompts, created] };
      if (!p.skipCategorySync && created.moduleId > 0) nextSnap = syncCategoriesAndWeightsInSnapshot(nextSnap, [created.moduleId], actor);
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "ADD_ESSAY_PROMPT", "essay_prompts", {}, { id: nextId, title: created.title, moduleId: created.moduleId }, String(nextId)) };
      return { ok: true, data: created, nextSnap };
    }
    case "UPDATE_ESSAY_PROMPT": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const id = Number(p.id);
      const existing = snap.essayPrompts.find((e) => e.id === id);
      if (!existing) return fail("Prompt esai tidak ditemukan.");
      if (!canManageQuizItemScope(actor, snap, existing.moduleId, existing.quizPackageId)) {
        return fail("Izin ditolak untuk paket evaluasi atau modul ini.");
      }
      const patch = (p.patch || {}) as Partial<EssayPrompt>;
      const updatedPrompt: EssayPrompt = {
        ...existing,
        title: patch.title !== undefined ? sanitizePlainText(patch.title, 200) : existing.title,
        prompt: patch.prompt !== undefined ? sanitizePlainText(patch.prompt, 2000) : existing.prompt,
        rubricKeywords: Array.isArray(patch.rubricKeywords)
          ? patch.rubricKeywords.map((k) => sanitizePlainText(k, 80)).filter(Boolean)
          : existing.rubricKeywords,
      };
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        essayPrompts: snap.essayPrompts.map((e) => (e.id === id ? updatedPrompt : e)),
      };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "UPDATE_ESSAY_PROMPT", "essay_prompts", {}, { id }, String(id)) };
      return { ok: true, nextSnap };
    }
    case "DELETE_ESSAY_PROMPT": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const id = Number(p.id);
      const existing = snap.essayPrompts.find((e) => e.id === id);
      if (!existing) return fail("Prompt esai tidak ditemukan.");
      if (!canManageQuizItemScope(actor, snap, existing.moduleId, existing.quizPackageId)) {
        return fail("Izin ditolak untuk paket evaluasi atau modul ini.");
      }
      let nextSnap: LMSStoreSnapshot = { ...snap, essayPrompts: snap.essayPrompts.filter((e) => e.id !== id) };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "DELETE_ESSAY_PROMPT", "essay_prompts", { id }, {}, String(id)) };
      return { ok: true, nextSnap };
    }

    case "ADD_CASE_TASK": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const ct = (p.task || {}) as Omit<CaseStudyTask, "id">;
      const quizPackageId = ct.quizPackageId ? String(ct.quizPackageId) : undefined;
      const moduleId = resolveQuizItemModuleId(snap, ct.moduleId, quizPackageId);
      if (!canManageQuizItemScope(actor, snap, moduleId, quizPackageId)) {
        return fail("Anda hanya dapat menambah studi kasus untuk paket evaluasi atau modul milik Anda sendiri.");
      }
      const nextId = snap.caseTasks.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
      const created: CaseStudyTask = {
        ...ct,
        id: nextId,
        moduleId,
        quizPackageId,
        title: sanitizePlainText(ct.title, 200),
        scenario: sanitizePlainText(ct.scenario, 2000),
        deliverables: Array.isArray(ct.deliverables) ? ct.deliverables.map((d) => sanitizePlainText(d, 300)).filter(Boolean) : [],
      };
      let nextSnap: LMSStoreSnapshot = { ...snap, caseTasks: [...snap.caseTasks, created] };
      if (!p.skipCategorySync && created.moduleId > 0) nextSnap = syncCategoriesAndWeightsInSnapshot(nextSnap, [created.moduleId], actor);
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "ADD_CASE_TASK", "case_tasks", {}, { id: nextId, title: created.title, moduleId: created.moduleId }, String(nextId)) };
      return { ok: true, data: created, nextSnap };
    }
    case "UPDATE_CASE_TASK": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const id = Number(p.id);
      const existing = snap.caseTasks.find((t) => t.id === id);
      if (!existing) return fail("Tugas studi kasus tidak ditemukan.");
      if (!canManageQuizItemScope(actor, snap, existing.moduleId, existing.quizPackageId)) {
        return fail("Izin ditolak untuk paket evaluasi atau modul ini.");
      }
      const patch = (p.patch || {}) as Partial<CaseStudyTask>;
      const updatedTask: CaseStudyTask = {
        ...existing,
        title: patch.title !== undefined ? sanitizePlainText(patch.title, 200) : existing.title,
        scenario: patch.scenario !== undefined ? sanitizePlainText(patch.scenario, 2000) : existing.scenario,
        deliverables: Array.isArray(patch.deliverables)
          ? patch.deliverables.map((d) => sanitizePlainText(d, 300)).filter(Boolean)
          : existing.deliverables,
      };
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        caseTasks: snap.caseTasks.map((t) => (t.id === id ? updatedTask : t)),
      };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "UPDATE_CASE_TASK", "case_tasks", {}, { id }, String(id)) };
      return { ok: true, nextSnap };
    }
    case "DELETE_CASE_TASK": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const id = Number(p.id);
      const existing = snap.caseTasks.find((t) => t.id === id);
      if (!existing) return fail("Tugas studi kasus tidak ditemukan.");
      if (!canManageQuizItemScope(actor, snap, existing.moduleId, existing.quizPackageId)) {
        return fail("Izin ditolak untuk paket evaluasi atau modul ini.");
      }
      let nextSnap: LMSStoreSnapshot = { ...snap, caseTasks: snap.caseTasks.filter((t) => t.id !== id) };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "DELETE_CASE_TASK", "case_tasks", { id }, {}, String(id)) };
      return { ok: true, nextSnap };
    }

    case "ADD_CROSSWORD_CLUE": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const c = (p.clue || {}) as Omit<CrosswordClueItem, "id">;
      const quizPackageId = c.quizPackageId ? String(c.quizPackageId) : undefined;
      const moduleId = resolveQuizItemModuleId(snap, c.moduleId, quizPackageId);
      if (!canManageQuizItemScope(actor, snap, moduleId, quizPackageId)) {
        return fail("Anda hanya dapat menambah clue TTS untuk paket evaluasi atau modul milik Anda sendiri.");
      }
      const word = sanitizePlainText(c.word, 64).toUpperCase().replace(/\s+/g, "");
      if (!word) return fail("Kata jawaban TTS wajib diisi.");
      const nextId = snap.crosswordClues.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
      const created: CrosswordClueItem = {
        ...c,
        id: nextId,
        moduleId,
        quizPackageId,
        word,
        wordLength: word.length,
        clue: sanitizePlainText(c.clue, 400),
      };
      let nextSnap: LMSStoreSnapshot = { ...snap, crosswordClues: [...snap.crosswordClues, created] };
      if (!p.skipCategorySync && created.moduleId > 0) nextSnap = syncCategoriesAndWeightsInSnapshot(nextSnap, [created.moduleId], actor);
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "ADD_CROSSWORD_CLUE", "crossword_clues", {}, { id: nextId, number: created.number, moduleId: created.moduleId }, String(nextId)) };
      return { ok: true, data: created, nextSnap };
    }
    case "DELETE_CROSSWORD_CLUE": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const id = Number(p.clueId);
      const existing = snap.crosswordClues.find((c) => c.id === id);
      if (!existing) return fail("Clue TTS tidak ditemukan.");
      if (!canManageQuizItemScope(actor, snap, existing.moduleId, existing.quizPackageId)) {
        return fail("Izin ditolak untuk paket evaluasi atau modul ini.");
      }
      let nextSnap: LMSStoreSnapshot = { ...snap, crosswordClues: snap.crosswordClues.filter((c) => c.id !== id) };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "DELETE_CROSSWORD_CLUE", "crossword_clues", { id }, {}, String(id)) };
      return { ok: true, nextSnap };
    }
    case "UPDATE_CROSSWORD_WEIGHT": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const id = Number(p.clueId);
      const existing = snap.crosswordClues.find((c) => c.id === id);
      if (!existing) return fail("Clue TTS tidak ditemukan.");
      if (!canManageQuizItemScope(actor, snap, existing.moduleId, existing.quizPackageId)) {
        return fail("Izin ditolak untuk paket evaluasi atau modul ini.");
      }
      const w = parseFinitePositiveWeight(p.weight);
      if (w === null) return fail("Bobot clue TTS harus berupa angka >= 0 yang valid.");
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        crosswordClues: snap.crosswordClues.map((c) => (c.id === id ? { ...c, weight: w } : c)),
      };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "UPDATE_TTS_WEIGHT", "crossword_clues", {}, { id, weight: w }, String(id)) };
      return { ok: true, nextSnap };
    }
    case "EQUALIZE_CROSSWORD_WEIGHTS": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const pkgId = p.quizPackageId ? String(p.quizPackageId) : undefined;
      const moduleId = resolveQuizItemModuleId(snap, p.moduleId, pkgId);
      if (!canManageQuizItemScope(actor, snap, moduleId, pkgId)) {
        return fail("Izin ditolak untuk paket evaluasi atau modul ini.");
      }
      const targets = snap.crosswordClues.filter((c) =>
        pkgId ? c.quizPackageId === pkgId : moduleId > 0 ? c.moduleId === moduleId : c.moduleId === 0 && !c.quizPackageId
      );
      if (targets.length === 0) return { ok: true, nextSnap: snap };
      const raw = p.mode === "normalize" ? targets.map((c) => Math.max(0, Number(c.weight ?? 1))) : targets.map(() => 1);
      const dist = distributeWeightsTo100(raw);
      const map = new Map(targets.map((c, idx) => [c.id, dist[idx]]));
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        crosswordClues: snap.crosswordClues.map((c) => (map.has(c.id) ? { ...c, weight: map.get(c.id)! } : c)),
      };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "EQUALIZE_TTS_WEIGHTS", "crossword_clues", {}, { moduleId, pkgId }, String(moduleId)) };
      return { ok: true, nextSnap };
    }
    case "CLONE_CROSSWORD_CLUES": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const targetPkgId = p.targetQuizPackageId ? String(p.targetQuizPackageId) : undefined;
      const targetModuleId = resolveQuizItemModuleId(snap, p.targetModuleId, targetPkgId);
      if (!canManageQuizItemScope(actor, snap, targetModuleId, targetPkgId)) {
        return fail("Izin ditolak untuk paket evaluasi atau modul tujuan.");
      }
      const sourceModuleId = p.sourceModuleId !== undefined ? Number(p.sourceModuleId) : undefined;
      const src = snap.crosswordClues.filter((c) => (sourceModuleId !== undefined ? c.moduleId === sourceModuleId : true));
      const baseMax = snap.crosswordClues.reduce((mx, x) => Math.max(mx, x.id), 0);
      const cloned: CrosswordClueItem[] = src.slice(0, 12).map((c, idx) => ({
        ...c,
        id: baseMax + idx + 1,
        moduleId: targetModuleId,
        quizPackageId: targetPkgId,
      }));
      let nextSnap: LMSStoreSnapshot = { ...snap, crosswordClues: [...snap.crosswordClues, ...cloned] };
      if (!p.skipCategorySync && targetModuleId > 0) nextSnap = syncCategoriesAndWeightsInSnapshot(nextSnap, [targetModuleId], actor);
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "CLONE_TTS_CLUES", "crossword_clues", {}, { targetModuleId, count: cloned.length }, String(targetModuleId)) };
      return { ok: true, data: cloned.length, nextSnap };
    }

    case "CREATE_SOP_GAME": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const g = (p.game || {}) as Omit<SopGameChallenge, "id">;
      const quizPackageId = g.quizPackageId ? String(g.quizPackageId) : undefined;
      const moduleId = resolveQuizItemModuleId(snap, g.moduleId, quizPackageId);
      if (!canManageQuizItemScope(actor, snap, moduleId, quizPackageId)) {
        return fail("Anda hanya dapat membuat SOP Game untuk paket evaluasi atau modul milik Anda sendiri.");
      }
      const nextId = snap.sopGames.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
      const created: SopGameChallenge = {
        ...g,
        id: nextId,
        moduleId,
        quizPackageId,
        title: sanitizePlainText(g.title, 200),
        description: sanitizePlainText(g.description, 800),
        orderedSteps: Array.isArray(g.orderedSteps) ? g.orderedSteps.map((s) => sanitizePlainText(s, 400)).filter(Boolean) : [],
      };
      let nextSnap: LMSStoreSnapshot = { ...snap, sopGames: [...snap.sopGames, created] };
      if (!p.skipCategorySync && created.moduleId > 0) nextSnap = syncCategoriesAndWeightsInSnapshot(nextSnap, [created.moduleId], actor);
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "CREATE_SOP_GAME", "sop_games", {}, { id: nextId, title: created.title, moduleId: created.moduleId }, String(nextId)) };
      return { ok: true, data: created, nextSnap };
    }
    case "CLONE_SOP_GAME": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const targetPkgId = p.targetQuizPackageId ? String(p.targetQuizPackageId) : undefined;
      const targetModuleId = resolveQuizItemModuleId(snap, p.targetModuleId, targetPkgId);
      if (!canManageQuizItemScope(actor, snap, targetModuleId, targetPkgId)) {
        return fail("Izin ditolak untuk paket evaluasi atau modul tujuan.");
      }
      const sourceId = p.sourceGameId !== undefined ? Number(p.sourceGameId) : undefined;
      const src = (sourceId !== undefined ? snap.sopGames.find((g) => g.id === sourceId) : snap.sopGames[0]) || null;
      if (!src) return { ok: true, data: null, nextSnap: snap };
      const nextId = snap.sopGames.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
      const created: SopGameChallenge = {
        ...src,
        id: nextId,
        moduleId: targetModuleId,
        quizPackageId: targetPkgId,
      };
      let nextSnap: LMSStoreSnapshot = { ...snap, sopGames: [...snap.sopGames, created] };
      if (!p.skipCategorySync && targetModuleId > 0) nextSnap = syncCategoriesAndWeightsInSnapshot(nextSnap, [targetModuleId], actor);
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "CLONE_SOP_GAME", "sop_games", {}, { id: nextId, targetModuleId }, String(nextId)) };
      return { ok: true, data: created, nextSnap };
    }
    case "UPDATE_SOP_STEP_WEIGHT": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const gameId = Number(p.gameId);
      const existing = snap.sopGames.find((g) => g.id === gameId);
      if (!existing) return fail("SOP Game tidak ditemukan.");
      if (!canManageQuizItemScope(actor, snap, existing.moduleId, existing.quizPackageId)) {
        return fail("Izin ditolak untuk paket evaluasi atau modul ini.");
      }
      const stepIndex = Number(p.stepIndex);
      const weight = parseFinitePositiveWeight(p.weight);
      if (weight === null) return fail("Bobot langkah SOP harus berupa angka >= 0 yang valid.");
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        sopGames: snap.sopGames.map((g) => {
          if (g.id !== gameId) return g;
          const base = g.stepWeights?.length === g.orderedSteps.length
            ? [...g.stepWeights]
            : distributeWeightsTo100(g.orderedSteps.map(() => 1));
          if (stepIndex >= 0 && stepIndex < base.length) base[stepIndex] = weight;
          return { ...g, stepWeights: base };
        }),
      };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "UPDATE_SOP_WEIGHT", "sop_games", {}, { gameId, stepIndex, weight }, String(gameId)) };
      return { ok: true, nextSnap };
    }
    case "ADD_SOP_STEP": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const gameId = Number(p.gameId);
      const stepText = sanitizePlainText(p.stepText, 400);
      if (!stepText) return fail("Teks langkah SOP wajib diisi.");
      let nextSnap = { ...snap };
      const existing = nextSnap.sopGames.find((g) => g.id === gameId);
      if (!existing && (p.targetModuleId !== undefined || p.quizPackageId !== undefined)) {
        const quizPackageId = p.quizPackageId ? String(p.quizPackageId) : undefined;
        const targetModId = resolveQuizItemModuleId(snap, p.targetModuleId, quizPackageId);
        if (!canManageQuizItemScope(actor, snap, targetModId, quizPackageId)) {
          return fail("Izin ditolak untuk paket evaluasi atau modul ini.");
        }
        const nextId = nextSnap.sopGames.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
        const created: SopGameChallenge = {
          id: nextId,
          moduleId: targetModId,
          quizPackageId,
          title: "Urutan SOP Standar",
          description: "Susun tahapan prosedur secara tepat.",
          orderedSteps: [stepText],
          stepWeights: [100],
        };
        nextSnap = { ...nextSnap, sopGames: [...nextSnap.sopGames, created] };
      } else if (existing) {
        if (!canManageQuizItemScope(actor, snap, existing.moduleId, existing.quizPackageId)) {
          return fail("Izin ditolak untuk paket evaluasi atau modul ini.");
        }
        const steps = [...existing.orderedSteps, stepText];
        const weights = distributeWeightsTo100(steps.map(() => 1));
        nextSnap = {
          ...nextSnap,
          sopGames: nextSnap.sopGames.map((g) =>
            g.id === gameId ? { ...g, orderedSteps: steps, stepWeights: weights } : g
          ),
        };
      } else {
        return fail("SOP Game tidak ditemukan.");
      }
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "ADD_SOP_STEP", "sop_games", {}, { gameId, stepText }, String(gameId)) };
      return { ok: true, nextSnap };
    }
    case "DELETE_SOP_STEP": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const gameId = Number(p.gameId);
      const existing = snap.sopGames.find((g) => g.id === gameId);
      if (!existing) return fail("SOP Game tidak ditemukan.");
      if (!canManageQuizItemScope(actor, snap, existing.moduleId, existing.quizPackageId)) {
        return fail("Izin ditolak untuk paket evaluasi atau modul ini.");
      }
      const stepIndex = Number(p.stepIndex);
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        sopGames: snap.sopGames.map((g) => {
          if (g.id !== gameId) return g;
          const steps = g.orderedSteps.filter((_, i) => i !== stepIndex);
          const weights = distributeWeightsTo100(steps.map(() => 1));
          return { ...g, orderedSteps: steps, stepWeights: weights };
        }),
      };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "DELETE_SOP_STEP", "sop_games", {}, { gameId, stepIndex }, String(gameId)) };
      return { ok: true, nextSnap };
    }
    case "EQUALIZE_SOP_WEIGHTS": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const gameId = Number(p.gameId);
      const existing = snap.sopGames.find((g) => g.id === gameId);
      if (!existing) return fail("SOP Game tidak ditemukan.");
      if (!canManageQuizItemScope(actor, snap, existing.moduleId, existing.quizPackageId)) {
        return fail("Izin ditolak untuk paket evaluasi atau modul ini.");
      }
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        sopGames: snap.sopGames.map((g) => {
          if (g.id !== gameId || g.orderedSteps.length === 0) return g;
          const raw = p.mode === "normalize" && g.stepWeights?.length === g.orderedSteps.length
            ? g.stepWeights.map((w) => Math.max(0, Number(w || 1)))
            : g.orderedSteps.map(() => 1);
          return { ...g, stepWeights: distributeWeightsTo100(raw) };
        }),
      };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "EQUALIZE_SOP_WEIGHTS", "sop_games", {}, { gameId }, String(gameId)) };
      return { ok: true, nextSnap };
    }

    default:
      return null;
  }
}

