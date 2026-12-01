import { NextResponse } from "next/server";
import { getServerDb } from "@/lib/server-db";

export const dynamic = "force-dynamic";

export async function GET() {
  let sqliteReady = false;

  try {
    const db = getServerDb();
    db.prepare("SELECT 1").get();
    sqliteReady = true;
  } catch (err) {
    console.error("[HEALTH_DB_CHECK_FAILED]", err);
  }

  return NextResponse.json(
    {
      ok: sqliteReady,
      status: sqliteReady ? "healthy" : "degraded",
      service: "megavision-lms",
      sqliteReady,
      timestamp: new Date().toISOString(),
    },
    {
      status: sqliteReady ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
