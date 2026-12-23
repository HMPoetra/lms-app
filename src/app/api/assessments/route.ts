import { NextResponse } from "next/server";
import { hasPermission } from "@/lib/lms-rbac";
import { resolveQuizPackageApprovalStatus } from "@/lib/lms-approval";
import type { TrainingSchedule } from "@/lib/lms-types";
import {
  executeLmsServerAction,
  getScopedStateForUser,
  resolveAuthenticatedUserFromRequest,
} from "@/lib/server-lms-service";
import { isSameOriginRequest, readJsonBodyBounded,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";

function computeEnrollmentAttendanceStats(
  schedules: TrainingSchedule[],
  enrollmentId: number
): { attendanceRate: number; presentCount: number; totalSessions: number } {
  const enrolled = schedules.filter(
    (s) =>
      s.scheduleStatus !== "Cancelled" &&
      (Array.isArray(s.participantEnrollmentIds)
        ? s.participantEnrollmentIds.includes(enrollmentId)
        : Boolean(s.attendanceMap?.[enrollmentId]))
  );
  if (enrolled.length === 0) {
    return { attendanceRate: 0, presentCount: 0, totalSessions: 0 };
  }
  let presentCount = 0;
  for (const s of enrolled) {
    const entry = s.attendanceMap?.[enrollmentId];
    if (entry?.status === "Hadir") {
      presentCount += 1;
    }
  }
  return {
    attendanceRate: Math.round((presentCount / enrolled.length) * 100),
    presentCount,
    totalSessions: enrolled.length,
  };
}

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }
  if (actor.role === "trainee") {
    return NextResponse.json({ ok: false, error: "Forbidden." }, { status: 403 });
  }

  try {
    const { snapshot } = await getScopedStateForUser(actor);
    const modMap = new Map(snapshot.modules.map((m) => [m.id, m]));
    const posMap = new Map(snapshot.jobPositions.map((p) => [p.id, p]));
    const lvlMap = new Map(snapshot.jobLevels.map((l) => [l.id, l.levelName]));
    const trnMap = new Map(snapshot.trainingNames.map((t) => [t.id, t.trainingTitle]));
    const compMap = new Map(snapshot.companies.map((c) => [c.id, c.companyName]));

    const packages = snapshot.quizPackages
      .filter((pkg) => {
        if (actor.role !== "trainer") return true;
        if (pkg.createdBy === actor.id) return true;
        return (pkg.linkedModuleIds || []).some((mid) => {
          const mod = modMap.get(mid);
          return mod && (mod.ownerTrainerId === actor.id || mod.createdBy === actor.id);
        });
      })
      .map((pkg) => {
        const subs = snapshot.assessmentSubmissions.filter(
          (s) => s.quizPackageId === pkg.id
        );
        const avgScore =
          subs.length > 0
            ? Number(
              (subs.reduce((sum, s) => sum + Number(s.score || 0), 0) / subs.length).toFixed(1)
            )
            : null;
        return {
          ...pkg,
          approvalStatus: resolveQuizPackageApprovalStatus(pkg),
          submissionCount: subs.length,
          pendingReviewCount: subs.filter((s) => s.reviewStatus === "pending_review").length,
          averageScore: avgScore,
        };
      });

    const pkgIdSet = new Set(packages.map((p) => p.id));
    const distributions = [...(snapshot.assessmentDistributions || [])]
      .filter((d) => actor.role !== "trainer" || pkgIdSet.has(d.quizPackageId))
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));

    const evaluationRoster = snapshot.enrollments
      .filter((e) => e.status !== "Cancelled")
      .map((enr) => {
        const mod = modMap.get(enr.moduleId);
        const pos = enr.jobPositionId ? posMap.get(enr.jobPositionId) : undefined;
        const att = computeEnrollmentAttendanceStats(snapshot.schedules, enr.id);
        const theoryScore = Math.max(
          Number(enr.quizScores?.["Pilihan Ganda"] || 0),
          Number(enr.finalExamScore || 0)
        );
        const practiceScore = Math.max(
          Number(enr.quizScores?.Tugas || 0),
          Number(enr.quizScores?.Esay || 0)
        );
        return {
          enrollmentId: enr.id,
          traineeId: enr.traineeId,
          traineeName: enr.fullName,
          department: pos?.department || "-",
          jobPosition: pos?.positionName || "-",
          jobLevelId: enr.jobLevelId || 0,
          jobLevel: (enr.jobLevelId ? lvlMap.get(enr.jobLevelId) : undefined) || "-",
          company: (enr.companyId ? compMap.get(enr.companyId) : undefined) || "-",
          moduleId: enr.moduleId,
          moduleCode: mod?.moduleCode || "-",
          moduleTitle: mod?.moduleTitle || "-",
          trainingTitle: trnMap.get(enr.trainingNameId) || "-",
          theoryScore,
          practiceScore,
          ttsScore: Number(enr.quizScores?.["Teka Teki Silang"] || 0),
          gamesScore: Number(enr.quizScores?.Games || 0),
          attendanceRate: att.attendanceRate,
          presentCount: att.presentCount,
          totalSessions: att.totalSessions,
          finalGrade: Number(enr.finalGrade || 0),
          isPassed: Boolean(enr.isPassed),
          status: enr.status,
          trainerFeedback: enr.trainerFeedback || "",
        };
      });

    return NextResponse.json(
      {
        ok: true,
        packages,
        distributions,
        evaluationRoster,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[ASSESSMENTS_GET_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal memuat manajemen assessment & evaluasi." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request) || !verifyCsrfDoubleSubmit(request)) {
    return NextResponse.json({ ok: false, error: "Origin tidak diizinkan." }, { status: 403 });
  }
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }

  const parsed = await readJsonBodyBounded(request, 256 * 1024);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });
  }

  const body = parsed.data as { action?: unknown; payload?: unknown };
  const action = String(body.action || "").trim();
  const ALLOWED = new Set([
    "PUBLISH_ASSESSMENT_DISTRIBUTION",
    "UPSERT_TTS_CONFIG",
    "UPSERT_GAMES_ACTIVITY_CONFIG",
    "GRADE_SUBMISSION_WITH_RUBRIC",
    "SAVE_PARTICIPANT_COMPETENCE_EVALUATION",
  ]);
  if (!ALLOWED.has(action)) {
    return NextResponse.json({ ok: false, error: "Aksi assessment tidak diizinkan." }, { status: 400 });
  }
  if (
    action === "PUBLISH_ASSESSMENT_DISTRIBUTION" &&
    !hasPermission(actor.role, "manage_assessment_distribution")
  ) {
    return NextResponse.json({ ok: false, error: "Forbidden." }, { status: 403 });
  }

  const payload =
    body.payload && typeof body.payload === "object" && !Array.isArray(body.payload)
      ? (body.payload as Record<string, unknown>)
      : {};

  const outcome = await executeLmsServerAction({ actor, action, payload });
  return NextResponse.json(
    {
      ok: outcome.ok,
      error: outcome.error,
      data: outcome.data,
      snapshot: outcome.snapshot,
    },
    { status: outcome.status, headers: { "Cache-Control": "no-store" } }
  );
}
