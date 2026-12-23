import { NextResponse } from "next/server";
import { resolveMeetingActorFromRequest } from "@/lib/server-meeting-guest";
import {
  isSameOriginRequest,
  rateLimiter,
  readJsonBodyBounded,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";
import {
  getRoomMessagesPaginated,
  sendRoomChatMessage,
} from "@/lib/server-meetings-service";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ code: string }> }
) {
  const resolved = await resolveMeetingActorFromRequest(request);
  if (!resolved) {
    return NextResponse.json(
      { ok: false, error: "Sesi login diperlukan untuk membaca chat Kelas Online." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { code } = await context.params;
  const { searchParams } = new URL(request.url);
  const limit = Number(searchParams.get("limit") || 50);
  const before = searchParams.get("before");

  const result = await getRoomMessagesPaginated({
    roomCode: code,
    actor: resolved.actor,
    limit,
    before,
  });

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
      { ok: false, error: "Sesi login diperlukan untuk mengirim pesan di Kelas Online." },
      { status: 401 }
    );
  }
  const actor = resolved.actor;

  // Rate limit chat: max 25 pesan per 30 detik per user
  const rl = rateLimiter.check(`meeting-chat:${actor.id}`, 25, 30_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Anda mengirim pesan terlalu cepat. Mohon tunggu beberapa detik." },
      { status: 429, headers: { "Cache-Control": "no-store" } }
    );
  }

  const parsed = await readJsonBodyBounded(request, 16 * 1024);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });
  }

  const { code } = await context.params;
  const result = await sendRoomChatMessage({
    roomCode: code,
    actor,
    content: String(parsed.data.content || ""),
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: result.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    { ok: true, message: result.message },
    { status: 201, headers: { "Cache-Control": "no-store" } }
  );
}
