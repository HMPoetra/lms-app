import {
  getDistinctLibraryCategories,
  isLibraryCategory,
  LIBRARY_ALL_DIVISIONS_LABEL,
  LIBRARY_BUNDLE_PREFIX,
  LIBRARY_CATEGORY_META,
  LibraryCategory,
  LibraryCategoryCounts,
  LibraryItemRecord,
  LibraryResourceItem,
  LibraryTabFilter,
} from "./library-types";
import { formatDateTimeNow } from "./lms-engine";
import { hasPermission } from "./lms-rbac";
import type { ApprovalStatus, UserAccount } from "./lms-types";
import { sanitizePlainText } from "./lms-validation";
import { appendSingleAuditEntryInDb } from "./server-db";
import { normalizeApprovalStatus } from "./lms-approval";
import {
  LibraryApprovalMetaEntry,
  readLibraryApprovalMetaMap,
  writeLibraryApprovalMetaEntry,
} from "./server-enhancement-store";
import {
  escapePostgrestIlikeExact,
  supabaseDelete,
  supabaseInsert,
  SupabaseRequestError,
  supabaseSelectAll,
  supabaseSelectLimited,
  supabaseSelectSingle,
  supabaseUpdate,
} from "./supabase-admin";

interface LibraryItemRow {
  id: number;
  title: string;
  description: string;
  category: string;
  division: string;
  department_id?: number | null;
  target_job_level_id?: number | null;
  restricted_to_division: number;
  content_url: string;
  file_name: string | null;
  content_body: string;
  tags_json: string;
  is_pinned: number;
  view_count: number;
  approval_status?: string | null;
  submitted_by?: string | null;
  verified_by?: string | null;
  verified_at?: string | null;
  rejection_reason?: string | null;
  created_by: string;
  created_by_name: string;
  created_at: string;
  updated_at: string;
}

export interface LibraryItemInput {
  title?: unknown;
  description?: unknown;
  category?: unknown;
  division?: unknown;
  targetJobLevelId?: unknown;
  restrictedToDivision?: unknown;
  contentUrl?: unknown;
  fileName?: unknown;
  contentBody?: unknown;
  resources?: unknown;
  tags?: unknown;
  isPinned?: unknown;
}

export type LibraryServiceResult<T> =
  | ({ ok: true } & T)
  | { ok: false; status: number; error: string };

function sanitizeMultilineText(input: unknown, maxLength = 15_000): string {
  if (typeof input !== "string") return "";
  return input
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/on\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim()
    .slice(0, maxLength);
}

function sanitizeLibraryUrl(
  input: unknown
): { ok: true; url: string } | { ok: false; error: string } {
  if (input === undefined || input === null) return { ok: true, url: "" };
  const raw = String(input).trim();
  if (!raw) return { ok: true, url: "" };
  if (raw.length > 2048) {
    return { ok: false, error: "URL berkas atau video terlalu panjang (maksimal 2048 karakter)." };
  }
  if (/[\u0000-\u001F\u007F]/.test(raw)) {
    return { ok: false, error: "URL mengandung karakter yang tidak valid." };
  }
  if (raw.startsWith("/")) {
    if (
      raw.includes("..") ||
      raw.includes("\\") ||
      raw.startsWith("//") ||
      (!raw.startsWith("/api/materials/file/") && !raw.startsWith("/uploads/"))
    ) {
      return {
        ok: false,
        error: "Path internal hanya diperbolehkan dari hasil unggahan berkas LMS.",
      };
    }
    return { ok: true, url: raw };
  }
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { ok: false, error: "URL harus menggunakan protokol http:// atau https://." };
    }
    return { ok: true, url: raw };
  } catch {
    return {
      ok: false,
      error: "Format URL tidak valid. Gunakan link lengkap seperti https://...",
    };
  }
}

function normalizeTags(input: unknown): string[] {
  const rawList = Array.isArray(input)
    ? input.map((v) => String(v ?? ""))
    : typeof input === "string"
      ? input.split(",")
      : [];

  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of rawList) {
    const cleaned = sanitizePlainText(raw, 32);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
    if (result.length >= 8) break;
  }
  return result;
}

function parseTagsJson(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => (typeof item === "string" ? item.trim() : ""))
      .filter(Boolean)
      .slice(0, 8);
  } catch {
    return [];
  }
}

export function parseLibraryRowResources(row: {
  category: string;
  content_url: string;
  file_name: string | null;
  content_body: string;
}): LibraryResourceItem[] {
  return parseRowResources(row as LibraryItemRow);
}

