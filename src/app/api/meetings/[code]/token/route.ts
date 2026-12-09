import { NextResponse } from "next/server";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import {
  attachGuestMeetingCookie,
  createGuestActorAccount,
  createNewGuestId,
  readGuestMeetingTokenFromRequest,
} from "@/lib/server-meeting-guest";
import {
  getClientIpFromHeaders,
  isSameOriginRequest,
  rateLimiter,
  readJsonBodyBounded,
} from "@/lib/server-security";
import { joinRoomAndIssueToken } from "@/lib/server-meetings-service";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ code: string }> }
) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json(
      { ok: false, error: "Origin permintaan tidak diizinkan." },
      { status: 403 }
    );
  }

  const { code } = await context.params;
  const authUser = await resolveAuthenticatedUserFromRequest(request);
  const existingGuest = authUser ? null : readGuestMeetingTokenFromRequest(request);

  const rlKey = authUser
    ? `meeting-token:${authUser.id}:${code.toUpperCase()}`
    : `meeting-token:guest:${existingGuest?.guestId || getClientIpFromHeaders(request.headers)}:${code.toUpperCase()}`;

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

  const isGuest = !authUser;
  const guestId = existingGuest?.guestId || createNewGuestId();
  const resolvedGuestName = providedName || existingGuest?.displayName || "";
  const actor = authUser
    ? authUser
    : createGuestActorAccount(guestId, resolvedGuestName);

  try {
    const result = await joinRoomAndIssueToken({
      roomCode: code,
      actor,
      displayName: authUser ? providedName || undefined : resolvedGuestName,
      passcode: typeof b.passcode === "string" ? b.passcode : undefined,
    });

    if (!result.ok) {
      return NextResponse.json(
        { ok: false, code: result.code, error: result.error },
        { status: result.status, headers: { "Cache-Control": "no-store" } }
      );
    }

    const res = NextResponse.json(result, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
    if (isGuest) {
      attachGuestMeetingCookie(res, actor.id, resolvedGuestName);
    }
    return res;
  } catch (err) {
    console.error("[API_MEETINGS_TOKEN_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal menerbitkan token LiveKit." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
