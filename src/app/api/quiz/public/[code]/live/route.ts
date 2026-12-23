import { NextResponse } from "next/server";
import type { ModuleQuizPackage } from "@/lib/lms-types";
import { deriveQuizShareCode, normalizeQuizShareCode } from "@/lib/lms-engine";
import { sanitizePlainText } from "@/lib/lms-validation";
import { readFullSnapshotFromDb } from "@/lib/server-db";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import {
  getPublicQuizAttemptStatus,
  joinPublicLiveQuizParticipant,
  readLiveQuizSession,
  recordLiveQuizCheatEvent,
  recordLiveQuizHeartbeat,
} from "@/lib/server-live-quiz-service";
import type { LiveQuizCheatEventType } from "@/lib/live-quiz-types";
import {
  getClientIpFromHeaders,
  isSameOriginRequest,
  rateLimiter,
  readJsonBodyBounded,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";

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

const VALID_CHEAT_TYPES = new Set<LiveQuizCheatEventType>([
  "alt_tab",
  "window_blur",
  "page_leave",
  "fullscreen_exit",
  "copy_attempt",
]);

export async function GET(
  request: Request,
  context: { params: Promise<{ code: string }> }
) {
  const ip = getClientIpFromHeaders(request.headers);
  const rl = rateLimiter.check(`quiz-pub-live-get:${ip}`, 120, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Terlalu banyak polling." },
      { status: 429, headers: { "Cache-Control": "no-store" } }
    );
  }

  const authUser = await resolveAuthenticatedUserFromRequest(request);
  if (!authUser) {
    return NextResponse.json(
      { ok: false, requiresLogin: true, error: "Sesi login diperlukan untuk mengakses Live Quiz." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { code } = await context.params;
  const snap = await readFullSnapshotFromDb();
  const pkg = resolvePackageByCode(snap.quizPackages, code);
  if (!pkg) {
    return NextResponse.json(
      { ok: false, error: "Paket quiz tidak ditemukan." },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  const session = await readLiveQuizSession(pkg.id);
  const myKey = `usr_${authUser.id}`;
  const myParticipant =
    myKey && session
      ? session.participants.find((p) => p.participantKey === myKey) || null
      : null;
  const myKicked =
    Boolean(myKey) && Boolean(session) &&
    (session?.kickedParticipantKeys || []).includes(myKey);

  return NextResponse.json(
    {
      ok: true,
      liveSession: session
        ? {
            sessionId: session.sessionId,
            status: session.status,
            startedAt: session.startedAt,
            endedAt: session.endedAt,
            participantCount: session.participants.length,
            finishedCount: session.participants.filter((p) => p.status === "finished")
              .length,
            myStatus: myParticipant?.status || null,
            myViolationCount: myParticipant?.violationCount || 0,
            kicked: myKicked,
          }
        : null,
    },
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
      { status: 403 }
    );
  }

  const ip = getClientIpFromHeaders(request.headers);
  const rl = rateLimiter.check(`quiz-pub-live-post:${ip}`, 180, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Terlalu banyak aktivitas." },
      { status: 429 }
    );
  }

  const parsed = await readJsonBodyBounded(request, 64 * 1024);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });
  }

  const { code } = await context.params;
  const snap = await readFullSnapshotFromDb();
  const pkg = resolvePackageByCode(snap.quizPackages, code);
  if (!pkg) {
    return NextResponse.json(
      { ok: false, error: "Paket quiz tidak ditemukan." },
      { status: 404 }
    );
  }

  const authUser = await resolveAuthenticatedUserFromRequest(request);
  if (!authUser) {
    return NextResponse.json(
      { ok: false, requiresLogin: true, error: "Sesi login diperlukan untuk mengakses Live Quiz." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const body = parsed.data;
  const action = String(body.action || "");
  const enrollmentIdNum =
    body.enrollmentId !== undefined && Number.isFinite(Number(body.enrollmentId))
      ? Math.floor(Number(body.enrollmentId))
      : 0;
  const ownsEnrollment =
    enrollmentIdNum > 0 &&
    snap.enrollments.some(
      (e) => e.id === enrollmentIdNum && e.traineeId === authUser.id
    );
  const participantKey = ownsEnrollment
    ? `enr_${enrollmentIdNum}`
    : `usr_${authUser.id}`;

  const participantName = sanitizePlainText(
    typeof body.participantName === "string" && body.participantName.trim()
      ? body.participantName
      : authUser.fullName || "",
    100
  );
  const userPlacement = snap.placements.find((p) => p.id === authUser.placementId)?.placementName || "";
  const userDept = snap.jobPositions.find((jp) => jp.id === authUser.jobPositionId)?.department || authUser.division || "";
  const defaultUnit = [userDept, userPlacement].filter(Boolean).join(" / ") || "Peserta Terdaftar";
  const participantUnit = sanitizePlainText(
    typeof body.participantUnit === "string" ? body.participantUnit : "",
    80
  ) || defaultUnit;

  if (action === "join") {
    if (participantName.length < 2) {
      return NextResponse.json(
        { ok: false, error: "Nama lengkap minimal 2 karakter." },
        { status: 400 }
      );
    }

    // Check attemptLimit before entering live session too
    const attemptStatus = await getPublicQuizAttemptStatus({
      quizPackageId: pkg.id,
      attemptLimit: pkg.attemptLimit || 0,
      guestKey: participantKey,
      participantName,
      participantUnit,
    });
    if (attemptStatus.limitReached) {
      return NextResponse.json(
        {
          ok: false,
          limitReached: true,
          error: `Batas percobaan (${attemptStatus.attemptLimit}x) telah habis. Anda tidak dapat mengerjakan ulang.`,
        },
        { status: 403 }
      );
    }

    const totalItems =
      pkg.category === "Pilihan Ganda"
        ? snap.mcQuestions.filter((q) => q.quizPackageId === pkg.id).length ||
          snap.mcQuestions.filter((q) => q.moduleId === pkg.moduleId).length
        : pkg.category === "Teka Teki Silang"
          ? snap.crosswordClues.filter((c) => c.quizPackageId === pkg.id).length ||
            snap.crosswordClues.filter((c) => c.moduleId === pkg.moduleId).length
          : pkg.category === "Games"
            ? (
                snap.sopGames.find((g) => g.quizPackageId === pkg.id) ||
                snap.sopGames.find((g) => g.moduleId === pkg.moduleId)
              )?.orderedSteps.length || 0
            : 1;

    const joinRes = await joinPublicLiveQuizParticipant({
      quizPackageId: pkg.id,
      participantKey,
      participantName,
      participantUnit,
      totalItems,
    });

    if (!joinRes.ok) {
      return NextResponse.json(
        { ok: false, error: joinRes.error },
        { status: joinRes.status }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        sessionStatus: joinRes.session.status,
        participantCount: joinRes.session.participants.length,
        myStatus: joinRes.participant.status,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (action === "heartbeat") {
    const mcAnswers: Record<string, number> = {};
    if (body.mcAnswers && typeof body.mcAnswers === "object" && !Array.isArray(body.mcAnswers)) {
      for (const [k, v] of Object.entries(body.mcAnswers as Record<string, unknown>)) {
        if (typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 26) {
          mcAnswers[k] = v;
        }
      }
    }
    const ttsInputs: Record<string, string> = {};
    if (body.ttsInputs && typeof body.ttsInputs === "object" && !Array.isArray(body.ttsInputs)) {
      for (const [k, v] of Object.entries(body.ttsInputs as Record<string, unknown>)) {
        if (/^\d{1,2}-\d{1,2}$/.test(k) && typeof v === "string") {
          ttsInputs[k] = v;
        }
      }
    }
    const orderedSteps = Array.isArray(body.orderedSteps)
      ? body.orderedSteps.map((s) => String(s || ""))
      : undefined;

    const hb = await recordLiveQuizHeartbeat({
      quizPackageId: pkg.id,
      participantKey,
      participantName: participantName || "Peserta",
      participantUnit,
      durationSeconds:
        body.durationSeconds !== undefined && Number.isFinite(Number(body.durationSeconds))
          ? Math.max(0, Math.floor(Number(body.durationSeconds)))
          : undefined,
      mcAnswers,
      ttsInputs,
      orderedSteps,
      hasEssayOrTaskContent: Boolean(body.hasEssayOrTaskContent),
    });

    return NextResponse.json(
      {
        ok: true,
        sessionStatus: hb?.status || null,
        progressCurrent: hb?.progressCurrent ?? 0,
        progressTotal: hb?.progressTotal ?? 0,
        kicked: hb?.kicked === true,
        error: hb?.kicked
          ? "Anda telah dikeluarkan oleh Trainer dari sesi live quiz ini."
          : undefined,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (action === "cheat") {
    const rawType = String(body.eventType || "") as LiveQuizCheatEventType;
    const eventType: LiveQuizCheatEventType = VALID_CHEAT_TYPES.has(rawType)
      ? rawType
      : "alt_tab";
    const detail = sanitizePlainText(
      typeof body.detail === "string"
        ? body.detail
        : "Berpindah tab atau keluar dari jendela kuis",
      200
    );

    const cheatRes = await recordLiveQuizCheatEvent({
      quizPackageId: pkg.id,
      participantKey,
      participantName: participantName || "Peserta",
      participantUnit,
      eventType,
      detail,
    });

    return NextResponse.json(
      { ok: true, ...cheatRes },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    { ok: false, error: "Aksi tidak dikenali." },
    { status: 400 }
  );
}