function parseRowResources(row: LibraryItemRow): LibraryResourceItem[] {
  const fallbackCategory: LibraryCategory = isLibraryCategory(row.category)
    ? row.category
    : "tutorial";

  const rawBody = row.content_body || "";
  if (rawBody.startsWith(LIBRARY_BUNDLE_PREFIX)) {
    try {
      const parsed = JSON.parse(rawBody.slice(LIBRARY_BUNDLE_PREFIX.length)) as {
        resources?: unknown[];
      };
      if (Array.isArray(parsed?.resources)) {
        const cleanList: LibraryResourceItem[] = [];
        for (let i = 0; i < parsed.resources.length; i++) {
          const item = parsed.resources[i] as Record<string, unknown> | null;
          if (!item || typeof item !== "object") continue;
          const cat: LibraryCategory = isLibraryCategory(item.category)
            ? item.category
            : fallbackCategory;
          const fileName =
            typeof item.fileName === "string" && item.fileName.trim()
              ? item.fileName.trim()
              : null;
          const contentUrl =
            typeof item.contentUrl === "string" ? item.contentUrl.trim() : "";
          const contentBody =
            typeof item.contentBody === "string" ? item.contentBody : "";
          const title =
            typeof item.title === "string" && item.title.trim()
              ? item.title.trim()
              : fileName || LIBRARY_CATEGORY_META[cat].labelId;
          const id =
            typeof item.id === "string" && item.id.trim()
              ? item.id.trim()
              : `res-${i + 1}`;
          cleanList.push({
            id,
            category: cat,
            title,
            contentUrl,
            fileName,
            contentBody,
          });
        }
        return cleanList;
      }
    } catch {
      // Fallback to legacy single resource format below
    }
  }

  if (!row.content_url && !row.file_name && !rawBody) {
    return [];
  }

  return [
    {
      id: "res-1",
      category: fallbackCategory,
      title: row.file_name || LIBRARY_CATEGORY_META[fallbackCategory].labelId,
      contentUrl: row.content_url || "",
      fileName: row.file_name || null,
      contentBody: rawBody,
    },
  ];
}

function serializeLibraryResources(resources: LibraryResourceItem[]): string {
  return `${LIBRARY_BUNDLE_PREFIX}${JSON.stringify({ v: 1, resources })}`;
}

function normalizeAndValidateResources(
  input: LibraryItemInput,
  existingRow?: LibraryItemRow
): { ok: true; resources: LibraryResourceItem[] } | { ok: false; error: string } {
  const existingResources = existingRow ? parseRowResources(existingRow) : null;

  if (input.resources !== undefined) {
    if (!Array.isArray(input.resources)) {
      return {
        ok: false,
        error: "Format daftar bahan ajar tidak valid.",
      };
    }
    if (input.resources.length > 25) {
      return {
        ok: false,
        error: "Maksimal 25 bahan ajar dalam satu materi pustaka.",
      };
    }

    const cleanResources: LibraryResourceItem[] = [];
    for (let i = 0; i < input.resources.length; i++) {
      const raw = input.resources[i] as Record<string, unknown> | null;
      if (!raw || typeof raw !== "object") {
        return { ok: false, error: `Format bahan ajar ke-${i + 1} tidak valid.` };
      }
      if (!isLibraryCategory(raw.category)) {
        return {
          ok: false,
          error: `Jenis bahan ajar ke-${i + 1} harus Video Tutorial, Dokumen PDF, Modul Kerja, atau Tutorial.`,
        };
      }
      const urlCheck = sanitizeLibraryUrl(raw.contentUrl);
      if (!urlCheck.ok) {
        return { ok: false, error: `Bahan ajar ke-${i + 1}: ${urlCheck.error}` };
      }
      const fileName = sanitizePlainText(raw.fileName, 200) || null;
      const contentBody = sanitizeMultilineText(raw.contentBody, 15_000);
      if (!urlCheck.url && !contentBody) {
        return {
          ok: false,
          error: `Bahan ajar ke-${i + 1}: isi minimal tautan/berkas atau ringkasan langkah panduan.`,
        };
      }
      const rawTitle = sanitizePlainText(raw.title, 180);
      const resTitle =
        rawTitle || fileName || LIBRARY_CATEGORY_META[raw.category].labelId;
      const id = sanitizePlainText(raw.id, 64) || `res-${i + 1}`;
      cleanResources.push({
        id,
        category: raw.category,
        title: resTitle,
        contentUrl: urlCheck.url,
        fileName: urlCheck.url ? fileName : null,
        contentBody,
      });
    }
    return { ok: true, resources: cleanResources };
  }

  // Fallback for legacy single-resource payloads (or partial PATCH such as toggling pin)
  const hasLegacyFieldUpdate =
    input.category !== undefined ||
    input.contentUrl !== undefined ||
    input.fileName !== undefined ||
    input.contentBody !== undefined;

  if (existingResources && !hasLegacyFieldUpdate) {
    return { ok: true, resources: existingResources };
  }

  const baseRes = existingResources?.[0];
  const rawCat =
    input.category !== undefined ? input.category : baseRes?.category ?? existingRow?.category;
  if (!isLibraryCategory(rawCat)) {
    return {
      ok: false,
      error: "Kategori harus salah satu dari Video Tutorial, Dokumen PDF, Modul Kerja, atau Tutorial.",
    };
  }

  const urlCheck = sanitizeLibraryUrl(
    input.contentUrl !== undefined ? input.contentUrl : baseRes?.contentUrl ?? ""
  );
  if (!urlCheck.ok) {
    return { ok: false, error: urlCheck.error };
  }
  const fileName =
    input.fileName !== undefined
      ? sanitizePlainText(input.fileName, 200) || null
      : baseRes?.fileName ?? null;
  const contentBody =
    input.contentBody !== undefined
      ? sanitizeMultilineText(input.contentBody, 15_000)
      : baseRes?.contentBody ?? "";

  if (!urlCheck.url && !contentBody) {
    return {
      ok: false,
      error: "Isi minimal tautan/berkas atau ringkasan langkah panduan.",
    };
  }

  return {
    ok: true,
    resources: [
      {
        id: baseRes?.id || "res-1",
        category: rawCat,
        title: fileName || LIBRARY_CATEGORY_META[rawCat].labelId,
        contentUrl: urlCheck.url,
        fileName: urlCheck.url ? fileName : null,
        contentBody,
      },
    ],
  };
}

