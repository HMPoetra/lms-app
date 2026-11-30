import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";

export const dynamic = "force-dynamic";

const MIME_BY_EXT: Record<string, string> = {
  ".pdf": "application/pdf",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

const SAFE_FILENAME_RE = /^[a-zA-Z0-9._-]+$/;

export async function GET(
  request: Request,
  context: { params: Promise<{ filename: string }> }
) {
  const actor = resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json(
      { ok: false, error: "Sesi login wajib aktif untuk mengakses berkas materi." },
      { status: 401 }
    );
  }

  const { filename } = await context.params;
  const decoded = decodeURIComponent(filename || "").trim();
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

  const uploadsDir = path.resolve(process.cwd(), "data", "uploads");
  const filePath = path.resolve(uploadsDir, decoded);
  if (!filePath.startsWith(`${uploadsDir}${path.sep}`)) {
    return NextResponse.json(
      { ok: false, error: "Akses jalur file ditolak." },
      { status: 403 }
    );
  }

  if (!fs.existsSync(filePath)) {
    return NextResponse.json(
      { ok: false, error: "Berkas materi tidak ditemukan di server." },
      { status: 404 }
    );
  }

  const ext = path.extname(decoded).toLowerCase();
  let originalName = decoded;
  const metaPath = `${filePath}.meta.json`;
  let mimeType = MIME_BY_EXT[ext] || "application/octet-stream";

  if (fs.existsSync(metaPath)) {
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as {
        originalName?: string;
        mimeType?: string;
      };
      if (meta.originalName) originalName = meta.originalName;
      if (meta.mimeType) mimeType = meta.mimeType;
    } catch {
      // Fallback to extension mime
    }
  }

  const { searchParams } = new URL(request.url);
  const forceDownload = searchParams.get("download") === "1";
  const data = fs.readFileSync(filePath);
  const safeDispositionName = originalName.replace(/["\\\r\n]/g, "_");

  return new NextResponse(data, {
    status: 200,
    headers: {
      "Content-Type": mimeType,
      "Content-Length": String(data.length),
      "Content-Disposition": `${forceDownload ? "attachment" : "inline"}; filename="${safeDispositionName}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=3600",
    },
  });
}
