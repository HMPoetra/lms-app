import { NextResponse } from "next/server";
import { checkSupabaseConnection } from "@/lib/server-db";
import { probeDomainSchemas } from "@/lib/supabase-admin";
import { getClientIpFromHeaders, rateLimiter } from "@/lib/server-security";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const ip = getClientIpFromHeaders(request.headers);
  const rl = rateLimiter.check(`health:${ip}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, status: "rate_limited", error: "Terlalu banyak permintaan health check." },
      { status: 429, headers: { "Retry-After": String(Math.max(1, Math.ceil((rl.resetAtMs - Date.now()) / 1000))), "Cache-Control": "no-store" } }
    );
  }

  const url = new URL(request.url);
  const requestedDeep = url.searchParams.get("deep") === "1";
  const requestedSchemas = url.searchParams.get("schemas") === "1";
  const internalToken = (process.env.HEALTHCHECK_TOKEN || "").trim();
  const providedToken = (request.headers.get("x-healthcheck-token") || "").trim();
  const actor = requestedDeep || requestedSchemas ? await resolveAuthenticatedUserFromRequest(request).catch(() => null) : null;
  const canViewDiagnostics =
    (internalToken.length > 0 && providedToken === internalToken) ||
    actor?.role === "kepala_admin" ||
    actor?.role === "admin";
  const deep = requestedDeep && canViewDiagnostics;
  const inspectSchemas = requestedSchemas && canViewDiagnostics;
  const status = deep
    ? await checkSupabaseConnection()
    : { ok: true as const };
  const schemaProbes = deep && inspectSchemas && status.ok
    ? await probeDomainSchemas()
    : undefined;

  return NextResponse.json(
    {
      ok: status.ok,
      status: status.ok ? "healthy" : "degraded",
      service: "megavision-lms",
      mode: deep ? "readiness" : "liveness",
      database: deep ? "supabase" : undefined,
      supabaseReady: deep ? status.ok : undefined,
      schemaMode: deep && "schemaMode" in status ? status.schemaMode : undefined,
      resolvedSchema: deep && "resolvedSchema" in status ? status.resolvedSchema : undefined,
      schemas: schemaProbes,
      error: deep && !status.ok && "error" in status ? status.error : undefined,
      timestamp: new Date().toISOString(),
    },
    {
      status: status.ok ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