function isOptionalSchemaMissingError(err: unknown): boolean {
  if (!(err instanceof SupabaseRequestError)) return false;
  if (err.status === 404) return true;
  if (err.code === "42P01" || err.code === "PGRST205" || err.code === "42703" || err.code === "PGRST204") {
    return true;
  }
  const msg = `${err.message || ""} ${err.details || ""}`.toLowerCase();
  return (
    msg.includes("does not exist") ||
    msg.includes("could not find the") ||
    msg.includes("schema cache")
  );
}

function parseOptionalPositiveInt(val: unknown): number | null | undefined {
  if (val === undefined) return undefined;
  if (val === null || val === "") return null;
  const n = Number(val);
  return Number.isInteger(n) && n > 0 ? n : null;
}

async function resolveOrCreateDepartmentId(division: string): Promise<number | null> {
  const cleaned = division.trim();
  if (!cleaned || cleaned.toLowerCase() === LIBRARY_ALL_DIVISIONS_LABEL.toLowerCase()) {
    return null;
  }
  try {
    const existing = await supabaseSelectAll<{ id: number; department_name?: string }>("departments", {
      select: "id,department_name",
      filters: [["department_name", `ilike.${escapePostgrestIlikeExact(cleaned)}`]],
    });
    const exact = existing.find(
      (r) => String(r.department_name || "").trim().toLowerCase() === cleaned.toLowerCase()
    );
    if (exact && Number.isInteger(Number(exact.id))) {
      return Number(exact.id);
    }

    const inserted = await supabaseInsert<{ id: number }>("departments", [
      { department_name: cleaned, is_active: 1 },
    ]);
    const newId = Number(inserted[0]?.id || 0);
    return Number.isInteger(newId) && newId > 0 ? newId : null;
  } catch (err) {
    if (err instanceof SupabaseRequestError && err.status === 409) {
      const retry = await supabaseSelectAll<{ id: number; department_name?: string }>("departments", {
        select: "id,department_name",
        filters: [["department_name", `ilike.${escapePostgrestIlikeExact(cleaned)}`]],
      }).catch(() => []);
      const hit = retry.find(
        (r) => String(r.department_name || "").trim().toLowerCase() === cleaned.toLowerCase()
      );
      return hit ? Number(hit.id) : null;
    }
    if (isOptionalSchemaMissingError(err)) {
      return null;
    }
    return null;
  }
}

export async function resolveActorDivision(actor: UserAccount): Promise<string> {
  const direct = (actor.division || "").trim();
  if (direct) return direct;

  const userRow = await supabaseSelectSingle<{
    division?: string | null;
    job_position_id?: number;
  }>("users", {
    select: "division,job_position_id",
    filters: [["id", `eq.${actor.id}`]],
  });

  const fromUser = (userRow?.division || "").trim();
  if (fromUser) return fromUser;

  if (userRow?.job_position_id) {
    const posRow = await supabaseSelectSingle<{ department?: string }>("job_positions", {
      select: "department",
      filters: [["id", `eq.${Number(userRow.job_position_id)}`]],
    });
    return (posRow?.department || "").trim();
  }
  return "";
}

export async function listAvailableDivisions(): Promise<string[]> {
  const set = new Map<string, string>();
  const add = (val: unknown) => {
    if (typeof val !== "string") return;
    const cleaned = val.trim();
    if (!cleaned) return;
    const key = cleaned.toLowerCase();
    if (key === LIBRARY_ALL_DIVISIONS_LABEL.toLowerCase()) return;
    if (!set.has(key)) {
      set.set(key, cleaned);
    }
  };

  const [deptRows, posRows, userRows, libRows] = await Promise.all([
    supabaseSelectAll<{ department_name?: string }>("departments", {
      select: "department_name",
      filters: [["is_active", "eq.1"]],
    }).catch((err) => {
      if (isOptionalSchemaMissingError(err)) return [];
      throw err;
    }),
    supabaseSelectAll<{ department?: string }>("job_positions", {
      select: "department",
      filters: [["is_active", "eq.1"]],
    }),
    supabaseSelectAll<{ division?: string | null }>("users", {
      select: "division",
      filters: [["division", "not.is.null"]],
    }),
    supabaseSelectAll<{ division?: string }>("library_items", {
      select: "division",
    }),
  ]);

  for (const r of deptRows) add(r.department_name);
  for (const r of posRows) add(r.department);
  for (const r of userRows) add(r.division);
  for (const r of libRows) add(r.division);

  return [
    LIBRARY_ALL_DIVISIONS_LABEL,
    ...Array.from(set.values()).sort((a, b) => a.localeCompare(b, "id")),
  ];
}

function resolveRowApprovalStatus(
  row: LibraryItemRow,
  metaMap?: Record<string, LibraryApprovalMetaEntry>
): ApprovalStatus {
  const metaEntry = metaMap?.[String(row.id)];
  if (row.approval_status) {
    return normalizeApprovalStatus(row.approval_status, "Approved");
  }
  if (metaEntry?.approvalStatus) {
    return normalizeApprovalStatus(metaEntry.approvalStatus, "Approved");
  }
  return "Approved";
}

function canUserViewRow(
  actor: UserAccount,
  actorDivision: string,
  row: LibraryItemRow,
  metaMap?: Record<string, LibraryApprovalMetaEntry>
): boolean {
  if (hasPermission(actor.role, "manage_library")) return true;
  const approval = resolveRowApprovalStatus(row, metaMap);
  if (actor.role === "trainee" && approval !== "Approved") {
    return false;
  }
  if (
    row.target_job_level_id !== undefined &&
    row.target_job_level_id !== null &&
    Number(row.target_job_level_id) > 0 &&
    Number(actor.jobLevelId) !== Number(row.target_job_level_id)
  ) {
    return false;
  }
  if (!row.restricted_to_division) return true;
  const itemDiv = (row.division || "").trim().toLowerCase();
  if (!itemDiv || itemDiv === LIBRARY_ALL_DIVISIONS_LABEL.toLowerCase()) return true;
  if (!actorDivision.trim()) return false;
  return itemDiv === actorDivision.trim().toLowerCase();
}

