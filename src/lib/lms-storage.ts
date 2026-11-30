import {
  AssessmentSubmissionRecord,
  LMSStoreSnapshot,
  ModuleItem,
  ModuleQuizPackage,
  QuizCategory,
  TieredSchoolProgram,
  TrainingSchedule,
  UserTrainingEnrollment,
} from "./lms-types";
import {
  DEFAULT_ZERO_WEIGHTS,
  computeWeightedGrade,
  evaluateCompletionAndCertificate,
  formatCertificateSerial,
  normalizeTieredProgramSessions,
} from "./lms-engine";
import { buildInitialSeedSnapshot } from "./lms-seed";

export const LMS_STORAGE_KEY_V2 = "megavision_lms_store_v2";
export const LMS_LEGACY_STORAGE_KEY_V1 = "megavision_lms_store_v1";
export const LMS_SESSION_KEY = "megavision_lms_session";
export const CURRENT_SCHEMA_VERSION = 2;

function deduplicateById<T extends { id: string | number }>(items: T[]): T[] {
  const seen = new Set<string | number>();
  const out: T[] = [];
  for (const item of items) {
    if (!item || item.id === undefined || item.id === null) continue;
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

/**
 * Validates, deduplicates, migrates (v1 -> v2), and repairs referential integrity
 * across all entities in the LMS store snapshot.
 */
export function sanitizeAndMigrateSnapshot(
  raw: unknown
): { snapshot: LMSStoreSnapshot; migrated: boolean; warnings: string[] } {
  const defaults = buildInitialSeedSnapshot();
  const warnings: string[] = [];

  if (!raw || typeof raw !== "object") {
    return { snapshot: defaults, migrated: false, warnings: ["Payload kosong/korup, menggunakan data awal."] };
  }

  const obj = raw as Partial<LMSStoreSnapshot>;
  const migrated = (obj.schemaVersion ?? 1) < CURRENT_SCHEMA_VERSION;

  const withDefaultActive = <T extends { isActive?: boolean }>(items: T[]) =>
    items.map((item) => ({ ...item, isActive: item.isActive !== false }));

  const users = withDefaultActive(
    Array.isArray(obj.users) && obj.users.length > 0 ? deduplicateById(obj.users) : defaults.users
  ).filter((u) => (u.role as string) !== "manajemen");
  const companies = withDefaultActive(
    Array.isArray(obj.companies) && obj.companies.length > 0 ? deduplicateById(obj.companies) : defaults.companies
  );
  const placements = withDefaultActive(
    Array.isArray(obj.placements) && obj.placements.length > 0 ? deduplicateById(obj.placements) : defaults.placements
  );
  const jobPositions = withDefaultActive(
    Array.isArray(obj.jobPositions) && obj.jobPositions.length > 0 ? deduplicateById(obj.jobPositions) : defaults.jobPositions
  );
  const jobLevels = withDefaultActive(
    Array.isArray(obj.jobLevels) && obj.jobLevels.length > 0 ? deduplicateById(obj.jobLevels) : defaults.jobLevels
  );
  const trainingNames = withDefaultActive(
    Array.isArray(obj.trainingNames) && obj.trainingNames.length > 0 ? deduplicateById(obj.trainingNames) : defaults.trainingNames
  );

  const rawModules = Array.isArray(obj.modules) ? deduplicateById(obj.modules) : defaults.modules;
  const rawMaterials = Array.isArray(obj.materials) ? deduplicateById(obj.materials) : defaults.materials;
  const moduleIdsSet = new Set(rawModules.map((m) => m.id));

  // Keep materials linked to valid modules and sync totalMaterials
  const materials = rawMaterials.filter((mat) => moduleIdsSet.has(mat.moduleId));
  const modules: ModuleItem[] = rawModules.map((mod) => ({
    ...mod,
    totalMaterials: materials.filter((m) => m.moduleId === mod.id).length,
  }));

  const rawPackages = Array.isArray(obj.quizPackages) ? deduplicateById(obj.quizPackages) : defaults.quizPackages;
  const quizPackages: ModuleQuizPackage[] = rawPackages
    .map((pkg) => {
      const linked = Array.isArray(pkg.linkedModuleIds)
        ? pkg.linkedModuleIds.filter((id) => moduleIdsSet.has(id))
        : [];
      const fallbackMod = moduleIdsSet.has(pkg.moduleId) ? pkg.moduleId : modules[0]?.id;
      const finalLinked = linked.length > 0 ? Array.from(new Set(linked)) : fallbackMod ? [fallbackMod] : [];
      if (finalLinked.length === 0) return null;
      return {
        ...pkg,
        linkedModuleIds: finalLinked,
        moduleId: finalLinked.includes(pkg.moduleId) ? pkg.moduleId : finalLinked[0],
      };
    })
    .filter((p): p is ModuleQuizPackage => p !== null);

  const moduleEnabledCategories: Record<number, QuizCategory[]> = {
    ...(obj.moduleEnabledCategories || defaults.moduleEnabledCategories),
  };
  const moduleWeights = {
    ...(obj.moduleWeights || defaults.moduleWeights),
  };
  modules.forEach((m) => {
    if (!moduleEnabledCategories[m.id]) moduleEnabledCategories[m.id] = [];
    if (!moduleWeights[m.id]) moduleWeights[m.id] = { ...DEFAULT_ZERO_WEIGHTS };
  });

  const mcQuestions = Array.isArray(obj.mcQuestions) ? deduplicateById(obj.mcQuestions) : defaults.mcQuestions;
  const essayPrompts = Array.isArray(obj.essayPrompts) ? deduplicateById(obj.essayPrompts) : defaults.essayPrompts;
  const caseTasks = Array.isArray(obj.caseTasks) ? deduplicateById(obj.caseTasks) : defaults.caseTasks;
  const crosswordClues = Array.isArray(obj.crosswordClues) ? deduplicateById(obj.crosswordClues) : defaults.crosswordClues;
  const sopGames = Array.isArray(obj.sopGames) ? deduplicateById(obj.sopGames) : defaults.sopGames;
  const assessmentSubmissions: AssessmentSubmissionRecord[] = Array.isArray(obj.assessmentSubmissions)
    ? deduplicateById(obj.assessmentSubmissions)
    : defaults.assessmentSubmissions;

  const rawEnrollments: UserTrainingEnrollment[] = Array.isArray(obj.enrollments)
    ? deduplicateById(obj.enrollments)
    : defaults.enrollments;
  const enrollmentIdSet = new Set(rawEnrollments.map((e) => e.id));

  const rawSchedules: TrainingSchedule[] = Array.isArray(obj.schedules)
    ? deduplicateById(obj.schedules)
    : defaults.schedules;
  const scheduleIdSet = new Set(rawSchedules.map((s) => s.id));

  // Repair bidirectional schedule <-> enrollment links and prune orphaned enrollmentIds
  const schedules: TrainingSchedule[] = rawSchedules.map((sched) => {
    const validIds = Array.from(
      new Set((sched.participantEnrollmentIds || []).filter((eid) => enrollmentIdSet.has(eid)))
    );
    const nextAttendanceMap: TrainingSchedule["attendanceMap"] = {};
    validIds.forEach((eid) => {
      if (sched.attendanceMap?.[eid]) {
        nextAttendanceMap[eid] = sched.attendanceMap[eid];
      }
    });
    return {
      ...sched,
      participantEnrollmentIds: validIds,
      attendanceMap: nextAttendanceMap,
      attendanceHistory: Array.isArray(sched.attendanceHistory) ? sched.attendanceHistory : [],
    };
  });

  // Sync enrollments scheduleId, recompute finalGrade / isPassed / certificate validity
  const personalNotesByUserMaterial: Record<string, Record<number, string>> = {
    ...(obj.personalNotesByUserMaterial || {}),
  };

  const enrollments: UserTrainingEnrollment[] = rawEnrollments.map((enr) => {
    const reverseSched = schedules.find((s) =>
      (s.participantEnrollmentIds || []).includes(enr.id)
    );
    const validScheduleId =
      enr.scheduleId && scheduleIdSet.has(enr.scheduleId)
        ? enr.scheduleId
        : reverseSched?.id;

    // Ensure if enrollment references a schedule, schedule also includes enrollment
    if (validScheduleId !== undefined) {
      const targetSched = schedules.find((s) => s.id === validScheduleId);
      if (targetSched && !(targetSched.participantEnrollmentIds || []).includes(enr.id)) {
        targetSched.participantEnrollmentIds = [
          ...(targetSched.participantEnrollmentIds || []),
          enr.id,
        ];
      }
    }

    if (enr.materialNotes && Object.keys(enr.materialNotes).length > 0) {
      personalNotesByUserMaterial[enr.traineeId] = {
        ...(personalNotesByUserMaterial[enr.traineeId] || {}),
        ...enr.materialNotes,
      };
    }

    const mod = modules.find((m) => m.id === enr.moduleId);
    const modMats = materials.filter((m) => m.moduleId === enr.moduleId);
    const weights = moduleWeights[enr.moduleId] || DEFAULT_ZERO_WEIGHTS;

    // For legacy v1 Completed enrollments without completedMaterialIds, preserve completion safely
    const hydratedCompletedIds =
      enr.completedMaterialIds !== undefined
        ? enr.completedMaterialIds
        : enr.status === "Completed"
          ? modMats.map((m) => m.id)
          : [];

    const normalizedEnr: UserTrainingEnrollment = {
      ...enr,
      scheduleId: validScheduleId,
      completedMaterialIds: hydratedCompletedIds,
      finalGrade:
        enr.status === "Cancelled" || enr.status === "Suspended"
          ? 0
          : computeWeightedGrade(enr.quizScores, weights),
      isPassed: false,
    };

    const evalRes = evaluateCompletionAndCertificate({
      enrollment: normalizedEnr,
      module: mod,
      moduleMaterials: modMats,
      quizPackages,
      weights,
      submissions: assessmentSubmissions,
      schedules,
    });

    let nextStatus = normalizedEnr.status;
    if (evalRes.isEligibleForCompletion) {
      nextStatus = "Completed";
    } else if (normalizedEnr.status === "Completed") {
      nextStatus = "On Progress";
    }

    const canIssueCert =
      evalRes.isEligibleForCompletion && normalizedEnr.certificateStatus !== "revoked";

    const certNumber = canIssueCert
      ? normalizedEnr.certificateNumber || formatCertificateSerial(normalizedEnr.id)
      : normalizedEnr.certificateNumber;

    return {
      ...normalizedEnr,
      status: nextStatus,
      finalGrade: evalRes.finalGrade,
      isPassed:
        evalRes.isGradePassed &&
        evalRes.areQuizzesPassed &&
        !evalRes.hasPendingReview &&
        evalRes.isExamPassed &&
        evalRes.isEnrollmentActive,
      certificateNumber: certNumber,
      certificateStatus:
        normalizedEnr.certificateStatus || (certNumber && canIssueCert ? "valid" : undefined),
    };
  });

  const reports = Array.isArray(obj.reports) ? deduplicateById(obj.reports) : defaults.reports;
  const auditLogs = (Array.isArray(obj.auditLogs) ? deduplicateById(obj.auditLogs) : defaults.auditLogs).filter(
    (l) => (l.userRole as string) !== "manajemen"
  );

  const quizPkgIdsSet = new Set(quizPackages.map((p) => p.id));
  const rawPrograms = Array.isArray(obj.tieredPrograms)
    ? deduplicateById(obj.tieredPrograms)
    : defaults.tieredPrograms || [];
  const tieredPrograms: TieredSchoolProgram[] = rawPrograms.map((prog) => ({
    ...prog,
    allowPeriodicSessionAdd: prog.allowPeriodicSessionAdd !== false,
    sessions: normalizeTieredProgramSessions(
      (Array.isArray(prog.sessions) ? prog.sessions : []).map((ses) => ({
        ...ses,
        moduleIds: (ses.moduleIds || []).filter((id) => moduleIdsSet.has(id)),
        quizPackageIds: (ses.quizPackageIds || []).filter((pid) =>
          quizPkgIdsSet.has(pid)
        ),
        caseStudies: Array.isArray(ses.caseStudies) ? ses.caseStudies : [],
        provisions: {
          requireModules: ses.provisions?.requireModules ?? true,
          requireQuizOrGames: ses.provisions?.requireQuizOrGames ?? true,
          requireCaseStudies: ses.provisions?.requireCaseStudies ?? true,
          unlockRule: ses.provisions?.unlockRule || "open",
          minimumScore: ses.provisions?.minimumScore,
          releasePeriodLabel: ses.provisions?.releasePeriodLabel,
          trainerNotes: ses.provisions?.trainerNotes,
        },
      }))
    ),
  }));

  return {
    snapshot: {
      schemaVersion: CURRENT_SCHEMA_VERSION,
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
      moduleWeightModes: obj.moduleWeightModes || {},
      schedules,
      quizPackages,
      mcQuestions,
      essayPrompts,
      caseTasks,
      crosswordClues,
      sopGames,
      assessmentSubmissions,
      enrollments,
      reports,
      auditLogs,
      tieredPrograms,
      personalNotesByUserMaterial,
    },
    migrated,
    warnings,
  };
}

export function loadLMSStoreFromStorage(): {
  snapshot: LMSStoreSnapshot | null;
  error?: string;
} {
  if (typeof window === "undefined") {
    return { snapshot: null };
  }
  try {
    const rawV2 = localStorage.getItem(LMS_STORAGE_KEY_V2);
    const rawV1 = !rawV2 ? localStorage.getItem(LMS_LEGACY_STORAGE_KEY_V1) : null;
    const raw = rawV2 || rawV1;
    if (!raw) return { snapshot: null };

    const parsed = JSON.parse(raw);
    const { snapshot, migrated } = sanitizeAndMigrateSnapshot(parsed);
    if (migrated || !rawV2) {
      saveLMSStoreToStorage(snapshot);
    }
    return { snapshot };
  } catch {
    return {
      snapshot: null,
      error: "Penyimpanan lokal sebelumnya rusak dan telah dipulihkan ke data default yang aman.",
    };
  }
}

export function saveLMSStoreToStorage(snapshot: LMSStoreSnapshot): {
  ok: boolean;
  error?: string;
} {
  if (typeof window === "undefined") return { ok: true };
  try {
    const payload = JSON.stringify({
      ...snapshot,
      schemaVersion: CURRENT_SCHEMA_VERSION,
    });
    localStorage.setItem(LMS_STORAGE_KEY_V2, payload);
    return { ok: true };
  } catch (err) {
    const message =
      err instanceof Error && err.name === "QuotaExceededError"
        ? "Batas kapasitas LocalStorage browser terlampaui. Perubahan terbaru mungkin tidak tersimpan permanen."
        : "Gagal menyimpan perubahan ke LocalStorage browser.";
    return { ok: false, error: message };
  }
}

export function clearLMSStoreFromStorage(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(LMS_STORAGE_KEY_V2);
    localStorage.removeItem(LMS_LEGACY_STORAGE_KEY_V1);
  } catch {
    // Ignore
  }
}
