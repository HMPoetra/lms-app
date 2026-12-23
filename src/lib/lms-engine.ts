import {
  AssessmentSubmissionAnswerItem,
  AssessmentSubmissionRecord,
  CaseStudyTask,
  CrosswordClueItem,
  DurationUnitType,
  EnrollmentStatus,
  EssayPrompt,
  GradingWeightsMap,
  LearningAssignmentRecord,
  ManualTranscriptEntry,
  ModuleArenaWeightConfig,
  ModuleItem,
  ModuleMaterial,
  ModuleQuizPackage,
  MultipleChoiceQuestion,
  QuizCategory,
  SopGameChallenge,
  TieredProgramSession,
  TieredSchoolProgram,
  TrainingSchedule,
  UserTrainingEnrollment,
} from "./lms-types";

export const QUIZ_CATEGORIES: QuizCategory[] = [
  "Pilihan Ganda",
  "Esay",
  "Tugas",
  "Teka Teki Silang",
  "Games",
];

export const DEFAULT_ZERO_WEIGHTS: GradingWeightsMap = {
  "Pilihan Ganda": 0,
  Esay: 0,
  Tugas: 0,
  "Teka Teki Silang": 0,
  Games: 0,
};

export const DEFAULT_MODULE_WEIGHT_CONFIG: ModuleArenaWeightConfig = {
  categoryMode: "manual",
  quizMode: "auto",
  ttsMode: "auto",
  gamesMode: "auto",
};

export function convertDurationToHours(
  value: number,
  unit: DurationUnitType
): number {
  const cleanVal = Math.max(0, Number(value) || 0);
  if (unit === "Hour") return cleanVal * 1;
  if (unit === "Day") return cleanVal * 8;
  if (unit === "Month") return cleanVal * 160;
  return cleanVal;
}

export function formatCertificateSerial(
  enrollmentId: number,
  year = 2026,
  seqOverride?: number
): string {
  const num = Math.max(1, Number(seqOverride ?? enrollmentId) || 1);
  return `CERT/LMS/${year}/${String(num).padStart(4, "0")}`;
}

function safeFiniteNumber(value: unknown, fallback = 0): number {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

export function formatDateTimeNow(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(
    2,
    "0"
  )}-${String(date.getDate()).padStart(2, "0")} ${String(
    date.getHours()
  ).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}:${String(
    date.getSeconds()
  ).padStart(2, "0")}`;
}

export function formatDateMinuteNow(date = new Date()): string {
  return formatDateTimeNow(date).slice(0, 16);
}

/**
 * Hamilton / Largest-Remainder apportionment:
 * Converts non-negative raw counts/values into integer percentages summing to 100.
 */
export function distributeWeightsTo100(rawValues: number[]): number[] {
  const n = rawValues.length;
  if (n === 0) return [];
  const clean = rawValues.map((v) => Math.max(0, Number(v) || 0));
  const sum = clean.reduce((acc, v) => acc + v, 0);

  if (sum <= 0) {
    const base = Math.floor(100 / n);
    let rem = 100 - base * n;
    return clean.map(() => {
      if (rem > 0) {
        rem -= 1;
        return base + 1;
      }
      return base;
    });
  }

  const exact = clean.map((v) => (v / sum) * 100);
  const floors = exact.map((e) => Math.floor(e));
  let remainder = 100 - floors.reduce((acc, f) => acc + f, 0);

  const rankedIndices = exact
    .map((e, idx) => ({ idx, frac: e - floors[idx], raw: clean[idx] }))
    .sort((a, b) => {
      if (b.frac !== a.frac) return b.frac - a.frac;
      return b.raw - a.raw;
    });

  const result = [...floors];
  for (let i = 0; i < rankedIndices.length && remainder > 0; i++) {
    result[rankedIndices[i].idx] += 1;
    remainder -= 1;
  }
  return result;
}

export function computeCategoryWeightsFromCounts(
  counts: Record<QuizCategory, number>,
  activeCategories: QuizCategory[] = QUIZ_CATEGORIES
): GradingWeightsMap {
  const map: GradingWeightsMap = { ...DEFAULT_ZERO_WEIGHTS };
  if (activeCategories.length === 0) return map;
  const raw = activeCategories.map((cat) =>
    Math.max(0, Number(counts[cat] || 0))
  );
  const sum = raw.reduce((acc, v) => acc + v, 0);
  const distributed = distributeWeightsTo100(
    sum > 0 ? raw : activeCategories.map(() => 1)
  );
  activeCategories.forEach((cat, idx) => {
    map[cat] = distributed[idx];
  });
  return map;
}

export function normalizeWeightsForActiveCategories(
  current: GradingWeightsMap | undefined,
  activeCategories: QuizCategory[],
  newlyAddedCategory?: QuizCategory
): GradingWeightsMap {
  const map: GradingWeightsMap = { ...DEFAULT_ZERO_WEIGHTS };
  if (activeCategories.length === 0) return map;
  if (activeCategories.length === 1) {
    map[activeCategories[0]] = 100;
    return map;
  }

  const raw = activeCategories.map((cat) => {
    if (
      cat === newlyAddedCategory &&
      (!current || Number(current[cat] || 0) <= 0)
    ) {
      return Math.round(100 / activeCategories.length);
    }
    return Math.max(0, Number(current?.[cat] || 0));
  });
  const sum = raw.reduce((acc, v) => acc + v, 0);
  const distributed = distributeWeightsTo100(
    sum > 0 ? raw : activeCategories.map(() => 1)
  );
  activeCategories.forEach((cat, idx) => {
    map[cat] = distributed[idx];
  });
  return map;
}

export function computeWeightedGrade(
  scores: Record<QuizCategory, number>,
  weights: GradingWeightsMap,
  manualEntries: ManualTranscriptEntry[] = []
): number {
  const stdWeight = QUIZ_CATEGORIES.reduce(
    (sum, cat) => sum + Math.max(0, safeFiniteNumber(weights?.[cat], 0)),
    0
  );
  const validManual = manualEntries.filter(
    (m) => Math.max(0, safeFiniteNumber(m.weight, 0)) > 0
  );
  const manualWeight = validManual.reduce(
    (sum, m) => sum + Math.max(0, safeFiniteNumber(m.weight, 0)),
    0
  );
  const totalWeight = stdWeight + manualWeight;

  if (totalWeight <= 0) {
    if (manualEntries.length > 0) {
      const avg =
        manualEntries.reduce(
          (sum, m) => sum + Math.min(100, Math.max(0, safeFiniteNumber(m.score, 0))),
          0
        ) / manualEntries.length;
      return Number(avg.toFixed(2));
    }
    return 0;
  }

  let total = 0;
  for (const cat of QUIZ_CATEGORIES) {
    const clampedScore = Math.min(100, Math.max(0, safeFiniteNumber(scores?.[cat], 0)));
    const weight = Math.max(0, safeFiniteNumber(weights?.[cat], 0));
    total += (clampedScore * weight) / totalWeight;
  }
  for (const m of validManual) {
    const clampedScore = Math.min(100, Math.max(0, safeFiniteNumber(m.score, 0)));
    const weight = Math.max(0, safeFiniteNumber(m.weight, 0));
    total += (clampedScore * weight) / totalWeight;
  }
  return Number.isFinite(total) ? Number(total.toFixed(2)) : 0;
}

export function computeModuleCategoryCounts(
  moduleId: number,
  quizPackages: ModuleQuizPackage[],
  mcList: MultipleChoiceQuestion[],
  essayList: EssayPrompt[],
  caseList: CaseStudyTask[],
  clueList: CrosswordClueItem[],
  gameList: SopGameChallenge[]
): Record<QuizCategory, number> {
  const linkedPkgIds = new Set(
    quizPackages
      .filter((p) => p.moduleId === moduleId || p.linkedModuleIds?.includes(moduleId))
      .map((p) => p.id)
  );
  const matches = (item: { moduleId: number; quizPackageId?: string }) =>
    item.moduleId === moduleId ||
    (item.quizPackageId ? linkedPkgIds.has(item.quizPackageId) : false);

  return {
    "Pilihan Ganda": mcList.filter(matches).length,
    Esay: essayList.filter(matches).length,
    Tugas: caseList.filter(matches).length,
    "Teka Teki Silang": clueList.filter(matches).length,
    Games: gameList
      .filter(matches)
      .reduce((sum, g) => sum + g.orderedSteps.length, 0),
  };
}

export function findLatestSubmissionForParticipant(
  submissions: AssessmentSubmissionRecord[],
  criteria: {
    category: QuizCategory;
    moduleId: number;
    quizPackageId?: string;
    enrollmentId?: number;
    participantName?: string;
    excludeSubmissionId?: number;
    isExam?: boolean;
    examMaterialId?: number;
  }
): AssessmentSubmissionRecord | undefined {
  const normalizedTargetName = (criteria.participantName || "")
    .trim()
    .toLowerCase();
  if (criteria.enrollmentId === undefined && !normalizedTargetName) {
    return undefined;
  }

  const ordered = [...submissions].sort((a, b) => b.id - a.id);
  return ordered.find((s) => {
    if (
      criteria.excludeSubmissionId !== undefined &&
      s.id === criteria.excludeSubmissionId
    ) {
      return false;
    }
    if (criteria.isExam !== undefined && Boolean(s.isExam) !== criteria.isExam) {
      return false;
    }
    if (s.category !== criteria.category) return false;
    if (s.moduleId !== criteria.moduleId) return false;

    if (criteria.isExam && criteria.examMaterialId !== undefined) {
      if (s.examMaterialId !== undefined && s.examMaterialId !== criteria.examMaterialId) {
        return false;
      }
    } else if (criteria.quizPackageId) {
      if (s.quizPackageId && s.quizPackageId !== criteria.quizPackageId) {
        return false;
      }
    }

    if (criteria.enrollmentId !== undefined) {
      return s.enrollmentId === criteria.enrollmentId;
    }
    return (
      Boolean(normalizedTargetName) &&
      s.participantName.trim().toLowerCase() === normalizedTargetName
    );
  });
}

export function hasEnrollmentVerifiedVirtualAttendance(
  schedules: TrainingSchedule[],
  enrollmentId: number,
  moduleId?: number
): boolean {
  return schedules.some((s) => {
    if (s.scheduleStatus === "Cancelled") return false;
    if (s.method !== "Online" && s.method !== "Hybrid") return false;
    if (moduleId !== undefined && s.moduleId !== moduleId) return false;
    const entry = s.attendanceMap?.[enrollmentId];
    return entry?.status === "Hadir";
  });
}

export interface MaterialLockEvaluation {
  locked: boolean;
  reason?: string;
  missingRequirements: string[];
  completedRequirements: string[];
}

export interface MaterialLockEvaluation {
  locked: boolean;
  reason?: string;
  missingRequirements: string[];
  completedRequirements: string[];
}

function isPriorMaterialSatisfied(params: {
  priorMaterial: ModuleMaterial;
  module: ModuleItem | null | undefined;
  completedMaterialIds: number[];
  submissions?: AssessmentSubmissionRecord[];
  enrollment?: UserTrainingEnrollment | null;
  enrollmentId?: number;
  quizPackages?: ModuleQuizPackage[];
  schedules: TrainingSchedule[];
}): { satisfied: boolean; missingReason?: string } {
  const {
    priorMaterial,
    module,
    completedMaterialIds,
    submissions = [],
    enrollment,
    enrollmentId,
    quizPackages = [],
    schedules,
  } = params;

  const effEnrollmentId = enrollment?.id ?? enrollmentId;
  const modPass = module?.passingGrade ?? 75;

  if (priorMaterial.contentType === "Exam" || priorMaterial.isExam) {
    if (enrollment?.finalExamPassed) return { satisfied: true };
    const kkm = resolveExamPassingGrade(priorMaterial, modPass);
    const examSubs = submissions.filter(
      (s) =>
        Boolean(s.isExam) &&
        (effEnrollmentId === undefined || s.enrollmentId === effEnrollmentId) &&
        (s.examMaterialId === priorMaterial.id || s.examMaterialId === undefined)
    );
    const passed = examSubs.some(
      (s) => s.reviewStatus !== "pending_review" && safeFiniteNumber(s.score, 0) >= kkm
    );
    if (passed || completedMaterialIds.includes(priorMaterial.id)) {
      return { satisfied: true };
    }
    return {
      satisfied: false,
      missingReason: `Selesaikan & lulus "${priorMaterial.materialTitle}" (KKM ${kkm}) terlebih dahulu`,
    };
  }

  if (priorMaterial.contentType === "Quiz") {
    const linkedPkg =
      (priorMaterial.quizId
        ? quizPackages.find((p) => p.id === String(priorMaterial.quizId))
        : undefined) ||
      quizPackages.find(
        (p) =>
          p.title.trim().toLowerCase() ===
          priorMaterial.materialTitle.trim().toLowerCase()
      );
    if (linkedPkg) {
      const kkm = linkedPkg.passingGrade ?? modPass;
      const pkgSubs = [...submissions]
        .filter(
          (s) =>
            !s.isExam &&
            (effEnrollmentId === undefined || s.enrollmentId === effEnrollmentId) &&
            (s.quizPackageId
              ? s.quizPackageId === linkedPkg.id
              : s.category === linkedPkg.category)
        )
        .sort((a, b) => b.id - a.id);
      if (pkgSubs.length > 0 && pkgSubs[0].reviewStatus === "pending_review") {
        return {
          satisfied: false,
          missingReason: `Menunggu penilaian Trainer untuk "${priorMaterial.materialTitle}"`,
        };
      }
      const best = pkgSubs
        .filter((s) => s.reviewStatus !== "pending_review")
        .reduce((mx, s) => Math.max(mx, safeFiniteNumber(s.score, 0)), -1);
      if (best >= kkm) return { satisfied: true };
      return {
        satisfied: false,
        missingReason: `Tuntaskan "${priorMaterial.materialTitle}" hingga mencapai KKM (${kkm})`,
      };
    }
  }

  if (
    priorMaterial.requireAttendance &&
    effEnrollmentId !== undefined &&
    module &&
    !hasEnrollmentVerifiedVirtualAttendance(schedules, effEnrollmentId, module.id)
  ) {
    return {
      satisfied: false,
      missingReason: `Kehadiran "Hadir" pada "${priorMaterial.materialTitle}" belum terverifikasi`,
    };
  }

  if (completedMaterialIds.includes(priorMaterial.id)) {
    return { satisfied: true };
  }
  return {
    satisfied: false,
    missingReason: `Selesaikan materi #${priorMaterial.sequenceOrder} (${priorMaterial.materialTitle}) terlebih dahulu`,
  };
}

