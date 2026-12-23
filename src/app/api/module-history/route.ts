import { NextResponse } from "next/server";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import {
  isSameOriginRequest,
  rateLimiter,
  readJsonBodyBounded,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";
import {
  createModuleTrainingHistory,
  listModuleTrainingHistories,
} from "@/lib/server-module-history-service";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json(
      { ok: false, error: "Silakan masuk terlebih dahulu." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const modParam = searchParams.get("moduleId");
    const moduleId = modParam && /^\d+$/.test(modParam) ? Number(modParam) : null;
    const includeSources = searchParams.get("includeSources") === "1";

    const result = await listModuleTrainingHistories(actor, {
      moduleId,
      includeSources,
    });
    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: result.error },
        { status: result.status, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(result, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("[API_MODULE_HISTORY_GET_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal memuat History Pelatihan Modul." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request) || !verifyCsrfDoubleSubmit(request)) {
    return NextResponse.json(
      { ok: false, error: "Origin permintaan tidak diizinkan." },
      { status: 403, headers: NO_STORE_HEADERS }
    );
  }

  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json(
      { ok: false, error: "Sesi login diperlukan untuk menambahkan history pelatihan." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const rl = rateLimiter.check(`module-history-create:${actor.id}`, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Terlalu banyak permintaan. Coba lagi sebentar." },
      { status: 429, headers: NO_STORE_HEADERS }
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
    const result = await createModuleTrainingHistory(actor, parsed.data);
    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: result.error },
        { status: result.status, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(result, { status: 201, headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("[API_MODULE_HISTORY_POST_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal menyimpan History Pelatihan Modul." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
