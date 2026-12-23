import { NextResponse } from "next/server";
import { formatDateTimeNow } from "@/lib/lms-engine";
import {
  appendSingleAuditEntryInDb,
  commitSnapshotCache,
  invalidateUserByIdCache,
  readFullSnapshotFromDb,
  writeSnapshotIntoDb,
} from "@/lib/server-db";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import { unlinkGoogleIdentityFromUserInDb } from "@/lib/server-user-security-db";
import {
  isSameOriginRequest,
  rateLimiter,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request) || !verifyCsrfDoubleSubmit(request)) {
    return NextResponse.json(
      { ok: false, error: "Validasi origin atau token CSRF gagal." },
      { status: 403 }
    );
  }

  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json(
      { ok: false, error: "Sesi autentikasi diperlukan." },
      { status: 401 }
    );
  }

  const rl = rateLimiter.check(`google-disconnect:${actor.id}`, 15, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Terlalu banyak permintaan. Coba lagi sebentar." },
      { status: 429 }
    );
  }

  if (!actor.googleConnected) {
    return NextResponse.json(
      { ok: false, error: "Akun Google belum terhubung." },
      { status: 400 }
    );
  }

  // Never allow user to remove their sole login method
  if (actor.hasLocalPassword === false) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Tidak dapat memutuskan Google Account karena akun Anda belum memiliki kata sandi lokal. Atur kata sandi terlebih dahulu pada tab Keamanan.",
      },
      { status: 400 }
    );
  }

  const prevEmail = actor.googleEmail || "";
  await unlinkGoogleIdentityFromUserInDb(actor.id);
  invalidateUserByIdCache(actor.id);

  const snap = await readFullSnapshotFromDb({ forceFresh: true }).catch(() => null);
  if (snap) {
    const nextSnap = {
      ...snap,
      users: snap.users.map((u) =>
        u.id === actor.id
          ? {
              ...u,
              googleConnected: false,
              googleEmail: undefined,
              googleConnectedAt: undefined,
            }
          : u
      ),
    };
    await writeSnapshotIntoDb(nextSnap, undefined, snap).catch(() => undefined);
    commitSnapshotCache(nextSnap);
  }

  const nowStr = formatDateTimeNow();
  await appendSingleAuditEntryInDb({
    id: 0,
    userId: actor.id,
    userName: actor.fullName,
    userRole: actor.role,
    actionType: "GOOGLE_ACCOUNT_DISCONNECTED",
    targetTable: "users",
    entityId: actor.id,
    oldValues: JSON.stringify({ googleEmail: prevEmail }),
    newValues: JSON.stringify({ disconnectedAt: nowStr }),
    createdAt: nowStr,
  }).catch(() => undefined);

  return NextResponse.json(
    { ok: true, message: "Koneksi Akun Google berhasil diputuskan." },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
