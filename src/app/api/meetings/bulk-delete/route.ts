import { NextResponse } from "next/server";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import {
  isSameOriginRequest,
  rateLimiter,
  readJsonBodyBounded,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";
import { deleteVirtualRoomsBulk } from "@/lib/server-meetings-service";

export const dynamic = "force-dynamic";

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
      { ok: false, error: "Sesi autentikasi wajib." },
      { status: 401 }
    );
  }

  const rl = rateLimiter.check(`meeting-bulk-delete:${actor.id}`, 10, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Terlalu banyak permintaan penghapusan massal. Tunggu sebentar." },
      { status: 429 }
    );
  }

  const parsed = await readJsonBodyBounded(request, 32 * 1024);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });
  }

  const roomCodes = Array.isArray(parsed.data.roomCodes)
    ? parsed.data.roomCodes.map((c) => String(c))
    : [];
  if (roomCodes.length === 0) {
    return NextResponse.json(
      { ok: false, error: "Pilih minimal satu room untuk dihapus." },
      { status: 400 }
    );
  }

  const result = await deleteVirtualRoomsBulk(roomCodes, actor);
  return NextResponse.json(result, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}
