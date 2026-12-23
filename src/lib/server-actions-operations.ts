import crypto from "node:crypto";
import {
  AssessmentSubmissionAnswerItem,
  AssessmentSubmissionRecord,
  AttendanceHistoryEntry,
  AttendanceStatus,
  BatchAttendanceEntry,
  DurationUnitType,
  EnrollmentStatus,
  LMSStoreSnapshot,
  ManualTranscriptEntry,
  QuizAttemptSession,
  QuizCategory,
  TrainingMethod,
  TrainingSchedule,
  UserAccount,
  UserTrainingEnrollment,
} from "./lms-types";
import { hasPermission } from "./lms-rbac";
import {
  checkModulePrerequisites,
  convertDurationToHours,
  DEFAULT_ZERO_WEIGHTS,
  evaluateCompletionAndCertificate,
  evaluateCrosswordSubmission,
  evaluateMaterialLockState,
  evaluateMcSubmission,
  evaluateSopStepsSubmission,
  findLatestSubmissionForParticipant,
  formatCertificateSerial,
  formatDateTimeNow,
  QUIZ_CATEGORIES,
  resolveExamPassingGrade,
  validateParticipantBatchAssignment,
  validateScheduleProposal,
} from "./lms-engine";
import {
  sanitizePlainText,
  validateEnrollmentStatusPatch,
  validateSafeUrl,
  validateScheduleInput,
} from "./lms-validation";
import {
  appendAuditInSnapshot,
  reconcileModuleEnrollmentsInSnapshot,
  reconcileSingleEnrollmentInSnapshot,
  ServerActionOutcome,
} from "./server-reconcile";
import { resolveModuleApprovalStatus } from "./lms-approval";
import { matchUserAgainstInvitationRule } from "./lms-audience";

function fail(error: string): ServerActionOutcome {
  return { ok: false, error };
}

function toBoundedScore(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return Math.min(100, Math.max(0, Math.round(n)));
}

function canGradeModuleOrEnrollment(
  actor: UserAccount,
  snap: LMSStoreSnapshot,
  mod?: { id?: number; ownerTrainerId?: string; createdBy?: string },
  enr?: UserTrainingEnrollment,
  pkg?: { id?: string; moduleId?: number; linkedModuleIds?: number[]; createdBy?: string }
): boolean {
  if (actor.role !== "trainer") return true;
  if (enr && enr.trainerId === actor.id) return true;
  if (mod && (mod.ownerTrainerId === actor.id || mod.createdBy === actor.id)) {
    return true;
  }
  if (pkg && pkg.createdBy === actor.id) return true;

  const candidateModIds = new Set<number>();
  if (mod?.id && mod.id > 0) candidateModIds.add(mod.id);
  if (pkg?.moduleId && pkg.moduleId > 0) candidateModIds.add(pkg.moduleId);
  for (const mid of pkg?.linkedModuleIds || []) {
    if (mid > 0) candidateModIds.add(mid);
  }
  for (const mid of candidateModIds) {
    const linkedMod = snap.modules.find((m) => m.id === mid);
    if (
      linkedMod &&
      (linkedMod.ownerTrainerId === actor.id || linkedMod.createdBy === actor.id)
    ) {
      return true;
    }
    if (
      snap.schedules.some((sc) => sc.moduleId === mid && sc.trainerId === actor.id)
    ) {
      return true;
    }
  }
  if (
    pkg?.id &&
    (snap.tieredPrograms || []).some(
      (tp) =>
        (tp.ownerTrainerId === actor.id || tp.createdBy === actor.id) &&
        (tp.sessions || []).some((ses) => (ses.quizPackageIds || []).includes(pkg.id!))
    )
  ) {
    return true;
  }
  return false;
}

function appendCompletedQuizMaterialIds(params: {
  snap: LMSStoreSnapshot;
  enrollment: UserTrainingEnrollment;
  moduleId: number;
  category: QuizCategory;
  score: number;
  quizPackageId?: string;
  isExam?: boolean;
  examMaterialId?: number;
}): number[] {
  const { snap, enrollment, moduleId, category, score, quizPackageId, isExam, examMaterialId } = params;
  const completed = [...(enrollment.completedMaterialIds || [])];
  const mod = snap.modules.find((m) => m.id === moduleId);
  const modMats = snap.materials.filter((m) => m.moduleId === moduleId);

  if (isExam) {
    const examMat =
      examMaterialId !== undefined
        ? modMats.find((m) => m.id === examMaterialId)
        : modMats.find((m) => m.contentType === "Exam" || Boolean(m.isExam));
    if (examMat) {
      const kkm = resolveExamPassingGrade(examMat, mod?.passingGrade);
      if (score >= kkm && !completed.includes(examMat.id)) {
        completed.push(examMat.id);
      }
    }
    return completed;
  }

  const pkg = quizPackageId
    ? snap.quizPackages.find((x) => x.id === quizPackageId)
    : snap.quizPackages.find(
        (x) =>
          (x.moduleId === moduleId || x.linkedModuleIds?.includes(moduleId)) &&
          x.category === category
      );
  const pkgKkm = pkg?.passingGrade ?? mod?.passingGrade ?? 75;
  if (score < pkgKkm) return completed;

  for (const m of modMats) {
    if (m.contentType !== "Quiz" || m.isExam) continue;
    const matchesPkg =
      pkg &&
      (String(m.quizId || "") === pkg.id ||
        m.materialTitle.trim().toLowerCase() === pkg.title.trim().toLowerCase());
    if (matchesPkg && !completed.includes(m.id)) {
      completed.push(m.id);
    }
  }
  return completed;
}

function buildExternalTraineeUser(params: {
  traineeId: string;
  fullName: string;
  phoneNumber: string;
  companyId?: number | null;
  placementId?: number | null;
  jobPositionId?: number | null;
  jobLevelId?: number | null;
  gender?: "Male" | "Female" | null;
}): UserAccount {
  return {
    id: params.traineeId,
    fullName: params.fullName,
    email: `${params.traineeId.toLowerCase()}@lms.id`,
    phoneNumber: params.phoneNumber || "",
    role: "trainee",
    ...(params.gender === "Male" || params.gender === "Female" ? { gender: params.gender } : {}),
    companyId: Number(params.companyId || 0),
    placementId: Number(params.placementId || 0),
    jobPositionId: Number(params.jobPositionId || 0),
    jobLevelId: Number(params.jobLevelId || 0),
    isActive: true,
    accountStatus: "Pending Profile Completion",
    profileStatus: "Incomplete",
    password: `locked:${crypto.randomBytes(16).toString("hex")}`,
    createdAt: formatDateTimeNow().slice(0, 10),
  };
}

function canMutateEnrollmentAsStaffOrOwner(
  actor: UserAccount,
  enrollment: UserTrainingEnrollment
): boolean {
  if (hasPermission(actor.role, "manage_enrollments")) return true;
  if (hasPermission(actor.role, "preview_trainee_portal")) return true;
  return actor.role === "trainee" && enrollment.traineeId === actor.id;
}

function deriveAggregateAttendanceEntry(
  schedule: TrainingSchedule,
  enrollmentId: number,
  fallbackActor: UserAccount
): BatchAttendanceEntry {
  const byDate = schedule.attendanceByDate || {};
  const entries: Array<{ date: string; entry: BatchAttendanceEntry }> = [];
  for (const dateKey of Object.keys(byDate).sort()) {
    const rec = byDate[dateKey]?.[enrollmentId];
    if (rec && rec.status !== "Belum Dicatat") {
      entries.push({ date: dateKey, entry: rec });
    }
  }
  if (entries.length === 0) {
    return (
      schedule.attendanceMap?.[enrollmentId] || {
        enrollmentId,
        status: "Belum Dicatat",
        updatedAt: formatDateTimeNow(),
        updatedBy: fallbackActor.fullName,
      }
    );
  }
  const latest = entries[entries.length - 1].entry;
  const anyHadir = entries.some((x) => x.entry.status === "Hadir");
  const allAlpha = entries.every((x) => x.entry.status === "Alpha");
  return {
    enrollmentId,
    status: allAlpha ? "Alpha" : anyHadir ? "Hadir" : latest.status,
    note: latest.note,
    updatedAt: latest.updatedAt,
    updatedBy: latest.updatedBy,
  };
}

