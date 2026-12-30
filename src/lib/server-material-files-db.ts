import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isMissingSchemaError } from "./server-enhancement-store";
import { getObjectFromMinio, uploadObjectToMinio } from "./integrations/minio-storage";
import { resolveUploadFilePathForRead } from "./server-storage-paths";
import { formatDateTimeNow } from "./lms-engine";
import {
  supabaseSelectAll,
  supabaseSelectSingle,
  supabaseUpdate,
  supabaseUpsert,
} from "./supabase-admin";

const DIRECT_INLINE_MAX_BYTES = 1_500_000; // <= 1.5 MB stored in single row; larger files chunked cleanly
const CHUNK_SIZE_BYTES = 1_000_000; // 1 MB per chunk row for safe PostgREST JSON transport
const CHUNK_IO_CONCURRENCY = 4; // Parallel chunk writes/reads for fast 50 MB transfers
const META_FILE_PREFIX = "lms_mod_file_v1_";
const META_FILE_CHUNK_PREFIX = "lms_mod_file_c_";

export type UploadedFileKind =
  | "pdf"
  | "word"
  | "pptx"
  | "text"
  | "audio"
  | "image"
  | "other";

export interface StoredMaterialFileRecord {
  id: string;
  storedName: string;
  originalName: string;
  mimeType: string;
  fileExt: string;
  fileKind: UploadedFileKind;
  fileSizeBytes: number;
  sha256Hash: string;
  uploadedBy?: string;
  purpose: string;
  moduleId?: number | null;
  materialId?: number | null;
  storageBackend: "postgres_table" | "postgres_system_meta" | "minio" | "legacy_disk";
  buffer: Buffer;
  createdAt: string;
}

function decodeByteaOrBase64(rawVal: unknown): Buffer | null {
  if (!rawVal) return null;
  if (Buffer.isBuffer(rawVal)) return rawVal;
  const s = String(rawVal).trim();
  if (!s) return null;
  if (s.startsWith("\\x") || s.startsWith("\\X")) {
    return Buffer.from(s.slice(2), "hex");
  }
  try {
    return Buffer.from(s, "base64");
  } catch {
    return null;
  }
}

function splitBufferChunks(buf: Buffer, size = CHUNK_SIZE_BYTES): Buffer[] {
  const chunks: Buffer[] = [];
  for (let offset = 0; offset < buf.length; offset += size) {
    chunks.push(buf.subarray(offset, Math.min(offset + size, buf.length)));
  }
  return chunks;
}

async function persistFallbackSystemMetaFile(params: {
  id: string;
  storedName: string;
  originalName: string;
  mimeType: string;
  fileExt: string;
  fileKind: UploadedFileKind;
  buffer: Buffer;
  sha256Hash: string;
  uploadedBy?: string;
  purpose: string;
  nowIso: string;
}): Promise<void> {
  const chunks = splitBufferChunks(params.buffer, 900_000);
  const metaHeader = {
    id: params.id,
    storedName: params.storedName,
    originalName: params.originalName,
    mimeType: params.mimeType,
    fileExt: params.fileExt,
    fileKind: params.fileKind,
    fileSizeBytes: params.buffer.length,
    sha256Hash: params.sha256Hash,
    uploadedBy: params.uploadedBy ?? null,
    purpose: params.purpose,
    chunkCount: chunks.length,
    createdAt: params.nowIso,
  };

  for (let start = 0; start < chunks.length; start += CHUNK_IO_CONCURRENCY) {
    const batch = chunks.slice(start, start + CHUNK_IO_CONCURRENCY);
    await Promise.all(
      batch.map((chunk, offset) =>
        supabaseUpsert(
          "system_meta",
          [
            {
              meta_key: `${META_FILE_CHUNK_PREFIX}${params.storedName}_${start + offset}`,
              meta_value: chunk.toString("base64"),
              updated_at: params.nowIso,
            },
          ],
          "meta_key"
        )
      )
    );
  }

  await supabaseUpsert(
    "system_meta",
    [
      {
        meta_key: `${META_FILE_PREFIX}${params.storedName}`,
        meta_value: JSON.stringify(metaHeader),
        updated_at: params.nowIso,
      },
    ],
    "meta_key"
  );
}

/**
 * Persists an uploaded module/material/assignment file directly into Supabase PostgreSQL
 * (`module_uploaded_files` + `module_uploaded_file_chunks`), never writing to local `data/uploads/`.
 */
