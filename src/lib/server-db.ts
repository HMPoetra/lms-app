import {
  ApprovalHistoryEntry,
  ApprovalStatus,
  AssessmentDistributionSnapshot,
  AssessmentSubmissionRecord,
  AuditLogItem,
  CaseStudyTask,
  CrosswordClueItem,
  EssayPrompt,
  GradingWeightsMap,
  LearningAssignmentRecord,
  LMSStoreSnapshot,
  MasterCompany,
  MasterJobLevel,
  MasterJobPosition,
  MasterPlacement,
  MasterTrainingName,
  MaterialProgressLogItem,
  ModuleArenaWeightConfig,
  ModuleItem,
  ModuleMaterial,
  ModuleQuizPackage,
  MultipleChoiceQuestion,
  ParticipantInvitationRule,
  ProfileCompletionStatus,
  QuizAttemptSession,
  QuizCategory,
  SopGameChallenge,
  TieredSchoolProgram,
  TrainingSchedule,
  UserAccount,
  UserTrainingEnrollment,
} from "./lms-types";
import {
  isMissingSchemaError,
  listTrainerCertificationsFromStore,
  syncApprovalHistoriesTableIfPresent,
  syncDistributionsTableIfPresent,
  USER_AVATAR_META_PREFIX,
} from "./server-enhancement-store";
import {
  DEFAULT_MODULE_WEIGHT_CONFIG,
  DEFAULT_ZERO_WEIGHTS,
  deriveQuizShareCode,
  formatDateTimeNow,
} from "./lms-engine";
import {
  appendMaterialProgressLogInStore,
  listLearningAssignmentsFromStore,
  listMaterialProgressLogsFromStore,
  readAllUserSecurityOverlaysFromMeta,
  readUserSecurityOverlay,
  upsertLearningAssignmentsInStore,
} from "./server-user-security-db";
import { linkUploadedFileToMaterialInDb } from "./server-material-files-db";
import {
  hashPasswordScrypt,
  hashSessionTokenForRevocation,
  isStoredPasswordHash,
  serverCache,
} from "./server-security";
import {
  escapePostgrestIlikeExact,
  formatPostgrestInList,
  pingSupabaseHealth,
  supabaseDelete,
  supabaseDeleteByIds,
  supabaseInsert,
  SupabaseRequestError,
  supabaseSelectAll,
  supabaseSelectLimited,
  supabaseSelectSingle,
  supabaseUpdate,
  supabaseUpsert,
} from "./supabase-admin";

export type DbUserRow = UserAccount & { passwordHash: string };

const SNAPSHOT_CACHE_TTL_MS = 10000;
const USER_BY_ID_CACHE_TTL_MS = 10000;
const NOT_REVOKED_TOKEN_TTL_MS = 15000;

const g = globalThis as typeof globalThis & {
  __megavisionSupabaseLock?: Promise<void>;
  __megavisionSnapshotCache?: LMSStoreSnapshot | null;
  __megavisionSnapshotCacheAt?: number;
  __megavisionSnapshotInFlight?: Promise<LMSStoreSnapshot> | null;
  __megavisionLastCertSeq?: number;
  __megavisionUserByIdCache?: Map<string, { row: DbUserRow | null; expiresAt: number }>;
  __megavisionRevokedTokensCache?: Map<string, number> | null;
  __megavisionNotRevokedTokensCache?: Map<string, number> | null;
};

export function invalidateUserByIdCache(userId?: string): void {
  if (!g.__megavisionUserByIdCache) return;
  if (userId) {
    g.__megavisionUserByIdCache.delete(userId);
  } else {
    g.__megavisionUserByIdCache.clear();
  }
}

export function invalidateSnapshotCache(): void {
  g.__megavisionSnapshotCache = null;
  g.__megavisionSnapshotCacheAt = 0;
  g.__megavisionSnapshotInFlight = null;
}

export function commitSnapshotCache(snapshot: LMSStoreSnapshot): void {
  g.__megavisionSnapshotCache = snapshot;
  g.__megavisionSnapshotCacheAt = Date.now();
}

export async function checkSupabaseConnection() {
  return pingSupabaseHealth();
}

export async function withDbTransaction<T>(fn: () => Promise<T>): Promise<T> {
  const prev = g.__megavisionSupabaseLock || Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  g.__megavisionSupabaseLock = prev.then(() => current, () => current);

  await prev;
  try {
    const out = await fn();
    serverCache.invalidatePrefix("analytics:");
    serverCache.invalidatePrefix("cert:");
    return out;
  } catch (err) {
    invalidateSnapshotCache();
    throw err;
  } finally {
    release();
  }
}

export async function createCertSeqAllocator(): Promise<{
  next: () => number;
  persist: () => Promise<void>;
  hasAllocated: () => boolean;
}> {
  const [metaRow, maxEnrRows, certRows] = await Promise.all([
    supabaseSelectSingle<{ meta_value?: string }>("system_meta", {
      select: "meta_value",
      filters: [["meta_key", "eq.cert_serial_seq"]],
    }),
    supabaseSelectLimited<{ id: number }>("enrollments", {
      select: "id",
      order: "id.desc",
      limit: 1,
    }),
    supabaseSelectLimited<{ certificate_number?: string | null }>("enrollments", {
      select: "certificate_number",
      filters: [["certificate_number", "not.is.null"]],
      order: "id.desc",
      limit: 25,
    }),
  ]);

  let maxCertDigits = 0;
  for (const row of certRows) {
    const m = String(row.certificate_number || "").match(/(\d+)$/);
    if (m) {
      maxCertDigits = Math.max(maxCertDigits, Number(m[1]));
    }
  }

  let current = Math.max(
    Number(metaRow?.meta_value || 0),
    Number(maxEnrRows[0]?.id || 0),
    maxCertDigits,
    10
  );
  let allocated = false;

  return {
    next: () => {
      allocated = true;
      current += 1;
      return current;
    },
    hasAllocated: () => allocated,
    persist: async () => {
      if (!allocated) return;
      await supabaseUpsert(
        "system_meta",
        [
          {
            meta_key: "cert_serial_seq",
            meta_value: String(current),
            updated_at: formatDateTimeNow(),
          },
        ],
        "meta_key"
      );
    },
  };
}

export function createCertSeqAllocatorFromSnapshot(snap: LMSStoreSnapshot): {
  next: () => number;
  persist: () => Promise<void>;
  hasAllocated: () => boolean;
} {
  let maxEnrId = 0;
  let maxCertDigits = 0;
  for (const enr of snap.enrollments) {
    if (enr.id > maxEnrId) maxEnrId = enr.id;
    if (enr.certificateNumber) {
      const m = String(enr.certificateNumber).match(/(\d+)$/);
      if (m) maxCertDigits = Math.max(maxCertDigits, Number(m[1]));
    }
  }

  let current = Math.max(
    Number(g.__megavisionLastCertSeq || 0),
    maxEnrId,
    maxCertDigits,
    10
  );
  let allocated = false;

  return {
    next: () => {
      allocated = true;
      current += 1;
      g.__megavisionLastCertSeq = Math.max(Number(g.__megavisionLastCertSeq || 0), current);
      return current;
    },
    hasAllocated: () => allocated,
    persist: async () => {
      if (!allocated) return;
      g.__megavisionLastCertSeq = Math.max(Number(g.__megavisionLastCertSeq || 0), current);
      await supabaseUpsert(
        "system_meta",
        [
          {
            meta_key: "cert_serial_seq",
            meta_value: String(current),
            updated_at: formatDateTimeNow(),
          },
        ],
        "meta_key"
      );
    },
  };
}

export async function nextMonotonicCertSeq(): Promise<number> {
  const alloc = await createCertSeqAllocator();
  const next = alloc.next();
  await alloc.persist();
  return next;
}

