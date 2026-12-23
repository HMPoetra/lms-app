import { NextResponse } from "next/server";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import {
  isSameOriginRequest,
  rateLimiter,
  readJsonBodyBounded,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";
import {
  deleteLibraryItem,
  getLibraryItemById,
  updateLibraryItem,
} from "@/lib/server-library-service";
import { readFullSnapshotFromDb } from "@/lib/server-db";
import { notifyLibraryApprovalChange } from "@/lib/server-actions-approval";
import { rebuildLocalKbIndex } from "@/lib/kb-extractor";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

function parsePositiveId(raw: string): number {
  if (!/^\d+$/.test(raw)) return -1;
  const num = Number(raw);
  return Number.isSafeInteger(num) && num > 0 ? num : -1;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json(
      { ok: false, error: "Silakan masuk terlebih dahulu untuk membuka materi pustaka." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const { id: rawId } = await context.params;
  const id = parsePositiveId(rawId);
  if (id < 0) {
    return NextResponse.json(
      { ok: false, error: "ID materi pustaka tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const trackView = searchParams.get("trackView") === "1";
    const result = await getLibraryItemById(actor, id, { trackView });

    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: result.error },
        { status: result.status, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(result, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("[API_LIBRARY_ITEM_GET_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal memuat detail materi pustaka." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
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
      { ok: false, error: "Sesi login diperlukan untuk mengubah materi pustaka." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const rl = rateLimiter.check(`library-update:${actor.id}`, 40, 60_000);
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
      { ok: false, error: "ID materi pustaka tidak valid." },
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
    const result = await updateLibraryItem(actor, id, parsed.data);
    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: result.error },
        { status: result.status, headers: NO_STORE_HEADERS }
      );
    }

    if (result.item?.approvalStatus === "Pending Approval" && actor.role !== "kepala_admin") {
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

    return NextResponse.json(result, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("[API_LIBRARY_ITEM_PATCH_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal memperbarui materi pustaka." },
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
      { ok: false, error: "Sesi login diperlukan untuk menghapus materi pustaka." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const rl = rateLimiter.check(`library-delete:${actor.id}`, 30, 60_000);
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
      { ok: false, error: "ID materi pustaka tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const result = await deleteLibraryItem(actor, id);
    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: result.error },
        { status: result.status, headers: NO_STORE_HEADERS }
      );
    }

    void rebuildLocalKbIndex().catch(() => undefined);
    return NextResponse.json(result, { status: 200, headers: NO_STORE_HEADERS });
  } catch (err) {
    console.error("[API_LIBRARY_ITEM_DELETE_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal menghapus materi pustaka." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
