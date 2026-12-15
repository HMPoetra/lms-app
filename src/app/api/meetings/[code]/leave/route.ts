import { NextResponse } from "next/server";
import { resolveMeetingActorFromRequest } from "@/lib/server-meeting-guest";
import { isSameOriginRequest } from "@/lib/server-security";
import { leaveVirtualRoom } from "@/lib/server-meetings-service";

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

  const resolved = await resolveMeetingActorFromRequest(request);
  if (!resolved) {
    return NextResponse.json(
      { ok: false, error: "Sesi Kelas Online tidak ditemukan." },
      { status: 401 }
    );
  }

  const { code } = await context.params;
  const result = await leaveVirtualRoom(code, resolved.actor);
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
  }
  return NextResponse.json({ ok: true }, { status: 200, headers: { "Cache-Control": "no-store" } });
}
