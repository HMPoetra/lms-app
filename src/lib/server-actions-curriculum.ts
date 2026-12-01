import {
  ApprovalStatus,
  CaseStudyTask,
  CrosswordClueItem,
  EssayPrompt,
  GradingWeightsMap,
  LMSStoreSnapshot,
  MasterTrainingName,
  ModuleArenaWeightConfig,
  ModuleItem,
  ModuleMaterial,
  ModuleQuizPackage,
  MultipleChoiceQuestion,
  QuizCategory,
  SopGameChallenge,
  TieredProgramSession,
  TieredSchoolProgram,
  TrainingMethod,
  UserAccount,
  UserRole,
} from "./lms-types";
import { hasPermission } from "./lms-rbac";
import {
  computeCategoryWeightsFromCounts,
  computeModuleCategoryCounts,
  DEFAULT_MODULE_WEIGHT_CONFIG,
  DEFAULT_ZERO_WEIGHTS,
  distributeWeightsTo100,
  formatDateTimeNow,
  normalizeTieredProgramSessions,
  normalizeWeightsForActiveCategories,
  QUIZ_CATEGORIES,
} from "./lms-engine";
import {
  ALLOWED_USER_ROLES,
  sanitizePlainText,
  validateApprovalStatus,
  validateEmail,
  validateModuleInput,
  validateProfileUpdateInput,
  validateSafeUrl,
} from "./lms-validation";
import { hashPasswordScrypt } from "./server-security";
import {
  appendAuditInSnapshot,
  reconcileModuleEnrollmentsInSnapshot,
  ServerActionOutcome,
  syncCategoriesAndWeightsInSnapshot,
} from "./server-reconcile";

export type { ServerActionOutcome };

