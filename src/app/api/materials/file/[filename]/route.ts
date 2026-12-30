import path from "node:path";
import { NextResponse } from "next/server";
import {
  canActorAccessUploadedFile,
  resolveAuthenticatedUserFromRequest,
} from "@/lib/server-lms-service";
import { readUploadedMaterialFileFromDb } from "@/lib/server-material-files-db";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MIME_BY_EXT: Record<string, string> = {
  ".pdf": "application/pdf",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".ogg": "audio/ogg",
  ".opus": "audio/opus",
  ".aac": "audio/aac",
  ".weba": "audio/webm",
  ".webm": "audio/webm",
};

const SAFE_FILENAME_RE = /^[a-zA-Z0-9._-]+$/;

export async function GET(
  request: Request,
  context: { params: Promise<{ filename: string }> }
) {
  let actor: Awaited<ReturnType<typeof resolveAuthenticatedUserFromRequest>>;
  try {
    actor = await resolveAuthenticatedUserFromRequest(request);
  } catch {
    return NextResponse.json(
      { ok: false, error: "Gagal memverifikasi sesi login di server." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
  if (!actor) {
    return NextResponse.json(
      { ok: false, error: "Sesi login wajib aktif untuk mengakses berkas materi." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  let decoded = "";
  try {
    const { filename } = await context.params;
    decoded = decodeURIComponent(filename || "").trim();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Encoding nama berkas tidak valid." },
      { status: 400 }
    );
  }

  if (
    !decoded ||
    !SAFE_FILENAME_RE.test(decoded) ||
    decoded.includes("..") ||
    decoded.endsWith(".meta.json")
  ) {
    return NextResponse.json(
      { ok: false, error: "Nama berkas tidak valid." },
      { status: 400 }
    );
  }

  const stored = await readUploadedMaterialFileFromDb(decoded);
  if (!stored) {
    return NextResponse.json(
      { ok: false, error: "Berkas materi tidak ditemukan di database atau penyimpanan server." },
      { status: 404 }
    );
  }

  const ext = path.extname(decoded).toLowerCase();
  const originalName = stored.originalName || decoded;
  const mimeType =
    stored.mimeType && stored.mimeType !== "application/octet-stream"
      ? stored.mimeType
      : MIME_BY_EXT[ext] || "application/octet-stream";

  try {
    if (!(await canActorAccessUploadedFile(actor, decoded, stored.uploadedBy))) {
      return NextResponse.json(
        { ok: false, error: "Anda tidak memiliki izin mengakses berkas ini." },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }

    const { searchParams } = new URL(request.url);
    const forceDownload = searchParams.get("download") === "1";
    const data = stored.buffer;
    const safeDispositionName = originalName.replace(/["\\\r\n]/g, "_");

    return new NextResponse(new Uint8Array(data), {
      status: 200,
      headers: {
        "Content-Type": mimeType,
        "Content-Length": String(data.length),
        "Content-Disposition": `${forceDownload ? "attachment" : "inline"}; filename="${safeDispositionName}"`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Gagal membaca berkas materi dari penyimpanan server." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