function canUserMutateRow(actor: UserAccount, row: LibraryItemRow): boolean {
  if (!hasPermission(actor.role, "manage_library")) return false;
  if (actor.role === "kepala_admin" || actor.role === "admin") return true;
  if (actor.role === "trainer") return row.created_by === actor.id;
  return false;
}

function mapRowToRecord(
  actor: UserAccount,
  row: LibraryItemRow,
  preParsedResources?: LibraryResourceItem[],
  metaMap?: Record<string, LibraryApprovalMetaEntry>
): LibraryItemRecord {
  const resources = preParsedResources || parseRowResources(row);
  const primary = resources[0];
  const category: LibraryCategory =
    primary && isLibraryCategory(primary.category)
      ? primary.category
      : isLibraryCategory(row.category)
        ? row.category
        : "tutorial";
  const mutable = canUserMutateRow(actor, row);
  const primaryMedia = resources.find((r) => Boolean(r.contentUrl)) || primary;
  const approvalMeta = metaMap?.[String(row.id)];
  const approvalStatus = resolveRowApprovalStatus(row, metaMap);
  return {
    id: Number(row.id),
    title: row.title,
    description: row.description || "",
    category,
    division: (row.division || LIBRARY_ALL_DIVISIONS_LABEL).trim() || LIBRARY_ALL_DIVISIONS_LABEL,
    departmentId:
      row.department_id !== undefined && row.department_id !== null
        ? Number(row.department_id)
        : null,
    targetJobLevelId:
      row.target_job_level_id !== undefined && row.target_job_level_id !== null
        ? Number(row.target_job_level_id)
        : null,
    restrictedToDivision: Boolean(row.restricted_to_division),
    contentUrl: primaryMedia?.contentUrl || row.content_url || "",
    fileName: primaryMedia?.fileName ?? row.file_name ?? null,
    contentBody: resources.map((r) => r.contentBody).filter(Boolean).join("\n\n"),
    resources,
    tags: parseTagsJson(row.tags_json || "[]"),
    isPinned: Boolean(row.is_pinned),
    viewCount: Number(row.view_count || 0),
    approvalStatus,
    submittedBy: row.submitted_by ?? approvalMeta?.submittedBy,
    verifiedBy: row.verified_by ?? approvalMeta?.verifiedBy,
    verifiedAt: row.verified_at ?? approvalMeta?.verifiedAt,
    rejectionReason: row.rejection_reason ?? approvalMeta?.rejectionReason,
    createdBy: row.created_by,
    createdByName: row.created_by_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    canEdit: mutable,
    canDelete: mutable,
  };
}

export async function listLibraryItems(
  actor: UserAccount,
  filters?: {
    category?: string | null;
    division?: string | null;
    search?: string | null;
  }
): Promise<
  LibraryServiceResult<{
    items: LibraryItemRecord[];
    counts: LibraryCategoryCounts;
    divisions: string[];
    actorDivision: string;
    canManage: boolean;
  }>
> {
  if (!hasPermission(actor.role, "access_library")) {
    return { ok: false, status: 403, error: "Anda tidak memiliki izin mengakses Pustaka Kerja." };
  }

  const [actorDivision, divisions, rows, metaMap] = await Promise.all([
    resolveActorDivision(actor),
    listAvailableDivisions(),
    supabaseSelectAll<LibraryItemRow>("library_items", {
      order: "is_pinned.desc,updated_at.desc,id.desc",
    }),
    readLibraryApprovalMetaMap(),
  ]);

  const visibleRows = rows.filter((row) => canUserViewRow(actor, actorDivision, row, metaMap));

  const rawDivision = (filters?.division || "").trim();
  const rawDivLower = rawDivision.toLowerCase();
  const isGeneralOnly = rawDivLower === "general";
  const isMineMode = rawDivLower === "mine" && Boolean(actorDivision.trim());
  const divisionFilter =
    rawDivLower &&
    rawDivLower !== "all" &&
    rawDivLower !== LIBRARY_ALL_DIVISIONS_LABEL.toLowerCase() &&
    !isGeneralOnly &&
    rawDivLower !== "mine"
      ? rawDivLower
      : "";

  const searchNeedle = (filters?.search || "").trim().toLowerCase();

  const matchesDivisionAndSearch = visibleRows
    .map((row) => ({ row, resources: parseRowResources(row) }))
    .filter(({ row, resources }) => {
      const rowDiv = (row.division || "").trim().toLowerCase();
      if (isGeneralOnly) {
        if (rowDiv !== LIBRARY_ALL_DIVISIONS_LABEL.toLowerCase()) return false;
      } else if (isMineMode) {
        const isGeneral = rowDiv === LIBRARY_ALL_DIVISIONS_LABEL.toLowerCase();
        if (rowDiv !== actorDivision.trim().toLowerCase() && !isGeneral) return false;
      } else if (divisionFilter && rowDiv !== divisionFilter) {
        return false;
      }
      if (searchNeedle) {
        const resourceTexts = resources.flatMap((r) => [
          r.title,
          r.fileName || "",
          r.contentBody,
          LIBRARY_CATEGORY_META[r.category]?.labelId || "",
          LIBRARY_CATEGORY_META[r.category]?.labelEn || "",
        ]);
        const hay = [
          row.title,
          row.description,
          row.division,
          row.file_name || "",
          row.tags_json,
          row.created_by_name,
          ...resourceTexts,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(searchNeedle)) return false;
      }
      return true;
    });

  const counts: LibraryCategoryCounts = {
    all: matchesDivisionAndSearch.length,
    video: 0,
    pdf: 0,
    modul_kerja: 0,
    tutorial: 0,
  };
  for (const { row, resources } of matchesDivisionAndSearch) {
    const fallbackCat = isLibraryCategory(row.category) ? row.category : "tutorial";
    const distinct = getDistinctLibraryCategories({ category: fallbackCat, resources });
    for (const cat of distinct) {
      counts[cat] += 1;
    }
  }

  const rawCategory = (filters?.category || "all").trim();
  const activeTab: LibraryTabFilter = isLibraryCategory(rawCategory) ? rawCategory : "all";

  const filteredEntries =
    activeTab === "all"
      ? matchesDivisionAndSearch
      : matchesDivisionAndSearch.filter(({ row, resources }) => {
          const fallbackCat = isLibraryCategory(row.category) ? row.category : "tutorial";
          return getDistinctLibraryCategories({ category: fallbackCat, resources }).includes(
            activeTab
          );
        });

  return {
    ok: true,
    items: filteredEntries.map(({ row, resources }) =>
      mapRowToRecord(actor, row, resources, metaMap)
    ),
    counts,
    divisions,
    actorDivision,
    canManage: hasPermission(actor.role, "manage_library"),
  };
}

