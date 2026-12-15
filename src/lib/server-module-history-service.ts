import { isLibraryCategory } from "./library-types";
import { formatDateTimeNow, QUIZ_CATEGORIES } from "./lms-engine";
import { hasPermission } from "./lms-rbac";
import type {
  LMSStoreSnapshot,
  ModuleItem,
  QuizCategory,
  UserAccount,
} from "./lms-types";
import { sanitizePlainText, validateSafeUrl } from "./lms-validation";
import type {
  HistoryLibrarySourceItem,
  HistoryMaterialSourceItem,
  HistoryMeetingSnapshot,
  HistoryMeetingSourceItem,
  HistoryQuizSnapshot,
  HistoryQuizSourceItem,
  HistoryResourceCategory,
  HistoryResourceSnapshot,
  HistoryScheduleSourceItem,
  ModuleHistorySourcesPayload,
  ModuleTrainingHistoryRecord,
} from "./module-history-types";
import {
  appendSingleAuditEntryInDb,
  readFullSnapshotFromDb,
  withDbTransaction,
} from "./server-db";
import { parseLibraryRowResources } from "./server-library-service";
import {
  formatPostgrestInList,
  supabaseDelete,
  supabaseInsert,
  SupabaseRequestError,
  supabaseSelectAll,
  supabaseSelectLimited,
  supabaseSelectSingle,
  supabaseUpdate,
  supabaseUpsert,
} from "./supabase-admin";

const HISTORY_FALLBACK_META_KEY = "module_training_histories_v1";

interface HistoryDbRow {
  [key: string]: unknown;
  id: number;
  module_id: number;
  session_title: string;
  training_date: string;
  schedule_id: number | null;
  batch_code: string | null;
  instructor_name: string;
  summary_notes: string;
  meeting_items_json: string;
  quiz_items_json: string;
  resource_items_json: string;
  participant_count: number;
  created_by: string;
  created_by_name: string;
  created_at: string;
  updated_at: string;
}

export interface ModuleHistoryInput {
  moduleId?: unknown;
  sessionTitle?: unknown;
  trainingDate?: unknown;
  scheduleId?: unknown;
  batchCode?: unknown;
  instructorName?: unknown;
  summaryNotes?: unknown;
  participantCount?: unknown;
  meetings?: unknown;
  quizzes?: unknown;
  resources?: unknown;
}

export type ModuleHistoryServiceResult<T> =
  | ({ ok: true } & T)
  | { ok: false; status: number; error: string };

const ALLOWED_RESOURCE_CATEGORIES = new Set<HistoryResourceCategory>([
  "video",
  "pdf",
  "modul_kerja",
  "tutorial",
  "slide",
  "text",
  "praktik",
  "lainnya",
]);

const ALLOWED_QUIZ_CATEGORIES = new Set<QuizCategory>(QUIZ_CATEGORIES);

function canReadModuleHistory(actor: UserAccount): boolean {
  return (
    actor.role === "kepala_admin" ||
    actor.role === "trainer" ||
    actor.role === "admin"
  );
}

function canMutateModuleHistory(actor: UserAccount, mod: ModuleItem): boolean {
  if (actor.role === "kepala_admin") return true;
  if (!hasPermission(actor.role, "manage_module")) return false;
  return mod.ownerTrainerId === actor.id || mod.createdBy === actor.id;
}

function isMissingHistoryTableError(err: unknown): boolean {
  if (!(err instanceof SupabaseRequestError)) return false;
  if (err.status === 404) return true;
  if (err.code === "42P01" || err.code === "PGRST205") return true;
  const msg = `${err.message || ""} ${err.details || ""}`.toLowerCase();
  return (
    msg.includes("does not exist") ||
    msg.includes("could not find the table") ||
    msg.includes("schema cache")
  );
}

