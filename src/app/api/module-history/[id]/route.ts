import { NextResponse } from "next/server";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import {
  isSameOriginRequest,
  rateLimiter,
  readJsonBodyBounded,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";
import {
  deleteModuleTrainingHistory,
  updateModuleTrainingHistory,
} from "@/lib/server-module-history-service";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

function parsePositiveId(raw: string): number {
  if (!/^\d+$/.test(raw)) return -1;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : -1;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!isSameOriginRequest(request) || !verifyCsrfDoubleSubmit(request)) {
    return NextResponse.json(
      { ok: false, error: "Origin permintaan tidak diizinkan." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json(
      { ok: false, error: "Sesi login diperlukan untuk memperbarui history pelatihan." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const rl = rateLimiter.check(`module-history-update:${actor.id}`, 40, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Terlalu banyak permintaan. Coba lagi sebentar." },
      { status: 429, headers: NO_STORE_HEADERS }
    );
  }

  const { id: rawId } = await context.params;
  const id = parsePositiveId(rawId);
  if (id < 0) {
    return NextResponse.json(
      { ok: false, error: "ID history pelatihan tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const parsed = await readJsonBodyBounded(request, 512 * 1024);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const result = await updateModuleTrainingHistory(actor, id, parsed.data);
    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: result.error },
        { status: result.status, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(result, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("[API_MODULE_HISTORY_PATCH_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal memperbarui History Pelatihan Modul." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!isSameOriginRequest(request) || !verifyCsrfDoubleSubmit(request)) {
    return NextResponse.json(
      { ok: false, error: "Origin permintaan tidak diizinkan." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json(
      { ok: false, error: "Sesi login diperlukan untuk menghapus history pelatihan." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const rl = rateLimiter.check(`module-history-delete:${actor.id}`, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Terlalu banyak permintaan. Coba lagi sebentar." },
      { status: 429, headers: NO_STORE_HEADERS }
    );
  }

  const { id: rawId } = await context.params;
  const id = parsePositiveId(rawId);
  if (id < 0) {
    return NextResponse.json(
      { ok: false, error: "ID history pelatihan tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const result = await deleteModuleTrainingHistory(actor, id);
    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: result.error },
        { status: result.status, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(result, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("[API_MODULE_HISTORY_DELETE_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal menghapus History Pelatihan Modul." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