export async function getLibraryItemById(
  actor: UserAccount,
  id: number,
  options?: { trackView?: boolean }
): Promise<
  LibraryServiceResult<{
    item: LibraryItemRecord;
    relatedItems: LibraryItemRecord[];
    divisions: string[];
    actorDivision: string;
  }>
> {
  if (!hasPermission(actor.role, "access_library")) {
    return { ok: false, status: 403, error: "Anda tidak memiliki izin mengakses Pustaka Kerja." };
  }
  if (!Number.isInteger(id) || id <= 0) {
    return { ok: false, status: 400, error: "ID pustaka tidak valid." };
  }

  const [actorDivision, row, metaMap] = await Promise.all([
    resolveActorDivision(actor),
    supabaseSelectSingle<LibraryItemRow>("library_items", {
      filters: [["id", `eq.${id}`]],
    }),
    readLibraryApprovalMetaMap(),
  ]);

  if (!row) {
    return { ok: false, status: 404, error: "Materi pustaka tidak ditemukan." };
  }
  if (!canUserViewRow(actor, actorDivision, row, metaMap)) {
    return {
      ok: false,
      status: 403,
      error: "Materi pustaka ini memerlukan persetujuan Head Admin atau akses department/level terkait.",
    };
  }

  let effectiveRow = row;
  if (options?.trackView) {
    const nextCount = Number(row.view_count || 0) + 1;
    await supabaseUpdate("library_items", [["id", `eq.${id}`]], { view_count: nextCount });
    effectiveRow = { ...row, view_count: nextCount };
  }

  const [allOthers, divisions] = await Promise.all([
    supabaseSelectLimited<LibraryItemRow>("library_items", {
      filters: [["id", `neq.${id}`]],
      order: "is_pinned.desc,updated_at.desc",
      limit: 30,
    }),
    listAvailableDivisions(),
  ]);

  const sortedCandidates = [...allOthers].sort((a, b) => {
    const aSameDiv = a.division.toLowerCase() === row.division.toLowerCase() ? 0 : 1;
    const bSameDiv = b.division.toLowerCase() === row.division.toLowerCase() ? 0 : 1;
    if (aSameDiv !== bSameDiv) return aSameDiv - bSameDiv;
    const aSameCat = a.category === row.category ? 0 : 1;
    const bSameCat = b.category === row.category ? 0 : 1;
    return aSameCat - bSameCat;
  });

  const relatedItems = sortedCandidates
    .filter((cand) => canUserViewRow(actor, actorDivision, cand, metaMap))
    .slice(0, 4)
    .map((cand) => mapRowToRecord(actor, cand, undefined, metaMap));

  return {
    ok: true,
    item: mapRowToRecord(actor, effectiveRow, undefined, metaMap),
    relatedItems,
    divisions,
    actorDivision,
  };
}

