import { NextResponse } from "next/server";
import { hasPermission } from "@/lib/lms-rbac";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import {
  askLocalLmsChatbot,
  getActiveAssessmentLockReason,
  getChatbotStateForActor,
} from "@/lib/local-rag-engine";
import { deleteChatSessionForUserFromStore } from "@/lib/server-enhancement-store";
import {
  isSameOriginRequest,
  rateLimiter,
  readJsonBodyBounded,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }
  if (!hasPermission(actor.role, "use_ai_chatbot")) {
    return NextResponse.json({ ok: false, error: "Forbidden." }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const sessionId = searchParams.get("sessionId") || undefined;

  try {
    const state = await getChatbotStateForActor({ actor, sessionId });
    return NextResponse.json(
      { ok: true, ...state },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[CHATBOT_GET_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal memuat riwayat percakapan Vira." },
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
  if (!hasPermission(actor.role, "use_ai_chatbot")) {
    return NextResponse.json({ ok: false, error: "Forbidden." }, { status: 403 });
  }

  const rl = rateLimiter.check(`chatbot:${actor.id}`, 45, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Terlalu banyak pertanyaan dalam 1 menit." },
      { status: 429 }
    );
  }

  const parsed = await readJsonBodyBounded(request, 32 * 1024);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });
  }

  const body = parsed.data as Record<string, unknown>;
  const question = typeof body.question === "string" ? body.question.trim() : "";
  const sessionId = typeof body.sessionId === "string" ? body.sessionId.trim() : undefined;

  if (!question) {
    return NextResponse.json(
      { ok: false, error: "Pertanyaan wajib diisi." },
      { status: 400 }
    );
  }

  try {
    const lockReason = await getActiveAssessmentLockReason(actor);
    if (lockReason) {
      return NextResponse.json(
        { ok: false, assessmentLocked: true, error: lockReason },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }
    const result = await askLocalLmsChatbot({ actor, question, sessionId });
    return NextResponse.json(
      { ok: true, ...result },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("VIRA_ASSESSMENT_LOCKED:")) {
      return NextResponse.json(
        {
          ok: false,
          assessmentLocked: true,
          error: err.message.replace("VIRA_ASSESSMENT_LOCKED:", ""),
        },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }
    console.error("[CHATBOT_POST_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal memproses pertanyaan di layanan Vira." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  if (!isSameOriginRequest(request) || !verifyCsrfDoubleSubmit(request)) {
    return NextResponse.json({ ok: false, error: "Origin tidak diizinkan." }, { status: 403 });
  }
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const sessionId = searchParams.get("sessionId") || "";
  if (!sessionId) {
    return NextResponse.json({ ok: false, error: "sessionId diperlukan." }, { status: 400 });
  }

  await deleteChatSessionForUserFromStore(sessionId, actor.id);
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