function sanitizeMultilineText(input: unknown, maxLength = 8000): string {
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

function sanitizeResourceUrl(input: unknown): { ok: true; url: string } | { ok: false; error: string } {
  if (input === undefined || input === null) return { ok: true, url: "" };
  const raw = String(input).trim();
  if (!raw) return { ok: true, url: "" };
  if (raw.startsWith("/api/materials/file/") || raw.startsWith("/uploads/") || raw.startsWith("/meetings/")) {
    if (raw.includes("..") || raw.includes("\\") || raw.startsWith("//")) {
      return { ok: false, error: "Path internal berkas tidak valid." };
    }
    return { ok: true, url: raw.slice(0, 2048) };
  }
  const checked = validateSafeUrl(raw);
  if (!checked.ok || !checked.data) {
    return { ok: false, error: checked.error || "Format URL lampiran tidak valid." };
  }
  return { ok: true, url: checked.data };
}

function mapMaterialTypeToResourceCategory(contentType: string): HistoryResourceCategory {
  const lower = contentType.toLowerCase();
  if (lower.includes("video")) return "video";
  if (lower.includes("pdf")) return "pdf";
  if (lower.includes("slide")) return "slide";
  if (lower.includes("praktik")) return "praktik";
  if (lower.includes("text")) return "text";
  return "modul_kerja";
}

function parseJsonArray<T>(raw: string | undefined | null): T[] {
  if (!raw || typeof raw !== "string") return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function mapRowToRecord(
  row: HistoryDbRow,
  actor: UserAccount,
  moduleMap: Map<number, ModuleItem>
): ModuleTrainingHistoryRecord {
  const mod = moduleMap.get(Number(row.module_id));
  const editable = mod ? canMutateModuleHistory(actor, mod) : actor.role === "kepala_admin";
  return {
    id: Number(row.id),
    moduleId: Number(row.module_id),
    moduleCode: mod?.moduleCode,
    moduleTitle: mod?.moduleTitle,
    sessionTitle: row.session_title,
    trainingDate: row.training_date,
    scheduleId: row.schedule_id !== null && row.schedule_id !== undefined ? Number(row.schedule_id) : null,
    batchCode: row.batch_code || null,
    instructorName: row.instructor_name || "",
    summaryNotes: row.summary_notes || "",
    meetings: parseJsonArray<HistoryMeetingSnapshot>(row.meeting_items_json),
    quizzes: parseJsonArray<HistoryQuizSnapshot>(row.quiz_items_json),
    resources: parseJsonArray<HistoryResourceSnapshot>(row.resource_items_json),
    participantCount: Math.max(0, Number(row.participant_count || 0)),
    createdBy: row.created_by,
    createdByName: row.created_by_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    canEdit: editable,
    canDelete: editable,
  };
}

async function readFallbackMetaRows(): Promise<HistoryDbRow[]> {
  const metaRow = await supabaseSelectSingle<{ meta_value?: string }>("system_meta", {
    select: "meta_value",
    filters: [["meta_key", `eq.${HISTORY_FALLBACK_META_KEY}`]],
  });
  return parseJsonArray<HistoryDbRow>(metaRow?.meta_value);
}

async function writeFallbackMetaRows(rows: HistoryDbRow[]): Promise<void> {
  await supabaseUpsert(
    "system_meta",
    [
      {
        meta_key: HISTORY_FALLBACK_META_KEY,
        meta_value: JSON.stringify(rows),
        updated_at: formatDateTimeNow(),
      },
    ],
    "meta_key"
  );
}

async function loadAllHistoryRows(): Promise<{
  storage: "table" | "system_meta";
  rows: HistoryDbRow[];
}> {
  try {
    const tableRows = await supabaseSelectAll<HistoryDbRow>("module_training_histories", {
      order: "training_date.desc,id.desc",
    });
    // Also merge any fallback rows stored before table creation
    const metaRows = await readFallbackMetaRows().catch(() => []);
    if (metaRows.length > 0) {
      const seenIds = new Set(tableRows.map((r) => Number(r.id)));
      const merged = [...tableRows];
      for (const mr of metaRows) {
        if (!seenIds.has(Number(mr.id))) {
          merged.push(mr);
        }
      }
      merged.sort(
        (a, b) =>
          b.training_date.localeCompare(a.training_date) || Number(b.id) - Number(a.id)
      );
      return { storage: "table", rows: merged };
    }
    return { storage: "table", rows: tableRows };
  } catch (err) {
    if (isMissingHistoryTableError(err)) {
      const metaRows = await readFallbackMetaRows();
      metaRows.sort(
        (a, b) =>
          b.training_date.localeCompare(a.training_date) || Number(b.id) - Number(a.id)
      );
      return { storage: "system_meta", rows: metaRows };
    }
    throw err;
  }
}

function normalizeTrainingDate(raw: unknown): string | null {
  if (raw === undefined || raw === null || String(raw).trim() === "") {
    return formatDateTimeNow().slice(0, 10);
  }
  const s = String(raw).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const parsed = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return null;
  return s;
}

function normalizeMeetingSnapshots(raw: unknown): {
  ok: true;
  items: HistoryMeetingSnapshot[];
} | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, items: [] };
  if (!Array.isArray(raw)) {
    return { ok: false, error: "Format daftar Kelas Online tidak valid." };
  }
  if (raw.length > 20) {
    return { ok: false, error: "Maksimal 20 Kelas Online dalam 1 catatan history." };
  }
  const seen = new Set<string>();
  const clean: HistoryMeetingSnapshot[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i] as Record<string, unknown> | null;
    if (!item || typeof item !== "object") {
      return { ok: false, error: `Data Kelas Online ke-${i + 1} tidak valid.` };
    }
    const roomCode = sanitizePlainText(item.roomCode, 32).toUpperCase();
    const roomName = sanitizePlainText(item.roomName, 200);
    if (!roomCode || !roomName) {
      return { ok: false, error: `Kode & nama Kelas Online ke-${i + 1} wajib diisi.` };
    }
    if (seen.has(roomCode)) continue;
    seen.add(roomCode);

    const statusRaw = String(item.roomStatus || "ended");
    const roomStatus =
      statusRaw === "active" || statusRaw === "scheduled" || statusRaw === "ended"
        ? statusRaw
        : "ended";
    const participantNames = Array.isArray(item.participantNames)
      ? item.participantNames
          .map((n) => sanitizePlainText(n, 80))
          .filter(Boolean)
          .slice(0, 30)
      : [];

    clean.push({
      roomCode,
      roomName,
      roomStatus,
      hostName: sanitizePlainText(item.hostName, 160) || "Host",
      startedAt: item.startedAt ? sanitizePlainText(item.startedAt, 40) : null,
      endedAt: item.endedAt ? sanitizePlainText(item.endedAt, 40) : null,
      joinedParticipantCount: Math.max(
        participantNames.length,
        Math.floor(Number(item.joinedParticipantCount || 0) || 0)
      ),
      participantNames,
      messageCount: Math.max(0, Math.floor(Number(item.messageCount || 0) || 0)),
    });
  }
  return { ok: true, items: clean };
}