export async function createLibraryItem(
  actor: UserAccount,
  input: LibraryItemInput
): Promise<LibraryServiceResult<{ item: LibraryItemRecord }>> {
  if (!hasPermission(actor.role, "manage_library")) {
    return {
      ok: false,
      status: 403,
      error: "Hanya Kepala Admin, Admin, atau Trainer yang dapat menambah konten Pustaka Kerja.",
    };
  }

  const title = sanitizePlainText(input.title, 180);
  if (title.length < 3) {
    return { ok: false, status: 400, error: "Judul pustaka minimal 3 karakter." };
  }

  const resCheck = normalizeAndValidateResources(input);
  if (!resCheck.ok) {
    return { ok: false, status: 400, error: resCheck.error };
  }
  const resources = resCheck.resources;
  const primaryCategory: LibraryCategory =
    resources[0]?.category ||
    (isLibraryCategory(input.category) ? input.category : "modul_kerja");
  const primaryMedia = resources.find((r) => Boolean(r.contentUrl)) ||
    resources[0] || { contentUrl: "", fileName: null };

  const description = sanitizePlainText(input.description, 500);
  const rawDivision = sanitizePlainText(input.division, 100);
  const division =
    !rawDivision || rawDivision.toLowerCase() === "semua department"
      ? LIBRARY_ALL_DIVISIONS_LABEL
      : rawDivision;
  const isAllDiv = division.toLowerCase() === LIBRARY_ALL_DIVISIONS_LABEL.toLowerCase();
  const restrictedToDivision = isAllDiv ? false : Boolean(input.restrictedToDivision);

  const tags = normalizeTags(input.tags);
  const isPinned =
    actor.role === "kepala_admin" || actor.role === "admin"
      ? Boolean(input.isPinned)
      : false;

  const now = formatDateTimeNow();
  const departmentId = await resolveOrCreateDepartmentId(division);
  const parsedTargetLevelId = parseOptionalPositiveInt(input.targetJobLevelId);
  const targetJobLevelId = parsedTargetLevelId === undefined ? null : parsedTargetLevelId;
  let createdRow: LibraryItemRow | null = null;

  for (let attempt = 0; attempt < 3; attempt++) {
    const latest = await supabaseSelectLimited<{ id: number }>("library_items", {
      select: "id",
      order: "id.desc",
      limit: 1,
    });
    const nextId = Number(latest[0]?.id || 0) + 1 + attempt;

    const basePayload: Record<string, unknown> = {
      id: nextId,
      title,
      description,
      category: primaryCategory,
      division,
      restricted_to_division: restrictedToDivision ? 1 : 0,
      content_url: primaryMedia.contentUrl,
      file_name: primaryMedia.fileName,
      content_body: serializeLibraryResources(resources),
      tags_json: JSON.stringify(tags),
      is_pinned: isPinned ? 1 : 0,
      view_count: 0,
      created_by: actor.id,
      created_by_name: actor.fullName || actor.email,
      created_at: now,
      updated_at: now,
    };

    try {
      const inserted = await supabaseInsert<LibraryItemRow>("library_items", [
        {
          ...basePayload,
          department_id: departmentId,
          target_job_level_id: targetJobLevelId,
        },
      ]);
      createdRow = inserted[0] ?? null;
      break;
    } catch (err) {
      if (isOptionalSchemaMissingError(err)) {
        try {
          const fallbackInserted = await supabaseInsert<LibraryItemRow>("library_items", [
            basePayload,
          ]);
          createdRow = fallbackInserted[0] ?? null;
          break;
        } catch (fallbackErr) {
          if (fallbackErr instanceof SupabaseRequestError && fallbackErr.status === 409 && attempt < 2) {
            continue;
          }
          throw fallbackErr;
        }
      }
      if (err instanceof SupabaseRequestError && err.status === 409 && attempt < 2) {
        continue;
      }
      throw err;
    }
  }

  if (!createdRow) {
    return { ok: false, status: 500, error: "Gagal menyimpan materi pustaka baru ke Supabase." };
  }

  const initialApproval: ApprovalStatus =
    actor.role === "kepala_admin" ? "Approved" : "Pending Approval";
  const initialMeta: LibraryApprovalMetaEntry = {
    approvalStatus: initialApproval,
    submittedBy: actor.id,
    ...(initialApproval === "Approved"
      ? { verifiedBy: actor.id, verifiedAt: now.slice(0, 10) }
      : {}),
  };
  await writeLibraryApprovalMetaEntry(createdRow.id, initialMeta);

  try {
    await appendSingleAuditEntryInDb({
      id: Date.now(),
      userId: actor.id,
      userName: actor.fullName || actor.email,
      userRole: actor.role,
      actionType: "CREATE_LIBRARY_ITEM",
      targetTable: "library_items",
      entityId: String(createdRow.id),
      oldValues: "{}",
      newValues: JSON.stringify({
        title,
        category: primaryCategory,
        resourceCount: resources.length,
        division,
        restrictedToDivision,
        approvalStatus: initialApproval,
      }),
      createdAt: now,
    });
  } catch (err) {
    console.warn("[LIBRARY_AUDIT_CREATE_WARN]", err);
  }

  return {
    ok: true,
    item: mapRowToRecord(actor, createdRow, resources, {
      [String(createdRow.id)]: initialMeta,
    }),
  };
}