function fail(error: string): ServerActionOutcome {
  return { ok: false, error };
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
      if (!placementName || !region) return fail("Nama lokasi dan wilayah wajib diisi.");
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
      if (!existing) return fail("Lokasi tidak ditemukan.");
      const patch = (p.patch || {}) as Record<string, unknown>;
      const placementName = patch.placementName !== undefined ? sanitizePlainText(patch.placementName, 160) : existing.placementName;
      const region = patch.region !== undefined ? sanitizePlainText(patch.region, 120) : existing.region;
      if (!placementName || !region) return fail("Nama lokasi dan wilayah wajib diisi.");
      const updated = { ...existing, placementName, region, isActive: patch.isActive !== undefined ? Boolean(patch.isActive) : existing.isActive };
      let nextSnap: LMSStoreSnapshot = { ...snap, placements: snap.placements.map((x) => (x.id === id ? updated : x)) };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "UPDATE_MASTER_PLACEMENT", "master_placements", existing, updated, String(id)) };
      return { ok: true, data: updated, nextSnap };
    }
    case "TOGGLE_PLACEMENT_STATUS": {
      if (!hasPermission(actor.role, "manage_master_data")) return fail("Izin ditolak.");
      const id = Number(p.id);
      const existing = snap.placements.find((x) => x.id === id);
      if (!existing) return fail("Lokasi tidak ditemukan.");
      const updated = { ...existing, isActive: !existing.isActive };
      let nextSnap: LMSStoreSnapshot = { ...snap, placements: snap.placements.map((x) => (x.id === id ? updated : x)) };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "TOGGLE_MASTER_PLACEMENT", "master_placements", existing, updated, String(id)) };
      return { ok: true, data: updated, nextSnap };
    }

    case "ADD_POSITION": {
      if (!hasPermission(actor.role, "manage_master_data")) return fail("Izin ditolak.");
      const positionName = sanitizePlainText(p.name, 160);
      const department = sanitizePlainText(p.department, 120);
      if (!positionName || !department) return fail("Nama jabatan dan departemen wajib diisi.");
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
      if (!positionName || !department) return fail("Nama jabatan dan departemen wajib diisi.");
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

    /* ------------------- USERS & PROFILE ------------------- */
    case "UPDATE_OWN_PROFILE": {
      const validated = validateProfileUpdateInput(p);
      if (!validated.ok || !validated.data) return fail(validated.error || "Data profil tidak valid.");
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
            gender: (p.gender as UserAccount["gender"]) || u.gender,
          }
          : u
      );
      const nextEnrollments = snap.enrollments.map((enr) =>
        enr.traineeId === actor.id
          ? {
            ...enr,
            fullName: validated.data!.fullName,
            phoneNumber: validated.data!.phoneNumber,
            gender: (p.gender as UserAccount["gender"]) || enr.gender,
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
          { id: actor.id, fullName: actor.fullName },
          { id: actor.id, fullName: validated.data.fullName, passwordChanged: Boolean(validated.data.password) },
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
      const emailCheck = validateEmail(u.email);
      if (!emailCheck.ok || !emailCheck.data) return fail(emailCheck.error || "Email wajib valid.");
      if (snap.users.some((x) => x.email.toLowerCase() === emailCheck.data)) {
        return fail(`Email "${emailCheck.data}" sudah terdaftar.`);
      }
      const fullName = sanitizePlainText(u.fullName, 160);
      if (fullName.length < 2) return fail("Nama lengkap minimal 2 karakter.");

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
        const emailCheck = validateEmail(row.email);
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
      const created: ModuleMaterial = {
        ...m,
        id: nextId,
        moduleId: mod.id,
        materialTitle: title,
        contentUrl: cleanUrl,
        description: m.description ? sanitizePlainText(m.description, 800) : undefined,
        sequenceOrder: Math.max(1, Number(m.sequenceOrder || 1)),
        estimatedMinutes: Math.max(1, Number(m.estimatedMinutes || 30)),
      };
      const nextMaterials = [...snap.materials, created];
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        materials: nextMaterials,
        modules: snap.modules.map((x) =>
          x.id === mod.id
            ? { ...x, totalMaterials: nextMaterials.filter((mm) => mm.moduleId === mod.id).length }
            : x
        ),
      };
      nextSnap = reconcileModuleEnrollmentsInSnapshot({ snap: nextSnap, moduleId: mod.id, actor, allocateCertSeq, grandfatherCompleted: true });
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "ADD_MATERIAL", "module_materials", {}, created as unknown as Record<string, unknown>, String(nextId)) };
      return { ok: true, data: created, nextSnap };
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
      const created: ModuleMaterial = {
        id: nextId,
        moduleId,
        materialTitle: title,
        contentType: "Quiz",
        contentUrl: `/quiz/${encodeURIComponent(quizId)}?moduleId=${moduleId}`,
        sequenceOrder: Math.max(1, Number(q.sequenceOrder || 1)),
        estimatedMinutes: Math.max(5, Number(q.durationMinutes || 25)),
        isMandatory: true,
        quizId,
        quizLockType: (q.quizLockType as ModuleMaterial["quizLockType"]) || "none",
        quizIsManuallyUnlocked: Boolean(q.quizIsManuallyUnlocked),
        requiredMaterialTitle: q.requiredMaterialTitle ? sanitizePlainText(q.requiredMaterialTitle, 200) : undefined,
        zoomMeetingTitle: q.zoomMeetingTitle ? sanitizePlainText(q.zoomMeetingTitle, 200) : undefined,
      };
      const nextMats = [...snap.materials, created];
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        materials: nextMats,
        modules: snap.modules.map((m) =>
          m.id === moduleId ? { ...m, totalMaterials: nextMats.filter((x) => x.moduleId === moduleId).length } : m
        ),
      };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "INSERT_QUIZ_MATERIAL", "module_materials", {}, created as unknown as Record<string, unknown>, String(nextId)) };
      return { ok: true, data: created, nextSnap };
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
      const created: ModuleMaterial = {
        id: nextId,
        moduleId,
        materialTitle: title,
        contentType: "Exam",
        contentUrl: `/quiz/${encodeURIComponent(examId)}?moduleId=${moduleId}`,
        sequenceOrder: maxSeq + 1,
        estimatedMinutes: Math.max(10, Number(e.durationMinutes || 60)),
        isMandatory: true,
        isExam: true,
        quizId: examId,
        passingGrade: examKkm,
        requiresAllPriorCompleted: e.requiresAllPriorCompleted !== false,
        examGatingMode: (e.examGatingMode as ModuleMaterial["examGatingMode"]) || (e.requiresAllPriorCompleted === false ? "none" : "all"),
        requiredCheckpointOrder: e.requiredCheckpointOrder ? Number(e.requiredCheckpointOrder) : undefined,
        requiredCheckpointTitle: e.requiredCheckpointTitle ? sanitizePlainText(e.requiredCheckpointTitle, 200) : undefined,
      };
      const nextMats = [...snap.materials, created];
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        materials: nextMats,
        modules: snap.modules.map((m) =>
          m.id === moduleId ? { ...m, totalMaterials: nextMats.filter((x) => x.moduleId === moduleId).length } : m
        ),
      };
      nextSnap = reconcileModuleEnrollmentsInSnapshot({ snap: nextSnap, moduleId, actor, allocateCertSeq, grandfatherCompleted: true });
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "INSERT_EXAM_MATERIAL", "module_materials", {}, created as unknown as Record<string, unknown>, String(nextId)) };
      return { ok: true, data: created, nextSnap };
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
      if (!title || !code) return fail("Kode dan judul program sekolah berjenjang wajib diisi.");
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
        return fail("Anda hanya dapat mengedit program sekolah berjenjang milik Anda sendiri.");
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
      if (!title || !QUIZ_CATEGORIES.includes(category) || linkedModuleIds.length === 0) {
        return fail("Judul, kategori evaluasi, dan minimal 1 modul terkait wajib diisi.");
      }
      if (!linkedModuleIds.every((mid) => canManageCurriculumForModule(actor, snap, mid))) {
        return fail("Anda hanya dapat membuat paket evaluasi untuk modul milik Anda sendiri.");
      }
      const requestedId =
        typeof p.id === "string" && /^qpkg-[A-Za-z0-9_-]{4,64}$/.test(p.id)
          ? p.id
          : "";
      const pkgId =
        requestedId && !snap.quizPackages.some((x) => x.id === requestedId)
          ? requestedId
          : `qpkg-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const created: ModuleQuizPackage = {
        id: pkgId,
        moduleId: linkedModuleIds[0],
        linkedModuleIds,
        category,
        title,
        description: p.description ? sanitizePlainText(p.description, 800) : undefined,
        instructions: p.instructions ? sanitizePlainText(p.instructions, 800) : undefined,
        estimatedMinutes: Math.min(300, Math.max(5, Number(p.estimatedMinutes || 25))),
        passingGrade: Math.min(100, Math.max(40, Number(p.passingGrade || 75))),
        attemptLimit: Math.max(0, Math.floor(Number(p.attemptLimit || 0))),
        createdBy: actor.id,
        createdAt: formatDateTimeNow().slice(0, 10),
      };
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        quizPackages: [...snap.quizPackages, created],
      };
      nextSnap = syncCategoriesAndWeightsInSnapshot(nextSnap, linkedModuleIds, actor, {
        auditReason: `Paket evaluasi "${title}" dibuat`,
      });
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "CREATE_QUIZ_PACKAGE", "quiz_packages", {}, created as unknown as Record<string, unknown>, created.id) };
      return { ok: true, data: created, nextSnap };
    }

    case "UPDATE_QUIZ_PACKAGE_MODULES": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const pkgId = String(p.quizPackageId || "");
      const existing = snap.quizPackages.find((x) => x.id === pkgId);
      if (!existing) return fail("Paket quiz tidak ditemukan.");
      const linked = Array.isArray(p.linkedModuleIds)
        ? Array.from(new Set(p.linkedModuleIds.map(Number).filter((x) => Number.isInteger(x) && x > 0)))
        : existing.linkedModuleIds;
      if (linked.length === 0) return fail("Minimal harus terhubung ke 1 modul.");
      if (
        actor.role !== "kepala_admin" &&
        existing.createdBy !== actor.id &&
        !linked.every((mid) => canManageCurriculumForModule(actor, snap, mid))
      ) {
        return fail("Anda tidak berwenang mengubah paket evaluasi modul lain.");
      }
      const meta = (p.metaPatch || {}) as Partial<ModuleQuizPackage>;
      const updated: ModuleQuizPackage = {
        ...existing,
        linkedModuleIds: linked,
        moduleId: linked.includes(existing.moduleId) ? existing.moduleId : linked[0],
        title: meta.title !== undefined ? sanitizePlainText(meta.title, 200) : existing.title,
        description: meta.description !== undefined ? sanitizePlainText(meta.description, 800) : existing.description,
        instructions: meta.instructions !== undefined ? sanitizePlainText(meta.instructions, 800) : existing.instructions,
        estimatedMinutes: meta.estimatedMinutes !== undefined ? Math.min(300, Math.max(5, Number(meta.estimatedMinutes))) : existing.estimatedMinutes,
        passingGrade: meta.passingGrade !== undefined ? Math.min(100, Math.max(40, Number(meta.passingGrade))) : existing.passingGrade,
        attemptLimit: meta.attemptLimit !== undefined ? Math.max(0, Math.floor(Number(meta.attemptLimit))) : existing.attemptLimit,
      };
      const affectedMods = Array.from(new Set([...existing.linkedModuleIds, ...linked]));
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        quizPackages: snap.quizPackages.map((x) => (x.id === pkgId ? updated : x)),
      };
      nextSnap = syncCategoriesAndWeightsInSnapshot(nextSnap, affectedMods, actor);
      for (const mid of affectedMods) {
        nextSnap = reconcileModuleEnrollmentsInSnapshot({ snap: nextSnap, moduleId: mid, actor, allocateCertSeq, grandfatherCompleted: true });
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
      if (
        actor.role !== "kepala_admin" &&
        target.createdBy !== actor.id &&
        !target.linkedModuleIds.every((mid) => canManageCurriculumForModule(actor, snap, mid))
      ) {
        return fail("Anda hanya dapat menghapus atau melepas paket evaluasi milik Anda sendiri.");
      }

      if (unlinkModId !== undefined && target.linkedModuleIds.length > 1) {
        const remaining = target.linkedModuleIds.filter((id) => id !== unlinkModId);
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
      const moduleId = Number(p.moduleId);
      if (!canManageCurriculumForModule(actor, snap, moduleId)) return fail("Anda hanya dapat mengubah mode bobot modul milik Anda sendiri.");
      const patch = (p.patch || {}) as Partial<ModuleArenaWeightConfig>;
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
      const moduleId = Number(q.moduleId);
      if (!canManageCurriculumForModule(actor, snap, moduleId)) {
        return fail("Anda hanya dapat menambah soal untuk modul milik Anda sendiri.");
      }
      const text = sanitizePlainText(q.question, 600);
      if (!text || !Array.isArray(q.options) || q.options.length !== 5) {
        return fail("Pertanyaan dan 5 opsi jawaban (A-E) wajib diisi.");
      }
      const nextId = snap.mcQuestions.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
      const created: MultipleChoiceQuestion = {
        ...q,
        id: nextId,
        moduleId,
        question: text,
        options: q.options.map((o) => sanitizePlainText(o, 300)) as [string, string, string, string, string],
        correctIndex: Math.min(4, Math.max(0, Number(q.correctIndex || 0))),
      };
      let nextSnap: LMSStoreSnapshot = { ...snap, mcQuestions: [...snap.mcQuestions, created] };
      if (!p.skipCategorySync) nextSnap = syncCategoriesAndWeightsInSnapshot(nextSnap, [created.moduleId], actor);
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "ADD_MC_QUESTION", "mc_questions", {}, { id: nextId, moduleId: created.moduleId }, String(nextId)) };
      return { ok: true, data: created, nextSnap };
    }
    case "DELETE_MC_QUESTION": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const id = Number(p.questionId);
      const target = snap.mcQuestions.find((q) => q.id === id);
      if (!target) return fail("Soal tidak ditemukan.");
      if (!canManageCurriculumForModule(actor, snap, target.moduleId)) {
        return fail("Anda hanya dapat menghapus soal modul milik Anda sendiri.");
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
      if (!canManageCurriculumForModule(actor, snap, target.moduleId)) {
        return fail("Izin ditolak untuk modul ini.");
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
      const moduleId = Number(p.moduleId);
      if (!canManageCurriculumForModule(actor, snap, moduleId)) {
        return fail("Izin ditolak untuk modul ini.");
      }
      const pkgId = p.quizPackageId ? String(p.quizPackageId) : undefined;
      const targets = snap.mcQuestions.filter((q) =>
        pkgId ? q.quizPackageId === pkgId : q.moduleId === moduleId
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
      const moduleId = Number(ep.moduleId);
      if (!canManageCurriculumForModule(actor, snap, moduleId)) {
        return fail("Anda hanya dapat menambah esai untuk modul milik Anda sendiri.");
      }
      const nextId = snap.essayPrompts.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
      const created: EssayPrompt = {
        ...ep,
        id: nextId,
        moduleId,
        title: sanitizePlainText(ep.title, 200),
        prompt: sanitizePlainText(ep.prompt, 2000),
        rubricKeywords: Array.isArray(ep.rubricKeywords) ? ep.rubricKeywords.map((k) => sanitizePlainText(k, 80)).filter(Boolean) : [],
      };
      let nextSnap: LMSStoreSnapshot = { ...snap, essayPrompts: [...snap.essayPrompts, created] };
      if (!p.skipCategorySync) nextSnap = syncCategoriesAndWeightsInSnapshot(nextSnap, [created.moduleId], actor);
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "ADD_ESSAY_PROMPT", "essay_prompts", {}, { id: nextId, title: created.title }, String(nextId)) };
      return { ok: true, data: created, nextSnap };
    }
    case "UPDATE_ESSAY_PROMPT": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const id = Number(p.id);
      const existing = snap.essayPrompts.find((e) => e.id === id);
      if (!existing) return fail("Prompt esai tidak ditemukan.");
      if (!canManageCurriculumForModule(actor, snap, existing.moduleId)) {
        return fail("Izin ditolak untuk modul ini.");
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
      if (!canManageCurriculumForModule(actor, snap, existing.moduleId)) {
        return fail("Izin ditolak untuk modul ini.");
      }
      let nextSnap: LMSStoreSnapshot = { ...snap, essayPrompts: snap.essayPrompts.filter((e) => e.id !== id) };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "DELETE_ESSAY_PROMPT", "essay_prompts", { id }, {}, String(id)) };
      return { ok: true, nextSnap };
    }

    case "ADD_CASE_TASK": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const ct = (p.task || {}) as Omit<CaseStudyTask, "id">;
      const moduleId = Number(ct.moduleId);
      if (!canManageCurriculumForModule(actor, snap, moduleId)) {
        return fail("Anda hanya dapat menambah studi kasus untuk modul milik Anda sendiri.");
      }
      const nextId = snap.caseTasks.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
      const created: CaseStudyTask = {
        ...ct,
        id: nextId,
        moduleId,
        title: sanitizePlainText(ct.title, 200),
        scenario: sanitizePlainText(ct.scenario, 2000),
        deliverables: Array.isArray(ct.deliverables) ? ct.deliverables.map((d) => sanitizePlainText(d, 300)).filter(Boolean) : [],
      };
      let nextSnap: LMSStoreSnapshot = { ...snap, caseTasks: [...snap.caseTasks, created] };
      if (!p.skipCategorySync) nextSnap = syncCategoriesAndWeightsInSnapshot(nextSnap, [created.moduleId], actor);
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "ADD_CASE_TASK", "case_tasks", {}, { id: nextId, title: created.title }, String(nextId)) };
      return { ok: true, data: created, nextSnap };
    }
    case "UPDATE_CASE_TASK": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const id = Number(p.id);
      const existing = snap.caseTasks.find((t) => t.id === id);
      if (!existing) return fail("Tugas studi kasus tidak ditemukan.");
      if (!canManageCurriculumForModule(actor, snap, existing.moduleId)) {
        return fail("Izin ditolak untuk modul ini.");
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
      if (!canManageCurriculumForModule(actor, snap, existing.moduleId)) {
        return fail("Izin ditolak untuk modul ini.");
      }
      let nextSnap: LMSStoreSnapshot = { ...snap, caseTasks: snap.caseTasks.filter((t) => t.id !== id) };
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "DELETE_CASE_TASK", "case_tasks", { id }, {}, String(id)) };
      return { ok: true, nextSnap };
    }

    case "ADD_CROSSWORD_CLUE": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const c = (p.clue || {}) as Omit<CrosswordClueItem, "id">;
      const moduleId = Number(c.moduleId);
      if (!canManageCurriculumForModule(actor, snap, moduleId)) {
        return fail("Anda hanya dapat menambah clue TTS untuk modul milik Anda sendiri.");
      }
      const word = sanitizePlainText(c.word, 64).toUpperCase().replace(/\s+/g, "");
      if (!word) return fail("Kata jawaban TTS wajib diisi.");
      const nextId = snap.crosswordClues.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
      const created: CrosswordClueItem = {
        ...c,
        id: nextId,
        moduleId,
        word,
        wordLength: word.length,
        clue: sanitizePlainText(c.clue, 400),
      };
      let nextSnap: LMSStoreSnapshot = { ...snap, crosswordClues: [...snap.crosswordClues, created] };
      if (!p.skipCategorySync) nextSnap = syncCategoriesAndWeightsInSnapshot(nextSnap, [created.moduleId], actor);
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "ADD_CROSSWORD_CLUE", "crossword_clues", {}, { id: nextId, number: created.number }, String(nextId)) };
      return { ok: true, data: created, nextSnap };
    }
    case "DELETE_CROSSWORD_CLUE": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const id = Number(p.clueId);
      const existing = snap.crosswordClues.find((c) => c.id === id);
      if (!existing) return fail("Clue TTS tidak ditemukan.");
      if (!canManageCurriculumForModule(actor, snap, existing.moduleId)) {
        return fail("Izin ditolak untuk modul ini.");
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
      if (!canManageCurriculumForModule(actor, snap, existing.moduleId)) {
        return fail("Izin ditolak untuk modul ini.");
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
      const moduleId = Number(p.moduleId);
      if (!canManageCurriculumForModule(actor, snap, moduleId)) {
        return fail("Izin ditolak untuk modul ini.");
      }
      const pkgId = p.quizPackageId ? String(p.quizPackageId) : undefined;
      const targets = snap.crosswordClues.filter((c) =>
        pkgId ? c.quizPackageId === pkgId : c.moduleId === moduleId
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
      const targetModuleId = Number(p.targetModuleId);
      if (!canManageCurriculumForModule(actor, snap, targetModuleId)) {
        return fail("Izin ditolak untuk modul tujuan.");
      }
      const sourceModuleId = p.sourceModuleId !== undefined ? Number(p.sourceModuleId) : undefined;
      const targetPkgId = p.targetQuizPackageId ? String(p.targetQuizPackageId) : undefined;
      const src = snap.crosswordClues.filter((c) => (sourceModuleId !== undefined ? c.moduleId === sourceModuleId : true));
      const baseMax = snap.crosswordClues.reduce((mx, x) => Math.max(mx, x.id), 0);
      const cloned: CrosswordClueItem[] = src.slice(0, 12).map((c, idx) => ({
        ...c,
        id: baseMax + idx + 1,
        moduleId: targetModuleId,
        quizPackageId: targetPkgId,
      }));
      let nextSnap: LMSStoreSnapshot = { ...snap, crosswordClues: [...snap.crosswordClues, ...cloned] };
      if (!p.skipCategorySync) nextSnap = syncCategoriesAndWeightsInSnapshot(nextSnap, [targetModuleId], actor);
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "CLONE_TTS_CLUES", "crossword_clues", {}, { targetModuleId, count: cloned.length }, String(targetModuleId)) };
      return { ok: true, data: cloned.length, nextSnap };
    }

    case "CREATE_SOP_GAME": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const g = (p.game || {}) as Omit<SopGameChallenge, "id">;
      const moduleId = Number(g.moduleId);
      if (!canManageCurriculumForModule(actor, snap, moduleId)) {
        return fail("Anda hanya dapat membuat SOP Game untuk modul milik Anda sendiri.");
      }
      const nextId = snap.sopGames.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
      const created: SopGameChallenge = {
        ...g,
        id: nextId,
        moduleId,
        title: sanitizePlainText(g.title, 200),
        description: sanitizePlainText(g.description, 800),
        orderedSteps: Array.isArray(g.orderedSteps) ? g.orderedSteps.map((s) => sanitizePlainText(s, 400)).filter(Boolean) : [],
      };
      let nextSnap: LMSStoreSnapshot = { ...snap, sopGames: [...snap.sopGames, created] };
      if (!p.skipCategorySync) nextSnap = syncCategoriesAndWeightsInSnapshot(nextSnap, [created.moduleId], actor);
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "CREATE_SOP_GAME", "sop_games", {}, { id: nextId, title: created.title }, String(nextId)) };
      return { ok: true, data: created, nextSnap };
    }
    case "CLONE_SOP_GAME": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const targetModuleId = Number(p.targetModuleId);
      if (!canManageCurriculumForModule(actor, snap, targetModuleId)) {
        return fail("Izin ditolak untuk modul tujuan.");
      }
      const sourceId = p.sourceGameId !== undefined ? Number(p.sourceGameId) : undefined;
      const targetPkgId = p.targetQuizPackageId ? String(p.targetQuizPackageId) : undefined;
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
      if (!p.skipCategorySync) nextSnap = syncCategoriesAndWeightsInSnapshot(nextSnap, [targetModuleId], actor);
      nextSnap = { ...nextSnap, auditLogs: audit(nextSnap, "CLONE_SOP_GAME", "sop_games", {}, { id: nextId, targetModuleId }, String(nextId)) };
      return { ok: true, data: created, nextSnap };
    }
    case "UPDATE_SOP_STEP_WEIGHT": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const gameId = Number(p.gameId);
      const existing = snap.sopGames.find((g) => g.id === gameId);
      if (!existing) return fail("SOP Game tidak ditemukan.");
      if (!canManageCurriculumForModule(actor, snap, existing.moduleId)) {
        return fail("Izin ditolak untuk modul ini.");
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
      if (!existing && p.targetModuleId !== undefined) {
        const targetModId = Number(p.targetModuleId);
        if (!canManageCurriculumForModule(actor, snap, targetModId)) {
          return fail("Izin ditolak untuk modul ini.");
        }
        const nextId = nextSnap.sopGames.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
        const created: SopGameChallenge = {
          id: nextId,
          moduleId: targetModId,
          quizPackageId: p.quizPackageId ? String(p.quizPackageId) : undefined,
          title: "Urutan SOP Standar",
          description: "Susun tahapan prosedur secara tepat.",
          orderedSteps: [stepText],
          stepWeights: [100],
        };
        nextSnap = { ...nextSnap, sopGames: [...nextSnap.sopGames, created] };
      } else if (existing) {
        if (!canManageCurriculumForModule(actor, snap, existing.moduleId)) {
          return fail("Izin ditolak untuk modul ini.");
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
      if (!canManageCurriculumForModule(actor, snap, existing.moduleId)) {
        return fail("Izin ditolak untuk modul ini.");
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
      if (!canManageCurriculumForModule(actor, snap, existing.moduleId)) {
        return fail("Izin ditolak untuk modul ini.");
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