export function evaluateMaterialLockState(params: {
  material: ModuleMaterial;
  module: ModuleItem | null | undefined;
  moduleMaterials: ModuleMaterial[];
  completedMaterialIds: number[];
  enrollmentId?: number;
  enrollment?: UserTrainingEnrollment | null;
  submissions?: AssessmentSubmissionRecord[];
  quizPackages?: ModuleQuizPackage[];
  learningAssignments?: LearningAssignmentRecord[];
  allEnrollments?: UserTrainingEnrollment[];
  schedules: TrainingSchedule[];
}): MaterialLockEvaluation {
  const {
    material,
    module,
    moduleMaterials,
    completedMaterialIds,
    enrollmentId,
    enrollment,
    submissions = [],
    quizPackages = [],
    learningAssignments = [],
    allEnrollments = [],
    schedules,
  } = params;

  const missingRequirements: string[] = [];
  const completedRequirements: string[] = [];
  const sorted = [...moduleMaterials].sort(
    (a, b) => a.sequenceOrder - b.sequenceOrder
  );
  const priorMaterials = sorted.filter(
    (m) => m.sequenceOrder < material.sequenceOrder
  );

  // Module-level sequential learning assignment check (Initial Learning Assignment order)
  if (module && enrollment && learningAssignments.length > 0 && allEnrollments.length > 0) {
    const userAssignments = [...learningAssignments]
      .filter((a) => a.userId === enrollment.traineeId)
      .sort((a, b) => a.sequenceOrder - b.sequenceOrder);
    const currentAssign = userAssignments.find((a) => a.moduleId === module.id);
    if (currentAssign) {
      const priorAssigns = userAssignments.filter(
        (a) => a.sequenceOrder < currentAssign.sequenceOrder
      );
      for (const pa of priorAssigns) {
        const donePrior = allEnrollments.some(
          (e) =>
            e.traineeId === enrollment.traineeId &&
            e.moduleId === pa.moduleId &&
            e.status === "Completed" &&
            e.isPassed
        );
        if (!donePrior) {
          missingRequirements.push(
            `Selesaikan modul urutan #${pa.sequenceOrder} dari penugasan pembelajaran Anda terlebih dahulu`
          );
          break;
        }
      }
    }
  }

  // Sequential progression rule across materials (enabled unless explicitly set to "none" or module disabled)
  const moduleRequiresSequential = module?.requireSequentialMaterials !== false;
  const effectivePrereqMode = material.prerequisiteMode || (moduleRequiresSequential ? "sequential" : "none");
  if (
    moduleRequiresSequential &&
    effectivePrereqMode !== "none" &&
    !material.quizIsManuallyUnlocked &&
    priorMaterials.length > 0
  ) {
    const mandatoryPriors = priorMaterials.filter((m) => m.isMandatory !== false);
    for (const pMat of mandatoryPriors) {
      const check = isPriorMaterialSatisfied({
        priorMaterial: pMat,
        module,
        completedMaterialIds,
        submissions,
        enrollment,
        enrollmentId,
        quizPackages,
        schedules,
      });
      if (!check.satisfied) {
        missingRequirements.push(
          check.missingReason ||
            `Selesaikan materi #${pMat.sequenceOrder} (${pMat.materialTitle}) terlebih dahulu`
        );
        break;
      }
    }
    if (mandatoryPriors.length > 0 && missingRequirements.length === 0) {
      completedRequirements.push(
        `Urutan bertahap #1-${mandatoryPriors.length} terpenuhi`
      );
    }
  }

  // Explicit specific prerequisite material IDs configured by Admin/Trainer
  if (Array.isArray(material.prerequisiteMaterialIds) && material.prerequisiteMaterialIds.length > 0) {
    for (const reqId of material.prerequisiteMaterialIds) {
      if (reqId === material.id) continue;
      const reqMat = sorted.find((m) => m.id === reqId);
      if (!reqMat) continue;
      const check = isPriorMaterialSatisfied({
        priorMaterial: reqMat,
        module,
        completedMaterialIds,
        submissions,
        enrollment,
        enrollmentId,
        quizPackages,
        schedules,
      });
      if (!check.satisfied) {
        const msg =
          check.missingReason ||
          `Prasyarat materi "${reqMat.materialTitle}" belum selesai`;
        if (!missingRequirements.includes(msg)) {
          missingRequirements.push(msg);
        }
      } else {
        completedRequirements.push(`Prasyarat "${reqMat.materialTitle}" selesai`);
      }
    }
  }

  // Explicit completion type requirements per material
  const effEnrId = enrollment?.id ?? enrollmentId;
  if (material.requireAttendance && module) {
    const attended =
      effEnrId !== undefined
        ? hasEnrollmentVerifiedVirtualAttendance(schedules, effEnrId, module.id)
        : false;
    if (attended) {
      completedRequirements.push("Kehadiran sesi pelatihan terverifikasi");
    } else {
      missingRequirements.push(
        "Wajib menyelesaikan kehadiran (Hadir) pada sesi pelatihan terlebih dahulu"
      );
    }
  }

  if (material.requireQuizPass && module) {
    const quizPriors = priorMaterials.filter((m) => m.contentType === "Quiz" && !m.isExam);
    const kkm = module.passingGrade ?? 75;
    const allQuizOk =
      quizPriors.length > 0
        ? quizPriors.every((qm) =>
            isPriorMaterialSatisfied({
              priorMaterial: qm,
              module,
              completedMaterialIds,
              submissions,
              enrollment,
              enrollmentId,
              quizPackages,
              schedules,
            }).satisfied
          )
        : submissions.some(
            (s) =>
              (effEnrId === undefined || s.enrollmentId === effEnrId) &&
              !s.isExam &&
              s.category === "Pilihan Ganda" &&
              s.reviewStatus !== "pending_review" &&
              safeFiniteNumber(s.score, 0) >= kkm
          );
    if (allQuizOk) {
      completedRequirements.push(`Syarat lulus quiz (>= ${kkm}) terpenuhi`);
    } else {
      missingRequirements.push(`Wajib lulus quiz prasyarat (minimal ${kkm}) terlebih dahulu`);
    }
  }

  if (material.requireTaskApproval && module) {
    const taskSubs = submissions.filter(
      (s) =>
        (effEnrId === undefined || s.enrollmentId === effEnrId) &&
        (s.category === "Tugas" || s.category === "Esay")
    );
    const kkm = module.passingGrade ?? 75;
    const taskApproved = taskSubs.some(
      (s) => s.reviewStatus !== "pending_review" && safeFiniteNumber(s.score, 0) >= kkm
    );
    if (taskApproved) {
      completedRequirements.push("Tugas prasyarat disetujui & lulus");
    } else {
      missingRequirements.push(
        "Wajib mengumpulkan & lulus persetujuan Trainer pada Tugas prasyarat"
      );
    }
  }

  if (material.requireEvaluation && module) {
    if (enrollment?.finalExamPassed) {
      completedRequirements.push("Evaluasi / Ujian prasyarat terpenuhi");
    } else {
      missingRequirements.push("Wajib menuntaskan evaluasi / ujian prasyarat terlebih dahulu");
    }
  }

  // Module-level prerequisite for Quiz & Exam
  if (
    module?.lockTaskUntilMaterialsCompleted &&
    (material.contentType === "Quiz" ||
      material.contentType === "Exam" ||
      material.isExam)
  ) {
    const corePriors = sorted.filter(
      (m) => m.contentType !== "Quiz" && m.contentType !== "Exam" && !m.isExam
    );
    const unfinishedCore = corePriors.filter(
      (m) => !completedMaterialIds.includes(m.id)
    );
    if (corePriors.length > 0) {
      if (unfinishedCore.length === 0) {
        completedRequirements.push(
          `Seluruh ${corePriors.length} materi pembelajaran wajib telah selesai`
        );
      } else if (material.contentType === "Quiz") {
        // Only block Quiz via module lock if material itself doesn't explicitly override to "none"
        if (material.quizLockType !== "none" && !material.quizIsManuallyUnlocked) {
          missingRequirements.push(
            `Selesaikan ${unfinishedCore.length} materi teori/praktik modul terlebih dahulu`
          );
        }
      } else if (material.contentType === "Exam" || material.isExam) {
        if (material.examGatingMode !== "none") {
          missingRequirements.push(
            `Selesaikan ${unfinishedCore.length} materi teori/praktik modul terlebih dahulu`
          );
        }
      }
    }
  }

  if (material.contentType === "Quiz") {
    if (material.quizIsManuallyUnlocked) {
      completedRequirements.push("Akses kuis dibuka manual oleh Trainer");
    } else if (material.quizLockType === "manual") {
      missingRequirements.push("Menunggu Trainer membuka kunci kuis secara manual");
    } else if (material.quizLockType === "material") {
      const reqMat = sorted.find(
        (m) => m.materialTitle === material.requiredMaterialTitle
      );
      if (reqMat) {
        const reqCheck = isPriorMaterialSatisfied({
          priorMaterial: reqMat,
          module,
          completedMaterialIds,
          submissions,
          enrollment,
          enrollmentId,
          quizPackages,
          schedules,
        });
        if (reqCheck.satisfied) {
          completedRequirements.push(
            `Materi prasyarat "${reqMat.materialTitle}" selesai`
          );
        } else {
          missingRequirements.push(
            reqCheck.missingReason || `Selesaikan materi "${reqMat.materialTitle}" terlebih dahulu`
          );
        }
      }
    } else if (material.quizLockType === "virtual_session") {
      const attendedOnline =
        enrollmentId !== undefined && module
          ? hasEnrollmentVerifiedVirtualAttendance(
            schedules,
            enrollmentId,
            module.id
          )
          : false;
      if (attendedOnline) {
        completedRequirements.push(
          `Kehadiran "Hadir" pada sesi virtual terverifikasi`
        );
      } else {
        missingRequirements.push(
          `Menunggu presensi "Hadir" di batch Online (${material.zoomMeetingTitle || "Sesi Virtual"
          }) atau dibuka manual Trainer`
        );
      }
    }
  }

  if (material.contentType === "Exam" || material.isExam) {
    const mode =
      material.examGatingMode ||
      (material.requiresAllPriorCompleted ? "all" : "none");
    if (mode === "all") {
      const nonExamPriors = priorMaterials.filter(
        (m) => m.contentType !== "Exam" && !m.isExam
      );
      const unfinished = nonExamPriors.filter(
        (m) =>
          !isPriorMaterialSatisfied({
            priorMaterial: m,
            module,
            completedMaterialIds,
            submissions,
            enrollment,
            enrollmentId,
            quizPackages,
            schedules,
          }).satisfied
      );
      if (unfinished.length > 0) {
        missingRequirements.push(
          `Selesaikan seluruh ${unfinished.length} materi/kuis prasyarat (#1 s/d #${nonExamPriors.length}) sebelum Ujian Akhir`
        );
      } else if (nonExamPriors.length > 0) {
        completedRequirements.push(
          `Seluruh ${nonExamPriors.length} materi & kuis prasyarat telah tuntas`
        );
      }
    } else if (mode === "checkpoint" && material.requiredCheckpointOrder) {
      const upToCheckpoint = sorted.filter(
        (m) =>
          m.sequenceOrder <= (material.requiredCheckpointOrder || 0) &&
          m.id !== material.id
      );
      const unfinished = upToCheckpoint.filter(
        (m) =>
          !isPriorMaterialSatisfied({
            priorMaterial: m,
            module,
            completedMaterialIds,
            submissions,
            enrollment,
            enrollmentId,
            quizPackages,
            schedules,
          }).satisfied
      );
      const cpMat = sorted.find(
        (m) => m.sequenceOrder === material.requiredCheckpointOrder
      );
      if (unfinished.length > 0) {
        missingRequirements.push(
          `Selesaikan materi #1 s/d #${material.requiredCheckpointOrder} (${cpMat?.materialTitle || "Checkpoint"
          })`
        );
      } else {
        completedRequirements.push(
          `Checkpoint #${material.requiredCheckpointOrder} terpenuhi`
        );
      }
    } else if (mode === "none") {
      completedRequirements.push("Tanpa prasyarat (akses langsung)");
    }
  }

  return {
    locked: missingRequirements.length > 0,
    reason: missingRequirements[0],
    missingRequirements,
    completedRequirements,
  };
}

export type LearningProgressionStatus = "Completed" | "In Progress" | "Locked";

export interface EnrollmentProgressionSummary {
  progressPercent: number;
  completedCount: number;
  inProgressCount: number;
  lockedCount: number;
  totalCount: number;
  itemStates: Record<
    string,
    {
      status: LearningProgressionStatus;
      reason?: string;
      missingRequirements: string[];
    }
  >;
}

export function computeEnrollmentProgressionSummary(params: {
  enrollment: UserTrainingEnrollment;
  module: ModuleItem | undefined;
  moduleMaterials: ModuleMaterial[];
  quizPackages: ModuleQuizPackage[];
  submissions: AssessmentSubmissionRecord[];
  schedules: TrainingSchedule[];
  learningAssignments?: LearningAssignmentRecord[];
  allEnrollments?: UserTrainingEnrollment[];
}): EnrollmentProgressionSummary {
  const {
    enrollment,
    module,
    moduleMaterials,
    quizPackages,
    submissions,
    schedules,
    learningAssignments = [],
    allEnrollments = [],
  } = params;

  const queue = buildUnifiedModuleQueue({
    moduleId: enrollment.moduleId,
    materials: moduleMaterials,
    quizPackages,
  });
  const completedIds = enrollment.completedMaterialIds || [];
  const itemStates: EnrollmentProgressionSummary["itemStates"] = {};
  let completedCount = 0;
  let inProgressCount = 0;
  let lockedCount = 0;
  let firstPendingSeen = false;

  for (const item of queue) {
    const done = isUnifiedQueueItemCompleted({
      item,
      completedMaterialIds: completedIds,
      submissions,
      enrollment,
      modulePassingGrade: module?.passingGrade ?? 75,
    });

    if (done) {
      itemStates[item.key] = {
        status: "Completed",
        missingRequirements: [],
      };
      completedCount += 1;
      continue;
    }

    let locked = false;
    let reason: string | undefined;
    let missingRequirements: string[] = [];

    if (item.material) {
      const matLock = evaluateMaterialLockState({
        material: item.material,
        module,
        moduleMaterials,
        completedMaterialIds: completedIds,
        enrollmentId: enrollment.id,
        enrollment,
        submissions,
        quizPackages,
        learningAssignments,
        allEnrollments,
        schedules,
      });
      if (matLock.locked) {
        locked = true;
        reason = matLock.reason;
        missingRequirements = [...matLock.missingRequirements];
      }
    }

    const seqEnabled = module?.requireSequentialMaterials !== false;
    if (!locked && seqEnabled && firstPendingSeen && !item.material?.quizIsManuallyUnlocked) {
      locked = true;
      reason = "Selesaikan materi/evaluasi sebelumnya secara berurutan terlebih dahulu.";
      missingRequirements.push(reason);
    }

    firstPendingSeen = true;
    if (locked) {
      itemStates[item.key] = {
        status: "Locked",
        reason,
        missingRequirements,
      };
      lockedCount += 1;
    } else {
      itemStates[item.key] = {
        status: "In Progress",
        missingRequirements: [],
      };
      inProgressCount += 1;
    }
  }

  const totalCount = queue.length;
  const progressPercent =
    totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  return {
    progressPercent,
    completedCount,
    inProgressCount,
    lockedCount,
    totalCount,
    itemStates,
  };
}

export function resolveExamPassingGrade(
  examMaterial: ModuleMaterial | undefined | null,
  modulePassingGrade?: number
): number {
  if (!examMaterial) return modulePassingGrade ?? 75;
  const explicit = Number(examMaterial.passingGrade);
  if (Number.isFinite(explicit) && explicit >= 1 && explicit <= 100) {
    return explicit;
  }
  const examId = String(examMaterial.quizId || "");
  if (examId === "exam-cert-ftth-k3-final") return 80;
  if (examId === "exam-praktik-lapangan-final") return 85;
  if (examId === "exam-post-test-teori") return 75;
  return modulePassingGrade || 80;
}

export interface EligibilityRequirementCheck {
  key: string;
  label: string;
  met: boolean;
  detail: string;
}

export interface CompletionAndCertificateEvaluation {
  finalGrade: number;
  passingGrade: number;
  isGradePassed: boolean;
  hasPendingReview: boolean;
  pendingReviewCategories: QuizCategory[];
  mandatoryMaterialsTotal: number;
  mandatoryMaterialsCompleted: number;
  areMaterialsCompleted: boolean;
  quizzesTotal: number;
  quizzesPassedCount: number;
  failedOrUnattemptedQuizzes: string[];
  areQuizzesPassed: boolean;
  hasExamMaterial: boolean;
  examsTotal: number;
  examsPassedCount: number;
  isExamPassed: boolean;
  isAttendanceMet: boolean;
  attendanceStatus?: string;
  isEnrollmentActive: boolean;
  isEligibleForCompletion: boolean;
  isEligibleForCertificate: boolean;
  requirements: EligibilityRequirementCheck[];
}

export function evaluateCompletionAndCertificate(params: {
  enrollment: UserTrainingEnrollment;
  module: ModuleItem | undefined;
  moduleMaterials: ModuleMaterial[];
  quizPackages?: ModuleQuizPackage[];
  weights: GradingWeightsMap;
  submissions: AssessmentSubmissionRecord[];
  schedules: TrainingSchedule[];
}): CompletionAndCertificateEvaluation {
  const {
    enrollment,
    module,
    moduleMaterials,
    quizPackages = [],
    weights,
    submissions,
    schedules,
  } = params;

  const passingGrade = module?.passingGrade ?? 75;
  const isCancelledOrSuspended =
    enrollment.status === "Cancelled" || enrollment.status === "Suspended";
  const isEnrollmentActive = !isCancelledOrSuspended;

  const finalGrade = isCancelledOrSuspended
    ? 0
    : computeWeightedGrade(
      enrollment.quizScores,
      weights,
      enrollment.manualTranscriptEntries || []
    );

  const enrollmentSubs = submissions.filter(
    (s) =>
      s.enrollmentId === enrollment.id ||
      (s.enrollmentId === undefined &&
        s.moduleId === enrollment.moduleId &&
        s.participantName.trim().toLowerCase() ===
        enrollment.fullName.trim().toLowerCase())
  );

  // Latest submission per (category, quizPackageId) to avoid stale pending_review blocking after remedial/re-submit
  const latestByPkgKey = new Map<string, AssessmentSubmissionRecord>();
  [...enrollmentSubs]
    .sort((a, b) => b.id - a.id)
    .forEach((sub) => {
      const key = `${sub.category}::${sub.quizPackageId || sub.moduleId}::${sub.isExam ? "exam" : "quiz"
        }`;
      if (!latestByPkgKey.has(key)) {
        latestByPkgKey.set(key, sub);
      }
    });

  const pendingSubs = Array.from(latestByPkgKey.values()).filter(
    (s) => s.reviewStatus === "pending_review"
  );
  const hasPendingReview = pendingSubs.length > 0;
  const pendingReviewCategories = Array.from(
    new Set(pendingSubs.map((s) => s.category))
  );

  const completedSet = new Set(enrollment.completedMaterialIds || []);
  const mandatoryMats = moduleMaterials.filter(
    (m) =>
      m.isMandatory !== false &&
      m.contentType !== "Quiz" &&
      m.contentType !== "Exam" &&
      !m.isExam
  );
  const mandatoryMaterialsTotal = mandatoryMats.length;
  const mandatoryMaterialsCompleted = mandatoryMats.filter((m) =>
    completedSet.has(m.id)
  ).length;
  const areMaterialsCompleted =
    mandatoryMaterialsTotal === 0 ||
    mandatoryMaterialsCompleted === mandatoryMaterialsTotal;

  // Check every linked Quiz package & standalone Quiz material in syllabus
  const modPackages = quizPackages.filter(
    (pkg) =>
      pkg.moduleId === enrollment.moduleId ||
      (pkg.linkedModuleIds || []).includes(enrollment.moduleId)
  );
  const quizMats = moduleMaterials.filter(
    (m) => m.contentType === "Quiz" && !m.isExam
  );
  const unmatchedQuizMats: ModuleMaterial[] = [];
  quizMats.forEach((qm) => {
    const normTitle = qm.materialTitle.trim().toLowerCase();
    const matched =
      (qm.quizId
        ? modPackages.find((p) => p.id === String(qm.quizId))
        : undefined) ||
      modPackages.find((p) => p.title.trim().toLowerCase() === normTitle);
    if (!matched) {
      unmatchedQuizMats.push(qm);
    }
  });

  const pkgCountByCat: Partial<Record<QuizCategory, number>> = {};
  modPackages.forEach((p) => {
    pkgCountByCat[p.category] = (pkgCountByCat[p.category] || 0) + 1;
  });

  const failedOrUnattemptedQuizzes: string[] = [];
  let quizzesPassedCount = 0;

  modPackages.forEach((pkg) => {
    const pkgKkm = pkg.passingGrade ?? passingGrade;
    const pkgSubs = [...enrollmentSubs]
      .filter(
        (s) =>
          !s.isExam &&
          (s.quizPackageId
            ? s.quizPackageId === pkg.id
            : s.category === pkg.category)
      )
      .sort((a, b) => b.id - a.id);
    const gradedPkgSubs = pkgSubs.filter((s) => s.reviewStatus !== "pending_review");
    const bestGradedScore = gradedPkgSubs.reduce(
      (max, s) => Math.max(max, safeFiniteNumber(s.score, 0)),
      -1
    );
    const catScore = Math.min(
      100,
      Math.max(0, safeFiniteNumber(enrollment.quizScores?.[pkg.category], 0))
    );
    const hasMultiInCat = (pkgCountByCat[pkg.category] || 0) > 1;
    const catPendingReview = pendingReviewCategories.includes(pkg.category);

    let pkgPassed = false;
    if (pkgSubs.length > 0) {
      // If latest submission is pending_review, wait unless another graded attempt already passed?
      // Wait: if pending_review is active on latest submission, hasPendingReview is true anyway; require graded pass >= pkgKkm
      if (pkgSubs[0].reviewStatus !== "pending_review") {
        pkgPassed = bestGradedScore >= pkgKkm;
      }
    } else if (!catPendingReview && !hasMultiInCat && catScore >= pkgKkm) {
      pkgPassed = true;
    }

    if (pkgPassed) {
      quizzesPassedCount += 1;
    } else {
      failedOrUnattemptedQuizzes.push(pkg.title);
    }
  });

  unmatchedQuizMats.forEach((qm) => {
    const qmSubs = [...enrollmentSubs]
      .filter(
        (s) =>
          !s.isExam &&
          (s.quizPackageId === String(qm.quizId || "") ||
            s.quizPackageId === `mat-${qm.id}`)
      )
      .sort((a, b) => b.id - a.id);
    const latestSub = qmSubs[0];
    const passed = latestSub
      ? latestSub.reviewStatus !== "pending_review" && latestSub.score >= passingGrade
      : completedSet.has(qm.id);
    if (passed) {
      quizzesPassedCount += 1;
    } else {
      failedOrUnattemptedQuizzes.push(qm.materialTitle);
    }
  });

  const quizzesTotal = modPackages.length + unmatchedQuizMats.length;
  const areQuizzesPassed =
    quizzesTotal === 0 || quizzesPassedCount === quizzesTotal;

  // Check Final Exam(s)
  const examMaterials = moduleMaterials.filter(
    (m) => m.contentType === "Exam" || m.isExam
  );
  const examsTotal = examMaterials.length;
  const hasExamMaterial = examsTotal > 0;
  let examsPassedCount = 0;

  examMaterials.forEach((examMat) => {
    const examKkm = resolveExamPassingGrade(examMat, passingGrade);
    const examSubs = [...enrollmentSubs]
      .filter(
        (s) =>
          Boolean(s.isExam) &&
          (s.examMaterialId === examMat.id ||
            (!s.examMaterialId && examsTotal === 1))
      )
      .sort((a, b) => b.id - a.id);
    const latestExamSub = examSubs[0];
    let passed = false;
    if (latestExamSub) {
      passed =
        latestExamSub.reviewStatus !== "pending_review" &&
        latestExamSub.score >= examKkm;
    } else if (examsTotal === 1) {
      passed = Boolean(enrollment.finalExamPassed);
    }
    if (passed) examsPassedCount += 1;
  });

  const isExamPassed = !hasExamMaterial || examsPassedCount === examsTotal;

  const linkedSchedule = enrollment.scheduleId
    ? schedules.find(
      (s) => s.id === enrollment.scheduleId && s.scheduleStatus !== "Cancelled"
    )
    : schedules.find(
      (s) =>
        s.scheduleStatus !== "Cancelled" &&
        (s.participantEnrollmentIds || []).includes(enrollment.id)
    );
  const attendanceEntry = linkedSchedule?.attendanceMap?.[enrollment.id];
  const attendanceStatus = attendanceEntry?.status;
  // Attendance blocks if explicitly marked Alpha on an active schedule
  const isAttendanceMet = !linkedSchedule || attendanceStatus !== "Alpha";

  const hasStdWeight = QUIZ_CATEGORIES.some(
    (c) => Math.max(0, safeFiniteNumber(weights?.[c], 0)) > 0
  );
  const hasManualEntries = (enrollment.manualTranscriptEntries || []).length > 0;
  const effectiveFinalGrade =
    !hasStdWeight && !hasManualEntries && quizzesTotal === 0
      ? hasExamMaterial
        ? safeFiniteNumber(enrollment.finalExamScore, 0)
        : areMaterialsCompleted && isEnrollmentActive
          ? 100
          : 0
      : finalGrade;

  const isGradePassed = effectiveFinalGrade >= passingGrade && isEnrollmentActive;

  const requirements: EligibilityRequirementCheck[] = [
    {
      key: "enrollment",
      label: "Status Enrollment Aktif",
      met: isEnrollmentActive,
      detail: isEnrollmentActive
        ? `Status saat ini: ${enrollment.status}`
        : `Enrollment berstatus ${enrollment.status}`,
    },
    {
      key: "materials",
      label: "Materi Pembelajaran Wajib",
      met: areMaterialsCompleted,
      detail:
        mandatoryMaterialsTotal > 0
          ? `${mandatoryMaterialsCompleted}/${mandatoryMaterialsTotal} materi selesai`
          : "Tidak ada materi wajib terdaftar",
    },
    {
      key: "quizzes",
      label: "Lulus Semua Quiz Modul",
      met: areQuizzesPassed,
      detail:
        quizzesTotal > 0
          ? areQuizzesPassed
            ? `${quizzesPassedCount}/${quizzesTotal} quiz lulus KKM`
            : `${quizzesPassedCount}/${quizzesTotal} lulus (${failedOrUnattemptedQuizzes.slice(0, 2).join(", ")}${failedOrUnattemptedQuizzes.length > 2 ? "..." : ""})`
          : "Tidak ada paket quiz khusus",
    },
    {
      key: "exam",
      label: "Ujian Akhir Modul",
      met: isExamPassed,
      detail: hasExamMaterial
        ? isExamPassed
          ? `${examsPassedCount}/${examsTotal} ujian lulus${enrollment.finalExamScore !== undefined
            ? ` (${enrollment.finalExamScore})`
            : ""
          }`
          : enrollment.finalExamScore !== undefined
            ? `Skor ${enrollment.finalExamScore} belum memenuhi KKM ujian`
            : `0/${examsTotal} ujian selesai & lulus`
        : "Modul tidak mensyaratkan Ujian Akhir terpisah",
    },
    {
      key: "grading",
      label: "Tidak Ada Koreksi Tertunda",
      met: !hasPendingReview,
      detail: hasPendingReview
        ? `Menunggu koreksi Trainer (${pendingReviewCategories.join(", ")})`
        : "Seluruh evaluasi telah dinilai",
    },
    {
      key: "grade",
      label: `Nilai Akhir >= KKM (${passingGrade})`,
      met: isGradePassed,
      detail: `Nilai Akhir: ${effectiveFinalGrade.toFixed(2)} / ${passingGrade}`,
    },
    {
      key: "attendance",
      label: "Kehadiran Batch Pelatihan",
      met: isAttendanceMet,
      detail: linkedSchedule
        ? attendanceStatus === "Alpha"
          ? `Batch ${linkedSchedule.batchCode}: Alpha (Tidak memenuhi syarat)`
          : attendanceStatus && attendanceStatus !== "Belum Dicatat"
            ? `Batch ${linkedSchedule.batchCode}: ${attendanceStatus}`
            : `Batch ${linkedSchedule.batchCode}: Belum Dicatat (Tidak memblokir kelulusan)`
        : "Tidak terikat jadwal batch khusus",
    },
  ];

  const isEligibleForCompletion =
    isEnrollmentActive &&
    areMaterialsCompleted &&
    areQuizzesPassed &&
    !hasPendingReview &&
    isExamPassed &&
    isAttendanceMet &&
    isGradePassed;

  const isEligibleForCertificate =
    isEligibleForCompletion && enrollment.certificateStatus !== "revoked";

  return {
    finalGrade: effectiveFinalGrade,
    passingGrade,
    isGradePassed,
    hasPendingReview,
    pendingReviewCategories,
    mandatoryMaterialsTotal,
    mandatoryMaterialsCompleted,
    areMaterialsCompleted,
    quizzesTotal,
    quizzesPassedCount,
    failedOrUnattemptedQuizzes,
    areQuizzesPassed,
    hasExamMaterial,
    examsTotal,
    examsPassedCount,
    isExamPassed,
    isAttendanceMet,
    attendanceStatus,
    isEnrollmentActive,
    isEligibleForCompletion,
    isEligibleForCertificate,
    requirements,
  };
}

