import { NextResponse } from "next/server";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import { getClientIpFromHeaders, rateLimiter } from "@/lib/server-security";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const ip = getClientIpFromHeaders(request.headers);
  const rl = rateLimiter.check(`auth-me:${ip}`, 120, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Terlalu banyak permintaan sesi. Coba lagi sebentar." },
      { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": String(Math.max(1, Math.ceil((rl.resetAtMs - Date.now()) / 1000))) } }
    );
  }
  try {
    const user = await resolveAuthenticatedUserFromRequest(request);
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
  } catch {
    return NextResponse.json(
      { ok: false, error: "Gagal memverifikasi sesi autentikasi di database server." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
