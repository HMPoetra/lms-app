import path from "node:path";
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { hasPermission } from "@/lib/lms-rbac";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import {
  isSameOriginRequest,
  rateLimiter,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";
import { saveUploadedMaterialFileInDb } from "@/lib/server-material-files-db";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB strict limit for images
const MAX_DOCUMENT_BYTES = 15 * 1024 * 1024; // 15 MB limit for PDF/Word/PPTX/TXT/Audio

const VIDEO_EXTS = new Set([
  ".mp4",
  ".webm",
  ".mov",
  ".avi",
  ".mkv",
  ".m4v",
  ".wmv",
  ".flv",
  ".mpeg",
  ".mpg",
]);

const DOC_EXT_MIME: Record<string, { mime: string; kind: "pdf" | "word" | "pptx" | "text" }> = {
  ".pdf": { mime: "application/pdf", kind: "pdf" },
  ".doc": { mime: "application/msword", kind: "word" },
  ".docx": {
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    kind: "word",
  },
  ".pptx": {
    mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    kind: "pptx",
  },
  ".txt": { mime: "text/plain", kind: "text" },
  ".md": { mime: "text/markdown", kind: "text" },
};

const AUDIO_EXT_MIME: Record<string, string> = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".ogg": "audio/ogg",
  ".opus": "audio/opus",
  ".aac": "audio/aac",
  ".weba": "audio/webm",
  ".webm": "audio/webm",
};

const IMAGE_EXT_MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

