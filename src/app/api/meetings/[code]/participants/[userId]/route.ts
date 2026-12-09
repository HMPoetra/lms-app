import { NextResponse } from "next/server";
import { resolveMeetingActorFromRequest } from "@/lib/server-meeting-guest";
import {
  isSameOriginRequest,
  rateLimiter,
  readJsonBodyBounded,
} from "@/lib/server-security";
import {
  ParticipantModerationAction,
  performParticipantAction,
} from "@/lib/server-meetings-service";

export const dynamic = "force-dynamic";

const ALLOWED_ACTIONS = new Set<ParticipantModerationAction>([
  "admit",
  "reject",
  "mute",
  "remove",
  "toggle_screen_share",
  "promote_moderator",
  "demote_moderator",
  "transfer_host",
  "raise_hand",
  "lower_hand",
]);

export async function POST(
  request: Request,
  context: { params: Promise<{ code: string; userId: string }> }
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
      { ok: false, error: "Sesi autentikasi wajib." },
      { status: 401 }
    );
  }
  const actor = resolved.actor;

  const rl = rateLimiter.check(`meeting-part-action:${actor.id}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Terlalu banyak permintaan aksi peserta. Tunggu sebentar." },
      { status: 429 }
    );
  }

  const parsed = await readJsonBodyBounded(request, 16 * 1024);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });
  }

  const action = String(parsed.data.action || "") as ParticipantModerationAction;
  if (!ALLOWED_ACTIONS.has(action)) {
    return NextResponse.json(
      { ok: false, error: "Aksi peserta tidak valid." },
      { status: 400 }
    );
  }

  const { code, userId } = await context.params;
  const decodedTargetUserId = decodeURIComponent(userId);
  if (
    resolved.isGuest &&
    ((action !== "raise_hand" && action !== "lower_hand") || decodedTargetUserId !== actor.id)
  ) {
    return NextResponse.json(
      { ok: false, error: "Peserta tamu hanya dapat mengubah status angkat tangan miliknya sendiri." },
      { status: 403 }
    );
  }

  const result = await performParticipantAction({
    roomCode: code,
    actor,
    targetUserId: decodedTargetUserId,
    action,
    value: typeof parsed.data.value === "boolean" ? parsed.data.value : undefined,
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: result.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    { ok: true, room: result.room, participant: result.participant },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
