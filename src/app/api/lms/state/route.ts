import { NextResponse } from "next/server";
import {
  getScopedStateForUser,
  resolveAuthenticatedUserFromRequest,
} from "@/lib/server-lms-service";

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

    const state = await getScopedStateForUser(actor);
    return NextResponse.json(
      {
        ok: true,
        user: state.user,
        snapshot: state.snapshot,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "Gagal memuat state LMS dari database server." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