export async function updateLibraryItem(
  actor: UserAccount,
  id: number,
  input: LibraryItemInput
): Promise<LibraryServiceResult<{ item: LibraryItemRecord }>> {
  if (!Number.isInteger(id) || id <= 0) {
    return { ok: false, status: 400, error: "ID pustaka tidak valid." };
  }

  const existing = await supabaseSelectSingle<LibraryItemRow>("library_items", {
    filters: [["id", `eq.${id}`]],
  });

  if (!existing) {
    return { ok: false, status: 404, error: "Materi pustaka tidak ditemukan." };
  }
  if (!canUserMutateRow(actor, existing)) {
    return {
      ok: false,
      status: 403,
      error: "Anda tidak memiliki izin mengubah materi pustaka ini.",
    };
  }

  const nextTitle =
    input.title !== undefined ? sanitizePlainText(input.title, 180) : existing.title;
  if (nextTitle.length < 3) {
    return { ok: false, status: 400, error: "Judul pustaka minimal 3 karakter." };
  }

  const resCheck = normalizeAndValidateResources(input, existing);
  if (!resCheck.ok) {
    return { ok: false, status: 400, error: resCheck.error };
  }
  const nextResources = resCheck.resources;
  const nextCategory: LibraryCategory =
    nextResources[0]?.category ||
    (isLibraryCategory(existing.category) ? existing.category : "modul_kerja");
  const nextPrimaryMedia = nextResources.find((r) => Boolean(r.contentUrl)) ||
    nextResources[0] || { contentUrl: "", fileName: null };

  const nextDescription =
    input.description !== undefined
      ? sanitizePlainText(input.description, 500)
      : existing.description;

  const rawDiv =
    input.division !== undefined
      ? sanitizePlainText(input.division, 100)
      : existing.division;
  const nextDivision =
    !rawDiv || rawDiv.toLowerCase() === "semua department"
      ? LIBRARY_ALL_DIVISIONS_LABEL
      : rawDiv;
  const isAllDiv = nextDivision.toLowerCase() === LIBRARY_ALL_DIVISIONS_LABEL.toLowerCase();
  const nextRestricted = isAllDiv
    ? false
    : input.restrictedToDivision !== undefined
      ? Boolean(input.restrictedToDivision)
      : Boolean(existing.restricted_to_division);

  const nextUrl = nextPrimaryMedia.contentUrl;
  const nextFileName = nextPrimaryMedia.fileName;
  const nextSerializedBody = serializeLibraryResources(nextResources);

  const nextTags =
    input.tags !== undefined ? normalizeTags(input.tags) : parseTagsJson(existing.tags_json);

  const canPin = actor.role === "kepala_admin" || actor.role === "admin";
  const nextPinned =
    canPin && input.isPinned !== undefined
      ? Boolean(input.isPinned)
      : Boolean(existing.is_pinned);

  const now = formatDateTimeNow();
  const nextDepartmentId = await resolveOrCreateDepartmentId(nextDivision);
  const parsedTargetLevelId = parseOptionalPositiveInt(input.targetJobLevelId);
  const nextTargetLevelId =
    parsedTargetLevelId !== undefined
      ? parsedTargetLevelId
      : (existing.target_job_level_id ?? null);

  const basePatch: Record<string, unknown> = {
    title: nextTitle,
    description: nextDescription,
    category: nextCategory,
    division: nextDivision,
    restricted_to_division: nextRestricted ? 1 : 0,
    content_url: nextUrl,
    file_name: nextFileName,
    content_body: nextSerializedBody,
    tags_json: JSON.stringify(nextTags),
    is_pinned: nextPinned ? 1 : 0,
    updated_at: now,
  };

  let updatedRows: LibraryItemRow[];
  try {
    updatedRows = await supabaseUpdate<LibraryItemRow>(
      "library_items",
      [["id", `eq.${id}`]],
      {
        ...basePatch,
        department_id: nextDepartmentId,
        target_job_level_id: nextTargetLevelId,
      },
      { returnRepresentation: true }
    );
  } catch (err) {
    if (isOptionalSchemaMissingError(err)) {
      updatedRows = await supabaseUpdate<LibraryItemRow>(
        "library_items",
        [["id", `eq.${id}`]],
        basePatch,
        { returnRepresentation: true }
      );
    } else {
      throw err;
    }
  }

  const updatedRow = updatedRows[0] || {
    ...existing,
    title: nextTitle,
    description: nextDescription,
    category: nextCategory,
    division: nextDivision,
    department_id: nextDepartmentId,
    target_job_level_id: nextTargetLevelId,
    restricted_to_division: nextRestricted ? 1 : 0,
    content_url: nextUrl,
    file_name: nextFileName,
    content_body: nextSerializedBody,
    tags_json: JSON.stringify(nextTags),
    is_pinned: nextPinned ? 1 : 0,
    updated_at: now,
  };

  const metaMap = await readLibraryApprovalMetaMap();
  const prevApproval = resolveRowApprovalStatus(existing, metaMap);
  const nextApproval: ApprovalStatus =
    actor.role === "kepala_admin"
      ? prevApproval
      : prevApproval === "Approved" || prevApproval === "Revision Required"
        ? "Pending Approval"
        : prevApproval;
  const nextMetaEntry: LibraryApprovalMetaEntry = {
    approvalStatus: nextApproval,
    submittedBy: actor.id,
    ...(nextApproval === "Approved"
      ? {
          verifiedBy: metaMap[String(id)]?.verifiedBy || existing.verified_by || actor.id,
          verifiedAt: metaMap[String(id)]?.verifiedAt || existing.verified_at || now.slice(0, 10),
        }
      : {}),
  };
  await writeLibraryApprovalMetaEntry(id, nextMetaEntry);

  try {
    await appendSingleAuditEntryInDb({
      id: Date.now(),
      userId: actor.id,
      userName: actor.fullName || actor.email,
      userRole: actor.role,
      actionType: "UPDATE_LIBRARY_ITEM",
      targetTable: "library_items",
      entityId: String(id),
      oldValues: JSON.stringify({
        title: existing.title,
        category: existing.category,
        division: existing.division,
        approvalStatus: prevApproval,
      }),
      newValues: JSON.stringify({
        title: nextTitle,
        category: nextCategory,
        resourceCount: nextResources.length,
        division: nextDivision,
        restrictedToDivision: nextRestricted,
        approvalStatus: nextApproval,
      }),
      createdAt: now,
    });
  } catch (err) {
    console.warn("[LIBRARY_AUDIT_UPDATE_WARN]", err);
  }

  return {
    ok: true,
    item: mapRowToRecord(actor, updatedRow, nextResources, {
      [String(id)]: nextMetaEntry,
    }),
  };
}

