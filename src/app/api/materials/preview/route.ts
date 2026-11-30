import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { extractOfficeDocumentPreview } from "@/lib/office-preview";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";

export const dynamic = "force-dynamic";

const SAFE_FILENAME_RE = /^[a-zA-Z0-9._-]+$/;

export async function GET(request: Request) {
  const actor = resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json(
      { ok: false, error: "Sesi login wajib aktif untuk pratinjau dokumen." },
      { status: 401 }
    );
  }

  const { searchParams } = new URL(request.url);
  const rawParam = (searchParams.get("file") || "").trim();
  const baseName = rawParam.startsWith("/api/materials/file/")
    ? decodeURIComponent(rawParam.replace("/api/materials/file/", "").split("?")[0])
    : decodeURIComponent(rawParam);

  if (
    !baseName ||
    !SAFE_FILENAME_RE.test(baseName) ||
    baseName.includes("..") ||
    baseName.endsWith(".meta.json")
  ) {
    return NextResponse.json(
      { ok: false, error: "Parameter nama file dokumen tidak valid." },
      { status: 400 }
    );
  }

  const uploadsDir = path.resolve(process.cwd(), "data", "uploads");
  const filePath = path.resolve(uploadsDir, baseName);
  if (!filePath.startsWith(`${uploadsDir}${path.sep}`) || !fs.existsSync(filePath)) {
    return NextResponse.json(
      { ok: false, error: "File dokumen tidak ditemukan di server." },
      { status: 404 }
    );
  }

  const ext = path.extname(baseName).toLowerCase();
  if (![".doc", ".docx", ".pptx"].includes(ext)) {
    return NextResponse.json(
      { ok: false, error: "Endpoint pratinjau teks hanya untuk berkas DOC, DOCX, dan PPTX." },
      { status: 400 }
    );
  }

  let originalName = baseName;
  const metaPath = `${filePath}.meta.json`;
  if (fs.existsSync(metaPath)) {
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as {
        originalName?: string;
      };
      if (meta.originalName) originalName = meta.originalName;
    } catch {
      // Fallback safely
    }
  }

  const buf = fs.readFileSync(filePath);
  const preview = extractOfficeDocumentPreview(buf, ext);

  return NextResponse.json(
    {
      ok: true,
      fileName: originalName,
      fileUrl: `/api/materials/file/${encodeURIComponent(baseName)}`,
      ...preview,
    },
    { status: 200, headers: { "Cache-Control": "private, max-age=300" } }
  );
}