export interface ScheduleConflictResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
}

function datesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  if (!aStart || !aEnd || !bStart || !bEnd) return false;
  return aStart <= bEnd && bStart <= aEnd;
}

function timesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  if (!aStart || !aEnd || !bStart || !bEnd) return true;
  return aStart < bEnd && bStart < aEnd;
}

export function validateScheduleProposal(params: {
  proposal: Omit<TrainingSchedule, "id"> | Partial<TrainingSchedule>;
  editingScheduleId?: number | null;
  schedules: TrainingSchedule[];
  modules: ModuleItem[];
  enrollments: UserTrainingEnrollment[];
  allowUnapprovedOverride?: boolean;
  isSyllabusAutoSchedule?: boolean;
}): ScheduleConflictResult {
  const {
    proposal,
    editingScheduleId,
    schedules,
    modules,
    enrollments,
    allowUnapprovedOverride = false,
    isSyllabusAutoSchedule = false,
  } = params;
  const errors: string[] = [];
  const warnings: string[] = [];

  if (proposal.startDate && proposal.endDate && proposal.endDate < proposal.startDate) {
    errors.push("Tanggal selesai tidak boleh lebih awal dari tanggal mulai.");
  }
  if (proposal.startTime && proposal.endTime && proposal.endTime <= proposal.startTime) {
    errors.push("Jam selesai harus lebih besar dari jam mulai.");
  }
  if (proposal.maxQuota !== undefined && Number(proposal.maxQuota) < 1) {
    errors.push("Kuota maksimal peserta minimal 1 orang.");
  }
  const proposedCount = (proposal.participantEnrollmentIds || []).length;
  if (
    proposal.maxQuota !== undefined &&
    Number(proposal.maxQuota) > 0 &&
    proposedCount > Number(proposal.maxQuota)
  ) {
    errors.push(
      `Kuota batch (${proposal.maxQuota}) tidak boleh lebih kecil dari jumlah peserta terdaftar (${proposedCount}).`
    );
  }

  const targetModule = modules.find((m) => m.id === proposal.moduleId);
  if (!targetModule) {
    errors.push("Modul yang dipilih tidak ditemukan.");
  } else if (
    targetModule.verificationStatus !== "Approved" &&
    !allowUnapprovedOverride &&
    !isSyllabusAutoSchedule
  ) {
    errors.push(
      `Modul ${targetModule.moduleCode} berstatus "${targetModule.verificationStatus}". Hanya modul Approved yang boleh dijadwalkan (atau gunakan override Kepala Admin).`
    );
  } else if (
    targetModule.verificationStatus !== "Approved" &&
    (allowUnapprovedOverride || isSyllabusAutoSchedule)
  ) {
    warnings.push(
      `Override Modul: modul ${targetModule.moduleCode} berstatus ${targetModule.verificationStatus}.`
    );
  }

  // Check trainer time conflict against other non-cancelled schedules
  if (
    proposal.trainerId &&
    proposal.startDate &&
    proposal.endDate &&
    proposal.scheduleStatus !== "Cancelled"
  ) {
    const conflictingTrainerBatches = schedules.filter((s) => {
      if (editingScheduleId !== undefined && editingScheduleId !== null && s.id === editingScheduleId) {
        return false;
      }
      if (s.scheduleStatus === "Cancelled") return false;
      if (s.trainerId !== proposal.trainerId) return false;
      if (!datesOverlap(proposal.startDate!, proposal.endDate!, s.startDate, s.endDate)) {
        return false;
      }
      return timesOverlap(
        proposal.startTime || "08:00",
        proposal.endTime || "17:00",
        s.startTime,
        s.endTime
      );
    });

    if (conflictingTrainerBatches.length > 0 && !isSyllabusAutoSchedule) {
      errors.push(
        `Bentrok jadwal Trainer dengan batch ${conflictingTrainerBatches
          .map((b) => b.batchCode)
          .join(", ")} (${conflictingTrainerBatches[0].startDate} s/d ${conflictingTrainerBatches[0].endDate
        }).`
      );
    } else if (conflictingTrainerBatches.length > 0) {
      warnings.push(
        `Catatan: Terdapat jadwal komponen/batch lain pada waktu yang beririsan (${conflictingTrainerBatches[0].batchCode}).`
      );
    }
  }

  // Check participant overlap if schedule has participants
  const participantIds = proposal.participantEnrollmentIds || [];
  if (
    participantIds.length > 0 &&
    proposal.startDate &&
    proposal.endDate &&
    proposal.scheduleStatus !== "Cancelled"
  ) {
    const traineeIds = new Set(
      participantIds
        .map((eid) => enrollments.find((e) => e.id === eid)?.traineeId)
        .filter((tid): tid is string => Boolean(tid))
    );

    const conflictingParticipantBatches = schedules.filter((s) => {
      if (editingScheduleId !== undefined && editingScheduleId !== null && s.id === editingScheduleId) {
        return false;
      }
      if (s.scheduleStatus === "Cancelled") return false;
      if (!datesOverlap(proposal.startDate!, proposal.endDate!, s.startDate, s.endDate)) {
        return false;
      }
      if (
        !timesOverlap(
          proposal.startTime || "08:00",
          proposal.endTime || "17:00",
          s.startTime,
          s.endTime
        )
      ) {
        return false;
      }
      return (s.participantEnrollmentIds || []).some((eid) => {
        if (participantIds.includes(eid)) return true;
        const tId = enrollments.find((e) => e.id === eid)?.traineeId;
        return tId ? traineeIds.has(tId) : false;
      });
    });

    if (conflictingParticipantBatches.length > 0) {
      errors.push(
        `Bentrok jadwal peserta dengan batch ${conflictingParticipantBatches
          .map((b) => b.batchCode)
          .join(", ")}.`
      );
    }
  }

  return { ok: errors.length === 0, errors, warnings };
}

export function validateParticipantBatchAssignment(params: {
  schedule: TrainingSchedule;
  enrollment: UserTrainingEnrollment;
  schedules: TrainingSchedule[];
  enrollments: UserTrainingEnrollment[];
}): { ok: boolean; error?: string } {
  const { schedule, enrollment, schedules, enrollments } = params;
  if (schedule.scheduleStatus === "Cancelled") {
    return {
      ok: false,
      error: `Batch ${schedule.batchCode} berstatus Cancelled dan tidak menerima penambahan peserta.`,
    };
  }
  if (enrollment.moduleId !== schedule.moduleId) {
    return {
      ok: false,
      error: `Peserta terdaftar pada modul #${enrollment.moduleId}, tidak sesuai dengan modul batch ${schedule.batchCode} (#${schedule.moduleId}).`,
    };
  }
  if (enrollment.status === "Cancelled" || enrollment.status === "Suspended") {
    return {
      ok: false,
      error: `Peserta ${enrollment.fullName} berstatus ${enrollment.status} dan tidak dapat dimasukkan ke batch.`,
    };
  }
  const currentIds = schedule.participantEnrollmentIds || [];
  if (currentIds.includes(enrollment.id)) {
    return { ok: true };
  }
  if (currentIds.length >= schedule.maxQuota) {
    return {
      ok: false,
      error: `Kuota batch ${schedule.batchCode} sudah penuh (${currentIds.length}/${schedule.maxQuota}).`,
    };
  }
  const overlapping = schedules.find((s) => {
    if (s.id === schedule.id || s.scheduleStatus === "Cancelled") return false;
    if (!datesOverlap(schedule.startDate, schedule.endDate, s.startDate, s.endDate)) {
      return false;
    }
    if (!timesOverlap(schedule.startTime, schedule.endTime, s.startTime, s.endTime)) {
      return false;
    }
    return (s.participantEnrollmentIds || []).some((eid) => {
      if (eid === enrollment.id) return true;
      const otherEnr = enrollments.find((e) => e.id === eid);
      return Boolean(otherEnr && otherEnr.traineeId === enrollment.traineeId);
    });
  });

  if (overlapping) {
    return {
      ok: false,
      error: `${enrollment.fullName} sudah terjadwal pada batch ${overlapping.batchCode} (${overlapping.startDate} ${overlapping.startTime}-${overlapping.endTime}) yang bertabrakan waktunya.`,
    };
  }

  return { ok: true };
}

export interface AnalyticsSummaryMetrics {
  totalEnrollments: number;
  activeParticipants: number;
  completedCount: number;
  passedCount: number;
  completionRate: number;
  passRate: number;
  attendanceRecordedCount: number;
  attendanceHadirCount: number;
  attendanceRate: number;
  totalParticipantHours: number;
  averageGrade: number;
  certifiedCount: number;
}

export function computeAnalyticsMetrics(params: {
  enrollments: UserTrainingEnrollment[];
  schedules: TrainingSchedule[];
  modules: ModuleItem[];
}): AnalyticsSummaryMetrics {
  const { enrollments, schedules } = params;
  const totalEnrollments = enrollments.length;
  const nonCancelled = enrollments.filter((e) => e.status !== "Cancelled");
  const activeParticipants = enrollments.filter(
    (e) => e.status === "On Progress" || e.status === "Pending"
  ).length;
  const completedList = enrollments.filter((e) => e.status === "Completed");
  const completedCount = completedList.length;
  const passedCount = nonCancelled.filter((e) => e.isPassed).length;
  const evaluatedCount = nonCancelled.filter(
    (e) => e.status === "Completed" || e.status === "Failed" || e.isPassed
  ).length;
  const completionRate =
    nonCancelled.length > 0
      ? Math.round((completedCount / nonCancelled.length) * 100)
      : 0;
  const passRate =
    evaluatedCount > 0
      ? Math.round((passedCount / evaluatedCount) * 100)
      : 0;

  const totalParticipantHours = Math.round(
    nonCancelled.reduce((sum, e) => sum + Number(e.hours || 0), 0)
  );

  const averageGrade =
    nonCancelled.length > 0
      ? Number(
        (
          nonCancelled.reduce((sum, e) => sum + Number(e.finalGrade || 0), 0) /
          nonCancelled.length
        ).toFixed(1)
      )
      : 0;

  const certifiedCount = enrollments.filter(
    (e) =>
      e.status === "Completed" &&
      e.isPassed &&
      Boolean(e.certificateNumber) &&
      e.certificateStatus !== "revoked"
  ).length;

  const enrollmentIdSet = new Set(nonCancelled.map((e) => e.id));
  let attendanceRecordedCount = 0;
  let attendanceHadirCount = 0;
  schedules.forEach((sched) => {
    (sched.participantEnrollmentIds || []).forEach((eid) => {
      if (!enrollmentIdSet.has(eid)) return;
      const st = sched.attendanceMap?.[eid]?.status;
      if (st && st !== "Belum Dicatat") {
        attendanceRecordedCount += 1;
        if (st === "Hadir") attendanceHadirCount += 1;
      }
    });
  });
  const attendanceRate =
    attendanceRecordedCount > 0
      ? Math.round((attendanceHadirCount / attendanceRecordedCount) * 100)
      : 0;

  return {
    totalEnrollments,
    activeParticipants,
    completedCount,
    passedCount,
    completionRate,
    passRate,
    attendanceRecordedCount,
    attendanceHadirCount,
    attendanceRate,
    totalParticipantHours,
    averageGrade,
    certifiedCount,
  };
}

export interface UnifiedModuleQueueItem {
  key: string;
  queueOrder: number;
  kind: "material" | "quiz" | "exam";
  title: string;
  estimatedMinutes: number;
  material?: ModuleMaterial;
  quizPackage?: ModuleQuizPackage;
  isInsertedInSyllabus: boolean;
}

/**
 * Builds the single ordered learning & evaluation queue for a module.
 * Preserves Trainer-defined `sequenceOrder` for all ModuleMaterials (materials, inserted quizzes, and exams),
 * and queues any remaining linked Quiz packages immediately before any trailing Final Exam.
 */
export function buildUnifiedModuleQueue(params: {
  moduleId: number;
  materials: ModuleMaterial[];
  quizPackages: ModuleQuizPackage[];
}): UnifiedModuleQueueItem[] {
  const { moduleId, materials, quizPackages } = params;
  const sortedMaterials = materials
    .filter((m) => m.moduleId === moduleId)
    .sort((a, b) => a.sequenceOrder - b.sequenceOrder);

  const linkedPackages = quizPackages.filter(
    (pkg) => pkg.moduleId === moduleId || (pkg.linkedModuleIds || []).includes(moduleId)
  );

  const consumedPkgIds = new Set<string>();
  const findMatchedPackage = (mat: ModuleMaterial): ModuleQuizPackage | undefined => {
    const byId = mat.quizId
      ? linkedPackages.find((pkg) => pkg.id === String(mat.quizId))
      : undefined;
    if (byId) return byId;
    const normTitle = mat.materialTitle.trim().toLowerCase();
    return linkedPackages.find((pkg) => pkg.title.trim().toLowerCase() === normTitle);
  };

  const baseMaterialEntries: Omit<UnifiedModuleQueueItem, "queueOrder">[] =
    sortedMaterials.map((mat) => {
      const isExam = mat.contentType === "Exam" || Boolean(mat.isExam);
      if (isExam) {
        return {
          key: `mat-${mat.id}`,
          kind: "exam",
          title: mat.materialTitle,
          estimatedMinutes: mat.estimatedMinutes,
          material: mat,
          isInsertedInSyllabus: true,
        };
      }
      if (mat.contentType === "Quiz") {
        const matchedPkg = findMatchedPackage(mat);
        if (matchedPkg) consumedPkgIds.add(matchedPkg.id);
        return {
          key: `mat-${mat.id}`,
          kind: "quiz",
          title: mat.materialTitle,
          estimatedMinutes: mat.estimatedMinutes,
          material: mat,
          quizPackage: matchedPkg,
          isInsertedInSyllabus: true,
        };
      }
      return {
        key: `mat-${mat.id}`,
        kind: "material",
        title: mat.materialTitle,
        estimatedMinutes: mat.estimatedMinutes,
        material: mat,
        isInsertedInSyllabus: true,
      };
    });

  const remainingPackages: Omit<UnifiedModuleQueueItem, "queueOrder">[] = linkedPackages
    .filter((pkg) => !consumedPkgIds.has(pkg.id))
    .sort((a, b) => {
      const catDiff =
        QUIZ_CATEGORIES.indexOf(a.category) - QUIZ_CATEGORIES.indexOf(b.category);
      if (catDiff !== 0) return catDiff;
      return a.title.localeCompare(b.title);
    })
    .map((pkg) => ({
      key: `pkg-${pkg.id}`,
      kind: "quiz",
      title: pkg.title,
      estimatedMinutes: pkg.estimatedMinutes,
      quizPackage: pkg,
      isInsertedInSyllabus: false,
    }));

  const firstExamIdx = baseMaterialEntries.findIndex((entry) => entry.kind === "exam");
  const merged =
    firstExamIdx >= 0
      ? [
        ...baseMaterialEntries.slice(0, firstExamIdx),
        ...remainingPackages,
        ...baseMaterialEntries.slice(firstExamIdx),
      ]
      : [...baseMaterialEntries, ...remainingPackages];

  return merged.map((entry, idx) => ({
    ...entry,
    queueOrder: idx + 1,
  }));
}