function normalizeQuizSnapshots(raw: unknown): {
  ok: true;
  items: HistoryQuizSnapshot[];
} | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, items: [] };
  if (!Array.isArray(raw)) {
    return { ok: false, error: "Format daftar Quiz tidak valid." };
  }
  if (raw.length > 30) {
    return { ok: false, error: "Maksimal 30 Quiz dalam 1 catatan history." };
  }
  const seen = new Set<string>();
  const clean: HistoryQuizSnapshot[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i] as Record<string, unknown> | null;
    if (!item || typeof item !== "object") {
      return { ok: false, error: `Data Quiz ke-${i + 1} tidak valid.` };
    }
    const quizPackageId = sanitizePlainText(item.quizPackageId, 80);
    const title = sanitizePlainText(item.title, 200);
    if (!quizPackageId || !title) {
      return { ok: false, error: `ID & judul Quiz ke-${i + 1} wajib diisi.` };
    }
    if (seen.has(quizPackageId)) continue;
    seen.add(quizPackageId);

    const catRaw = String(item.category || "Pilihan Ganda") as QuizCategory;
    const category: QuizCategory = ALLOWED_QUIZ_CATEGORIES.has(catRaw)
      ? catRaw
      : "Pilihan Ganda";
    const avgRaw = item.averageScore;
    const avg =
      avgRaw !== null && avgRaw !== undefined && Number.isFinite(Number(avgRaw))
        ? Math.min(100, Math.max(0, Math.round(Number(avgRaw) * 10) / 10))
        : null;

    clean.push({
      quizPackageId,
      title,
      category,
      passingGrade: Math.min(100, Math.max(0, Number(item.passingGrade ?? 75) || 75)),
      submissionCount: Math.max(0, Math.floor(Number(item.submissionCount || 0) || 0)),
      uniqueParticipantCount: Math.max(0, Math.floor(Number(item.uniqueParticipantCount || 0) || 0)),
      averageScore: avg,
    });
  }
  return { ok: true, items: clean };
}

function normalizeResourceSnapshots(raw: unknown): {
  ok: true;
  items: HistoryResourceSnapshot[];
} | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, items: [] };
  if (!Array.isArray(raw)) {
    return { ok: false, error: "Format daftar bahan ajar tidak valid." };
  }
  if (raw.length > 40) {
    return { ok: false, error: "Maksimal 40 Video/PDF/Tutorial dalam 1 catatan history." };
  }
  const seenIds = new Set<string>();
  const clean: HistoryResourceSnapshot[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i] as Record<string, unknown> | null;
    if (!item || typeof item !== "object") {
      return { ok: false, error: `Data bahan ajar ke-${i + 1} tidak valid.` };
    }
    const rawId = sanitizePlainText(item.id, 96) || `hist-res-${i + 1}`;
    const id = seenIds.has(rawId) ? `${rawId}-${i + 1}` : rawId;
    seenIds.add(id);

    const sourceTypeRaw = String(item.sourceType || "custom");
    const sourceType: "library" | "material" | "custom" =
      sourceTypeRaw === "library" || sourceTypeRaw === "material"
        ? sourceTypeRaw
        : "custom";

    const catRaw = String(item.category || "tutorial").toLowerCase() as HistoryResourceCategory;
    const category: HistoryResourceCategory = ALLOWED_RESOURCE_CATEGORIES.has(catRaw)
      ? catRaw
      : "tutorial";

    const title = sanitizePlainText(item.title, 200);
    if (!title) {
      return { ok: false, error: `Judul Video/PDF/Tutorial ke-${i + 1} wajib diisi.` };
    }

    const urlCheck = sanitizeResourceUrl(item.contentUrl);
    if (!urlCheck.ok) {
      return { ok: false, error: `Bahan ajar "${title}": ${urlCheck.error}` };
    }
    const contentBody = sanitizeMultilineText(item.contentBody, 15_000);
    if (!urlCheck.url && !contentBody && sourceType === "custom") {
      return {
        ok: false,
        error: `Lampiran "${title}": isi minimal URL/file atau ringkasan konten.`,
      };
    }

    const libId =
      item.libraryItemId !== null && item.libraryItemId !== undefined && Number(item.libraryItemId) > 0
        ? Number(item.libraryItemId)
        : null;
    const matId =
      item.materialId !== null && item.materialId !== undefined && Number(item.materialId) > 0
        ? Number(item.materialId)
        : null;

    clean.push({
      id,
      sourceType,
      libraryItemId: libId,
      resourceId: item.resourceId ? sanitizePlainText(item.resourceId, 80) : null,
      materialId: matId,
      category,
      title,
      parentTitle: item.parentTitle ? sanitizePlainText(item.parentTitle, 200) : undefined,
      division: item.division ? sanitizePlainText(item.division, 120) : undefined,
      contentUrl: urlCheck.url,
      fileName: urlCheck.url && item.fileName ? sanitizePlainText(item.fileName, 200) || null : null,
      contentBody,
      usageCount: Math.max(0, Math.floor(Number(item.usageCount || 0) || 0)),
    });
  }
  return { ok: true, items: clean };
}

