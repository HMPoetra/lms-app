import type {
  AssessmentDistributionSnapshot,
  LearningActivityConfig,
  LearningActivityType,
  LMSStoreSnapshot,
  ModuleQuizPackage,
  RubricCriterion,
  UserAccount,
} from "./lms-types";
import { hasPermission } from "./lms-rbac";
import { resolveQuizPackageApprovalStatus } from "./lms-approval";
import {
  normalizeInvitationRule,
  resolveInvitedUsersFromRule,
} from "./lms-audience";
import {
  DEFAULT_ZERO_WEIGHTS,
  formatDateTimeNow,
  QUIZ_CATEGORIES,
} from "./lms-engine";
import { sanitizePlainText, validateSafeUrl } from "./lms-validation";
import { maybeResetQuizApprovalOnEdit } from "./server-actions-approval";
import {
  appendAuditInSnapshot,
  reconcileModuleEnrollmentsInSnapshot,
  reconcileSingleEnrollmentInSnapshot,
  ServerActionOutcome,
} from "./server-reconcile";

function fail(error: string): ServerActionOutcome {
  return { ok: false, error };
}

function canManagePackageScope(
  actor: UserAccount,
  pkg: ModuleQuizPackage,
  snap: LMSStoreSnapshot
): boolean {
  if (actor.role === "kepala_admin") return true;
  if (!hasPermission(actor.role, "manage_quiz") && !hasPermission(actor.role, "manage_assessment_distribution")) {
    return false;
  }
  if (actor.role === "admin") return true;
  if (pkg.createdBy === actor.id) return true;
  const linked = (pkg.linkedModuleIds || []).filter((id) => Number.isInteger(id) && id > 0);
  if (linked.length === 0 && pkg.moduleId > 0) {
    const mod = snap.modules.find((m) => m.id === pkg.moduleId);
    return Boolean(mod && (mod.ownerTrainerId === actor.id || mod.createdBy === actor.id));
  }
  return (
    linked.length > 0 &&
    linked.every((mid) => {
      const mod = snap.modules.find((m) => m.id === mid);
      return Boolean(mod && (mod.ownerTrainerId === actor.id || mod.createdBy === actor.id));
    })
  );
}

