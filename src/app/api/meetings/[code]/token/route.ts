import { NextResponse } from "next/server";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import {
  isSameOriginRequest,
  rateLimiter,
  readJsonBodyBounded,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";
import { joinRoomAndIssueToken } from "@/lib/server-meetings-service";

export const dynamic = "force-dynamic";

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

  const { code } = await context.params;
  const authUser = await resolveAuthenticatedUserFromRequest(request);
  if (!authUser) {
    return NextResponse.json(
      {
        ok: false,
        requiresLogin: true,
        error: "Sesi login diperlukan untuk bergabung ke Kelas Online.",
      },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }
  if (authUser.accountStatus === "Pending Profile Completion") {
    return NextResponse.json(
      {
        ok: false,
        error: "Lengkapi profil Anda terlebih dahulu sebelum bergabung ke Kelas Online.",
      },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  const rlKey = `meeting-token:${authUser.id}:${code.toUpperCase()}`;

  const rl = rateLimiter.check(rlKey, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Terlalu banyak permintaan join/token. Mohon tunggu sebentar." },
      { status: 429, headers: { "Cache-Control": "no-store" } }
    );
  }

  const parsed = await readJsonBodyBounded(request, 16 * 1024);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });
  }

  const b = parsed.data;
  const providedName =
    typeof b.displayName === "string" ? b.displayName.trim() : "";

  try {
    const result = await joinRoomAndIssueToken({
      roomCode: code,
      actor: authUser,
      displayName: providedName || undefined,
      passcode: typeof b.passcode === "string" ? b.passcode : undefined,
    });

    if (!result.ok) {
      return NextResponse.json(
        { ok: false, code: result.code, error: result.error },
        { status: result.status, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(result, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error("[API_MEETINGS_TOKEN_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal menerbitkan token LiveKit." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
