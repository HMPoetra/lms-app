import { NextResponse } from "next/server";
import { hasPermission } from "@/lib/lms-rbac";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import { rebuildLocalKbIndex } from "@/lib/kb-extractor";
import { isSameOriginRequest, rateLimiter,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request) || !verifyCsrfDoubleSubmit(request)) {
    return NextResponse.json({ ok: false, error: "Origin tidak diizinkan." }, { status: 403 });
  }
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }
  if (!hasPermission(actor.role, "manage_kb_index")) {
    return NextResponse.json(
      { ok: false, error: "Hanya Admin atau Kepala Admin yang dapat me-reindex Knowledge Base." },
      { status: 403 }
    );
  }

  const rl = rateLimiter.check(`kb-reindex:${actor.id}`, 10, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ ok: false, error: "Tunggu sebentar sebelum re-index lagi." }, { status: 429 });
  }

  try {
    const result = await rebuildLocalKbIndex();
    return NextResponse.json(
      { ok: true, ...result },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[CHATBOT_REINDEX_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal membangun ulang indeks Knowledge Base lokal." },
      { status: 500 }
    );
  }
}
