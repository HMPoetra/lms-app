import { NextResponse } from "next/server";
import { resolveDbPoolConfig } from "@/lib/db-pool";
import { getServerDb } from "@/lib/server-db";

export const dynamic = "force-dynamic";

export async function GET() {
  const poolConfig = resolveDbPoolConfig();
  let sqliteReady = false;
  let userCount = 0;

  try {
    const db = getServerDb();
    const row = db.prepare("SELECT COUNT(*) AS cnt FROM users").get() as { cnt?: number } | undefined;
    sqliteReady = true;
    userCount = Number(row?.cnt || 0);
  } catch (err) {
    console.error("[HEALTH_DB_CHECK_FAILED]", err);
  }

  return NextResponse.json(
    {
      ok: sqliteReady,
      status: sqliteReady ? "healthy" : "degraded",
      service: "megavision-lms",
      dbMode: poolConfig.mode,
      sqliteReady,
      userCount,
      timestamp: new Date().toISOString(),
    },
    {
      status: sqliteReady ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