export async function deleteLibraryItem(
  actor: UserAccount,
  id: number
): Promise<LibraryServiceResult<{ deletedId: number }>> {
  if (!Number.isInteger(id) || id <= 0) {
    return { ok: false, status: 400, error: "ID pustaka tidak valid." };
  }

  const existing = await supabaseSelectSingle<LibraryItemRow>("library_items", {
    filters: [["id", `eq.${id}`]],
  });

  if (!existing) {
    return { ok: false, status: 404, error: "Materi pustaka tidak ditemukan." };
  }
  if (!canUserMutateRow(actor, existing)) {
    return {
      ok: false,
      status: 403,
      error: "Anda tidak memiliki izin menghapus materi pustaka ini.",
    };
  }

  await supabaseDelete("library_items", [["id", `eq.${id}`]]);
  const now = formatDateTimeNow();

  try {
    await appendSingleAuditEntryInDb({
      id: Date.now(),
      userId: actor.id,
      userName: actor.fullName || actor.email,
      userRole: actor.role,
      actionType: "DELETE_LIBRARY_ITEM",
      targetTable: "library_items",
      entityId: String(id),
      oldValues: JSON.stringify({
        title: existing.title,
        category: existing.category,
        division: existing.division,
      }),
      newValues: "{}",
      createdAt: now,
    });
  } catch (err) {
    console.warn("[LIBRARY_AUDIT_DELETE_WARN]", err);
  }

  return { ok: true, deletedId: id };
}

/**
 * Checks whether an authenticated trainee may access a file uploaded inside an Approved,
 * department- & level-eligible Pustaka Kerja entry.
 */
export async function canUserAccessLibraryUploadedFile(
  actor: UserAccount,
  safeFilename: string
): Promise<boolean> {
  if (actor.role !== "trainee") return true;
  const targets = [
    `/api/materials/file/${safeFilename}`,
    `/api/materials/file/${encodeURIComponent(safeFilename)}`,
  ];
  const [actorDivision, rows, metaMap] = await Promise.all([
    resolveActorDivision(actor),
    supabaseSelectAll<LibraryItemRow>("library_items"),
    readLibraryApprovalMetaMap(),
  ]);
  for (const row of rows) {
    if (!canUserViewRow(actor, actorDivision, row, metaMap)) continue;
    const resources = parseRowResources(row);
    const urls = [row.content_url, ...resources.map((r) => r.contentUrl)];
    if (urls.some((u) => typeof u === "string" && targets.some((t) => u.includes(t)))) {
      return true;
    }
  }
  return false;
}

/**
 * Lists all library items with hydrated approval status for Head Admin governance & RAG indexing.
 */
export async function listAllLibraryItemsForGovernance(
  actor: UserAccount
): Promise<LibraryItemRecord[]> {
  const [rows, metaMap] = await Promise.all([
    supabaseSelectAll<LibraryItemRow>("library_items", {
      order: "updated_at.desc,id.desc",
    }),
    readLibraryApprovalMetaMap(),
  ]);
  return rows.map((row) => mapRowToRecord(actor, row, undefined, metaMap));
}

/**
 * Executes Head Admin approval decisions on a Pustaka Kerja item.
 */
export async function reviewLibraryItemApproval(params: {
  actor: UserAccount;
  id: number;
  toStatus: ApprovalStatus;
  reason?: string;
}): Promise<LibraryServiceResult<{ item: LibraryItemRecord; previousStatus: ApprovalStatus }>> {
  const { actor, id, toStatus, reason } = params;
  if (!hasPermission(actor.role, "approve_library") && actor.role !== "kepala_admin") {
    return {
      ok: false,
      status: 403,
      error: "Hanya Head Admin yang berwenang menyetujui atau menolak materi Pustaka Kerja.",
    };
  }
  const existing = await supabaseSelectSingle<LibraryItemRow>("library_items", {
    filters: [["id", `eq.${id}`]],
  });
  if (!existing) {
    return { ok: false, status: 404, error: "Materi Pustaka Kerja tidak ditemukan." };
  }
  const cleanStatus = normalizeApprovalStatus(toStatus);
  const cleanReason = sanitizePlainText(reason, 500);
  if ((cleanStatus === "Rejected" || cleanStatus === "Revision Required") && !cleanReason) {
    return {
      ok: false,
      status: 400,
      error: "Alasan penolakan atau catatan revisi wajib diisi.",
    };
  }

  const metaMap = await readLibraryApprovalMetaMap();
  const previousStatus = resolveRowApprovalStatus(existing, metaMap);
  const now = formatDateTimeNow();
  const nextMeta: LibraryApprovalMetaEntry = {
    approvalStatus: cleanStatus,
    submittedBy: metaMap[String(id)]?.submittedBy || existing.submitted_by || existing.created_by,
    verifiedBy: actor.id,
    verifiedAt: now.slice(0, 10),
    rejectionReason:
      cleanStatus === "Rejected" || cleanStatus === "Revision Required"
        ? cleanReason
        : undefined,
  };
  await writeLibraryApprovalMetaEntry(id, nextMeta);

  try {
    await appendSingleAuditEntryInDb({
      id: Date.now(),
      userId: actor.id,
      userName: actor.fullName || actor.email,
      userRole: actor.role,
      actionType: "REVIEW_LIBRARY_APPROVAL",
      targetTable: "library_items",
      entityId: String(id),
      oldValues: JSON.stringify({ approvalStatus: previousStatus }),
      newValues: JSON.stringify({ approvalStatus: cleanStatus, reason: cleanReason || undefined }),
      createdAt: now,
    });
  } catch {
    // non-fatal
  }

  return {
    ok: true,
    previousStatus,
    item: mapRowToRecord(actor, existing, undefined, { [String(id)]: nextMeta }),
  };
}