export function handleOperationsAction(params: {
  action: string;
  payload: Record<string, unknown>;
  snap: LMSStoreSnapshot;
  actor: UserAccount;
  allocateCertSeq: () => number;
}): ServerActionOutcome | null {
  const { action, payload, snap, actor, allocateCertSeq } = params;
  const p = payload;
  const audit = (
    s: LMSStoreSnapshot,
    actionType: string,
    table: string,
    oldObj: Record<string, unknown>,
    newObj: Record<string, unknown>,
    entityId?: string,
    reason?: string
  ) =>
    appendAuditInSnapshot(
      s,
      actor,
      actionType,
      table,
      oldObj,
      newObj,
      entityId,
      reason
    );

  switch (action) {
    /* ------------------- ASSESSMENT LIFECYCLE (SERVER AUTHORITATIVE) ------------------- */
    case "START_QUIZ_ATTEMPT": {
      if (
        !hasPermission(actor.role, "submit_assessment_as_trainee") &&
        !hasPermission(actor.role, "preview_trainee_portal")
      ) {
        return fail("Izin memulai sesi evaluasi ditolak.");
      }
      const enrollmentId = Number(p.enrollmentId);
      const moduleId = Number(p.moduleId);
      const isExam = Boolean(p.isExam);
      const quizPackageId = p.quizPackageId ? String(p.quizPackageId) : undefined;
      const examMaterialId = p.examMaterialId !== undefined ? Number(p.examMaterialId) : undefined;

      const enr = snap.enrollments.find((e) => e.id === enrollmentId);
      if (!enr) return fail("Data enrollment peserta tidak ditemukan.");
      if (!canMutateEnrollmentAsStaffOrOwner(actor, enr)) {
        return fail("Anda tidak berwenang mengakses enrollment peserta lain.");
      }
      if (enr.status === "Cancelled" || enr.status === "Suspended") {
        return fail(`Enrollment berstatus ${enr.status} dan tidak dapat mengerjakan evaluasi.`);
      }
      if (enr.moduleId !== moduleId) {
        return fail("Modul evaluasi tidak sesuai dengan modul enrollment peserta.");
      }

      const mod = snap.modules.find((m) => m.id === moduleId);
      const modMats = snap.materials.filter((m) => m.moduleId === moduleId);
      const traineeEnrs = snap.enrollments.filter((e) => e.traineeId === enr.traineeId);
      if (actor.role === "trainee") {
        if (!mod || resolveModuleApprovalStatus(mod) !== "Approved") {
          return fail("Modul ini belum mendapatkan persetujuan Head Admin.");
        }
        const prereq = checkModulePrerequisites({
          module: mod,
          modules: snap.modules,
          traineeEnrollments: traineeEnrs,
        });
        if (!prereq.ok) {
          return fail(
            `Prasyarat modul belum terpenuhi: ${prereq.missingModules
              .map((m) => m.moduleTitle)
              .join(", ")}`
          );
        }
      }

      if (isExam && examMaterialId !== undefined) {
        const examMat = modMats.find(
          (m) => m.id === examMaterialId && (m.contentType === "Exam" || Boolean(m.isExam))
        );
        if (!examMat) return fail("Ujian akhir modul tidak ditemukan.");
        const lockState = evaluateMaterialLockState({
          material: examMat,
          module: mod,
          moduleMaterials: modMats,
          completedMaterialIds: enr.completedMaterialIds || [],
          enrollmentId: enr.id,
          enrollment: enr,
          submissions: snap.assessmentSubmissions.filter((s) => s.enrollmentId === enr.id),
          quizPackages: snap.quizPackages,
          learningAssignments: snap.learningAssignments || [],
          allEnrollments: traineeEnrs,
          schedules: snap.schedules,
        });
        if (lockState.locked && actor.role === "trainee") {
          return fail(lockState.reason || "Ujian akhir masih terkunci.");
        }
        const linkedExamPkg = examMat.quizId
          ? snap.quizPackages.find((x) => x.id === String(examMat.quizId))
          : undefined;
        const examLimit = linkedExamPkg?.attemptLimit || 0;
        if (examLimit > 0) {
          const priorExamCount = snap.assessmentSubmissions.filter(
            (s) =>
              s.enrollmentId === enr.id &&
              s.moduleId === moduleId &&
              Boolean(s.isExam) &&
              (s.examMaterialId === examMaterialId || !s.examMaterialId)
          ).length;
          if (priorExamCount >= examLimit) {
            return fail(`Batas percobaan ujian (${examLimit}x) telah habis.`);
          }
        }
      } else if (isExam) {
        return fail("ID materi Ujian Akhir wajib disertakan.");
      } else if (!isExam && quizPackageId) {
        const pkg = snap.quizPackages.find((x) => x.id === quizPackageId);
        if (!pkg) return fail("Paket quiz tidak ditemukan.");
        if (pkg.moduleId !== moduleId && !(pkg.linkedModuleIds || []).includes(moduleId)) {
          return fail("Paket quiz tidak tertaut ke modul enrollment ini.");
        }
        const linkedMat = modMats.find(
          (m) =>
            m.contentType === "Quiz" &&
            !m.isExam &&
            (String(m.quizId || "") === pkg.id ||
              m.materialTitle.trim().toLowerCase() === pkg.title.trim().toLowerCase())
        );
        if (linkedMat) {
          const lockState = evaluateMaterialLockState({
            material: linkedMat,
            module: mod,
            moduleMaterials: modMats,
            completedMaterialIds: enr.completedMaterialIds || [],
            enrollmentId: enr.id,
            enrollment: enr,
            submissions: snap.assessmentSubmissions.filter((s) => s.enrollmentId === enr.id),
            quizPackages: snap.quizPackages,
            learningAssignments: snap.learningAssignments || [],
            allEnrollments: traineeEnrs,
            schedules: snap.schedules,
          });
          if (lockState.locked && actor.role === "trainee") {
            return fail(lockState.reason || "Quiz ini masih terkunci.");
          }
        }
        const pkgLimit = pkg.attemptLimit || 0;
        if (pkgLimit > 0) {
          const priorCount = snap.assessmentSubmissions.filter(
            (s) =>
              s.enrollmentId === enr.id &&
              s.moduleId === moduleId &&
              !s.isExam &&
              s.quizPackageId === pkg.id
          ).length;
          if (priorCount >= pkgLimit) {
            return fail(`Batas percobaan (${pkgLimit}x) untuk "${pkg.title}" telah habis.`);
          }
        }
      }

      const existingActive = (snap.quizAttemptSessions || []).find(
        (a) =>
          a.enrollmentId === enrollmentId &&
          a.moduleId === moduleId &&
          a.isExam === isExam &&
          (isExam
            ? a.examMaterialId === examMaterialId
            : a.quizPackageId === quizPackageId) &&
          a.status === "active" &&
          Date.parse(a.expiresAt) > Date.now()
      );
      if (existingActive) {
        return { ok: true, data: existingActive, nextSnap: snap };
      }

      const pkg = quizPackageId
        ? snap.quizPackages.find((x) => x.id === quizPackageId)
        : undefined;
      const examMat = examMaterialId !== undefined
        ? modMats.find((m) => m.id === examMaterialId)
        : undefined;
      const rawMinutes = isExam
        ? examMat?.estimatedMinutes ?? pkg?.estimatedMinutes
        : pkg?.estimatedMinutes ?? examMat?.estimatedMinutes;
      const durationMinutes =
        rawMinutes === 0
          ? 1440
          : Math.max(5, Math.min(240, Number(rawMinutes ?? 30)));
      const started = new Date();
      const expires = new Date(started.getTime() + (durationMinutes * 60 + 20) * 1000);
      const session: QuizAttemptSession = {
        id: `att-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
        enrollmentId,
        traineeId: enr.traineeId,
        moduleId,
        quizPackageId,
        examMaterialId,
        isExam,
        startedAt: started.toISOString(),
        expiresAt: expires.toISOString(),
        status: "active",
      };

      const nextSnap: LMSStoreSnapshot = {
        ...snap,
        quizAttemptSessions: [...(snap.quizAttemptSessions || []), session].slice(-2000),
      };
      return { ok: true, data: session, nextSnap };
    }

    case "SUBMIT_QUIZ_ATTEMPT": {
      if (
        !hasPermission(actor.role, "submit_assessment_as_trainee") &&
        !hasPermission(actor.role, "preview_trainee_portal")
      ) {
        return fail("Izin mengirim jawaban evaluasi ditolak.");
      }
      const enrollmentId = Number(p.enrollmentId);
      const moduleId = Number(p.moduleId);
      const quizPackageId = p.quizPackageId ? String(p.quizPackageId) : undefined;
      const category = p.category as QuizCategory;
      const attemptSessionId = p.attemptSessionId ? String(p.attemptSessionId) : undefined;

      const enr = snap.enrollments.find((e) => e.id === enrollmentId);
      if (!enr) return fail("Enrollment peserta tidak ditemukan.");
      if (!canMutateEnrollmentAsStaffOrOwner(actor, enr)) {
        return fail("Akses enrollment ditolak.");
      }
      if (enr.status === "Cancelled" || enr.status === "Suspended") {
        return fail(`Enrollment berstatus ${enr.status} tidak menerima pengumpulan evaluasi.`);
      }
      if (enr.moduleId !== moduleId) {
        return fail("Modul evaluasi tidak cocok dengan enrollment.");
      }
      if (!QUIZ_CATEGORIES.includes(category)) {
        return fail("Kategori evaluasi tidak valid.");
      }

      const mod = snap.modules.find((m) => m.id === moduleId);
      const modMats = snap.materials.filter((m) => m.moduleId === moduleId);
      const pkg = quizPackageId
        ? snap.quizPackages.find((x) => x.id === quizPackageId)
        : snap.quizPackages.find(
          (x) =>
            (x.moduleId === moduleId || x.linkedModuleIds?.includes(moduleId)) &&
            x.category === category
        );

      const traineeEnrs = snap.enrollments.filter((e) => e.traineeId === enr.traineeId);
      if (actor.role === "trainee" && (!mod || resolveModuleApprovalStatus(mod) !== "Approved")) {
        return fail("Modul ini belum disetujui Head Admin.");
      }

      const linkedMat = modMats.find(
        (m) =>
          m.contentType === "Quiz" &&
          !m.isExam &&
          ((pkg && String(m.quizId || "") === pkg.id) ||
            (pkg && m.materialTitle.trim().toLowerCase() === pkg.title.trim().toLowerCase()))
      );
      if (linkedMat) {
        const lockState = evaluateMaterialLockState({
          material: linkedMat,
          module: mod,
          moduleMaterials: modMats,
          completedMaterialIds: enr.completedMaterialIds || [],
          enrollmentId: enr.id,
          enrollment: enr,
          submissions: snap.assessmentSubmissions.filter((s) => s.enrollmentId === enr.id),
          quizPackages: snap.quizPackages,
          learningAssignments: snap.learningAssignments || [],
          allEnrollments: traineeEnrs,
          schedules: snap.schedules,
        });
        if (lockState.locked && actor.role === "trainee") {
          return fail(lockState.reason || "Evaluasi ini masih terkunci.");
        }
      }

      // Attempt session & expiration check
      if (actor.role === "trainee" && !attemptSessionId) {
        return fail("Sesi pengerjaan quiz server wajib dimulai sebelum mengirim jawaban.");
      }
      let nextAttemptSessions = snap.quizAttemptSessions || [];
      let durationSeconds = p.durationSeconds !== undefined ? Math.max(0, Number(p.durationSeconds)) : undefined;
      if (attemptSessionId) {
        const sess = nextAttemptSessions.find((s) => s.id === attemptSessionId);
        if (
          !sess ||
          sess.enrollmentId !== enrollmentId ||
          sess.moduleId !== moduleId ||
          sess.isExam ||
          (pkg && sess.quizPackageId !== pkg.id)
        ) {
          return fail("Sesi pengerjaan tidak valid.");
        }
        if (sess.status === "submitted") {
          return fail("Sesi pengerjaan ini sudah pernah dikirim.");
        }
        const nowMs = Date.now();
        const expiresMs = Date.parse(sess.expiresAt);
        const graceMs = p.autoSubmittedOnTimeout ? 120_000 : 60_000;
        if (Number.isFinite(expiresMs) && nowMs > expiresMs + graceMs) {
          nextAttemptSessions = nextAttemptSessions.map((s) =>
            s.id === attemptSessionId ? { ...s, status: "expired" } : s
          );
          return fail("Waktu pengerjaan quiz telah habis (expired).");
        }
        if (durationSeconds === undefined) {
          const startedMs = Date.parse(sess.startedAt);
          if (Number.isFinite(startedMs)) {
            durationSeconds = Math.max(1, Math.round((nowMs - startedMs) / 1000));
          }
        }
        nextAttemptSessions = nextAttemptSessions.map((s) =>
          s.id === attemptSessionId
            ? { ...s, status: "submitted", submittedAt: new Date().toISOString() }
            : s
        );
      }

      // Attempt limit enforcement
      const priorSubs = snap.assessmentSubmissions.filter(
        (s) =>
          s.enrollmentId === enr.id &&
          s.moduleId === moduleId &&
          !s.isExam &&
          (pkg ? s.quizPackageId === pkg.id : s.category === category)
      );
      if (pkg?.attemptLimit && pkg.attemptLimit > 0 && priorSubs.length >= pkg.attemptLimit) {
        return fail(
          `Batas percobaan (${pkg.attemptLimit}x) untuk paket "${pkg.title}" telah habis.`
        );
      }

      const modeCfg = snap.moduleWeightModes[moduleId];
      let finalScore = 0;
      let reviewStatus: AssessmentSubmissionRecord["reviewStatus"] = "auto";
      let suggestedScore: number | undefined;
      let answers: AssessmentSubmissionAnswerItem[] | undefined;
      let detailSummary = "";
      let weightingMode: "manual" | "auto" = "auto";
      let nextEssayAnswer = enr.essayAnswerText;
      let nextTaskUrl = enr.taskSubmissionUrl;

      if (category === "Pilihan Ganda") {
        const isManual = modeCfg?.quizMode === "manual";
        weightingMode = isManual ? "manual" : "auto";
        const pkgQuestions = snap.mcQuestions.filter((q) =>
          pkg ? q.quizPackageId === pkg.id || (!q.quizPackageId && q.moduleId === moduleId) : q.moduleId === moduleId
        );
        const rawAnswers = (p.mcAnswers || {}) as Record<string, unknown>;
        const selectedAnswers: Record<number, number> = {};
        for (const [qid, idx] of Object.entries(rawAnswers)) {
          selectedAnswers[Number(qid)] = Number(idx);
        }
        const evalMc = evaluateMcSubmission({
          questions: pkgQuestions,
          selectedAnswers,
          isManualWeight: isManual,
        });
        finalScore = evalMc.score;
        answers = evalMc.answers;
        const correctCnt = answers.filter((a) => a.isCorrect).length;
        detailSummary = `Server Verified PG: ${correctCnt}/${pkgQuestions.length} benar`;
      } else if (category === "Teka Teki Silang") {
        const isManual = modeCfg?.ttsMode === "manual";
        weightingMode = isManual ? "manual" : "auto";
        const clues = snap.crosswordClues.filter((c) =>
          pkg ? c.quizPackageId === pkg.id || (!c.quizPackageId && c.moduleId === moduleId) : c.moduleId === moduleId
        );
        const gridRaw = (p.gridAnswers || {}) as Record<string, unknown>;
        const gridAnswers: Record<string, string> = {};
        for (const [cellKey, ch] of Object.entries(gridRaw)) {
          gridAnswers[cellKey] = String(ch || "").slice(0, 1);
        }
        const evalTts = evaluateCrosswordSubmission({
          clues,
          gridAnswers,
          isManualWeight: isManual,
        });
        finalScore = evalTts.score;
        answers = evalTts.answers;
        detailSummary = `Server Verified TTS: ${evalTts.correctCluesCount}/${clues.length} kata tepat`;
      } else if (category === "Games") {
        const actType = pkg?.activityType || pkg?.gamesConfig?.activityType || "sop_ordering";
        if (actType !== "sop_ordering") {
          const cfg = pkg?.gamesConfig;
          if (actType === "scenario_case" || actType === "problem_solving") {
            const summaryText = sanitizePlainText(p.customActivitySummary ?? p.essayText, 4000);
            if (summaryText.length < 15) {
              return fail("Tuliskan analisis penyelesaian minimal 15 karakter.");
            }
            reviewStatus = "pending_review";
            suggestedScore = 80;
            finalScore = 0;
            nextEssayAnswer = summaryText;
            detailSummary = `Aktivitas ${actType.replace(/_/g, " ")} dikirim — menunggu penilaian rubrik Trainer`;
            answers = [
              {
                itemNumber: 1,
                label: pkg?.title || "Scenario / Problem Solving",
                userAnswer: summaryText,
                isCorrect: false,
              },
            ];
          } else if (actType === "drag_drop") {
            const bucketItems = cfg?.bucketItems || [];
            if (bucketItems.length === 0) {
              return fail("Aktivitas Drag & Drop belum memiliki daftar item.");
            }
            const userBuckets = (p.customActivityBuckets || {}) as Record<string, unknown>;
            let correctCount = 0;
            answers = bucketItems.map((it, idx) => {
              const chosen = String(userBuckets[it.id] || "").trim();
              const isOk = chosen.toLowerCase() === it.category.trim().toLowerCase();
              if (isOk) correctCount += 1;
              return {
                itemNumber: idx + 1,
                label: it.label,
                userAnswer: chosen || "-",
                correctAnswer: it.category,
                isCorrect: isOk,
              };
            });
            finalScore = Number(((correctCount / bucketItems.length) * 100).toFixed(1));
            detailSummary = `Server Verified Drag & Drop: ${correctCount}/${bucketItems.length} item tepat`;
          } else {
            // matching, quiz_challenge, memory
            const pairs = cfg?.pairs || [];
            if (pairs.length === 0) {
              return fail("Aktivitas belum memiliki pasangan konsep.");
            }
            const userPairs = (p.customActivityPairs || {}) as Record<string, unknown>;
            let correctCount = 0;
            answers = pairs.map((pr, idx) => {
              const chosen = String(userPairs[pr.id] || "").trim();
              const isOk =
                actType === "memory"
                  ? chosen === "__matched__" || chosen.toLowerCase() === pr.right.trim().toLowerCase()
                  : chosen.toLowerCase() === pr.right.trim().toLowerCase();
              if (isOk) correctCount += 1;
              return {
                itemNumber: idx + 1,
                label: pr.left,
                userAnswer: chosen || "-",
                correctAnswer: pr.right,
                isCorrect: isOk,
              };
            });
            finalScore = Number(((correctCount / pairs.length) * 100).toFixed(1));
            detailSummary = `Server Verified ${actType.replace(/_/g, " ")}: ${correctCount}/${pairs.length} tepat`;
          }
        } else {
          const isManual = modeCfg?.gamesMode === "manual";
          weightingMode = isManual ? "manual" : "auto";
          const game = snap.sopGames.find((g) =>
            pkg ? g.quizPackageId === pkg.id : g.moduleId === moduleId
          ) || snap.sopGames.find((g) => g.moduleId === moduleId);
          if (!game || game.orderedSteps.length === 0) {
            return fail("Tantangan SOP Games belum memiliki langkah evaluasi.");
          }
          const submittedSteps = Array.isArray(p.sopOrderedSteps)
            ? p.sopOrderedSteps.map((s) => String(s || ""))
            : [];
          const evalSop = evaluateSopStepsSubmission({
            game,
            submittedSteps,
            isManualWeight: isManual,
          });
          finalScore = evalSop.score;
          answers = evalSop.answers;
          detailSummary = `Server Verified SOP Games: ${evalSop.exactCount}/${game.orderedSteps.length} urutan presisi`;
        }
      } else if (category === "Esay") {
        const essayText = sanitizePlainText(p.essayText, 4000);
        if (essayText.length < 5) {
          return fail("Jawaban esai minimal 5 karakter wajib diisi.");
        }
        const prompts = snap.essayPrompts.filter((e) =>
          pkg ? e.quizPackageId === pkg.id || (!e.quizPackageId && e.moduleId === moduleId) : e.moduleId === moduleId
        );
        const promptObj = prompts[0];
        const keywords = promptObj?.rubricKeywords || [];
        const lowerText = essayText.toLowerCase();
        const matchedKeywords = keywords.filter((kw) =>
          lowerText.includes(kw.toLowerCase())
        );
        const rubricEstimate =
          keywords.length > 0
            ? Math.round(50 + (matchedKeywords.length / keywords.length) * 50)
            : 75;
        reviewStatus = "pending_review";
        suggestedScore = rubricEstimate;
        finalScore = 0; // Authoritative: zero until Trainer manually reviews
        nextEssayAnswer = essayText;
        detailSummary = `Esai dikirim (${essayText.length} karakter) — menunggu penilaian Trainer`;
        answers = [
          {
            itemNumber: 1,
            label: promptObj?.title || pkg?.title || "Jawaban Esai",
            userAnswer: essayText,
            isCorrect: false,
          },
        ];
      } else if (category === "Tugas") {
        const rawUrl = String(p.taskUrl || "").trim();
        const taskNotes = sanitizePlainText(p.taskNotes, 2000);
        let validatedUrl = "";
        if (rawUrl) {
          const urlRes = validateSafeUrl(rawUrl);
          if (!urlRes.ok) return fail(urlRes.error || "URL bukti tugas tidak valid.");
          validatedUrl = urlRes.data!;
        }
        if (!validatedUrl && !taskNotes) {
          return fail("Lampirkan tautan bukti tugas atau catatan ringkasan pengerjaan.");
        }
        const tasks = snap.caseTasks.filter((t) =>
          pkg ? t.quizPackageId === pkg.id || (!t.quizPackageId && t.moduleId === moduleId) : t.moduleId === moduleId
        );
        reviewStatus = "pending_review";
        suggestedScore = 80;
        finalScore = 0; // Authoritative: zero until Trainer manually reviews
        if (validatedUrl) nextTaskUrl = validatedUrl;
        detailSummary = `Tugas dikirim (${validatedUrl || "Laporan teks"}) — menunggu verifikasi Trainer`;
        answers = [
          {
            itemNumber: 1,
            label: tasks[0]?.title || pkg?.title || "Tugas & Studi Kasus",
            userAnswer: [validatedUrl, taskNotes].filter(Boolean).join(" — "),
            isCorrect: false,
          },
        ];
      }

      const prevLatest = findLatestSubmissionForParticipant(snap.assessmentSubmissions, {
        category,
        moduleId,
        quizPackageId: pkg?.id || quizPackageId,
        enrollmentId: enr.id,
        isExam: false,
      });
      const placementName =
        snap.placements.find((pl) => pl.id === enr.placementId)?.placementName ||
        "Operasional";
      const nextSubId =
        snap.assessmentSubmissions.reduce((mx, s) => Math.max(mx, s.id), 0) + 1;
      const attemptNumber = priorSubs.length + 1;
      const isRemedial = Boolean(p.isRemedial) || attemptNumber > 1;
      const remedialNumber = isRemedial
        ? priorSubs.filter((s) => s.isRemedial).length + 1
        : undefined;

      const subRecord: AssessmentSubmissionRecord = {
        id: nextSubId,
        moduleId,
        quizPackageId: pkg?.id || quizPackageId,
        category,
        enrollmentId: enr.id,
        participantName: enr.fullName,
        participantUnit: placementName,
        score: finalScore,
        rawScore: finalScore,
        weightingMode,
        detailSummary,
        durationSeconds,
        submittedAt: formatDateTimeNow(),
        answers,
        entrySource: "form",
        reviewStatus,
        suggestedScore,
        isExam: false,
        isRemedial,
        remedialNumber,
        attemptNumber,
        scoreBefore: prevLatest?.score ?? enr.quizScores[category],
        scoreAfter: finalScore,
        previousSubmissionId: prevLatest?.id,
      };

      const pkgKkm = pkg?.passingGrade ?? mod?.passingGrade ?? 75;
      let nextCompletedIds = [...(enr.completedMaterialIds || [])];
      if (
        linkedMat &&
        reviewStatus === "auto" &&
        finalScore >= pkgKkm &&
        !nextCompletedIds.includes(linkedMat.id)
      ) {
        nextCompletedIds.push(linkedMat.id);
      }

      const nextStatus: EnrollmentStatus =
        enr.status === "Pending" ? "On Progress" : enr.status;

      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        quizAttemptSessions: nextAttemptSessions,
        assessmentSubmissions: [subRecord, ...snap.assessmentSubmissions],
        enrollments: snap.enrollments.map((e) =>
          e.id === enr.id
            ? {
              ...e,
              status: nextStatus,
              completedMaterialIds: nextCompletedIds,
              essayAnswerText: nextEssayAnswer,
              taskSubmissionUrl: nextTaskUrl,
            }
            : e
        ),
      };

      const targetEnr = nextSnap.enrollments.find((e) => e.id === enr.id)!;
      const reconciled = reconcileSingleEnrollmentInSnapshot({
        enrollment: targetEnr,
        snap: nextSnap,
        actor,
        allocateCertSeq,
      });

      nextSnap = {
        ...nextSnap,
        enrollments: nextSnap.enrollments.map((e) =>
          e.id === enr.id ? reconciled.enrollment : e
        ),
      };
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(
          nextSnap,
          "SUBMIT_QUIZ_ATTEMPT",
          "assessment_submissions",
          { scoreBefore: subRecord.scoreBefore },
          {
            id: subRecord.id,
            enrollmentId: enr.id,
            category,
            score: finalScore,
            reviewStatus,
          },
          String(subRecord.id)
        ),
      };

      return {
        ok: true,
        data: {
          submission: subRecord,
          passingGrade: pkgKkm,
          passed: reviewStatus === "auto" && finalScore >= pkgKkm,
          newlyIssuedCert: reconciled.newlyIssuedCert,
        },
        nextSnap,
      };
    }

    case "SUBMIT_EXAM_ATTEMPT": {
      if (
        !hasPermission(actor.role, "submit_assessment_as_trainee") &&
        !hasPermission(actor.role, "preview_trainee_portal")
      ) {
        return fail("Izin mengirim Ujian Akhir ditolak.");
      }
      const enrollmentId = Number(p.enrollmentId);
      const moduleId = Number(p.moduleId);
      const examMaterialId = Number(p.examMaterialId);
      const attemptSessionId = p.attemptSessionId ? String(p.attemptSessionId) : undefined;

      const enr = snap.enrollments.find((e) => e.id === enrollmentId);
      if (!enr) return fail("Enrollment peserta tidak ditemukan.");
      if (!canMutateEnrollmentAsStaffOrOwner(actor, enr)) {
        return fail("Akses enrollment ditolak.");
      }
      if (enr.status === "Cancelled" || enr.status === "Suspended") {
        return fail(`Enrollment berstatus ${enr.status}.`);
      }
      if (enr.moduleId !== moduleId) {
        return fail("Enrollment peserta tidak terdaftar pada modul ujian ini.");
      }

      const mod = snap.modules.find((m) => m.id === moduleId);
      const modMats = snap.materials.filter((m) => m.moduleId === moduleId);
      const examMat = modMats.find(
        (m) => m.id === examMaterialId && (m.contentType === "Exam" || Boolean(m.isExam))
      );
      if (!examMat) return fail("Materi Ujian Akhir tidak ditemukan.");

      const lockState = evaluateMaterialLockState({
        material: examMat,
        module: mod,
        moduleMaterials: modMats,
        completedMaterialIds: enr.completedMaterialIds || [],
        enrollmentId: enr.id,
        enrollment: enr,
        submissions: snap.assessmentSubmissions.filter((s) => s.enrollmentId === enr.id),
        quizPackages: snap.quizPackages,
        learningAssignments: snap.learningAssignments || [],
        allEnrollments: snap.enrollments.filter((e) => e.traineeId === enr.traineeId),
        schedules: snap.schedules,
      });
      if (lockState.locked && actor.role === "trainee") {
        return fail(lockState.reason || "Ujian Akhir masih terkunci.");
      }

      if (actor.role === "trainee" && !attemptSessionId) {
        return fail("Sesi Ujian Akhir server wajib dimulai sebelum mengirim jawaban.");
      }

      let nextAttemptSessions = snap.quizAttemptSessions || [];
      let durationSeconds = p.durationSeconds !== undefined ? Math.max(0, Number(p.durationSeconds)) : undefined;
      if (attemptSessionId) {
        const sess = nextAttemptSessions.find((s) => s.id === attemptSessionId);
        if (
          !sess ||
          sess.enrollmentId !== enrollmentId ||
          sess.moduleId !== moduleId ||
          !sess.isExam ||
          sess.examMaterialId !== examMaterialId
        ) {
          return fail("Sesi ujian tidak valid.");
        }
        if (sess.status === "submitted") {
          return fail("Sesi ujian ini sudah disubmit sebelumnya.");
        }
        const nowMs = Date.now();
        const expiresMs = Date.parse(sess.expiresAt);
        const graceMs = p.autoSubmittedOnTimeout ? 120_000 : 60_000;
        if (Number.isFinite(expiresMs) && nowMs > expiresMs + graceMs) {
          return fail("Waktu pengerjaan Ujian Akhir telah habis.");
        }
        if (durationSeconds === undefined) {
          const startedMs = Date.parse(sess.startedAt);
          if (Number.isFinite(startedMs)) {
            durationSeconds = Math.max(1, Math.round((nowMs - startedMs) / 1000));
          }
        }
        nextAttemptSessions = nextAttemptSessions.map((s) =>
          s.id === attemptSessionId
            ? { ...s, status: "submitted", submittedAt: new Date().toISOString() }
            : s
        );
      }

      const linkedExamPkg = examMat.quizId
        ? snap.quizPackages.find((x) => x.id === String(examMat.quizId))
        : undefined;
      const examLimit = linkedExamPkg?.attemptLimit || 0;
      const priorExamSubs = snap.assessmentSubmissions.filter(
        (s) =>
          s.enrollmentId === enr.id &&
          s.moduleId === moduleId &&
          Boolean(s.isExam) &&
          (s.examMaterialId === examMaterialId || !s.examMaterialId)
      );
      if (examLimit > 0 && priorExamSubs.length >= examLimit) {
        return fail(`Batas percobaan ujian (${examLimit}x) telah habis.`);
      }

      const linkedPkgId = examMat.quizId ? String(examMat.quizId) : "";
      let questions = snap.mcQuestions.filter(
        (q) =>
          (linkedPkgId && q.quizPackageId === linkedPkgId) ||
          (q.moduleId === moduleId && !q.quizPackageId)
      );
      if (questions.length === 0) {
        const anyModMc = snap.mcQuestions.filter((q) => q.moduleId === moduleId);
        questions = anyModMc;
      }
      if (questions.length === 0) {
        return fail("Belum ada soal ujian di database Supabase untuk modul/paket ini.");
      }

      const rawAnswers = (p.mcAnswers || {}) as Record<string, unknown>;
      const selectedAnswers: Record<number, number> = {};
      for (const [qid, idx] of Object.entries(rawAnswers)) {
        selectedAnswers[Number(qid)] = Number(idx);
      }

      const evalRes = evaluateMcSubmission({
        questions,
        selectedAnswers,
        isManualWeight: true,
      });
      const examKkm = resolveExamPassingGrade(examMat, mod?.passingGrade);
      const passedNow = evalRes.score >= examKkm;

      const bestExamScore = Math.max(enr.finalExamScore ?? -1, evalRes.score);
      const bestExamPassed = Boolean(enr.finalExamPassed) || passedNow;
      const nextCompletedIds =
        passedNow && !(enr.completedMaterialIds || []).includes(examMat.id)
          ? [...(enr.completedMaterialIds || []), examMat.id]
          : [...(enr.completedMaterialIds || [])];

      const placementName =
        snap.placements.find((pl) => pl.id === enr.placementId)?.placementName ||
        "Operasional";
      const nextSubId =
        snap.assessmentSubmissions.reduce((mx, s) => Math.max(mx, s.id), 0) + 1;
      const subRecord: AssessmentSubmissionRecord = {
        id: nextSubId,
        moduleId,
        quizPackageId: linkedPkgId || `exam-${examMat.id}`,
        category: "Pilihan Ganda",
        enrollmentId: enr.id,
        participantName: enr.fullName,
        participantUnit: placementName,
        score: evalRes.score,
        rawScore: evalRes.score,
        weightingMode: "manual",
        detailSummary: `Ujian Akhir "${examMat.materialTitle}": ${evalRes.answers.filter((a) => a.isCorrect).length}/${questions.length} benar (KKM ${examKkm})`,
        durationSeconds,
        submittedAt: formatDateTimeNow(),
        answers: evalRes.answers,
        entrySource: "form",
        reviewStatus: "auto",
        isExam: true,
        examMaterialId: examMat.id,
        isRemedial: priorExamSubs.length > 0,
        attemptNumber: priorExamSubs.length + 1,
        scoreBefore: enr.finalExamScore,
        scoreAfter: bestExamScore,
      };

      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        quizAttemptSessions: nextAttemptSessions,
        assessmentSubmissions: [subRecord, ...snap.assessmentSubmissions],
        enrollments: snap.enrollments.map((e) =>
          e.id === enr.id
            ? {
              ...e,
              status: e.status === "Pending" ? "On Progress" : e.status,
              finalExamScore: bestExamScore,
              finalExamPassed: bestExamPassed,
              finalExamTitle: examMat.materialTitle,
              completedMaterialIds: nextCompletedIds,
            }
            : e
        ),
      };

      const targetEnr = nextSnap.enrollments.find((e) => e.id === enr.id)!;
      const reconciled = reconcileSingleEnrollmentInSnapshot({
        enrollment: targetEnr,
        snap: nextSnap,
        actor,
        allocateCertSeq,
      });

      nextSnap = {
        ...nextSnap,
        enrollments: nextSnap.enrollments.map((e) =>
          e.id === enr.id ? reconciled.enrollment : e
        ),
      };
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(
          nextSnap,
          "SUBMIT_EXAM_ATTEMPT",
          "assessment_submissions",
          { prevScore: enr.finalExamScore },
          {
            id: subRecord.id,
            enrollmentId: enr.id,
            examMaterialId,
            score: evalRes.score,
            bestExamScore,
            passedNow,
          },
          String(subRecord.id)
        ),
      };

      return {
        ok: true,
        data: {
          submission: subRecord,
          score: evalRes.score,
          bestExamScore,
          passingGrade: examKkm,
          passed: passedNow,
          newlyIssuedCert: reconciled.newlyIssuedCert,
        },
        nextSnap,
      };
    }

    case "RECORD_SUBMISSION": {
      if (
        !hasPermission(actor.role, "grade_manual") &&
        !hasPermission(actor.role, "manage_quiz")
      ) {
        return fail("Anda tidak memiliki izin mencatat nilai evaluasi manual.");
      }
      const sub = (p.submission || p) as Partial<AssessmentSubmissionRecord>;
      const rawModuleId = Number(sub.moduleId ?? 0);
      const moduleId = Number.isInteger(rawModuleId) && rawModuleId > 0 ? rawModuleId : 0;
      const quizPkg = sub.quizPackageId
        ? snap.quizPackages.find((x) => x.id === String(sub.quizPackageId))
        : undefined;
      const enrollmentId = sub.enrollmentId !== undefined ? Number(sub.enrollmentId) : undefined;
      const category = sub.category as QuizCategory;
      if (!Number.isInteger(rawModuleId) || rawModuleId < 0 || !QUIZ_CATEGORIES.includes(category)) {
        return fail("Data modul atau kategori penilaian tidak valid.");
      }
      const mod = moduleId > 0 ? snap.modules.find((m) => m.id === moduleId) : undefined;
      if (moduleId > 0 && !mod) return fail("Modul tidak ditemukan.");
      const targetEnr =
        enrollmentId !== undefined
          ? snap.enrollments.find((e) => e.id === enrollmentId)
          : undefined;
      if (enrollmentId !== undefined && !targetEnr) {
        return fail("Enrollment peserta tidak ditemukan.");
      }
      if (targetEnr && moduleId === 0) {
        return fail("Enrollment tidak dapat dikaitkan pada kuis mandiri tanpa modul.");
      }
      if (targetEnr && targetEnr.moduleId !== moduleId) {
        return fail("Enrollment tidak sesuai dengan modul evaluasi.");
      }
      const allowedStandalone = moduleId === 0 && !quizPkg && hasPermission(actor.role, "manage_quiz");
      if (!allowedStandalone && !canGradeModuleOrEnrollment(actor, snap, mod, targetEnr, quizPkg)) {
        return fail("Trainer hanya dapat mencatat nilai untuk paket evaluasi, modul, atau peserta binaan sendiri.");
      }
      const parsedScore = toBoundedScore(sub.score ?? 0);
      if (parsedScore === null) {
        return fail("Nilai skor harus berupa angka 0-100 yang valid.");
      }
      const score = parsedScore;
      const nextId = snap.assessmentSubmissions.reduce((mx, s) => Math.max(mx, s.id), 0) + 1;
      const entry: AssessmentSubmissionRecord = {
        id: nextId,
        moduleId,
        quizPackageId: sub.quizPackageId ? String(sub.quizPackageId) : undefined,
        category,
        enrollmentId,
        participantName: sanitizePlainText(sub.participantName || targetEnr?.fullName || "Peserta", 120),
        participantUnit: sanitizePlainText(sub.participantUnit || "Operasional", 120),
        score,
        rawScore: sub.rawScore !== undefined && Number.isFinite(Number(sub.rawScore)) ? Number(sub.rawScore) : score,
        weightingMode: sub.weightingMode === "manual" ? "manual" : "auto",
        detailSummary: sanitizePlainText(sub.detailSummary || "Input nilai instruktur", 300),
        durationSeconds: sub.durationSeconds ? Number(sub.durationSeconds) : undefined,
        submittedAt: formatDateTimeNow(),
        answers: Array.isArray(sub.answers) ? sub.answers : undefined,
        entrySource: "manual_trainer",
        reviewStatus: "graded",
        gradedBy: actor.id,
        gradedByName: actor.fullName,
        gradedAt: formatDateTimeNow(),
        isExam: Boolean(sub.isExam),
        examMaterialId: sub.examMaterialId ? Number(sub.examMaterialId) : undefined,
        isRemedial: Boolean(sub.isRemedial),
        remedialNumber: sub.remedialNumber ? Number(sub.remedialNumber) : undefined,
        attemptNumber: sub.attemptNumber ? Number(sub.attemptNumber) : 1,
        trainerNote: sub.trainerNote ? sanitizePlainText(sub.trainerNote, 500) : undefined,
      };

      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        assessmentSubmissions: [entry, ...snap.assessmentSubmissions],
      };

      if (enrollmentId !== undefined && targetEnr && mod) {
        const examMat = entry.isExam
          ? snap.materials.find(
              (m) =>
                m.moduleId === moduleId &&
                (entry.examMaterialId ? m.id === entry.examMaterialId : m.contentType === "Exam" || Boolean(m.isExam))
            )
          : undefined;
        const examKkm = resolveExamPassingGrade(examMat, mod.passingGrade);
        const nextCompletedIds = appendCompletedQuizMaterialIds({
          snap: nextSnap,
          enrollment: targetEnr,
          moduleId,
          category,
          score,
          quizPackageId: entry.quizPackageId,
          isExam: entry.isExam,
          examMaterialId: entry.examMaterialId,
        });
        const patchedEnr: UserTrainingEnrollment = entry.isExam
          ? {
            ...targetEnr,
            completedMaterialIds: nextCompletedIds,
            finalExamScore: Math.max(targetEnr.finalExamScore ?? 0, score),
            finalExamPassed:
              Boolean(targetEnr.finalExamPassed) || score >= examKkm,
          }
          : {
            ...targetEnr,
            completedMaterialIds: nextCompletedIds,
          };
        const reconciled = reconcileSingleEnrollmentInSnapshot({
          enrollment: patchedEnr,
          snap: nextSnap,
          actor,
          allocateCertSeq,
        });
        nextSnap = {
          ...nextSnap,
          enrollments: nextSnap.enrollments.map((e) =>
            e.id === enrollmentId ? reconciled.enrollment : e
          ),
        };
      }

      nextSnap = {
        ...nextSnap,
        auditLogs: audit(nextSnap, "RECORD_SUBMISSION", "assessment_submissions", {}, entry as unknown as Record<string, unknown>, String(nextId)),
      };
      return { ok: true, data: entry, nextSnap };
    }

    case "UPDATE_SUBMISSION_SCORE": {
      if (!hasPermission(actor.role, "grade_manual")) {
        return fail("Hanya Trainer/Admin berwenang yang dapat mengubah nilai submission.");
      }
      const submissionId = Number(p.submissionId);
      const target = snap.assessmentSubmissions.find((s) => s.id === submissionId);
      if (!target) return fail("Riwayat pengumpulan tidak ditemukan.");
      const mod = target.moduleId > 0 ? snap.modules.find((m) => m.id === target.moduleId) : undefined;
      const targetPkg = target.quizPackageId
        ? snap.quizPackages.find((x) => x.id === target.quizPackageId)
        : undefined;
      const linkedEnr =
        target.enrollmentId !== undefined
          ? snap.enrollments.find((e) => e.id === target.enrollmentId)
          : undefined;
      if (!canGradeModuleOrEnrollment(actor, snap, mod, linkedEnr, targetPkg)) {
        return fail("Trainer hanya dapat mengoreksi submission paket evaluasi, modul, atau peserta binaan sendiri.");
      }
      const parsedNewScore = toBoundedScore(p.newScore);
      if (parsedNewScore === null) {
        return fail("Skor baru harus berupa angka 0-100 yang valid.");
      }
      const newScore = parsedNewScore;
      const trainerNote = p.trainerNote !== undefined ? sanitizePlainText(p.trainerNote, 600) : target.trainerNote;
      const nowStr = formatDateTimeNow();

      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        assessmentSubmissions: snap.assessmentSubmissions.map((s) =>
          s.id === submissionId
            ? {
              ...s,
              scoreBefore: s.score,
              score: newScore,
              scoreAfter: newScore,
              reviewStatus: "graded",
              gradedBy: actor.id,
              gradedByName: actor.fullName,
              gradedAt: nowStr,
              trainerNote,
            }
            : s
        ),
      };

      if (target.enrollmentId !== undefined) {
        const enr = nextSnap.enrollments.find((e) => e.id === target.enrollmentId);
        if (enr) {
          const nextCompletedIds = appendCompletedQuizMaterialIds({
            snap: nextSnap,
            enrollment: enr,
            moduleId: target.moduleId,
            category: target.category,
            score: newScore,
            quizPackageId: target.quizPackageId,
            isExam: target.isExam,
            examMaterialId: target.examMaterialId,
          });
          let updatedEnr: UserTrainingEnrollment = {
            ...enr,
            completedMaterialIds: nextCompletedIds,
          };
          if (trainerNote) updatedEnr.trainerFeedback = trainerNote;
          if (target.isExam) {
            const examSubs = nextSnap.assessmentSubmissions.filter(
              (s) => s.enrollmentId === enr.id && s.moduleId === target.moduleId && Boolean(s.isExam)
            );
            const bestExam = examSubs.reduce((mx, s) => Math.max(mx, s.score), 0);
            const examMat = nextSnap.materials.find(
              (m) =>
                m.moduleId === target.moduleId &&
                (target.examMaterialId
                  ? m.id === target.examMaterialId
                  : m.contentType === "Exam" || Boolean(m.isExam))
            );
            const kkm = resolveExamPassingGrade(examMat, mod?.passingGrade);
            updatedEnr.finalExamScore = bestExam;
            updatedEnr.finalExamPassed = bestExam >= kkm;
          }
          const reconciled = reconcileSingleEnrollmentInSnapshot({
            enrollment: updatedEnr,
            snap: nextSnap,
            actor,
            allocateCertSeq,
          });
          nextSnap = {
            ...nextSnap,
            enrollments: nextSnap.enrollments.map((e) =>
              e.id === enr.id ? reconciled.enrollment : e
            ),
          };
        }
      }

      nextSnap = {
        ...nextSnap,
        auditLogs: audit(
          nextSnap,
          "UPDATE_SUBMISSION_SCORE",
          "assessment_submissions",
          { score: target.score, reviewStatus: target.reviewStatus },
          { score: newScore, reviewStatus: "graded", trainerNote },
          String(submissionId)
        ),
      };
      return { ok: true, nextSnap };
    }

    case "DELETE_SUBMISSION": {
      if (
        !hasPermission(actor.role, "grade_manual") &&
        !hasPermission(actor.role, "manage_quiz")
      ) {
        return fail("Izin menghapus riwayat pengumpulan ditolak.");
      }
      const submissionId = Number(p.submissionId);
      const target = snap.assessmentSubmissions.find((s) => s.id === submissionId);
      if (!target) return fail("Riwayat pengumpulan tidak ditemukan.");
      const mod = target.moduleId > 0 ? snap.modules.find((m) => m.id === target.moduleId) : undefined;
      const targetPkg = target.quizPackageId
        ? snap.quizPackages.find((x) => x.id === target.quizPackageId)
        : undefined;
      const linkedEnr =
        target.enrollmentId !== undefined
          ? snap.enrollments.find((e) => e.id === target.enrollmentId)
          : undefined;
      if (!canGradeModuleOrEnrollment(actor, snap, mod, linkedEnr, targetPkg)) {
        return fail("Trainer hanya dapat menghapus submission paket evaluasi, modul, atau peserta binaan sendiri.");
      }

      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        assessmentSubmissions: snap.assessmentSubmissions.filter((s) => s.id !== submissionId),
      };

      if (target.enrollmentId !== undefined) {
        const enr = nextSnap.enrollments.find((e) => e.id === target.enrollmentId);
        if (enr) {
          const remainingCatSubs = nextSnap.assessmentSubmissions.filter(
            (s) =>
              s.enrollmentId === enr.id &&
              s.moduleId === target.moduleId &&
              s.category === target.category &&
              !s.isExam
          );
          const nextQuizScores = { ...enr.quizScores };
          if (!target.isExam && remainingCatSubs.length === 0) {
            nextQuizScores[target.category] = 0;
          }
          let patchedEnr: UserTrainingEnrollment = { ...enr, quizScores: nextQuizScores };
          if (target.isExam) {
            const remExams = nextSnap.assessmentSubmissions.filter(
              (s) => s.enrollmentId === enr.id && s.moduleId === target.moduleId && Boolean(s.isExam)
            );
            const best = remExams.length > 0 ? remExams.reduce((mx, s) => Math.max(mx, s.score), 0) : undefined;
            const examMat = nextSnap.materials.find(
              (m) =>
                m.moduleId === target.moduleId &&
                (target.examMaterialId
                  ? m.id === target.examMaterialId
                  : m.contentType === "Exam" || Boolean(m.isExam))
            );
            const kkm = resolveExamPassingGrade(examMat, mod?.passingGrade);
            patchedEnr = {
              ...patchedEnr,
              finalExamScore: best,
              finalExamPassed: best !== undefined ? best >= kkm : false,
            };
          }
          const reconciled = reconcileSingleEnrollmentInSnapshot({
            enrollment: patchedEnr,
            snap: nextSnap,
            actor,
            allocateCertSeq,
          });
          nextSnap = {
            ...nextSnap,
            enrollments: nextSnap.enrollments.map((e) =>
              e.id === enr.id ? reconciled.enrollment : e
            ),
          };
        }
      }

      nextSnap = {
        ...nextSnap,
        auditLogs: audit(nextSnap, "DELETE_SUBMISSION", "assessment_submissions", { id: submissionId, category: target.category, score: target.score }, {}, String(submissionId)),
      };
      return { ok: true, nextSnap, data: { deletedCount: 1, deletedSubmissions: [target] } };
    }

    case "DELETE_SUBMISSIONS_BULK": {
      if (
        !hasPermission(actor.role, "grade_manual") &&
        !hasPermission(actor.role, "manage_quiz")
      ) {
        return fail("Izin menghapus riwayat pengumpulan ditolak.");
      }
      const rawIds = Array.isArray(p.submissionIds) ? p.submissionIds : [];
      const ids = Array.from(
        new Set(
          rawIds
            .map((v) => Number(v))
            .filter((n) => Number.isInteger(n) && n > 0)
        )
      ).slice(0, 2000);
      if (ids.length === 0) return fail("Tidak ada data nilai yang dipilih untuk dihapus.");

      let workingSnap = snap;
      let deletedCount = 0;
      const deletedSubmissions: AssessmentSubmissionRecord[] = [];
      for (const id of ids) {
        const targetItem = workingSnap.assessmentSubmissions.find((s) => s.id === id);
        const single = handleOperationsAction({
          action: "DELETE_SUBMISSION",
          payload: { submissionId: id },
          snap: workingSnap,
          actor,
          allocateCertSeq,
        });
        if (!single || !single.ok) {
          return fail(
            single?.error ||
              `Gagal menghapus data nilai #${id}. Tidak ada data yang dihapus.`
          );
        }
        workingSnap = single.nextSnap || workingSnap;
        deletedCount += 1;
        if (targetItem) deletedSubmissions.push(targetItem);
      }
      return {
        ok: true,
        nextSnap: workingSnap,
        data: { deletedCount, deletedSubmissions },
      };
    }

    case "UPDATE_ENROLLMENT_QUIZ_SCORE": {
      if (
        !hasPermission(actor.role, "grade_manual") &&
        !hasPermission(actor.role, "simulate_transcript")
      ) {
        return fail("Izin memperbarui nilai kategori evaluasi ditolak.");
      }
      const enrollmentId = Number(p.enrollmentId);
      const category = p.category as QuizCategory;
      const score = Math.min(100, Math.max(0, Math.round(Number(p.score || 0))));
      const enr = snap.enrollments.find((e) => e.id === enrollmentId);
      if (!enr || !QUIZ_CATEGORIES.includes(category)) {
        return fail("Enrollment atau kategori tidak ditemukan.");
      }
      const mod = snap.modules.find((m) => m.id === enr.moduleId);
      if (!canGradeModuleOrEnrollment(actor, snap, mod, enr)) {
        return fail("Anda hanya dapat menilai peserta pada modul atau kelas yang Anda ampu.");
      }
      const oldScore = enr.quizScores[category];
      const patched: UserTrainingEnrollment = {
        ...enr,
        quizScores: { ...enr.quizScores, [category]: score },
      };
      const reconciled = reconcileSingleEnrollmentInSnapshot({
        enrollment: patched,
        snap,
        actor,
        allocateCertSeq,
      });
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        enrollments: snap.enrollments.map((e) =>
          e.id === enrollmentId ? reconciled.enrollment : e
        ),
      };
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(nextSnap, "UPDATE_QUIZ_SCORE", "user_enrollments", { category, score: oldScore }, { category, score }, String(enrollmentId)),
      };
      return { ok: true, nextSnap };
    }

    case "UPDATE_ALL_ENROLLMENT_SCORES": {
      if (
        !hasPermission(actor.role, "grade_manual") &&
        !hasPermission(actor.role, "simulate_transcript")
      ) {
        return fail("Izin mengubah transkrip nilai ditolak.");
      }
      const enrollmentId = Number(p.enrollmentId);
      const enr = snap.enrollments.find((e) => e.id === enrollmentId);
      if (!enr) return fail("Enrollment tidak ditemukan.");
      if (
        !canGradeModuleOrEnrollment(
          actor,
          snap,
          snap.modules.find((m) => m.id === enr.moduleId),
          enr
        )
      ) {
        return fail("Anda hanya dapat mengelola transkrip peserta pada modul yang Anda ampu.");
      }
      const rawScores = (p.scores || {}) as Record<QuizCategory, number>;
      const cleanedScores = { ...enr.quizScores };
      for (const cat of QUIZ_CATEGORIES) {
        if (rawScores[cat] !== undefined) {
          const parsed = toBoundedScore(rawScores[cat]);
          if (parsed === null) {
            return fail(`Nilai kategori ${cat} harus berupa angka 0-100.`);
          }
          cleanedScores[cat] = parsed;
        }
      }
      const customCategoryTitles =
        p.customCategoryTitles !== undefined
          ? (p.customCategoryTitles as Partial<Record<QuizCategory, string>>)
          : enr.customCategoryTitles;
      let finalExamScore = enr.finalExamScore;
      let finalExamPassed = enr.finalExamPassed;
      if (p.finalExamScore !== undefined && p.finalExamScore !== null) {
        const parsedExam = toBoundedScore(p.finalExamScore);
        if (parsedExam === null) {
          return fail("Nilai Ujian Akhir harus berupa angka 0-100.");
        }
        finalExamScore = parsedExam;
        const examMat = snap.materials.find(
          (m) => m.moduleId === enr.moduleId && (m.contentType === "Exam" || Boolean(m.isExam))
        );
        const kkm = resolveExamPassingGrade(
          examMat,
          snap.modules.find((m) => m.id === enr.moduleId)?.passingGrade
        );
        finalExamPassed =
          p.finalExamPassed !== undefined
            ? Boolean(p.finalExamPassed) && finalExamScore >= kkm
            : finalExamScore >= kkm;
      }

      const nextFeedback =
        p.feedback !== undefined
          ? sanitizePlainText(p.feedback, 800)
          : enr.trainerFeedback;

      const patched: UserTrainingEnrollment = {
        ...enr,
        quizScores: cleanedScores,
        customCategoryTitles,
        finalExamScore,
        finalExamPassed,
        trainerFeedback: nextFeedback,
      };
      const reconciled = reconcileSingleEnrollmentInSnapshot({
        enrollment: patched,
        snap,
        actor,
        allocateCertSeq,
      });
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        enrollments: nextSnapEnrollReplace(snap.enrollments, enrollmentId, reconciled.enrollment),
      };
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(
          nextSnap,
          "UPDATE_TRANSCRIPT_SCORES",
          "user_enrollments",
          { quizScores: enr.quizScores, finalGrade: enr.finalGrade },
          { quizScores: cleanedScores, finalGrade: reconciled.enrollment.finalGrade },
          String(enrollmentId)
        ),
      };
      return { ok: true, nextSnap };
    }

    case "UPDATE_TRANSCRIPT_CATEGORY_LABEL": {
      if (
        !hasPermission(actor.role, "manage_module") &&
        !hasPermission(actor.role, "manage_quiz")
      ) {
        return fail("Izin mengubah label transkrip modul ditolak.");
      }
      const moduleId = Number(p.moduleId);
      const category = p.category as QuizCategory;
      const customLabel = sanitizePlainText(p.customLabel, 120);
      const mod = snap.modules.find((m) => m.id === moduleId);
      if (!mod || !QUIZ_CATEGORIES.includes(category)) {
        return fail("Modul atau kategori tidak ditemukan.");
      }
      if (!canGradeModuleOrEnrollment(actor, snap, mod)) {
        return fail("Anda hanya dapat mengatur label transkrip modul yang Anda ampu.");
      }
      const nextLabels = { ...(mod.transcriptCategoryLabels || {}) };
      if (!customLabel) delete nextLabels[category];
      else nextLabels[category] = customLabel;
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        modules: snap.modules.map((m) =>
          m.id === moduleId ? { ...m, transcriptCategoryLabels: nextLabels } : m
        ),
      };
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(nextSnap, "UPDATE_TRANSCRIPT_LABEL", "modules", { category }, { category, customLabel }, String(moduleId)),
      };
      return { ok: true, nextSnap };
    }

    case "UPSERT_MANUAL_TRANSCRIPT_ENTRY": {
      if (
        !hasPermission(actor.role, "grade_manual") &&
        !hasPermission(actor.role, "simulate_transcript")
      ) {
        return fail("Izin menambah entri transkrip manual ditolak.");
      }
      const enrollmentId = Number(p.enrollmentId);
      const enr = snap.enrollments.find((e) => e.id === enrollmentId);
      if (!enr) return fail("Enrollment tidak ditemukan.");
      if (
        !canGradeModuleOrEnrollment(
          actor,
          snap,
          snap.modules.find((m) => m.id === enr.moduleId),
          enr
        )
      ) {
        return fail("Anda hanya dapat mengubah entri transkrip untuk modul yang Anda ampu.");
      }
      const rawEntry = (p.entry || {}) as Partial<ManualTranscriptEntry> & { id?: number };
      const title = sanitizePlainText(rawEntry.title, 160);
      if (!title) return fail("Judul komponen nilai manual wajib diisi.");
      const score = Math.min(100, Math.max(0, Math.round(Number(rawEntry.score || 0))));
      const weight = Math.min(100, Math.max(0, Number(rawEntry.weight || 0)));
      const note = rawEntry.note ? sanitizePlainText(rawEntry.note, 400) : undefined;
      const existingList = [...(enr.manualTranscriptEntries || [])];
      const entryId = rawEntry.id || existingList.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
      const built: ManualTranscriptEntry = {
        id: entryId,
        title,
        category: rawEntry.category || "Manual Lainnya",
        weight,
        score,
        note,
        addedBy: actor.id,
        addedByName: actor.fullName,
        addedAt: formatDateTimeNow(),
      };
      const nextList = existingList.some((x) => x.id === entryId)
        ? existingList.map((x) => (x.id === entryId ? built : x))
        : [...existingList, built];

      const patched: UserTrainingEnrollment = {
        ...enr,
        manualTranscriptEntries: nextList,
      };
      const reconciled = reconcileSingleEnrollmentInSnapshot({
        enrollment: patched,
        snap,
        actor,
        allocateCertSeq,
      });
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        enrollments: nextSnapEnrollReplace(snap.enrollments, enrollmentId, reconciled.enrollment),
      };
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(nextSnap, "UPSERT_MANUAL_TRANSCRIPT", "user_enrollments", {}, built as unknown as Record<string, unknown>, String(enrollmentId)),
      };
      return { ok: true, data: built, nextSnap };
    }

    case "DELETE_MANUAL_TRANSCRIPT_ENTRY": {
      if (
        !hasPermission(actor.role, "grade_manual") &&
        !hasPermission(actor.role, "simulate_transcript")
      ) {
        return fail("Izin menghapus entri transkrip manual ditolak.");
      }
      const enrollmentId = Number(p.enrollmentId);
      const entryId = Number(p.entryId);
      const enr = snap.enrollments.find((e) => e.id === enrollmentId);
      if (!enr) return fail("Enrollment tidak ditemukan.");
      if (
        !canGradeModuleOrEnrollment(
          actor,
          snap,
          snap.modules.find((m) => m.id === enr.moduleId),
          enr
        )
      ) {
        return fail("Anda hanya dapat menghapus entri transkrip untuk modul yang Anda ampu.");
      }
      const nextList = (enr.manualTranscriptEntries || []).filter((x) => x.id !== entryId);
      const patched: UserTrainingEnrollment = {
        ...enr,
        manualTranscriptEntries: nextList,
      };
      const reconciled = reconcileSingleEnrollmentInSnapshot({
        enrollment: patched,
        snap,
        actor,
        allocateCertSeq,
      });
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        enrollments: nextSnapEnrollReplace(snap.enrollments, enrollmentId, reconciled.enrollment),
      };
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(nextSnap, "DELETE_MANUAL_TRANSCRIPT", "user_enrollments", { entryId }, {}, String(enrollmentId)),
      };
      return { ok: true, nextSnap };
    }

    /* ------------------- TRAINING SCHEDULES & ATTENDANCE ------------------- */
    case "ADD_SCHEDULE": {
      if (!hasPermission(actor.role, "manage_schedule") && !hasPermission(actor.role, "manage_module")) {
        return fail("Anda tidak memiliki izin membuat jadwal pelatihan.");
      }
      const raw = (p.schedule || {}) as Partial<TrainingSchedule> & { isSyllabusSchedule?: boolean };
      const validInput = validateScheduleInput({
        moduleId: raw.moduleId,
        trainerId: raw.trainerId,
        method: raw.method,
        roomOrLink: raw.roomOrLink,
        startDate: raw.startDate,
        endDate: raw.endDate,
        startTime: raw.startTime,
        endTime: raw.endTime,
        maxQuota: raw.maxQuota ?? 25,
      });
      if (!validInput.ok) return fail(validInput.error || "Input jadwal tidak valid.");

      const targetMod = snap.modules.find((m) => m.id === validInput.data!.moduleId);
      if (!targetMod) return fail("Modul pelatihan tidak ditemukan.");

      const wantOverride = Boolean(raw.overrideUnapprovedReason);
      const allowOverride =
        wantOverride && hasPermission(actor.role, "override_schedule_unapproved_module");
      if (wantOverride && !allowOverride) {
        return fail("Hanya Kepala Admin yang berwenang melakukan override modul belum Approved.");
      }

      const conflict = validateScheduleProposal({
        proposal: {
          ...raw,
          ...validInput.data!,
          participantEnrollmentIds: raw.participantEnrollmentIds || [],
        },
        schedules: snap.schedules,
        modules: snap.modules,
        enrollments: snap.enrollments,
        allowUnapprovedOverride: allowOverride,
      });
      if (!conflict.ok) return fail(conflict.errors[0]);

      const nextId = snap.schedules.reduce((mx, s) => Math.max(mx, s.id), 0) + 1;
      const batchCode = sanitizePlainText(raw.batchCode, 64) || `BCH-${new Date().getFullYear()}-${String(nextId).padStart(3, "0")}`;
      if (snap.schedules.some((s) => s.batchCode.toUpperCase() === batchCode.toUpperCase())) {
        return fail(`Kode batch "${batchCode}" sudah terdaftar.`);
      }
      const durVal = Math.max(1, Number(raw.durationValue || targetMod.standardHours || 8));
      const durUnit = (raw.durationUnit || "Hour") as DurationUnitType;
      // Preserve explicit user-entered totalHours when valid
      const totalHours =
        raw.totalHours !== undefined && Number(raw.totalHours) > 0
          ? Number(raw.totalHours)
          : convertDurationToHours(durVal, durUnit);

      const created: TrainingSchedule = {
        id: nextId,
        batchCode,
        trainingNameId: Number(raw.trainingNameId || targetMod.trainingNameId),
        moduleId: targetMod.id,
        trainerId: validInput.data!.trainerId,
        placementId: Number(raw.placementId || 1),
        method: validInput.data!.method,
        startDate: validInput.data!.startDate,
        endDate: validInput.data!.endDate,
        startTime: validInput.data!.startTime,
        endTime: validInput.data!.endTime,
        durationValue: durVal,
        durationUnit: durUnit,
        totalHours,
        roomOrLink: validInput.data!.roomOrLink,
        maxQuota: validInput.data!.maxQuota,
        scheduleStatus: (raw.scheduleStatus || "Pending") as EnrollmentStatus,
        participantEnrollmentIds: Array.isArray(raw.participantEnrollmentIds)
          ? raw.participantEnrollmentIds.map(Number)
          : [],
        attendanceMap: raw.attendanceMap || {},
        attendanceByDate: raw.attendanceByDate || {},
        attendanceHistory: [],
        overrideUnapprovedReason: allowOverride ? sanitizePlainText(raw.overrideUnapprovedReason, 300) : undefined,
        overrideApprovedBy: allowOverride ? actor.fullName : undefined,
      };

      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        schedules: [...snap.schedules, created],
      };
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(nextSnap, "ADD_SCHEDULE", "training_schedules", {}, created as unknown as Record<string, unknown>, String(nextId)),
      };
      return { ok: true, warnings: conflict.warnings, data: created, nextSnap };
    }

    case "UPDATE_SCHEDULE": {
      if (!hasPermission(actor.role, "manage_schedule")) {
        return fail("Izin mengubah jadwal batch ditolak.");
      }
      const scheduleId = Number(p.scheduleId);
      const existing = snap.schedules.find((s) => s.id === scheduleId);
      if (!existing) return fail("Jadwal batch tidak ditemukan.");
      const patch = (p.patch || {}) as Partial<TrainingSchedule>;
      const requestedOverrideReason =
        patch.overrideUnapprovedReason !== undefined
          ? sanitizePlainText(patch.overrideUnapprovedReason, 300)
          : existing.overrideUnapprovedReason;
      const changingOverride =
        patch.overrideUnapprovedReason !== undefined &&
        requestedOverrideReason !== (existing.overrideUnapprovedReason || "");
      if (changingOverride && requestedOverrideReason && !hasPermission(actor.role, "override_schedule_unapproved_module")) {
        return fail("Hanya Kepala Admin yang berwenang mengubah override modul belum Approved.");
      }

      const merged: TrainingSchedule = {
        ...existing,
        batchCode: patch.batchCode !== undefined ? sanitizePlainText(patch.batchCode, 64) : existing.batchCode,
        trainingNameId: patch.trainingNameId !== undefined ? Number(patch.trainingNameId) : existing.trainingNameId,
        moduleId: patch.moduleId !== undefined ? Number(patch.moduleId) : existing.moduleId,
        trainerId: patch.trainerId !== undefined ? String(patch.trainerId) : existing.trainerId,
        placementId: patch.placementId !== undefined ? Number(patch.placementId) : existing.placementId,
        method: (patch.method ?? existing.method) as TrainingMethod,
        startDate: patch.startDate !== undefined ? String(patch.startDate) : existing.startDate,
        endDate: patch.endDate !== undefined ? String(patch.endDate) : existing.endDate,
        startTime: patch.startTime !== undefined ? String(patch.startTime) : existing.startTime,
        endTime: patch.endTime !== undefined ? String(patch.endTime) : existing.endTime,
        durationValue: patch.durationValue !== undefined ? Math.max(1, Number(patch.durationValue)) : existing.durationValue,
        durationUnit: (patch.durationUnit ?? existing.durationUnit) as DurationUnitType,
        roomOrLink: patch.roomOrLink !== undefined ? sanitizePlainText(patch.roomOrLink, 240) : existing.roomOrLink,
        maxQuota: patch.maxQuota !== undefined ? Number(patch.maxQuota) : existing.maxQuota,
        scheduleStatus: (patch.scheduleStatus ?? existing.scheduleStatus) as EnrollmentStatus,
        participantEnrollmentIds: patch.participantEnrollmentIds !== undefined
          ? Array.from(new Set(patch.participantEnrollmentIds.map(Number)))
          : existing.participantEnrollmentIds,
        overrideUnapprovedReason: requestedOverrideReason,
        overrideApprovedBy:
          changingOverride && requestedOverrideReason
            ? actor.fullName
            : existing.overrideApprovedBy,
        id: existing.id,
      };

      // Validate input dates/times/quota
      const validInput = validateScheduleInput({
        moduleId: merged.moduleId,
        trainerId: merged.trainerId,
        method: merged.method,
        roomOrLink: merged.roomOrLink,
        startDate: merged.startDate,
        endDate: merged.endDate,
        startTime: merged.startTime,
        endTime: merged.endTime,
        maxQuota: merged.maxQuota,
      });
      if (!validInput.ok) return fail(validInput.error || "Data jadwal tidak valid.");

      // Handle module change or invalid enrollment assignments safely
      const participantIds = (merged.participantEnrollmentIds || []).filter((eid) => {
        const e = snap.enrollments.find((x) => x.id === eid);
        return e && e.moduleId === merged.moduleId && e.status !== "Cancelled" && e.status !== "Suspended";
      });

      const wantOverride = Boolean(merged.overrideUnapprovedReason);
      const allowOverride =
        wantOverride && hasPermission(actor.role, "override_schedule_unapproved_module");
      const conflict = validateScheduleProposal({
        proposal: { ...merged, participantEnrollmentIds: participantIds },
        editingScheduleId: scheduleId,
        schedules: snap.schedules,
        modules: snap.modules,
        enrollments: snap.enrollments,
        allowUnapprovedOverride: allowOverride,
      });
      if (!conflict.ok) return fail(conflict.errors[0]);

      const nextTotalHours =
        patch.totalHours !== undefined && Number(patch.totalHours) > 0
          ? Number(patch.totalHours)
          : patch.durationValue !== undefined || patch.durationUnit !== undefined
            ? convertDurationToHours(merged.durationValue, merged.durationUnit)
            : existing.totalHours;

      const updated: TrainingSchedule = {
        ...merged,
        participantEnrollmentIds: participantIds,
        totalHours: nextTotalHours,
        roomOrLink: sanitizePlainText(merged.roomOrLink, 240),
      };

      const affectedEnrIds = new Set([
        ...(existing.participantEnrollmentIds || []),
        ...participantIds,
      ]);

      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        schedules: snap.schedules.map((s) => (s.id === scheduleId ? updated : s)),
        enrollments: snap.enrollments.map((e) => {
          if (e.scheduleId === scheduleId && !participantIds.includes(e.id)) {
            return { ...e, scheduleId: undefined };
          }
          return e;
        }),
      };

      for (const eid of affectedEnrIds) {
        const enr = nextSnap.enrollments.find((e) => e.id === eid);
        if (!enr) continue;
        const reconciled = reconcileSingleEnrollmentInSnapshot({
          enrollment: enr,
          snap: nextSnap,
          actor,
          allocateCertSeq,
          grandfatherCompleted: true,
        });
        nextSnap = {
          ...nextSnap,
          enrollments: nextSnapEnrollReplace(nextSnap.enrollments, eid, reconciled.enrollment),
        };
      }

      nextSnap = {
        ...nextSnap,
        auditLogs: audit(nextSnap, "UPDATE_SCHEDULE", "training_schedules", existing as unknown as Record<string, unknown>, updated as unknown as Record<string, unknown>, String(scheduleId)),
      };
      return { ok: true, warnings: conflict.warnings, data: updated, nextSnap };
    }

    case "DELETE_SCHEDULE": {
      if (!hasPermission(actor.role, "manage_schedule")) {
        return fail("Izin menghapus jadwal ditolak.");
      }
      const scheduleId = Number(p.scheduleId);
      const existing = snap.schedules.find((s) => s.id === scheduleId);
      if (!existing) return fail("Jadwal batch tidak ditemukan.");
      const hasParticipants = (existing.participantEnrollmentIds || []).length > 0;
      const hasAttendance = Object.values(existing.attendanceMap || {}).some(
        (a) => a.status !== "Belum Dicatat"
      );
      if ((hasParticipants || hasAttendance) && !p.force) {
        return fail(
          `Batch ${existing.batchCode} masih memiliki peserta atau riwayat presensi. Ubah status ke Cancelled atau gunakan konfirmasi hapus paksa oleh Admin.`
        );
      }
      if (
        (hasParticipants || hasAttendance) &&
        actor.role !== "kepala_admin" &&
        actor.role !== "admin"
      ) {
        return fail("Hanya Admin / Kepala Admin yang boleh menghapus batch berisi peserta.");
      }

      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        schedules: snap.schedules.filter((s) => s.id !== scheduleId),
        enrollments: snap.enrollments.map((e) =>
          e.scheduleId === scheduleId ? { ...e, scheduleId: undefined } : e
        ),
      };
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(nextSnap, "DELETE_SCHEDULE", "training_schedules", { id: scheduleId, batchCode: existing.batchCode }, {}, String(scheduleId)),
      };
      return { ok: true, nextSnap };
    }

    case "ASSIGN_ENROLLMENT_TO_SCHEDULE": {
      if (
        !hasPermission(actor.role, "manage_schedule") &&
        !hasPermission(actor.role, "manage_enrollments")
      ) {
        return fail("Izin menugaskan peserta ke batch ditolak.");
      }
      const scheduleId = Number(p.scheduleId);
      const enrollmentId = Number(p.enrollmentId);
      const sched = snap.schedules.find((s) => s.id === scheduleId);
      const enr = snap.enrollments.find((e) => e.id === enrollmentId);
      if (!sched || !enr) return fail("Jadwal batch atau enrollment tidak ditemukan.");

      const validation = validateParticipantBatchAssignment({
        schedule: sched,
        enrollment: enr,
        schedules: snap.schedules,
        enrollments: snap.enrollments,
      });
      if (!validation.ok) return fail(validation.error || "Gagal memasukkan peserta ke batch.");

      const nextIds = Array.from(
        new Set([...(sched.participantEnrollmentIds || []), enrollmentId])
      );
      const nextAttendance = { ...(sched.attendanceMap || {}) };
      if (!nextAttendance[enrollmentId]) {
        nextAttendance[enrollmentId] = {
          enrollmentId,
          status: "Belum Dicatat",
          updatedAt: formatDateTimeNow(),
          updatedBy: actor.fullName,
        };
      }

      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        schedules: snap.schedules.map((s) =>
          s.id === scheduleId
            ? { ...s, participantEnrollmentIds: nextIds, attendanceMap: nextAttendance }
            : s
        ),
        enrollments: snap.enrollments.map((e) =>
          e.id === enrollmentId ? { ...e, scheduleId } : e
        ),
      };

      const targetEnr = nextSnap.enrollments.find((e) => e.id === enrollmentId)!;
      const reconciled = reconcileSingleEnrollmentInSnapshot({
        enrollment: targetEnr,
        snap: nextSnap,
        actor,
        allocateCertSeq,
      });
      nextSnap = {
        ...nextSnap,
        enrollments: nextSnapEnrollReplace(nextSnap.enrollments, enrollmentId, reconciled.enrollment),
      };
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(nextSnap, "ASSIGN_BATCH_PARTICIPANT", "training_schedules", { scheduleId }, { scheduleId, enrollmentId }, String(scheduleId)),
      };
      return { ok: true, nextSnap };
    }

    case "REMOVE_ENROLLMENT_FROM_SCHEDULE": {
      if (
        !hasPermission(actor.role, "manage_schedule") &&
        !hasPermission(actor.role, "manage_enrollments")
      ) {
        return fail("Izin mengeluarkan peserta dari batch ditolak.");
      }
      const scheduleId = Number(p.scheduleId);
      const enrollmentId = Number(p.enrollmentId);
      const sched = snap.schedules.find((s) => s.id === scheduleId);
      if (!sched) return fail("Jadwal batch tidak ditemukan.");

      const prevEntry = sched.attendanceMap?.[enrollmentId];
      const nextAttendance = { ...(sched.attendanceMap || {}) };
      delete nextAttendance[enrollmentId];

      const nextAttendanceByDate: Record<string, Record<number, BatchAttendanceEntry>> = {};
      for (const [dateKey, dayMap] of Object.entries(sched.attendanceByDate || {})) {
        const copy = { ...(dayMap || {}) };
        delete copy[enrollmentId];
        if (Object.keys(copy).length > 0) {
          nextAttendanceByDate[dateKey] = copy;
        }
      }

      const nextHistory = [...(sched.attendanceHistory || [])];
      if (prevEntry && prevEntry.status !== "Belum Dicatat") {
        nextHistory.unshift({
          id: nextHistory.reduce((mx, h) => Math.max(mx, h.id), 0) + 1,
          enrollmentId,
          previousStatus: prevEntry.status,
          newStatus: "Belum Dicatat",
          note: `Dikeluarkan dari batch ${sched.batchCode} (riwayat diarsipkan)`,
          changedAt: formatDateTimeNow(),
          changedBy: actor.id,
          changedByName: actor.fullName,
        });
      }

      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        schedules: snap.schedules.map((s) =>
          s.id === scheduleId
            ? {
              ...s,
              participantEnrollmentIds: (s.participantEnrollmentIds || []).filter(
                (eid) => eid !== enrollmentId
              ),
              attendanceMap: nextAttendance,
              attendanceByDate: nextAttendanceByDate,
              attendanceHistory: nextHistory.slice(0, 500),
            }
            : s
        ),
        enrollments: snap.enrollments.map((e) =>
          e.id === enrollmentId && e.scheduleId === scheduleId
            ? { ...e, scheduleId: undefined }
            : e
        ),
      };

      const enr = nextSnap.enrollments.find((e) => e.id === enrollmentId);
      if (enr) {
        const reconciled = reconcileSingleEnrollmentInSnapshot({
          enrollment: enr,
          snap: nextSnap,
          actor,
          allocateCertSeq,
          grandfatherCompleted: true,
        });
        nextSnap = {
          ...nextSnap,
          enrollments: nextSnapEnrollReplace(nextSnap.enrollments, enrollmentId, reconciled.enrollment),
        };
      }
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(nextSnap, "REMOVE_BATCH_PARTICIPANT", "training_schedules", { scheduleId, enrollmentId, archivedAttendance: prevEntry?.status }, {}, String(scheduleId)),
      };
      return { ok: true, nextSnap };
    }

    case "MARK_BATCH_ATTENDANCE":
    case "MARK_BULK_BATCH_ATTENDANCE": {
      if (!hasPermission(actor.role, "mark_attendance")) {
        return fail("Izin mencatat presensi ditolak.");
      }
      const scheduleId = Number(p.scheduleId);
      const sched = snap.schedules.find((s) => s.id === scheduleId);
      if (!sched) return fail("Jadwal batch tidak ditemukan.");
      if (sched.scheduleStatus === "Cancelled") {
        return fail(`Batch ${sched.batchCode} berstatus Cancelled sehingga presensi tidak dapat dicatat.`);
      }
      const enrolledInBatch = new Set(sched.participantEnrollmentIds || []);
      const sessionDate = sanitizePlainText(p.sessionDate || sched.startDate || formatDateTimeNow().slice(0, 10), 20);
      const note = p.note !== undefined ? sanitizePlainText(p.note, 250) : undefined;
      const nowStr = formatDateTimeNow();

      const targets: Array<{ enrollmentId: number; status: AttendanceStatus; note?: string }> = [];
      if (action === "MARK_BATCH_ATTENDANCE") {
        const eid = Number(p.enrollmentId);
        if (!enrolledInBatch.has(eid)) {
          return fail("Peserta bukan anggota terdaftar di batch jadwal ini.");
        }
        const st = p.status as AttendanceStatus;
        if (!["Hadir", "Izin", "Alpha", "Belum Dicatat"].includes(st)) {
          return fail("Status presensi tidak valid.");
        }
        targets.push({ enrollmentId: eid, status: st, note });
      } else {
        const st = p.status as AttendanceStatus;
        if (!["Hadir", "Izin", "Alpha", "Belum Dicatat"].includes(st)) {
          return fail("Status presensi bulk tidak valid.");
        }
        const ids = Array.isArray(p.enrollmentIds) && p.enrollmentIds.length > 0
          ? p.enrollmentIds.map(Number)
          : sched.participantEnrollmentIds || [];
        for (const eid of ids) {
          if (!enrolledInBatch.has(eid)) {
            return fail(`Peserta #${eid} bukan anggota batch jadwal ${sched.batchCode}.`);
          }
          targets.push({ enrollmentId: eid, status: st, note });
        }
      }

      const nextByDate: Record<string, Record<number, BatchAttendanceEntry>> = {
        ...(sched.attendanceByDate || {}),
        [sessionDate]: { ...(sched.attendanceByDate?.[sessionDate] || {}) },
      };
      const nextAttMap: Record<number, BatchAttendanceEntry> = { ...(sched.attendanceMap || {}) };
      const nextHistory: AttendanceHistoryEntry[] = [...(sched.attendanceHistory || [])];
      let histMax = nextHistory.reduce((mx, h) => Math.max(mx, h.id), 0);

      for (const t of targets) {
        const prevStatus: AttendanceStatus =
          nextByDate[sessionDate][t.enrollmentId]?.status ||
          nextAttMap[t.enrollmentId]?.status ||
          "Belum Dicatat";
        const entry: BatchAttendanceEntry = {
          enrollmentId: t.enrollmentId,
          status: t.status,
          note: t.note,
          updatedAt: nowStr,
          updatedBy: actor.fullName,
        };
        nextByDate[sessionDate][t.enrollmentId] = entry;
        const tempSched: TrainingSchedule = {
          ...sched,
          attendanceByDate: nextByDate,
          attendanceMap: nextAttMap,
        };
        nextAttMap[t.enrollmentId] = deriveAggregateAttendanceEntry(
          tempSched,
          t.enrollmentId,
          actor
        );
        if (prevStatus !== t.status) {
          histMax += 1;
          nextHistory.unshift({
            id: histMax,
            enrollmentId: t.enrollmentId,
            previousStatus: prevStatus,
            newStatus: t.status,
            note: t.note ? `[${sessionDate}] ${t.note}` : `[${sessionDate}]`,
            changedAt: nowStr,
            changedBy: actor.id,
            changedByName: actor.fullName,
          });
        }
      }

      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        schedules: snap.schedules.map((s) =>
          s.id === scheduleId
            ? {
              ...s,
              attendanceByDate: nextByDate,
              attendanceMap: nextAttMap,
              attendanceHistory: nextHistory.slice(0, 500),
            }
            : s
        ),
      };

      for (const t of targets) {
        const enr = nextSnap.enrollments.find((e) => e.id === t.enrollmentId);
        if (!enr) continue;
        const reconciled = reconcileSingleEnrollmentInSnapshot({
          enrollment: enr,
          snap: nextSnap,
          actor,
          allocateCertSeq,
        });
        nextSnap = {
          ...nextSnap,
          enrollments: nextSnapEnrollReplace(nextSnap.enrollments, enr.id, reconciled.enrollment),
        };
      }

      nextSnap = {
        ...nextSnap,
        auditLogs: audit(nextSnap, "MARK_ATTENDANCE", "training_schedules", { scheduleId, sessionDate }, { count: targets.length, sessionDate }, String(scheduleId)),
      };
      return { ok: true, nextSnap };
    }

    /* ------------------- ENROLLMENT MANAGEMENT ------------------- */
    case "SELF_ENROLL_MODULE": {
      if (
        !hasPermission(actor.role, "access_trainee_portal") &&
        !hasPermission(actor.role, "preview_trainee_portal")
      ) {
        return fail("Izin pendaftaran mandiri ke modul ditolak.");
      }
      const moduleId = Number(p.moduleId);
      const scheduleId = p.scheduleId !== undefined ? Number(p.scheduleId) : undefined;
      const mod = snap.modules.find((m) => m.id === moduleId);
      if (!mod) return fail("Modul pelatihan tidak ditemukan.");
      if (mod.verificationStatus !== "Approved") {
        return fail(`Modul "${mod.moduleTitle}" belum berstatus Approved.`);
      }

      const actorEnrollments = snap.enrollments.filter((e) => e.traineeId === actor.id);
      if (actor.role === "trainee" && mod.invitedAudience?.mode === "targeted") {
        const audienceMatch = matchUserAgainstInvitationRule(
          actor,
          mod.invitedAudience,
          snap.jobPositions,
          {
            enrollments: actorEnrollments,
            tieredPrograms: snap.tieredPrograms,
            schedules: snap.schedules,
          }
        );
        if (!audienceMatch.matched) {
          return fail(
            "Anda tidak termasuk dalam target Department / Job Level / peserta undangan modul ini."
          );
        }
      }
      const alreadyActive = actorEnrollments.find(
        (e) => e.moduleId === moduleId && e.status !== "Cancelled"
      );
      if (alreadyActive) {
        return { ok: true, data: alreadyActive, nextSnap: snap };
      }

      const prereq = checkModulePrerequisites({
        module: mod,
        modules: snap.modules,
        traineeEnrollments: actorEnrollments,
      });
      if (!prereq.ok && actor.role === "trainee") {
        return fail(
          `Prasyarat modul belum terpenuhi: ${prereq.missingModules
            .map((m) => `${m.moduleCode} (${m.moduleTitle})`)
            .join(", ")}`
        );
      }

      const nextId = snap.enrollments.reduce((mx, e) => Math.max(mx, e.id), 0) + 1;
      const sched = scheduleId ? snap.schedules.find((s) => s.id === scheduleId) : undefined;
      const created: UserTrainingEnrollment = {
        id: nextId,
        traineeId: actor.id,
        scheduleId: sched?.id,
        fullName: actor.fullName,
        phoneNumber: actor.phoneNumber || "-",
        jobPositionId: Number(actor.jobPositionId || 0),
        jobLevelId: Number(actor.jobLevelId || 0),
        placementId: Number(actor.placementId || 0),
        ...(actor.gender ? { gender: actor.gender } : {}),
        companyId: Number(actor.companyId || 0),
        trainingNameId: mod.trainingNameId,
        method: sched?.method || "Online",
        status: "On Progress",
        trainerId: sched?.trainerId || mod.ownerTrainerId || mod.createdBy,
        durationValue: mod.standardHours,
        durationUnit: "Hour",
        hours: mod.standardHours,
        moduleId: mod.id,
        finalGrade: 0,
        quizScores: { ...DEFAULT_ZERO_WEIGHTS },
        completedMaterialIds: [],
        materialNotes: {},
        proctoringViolations: [],
        isPassed: false,
        enrolledAt: formatDateTimeNow().slice(0, 10),
      };

      let nextSchedules = snap.schedules;
      if (sched) {
        const validAssign = validateParticipantBatchAssignment({
          schedule: sched,
          enrollment: created,
          schedules: snap.schedules,
          enrollments: [...snap.enrollments, created],
        });
        if (!validAssign.ok) {
          return fail(validAssign.error || "Gagal mendaftar ke jadwal batch.");
        }
        nextSchedules = snap.schedules.map((s) =>
          s.id === sched.id
            ? {
              ...s,
              participantEnrollmentIds: [...(s.participantEnrollmentIds || []), nextId],
              attendanceMap: {
                ...(s.attendanceMap || {}),
                [nextId]: {
                  enrollmentId: nextId,
                  status: "Belum Dicatat",
                  updatedAt: formatDateTimeNow(),
                  updatedBy: actor.fullName,
                },
              },
            }
            : s
        );
      }

      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        enrollments: [...snap.enrollments, created],
        schedules: nextSchedules,
      };
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(nextSnap, "SELF_ENROLL_MODULE", "user_enrollments", {}, { id: nextId, moduleId, scheduleId }, String(nextId)),
      };
      return { ok: true, data: created, nextSnap };
    }

    case "ADD_ENROLLMENT": {
      if (!hasPermission(actor.role, "manage_enrollments")) {
        return fail("Izin menambah data enrollment peserta ditolak.");
      }
      const raw = (p.enrollment || {}) as Partial<UserTrainingEnrollment>;
      const fullName = sanitizePlainText(raw.fullName, 140);
      const moduleId = Number(raw.moduleId);
      const mod = snap.modules.find((m) => m.id === moduleId);
      if (!fullName || !mod) {
        return fail("Nama peserta dan modul pelatihan valid wajib diisi.");
      }

      const rawEmailOrName = fullName.toLowerCase();
      const linkedUser = raw.traineeId
        ? snap.users.find((u) => u.id === String(raw.traineeId))
        : snap.users.find(
          (u) =>
            u.email.trim().toLowerCase() === rawEmailOrName ||
            u.fullName.trim().toLowerCase() === rawEmailOrName
        );
      const nextId = snap.enrollments.reduce((mx, e) => Math.max(mx, e.id), 0) + 1;
      const traineeId = linkedUser
        ? linkedUser.id
        : sanitizePlainText(raw.traineeId || `ext-${Date.now()}-${nextId}`, 64) || `ext-${Date.now()}-${nextId}`;
      const durVal = Math.max(1, Number(raw.durationValue || mod.standardHours || 8));
      const durUnit = (raw.durationUnit || "Hour") as DurationUnitType;
      const hours = Number(raw.hours) > 0 ? Number(raw.hours) : convertDurationToHours(durVal, durUnit);

      const cleanQuizScores: Record<QuizCategory, number> = { ...DEFAULT_ZERO_WEIGHTS };
      if (raw.quizScores) {
        for (const cat of QUIZ_CATEGORIES) {
          if (raw.quizScores[cat] !== undefined) {
            const parsed = toBoundedScore(raw.quizScores[cat]);
            if (parsed !== null) cleanQuizScores[cat] = parsed;
          }
        }
      }

      const created: UserTrainingEnrollment = {
        id: nextId,
        traineeId,
        scheduleId: raw.scheduleId ? Number(raw.scheduleId) : undefined,
        fullName,
        phoneNumber: sanitizePlainText(raw.phoneNumber || linkedUser?.phoneNumber || "-", 32),
        jobPositionId: Number(raw.jobPositionId || linkedUser?.jobPositionId || 0),
        jobLevelId: Number(raw.jobLevelId || linkedUser?.jobLevelId || 0),
        placementId: Number(raw.placementId || linkedUser?.placementId || 0),
        ...(raw.gender === "Female" || raw.gender === "Male"
          ? { gender: raw.gender }
          : linkedUser?.gender
            ? { gender: linkedUser.gender }
            : {}),
        companyId: Number(raw.companyId || linkedUser?.companyId || 0),
        trainingNameId: Number(raw.trainingNameId || mod.trainingNameId),
        method: (raw.method || "Offline") as TrainingMethod,
        status:
          raw.status && ["Pending", "On Progress"].includes(raw.status)
            ? raw.status
            : "Pending",
        trainerId: String(raw.trainerId || mod.ownerTrainerId || "u-trainer-1"),
        durationValue: durVal,
        durationUnit: durUnit,
        hours,
        moduleId: mod.id,
        finalGrade: 0,
        quizScores: cleanQuizScores,
        completedMaterialIds: [],
        materialNotes: {},
        proctoringViolations: [],
        isPassed: false,
        enrolledAt: formatDateTimeNow().slice(0, 10),
      };

      let nextSchedules = snap.schedules;
      if (created.scheduleId) {
        const sched = snap.schedules.find((s) => s.id === created.scheduleId);
        if (!sched) return fail("Jadwal batch tujuan tidak ditemukan.");
        const validAssign = validateParticipantBatchAssignment({
          schedule: sched,
          enrollment: created,
          schedules: snap.schedules,
          enrollments: [...snap.enrollments, created],
        });
        if (!validAssign.ok) return fail(validAssign.error || "Penugasan batch gagal.");
        nextSchedules = snap.schedules.map((s) =>
          s.id === sched.id
            ? {
              ...s,
              participantEnrollmentIds: [...(s.participantEnrollmentIds || []), nextId],
              attendanceMap: {
                ...(s.attendanceMap || {}),
                [nextId]: {
                  enrollmentId: nextId,
                  status: "Belum Dicatat",
                  updatedAt: formatDateTimeNow(),
                  updatedBy: actor.fullName,
                },
              },
            }
            : s
        );
      }

      const nextUsers = linkedUser
        ? snap.users
        : [
            ...snap.users,
            buildExternalTraineeUser({
              traineeId,
              fullName,
              phoneNumber: created.phoneNumber,
              companyId: created.companyId,
              placementId: created.placementId,
              jobPositionId: created.jobPositionId,
              jobLevelId: created.jobLevelId,
              gender: created.gender,
            }),
          ];

      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        users: nextUsers,
        enrollments: [...snap.enrollments, created],
        schedules: nextSchedules,
      };
      const reconciled = reconcileSingleEnrollmentInSnapshot({
        enrollment: created,
        snap: nextSnap,
        actor,
        allocateCertSeq,
      });
      nextSnap = {
        ...nextSnap,
        enrollments: nextSnapEnrollReplace(nextSnap.enrollments, nextId, reconciled.enrollment),
      };
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(nextSnap, "ADD_ENROLLMENT", "user_enrollments", {}, { id: nextId, fullName, moduleId }, String(nextId)),
      };
      return { ok: true, data: reconciled.enrollment, nextSnap };
    }

    case "IMPORT_ENROLLMENTS_BATCH": {
      if (!hasPermission(actor.role, "manage_enrollments")) {
        return fail("Izin impor data peserta ditolak.");
      }
      const rows = Array.isArray(p.rows)
        ? (p.rows as Array<Partial<UserTrainingEnrollment>>)
        : [];
      if (rows.length === 0) return fail("Data impor kosong.");
      let currentMaxId = snap.enrollments.reduce((mx, e) => Math.max(mx, e.id), 0);
      const inserted: UserTrainingEnrollment[] = [];
      const nextUsers = [...snap.users];
      for (const r of rows.slice(0, 500)) {
        const fullName = sanitizePlainText(r.fullName, 140);
        const mod = snap.modules.find((m) => m.id === Number(r.moduleId));
        if (!fullName || !mod) continue;
        currentMaxId += 1;
        const linkedUser = r.traineeId
          ? nextUsers.find((u) => u.id === String(r.traineeId))
          : nextUsers.find((u) => u.fullName.trim().toLowerCase() === fullName.toLowerCase());
        const resolvedTraineeId =
          linkedUser?.id ||
          sanitizePlainText(r.traineeId || `imp-${currentMaxId}`, 64) ||
          `imp-${currentMaxId}`;
        const durVal = Math.max(1, Number(r.durationValue || mod.standardHours || 8));
        const durUnit = (r.durationUnit || "Hour") as DurationUnitType;
        const gender = r.gender === "Female" ? "Female" : "Male";
        const phoneNumber = sanitizePlainText(r.phoneNumber || linkedUser?.phoneNumber || "-", 32);
        const companyId = Number(r.companyId || linkedUser?.companyId || 1);
        const placementId = Number(r.placementId || linkedUser?.placementId || 1);
        const jobPositionId = Number(r.jobPositionId || linkedUser?.jobPositionId || 1);
        const jobLevelId = Number(r.jobLevelId || linkedUser?.jobLevelId || 1);
        if (!linkedUser) {
          nextUsers.push(
            buildExternalTraineeUser({
              traineeId: resolvedTraineeId,
              fullName,
              phoneNumber,
              companyId,
              placementId,
              jobPositionId,
              jobLevelId,
              gender,
            })
          );
        }
        inserted.push({
          id: currentMaxId,
          traineeId: resolvedTraineeId,
          fullName,
          phoneNumber,
          jobPositionId,
          jobLevelId,
          placementId,
          gender,
          companyId,
          trainingNameId: Number(r.trainingNameId || mod.trainingNameId),
          method: (r.method || "Offline") as TrainingMethod,
          status:
            r.status && ["Pending", "On Progress"].includes(r.status) ? r.status : "Pending",
          trainerId: String(r.trainerId || mod.ownerTrainerId || "u-trainer-1"),
          durationValue: durVal,
          durationUnit: durUnit,
          hours: Number(r.hours) > 0 ? Number(r.hours) : convertDurationToHours(durVal, durUnit),
          moduleId: mod.id,
          finalGrade: 0,
          quizScores: { ...DEFAULT_ZERO_WEIGHTS },
          completedMaterialIds: [],
          materialNotes: {},
          proctoringViolations: [],
          isPassed: false,
          enrolledAt: formatDateTimeNow().slice(0, 10),
        });
      }
      if (inserted.length === 0) return fail("Tidak ada baris impor yang valid (pastikan nama & moduleId valid).");
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        users: nextUsers,
        enrollments: [...snap.enrollments, ...inserted],
      };
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(nextSnap, "IMPORT_ENROLLMENTS_BATCH", "user_enrollments", {}, { count: inserted.length }),
      };
      return { ok: true, data: inserted.length, nextSnap };
    }

    case "UPDATE_ENROLLMENT": {
      if (!hasPermission(actor.role, "manage_enrollments")) {
        return fail("Izin memperbarui data enrollment ditolak.");
      }
      const enrollmentId = Number(p.id || p.enrollmentId);
      const existing = snap.enrollments.find((e) => e.id === enrollmentId);
      if (!existing) return fail("Data enrollment tidak ditemukan.");

      const rawPatch = (p.patch || {}) as Record<string, unknown>;
      // Explicitly validate status if patched
      if (rawPatch.status !== undefined) {
        const stCheck = validateEnrollmentStatusPatch({
          enrollmentId,
          status: rawPatch.status,
        });
        if (!stCheck.ok) return fail(stCheck.error || "Status enrollment tidak valid.");
      }

      // Strict field whitelist — prevent mass-assignment on isPassed, finalGrade, certificateNumber, traineeId
      const nextDurVal =
        rawPatch.durationValue !== undefined
          ? Math.max(1, Number(rawPatch.durationValue))
          : existing.durationValue;
      const nextDurUnit =
        rawPatch.durationUnit !== undefined
          ? (rawPatch.durationUnit as DurationUnitType)
          : existing.durationUnit;
      const nextHours =
        rawPatch.hours !== undefined && Number(rawPatch.hours) > 0
          ? Number(rawPatch.hours)
          : rawPatch.durationValue !== undefined || rawPatch.durationUnit !== undefined
            ? convertDurationToHours(nextDurVal, nextDurUnit)
            : existing.hours;

      const safePatched: UserTrainingEnrollment = {
        ...existing,
        fullName:
          rawPatch.fullName !== undefined
            ? sanitizePlainText(rawPatch.fullName, 140) || existing.fullName
            : existing.fullName,
        phoneNumber:
          rawPatch.phoneNumber !== undefined
            ? sanitizePlainText(rawPatch.phoneNumber, 32)
            : existing.phoneNumber,
        jobPositionId:
          rawPatch.jobPositionId !== undefined
            ? Number(rawPatch.jobPositionId)
            : existing.jobPositionId,
        jobLevelId:
          rawPatch.jobLevelId !== undefined
            ? Number(rawPatch.jobLevelId)
            : existing.jobLevelId,
        placementId:
          rawPatch.placementId !== undefined
            ? Number(rawPatch.placementId)
            : existing.placementId,
        gender:
          rawPatch.gender === "Female" || rawPatch.gender === "Male"
            ? rawPatch.gender
            : existing.gender,
        companyId:
          rawPatch.companyId !== undefined ? Number(rawPatch.companyId) : existing.companyId,
        trainingNameId:
          rawPatch.trainingNameId !== undefined
            ? Number(rawPatch.trainingNameId)
            : existing.trainingNameId,
        method:
          rawPatch.method && ["Online", "Offline", "Hybrid"].includes(String(rawPatch.method))
            ? (rawPatch.method as TrainingMethod)
            : existing.method,
        status:
          rawPatch.status !== undefined
            ? (rawPatch.status as EnrollmentStatus)
            : existing.status,
        trainerId:
          rawPatch.trainerId !== undefined ? String(rawPatch.trainerId) : existing.trainerId,
        durationValue: nextDurVal,
        durationUnit: nextDurUnit,
        hours: nextHours,
        trainerFeedback:
          rawPatch.trainerFeedback !== undefined
            ? sanitizePlainText(rawPatch.trainerFeedback, 800)
            : existing.trainerFeedback,
      };

      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        enrollments: nextSnapEnrollReplace(snap.enrollments, enrollmentId, safePatched),
      };
      const reconciled = reconcileSingleEnrollmentInSnapshot({
        enrollment: safePatched,
        snap: nextSnap,
        actor,
        allocateCertSeq,
        grandfatherCompleted: safePatched.status === "Completed",
      });
      nextSnap = {
        ...nextSnap,
        enrollments: nextSnapEnrollReplace(nextSnap.enrollments, enrollmentId, reconciled.enrollment),
      };
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(
          nextSnap,
          "UPDATE_ENROLLMENT",
          "user_enrollments",
          { status: existing.status, method: existing.method },
          { status: reconciled.enrollment.status, method: reconciled.enrollment.method },
          String(enrollmentId)
        ),
      };
      return { ok: true, data: reconciled.enrollment, nextSnap };
    }

    case "DELETE_ENROLLMENT": {
      if (!hasPermission(actor.role, "manage_enrollments")) {
        return fail("Izin menghapus data enrollment ditolak.");
      }
      const enrollmentId = Number(p.id || p.enrollmentId);
      const existing = snap.enrollments.find((e) => e.id === enrollmentId);
      if (!existing) return fail("Enrollment tidak ditemukan.");
      if (existing.certificateStatus === "valid" && actor.role !== "kepala_admin") {
        return fail("Peserta sudah bersertifikat valid. Hanya Kepala Admin yang dapat menghapus enrollment ini.");
      }

      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        enrollments: snap.enrollments.filter((e) => e.id !== enrollmentId),
        schedules: snap.schedules.map((s) => ({
          ...s,
          participantEnrollmentIds: (s.participantEnrollmentIds || []).filter(
            (eid) => eid !== enrollmentId
          ),
        })),
        quizAttemptSessions: (snap.quizAttemptSessions || []).filter(
          (a) => a.enrollmentId !== enrollmentId
        ),
      };
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(nextSnap, "DELETE_ENROLLMENT", "user_enrollments", { id: enrollmentId, fullName: existing.fullName }, {}, String(enrollmentId)),
      };
      return { ok: true, nextSnap };
    }

    case "BULK_UPDATE_ENROLLMENT_STATUS": {
      if (!hasPermission(actor.role, "manage_enrollments")) {
        return fail("Izin mengubah status peserta secara massal ditolak.");
      }
      const ids = Array.isArray(p.ids) ? p.ids.map(Number) : [];
      const status = p.status as EnrollmentStatus;
      if (
        !["Pending", "On Progress", "Completed", "Suspended", "Failed", "Cancelled"].includes(status)
      ) {
        return fail("Status target tidak valid.");
      }
      let nextSnap: LMSStoreSnapshot = { ...snap };
      for (const eid of ids) {
        const enr = nextSnap.enrollments.find((e) => e.id === eid);
        if (!enr) continue;
        const patched: UserTrainingEnrollment = { ...enr, status };
        const reconciled = reconcileSingleEnrollmentInSnapshot({
          enrollment: patched,
          snap: nextSnap,
          actor,
          allocateCertSeq,
          grandfatherCompleted: status === "Completed",
        });
        nextSnap = {
          ...nextSnap,
          enrollments: nextSnapEnrollReplace(nextSnap.enrollments, eid, reconciled.enrollment),
        };
      }
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(nextSnap, "BULK_UPDATE_STATUS", "user_enrollments", {}, { count: ids.length, status }),
      };
      return { ok: true, nextSnap };
    }

    /* ------------------- CERTIFICATES GOVERNANCE ------------------- */
    case "REVOKE_CERTIFICATE": {
      if (!hasPermission(actor.role, "manage_certificates")) {
        return fail("Hanya Admin/Kepala Admin yang berwenang mencabut e-sertifikat.");
      }
      const enrollmentId = Number(p.enrollmentId);
      const reason = sanitizePlainText(p.reason, 400);
      if (reason.length < 5) {
        return fail("Alasan pencabutan sertifikat minimal 5 karakter wajib diisi.");
      }
      const enr = snap.enrollments.find((e) => e.id === enrollmentId);
      if (!enr || !enr.certificateNumber) {
        return fail("Sertifikat peserta tidak ditemukan.");
      }
      const nowStr = formatDateTimeNow();
      const history = [...(enr.certificateHistory || [])];
      history.push({
        id: history.length + 1,
        serial: enr.certificateNumber,
        eventType: "revoked",
        actorId: actor.id,
        actorName: actor.fullName,
        reason,
        timestamp: nowStr,
      });

      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        enrollments: snap.enrollments.map((e) =>
          e.id === enrollmentId
            ? {
              ...e,
              isPassed: false,
              status:
                e.status === "Cancelled" || e.status === "Suspended"
                  ? e.status
                  : ("On Progress" as EnrollmentStatus),
              certificateStatus: "revoked",
              certificateRevokedAt: nowStr.slice(0, 10),
              certificateRevokedReason: reason,
              certificateHistory: history,
            }
            : e
        ),
      };
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(
          nextSnap,
          "REVOKE_CERTIFICATE",
          "user_enrollments",
          { certificateNumber: enr.certificateNumber, certificateStatus: enr.certificateStatus },
          { certificateStatus: "revoked", reason },
          String(enrollmentId),
          reason
        ),
      };
      return { ok: true, nextSnap };
    }

    case "REISSUE_CERTIFICATE": {
      if (!hasPermission(actor.role, "manage_certificates")) {
        return fail("Hanya Admin/Kepala Admin yang berwenang menerbitkan ulang e-sertifikat.");
      }
      const enrollmentId = Number(p.enrollmentId);
      const enr = snap.enrollments.find((e) => e.id === enrollmentId);
      if (!enr) return fail("Enrollment tidak ditemukan.");
      const mod = snap.modules.find((m) => m.id === enr.moduleId);
      const modMats = snap.materials.filter((m) => m.moduleId === enr.moduleId);
      const modPkgs = snap.quizPackages.filter(
        (pkg) => pkg.moduleId === enr.moduleId || pkg.linkedModuleIds?.includes(enr.moduleId)
      );
      const weights = snap.moduleWeights[enr.moduleId] || DEFAULT_ZERO_WEIGHTS;
      const evalRes = evaluateCompletionAndCertificate({
        enrollment: enr,
        module: mod,
        moduleMaterials: modMats,
        quizPackages: modPkgs,
        weights,
        submissions: snap.assessmentSubmissions,
        schedules: snap.schedules,
      });

      if (!evalRes.isEligibleForCompletion) {
        const failedReq = evalRes.requirements.find((r) => !r.met);
        return fail(
          `Peserta belum memenuhi syarat kelulusan penuh: ${failedReq?.label || "Cek kelengkapan modul"} (${failedReq?.detail || ""}).`
        );
      }

      const seq = allocateCertSeq();
      const newSerial = formatCertificateSerial(enr.id, new Date().getFullYear(), seq);
      const nowStr = formatDateTimeNow();
      const reason = sanitizePlainText(p.reason || "Penerbitan ulang e-sertifikat tervalidasi", 300);
      const history = [...(enr.certificateHistory || [])];
      if (enr.certificateNumber && enr.certificateStatus !== "revoked") {
        history.push({
          id: history.length + 1,
          serial: enr.certificateNumber,
          eventType: "revoked",
          actorId: actor.id,
          actorName: actor.fullName,
          reason: `Digantikan oleh sertifikat baru ${newSerial}`,
          timestamp: nowStr,
        });
      }
      history.push({
        id: history.length + 1,
        serial: newSerial,
        eventType: "reissued",
        actorId: actor.id,
        actorName: actor.fullName,
        reason,
        timestamp: nowStr,
      });

      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        enrollments: snap.enrollments.map((e) =>
          e.id === enrollmentId
            ? {
              ...e,
              status: "Completed",
              isPassed: true,
              certificateNumber: newSerial,
              certificateStatus: "valid",
              certificateIssuedAt: nowStr.slice(0, 10),
              certificateRevokedAt: undefined,
              certificateRevokedReason: undefined,
              certificateHistory: history,
            }
            : e
        ),
      };
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(
          nextSnap,
          "REISSUE_CERTIFICATE",
          "user_enrollments",
          { previousSerial: enr.certificateNumber },
          { certificateNumber: newSerial, certificateStatus: "valid" },
          String(enrollmentId),
          reason
        ),
      };
      return { ok: true, data: newSerial, nextSnap };
    }

    /* ------------------- LEARNING MATERIALS PROGRESS, NOTES & PROCTORING ------------------- */
    case "RECORD_MATERIAL_PROGRESS": {
      const enrollmentId = Number(p.enrollmentId);
      const materialId = Number(p.materialId);
      const watchedSeconds = Math.max(0, Math.round(Number(p.watchedSeconds || 0)));
      const progressPercent = Math.min(100, Math.max(0, Math.round(Number(p.progressPercent || 0))));
      const eventType =
        p.eventType === "media_heartbeat" ? "media_heartbeat" : "viewed";

      const enr = snap.enrollments.find((e) => e.id === enrollmentId);
      const mat = snap.materials.find((m) => m.id === materialId);
      if (!enr || !mat || mat.moduleId !== enr.moduleId) {
        return fail("Enrollment atau materi tidak valid.");
      }
      if (!canMutateEnrollmentAsStaffOrOwner(actor, enr)) {
        return fail("Akses enrollment ditolak.");
      }

      const mod = snap.modules.find((m) => m.id === enr.moduleId);
      const modMats = snap.materials.filter((m) => m.moduleId === enr.moduleId);
      const traineeEnrs = snap.enrollments.filter((e) => e.traineeId === enr.traineeId);
      const lockState = evaluateMaterialLockState({
        material: mat,
        module: mod,
        moduleMaterials: modMats,
        completedMaterialIds: enr.completedMaterialIds || [],
        enrollmentId: enr.id,
        enrollment: enr,
        submissions: snap.assessmentSubmissions.filter((s) => s.enrollmentId === enr.id),
        quizPackages: snap.quizPackages,
        learningAssignments: snap.learningAssignments || [],
        allEnrollments: traineeEnrs,
        schedules: snap.schedules,
      });
      if (lockState.locked && actor.role === "trainee") {
        return fail(lockState.reason || "Materi ini masih terkunci.");
      }

      const nextLogs = snap.materialProgressLogs || [];
      const nextLogId = nextLogs.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
      const newLog = {
        id: nextLogId,
        enrollmentId: enr.id,
        userId: enr.traineeId,
        moduleId: enr.moduleId,
        materialId: mat.id,
        eventType: eventType as "viewed" | "media_heartbeat",
        watchedSeconds,
        progressPercent,
        detail: `${mat.contentType}: ${mat.materialTitle}`,
        createdAt: formatDateTimeNow(),
      };
      const nextStatus: EnrollmentStatus =
        enr.status === "Pending" ? "On Progress" : enr.status;

      const nextSnap: LMSStoreSnapshot = {
        ...snap,
        enrollments: snap.enrollments.map((e) =>
          e.id === enrollmentId ? { ...e, status: nextStatus } : e
        ),
        materialProgressLogs: [newLog, ...nextLogs].slice(0, 1500),
      };
      return { ok: true, data: newLog, nextSnap };
    }

    case "TOGGLE_MATERIAL_COMPLETE": {
      const enrollmentId = Number(p.enrollmentId);
      const materialId = Number(p.materialId);
      const enr = snap.enrollments.find((e) => e.id === enrollmentId);
      const mat = snap.materials.find((m) => m.id === materialId);
      if (!enr || !mat) return fail("Enrollment atau materi tidak ditemukan.");
      if (mat.moduleId !== enr.moduleId) {
        return fail("Materi tidak berasal dari modul enrollment ini.");
      }
      if (enr.status === "Cancelled" || enr.status === "Suspended") {
        return fail(`Enrollment berstatus ${enr.status} tidak dapat memperbarui progres.`);
      }
      if (!canMutateEnrollmentAsStaffOrOwner(actor, enr)) {
        return fail("Akses ditolak untuk enrollment ini.");
      }
      if (
        actor.role === "trainee" &&
        (mat.contentType === "Quiz" || mat.contentType === "Exam" || Boolean(mat.isExam))
      ) {
        return fail("Penyelesaian Quiz/Ujian Akhir hanya dicatat otomatis setelah submit evaluasi.");
      }

      const mod = snap.modules.find((m) => m.id === enr.moduleId);
      if (actor.role === "trainee" && (!mod || resolveModuleApprovalStatus(mod) !== "Approved")) {
        return fail("Modul pelatihan belum mendapatkan persetujuan Head Admin.");
      }

      const modMats = snap.materials
        .filter((m) => m.moduleId === enr.moduleId)
        .sort((a, b) => a.sequenceOrder - b.sequenceOrder);
      const traineeEnrs = snap.enrollments.filter((e) => e.traineeId === enr.traineeId);

      const currentCompleted = [...(enr.completedMaterialIds || [])];
      const isAlreadyDone = currentCompleted.includes(materialId);
      if (!isAlreadyDone && actor.role === "trainee") {
        const prereq = mod
          ? checkModulePrerequisites({
              module: mod,
              modules: snap.modules,
              traineeEnrollments: traineeEnrs,
            })
          : { ok: true, missingModules: [] };
        if (!prereq.ok) {
          return fail(
            `Prasyarat modul belum selesai: ${prereq.missingModules
              .map((m) => m.moduleTitle)
              .join(", ")}`
          );
        }
        const lockState = evaluateMaterialLockState({
          material: mat,
          module: mod,
          moduleMaterials: modMats,
          completedMaterialIds: currentCompleted,
          enrollmentId: enr.id,
          enrollment: enr,
          submissions: snap.assessmentSubmissions.filter((s) => s.enrollmentId === enr.id),
          quizPackages: snap.quizPackages,
          learningAssignments: snap.learningAssignments || [],
          allEnrollments: traineeEnrs,
          schedules: snap.schedules,
        });
        if (lockState.locked) {
          return fail(lockState.reason || "Materi ini masih terkunci.");
        }
      }

      if (isAlreadyDone && actor.role === "trainee") {
        const hasCompletedLater = modMats.some(
          (later) =>
            later.sequenceOrder > mat.sequenceOrder &&
            currentCompleted.includes(later.id)
        );
        if (hasCompletedLater) {
          return fail(
            "Materi tidak dapat dibatalkan selesai karena materi lanjutan sudah diselesaikan."
          );
        }
      }

      const nextCompleted = isAlreadyDone
        ? currentCompleted.filter((id) => id !== materialId)
        : [...currentCompleted, materialId];
      const nextStatus: EnrollmentStatus =
        nextCompleted.length > 0 && enr.status === "Pending" ? "On Progress" : enr.status;

      const prevLogs = snap.materialProgressLogs || [];
      const nextLogId = prevLogs.reduce((mx, x) => Math.max(mx, x.id), 0) + 1;
      const newLogEntry = {
        id: nextLogId,
        enrollmentId: enr.id,
        userId: enr.traineeId,
        moduleId: enr.moduleId,
        materialId: mat.id,
        eventType: (isAlreadyDone ? "uncompleted" : "completed") as
          | "uncompleted"
          | "completed",
        watchedSeconds: Math.max(0, Math.round(Number(p.watchedSeconds || 0))),
        progressPercent: isAlreadyDone ? 0 : 100,
        detail: `${mat.contentType}: ${mat.materialTitle}`,
        createdAt: formatDateTimeNow(),
      };

      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        enrollments: snap.enrollments.map((e) =>
          e.id === enrollmentId
            ? { ...e, completedMaterialIds: nextCompleted, status: nextStatus }
            : e
        ),
        materialProgressLogs: [newLogEntry, ...prevLogs].slice(0, 1500),
      };
      const patched = nextSnap.enrollments.find((e) => e.id === enrollmentId)!;
      const reconciled = reconcileSingleEnrollmentInSnapshot({
        enrollment: patched,
        snap: nextSnap,
        actor,
        allocateCertSeq,
      });
      nextSnap = {
        ...nextSnap,
        enrollments: nextSnapEnrollReplace(nextSnap.enrollments, enrollmentId, reconciled.enrollment),
      };
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(nextSnap, "TOGGLE_MATERIAL_PROGRESS", "user_enrollments", {}, { enrollmentId, materialId, completed: !isAlreadyDone }, String(enrollmentId)),
      };
      return { ok: true, nextSnap };
    }

    case "SAVE_MATERIAL_NOTE": {
      const enrollmentId = Number(p.enrollmentId);
      const materialId = Number(p.materialId);
      const note = sanitizePlainText(p.note, 2000);
      const enr = snap.enrollments.find((e) => e.id === enrollmentId);
      if (!enr) return fail("Enrollment tidak ditemukan.");
      if (!canMutateEnrollmentAsStaffOrOwner(actor, enr)) {
        return fail("Akses catatan peserta ditolak.");
      }

      const prevPersonal = snap.personalNotesByUserMaterial || {};
      const userNotes = { ...(prevPersonal[enr.traineeId] || {}) };
      if (!note) delete userNotes[materialId];
      else userNotes[materialId] = note;

      const enrNotes = { ...(enr.materialNotes || {}) };
      if (!note) delete enrNotes[materialId];
      else enrNotes[materialId] = note;

      const nextSnap: LMSStoreSnapshot = {
        ...snap,
        personalNotesByUserMaterial: {
          ...prevPersonal,
          [enr.traineeId]: userNotes,
        },
        enrollments: snap.enrollments.map((e) =>
          e.id === enrollmentId ? { ...e, materialNotes: enrNotes } : e
        ),
      };
      return { ok: true, nextSnap };
    }

    case "RECORD_PROCTORING_VIOLATION": {
      const enrollmentId = Number(p.enrollmentId);
      const type = sanitizePlainText(p.type || "Pelanggaran Fokus Ujian", 160);
      const enr = snap.enrollments.find((e) => e.id === enrollmentId);
      if (!enr) return fail("Enrollment tidak ditemukan.");
      if (!canMutateEnrollmentAsStaffOrOwner(actor, enr)) {
        return fail("Akses ditolak.");
      }
      const list = [...(enr.proctoringViolations || [])];
      const item = {
        id: list.reduce((mx, v) => Math.max(mx, v.id), 0) + 1,
        type,
        timestamp: formatDateTimeNow(),
      };
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        enrollments: snap.enrollments.map((e) =>
          e.id === enrollmentId
            ? { ...e, proctoringViolations: [...list, item].slice(-50) }
            : e
        ),
      };
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(nextSnap, "PROCTORING_VIOLATION", "user_enrollments", {}, item, String(enrollmentId)),
      };
      return { ok: true, nextSnap };
    }

    case "CLEAR_PROCTORING_VIOLATIONS": {
      if (
        !hasPermission(actor.role, "manage_enrollments") &&
        !hasPermission(actor.role, "grade_manual")
      ) {
        return fail("Hanya Admin/Trainer yang berwenang mereset log proctoring.");
      }
      const enrollmentId = Number(p.enrollmentId);
      const enr = snap.enrollments.find((e) => e.id === enrollmentId);
      if (!enr) return fail("Enrollment tidak ditemukan.");
      if (
        !canGradeModuleOrEnrollment(
          actor,
          snap,
          snap.modules.find((m) => m.id === enr.moduleId),
          enr
        )
      ) {
        return fail("Anda hanya dapat mereset log proctoring untuk modul yang Anda ampu.");
      }
      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        enrollments: snap.enrollments.map((e) =>
          e.id === enrollmentId ? { ...e, proctoringViolations: [] } : e
        ),
      };
      nextSnap = {
        ...nextSnap,
        auditLogs: audit(nextSnap, "CLEAR_PROCTORING", "user_enrollments", { count: enr.proctoringViolations?.length || 0 }, {}, String(enrollmentId)),
      };
      return { ok: true, nextSnap };
    }

    /* ------------------- LEGACY TRAINING REPORTS (DISABLED) ------------------- */
    case "ADD_REPORT":
    case "VERIFY_REPORT":
    case "DELETE_REPORT":
    case "GENERATE_REPORTS_FROM_USER_DATA": {
      return fail("Fitur Laporan & Weekly TC telah dinonaktifkan dan dihapus dari database.");
    }

    default:
      return null;
  }
}

function nextSnapEnrollReplace(
  list: UserTrainingEnrollment[],
  id: number,
  replacement: UserTrainingEnrollment
): UserTrainingEnrollment[] {
  return list.map((e) => (e.id === id ? replacement : e));
}

export { reconcileModuleEnrollmentsInSnapshot };
