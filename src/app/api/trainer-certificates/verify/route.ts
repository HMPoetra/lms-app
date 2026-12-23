import { NextResponse } from "next/server";
import { verifyTrainerCertificateByCode } from "@/lib/server-trainer-cert-service";
import { getClientIpFromHeaders, rateLimiter } from "@/lib/server-security";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const clientIp = getClientIpFromHeaders(request.headers);
  const rl = rateLimiter.check(`tcert-verify:${clientIp}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Terlalu banyak permintaan verifikasi." },
      { status: 429 }
    );
  }

  const { searchParams } = new URL(request.url);
  const code = (
    searchParams.get("code") ||
    searchParams.get("serial") ||
    searchParams.get("q") ||
    ""
  ).trim();

  if (!code) {
    return NextResponse.json(
      { ok: false, found: false, valid: false, status: "not_found", error: "Nomor atau kode verifikasi wajib diisi." },
      { status: 400 }
    );
  }

  try {
    const result = await verifyTrainerCertificateByCode(code);
    return NextResponse.json(
      { ok: true, ...result },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[TRAINER_CERT_VERIFY_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal memverifikasi sertifikat pemateri." },
      { status: 500 }
    );
  }
}