async function buildModuleHistorySources(
  actor: UserAccount,
  snapshot: LMSStoreSnapshot
): Promise<ModuleHistorySourcesPayload> {
  const [rawRooms, libRows] = await Promise.all([
    supabaseSelectLimited<{
      id: string;
      room_name: string;
      room_description: string;
      room_code: string;
      created_by: string;
      host_user_id: string;
      room_status: "scheduled" | "active" | "ended";
      room_visibility: "public" | "private";
      allowed_user_ids_json: string;
      scheduled_for: string | null;
      created_at: string;
      started_at: string | null;
      ended_at: string | null;
    }>("virtual_rooms", {
      order: "created_at.desc",
      limit: 150,
    }),
    supabaseSelectAll<{
      id: number;
      title: string;
      category: string;
      division: string;
      restricted_to_division: number;
      content_url: string;
      file_name: string | null;
      content_body: string;
      view_count: number;
      updated_at: string;
    }>("library_items", {
      order: "is_pinned.desc,updated_at.desc,id.desc",
    }),
  ]);

  const userNameMap = new Map(snapshot.users.map((u) => [u.id, u.fullName]));

  let visibleRooms = rawRooms;
  const roomIds = rawRooms.map((r) => r.id);
  const participantsByRoom = new Map<
    string,
    Array<{ userId: string; displayName: string; status: string; joinedAt: string | null }>
  >();
  const msgCountByRoom = new Map<string, number>();

  if (roomIds.length > 0) {
    const [partRows, msgRows] = await Promise.all([
      supabaseSelectAll<{
        room_id: string;
        user_id: string;
        display_name: string;
        participant_status: string;
        joined_at: string | null;
      }>("virtual_room_participants", {
        select: "room_id,user_id,display_name,participant_status,joined_at",
        filters: [["room_id", formatPostgrestInList(roomIds)]],
      }),
      supabaseSelectAll<{ room_id: string }>("virtual_room_messages", {
        select: "room_id",
        filters: [["room_id", formatPostgrestInList(roomIds)]],
      }),
    ]);

    for (const p of partRows) {
      const list = participantsByRoom.get(p.room_id) || [];
      list.push({
        userId: p.user_id,
        displayName: p.display_name,
        status: p.participant_status,
        joinedAt: p.joined_at,
      });
      participantsByRoom.set(p.room_id, list);
    }
    for (const m of msgRows) {
      msgCountByRoom.set(m.room_id, (msgCountByRoom.get(m.room_id) || 0) + 1);
    }

    if (actor.role !== "kepala_admin") {
      visibleRooms = rawRooms.filter((r) => {
        if (r.room_visibility === "public") return true;
        if (r.created_by === actor.id || r.host_user_id === actor.id) return true;
        const allowedIds = parseJsonArray<string>(r.allowed_user_ids_json);
        if (allowedIds.includes(actor.id)) return true;
        const parts = participantsByRoom.get(r.id) || [];
        return parts.some((p) => p.userId === actor.id && p.status !== "rejected");
      });
    }
  }

  const statusOrder: Record<string, number> = { ended: 0, active: 1, scheduled: 2 };
  const meetings: HistoryMeetingSourceItem[] = [...visibleRooms]
    .sort((a, b) => {
      const sa = statusOrder[a.room_status] ?? 3;
      const sb = statusOrder[b.room_status] ?? 3;
      if (sa !== sb) return sa - sb;
      return (b.ended_at || b.created_at).localeCompare(a.ended_at || a.created_at);
    })
    .map((r) => {
      const parts = participantsByRoom.get(r.id) || [];
      const joined = parts.filter(
        (p) =>
          Boolean(p.joinedAt) ||
          p.status === "joined" ||
          p.status === "left" ||
          p.status === "admitted"
      );
      const uniqueNames = Array.from(
        new Set(joined.map((p) => p.displayName.trim()).filter(Boolean))
      ).slice(0, 25);

      return {
        id: r.id,
        roomCode: r.room_code,
        roomName: r.room_name,
        roomDescription: r.room_description || "",
        roomStatus: r.room_status,
        hostName: userNameMap.get(r.host_user_id) || r.host_user_id,
        startedAt: r.started_at,
        endedAt: r.ended_at,
        createdAt: r.created_at,
        joinedParticipantCount: uniqueNames.length || joined.length,
        participantNames: uniqueNames,
        messageCount: msgCountByRoom.get(r.id) || 0,
      };
    });

  // Quizzes + Submission stats
  const quizzes: HistoryQuizSourceItem[] = snapshot.quizPackages.map((pkg) => {
    const subs = snapshot.assessmentSubmissions.filter(
      (s) => s.quizPackageId === pkg.id
    );
    const uniqueParticipants = new Set(
      subs.map((s) => (s.enrollmentId ? `e:${s.enrollmentId}` : `n:${s.participantName}`))
    );
    const avgScore =
      subs.length > 0
        ? Math.round(
            (subs.reduce((sum, s) => sum + Number(s.score || 0), 0) / subs.length) * 10
          ) / 10
        : null;

    return {
      quizPackageId: pkg.id,
      title: pkg.title,
      category: pkg.category,
      passingGrade: pkg.passingGrade,
      linkedModuleIds: pkg.linkedModuleIds || [],
      submissionCount: subs.length,
      uniqueParticipantCount: uniqueParticipants.size,
      averageScore: avgScore,
      isUsed: subs.length > 0,
    };
  });

  // Materials + completion stats
  const modMap = new Map(snapshot.modules.map((m) => [m.id, m]));
  const completedCountByMaterial = new Map<number, number>();
  for (const enr of snapshot.enrollments) {
    for (const mid of enr.completedMaterialIds || []) {
      completedCountByMaterial.set(mid, (completedCountByMaterial.get(mid) || 0) + 1);
    }
  }
  const materials: HistoryMaterialSourceItem[] = snapshot.materials
    .filter((m) => m.contentType !== "Quiz" && m.contentType !== "Exam" && m.contentType !== "Virtual Meeting" && m.contentType !== "Kelas Online")
    .map((m) => {
      const mod = modMap.get(m.moduleId);
      const count = completedCountByMaterial.get(m.id) || 0;
      return {
        id: `mat-${m.id}`,
        materialId: m.id,
        moduleId: m.moduleId,
        moduleCode: mod?.moduleCode || `MOD-${m.moduleId}`,
        moduleTitle: mod?.moduleTitle || "",
        title: m.materialTitle,
        contentType: m.contentType,
        category: mapMaterialTypeToResourceCategory(m.contentType),
        contentUrl: m.contentUrl || "",
        contentBody: m.contentBody || "",
        completedByCount: count,
        isUsed: count > 0,
      };
    });

  // Pustaka Kerja unpacked into selectable Video/PDF/Modul Kerja/Tutorial resources
  const libraryResources: HistoryLibrarySourceItem[] = [];
  for (const row of libRows) {
    const parsedResources = parseLibraryRowResources(row);
    const fallbackCat = isLibraryCategory(row.category) ? row.category : "tutorial";
    if (parsedResources.length === 0) {
      libraryResources.push({
        id: `lib-${row.id}-main`,
        libraryItemId: Number(row.id),
        resourceId: "main",
        parentTitle: row.title,
        division: row.division || "Semua Divisi",
        title: row.title,
        category: fallbackCat,
        contentUrl: row.content_url || "",
        fileName: row.file_name || null,
        contentBody: "",
        viewCount: Number(row.view_count || 0),
        isUsed: Number(row.view_count || 0) > 0,
        updatedAt: row.updated_at,
      });
      continue;
    }
    for (const resItem of parsedResources) {
      libraryResources.push({
        id: `lib-${row.id}-${resItem.id}`,
        libraryItemId: Number(row.id),
        resourceId: resItem.id,
        parentTitle: row.title,
        division: row.division || "Semua Divisi",
        title: resItem.title,
        category: resItem.category,
        contentUrl: resItem.contentUrl || "",
        fileName: resItem.fileName || null,
        contentBody: resItem.contentBody || "",
        viewCount: Number(row.view_count || 0),
        isUsed: Number(row.view_count || 0) > 0,
        updatedAt: row.updated_at,
      });
    }
  }

  const schedules: HistoryScheduleSourceItem[] = snapshot.schedules.map((s) => ({
    id: s.id,
    moduleId: s.moduleId,
    batchCode: s.batchCode,
    startDate: s.startDate,
    endDate: s.endDate,
    method: s.method,
    participantCount: (s.participantEnrollmentIds || []).length,
    scheduleStatus: s.scheduleStatus,
  }));

  return {
    meetings,
    quizzes,
    materials,
    libraryResources,
    schedules,
  };
}

