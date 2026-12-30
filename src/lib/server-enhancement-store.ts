import type {
  ApprovalHistoryEntry,
  ApprovalStatus,
  AssessmentDistributionSnapshot,
  PersistentNotification,
  TrainerCertificationActivitySummary,
  TrainerCertificationRecord,
} from "./lms-types";
import { formatDateTimeNow } from "./lms-engine";
import { normalizeApprovalStatus } from "./lms-approval";
import {
  normalizeTrainerCertCategory,
  normalizeTrainerCertSignerName,
} from "./certificate-format";
import {
  supabaseDelete,
  supabaseInsert,
  SupabaseRequestError,
  supabaseRpc,
  supabaseSelectAll,
  supabaseSelectLimited,
  supabaseSelectSingle,
  supabaseUpdate,
  supabaseUpsert,
} from "./supabase-admin";

export interface LibraryApprovalMetaEntry {
  approvalStatus: ApprovalStatus;
  submittedBy?: string;
  verifiedBy?: string;
  verifiedAt?: string;
  rejectionReason?: string;
}

export interface KbDocumentRecord {
  id: string;
  sourceType: "system_guide" | "module" | "material" | "library" | "program" | "sop";
  sourceId: string;
  title: string;
  contentText: string;
  routeUrl?: string;
  moduleId?: number | null;
  department?: string | null;
  jobLevelId?: number | null;
  restrictedToDivision: boolean;
  allowedRoles: string[];
  approvalStatus: ApprovalStatus;
  contentHash: string;
  updatedAt: string;
}

export interface KbChunkRecord {
  id: string;
  documentId: string;
  chunkIndex: number;
  heading: string;
  chunkText: string;
  tokens: string[];
  embedding: number[];
  sourceType: KbDocumentRecord["sourceType"];
  moduleId?: number | null;
  department?: string | null;
  jobLevelId?: number | null;
  restrictedToDivision: boolean;
  allowedRoles: string[];
  approvalStatus: ApprovalStatus;
  routeUrl?: string;
}

export interface ChatSessionRecord {
  id: string;
  userId: string;
  userRole: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatSourceCitation {
  title: string;
  sourceType: string;
  snippet: string;
  routeUrl?: string;
}

export interface ChatCtaLink {
  label: string;
  href: string;
}

export interface ChatMessageRecord {
  id: string;
  sessionId: string;
  userId: string;
  role: "user" | "assistant";
  content: string;
  sources: ChatSourceCitation[];
  ctaLinks: ChatCtaLink[];
  grounded: boolean;
  createdAt: string;
}

const META_NOTIFICATIONS_KEY = "lms_notifications_v1";
const META_TRAINER_CERTS_KEY = "lms_trainer_certs_v1";
const META_LIBRARY_APPROVAL_KEY = "lms_library_approval_v1";
const META_KB_INDEX_KEY = "lms_kb_index_v1";
const META_CHAT_STORE_KEY = "lms_chat_history_v1";
const META_PERSONAL_TASKS_PREFIX = "lms_personal_tasks_v1_";

/**
 * Checks whether a Supabase REST error indicates a missing table or column
 * prior to applying 02_schema_enhancement_migration.sql.
 */
export function isMissingSchemaError(err: unknown): boolean {
  if (!(err instanceof SupabaseRequestError)) {
    const msg = err instanceof Error ? err.message.toLowerCase() : "";
    return (
      msg.includes("does not exist") ||
      msg.includes("could not find the table") ||
      msg.includes("could not find the") ||
      msg.includes("schema cache")
    );
  }
  const code = String(err.code || "");
  const msg = String(err.message || "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    code === "42703" ||
    code === "PGRST204" ||
    code === "PGRST202" ||
    msg.includes("does not exist") ||
    msg.includes("could not find the table") ||
    msg.includes("schema cache")
  );
}

async function readMetaJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const row = await supabaseSelectSingle<{ meta_value: string }>("system_meta", {
      select: "meta_value",
      filters: [["meta_key", `eq.${key}`]],
    });
    if (!row?.meta_value) return fallback;
    return JSON.parse(row.meta_value) as T;
  } catch {
    return fallback;
  }
}

async function writeMetaJson(key: string, value: unknown): Promise<void> {
  await supabaseUpsert(
    "system_meta",
    [
      {
        meta_key: key,
        meta_value: JSON.stringify(value),
        updated_at: new Date().toISOString(),
      },
    ],
    "meta_key"
  );
}

/* ---------------------------------------------------------------------------
 * 1. Atomic Serial Allocator
 * ------------------------------------------------------------------------- */
export async function getAtomicSerialValue(metaKey: string): Promise<number> {
  try {
    const existing = await supabaseSelectSingle<{ meta_value: string }>("system_meta", {
      select: "meta_value",
      filters: [["meta_key", `eq.${metaKey}`]],
    });
    const parsed = Number(String(existing?.meta_value || "0").replace(/[^0-9]/g, ""));
    return Number.isInteger(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export async function setAtomicSerialValue(
  metaKey: string,
  value: number
): Promise<void> {
  const safeVal = Math.max(0, Math.floor(Number(value) || 0));
  await supabaseUpsert(
    "system_meta",
    [
      {
        meta_key: metaKey,
        meta_value: String(safeVal),
        updated_at: formatDateTimeNow(),
      },
    ],
    "meta_key"
  );
}

export async function allocateAtomicSerial(
  metaKey: string,
  minStart = 1
): Promise<number> {
  try {
    const rpcVal = await supabaseRpc<number>("fn_allocate_next_serial", {
      p_meta_key: metaKey,
      p_min_start: minStart,
    });
    const parsed = Number(rpcVal);
    if (Number.isInteger(parsed) && parsed >= minStart) {
      return parsed;
    }
  } catch (err) {
    if (!isMissingSchemaError(err)) {
      console.warn("[SERIAL_RPC_WARN]", err);
    }
  }
  const current = await getAtomicSerialValue(metaKey);
  const next = Math.max(current + 1, minStart);
  await setAtomicSerialValue(metaKey, next);
  return next;
}

export async function allocateAtomicSerialRange(
  metaKey: string,
  count: number,
  minStart = 1
): Promise<number> {
  const safeCount = Math.max(1, Math.floor(count));
  const current = await getAtomicSerialValue(metaKey);
  const startSeq = Math.max(current + 1, minStart);
  const endSeq = startSeq + safeCount - 1;
  await setAtomicSerialValue(metaKey, endSeq);
  return startSeq;
}

/* ---------------------------------------------------------------------------
 * 2. Persistent Notifications
 * ------------------------------------------------------------------------- */
export async function listUserNotificationsFromStore(
  userId: string,
  limit = 50
): Promise<PersistentNotification[]> {
  try {
    const rows = await supabaseSelectLimited<Record<string, unknown>>("notifications", {
      filters: [["user_id", `eq.${userId}`]],
      order: "created_at.desc",
      limit,
    });
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      title: String(r.title || ""),
      message: String(r.message || ""),
      category: String(r.category || "Sistem"),
      type: (r.type as PersistentNotification["type"]) || "info",
      entityType: r.entity_type ? String(r.entity_type) : undefined,
      entityId: r.entity_id ? String(r.entity_id) : undefined,
      actionUrl: r.action_url ? String(r.action_url) : undefined,
      isRead: Number(r.is_read) === 1,
      createdAt: String(r.created_at),
      readAt: r.read_at ? String(r.read_at) : undefined,
    }));
  } catch (err) {
    if (!isMissingSchemaError(err)) throw err;
    const all = await readMetaJson<PersistentNotification[]>(META_NOTIFICATIONS_KEY, []);
    return all
      .filter((n) => n.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit);
  }
}

