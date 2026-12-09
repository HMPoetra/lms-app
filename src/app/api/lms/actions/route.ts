import { NextResponse } from "next/server";
import {
  executeLmsServerAction,
  resolveAuthenticatedUserFromRequest,
} from "@/lib/server-lms-service";
import {
  getClientIpFromHeaders,
  isSameOriginRequest,
  rateLimiter,
  readJsonBodyBounded,
} from "@/lib/server-security";

export const dynamic = "force-dynamic";

const MAX_ACTION_BODY_BYTES = 2 * 1024 * 1024; // 2 MB cap

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json(
      { ok: false, error: "Origin permintaan aksi tidak diizinkan." },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  let actor: Awaited<ReturnType<typeof resolveAuthenticatedUserFromRequest>>;
  try {
    actor = await resolveAuthenticatedUserFromRequest(request);
  } catch {
    return NextResponse.json(
      { ok: false, error: "Gagal memverifikasi sesi login di server." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
  if (!actor) {
    return NextResponse.json(
      { ok: false, error: "Sesi login wajib aktif sebelum melakukan perubahan data." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const clientIp = getClientIpFromHeaders(request.headers);
  const rl = rateLimiter.check(`action:${actor.id}:${clientIp}`, 240, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Batas frekuensi aksi tercapai. Tunggu beberapa detik." },
      { status: 429 }
    );
  }

  const parsed = await readJsonBodyBounded(request, MAX_ACTION_BODY_BYTES);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status }
    );
  }
  const body = parsed.data as { action?: unknown; payload?: unknown };

  const action = typeof body.action === "string" ? body.action.trim() : "";
  if (!action) {
    return NextResponse.json(
      { ok: false, error: "Parameter action wajib disertakan." },
      { status: 400 }
    );
  }

  if (
    body.payload !== undefined &&
    body.payload !== null &&
    (typeof body.payload !== "object" || Array.isArray(body.payload))
  ) {
    return NextResponse.json(
      { ok: false, error: "Parameter payload harus berupa objek JSON." },
      { status: 400 }
    );
  }

  const payload =
    body.payload && typeof body.payload === "object" && !Array.isArray(body.payload)
      ? (body.payload as Record<string, unknown>)
      : {};

  try {
    const result = await executeLmsServerAction({ actor, action, payload });
    return NextResponse.json(
      {
        ok: result.ok,
        error: result.error,
        warnings: result.warnings,
        data: result.data,
        user: result.user,
        snapshot: result.snapshot,
      },
      { status: result.status, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Terjadi kesalahan internal server saat memproses aksi.";
    return NextResponse.json(
      { ok: false, error: message },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