export async function listModuleTrainingHistories(
  actor: UserAccount,
  options?: { moduleId?: number | null; includeSources?: boolean }
): Promise<
  ModuleHistoryServiceResult<{
    histories: ModuleTrainingHistoryRecord[];
    sources?: ModuleHistorySourcesPayload;
    storageBackend: "table" | "system_meta";
  }>
> {
  if (!canReadModuleHistory(actor)) {
    return {
      ok: false,
      status: 403,
      error: "Anda tidak memiliki izin mengakses History Pelatihan Modul.",
    };
  }

  const [snapshot, loaded] = await Promise.all([
    readFullSnapshotFromDb(),
    loadAllHistoryRows(),
  ]);
  const moduleMap = new Map(snapshot.modules.map((m) => [m.id, m]));

  const filterModId =
    options?.moduleId && Number.isInteger(options.moduleId) && options.moduleId > 0
      ? options.moduleId
      : null;

  const histories = loaded.rows
    .filter((row) => moduleMap.has(Number(row.module_id)))
    .filter((row) => (filterModId ? Number(row.module_id) === filterModId : true))
    .map((row) => mapRowToRecord(row, actor, moduleMap));

  if (options?.includeSources) {
    const sources = await buildModuleHistorySources(actor, snapshot);
    return {
      ok: true,
      histories,
      sources,
      storageBackend: loaded.storage,
    };
  }

  return {
    ok: true,
    histories,
    storageBackend: loaded.storage,
  };
}

export async function createModuleTrainingHistory(
  actor: UserAccount,
  input: ModuleHistoryInput
): Promise<
  ModuleHistoryServiceResult<{
    history: ModuleTrainingHistoryRecord;
    storageBackend: "table" | "system_meta";
  }>
