import { NextResponse } from "next/server";
import { hasPermission } from "@/lib/lms-rbac";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import {
  isSameOriginRequest,
  rateLimiter,
  readJsonBodyBounded,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";
import { getPublicLiveKitStatus } from "@/lib/server-livekit";
import {
  createVirtualRoom,
  listInvitableUsers,
  listVisibleRoomsForUser,
} from "@/lib/server-meetings-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json(
      { ok: false, error: "Sesi autentikasi wajib untuk mengakses Kelas Online." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }
  if (actor.accountStatus === "Pending Profile Completion") {
    return NextResponse.json(
      { ok: false, error: "Lengkapi profil Anda terlebih dahulu sebelum mengakses Kelas Online." },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const engineFilter = searchParams.get("engine");
    const allRooms = await listVisibleRoomsForUser(actor);
    const rooms =
      engineFilter === "local"
        ? allRooms.filter((r) => r.roomEngine === "local" || r.roomCode.startsWith("LCL-"))
        : engineFilter === "livekit"
          ? allRooms.filter((r) => r.roomEngine !== "local" && !r.roomCode.startsWith("LCL-"))
          : allRooms;
    const livekit = getPublicLiveKitStatus();
    const canCreate = hasPermission(actor.role, "create_virtual_meeting");
    const invitableUsers = canCreate ? await listInvitableUsers(actor) : [];

    return NextResponse.json(
      {
        ok: true,
        rooms,
        livekit,
        canCreate,
        invitableUsers,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[API_MEETINGS_GET_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal memuat daftar Kelas Online." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request) || !verifyCsrfDoubleSubmit(request)) {
    return NextResponse.json(
      { ok: false, error: "Origin permintaan tidak diizinkan." },
      { status: 403 }
    );
  }

  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json(
      { ok: false, error: "Sesi login diperlukan untuk membuat ruang Kelas Online." },
      { status: 401 }
    );
  }
  if (actor.accountStatus === "Pending Profile Completion") {
    return NextResponse.json(
      { ok: false, error: "Lengkapi profil Anda terlebih dahulu sebelum membuat Kelas Online." },
      { status: 403 }
    );
  }

  const rl = rateLimiter.check(`meeting-create:${actor.id}`, 15, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Terlalu banyak permintaan pembuatan room. Coba lagi sebentar." },
      { status: 429 }
    );
  }

  const parsed = await readJsonBodyBounded(request, 64 * 1024);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });
  }

  const b = parsed.data;
  try {
    const result = await createVirtualRoom(actor, {
      roomName: String(b.roomName || ""),
      roomDescription: typeof b.roomDescription === "string" ? b.roomDescription : "",
      roomVisibility: b.roomVisibility === "private" ? "private" : "public",
      roomEngine: b.roomEngine === "local" ? "local" : "livekit",
      passcode: typeof b.passcode === "string" ? b.passcode : undefined,
      allowedUserIds: Array.isArray(b.allowedUserIds)
        ? b.allowedUserIds.map((id) => String(id))
        : undefined,
      maxParticipants: b.maxParticipants !== undefined ? Number(b.maxParticipants) : 50,
      waitingRoomEnabled: Boolean(b.waitingRoomEnabled),
      allowParticipantScreenShare:
        b.allowParticipantScreenShare === undefined
          ? true
          : Boolean(b.allowParticipantScreenShare),
      allowParticipantChat:
        b.allowParticipantChat === undefined ? true : Boolean(b.allowParticipantChat),
      scheduledFor: typeof b.scheduledFor === "string" ? b.scheduledFor : null,
      startImmediately: Boolean(b.startImmediately),
    });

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
        livekit: getPublicLiveKitStatus(),
      },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[API_MEETINGS_POST_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Terjadi kesalahan saat membuat ruang Kelas Online." },
      { status: 500 }
    );
  }
}
