import { NextResponse } from "next/server";
import { checkSupabaseConnection } from "@/lib/server-db";

export const dynamic = "force-dynamic";

export async function GET() {
  const status = await checkSupabaseConnection();

  return NextResponse.json(
    {
      ok: status.ok,
      status: status.ok ? "healthy" : "degraded",
      service: "megavision-lms",
      database: "supabase",
      supabaseReady: status.ok,
      error: status.ok ? undefined : status.error,
      timestamp: new Date().toISOString(),
    },
    {
      status: status.ok ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