> {
  if (!hasPermission(actor.role, "manage_module")) {
    return {
      ok: false,
      status: 403,
      error: "Hanya Kepala Admin atau Trainer yang dapat menambahkan History Pelatihan Modul.",
    };
  }

  const moduleId = Number(input.moduleId);
  if (!Number.isInteger(moduleId) || moduleId <= 0) {
    return { ok: false, status: 400, error: "Pilih modul tujuan yang valid." };
  }

  const sessionTitle = sanitizePlainText(input.sessionTitle, 180);
  if (sessionTitle.length < 3) {
    return { ok: false, status: 400, error: "Judul sesi history pelatihan minimal 3 karakter." };
  }

  const trainingDate = normalizeTrainingDate(input.trainingDate);
  if (!trainingDate) {
    return { ok: false, status: 400, error: "Format tanggal pelatihan harus YYYY-MM-DD." };
  }

  const meetCheck = normalizeMeetingSnapshots(input.meetings);
  if (!meetCheck.ok) return { ok: false, status: 400, error: meetCheck.error };

  const quizCheck = normalizeQuizSnapshots(input.quizzes);
  if (!quizCheck.ok) return { ok: false, status: 400, error: quizCheck.error };

  const resCheck = normalizeResourceSnapshots(input.resources);
  if (!resCheck.ok) return { ok: false, status: 400, error: resCheck.error };

  const summaryNotes = sanitizeMultilineText(input.summaryNotes, 8000);
  if (
    meetCheck.items.length === 0 &&
    quizCheck.items.length === 0 &&
    resCheck.items.length === 0 &&
    summaryNotes.length < 5
  ) {
    return {
      ok: false,
      status: 400,
      error:
        "Pilih minimal 1 Kelas Online selesai, Quiz, atau Video/PDF/Tutorial (atau isi ringkasan minimal 5 karakter).",
    };
  }

  const snapshot = await readFullSnapshotFromDb();
  const moduleMap = new Map(snapshot.modules.map((m) => [m.id, m]));
  const mod = moduleMap.get(moduleId);
  if (!mod) {
    return { ok: false, status: 404, error: "Modul tujuan tidak ditemukan." };
  }
  if (!canMutateModuleHistory(actor, mod)) {
    return {
      ok: false,
      status: 403,
      error: "Anda hanya dapat menambahkan history pada modul yang Anda kelola.",
    };
  }

  const scheduleIdNum =
    input.scheduleId !== undefined && input.scheduleId !== null && input.scheduleId !== ""
      ? Number(input.scheduleId)
      : null;
  const linkedSchedule =
    scheduleIdNum && Number.isInteger(scheduleIdNum)
      ? snapshot.schedules.find((s) => s.id === scheduleIdNum) || null
      : null;

  const batchCode = linkedSchedule
    ? linkedSchedule.batchCode
    : input.batchCode
      ? sanitizePlainText(input.batchCode, 64) || null
      : null;

  const instructorName =
    sanitizePlainText(input.instructorName, 160) || actor.fullName || actor.email;

  const inferredParticipants = Math.max(
    0,
    ...meetCheck.items.map((m) => m.joinedParticipantCount),
    ...quizCheck.items.map((q) => q.uniqueParticipantCount),
    linkedSchedule ? (linkedSchedule.participantEnrollmentIds || []).length : 0
  );
  const participantCountRaw = Number(input.participantCount);
  const participantCount =
    Number.isFinite(participantCountRaw) && participantCountRaw > 0
      ? Math.min(5000, Math.floor(participantCountRaw))
      : inferredParticipants;

  const now = formatDateTimeNow();

  return withDbTransaction(async () => {
    let storageBackend: "table" | "system_meta" = "table";
    let savedRow: HistoryDbRow | null = null;

    try {
      const latest = await supabaseSelectLimited<{ id: number }>("module_training_histories", {
        select: "id",
        order: "id.desc",
        limit: 1,
      });
      const metaRows = await readFallbackMetaRows().catch(() => []);
      const maxMetaId = metaRows.reduce((mx, r) => Math.max(mx, Number(r.id || 0)), 0);
      const nextId = Math.max(Number(latest[0]?.id || 0), maxMetaId) + 1;

      const payload: HistoryDbRow = {
        id: nextId,
        module_id: moduleId,
        session_title: sessionTitle,
        training_date: trainingDate,
        schedule_id: linkedSchedule ? linkedSchedule.id : null,
        batch_code: batchCode,
        instructor_name: instructorName,
        summary_notes: summaryNotes,
        meeting_items_json: JSON.stringify(meetCheck.items),
        quiz_items_json: JSON.stringify(quizCheck.items),
        resource_items_json: JSON.stringify(resCheck.items),
        participant_count: participantCount,
        created_by: actor.id,
        created_by_name: actor.fullName || actor.email,
        created_at: now,
        updated_at: now,
      };
      const inserted = await supabaseInsert<HistoryDbRow>("module_training_histories", [
        payload,
      ]);
      savedRow = inserted[0] || payload;
    } catch (err) {
      if (!isMissingHistoryTableError(err)) throw err;
      storageBackend = "system_meta";
      const prevRows = await readFallbackMetaRows();
      const nextId = prevRows.reduce((mx, r) => Math.max(mx, Number(r.id || 0)), 0) + 1;
      savedRow = {
        id: nextId,
        module_id: moduleId,
        session_title: sessionTitle,
        training_date: trainingDate,
        schedule_id: linkedSchedule ? linkedSchedule.id : null,
        batch_code: batchCode,
        instructor_name: instructorName,
        summary_notes: summaryNotes,
        meeting_items_json: JSON.stringify(meetCheck.items),
        quiz_items_json: JSON.stringify(quizCheck.items),
        resource_items_json: JSON.stringify(resCheck.items),
        participant_count: participantCount,
        created_by: actor.id,
        created_by_name: actor.fullName || actor.email,
        created_at: now,
        updated_at: now,
      };
      await writeFallbackMetaRows([savedRow, ...prevRows]);
    }

    try {
      await appendSingleAuditEntryInDb({
        id: Date.now(),
        userId: actor.id,
        userName: actor.fullName || actor.email,
        userRole: actor.role,
        actionType: "CREATE_MODULE_HISTORY",
        targetTable: "module_training_histories",
        entityId: String(savedRow.id),
        oldValues: "{}",
        newValues: JSON.stringify({
          moduleId,
          moduleCode: mod.moduleCode,
          sessionTitle,
          meetings: meetCheck.items.length,
          quizzes: quizCheck.items.length,
          resources: resCheck.items.length,
        }),
        createdAt: now,
      });
    } catch {
      // non-fatal audit warning
    }

    return {
      ok: true,
      history: mapRowToRecord(savedRow, actor, moduleMap),
      storageBackend,
    };
  });
}

