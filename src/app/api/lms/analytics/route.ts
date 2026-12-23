import { NextResponse } from "next/server";
import { computeAnalyticsMetrics } from "@/lib/lms-engine";
import {
  getFullServerSnapshot,
  resolveAuthenticatedUserFromRequest,
} from "@/lib/server-lms-service";
import {
  getClientIpFromHeaders,
  rateLimiter,
  serverCache,
} from "@/lib/server-security";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const clientIp = getClientIpFromHeaders(request.headers);
  const rl = rateLimiter.check(`analytics:${clientIp}`, 2000, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Terlalu banyak permintaan analitik." },
      { status: 429 }
    );
  }

  try {
    const actor = await resolveAuthenticatedUserFromRequest(request);
    const roleScope = actor && actor.role !== "trainee" ? "staff" : "public";
    const cacheKey = `analytics:overview:${roleScope}`;
    const ifNoneMatch = request.headers.get("if-none-match");
    const cached = serverCache.get<Record<string, unknown>>(cacheKey);

    if (cached) {
      if (ifNoneMatch && ifNoneMatch === cached.etag) {
        return new NextResponse(null, { status: 304, headers: { ETag: cached.etag } });
      }
      return NextResponse.json(cached.value, {
        status: 200,
        headers: {
          ETag: cached.etag,
          "Cache-Control": "public, max-age=10, stale-while-revalidate=30",
        },
      });
    }

    const snapshot = await getFullServerSnapshot();
    const metrics = computeAnalyticsMetrics({
      enrollments: snapshot.enrollments,
      schedules: snapshot.schedules,
      modules: snapshot.modules,
    });

    const approvedModules = snapshot.modules.filter(
      (m) =>
        m.verificationStatus === "Approved" &&
        (roleScope === "staff" || !m.invitedAudience || m.invitedAudience.mode !== "targeted")
    );

    // Public response strictly omits PII (no emails, phones, trainee lists, or audit entries)
    const payload = {
      ok: true,
      scope: roleScope,
      metrics,
      approvedModulesCount: approvedModules.length,
      totalModulesCount: snapshot.modules.length,
      totalSchedulesCount: snapshot.schedules.filter(
        (s) => s.scheduleStatus !== "Cancelled"
      ).length,
      activePlacementsCount: snapshot.placements.filter((p) => p.isActive).length,
      publicModuleCatalog: approvedModules.slice(0, 12).map((m) => ({
        id: m.id,
        moduleCode: m.moduleCode,
        moduleTitle: m.moduleTitle,
        category: m.category || "Teknis",
        level: m.level || "Intermediate",
        standardHours: m.standardHours,
        totalMaterials: snapshot.materials.filter((mat) => mat.moduleId === m.id).length,
      })),
      source: "supabase",
    };

    const { etag } = serverCache.set(cacheKey, payload, 10_000);
    return NextResponse.json(payload, {
      status: 200,
      headers: {
        ETag: etag,
        "Cache-Control": "public, max-age=10, stale-while-revalidate=30",
      },
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Gagal memuat analitik LMS dari database server." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