export type QueueVisualKind = "material" | "quiz" | "games" | "exam";

export function getQueueVisualKind(item: UnifiedModuleQueueItem): QueueVisualKind {
  if (item.kind === "exam") return "exam";
  if (
    item.kind === "quiz" &&
    (item.quizPackage?.category === "Games" ||
      item.quizPackage?.category === "Teka Teki Silang")
  ) {
    return "games";
  }
  if (item.kind === "quiz") return "quiz";
  return "material";
}

export function getQueueSubtypeLabel(item: UnifiedModuleQueueItem): string {
  const visualKind = getQueueVisualKind(item);
  if (visualKind === "exam") return "Ujian Akhir";
  if (visualKind === "games") {
    return item.quizPackage?.category === "Teka Teki Silang" ? "TTS 2D" : "Games SOP";
  }
  if (visualKind === "quiz") {
    return item.quizPackage?.category || "Quiz";
  }
  return item.material?.contentType || "Materi";
}

export const QUEUE_VISUAL_KIND_STYLES: Record<
  QueueVisualKind,
  {
    groupLabel: string;
    stripClass: string;
    badgeClass: string;
    iconIdleClass: string;
    iconActiveClass: string;
    headerIconClass: string;
    workspaceTintClass: string;
  }
> = {
  material: {
    groupLabel: "Materi",
    stripClass: "border-l-4 border-l-sky-500",
    badgeClass: "bg-sky-100 text-sky-800 border border-sky-200",
    iconIdleClass: "bg-sky-50 border-sky-200 text-sky-600",
    iconActiveClass: "bg-sky-600 border-sky-600 text-white",
    headerIconClass: "bg-sky-600 text-white",
    workspaceTintClass: "bg-sky-50/40 border-sky-200/80",
  },
  quiz: {
    groupLabel: "Quiz",
    stripClass: "border-l-4 border-l-violet-500",
    badgeClass: "bg-violet-100 text-violet-800 border border-violet-200",
    iconIdleClass: "bg-violet-50 border-violet-200 text-violet-600",
    iconActiveClass: "bg-violet-600 border-violet-600 text-white",
    headerIconClass: "bg-violet-600 text-white",
    workspaceTintClass: "bg-violet-50/40 border-violet-200/80",
  },
  games: {
    groupLabel: "Games",
    stripClass: "border-l-4 border-l-orange-500",
    badgeClass: "bg-orange-100 text-orange-800 border border-orange-200",
    iconIdleClass: "bg-orange-50 border-orange-200 text-orange-600",
    iconActiveClass: "bg-orange-600 border-orange-600 text-white",
    headerIconClass: "bg-orange-600 text-white",
    workspaceTintClass: "bg-orange-50/40 border-orange-200/80",
  },
  exam: {
    groupLabel: "Ujian",
    stripClass: "border-l-4 border-l-rose-500",
    badgeClass: "bg-rose-100 text-rose-800 border border-rose-200",
    iconIdleClass: "bg-rose-50 border-rose-200 text-rose-600",
    iconActiveClass: "bg-rose-600 border-rose-600 text-white",
    headerIconClass: "bg-rose-600 text-white",
    workspaceTintClass: "bg-slate-900 border-slate-900 text-white",
  },
};

export function isUnifiedQueueItemCompleted(params: {
  item: UnifiedModuleQueueItem;
  completedMaterialIds: number[];
  submissions: AssessmentSubmissionRecord[];
  enrollment?: UserTrainingEnrollment | null;
  modulePassingGrade?: number;
}): boolean {
  const { item, completedMaterialIds, submissions, enrollment, modulePassingGrade = 75 } = params;
  if (item.kind === "material") {
    return item.material ? completedMaterialIds.includes(item.material.id) : false;
  }
  if (item.kind === "exam") {
    const examMatsCount = submissions.filter((s) => s.isExam).length;
    if (item.material) {
      const kkm = resolveExamPassingGrade(item.material, modulePassingGrade);
      const matchingExamSubs = submissions.filter(
        (s) =>
          Boolean(s.isExam) &&
          (s.examMaterialId === item.material!.id ||
            (s.examMaterialId === undefined && examMatsCount <= 1))
      );
      if (matchingExamSubs.length > 0) {
        return matchingExamSubs.some(
          (s) => s.reviewStatus !== "pending_review" && safeFiniteNumber(s.score, 0) >= kkm
        );
      }
      if (completedMaterialIds.includes(item.material.id)) return true;
    }
    return Boolean(enrollment?.finalExamPassed);
  }
  // kind === "quiz": requires a non-pending submission meeting package KKM (or manual completion if no pkg)
  if (!item.quizPackage) {
    return item.material ? completedMaterialIds.includes(item.material.id) : false;
  }
  const pkgKkm = item.quizPackage.passingGrade ?? modulePassingGrade;
  const pkgSubs = [...submissions]
    .filter(
      (s) =>
        !s.isExam &&
        (s.quizPackageId
          ? s.quizPackageId === item.quizPackage!.id
          : s.category === item.quizPackage!.category)
    )
    .sort((a, b) => b.id - a.id);
  if (pkgSubs.length === 0) return false;
  // Do NOT mark as done while latest attempt is still awaiting Trainer review
  if (pkgSubs[0].reviewStatus === "pending_review") return false;
  return pkgSubs.some(
    (s) => s.reviewStatus !== "pending_review" && safeFiniteNumber(s.score, 0) >= pkgKkm
  );
}

export function getGradeLetterAndPredicate(score: number): {
  letter: "A" | "B" | "C" | "D";
  predicate: string;
} {
  if (score >= 85) return { letter: "A", predicate: "Sangat Memuaskan" };
  if (score >= 75) return { letter: "B", predicate: "Memuaskan" };
  if (score >= 65) return { letter: "C", predicate: "Cukup" };
  return { letter: "D", predicate: "Belum Kompeten" };
}

export interface TranscriptEvaluationRow {
  rowKey: string;
  kind: "category" | "manual";
  category: QuizCategory | "Manual Lainnya";
  categoryLabel: string;
  displayTitle: string;
  packageTitles: string[];
  isCustomTitle: boolean;
  isActiveInModule: boolean;
  rawWeight: number;
  effectiveWeightPct: number;
  score: number;
  contribution: number;
  isPendingReview: boolean;
  manualEntry?: ManualTranscriptEntry;
}

export function buildTranscriptEvaluationRows(params: {
  enrollment: UserTrainingEnrollment;
  module: ModuleItem | undefined;
  quizPackages: ModuleQuizPackage[];
  weights: GradingWeightsMap;
  activeCategories: QuizCategory[];
  submissions: AssessmentSubmissionRecord[];
}): TranscriptEvaluationRow[] {
  const {
    enrollment,
    module,
    quizPackages,
    weights,
    activeCategories,
    submissions,
  } = params;

  const manualEntries = enrollment.manualTranscriptEntries || [];
  const modPackages = quizPackages.filter(
    (pkg) =>
      pkg.moduleId === enrollment.moduleId ||
      (pkg.linkedModuleIds || []).includes(enrollment.moduleId)
  );

  const stdWeightSum = QUIZ_CATEGORIES.reduce(
    (sum, cat) => sum + Math.max(0, safeFiniteNumber(weights?.[cat], 0)),
    0
  );
  const weightedManual = manualEntries.filter(
    (m) => Math.max(0, safeFiniteNumber(m.weight, 0)) > 0
  );
  const manualWeightSum = weightedManual.reduce(
    (sum, m) => sum + Math.max(0, safeFiniteNumber(m.weight, 0)),
    0
  );
  const combinedWeightTotal = stdWeightSum + manualWeightSum;
  const fallbackEqualManualPct =
    combinedWeightTotal <= 0 && manualEntries.length > 0
      ? Number((100 / manualEntries.length).toFixed(2))
      : 0;

  const categoryRows: TranscriptEvaluationRow[] = QUIZ_CATEGORIES.map((cat) => {
    const matchedPackages = modPackages.filter((p) => p.category === cat);
    const packageTitles = matchedPackages.map((p) => p.title);
    const enrCustom = enrollment.customCategoryTitles?.[cat]?.trim();
    const modCustom = module?.transcriptCategoryLabels?.[cat]?.trim();
    const defaultPkgTitle = packageTitles.join(" • ");
    const displayTitle = enrCustom || modCustom || defaultPkgTitle || cat;
    const isCustomTitle = Boolean(enrCustom || modCustom);

    const rawWeight = Math.max(0, safeFiniteNumber(weights?.[cat], 0));
    const effectiveWeightPct =
      combinedWeightTotal > 0
        ? Number(((rawWeight / combinedWeightTotal) * 100).toFixed(2))
        : 0;
    const score = Math.min(100, Math.max(0, safeFiniteNumber(enrollment.quizScores?.[cat], 0)));
    const contribution =
      combinedWeightTotal > 0
        ? Number(((score * rawWeight) / combinedWeightTotal).toFixed(2))
        : 0;

    const latestCatSub = [...submissions]
      .filter(
        (s) =>
          s.moduleId === enrollment.moduleId &&
          (!s.enrollmentId || s.enrollmentId === enrollment.id) &&
          s.category === cat &&
          !s.isExam
      )
      .sort((a, b) => b.id - a.id)[0];

    return {
      rowKey: `cat-${cat}`,
      kind: "category",
      category: cat,
      categoryLabel: cat,
      displayTitle,
      packageTitles,
      isCustomTitle,
      isActiveInModule: activeCategories.includes(cat),
      rawWeight,
      effectiveWeightPct,
      score,
      contribution,
      isPendingReview: latestCatSub?.reviewStatus === "pending_review",
    };
  });

  const manualRows: TranscriptEvaluationRow[] = manualEntries.map((entry) => {
    const rawWeight = Math.max(0, safeFiniteNumber(entry.weight, 0));
    const effectiveWeightPct =
      combinedWeightTotal > 0
        ? Number(((rawWeight / combinedWeightTotal) * 100).toFixed(2))
        : fallbackEqualManualPct;
    const score = Math.min(100, Math.max(0, safeFiniteNumber(entry.score, 0)));
    const contribution =
      combinedWeightTotal > 0
        ? Number(((score * rawWeight) / combinedWeightTotal).toFixed(2))
        : Number(((score * fallbackEqualManualPct) / 100).toFixed(2));

    return {
      rowKey: `manual-${entry.id}`,
      kind: "manual",
      category: entry.category,
      categoryLabel: entry.category,
      displayTitle: entry.title,
      packageTitles: [],
      isCustomTitle: true,
      isActiveInModule: true,
      rawWeight,
      effectiveWeightPct,
      score,
      contribution,
      isPendingReview: false,
      manualEntry: entry,
    };
  });

  return [...categoryRows, ...manualRows];
}

export interface TraineeTranscriptModuleEntry {
  enrollment: UserTrainingEnrollment;
  module: ModuleItem | undefined;
  queue: UnifiedModuleQueueItem[];
  submissions: AssessmentSubmissionRecord[];
  evaluationRows: TranscriptEvaluationRow[];
  completedItemsCount: number;
  totalItemsCount: number;
  progressPercent: number;
  hasWorked: boolean;
  isModuleCompleted: boolean;
  eligibility: CompletionAndCertificateEvaluation;
  finalGrade: number;
  passingGrade: number;
  letter: "A" | "B" | "C" | "D";
  predicate: string;
  canPrintCertificate: boolean;
  activeCategories: QuizCategory[];
  weights: GradingWeightsMap;
  lastActivityAt: string;
}

export interface TraineeTranscriptSummary {
  workedEntries: TraineeTranscriptModuleEntry[];
  unstartedEntries: TraineeTranscriptModuleEntry[];
  workedModulesCount: number;
  completedModulesCount: number;
  inProgressModulesCount: number;
  totalWorkedHours: number;
  cumulativeAverageGrade: number;
  certifiedCount: number;
  pendingReviewCount: number;
}

/**
 * Builds the Trainee's academic transcript strictly derived from modules they have actually worked on
 * (completed at least one syllabus item, submitted a quiz/exam, or completed the enrollment).
 */
export function buildTraineeModuleTranscript(params: {
  enrollments: UserTrainingEnrollment[];
  modules: ModuleItem[];
  materials: ModuleMaterial[];
  quizPackages: ModuleQuizPackage[];
  moduleWeights: Record<number, GradingWeightsMap>;
  moduleEnabledCategories?: Record<number, QuizCategory[]>;
  submissions: AssessmentSubmissionRecord[];
  schedules: TrainingSchedule[];
}): TraineeTranscriptSummary {
  const {
    enrollments,
    modules,
    materials,
    quizPackages,
    moduleWeights,
    moduleEnabledCategories = {},
    submissions,
    schedules,
  } = params;

  const entries: TraineeTranscriptModuleEntry[] = enrollments.map((enrollment) => {
    const mod = modules.find((m) => m.id === enrollment.moduleId);
    const modMaterials = materials.filter((m) => m.moduleId === enrollment.moduleId);
    const modPackages = quizPackages.filter(
      (pkg) =>
        pkg.moduleId === enrollment.moduleId ||
        (pkg.linkedModuleIds || []).includes(enrollment.moduleId)
    );
    const queue = buildUnifiedModuleQueue({
      moduleId: enrollment.moduleId,
      materials,
      quizPackages: modPackages,
    });

    const enrSubmissions = submissions.filter(
      (s) =>
        s.enrollmentId === enrollment.id ||
        (s.moduleId === enrollment.moduleId &&
          s.participantName.trim().toLowerCase() ===
          enrollment.fullName.trim().toLowerCase())
    );

    const completedIds = enrollment.completedMaterialIds || [];
    const completedItemsCount = queue.filter((item) =>
      isUnifiedQueueItemCompleted({
        item,
        completedMaterialIds: completedIds,
        submissions: enrSubmissions,
        enrollment,
        modulePassingGrade: mod?.passingGrade,
      })
    ).length;
    const totalItemsCount = queue.length;
    const progressPercent =
      totalItemsCount > 0
        ? Math.round((completedItemsCount / totalItemsCount) * 100)
        : enrollment.status === "Completed"
          ? 100
          : 0;

    const hasWorked =
      enrollment.status !== "Cancelled" &&
      (enrollment.status === "Completed" ||
        completedItemsCount > 0 ||
        enrSubmissions.length > 0 ||
        (enrollment.manualTranscriptEntries || []).length > 0 ||
        enrollment.finalExamScore !== undefined);

    const isModuleCompleted =
      enrollment.status === "Completed" ||
      (totalItemsCount > 0 && completedItemsCount === totalItemsCount);

    const weights = moduleWeights[enrollment.moduleId] || DEFAULT_ZERO_WEIGHTS;
    const activeCategories =
      moduleEnabledCategories[enrollment.moduleId] ||
      QUIZ_CATEGORIES.filter(
        (cat) =>
          (weights[cat] || 0) > 0 || modPackages.some((p) => p.category === cat)
      );

    const evaluationRows = buildTranscriptEvaluationRows({
      enrollment,
      module: mod,
      quizPackages: modPackages,
      weights,
      activeCategories,
      submissions: enrSubmissions,
    });

    const eligibility = evaluateCompletionAndCertificate({
      enrollment,
      module: mod,
      moduleMaterials: modMaterials,
      quizPackages: modPackages,
      weights,
      submissions: enrSubmissions,
      schedules,
    });

    const canPrintCertificate = Boolean(
      enrollment.certificateStatus !== "revoked" &&
      eligibility.isEligibleForCertificate &&
      (enrollment.status === "Completed" || eligibility.isEligibleForCompletion)
    );

    const { letter, predicate } = getGradeLetterAndPredicate(eligibility.finalGrade);

    const latestSubDate = [...enrSubmissions]
      .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))[0]
      ?.submittedAt;
    const lastActivityAt =
      latestSubDate || enrollment.certificateIssuedAt || enrollment.enrolledAt;

    return {
      enrollment,
      module: mod,
      queue,
      submissions: enrSubmissions,
      evaluationRows,
      completedItemsCount,
      totalItemsCount,
      progressPercent,
      hasWorked,
      isModuleCompleted,
      eligibility,
      finalGrade: eligibility.finalGrade,
      passingGrade: eligibility.passingGrade,
      letter,
      predicate,
      canPrintCertificate,
      activeCategories,
      weights,
      lastActivityAt,
    };
  });

  const workedEntries = entries
    .filter((entry) => entry.hasWorked)
    .sort((a, b) => {
      if (a.isModuleCompleted !== b.isModuleCompleted) {
        return a.isModuleCompleted ? -1 : 1;
      }
      return b.lastActivityAt.localeCompare(a.lastActivityAt);
    });

  const unstartedEntries = entries.filter(
    (entry) => !entry.hasWorked && entry.enrollment.status !== "Cancelled"
  );

  const workedModulesCount = workedEntries.length;
  const completedModulesCount = workedEntries.filter((e) => e.isModuleCompleted).length;
  const inProgressModulesCount = workedModulesCount - completedModulesCount;
  const totalWorkedHours = workedEntries.reduce(
    (sum, e) => sum + Number(e.enrollment.hours || 0),
    0
  );
  const cumulativeAverageGrade =
    workedModulesCount > 0
      ? Number(
        (
          workedEntries.reduce((sum, e) => sum + e.finalGrade, 0) /
          workedModulesCount
        ).toFixed(2)
      )
      : 0;
  const certifiedCount = workedEntries.filter((e) => e.canPrintCertificate).length;
  const pendingReviewCount = workedEntries.filter(
    (e) => e.eligibility.hasPendingReview
  ).length;

  return {
    workedEntries,
    unstartedEntries,
    workedModulesCount,
    completedModulesCount,
    inProgressModulesCount,
    totalWorkedHours,
    cumulativeAverageGrade,
    certifiedCount,
    pendingReviewCount,
  };
}

export interface TieredProgramStats {
  sessionCount: number;
  publishedSessionsCount: number;
  draftSessionsCount: number;
  uniqueModuleIds: number[];
  totalHours: number;
  totalQuizCount: number;
  totalGamesCount: number;
  totalCaseStudyCount: number;
}

