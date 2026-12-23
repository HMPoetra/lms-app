import {
  AssessmentSubmissionRecord,
  AuditLogItem,
  CrosswordClueItem,
  LMSStoreSnapshot,
  ModuleItem,
  QuizCategory,
  SopGameChallenge,
  UserAccount,
  UserRole,
  UserTrainingEnrollment,
} from "./lms-types";
import {
  computeCategoryWeightsFromCounts,
  computeModuleCategoryCounts,
  computeWeightedGrade,
  DEFAULT_ZERO_WEIGHTS,
  evaluateCompletionAndCertificate,
  evaluateMaterialLockState,
  formatCertificateSerial,
  formatDateTimeNow,
  normalizeWeightsForActiveCategories,
  QUIZ_CATEGORIES,
  recomputeModuleCategoryScoresFromSubmissions,
} from "./lms-engine";
import { sanitizeAuditPayload } from "./lms-repository";
import { matchUserAgainstInvitationRule } from "./lms-audience";
import {
  resolveModuleApprovalStatus,
  resolveProgramApprovalStatus,
  resolveQuizPackageApprovalStatus,
} from "./lms-approval";

export function scrambleStepsDeterministically(
  steps: string[],
  seedNum: number
): string[] {
  if (steps.length <= 1) return [...steps];
  const copy = [...steps];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = (seedNum * 31 + i * 17) % (i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  // Ensure order differs from original when length >= 2
  if (copy.every((val, idx) => val === steps[idx])) {
    return [...steps.slice(1), steps[0]];
  }
  return copy;
}

export interface ServerActionOutcome {
  ok: boolean;
  error?: string;
  warnings?: string[];
  data?: unknown;
  nextSnap?: LMSStoreSnapshot;
  passwordHashes?: Map<string, string>;
}

export function appendAuditInSnapshot(
  snap: LMSStoreSnapshot,
  actor: Pick<UserAccount, "id" | "fullName" | "role">,
  actionType: string,
  targetTable: string,
  oldObj: object,
  newObj: object,
  entityId?: string,
  reason?: string
): AuditLogItem[] {
  const nextId =
    snap.auditLogs.reduce((mx, item) => Math.max(mx, item.id), 0) + 1;
  const entry: AuditLogItem = {
    id: nextId,
    userId: actor.id,
    userName: actor.fullName,
    userRole: actor.role,
    actionType,
    targetTable,
    entityId,
    oldValues: JSON.stringify(sanitizeAuditPayload(oldObj as Record<string, unknown>)),
    newValues: JSON.stringify(sanitizeAuditPayload(newObj as Record<string, unknown>)),
    reason,
    createdAt: formatDateTimeNow(),
  };
  return [entry, ...snap.auditLogs].slice(0, 1000);
}

export function syncCategoriesAndWeightsInSnapshot(
  snap: LMSStoreSnapshot,
  moduleIds: number[],
  actor: Pick<UserAccount, "id" | "fullName" | "role">,
  options?: { auditReason?: string }
): LMSStoreSnapshot {
  const uniqueIds = Array.from(new Set(moduleIds)).filter(
    (id) => Number.isInteger(id) && id > 0 && snap.modules.some((m) => m.id === id)
  );
  if (uniqueIds.length === 0) return snap;
  const nextEnabled = { ...snap.moduleEnabledCategories };
  const nextWeights = { ...snap.moduleWeights };
  const nextModes = { ...snap.moduleWeightModes };
  let nextAudit = snap.auditLogs;

  for (const modId of uniqueIds) {
    const modPackages = snap.quizPackages.filter(
      (p) => p.moduleId === modId || p.linkedModuleIds?.includes(modId)
    );
    const derived = QUIZ_CATEGORIES.filter((cat) => {
      if (modPackages.some((p) => p.category === cat)) return true;
      if (cat === "Pilihan Ganda")
        return snap.mcQuestions.some((q) => q.moduleId === modId);
      if (cat === "Esay")
        return snap.essayPrompts.some((e) => e.moduleId === modId);
      if (cat === "Tugas")
        return snap.caseTasks.some((t) => t.moduleId === modId);
      if (cat === "Teka Teki Silang")
        return snap.crosswordClues.some((c) => c.moduleId === modId);
      if (cat === "Games")
        return snap.sopGames.some((g) => g.moduleId === modId);
      return false;
    });

    const prevEnabled = nextEnabled[modId] || [];
    const mergedCats = QUIZ_CATEGORIES.filter(
      (c) => derived.includes(c) || prevEnabled.includes(c)
    );
    nextEnabled[modId] = mergedCats;

    const modeCfg = nextModes[modId];
    const counts = computeModuleCategoryCounts(
      modId,
      snap.quizPackages,
      snap.mcQuestions,
      snap.essayPrompts,
      snap.caseTasks,
      snap.crosswordClues,
      snap.sopGames
    );

    const prevWeightMap = nextWeights[modId] || { ...DEFAULT_ZERO_WEIGHTS };
    const updatedWeightMap =
      modeCfg?.categoryMode === "auto"
        ? computeCategoryWeightsFromCounts(counts, mergedCats)
        : normalizeWeightsForActiveCategories(prevWeightMap, mergedCats);
    nextWeights[modId] = updatedWeightMap;

    if (
      options?.auditReason &&
      JSON.stringify(prevWeightMap) !== JSON.stringify(updatedWeightMap)
    ) {
      nextAudit = appendAuditInSnapshot(
        { ...snap, auditLogs: nextAudit },
        actor,
        "AUTO_SYNC_CATEGORY_WEIGHTS",
        "module_grading_weights",
        prevWeightMap,
        updatedWeightMap,
        String(modId),
        options.auditReason
      );
    }
  }

  return {
    ...snap,
    moduleEnabledCategories: nextEnabled,
    moduleWeights: nextWeights,
    moduleWeightModes: nextModes,
    auditLogs: nextAudit,
  };
}

export function reconcileSingleEnrollmentInSnapshot(params: {
  enrollment: UserTrainingEnrollment;
  snap: LMSStoreSnapshot;
  actor: Pick<UserAccount, "id" | "fullName" | "role">;
  allocateCertSeq: () => number;
  grandfatherCompleted?: boolean;
}): {
  enrollment: UserTrainingEnrollment;
  newlyIssuedCert?: { serial: string; traineeName: string };
} {
  const { enrollment, snap, actor, allocateCertSeq, grandfatherCompleted = false } =
    params;
  const mod = snap.modules.find((m) => m.id === enrollment.moduleId);
  const modMats = snap.materials.filter((m) => m.moduleId === enrollment.moduleId);
  const modPackages = snap.quizPackages.filter(
    (p) =>
      p.moduleId === enrollment.moduleId ||
      p.linkedModuleIds?.includes(enrollment.moduleId)
  );
  const weights = snap.moduleWeights[enrollment.moduleId] || DEFAULT_ZERO_WEIGHTS;

  // Recompute category scores safely from submissions when submissions exist
  const syncedQuizScores = recomputeModuleCategoryScoresFromSubmissions({
    moduleId: enrollment.moduleId,
    enrollmentId: enrollment.id,
    quizPackages: modPackages,
    submissions: snap.assessmentSubmissions,
    existingScores: enrollment.quizScores,
  });

  const normalized: UserTrainingEnrollment = {
    ...enrollment,
    quizScores: syncedQuizScores,
    finalGrade:
      enrollment.status === "Cancelled" || enrollment.status === "Suspended"
        ? 0
        : computeWeightedGrade(
          syncedQuizScores,
          weights,
          enrollment.manualTranscriptEntries || []
        ),
  };

  const evalRes = evaluateCompletionAndCertificate({
    enrollment: normalized,
    module: mod,
    moduleMaterials: modMats,
    quizPackages: modPackages,
    weights,
    submissions: snap.assessmentSubmissions,
    schedules: snap.schedules,
  });

  const wasAlreadyCertified =
    enrollment.status === "Completed" &&
    Boolean(enrollment.certificateNumber) &&
    enrollment.certificateStatus === "valid";

  let nextStatus = normalized.status;
  const isCertRevoked = normalized.certificateStatus === "revoked";
  if (normalized.status !== "Cancelled" && normalized.status !== "Suspended") {
    if (isCertRevoked) {
      if (nextStatus === "Completed") nextStatus = "On Progress";
    } else if (evalRes.isEligibleForCompletion) {
      nextStatus = "Completed";
    } else if (wasAlreadyCertified && grandfatherCompleted) {
      // Preserve grandfathered alumni status when module syllabus is revised later
      nextStatus = "Completed";
    } else if (normalized.status === "Completed") {
      nextStatus = "On Progress";
    }
  }

  let certNumber = normalized.certificateNumber;
  let certStatus = normalized.certificateStatus;
  let certIssuedAt = normalized.certificateIssuedAt;
  let certRevokedAt = normalized.certificateRevokedAt;
  let certRevokedReason = normalized.certificateRevokedReason;
  let certHistory = [...(normalized.certificateHistory || [])];
  let newlyIssuedCert: { serial: string; traineeName: string } | undefined;

  if (
    !isCertRevoked &&
    wasAlreadyCertified &&
    !evalRes.isEligibleForCompletion &&
    !grandfatherCompleted &&
    certNumber
  ) {
    certStatus = "revoked";
    certRevokedAt = formatDateTimeNow().slice(0, 10);
    certRevokedReason = "Syarat kelulusan modul tidak lagi terpenuhi";
    certHistory.push({
      id: certHistory.length + 1,
      serial: certNumber,
      eventType: "revoked",
      actorId: actor.id,
      actorName: actor.fullName,
      reason: certRevokedReason,
      timestamp: formatDateTimeNow(),
    });
  }

  if (
    evalRes.isEligibleForCompletion &&
    !isCertRevoked &&
    certStatus !== "revoked"
  ) {
    if (!certNumber) {
      const seq = allocateCertSeq();
      const year = new Date().getFullYear();
      certNumber = formatCertificateSerial(normalized.id, year, seq);
      certStatus = "valid";
      certIssuedAt = certIssuedAt || formatDateTimeNow().slice(0, 10);
      certHistory.push({
        id: certHistory.length + 1,
        serial: certNumber,
        eventType: "issued",
        actorId: actor.id,
        actorName: actor.fullName,
        reason: "Seluruh 7 syarat kelulusan modul terpenuhi",
        timestamp: formatDateTimeNow(),
      });
      newlyIssuedCert = { serial: certNumber, traineeName: normalized.fullName };
    } else if (!certStatus) {
      certStatus = "valid";
    }
  }

  return {
    enrollment: {
      ...normalized,
      status: nextStatus,
      finalGrade: evalRes.finalGrade,
      isPassed: isCertRevoked
        ? false
        : nextStatus === "Completed" && wasAlreadyCertified && grandfatherCompleted
          ? true
          : evalRes.isGradePassed &&
            evalRes.areQuizzesPassed &&
            !evalRes.hasPendingReview &&
            evalRes.isExamPassed &&
            evalRes.isEnrollmentActive &&
            certStatus !== "revoked",
      certificateNumber: certNumber,
      certificateStatus: certStatus,
      certificateIssuedAt: certIssuedAt,
      certificateRevokedAt: certRevokedAt,
      certificateRevokedReason: certRevokedReason,
      certificateHistory: certHistory,
    },
    newlyIssuedCert,
  };
}

export function reconcileModuleEnrollmentsInSnapshot(params: {
  snap: LMSStoreSnapshot;
  moduleId: number;
  actor: Pick<UserAccount, "id" | "fullName" | "role">;
  allocateCertSeq: () => number;
  grandfatherCompleted?: boolean;
}): LMSStoreSnapshot {
  const { snap, moduleId, actor, allocateCertSeq, grandfatherCompleted = false } =
    params;
  if (!Number.isInteger(moduleId) || moduleId <= 0) return snap;
  let nextAudit = snap.auditLogs;
  const nextEnrollments = snap.enrollments.map((enr) => {
    if (enr.moduleId !== moduleId) return enr;
    const { enrollment, newlyIssuedCert } = reconcileSingleEnrollmentInSnapshot({
      enrollment: enr,
      snap,
      actor,
      allocateCertSeq,
      grandfatherCompleted,
    });
    if (newlyIssuedCert) {
      nextAudit = appendAuditInSnapshot(
        { ...snap, auditLogs: nextAudit },
        actor,
        "ISSUE_CERTIFICATE",
        "user_enrollments",
        { id: enr.id },
        {
          id: enrollment.id,
          certificateNumber: newlyIssuedCert.serial,
          trainee: newlyIssuedCert.traineeName,
        },
        String(enr.id),
        "Otomatis diterbitkan setelah syarat kelulusan terpenuhi"
      );
    }
    return enrollment;
  });

  return {
    ...snap,
    enrollments: nextEnrollments,
    auditLogs: nextAudit,
  };
}

export function stripUserSecrets(user: UserAccount): UserAccount {
  const clean = { ...user };
  delete clean.password;
  return clean;
}

/**
 * Produces a role-scoped, IDOR-safe, zero-answer-leak snapshot for client hydration.
 */
const mcSanitizedCache = new WeakMap<
  LMSStoreSnapshot["mcQuestions"],
  LMSStoreSnapshot["mcQuestions"]
>();
const essaySanitizedCache = new WeakMap<
  LMSStoreSnapshot["essayPrompts"],
  LMSStoreSnapshot["essayPrompts"]
>();
const crosswordSanitizedCache = new WeakMap<
  LMSStoreSnapshot["crosswordClues"],
  LMSStoreSnapshot["crosswordClues"]
>();
const sopSanitizedCache = new WeakMap<
  LMSStoreSnapshot["sopGames"],
  LMSStoreSnapshot["sopGames"]
>();

export function buildScopedSnapshotForSession(
  fullSnap: LMSStoreSnapshot,
  sessionUser: UserAccount
): LMSStoreSnapshot {
  const role: UserRole = sessionUser.role;

  // Strictly isolate ANY unactivated / incomplete user account during onboarding:
  // preserve active master lookup lists (companies, placements, jobPositions, jobLevels)
  // so /profile/complete renders real DB select options without exposing users or course content.
  if (
    sessionUser.accountStatus === "Pending Profile Completion" ||
    sessionUser.profileStatus === "Incomplete"
  ) {
    const cleanSelf = stripUserSecrets(sessionUser);
    return {
      ...fullSnap,
      companies: fullSnap.companies.filter((c) => c.isActive !== false),
      placements: fullSnap.placements.filter((p) => p.isActive !== false),
      jobPositions: fullSnap.jobPositions.filter((jp) => jp.isActive !== false),
      jobLevels: fullSnap.jobLevels.filter((jl) => jl.isActive !== false),
      users: [cleanSelf],
      modules: [],
      materials: [],
      schedules: [],
      quizPackages: [],
      mcQuestions: [],
      essayPrompts: [],
      caseTasks: [],
      crosswordClues: [],
      sopGames: [],
      assessmentSubmissions: [],
      quizAttemptSessions: [],
      enrollments: [],
      reports: [],
      auditLogs: [],
      approvalHistories: [],
      assessmentDistributions: [],
      trainerCertifications: [],
      tieredPrograms: [],
      personalNotesByUserMaterial: {},
      learningAssignments: [],
      materialProgressLogs: [],
    };
  }

  if (role !== "trainee") {
    if (role === "trainer") {
      const ownedModuleIds = new Set(
        fullSnap.modules
          .filter(
            (m) => m.ownerTrainerId === sessionUser.id || m.createdBy === sessionUser.id
          )
          .map((m) => m.id)
      );
      for (const sc of fullSnap.schedules) {
        if (sc.trainerId === sessionUser.id) ownedModuleIds.add(sc.moduleId);
      }
      const ownedPackageIds = new Set(
        fullSnap.quizPackages
          .filter(
            (p) =>
              p.createdBy === sessionUser.id ||
              (p.moduleId > 0 && ownedModuleIds.has(p.moduleId)) ||
              (p.linkedModuleIds || []).some((mid) => ownedModuleIds.has(mid))
          )
          .map((p) => p.id)
      );
      const scopedEnrollments = fullSnap.enrollments.filter(
        (e) => e.trainerId === sessionUser.id || ownedModuleIds.has(e.moduleId)
      );
      const trainerTraineeIds = new Set(scopedEnrollments.map((e) => e.traineeId));
      const cleanUsers = fullSnap.users.map((u) => {
        const stripped = stripUserSecrets(u);
        if (u.id === sessionUser.id || trainerTraineeIds.has(u.id)) return stripped;
        return { ...stripped, email: "", phoneNumber: "" };
      });
      const isOwnedQuestion = (item: { moduleId: number; quizPackageId?: string }) =>
        (item.quizPackageId ? ownedPackageIds.has(item.quizPackageId) : false) ||
        (item.moduleId > 0 && ownedModuleIds.has(item.moduleId));
      const ownNotes = fullSnap.personalNotesByUserMaterial?.[sessionUser.id]
        ? { [sessionUser.id]: fullSnap.personalNotesByUserMaterial[sessionUser.id] }
        : {};
      const trainerOwnedProgIds = new Set(
        (fullSnap.tieredPrograms || [])
          .filter(
            (tp) => tp.ownerTrainerId === sessionUser.id || tp.createdBy === sessionUser.id
          )
          .map((tp) => String(tp.id))
      );

      return {
        ...fullSnap,
        users: cleanUsers,
        enrollments: scopedEnrollments,
        assessmentSubmissions: fullSnap.assessmentSubmissions.filter(
          (s) =>
            (s.quizPackageId && ownedPackageIds.has(s.quizPackageId)) ||
            (s.moduleId > 0 && ownedModuleIds.has(s.moduleId))
        ),
        quizAttemptSessions: (fullSnap.quizAttemptSessions || []).filter(
          (a) =>
            (a.quizPackageId && ownedPackageIds.has(a.quizPackageId)) ||
            ownedModuleIds.has(a.moduleId)
        ),
        mcQuestions: fullSnap.mcQuestions.map((q) =>
          isOwnedQuestion(q) ? q : { ...q, correctIndex: -1 }
        ),
        essayPrompts: fullSnap.essayPrompts.map((e) =>
          isOwnedQuestion(e) ? e : { ...e, rubricKeywords: [] }
        ),
        crosswordClues: fullSnap.crosswordClues.map((c) =>
          isOwnedQuestion(c) ? c : { ...c, word: "" }
        ),
        sopGames: fullSnap.sopGames.map((g) =>
          isOwnedQuestion(g) ? g : { ...g, stepWeights: undefined }
        ),
        personalNotesByUserMaterial: ownNotes,
        approvalHistories: (fullSnap.approvalHistories || []).filter(
          (h) =>
            h.actorId === sessionUser.id ||
            (h.entityType === "module" && ownedModuleIds.has(Number(h.entityId))) ||
            (h.entityType === "quiz" && ownedPackageIds.has(h.entityId)) ||
            (h.entityType === "program" && trainerOwnedProgIds.has(h.entityId))
        ),
        trainerCertifications: (fullSnap.trainerCertifications || []).filter(
          (c) => c.trainerId === sessionUser.id
        ),
        reports: [],
        auditLogs: [],
      };
    }

    const cleanUsers = fullSnap.users.map(stripUserSecrets);
    return {
      ...fullSnap,
      users: cleanUsers,
      auditLogs: fullSnap.auditLogs.slice(0, 120),
    };
  }

  // Strictly isolate Trainee data: ONLY Head-Admin Approved programs/modules/quizzes & own records
  const ownEnrollments = fullSnap.enrollments.filter(
    (e) => e.traineeId === sessionUser.id
  );
  const ownEnrollmentIds = new Set(ownEnrollments.map((e) => e.id));
  const ownEnrolledModuleIds = new Set(ownEnrollments.map((e) => e.moduleId));
  const ownScheduleIds = new Set(
    ownEnrollments
      .map((e) => e.scheduleId)
      .filter((id): id is number => typeof id === "number")
  );
  const matchContext = {
    enrollments: ownEnrollments,
    tieredPrograms: fullSnap.tieredPrograms,
    schedules: fullSnap.schedules,
  };

  const approvedModules = fullSnap.modules.filter(
    (m) => resolveModuleApprovalStatus(m) === "Approved"
  );

  const scopedModules = approvedModules
    .filter((m) => {
      if (ownEnrolledModuleIds.has(m.id)) return true;
      if (!m.invitedAudience || m.invitedAudience.mode !== "targeted") return true;
      return matchUserAgainstInvitationRule(
        sessionUser,
        m.invitedAudience,
        fullSnap.jobPositions,
        matchContext
      ).matched;
    })
    .map((m) => ({
      ...m,
      invitedAudience: m.invitedAudience
        ? {
            mode: m.invitedAudience.mode,
            departments: [],
            jobLevelIds: [],
            userIds:
              m.invitedAudience.mode === "targeted" ? [sessionUser.id] : [],
          }
        : undefined,
    }));

  const visibleModuleIds = new Set(scopedModules.map((m) => m.id));

  const scopedTieredPrograms = (fullSnap.tieredPrograms || [])
    .filter((tp) => {
      if (tp.status !== "Active") return false;
      if (resolveProgramApprovalStatus(tp) !== "Approved") return false;
      if (!tp.invitedAudience || tp.invitedAudience.mode !== "targeted") return true;
      return matchUserAgainstInvitationRule(
        sessionUser,
        tp.invitedAudience,
        fullSnap.jobPositions,
        matchContext
      ).matched;
    })
    .map((tp) => ({
      ...tp,
      invitedAudience: tp.invitedAudience
        ? {
            mode: tp.invitedAudience.mode,
            departments: [],
            jobLevelIds: [],
            userIds:
              tp.invitedAudience.mode === "targeted" ? [sessionUser.id] : [],
          }
        : undefined,
      sessions: (tp.sessions || []).filter((ses) => {
        if (ses.status !== "Published") return false;
        if (!ses.invitedAudience || ses.invitedAudience.mode !== "targeted") return true;
        return matchUserAgainstInvitationRule(
          sessionUser,
          ses.invitedAudience,
          fullSnap.jobPositions,
          matchContext
        ).matched;
      }),
    }));

  const rawScopedMaterials = fullSnap.materials.filter((mat) =>
    visibleModuleIds.has(mat.moduleId)
  );

  const enrollmentByModuleId = new Map<number, UserTrainingEnrollment>();
  for (const enr of ownEnrollments) {
    if (enr.status !== "Cancelled" && !enrollmentByModuleId.has(enr.moduleId)) {
      enrollmentByModuleId.set(enr.moduleId, enr);
    }
  }

  // Never expose locked material URLs/body payloads in Trainee state snapshot
  const scopedMaterials = rawScopedMaterials.map((mat) => {
    const mod = scopedModules.find((m) => m.id === mat.moduleId);
    const enr = enrollmentByModuleId.get(mat.moduleId);
    const modMats = rawScopedMaterials.filter((m) => m.moduleId === mat.moduleId);
    const lock = evaluateMaterialLockState({
      material: mat,
      module: mod,
      moduleMaterials: modMats,
      completedMaterialIds: enr?.completedMaterialIds || [],
      enrollmentId: enr?.id,
      enrollment: enr,
      submissions: fullSnap.assessmentSubmissions.filter(
        (s) => enr && s.enrollmentId === enr.id
      ),
      quizPackages: fullSnap.quizPackages,
      learningAssignments: fullSnap.learningAssignments || [],
      allEnrollments: ownEnrollments,
      schedules: fullSnap.schedules,
    });
    if (!lock.locked) return mat;
    return {
      ...mat,
      contentUrl: "",
      contentBody: undefined,
    };
  });

  // Determine active published distributions per package
  const activeDistByPkg = new Map<string, NonNullable<LMSStoreSnapshot["assessmentDistributions"]>[number]>();
  for (const dist of fullSnap.assessmentDistributions || []) {
    if (dist.status === "published" && !activeDistByPkg.has(dist.quizPackageId)) {
      activeDistByPkg.set(dist.quizPackageId, dist);
    }
  }

  const scopedQuizPackages = fullSnap.quizPackages
    .filter((pkg) => {
      if (resolveQuizPackageApprovalStatus(pkg) !== "Approved") return false;
      const linkedIds = [
        ...(pkg.moduleId > 0 ? [pkg.moduleId] : []),
        ...(pkg.linkedModuleIds || []).filter((id) => id > 0),
      ];
      const linkedVisible =
        linkedIds.length === 0 || linkedIds.some((mid) => visibleModuleIds.has(mid));
      if (!linkedVisible) return false;

      const dist = activeDistByPkg.get(pkg.id);
      if (dist) {
        if (dist.targetConfig.mode !== "targeted") return true;
        return dist.matchedUserIds.includes(sessionUser.id);
      }
      if (pkg.invitedAudience && pkg.invitedAudience.mode === "targeted") {
        return matchUserAgainstInvitationRule(
          sessionUser,
          pkg.invitedAudience,
          fullSnap.jobPositions,
          matchContext
        ).matched;
      }
      return true;
    })
    .map((pkg) => ({
      ...pkg,
      invitedAudience: pkg.invitedAudience
        ? {
            mode: pkg.invitedAudience.mode,
            departments: [],
            jobLevelIds: [],
            userIds:
              pkg.invitedAudience.mode === "targeted" ? [sessionUser.id] : [],
          }
        : undefined,
    }));

  const visiblePkgIds = new Set(scopedQuizPackages.map((p) => p.id));

  // Filter questions to unlocked accessible packages and unlocked enrolled exams only
  const unlockedModuleExams = new Set<number>();
  const unlockedPkgForQuestions = new Set<string>(visiblePkgIds);
  for (const enr of ownEnrollments) {
    if (!visibleModuleIds.has(enr.moduleId)) continue;
    const mod = scopedModules.find((m) => m.id === enr.moduleId);
    const modMats = rawScopedMaterials.filter((m) => m.moduleId === enr.moduleId);
    for (const mat of modMats) {
      if (mat.contentType !== "Quiz" && !mat.isExam && mat.contentType !== "Exam") continue;
      const lock = evaluateMaterialLockState({
        material: mat,
        module: mod,
        moduleMaterials: modMats,
        completedMaterialIds: enr.completedMaterialIds || [],
        enrollmentId: enr.id,
        enrollment: enr,
        submissions: fullSnap.assessmentSubmissions.filter(
          (s) => s.enrollmentId === enr.id
        ),
        quizPackages: fullSnap.quizPackages,
        learningAssignments: fullSnap.learningAssignments || [],
        allEnrollments: ownEnrollments,
        schedules: fullSnap.schedules,
      });
      if (lock.locked && mat.quizId) {
        unlockedPkgForQuestions.delete(String(mat.quizId));
      } else if (!lock.locked && (mat.isExam || mat.contentType === "Exam")) {
        unlockedModuleExams.add(enr.moduleId);
      }
    }
  }

  const canSeeBankItem = (item: { moduleId: number; quizPackageId?: string }) => {
    if (item.quizPackageId) {
      return unlockedPkgForQuestions.has(item.quizPackageId);
    }
    return (
      item.moduleId > 0 &&
      visibleModuleIds.has(item.moduleId) &&
      (ownEnrolledModuleIds.has(item.moduleId) || unlockedModuleExams.has(item.moduleId))
    );
  };

  const scopedSchedules = fullSnap.schedules
    .filter(
      (s) =>
        s.scheduleStatus !== "Cancelled" &&
        visibleModuleIds.has(s.moduleId) &&
        (ownScheduleIds.has(s.id) ||
          ownEnrolledModuleIds.has(s.moduleId) ||
          (s.participantEnrollmentIds || []).some((eid) =>
            ownEnrollmentIds.has(eid)
          ))
    )
    .map((s) => {
      const ownParticipantIds = (s.participantEnrollmentIds || []).filter((eid) =>
        ownEnrollmentIds.has(eid)
      );
      const scopedAttMap: typeof s.attendanceMap = {};
      for (const eid of ownEnrollmentIds) {
        if (s.attendanceMap?.[eid]) scopedAttMap[eid] = s.attendanceMap[eid];
      }
      const scopedAttByDate: NonNullable<typeof s.attendanceByDate> = {};
      for (const [dt, byEnr] of Object.entries(s.attendanceByDate || {})) {
        const ownDay: typeof byEnr = {};
        for (const eid of ownEnrollmentIds) {
          if (byEnr?.[eid]) ownDay[eid] = byEnr[eid];
        }
        if (Object.keys(ownDay).length > 0) scopedAttByDate[dt] = ownDay;
      }
      const scopedHistory = (s.attendanceHistory || []).filter((h) =>
        ownEnrollmentIds.has(h.enrollmentId)
      );
      return {
        ...s,
        participantEnrollmentIds: ownParticipantIds,
        attendanceMap: scopedAttMap,
        attendanceByDate: scopedAttByDate,
        attendanceHistory: scopedHistory,
      };
    });

  // Filter first so bulk external trainees never allocate unnecessary objects
  const minimalUsers: UserAccount[] = fullSnap.users
    .filter((u) => u.id === sessionUser.id || u.role !== "trainee")
    .map((u) => {
      const stripped = stripUserSecrets(u);
      return u.id === sessionUser.id
        ? stripped
        : {
            ...stripped,
            email: "",
            phoneNumber: "",
          };
    });

  const sanitizedSubmissions: AssessmentSubmissionRecord[] =
    fullSnap.assessmentSubmissions
      .filter(
        (s) =>
          s.enrollmentId !== undefined && ownEnrollmentIds.has(s.enrollmentId)
      )
      .map((s) => ({
        ...s,
        // Never leak internal rubric hints or correct answer keys to trainees
        suggestedScore: undefined,
        answers: s.answers?.map((a) => ({ ...a, correctAnswer: undefined })),
      }));

  let sanitizedMc = mcSanitizedCache.get(fullSnap.mcQuestions);
  if (!sanitizedMc) {
    sanitizedMc = fullSnap.mcQuestions.map((q) => ({
      ...q,
      correctIndex: -1,
    }));
    mcSanitizedCache.set(fullSnap.mcQuestions, sanitizedMc);
  }

  let sanitizedEssays = essaySanitizedCache.get(fullSnap.essayPrompts);
  if (!sanitizedEssays) {
    sanitizedEssays = fullSnap.essayPrompts.map((e) => ({
      ...e,
      rubricKeywords: [],
    }));
    essaySanitizedCache.set(fullSnap.essayPrompts, sanitizedEssays);
  }

  let sanitizedCrossword = crosswordSanitizedCache.get(fullSnap.crosswordClues);
  if (!sanitizedCrossword) {
    sanitizedCrossword = fullSnap.crosswordClues.map((c) => ({
      ...c,
      wordLength: (c.word || "").replace(/\s+/g, "").length || c.wordLength || 0,
      word: "",
    }));
    crosswordSanitizedCache.set(fullSnap.crosswordClues, sanitizedCrossword);
  }

  let sanitizedSop = sopSanitizedCache.get(fullSnap.sopGames);
  if (!sanitizedSop) {
    sanitizedSop = fullSnap.sopGames.map((g) => ({
      ...g,
      orderedSteps: scrambleStepsDeterministically(g.orderedSteps || [], g.id),
      stepWeights: undefined,
    }));
    sopSanitizedCache.set(fullSnap.sopGames, sanitizedSop);
  }

  const ownNotes = fullSnap.personalNotesByUserMaterial?.[sessionUser.id]
    ? { [sessionUser.id]: fullSnap.personalNotesByUserMaterial[sessionUser.id] }
    : {};

  return {
    ...fullSnap,
    users: minimalUsers,
    modules: scopedModules,
    materials: scopedMaterials,
    schedules: scopedSchedules,
    quizPackages: scopedQuizPackages,
    mcQuestions: sanitizedMc.filter(canSeeBankItem),
    essayPrompts: sanitizedEssays.filter(canSeeBankItem),
    caseTasks: fullSnap.caseTasks.filter(canSeeBankItem),
    crosswordClues: sanitizedCrossword.filter(canSeeBankItem),
    sopGames: sanitizedSop.filter(canSeeBankItem),
    assessmentSubmissions: sanitizedSubmissions,
    quizAttemptSessions: (fullSnap.quizAttemptSessions || []).filter(
      (a) => a.traineeId === sessionUser.id
    ),
    enrollments: ownEnrollments,
    reports: [],
    auditLogs: [],
    approvalHistories: [],
    assessmentDistributions: [],
    trainerCertifications: [],
    tieredPrograms: scopedTieredPrograms,
    personalNotesByUserMaterial: ownNotes,
    learningAssignments: (fullSnap.learningAssignments || []).filter(
      (la) => la.userId === sessionUser.id
    ),
    materialProgressLogs: (fullSnap.materialProgressLogs || []).filter(
      (pl) => pl.userId === sessionUser.id
    ),
  };
}