export function handleAssessmentAction(params: {
  action: string;
  payload: Record<string, unknown>;
  snap: LMSStoreSnapshot;
  actor: UserAccount;
  allocateCertSeq: () => number;
}): ServerActionOutcome | null {
  const { action, payload: p, snap, actor, allocateCertSeq } = params;

  switch (action) {
    case "PUBLISH_ASSESSMENT_DISTRIBUTION": {
      if (!hasPermission(actor.role, "manage_assessment_distribution")) {
        return fail("Anda tidak memiliki izin mempublikasikan distribusi assessment.");
      }
      const pkgId = String(p.quizPackageId || "");
      const pkg = snap.quizPackages.find((x) => x.id === pkgId);
      if (!pkg) return fail("Paket assessment tidak ditemukan.");
      if (!canManagePackageScope(actor, pkg, snap)) {
        return fail("Anda tidak berwenang mendistribusikan assessment modul lain.");
      }
      if (resolveQuizPackageApprovalStatus(pkg) !== "Approved") {
        return fail(
          "Assessment harus berstatus Approved dari Head Admin sebelum dipublikasikan ke peserta."
        );
      }

      const rule = {
        ...normalizeInvitationRule(p.targetConfig ?? p.invitedAudience),
        updatedAt: formatDateTimeNow(),
        updatedBy: actor.fullName,
      };
      const matched = resolveInvitedUsersFromRule({
        rule,
        users: snap.users,
        jobPositions: snap.jobPositions,
        context: {
          enrollments: snap.enrollments,
          tieredPrograms: snap.tieredPrograms,
          schedules: snap.schedules,
        },
      });
      // Deduplicate user IDs strictly
      const matchedUserIds = Array.from(new Set(matched.map((m) => m.user.id)));
      const nowFull = formatDateTimeNow();

      const snapshotEntry: AssessmentDistributionSnapshot = {
        id: `dist-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        quizPackageId: pkg.id,
        moduleId: pkg.moduleId,
        title: pkg.title,
        category: pkg.category,
        activityType: pkg.activityType,
        targetConfig: rule,
        matchedUserIds,
        matchedCount: matchedUserIds.length,
        status: "published",
        publishedBy: actor.id,
        publishedByName: actor.fullName,
        publishedAt: nowFull,
        notes: p.notes ? sanitizePlainText(p.notes, 300) : undefined,
      };

      const prevDists = (snap.assessmentDistributions || []).map((d) =>
        d.quizPackageId === pkg.id && d.status === "published"
          ? { ...d, status: "superseded" as const }
          : d
      );

      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        quizPackages: snap.quizPackages.map((x) =>
          x.id === pkg.id ? { ...x, invitedAudience: rule } : x
        ),
        assessmentDistributions: [...prevDists, snapshotEntry].slice(-1000),
      };

      // Deduplicated auto-enrollment to linked modules if explicitly requested
      const linkedMods = Array.from(
        new Set([
          ...(pkg.linkedModuleIds || []),
          ...(pkg.moduleId > 0 ? [pkg.moduleId] : []),
        ].filter((id) => id > 0))
      );
      let enrolledCount = 0;
      if (p.autoEnrollLinkedModules !== false && linkedMods.length > 0 && matchedUserIds.length > 0) {
        let nextEnrId = nextSnap.enrollments.reduce((mx, e) => Math.max(mx, e.id), 0);
        const enrCopy = [...nextSnap.enrollments];
        const today = nowFull.slice(0, 10);
        for (const mid of linkedMods) {
          const mod = nextSnap.modules.find((m) => m.id === mid);
          if (!mod) continue;
          for (const { user } of matched) {
            const exists = enrCopy.some(
              (e) => e.traineeId === user.id && e.moduleId === mid && e.status !== "Cancelled"
            );
            if (exists) continue;
            nextEnrId += 1;
            const rec = reconcileSingleEnrollmentInSnapshot({
              enrollment: {
                id: nextEnrId,
                traineeId: user.id,
                fullName: user.fullName,
                phoneNumber: user.phoneNumber || "-",
                jobPositionId: user.jobPositionId,
                jobLevelId: user.jobLevelId,
                placementId: user.placementId,
                gender: user.gender || "Male",
                companyId: user.companyId,
                trainingNameId: mod.trainingNameId,
                method: "Online",
                status: "On Progress",
                trainerId: mod.ownerTrainerId || actor.id,
                durationValue: mod.standardHours || 8,
                durationUnit: "Hour",
                hours: mod.standardHours || 8,
                moduleId: mid,
                finalGrade: 0,
                quizScores: { ...DEFAULT_ZERO_WEIGHTS },
                completedMaterialIds: [],
                materialNotes: {},
                proctoringViolations: [],
                isPassed: false,
                enrolledAt: today,
              },
              snap: nextSnap,
              actor,
              allocateCertSeq,
            });
            enrCopy.push(rec.enrollment);
            enrolledCount += 1;
          }
        }
        if (enrolledCount > 0) {
          nextSnap = { ...nextSnap, enrollments: enrCopy };
        }
      }

      nextSnap = {
        ...nextSnap,
        auditLogs: appendAuditInSnapshot(
          nextSnap,
          actor,
          "PUBLISH_ASSESSMENT_DISTRIBUTION",
          "assessment_distributions",
          {},
          {
            distributionId: snapshotEntry.id,
            quizPackageId: pkg.id,
            matchedCount: matchedUserIds.length,
            enrolledCount,
          },
          snapshotEntry.id,
          `Distribusi assessment "${pkg.title}" dikunci untuk ${matchedUserIds.length} peserta.`
        ),
      };

      return {
        ok: true,
        data: { distribution: snapshotEntry, enrolledCount },
        nextSnap,
      };
    }

    case "UPSERT_TTS_CONFIG": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const pkgId = String(p.quizPackageId || "");
      const existing = snap.quizPackages.find((x) => x.id === pkgId);
      if (!existing) return fail("Paket TTS tidak ditemukan.");
      if (!canManagePackageScope(actor, existing, snap)) return fail("Izin ditolak.");

      let nextAttachment = existing.attachmentUrl;
      if (p.attachmentUrl !== undefined) {
        const raw = String(p.attachmentUrl || "").trim();
        if (raw) {
          const check = validateSafeUrl(raw);
          if (!check.ok) return fail(check.error || "URL file pendukung TTS tidak valid.");
          nextAttachment = check.data;
        } else {
          nextAttachment = undefined;
        }
      }

      const rubricRaw = Array.isArray(p.rubricCriteria)
        ? (p.rubricCriteria as RubricCriterion[])
            .map((rc, i) => ({
              id: sanitizePlainText(rc.id || `rc-${i + 1}`, 48),
              title: sanitizePlainText(rc.title, 120),
              maxPoints: Math.max(1, Number(rc.maxPoints || 25)),
              weight: Math.max(0, Math.min(100, Number(rc.weight ?? 0))),
              description: rc.description ? sanitizePlainText(rc.description, 300) : undefined,
            }))
            .filter((rc) => rc.title)
        : existing.rubricCriteria;

      const updated: ModuleQuizPackage = {
        ...existing,
        attachmentUrl: nextAttachment,
        submissionFormat:
          typeof p.submissionFormat === "string"
            ? (p.submissionFormat as ModuleQuizPackage["submissionFormat"])
            : existing.submissionFormat || "mixed",
        dueAt: p.dueAt !== undefined ? sanitizePlainText(p.dueAt, 40) || undefined : existing.dueAt,
        rubricCriteria: rubricRaw,
        instructions:
          p.instructions !== undefined
            ? sanitizePlainText(p.instructions, 1200)
            : existing.instructions,
        description:
          p.description !== undefined
            ? sanitizePlainText(p.description, 1000)
            : existing.description,
      };

      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        quizPackages: snap.quizPackages.map((x) => (x.id === pkgId ? updated : x)),
      };
      nextSnap = maybeResetQuizApprovalOnEdit({
        snap: nextSnap,
        quizPackageId: pkgId,
        actor,
        reason: `Perubahan rubrik/konfigurasi TTS "${updated.title}" memerlukan persetujuan ulang Head Admin.`,
      });
      nextSnap = {
        ...nextSnap,
        auditLogs: appendAuditInSnapshot(
          nextSnap,
          actor,
          "UPSERT_TTS_CONFIG",
          "quiz_packages",
          { dueAt: existing.dueAt },
          { dueAt: updated.dueAt, rubricCount: rubricRaw?.length || 0 },
          pkgId
        ),
      };
      return { ok: true, data: updated, nextSnap };
    }

    case "UPSERT_GAMES_ACTIVITY_CONFIG": {
      if (!hasPermission(actor.role, "manage_quiz")) return fail("Izin ditolak.");
      const pkgId = String(p.quizPackageId || "");
      const existing = snap.quizPackages.find((x) => x.id === pkgId);
      if (!existing) return fail("Paket Games / Learning Activity tidak ditemukan.");
      if (!canManagePackageScope(actor, existing, snap)) return fail("Izin ditolak.");

      const cfg = (p.gamesConfig || {}) as LearningActivityConfig;
      const actType = (p.activityType || cfg.activityType || existing.activityType || "sop_ordering") as LearningActivityType;

      const updated: ModuleQuizPackage = {
        ...existing,
        activityType: actType,
        difficulty:
          typeof p.difficulty === "string" && ["Mudah", "Sedang", "Sulit"].includes(p.difficulty)
            ? (p.difficulty as ModuleQuizPackage["difficulty"])
            : existing.difficulty,
        estimatedMinutes:
          p.estimatedMinutes !== undefined
            ? Math.max(0, Math.min(300, Math.round(Number(p.estimatedMinutes))))
            : existing.estimatedMinutes,
        passingGrade:
          p.passingGrade !== undefined
            ? Math.min(100, Math.max(40, Math.round(Number(p.passingGrade))))
            : existing.passingGrade,
        gamesConfig: {
          ...cfg,
          activityType: actType,
          difficulty:
            typeof p.difficulty === "string" && ["Mudah", "Sedang", "Sulit"].includes(p.difficulty)
              ? (p.difficulty as ModuleQuizPackage["difficulty"] & string)
              : cfg.difficulty || existing.difficulty || "Sedang",
          instructions: cfg.instructions ? sanitizePlainText(cfg.instructions, 1200) : existing.instructions,
          prompt: cfg.prompt ? sanitizePlainText(cfg.prompt, 2000) : existing.gamesConfig?.prompt,
          expectedApproach: cfg.expectedApproach
            ? sanitizePlainText(cfg.expectedApproach, 2000)
            : existing.gamesConfig?.expectedApproach,
          pairs: Array.isArray(cfg.pairs)
            ? cfg.pairs
                .map((pair, idx) => ({
                  id: sanitizePlainText(pair.id || `pair-${idx + 1}`, 48),
                  left: sanitizePlainText(pair.left, 240),
                  right: sanitizePlainText(pair.right, 240),
                  explanation: pair.explanation ? sanitizePlainText(pair.explanation, 300) : undefined,
                }))
                .filter((x) => x.left && x.right)
            : cfg.pairs,
          categories: Array.isArray(cfg.categories)
            ? cfg.categories.map((c) => sanitizePlainText(c, 120)).filter(Boolean)
            : cfg.categories,
          bucketItems: Array.isArray(cfg.bucketItems)
            ? cfg.bucketItems
                .map((it, idx) => ({
                  id: sanitizePlainText(it.id || `bi-${idx + 1}`, 48),
                  label: sanitizePlainText(it.label, 240),
                  category: sanitizePlainText(it.category, 120),
                }))
                .filter((x) => x.label && x.category)
            : cfg.bucketItems,
          rubricCriteria: Array.isArray(cfg.rubricCriteria) ? cfg.rubricCriteria : existing.rubricCriteria,
        },
      };

      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        quizPackages: snap.quizPackages.map((x) => (x.id === pkgId ? updated : x)),
      };
      nextSnap = maybeResetQuizApprovalOnEdit({
        snap: nextSnap,
        quizPackageId: pkgId,
        actor,
        reason: `Perubahan konfigurasi aktivitas "${updated.title}" memerlukan persetujuan ulang Head Admin.`,
      });
      nextSnap = {
        ...nextSnap,
        auditLogs: appendAuditInSnapshot(
          nextSnap,
          actor,
          "UPSERT_GAMES_ACTIVITY_CONFIG",
          "quiz_packages",
          { activityType: existing.activityType },
          { activityType: actType },
          pkgId
        ),
      };
      return { ok: true, data: updated, nextSnap };
    }

    case "GRADE_SUBMISSION_WITH_RUBRIC": {
      if (!hasPermission(actor.role, "grade_manual")) {
        return fail("Anda tidak berwenang menilai hasil evaluasi peserta.");
      }
      const submissionId = Number(p.submissionId);
      const sub = snap.assessmentSubmissions.find((s) => s.id === submissionId);
      if (!sub) return fail("Pengumpulan assessment tidak ditemukan.");

      const pkg = sub.quizPackageId
        ? snap.quizPackages.find((q) => q.id === sub.quizPackageId)
        : undefined;
      const rubric = pkg?.rubricCriteria || pkg?.gamesConfig?.rubricCriteria || [];
      const rubricScores = (p.rubricScores || {}) as Record<string, number>;

      let finalScore = Number(p.score);
      if (rubric.length > 0 && Object.keys(rubricScores).length > 0) {
        let totalWeight = 0;
        let weightedSum = 0;
        for (const criterion of rubric) {
          const maxPts = Math.max(1, Number(criterion.maxPoints || 25));
          const rawScore = Math.max(0, Math.min(maxPts, Number(rubricScores[criterion.id] ?? 0)));
          const pct = (rawScore / maxPts) * 100;
          const weightVal = Number(criterion.weight ?? 0);
          const w = weightVal > 0 ? weightVal : 100 / rubric.length;
          weightedSum += pct * w;
          totalWeight += w;
        }
        finalScore = totalWeight > 0 ? Number((weightedSum / totalWeight).toFixed(2)) : 0;
      }
      if (!Number.isFinite(finalScore) || finalScore < 0 || finalScore > 100) {
        return fail("Skor penilaian harus bernilai 0 hingga 100.");
      }

      const trainerNote = sanitizePlainText(p.trainerNote, 800);
      const nextSub = {
        ...sub,
        score: finalScore,
        passed: finalScore >= (pkg?.passingGrade || 75),
        reviewStatus: "graded" as const,
        reviewedBy: actor.fullName,
        reviewedAt: formatDateTimeNow(),
        trainerNote: trainerNote || sub.trainerNote,
      };

      let nextSnap: LMSStoreSnapshot = {
        ...snap,
        assessmentSubmissions: snap.assessmentSubmissions.map((s) =>
          s.id === submissionId ? nextSub : s
        ),
      };

      if (sub.enrollmentId && QUIZ_CATEGORIES.includes(sub.category)) {
        const targetEnr = nextSnap.enrollments.find((e) => e.id === sub.enrollmentId);
        if (targetEnr) {
          const nextEnr = reconcileSingleEnrollmentInSnapshot({
            enrollment: {
              ...targetEnr,
              quizScores: {
                ...targetEnr.quizScores,
                [sub.category]: Math.max(targetEnr.quizScores?.[sub.category] || 0, finalScore),
              },
              trainerFeedback: trainerNote || targetEnr.trainerFeedback,
            },
            snap: nextSnap,
            actor,
            allocateCertSeq,
          }).enrollment;
          nextSnap = {
            ...nextSnap,
            enrollments: nextSnap.enrollments.map((e) => (e.id === targetEnr.id ? nextEnr : e)),
          };
        }
      }

      nextSnap = {
        ...nextSnap,
        auditLogs: appendAuditInSnapshot(
          nextSnap,
          actor,
          "GRADE_SUBMISSION_WITH_RUBRIC",
          "assessment_submissions",
          { score: sub.score },
          { score: finalScore, rubricScores },
          String(submissionId),
          trainerNote || undefined
        ),
      };
      return { ok: true, data: nextSub, nextSnap };
    }

    case "SAVE_PARTICIPANT_COMPETENCE_EVALUATION": {
      if (!hasPermission(actor.role, "grade_manual")) {
        return fail("Anda tidak berwenang menyimpan evaluasi kompetensi peserta.");
      }
      const enrollmentId = Number(p.enrollmentId);
      const existing = snap.enrollments.find((e) => e.id === enrollmentId);
      if (!existing) return fail("Data enrollment peserta tidak ditemukan.");

      const theoryScore = p.theoryScore !== undefined ? Math.min(100, Math.max(0, Number(p.theoryScore))) : undefined;
      const practiceScore = p.practiceScore !== undefined ? Math.min(100, Math.max(0, Number(p.practiceScore))) : undefined;
      const feedback = p.trainerFeedback !== undefined ? sanitizePlainText(p.trainerFeedback, 1000) : existing.trainerFeedback;

      let nextSubmissions = [...snap.assessmentSubmissions];
      const nextScores = { ...existing.quizScores };
      const nowStr = formatDateTimeNow();

      const upsertManualEvalSub = (category: "Pilihan Ganda" | "Tugas", scoreVal: number, label: string) => {
        const matchIdx = nextSubmissions.findIndex(
          (s) =>
            s.enrollmentId === enrollmentId &&
            s.moduleId === existing.moduleId &&
            s.category === category &&
            s.entrySource === "manual_trainer" &&
            !s.quizPackageId
        );
        const existingSubId = matchIdx >= 0 ? nextSubmissions[matchIdx].id : nextSubmissions.reduce((m, x) => Math.max(m, x.id), 0) + 1;
        const record = {
          id: existingSubId,
          moduleId: existing.moduleId,
          category,
          enrollmentId,
          participantName: existing.fullName,
          participantUnit: "-",
          score: scoreVal,
          weightingMode: "manual" as const,
          detailSummary: `Evaluasi Kompetensi (${label})`,
          submittedAt: nowStr,
          entrySource: "manual_trainer" as const,
          reviewStatus: "graded" as const,
          gradedBy: actor.id,
          gradedByName: actor.fullName,
          gradedAt: nowStr,
          trainerNote: feedback || undefined,
        };
        if (matchIdx >= 0) {
          nextSubmissions[matchIdx] = record;
        } else {
          nextSubmissions.push(record);
        }
      };

      if (theoryScore !== undefined && !Number.isNaN(theoryScore)) {
        nextScores["Pilihan Ganda"] = theoryScore;
        upsertManualEvalSub("Pilihan Ganda", theoryScore, "Teori");
      }
      if (practiceScore !== undefined && !Number.isNaN(practiceScore)) {
        nextScores.Tugas = practiceScore;
        upsertManualEvalSub("Tugas", practiceScore, "Praktik");
      }

      const preReconcileSnap: LMSStoreSnapshot = {
        ...snap,
        assessmentSubmissions: nextSubmissions,
      };

      const rec = reconcileSingleEnrollmentInSnapshot({
        enrollment: {
          ...existing,
          quizScores: nextScores,
          trainerFeedback: feedback,
        },
        snap: preReconcileSnap,
        actor,
        allocateCertSeq,
      });

      let nextSnap: LMSStoreSnapshot = {
        ...preReconcileSnap,
        enrollments: snap.enrollments.map((e) => (e.id === enrollmentId ? rec.enrollment : e)),
      };
      if (existing.moduleId > 0) {
        nextSnap = reconcileModuleEnrollmentsInSnapshot({
          snap: nextSnap,
          moduleId: existing.moduleId,
          actor,
          allocateCertSeq,
          grandfatherCompleted: true,
        });
      }
      nextSnap = {
        ...nextSnap,
        auditLogs: appendAuditInSnapshot(
          nextSnap,
          actor,
          "SAVE_COMPETENCE_EVALUATION",
          "enrollments",
          { quizScores: existing.quizScores, finalGrade: existing.finalGrade },
          { quizScores: nextScores, finalGrade: rec.enrollment.finalGrade },
          String(enrollmentId),
          feedback || undefined
        ),
      };
      return { ok: true, data: rec.enrollment, nextSnap };
    }

    default:
      return null;
  }
}
