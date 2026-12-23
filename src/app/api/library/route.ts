import { NextResponse } from "next/server";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import {
  isSameOriginRequest,
  rateLimiter,
  readJsonBodyBounded,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";
import { createLibraryItem, listLibraryItems } from "@/lib/server-library-service";
import { readFullSnapshotFromDb } from "@/lib/server-db";
import { notifyLibraryApprovalChange } from "@/lib/server-actions-approval";
import { rebuildLocalKbIndex } from "@/lib/kb-extractor";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json(
      { ok: false, error: "Silakan masuk terlebih dahulu untuk mengakses Pustaka Kerja." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const result = await listLibraryItems(actor, {
      category: searchParams.get("category"),
      division: searchParams.get("division"),
      search: searchParams.get("search"),
    });

    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: result.error },
        { status: result.status, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(result, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("[API_LIBRARY_GET_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal memuat daftar Pustaka Kerja." },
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
      { ok: false, error: "Sesi login diperlukan untuk menambah materi pustaka." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const rl = rateLimiter.check(`library-create:${actor.id}`, 30, 60_000);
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
    const result = await createLibraryItem(actor, parsed.data);
    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: result.error },
        { status: result.status, headers: NO_STORE_HEADERS }
      );
    }

    if (result.item?.approvalStatus === "Pending Approval") {
      try {
        const snap = await readFullSnapshotFromDb({ forceFresh: false });
        await notifyLibraryApprovalChange({
          snap,
          actor,
          itemId: result.item.id,
          itemTitle: result.item.title,
          toStatus: "Pending Approval",
          submittedBy: actor.id,
        });
      } catch {
        // Non-fatal notification delivery
      }
    }

    if (result.item?.approvalStatus === "Approved") {
      void rebuildLocalKbIndex().catch(() => undefined);
    }

    return NextResponse.json(result, { status: 201, headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("[API_LIBRARY_POST_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal menyimpan materi Pustaka Kerja." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