export async function updateModuleTrainingHistory(
  actor: UserAccount,
  id: number,
  input: ModuleHistoryInput
): Promise<
  ModuleHistoryServiceResult<{
    history: ModuleTrainingHistoryRecord;
    storageBackend: "table" | "system_meta";
  }>
> {
  if (!Number.isInteger(id) || id <= 0) {
    return { ok: false, status: 400, error: "ID history pelatihan tidak valid." };
  }
  if (!hasPermission(actor.role, "manage_module")) {
    return {
      ok: false,
      status: 403,
      error: "Anda tidak memiliki izin mengubah History Pelatihan Modul.",
    };
  }

  return withDbTransaction(async () => {
    const [snapshot, loaded] = await Promise.all([
      readFullSnapshotFromDb(),
      loadAllHistoryRows(),
    ]);
    const moduleMap = new Map(snapshot.modules.map((m) => [m.id, m]));
    const existing = loaded.rows.find((r) => Number(r.id) === id);
    if (!existing) {
      return { ok: false, status: 404, error: "Catatan history pelatihan tidak ditemukan." };
    }

    const nextModuleId =
      input.moduleId !== undefined ? Number(input.moduleId) : Number(existing.module_id);
    const mod = moduleMap.get(nextModuleId);
    if (!mod) {
      return { ok: false, status: 404, error: "Modul tujuan tidak ditemukan." };
    }
    const existingMod = moduleMap.get(Number(existing.module_id));
    if (
      !canMutateModuleHistory(actor, mod) ||
      (existingMod && !canMutateModuleHistory(actor, existingMod))
    ) {
      return {
        ok: false,
        status: 403,
        error: "Anda tidak memiliki hak mengubah history pada modul ini.",
      };
    }

    const sessionTitle =
      input.sessionTitle !== undefined
        ? sanitizePlainText(input.sessionTitle, 180)
        : existing.session_title;
    if (sessionTitle.length < 3) {
      return { ok: false, status: 400, error: "Judul sesi history pelatihan minimal 3 karakter." };
    }

    const trainingDate =
      input.trainingDate !== undefined
        ? normalizeTrainingDate(input.trainingDate)
        : existing.training_date;
    if (!trainingDate) {
      return { ok: false, status: 400, error: "Format tanggal pelatihan harus YYYY-MM-DD." };
    }

    const meetCheck =
      input.meetings !== undefined
        ? normalizeMeetingSnapshots(input.meetings)
        : { ok: true as const, items: parseJsonArray<HistoryMeetingSnapshot>(existing.meeting_items_json) };
    if (!meetCheck.ok) return { ok: false, status: 400, error: meetCheck.error };

    const quizCheck =
      input.quizzes !== undefined
        ? normalizeQuizSnapshots(input.quizzes)
        : { ok: true as const, items: parseJsonArray<HistoryQuizSnapshot>(existing.quiz_items_json) };
    if (!quizCheck.ok) return { ok: false, status: 400, error: quizCheck.error };

    const resCheck =
      input.resources !== undefined
        ? normalizeResourceSnapshots(input.resources)
        : { ok: true as const, items: parseJsonArray<HistoryResourceSnapshot>(existing.resource_items_json) };
    if (!resCheck.ok) return { ok: false, status: 400, error: resCheck.error };

    const summaryNotes =
      input.summaryNotes !== undefined
        ? sanitizeMultilineText(input.summaryNotes, 8000)
        : existing.summary_notes;

    if (
      meetCheck.items.length === 0 &&
      quizCheck.items.length === 0 &&
      resCheck.items.length === 0 &&
      summaryNotes.length < 5
    ) {
      return {
        ok: false,
        status: 400,
        error: "History pelatihan tidak boleh kosong seluruhnya.",
      };
    }

    const scheduleIdNum =
      input.scheduleId !== undefined
        ? input.scheduleId
          ? Number(input.scheduleId)
          : null
        : existing.schedule_id;
    const linkedSchedule =
      scheduleIdNum && Number.isInteger(scheduleIdNum)
        ? snapshot.schedules.find((s) => s.id === scheduleIdNum) || null
        : null;
    const batchCode =
      input.scheduleId !== undefined
        ? linkedSchedule
          ? linkedSchedule.batchCode
          : input.batchCode
            ? sanitizePlainText(input.batchCode, 64) || null
            : null
        : input.batchCode !== undefined
          ? sanitizePlainText(input.batchCode, 64) || null
          : existing.batch_code;

    const instructorName =
      input.instructorName !== undefined
        ? sanitizePlainText(input.instructorName, 160) || actor.fullName || actor.email
        : existing.instructor_name;

    const participantCount =
      input.participantCount !== undefined
        ? Math.min(5000, Math.max(0, Math.floor(Number(input.participantCount || 0) || 0)))
        : existing.participant_count;

    const now = formatDateTimeNow();
    const updatedRow: HistoryDbRow = {
      ...existing,
      module_id: nextModuleId,
      session_title: sessionTitle,
      training_date: trainingDate,
      schedule_id: linkedSchedule ? linkedSchedule.id : null,
      batch_code: batchCode,
      instructor_name: instructorName,
      summary_notes: summaryNotes,
      meeting_items_json: JSON.stringify(meetCheck.items),
      quiz_items_json: JSON.stringify(quizCheck.items),
      resource_items_json: JSON.stringify(resCheck.items),
      participant_count: participantCount,
      updated_at: now,
    };

    let storageBackend = loaded.storage;
    if (storageBackend === "table") {
      try {
        const res = await supabaseUpdate<HistoryDbRow>(
          "module_training_histories",
          [["id", `eq.${id}`]],
          {
            module_id: updatedRow.module_id,
            session_title: updatedRow.session_title,
            training_date: updatedRow.training_date,
            schedule_id: updatedRow.schedule_id,
            batch_code: updatedRow.batch_code,
            instructor_name: updatedRow.instructor_name,
            summary_notes: updatedRow.summary_notes,
            meeting_items_json: updatedRow.meeting_items_json,
            quiz_items_json: updatedRow.quiz_items_json,
            resource_items_json: updatedRow.resource_items_json,
            participant_count: updatedRow.participant_count,
            updated_at: updatedRow.updated_at,
          },
          { returnRepresentation: true }
        );
        if (res.length === 0) {
          // Row resided in system_meta before table existed
          const metaRows = await readFallbackMetaRows();
          if (metaRows.some((r) => Number(r.id) === id)) {
            await writeFallbackMetaRows(
              metaRows.map((r) => (Number(r.id) === id ? updatedRow : r))
            );
          }
        }
      } catch (err) {
        if (!isMissingHistoryTableError(err)) throw err;
        storageBackend = "system_meta";
      }
    }

    if (storageBackend === "system_meta") {
      const metaRows = await readFallbackMetaRows();
      await writeFallbackMetaRows(
        metaRows.map((r) => (Number(r.id) === id ? updatedRow : r))
      );
    }

    try {
      await appendSingleAuditEntryInDb({
        id: Date.now(),
        userId: actor.id,
        userName: actor.fullName || actor.email,
        userRole: actor.role,
        actionType: "UPDATE_MODULE_HISTORY",
        targetTable: "module_training_histories",
        entityId: String(id),
        oldValues: JSON.stringify({ sessionTitle: existing.session_title }),
        newValues: JSON.stringify({ sessionTitle: updatedRow.session_title }),
        createdAt: now,
      });
    } catch {
      // non-fatal
    }

    return {
      ok: true,
      history: mapRowToRecord(updatedRow, actor, moduleMap),
      storageBackend,
    };
  });
}

