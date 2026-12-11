import { NextResponse } from "next/server";
import { checkSupabaseConnection } from "@/lib/server-db";
import { getClientIpFromHeaders, rateLimiter } from "@/lib/server-security";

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
  const deep = url.searchParams.get("deep") === "1";
  const status = deep
    ? await checkSupabaseConnection()
    : { ok: true as const };

  return NextResponse.json(
    {
      ok: status.ok,
      status: status.ok ? "healthy" : "degraded",
      service: "megavision-lms",
      mode: deep ? "readiness" : "liveness",
      database: deep ? "supabase" : undefined,
      supabaseReady: deep ? status.ok : undefined,
      error: status.ok ? undefined : ("error" in status ? status.error : undefined),
      timestamp: new Date().toISOString(),
    },
    {
      status: status.ok ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