export function normalizeTieredProgramSessions(
  sessions: TieredProgramSession[]
): TieredProgramSession[] {
  return [...sessions]
    .sort((a, b) => a.sessionNumber - b.sessionNumber)
    .map((ses, idx) => ({
      ...ses,
      sessionNumber: idx + 1,
      moduleIds: Array.from(new Set(ses.moduleIds || [])),
      quizPackageIds: Array.from(new Set(ses.quizPackageIds || [])),
      caseStudies: Array.isArray(ses.caseStudies) ? ses.caseStudies : [],
      syllabusComponents: Array.isArray(ses.syllabusComponents)
        ? ses.syllabusComponents.map((comp, cIdx) => ({
            ...comp,
            sequenceOrder: Math.max(1, Number(comp.sequenceOrder || cIdx + 1)),
          }))
        : [],
    }));
}

export function computeTieredProgramStats(
  program: TieredSchoolProgram,
  modules: ModuleItem[],
  quizPackages: ModuleQuizPackage[]
): TieredProgramStats {
  const validModSet = new Set(modules.map((m) => m.id));
  const pkgMap = new Map(quizPackages.map((p) => [p.id, p]));
  const uniqueModSet = new Set<number>();

  let publishedSessionsCount = 0;
  let draftSessionsCount = 0;
  let totalHours = 0;
  let totalQuizCount = 0;
  let totalGamesCount = 0;
  let totalCaseStudyCount = 0;

  (program.sessions || []).forEach((ses) => {
    if (ses.status === "Published") publishedSessionsCount += 1;
    if (ses.status === "Draft") draftSessionsCount += 1;
    totalHours += Math.max(0, Number(ses.estimatedHours) || 0);

    if (ses.provisions?.requireModules !== false) {
      (ses.moduleIds || []).forEach((mid) => {
        if (validModSet.has(mid)) uniqueModSet.add(mid);
      });
    }
    if (ses.provisions?.requireQuizOrGames !== false) {
      (ses.quizPackageIds || []).forEach((pid) => {
        const pkg = pkgMap.get(pid);
        if (!pkg) return;
        if (pkg.category === "Games") totalGamesCount += 1;
        else totalQuizCount += 1;
      });
    }
    if (ses.provisions?.requireCaseStudies !== false) {
      totalCaseStudyCount += (ses.caseStudies || []).length;
    }
  });

  return {
    sessionCount: (program.sessions || []).length,
    publishedSessionsCount,
    draftSessionsCount,
    uniqueModuleIds: Array.from(uniqueModSet),
    totalHours,
    totalQuizCount,
    totalGamesCount,
    totalCaseStudyCount,
  };
}

export interface ExamBankPrompt {
  id: number;
  question: string;
  options: string[];
  weight?: number;
}

export interface ExamBankQuestion extends ExamBankPrompt {
  correctIndex: number;
}

/**
 * Normalizes a user-supplied quiz share code (e.g. "qz ab12cd" or "AB12CD") into "QZ-AB12CD".
 */
export function normalizeQuizShareCode(raw?: string | null): string {
  const cleaned = (raw || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!cleaned) return "";
  const body = cleaned.startsWith("QZ") && cleaned.length > 6 ? cleaned.slice(2) : cleaned;
  return `QZ-${body}`;
}

/**
 * Deterministically derives a human-readable unique share code ("QZ-XXXXXX")
 * for any Quiz/Games/TTS package so sharing & QR codes work seamlessly even
 * before a database row has an explicit `share_code` stored.
 */
export function deriveQuizShareCode(
  quizId: string,
  explicitCode?: string | null
): string {
  const explicit = normalizeQuizShareCode(explicitCode);
  if (explicit && explicit !== "QZ-") return explicit;

  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const src = String(quizId || "quiz");
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= (ch + i * 17) >>> 0;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  let code = "";
  let combined = (BigInt(h1) << BigInt(32)) | BigInt(h2);
  for (let i = 0; i < 6; i += 1) {
    const idx = Number(combined % BigInt(alphabet.length));
    code += alphabet[idx];
    combined = combined / BigInt(alphabet.length);
  }
  return `QZ-${code}`;
}

export interface TtsGridCellMeta {
  number?: number;
  active: boolean;
}

/**
 * Computes active intersecting TTS grid cell coordinates using `clue.wordLength`
 * or `clue.word`, allowing client UIs to render grids without receiving answer letters.
 */
export function computeTtsGridLayout(clues: CrosswordClueItem[]): {
  rows: number;
  cols: number;
  cells: Record<string, TtsGridCellMeta>;
} {
  if (!clues || clues.length === 0) {
    return { rows: 0, cols: 0, cells: {} };
  }
  let maxR = 0;
  let maxC = 0;
  const cells: Record<string, TtsGridCellMeta> = {};
  clues.forEach((clue) => {
    const cleanLen =
      clue.wordLength && clue.wordLength > 0
        ? clue.wordLength
        : (clue.word || "").replace(/\s+/g, "").length;
    for (let idx = 0; idx < cleanLen; idx++) {
      const r = clue.direction === "ACROSS" ? clue.row : clue.row + idx;
      const c = clue.direction === "ACROSS" ? clue.col + idx : clue.col;
      maxR = Math.max(maxR, r);
      maxC = Math.max(maxC, c);
      const key = `${r}-${c}`;
      const prev = cells[key];
      cells[key] = {
        active: true,
        number: idx === 0 ? clue.number : prev?.number,
      };
    }
  });
  return { rows: maxR + 1, cols: maxC + 1, cells };
}

export function evaluateMcSubmission(params: {
  questions: Array<Pick<ExamBankQuestion, "id" | "question" | "options" | "correctIndex" | "weight">>;
  selectedAnswers: Record<number, number>;
  isManualWeight: boolean;
}): { score: number; answers: AssessmentSubmissionAnswerItem[] } {
  const { questions, selectedAnswers, isManualWeight } = params;
  if (questions.length === 0) return { score: 0, answers: [] };
  const rawWeights = questions.map((q) =>
    isManualWeight ? Math.max(0, safeFiniteNumber(q.weight, 0)) : 1
  );
  const sumW = rawWeights.reduce((a, b) => a + b, 0);
  const effectiveWeights = sumW > 0 ? rawWeights : questions.map(() => 1);
  const totalW = effectiveWeights.reduce((a, b) => a + b, 0) || 1;

  let earnedW = 0;
  const answers: AssessmentSubmissionAnswerItem[] = questions.map((q, idx) => {
    const selectedIdx = selectedAnswers[q.id];
    const isCorrect = Number.isInteger(selectedIdx) && selectedIdx === q.correctIndex;
    if (isCorrect) earnedW += effectiveWeights[idx];
    return {
      itemNumber: idx + 1,
      label: q.question,
      userAnswer:
        selectedIdx !== undefined && q.options[selectedIdx] !== undefined
          ? q.options[selectedIdx]
          : "(Tidak dijawab)",
      correctAnswer: q.options[q.correctIndex] || "",
      isCorrect,
    };
  });

  return { score: Math.round((earnedW / totalW) * 100), answers };
}

export function evaluateCrosswordSubmission(params: {
  clues: CrosswordClueItem[];
  gridAnswers: Record<string, string>;
  isManualWeight: boolean;
}): { score: number; answers: AssessmentSubmissionAnswerItem[]; correctCluesCount: number } {
  const { clues, gridAnswers, isManualWeight } = params;
  if (clues.length === 0) return { score: 0, answers: [], correctCluesCount: 0 };
  const rawWeights = clues.map((c) =>
    isManualWeight ? Math.max(0, safeFiniteNumber(c.weight, 0)) : 1
  );
  const sumW = rawWeights.reduce((a, b) => a + b, 0);
  const effectiveWeights = sumW > 0 ? rawWeights : clues.map(() => 1);
  const totalW = effectiveWeights.reduce((a, b) => a + b, 0) || 1;

  let earnedW = 0;
  let correctCluesCount = 0;
  const answers: AssessmentSubmissionAnswerItem[] = clues.map((clue, idx) => {
    const targetWord = (clue.word || "").toUpperCase().replace(/\s+/g, "");
    let correctLetters = 0;
    let userWord = "";
    for (let i = 0; i < targetWord.length; i++) {
      const r = clue.direction === "ACROSS" ? clue.row : clue.row + i;
      const c = clue.direction === "ACROSS" ? clue.col + i : clue.col;
      const ch = String(gridAnswers[`${r}-${c}`] || " ").trim().toUpperCase().slice(0, 1) || " ";
      userWord += ch;
      if (ch === targetWord[i]) correctLetters += 1;
    }
    const ratio = targetWord.length > 0 ? correctLetters / targetWord.length : 0;
    earnedW += effectiveWeights[idx] * ratio;
    const isCorrect = ratio === 1;
    if (isCorrect) correctCluesCount += 1;
    return {
      itemNumber: clue.number,
      label: `${clue.number} ${clue.direction === "ACROSS" ? "Mendatar" : "Menurun"}: ${clue.clue}`,
      userAnswer: userWord.trim() || "(Kosong)",
      correctAnswer: targetWord,
      isCorrect,
    };
  });

  return {
    score: Math.round((earnedW / totalW) * 100),
    answers,
    correctCluesCount,
  };
}

export function evaluateSopStepsSubmission(params: {
  game: SopGameChallenge;
  submittedSteps: string[];
  isManualWeight: boolean;
}): { score: number; answers: AssessmentSubmissionAnswerItem[]; exactCount: number } {
  const { game, submittedSteps, isManualWeight } = params;
  const totalSteps = game.orderedSteps.length;
  if (totalSteps === 0) return { score: 0, answers: [], exactCount: 0 };
  const rawWeights =
    isManualWeight && game.stepWeights?.length === totalSteps
      ? game.stepWeights.map((w) => Math.max(0, safeFiniteNumber(w, 0)))
      : game.orderedSteps.map(() => 1);
  const sumW = rawWeights.reduce((a, b) => a + b, 0);
  const effectiveWeights = sumW > 0 ? rawWeights : game.orderedSteps.map(() => 1);
  const totalW = effectiveWeights.reduce((a, b) => a + b, 0) || totalSteps;

  let earnedW = 0;
  let exactCount = 0;
  const answers: AssessmentSubmissionAnswerItem[] = game.orderedSteps.map(
    (correctStep, idx) => {
      const userStep = String(submittedSteps[idx] || "");
      const isCorrect = userStep === correctStep;
      if (isCorrect) {
        exactCount += 1;
        earnedW += effectiveWeights[idx];
      }
      return {
        itemNumber: idx + 1,
        label: `Langkah #${idx + 1}`,
        userAnswer: userStep || "(Kosong)",
        correctAnswer: correctStep,
        isCorrect,
      };
    }
  );

  return { score: Math.round((earnedW / totalW) * 100), answers, exactCount };
}

/**
 * Recomputes enrollment category scores for a module from submission history using
 * Best Verified Score per package (preventing lower retries or pending_review attempts
 * from erasing prior passing scores, and averaging multi-package categories properly).
 */
export function recomputeModuleCategoryScoresFromSubmissions(params: {
  moduleId: number;
  enrollmentId: number;
  quizPackages: ModuleQuizPackage[];
  submissions: AssessmentSubmissionRecord[];
  existingScores: Record<QuizCategory, number>;
}): Record<QuizCategory, number> {
  const { moduleId, enrollmentId, quizPackages, submissions, existingScores } = params;
  const next: Record<QuizCategory, number> = { ...existingScores };
  const enrSubs = submissions.filter(
    (s) => s.enrollmentId === enrollmentId && s.moduleId === moduleId && !s.isExam
  );
  const modPackages = quizPackages.filter(
    (p) => p.moduleId === moduleId || (p.linkedModuleIds || []).includes(moduleId)
  );

  for (const cat of QUIZ_CATEGORIES) {
    const catPkgs = modPackages.filter((p) => p.category === cat);
    const catSubs = enrSubs.filter((s) => s.category === cat);
    if (catSubs.length === 0) continue;

    if (catPkgs.length > 0) {
      const pkgBestScores: number[] = [];
      for (const pkg of catPkgs) {
        const gradedForPkg = catSubs.filter(
          (s) =>
            (s.quizPackageId === pkg.id || !s.quizPackageId) &&
            s.reviewStatus !== "pending_review"
        );
        if (gradedForPkg.length > 0) {
          pkgBestScores.push(
            gradedForPkg.reduce((max, s) => Math.max(max, safeFiniteNumber(s.score, 0)), 0)
          );
        }
      }
      if (pkgBestScores.length > 0) {
        const avg = pkgBestScores.reduce((a, b) => a + b, 0) / catPkgs.length;
        next[cat] = Number(avg.toFixed(2));
      } else {
        // Only pending_review submissions remain on this category
        next[cat] = 0;
      }
    } else {
      const gradedCatSubs = catSubs.filter((s) => s.reviewStatus !== "pending_review");
      next[cat] =
        gradedCatSubs.length > 0
          ? gradedCatSubs.reduce((max, s) => Math.max(max, safeFiniteNumber(s.score, 0)), 0)
          : 0;
    }
  }
  return next;
}

export function checkModulePrerequisites(params: {
  module: ModuleItem;
  modules: ModuleItem[];
  traineeEnrollments: UserTrainingEnrollment[];
}): { ok: boolean; missingModules: ModuleItem[] } {
  const { module, modules, traineeEnrollments } = params;
  const prereqIds = module.prerequisiteModuleIds || [];
  if (prereqIds.length === 0) return { ok: true, missingModules: [] };
  const missingModules: ModuleItem[] = [];
  prereqIds.forEach((pid) => {
    const completed = traineeEnrollments.some(
      (e) => e.moduleId === pid && e.status === "Completed" && e.isPassed
    );
    if (!completed) {
      const mod = modules.find((m) => m.id === pid);
      if (mod) missingModules.push(mod);
    }
  });
  return { ok: missingModules.length === 0, missingModules };
}

export interface TieredSessionEvaluatedState {
  sessionId: string;
  unlocked: boolean;
  lockReason?: string;
  completed: boolean;
  modulesDoneCount: number;
  modulesTotalCount: number;
  averageScore: number;
  meetsMinimumScore: boolean;
}

export function evaluateTieredProgramSessionsProgress(params: {
  program: TieredSchoolProgram;
  traineeEnrollments: UserTrainingEnrollment[];
  nowDateStr?: string;
}): Record<string, TieredSessionEvaluatedState> {
  const { program, traineeEnrollments, nowDateStr = new Date().toISOString().slice(0, 10) } = params;
  const result: Record<string, TieredSessionEvaluatedState> = {};
  const ordered = normalizeTieredProgramSessions(program.sessions || []);

  let prevCompleted = true;
  ordered.forEach((ses, idx) => {
    const reqModIds = ses.provisions?.requireModules !== false ? ses.moduleIds || [] : [];
    const matchingEnrs = reqModIds
      .map((mid) => traineeEnrollments.find((e) => e.moduleId === mid && e.status !== "Cancelled"))
      .filter((e): e is UserTrainingEnrollment => Boolean(e));

    const doneMods = matchingEnrs.filter((e) => e.status === "Completed" && e.isPassed).length;
    const avgScore =
      matchingEnrs.length > 0
        ? Number(
          (
            matchingEnrs.reduce((s, e) => s + safeFiniteNumber(e.finalGrade, 0), 0) /
            matchingEnrs.length
          ).toFixed(1)
        )
        : 0;
    const minScore = safeFiniteNumber(ses.provisions?.minimumScore, 0);
    const meetsMinimumScore = minScore <= 0 || avgScore >= minScore;

    const completed =
      ses.status === "Published" &&
      (reqModIds.length === 0 || (doneMods === reqModIds.length && meetsMinimumScore));

    let unlocked = ses.status === "Published";
    let lockReason: string | undefined;
    if (ses.status !== "Published") {
      unlocked = false;
      lockReason = `Sesi berstatus ${ses.status}`;
    } else if (ses.provisions?.unlockRule === "previous_session_completed" && idx > 0 && !prevCompleted) {
      unlocked = false;
      lockReason = `Tuntaskan Sesi #${idx} sebelumnya untuk membuka sesi ini`;
    } else if (
      ses.provisions?.unlockRule === "scheduled_release" &&
      ses.releasedAt &&
      ses.releasedAt > nowDateStr
    ) {
      unlocked = false;
      lockReason = `Dijadwalkan rilis pada ${ses.releasedAt}`;
    }

    result[ses.id] = {
      sessionId: ses.id,
      unlocked,
      lockReason,
      completed,
      modulesDoneCount: doneMods,
      modulesTotalCount: reqModIds.length,
      averageScore: avgScore,
      meetsMinimumScore,
    };
    prevCompleted = completed;
  });

  return result;
}

// -----------------------------------------------------------------------------
// QUIZ ROSTER & QUESTION-LEVEL ITEM ANALYTICS HELPERS
// -----------------------------------------------------------------------------

export const MIN_MC_OPTIONS = 2;
export const MAX_MC_OPTIONS = 26;
export const MC_OPTION_LETTERS = [
  "A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M",
  "N", "O", "P", "Q", "R", "S", "T", "U", "V", "W", "X", "Y", "Z",
] as const;

export function getMcOptionLetter(index: number): string {
  if (Number.isInteger(index) && index >= 0 && index < MC_OPTION_LETTERS.length) {
    return MC_OPTION_LETTERS[index];
  }
  return `#${index + 1}`;
}

export function createDefaultMcOptions(): string[] {
  return ["", "", "", ""];
}

export function stripMcOptionPrefix(opt: string): string {
  return String(opt || "").replace(/^[A-Z][.)\]:]\s+/i, "").trim();
}

export function formatMcOptionWithLetter(opt: string, index: number): string {
  const trimmed = String(opt || "").trim();
  const letter = getMcOptionLetter(index);
  if (!trimmed) return `${letter}.`;
  if (new RegExp(`^${letter}[.)\\]:]\\s+`, "i").test(trimmed)) return trimmed;
  return `${letter}. ${trimmed}`;
}

export function reletterMcOptions(options: string[]): string[] {
  return options.map((opt, idx) => {
    const letter = getMcOptionLetter(idx);
    if (/^[A-Z]\.\s?/.test(opt)) {
      return `${letter}. ${opt.replace(/^[A-Z]\.\s?/, "")}`;
    }
    return opt;
  });
}

export function appendMcOption(options: string[]): string[] {
  if (options.length >= MAX_MC_OPTIONS) return options;
  return [...options, ""];
}

export function removeMcOptionAt(
  options: string[],
  correctIndex: number,
  removeIdx: number
): { options: string[]; correctIndex: number } {
  if (options.length <= MIN_MC_OPTIONS || removeIdx < 0 || removeIdx >= options.length) {
    return { options, correctIndex };
  }
  const filtered = options.filter((_, idx) => idx !== removeIdx);
  const relettered = reletterMcOptions(filtered);
  let nextCorrect = correctIndex;
  if (removeIdx < correctIndex) {
    nextCorrect = correctIndex - 1;
  } else if (removeIdx === correctIndex) {
    nextCorrect = Math.min(removeIdx, relettered.length - 1);
  }
  nextCorrect = Math.max(0, Math.min(nextCorrect, relettered.length - 1));
  return { options: relettered, correctIndex: nextCorrect };
}

export type QuizAnalyticsSubmissionScope = "latest_per_participant" | "all_attempts";

