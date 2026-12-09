import { NextResponse } from "next/server";
import { hasPermission } from "@/lib/lms-rbac";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import {
  getLiveQuizControlRoomData,
  trainerControlLiveQuiz,
} from "@/lib/server-live-quiz-service";
import {
  isSameOriginRequest,
  rateLimiter,
  readJsonBodyBounded,
} from "@/lib/server-security";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ quizId: string }> }
) {
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json(
      { ok: false, error: "Sesi autentikasi wajib." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }
  if (!hasPermission(actor.role, "manage_quiz")) {
    return NextResponse.json(
      { ok: false, error: "Hanya Trainer atau Kepala Admin yang dapat mengakses Live Score Quiz." },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { quizId } = await context.params;
  const decodedId = decodeURIComponent(String(quizId || "")).trim();
  const data = await getLiveQuizControlRoomData(decodedId);
  if (!data.ok) {
    return NextResponse.json(
      { ok: false, error: data.error },
      { status: data.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(data, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ quizId: string }> }
) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json(
      { ok: false, error: "Origin permintaan tidak diizinkan." },
      { status: 403 }
    );
  }

  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json(
      { ok: false, error: "Sesi autentikasi wajib." },
      { status: 401 }
    );
  }
  if (!hasPermission(actor.role, "manage_quiz")) {
    return NextResponse.json(
      { ok: false, error: "Hanya Trainer atau Kepala Admin yang dapat mengontrol Live Quiz." },
      { status: 403 }
    );
  }

  const rl = rateLimiter.check(`quiz-live-ctrl:${actor.id}`, 40, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Terlalu banyak permintaan kontrol. Tunggu sebentar." },
      { status: 429 }
    );
  }

  const parsed = await readJsonBodyBounded(request, 8 * 1024);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });
  }

  const action = String(parsed.data.action || "");
  if (
    action !== "open_lobby" &&
    action !== "start" &&
    action !== "end" &&
    action !== "reset_lobby" &&
    action !== "kick_participant" &&
    action !== "delete_participant"
  ) {
    return NextResponse.json(
      { ok: false, error: "Aksi live quiz tidak valid." },
      { status: 400 }
    );
  }

  const participantKey =
    typeof parsed.data.participantKey === "string"
      ? parsed.data.participantKey.trim()
      : "";
  const rawSubmissionId = Number(parsed.data.submissionId);
  const submissionId =
    Number.isFinite(rawSubmissionId) && rawSubmissionId > 0
      ? Math.floor(rawSubmissionId)
      : undefined;

  if (
    (action === "kick_participant" || action === "delete_participant") &&
    !participantKey
  ) {
    return NextResponse.json(
      { ok: false, error: "Peserta tidak valid." },
      { status: 400 }
    );
  }

  const { quizId } = await context.params;
  const decodedId = decodeURIComponent(String(quizId || "")).trim();

  const res = await trainerControlLiveQuiz({
    quizPackageId: decodedId,
    actor,
    action,
    participantKey: participantKey || undefined,
    submissionId,
  });

  if (!res.ok) {
    return NextResponse.json(
      { ok: false, error: res.error },
      { status: res.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  const full = await getLiveQuizControlRoomData(decodedId);
  if (!full.ok) {
    return NextResponse.json(
      { ok: true, session: res.session },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(full, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}
