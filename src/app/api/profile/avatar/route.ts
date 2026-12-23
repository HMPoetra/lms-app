import path from "node:path";
import { NextResponse } from "next/server";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import {
  isSameOriginRequest,
  rateLimiter,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";
import { uploadObjectToMinio } from "@/lib/integrations/minio-storage";
import {
  deleteUserProfilePhotoInStore,
  saveUserProfilePhotoInStore,
} from "@/lib/server-enhancement-store";
import {
  commitSnapshotCache,
  invalidateDbUserCache,
  readFullSnapshotFromDb,
  writeSnapshotIntoDb,
} from "@/lib/server-db";

export const dynamic = "force-dynamic";

const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

const IMAGE_EXT_MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

function hasValidImageMagic(buf: Buffer, ext: string): boolean {
  if (buf.length < 4) return false;
  if (ext === ".png") {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (ext === ".jpg" || ext === ".jpeg") {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (ext === ".gif") {
    return buf.subarray(0, 4).toString("ascii") === "GIF8";
  }
  if (ext === ".webp") {
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString("ascii") === "RIFF" &&
      buf.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  return false;
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request) || !verifyCsrfDoubleSubmit(request)) {
    return NextResponse.json(
      { ok: false, error: "Validasi origin atau token CSRF gagal." },
      { status: 403 }
    );
  }
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }
  const rl = rateLimiter.check(`avatar-up:${actor.id}`, 25, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ ok: false, error: "Terlalu banyak permintaan upload." }, { status: 429 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Request upload harus menggunakan multipart/form-data." },
      { status: 400 }
    );
  }

  const fileEntry = formData.get("file");
  if (!fileEntry || typeof fileEntry === "string") {
    return NextResponse.json(
      { ok: false, error: "File foto profil tidak ditemukan." },
      { status: 400 }
    );
  }

  const rawName = (fileEntry.name || "avatar.png").trim();
  const ext = path.extname(rawName).toLowerCase();
  const mimeType = IMAGE_EXT_MIME[ext];
  if (!mimeType) {
    return NextResponse.json(
      { ok: false, error: "Format foto profil harus JPG, JPEG, PNG, WEBP, atau GIF." },
      { status: 400 }
    );
  }

  if (fileEntry.size <= 0 || fileEntry.size > MAX_AVATAR_BYTES) {
    return NextResponse.json(
      { ok: false, error: "Ukuran foto profil harus antara 1 byte hingga 5 MB." },
      { status: fileEntry.size > MAX_AVATAR_BYTES ? 413 : 400 }
    );
  }

  const buf = Buffer.from(await fileEntry.arrayBuffer());
  if (!hasValidImageMagic(buf, ext)) {
    return NextResponse.json(
      { ok: false, error: "File gambar tidak valid atau korup (signature biner tidak cocok)." },
      { status: 400 }
    );
  }

  const saved = await saveUserProfilePhotoInStore({
    userId: actor.id,
    mimeType,
    imageBase64: buf.toString("base64"),
  });

  // Also mirror avatar into MinIO S3-compatible bucket when configured (best-effort)
  await uploadObjectToMinio({
    objectKey: `avatars/${actor.id}${ext}`,
    body: buf,
    contentType: mimeType,
  }).catch(() => undefined);

  invalidateDbUserCache(actor.id);
  const snap = await readFullSnapshotFromDb({ forceFresh: true });
  const nextSnap = {
    ...snap,
    users: snap.users.map((u) =>
      u.id === actor.id ? { ...u, profilePhotoUrl: saved.url } : u
    ),
  };
  await writeSnapshotIntoDb(nextSnap, undefined, snap).catch(() => undefined);
  commitSnapshotCache(nextSnap);

  return NextResponse.json(
    {
      ok: true,
      url: saved.url,
      mimeType: saved.mimeType,
      size: saved.fileSizeBytes,
      updatedAt: saved.updatedAt,
    },
    { status: 201, headers: { "Cache-Control": "no-store" } }
  );
}

export async function DELETE(request: Request) {
  if (!isSameOriginRequest(request) || !verifyCsrfDoubleSubmit(request)) {
    return NextResponse.json({ ok: false, error: "Origin tidak diizinkan." }, { status: 403 });
  }
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }

  await deleteUserProfilePhotoInStore(actor.id);
  invalidateDbUserCache(actor.id);

  const snap = await readFullSnapshotFromDb({ forceFresh: true });
  const nextSnap = {
    ...snap,
    users: snap.users.map((u) =>
      u.id === actor.id ? { ...u, profilePhotoUrl: undefined } : u
    ),
  };
  await writeSnapshotIntoDb(nextSnap, undefined, snap).catch(() => undefined);
  commitSnapshotCache(nextSnap);

  return NextResponse.json(
    { ok: true },
    { headers: { "Cache-Control": "no-store" } }
  );
}
