import { NextResponse } from "next/server";
import { resolveMeetingActorFromRequest } from "@/lib/server-meeting-guest";
import { getRoomDetailForUser } from "@/lib/server-meetings-service";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ code: string }> }
) {
  const resolved = await resolveMeetingActorFromRequest(request);
  if (!resolved) {
    return NextResponse.json(
      { ok: false, error: "Sesi login diperlukan untuk mengakses Kelas Online." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { code } = await context.params;
  const detail = await getRoomDetailForUser(code, resolved.actor);
  if (!detail.ok) {
    return NextResponse.json(
      { ok: false, error: detail.error },
      { status: detail.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      room: detail.room,
      participants: detail.participants,
      waitingParticipants: detail.waitingParticipants,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
