import { NextResponse } from "next/server";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import {
  createGuestActorAccount,
  readGuestMeetingTokenFromRequest,
} from "@/lib/server-meeting-guest";
import {
  isSameOriginRequest,
  rateLimiter,
  readJsonBodyBounded,
} from "@/lib/server-security";
import { getPublicLiveKitStatus } from "@/lib/server-livekit";
import {
  deleteVirtualRoom,
  getPublicRoomDetailForGuest,
  getRoomDetailForUser,
  updateVirtualRoomSettings,
} from "@/lib/server-meetings-service";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ code: string }> }
) {
  const { code } = await context.params;
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    const guest = readGuestMeetingTokenFromRequest(request);
    const guestActor = guest
      ? createGuestActorAccount(guest.guestId, guest.displayName)
      : null;
    const guestResult = await getPublicRoomDetailForGuest(code, guestActor);
    if (!guestResult.ok) {
      return NextResponse.json(
        { ok: false, error: guestResult.error },
        { status: guestResult.status, headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.json(
      {
        ok: true,
        isGuest: true,
        guestName: guest?.displayName || null,
        guestUserId: guest?.guestId || null,
        room: guestResult.room,
        participants: guestResult.participants,
        waitingParticipants: [],
        livekit: getPublicLiveKitStatus(),
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  const result = await getRoomDetailForUser(code, actor);
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: result.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      room: result.room,
      participants: result.participants,
      waitingParticipants: result.waitingParticipants,
      livekit: getPublicLiveKitStatus(),
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ code: string }> }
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

  const parsed = await readJsonBodyBounded(request, 64 * 1024);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });
  }

  const { code } = await context.params;
  const b = parsed.data;
  const result = await updateVirtualRoomSettings(code, actor, {
    roomName: typeof b.roomName === "string" ? b.roomName : undefined,
    roomDescription: typeof b.roomDescription === "string" ? b.roomDescription : undefined,
    roomVisibility:
      b.roomVisibility === "private" || b.roomVisibility === "public"
        ? b.roomVisibility
        : undefined,
    maxParticipants:
      b.maxParticipants !== undefined ? Number(b.maxParticipants) : undefined,
    passcode: typeof b.passcode === "string" ? b.passcode : undefined,
    clearPasscode: typeof b.clearPasscode === "boolean" ? b.clearPasscode : undefined,
    scheduledFor:
      b.scheduledFor === null || typeof b.scheduledFor === "string"
        ? (b.scheduledFor as string | null)
        : undefined,
    isLocked: typeof b.isLocked === "boolean" ? b.isLocked : undefined,
    waitingRoomEnabled:
      typeof b.waitingRoomEnabled === "boolean" ? b.waitingRoomEnabled : undefined,
    allowParticipantScreenShare:
      typeof b.allowParticipantScreenShare === "boolean"
        ? b.allowParticipantScreenShare
        : undefined,
    allowParticipantChat:
      typeof b.allowParticipantChat === "boolean" ? b.allowParticipantChat : undefined,
    allowedUserIds: Array.isArray(b.allowedUserIds)
      ? b.allowedUserIds.map((id) => String(id))
      : undefined,
  });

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

export async function DELETE(
  request: Request,
  context: { params: Promise<{ code: string }> }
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

  const rl = rateLimiter.check(`meeting-delete:${actor.id}`, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Terlalu banyak permintaan penghapusan room. Coba lagi sebentar." },
      { status: 429 }
    );
  }

  const { code } = await context.params;
  const result = await deleteVirtualRoom(code, actor);
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: result.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(result, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}