export async function saveUploadedMaterialFileInDb(params: {
  storedName: string;
  originalName: string;
  mimeType: string;
  fileExt: string;
  fileKind: UploadedFileKind;
  buffer: Buffer;
  uploadedBy?: string;
  purpose?: string;
  moduleId?: number | null;
  materialId?: number | null;
}): Promise<{
  id: string;
  storedName: string;
  sha256Hash: string;
  storageBackend: "postgres_table" | "postgres_system_meta";
}> {
  const nowIso = formatDateTimeNow();
  const id = `mfile_${crypto.randomUUID()}`;
  const sha256Hash = crypto.createHash("sha256").update(params.buffer).digest("hex");
  const purpose = (params.purpose || "module_material").slice(0, 48);
  const isChunked = params.buffer.length > DIRECT_INLINE_MAX_BYTES;
  const chunks = isChunked ? splitBufferChunks(params.buffer, CHUNK_SIZE_BYTES) : [];

  try {
    await supabaseUpsert(
      "module_uploaded_files",
      [
        {
          id,
          stored_name: params.storedName,
          original_name: params.originalName.slice(0, 255),
          mime_type: params.mimeType.slice(0, 120),
          file_ext: params.fileExt.slice(0, 24),
          file_kind: params.fileKind,
          file_size_bytes: params.buffer.length,
          sha256_hash: sha256Hash,
          file_data: isChunked ? null : `\\x${params.buffer.toString("hex")}`,
          is_chunked: isChunked ? 1 : 0,
          chunk_count: chunks.length,
          module_id:
            typeof params.moduleId === "number" && params.moduleId > 0
              ? params.moduleId
              : null,
          material_id:
            typeof params.materialId === "number" && params.materialId > 0
              ? params.materialId
              : null,
          purpose,
          uploaded_by: params.uploadedBy ?? null,
          created_at: nowIso,
          updated_at: nowIso,
        },
      ],
      "stored_name"
    );

    if (isChunked && chunks.length > 0) {
      for (let start = 0; start < chunks.length; start += CHUNK_IO_CONCURRENCY) {
        const batch = chunks.slice(start, start + CHUNK_IO_CONCURRENCY);
        await Promise.all(
          batch.map((ch, offset) => {
            const idx = start + offset;
            return supabaseUpsert(
              "module_uploaded_file_chunks",
              [
                {
                  id: `${id}#${idx}`,
                  file_id: id,
                  chunk_index: idx,
                  chunk_size_bytes: ch.length,
                  chunk_data: `\\x${ch.toString("hex")}`,
                },
              ],
              "id"
            );
          })
        );
      }
    }

    // Optional S3/MinIO cold backup mirror if configured
    await uploadObjectToMinio({
      objectKey: `materials/${params.storedName}`,
      body: params.buffer,
      contentType: params.mimeType,
    }).catch(() => undefined);

    return {
      id,
      storedName: params.storedName,
      sha256Hash,
      storageBackend: "postgres_table",
    };
  } catch (err) {
    if (!isMissingSchemaError(err)) {
      throw err;
    }
    // Pre-migration graceful DB fallback into Supabase `system_meta` (NEVER disk `data/uploads/`)
    await persistFallbackSystemMetaFile({
      id,
      storedName: params.storedName,
      originalName: params.originalName,
      mimeType: params.mimeType,
      fileExt: params.fileExt,
      fileKind: params.fileKind,
      buffer: params.buffer,
      sha256Hash,
      uploadedBy: params.uploadedBy,
      purpose,
      nowIso,
    });
    await uploadObjectToMinio({
      objectKey: `materials/${params.storedName}`,
      body: params.buffer,
      contentType: params.mimeType,
    }).catch(() => undefined);

    return {
      id,
      storedName: params.storedName,
      sha256Hash,
      storageBackend: "postgres_system_meta",
    };
  }
}

/**
 * Reads an uploaded material file from Supabase PostgreSQL (`module_uploaded_files`
 * or `system_meta` fallback), with read-only compatibility fallback for MinIO or
 * legacy files already residing in `data/uploads/` prior to migration.
 */
