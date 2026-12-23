import { NextResponse } from "next/server";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import { isSameOriginRequest, rateLimiter,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";
import { muteAllRoomParticipants } from "@/lib/server-meetings-service";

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

  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json(
      { ok: false, error: "Sesi autentikasi wajib." },
      { status: 401 }
    );
  }

  const rl = rateLimiter.check(`meeting-mute-all:${actor.id}`, 10, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Permintaan Mute All terlalu cepat. Coba lagi sebentar." },
      { status: 429 }
    );
  }

  const { code } = await context.params;
  const result = await muteAllRoomParticipants(code, actor);
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: result.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    { ok: true, mutedTracks: result.mutedTracks },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
