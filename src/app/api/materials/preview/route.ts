import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { extractOfficeDocumentPreview } from "@/lib/office-preview";
import {
  canActorAccessUploadedFile,
  resolveAuthenticatedUserFromRequest,
} from "@/lib/server-lms-service";
import { resolveUploadFilePathForRead } from "@/lib/server-storage-paths";

export const dynamic = "force-dynamic";

const SAFE_FILENAME_RE = /^[a-zA-Z0-9._-]+$/;

export async function GET(request: Request) {
  let actor: Awaited<ReturnType<typeof resolveAuthenticatedUserFromRequest>>;
  try {
    actor = await resolveAuthenticatedUserFromRequest(request);
  } catch {
    return NextResponse.json(
      { ok: false, error: "Gagal memverifikasi sesi pratinjau dokumen." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
  if (!actor) {
    return NextResponse.json(
      { ok: false, error: "Sesi login wajib aktif untuk pratinjau dokumen." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { searchParams } = new URL(request.url);
  const rawParam = (searchParams.get("file") || "").trim();
  let baseName = "";
  try {
    baseName = rawParam.startsWith("/api/materials/file/")
      ? decodeURIComponent(rawParam.replace("/api/materials/file/", "").split("?")[0])
      : decodeURIComponent(rawParam);
  } catch {
    return NextResponse.json(
      { ok: false, error: "Encoding parameter nama file tidak valid." },
      { status: 400 }
    );
  }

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

  const filePath = resolveUploadFilePathForRead(baseName);
  if (!filePath) {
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
  let uploadedBy: string | number | undefined;
  if (fs.existsSync(metaPath)) {
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as {
        originalName?: string;
        uploadedBy?: string | number;
      };
      if (meta.originalName) originalName = meta.originalName;
      uploadedBy = meta.uploadedBy;
    } catch {
      // Fallback safely
    }
  }

  try {
    if (!(await canActorAccessUploadedFile(actor, baseName, uploadedBy))) {
      return NextResponse.json(
        { ok: false, error: "Anda tidak memiliki izin mempratinjau dokumen ini." },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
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
  } catch {
    return NextResponse.json(
      { ok: false, error: "Gagal mengekstrak pratinjau dokumen di server." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