export interface QuizAnalyticsRespondentRef {
  submissionId: number;
  enrollmentId?: number;
  participantName: string;
  participantUnit: string;
  score: number;
  submittedAt: string;
  attemptNumber?: number;
  isRemedial?: boolean;
  pickedAnswer?: string;
  pickedLetter?: string;
}

export interface QuizRosterParticipantRow {
  key: string;
  enrollment?: UserTrainingEnrollment;
  submission?: AssessmentSubmissionRecord;
  allSubmissions: AssessmentSubmissionRecord[];
  attemptCount: number;
  participantName: string;
  unit: string;
  companyName: string;
  placementName: string;
  moduleId: number;
  moduleCode: string;
  score: number | null;
  kkm: number;
  isPassed: boolean;
  isRemedial: boolean;
  status: "passed" | "remedial" | "pending" | "not_taken";
  submittedAt: string | null;
  durationSeconds?: number;
  hasAntiCheatViolation: boolean;
  violationSummary?: string;
  answersCount: number;
  correctAnswersCount: number;
  wrongAnswersCount: number;
  wrongAnswerNumbers: string[];
  trainerNote?: string;
}

export interface McOptionAnalyticStat {
  optionIndex: number;
  optionLetter: string;
  optionText: string;
  isCorrect: boolean;
  count: number;
  percentage: number;
  respondents: QuizAnalyticsRespondentRef[];
}

export interface McQuestionAnalyticItem {
  questionId: number;
  itemNumber: number;
  questionText: string;
  weight?: number;
  correctIndex: number;
  correctLetter: string;
  correctText: string;
  totalResponses: number;
  answeredCount: number;
  unansweredCount: number;
  correctCount: number;
  wrongCount: number;
  correctRate: number;
  errorRate: number;
  optionStats: McOptionAnalyticStat[];
  unansweredRespondents: QuizAnalyticsRespondentRef[];
  otherWrongResponses: QuizAnalyticsRespondentRef[];
  wrongOptionSummary: Array<{
    key: string;
    label: string;
    optionLetter?: string;
    optionText: string;
    count: number;
    percentage: number;
    respondents: QuizAnalyticsRespondentRef[];
  }>;
  wrongRespondents: QuizAnalyticsRespondentRef[];
}

export interface CrosswordClueAnalyticItem {
  clueId: number;
  number: number;
  direction: "ACROSS" | "DOWN";
  clueText: string;
  correctWord: string;
  totalResponses: number;
  correctCount: number;
  wrongCount: number;
  correctRate: number;
  errorRate: number;
  answerDistribution: Array<{
    answerText: string;
    isCorrect: boolean;
    count: number;
    percentage: number;
    respondents: QuizAnalyticsRespondentRef[];
  }>;
  wrongRespondents: QuizAnalyticsRespondentRef[];
}

export interface SopStepAnalyticItem {
  stepNumber: number;
  expectedStep: string;
  totalResponses: number;
  correctCount: number;
  wrongCount: number;
  correctRate: number;
  errorRate: number;
  placedDistribution: Array<{
    stepText: string;
    isCorrect: boolean;
    count: number;
    percentage: number;
    respondents: QuizAnalyticsRespondentRef[];
  }>;
  wrongRespondents: QuizAnalyticsRespondentRef[];
}

export interface SubjectiveAnalyticItem {
  promptId: number;
  itemNumber: number;
  title: string;
  description: string;
  rubricKeywords: string[];
  totalResponses: number;
  pendingCount: number;
  passedCount: number;
  remedialCount: number;
  keywordCoverage?: Array<{
    keyword: string;
    matchedCount: number;
    missingCount: number;
    matchedPercentage: number;
  }>;
  responses: Array<
    QuizAnalyticsRespondentRef & {
      answerText: string;
      reviewStatus?: AssessmentSubmissionRecord["reviewStatus"];
      matchedKeywords?: string[];
      missingKeywords?: string[];
      trainerNote?: string;
    }
  >;
}

export interface QuizQuestionAnalyticsReport {
  packageId: string;
  category: QuizCategory;
  kkm: number;
  scope: QuizAnalyticsSubmissionScope;
  totalEnrolledCount: number;
  totalScopedSubmissions: number;
  responsesWithItemAnswers: number;
  manualEntriesWithoutAnswers: number;
  averageScore: number | null;
  passedCount: number;
  remedialCount: number;
  pendingCount: number;
  mcItems: McQuestionAnalyticItem[];
  crosswordItems: CrosswordClueAnalyticItem[];
  gameStepItems: SopStepAnalyticItem[];
  subjectiveItems: SubjectiveAnalyticItem[];
  summary: {
    totalItems: number;
    overallAccuracyPct: number | null;
    mostMissedItem: {
      itemNumber: number;
      title: string;
      wrongCount: number;
      totalResponses: number;
      errorRate: number;
    } | null;
  };
}

function getParticipantSubmissionGroupKey(sub: AssessmentSubmissionRecord): string {
  if (sub.enrollmentId !== undefined && sub.enrollmentId !== null) {
    return `enr:${sub.enrollmentId}`;
  }
  return `name:${(sub.participantName || "").trim().toLowerCase()}`;
}

export function normalizeQuizItemLabel(raw: string): string {
  return String(raw || "")
    .replace(/^soal\s*#?\d+\s*[:.-]?\s*/i, "")
    .replace(/^#?\d+\s+(?:mendatar|menurun)\s*[:.-]?\s*/i, "")
    .replace(/^no\.?\s*\d+\s*[:.-]?\s*/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function isBlankAnswerText(raw: string): boolean {
  const trimmed = String(raw || "").trim();
  if (!trimmed || trimmed === "-") return true;
  return /^\((?:tidak dijawab|belum dijawab|kosong)\)$/i.test(trimmed);
}

/** Filters submissions belonging to a given QuizPackage (optionally narrowed by moduleId). */
export function filterSubmissionsForQuizPackage(params: {
  pkg: ModuleQuizPackage;
  submissions: AssessmentSubmissionRecord[];
  moduleIdFilter?: number | "all";
}): AssessmentSubmissionRecord[] {
  const { pkg, submissions, moduleIdFilter = "all" } = params;
  const linkedIds = pkg.linkedModuleIds?.length ? pkg.linkedModuleIds : [pkg.moduleId];

  return submissions
    .filter((s) => {
      if (s.category !== pkg.category) return false;
      if (s.isExam) return false;
      const matchesPkg = s.quizPackageId
        ? s.quizPackageId === pkg.id
        : s.moduleId > 0 && (linkedIds.includes(s.moduleId) || s.moduleId === pkg.moduleId);
      if (!matchesPkg) return false;
      if (moduleIdFilter !== "all" && s.moduleId !== moduleIdFilter) return false;
      return true;
    })
    .sort((a, b) => b.id - a.id);
}

/** Selects either the latest attempt per distinct participant or keeps all attempts. */
export function selectScopedSubmissionsForAnalytics(
  pkgSubmissions: AssessmentSubmissionRecord[],
  scope: QuizAnalyticsSubmissionScope
): AssessmentSubmissionRecord[] {
  if (scope === "all_attempts") return pkgSubmissions;

  const grouped = new Map<string, AssessmentSubmissionRecord>();
  // pkgSubmissions are sorted newest-first, or we explicitly compare attemptNumber & id
  for (const sub of pkgSubmissions) {
    const key = getParticipantSubmissionGroupKey(sub);
    const existing = grouped.get(key);
    if (!existing) {
      grouped.set(key, sub);
      continue;
    }
    const existingAttempt = existing.attemptNumber ?? 1;
    const candidateAttempt = sub.attemptNumber ?? 1;
    if (
      candidateAttempt > existingAttempt ||
      (candidateAttempt === existingAttempt && sub.id > existing.id)
    ) {
      grouped.set(key, sub);
    }
  }
  return Array.from(grouped.values()).sort((a, b) => b.id - a.id);
}

/** Matches an item from submission.answers to a specific MultipleChoiceQuestion and option index (0..4). */
export function matchSubmissionMcAnswer(params: {
  question: Pick<MultipleChoiceQuestion, "id" | "question" | "options" | "correctIndex">;
  questionIndex: number;
  answers?: AssessmentSubmissionAnswerItem[];
}): {
  answerItem: AssessmentSubmissionAnswerItem | null;
  selectedOptionIndex: number | null;
  isUnanswered: boolean;
} {
  const { question, questionIndex, answers } = params;
  if (!answers || answers.length === 0) {
    return { answerItem: null, selectedOptionIndex: null, isUnanswered: true };
  }

  const normalizedQ = normalizeQuizItemLabel(question.question);
  let matched =
    answers.find((a) => normalizeQuizItemLabel(a.label) === normalizedQ) || null;
  if (!matched) {
    matched = answers.find((a) => a.itemNumber === questionIndex + 1) || null;
  }
  if (!matched) {
    return { answerItem: null, selectedOptionIndex: null, isUnanswered: true };
  }

  const rawUser = String(matched.userAnswer || "").trim();
  if (isBlankAnswerText(rawUser)) {
    return { answerItem: matched, selectedOptionIndex: null, isUnanswered: true };
  }

  const normUser = rawUser.toLowerCase();
  const strippedPrefix = normUser.replace(/^[a-z][.)\]:\s-]+/i, "").trim();

  for (let oIdx = 0; oIdx < question.options.length; oIdx += 1) {
    const optRaw = String(question.options[oIdx] || "").trim();
    const normOpt = optRaw.toLowerCase();
    const optStripped = normOpt.replace(/^[a-z][.)\]:\s-]+/i, "").trim();
    if (
      normUser === normOpt ||
      (strippedPrefix && strippedPrefix === optStripped)
    ) {
      return {
        answerItem: matched,
        selectedOptionIndex: oIdx,
        isUnanswered: false,
      };
    }
  }

  // Fallback if answer was stored only as option letter "A".."Z"
  const letterOnly = normUser.match(/^([a-z])$/i);
  if (letterOnly) {
    const idx = letterOnly[1].toUpperCase().charCodeAt(0) - 65;
    if (idx >= 0 && idx < question.options.length) {
      return { answerItem: matched, selectedOptionIndex: idx, isUnanswered: false };
    }
  }

  return { answerItem: matched, selectedOptionIndex: null, isUnanswered: false };
}

