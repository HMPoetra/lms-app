import { NextResponse } from "next/server";
import { resolveMeetingActorFromRequest } from "@/lib/server-meeting-guest";
import {
  isSameOriginRequest,
  rateLimiter,
  readJsonBodyBounded,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";
import { logMeetingClientEvent } from "@/lib/server-meetings-service";
import type { MeetingReactionKey } from "@/lib/meeting-types";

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

  const resolved = await resolveMeetingActorFromRequest(request);
  if (!resolved) {
    return NextResponse.json(
      { ok: false, error: "Sesi login diperlukan untuk mengakses Kelas Online." },
      { status: 401 }
    );
  }
  const actor = resolved.actor;

  // Rate limit reactions & events: max 20 per 20 detik per user
  const rl = rateLimiter.check(`meeting-events:${actor.id}`, 20, 20_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Terlalu banyak reaksi dikirim dalam waktu singkat." },
      { status: 429, headers: { "Cache-Control": "no-store" } }
    );
  }

  const parsed = await readJsonBodyBounded(request, 8 * 1024);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });
  }

  const eventType = String(parsed.data.eventType || "");
  if (
    eventType !== "screen_share_started" &&
    eventType !== "screen_share_stopped" &&
    eventType !== "reaction_sent" &&
    eventType !== "recording_started" &&
    eventType !== "recording_stopped"
  ) {
    return NextResponse.json(
      { ok: false, error: "Tipe event Kelas Online tidak valid." },
      { status: 400 }
    );
  }

  const { code } = await context.params;
  const result = await logMeetingClientEvent({
    roomCode: code,
    actor,
    eventType,
    reactionKey: parsed.data.reactionKey as MeetingReactionKey | undefined,
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: result.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    { ok: true, message: result.message },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
