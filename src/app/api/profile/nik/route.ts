import { NextResponse } from "next/server";
import { hasPermission } from "@/lib/lms-rbac";
import { formatDateTimeNow } from "@/lib/lms-engine";
import { appendSingleAuditEntryInDb } from "@/lib/server-db";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import { readDecryptedUserNikForAuthorizedInspector } from "@/lib/server-user-security-db";
import { getEncryptionStatusMeta } from "@/lib/server-crypto";
import { rateLimiter } from "@/lib/server-security";

export const dynamic = "force-dynamic";

/**
 * Restricted endpoint to inspect full decrypted NIK ONLY for Kepala Admin (`view_full_nik`).
 * Every inspection is strictly recorded in audit_logs WITHOUT storing the raw NIK.
 */
export async function GET(request: Request) {
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const targetUserId = (searchParams.get("userId") || actor.id).trim();
  const isSelf = targetUserId === actor.id;
  const canInspectFullNik = hasPermission(actor.role, "view_full_nik");

  if (!isSelf && !canInspectFullNik) {
    return NextResponse.json(
      { ok: false, error: "Anda tidak memiliki izin melihat NIK lengkap pengguna lain." },
      { status: 403 }
    );
  }

  const rl = rateLimiter.check(`nik-inspect:${actor.id}`, 30, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Terlalu banyak permintaan inspeksi NIK." },
      { status: 429 }
    );
  }

  const res = await readDecryptedUserNikForAuthorizedInspector(targetUserId);
  const meta = getEncryptionStatusMeta();

  if (canInspectFullNik && res.nik) {
    const nowStr = formatDateTimeNow();
    await appendSingleAuditEntryInDb({
      id: 0,
      userId: actor.id,
      userName: actor.fullName,
      userRole: actor.role,
      actionType: "VIEW_SENSITIVE_NIK",
      targetTable: "users",
      entityId: targetUserId,
      oldValues: "{}",
      newValues: JSON.stringify({
        nikMasked: res.nikMasked || "****",
        keyVersion: res.keyVersion || meta.activeKeyVersion,
        inspectedBy: actor.id,
        timestamp: nowStr,
      }),
      createdAt: nowStr,
    }).catch(() => undefined);
  }

  return NextResponse.json(
    {
      ok: true,
      userId: targetUserId,
      nikMasked: res.nikMasked,
      fullNik: canInspectFullNik ? res.nik : undefined,
      encryption: meta,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