function toNullableFkId(raw: unknown): number {
  if (raw === null || raw === undefined || raw === "") return 0;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

function toDbNullableFkId(raw: number | null | undefined): number | null {
  return raw !== null && raw !== undefined && Number.isInteger(Number(raw)) && Number(raw) > 0
    ? Number(raw)
    : null;
}

function toNullableGender(raw: unknown): UserAccount["gender"] {
  return raw === "Male" || raw === "Female" ? raw : undefined;
}

function resolveUserProfileStatus(params: {
  rawProfileStatus?: unknown;
  accountStatus: string;
  profileCompletedAt?: string;
  companyId: number;
  placementId: number;
  jobPositionId: number;
  jobLevelId: number;
  gender?: UserAccount["gender"];
}): ProfileCompletionStatus {
  if (params.rawProfileStatus === "Complete") return "Complete";
  if (params.rawProfileStatus === "Incomplete") return "Incomplete";
  if (params.accountStatus === "Pending Profile Completion") return "Incomplete";
  if (params.profileCompletedAt) return "Complete";
  if (
    params.accountStatus === "Active" &&
    params.companyId > 0 &&
    params.placementId > 0 &&
    params.jobPositionId > 0 &&
    params.jobLevelId > 0 &&
    (params.gender === "Male" || params.gender === "Female")
  ) {
    return "Complete";
  }
  return "Incomplete";
}

function mapRawUserWithHash(
  r: Record<string, unknown>,
  overlay?: Awaited<ReturnType<typeof readUserSecurityOverlay>>
): DbUserRow {
  const accountStatusRaw = String(
    r.account_status || overlay?.accountStatus || "Active"
  );
  const accountStatus: DbUserRow["accountStatus"] =
    accountStatusRaw === "Pending Profile Completion" ||
    accountStatusRaw === "Suspended"
      ? accountStatusRaw
      : "Active";

  const companyId = toNullableFkId(r.company_id);
  const placementId = toNullableFkId(r.placement_id);
  const jobPositionId = toNullableFkId(r.job_position_id);
  const jobLevelId = toNullableFkId(r.job_level_id);
  const gender = toNullableGender(r.gender);
  const profileCompletedAt = r.profile_completed_at
    ? String(r.profile_completed_at)
    : overlay?.profileCompletedAt;
  const profileStatus = resolveUserProfileStatus({
    rawProfileStatus: r.profile_status ?? overlay?.profileStatus,
    accountStatus,
    profileCompletedAt,
    companyId,
    placementId,
    jobPositionId,
    jobLevelId,
    gender,
  });

  return {
    id: String(r.id),
    username: r.username ? String(r.username) : overlay?.username,
    fullName: String(r.full_name),
    email: String(r.email),
    phoneNumber: String(r.phone_number || ""),
    role: r.role as UserAccount["role"],
    gender,
    companyId,
    placementId,
    jobPositionId,
    jobLevelId,
    division: r.division ? String(r.division) : undefined,
    profilePhotoUrl: r.profile_photo_url ? String(r.profile_photo_url) : undefined,
    isActive: Number(r.is_active) === 1,
    accountStatus,
    profileStatus,
    lastLoginAt: r.last_login_at ? String(r.last_login_at) : overlay?.lastLoginAt,
    nikMasked: r.nik_masked ? String(r.nik_masked) : overlay?.nikMasked,
    nikVerified: Boolean(r.nik_hmac || overlay?.nikHmac),
    emailVerifiedAt: r.email_verified_at
      ? String(r.email_verified_at)
      : overlay?.emailVerifiedAt,
    profileCompletedAt,
    googleConnected: Boolean(r.google_sub || overlay?.googleSub),
    googleEmail: r.google_email
      ? String(r.google_email)
      : overlay?.googleEmail,
    googleConnectedAt: r.google_connected_at
      ? String(r.google_connected_at)
      : overlay?.googleConnectedAt,
    hasLocalPassword:
      r.has_local_password !== undefined && r.has_local_password !== null
        ? Number(r.has_local_password) === 1
        : overlay?.hasLocalPassword ?? Boolean(r.password_hash),
    pdpConsentAt: r.pdp_consent_at
      ? String(r.pdp_consent_at)
      : overlay?.pdpConsentAt,
    pdpConsentVersion: r.pdp_consent_version
      ? String(r.pdp_consent_version)
      : overlay?.pdpConsentVersion,
    dataRetentionUntil: r.data_retention_until
      ? String(r.data_retention_until)
      : overlay?.dataRetentionUntil,
    anonymizedAt: r.anonymized_at
      ? String(r.anonymized_at)
      : overlay?.anonymizedAt,
    passwordHash: String(r.password_hash || ""),
    createdAt: String(r.created_at),
  };
}

export async function getDbUserWithHashByEmail(identifier: string): Promise<DbUserRow | null> {
  const target = identifier.trim().toLowerCase();
  if (!target) return null;

  let rows = await supabaseSelectAll<Record<string, unknown>>("users", {
    filters: [["email", `ilike.${escapePostgrestIlikeExact(target)}`]],
  });
  let matched = rows.find((r) => String(r.email || "").trim().toLowerCase() === target);

  if (!matched && !target.includes("@")) {
    try {
      rows = await supabaseSelectAll<Record<string, unknown>>("users", {
        filters: [["username", `ilike.${escapePostgrestIlikeExact(target)}`]],
      });
      matched = rows.find(
        (r) => String(r.username || "").trim().toLowerCase() === target
      );
    } catch {
      // Fallback to overlay username scan below
    }
    if (!matched) {
      const overlays = await readAllUserSecurityOverlaysFromMeta();
      for (const [uid, ov] of overlays.entries()) {
        if (ov.username && ov.username.toLowerCase() === target) {
          return getDbUserWithHashById(uid);
        }
      }
      // Convenience fallback: allow shorthand @lms.id local part
      const defaultDomainCandidate = `${target}@lms.id`;
      const altRows = await supabaseSelectAll<Record<string, unknown>>("users", {
        filters: [["email", `ilike.${escapePostgrestIlikeExact(defaultDomainCandidate)}`]],
      }).catch(() => []);
      matched = altRows.find(
        (r) => String(r.email || "").trim().toLowerCase() === defaultDomainCandidate
      );
    }
  }
  if (!matched) return null;
  const ov = await readUserSecurityOverlay(String(matched.id)).catch(() => null);
  return mapRawUserWithHash(matched, ov);
}

export function invalidateDbUserCache(userId?: string): void {
  if (!g.__megavisionUserByIdCache) return;
  if (userId) {
    g.__megavisionUserByIdCache.delete(userId.trim());
  } else {
    g.__megavisionUserByIdCache.clear();
  }
}

export async function getDbUserWithHashById(userId: string): Promise<DbUserRow | null> {
  const cleanId = userId.trim();
  if (!cleanId) return null;
  if (!g.__megavisionUserByIdCache) {
    g.__megavisionUserByIdCache = new Map();
  }
  const now = Date.now();
  const cached = g.__megavisionUserByIdCache.get(cleanId);
  if (cached && cached.expiresAt > now) {
    return cached.row;
  }
  const r = await supabaseSelectSingle<Record<string, unknown>>("users", {
    filters: [["id", `eq.${cleanId}`]],
  });
  const ov = r ? await readUserSecurityOverlay(cleanId).catch(() => null) : null;
  let mapped = r ? mapRawUserWithHash(r, ov) : null;
  if (mapped && !mapped.profilePhotoUrl) {
    const avatarMeta = await supabaseSelectSingle<{ meta_value: string }>("system_meta", {
      select: "meta_value",
      filters: [["meta_key", `eq.${USER_AVATAR_META_PREFIX}${cleanId}`]],
    }).catch(() => null);
    if (avatarMeta?.meta_value) {
      try {
        const parsed = JSON.parse(avatarMeta.meta_value) as { url?: string };
        if (parsed?.url) mapped = { ...mapped, profilePhotoUrl: parsed.url };
      } catch {
        // ignore
      }
    }
  }
  g.__megavisionUserByIdCache.set(cleanId, {
    row: mapped,
    expiresAt: now + USER_BY_ID_CACHE_TTL_MS,
  });
  return mapped;
}

export async function getPasswordHashMapFromDb(): Promise<Map<string, string>> {
  const rows = await supabaseSelectAll<{ id: string; password_hash: string }>("users", {
    select: "id,password_hash",
  });
  return new Map(rows.map((r) => [String(r.id), String(r.password_hash || "")]));
}

const STANDALONE_QUIZ_META_KEY = "standalone_quiz_store";
const LMS_INVITATIONS_META_KEY = "lms_invitations_meta";

type ModuleEnhancementMeta = Pick<
  ModuleItem,
  "submittedBy" | "submittedForReviewAt" | "approvalNotes" | "approvedSnapshotHash"
>;

type TieredProgramMetaEntry = {
  invitedAudience?: ParticipantInvitationRule;
  linkedModuleId?: number;
  approvalStatus?: ApprovalStatus;
  submittedBy?: string;
  submittedForReviewAt?: string;
  verifiedBy?: string;
  verifiedAt?: string;
  rejectionReason?: string;
  approvalNotes?: string;
};

type QuizPackageMetaEntry = Pick<
  ModuleQuizPackage,
  | "approvalStatus"
  | "submittedBy"
  | "submittedForReviewAt"
  | "verifiedBy"
  | "verifiedAt"
  | "rejectionReason"
  | "difficulty"
  | "questionCount"
  | "startAt"
  | "endAt"
  | "activityType"
  | "rubricCriteria"
  | "attachmentUrl"
  | "submissionFormat"
  | "dueAt"
  | "invitedAudience"
  | "gamesConfig"
>;

interface LmsInvitationsMetaStore {
  moduleInvitations: Record<string, ParticipantInvitationRule>;
  moduleEnhancements?: Record<string, ModuleEnhancementMeta>;
  moduleSequentialMap?: Record<string, boolean>;
  materialPrerequisitesMap?: Record<
    string,
    Pick<
      ModuleMaterial,
      | "prerequisiteMode"
      | "prerequisiteMaterialIds"
      | "requireQuizPass"
      | "requireTaskApproval"
      | "requireAttendance"
      | "requireEvaluation"
    >
  >;
  tieredProgramMeta: Record<string, TieredProgramMetaEntry>;
  quizPackageMeta?: Record<string, QuizPackageMetaEntry>;
  materialSchedules: Record<
    string,
    {
      scheduleDate?: string;
      scheduleStartTime?: string;
      scheduleEndTime?: string;
      scheduleId?: number;
    }
  >;
  approvalHistories?: ApprovalHistoryEntry[];
  assessmentDistributions?: AssessmentDistributionSnapshot[];
}

function createEmptyInvitationsMeta(): LmsInvitationsMetaStore {
  return {
    moduleInvitations: {},
    moduleEnhancements: {},
    moduleSequentialMap: {},
    materialPrerequisitesMap: {},
    tieredProgramMeta: {},
    quizPackageMeta: {},
    materialSchedules: {},
    approvalHistories: [],
    assessmentDistributions: [],
  };
}

function parseInvitationsMeta(raw: unknown): LmsInvitationsMetaStore {
  if (typeof raw !== "string" || !raw) return createEmptyInvitationsMeta();
  try {
    const parsed = JSON.parse(raw) as Partial<LmsInvitationsMetaStore>;
    return {
      moduleInvitations:
        parsed.moduleInvitations && typeof parsed.moduleInvitations === "object"
          ? parsed.moduleInvitations
          : {},
      moduleEnhancements:
        parsed.moduleEnhancements && typeof parsed.moduleEnhancements === "object"
          ? parsed.moduleEnhancements
          : {},
      moduleSequentialMap:
        parsed.moduleSequentialMap && typeof parsed.moduleSequentialMap === "object"
          ? parsed.moduleSequentialMap
          : {},
      materialPrerequisitesMap:
        parsed.materialPrerequisitesMap &&
        typeof parsed.materialPrerequisitesMap === "object"
          ? parsed.materialPrerequisitesMap
          : {},
      tieredProgramMeta:
        parsed.tieredProgramMeta && typeof parsed.tieredProgramMeta === "object"
          ? parsed.tieredProgramMeta
          : {},
      quizPackageMeta:
        parsed.quizPackageMeta && typeof parsed.quizPackageMeta === "object"
          ? parsed.quizPackageMeta
          : {},
      materialSchedules:
        parsed.materialSchedules && typeof parsed.materialSchedules === "object"
          ? parsed.materialSchedules
          : {},
      approvalHistories: Array.isArray(parsed.approvalHistories)
        ? parsed.approvalHistories
        : [],
      assessmentDistributions: Array.isArray(parsed.assessmentDistributions)
        ? parsed.assessmentDistributions
        : [],
    };
  } catch {
    return createEmptyInvitationsMeta();
  }
}

function buildInvitationsMetaFromSnapshot(
  snap: Pick<
    LMSStoreSnapshot,
    | "modules"
    | "materials"
    | "tieredPrograms"
    | "quizPackages"
    | "approvalHistories"
    | "assessmentDistributions"
  >
): LmsInvitationsMetaStore {
  const out = createEmptyInvitationsMeta();
  for (const m of snap.modules || []) {
    if (m.invitedAudience) {
      out.moduleInvitations[String(m.id)] = m.invitedAudience;
    }
    if (m.requireSequentialMaterials !== undefined) {
      out.moduleSequentialMap![String(m.id)] = Boolean(m.requireSequentialMaterials);
    }
    if (
      m.submittedBy ||
      m.submittedForReviewAt ||
      m.approvalNotes ||
      m.approvedSnapshotHash
    ) {
      out.moduleEnhancements![String(m.id)] = {
        ...(m.submittedBy ? { submittedBy: m.submittedBy } : {}),
        ...(m.submittedForReviewAt ? { submittedForReviewAt: m.submittedForReviewAt } : {}),
        ...(m.approvalNotes ? { approvalNotes: m.approvalNotes } : {}),
        ...(m.approvedSnapshotHash ? { approvedSnapshotHash: m.approvedSnapshotHash } : {}),
      };
    }
  }
  for (const tp of snap.tieredPrograms || []) {
    if (
      tp.invitedAudience ||
      tp.linkedModuleId !== undefined ||
      tp.approvalStatus ||
      tp.submittedBy ||
      tp.verifiedBy ||
      tp.rejectionReason ||
      tp.approvalNotes
    ) {
      out.tieredProgramMeta[String(tp.id)] = {
        ...(tp.invitedAudience ? { invitedAudience: tp.invitedAudience } : {}),
        ...(tp.linkedModuleId !== undefined ? { linkedModuleId: tp.linkedModuleId } : {}),
        ...(tp.approvalStatus ? { approvalStatus: tp.approvalStatus } : {}),
        ...(tp.submittedBy ? { submittedBy: tp.submittedBy } : {}),
        ...(tp.submittedForReviewAt ? { submittedForReviewAt: tp.submittedForReviewAt } : {}),
        ...(tp.verifiedBy ? { verifiedBy: tp.verifiedBy } : {}),
        ...(tp.verifiedAt ? { verifiedAt: tp.verifiedAt } : {}),
        ...(tp.rejectionReason ? { rejectionReason: tp.rejectionReason } : {}),
        ...(tp.approvalNotes ? { approvalNotes: tp.approvalNotes } : {}),
      };
    }
  }
  for (const pkg of snap.quizPackages || []) {
    if (
      pkg.approvalStatus ||
      pkg.submittedBy ||
      pkg.verifiedBy ||
      pkg.rejectionReason ||
      pkg.difficulty ||
      pkg.questionCount ||
      pkg.startAt ||
      pkg.endAt ||
      pkg.activityType ||
      pkg.rubricCriteria ||
      pkg.attachmentUrl ||
      pkg.submissionFormat ||
      pkg.dueAt ||
      pkg.invitedAudience ||
      pkg.gamesConfig
    ) {
      out.quizPackageMeta![pkg.id] = {
        ...(pkg.approvalStatus ? { approvalStatus: pkg.approvalStatus } : {}),
        ...(pkg.submittedBy ? { submittedBy: pkg.submittedBy } : {}),
        ...(pkg.submittedForReviewAt ? { submittedForReviewAt: pkg.submittedForReviewAt } : {}),
        ...(pkg.verifiedBy ? { verifiedBy: pkg.verifiedBy } : {}),
        ...(pkg.verifiedAt ? { verifiedAt: pkg.verifiedAt } : {}),
        ...(pkg.rejectionReason ? { rejectionReason: pkg.rejectionReason } : {}),
        ...(pkg.difficulty ? { difficulty: pkg.difficulty } : {}),
        ...(pkg.questionCount !== undefined ? { questionCount: pkg.questionCount } : {}),
        ...(pkg.startAt ? { startAt: pkg.startAt } : {}),
        ...(pkg.endAt ? { endAt: pkg.endAt } : {}),
        ...(pkg.activityType ? { activityType: pkg.activityType } : {}),
        ...(pkg.rubricCriteria ? { rubricCriteria: pkg.rubricCriteria } : {}),
        ...(pkg.attachmentUrl ? { attachmentUrl: pkg.attachmentUrl } : {}),
        ...(pkg.submissionFormat ? { submissionFormat: pkg.submissionFormat } : {}),
        ...(pkg.dueAt ? { dueAt: pkg.dueAt } : {}),
        ...(pkg.invitedAudience ? { invitedAudience: pkg.invitedAudience } : {}),
        ...(pkg.gamesConfig ? { gamesConfig: pkg.gamesConfig } : {}),
      };
    }
  }
  for (const mat of snap.materials || []) {
    if (mat.scheduleDate || mat.scheduleStartTime || mat.scheduleEndTime || mat.scheduleId) {
      out.materialSchedules[String(mat.id)] = {
        ...(mat.scheduleDate ? { scheduleDate: mat.scheduleDate } : {}),
        ...(mat.scheduleStartTime ? { scheduleStartTime: mat.scheduleStartTime } : {}),
        ...(mat.scheduleEndTime ? { scheduleEndTime: mat.scheduleEndTime } : {}),
        ...(mat.scheduleId !== undefined ? { scheduleId: mat.scheduleId } : {}),
      };
    }
    if (
      mat.prerequisiteMode ||
      (mat.prerequisiteMaterialIds && mat.prerequisiteMaterialIds.length > 0) ||
      mat.requireQuizPass ||
      mat.requireTaskApproval ||
      mat.requireAttendance ||
      mat.requireEvaluation
    ) {
      out.materialPrerequisitesMap![String(mat.id)] = {
        ...(mat.prerequisiteMode ? { prerequisiteMode: mat.prerequisiteMode } : {}),
        ...(mat.prerequisiteMaterialIds?.length
          ? { prerequisiteMaterialIds: mat.prerequisiteMaterialIds }
          : {}),
        ...(mat.requireQuizPass ? { requireQuizPass: true } : {}),
        ...(mat.requireTaskApproval ? { requireTaskApproval: true } : {}),
        ...(mat.requireAttendance ? { requireAttendance: true } : {}),
        ...(mat.requireEvaluation ? { requireEvaluation: true } : {}),
      };
    }
  }
  out.approvalHistories = (snap.approvalHistories || []).slice(0, 400);
  out.assessmentDistributions = (snap.assessmentDistributions || []).slice(0, 250);
  return out;
}

interface StandaloneQuizStore {
  quizPackages: ModuleQuizPackage[];
  mcQuestions: MultipleChoiceQuestion[];
  essayPrompts: EssayPrompt[];
  caseTasks: CaseStudyTask[];
  crosswordClues: CrosswordClueItem[];
  sopGames: SopGameChallenge[];
  assessmentSubmissions: AssessmentSubmissionRecord[];
}

function createEmptyStandaloneQuizStore(): StandaloneQuizStore {
  return {
    quizPackages: [],
    mcQuestions: [],
    essayPrompts: [],
    caseTasks: [],
    crosswordClues: [],
    sopGames: [],
    assessmentSubmissions: [],
  };
}

function parseStandaloneQuizStore(raw: unknown): StandaloneQuizStore {
  if (typeof raw !== "string" || !raw) return createEmptyStandaloneQuizStore();
  try {
    const parsed = JSON.parse(raw) as Partial<StandaloneQuizStore>;
    return {
      quizPackages: Array.isArray(parsed.quizPackages) ? parsed.quizPackages : [],
      mcQuestions: Array.isArray(parsed.mcQuestions) ? parsed.mcQuestions : [],
      essayPrompts: Array.isArray(parsed.essayPrompts) ? parsed.essayPrompts : [],
      caseTasks: Array.isArray(parsed.caseTasks) ? parsed.caseTasks : [],
      crosswordClues: Array.isArray(parsed.crosswordClues) ? parsed.crosswordClues : [],
      sopGames: Array.isArray(parsed.sopGames) ? parsed.sopGames : [],
      assessmentSubmissions: Array.isArray(parsed.assessmentSubmissions)
        ? parsed.assessmentSubmissions
        : [],
    };
  } catch {
    return createEmptyStandaloneQuizStore();
  }
}

function isStandaloneQuizStoreEmpty(store: StandaloneQuizStore): boolean {
  return (
    store.quizPackages.length === 0 &&
    store.mcQuestions.length === 0 &&
    store.essayPrompts.length === 0 &&
    store.caseTasks.length === 0 &&
    store.crosswordClues.length === 0 &&
    store.sopGames.length === 0 &&
    store.assessmentSubmissions.length === 0
  );
}

function isNullableModuleConstraintError(err: unknown): boolean {
  if (!(err instanceof SupabaseRequestError)) return false;
  return err.code === "23502" || err.code === "23503";
}

function toNullableModuleId(moduleId: number | undefined | null): number | null {
  const n = Number(moduleId);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function fromNullableModuleId(raw: unknown): number {
  if (raw === null || raw === undefined || raw === "") return 0;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

function mergeById<T extends { id: string | number }>(
  primary: T[],
  fallback: T[],
  sortFn?: (a: T, b: T) => number
): T[] {
  if (fallback.length === 0) return primary;
  const seen = new Set<string | number>(primary.map((item) => item.id));
  const merged = [...primary];
  for (const item of fallback) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  if (sortFn) merged.sort(sortFn);
  return merged;
}

function removeIdsFromCollection<T extends { id: K }, K extends string | number>(
  list: T[],
  ids: readonly K[]
): { next: T[]; changed: boolean } {
  if (ids.length === 0 || list.length === 0) return { next: list, changed: false };
  const drop = new Set<K>(ids);
  const next = list.filter((item) => !drop.has(item.id));
  return { next, changed: next.length !== list.length };
}

function upsertItemsIntoCollection<T extends { id: K }, K extends string | number>(
  list: T[],
  items: readonly T[]
): T[] {
  if (items.length === 0) return list;
  const map = new Map<K, T>(list.map((item) => [item.id, item]));
  for (const item of items) {
    map.set(item.id, item);
  }
  return Array.from(map.values());
}

function parseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string" || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function readFullSnapshotFromDb(options?: {
  forceFresh?: boolean;
}): Promise<LMSStoreSnapshot> {
  const forceFresh = Boolean(options?.forceFresh);
  if (
    !forceFresh &&
    g.__megavisionSnapshotCache &&
    Date.now() - (g.__megavisionSnapshotCacheAt || 0) < SNAPSHOT_CACHE_TTL_MS
  ) {
    return g.__megavisionSnapshotCache;
  }

  if (!forceFresh && g.__megavisionSnapshotInFlight) {
    return g.__megavisionSnapshotInFlight;
  }

  const loadPromise = loadFullSnapshotFromSupabaseUncached();
  if (!forceFresh) {
    g.__megavisionSnapshotInFlight = loadPromise;
  }
  try {
    return await loadPromise;
  } finally {
    if (g.__megavisionSnapshotInFlight === loadPromise) {
      g.__megavisionSnapshotInFlight = null;
    }
  }
}

async function loadFullSnapshotFromSupabaseUncached(): Promise<LMSStoreSnapshot> {
  const [
    compRows,
    placeRows,
    posRows,
    lvlRows,
    trnRows,
    userRows,
    modRows,
    weightRows,
    matRows,
    pkgRows,
    mcRows,
    essayRows,
    taskRows,
    clueRows,
    gameRows,
    tieredRows,
    schedRows,
    enrRows,
    subRows,
    attemptRows,
    noteRows,
    auditRows,
    metaRows,
    approvalHistRows,
    assessDistRows,
    trainerCertsList,
  ] = await Promise.all([
    supabaseSelectAll<Record<string, unknown>>("companies", { order: "id.asc" }),
    supabaseSelectAll<Record<string, unknown>>("placements", { order: "id.asc" }),
    supabaseSelectAll<Record<string, unknown>>("job_positions", { order: "id.asc" }),
    supabaseSelectAll<Record<string, unknown>>("job_levels", { order: "id.asc" }),
    supabaseSelectAll<Record<string, unknown>>("training_names", { order: "id.asc" }),
    supabaseSelectAll<Record<string, unknown>>("users", {
      select:
        "id,username,full_name,email,phone_number,role,gender,company_id,placement_id,job_position_id,job_level_id,division,profile_photo_url,is_active,account_status,profile_status,last_login_at,nik_masked,nik_hmac,email_verified_at,profile_completed_at,google_sub,google_email,google_connected_at,has_local_password,pdp_consent_at,pdp_consent_version,data_retention_until,anonymized_at,created_at",
      order: "id.asc",
    }).catch(() =>
      supabaseSelectAll<Record<string, unknown>>("users", {
        select:
          "id,username,full_name,email,phone_number,role,gender,company_id,placement_id,job_position_id,job_level_id,division,profile_photo_url,is_active,account_status,nik_masked,nik_hmac,email_verified_at,profile_completed_at,google_sub,google_email,google_connected_at,has_local_password,pdp_consent_at,pdp_consent_version,data_retention_until,anonymized_at,created_at",
        order: "id.asc",
      }).catch(() =>
        supabaseSelectAll<Record<string, unknown>>("users", {
          select:
            "id,full_name,email,phone_number,role,gender,company_id,placement_id,job_position_id,job_level_id,division,profile_photo_url,is_active,created_at",
          order: "id.asc",
        }).catch(() =>
          supabaseSelectAll<Record<string, unknown>>("users", {
            select:
              "id,full_name,email,phone_number,role,gender,company_id,placement_id,job_position_id,job_level_id,division,is_active,created_at",
            order: "id.asc",
          })
        )
      )
    ),
    supabaseSelectAll<Record<string, unknown>>("modules", { order: "id.asc" }),
    supabaseSelectAll<Record<string, unknown>>("module_weight_configs"),
    supabaseSelectAll<Record<string, unknown>>("module_materials", {
      order: "module_id.asc,sequence_order.asc",
    }),
    supabaseSelectAll<Record<string, unknown>>("quiz_packages", {
      order: "created_at.asc,id.asc",
    }),
    supabaseSelectAll<Record<string, unknown>>("mc_questions", { order: "id.asc" }),
    supabaseSelectAll<Record<string, unknown>>("essay_prompts", { order: "id.asc" }),
    supabaseSelectAll<Record<string, unknown>>("case_tasks", { order: "id.asc" }),
    supabaseSelectAll<Record<string, unknown>>("crossword_clues", { order: "id.asc" }),
    supabaseSelectAll<Record<string, unknown>>("sop_games", { order: "id.asc" }),
    supabaseSelectAll<Record<string, unknown>>("tiered_programs", { order: "id.asc" }).catch(
      () => []
    ),
    supabaseSelectAll<Record<string, unknown>>("schedules", { order: "id.asc" }),
    supabaseSelectAll<Record<string, unknown>>("enrollments", { order: "id.asc" }),
    supabaseSelectAll<Record<string, unknown>>("assessment_submissions", { order: "id.desc" }),
    supabaseSelectAll<Record<string, unknown>>("quiz_attempt_sessions", {
      order: "started_at.desc",
    }).catch(() => []),
    supabaseSelectAll<{ user_id: string; material_id: number; note_text: string }>(
      "personal_notes",
      { select: "user_id,material_id,note_text" }
    ).catch(() => []),
    supabaseSelectLimited<Record<string, unknown>>("audit_logs", {
      order: "id.desc",
      limit: 250,
    }).catch(() => []),
    supabaseSelectAll<{ meta_key: string; meta_value: string }>("system_meta", {
      select: "meta_key,meta_value",
      filters: [
        [
          "meta_key",
          `in.(${STANDALONE_QUIZ_META_KEY},cert_serial_seq,${LMS_INVITATIONS_META_KEY})`,
        ],
      ],
    }).catch(() => []),
    supabaseSelectLimited<Record<string, unknown>>("approval_histories", {
      order: "id.desc",
      limit: 300,
    }).catch(() => []),
    supabaseSelectLimited<Record<string, unknown>>("assessment_distributions", {
      order: "published_at.desc",
      limit: 250,
    }).catch(() => []),
    listTrainerCertificationsFromStore().catch(() => []),
  ]);

  const standaloneMetaRow = metaRows.find((r) => r.meta_key === STANDALONE_QUIZ_META_KEY);
  const invitationsMetaRow = metaRows.find((r) => r.meta_key === LMS_INVITATIONS_META_KEY);
  const invitationsMeta = parseInvitationsMeta(invitationsMetaRow?.meta_value);
  const certSeqRow = metaRows.find((r) => r.meta_key === "cert_serial_seq");
  if (certSeqRow?.meta_value) {
    g.__megavisionLastCertSeq = Math.max(
      Number(g.__megavisionLastCertSeq || 0),
      Number(certSeqRow.meta_value || 0)
    );
  }
  const standaloneFallback = parseStandaloneQuizStore(standaloneMetaRow?.meta_value);

  const companies: MasterCompany[] = compRows.map((r) => ({
    id: Number(r.id),
    companyCode: String(r.company_code),
    companyName: String(r.company_name),
    isActive: Number(r.is_active) === 1,
  }));

  const placements: MasterPlacement[] = placeRows.map((r) => ({
    id: Number(r.id),
    placementName: String(r.placement_name),
    region: String(r.region),
    isActive: Number(r.is_active) === 1,
  }));

  const jobPositions: MasterJobPosition[] = posRows.map((r) => ({
    id: Number(r.id),
    positionName: String(r.position_name),
    department: String(r.department),
    isActive: Number(r.is_active) === 1,
  }));

  const jobLevels: MasterJobLevel[] = lvlRows.map((r) => ({
    id: Number(r.id),
    levelName: String(r.level_name),
    levelRank: Number(r.level_rank),
    isActive: Number(r.is_active) === 1,
  }));

  const trainingNames: MasterTrainingName[] = trnRows.map((r) => ({
    id: Number(r.id),
    trainingCode: String(r.training_code),
    trainingTitle: String(r.training_title),
    defaultMethod: r.default_method as MasterTrainingName["defaultMethod"],
    isActive: Number(r.is_active) === 1,
  }));

  const avatarRows = await supabaseSelectAll<{ meta_key: string; meta_value: string }>("system_meta", {
    select: "meta_key,meta_value",
    filters: [["meta_key", `like.${USER_AVATAR_META_PREFIX}%`]],
  }).catch(() => []);
  const avatarFallbackByUserId = new Map<string, string>();
  for (const ar of avatarRows) {
    const uid = String(ar.meta_key || "").replace(USER_AVATAR_META_PREFIX, "");
    if (!uid || !ar.meta_value) continue;
    try {
      const parsed = JSON.parse(ar.meta_value) as { url?: string };
      if (parsed?.url) avatarFallbackByUserId.set(uid, parsed.url);
    } catch {
      // ignore
    }
  }

  const [userSecurityOverlays, learningAssignmentsList, materialProgressLogsList] =
    await Promise.all([
      readAllUserSecurityOverlaysFromMeta().catch(() => new Map()),
      listLearningAssignmentsFromStore().catch(() => []),
      listMaterialProgressLogsFromStore().catch(() => []),
    ]);

  const users: UserAccount[] = userRows.map((r) => {
    const uid = String(r.id);
    const ov = userSecurityOverlays.get(uid);
    const accStatusRaw = String(
      r.account_status || ov?.accountStatus || "Active"
    );
    const accountStatus: UserAccount["accountStatus"] =
      accStatusRaw === "Pending Profile Completion" || accStatusRaw === "Suspended"
        ? accStatusRaw
        : "Active";
    const companyId = toNullableFkId(r.company_id);
    const placementId = toNullableFkId(r.placement_id);
    const jobPositionId = toNullableFkId(r.job_position_id);
    const jobLevelId = toNullableFkId(r.job_level_id);
    const gender = toNullableGender(r.gender);
    const profileCompletedAt = r.profile_completed_at
      ? String(r.profile_completed_at)
      : ov?.profileCompletedAt;
    const profileStatus = resolveUserProfileStatus({
      rawProfileStatus: r.profile_status ?? ov?.profileStatus,
      accountStatus,
      profileCompletedAt,
      companyId,
      placementId,
      jobPositionId,
      jobLevelId,
      gender,
    });

    return {
      id: uid,
      username: r.username ? String(r.username) : ov?.username,
      fullName: String(r.full_name),
      email: String(r.email),
      phoneNumber: String(r.phone_number || ""),
      role: r.role as UserAccount["role"],
      gender,
      companyId,
      placementId,
      jobPositionId,
      jobLevelId,
      division: r.division ? String(r.division) : undefined,
      profilePhotoUrl: r.profile_photo_url
        ? String(r.profile_photo_url)
        : avatarFallbackByUserId.get(uid),
      isActive: Number(r.is_active) === 1,
      accountStatus,
      profileStatus,
      lastLoginAt: r.last_login_at ? String(r.last_login_at) : ov?.lastLoginAt,
      nikMasked: r.nik_masked ? String(r.nik_masked) : ov?.nikMasked,
      nikVerified: Boolean(r.nik_hmac || ov?.nikHmac),
      emailVerifiedAt: r.email_verified_at
        ? String(r.email_verified_at)
        : ov?.emailVerifiedAt,
      profileCompletedAt,
      googleConnected: Boolean(r.google_sub || ov?.googleSub),
      googleEmail: r.google_email ? String(r.google_email) : ov?.googleEmail,
      googleConnectedAt: r.google_connected_at
        ? String(r.google_connected_at)
        : ov?.googleConnectedAt,
      hasLocalPassword:
        r.has_local_password !== undefined && r.has_local_password !== null
          ? Number(r.has_local_password) === 1
          : ov?.hasLocalPassword ?? true,
      pdpConsentAt: r.pdp_consent_at ? String(r.pdp_consent_at) : ov?.pdpConsentAt,
      pdpConsentVersion: r.pdp_consent_version
        ? String(r.pdp_consent_version)
        : ov?.pdpConsentVersion,
      dataRetentionUntil: r.data_retention_until
        ? String(r.data_retention_until)
        : ov?.dataRetentionUntil,
      anonymizedAt: r.anonymized_at ? String(r.anonymized_at) : ov?.anonymizedAt,
      createdAt: String(r.created_at),
    };
  });

  const modules: ModuleItem[] = modRows.map((r) => {
    const modEnh = invitationsMeta.moduleEnhancements?.[String(r.id)];
    const seqMeta = invitationsMeta.moduleSequentialMap?.[String(r.id)];
    return {
      id: Number(r.id),
      moduleCode: String(r.module_code),
      trainingNameId: Number(r.training_name_id),
      moduleTitle: String(r.module_title),
      syllabusSummary: String(r.syllabus_summary || ""),
      learningObjectives: r.learning_objectives ? String(r.learning_objectives) : undefined,
      category: r.category ? String(r.category) : undefined,
      level: r.level ? String(r.level) : undefined,
      version: r.version !== null && r.version !== undefined ? Number(r.version) : 1,
      ownerTrainerId: r.owner_trainer_id ? String(r.owner_trainer_id) : undefined,
      prerequisiteModuleIds: parseJson<number[]>(r.prerequisite_module_ids_json, []),
      totalMaterials: Number(r.total_materials || 0),
      standardHours: Number(r.standard_hours || 8),
      passingGrade: Number(r.passing_grade || 75),
      createdBy: String(r.created_by),
      verificationStatus: r.verification_status as ModuleItem["verificationStatus"],
      submittedBy: r.submitted_by ? String(r.submitted_by) : modEnh?.submittedBy,
      submittedForReviewAt: r.submitted_for_review_at
        ? String(r.submitted_for_review_at)
        : modEnh?.submittedForReviewAt,
      verifiedBy: r.verified_by ? String(r.verified_by) : undefined,
      verifiedAt: r.verified_at ? String(r.verified_at) : undefined,
      rejectionReason: r.rejection_reason ? String(r.rejection_reason) : undefined,
      approvalNotes: r.approval_notes ? String(r.approval_notes) : modEnh?.approvalNotes,
      approvedSnapshotHash: r.approved_snapshot_hash
        ? String(r.approved_snapshot_hash)
        : modEnh?.approvedSnapshotHash,
      createdAt: String(r.created_at),
      lockTaskUntilMaterialsCompleted: Number(r.lock_task_until_materials_completed) === 1,
      requireSequentialMaterials:
        r.require_sequential_materials !== undefined &&
        r.require_sequential_materials !== null
          ? Number(r.require_sequential_materials) === 1
          : seqMeta ?? true,
      transcriptCategoryLabels: r.transcript_category_labels_json
        ? parseJson(r.transcript_category_labels_json, undefined)
        : undefined,
      invitedAudience: invitationsMeta.moduleInvitations[String(r.id)],
    };
  });

  const moduleEnabledCategories: Record<number, QuizCategory[]> = {};
  const moduleWeights: Record<number, GradingWeightsMap> = {};
  const moduleWeightModes: Record<number, ModuleArenaWeightConfig> = {};
  for (const w of weightRows) {
    const mid = Number(w.module_id);
    moduleEnabledCategories[mid] = parseJson<QuizCategory[]>(w.enabled_categories_json, []);
    moduleWeights[mid] = parseJson<GradingWeightsMap>(w.weights_json, {
      ...DEFAULT_ZERO_WEIGHTS,
    });
    moduleWeightModes[mid] = parseJson<ModuleArenaWeightConfig>(w.weight_modes_json, {
      ...DEFAULT_MODULE_WEIGHT_CONFIG,
    });
  }

  const materials: ModuleMaterial[] = matRows.map((r) => {
    const prereqMeta = invitationsMeta.materialPrerequisitesMap?.[String(r.id)];
    const parsedPrereqIds = parseJson<number[]>(
      r.prerequisite_material_ids_json,
      prereqMeta?.prerequisiteMaterialIds || []
    );
    return {
      id: Number(r.id),
      moduleId: Number(r.module_id),
      materialTitle: String(r.material_title),
      contentType: r.content_type as ModuleMaterial["contentType"],
      contentUrl: String(r.content_url || ""),
      description: r.description ? String(r.description) : undefined,
      contentBody: r.content_body ? String(r.content_body) : undefined,
      sequenceOrder: Number(r.sequence_order),
      estimatedMinutes: Number(r.estimated_minutes),
      isMandatory: Number(r.is_mandatory) === 1,
      quizId: r.quiz_id ? String(r.quiz_id) : undefined,
      isExam: Number(r.is_exam) === 1,
      requiresAllPriorCompleted: Number(r.requires_all_prior_completed) === 1,
      quizLockType: (r.quiz_lock_type as ModuleMaterial["quizLockType"]) || "none",
      quizIsManuallyUnlocked: Number(r.quiz_is_manually_unlocked) === 1,
      requiredMaterialTitle: r.required_material_title
        ? String(r.required_material_title)
        : undefined,
      zoomMeetingTitle: r.zoom_meeting_title ? String(r.zoom_meeting_title) : undefined,
      examGatingMode: r.exam_gating_mode
        ? (String(r.exam_gating_mode) as ModuleMaterial["examGatingMode"])
        : undefined,
      requiredCheckpointOrder:
        r.required_checkpoint_order !== null && r.required_checkpoint_order !== undefined
          ? Number(r.required_checkpoint_order)
          : undefined,
      requiredCheckpointTitle: r.required_checkpoint_title
        ? String(r.required_checkpoint_title)
        : undefined,
      passingGrade:
        r.passing_grade !== null && r.passing_grade !== undefined
          ? Number(r.passing_grade)
          : undefined,
      prerequisiteMode: r.prerequisite_mode
        ? (String(r.prerequisite_mode) as ModuleMaterial["prerequisiteMode"])
        : prereqMeta?.prerequisiteMode || "sequential",
      prerequisiteMaterialIds: Array.isArray(parsedPrereqIds)
        ? parsedPrereqIds
        : [],
      requireQuizPass:
        r.require_quiz_pass !== undefined && r.require_quiz_pass !== null
          ? Number(r.require_quiz_pass) === 1
          : prereqMeta?.requireQuizPass ?? false,
      requireTaskApproval:
        r.require_task_approval !== undefined && r.require_task_approval !== null
          ? Number(r.require_task_approval) === 1
          : prereqMeta?.requireTaskApproval ?? false,
      requireAttendance:
        r.require_attendance !== undefined && r.require_attendance !== null
          ? Number(r.require_attendance) === 1
          : prereqMeta?.requireAttendance ?? false,
      requireEvaluation:
        r.require_evaluation !== undefined && r.require_evaluation !== null
          ? Number(r.require_evaluation) === 1
          : prereqMeta?.requireEvaluation ?? false,
      ...(invitationsMeta.materialSchedules[String(r.id)] || {}),
    };
  });

  const nativeQuizPackages: ModuleQuizPackage[] = pkgRows.map((r) => {
    const id = String(r.id);
    const modId = fromNullableModuleId(r.module_id);
    const parsedLinked = parseJson<number[]>(
      r.linked_module_ids_json,
      modId > 0 ? [modId] : []
    );
    const linkedModuleIds = Array.isArray(parsedLinked)
      ? Array.from(
          new Set(parsedLinked.map(Number).filter((x) => Number.isInteger(x) && x > 0))
        )
      : modId > 0
        ? [modId]
        : [];
    const pkgMeta = invitationsMeta.quizPackageMeta?.[id];
    return {
      id,
      moduleId: modId > 0 ? modId : linkedModuleIds[0] || 0,
      linkedModuleIds,
      category: r.category as QuizCategory,
      title: String(r.title),
      description: r.description ? String(r.description) : undefined,
      instructions: r.instructions ? String(r.instructions) : undefined,
      estimatedMinutes: Number(r.estimated_minutes),
      passingGrade: Number(r.passing_grade),
      attemptLimit: Number(r.attempt_limit || 0),
      shareCode: deriveQuizShareCode(
        id,
        r.share_code ? String(r.share_code) : undefined
      ),
      createdBy: String(r.created_by),
      createdAt: String(r.created_at),
      approvalStatus:
        (r.approval_status as ModuleQuizPackage["approvalStatus"]) ||
        pkgMeta?.approvalStatus ||
        "Approved",
      submittedBy: r.submitted_by ? String(r.submitted_by) : pkgMeta?.submittedBy,
      submittedForReviewAt: r.submitted_for_review_at
        ? String(r.submitted_for_review_at)
        : pkgMeta?.submittedForReviewAt,
      verifiedBy: r.verified_by ? String(r.verified_by) : pkgMeta?.verifiedBy,
      verifiedAt: r.verified_at ? String(r.verified_at) : pkgMeta?.verifiedAt,
      rejectionReason: r.rejection_reason ? String(r.rejection_reason) : pkgMeta?.rejectionReason,
      difficulty: (r.difficulty as ModuleQuizPackage["difficulty"]) || pkgMeta?.difficulty,
      questionCount:
        r.question_count !== null && r.question_count !== undefined
          ? Number(r.question_count)
          : pkgMeta?.questionCount,
      startAt: r.start_at ? String(r.start_at) : pkgMeta?.startAt,
      endAt: r.end_at ? String(r.end_at) : pkgMeta?.endAt,
      activityType:
        (r.activity_type as ModuleQuizPackage["activityType"]) || pkgMeta?.activityType,
      rubricCriteria: r.rubric_json
        ? parseJson(r.rubric_json, pkgMeta?.rubricCriteria)
        : pkgMeta?.rubricCriteria,
      attachmentUrl: r.attachment_url ? String(r.attachment_url) : pkgMeta?.attachmentUrl,
      submissionFormat:
        (r.submission_format as ModuleQuizPackage["submissionFormat"]) ||
        pkgMeta?.submissionFormat,
      dueAt: r.due_at ? String(r.due_at) : pkgMeta?.dueAt,
      invitedAudience: r.target_config_json
        ? parseJson(r.target_config_json, pkgMeta?.invitedAudience)
        : pkgMeta?.invitedAudience,
      gamesConfig: r.games_config_json
        ? parseJson(r.games_config_json, pkgMeta?.gamesConfig)
        : pkgMeta?.gamesConfig,
    };
  });
  const quizPackages: ModuleQuizPackage[] = mergeById(
    nativeQuizPackages,
    standaloneFallback.quizPackages.map((pkg) => ({
      ...pkg,
      moduleId: fromNullableModuleId(pkg.moduleId),
      linkedModuleIds: Array.isArray(pkg.linkedModuleIds)
        ? pkg.linkedModuleIds.map(Number).filter((x) => Number.isInteger(x) && x > 0)
        : [],
      shareCode: deriveQuizShareCode(pkg.id, pkg.shareCode),
    })),
    (a, b) =>
      String(a.createdAt || "").localeCompare(String(b.createdAt || "")) ||
      a.id.localeCompare(b.id)
  );

  const nativeMcQuestions: MultipleChoiceQuestion[] = mcRows.map((r) => ({
    id: Number(r.id),
    moduleId: fromNullableModuleId(r.module_id),
    quizPackageId: r.quiz_package_id ? String(r.quiz_package_id) : undefined,
    question: String(r.question),
    options: parseJson<string[]>(r.options_json, ["", "", "", ""]),
    correctIndex: Number(r.correct_index),
    weight: r.weight !== null && r.weight !== undefined ? Number(r.weight) : undefined,
  }));
  const mcQuestions: MultipleChoiceQuestion[] = mergeById(
    nativeMcQuestions,
    standaloneFallback.mcQuestions.map((q) => ({
      ...q,
      moduleId: fromNullableModuleId(q.moduleId),
    })),
    (a, b) => a.id - b.id
  );

  const nativeEssayPrompts: EssayPrompt[] = essayRows.map((r) => ({
    id: Number(r.id),
    moduleId: fromNullableModuleId(r.module_id),
    quizPackageId: r.quiz_package_id ? String(r.quiz_package_id) : undefined,
    title: String(r.title),
    prompt: String(r.prompt),
    rubricKeywords: parseJson<string[]>(r.rubric_keywords_json, []),
  }));
  const essayPrompts: EssayPrompt[] = mergeById(
    nativeEssayPrompts,
    standaloneFallback.essayPrompts.map((e) => ({
      ...e,
      moduleId: fromNullableModuleId(e.moduleId),
    })),
    (a, b) => a.id - b.id
  );

  const nativeCaseTasks: CaseStudyTask[] = taskRows.map((r) => ({
    id: Number(r.id),
    moduleId: fromNullableModuleId(r.module_id),
    quizPackageId: r.quiz_package_id ? String(r.quiz_package_id) : undefined,
    title: String(r.title),
    scenario: String(r.scenario),
    deliverables: parseJson<string[]>(r.deliverables_json, []),
  }));
  const caseTasks: CaseStudyTask[] = mergeById(
    nativeCaseTasks,
    standaloneFallback.caseTasks.map((t) => ({
      ...t,
      moduleId: fromNullableModuleId(t.moduleId),
    })),
    (a, b) => a.id - b.id
  );

  const nativeCrosswordClues: CrosswordClueItem[] = clueRows.map((r) => ({
    id: Number(r.id),
    moduleId: fromNullableModuleId(r.module_id),
    quizPackageId: r.quiz_package_id ? String(r.quiz_package_id) : undefined,
    number: Number(r.clue_number),
    direction: r.direction as "ACROSS" | "DOWN",
    word: String(r.word),
    wordLength: String(r.word).replace(/\s+/g, "").length,
    clue: String(r.clue),
    row: Number(r.row_idx),
    col: Number(r.col_idx),
    weight: r.weight !== null && r.weight !== undefined ? Number(r.weight) : undefined,
  }));
  const crosswordClues: CrosswordClueItem[] = mergeById(
    nativeCrosswordClues,
    standaloneFallback.crosswordClues.map((c) => ({
      ...c,
      moduleId: fromNullableModuleId(c.moduleId),
    })),
    (a, b) => a.id - b.id
  );

  const nativeSopGames: SopGameChallenge[] = gameRows.map((r) => ({
    id: Number(r.id),
    moduleId: fromNullableModuleId(r.module_id),
    quizPackageId: r.quiz_package_id ? String(r.quiz_package_id) : undefined,
    title: String(r.title),
    description: String(r.description),
    orderedSteps: parseJson<string[]>(r.ordered_steps_json, []),
    stepWeights: r.step_weights_json
      ? parseJson<number[]>(r.step_weights_json, [])
      : undefined,
  }));
  const sopGames: SopGameChallenge[] = mergeById(
    nativeSopGames,
    standaloneFallback.sopGames.map((gItem) => ({
      ...gItem,
      moduleId: fromNullableModuleId(gItem.moduleId),
    })),
    (a, b) => a.id - b.id
  );

  const tieredPrograms: TieredSchoolProgram[] = tieredRows.map((r) => {
    const tpMeta = invitationsMeta.tieredProgramMeta[String(r.id)];
    return {
      id: Number(r.id),
      programCode: String(r.program_code),
      title: String(r.title),
      description: String(r.description),
      targetLevel: r.target_level ? String(r.target_level) : undefined,
      category: r.category ? String(r.category) : undefined,
      ownerTrainerId: String(r.owner_trainer_id),
      status: r.status as TieredSchoolProgram["status"],
      allowPeriodicSessionAdd: Number(r.allow_periodic_session_add) === 1,
      sessions: parseJson(r.sessions_json, []),
      createdBy: String(r.created_by),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
      approvalStatus:
        (r.approval_status as TieredSchoolProgram["approvalStatus"]) ||
        tpMeta?.approvalStatus ||
        (String(r.status) === "Active" ? "Approved" : "Draft"),
      submittedBy: r.submitted_by ? String(r.submitted_by) : tpMeta?.submittedBy,
      submittedForReviewAt: r.submitted_for_review_at
        ? String(r.submitted_for_review_at)
        : tpMeta?.submittedForReviewAt,
      verifiedBy: r.verified_by ? String(r.verified_by) : tpMeta?.verifiedBy,
      verifiedAt: r.verified_at ? String(r.verified_at) : tpMeta?.verifiedAt,
      rejectionReason: r.rejection_reason ? String(r.rejection_reason) : tpMeta?.rejectionReason,
      approvalNotes: r.approval_notes ? String(r.approval_notes) : tpMeta?.approvalNotes,
      ...(tpMeta?.invitedAudience ? { invitedAudience: tpMeta.invitedAudience } : {}),
      ...(tpMeta?.linkedModuleId !== undefined ? { linkedModuleId: tpMeta.linkedModuleId } : {}),
    };
  });

  const schedules: TrainingSchedule[] = schedRows.map((r) => ({
    id: Number(r.id),
    batchCode: String(r.batch_code),
    trainingNameId: Number(r.training_name_id),
    moduleId: Number(r.module_id),
    trainerId: String(r.trainer_id),
    placementId: Number(r.placement_id),
    method: r.method as TrainingSchedule["method"],
    startDate: String(r.start_date),
    endDate: String(r.end_date),
    startTime: String(r.start_time),
    endTime: String(r.end_time),
    durationValue: Number(r.duration_value),
    durationUnit: r.duration_unit as TrainingSchedule["durationUnit"],
    totalHours: Number(r.total_hours),
    roomOrLink: String(r.room_or_link),
    maxQuota: Number(r.max_quota),
    scheduleStatus: r.schedule_status as TrainingSchedule["scheduleStatus"],
    participantEnrollmentIds: parseJson(r.participant_enrollment_ids_json, []),
    attendanceMap: parseJson(r.attendance_map_json, {}),
    attendanceByDate: parseJson(r.attendance_by_date_json, {}),
    attendanceHistory: parseJson(r.attendance_history_json, []),
    overrideUnapprovedReason: r.override_unapproved_reason
      ? String(r.override_unapproved_reason)
      : undefined,
    overrideApprovedBy: r.override_approved_by
      ? String(r.override_approved_by)
      : undefined,
  }));

  const enrollments: UserTrainingEnrollment[] = enrRows.map((r) => ({
    id: Number(r.id),
    traineeId: String(r.trainee_id),
    scheduleId:
      r.schedule_id !== null && r.schedule_id !== undefined ? Number(r.schedule_id) : undefined,
    fullName: String(r.full_name),
    phoneNumber: String(r.phone_number || ""),
    jobPositionId: toNullableFkId(r.job_position_id),
    jobLevelId: toNullableFkId(r.job_level_id),
    placementId: toNullableFkId(r.placement_id),
    gender: toNullableGender(r.gender),
    companyId: toNullableFkId(r.company_id),
    trainingNameId: Number(r.training_name_id),
    method: r.method as UserTrainingEnrollment["method"],
    status: r.status as UserTrainingEnrollment["status"],
    trainerId: String(r.trainer_id),
    durationValue: Number(r.duration_value),
    durationUnit: r.duration_unit as UserTrainingEnrollment["durationUnit"],
    hours: Number(r.hours),
    moduleId: Number(r.module_id),
    finalGrade: Number(r.final_grade),
    quizScores: parseJson(r.quiz_scores_json, { ...DEFAULT_ZERO_WEIGHTS }),
    customCategoryTitles: r.custom_category_titles_json
      ? parseJson(r.custom_category_titles_json, undefined)
      : undefined,
    manualTranscriptEntries: parseJson(r.manual_transcript_entries_json, []),
    essayAnswerText: r.essay_answer_text ? String(r.essay_answer_text) : undefined,
    taskSubmissionUrl: r.task_submission_url ? String(r.task_submission_url) : undefined,
    trainerFeedback: r.trainer_feedback ? String(r.trainer_feedback) : undefined,
    completedMaterialIds: parseJson(r.completed_material_ids_json, []),
    materialNotes: parseJson(r.material_notes_json, {}),
    proctoringViolations: parseJson(r.proctoring_violations_json, []),
    finalExamScore:
      r.final_exam_score !== null && r.final_exam_score !== undefined
        ? Number(r.final_exam_score)
        : undefined,
    finalExamPassed: Number(r.final_exam_passed) === 1,
    finalExamTitle: r.final_exam_title ? String(r.final_exam_title) : undefined,
    isPassed: Number(r.is_passed) === 1,
    certificateNumber: r.certificate_number ? String(r.certificate_number) : undefined,
    certificateStatus: r.certificate_status
      ? (String(r.certificate_status) as UserTrainingEnrollment["certificateStatus"])
      : undefined,
    certificateIssuedAt: r.certificate_issued_at
      ? String(r.certificate_issued_at)
      : undefined,
    certificateRevokedAt: r.certificate_revoked_at
      ? String(r.certificate_revoked_at)
      : undefined,
    certificateRevokedReason: r.certificate_revoked_reason
      ? String(r.certificate_revoked_reason)
      : undefined,
    certificateHistory: parseJson(r.certificate_history_json, []),
    enrolledAt: String(r.enrolled_at),
  }));

  const nativeAssessmentSubmissions: AssessmentSubmissionRecord[] = subRows.map((r) => ({
    id: Number(r.id),
    moduleId: fromNullableModuleId(r.module_id),
    quizPackageId: r.quiz_package_id ? String(r.quiz_package_id) : undefined,
    category: r.category as QuizCategory,
    enrollmentId:
      r.enrollment_id !== null && r.enrollment_id !== undefined
        ? Number(r.enrollment_id)
        : undefined,
    participantName: String(r.participant_name),
    participantUnit: String(r.participant_unit || ""),
    score: Number(r.score),
    rawScore:
      r.raw_score !== null && r.raw_score !== undefined ? Number(r.raw_score) : undefined,
    weightingMode: r.weighting_mode as AssessmentSubmissionRecord["weightingMode"],
    detailSummary: String(r.detail_summary || ""),
    durationSeconds:
      r.duration_seconds !== null && r.duration_seconds !== undefined
        ? Number(r.duration_seconds)
        : undefined,
    submittedAt: String(r.submitted_at),
    answers: r.answers_json ? parseJson(r.answers_json, undefined) : undefined,
    entrySource: (r.entry_source as AssessmentSubmissionRecord["entrySource"]) || "form",
    reviewStatus:
      (r.review_status as AssessmentSubmissionRecord["reviewStatus"]) || "auto",
    suggestedScore:
      r.suggested_score !== null && r.suggested_score !== undefined
        ? Number(r.suggested_score)
        : undefined,
    gradedBy: r.graded_by ? String(r.graded_by) : undefined,
    gradedByName: r.graded_by_name ? String(r.graded_by_name) : undefined,
    gradedAt: r.graded_at ? String(r.graded_at) : undefined,
    isExam: Number(r.is_exam) === 1,
    examMaterialId:
      r.exam_material_id !== null && r.exam_material_id !== undefined
        ? Number(r.exam_material_id)
        : undefined,
    isRemedial: Number(r.is_remedial) === 1,
    remedialNumber:
      r.remedial_number !== null && r.remedial_number !== undefined
        ? Number(r.remedial_number)
        : undefined,
    attemptNumber:
      r.attempt_number !== null && r.attempt_number !== undefined
        ? Number(r.attempt_number)
        : undefined,
    scoreBefore:
      r.score_before !== null && r.score_before !== undefined
        ? Number(r.score_before)
        : undefined,
    scoreAfter:
      r.score_after !== null && r.score_after !== undefined
        ? Number(r.score_after)
        : undefined,
    previousSubmissionId:
      r.previous_submission_id !== null && r.previous_submission_id !== undefined
        ? Number(r.previous_submission_id)
        : undefined,
    trainerNote: r.trainer_note ? String(r.trainer_note) : undefined,
  }));
  const assessmentSubmissions: AssessmentSubmissionRecord[] = mergeById(
    nativeAssessmentSubmissions,
    standaloneFallback.assessmentSubmissions.map((s) => ({
      ...s,
      moduleId: fromNullableModuleId(s.moduleId),
    })),
    (a, b) => b.id - a.id
  );

  const quizAttemptSessions: QuizAttemptSession[] = attemptRows.map((r) => ({
    id: String(r.id),
    enrollmentId: Number(r.enrollment_id),
    traineeId: String(r.trainee_id),
    moduleId: Number(r.module_id),
    quizPackageId: r.quiz_package_id ? String(r.quiz_package_id) : undefined,
    examMaterialId:
      r.exam_material_id !== null && r.exam_material_id !== undefined
        ? Number(r.exam_material_id)
        : undefined,
    isExam: Number(r.is_exam) === 1,
    startedAt: String(r.started_at),
    expiresAt: String(r.expires_at),
    submittedAt: r.submitted_at ? String(r.submitted_at) : undefined,
    status: r.status as QuizAttemptSession["status"],
  }));

  const personalNotesByUserMaterial: Record<string, Record<number, string>> = {};
  for (const nr of noteRows) {
    const uid = String(nr.user_id);
    if (!personalNotesByUserMaterial[uid]) {
      personalNotesByUserMaterial[uid] = {};
    }
    personalNotesByUserMaterial[uid][Number(nr.material_id)] = String(nr.note_text || "");
  }

  const auditLogs: AuditLogItem[] = auditRows.map((r) => ({
    id: Number(r.id),
    userId: String(r.user_id),
    userName: String(r.user_name),
    userRole: r.user_role as AuditLogItem["userRole"],
    actionType: String(r.action_type),
    targetTable: String(r.target_table),
    entityId: r.entity_id ? String(r.entity_id) : undefined,
    oldValues: String(r.old_values || "{}"),
    newValues: String(r.new_values || "{}"),
    reason: r.reason ? String(r.reason) : undefined,
    createdAt: String(r.created_at),
  }));

  const nativeApprovalHistories: ApprovalHistoryEntry[] = approvalHistRows.map((r) => ({
    id: Number(r.id),
    entityType: r.entity_type as ApprovalHistoryEntry["entityType"],
    entityId: String(r.entity_id),
    entityTitle: String(r.entity_title || ""),
    fromStatus: r.from_status as ApprovalHistoryEntry["fromStatus"],
    toStatus: r.to_status as ApprovalHistoryEntry["toStatus"],
    actorId: String(r.actor_id),
    actorName: String(r.actor_name),
    actorRole: r.actor_role as ApprovalHistoryEntry["actorRole"],
    reason: r.reason ? String(r.reason) : undefined,
    metadata: r.metadata_json ? parseJson(r.metadata_json, undefined) : undefined,
    createdAt: String(r.created_at),
  }));
  const approvalHistories: ApprovalHistoryEntry[] =
    nativeApprovalHistories.length > 0
      ? nativeApprovalHistories
      : invitationsMeta.approvalHistories || [];

  const nativeAssessDist: AssessmentDistributionSnapshot[] = assessDistRows.map((r) => ({
    id: String(r.id),
    quizPackageId: String(r.quiz_package_id),
    moduleId: fromNullableModuleId(r.module_id),
    title: String(r.title),
    category: r.category as AssessmentDistributionSnapshot["category"],
    activityType: r.activity_type
      ? (String(r.activity_type) as AssessmentDistributionSnapshot["activityType"])
      : undefined,
    targetConfig: parseJson(r.target_config_json, {
      mode: "all",
      departments: [],
      jobLevelIds: [],
      userIds: [],
    }),
    matchedUserIds: parseJson<string[]>(r.matched_user_ids_json, []),
    matchedCount: Number(r.matched_count || 0),
    status: (r.status as AssessmentDistributionSnapshot["status"]) || "published",
    publishedBy: String(r.published_by),
    publishedByName: String(r.published_by_name),
    publishedAt: String(r.published_at),
    notes: r.notes ? String(r.notes) : undefined,
  }));
  const assessmentDistributions: AssessmentDistributionSnapshot[] =
    nativeAssessDist.length > 0
      ? nativeAssessDist
      : invitationsMeta.assessmentDistributions || [];

  const snapshot: LMSStoreSnapshot = {
    schemaVersion: 3,
    users,
    companies,
    placements,
    jobPositions,
    jobLevels,
    trainingNames,
    modules,
    materials,
    moduleEnabledCategories,
    moduleWeights,
    moduleWeightModes,
    schedules,
    quizPackages,
    mcQuestions,
    essayPrompts,
    caseTasks,
    crosswordClues,
    sopGames,
    assessmentSubmissions,
    quizAttemptSessions,
    enrollments,
    reports: [],
    auditLogs,
    tieredPrograms,
    personalNotesByUserMaterial,
    approvalHistories,
    assessmentDistributions,
    trainerCertifications: trainerCertsList,
    learningAssignments: learningAssignmentsList,
    materialProgressLogs: materialProgressLogsList,
  };

  commitSnapshotCache(snapshot);
  return snapshot;
}

interface DiffResult<T, K> {
  upserts: T[];
  deletedIds: K[];
}

function diffById<T extends { id: K }, K extends string | number>(
  prevList: readonly T[] | undefined,
  nextList: readonly T[]
): DiffResult<T, K> {
  if (!prevList) {
    return { upserts: [...nextList], deletedIds: [] };
  }
  if (prevList === nextList) {
    return { upserts: [], deletedIds: [] };
  }
  const prevMap = new Map<K, T>();
  for (const item of prevList) {
    prevMap.set(item.id, item);
  }
  const nextIds = new Set<K>();
  const upserts: T[] = [];
  for (const item of nextList) {
    nextIds.add(item.id);
    if (prevMap.get(item.id) !== item) {
      upserts.push(item);
    }
  }
  const deletedIds: K[] = [];
  for (const prevItem of prevList) {
    if (!nextIds.has(prevItem.id)) {
      deletedIds.push(prevItem.id);
    }
  }
  return { upserts, deletedIds };
}

export async function writeSnapshotIntoDb(
  snapshot: LMSStoreSnapshot,
  preservedPasswordHashes: Map<string, string> | undefined,
  prevSnapshot: LMSStoreSnapshot
): Promise<void> {
  const compDiff = diffById(prevSnapshot.companies, snapshot.companies);
  const placeDiff = diffById(prevSnapshot.placements, snapshot.placements);
  const posDiff = diffById(prevSnapshot.jobPositions, snapshot.jobPositions);
  const lvlDiff = diffById(prevSnapshot.jobLevels, snapshot.jobLevels);
  const trnDiff = diffById(prevSnapshot.trainingNames, snapshot.trainingNames);

  const rawUserDiff = diffById(prevSnapshot.users, snapshot.users);
  if (preservedPasswordHashes && preservedPasswordHashes.size > 0) {
    const queued = new Set(rawUserDiff.upserts.map((u) => u.id));
    for (const u of snapshot.users) {
      if (!queued.has(u.id) && (u.password || preservedPasswordHashes.has(u.id))) {
        rawUserDiff.upserts.push(u);
      }
    }
  }

  if (rawUserDiff.upserts.length > 0 || rawUserDiff.deletedIds.length > 0) {
    invalidateUserByIdCache();
  }

  const modDiff = diffById(prevSnapshot.modules, snapshot.modules);
  const matDiff = diffById(prevSnapshot.materials, snapshot.materials);
  const pkgDiff = diffById(prevSnapshot.quizPackages, snapshot.quizPackages);
  const mcDiff = diffById(prevSnapshot.mcQuestions, snapshot.mcQuestions);
  const essayDiff = diffById(prevSnapshot.essayPrompts, snapshot.essayPrompts);
  const taskDiff = diffById(prevSnapshot.caseTasks, snapshot.caseTasks);
  const clueDiff = diffById(prevSnapshot.crosswordClues, snapshot.crosswordClues);
  const gameDiff = diffById(prevSnapshot.sopGames, snapshot.sopGames);
  const tieredDiff = diffById(
    prevSnapshot.tieredPrograms || [],
    snapshot.tieredPrograms || []
  );
  const schedDiff = diffById(prevSnapshot.schedules, snapshot.schedules);
  const enrDiff = diffById(prevSnapshot.enrollments, snapshot.enrollments);
  const subDiff = diffById(
    prevSnapshot.assessmentSubmissions,
    snapshot.assessmentSubmissions
  );
  const attemptDiff = diffById(
    prevSnapshot.quizAttemptSessions || [],
    snapshot.quizAttemptSessions || []
  );

  // Track standalone quiz store (system_meta fallback when module_id NOT NULL is not dropped yet)
  const hasQuizCollectionChanges =
    pkgDiff.upserts.length > 0 ||
    pkgDiff.deletedIds.length > 0 ||
    mcDiff.upserts.length > 0 ||
    mcDiff.deletedIds.length > 0 ||
    essayDiff.upserts.length > 0 ||
    essayDiff.deletedIds.length > 0 ||
    taskDiff.upserts.length > 0 ||
    taskDiff.deletedIds.length > 0 ||
    clueDiff.upserts.length > 0 ||
    clueDiff.deletedIds.length > 0 ||
    gameDiff.upserts.length > 0 ||
    gameDiff.deletedIds.length > 0 ||
    subDiff.upserts.length > 0 ||
    subDiff.deletedIds.length > 0;

  let standaloneStore: StandaloneQuizStore | null = null;
  let standaloneStoreExisted = false;
  let standaloneStoreDirty = false;
  const staleNativeDeletes = {
    assessment_submissions: [] as number[],
    sop_games: [] as number[],
    crossword_clues: [] as number[],
    case_tasks: [] as number[],
    essay_prompts: [] as number[],
    mc_questions: [] as number[],
    quiz_packages: [] as string[],
  };

  async function ensureStandaloneStore(): Promise<StandaloneQuizStore> {
    if (standaloneStore) return standaloneStore;
    const row = await supabaseSelectSingle<{ meta_value: string }>("system_meta", {
      select: "meta_value",
      filters: [["meta_key", `eq.${STANDALONE_QUIZ_META_KEY}`]],
    }).catch(() => null);
    standaloneStoreExisted = Boolean(row);
    standaloneStore = parseStandaloneQuizStore(row?.meta_value);
    return standaloneStore;
  }

  async function persistQuizCollection<
    T extends { id: K; moduleId: number },
    K extends string | number,
    C extends keyof StandaloneQuizStore
  >(params: {
    collection: C;
    tableName: keyof typeof staleNativeDeletes;
    upserts: T[];
    prevList: readonly T[];
    upsertNative: (rows: T[]) => Promise<void>;
  }): Promise<void> {
    const { collection, tableName, upserts, prevList, upsertNative } = params;
    if (upserts.length === 0) return;

    const nativeItems = upserts.filter((item) => toNullableModuleId(item.moduleId) !== null);
    const standaloneItems = upserts.filter((item) => toNullableModuleId(item.moduleId) === null);
    const prevPositiveIds = new Set<K>(
      prevList.filter((item) => toNullableModuleId(item.moduleId) !== null).map((item) => item.id)
    );
    const movedToFallback: T[] = [];
    const savedNativelyIds: K[] = [];

    if (nativeItems.length > 0) {
      try {
        await upsertNative(nativeItems);
        savedNativelyIds.push(...nativeItems.map((i) => i.id));
      } catch (err) {
        if (isNullableModuleConstraintError(err)) {
          movedToFallback.push(...nativeItems);
        } else {
          throw err;
        }
      }
    }

    if (standaloneItems.length > 0) {
      try {
        await upsertNative(standaloneItems);
        savedNativelyIds.push(...standaloneItems.map((i) => i.id));
      } catch (err) {
        if (isNullableModuleConstraintError(err)) {
          movedToFallback.push(...standaloneItems);
          for (const item of standaloneItems) {
            if (prevPositiveIds.has(item.id)) {
              (staleNativeDeletes[tableName] as K[]).push(item.id);
            }
          }
        } else {
          throw err;
        }
      }
    }

    if (movedToFallback.length > 0) {
      const store = await ensureStandaloneStore();
      store[collection] = upsertItemsIntoCollection(
        store[collection] as unknown as T[],
        movedToFallback
      ) as unknown as StandaloneQuizStore[C];
      standaloneStoreDirty = true;
    }

    if (savedNativelyIds.length > 0) {
      const store = await ensureStandaloneStore();
      const res = removeIdsFromCollection(
        store[collection] as unknown as T[],
        savedNativelyIds
      );
      if (res.changed) {
        store[collection] = res.next as unknown as StandaloneQuizStore[C];
        standaloneStoreDirty = true;
      }
    }
  }

  // 1. Delete removed child rows in strict child-before-parent FK order
  await supabaseDeleteByIds("quiz_attempt_sessions", "id", attemptDiff.deletedIds);
  await supabaseDeleteByIds("personal_notes", "user_id", rawUserDiff.deletedIds);
  await supabaseDeleteByIds("assessment_submissions", "id", subDiff.deletedIds);
  await supabaseDeleteByIds("enrollments", "id", enrDiff.deletedIds);
  await supabaseDeleteByIds("schedules", "id", schedDiff.deletedIds);
  await supabaseDeleteByIds("tiered_programs", "id", tieredDiff.deletedIds);
  await supabaseDeleteByIds("sop_games", "id", gameDiff.deletedIds);
  await supabaseDeleteByIds("crossword_clues", "id", clueDiff.deletedIds);
  await supabaseDeleteByIds("case_tasks", "id", taskDiff.deletedIds);
  await supabaseDeleteByIds("essay_prompts", "id", essayDiff.deletedIds);
  await supabaseDeleteByIds("mc_questions", "id", mcDiff.deletedIds);
  await supabaseDeleteByIds("quiz_packages", "id", pkgDiff.deletedIds);
  await supabaseDeleteByIds("module_materials", "id", matDiff.deletedIds);
  await supabaseDeleteByIds("module_weight_configs", "module_id", modDiff.deletedIds);
  await supabaseDeleteByIds("modules", "id", modDiff.deletedIds);

  if (
    hasQuizCollectionChanges &&
    (subDiff.deletedIds.length > 0 ||
      gameDiff.deletedIds.length > 0 ||
      clueDiff.deletedIds.length > 0 ||
      taskDiff.deletedIds.length > 0 ||
      essayDiff.deletedIds.length > 0 ||
      mcDiff.deletedIds.length > 0 ||
      pkgDiff.deletedIds.length > 0)
  ) {
    const store = await ensureStandaloneStore();
    const rSub = removeIdsFromCollection(store.assessmentSubmissions, subDiff.deletedIds);
    const rGame = removeIdsFromCollection(store.sopGames, gameDiff.deletedIds);
    const rClue = removeIdsFromCollection(store.crosswordClues, clueDiff.deletedIds);
    const rTask = removeIdsFromCollection(store.caseTasks, taskDiff.deletedIds);
    const rEssay = removeIdsFromCollection(store.essayPrompts, essayDiff.deletedIds);
    const rMc = removeIdsFromCollection(store.mcQuestions, mcDiff.deletedIds);
    const rPkg = removeIdsFromCollection(store.quizPackages, pkgDiff.deletedIds);
    if (
      rSub.changed ||
      rGame.changed ||
      rClue.changed ||
      rTask.changed ||
      rEssay.changed ||
      rMc.changed ||
      rPkg.changed
    ) {
      store.assessmentSubmissions = rSub.next;
      store.sopGames = rGame.next;
      store.crosswordClues = rClue.next;
      store.caseTasks = rTask.next;
      store.essayPrompts = rEssay.next;
      store.mcQuestions = rMc.next;
      store.quizPackages = rPkg.next;
      standaloneStoreDirty = true;
    }
  }

  // 2. Upsert master reference tables first
  if (compDiff.upserts.length > 0) {
    await supabaseUpsert(
      "companies",
      compDiff.upserts.map((c) => ({
        id: c.id,
        company_code: c.companyCode,
        company_name: c.companyName,
        is_active: c.isActive ? 1 : 0,
      })),
      "id"
    );
  }

  if (placeDiff.upserts.length > 0) {
    await supabaseUpsert(
      "placements",
      placeDiff.upserts.map((p) => ({
        id: p.id,
        placement_name: p.placementName,
        region: p.region,
        is_active: p.isActive ? 1 : 0,
      })),
      "id"
    );
  }

  if (posDiff.upserts.length > 0) {
    await supabaseUpsert(
      "job_positions",
      posDiff.upserts.map((p) => ({
        id: p.id,
        position_name: p.positionName,
        department: p.department,
        is_active: p.isActive ? 1 : 0,
      })),
      "id"
    );
  }

  if (lvlDiff.upserts.length > 0) {
    await supabaseUpsert(
      "job_levels",
      lvlDiff.upserts.map((l) => ({
        id: l.id,
        level_name: l.levelName,
        level_rank: l.levelRank,
        is_active: l.isActive ? 1 : 0,
      })),
      "id"
    );
  }

  if (trnDiff.upserts.length > 0) {
    await supabaseUpsert(
      "training_names",
      trnDiff.upserts.map((t) => ({
        id: t.id,
        training_code: t.trainingCode,
        training_title: t.trainingTitle,
        default_method: t.defaultMethod,
        is_active: t.isActive ? 1 : 0,
      })),
      "id"
    );
  }

  // 3. Upsert users (preserving password_hash on non-password profile updates)
  if (rawUserDiff.upserts.length > 0) {
    const usersWithHash: Array<Record<string, unknown>> = [];
    const usersKeepHash: UserAccount[] = [];

    for (const u of rawUserDiff.upserts) {
      const rawPw = u.password?.trim();
      const explicitFromMap = preservedPasswordHashes?.get(u.id);
      if (rawPw || explicitFromMap) {
        const pwHash =
          rawPw && isStoredPasswordHash(rawPw)
            ? rawPw
            : rawPw
              ? hashPasswordScrypt(rawPw)
              : explicitFromMap!;
        usersWithHash.push({
          id: u.id,
          username: u.username ?? null,
          full_name: u.fullName,
          email: u.email.toLowerCase(),
          phone_number: u.phoneNumber || "",
          role: u.role,
          gender: toNullableGender(u.gender) ?? null,
          company_id: toDbNullableFkId(u.companyId),
          placement_id: toDbNullableFkId(u.placementId),
          job_position_id: toDbNullableFkId(u.jobPositionId),
          job_level_id: toDbNullableFkId(u.jobLevelId),
          division: u.division?.trim() || null,
          profile_photo_url: u.profilePhotoUrl ?? null,
          is_active: u.isActive ? 1 : 0,
          account_status: u.accountStatus || "Active",
          profile_status: u.profileStatus || "Incomplete",
          last_login_at: u.lastLoginAt ?? null,
          has_local_password: u.hasLocalPassword === false ? 0 : 1,
          password_hash: pwHash,
          created_at: u.createdAt,
        });
      } else {
        usersKeepHash.push(u);
      }
    }

    if (usersWithHash.length > 0) {
      await supabaseUpsert("users", usersWithHash, "id").catch(async (err) => {
        if (!isMissingSchemaError(err)) throw err;
        const strippedV6 = usersWithHash.map(
          ({ profile_status: _ps, last_login_at: _lla, ...rest }) => {
            void _ps;
            void _lla;
            return rest;
          }
        );
        await supabaseUpsert("users", strippedV6, "id").catch(async (err2) => {
          if (!isMissingSchemaError(err2)) throw err2;
          const stripped = strippedV6.map(
            ({
              username: _un,
              account_status: _as,
              has_local_password: _hlp,
              profile_photo_url: _omit,
              ...rest
            }) => {
              void _un;
              void _as;
              void _hlp;
              void _omit;
              return rest;
            }
          );
          await supabaseUpsert("users", stripped, "id");
        });
      });
    }

    if (usersKeepHash.length > 0) {
      const existingIds = new Set(prevSnapshot.users.map((x) => x.id));
      for (const u of usersKeepHash) {
        if (!existingIds.has(u.id)) {
          throw new Error(
            `Password hash wajib disediakan saat membuat akun baru (${u.email}).`
          );
        }
        const updateBase = {
          full_name: u.fullName,
          email: u.email.toLowerCase(),
          phone_number: u.phoneNumber || "",
          role: u.role,
          gender: toNullableGender(u.gender) ?? null,
          company_id: toDbNullableFkId(u.companyId),
          placement_id: toDbNullableFkId(u.placementId),
          job_position_id: toDbNullableFkId(u.jobPositionId),
          job_level_id: toDbNullableFkId(u.jobLevelId),
          division: u.division?.trim() || null,
          is_active: u.isActive ? 1 : 0,
        };
        await supabaseUpdate("users", [["id", `eq.${u.id}`]], {
          ...updateBase,
          username: u.username ?? null,
          account_status: u.accountStatus || "Active",
          profile_status: u.profileStatus || "Incomplete",
          profile_photo_url: u.profilePhotoUrl ?? null,
        }).catch(async (err) => {
          if (!isMissingSchemaError(err)) throw err;
          await supabaseUpdate("users", [["id", `eq.${u.id}`]], {
            ...updateBase,
            username: u.username ?? null,
            account_status: u.accountStatus || "Active",
            profile_photo_url: u.profilePhotoUrl ?? null,
          }).catch(async (err2) => {
            if (!isMissingSchemaError(err2)) throw err2;
            await supabaseUpdate("users", [["id", `eq.${u.id}`]], updateBase);
          });
        });
      }
    }
  }

  // 4. Modules & Weight configs
  if (modDiff.upserts.length > 0) {
    const modRowsFull = modDiff.upserts.map((m) => ({
      id: m.id,
      module_code: m.moduleCode,
      training_name_id: m.trainingNameId,
      module_title: m.moduleTitle,
      syllabus_summary: m.syllabusSummary || "",
      learning_objectives: m.learningObjectives ?? null,
      category: m.category ?? null,
      level: m.level ?? null,
      version: m.version ?? 1,
      owner_trainer_id: m.ownerTrainerId ?? null,
      prerequisite_module_ids_json: JSON.stringify(m.prerequisiteModuleIds || []),
      total_materials: m.totalMaterials ?? 0,
      standard_hours: m.standardHours,
      passing_grade: m.passingGrade,
      created_by: m.createdBy,
      verification_status: m.verificationStatus,
      submitted_by: m.submittedBy ?? null,
      submitted_for_review_at: m.submittedForReviewAt ?? null,
      verified_by: m.verifiedBy ?? null,
      verified_at: m.verifiedAt ?? null,
      rejection_reason: m.rejectionReason ?? null,
      approval_notes: m.approvalNotes ?? null,
      approved_snapshot_hash: m.approvedSnapshotHash ?? null,
      created_at: m.createdAt,
      lock_task_until_materials_completed: m.lockTaskUntilMaterialsCompleted ? 1 : 0,
      require_sequential_materials: m.requireSequentialMaterials === false ? 0 : 1,
      transcript_category_labels_json: m.transcriptCategoryLabels
        ? JSON.stringify(m.transcriptCategoryLabels)
        : null,
    }));
    try {
      await supabaseUpsert("modules", modRowsFull, "id");
    } catch (err) {
      if (!isMissingSchemaError(err)) throw err;
      await supabaseUpsert(
        "modules",
        modRowsFull.map(
          ({
            submitted_by: _sb,
            submitted_for_review_at: _sfr,
            approval_notes: _an,
            approved_snapshot_hash: _ash,
            require_sequential_materials: _rsm,
            ...base
          }) => {
            void _rsm;
            return base;
          }
        ),
        "id"
      );
    }
  }

  const weightMapsChanged =
    modDiff.upserts.length > 0 ||
    prevSnapshot.moduleEnabledCategories !== snapshot.moduleEnabledCategories ||
    prevSnapshot.moduleWeights !== snapshot.moduleWeights ||
    prevSnapshot.moduleWeightModes !== snapshot.moduleWeightModes;
  if (weightMapsChanged && snapshot.modules.length > 0) {
    const weightUpserts: Array<Record<string, unknown>> = [];
    for (const m of snapshot.modules) {
      const modChanged =
        modDiff.upserts.some((x) => x.id === m.id) ||
        prevSnapshot.moduleEnabledCategories[m.id] !== snapshot.moduleEnabledCategories[m.id] ||
        prevSnapshot.moduleWeights[m.id] !== snapshot.moduleWeights[m.id] ||
        prevSnapshot.moduleWeightModes[m.id] !== snapshot.moduleWeightModes[m.id];
      if (!modChanged) continue;
      weightUpserts.push({
        module_id: m.id,
        enabled_categories_json: JSON.stringify(snapshot.moduleEnabledCategories[m.id] || []),
        weights_json: JSON.stringify(snapshot.moduleWeights[m.id] || DEFAULT_ZERO_WEIGHTS),
        weight_modes_json: JSON.stringify(
          snapshot.moduleWeightModes[m.id] || DEFAULT_MODULE_WEIGHT_CONFIG
        ),
      });
    }
    if (weightUpserts.length > 0) {
      await supabaseUpsert("module_weight_configs", weightUpserts, "module_id");
    }
  }

  if (matDiff.upserts.length > 0) {
    const matRowsFull = matDiff.upserts.map((mat) => ({
      id: mat.id,
      module_id: mat.moduleId,
      material_title: mat.materialTitle,
      content_type: mat.contentType,
      content_url: mat.contentUrl || "",
      description: mat.description ?? null,
      content_body: mat.contentBody ?? null,
      sequence_order: mat.sequenceOrder,
      estimated_minutes: mat.estimatedMinutes,
      is_mandatory: mat.isMandatory === false ? 0 : 1,
      quiz_id: mat.quizId !== undefined ? String(mat.quizId) : null,
      is_exam: mat.isExam ? 1 : 0,
      requires_all_prior_completed: mat.requiresAllPriorCompleted ? 1 : 0,
      quiz_lock_type: mat.quizLockType || "none",
      quiz_is_manually_unlocked: mat.quizIsManuallyUnlocked ? 1 : 0,
      required_material_title: mat.requiredMaterialTitle ?? null,
      zoom_meeting_title: mat.zoomMeetingTitle ?? null,
      exam_gating_mode: mat.examGatingMode ?? null,
      required_checkpoint_order: mat.requiredCheckpointOrder ?? null,
      required_checkpoint_title: mat.requiredCheckpointTitle ?? null,
      passing_grade: mat.passingGrade ?? null,
      prerequisite_mode: mat.prerequisiteMode || "sequential",
      prerequisite_material_ids_json: JSON.stringify(mat.prerequisiteMaterialIds || []),
      require_quiz_pass: mat.requireQuizPass ? 1 : 0,
      require_task_approval: mat.requireTaskApproval ? 1 : 0,
      require_attendance: mat.requireAttendance ? 1 : 0,
      require_evaluation: mat.requireEvaluation ? 1 : 0,
    }));
    await supabaseUpsert("module_materials", matRowsFull, "id").catch(async (err) => {
      if (!isMissingSchemaError(err)) throw err;
      await supabaseUpsert(
        "module_materials",
        matRowsFull.map(
          ({
            prerequisite_mode: _pm,
            prerequisite_material_ids_json: _pmi,
            require_quiz_pass: _rqp,
            require_task_approval: _rta,
            require_attendance: _ra,
            require_evaluation: _re,
            ...base
          }) => {
            void _pm;
            void _pmi;
            void _rqp;
            void _rta;
            void _ra;
            void _re;
            return base;
          }
        ),
        "id"
      );
    });
    for (const mat of matDiff.upserts) {
      if (mat.contentUrl && mat.contentUrl.includes("/api/materials/file/")) {
        await linkUploadedFileToMaterialInDb({
          contentUrl: mat.contentUrl,
          moduleId: mat.moduleId,
          materialId: mat.id,
        }).catch(() => undefined);
      }
    }
  }

  if (pkgDiff.upserts.length > 0) {
    await persistQuizCollection({
      collection: "quizPackages",
      tableName: "quiz_packages",
      upserts: pkgDiff.upserts,
      prevList: prevSnapshot.quizPackages,
      upsertNative: async (items) => {
        const rowsWithShareCode = items.map((pkg) => {
          const cleanLinked = Array.isArray(pkg.linkedModuleIds)
            ? pkg.linkedModuleIds.map(Number).filter((x) => Number.isInteger(x) && x > 0)
            : [];
          return {
            id: pkg.id,
            module_id: toNullableModuleId(pkg.moduleId),
            linked_module_ids_json: JSON.stringify(cleanLinked),
            category: pkg.category,
            title: pkg.title,
            description: pkg.description ?? null,
            instructions: pkg.instructions ?? null,
            estimated_minutes: pkg.estimatedMinutes,
            passing_grade: pkg.passingGrade,
            attempt_limit: pkg.attemptLimit ?? 0,
            share_code: pkg.shareCode || deriveQuizShareCode(pkg.id),
            created_by: pkg.createdBy,
            created_at: pkg.createdAt,
            approval_status: pkg.approvalStatus || "Approved",
            submitted_by: pkg.submittedBy ?? null,
            submitted_for_review_at: pkg.submittedForReviewAt ?? null,
            verified_by: pkg.verifiedBy ?? null,
            verified_at: pkg.verifiedAt ?? null,
            rejection_reason: pkg.rejectionReason ?? null,
            difficulty: pkg.difficulty ?? "Sedang",
            question_count: pkg.questionCount ?? 0,
            start_at: pkg.startAt ?? null,
            end_at: pkg.endAt ?? null,
            activity_type: pkg.activityType ?? null,
            rubric_json: pkg.rubricCriteria ? JSON.stringify(pkg.rubricCriteria) : null,
            attachment_url: pkg.attachmentUrl ?? null,
            submission_format: pkg.submissionFormat ?? null,
            due_at: pkg.dueAt ?? null,
            target_config_json: pkg.invitedAudience ? JSON.stringify(pkg.invitedAudience) : null,
            games_config_json: pkg.gamesConfig ? JSON.stringify(pkg.gamesConfig) : null,
          };
        });
        try {
          await supabaseUpsert("quiz_packages", rowsWithShareCode, "id");
        } catch (err) {
          if (isMissingSchemaError(err)) {
            await supabaseUpsert(
              "quiz_packages",
              rowsWithShareCode.map((row) => ({
                id: row.id,
                module_id: row.module_id,
                linked_module_ids_json: row.linked_module_ids_json,
                category: row.category,
                title: row.title,
                description: row.description,
                instructions: row.instructions,
                estimated_minutes: row.estimated_minutes,
                passing_grade: row.passing_grade,
                attempt_limit: row.attempt_limit,
                share_code: row.share_code,
                created_by: row.created_by,
                created_at: row.created_at,
              })),
              "id"
            ).catch(async (err2) => {
              if (!isMissingSchemaError(err2)) throw err2;
              await supabaseUpsert(
                "quiz_packages",
                rowsWithShareCode.map((row) => ({
                  id: row.id,
                  module_id: row.module_id,
                  linked_module_ids_json: row.linked_module_ids_json,
                  category: row.category,
                  title: row.title,
                  description: row.description,
                  instructions: row.instructions,
                  estimated_minutes: row.estimated_minutes,
                  passing_grade: row.passing_grade,
                  attempt_limit: row.attempt_limit,
                  created_by: row.created_by,
                  created_at: row.created_at,
                })),
                "id"
              );
            });
          } else {
            throw err;
          }
        }
      },
    });
  }

  if (mcDiff.upserts.length > 0) {
    await persistQuizCollection({
      collection: "mcQuestions",
      tableName: "mc_questions",
      upserts: mcDiff.upserts,
      prevList: prevSnapshot.mcQuestions,
      upsertNative: async (items) => {
        await supabaseUpsert(
          "mc_questions",
          items.map((q) => ({
            id: q.id,
            module_id: toNullableModuleId(q.moduleId),
            quiz_package_id: q.quizPackageId ?? null,
            question: q.question,
            options_json: JSON.stringify(q.options),
            correct_index: q.correctIndex,
            weight: q.weight ?? null,
          })),
          "id"
        );
      },
    });
  }

  if (essayDiff.upserts.length > 0) {
    await persistQuizCollection({
      collection: "essayPrompts",
      tableName: "essay_prompts",
      upserts: essayDiff.upserts,
      prevList: prevSnapshot.essayPrompts,
      upsertNative: async (items) => {
        await supabaseUpsert(
          "essay_prompts",
          items.map((e) => ({
            id: e.id,
            module_id: toNullableModuleId(e.moduleId),
            quiz_package_id: e.quizPackageId ?? null,
            title: e.title,
            prompt: e.prompt,
            rubric_keywords_json: JSON.stringify(e.rubricKeywords || []),
          })),
          "id"
        );
      },
    });
  }

  if (taskDiff.upserts.length > 0) {
    await persistQuizCollection({
      collection: "caseTasks",
      tableName: "case_tasks",
      upserts: taskDiff.upserts,
      prevList: prevSnapshot.caseTasks,
      upsertNative: async (items) => {
        await supabaseUpsert(
          "case_tasks",
          items.map((t) => ({
            id: t.id,
            module_id: toNullableModuleId(t.moduleId),
            quiz_package_id: t.quizPackageId ?? null,
            title: t.title,
            scenario: t.scenario,
            deliverables_json: JSON.stringify(t.deliverables || []),
          })),
          "id"
        );
      },
    });
  }

  if (clueDiff.upserts.length > 0) {
    await persistQuizCollection({
      collection: "crosswordClues",
      tableName: "crossword_clues",
      upserts: clueDiff.upserts,
      prevList: prevSnapshot.crosswordClues,
      upsertNative: async (items) => {
        await supabaseUpsert(
          "crossword_clues",
          items.map((c) => ({
            id: c.id,
            module_id: toNullableModuleId(c.moduleId),
            quiz_package_id: c.quizPackageId ?? null,
            clue_number: c.number,
            direction: c.direction,
            word: c.word,
            clue: c.clue,
            row_idx: c.row,
            col_idx: c.col,
            weight: c.weight ?? null,
          })),
          "id"
        );
      },
    });
  }

  if (gameDiff.upserts.length > 0) {
    await persistQuizCollection({
      collection: "sopGames",
      tableName: "sop_games",
      upserts: gameDiff.upserts,
      prevList: prevSnapshot.sopGames,
      upsertNative: async (items) => {
        await supabaseUpsert(
          "sop_games",
          items.map((gItem) => ({
            id: gItem.id,
            module_id: toNullableModuleId(gItem.moduleId),
            quiz_package_id: gItem.quizPackageId ?? null,
            title: gItem.title,
            description: gItem.description,
            ordered_steps_json: JSON.stringify(gItem.orderedSteps || []),
            step_weights_json: gItem.stepWeights ? JSON.stringify(gItem.stepWeights) : null,
          })),
          "id"
        );
      },
    });
  }

  if (tieredDiff.upserts.length > 0) {
    const tieredRowsFull = tieredDiff.upserts.map((tp) => ({
      id: tp.id,
      program_code: tp.programCode,
      title: tp.title,
      description: tp.description,
      target_level: tp.targetLevel ?? null,
      category: tp.category ?? null,
      owner_trainer_id: tp.ownerTrainerId,
      status: tp.status,
      approval_status: tp.approvalStatus || (tp.status === "Active" ? "Approved" : "Draft"),
      submitted_by: tp.submittedBy ?? null,
      submitted_for_review_at: tp.submittedForReviewAt ?? null,
      verified_by: tp.verifiedBy ?? null,
      verified_at: tp.verifiedAt ?? null,
      rejection_reason: tp.rejectionReason ?? null,
      approval_notes: tp.approvalNotes ?? null,
      allow_periodic_session_add: tp.allowPeriodicSessionAdd ? 1 : 0,
      sessions_json: JSON.stringify(tp.sessions || []),
      created_by: tp.createdBy,
      created_at: tp.createdAt,
      updated_at: tp.updatedAt,
    }));
    try {
      await supabaseUpsert("tiered_programs", tieredRowsFull, "id");
    } catch (err) {
      if (!isMissingSchemaError(err)) throw err;
      await supabaseUpsert(
        "tiered_programs",
        tieredRowsFull.map(
          ({
            approval_status: _as,
            submitted_by: _sb,
            submitted_for_review_at: _sf,
            verified_by: _vb,
            verified_at: _va,
            rejection_reason: _rr,
            approval_notes: _an,
            ...base
          }) => base
        ),
        "id"
      );
    }
  }

  if (schedDiff.upserts.length > 0) {
    await supabaseUpsert(
      "schedules",
      schedDiff.upserts.map((s) => ({
        id: s.id,
        batch_code: s.batchCode,
        training_name_id: s.trainingNameId,
        module_id: s.moduleId,
        trainer_id: s.trainerId,
        placement_id: s.placementId,
        method: s.method,
        start_date: s.startDate,
        end_date: s.endDate,
        start_time: s.startTime,
        end_time: s.endTime,
        duration_value: s.durationValue,
        duration_unit: s.durationUnit,
        total_hours: s.totalHours,
        room_or_link: s.roomOrLink,
        max_quota: s.maxQuota,
        schedule_status: s.scheduleStatus,
        participant_enrollment_ids_json: JSON.stringify(s.participantEnrollmentIds || []),
        attendance_map_json: JSON.stringify(s.attendanceMap || {}),
        attendance_by_date_json: JSON.stringify(s.attendanceByDate || {}),
        attendance_history_json: JSON.stringify(s.attendanceHistory || []),
        override_unapproved_reason: s.overrideUnapprovedReason ?? null,
        override_approved_by: s.overrideApprovedBy ?? null,
      })),
      "id"
    );
  }

  if (enrDiff.upserts.length > 0) {
    await supabaseUpsert(
      "enrollments",
      enrDiff.upserts.map((e) => ({
        id: e.id,
        trainee_id: e.traineeId,
        schedule_id: e.scheduleId ?? null,
        full_name: e.fullName,
        phone_number: e.phoneNumber || "",
        job_position_id: toDbNullableFkId(e.jobPositionId),
        job_level_id: toDbNullableFkId(e.jobLevelId),
        placement_id: toDbNullableFkId(e.placementId),
        gender: toNullableGender(e.gender) ?? null,
        company_id: toDbNullableFkId(e.companyId),
        training_name_id: e.trainingNameId,
        method: e.method,
        status: e.status,
        trainer_id: e.trainerId,
        duration_value: e.durationValue,
        duration_unit: e.durationUnit,
        hours: e.hours,
        module_id: e.moduleId,
        final_grade: e.finalGrade,
        quiz_scores_json: JSON.stringify(e.quizScores || {}),
        custom_category_titles_json: e.customCategoryTitles
          ? JSON.stringify(e.customCategoryTitles)
          : null,
        manual_transcript_entries_json: JSON.stringify(e.manualTranscriptEntries || []),
        essay_answer_text: e.essayAnswerText ?? null,
        task_submission_url: e.taskSubmissionUrl ?? null,
        trainer_feedback: e.trainerFeedback ?? null,
        completed_material_ids_json: JSON.stringify(e.completedMaterialIds || []),
        material_notes_json: JSON.stringify(e.materialNotes || {}),
        proctoring_violations_json: JSON.stringify(e.proctoringViolations || []),
        final_exam_score: e.finalExamScore ?? null,
        final_exam_passed: e.finalExamPassed ? 1 : 0,
        final_exam_title: e.finalExamTitle ?? null,
        is_passed: e.isPassed ? 1 : 0,
        certificate_number: e.certificateNumber ?? null,
        certificate_status: e.certificateStatus ?? null,
        certificate_issued_at: e.certificateIssuedAt ?? null,
        certificate_revoked_at: e.certificateRevokedAt ?? null,
        certificate_revoked_reason: e.certificateRevokedReason ?? null,
        certificate_history_json: JSON.stringify(e.certificateHistory || []),
        enrolled_at: e.enrolledAt,
      })),
      "id"
    );
  }

  if (subDiff.upserts.length > 0) {
    await persistQuizCollection({
      collection: "assessmentSubmissions",
      tableName: "assessment_submissions",
      upserts: subDiff.upserts,
      prevList: prevSnapshot.assessmentSubmissions,
      upsertNative: async (items) => {
        await supabaseUpsert(
          "assessment_submissions",
          items.map((s) => ({
            id: s.id,
            module_id: toNullableModuleId(s.moduleId),
            quiz_package_id: s.quizPackageId ?? null,
            category: s.category,
            enrollment_id: s.enrollmentId ?? null,
            participant_name: s.participantName,
            participant_unit: s.participantUnit || "",
            score: s.score,
            raw_score: s.rawScore ?? null,
            weighting_mode: s.weightingMode,
            detail_summary: s.detailSummary || "",
            duration_seconds: s.durationSeconds ?? null,
            submitted_at: s.submittedAt,
            answers_json: s.answers ? JSON.stringify(s.answers) : null,
            entry_source: s.entrySource || "form",
            review_status: s.reviewStatus || "auto",
            suggested_score: s.suggestedScore ?? null,
            graded_by: s.gradedBy ?? null,
            graded_by_name: s.gradedByName ?? null,
            graded_at: s.gradedAt ?? null,
            is_exam: s.isExam ? 1 : 0,
            exam_material_id: s.examMaterialId ?? null,
            is_remedial: s.isRemedial ? 1 : 0,
            remedial_number: s.remedialNumber ?? null,
            attempt_number: s.attemptNumber ?? null,
            score_before: s.scoreBefore ?? null,
            score_after: s.scoreAfter ?? null,
            previous_submission_id: s.previousSubmissionId ?? null,
            trainer_note: s.trainerNote ?? null,
          })),
          "id"
        );
      },
    });
  }

  if (standaloneStoreDirty && standaloneStore) {
    if (isStandaloneQuizStoreEmpty(standaloneStore)) {
      if (standaloneStoreExisted) {
        await supabaseDelete("system_meta", [
          ["meta_key", `eq.${STANDALONE_QUIZ_META_KEY}`],
        ]);
      }
    } else {
      await supabaseUpsert(
        "system_meta",
        [
          {
            meta_key: STANDALONE_QUIZ_META_KEY,
            meta_value: JSON.stringify(standaloneStore),
            updated_at: new Date().toISOString(),
          },
        ],
        "meta_key"
      );
    }

    // Remove stale native rows only AFTER fallback rows are safely saved in system_meta
    await supabaseDeleteByIds(
      "assessment_submissions",
      "id",
      staleNativeDeletes.assessment_submissions
    );
    await supabaseDeleteByIds("sop_games", "id", staleNativeDeletes.sop_games);
    await supabaseDeleteByIds(
      "crossword_clues",
      "id",
      staleNativeDeletes.crossword_clues
    );
    await supabaseDeleteByIds("case_tasks", "id", staleNativeDeletes.case_tasks);
    await supabaseDeleteByIds(
      "essay_prompts",
      "id",
      staleNativeDeletes.essay_prompts
    );
    await supabaseDeleteByIds(
      "mc_questions",
      "id",
      staleNativeDeletes.mc_questions
    );
    await supabaseDeleteByIds(
      "quiz_packages",
      "id",
      staleNativeDeletes.quiz_packages
    );
  }

  if (
    modDiff.upserts.length > 0 ||
    modDiff.deletedIds.length > 0 ||
    matDiff.upserts.length > 0 ||
    matDiff.deletedIds.length > 0 ||
    tieredDiff.upserts.length > 0 ||
    tieredDiff.deletedIds.length > 0 ||
    pkgDiff.upserts.length > 0 ||
    pkgDiff.deletedIds.length > 0 ||
    prevSnapshot.approvalHistories !== snapshot.approvalHistories ||
    prevSnapshot.assessmentDistributions !== snapshot.assessmentDistributions
  ) {
    const prevInvMeta = JSON.stringify(buildInvitationsMetaFromSnapshot(prevSnapshot));
    const nextInvMetaObj = buildInvitationsMetaFromSnapshot(snapshot);
    const nextInvMeta = JSON.stringify(nextInvMetaObj);
    if (prevInvMeta !== nextInvMeta) {
      await supabaseUpsert(
        "system_meta",
        [
          {
            meta_key: LMS_INVITATIONS_META_KEY,
            meta_value: nextInvMeta,
            updated_at: new Date().toISOString(),
          },
        ],
        "meta_key"
      );
    }
  }

  if (
    prevSnapshot.approvalHistories !== snapshot.approvalHistories &&
    snapshot.approvalHistories &&
    snapshot.approvalHistories.length > 0
  ) {
    await syncApprovalHistoriesTableIfPresent(snapshot.approvalHistories);
  }

  if (
    prevSnapshot.assessmentDistributions !== snapshot.assessmentDistributions &&
    snapshot.assessmentDistributions &&
    snapshot.assessmentDistributions.length > 0
  ) {
    await syncDistributionsTableIfPresent(snapshot.assessmentDistributions);
  }

  if (
    prevSnapshot.learningAssignments !== snapshot.learningAssignments &&
    snapshot.learningAssignments &&
    snapshot.learningAssignments.length > 0
  ) {
    await upsertLearningAssignmentsInStore(snapshot.learningAssignments);
  }

  if (
    prevSnapshot.materialProgressLogs !== snapshot.materialProgressLogs &&
    snapshot.materialProgressLogs &&
    snapshot.materialProgressLogs.length > 0
  ) {
    const prevLogIds = new Set((prevSnapshot.materialProgressLogs || []).map((l) => l.id));
    const newLogs = snapshot.materialProgressLogs.filter((l) => !prevLogIds.has(l.id));
    for (const log of newLogs.slice(0, 10)) {
      await appendMaterialProgressLogInStore(log);
    }
  }

  if (attemptDiff.upserts.length > 0) {
    await supabaseUpsert(
      "quiz_attempt_sessions",
      attemptDiff.upserts.map((a) => ({
        id: a.id,
        enrollment_id: a.enrollmentId,
        trainee_id: a.traineeId,
        module_id: a.moduleId,
        quiz_package_id: a.quizPackageId ?? null,
        exam_material_id: a.examMaterialId ?? null,
        is_exam: a.isExam ? 1 : 0,
        started_at: a.startedAt,
        expires_at: a.expiresAt,
        submitted_at: a.submittedAt ?? null,
        status: a.status,
      })),
      "id"
    );
  }

  if (prevSnapshot.personalNotesByUserMaterial !== snapshot.personalNotesByUserMaterial) {
    const prevNotes = prevSnapshot.personalNotesByUserMaterial || {};
    const nextNotes = snapshot.personalNotesByUserMaterial || {};
    const allUids = new Set([...Object.keys(prevNotes), ...Object.keys(nextNotes)]);
    const nowStr = formatDateTimeNow();

    for (const uid of allUids) {
      if (prevNotes[uid] === nextNotes[uid]) continue;
      await supabaseDelete("personal_notes", [["user_id", `eq.${uid}`]]);
      const entries = Object.entries(nextNotes[uid] || {})
        .filter(([, noteText]) => Boolean(noteText))
        .map(([midStr, noteText]) => ({
          user_id: uid,
          material_id: Number(midStr),
          note_text: noteText,
          updated_at: nowStr,
        }));
      if (entries.length > 0) {
        await supabaseInsert("personal_notes", entries, { returnRepresentation: false });
      }
    }
  }

  // Reassign virtual_rooms owner/host before deleting users so ON DELETE RESTRICT never fails
  if (rawUserDiff.deletedIds.length > 0) {
    const fallbackOwnerId =
      snapshot.users.find((u) => u.role === "kepala_admin" && u.isActive)?.id ||
      snapshot.users.find((u) => u.role === "admin" && u.isActive)?.id ||
      snapshot.users.find((u) => u.isActive)?.id ||
      null;
    const deletedInFilter = `in.(${formatPostgrestInList(rawUserDiff.deletedIds)})`;
    await Promise.all([
      supabaseUpdate(
        "virtual_rooms",
        [["created_by", deletedInFilter]],
        { created_by: fallbackOwnerId }
      ).catch(() => undefined),
      supabaseUpdate(
        "virtual_rooms",
        [["host_user_id", deletedInFilter]],
        { host_user_id: fallbackOwnerId }
      ).catch(() => undefined),
    ]);
  }

  // 5. Delete removed parent rows AFTER all child upserts/reassignments complete cleanly
  await supabaseDeleteByIds("users", "id", rawUserDiff.deletedIds);
  await supabaseDeleteByIds("training_names", "id", trnDiff.deletedIds);
  await supabaseDeleteByIds("job_levels", "id", lvlDiff.deletedIds);
  await supabaseDeleteByIds("job_positions", "id", posDiff.deletedIds);
  await supabaseDeleteByIds("placements", "id", placeDiff.deletedIds);
  await supabaseDeleteByIds("companies", "id", compDiff.deletedIds);

  // 6. Append-only audit logs
  if (prevSnapshot.auditLogs !== snapshot.auditLogs) {
    const prevAuditIds = new Set(prevSnapshot.auditLogs.map((a) => a.id));
    const newAudits = snapshot.auditLogs.filter((l) => !prevAuditIds.has(l.id));
    if (newAudits.length > 0) {
      await supabaseUpsert(
        "audit_logs",
        newAudits.map((l) => ({
          id: l.id,
          user_id: l.userId,
          user_name: l.userName,
          user_role: l.userRole,
          action_type: l.actionType,
          target_table: l.targetTable,
          entity_id: l.entityId ?? null,
          old_values: l.oldValues || "{}",
          new_values: l.newValues || "{}",
          reason: l.reason ?? null,
          created_at: l.createdAt,
        })),
        "id"
      );
    }
  }
}

function getRevokedTokensMemoryCache(): Map<string, number> {
  if (!g.__megavisionRevokedTokensCache) {
    g.__megavisionRevokedTokensCache = new Map<string, number>();
  }
  return g.__megavisionRevokedTokensCache;
}

function getNotRevokedTokensMemoryCache(): Map<string, number> {
  if (!g.__megavisionNotRevokedTokensCache) {
    g.__megavisionNotRevokedTokensCache = new Map<string, number>();
  }
  return g.__megavisionNotRevokedTokensCache;
}

export async function revokeTokenInDb(token: string, expUnixSec: number): Promise<void> {
  const tokenHash = hashSessionTokenForRevocation(token);
  const nowSec = Math.floor(Date.now() / 1000);
  const expiresAt = Math.max(expUnixSec, nowSec + 60);
  getNotRevokedTokensMemoryCache().delete(tokenHash);

  await supabaseUpsert(
    "revoked_tokens",
    [{ token_hash: tokenHash, expires_at: expiresAt }],
    "token_hash"
  );

  // Best-effort prune expired rows
  try {
    await supabaseDelete("revoked_tokens", [["expires_at", `lt.${nowSec}`]]);
  } catch {
    // non-fatal prune
  }

  getRevokedTokensMemoryCache().set(tokenHash, expiresAt);
}

export async function isTokenRevokedInDb(token: string): Promise<boolean> {
  const tokenHash = hashSessionTokenForRevocation(token);
  const nowSec = Math.floor(Date.now() / 1000);
  const cache = getRevokedTokensMemoryCache();

  const cachedExp = cache.get(tokenHash);
  if (cachedExp !== undefined) {
    if (cachedExp >= nowSec) return true;
    cache.delete(tokenHash);
  }

  const notRevokedCache = getNotRevokedTokensMemoryCache();
  const notRevokedUntilMs = notRevokedCache.get(tokenHash);
  if (notRevokedUntilMs !== undefined) {
    if (notRevokedUntilMs > Date.now()) return false;
    notRevokedCache.delete(tokenHash);
  }

  let row: { expires_at: number } | null = null;
  try {
    row = await supabaseSelectSingle<{ expires_at: number }>("revoked_tokens", {
      select: "expires_at",
      filters: [["token_hash", `eq.${tokenHash}`]],
    });
  } catch (err) {
    console.warn("[AUTH_REVOCATION_CHECK_WARN]", err);
    return false;
  }

  if (!row) {
    if (notRevokedCache.size > 2000) notRevokedCache.clear();
    notRevokedCache.set(tokenHash, Date.now() + NOT_REVOKED_TOKEN_TTL_MS);
    return false;
  }
  const exp = Number(row.expires_at);
  if (exp < nowSec) {
    notRevokedCache.set(tokenHash, Date.now() + NOT_REVOKED_TOKEN_TTL_MS);
    return false;
  }

  cache.set(tokenHash, exp);
  return true;
}

export async function appendSingleAuditEntryInDb(entry: AuditLogItem): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const latest = await supabaseSelectLimited<{ id: number }>("audit_logs", {
      select: "id",
      order: "id.desc",
      limit: 1,
    });
    const maxId = Number(latest[0]?.id || 0);
    const candidateId =
      attempt === 0
        ? Math.max(maxId + 1, Number(entry.id || 0))
        : maxId + 1 + attempt;

    try {
      await supabaseInsert(
        "audit_logs",
        [
          {
            id: candidateId,
            user_id: entry.userId,
            user_name: entry.userName,
            user_role: entry.userRole,
            action_type: entry.actionType,
            target_table: entry.targetTable,
            entity_id: entry.entityId ?? null,
            old_values: entry.oldValues || "{}",
            new_values: entry.newValues || "{}",
            reason: entry.reason ?? null,
            created_at: entry.createdAt,
          },
        ],
        { returnRepresentation: false }
      );
      serverCache.invalidatePrefix("analytics:");
      return;
    } catch (err) {
      if (
        err instanceof SupabaseRequestError &&
        err.status === 409 &&
        attempt < 2
      ) {
        continue;
      }
      throw err;
    }
  }
}

export async function allocateNextTableId(table: string): Promise<number> {
  const latest = await supabaseSelectLimited<{ id: number }>(table, {
    select: "id",
    order: "id.desc",
    limit: 1,
  });
  return Number(latest[0]?.id || 0) + 1;
}

export { formatPostgrestInList };



