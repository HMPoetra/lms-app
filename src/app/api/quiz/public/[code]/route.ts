import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  AssessmentSubmissionRecord,
  ModuleArenaWeightConfig,
  ModuleQuizPackage,
} from "@/lib/lms-types";
import {
  checkModulePrerequisites,
  computeTtsGridLayout,
  DEFAULT_MODULE_WEIGHT_CONFIG,
  deriveQuizShareCode,
  evaluateCrosswordSubmission,
  evaluateMaterialLockState,
  evaluateMcSubmission,
  evaluateSopStepsSubmission,
  formatDateTimeNow,
  normalizeQuizShareCode,
} from "@/lib/lms-engine";
import { sanitizePlainText, validateSafeUrl } from "@/lib/lms-validation";
import {
  appendSingleAuditEntryInDb,
  commitSnapshotCache,
  createCertSeqAllocatorFromSnapshot,
  readFullSnapshotFromDb,
  withDbTransaction,
  writeSnapshotIntoDb,
} from "@/lib/server-db";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import { matchUserAgainstInvitationRule } from "@/lib/lms-audience";
import {
  resolveModuleApprovalStatus,
  resolveQuizPackageApprovalStatus,
} from "@/lib/lms-approval";
import { reconcileSingleEnrollmentInSnapshot } from "@/lib/server-reconcile";
import type { LMSStoreSnapshot, UserAccount } from "@/lib/lms-types";
import {
  getClientIpFromHeaders,
  isSameOriginRequest,
  rateLimiter,
  readJsonBodyBounded,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";
import {
  getPublicQuizAttemptStatus,
  markLiveQuizParticipantFinished,
  readLiveQuizSession,
  recordPublicQuizAttemptUsage,
} from "@/lib/server-live-quiz-service";

export const dynamic = "force-dynamic";

function resolvePackageByCode(
  packages: ModuleQuizPackage[],
  rawCode: string
): ModuleQuizPackage | null {
  const trimmed = decodeURIComponent(String(rawCode || "")).trim();
  if (!trimmed) return null;

  const normalized = normalizeQuizShareCode(trimmed);
  for (const pkg of packages) {
    const code = deriveQuizShareCode(pkg.id, pkg.shareCode);
    if (
      (normalized && code === normalized) ||
      pkg.id.toLowerCase() === trimmed.toLowerCase()
    ) {
      return pkg;
    }
  }
  return null;
}

function checkPublicQuizAccess(
  snap: LMSStoreSnapshot,
  pkg: ModuleQuizPackage,
  authUser: UserAccount
): { ok: true } | { ok: false; error: string } {
  if (authUser.accountStatus === "Pending Profile Completion") {
    return {
      ok: false,
      error:
        "Akun Anda berstatus Pending Profile Completion. Harap lengkapi profil wajib sebelum mengakses evaluasi.",
    };
  }
  if (authUser.role !== "trainee") return { ok: true };
  if (resolveQuizPackageApprovalStatus(pkg) !== "Approved") {
    return {
      ok: false,
      error: "Evaluasi ini belum mendapatkan persetujuan Head Admin.",
    };
  }
  const linkedIds = [
    ...(pkg.moduleId > 0 ? [pkg.moduleId] : []),
    ...(pkg.linkedModuleIds || []).filter((id) => id > 0),
  ];
  const userEnrollments = snap.enrollments.filter((e) => e.traineeId === authUser.id);
  if (linkedIds.length > 0) {
    const approvedLinkedMods = linkedIds
      .map((mid) => snap.modules.find((mod) => mod.id === mid))
      .filter((m): m is NonNullable<typeof m> => Boolean(m && resolveModuleApprovalStatus(m) === "Approved"));
    if (approvedLinkedMods.length === 0) {
      return {
        ok: false,
        error: "Modul terkait evaluasi ini belum disetujui Head Admin.",
      };
    }

    // Check module prerequisites & sequential material gating on trainee enrollment
    for (const mod of approvedLinkedMods) {
      const prereq = checkModulePrerequisites({
        module: mod,
        modules: snap.modules,
        traineeEnrollments: userEnrollments,
      });
      if (!prereq.ok) {
        return {
          ok: false,
          error: `Prasyarat modul "${prereq.missingModules.map((x) => x.moduleTitle).join(", ")}" belum selesai.`,
        };
      }
      const enr = userEnrollments.find(
        (e) => e.moduleId === mod.id && e.status !== "Cancelled"
      );
      if (enr) {
        const modMats = snap.materials.filter((m) => m.moduleId === mod.id);
        const linkedMat = modMats.find(
          (m) =>
            (m.contentType === "Quiz" || m.contentType === "Exam" || m.isExam) &&
            (String(m.quizId || "") === pkg.id ||
              m.materialTitle.trim().toLowerCase() === pkg.title.trim().toLowerCase())
        );
        if (linkedMat) {
          const lock = evaluateMaterialLockState({
            material: linkedMat,
            module: mod,
            moduleMaterials: modMats,
            completedMaterialIds: enr.completedMaterialIds || [],
            enrollmentId: enr.id,
            enrollment: enr,
            submissions: snap.assessmentSubmissions.filter(
              (s) => s.enrollmentId === enr.id
            ),
            quizPackages: snap.quizPackages,
            learningAssignments: snap.learningAssignments || [],
            allEnrollments: userEnrollments,
            schedules: snap.schedules,
          });
          if (lock.locked) {
            return {
              ok: false,
              error: lock.reason || "Evaluasi ini masih terkunci sesuai urutan pembelajaran.",
            };
          }
        }
      }
    }
  }

  const nowMs = Date.now();
  if (pkg.startAt) {
    const startMs = Date.parse(pkg.startAt);
    if (Number.isFinite(startMs) && nowMs < startMs) {
      return { ok: false, error: `Evaluasi ini baru dibuka pada ${pkg.startAt}.` };
    }
  }
  if (pkg.endAt) {
    const endMs = Date.parse(pkg.endAt);
    if (Number.isFinite(endMs) && nowMs > endMs) {
      return { ok: false, error: `Batas waktu pelaksanaan evaluasi telah berakhir (${pkg.endAt}).` };
    }
  }

  const activeDist = (snap.assessmentDistributions || []).find(
    (d) => d.quizPackageId === pkg.id && d.status === "published"
  );
  if (activeDist) {
    if (
      activeDist.targetConfig.mode === "targeted" &&
      !activeDist.matchedUserIds.includes(authUser.id)
    ) {
      return {
        ok: false,
        error: "Anda tidak termasuk dalam target distribusi evaluasi ini.",
      };
    }
    return { ok: true };
  }

  if (pkg.invitedAudience?.mode === "targeted") {
    const matched = matchUserAgainstInvitationRule(
      authUser,
      pkg.invitedAudience,
      snap.jobPositions,
      {
        enrollments: userEnrollments,
        tieredPrograms: snap.tieredPrograms,
        schedules: snap.schedules,
      }
    ).matched;
    if (!matched) {
      return {
        ok: false,
        error: "Anda tidak termasuk dalam target peserta yang diundang untuk evaluasi ini.",
      };
    }
  }

  return { ok: true };
}

function scrambleStepsCryptographically(orderedSteps: string[]): string[] {
  const copy = [...orderedSteps];
  if (copy.length <= 1) return copy;
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  // Ensure scrambled list never accidentally starts identical to solution order when length > 1
  if (copy.every((step, idx) => step === orderedSteps[idx])) {
    const first = copy[0];
    copy[0] = copy[1];
    copy[1] = first;
  }
  return copy;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ code: string }> }
) {
  const ip = getClientIpFromHeaders(request.headers);
  const rl = rateLimiter.check(`quiz-public-get:${ip}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Terlalu banyak permintaan. Tunggu beberapa detik." },
      { status: 429, headers: { "Cache-Control": "no-store" } }
    );
  }

  const authUser = await resolveAuthenticatedUserFromRequest(request);
  if (!authUser) {
    return NextResponse.json(
      {
        ok: false,
        requiresLogin: true,
        error: "Sesi login diperlukan untuk mengerjakan Quiz / Games / TTS.",
      },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { code } = await context.params;
  const snap = await readFullSnapshotFromDb();
  const pkg = resolvePackageByCode(snap.quizPackages, code);
  if (!pkg) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Kode unik Quiz / Games / TTS tidak ditemukan. Periksa kembali kode atau QR barcode Anda.",
      },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  const access = checkPublicQuizAccess(snap, pkg, authUser);
  if (!access.ok) {
    return NextResponse.json(
      { ok: false, error: access.error },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  const primaryMod =
    snap.modules.find((m) => m.id === pkg.moduleId) ||
    snap.modules.find((m) => pkg.linkedModuleIds.includes(m.id)) ||
    null;

  const shareCode = deriveQuizShareCode(pkg.id, pkg.shareCode);
  const modId = primaryMod?.id || (pkg.moduleId > 0 ? pkg.moduleId : 0);
  const wCfg: ModuleArenaWeightConfig =
    snap.moduleWeightModes[modId] || DEFAULT_MODULE_WEIGHT_CONFIG;

  const participantKey = `usr_${authUser.id}`;
  const participantDept =
    snap.jobPositions.find((jp) => jp.id === authUser.jobPositionId)?.department ||
    authUser.division ||
    "";
  const participantPlacement =
    snap.placements.find((p) => p.id === authUser.placementId)?.placementName || "";
  const defaultUnit =
    [participantDept, participantPlacement].filter(Boolean).join(" / ") ||
    "Peserta Terdaftar";
  const [liveSession, attemptStatus] = await Promise.all([
    readLiveQuizSession(pkg.id),
    getPublicQuizAttemptStatus({
      quizPackageId: pkg.id,
      attemptLimit: pkg.attemptLimit || 0,
      guestKey: participantKey,
      participantName: authUser.fullName,
      participantUnit: defaultUnit,
    }),
  ]);
  const myLivePart =
    liveSession
      ? liveSession.participants.find((p) => p.participantKey === participantKey) || null
      : null;

  const basePayload = {
    id: pkg.id,
    shareCode,
    moduleId: modId,
    moduleCode: primaryMod?.moduleCode || (modId > 0 ? `MOD-${modId}` : "MANDIRI"),
    moduleTitle:
      primaryMod?.moduleTitle ||
      (modId > 0 ? "Pelatihan Operasional" : "Quiz Mandiri (Tanpa Modul)"),
    category: pkg.category,
    title: pkg.title,
    description: pkg.description || "",
    instructions: pkg.instructions || "",
    estimatedMinutes: pkg.estimatedMinutes,
    passingGrade: pkg.passingGrade,
    attemptLimit: pkg.attemptLimit || 0,
  };

  const liveSessionSummary = liveSession
    ? {
        sessionId: liveSession.sessionId,
        status: liveSession.status,
        startedAt: liveSession.startedAt,
        endedAt: liveSession.endedAt,
        participantCount: liveSession.participants.length,
        finishedCount: liveSession.participants.filter((p) => p.status === "finished")
          .length,
        myStatus: myLivePart?.status || null,
        myViolationCount: myLivePart?.violationCount || 0,
      }
    : null;

  const metaEnvelope = {
    ok: true,
    quiz: basePayload,
    liveSession: liveSessionSummary,
    attemptStatus,
    guestName: authUser.fullName,
    participant: {
      id: authUser.id,
      fullName: authUser.fullName,
      role: authUser.role,
      defaultUnit,
    },
  };

  if (pkg.category === "Pilihan Ganda") {
    const byPkg = snap.mcQuestions.filter((q) => q.quizPackageId === pkg.id);
    const items = (
      byPkg.length > 0
        ? byPkg
        : pkg.moduleId > 0
          ? snap.mcQuestions.filter((q) => !q.quizPackageId && q.moduleId === pkg.moduleId)
          : []
    ).map((q) => ({
      id: q.id,
      question: q.question,
      options: q.options.filter((opt) => String(opt || "").trim() !== ""),
      weight: wCfg.quizMode === "manual" ? q.weight : undefined,
    }));

    return NextResponse.json(
      {
        ...metaEnvelope,
        mcQuestions: items,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (pkg.category === "Teka Teki Silang") {
    const byPkg = snap.crosswordClues.filter((c) => c.quizPackageId === pkg.id);
    const rawClues =
      byPkg.length > 0
        ? byPkg
        : pkg.moduleId > 0
          ? snap.crosswordClues.filter((c) => !c.quizPackageId && c.moduleId === pkg.moduleId)
          : [];
    const grid = computeTtsGridLayout(rawClues);
    const clues = rawClues.map((c) => ({
      id: c.id,
      number: c.number,
      direction: c.direction,
      clue: c.clue,
      row: c.row,
      col: c.col,
      wordLength: (c.word || "").replace(/\s+/g, "").length,
      weight: wCfg.ttsMode === "manual" ? c.weight : undefined,
    }));

    return NextResponse.json(
      {
        ...metaEnvelope,
        tts: {
          rows: grid.rows,
          cols: grid.cols,
          cells: grid.cells,
          clues,
        },
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (pkg.category === "Games") {
    const game =
      snap.sopGames.find((g) => g.quizPackageId === pkg.id) ||
      (pkg.moduleId > 0
        ? snap.sopGames.find((g) => !g.quizPackageId && g.moduleId === pkg.moduleId)
        : undefined) ||
      null;

    return NextResponse.json(
      {
        ...metaEnvelope,
        game: game
          ? {
              id: game.id,
              title: game.title,
              description: game.description,
              steps: scrambleStepsCryptographically(game.orderedSteps || []),
              totalSteps: (game.orderedSteps || []).length,
            }
          : null,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (pkg.category === "Esay") {
    const byPkg = snap.essayPrompts.filter((p) => p.quizPackageId === pkg.id);
    const prompts = (
      byPkg.length > 0
        ? byPkg
        : pkg.moduleId > 0
          ? snap.essayPrompts.filter((p) => !p.quizPackageId && p.moduleId === pkg.moduleId)
          : []
    ).map((p) => ({
      id: p.id,
      title: p.title,
      prompt: p.prompt,
    }));

    return NextResponse.json(
      { ...metaEnvelope, essayPrompts: prompts },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  // Tugas
  const byPkg = snap.caseTasks.filter((t) => t.quizPackageId === pkg.id);
  const tasks = (
    byPkg.length > 0
      ? byPkg
      : pkg.moduleId > 0
        ? snap.caseTasks.filter((t) => !t.quizPackageId && t.moduleId === pkg.moduleId)
        : []
  ).map((t) => ({
    id: t.id,
    title: t.title,
    scenario: t.scenario,
    deliverables: t.deliverables,
  }));

  return NextResponse.json(
    { ...metaEnvelope, caseTasks: tasks },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(
  request: Request,
  context: { params: Promise<{ code: string }> }
) {
  if (!isSameOriginRequest(request) || !verifyCsrfDoubleSubmit(request)) {
    return NextResponse.json(
      { ok: false, error: "Origin permintaan tidak diizinkan." },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  const ip = getClientIpFromHeaders(request.headers);
  const rl = rateLimiter.check(`quiz-public-post:${ip}`, 25, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Terlalu banyak pengiriman. Silakan tunggu sebentar." },
      { status: 429, headers: { "Cache-Control": "no-store" } }
    );
  }

  const authUser = await resolveAuthenticatedUserFromRequest(request);
  if (!authUser) {
    return NextResponse.json(
      {
        ok: false,
        requiresLogin: true,
        error: "Sesi login diperlukan untuk mengirim jawaban Quiz / Games / TTS.",
      },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const parsed = await readJsonBodyBounded(request, 64 * 1024);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  const body = parsed.data;
  const rawParticipantName = sanitizePlainText(
    typeof body.participantName === "string" ? body.participantName : "",
    100
  );
  // Prevent trainees from spoofing another trainee's display name on public submissions
  const participantName =
    authUser.role === "trainee"
      ? authUser.fullName
      : rawParticipantName.length >= 2
        ? rawParticipantName
        : authUser.fullName;
  if (participantName.length < 2) {
    return NextResponse.json(
      { ok: false, error: "Nama lengkap peserta wajib diisi (minimal 2 karakter)." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const rawUnit = sanitizePlainText(
    typeof body.participantUnit === "string" ? body.participantUnit : "",
    80
  );

  const durationSeconds =
    body.durationSeconds !== undefined && Number.isFinite(Number(body.durationSeconds))
      ? Math.min(36000, Math.max(0, Math.floor(Number(body.durationSeconds))))
      : undefined;

  const { code } = await context.params;
  const nowStr = formatDateTimeNow();
  const guestKey = `usr_${authUser.id}`;

  const txResult = await withDbTransaction(async () => {
    const snap = await readFullSnapshotFromDb({ forceFresh: true });
    const pkg = resolvePackageByCode(snap.quizPackages, code);
    if (!pkg) {
      return {
        ok: false as const,
        status: 404,
        error: "Paket Quiz / Games / TTS tidak ditemukan.",
      };
    }

    const access = checkPublicQuizAccess(snap, pkg, authUser);
    if (!access.ok) {
      return {
        ok: false as const,
        status: 403,
        error: access.error,
      };
    }

    const participantDept =
      snap.jobPositions.find((jp) => jp.id === authUser.jobPositionId)?.department ||
      authUser.division ||
      "";
    const participantPlacement =
      snap.placements.find((p) => p.id === authUser.placementId)?.placementName || "";
    const participantUnit =
      rawUnit ||
      [participantDept, participantPlacement].filter(Boolean).join(" / ") ||
      "Peserta Terdaftar";

    const attemptLimit = Math.max(0, Math.floor(Number(pkg.attemptLimit || 0)));
    const liveSession = await readLiveQuizSession(pkg.id);
    if ((liveSession?.kickedParticipantKeys || []).includes(guestKey)) {
      return {
        ok: false as const,
        status: 403,
        error:
          "Anda telah dikeluarkan oleh Trainer dari sesi live quiz ini. Jawaban tidak dapat dikirim.",
      };
    }
    if (attemptLimit > 0) {
      const attemptStatus = await getPublicQuizAttemptStatus({
        quizPackageId: pkg.id,
        attemptLimit,
        guestKey,
        participantName,
        participantUnit,
      });
      if (attemptStatus.limitReached) {
        return {
          ok: false as const,
          status: 403,
          error:
            attemptLimit === 1
              ? "Mode 1x Pengerjaan: Jawaban Anda sudah final. Tidak ada percobaan ulang."
              : `Batas percobaan (${attemptLimit}x) untuk kuis ini telah habis.`,
        };
      }
    }

    const shareCode = deriveQuizShareCode(pkg.id, pkg.shareCode);
    const modId = pkg.moduleId;
    const wCfg = snap.moduleWeightModes[modId] || DEFAULT_MODULE_WEIGHT_CONFIG;

    let computedScore = 0;
    let detailSummary = "";
    let answers: AssessmentSubmissionRecord["answers"] = [];
    let reviewStatus: AssessmentSubmissionRecord["reviewStatus"] = "graded";
    let weightingMode: AssessmentSubmissionRecord["weightingMode"] = "auto";
    let totalCount = 0;
    let correctCount = 0;

    if (pkg.category === "Pilihan Ganda") {
      const byPkg = snap.mcQuestions.filter((q) => q.quizPackageId === pkg.id);
      const questions =
        byPkg.length > 0
          ? byPkg
          : pkg.moduleId > 0
            ? snap.mcQuestions.filter((q) => !q.quizPackageId && q.moduleId === pkg.moduleId)
            : [];
      if (questions.length === 0) {
        return {
          ok: false as const,
          status: 400,
          error: "Paket Pilihan Ganda ini belum memiliki butir soal.",
        };
      }
      const rawAns =
        body.mcAnswers && typeof body.mcAnswers === "object" && !Array.isArray(body.mcAnswers)
          ? (body.mcAnswers as Record<string, unknown>)
          : {};
      const selectedAnswers: Record<number, number> = {};
      for (const q of questions) {
        const val = rawAns[String(q.id)];
        if (typeof val === "number" && Number.isInteger(val) && val >= 0 && val < q.options.length) {
          selectedAnswers[q.id] = val;
        }
      }
      const isManual = wCfg.quizMode === "manual";
      weightingMode = isManual ? "manual" : "auto";
      const evaluated = evaluateMcSubmission({
        questions,
        selectedAnswers,
        isManualWeight: isManual,
      });
      computedScore = evaluated.score;
      answers = evaluated.answers;
      totalCount = questions.length;
      correctCount = evaluated.answers.filter((a) => a.isCorrect).length;
      detailSummary = `[Akses Kode ${shareCode}] PG (${correctCount}/${totalCount} benar, KKM ${pkg.passingGrade}%)`;
    } else if (pkg.category === "Teka Teki Silang") {
      const byPkg = snap.crosswordClues.filter((c) => c.quizPackageId === pkg.id);
      const clues =
        byPkg.length > 0
          ? byPkg
          : pkg.moduleId > 0
            ? snap.crosswordClues.filter((c) => !c.quizPackageId && c.moduleId === pkg.moduleId)
            : [];
      if (clues.length === 0) {
        return {
          ok: false as const,
          status: 400,
          error: "Paket TTS ini belum memiliki pertanyaan aktif.",
        };
      }
      const rawTts =
        body.ttsInputs && typeof body.ttsInputs === "object" && !Array.isArray(body.ttsInputs)
          ? (body.ttsInputs as Record<string, unknown>)
          : {};
      const gridAnswers: Record<string, string> = {};
      for (const [k, v] of Object.entries(rawTts)) {
        if (/^\d{1,2}-\d{1,2}$/.test(k) && typeof v === "string") {
          gridAnswers[k] = v.trim().toUpperCase().slice(0, 1);
        }
      }
      const isManual = wCfg.ttsMode === "manual";
      weightingMode = isManual ? "manual" : "auto";
      const evaluated = evaluateCrosswordSubmission({
        clues,
        gridAnswers,
        isManualWeight: isManual,
      });
      computedScore = evaluated.score;
      answers = evaluated.answers;
      totalCount = clues.length;
      correctCount = evaluated.correctCluesCount;
      detailSummary = `[Akses Kode ${shareCode}] TTS 2D (${correctCount}/${totalCount} kata tepat)`;
    } else if (pkg.category === "Games") {
      const game =
        snap.sopGames.find((g) => g.quizPackageId === pkg.id) ||
        (pkg.moduleId > 0
          ? snap.sopGames.find((g) => !g.quizPackageId && g.moduleId === pkg.moduleId)
          : undefined);
      if (!game || !game.orderedSteps?.length) {
        return {
          ok: false as const,
          status: 400,
          error: "Paket Games Urutan SOP belum memiliki langkah kerja.",
        };
      }
      const submittedSteps = Array.isArray(body.orderedSteps)
        ? body.orderedSteps.map((s) => String(s || ""))
        : [];
      const isManual = wCfg.gamesMode === "manual";
      weightingMode = isManual ? "manual" : "auto";
      const evaluated = evaluateSopStepsSubmission({
        game,
        submittedSteps,
        isManualWeight: isManual,
      });
      computedScore = evaluated.score;
      answers = evaluated.answers;
      totalCount = game.orderedSteps.length;
      correctCount = evaluated.exactCount;
      detailSummary = `[Akses Kode ${shareCode}] Games SOP (${correctCount}/${totalCount} posisi tepat)`;
    } else if (pkg.category === "Esay") {
      const essayAnswer = sanitizePlainText(
        typeof body.essayAnswer === "string" ? body.essayAnswer : "",
        8000
      );
      if (essayAnswer.length < 5) {
        return {
          ok: false as const,
          status: 400,
          error: "Jawaban esay minimal 5 karakter.",
        };
      }
      reviewStatus = "pending_review";
      computedScore = 0;
      totalCount = 1;
      answers = [
        {
          itemNumber: 1,
          label: pkg.title,
          userAnswer: essayAnswer,
          isCorrect: true,
        },
      ];
      detailSummary = `[Akses Kode ${shareCode}] Esay dikirim (Menunggu Penilaian Trainer)`;
    } else {
      const rawUrl = typeof body.taskUrl === "string" ? body.taskUrl.trim() : "";
      const notes = sanitizePlainText(
        typeof body.taskNotes === "string" ? body.taskNotes : "",
        2000
      );
      if (!rawUrl && !notes) {
        return {
          ok: false as const,
          status: 400,
          error: "Lampirkan tautan hasil tugas atau catatan pengerjaan Anda.",
        };
      }
      let safeTaskUrl = "";
      if (rawUrl) {
        const urlRes = validateSafeUrl(rawUrl);
        if (!urlRes.ok) {
          return { ok: false as const, status: 400, error: urlRes.error };
        }
        safeTaskUrl = urlRes.data || rawUrl;
      }
      reviewStatus = "pending_review";
      computedScore = 0;
      totalCount = 1;
      answers = [
        {
          itemNumber: 1,
          label: pkg.title,
          userAnswer:
            safeTaskUrl && notes
              ? `${safeTaskUrl} — ${notes}`
              : safeTaskUrl || notes,
          isCorrect: true,
        },
      ];
      detailSummary = `[Akses Kode ${shareCode}] Tugas dikirim (Menunggu Koreksi Trainer)`;
    }

    const matchedEnr = snap.enrollments.find(
      (e) =>
        e.traineeId === authUser.id &&
        e.status !== "Cancelled" &&
        (e.moduleId === pkg.moduleId || pkg.linkedModuleIds.includes(e.moduleId))
    );

    const newSubId =
      snap.assessmentSubmissions.reduce((m, s) => Math.max(m, Number(s.id) || 0), 0) + 1;

    const submission: AssessmentSubmissionRecord = {
      id: newSubId,
      moduleId: matchedEnr?.moduleId || modId,
      quizPackageId: pkg.id,
      category: pkg.category,
      enrollmentId: matchedEnr?.id,
      participantName,
      participantUnit,
      score: computedScore,
      weightingMode,
      detailSummary,
      durationSeconds,
      submittedAt: nowStr,
      reviewStatus,
      entrySource: "form",
      answers,
    };

    const certAlloc = createCertSeqAllocatorFromSnapshot(snap);
    let nextSnap: LMSStoreSnapshot = {
      ...snap,
      assessmentSubmissions: [...snap.assessmentSubmissions, submission],
    };

    if (matchedEnr) {
      const reconciled = reconcileSingleEnrollmentInSnapshot({
        enrollment: matchedEnr,
        snap: nextSnap,
        actor: authUser,
        allocateCertSeq: certAlloc.next,
      });
      nextSnap = {
        ...nextSnap,
        enrollments: nextSnap.enrollments.map((e) =>
          e.id === matchedEnr.id ? reconciled.enrollment : e
        ),
      };
    }

    await writeSnapshotIntoDb(nextSnap, undefined, snap);
    if (certAlloc.hasAllocated()) {
      await certAlloc.persist();
    }
    commitSnapshotCache(nextSnap);

    const passedVal =
      reviewStatus === "graded" ? computedScore >= pkg.passingGrade : null;

    let usedAttempts = 1;
    if (attemptLimit > 0) {
      usedAttempts = await recordPublicQuizAttemptUsage({
        quizPackageId: pkg.id,
        guestKey,
        participantName,
        participantUnit,
        score: computedScore,
        passed: passedVal,
        reviewStatus,
      });
    }

    const liveAfter = await markLiveQuizParticipantFinished({
      quizPackageId: pkg.id,
      participantKey: guestKey,
      participantName,
      participantUnit,
      finalScore: computedScore,
      passed: passedVal,
      correctCount,
      totalCount,
      durationSeconds,
      submissionId: newSubId,
      answers,
    });

    try {
      await appendSingleAuditEntryInDb({
        id: Date.now(),
        userId: authUser.id,
        userName: participantName,
        userRole: authUser.role,
        actionType: "SUBMIT_PUBLIC_QUIZ",
        targetTable: "assessment_submissions",
        entityId: String(newSubId),
        oldValues: "{}",
        newValues: JSON.stringify({
          quizPackageId: pkg.id,
          shareCode,
          category: pkg.category,
          participantName,
          score: computedScore,
        }),
        createdAt: nowStr,
      });
    } catch {
      // non-fatal audit log
    }

    return {
      ok: true as const,
      submissionId: newSubId,
      shareCode,
      category: pkg.category,
      title: pkg.title,
      score: computedScore,
      passingGrade: pkg.passingGrade,
      passed: passedVal,
      reviewStatus,
      correctCount,
      totalCount,
      attemptLimit,
      usedAttempts,
      canRetry: attemptLimit <= 0 || usedAttempts < attemptLimit,
      liveSessionStatus: liveAfter?.status || null,
      answers: reviewStatus === "graded" ? answers : undefined,
    };
  });

  if (!txResult.ok) {
    return NextResponse.json(
      { ok: false, error: txResult.error },
      { status: txResult.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(txResult, {
    status: 201,
    headers: { "Cache-Control": "no-store" },
  });
}
