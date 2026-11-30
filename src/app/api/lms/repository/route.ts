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
  getFullServerSnapshot,
  resolveAuthenticatedUserFromRequest,
} from "@/lib/server-lms-service";
import { stripUserSecrets } from "@/lib/server-reconcile";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const actor = resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json(
      { ok: false, error: "Sesi login wajib untuk mengakses Repository API." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }
  if (!hasPermission(actor.role, "view_repository")) {
    return NextResponse.json(
      { ok: false, error: "Peran Anda tidak diizinkan mengakses Repository Data LMS." },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q") || "";
  const groupParam = (searchParams.get("group") || searchParams.get("category") || "all") as
    | RepositoryGroupId
    | "all";
  const status = searchParams.get("status") || "ALL";
  const page = Math.max(1, Number(searchParams.get("page") || 1));
  const pageSize = Math.min(100, Math.max(1, Number(searchParams.get("pageSize") || 20)));

  const rawSnap = getFullServerSnapshot();
  const safeSnap = {
    ...rawSnap,
    users: rawSnap.users.map(stripUserSecrets),
  };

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
      source: "server_sqlite",
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
