import { NextResponse } from "next/server";
import { hasPermission } from "@/lib/lms-rbac";
import {
  buildRepositoryGlobalIndex,
  computeRepositoryMetrics,
  paginateItems,
  RepositoryGroupId,
  searchRepositoryIndex,
} from "@/lib/lms-repository";
import {
  getScopedStateForUser,
  resolveAuthenticatedUserFromRequest,
} from "@/lib/server-lms-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  let actor: Awaited<ReturnType<typeof resolveAuthenticatedUserFromRequest>>;
  try {
    actor = await resolveAuthenticatedUserFromRequest(request);
  } catch {
    return NextResponse.json(
      { ok: false, error: "Gagal memverifikasi sesi API Pusat Data." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
  if (!actor) {
    return NextResponse.json(
      { ok: false, error: "Sesi login wajib untuk mengakses API Pusat Data." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }
  if (!hasPermission(actor.role, "view_repository")) {
    return NextResponse.json(
      { ok: false, error: "Peran Anda tidak diizinkan mengakses Pusat Data LMS." },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q") || "";
  const groupParam = (searchParams.get("group") || searchParams.get("category") || "all") as
    | RepositoryGroupId
    | "all";
  const status = searchParams.get("status") || "ALL";
  const rawPage = Number(searchParams.get("page") || 1);
  const page = Number.isFinite(rawPage) ? Math.max(1, Math.floor(rawPage)) : 1;
  const rawPageSize = Number(searchParams.get("pageSize") || 20);
  const pageSize = Number.isFinite(rawPageSize)
    ? Math.min(100, Math.max(1, Math.floor(rawPageSize)))
    : 20;

  try {
    const scopedState = await getScopedStateForUser(actor);
    const safeSnap = scopedState.snapshot;

    const metrics = computeRepositoryMetrics(safeSnap, actor.role);
    const index = buildRepositoryGlobalIndex(safeSnap, actor.role);
    const filtered = searchRepositoryIndex(index, q, {
      groupId: groupParam,
      status: status !== "all" ? status : "ALL",
    });
    const paged = paginateItems(filtered, page, pageSize);

    return NextResponse.json(
      {
        ok: true,
        metrics,
        items: paged.slice,
        pagination: {
          totalItems: paged.totalItems,
          totalPages: paged.totalPages,
          currentPage: paged.currentPage,
          pageSize,
        },
        source: "supabase",
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "Gagal memuat indeks Pusat Data LMS dari database." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