function formatWrongAnswerShortTag(ans: AssessmentSubmissionAnswerItem, idx: number): string {
  const dirMatch = ans.label.match(/#?(\d+)\s+(MENDATAR|MENURUN)/i);
  if (dirMatch) {
    return `#${dirMatch[1]} ${dirMatch[2].toUpperCase() === "MENDATAR" ? "Mendatar" : "Menurun"}`;
  }
  const numMatch = ans.label.match(/#(\d+)/);
  const num = ans.itemNumber ?? (numMatch ? Number(numMatch[1]) : idx + 1);
  return `No. ${num}`;
}

/** Builds a unified roster of ALL enrolled module participants + any non-enrolled submitters. */
export function buildQuizParticipantRoster(params: {
  pkg: ModuleQuizPackage;
  enrollments: UserTrainingEnrollment[];
  submissions: AssessmentSubmissionRecord[];
  modules: ModuleItem[];
  getCompanyName: (id?: number | null) => string;
  getPlacementName: (id?: number | null) => string;
  moduleIdFilter?: number | "all";
}): QuizRosterParticipantRow[] {
  const {
    pkg,
    enrollments,
    submissions,
    modules,
    getCompanyName,
    getPlacementName,
    moduleIdFilter = "all",
  } = params;

  const targetModIds =
    moduleIdFilter !== "all"
      ? [moduleIdFilter]
      : pkg.linkedModuleIds?.length
      ? pkg.linkedModuleIds
      : [pkg.moduleId];

  const relevantEnrollments = enrollments.filter((e) =>
    targetModIds.includes(e.moduleId)
  );
  const pkgSubmissions = filterSubmissionsForQuizPackage({
    pkg,
    submissions,
    moduleIdFilter,
  });

  const kkm = pkg.passingGrade || 75;
  const rosterMap = new Map<string, QuizRosterParticipantRow>();

  const summarizeSub = (sub?: AssessmentSubmissionRecord) => {
    const ansList = sub?.answers || [];
    const wrongEntries = ansList
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => !item.isCorrect);
    return {
      answersCount: ansList.length,
      correctAnswersCount: ansList.length - wrongEntries.length,
      wrongAnswersCount: wrongEntries.length,
      wrongAnswerNumbers: wrongEntries.map(({ item, idx }) =>
        formatWrongAnswerShortTag(item, idx)
      ),
    };
  };

  for (const enr of relevantEnrollments) {
    const enrSubs = pkgSubmissions.filter(
      (s) =>
        s.enrollmentId === enr.id ||
        (s.enrollmentId === undefined &&
          s.participantName.trim().toLowerCase() === enr.fullName.trim().toLowerCase())
    );
    const latestSub = enrSubs[0];
    const score = latestSub ? latestSub.score : null;
    const isPending = latestSub?.reviewStatus === "pending_review";
    const isPassed = latestSub ? latestSub.score >= kkm && !isPending : false;
    const isRemedial =
      Boolean(latestSub?.isRemedial) ||
      (latestSub ? !isPending && latestSub.score < kkm : false);

    let status: QuizRosterParticipantRow["status"] = "not_taken";
    if (isPending) status = "pending";
    else if (latestSub) status = isPassed ? "passed" : "remedial";

    const violations = enr.proctoringViolations || [];
    const hasViolation = violations.length > 0;
    const mod = modules.find((m) => m.id === enr.moduleId);
    const sum = summarizeSub(latestSub);

    rosterMap.set(`enr-${enr.id}`, {
      key: `enr-${enr.id}`,
      enrollment: enr,
      submission: latestSub,
      allSubmissions: enrSubs,
      attemptCount: enrSubs.length,
      participantName: enr.fullName,
      unit: `${getCompanyName(enr.companyId)} • ${getPlacementName(enr.placementId)}`,
      companyName: getCompanyName(enr.companyId),
      placementName: getPlacementName(enr.placementId),
      moduleId: enr.moduleId,
      moduleCode: mod?.moduleCode || `MOD-${enr.moduleId}`,
      score,
      kkm,
      isPassed,
      isRemedial,
      status,
      submittedAt: latestSub?.submittedAt || null,
      durationSeconds: latestSub?.durationSeconds,
      hasAntiCheatViolation: hasViolation,
      violationSummary: hasViolation
        ? `${violations.length}x Pelanggaran Layar / Pindah Tab`
        : undefined,
      answersCount: sum.answersCount,
      correctAnswersCount: sum.correctAnswersCount,
      wrongAnswersCount: sum.wrongAnswersCount,
      wrongAnswerNumbers: sum.wrongAnswerNumbers,
      trainerNote: latestSub?.trainerNote,
    });
  }

  // Include non-enrolled / manual ad-hoc submissions grouped per participant name
  const groupedAdhoc = new Map<string, AssessmentSubmissionRecord[]>();
  for (const sub of pkgSubmissions) {
    const coveredByEnrollment = Array.from(rosterMap.values()).some(
      (r) =>
        r.allSubmissions.some((s) => s.id === sub.id) ||
        (r.enrollment && r.enrollment.id === sub.enrollmentId)
    );
    if (coveredByEnrollment) continue;
    const gKey = getParticipantSubmissionGroupKey(sub);
    const list = groupedAdhoc.get(gKey) || [];
    list.push(sub);
    groupedAdhoc.set(gKey, list);
  }

  for (const [gKey, subs] of groupedAdhoc.entries()) {
    const latestSub = subs[0];
    const isPending = latestSub.reviewStatus === "pending_review";
    const isPassed = latestSub.score >= kkm && !isPending;
    const status: QuizRosterParticipantRow["status"] = isPending
      ? "pending"
      : isPassed
      ? "passed"
      : "remedial";
    const mod = modules.find((m) => m.id === latestSub.moduleId);
    const sum = summarizeSub(latestSub);

    rosterMap.set(`adhoc-${gKey}`, {
      key: `adhoc-${gKey}`,
      submission: latestSub,
      allSubmissions: subs,
      attemptCount: subs.length,
      participantName: latestSub.participantName,
      unit: latestSub.participantUnit || "Peserta Mandiri / Umum",
      companyName: "-",
      placementName: "-",
      moduleId: latestSub.moduleId,
      moduleCode: mod?.moduleCode || (latestSub.moduleId > 0 ? `MOD-${latestSub.moduleId}` : "MANDIRI"),
      score: latestSub.score,
      kkm,
      isPassed,
      isRemedial: Boolean(latestSub.isRemedial) || (!isPending && !isPassed),
      status,
      submittedAt: latestSub.submittedAt,
      durationSeconds: latestSub.durationSeconds,
      hasAntiCheatViolation: false,
      answersCount: sum.answersCount,
      correctAnswersCount: sum.correctAnswersCount,
      wrongAnswersCount: sum.wrongAnswersCount,
      wrongAnswerNumbers: sum.wrongAnswerNumbers,
      trainerNote: latestSub.trainerNote,
    });
  }

  return Array.from(rosterMap.values());
}

/** Computes detailed per-question option distributions and wrong-answer analytics across a QuizPackage. */
export function buildQuizQuestionAnalytics(params: {
  pkg: ModuleQuizPackage;
  mcQuestions: MultipleChoiceQuestion[];
  crosswordClues: CrosswordClueItem[];
  sopGames: SopGameChallenge[];
  essayPrompts: EssayPrompt[];
  caseTasks: CaseStudyTask[];
  submissions: AssessmentSubmissionRecord[];
  enrollments: UserTrainingEnrollment[];
  moduleIdFilter?: number | "all";
  submissionScope?: QuizAnalyticsSubmissionScope;
}): QuizQuestionAnalyticsReport {
  const {
    pkg,
    mcQuestions,
    crosswordClues,
    sopGames,
    essayPrompts,
    caseTasks,
    submissions,
    enrollments,
    moduleIdFilter = "all",
    submissionScope = "latest_per_participant",
  } = params;

  const targetModIds =
    moduleIdFilter !== "all"
      ? [moduleIdFilter]
      : pkg.linkedModuleIds?.length
      ? pkg.linkedModuleIds
      : [pkg.moduleId];

  const totalEnrolledCount = enrollments.filter((e) =>
    targetModIds.includes(e.moduleId)
  ).length;

  const pkgSubsAll = filterSubmissionsForQuizPackage({
    pkg,
    submissions,
    moduleIdFilter,
  });
  const scopedSubs = selectScopedSubmissionsForAnalytics(pkgSubsAll, submissionScope);

  const subsWithAnswers = scopedSubs.filter(
    (s) => Array.isArray(s.answers) && s.answers.length > 0
  );
  const manualEntriesWithoutAnswers = scopedSubs.length - subsWithAnswers.length;
  const kkm = pkg.passingGrade || 75;

  const gradedSubs = scopedSubs.filter((s) => s.reviewStatus !== "pending_review");
  const averageScore =
    gradedSubs.length > 0
      ? Number(
          (
            gradedSubs.reduce((sum, s) => sum + safeFiniteNumber(s.score, 0), 0) /
            gradedSubs.length
          ).toFixed(1)
        )
      : null;

  const passedCount = gradedSubs.filter((s) => s.score >= kkm).length;
  const pendingCount = scopedSubs.filter(
    (s) => s.reviewStatus === "pending_review"
  ).length;
  const remedialCount = gradedSubs.filter((s) => s.score < kkm).length;

  const matchItemToPkg = (item: { quizPackageId?: string; moduleId: number }) =>
    item.quizPackageId
      ? item.quizPackageId === pkg.id
      : item.moduleId > 0 && (targetModIds.includes(item.moduleId) || item.moduleId === pkg.moduleId);

  const mcItems: McQuestionAnalyticItem[] = [];
  const crosswordItems: CrosswordClueAnalyticItem[] = [];
  const gameStepItems: SopStepAnalyticItem[] = [];
  const subjectiveItems: SubjectiveAnalyticItem[] = [];

  const toRespRef = (
    sub: AssessmentSubmissionRecord,
    extra?: Partial<QuizAnalyticsRespondentRef>
  ): QuizAnalyticsRespondentRef => ({
    submissionId: sub.id,
    enrollmentId: sub.enrollmentId,
    participantName: sub.participantName,
    participantUnit: sub.participantUnit,
    score: sub.score,
    submittedAt: sub.submittedAt,
    attemptNumber: sub.attemptNumber,
    isRemedial: sub.isRemedial,
    ...extra,
  });

  if (pkg.category === "Pilihan Ganda") {
    const pkgQuestions = mcQuestions.filter(matchItemToPkg);
    pkgQuestions.forEach((q, idx) => {
      const optionStats: McOptionAnalyticStat[] = q.options.map(
        (optText, oIdx) => ({
          optionIndex: oIdx,
          optionLetter: getMcOptionLetter(oIdx),
          optionText: optText || "",
          isCorrect: oIdx === q.correctIndex,
          count: 0,
          percentage: 0,
          respondents: [],
        })
      );

      const unansweredRespondents: QuizAnalyticsRespondentRef[] = [];
      const otherWrongResponses: QuizAnalyticsRespondentRef[] = [];
      const wrongRespondents: QuizAnalyticsRespondentRef[] = [];
      let correctCount = 0;

      for (const sub of subsWithAnswers) {
        const matched = matchSubmissionMcAnswer({
          question: q,
          questionIndex: idx,
          answers: sub.answers,
        });

        if (matched.selectedOptionIndex !== null && optionStats[matched.selectedOptionIndex]) {
          const stat = optionStats[matched.selectedOptionIndex];
          const ref = toRespRef(sub, {
            pickedAnswer: matched.answerItem?.userAnswer || stat.optionText,
            pickedLetter: stat.optionLetter,
          });
          stat.count += 1;
          stat.respondents.push(ref);
          if (stat.isCorrect) {
            correctCount += 1;
          } else {
            wrongRespondents.push(ref);
          }
        } else if (matched.answerItem) {
          if (matched.answerItem.isCorrect) {
            // Answer text modified after submit, but recorded as correct
            const ref = toRespRef(sub, {
              pickedAnswer: matched.answerItem.userAnswer,
              pickedLetter: getMcOptionLetter(q.correctIndex),
            });
            const fallbackStat = optionStats[q.correctIndex];
            if (fallbackStat) {
              fallbackStat.count += 1;
              fallbackStat.respondents.push(ref);
            }
            correctCount += 1;
          } else if (matched.isUnanswered) {
            const ref = toRespRef(sub, {
              pickedAnswer: matched.answerItem.userAnswer || "(Tidak dijawab)",
            });
            unansweredRespondents.push(ref);
            wrongRespondents.push(ref);
          } else {
            const ref = toRespRef(sub, {
              pickedAnswer: matched.answerItem.userAnswer,
            });
            otherWrongResponses.push(ref);
            wrongRespondents.push(ref);
          }
        } else {
          const ref = toRespRef(sub, { pickedAnswer: "(Tidak terjawab)" });
          unansweredRespondents.push(ref);
          wrongRespondents.push(ref);
        }
      }

      const totalResponses = subsWithAnswers.length;
      const unansweredCount = unansweredRespondents.length;
      const answeredCount = Math.max(0, totalResponses - unansweredCount);
      const wrongCount = Math.max(0, totalResponses - correctCount);

      optionStats.forEach((st) => {
        st.percentage =
          totalResponses > 0 ? Math.round((st.count / totalResponses) * 100) : 0;
      });

      const wrongOptionSummary: McQuestionAnalyticItem["wrongOptionSummary"] = [];
      optionStats
        .filter((st) => !st.isCorrect && st.count > 0)
        .sort((a, b) => b.count - a.count)
        .forEach((st) => {
          wrongOptionSummary.push({
            key: `opt-${st.optionLetter}`,
            label: `Pilihan ${st.optionLetter}: ${st.optionText}`,
            optionLetter: st.optionLetter,
            optionText: st.optionText,
            count: st.count,
            percentage: st.percentage,
            respondents: st.respondents,
          });
        });

      if (unansweredRespondents.length > 0) {
        wrongOptionSummary.push({
          key: "unanswered",
          label: "Tidak Dijawab / Kosong",
          optionText: "(Tidak dijawab)",
          count: unansweredRespondents.length,
          percentage:
            totalResponses > 0
              ? Math.round((unansweredRespondents.length / totalResponses) * 100)
              : 0,
          respondents: unansweredRespondents,
        });
      }

      if (otherWrongResponses.length > 0) {
        wrongOptionSummary.push({
          key: "other-wrong",
          label: "Opsi Lama / Lainnya (Salah)",
          optionText: otherWrongResponses
            .map((r) => r.pickedAnswer)
            .filter(Boolean)
            .join(", "),
          count: otherWrongResponses.length,
          percentage:
            totalResponses > 0
              ? Math.round((otherWrongResponses.length / totalResponses) * 100)
              : 0,
          respondents: otherWrongResponses,
        });
      }

      mcItems.push({
        questionId: q.id,
        itemNumber: idx + 1,
        questionText: q.question,
        weight: q.weight,
        correctIndex: q.correctIndex,
        correctLetter: getMcOptionLetter(q.correctIndex),
        correctText: q.options[q.correctIndex] || "",
        totalResponses,
        answeredCount,
        unansweredCount,
        correctCount,
        wrongCount,
        correctRate:
          totalResponses > 0 ? Math.round((correctCount / totalResponses) * 100) : 0,
        errorRate:
          totalResponses > 0 ? Math.round((wrongCount / totalResponses) * 100) : 0,
        optionStats,
        unansweredRespondents,
        otherWrongResponses,
        wrongOptionSummary,
        wrongRespondents,
      });
    });
  } else if (pkg.category === "Teka Teki Silang") {
    const pkgClues = crosswordClues.filter(matchItemToPkg);
    pkgClues.forEach((clue, idx) => {
      const targetWord = (clue.word || "").toUpperCase().replace(/\s+/g, "");
      const distMap = new Map<
        string,
        {
          answerText: string;
          isCorrect: boolean;
          respondents: QuizAnalyticsRespondentRef[];
        }
      >();
      const wrongRespondents: QuizAnalyticsRespondentRef[] = [];
      let correctCount = 0;

      for (const sub of subsWithAnswers) {
        const answers = sub.answers || [];
        const normClue = normalizeQuizItemLabel(clue.clue);
        const matched =
          answers.find((a) => {
            const normLbl = normalizeQuizItemLabel(a.label);
            if (normClue && normLbl.includes(normClue)) return true;
            const dirToken = clue.direction === "ACROSS" ? "MENDATAR" : "MENURUN";
            const re = new RegExp(`#?${clue.number}\\s+${dirToken}`, "i");
            return re.test(a.label);
          }) ||
          answers[idx] ||
          null;

        const userWord = String(matched?.userAnswer || "(Kosong)").trim() || "(Kosong)";
        const isCorrect = matched
          ? Boolean(matched.isCorrect)
          : userWord.toUpperCase() === targetWord;

        if (isCorrect) correctCount += 1;
        else {
          wrongRespondents.push(toRespRef(sub, { pickedAnswer: userWord }));
        }

        const key = `${isCorrect ? "ok" : "err"}:${userWord.toUpperCase()}`;
        const bucket = distMap.get(key) || {
          answerText: userWord,
          isCorrect,
          respondents: [],
        };
        bucket.respondents.push(toRespRef(sub, { pickedAnswer: userWord }));
        distMap.set(key, bucket);
      }

      const totalResponses = subsWithAnswers.length;
      const wrongCount = Math.max(0, totalResponses - correctCount);
      const answerDistribution = Array.from(distMap.values())
        .map((b) => ({
          answerText: b.answerText,
          isCorrect: b.isCorrect,
          count: b.respondents.length,
          percentage:
            totalResponses > 0
              ? Math.round((b.respondents.length / totalResponses) * 100)
              : 0,
          respondents: b.respondents,
        }))
        .sort((a, b) => Number(a.isCorrect) - Number(b.isCorrect) || b.count - a.count);

      crosswordItems.push({
        clueId: clue.id,
        number: clue.number,
        direction: clue.direction,
        clueText: clue.clue,
        correctWord: targetWord,
        totalResponses,
        correctCount,
        wrongCount,
        correctRate:
          totalResponses > 0 ? Math.round((correctCount / totalResponses) * 100) : 0,
        errorRate:
          totalResponses > 0 ? Math.round((wrongCount / totalResponses) * 100) : 0,
        answerDistribution,
        wrongRespondents,
      });
    });
  } else if (pkg.category === "Games") {
    const pkgGame =
      sopGames.find(matchItemToPkg) ||
      sopGames.find((g) => targetModIds.includes(g.moduleId)) ||
      null;
    if (pkgGame) {
      pkgGame.orderedSteps.forEach((expectedStep, idx) => {
        const distMap = new Map<
          string,
          {
            stepText: string;
            isCorrect: boolean;
            respondents: QuizAnalyticsRespondentRef[];
          }
        >();
        const wrongRespondents: QuizAnalyticsRespondentRef[] = [];
        let correctCount = 0;

        for (const sub of subsWithAnswers) {
          const answers = sub.answers || [];
          const matched =
            answers.find((a) => a.itemNumber === idx + 1) ||
            answers.find((a) => a.label.includes(`#${idx + 1}`)) ||
            answers[idx] ||
            null;
          const stepText = String(matched?.userAnswer || "(Kosong)").trim() || "(Kosong)";
          const isCorrect = matched ? Boolean(matched.isCorrect) : stepText === expectedStep;

          if (isCorrect) correctCount += 1;
          else wrongRespondents.push(toRespRef(sub, { pickedAnswer: stepText }));

          const key = `${isCorrect ? "ok" : "err"}:${stepText.toLowerCase()}`;
          const bucket = distMap.get(key) || {
            stepText,
            isCorrect,
            respondents: [],
          };
          bucket.respondents.push(toRespRef(sub, { pickedAnswer: stepText }));
          distMap.set(key, bucket);
        }

        const totalResponses = subsWithAnswers.length;
        const wrongCount = Math.max(0, totalResponses - correctCount);
        const placedDistribution = Array.from(distMap.values())
          .map((b) => ({
            stepText: b.stepText,
            isCorrect: b.isCorrect,
            count: b.respondents.length,
            percentage:
              totalResponses > 0
                ? Math.round((b.respondents.length / totalResponses) * 100)
                : 0,
            respondents: b.respondents,
          }))
          .sort((a, b) => Number(a.isCorrect) - Number(b.isCorrect) || b.count - a.count);

        gameStepItems.push({
          stepNumber: idx + 1,
          expectedStep,
          totalResponses,
          correctCount,
          wrongCount,
          correctRate:
            totalResponses > 0 ? Math.round((correctCount / totalResponses) * 100) : 0,
          errorRate:
            totalResponses > 0 ? Math.round((wrongCount / totalResponses) * 100) : 0,
          placedDistribution,
          wrongRespondents,
        });
      });
    }
  } else if (pkg.category === "Esay") {
    const prompts = essayPrompts.filter(matchItemToPkg);
    const effectivePrompts =
      prompts.length > 0
        ? prompts
        : [
            {
              id: 0,
              moduleId: pkg.moduleId,
              title: pkg.title,
              prompt: pkg.description || "Soal Esai Terbuka",
              rubricKeywords: [],
            },
          ];

    effectivePrompts.forEach((promptObj, idx) => {
      const keywords = promptObj.rubricKeywords || [];
      const responses = scopedSubs.map((sub) => {
        const ansItem = sub.answers?.[idx] || sub.answers?.[0];
        const answerText = ansItem?.userAnswer || sub.detailSummary || "-";
        const lowerAns = answerText.toLowerCase();
        const matchedKeywords = keywords.filter((kw) =>
          lowerAns.includes(kw.toLowerCase())
        );
        const missingKeywords = keywords.filter(
          (kw) => !lowerAns.includes(kw.toLowerCase())
        );
        return {
          ...toRespRef(sub, { pickedAnswer: answerText }),
          answerText,
          reviewStatus: sub.reviewStatus,
          matchedKeywords,
          missingKeywords,
          trainerNote: sub.trainerNote,
        };
      });

      const keywordCoverage = keywords.map((kw) => {
        const matchedCount = responses.filter((r) =>
          (r.matchedKeywords || []).includes(kw)
        ).length;
        const missingCount = Math.max(0, responses.length - matchedCount);
        return {
          keyword: kw,
          matchedCount,
          missingCount,
          matchedPercentage:
            responses.length > 0
              ? Math.round((matchedCount / responses.length) * 100)
              : 0,
        };
      });

      subjectiveItems.push({
        promptId: promptObj.id,
        itemNumber: idx + 1,
        title: promptObj.title,
        description: promptObj.prompt,
        rubricKeywords: keywords,
        totalResponses: responses.length,
        pendingCount: responses.filter((r) => r.reviewStatus === "pending_review").length,
        passedCount: responses.filter(
          (r) => r.reviewStatus !== "pending_review" && r.score >= kkm
        ).length,
        remedialCount: responses.filter(
          (r) => r.reviewStatus !== "pending_review" && r.score < kkm
        ).length,
        keywordCoverage,
        responses,
      });
    });
  } else if (pkg.category === "Tugas") {
    const tasks = caseTasks.filter(matchItemToPkg);
    const effectiveTasks =
      tasks.length > 0
        ? tasks
        : [
            {
              id: 0,
              moduleId: pkg.moduleId,
              title: pkg.title,
              scenario: pkg.description || "Penugasan Studi Kasus",
              deliverables: [],
            },
          ];

    effectiveTasks.forEach((taskObj, idx) => {
      const responses = scopedSubs.map((sub) => {
        const ansItem = sub.answers?.[idx] || sub.answers?.[0];
        const answerText = ansItem?.userAnswer || sub.detailSummary || "-";
        return {
          ...toRespRef(sub, { pickedAnswer: answerText }),
          answerText,
          reviewStatus: sub.reviewStatus,
          trainerNote: sub.trainerNote,
        };
      });

      subjectiveItems.push({
        promptId: taskObj.id,
        itemNumber: idx + 1,
        title: taskObj.title,
        description: taskObj.scenario,
        rubricKeywords: taskObj.deliverables || [],
        totalResponses: responses.length,
        pendingCount: responses.filter((r) => r.reviewStatus === "pending_review").length,
        passedCount: responses.filter(
          (r) => r.reviewStatus !== "pending_review" && r.score >= kkm
        ).length,
        remedialCount: responses.filter(
          (r) => r.reviewStatus !== "pending_review" && r.score < kkm
        ).length,
        responses,
      });
    });
  }

  // Summary computation
  const objectiveItems: Array<{
    itemNumber: number;
    title: string;
    wrongCount: number;
    totalResponses: number;
    correctRate: number;
    errorRate: number;
  }> = [
    ...mcItems.map((m) => ({
      itemNumber: m.itemNumber,
      title: m.questionText,
      wrongCount: m.wrongCount,
      totalResponses: m.totalResponses,
      correctRate: m.correctRate,
      errorRate: m.errorRate,
    })),
    ...crosswordItems.map((c) => ({
      itemNumber: c.number,
      title: `${c.number} ${c.direction === "ACROSS" ? "Mendatar" : "Menurun"}: ${c.clueText}`,
      wrongCount: c.wrongCount,
      totalResponses: c.totalResponses,
      correctRate: c.correctRate,
      errorRate: c.errorRate,
    })),
    ...gameStepItems.map((g) => ({
      itemNumber: g.stepNumber,
      title: `Langkah #${g.stepNumber}: ${g.expectedStep}`,
      wrongCount: g.wrongCount,
      totalResponses: g.totalResponses,
      correctRate: g.correctRate,
      errorRate: g.errorRate,
    })),
  ];

  const totalItems =
    objectiveItems.length > 0 ? objectiveItems.length : subjectiveItems.length;

  const overallAccuracyPct =
    objectiveItems.length > 0 && subsWithAnswers.length > 0
      ? Math.round(
          objectiveItems.reduce((sum, item) => sum + item.correctRate, 0) /
            objectiveItems.length
        )
      : null;

  const missedCandidate =
    objectiveItems
      .filter((i) => i.totalResponses > 0 && i.wrongCount > 0)
      .sort((a, b) => b.wrongCount - a.wrongCount || b.errorRate - a.errorRate)[0] ||
    null;

  return {
    packageId: pkg.id,
    category: pkg.category,
    kkm,
    scope: submissionScope,
    totalEnrolledCount,
    totalScopedSubmissions: scopedSubs.length,
    responsesWithItemAnswers: subsWithAnswers.length,
    manualEntriesWithoutAnswers,
    averageScore,
    passedCount,
    remedialCount,
    pendingCount,
    mcItems,
    crosswordItems,
    gameStepItems,
    subjectiveItems,
    summary: {
      totalItems,
      overallAccuracyPct,
      mostMissedItem: missedCandidate
        ? {
            itemNumber: missedCandidate.itemNumber,
            title: missedCandidate.title,
            wrongCount: missedCandidate.wrongCount,
            totalResponses: missedCandidate.totalResponses,
            errorRate: missedCandidate.errorRate,
          }
        : null,
    },
  };
}

export interface QuizMatrixColumnMeta {
  key: string;
  shortLabel: string;
  title: string;
  questionId?: number;
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  totalAttempts: number;
  accuracyPct: number;
}

export interface QuizMatrixCell {
  colKey: string;
  state: "correct" | "wrong" | "unanswered" | "pending";
  displayCode: string;
  userAnswer: string;
  correctAnswer?: string;
}

export interface QuizMatrixParticipantRow {
  rowKey: string;
  rank: number | null;
  participantName: string;
  unit: string;
  moduleCode: string;
  enrollmentId?: number;
  submission?: AssessmentSubmissionRecord;
  score: number | null;
  kkm: number;
  status: QuizRosterParticipantRow["status"];
  accuracyPct: number | null;
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  durationSeconds?: number;
  submittedAt: string | null;
  attemptCount: number;
  wrongTags: string[];
  cells: QuizMatrixCell[];
}

export interface QuizReportMatrixResult {
  columns: QuizMatrixColumnMeta[];
  rows: QuizMatrixParticipantRow[];
  topPerformers: QuizMatrixParticipantRow[];
  averageDurationSeconds: number | null;
  completionRatePct: number;
}

/**
 * Builds a Participant × Question matrix grid and leaderboard
 * reusing roster & per-item matching helpers across all 5 evaluation categories.
 */
export function buildQuizParticipantQuestionMatrix(params: {
  pkg: ModuleQuizPackage;
  mcQuestions: MultipleChoiceQuestion[];
  crosswordClues: CrosswordClueItem[];
  sopGames: SopGameChallenge[];
  essayPrompts: EssayPrompt[];
  caseTasks: CaseStudyTask[];
  submissions: AssessmentSubmissionRecord[];
  enrollments: UserTrainingEnrollment[];
  modules: ModuleItem[];
  getCompanyName: (id?: number | null) => string;
  getPlacementName: (id?: number | null) => string;
  moduleIdFilter?: number | "all";
  submissionScope?: QuizAnalyticsSubmissionScope;
}): QuizReportMatrixResult {
  const {
    pkg,
    mcQuestions,
    crosswordClues,
    sopGames,
    essayPrompts,
    caseTasks,
    submissions,
    enrollments,
    modules,
    getCompanyName,
    getPlacementName,
    moduleIdFilter = "all",
    submissionScope = "latest_per_participant",
  } = params;

  const targetModIds =
    moduleIdFilter !== "all"
      ? [moduleIdFilter]
      : pkg.linkedModuleIds?.length
      ? pkg.linkedModuleIds
      : [pkg.moduleId];

  const matchItemToPkg = (item: { quizPackageId?: string; moduleId: number }) =>
    item.quizPackageId
      ? item.quizPackageId === pkg.id
      : item.moduleId > 0 && (targetModIds.includes(item.moduleId) || item.moduleId === pkg.moduleId);

  const kkm = pkg.passingGrade || 75;

  // Build dynamic columns for active category
  const pkgMc =
    pkg.category === "Pilihan Ganda" ? mcQuestions.filter(matchItemToPkg) : [];
  const pkgClues =
    pkg.category === "Teka Teki Silang" ? crosswordClues.filter(matchItemToPkg) : [];
  const pkgGame =
    pkg.category === "Games"
      ? sopGames.find(matchItemToPkg) ||
        sopGames.find((g) => !g.quizPackageId && g.moduleId > 0 && targetModIds.includes(g.moduleId)) ||
        null
      : null;
  const pkgEssays =
    pkg.category === "Esay" ? essayPrompts.filter(matchItemToPkg) : [];
  const pkgTasks =
    pkg.category === "Tugas" ? caseTasks.filter(matchItemToPkg) : [];

  type ColBuilder = {
    meta: QuizMatrixColumnMeta;
    resolve: (sub?: AssessmentSubmissionRecord) => QuizMatrixCell;
  };

  const colBuilders: ColBuilder[] = [];

  if (pkg.category === "Pilihan Ganda") {
    pkgMc.forEach((q, idx) => {
      const key = `q-${q.id}`;
      colBuilders.push({
        meta: {
          key,
          shortLabel: `S${idx + 1}`,
          title: q.question,
          questionId: q.id,
          correctCount: 0,
          wrongCount: 0,
          unansweredCount: 0,
          totalAttempts: 0,
          accuracyPct: 0,
        },
        resolve: (sub) => {
          if (!sub || !sub.answers || sub.answers.length === 0) {
            return {
              colKey: key,
              state: "unanswered",
              displayCode: "—",
              userAnswer: "-",
              correctAnswer: q.options[q.correctIndex],
            };
          }
          const matched = matchSubmissionMcAnswer({
            question: q,
            questionIndex: idx,
            answers: sub.answers,
          });
          if (matched.isUnanswered || !matched.answerItem) {
            return {
              colKey: key,
              state: "unanswered",
              displayCode: "Kosong",
              userAnswer: "(Tidak dijawab)",
              correctAnswer: q.options[q.correctIndex],
            };
          }
          const letter =
            matched.selectedOptionIndex !== null
              ? getMcOptionLetter(matched.selectedOptionIndex)
              : "?";
          const isOk = matched.answerItem.isCorrect;
          return {
            colKey: key,
            state: isOk ? "correct" : "wrong",
            displayCode: letter,
            userAnswer: matched.answerItem.userAnswer,
            correctAnswer: q.options[q.correctIndex] || matched.answerItem.correctAnswer,
          };
        },
      });
    });
  } else if (pkg.category === "Teka Teki Silang") {
    pkgClues.forEach((clue, idx) => {
      const key = `tts-${clue.id}`;
      const dirChar = clue.direction === "ACROSS" ? "M" : "N";
      colBuilders.push({
        meta: {
          key,
          shortLabel: `#${clue.number}${dirChar}`,
          title: clue.clue,
          correctCount: 0,
          wrongCount: 0,
          unansweredCount: 0,
          totalAttempts: 0,
          accuracyPct: 0,
        },
        resolve: (sub) => {
          if (!sub || !sub.answers || sub.answers.length === 0) {
            return {
              colKey: key,
              state: "unanswered",
              displayCode: "—",
              userAnswer: "-",
              correctAnswer: clue.word,
            };
          }
          const normClue = normalizeQuizItemLabel(clue.clue);
          const dirToken = clue.direction === "ACROSS" ? "MENDATAR" : "MENURUN";
          const matched =
            sub.answers.find((a) => {
              const normLbl = normalizeQuizItemLabel(a.label);
              if (normClue && normLbl.includes(normClue)) return true;
              return new RegExp(`#?${clue.number}\\s+${dirToken}`, "i").test(a.label);
            }) ||
            sub.answers[idx] ||
            null;
          if (!matched || isBlankAnswerText(matched.userAnswer)) {
            return {
              colKey: key,
              state: "unanswered",
              displayCode: "—",
              userAnswer: "(Kosong)",
              correctAnswer: clue.word,
            };
          }
          return {
            colKey: key,
            state: matched.isCorrect ? "correct" : "wrong",
            displayCode: matched.isCorrect ? "✓" : "✗",
            userAnswer: matched.userAnswer,
            correctAnswer: clue.word,
          };
        },
      });
    });
  } else if (pkg.category === "Games" && pkgGame) {
    pkgGame.orderedSteps.forEach((stepText, idx) => {
      const key = `sop-${idx + 1}`;
      colBuilders.push({
        meta: {
          key,
          shortLabel: `L${idx + 1}`,
          title: stepText,
          correctCount: 0,
          wrongCount: 0,
          unansweredCount: 0,
          totalAttempts: 0,
          accuracyPct: 0,
        },
        resolve: (sub) => {
          if (!sub || !sub.answers || sub.answers.length === 0) {
            return {
              colKey: key,
              state: "unanswered",
              displayCode: "—",
              userAnswer: "-",
              correctAnswer: stepText,
            };
          }
          const matched =
            sub.answers.find((a) => a.itemNumber === idx + 1) ||
            sub.answers.find((a) => a.label.includes(`#${idx + 1}`)) ||
            sub.answers[idx] ||
            null;
          if (!matched || isBlankAnswerText(matched.userAnswer)) {
            return {
              colKey: key,
              state: "unanswered",
              displayCode: "—",
              userAnswer: "(Kosong)",
              correctAnswer: stepText,
            };
          }
          return {
            colKey: key,
            state: matched.isCorrect ? "correct" : "wrong",
            displayCode: matched.isCorrect ? "✓" : "✗",
            userAnswer: matched.userAnswer,
            correctAnswer: stepText,
          };
        },
      });
    });
  } else {
    const items =
      pkg.category === "Esay"
        ? pkgEssays.length > 0
          ? pkgEssays.map((p, idx) => ({ id: p.id, title: p.title, idx }))
          : [{ id: 0, title: pkg.title, idx: 0 }]
        : pkgTasks.length > 0
        ? pkgTasks.map((t, idx) => ({ id: t.id, title: t.title, idx }))
        : [{ id: 0, title: pkg.title, idx: 0 }];

    items.forEach((it) => {
      const key = `subj-${it.id}-${it.idx}`;
      colBuilders.push({
        meta: {
          key,
          shortLabel: `${pkg.category === "Esay" ? "E" : "T"}${it.idx + 1}`,
          title: it.title,
          correctCount: 0,
          wrongCount: 0,
          unansweredCount: 0,
          totalAttempts: 0,
          accuracyPct: 0,
        },
        resolve: (sub) => {
          if (!sub) {
            return {
              colKey: key,
              state: "unanswered",
              displayCode: "—",
              userAnswer: "-",
            };
          }
          const ansItem = sub.answers?.[it.idx] || sub.answers?.[0];
          const text = ansItem?.userAnswer || sub.detailSummary || "-";
          if (sub.reviewStatus === "pending_review") {
            return {
              colKey: key,
              state: "pending",
              displayCode: "⏳",
              userAnswer: text,
            };
          }
          const passed = sub.score >= kkm;
          return {
            colKey: key,
            state: passed ? "correct" : "wrong",
            displayCode: `${sub.score}`,
            userAnswer: text,
          };
        },
      });
    });
  }

  // Gather base participant rows depending on scope
  type BaseParticipantEntry = {
    rowKey: string;
    participantName: string;
    unit: string;
    moduleCode: string;
    enrollmentId?: number;
    submission?: AssessmentSubmissionRecord;
    status: QuizRosterParticipantRow["status"];
    attemptCount: number;
    wrongTags: string[];
  };

  let baseEntries: BaseParticipantEntry[] = [];

  if (submissionScope === "latest_per_participant") {
    const roster = buildQuizParticipantRoster({
      pkg,
      enrollments,
      submissions,
      modules,
      getCompanyName,
      getPlacementName,
      moduleIdFilter,
    });
    baseEntries = roster.map((r) => ({
      rowKey: r.key,
      participantName: r.participantName,
      unit: r.unit,
      moduleCode: r.moduleCode,
      enrollmentId: r.enrollment?.id,
      submission: r.submission,
      status: r.status,
      attemptCount: r.attemptCount,
      wrongTags: r.wrongAnswerNumbers,
    }));
  } else {
    const allSubs = filterSubmissionsForQuizPackage({
      pkg,
      submissions,
      moduleIdFilter,
    });
    baseEntries = allSubs.map((sub) => {
      const mod = modules.find((m) => m.id === sub.moduleId);
      const isPending = sub.reviewStatus === "pending_review";
      const isPassed = !isPending && sub.score >= kkm;
      const wrongEntries = (sub.answers || [])
        .map((item, idx) => ({ item, idx }))
        .filter(({ item }) => !item.isCorrect);
      return {
        rowKey: `sub-${sub.id}`,
        participantName: sub.participantName,
        unit: sub.participantUnit || "Peserta",
        moduleCode: mod?.moduleCode || (sub.moduleId > 0 ? `MOD-${sub.moduleId}` : "MANDIRI"),
        enrollmentId: sub.enrollmentId,
        submission: sub,
        status: isPending ? "pending" : isPassed ? "passed" : "remedial",
        attemptCount: sub.attemptNumber || 1,
        wrongTags: wrongEntries.map(({ item, idx }) =>
          formatWrongAnswerShortTag(item, idx)
        ),
      };
    });
  }

  const rawRows: QuizMatrixParticipantRow[] = baseEntries.map((entry) => {
    const sub = entry.submission;
    const cells = colBuilders.map((cb) => cb.resolve(sub));

    let correctCount = 0;
    let wrongCount = 0;
    let unansweredCount = 0;

    if (sub) {
      cells.forEach((cell, idx) => {
        const meta = colBuilders[idx].meta;
        if (sub.answers && sub.answers.length > 0) {
          meta.totalAttempts += 1;
          if (cell.state === "correct") {
            meta.correctCount += 1;
            correctCount += 1;
          } else if (cell.state === "wrong") {
            meta.wrongCount += 1;
            wrongCount += 1;
          } else if (cell.state === "unanswered") {
            meta.unansweredCount += 1;
            unansweredCount += 1;
          }
        } else if (pkg.category === "Esay" || pkg.category === "Tugas") {
          meta.totalAttempts += 1;
          if (cell.state === "correct") {
            meta.correctCount += 1;
            correctCount += 1;
          } else if (cell.state === "wrong") {
            meta.wrongCount += 1;
            wrongCount += 1;
          }
        }
      });
    }

    const totalEvaluatedCells = correctCount + wrongCount + unansweredCount;
    const accuracyPct =
      sub && entry.status !== "pending"
        ? totalEvaluatedCells > 0
          ? Math.round((correctCount / totalEvaluatedCells) * 100)
          : Math.round(sub.score)
        : null;

    return {
      rowKey: entry.rowKey,
      rank: null,
      participantName: entry.participantName,
      unit: entry.unit,
      moduleCode: entry.moduleCode,
      enrollmentId: entry.enrollmentId,
      submission: sub,
      score: sub ? sub.score : null,
      kkm,
      status: entry.status,
      accuracyPct,
      correctCount,
      wrongCount,
      unansweredCount,
      durationSeconds: sub?.durationSeconds,
      submittedAt: sub?.submittedAt || null,
      attemptCount: entry.attemptCount,
      wrongTags: entry.wrongTags,
      cells,
    };
  });

  // Assign Leaderboard Ranks (Quizizz style: higher score first, faster duration breaks ties)
  const gradedSubmitted = rawRows
    .filter((r) => r.submission && r.status !== "pending" && r.score !== null)
    .sort((a, b) => {
      const scoreDiff = (b.score ?? 0) - (a.score ?? 0);
      if (scoreDiff !== 0) return scoreDiff;
      const durA = a.durationSeconds ?? Number.MAX_SAFE_INTEGER;
      const durB = b.durationSeconds ?? Number.MAX_SAFE_INTEGER;
      return durA - durB;
    });

  const rankMap = new Map<string, number>();
  gradedSubmitted.forEach((r, idx) => {
    rankMap.set(r.rowKey, idx + 1);
  });

  const sortedRows = [...rawRows]
    .map((r) => ({ ...r, rank: rankMap.get(r.rowKey) ?? null }))
    .sort((a, b) => {
      if (a.rank !== null && b.rank !== null) return a.rank - b.rank;
      if (a.rank !== null) return -1;
      if (b.rank !== null) return 1;
      if (a.submission && !b.submission) return -1;
      if (!a.submission && b.submission) return 1;
      return a.participantName.localeCompare(b.participantName);
    });

  const columns: QuizMatrixColumnMeta[] = colBuilders.map((cb) => {
    const m = cb.meta;
    const denom = m.totalAttempts;
    return {
      ...m,
      accuracyPct: denom > 0 ? Math.round((m.correctCount / denom) * 100) : 0,
    };
  });

  const durations = sortedRows
    .map((r) => r.durationSeconds)
    .filter((d): d is number => typeof d === "number" && Number.isFinite(d) && d > 0);
  const averageDurationSeconds =
    durations.length > 0
      ? Math.round(durations.reduce((s, v) => s + v, 0) / durations.length)
      : null;

  const submittedCount = sortedRows.filter((r) => r.submission !== undefined).length;
  const completionRatePct =
    sortedRows.length > 0 ? Math.round((submittedCount / sortedRows.length) * 100) : 0;

  return {
    columns,
    rows: sortedRows,
    topPerformers: sortedRows.filter((r) => r.rank !== null).slice(0, 3),
    averageDurationSeconds,
    completionRatePct,
  };
}

function escapeCsvCell(val: unknown): string {
  const str = String(val ?? "");
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/** Generates a UTF-8 BOM CSV spreadsheet for detailed quiz report exports. */
export function formatQuizReportCsv(params: {
  pkg: ModuleQuizPackage;
  report: QuizQuestionAnalyticsReport;
  matrix: QuizReportMatrixResult;
}): string {
  const { pkg, report, matrix } = params;
  const lines: string[] = [];

  // Section 1: Summary Header
  lines.push(["LAPORAN DETAIL & ANALITIK QUIZ"].map(escapeCsvCell).join(","));
  lines.push(["Judul Paket", pkg.title].map(escapeCsvCell).join(","));
  lines.push(["Kategori", pkg.category].map(escapeCsvCell).join(","));
  lines.push(["KKM (%)", pkg.passingGrade].map(escapeCsvCell).join(","));
  lines.push(
    ["Akurasi Kelas (%)", report.summary.overallAccuracyPct ?? "-"].map(escapeCsvCell).join(",")
  );
  lines.push(["Rata-rata Nilai", report.averageScore ?? "-"].map(escapeCsvCell).join(","));
  lines.push(
    [
      "Partisipasi",
      `${report.totalScopedSubmissions} pengisi / ${report.totalEnrolledCount} peserta terdaftar (${matrix.completionRatePct}%)`,
    ]
      .map(escapeCsvCell)
      .join(",")
  );
  lines.push("");

  // Section 2: Participant × Question Overview Matrix
  const headerRow = [
    "Peringkat",
    "Nama Peserta",
    "Unit / System Operasi",
    "Kode Modul",
    "Status",
    "Skor",
    "Akurasi (%)",
    "Benar",
    "Salah",
    "Kosong",
    "Durasi (detik)",
    "Waktu Submit",
    "Letak Kesalahan",
    ...matrix.columns.map((c) => `${c.shortLabel}: ${c.title}`),
  ];
  lines.push(headerRow.map(escapeCsvCell).join(","));

  matrix.rows.forEach((row) => {
    const statusLabel =
      row.status === "passed"
        ? "Lulus KKM"
        : row.status === "remedial"
        ? "Remedial"
        : row.status === "pending"
        ? "Menunggu Koreksi"
        : "Belum Mengisi";
    const rowValues: Array<string | number> = [
      row.rank ?? "-",
      row.participantName,
      row.unit,
      row.moduleCode,
      statusLabel,
      row.score ?? "-",
      row.accuracyPct ?? "-",
      row.correctCount,
      row.wrongCount,
      row.unansweredCount,
      row.durationSeconds ?? "-",
      row.submittedAt ?? "-",
      row.wrongTags.join("; ") || "-",
      ...row.cells.map((cell) => {
        if (!row.submission) return "-";
        const prefix =
          cell.state === "correct"
            ? "[BENAR]"
            : cell.state === "wrong"
            ? "[SALAH]"
            : cell.state === "pending"
            ? "[REVIEW]"
            : "[KOSONG]";
        return `${prefix} ${cell.userAnswer}`;
      }),
    ];
    lines.push(rowValues.map(escapeCsvCell).join(","));
  });

  // Footer Row: Class Accuracy per Question
  if (matrix.columns.length > 0) {
    const accuracyFooter = [
      "",
      "AKURASI KELAS PER SOAL",
      "",
      "",
      "",
      "",
      `${report.summary.overallAccuracyPct ?? "-"}%`,
      "",
      "",
      "",
      "",
      "",
      "",
      ...matrix.columns.map((c) => `${c.accuracyPct}% (${c.correctCount}/${c.totalAttempts})`),
    ];
    lines.push(accuracyFooter.map(escapeCsvCell).join(","));
  }

  return `\uFEFF${lines.join("\r\n")}`;
}

/**
 * Separates an internal/external submission attachment URL (stored as prefix
 * of `userAnswer`, e.g. `"/api/materials/file/abc.pdf — catatan peserta"`)
 * from any accompanying text note.
 */
export function extractAttachmentUrlAndNote(raw?: string): {
  url: string | null;
  note: string;
} {
  const trimmed = (raw || "").trim();
  if (!trimmed) {
    return { url: null, note: "" };
  }
  const match = trimmed.match(
    /^((?:https?:\/\/|\/api\/materials\/file\/)[^\s]+)(?:\s+(?:—|–|-|\|)?\s*([\s\S]*))?$/i
  );
  if (!match) {
    return { url: null, note: trimmed };
  }
  const url = (match[1] || "").trim();
  const note = (match[2] || "").trim();
  return { url: url || null, note };
}



