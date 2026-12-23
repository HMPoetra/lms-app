import { NextResponse } from "next/server";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import { getUserProfilePhotoFromStore } from "@/lib/server-enhancement-store";
import { getObjectFromMinio } from "@/lib/integrations/minio-storage";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ userId: string }> }
) {
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }

  const { userId } = await context.params;
  const cleanId = decodeURIComponent(String(userId || "")).trim();
  if (!cleanId || !/^[a-zA-Z0-9._-]{1,64}$/.test(cleanId)) {
    return NextResponse.json({ ok: false, error: "User ID tidak valid." }, { status: 400 });
  }

  const isPrivileged = actor.role === "kepala_admin" || actor.role === "admin" || actor.role === "trainer";
  if (actor.id !== cleanId && !isPrivileged) {
    return NextResponse.json(
      { ok: false, error: "Anda tidak memiliki izin mengakses foto profil pengguna lain." },
      { status: 403 }
    );
  }

  const img = await getUserProfilePhotoFromStore(cleanId);
  if (!img || !img.imageBase64) {
    for (const ext of [".png", ".jpg", ".jpeg", ".webp", ".gif"]) {
      const mObj = await getObjectFromMinio(`avatars/${cleanId}${ext}`);
      if (mObj.ok && mObj.buffer) {
        return new NextResponse(new Uint8Array(mObj.buffer), {
          status: 200,
          headers: {
            "Content-Type": mObj.contentType || "image/png",
            "Content-Disposition": `inline; filename="profile-${cleanId}${ext}"`,
            "Cache-Control": "private, max-age=86400",
          },
        });
      }
    }
    return NextResponse.json({ ok: false, error: "Foto profil belum tersedia." }, { status: 404 });
  }

  const bytes = Buffer.from(img.imageBase64, "base64");
  return new NextResponse(bytes, {
    status: 200,
    headers: {
      "Content-Type": img.mimeType || "image/png",
      "Content-Disposition": `inline; filename="profile-${cleanId}.png"`,
      "Cache-Control": "private, max-age=86400",
    },
  });
}
