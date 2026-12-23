import { NextResponse } from "next/server";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import { isSameOriginRequest,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";
import { endVirtualRoomForEveryone } from "@/lib/server-meetings-service";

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

  const { code } = await context.params;
  const result = await endVirtualRoomForEveryone(code, actor);
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: result.status, headers: { "Cache-Control": "no-store" } }
    );
  }
  return NextResponse.json(
    { ok: true, room: result.room },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