export async function createNotificationsInStore(
  items: ReadonlyArray<Omit<PersistentNotification, "id" | "createdAt" | "isRead">>
): Promise<void> {
  if (items.length === 0) return;
  const now = formatDateTimeNow();
  const records: PersistentNotification[] = items.map((item, idx) => ({
    ...item,
    id: `ntf-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
    isRead: false,
    createdAt: now,
  }));

  try {
    await supabaseInsert(
      "notifications",
      records.map((n) => ({
        id: n.id,
        user_id: n.userId,
        title: n.title.slice(0, 200),
        message: n.message.slice(0, 1000),
        category: n.category.slice(0, 48),
        type: n.type,
        entity_type: n.entityType ?? null,
        entity_id: n.entityId ?? null,
        action_url: n.actionUrl ?? null,
        is_read: 0,
        created_at: n.createdAt,
        read_at: null,
      })),
      { returnRepresentation: false }
    );
  } catch (err) {
    if (!isMissingSchemaError(err)) {
      console.warn("[NOTIFY_INSERT_WARN]", err);
      return;
    }
    const prev = await readMetaJson<PersistentNotification[]>(META_NOTIFICATIONS_KEY, []);
    const merged = [...records, ...prev].slice(0, 600);
    await writeMetaJson(META_NOTIFICATIONS_KEY, merged);
  }
}

export async function markUserNotificationsReadInStore(
  userId: string,
  ids: string[] | "all"
): Promise<void> {
  const now = formatDateTimeNow();
  try {
    if (ids === "all") {
      await supabaseUpdate(
        "notifications",
        [
          ["user_id", `eq.${userId}`],
          ["is_read", "eq.0"],
        ],
        { is_read: 1, read_at: now }
      );
      return;
    }
    for (const id of ids.slice(0, 100)) {
      await supabaseUpdate(
        "notifications",
        [
          ["id", `eq.${id}`],
          ["user_id", `eq.${userId}`],
        ],
        { is_read: 1, read_at: now }
      );
    }
  } catch (err) {
    if (!isMissingSchemaError(err)) throw err;
    const prev = await readMetaJson<PersistentNotification[]>(META_NOTIFICATIONS_KEY, []);
    const targetSet = ids === "all" ? null : new Set(ids);
    const next = prev.map((n) =>
      n.userId === userId && (!targetSet || targetSet.has(n.id))
        ? { ...n, isRead: true, readAt: n.readAt || now }
        : n
    );
    await writeMetaJson(META_NOTIFICATIONS_KEY, next);
  }
}

/* ---------------------------------------------------------------------------
 * 3. Approval Histories Dual-Write Helper (for normalized SQL table)
 * ------------------------------------------------------------------------- */
export async function syncApprovalHistoriesTableIfPresent(
  entries: ReadonlyArray<ApprovalHistoryEntry>
): Promise<void> {
  if (entries.length === 0) return;
  try {
    await supabaseUpsert(
      "approval_histories",
      entries.slice(0, 100).map((h) => ({
        id: h.id,
        entity_type: h.entityType,
        entity_id: h.entityId,
        entity_title: h.entityTitle,
        from_status: h.fromStatus,
        to_status: h.toStatus,
        actor_id: h.actorId,
        actor_name: h.actorName,
        actor_role: h.actorRole,
        reason: h.reason ?? null,
        metadata_json: JSON.stringify(h.metadata || {}),
        created_at: h.createdAt,
      })),
      "id"
    );
  } catch (err) {
    if (!isMissingSchemaError(err)) {
      console.warn("[APPROVAL_HISTORY_SYNC_WARN]", err);
    }
  }
}

export async function syncDistributionsTableIfPresent(
  entries: ReadonlyArray<AssessmentDistributionSnapshot>
): Promise<void> {
  if (entries.length === 0) return;
  try {
    await supabaseUpsert(
      "assessment_distributions",
      entries.slice(0, 100).map((d) => ({
        id: d.id,
        quiz_package_id: d.quizPackageId,
        module_id: d.moduleId > 0 ? d.moduleId : null,
        title: d.title,
        category: d.category,
        activity_type: d.activityType ?? null,
        target_config_json: JSON.stringify(d.targetConfig),
        matched_user_ids_json: JSON.stringify(d.matchedUserIds),
        matched_count: d.matchedCount,
        status: d.status,
        published_by: d.publishedBy,
        published_by_name: d.publishedByName,
        published_at: d.publishedAt,
        notes: d.notes ?? null,
      })),
      "id"
    );
  } catch (err) {
    if (!isMissingSchemaError(err)) {
      console.warn("[ASSESSMENT_DIST_SYNC_WARN]", err);
    }
  }
}

/* ---------------------------------------------------------------------------
 * 4. Library Item Approval Metadata Bridge
 * ------------------------------------------------------------------------- */
export async function readLibraryApprovalMetaMap(): Promise<
  Record<string, LibraryApprovalMetaEntry>
> {
  const raw = await readMetaJson<Record<string, LibraryApprovalMetaEntry>>(
    META_LIBRARY_APPROVAL_KEY,
    {}
  );
  const cleaned: Record<string, LibraryApprovalMetaEntry> = {};
  for (const [k, v] of Object.entries(raw || {})) {
    if (v && typeof v === "object") {
      cleaned[k] = {
        ...v,
        approvalStatus: normalizeApprovalStatus(v.approvalStatus, "Approved"),
      };
    }
  }
  return cleaned;
}

export async function writeLibraryApprovalMetaEntry(
  itemId: number,
  entry: LibraryApprovalMetaEntry
): Promise<void> {
  const prev = await readLibraryApprovalMetaMap();
  prev[String(itemId)] = entry;
  await writeMetaJson(META_LIBRARY_APPROVAL_KEY, prev);

  try {
    await supabaseUpdate(
      "library_items",
      [["id", `eq.${itemId}`]],
      {
        approval_status: entry.approvalStatus,
        submitted_by: entry.submittedBy ?? null,
        verified_by: entry.verifiedBy ?? null,
        verified_at: entry.verifiedAt ?? null,
        rejection_reason: entry.rejectionReason ?? null,
      }
    );
  } catch (err) {
    if (!isMissingSchemaError(err)) {
      console.warn("[LIBRARY_APPROVAL_COL_WARN]", err);
    }
  }
}

/* ---------------------------------------------------------------------------
 * 5. Trainer Certifications Store
 * ------------------------------------------------------------------------- */
interface StoredCertSnapshotMeta extends TrainerCertificationActivitySummary {
  templateMeta?: {
    groupId?: string;
    isCustomSpeaker?: boolean;
    category?: string;
    programUrl?: string;
    certificateSubtitle?: string;
    organizationName?: string;
    organizerText?: string;
    roleStatement?: string;
    signerName?: string;
    signerTitle?: string;
    certificateImageMime?: string;
    certificateImageUrl?: string;
    certificateImageUpdatedAt?: string;
    showQrCode?: boolean;
  };
}

function mapTrainerCertRow(r: Record<string, unknown>): TrainerCertificationRecord {
  let parsedSnapshot: Partial<StoredCertSnapshotMeta> | undefined;
  try {
    parsedSnapshot = r.activity_snapshot_json
      ? (JSON.parse(String(r.activity_snapshot_json)) as Partial<StoredCertSnapshotMeta>)
      : undefined;
  } catch {
    parsedSnapshot = undefined;
  }
  const tMeta = parsedSnapshot?.templateMeta;
  const activitySummary: TrainerCertificationRecord["activitySummary"] = parsedSnapshot
    ? {
        approvedModules: Number(parsedSnapshot.approvedModules || 0),
        completedSchedules: Number(parsedSnapshot.completedSchedules || 0),
        completedMeetings: Number(parsedSnapshot.completedMeetings || 0),
        recordedHistories: Number(parsedSnapshot.recordedHistories || 0),
        totalHoursDelivered: Number(parsedSnapshot.totalHoursDelivered || 0),
      }
    : undefined;

  return {
    id: String(r.id),
    certificateNumber: String(r.certificate_number),
    verificationCode: String(r.verification_code),
    trainerId: String(r.trainer_id),
    trainerName: String(r.trainer_name),
    positionTitle: String(r.position_title || "Trainer / Pemateri"),
    isCustomSpeaker:
      r.is_custom_speaker !== undefined
        ? Number(r.is_custom_speaker) === 1
        : Boolean(tMeta?.isCustomSpeaker),
    programId:
      r.program_id !== null && r.program_id !== undefined ? Number(r.program_id) : undefined,
    moduleId: r.module_id !== null && r.module_id !== undefined ? Number(r.module_id) : undefined,
    groupId: r.group_id ? String(r.group_id) : tMeta?.groupId || undefined,
    category: normalizeTrainerCertCategory(
      r.category ? String(r.category) : tMeta?.category
    ),
    programTitle: String(r.program_title),
    programUrl: r.program_url ? String(r.program_url) : tMeta?.programUrl,
    materialTitle: String(r.material_title),
    trainingDate: String(r.training_date),
    durationHours: Number(r.duration_hours || 0),
    issuerId: String(r.issuer_id),
    issuerName: String(r.issuer_name),
    issuedAt: String(r.issued_at),
    certificateSubtitle: r.certificate_subtitle
      ? String(r.certificate_subtitle)
      : tMeta?.certificateSubtitle,
    organizationName: r.organization_name
      ? String(r.organization_name)
      : tMeta?.organizationName,
    organizerText: r.organizer_text ? String(r.organizer_text) : tMeta?.organizerText,
    roleStatement: r.role_statement ? String(r.role_statement) : tMeta?.roleStatement,
    signerName: normalizeTrainerCertSignerName(
      r.signer_name ? String(r.signer_name) : tMeta?.signerName
    ),
    signerTitle: r.signer_title ? String(r.signer_title) : tMeta?.signerTitle,
    certificateImageMime: r.certificate_image_mime
      ? String(r.certificate_image_mime)
      : tMeta?.certificateImageMime,
    certificateImageUrl: r.certificate_image_url
      ? String(r.certificate_image_url)
      : tMeta?.certificateImageUrl,
    certificateImageUpdatedAt: r.certificate_image_updated_at
      ? String(r.certificate_image_updated_at)
      : tMeta?.certificateImageUpdatedAt,
    showQrCode:
      r.show_qr_code !== undefined
        ? Number(r.show_qr_code) !== 0
        : tMeta?.showQrCode !== false,
    status: String(r.status) === "revoked" ? "revoked" : "valid",
    revokedAt: r.revoked_at ? String(r.revoked_at) : undefined,
    revokedBy: r.revoked_by ? String(r.revoked_by) : undefined,
    revokedByName: r.revoked_by_name ? String(r.revoked_by_name) : undefined,
    revokedReason: r.revoked_reason ? String(r.revoked_reason) : undefined,
    activitySummary,
    createdAt: String(r.created_at),
  };
}

// Excludes large `certificate_image_data` BYTEA (~274 KB/row) so list & snapshot queries stay tiny and fast.
const TRAINER_CERT_NO_CATEGORY_SELECT_COLS = [
  "id",
  "certificate_number",
  "verification_code",
  "trainer_id",
  "trainer_name",
  "position_title",
  "program_id",
  "module_id",
  "program_title",
  "material_title",
  "training_date",
  "duration_hours",
  "issuer_id",
  "issuer_name",
  "issued_at",
  "status",
  "revoked_at",
  "revoked_by",
  "revoked_by_name",
  "revoked_reason",
  "activity_snapshot_json",
  "created_at",
  "certificate_image_mime",
  "certificate_image_url",
  "certificate_image_updated_at",
  "is_custom_speaker",
  "program_url",
  "certificate_subtitle",
  "organization_name",
  "organizer_text",
  "role_statement",
  "signer_name",
  "signer_title",
  "show_qr_code",
].join(",");

const TRAINER_CERT_LIST_SELECT_COLS = `${TRAINER_CERT_NO_CATEGORY_SELECT_COLS},category`;
const TRAINER_CERT_FULL_SELECT_COLS = `${TRAINER_CERT_LIST_SELECT_COLS},group_id`;

const TRAINER_CERT_LEGACY_SELECT_COLS = [
  "id",
  "certificate_number",
  "verification_code",
  "trainer_id",
  "trainer_name",
  "position_title",
  "program_id",
  "module_id",
  "program_title",
  "material_title",
  "training_date",
  "duration_hours",
  "issuer_id",
  "issuer_name",
  "issued_at",
  "status",
  "revoked_at",
  "revoked_by",
  "revoked_by_name",
  "revoked_reason",
  "activity_snapshot_json",
  "created_at",
].join(",");

export async function listTrainerCertificationsFromStore(): Promise<TrainerCertificationRecord[]> {
  try {
    const rows = await supabaseSelectAll<Record<string, unknown>>("trainer_certifications", {
      select: TRAINER_CERT_FULL_SELECT_COLS,
      order: "issued_at.desc,created_at.desc",
    });
    return rows.map(mapTrainerCertRow);
  } catch (fullErr) {
    if (!isMissingSchemaError(fullErr)) throw fullErr;
    try {
      const rows = await supabaseSelectAll<Record<string, unknown>>("trainer_certifications", {
        select: TRAINER_CERT_LIST_SELECT_COLS,
        order: "issued_at.desc,created_at.desc",
      });
      return rows.map(mapTrainerCertRow);
    } catch (err) {
      if (isMissingSchemaError(err)) {
        try {
          // Pre-migration fallback: keep all modern columns including show_qr_code & image metadata
          const noCatRows = await supabaseSelectAll<Record<string, unknown>>(
            "trainer_certifications",
            {
              select: TRAINER_CERT_NO_CATEGORY_SELECT_COLS,
              order: "issued_at.desc,created_at.desc",
            }
          );
          return noCatRows.map(mapTrainerCertRow);
        } catch (noCatErr) {
          if (!isMissingSchemaError(noCatErr)) throw noCatErr;
          try {
            const legacyRows = await supabaseSelectAll<Record<string, unknown>>(
              "trainer_certifications",
              {
                select: TRAINER_CERT_LEGACY_SELECT_COLS,
                order: "issued_at.desc,created_at.desc",
              }
            );
            return legacyRows.map(mapTrainerCertRow);
          } catch (legacyErr) {
            if (!isMissingSchemaError(legacyErr)) throw legacyErr;
            const list = await readMetaJson<TrainerCertificationRecord[]>(
              META_TRAINER_CERTS_KEY,
              []
            );
            return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          }
        }
      }
      throw err;
    }
  }
}

export async function upsertTrainerCertificationInStore(
  cert: TrainerCertificationRecord
): Promise<TrainerCertificationRecord> {
  const normalizedCategory = normalizeTrainerCertCategory(cert.category);
  const snapshotPayload: StoredCertSnapshotMeta = {
    approvedModules: cert.activitySummary?.approvedModules ?? 0,
    completedSchedules: cert.activitySummary?.completedSchedules ?? 0,
    completedMeetings: cert.activitySummary?.completedMeetings ?? 0,
    recordedHistories: cert.activitySummary?.recordedHistories ?? 0,
    totalHoursDelivered: cert.activitySummary?.totalHoursDelivered ?? cert.durationHours,
    templateMeta: {
      groupId: cert.groupId || undefined,
      isCustomSpeaker: cert.isCustomSpeaker || undefined,
      category: normalizedCategory,
      programUrl: cert.programUrl || undefined,
      certificateSubtitle: cert.certificateSubtitle || undefined,
      organizationName: cert.organizationName || undefined,
      organizerText: cert.organizerText || undefined,
      roleStatement: cert.roleStatement || undefined,
      signerName: cert.signerName || undefined,
      signerTitle: cert.signerTitle || undefined,
      certificateImageMime: cert.certificateImageMime || undefined,
      certificateImageUrl: cert.certificateImageUrl || undefined,
      certificateImageUpdatedAt: cert.certificateImageUpdatedAt || undefined,
      showQrCode: cert.showQrCode !== false,
    },
  };

  const baseModernRow = {
    id: cert.id,
    certificate_number: cert.certificateNumber,
    verification_code: cert.verificationCode,
    trainer_id: cert.trainerId,
    trainer_name: cert.trainerName,
    position_title: cert.positionTitle,
    is_custom_speaker: cert.isCustomSpeaker ? 1 : 0,
    program_id: cert.programId ?? null,
    module_id: cert.moduleId ?? null,
    program_title: cert.programTitle,
    program_url: cert.programUrl ?? null,
    material_title: cert.materialTitle,
    training_date: cert.trainingDate,
    duration_hours: cert.durationHours,
    issuer_id: cert.issuerId,
    issuer_name: cert.issuerName,
    issued_at: cert.issuedAt,
    certificate_subtitle: cert.certificateSubtitle ?? null,
    organization_name: cert.organizationName ?? null,
    organizer_text: cert.organizerText ?? null,
    role_statement: cert.roleStatement ?? null,
    signer_name: cert.signerName ?? null,
    signer_title: cert.signerTitle ?? null,
    certificate_image_mime: cert.certificateImageMime ?? null,
    certificate_image_url: cert.certificateImageUrl ?? null,
    certificate_image_updated_at: cert.certificateImageUpdatedAt ?? null,
    show_qr_code: cert.showQrCode === false ? 0 : 1,
    status: cert.status,
    revoked_at: cert.revokedAt ?? null,
    revoked_by: cert.revokedBy ?? null,
    revoked_by_name: cert.revokedByName ?? null,
    revoked_reason: cert.revokedReason ?? null,
    activity_snapshot_json: JSON.stringify(snapshotPayload),
    created_at: cert.createdAt,
  };

  const certWithCategory: TrainerCertificationRecord = {
    ...cert,
    category: normalizedCategory,
  };

  try {
    await supabaseUpsert(
      "trainer_certifications",
      [
        {
          ...baseModernRow,
          category: normalizedCategory,
          group_id: cert.groupId ?? null,
        },
      ],
      "id"
    );
    return certWithCategory;
  } catch (fullErr) {
    if (!isMissingSchemaError(fullErr)) throw fullErr;
    try {
      await supabaseUpsert(
        "trainer_certifications",
        [{ ...baseModernRow, category: normalizedCategory }],
        "id"
      );
      return certWithCategory;
    } catch (err) {
      if (isMissingSchemaError(err)) {
        // Fallback gracefully without `category` / `group_id` columns while keeping all modern columns intact
        try {
          await supabaseUpsert("trainer_certifications", [baseModernRow], "id");
          return certWithCategory;
        } catch (errNoCat) {
          if (isMissingSchemaError(errNoCat)) {
            try {
              await supabaseUpsert(
                "trainer_certifications",
                [
                  {
                    id: cert.id,
                    certificate_number: cert.certificateNumber,
                    verification_code: cert.verificationCode,
                    trainer_id: cert.trainerId,
                    trainer_name: cert.trainerName,
                    position_title: cert.positionTitle,
                    program_id: cert.programId ?? null,
                    module_id: cert.moduleId ?? null,
                    program_title: cert.programTitle,
                    material_title: cert.materialTitle,
                    training_date: cert.trainingDate,
                    duration_hours: cert.durationHours,
                    issuer_id: cert.issuerId,
                    issuer_name: cert.issuerName,
                    issued_at: cert.issuedAt,
                    status: cert.status,
                    revoked_at: cert.revokedAt ?? null,
                    revoked_by: cert.revokedBy ?? null,
                    revoked_by_name: cert.revokedByName ?? null,
                    revoked_reason: cert.revokedReason ?? null,
                    activity_snapshot_json: JSON.stringify(snapshotPayload),
                    created_at: cert.createdAt,
                  },
                ],
                "id"
              );
              return certWithCategory;
            } catch (errLegacy) {
              if (!isMissingSchemaError(errLegacy)) throw errLegacy;
            }
          } else {
            throw errNoCat;
          }
        }
        const list = await readMetaJson<TrainerCertificationRecord[]>(META_TRAINER_CERTS_KEY, []);
        const idx = list.findIndex((c) => c.id === cert.id);
        const next =
          idx >= 0
            ? list.map((c) => (c.id === cert.id ? certWithCategory : c))
            : [certWithCategory, ...list];
        await writeMetaJson(META_TRAINER_CERTS_KEY, next);
        return certWithCategory;
      }
      throw err;
    }
  }
}

export async function findTrainerCertificationByCodeInStore(
  codeOrSerial: string
): Promise<TrainerCertificationRecord | null> {
  const clean = codeOrSerial.trim().toUpperCase();
  if (!clean) return null;
  const all = await listTrainerCertificationsFromStore();
  return (
    all.find(
      (c) =>
        c.verificationCode.toUpperCase() === clean ||
        c.certificateNumber.toUpperCase() === clean ||
        c.id.toUpperCase() === clean
    ) || null
  );
}

export async function deleteTrainerCertificationFromStore(certId: string): Promise<void> {
  try {
    await supabaseDelete("trainer_certificate_images", [["certificate_id", `eq.${certId}`]]).catch(
      () => undefined
    );
    await supabaseDelete("trainer_certifications", [["id", `eq.${certId}`]]);
  } catch (err) {
    if (!isMissingSchemaError(err)) throw err;
    const list = await readMetaJson<TrainerCertificationRecord[]>(META_TRAINER_CERTS_KEY, []);
    const next = list.filter((c) => c.id !== certId);
    await writeMetaJson(META_TRAINER_CERTS_KEY, next);
  }
  await writeMetaJson(`${META_TRAINER_CERT_IMG_PREFIX}${certId}`, null).catch(() => undefined);
}

export interface StoredTrainerCertImage {
  id: string;
  certificateId: string;
  mimeType: string;
  width: number;
  height: number;
  fileSizeBytes: number;
  imageBase64: string;
  imageUrl?: string;
  updatedAt: string;
}

const META_TRAINER_CERT_IMG_PREFIX = "lms_trainer_cert_img_v1_";

export async function saveTrainerCertificateImageInStore(params: {
  certificateId: string;
  mimeType: string;
  width: number;
  height: number;
  imageDataUrlOrBase64: string;
}): Promise<StoredTrainerCertImage> {
  const now = formatDateTimeNow();
  const cleanMime = params.mimeType || "image/png";
  const rawB64 = params.imageDataUrlOrBase64.includes(",")
    ? params.imageDataUrlOrBase64.split(",").slice(1).join(",")
    : params.imageDataUrlOrBase64;
  const approxBytes = Math.floor((rawB64.length * 3) / 4);
  const publicApiUrl = `/api/trainer-certificates?imageOf=${encodeURIComponent(params.certificateId)}`;
  const record: StoredTrainerCertImage = {
    id: `certimg-${params.certificateId}`,
    certificateId: params.certificateId,
    mimeType: cleanMime,
    width: params.width,
    height: params.height,
    fileSizeBytes: approxBytes,
    imageBase64: rawB64,
    imageUrl: publicApiUrl,
    updatedAt: now,
  };

  try {
    // Store PostgreSQL BYTEA hex escape (\x...) alongside base64 so both binary & text queries work cleanly
    const hexBytea = `\\x${Buffer.from(rawB64, "base64").toString("hex")}`;
    await supabaseUpsert(
      "trainer_certificate_images",
      [
        {
          id: record.id,
          certificate_id: record.certificateId,
          mime_type: record.mimeType,
          width: record.width,
          height: record.height,
          file_size_bytes: record.fileSizeBytes,
          image_data: hexBytea,
          image_base64: rawB64,
          image_url: publicApiUrl,
          created_at: now,
          updated_at: now,
        },
      ],
      "certificate_id"
    );
    await supabaseUpdate(
      "trainer_certifications",
      [["id", `eq.${params.certificateId}`]],
      {
        certificate_image_mime: record.mimeType,
        certificate_image_url: publicApiUrl,
        certificate_image_data: hexBytea,
        certificate_image_updated_at: now,
      }
    ).catch(() => undefined);
    return record;
  } catch (err) {
    if (!isMissingSchemaError(err)) {
      console.warn("[CERT_IMAGE_STORE_WARN]", err);
    }
    await writeMetaJson(`${META_TRAINER_CERT_IMG_PREFIX}${params.certificateId}`, record);
    const certs = await listTrainerCertificationsFromStore();
    const target = certs.find((c) => c.id === params.certificateId);
    if (target) {
      await upsertTrainerCertificationInStore({
        ...target,
        certificateImageMime: record.mimeType,
        certificateImageUrl: publicApiUrl,
        certificateImageUpdatedAt: now,
      });
    }
    return record;
  }
}

export async function getTrainerCertificateImageFromStore(
  certificateId: string
): Promise<StoredTrainerCertImage | null> {
  try {
    const row = await supabaseSelectSingle<Record<string, unknown>>(
      "trainer_certificate_images",
      {
        filters: [["certificate_id", `eq.${certificateId}`]],
      }
    );
    if (row) {
      let base64 = row.image_base64 ? String(row.image_base64) : "";
      if (!base64 && row.image_data) {
        const raw = String(row.image_data);
        base64 = raw.startsWith("\\x")
          ? Buffer.from(raw.slice(2), "hex").toString("base64")
          : raw;
      }
      if (base64) {
        return {
          id: String(row.id),
          certificateId: String(row.certificate_id),
          mimeType: String(row.mime_type || "image/png"),
          width: Number(row.width || 1600),
          height: Number(row.height || 900),
          fileSizeBytes: Number(row.file_size_bytes || 0),
          imageBase64: base64,
          imageUrl: row.image_url ? String(row.image_url) : undefined,
          updatedAt: String(row.updated_at || ""),
        };
      }
    }
  } catch (err) {
    if (!isMissingSchemaError(err)) {
      console.warn("[CERT_IMAGE_READ_WARN]", err);
    }
  }

  const metaFallback = await readMetaJson<StoredTrainerCertImage | null>(
    `${META_TRAINER_CERT_IMG_PREFIX}${certificateId}`,
    null
  );
  if (metaFallback && metaFallback.imageBase64) {
    return metaFallback;
  }
  return null;
}

/* ---------------------------------------------------------------------------
 * 6. Knowledge Base Store & Chat History (Local RAG)
 * ------------------------------------------------------------------------- */
interface KbMetaBundle {
  documents: KbDocumentRecord[];
  chunks: KbChunkRecord[];
  indexedAt: string;
}

export async function readKbIndexFromStore(): Promise<{
  documents: KbDocumentRecord[];
  chunks: KbChunkRecord[];
}> {
  try {
    const [docRows, chunkRows] = await Promise.all([
      supabaseSelectAll<Record<string, unknown>>("kb_documents"),
      supabaseSelectAll<Record<string, unknown>>("kb_chunks"),
    ]);
    const documents: KbDocumentRecord[] = docRows.map((d) => ({
      id: String(d.id),
      sourceType: d.source_type as KbDocumentRecord["sourceType"],
      sourceId: String(d.source_id),
      title: String(d.title),
      contentText: String(d.content_text || ""),
      routeUrl: d.route_url ? String(d.route_url) : undefined,
      moduleId: d.module_id !== null && d.module_id !== undefined ? Number(d.module_id) : null,
      department: d.department ? String(d.department) : null,
      jobLevelId: d.job_level_id !== null && d.job_level_id !== undefined ? Number(d.job_level_id) : null,
      restrictedToDivision: Number(d.restricted_to_division) === 1,
      allowedRoles: JSON.parse(String(d.allowed_roles_json || '["kepala_admin","admin","trainer","trainee"]')),
      approvalStatus: normalizeApprovalStatus(String(d.approval_status || "Approved"), "Approved"),
      contentHash: String(d.content_hash || ""),
      updatedAt: String(d.updated_at || ""),
    }));
    const chunks: KbChunkRecord[] = chunkRows.map((c) => ({
      id: String(c.id),
      documentId: String(c.document_id),
      chunkIndex: Number(c.chunk_index || 0),
      heading: String(c.heading || ""),
      chunkText: String(c.chunk_text || ""),
      tokens: JSON.parse(String(c.tokens_json || "[]")),
      embedding: JSON.parse(String(c.embedding_json || "[]")),
      sourceType: c.source_type as KbDocumentRecord["sourceType"],
      moduleId: c.module_id !== null && c.module_id !== undefined ? Number(c.module_id) : null,
      department: c.department ? String(c.department) : null,
      jobLevelId: c.job_level_id !== null && c.job_level_id !== undefined ? Number(c.job_level_id) : null,
      restrictedToDivision: Number(c.restricted_to_division) === 1,
      allowedRoles: JSON.parse(String(c.allowed_roles_json || '["kepala_admin","admin","trainer","trainee"]')),
      approvalStatus: normalizeApprovalStatus(String(c.approval_status || "Approved"), "Approved"),
      routeUrl: c.route_url ? String(c.route_url) : undefined,
    }));
    return { documents, chunks };
  } catch (err) {
    if (!isMissingSchemaError(err)) throw err;
    const bundle = await readMetaJson<KbMetaBundle>(META_KB_INDEX_KEY, {
      documents: [],
      chunks: [],
      indexedAt: "",
    });
    return { documents: bundle.documents || [], chunks: bundle.chunks || [] };
  }
}

export async function writeKbIndexToStore(
  documents: KbDocumentRecord[],
  chunks: KbChunkRecord[]
): Promise<void> {
  try {
    const existingDocs = await supabaseSelectAll<{ id: string }>("kb_documents", { select: "id" });
    const nextDocIds = new Set(documents.map((d) => d.id));
    const staleDocIds = existingDocs.map((d) => d.id).filter((id) => !nextDocIds.has(id));
    if (staleDocIds.length > 0) {
      await supabaseDelete("kb_chunks", [["document_id", `in.(${staleDocIds.join(",")})`]]);
      await supabaseDelete("kb_documents", [["id", `in.(${staleDocIds.join(",")})`]]);
    }
    if (documents.length > 0) {
      await supabaseUpsert(
        "kb_documents",
        documents.map((d) => ({
          id: d.id,
          source_type: d.sourceType,
          source_id: d.sourceId,
          title: d.title.slice(0, 240),
          content_text: d.contentText,
          route_url: d.routeUrl ?? null,
          module_id: d.moduleId ?? null,
          department: d.department ?? null,
          job_level_id: d.jobLevelId ?? null,
          restricted_to_division: d.restrictedToDivision ? 1 : 0,
          allowed_roles_json: JSON.stringify(d.allowedRoles),
          approval_status: d.approvalStatus,
          content_hash: d.contentHash,
          updated_at: d.updatedAt,
        })),
        "id"
      );
    }
    if (chunks.length > 0) {
      await supabaseUpsert(
        "kb_chunks",
        chunks.map((c) => ({
          id: c.id,
          document_id: c.documentId,
          chunk_index: c.chunkIndex,
          heading: c.heading.slice(0, 200),
          chunk_text: c.chunkText,
          tokens_json: JSON.stringify(c.tokens),
          embedding_json: JSON.stringify(c.embedding),
          source_type: c.sourceType,
          module_id: c.moduleId ?? null,
          department: c.department ?? null,
          job_level_id: c.jobLevelId ?? null,
          restricted_to_division: c.restrictedToDivision ? 1 : 0,
          allowed_roles_json: JSON.stringify(c.allowedRoles),
          approval_status: c.approvalStatus,
          route_url: c.routeUrl ?? null,
        })),
        "id"
      );
    }
  } catch (err) {
    if (!isMissingSchemaError(err)) throw err;
    await writeMetaJson(META_KB_INDEX_KEY, {
      documents,
      chunks,
      indexedAt: formatDateTimeNow(),
    } satisfies KbMetaBundle);
  }
}

interface ChatMetaBundle {
  sessions: ChatSessionRecord[];
  messages: ChatMessageRecord[];
}

export async function listChatSessionsForUserFromStore(
  userId: string
): Promise<ChatSessionRecord[]> {
  try {
    const rows = await supabaseSelectLimited<Record<string, unknown>>("chat_sessions", {
      filters: [["user_id", `eq.${userId}`]],
      order: "updated_at.desc",
      limit: 30,
    });
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      userRole: String(r.user_role),
      title: String(r.title || "Konsultasi LMS"),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  } catch (err) {
    if (!isMissingSchemaError(err)) throw err;
    const bundle = await readMetaJson<ChatMetaBundle>(META_CHAT_STORE_KEY, {
      sessions: [],
      messages: [],
    });
    return (bundle.sessions || [])
      .filter((s) => s.userId === userId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 30);
  }
}

export async function getChatMessagesForSessionFromStore(
  sessionId: string,
  userId: string
): Promise<ChatMessageRecord[]> {
  try {
    const rows = await supabaseSelectAll<Record<string, unknown>>("chat_messages", {
      filters: [
        ["session_id", `eq.${sessionId}`],
        ["user_id", `eq.${userId}`],
      ],
      order: "created_at.asc",
    });
    return rows.map((r) => ({
      id: String(r.id),
      sessionId: String(r.session_id),
      userId: String(r.user_id),
      role: String(r.role) === "user" ? "user" : "assistant",
      content: String(r.content || ""),
      sources: JSON.parse(String(r.sources_json || "[]")),
      ctaLinks: JSON.parse(String(r.cta_links_json || "[]")),
      grounded: Number(r.grounded) === 1,
      createdAt: String(r.created_at),
    }));
  } catch (err) {
    if (!isMissingSchemaError(err)) throw err;
    const bundle = await readMetaJson<ChatMetaBundle>(META_CHAT_STORE_KEY, {
      sessions: [],
      messages: [],
    });
    return (bundle.messages || [])
      .filter((m) => m.sessionId === sessionId && m.userId === userId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
}

export async function saveChatExchangeToStore(params: {
  session: ChatSessionRecord;
  newMessages: ChatMessageRecord[];
}): Promise<void> {
  const { session, newMessages } = params;
  try {
    await supabaseUpsert(
      "chat_sessions",
      [
        {
          id: session.id,
          user_id: session.userId,
          user_role: session.userRole,
          title: session.title.slice(0, 200),
          created_at: session.createdAt,
          updated_at: session.updatedAt,
        },
      ],
      "id"
    );
    if (newMessages.length > 0) {
      await supabaseInsert(
        "chat_messages",
        newMessages.map((m) => ({
          id: m.id,
          session_id: m.sessionId,
          user_id: m.userId,
          role: m.role,
          content: m.content,
          sources_json: JSON.stringify(m.sources || []),
          cta_links_json: JSON.stringify(m.ctaLinks || []),
          grounded: m.grounded ? 1 : 0,
          created_at: m.createdAt,
        })),
        { returnRepresentation: false }
      );
    }
  } catch (err) {
    if (!isMissingSchemaError(err)) throw err;
    const bundle = await readMetaJson<ChatMetaBundle>(META_CHAT_STORE_KEY, {
      sessions: [],
      messages: [],
    });
    const nextSessions = [
      session,
      ...(bundle.sessions || []).filter((s) => s.id !== session.id),
    ].slice(0, 120);
    const nextMessages = [...(bundle.messages || []), ...newMessages].slice(-1000);
    await writeMetaJson(META_CHAT_STORE_KEY, {
      sessions: nextSessions,
      messages: nextMessages,
    } satisfies ChatMetaBundle);
  }
}

export async function deleteChatSessionForUserFromStore(
  sessionId: string,
  userId: string
): Promise<void> {
  try {
    await supabaseDelete("chat_messages", [
      ["session_id", `eq.${sessionId}`],
      ["user_id", `eq.${userId}`],
    ]);
    await supabaseDelete("chat_sessions", [
      ["id", `eq.${sessionId}`],
      ["user_id", `eq.${userId}`],
    ]);
  } catch (err) {
    if (!isMissingSchemaError(err)) throw err;
    const bundle = await readMetaJson<ChatMetaBundle>(META_CHAT_STORE_KEY, {
      sessions: [],
      messages: [],
    });
    await writeMetaJson(META_CHAT_STORE_KEY, {
      sessions: (bundle.sessions || []).filter(
        (s) => !(s.id === sessionId && s.userId === userId)
      ),
      messages: (bundle.messages || []).filter(
        (m) => !(m.sessionId === sessionId && m.userId === userId)
      ),
    } satisfies ChatMetaBundle);
  }
}

/* ---------------------------------------------------------------------------
 * 7. User Profile Photo Permanent Storage (Non-Expiring PostgreSQL Storage)
 * ------------------------------------------------------------------------- */
export interface StoredUserProfileImage {
  userId: string;
  mimeType: string;
  fileSizeBytes: number;
  imageBase64: string;
  url: string;
  updatedAt: string;
}

export const USER_AVATAR_META_PREFIX = "lms_user_avatar_v1_";

export function buildPermanentUserAvatarUrl(userId: string, versionTag?: string): string {
  const base = `/api/profile/avatar/${encodeURIComponent(userId)}`;
  return versionTag ? `${base}?v=${encodeURIComponent(versionTag)}` : base;
}

export async function saveUserProfilePhotoInStore(params: {
  userId: string;
  mimeType: string;
  imageBase64: string;
}): Promise<StoredUserProfileImage> {
  const nowIso = formatDateTimeNow();
  const versionTag = String(Date.now());
  const permanentUrl = buildPermanentUserAvatarUrl(params.userId, versionTag);
  const cleanMime = params.mimeType || "image/png";
  const rawB64 = params.imageBase64.includes(",")
    ? params.imageBase64.split(",").slice(1).join(",")
    : params.imageBase64;
  const buf = Buffer.from(rawB64, "base64");
  const record: StoredUserProfileImage = {
    userId: params.userId,
    mimeType: cleanMime,
    fileSizeBytes: buf.length,
    imageBase64: rawB64,
    url: permanentUrl,
    updatedAt: nowIso,
  };

  try {
    const hexBytea = `\\x${buf.toString("hex")}`;
    await supabaseUpsert(
      "user_profile_images",
      [
        {
          user_id: params.userId,
          mime_type: cleanMime,
          file_size_bytes: buf.length,
          image_data: hexBytea,
          image_base64: rawB64,
          created_at: nowIso,
          updated_at: nowIso,
        },
      ],
      "user_id"
    );
    await supabaseUpdate(
      "users",
      [["id", `eq.${params.userId}`]],
      {
        profile_photo_url: permanentUrl,
        profile_photo_mime: cleanMime,
        profile_photo_data: hexBytea,
        profile_photo_updated_at: nowIso,
      }
    ).catch(() => undefined);
    // Keep lightweight meta URL sync if users.profile_photo_url was added later
    await writeMetaJson(`${USER_AVATAR_META_PREFIX}${params.userId}`, record).catch(() => undefined);
    return record;
  } catch (err) {
    if (!isMissingSchemaError(err)) {
      console.warn("[PROFILE_AVATAR_SAVE_WARN]", err);
    }
    await writeMetaJson(`${USER_AVATAR_META_PREFIX}${params.userId}`, record);
    await supabaseUpdate(
      "users",
      [["id", `eq.${params.userId}`]],
      { profile_photo_url: permanentUrl }
    ).catch(() => undefined);
    return record;
  }
}

export async function getUserProfilePhotoFromStore(
  userId: string
): Promise<StoredUserProfileImage | null> {
  const cleanId = String(userId || "").trim();
  if (!cleanId) return null;

  try {
    const row = await supabaseSelectSingle<Record<string, unknown>>("user_profile_images", {
      filters: [["user_id", `eq.${cleanId}`]],
    });
    if (row) {
      let base64 = row.image_base64 ? String(row.image_base64) : "";
      if (!base64 && row.image_data) {
        const raw = String(row.image_data);
        base64 = raw.startsWith("\\x")
          ? Buffer.from(raw.slice(2), "hex").toString("base64")
          : raw;
      }
      if (base64) {
        return {
          userId: cleanId,
          mimeType: String(row.mime_type || "image/png"),
          fileSizeBytes: Number(row.file_size_bytes || 0),
          imageBase64: base64,
          url: buildPermanentUserAvatarUrl(cleanId),
          updatedAt: String(row.updated_at || ""),
        };
      }
    }
  } catch (err) {
    if (!isMissingSchemaError(err)) {
      console.warn("[PROFILE_AVATAR_READ_WARN]", err);
    }
  }

  try {
    const uRow = await supabaseSelectSingle<Record<string, unknown>>("users", {
      select: "id,profile_photo_mime,profile_photo_data,profile_photo_url,profile_photo_updated_at",
      filters: [["id", `eq.${cleanId}`]],
    });
    if (uRow?.profile_photo_data) {
      const raw = String(uRow.profile_photo_data);
      const base64 = raw.startsWith("\\x")
        ? Buffer.from(raw.slice(2), "hex").toString("base64")
        : raw;
      if (base64) {
        return {
          userId: cleanId,
          mimeType: String(uRow.profile_photo_mime || "image/png"),
          fileSizeBytes: Math.floor((base64.length * 3) / 4),
          imageBase64: base64,
          url: uRow.profile_photo_url
            ? String(uRow.profile_photo_url)
            : buildPermanentUserAvatarUrl(cleanId),
          updatedAt: String(uRow.profile_photo_updated_at || ""),
        };
      }
    }
  } catch {
    // fallback to system_meta below
  }

  const metaRec = await readMetaJson<StoredUserProfileImage | null>(
    `${USER_AVATAR_META_PREFIX}${cleanId}`,
    null
  );
  if (metaRec?.imageBase64) {
    return metaRec;
  }
  return null;
}

export async function deleteUserProfilePhotoInStore(userId: string): Promise<void> {
  const cleanId = String(userId || "").trim();
  if (!cleanId) return;
  try {
    await supabaseDelete("user_profile_images", [["user_id", `eq.${cleanId}`]]);
  } catch (err) {
    if (!isMissingSchemaError(err)) {
      console.warn("[PROFILE_AVATAR_DEL_WARN]", err);
    }
  }
  await supabaseUpdate(
    "users",
    [["id", `eq.${cleanId}`]],
    {
      profile_photo_url: null,
      profile_photo_mime: null,
      profile_photo_data: null,
      profile_photo_updated_at: null,
    }
  ).catch(() =>
    supabaseUpdate("users", [["id", `eq.${cleanId}`]], { profile_photo_url: null }).catch(
      () => undefined
    )
  );
  await supabaseDelete("system_meta", [["meta_key", `eq.${USER_AVATAR_META_PREFIX}${cleanId}`]]).catch(
    () => undefined
  );
}

/* ---------------------------------------------------------------------------
 * 8. Vira Personal Assistant Tasks & Reminders Storage
 * ------------------------------------------------------------------------- */
export interface PersonalTaskRecord {
  id: string;
  userId: string;
  title: string;
  notes?: string;
  dueDate?: string;
  dueTime?: string;
  priority: "low" | "normal" | "high";
  status: "pending" | "done";
  completedAt?: string;
  createdAt: string;
  updatedAt: string;
}

function mapPersonalTaskRow(r: Record<string, unknown>): PersonalTaskRecord {
  const status = String(r.status || "pending") === "done" ? "done" : "pending";
  const priorityRaw = String(r.priority || "normal");
  const priority: PersonalTaskRecord["priority"] =
    priorityRaw === "high" || priorityRaw === "low" ? priorityRaw : "normal";
  return {
    id: String(r.id),
    userId: String(r.user_id),
    title: String(r.title || ""),
    notes: r.notes ? String(r.notes) : undefined,
    dueDate: r.due_date ? String(r.due_date) : undefined,
    dueTime: r.due_time ? String(r.due_time) : undefined,
    priority,
    status,
    completedAt: r.completed_at ? String(r.completed_at) : undefined,
    createdAt: String(r.created_at || ""),
    updatedAt: String(r.updated_at || ""),
  };
}

export async function listUserPersonalTasksFromStore(
  userId: string,
  limit = 100
): Promise<PersonalTaskRecord[]> {
  const cleanId = String(userId || "").trim();
  if (!cleanId) return [];
  try {
    const rows = await supabaseSelectLimited<Record<string, unknown>>("user_personal_tasks", {
      filters: [["user_id", `eq.${cleanId}`]],
      order: "created_at.desc",
      limit,
    });
    return rows.map(mapPersonalTaskRow);
  } catch (err) {
    if (!isMissingSchemaError(err)) throw err;
    const saved = await readMetaJson<PersonalTaskRecord[]>(
      `${META_PERSONAL_TASKS_PREFIX}${cleanId}`,
      []
    );
    return [...saved].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
  }
}

export async function createUserPersonalTaskInStore(params: {
  userId: string;
  title: string;
  notes?: string;
  dueDate?: string;
  dueTime?: string;
  priority?: "low" | "normal" | "high";
}): Promise<PersonalTaskRecord> {
  const now = formatDateTimeNow();
  const rec: PersonalTaskRecord = {
    id: `ptsk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    userId: String(params.userId).trim(),
    title: String(params.title || "").trim().slice(0, 220),
    notes: params.notes ? String(params.notes).trim().slice(0, 1000) : undefined,
    dueDate: params.dueDate ? String(params.dueDate).trim().slice(0, 40) : undefined,
    dueTime: params.dueTime ? String(params.dueTime).trim().slice(0, 20) : undefined,
    priority: params.priority || "normal",
    status: "pending",
    createdAt: now,
    updatedAt: now,
  };

  try {
    await supabaseInsert(
      "user_personal_tasks",
      [
        {
          id: rec.id,
          user_id: rec.userId,
          title: rec.title,
          notes: rec.notes ?? null,
          due_date: rec.dueDate ?? null,
          due_time: rec.dueTime ?? null,
          priority: rec.priority,
          status: rec.status,
          completed_at: null,
          created_at: rec.createdAt,
          updated_at: rec.updatedAt,
        },
      ],
      { returnRepresentation: false }
    );
    return rec;
  } catch (err) {
    if (!isMissingSchemaError(err)) throw err;
    const key = `${META_PERSONAL_TASKS_PREFIX}${rec.userId}`;
    const prev = await readMetaJson<PersonalTaskRecord[]>(key, []);
    await writeMetaJson(key, [rec, ...prev].slice(0, 200));
    return rec;
  }
}

export async function updateUserPersonalTaskStatusInStore(params: {
  userId: string;
  taskId: string;
  status: "pending" | "done";
}): Promise<PersonalTaskRecord | null> {
  const now = formatDateTimeNow();
  const completedAt = params.status === "done" ? now : undefined;
  try {
    await supabaseUpdate(
      "user_personal_tasks",
      [
        ["id", `eq.${params.taskId}`],
        ["user_id", `eq.${params.userId}`],
      ],
      {
        status: params.status,
        completed_at: completedAt ?? null,
        updated_at: now,
      }
    );
    const list = await listUserPersonalTasksFromStore(params.userId, 100);
    return list.find((t) => t.id === params.taskId) || null;
  } catch (err) {
    if (!isMissingSchemaError(err)) throw err;
    const key = `${META_PERSONAL_TASKS_PREFIX}${params.userId}`;
    const prev = await readMetaJson<PersonalTaskRecord[]>(key, []);
    let updated: PersonalTaskRecord | null = null;
    const next = prev.map((item) => {
      if (item.id === params.taskId && item.userId === params.userId) {
        updated = {
          ...item,
          status: params.status,
          completedAt,
          updatedAt: now,
        };
        return updated;
      }
      return item;
    });
    if (updated) {
      await writeMetaJson(key, next);
    }
    return updated;
  }
}

export async function deleteUserPersonalTaskInStore(params: {
  userId: string;
  taskId: string;
}): Promise<boolean> {
  try {
    await supabaseDelete("user_personal_tasks", [
      ["id", `eq.${params.taskId}`],
      ["user_id", `eq.${params.userId}`],
    ]);
    return true;
  } catch (err) {
    if (!isMissingSchemaError(err)) throw err;
    const key = `${META_PERSONAL_TASKS_PREFIX}${params.userId}`;
    const prev = await readMetaJson<PersonalTaskRecord[]>(key, []);
    const next = prev.filter((t) => !(t.id === params.taskId && t.userId === params.userId));
    if (next.length === prev.length) return false;
    await writeMetaJson(key, next);
    return true;
  }
}
