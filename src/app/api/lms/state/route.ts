import { NextResponse } from "next/server";
import {
  getScopedStateForUser,
  resolveAuthenticatedUserFromRequest,
} from "@/lib/server-lms-service";
import {
  getClientIpFromHeaders,
  rateLimiter,
  sealPayloadWithClientPubKey,
} from "@/lib/server-security";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const actor = await resolveAuthenticatedUserFromRequest(request);
    if (!actor) {
      return NextResponse.json(
        { ok: false, error: "Autentikasi diperlukan untuk memuat data LMS." },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    const ip = getClientIpFromHeaders(request.headers);
    const rl = rateLimiter.check(`state:${actor.id}:${ip}`, 120, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { ok: false, error: "Terlalu banyak permintaan data. Tunggu beberapa detik." },
        { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": String(Math.max(1, Math.ceil((rl.resetAtMs - Date.now()) / 1000))) } }
      );
    }

    const state = await getScopedStateForUser(actor);
    const clientPk = request.headers.get("x-lms-client-pk");
    const sealed = sealPayloadWithClientPubKey(
      { user: state.user, snapshot: state.snapshot },
      clientPk
    );

    if (sealed) {
      return NextResponse.json(
        {
          ok: true,
          sealed,
        },
        {
          status: 200,
          headers: {
            "Cache-Control": "no-store, no-cache, must-revalidate, private",
            "X-LMS-Cipher": "ECDH-P256+AES-256-GCM",
          },
        }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        user: state.user,
        snapshot: state.snapshot,
      },
      { status: 200, headers: { "Cache-Control": "no-store, no-cache, must-revalidate, private" } }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "Gagal memuat state LMS dari database server." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