export async function deleteModuleTrainingHistory(
  actor: UserAccount,
  id: number
): Promise<ModuleHistoryServiceResult<{ deletedId: number }>> {
  if (!Number.isInteger(id) || id <= 0) {
    return { ok: false, status: 400, error: "ID history pelatihan tidak valid." };
  }
  if (!hasPermission(actor.role, "manage_module")) {
    return {
      ok: false,
      status: 403,
      error: "Anda tidak memiliki izin menghapus History Pelatihan Modul.",
    };
  }

  return withDbTransaction(async () => {
    const [snapshot, loaded] = await Promise.all([
      readFullSnapshotFromDb(),
      loadAllHistoryRows(),
    ]);
    const moduleMap = new Map(snapshot.modules.map((m) => [m.id, m]));
    const existing = loaded.rows.find((r) => Number(r.id) === id);
    if (!existing) {
      return { ok: false, status: 404, error: "Catatan history pelatihan tidak ditemukan." };
    }

    const mod = moduleMap.get(Number(existing.module_id));
    if (mod && !canMutateModuleHistory(actor, mod)) {
      return {
        ok: false,
        status: 403,
        error: "Anda hanya dapat menghapus history pada modul yang Anda kelola.",
      };
    }

    if (loaded.storage === "table") {
      try {
        await supabaseDelete("module_training_histories", [["id", `eq.${id}`]]);
      } catch (err) {
        if (!isMissingHistoryTableError(err)) throw err;
      }
    }

    const metaRows = await readFallbackMetaRows().catch(() => []);
    if (metaRows.some((r) => Number(r.id) === id)) {
      await writeFallbackMetaRows(metaRows.filter((r) => Number(r.id) !== id));
    }

    const now = formatDateTimeNow();
    try {
      await appendSingleAuditEntryInDb({
        id: Date.now(),
        userId: actor.id,
        userName: actor.fullName || actor.email,
        userRole: actor.role,
        actionType: "DELETE_MODULE_HISTORY",
        targetTable: "module_training_histories",
        entityId: String(id),
        oldValues: JSON.stringify({
          moduleId: existing.module_id,
          sessionTitle: existing.session_title,
        }),
        newValues: "{}",
        createdAt: now,
      });
    } catch {
      // non-fatal
    }

    return { ok: true, deletedId: id };
  });
}
