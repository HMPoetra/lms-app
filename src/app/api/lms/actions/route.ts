import { NextResponse } from "next/server";
import {
  executeLmsServerAction,
  resolveAuthenticatedUserFromRequest,
} from "@/lib/server-lms-service";
import { getClientIpFromHeaders, rateLimiter } from "@/lib/server-security";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const actor = resolveAuthenticatedUserFromRequest(request);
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

  let body: { action?: unknown; payload?: unknown } = {};
  try {
    body = (await request.json()) as { action?: unknown; payload?: unknown };
  } catch {
    return NextResponse.json(
      { ok: false, error: "Format payload JSON tidak valid." },
      { status: 400 }
    );
  }

  const action = typeof body.action === "string" ? body.action.trim() : "";
  if (!action) {
    return NextResponse.json(
      { ok: false, error: "Parameter action wajib disertakan." },
      { status: 400 }
    );
  }

  const payload =
    body.payload && typeof body.payload === "object" && !Array.isArray(body.payload)
      ? (body.payload as Record<string, unknown>)
      : {};

  const result = executeLmsServerAction({ actor, action, payload });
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
}