function hasValidMagicSignature(buf: Buffer, ext: string): boolean {
  if (buf.length < 4) return false;
  if (ext === ".pdf") {
    return buf.subarray(0, 5).toString("ascii") === "%PDF-";
  }
  if (ext === ".docx" || ext === ".pptx") {
    // ZIP container (PK\x03\x04 or empty PK\x05\x06)
    return buf[0] === 0x50 && buf[1] === 0x4b;
  }
  if (ext === ".doc") {
    // OLE2 Compound Binary OR RTF / OOXML container (never accept arbitrary 4-byte binary)
    const isOle =
      buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0;
    const isZip = buf[0] === 0x50 && buf[1] === 0x4b;
    const isRtf = buf.subarray(0, 5).toString("ascii") === "{\\rtf";
    return isOle || isZip || isRtf;
  }
  if (ext === ".txt" || ext === ".md") {
    // Reject binary NUL bytes or executable HTML/script payloads
    if (buf.includes(0x00)) return false;
    const head = buf.subarray(0, Math.min(buf.length, 4096)).toString("utf8");
    if (/<script[\s>]/i.test(head)) return false;
    return head.trim().length > 0;
  }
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
  if (ext === ".mp3") {
    const isId3 = buf.subarray(0, 3).toString("ascii") === "ID3";
    const isMpegSync = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
    return isId3 || isMpegSync;
  }
  if (ext === ".wav") {
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString("ascii") === "RIFF" &&
      buf.subarray(8, 12).toString("ascii") === "WAVE"
    );
  }
  if (ext === ".ogg" || ext === ".opus") {
    return buf.subarray(0, 4).toString("ascii") === "OggS";
  }
  if (ext === ".weba" || ext === ".webm") {
    return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
  }
  if (ext === ".m4a") {
    return buf.length >= 8 && buf.subarray(4, 8).toString("ascii") === "ftyp";
  }
  if (ext === ".aac") {
    const isAdts = buf[0] === 0xff && (buf[1] & 0xf6) === 0xf0;
    const isAdif = buf.subarray(0, 4).toString("ascii") === "ADIF";
    return isAdts || isAdif;
  }
  return false;
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request) || !verifyCsrfDoubleSubmit(request)) {
    return NextResponse.json(
      { ok: false, error: "Origin atau token CSRF permintaan upload tidak diizinkan." },
      { status: 403 }
    );
  }

  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const declaredBytes = Number(contentLengthHeader);
    if (Number.isFinite(declaredBytes) && declaredBytes > MAX_DOCUMENT_BYTES + 2 * 1024 * 1024) {
      return NextResponse.json(
        {
          ok: false,
          error: "Ukuran total upload melebihi batas maksimum server (15 MB).",
        },
        { status: 413 }
      );
    }
  }

  let actor: Awaited<ReturnType<typeof resolveAuthenticatedUserFromRequest>>;
  try {
    actor = await resolveAuthenticatedUserFromRequest(request);
  } catch {
    return NextResponse.json(
      { ok: false, error: "Gagal memverifikasi sesi login di server." },
      { status: 500 }
    );
  }
  if (!actor) {
    return NextResponse.json(
      { ok: false, error: "Sesi login wajib aktif untuk mengunggah berkas." },
      { status: 401 }
    );
  }



  const rl = rateLimiter.check(`upload:${actor.id}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Batas frekuensi upload tercapai. Coba lagi sebentar." },
      { status: 429 }
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch (err) {
    console.error("[MATERIAL_UPLOAD_FORMDATA_ERROR]", err);
    const contentType = (request.headers.get("content-type") || "").toLowerCase();
    if (!contentType.includes("multipart/form-data")) {
      return NextResponse.json(
        { ok: false, error: "Request upload harus menggunakan multipart/form-data." },
        { status: 400 }
      );
    }
    return NextResponse.json(
      {
        ok: false,
        error:
          "Gagal membaca isi file upload (kemungkinan terpotong di tengah jalan atau melebihi batas ukuran server 15 MB). Pastikan server sudah di-restart setelah pembaruan config.",
      },
      { status: 413 }
    );
  }

  const purposeRaw = String(formData.get("purpose") || "").trim().toLowerCase();
  const isProfilePhotoUpload = purposeRaw === "profile_photo";
  const canUpload =
    isProfilePhotoUpload ||
    hasPermission(actor.role, "manage_module") ||
    hasPermission(actor.role, "manage_quiz") ||
    hasPermission(actor.role, "manage_reports") ||
    hasPermission(actor.role, "manage_library") ||
    hasPermission(actor.role, "submit_assessment_as_trainee");

  if (!canUpload) {
    return NextResponse.json(
      { ok: false, error: "Peran Anda tidak diizinkan mengunggah berkas materi atau tugas." },
      { status: 403 }
    );
  }

  const fileEntry = formData.get("file");
  if (!fileEntry || typeof fileEntry === "string") {
    return NextResponse.json(
      { ok: false, error: "Berkas tidak ditemukan pada payload upload." },
      { status: 400 }
    );
  }

  const rawName = (fileEntry.name || "lampiran").trim();
  const ext = path.extname(rawName).toLowerCase();
  const rawMime = (fileEntry.type || "").toLowerCase();

  const isAudioUpload =
    (Boolean(AUDIO_EXT_MIME[ext]) && ext !== ".webm") ||
    ((ext === ".webm" || ext === ".weba") &&
      (rawMime.startsWith("audio/") || purposeRaw === "material_audio"));

  if (!isAudioUpload && (VIDEO_EXTS.has(ext) || rawMime.startsWith("video/"))) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Upload file video tidak diizinkan. Khusus materi Video silakan tempelkan link/URL Video (YouTube, Google Drive, atau tautan MP4).",
      },
      { status: 400 }
    );
  }

  const isImage = Boolean(IMAGE_EXT_MIME[ext]);
  const docMeta = DOC_EXT_MIME[ext];
  const audioMime = isAudioUpload ? AUDIO_EXT_MIME[ext] || "audio/webm" : undefined;

  if (!isImage && !docMeta && !audioMime) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Format file tidak didukung. Gunakan PDF, Word (DOC/DOCX), PPTX, TXT/MD, Audio/VN (MP3, WAV, M4A, OGG, WEBA/WEBM), atau Gambar (JPG/JPEG/PNG/WEBP/GIF maks. 5 MB).",
      },
      { status: 400 }
    );
  }

  if (isProfilePhotoUpload && !isImage) {
    return NextResponse.json(
      { ok: false, error: "Foto profil harus berupa gambar (JPG/PNG/WEBP/GIF)." },
      { status: 400 }
    );
  }

  if (fileEntry.size <= 0) {
    return NextResponse.json(
      { ok: false, error: "File kosong (0 byte) tidak dapat diunggah." },
      { status: 400 }
    );
  }

  if (isImage && fileEntry.size > MAX_IMAGE_BYTES) {
    const sizeMb = (fileEntry.size / (1024 * 1024)).toFixed(2);
    return NextResponse.json(
      {
        ok: false,
        error: `Ukuran file gambar (${sizeMb} MB) melebihi batas maksimum 5 MB.`,
      },
      { status: 413 }
    );
  }

  if (!isImage && fileEntry.size > MAX_DOCUMENT_BYTES) {
    const sizeMb = (fileEntry.size / (1024 * 1024)).toFixed(2);
    return NextResponse.json(
      {
        ok: false,
        error: `Ukuran file dokumen (${sizeMb} MB) melebihi batas maksimum 15 MB.`,
      },
      { status: 413 }
    );
  }

  const buffer = Buffer.from(await fileEntry.arrayBuffer());
  if (!hasValidMagicSignature(buffer, ext)) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Signature biner file tidak sesuai dengan ekstensi yang dipilih. Pastikan file valid dan tidak korup.",
      },
      { status: 400 }
    );
  }

  const baseSlug =
    path
      .basename(rawName, ext)
      .toLowerCase()
      .replace(/[^a-z0-9\-_]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "material";

  const uniqueToken = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
  const storedName = `${uniqueToken}-${baseSlug}${ext}`;
  const mimeType = isImage
    ? IMAGE_EXT_MIME[ext]
    : audioMime
      ? audioMime
      : docMeta!.mime;
  const kind = isImage ? "image" : audioMime ? "audio" : docMeta!.kind;

  const rawModuleId = Number(formData.get("moduleId") || 0);
  const rawMaterialId = Number(formData.get("materialId") || 0);

  let savedFile: Awaited<ReturnType<typeof saveUploadedMaterialFileInDb>>;
  try {
    savedFile = await saveUploadedMaterialFileInDb({
      storedName,
      originalName: rawName,
      mimeType,
      fileExt: ext,
      fileKind: kind,
      buffer,
      uploadedBy: actor.id,
      purpose: purposeRaw || "module_material",
      moduleId: Number.isInteger(rawModuleId) && rawModuleId > 0 ? rawModuleId : null,
      materialId: Number.isInteger(rawMaterialId) && rawMaterialId > 0 ? rawMaterialId : null,
    });
  } catch (err) {
    console.error("[MATERIAL_UPLOAD_DB_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal menyimpan berkas modul ke database Supabase." },
      { status: 500 }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      url: `/api/materials/file/${encodeURIComponent(storedName)}`,
      fileId: savedFile.id,
      storedName,
      originalName: rawName,
      size: buffer.length,
      mimeType,
      kind,
      storageBackend: savedFile.storageBackend,
    },
    { status: 201 }
  );
}



