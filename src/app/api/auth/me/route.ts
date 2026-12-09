import { NextResponse } from "next/server";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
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
