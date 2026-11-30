import { NextResponse } from "next/server";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = resolveAuthenticatedUserFromRequest(request);
  if (!user) {
    return NextResponse.json(
      { ok: false, error: "Sesi autentikasi tidak ditemukan atau sudah berakhir." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }
  return NextResponse.json(
    { ok: true, user },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