export async function readUploadedMaterialFileFromDb(
  safeFilename: string
): Promise<StoredMaterialFileRecord | null> {
  const cleanName = String(safeFilename || "").trim();
  if (!cleanName) return null;

  // 1. Primary: Normalized `module_uploaded_files` (+ `module_uploaded_file_chunks`)
  try {
    const row = await supabaseSelectSingle<Record<string, unknown>>(
      "module_uploaded_files",
      {
        filters: [["stored_name", `eq.${cleanName}`]],
      }
    );
    if (row) {
      let buf: Buffer | null = null;
      if (Number(row.is_chunked) === 1) {
        const fileIdStr = String(row.id);
        const totalChunks = Math.max(0, Number(row.chunk_count || 0));
        const buffers: Buffer[] = [];

        if (totalChunks > 0) {
          for (let start = 0; start < totalChunks; start += CHUNK_IO_CONCURRENCY) {
            const end = Math.min(totalChunks, start + CHUNK_IO_CONCURRENCY);
            const sliceRows = await supabaseSelectAll<Record<string, unknown>>(
              "module_uploaded_file_chunks",
              {
                filters: [
                  ["file_id", `eq.${fileIdStr}`],
                  ["chunk_index", `gte.${start}`],
                  ["chunk_index", `lt.${end}`],
                ],
                order: "chunk_index.asc",
              }
            );
            for (const cr of sliceRows) {
              const decoded = decodeByteaOrBase64(cr.chunk_data);
              if (decoded) buffers.push(decoded);
            }
          }
        } else {
          const chunkRows = await supabaseSelectAll<Record<string, unknown>>(
            "module_uploaded_file_chunks",
            {
              filters: [["file_id", `eq.${fileIdStr}`]],
              order: "chunk_index.asc",
              pageSize: CHUNK_IO_CONCURRENCY,
            }
          );
          for (const cr of chunkRows) {
            const decoded = decodeByteaOrBase64(cr.chunk_data);
            if (decoded) buffers.push(decoded);
          }
        }
        if (buffers.length > 0) buf = Buffer.concat(buffers);
      } else {
        buf = decodeByteaOrBase64(row.file_data);
      }

      if (buf) {
        return {
          id: String(row.id),
          storedName: String(row.stored_name),
          originalName: String(row.original_name || cleanName),
          mimeType: String(row.mime_type || "application/octet-stream"),
          fileExt: String(row.file_ext || path.extname(cleanName).toLowerCase()),
          fileKind: (String(row.file_kind || "other") as UploadedFileKind),
          fileSizeBytes: Number(row.file_size_bytes || buf.length),
          sha256Hash: String(row.sha256_hash || ""),
          uploadedBy: row.uploaded_by ? String(row.uploaded_by) : undefined,
          purpose: String(row.purpose || "module_material"),
          moduleId: row.module_id !== null && row.module_id !== undefined ? Number(row.module_id) : null,
          materialId: row.material_id !== null && row.material_id !== undefined ? Number(row.material_id) : null,
          storageBackend: "postgres_table",
          buffer: buf,
          createdAt: String(row.created_at || ""),
        };
      }
    }
  } catch (err) {
    if (!isMissingSchemaError(err)) {
      console.warn("[MOD_FILE_DB_READ_WARN]", err);
    }
  }

  // 2. Pre-migration Fallback: Supabase `system_meta`
  try {
    const metaRow = await supabaseSelectSingle<{ meta_value: string }>(
      "system_meta",
      {
        select: "meta_value",
        filters: [["meta_key", `eq.${META_FILE_PREFIX}${cleanName}`]],
      }
    );
    if (metaRow?.meta_value) {
      const header = JSON.parse(metaRow.meta_value) as {
        id: string;
        storedName: string;
        originalName?: string;
        mimeType?: string;
        fileExt?: string;
        fileKind?: UploadedFileKind;
        sha256Hash?: string;
        uploadedBy?: string | null;
        purpose?: string;
        chunkCount?: number;
        createdAt?: string;
      };
      const count = Math.max(1, Number(header.chunkCount || 1));
      const parts: Buffer[] = [];
      let broken = false;
      for (let start = 0; start < count && !broken; start += CHUNK_IO_CONCURRENCY) {
        const end = Math.min(count, start + CHUNK_IO_CONCURRENCY);
        const batch = await Promise.all(
          Array.from({ length: end - start }, (_, offset) =>
            supabaseSelectSingle<{ meta_value: string }>("system_meta", {
              select: "meta_value",
              filters: [
                ["meta_key", `eq.${META_FILE_CHUNK_PREFIX}${cleanName}_${start + offset}`],
              ],
            })
          )
        );
        for (const chRow of batch) {
          if (!chRow?.meta_value) {
            broken = true;
            break;
          }
          parts.push(Buffer.from(chRow.meta_value, "base64"));
        }
      }
      if (!broken && parts.length === count) {
        const buf = Buffer.concat(parts);
        return {
          id: header.id,
          storedName: header.storedName || cleanName,
          originalName: header.originalName || cleanName,
          mimeType: header.mimeType || "application/octet-stream",
          fileExt: header.fileExt || path.extname(cleanName).toLowerCase(),
          fileKind: header.fileKind || "other",
          fileSizeBytes: buf.length,
          sha256Hash: header.sha256Hash || "",
          uploadedBy: header.uploadedBy || undefined,
          purpose: header.purpose || "module_material",
          storageBackend: "postgres_system_meta",
          buffer: buf,
          createdAt: header.createdAt || "",
        };
      }
    }
  } catch {
    // ignore
  }

  // 3. Optional MinIO Fallback
  const minioRes = await getObjectFromMinio(`materials/${cleanName}`).catch(
    () => ({ ok: false as const })
  );
  if (minioRes.ok && "buffer" in minioRes && minioRes.buffer) {
    return {
      id: cleanName,
      storedName: cleanName,
      originalName: cleanName,
      mimeType: minioRes.contentType || "application/octet-stream",
      fileExt: path.extname(cleanName).toLowerCase(),
      fileKind: "other",
      fileSizeBytes: minioRes.buffer.length,
      sha256Hash: "",
      purpose: "module_material",
      storageBackend: "minio",
      buffer: minioRes.buffer,
      createdAt: "",
    };
  }

  // 4. Read-only Legacy Disk Compatibility (pre-migration files already inside data/uploads/)
  const diskPath = resolveUploadFilePathForRead(cleanName);
  if (diskPath && fs.existsSync(diskPath)) {
    try {
      const buf = fs.readFileSync(diskPath);
      let originalName = cleanName;
      let mimeType = "application/octet-stream";
      let uploadedBy: string | undefined;
      const metaPath = `${diskPath}.meta.json`;
      if (fs.existsSync(metaPath)) {
        try {
          const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as {
            originalName?: string;
            mimeType?: string;
            uploadedBy?: string | number;
          };
          if (meta.originalName) originalName = meta.originalName;
          if (meta.mimeType) mimeType = meta.mimeType;
          if (meta.uploadedBy !== undefined) uploadedBy = String(meta.uploadedBy);
        } catch {
          // ignore
        }
      }
      return {
        id: cleanName,
        storedName: cleanName,
        originalName,
        mimeType,
        fileExt: path.extname(cleanName).toLowerCase(),
        fileKind: "other",
        fileSizeBytes: buf.length,
        sha256Hash: "",
        uploadedBy,
        purpose: "module_material",
        storageBackend: "legacy_disk",
        buffer: buf,
        createdAt: "",
      };
    } catch {
      return null;
    }
  }

  return null;
}

export async function linkUploadedFileToMaterialInDb(params: {
  contentUrl: string;
  moduleId: number;
  materialId: number;
}): Promise<string | null> {
  const m = String(params.contentUrl || "").match(/\/api\/materials\/file\/([^/?#]+)/i);
  if (!m?.[1]) return null;
  let safeFilename = "";
  try {
    safeFilename = decodeURIComponent(m[1]).trim();
  } catch {
    safeFilename = m[1].trim();
  }
  if (!safeFilename) return null;

  try {
    const updated = await supabaseUpdate<{ id: string }>(
      "module_uploaded_files",
      [["stored_name", `eq.${safeFilename}`]],
      {
        module_id: params.moduleId,
        material_id: params.materialId,
        updated_at: formatDateTimeNow(),
      },
      { returnRepresentation: true }
    );
    const fileId = updated[0]?.id ?? null;
    if (fileId) {
      await supabaseUpdate(
        "module_materials",
        [["id", `eq.${params.materialId}`]],
        { uploaded_file_id: fileId }
      ).catch(() => undefined);
    }
    return fileId;
  } catch {
    return null;
  }
}
