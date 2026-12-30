import crypto from "node:crypto";
import type { UserAccount } from "./lms-types";
import { formatDateTimeNow } from "./lms-engine";
import {
  supabaseDelete,
  supabaseSelectAll,
  supabaseSelectSingle,
  supabaseUpdate,
  supabaseUpsert,
} from "./supabase-admin";
import {
  allocateAtomicSerial,
  isMissingSchemaError,
} from "./server-enhancement-store";
import {
  buildLeadershipSupervisorSeed,
  computeProgramMetricsAndKpi,
  DEFAULT_SCORING_CONFIG,
  formatParticipantCertSerial,
  normalizeScoringConfig,
  type ParticipantReportBulkBatch,
  type ParticipantReportBulkBatchStatus,
  type ParticipantReportBulkBatchType,
  type ParticipantReportEntry,
  type ParticipantReportProgram,
  type ParticipantReportProgramDetail,
  type ParticipantReportProgramStatus,
  type ParticipantReportSession,
  type ProgramScoringConfig,
  type ProgramSummaryDTO,
  type SessionScoreInput,
} from "./participant-reports-types";

const META_PR_STORE_KEY = "lms_participant_reports_v1";
const META_PR_BULK_KEY = "lms_participant_reports_bulk_v1";
const META_PR_SEEDED_KEY = "lms_participant_reports_seeded_v1";
const META_PR_SERIAL_PREFIX = "lms_participant_cert_serial_";

interface MetaPrStorePayload {
  programs: ParticipantReportProgram[];
  sessions: ParticipantReportSession[];
  entries: ParticipantReportEntry[];
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string" || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function readMetaStore(): Promise<MetaPrStorePayload> {
  try {
    const row = await supabaseSelectSingle<{ meta_value: string }>("system_meta", {
      select: "meta_value",
      filters: [["meta_key", `eq.${META_PR_STORE_KEY}`]],
    });
    if (!row?.meta_value) return { programs: [], sessions: [], entries: [] };
    const parsed = safeJsonParse<Partial<MetaPrStorePayload>>(row.meta_value, {});
    return {
      programs: Array.isArray(parsed.programs) ? parsed.programs : [],
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      entries: Array.isArray(parsed.entries) ? parsed.entries : [],
    };
  } catch {
    return { programs: [], sessions: [], entries: [] };
  }
}

async function writeMetaStore(payload: MetaPrStorePayload): Promise<void> {
  await supabaseUpsert(
    "system_meta",
    [
      {
        meta_key: META_PR_STORE_KEY,
        meta_value: JSON.stringify(payload),
        updated_at: new Date().toISOString(),
      },
    ],
    "meta_key"
  );
}

async function hasSeededFlag(): Promise<boolean> {
  try {
    const row = await supabaseSelectSingle<{ meta_value: string }>("system_meta", {
      select: "meta_value",
      filters: [["meta_key", `eq.${META_PR_SEEDED_KEY}`]],
    });
    return row?.meta_value === "1";
  } catch {
    return false;
  }
}

async function markSeededFlag(): Promise<void> {
  try {
    await supabaseUpsert(
      "system_meta",
      [
        {
          meta_key: META_PR_SEEDED_KEY,
          meta_value: "1",
          updated_at: new Date().toISOString(),
        },
      ],
      "meta_key"
    );
  } catch {
    // ignore
  }
}

function mapProgramRow(r: Record<string, unknown>): ParticipantReportProgram {
  const idStr = String(r.id);
  const rawSourceType = r.source_type ? String(r.source_type) : "";
  const inferredSourceType: ParticipantReportProgram["sourceType"] =
    rawSourceType === "module" || rawSourceType === "future_leader" || rawSourceType === "manual"
      ? rawSourceType
      : idStr.startsWith("pr-prog-mod-")
        ? "module"
        : idStr.startsWith("pr-prog-fl-")
          ? "future_leader"
          : "manual";
  const inferredSourceId = r.source_id
    ? String(r.source_id)
    : idStr.startsWith("pr-prog-mod-")
      ? idStr.slice("pr-prog-mod-".length)
      : idStr.startsWith("pr-prog-fl-")
        ? idStr.slice("pr-prog-fl-".length)
        : undefined;

  return {
    id: idStr,
    sourceType: inferredSourceType,
    sourceId: inferredSourceId,
    programCode: r.program_code ? String(r.program_code) : undefined,
    title: String(r.title || ""),
    subtitle: r.subtitle ? String(r.subtitle) : undefined,
    category: String(r.category || "Blended/Mixed Category (BLD)"),
    targetDepartment: String(r.target_department || "Operations & Logistics (OPS)"),
    totalDurationLabel: r.total_duration_label ? String(r.total_duration_label) : undefined,
    learningObjectives: safeJsonParse<string[]>(r.learning_objectives_json, []),
    scoringConfig: normalizeScoringConfig(
      safeJsonParse<Partial<ProgramScoringConfig>>(r.scoring_config_json, DEFAULT_SCORING_CONFIG)
    ),
    status: (["Draft", "Active", "Completed", "Archived"].includes(String(r.status))
      ? String(r.status)
      : "Active") as ParticipantReportProgramStatus,
    createdBy: String(r.created_by || "system"),
    createdByName: r.created_by_name ? String(r.created_by_name) : undefined,
    updatedBy: r.updated_by ? String(r.updated_by) : undefined,
    createdAt: String(r.created_at || formatDateTimeNow()),
    updatedAt: String(r.updated_at || formatDateTimeNow()),
  };
}

function mapSessionRow(r: Record<string, unknown>): ParticipantReportSession {
  return {
    id: String(r.id),
    programId: String(r.program_id),
    sessionOrder: Number(r.session_order || 1),
    phaseName: r.phase_name ? String(r.phase_name) : undefined,
    sessionLabel: String(r.session_label || "Session"),
    sessionDate: r.session_date ? String(r.session_date) : undefined,
    timeRange: r.time_range ? String(r.time_range) : undefined,
    durationMinutes: Number(r.duration_minutes || 90),
    topicTitle: String(r.topic_title || ""),
    speakerName: r.speaker_name ? String(r.speaker_name) : undefined,
    taskTitle: r.task_title ? String(r.task_title) : undefined,
    taskDurationMinutes:
      r.task_duration_minutes !== null && r.task_duration_minutes !== undefined
        ? Number(r.task_duration_minutes)
        : undefined,
    learningMethod: r.learning_method ? String(r.learning_method) : undefined,
    mediaTools: r.media_tools ? String(r.media_tools) : undefined,
    evaluationType: r.evaluation_type ? String(r.evaluation_type) : undefined,
    detailActivity: r.detail_activity ? String(r.detail_activity) : undefined,
    createdAt: String(r.created_at || formatDateTimeNow()),
  };
}

function mapEntryRow(r: Record<string, unknown>): ParticipantReportEntry {
  const st = String(r.certificate_status || "not_issued");
  return {
    id: String(r.id),
    programId: String(r.program_id),
    userId: r.user_id ? String(r.user_id) : undefined,
    sortOrder: Number(r.sort_order || 1),
    fullName: String(r.full_name || ""),
    jobLevel: String(r.job_level || ""),
    soName: String(r.so_name || ""),
    scores: safeJsonParse<Record<string, SessionScoreInput>>(r.scores_json, {}),
    trainerNotes: r.trainer_notes ? String(r.trainer_notes) : undefined,
    certificateNumber: r.certificate_number ? String(r.certificate_number) : undefined,
    verificationCode: r.verification_code ? String(r.verification_code) : undefined,
    certificateIssuedAt: r.certificate_issued_at ? String(r.certificate_issued_at) : undefined,
    certificateStatus:
      st === "valid" || st === "revoked" ? st : "not_issued",
    certificateRevokedReason: r.certificate_revoked_reason
      ? String(r.certificate_revoked_reason)
      : undefined,
    certificateShowQr: Number(r.certificate_show_qr ?? 1) !== 0,
    bulkBatchId: r.bulk_batch_id ? String(r.bulk_batch_id) : undefined,
    updatedBy: r.updated_by ? String(r.updated_by) : undefined,
    createdAt: String(r.created_at || formatDateTimeNow()),
    updatedAt: String(r.updated_at || formatDateTimeNow()),
  };
}

function programToDbRow(p: ParticipantReportProgram, includeSourceCols = true) {
  const base: Record<string, unknown> = {
    id: p.id,
    program_code: p.programCode ?? null,
    title: p.title,
    subtitle: p.subtitle ?? null,
    category: p.category,
    target_department: p.targetDepartment,
    total_duration_label: p.totalDurationLabel ?? null,
    learning_objectives_json: JSON.stringify(p.learningObjectives || []),
    scoring_config_json: JSON.stringify(normalizeScoringConfig(p.scoringConfig)),
    status: p.status,
    created_by: p.createdBy,
    created_by_name: p.createdByName ?? null,
    updated_by: p.updatedBy ?? null,
    created_at: p.createdAt,
    updated_at: p.updatedAt,
  };
  if (includeSourceCols) {
    base.source_type = p.sourceType ?? "manual";
    base.source_id = p.sourceId ?? null;
  }
  return base;
}

function sessionToDbRow(s: ParticipantReportSession) {
  return {
    id: s.id,
    program_id: s.programId,
    session_order: s.sessionOrder,
    phase_name: s.phaseName ?? null,
    session_label: s.sessionLabel,
    session_date: s.sessionDate ?? null,
    time_range: s.timeRange ?? null,
    duration_minutes: s.durationMinutes,
    topic_title: s.topicTitle,
    speaker_name: s.speakerName ?? null,
    task_title: s.taskTitle ?? null,
    task_duration_minutes: s.taskDurationMinutes ?? null,
    learning_method: s.learningMethod ?? null,
    media_tools: s.mediaTools ?? null,
    evaluation_type: s.evaluationType ?? null,
    detail_activity: s.detailActivity ?? null,
    created_at: s.createdAt,
  };
}

function entryToDbRow(e: ParticipantReportEntry, includeBulkBatchCol = true) {
  const base: Record<string, unknown> = {
    id: e.id,
    program_id: e.programId,
    user_id: e.userId ?? null,
    sort_order: e.sortOrder,
    full_name: e.fullName,
    job_level: e.jobLevel,
    so_name: e.soName,
    scores_json: JSON.stringify(e.scores || {}),
    trainer_notes: e.trainerNotes ?? null,
    certificate_number: e.certificateNumber ?? null,
    verification_code: e.verificationCode ?? null,
    certificate_issued_at: e.certificateIssuedAt ?? null,
    certificate_status: e.certificateStatus,
    certificate_revoked_reason: e.certificateRevokedReason ?? null,
    certificate_show_qr: e.certificateShowQr ? 1 : 0,
    updated_by: e.updatedBy ?? null,
    created_at: e.createdAt,
    updated_at: e.updatedAt,
  };
  if (includeBulkBatchCol) {
    base.bulk_batch_id = e.bulkBatchId ?? null;
  }
  return base;
}

function mapBulkBatchRow(r: Record<string, unknown>): ParticipantReportBulkBatch {
  const bType = String(r.batch_type || "csv_import") as ParticipantReportBulkBatchType;
  const bStatus = String(r.status || "Committed") as ParticipantReportBulkBatchStatus;
  return {
    id: String(r.id),
    programId: String(r.program_id),
    batchCode: String(r.batch_code || "BULK-PR-001"),
    batchType: [
      "csv_import",
      "score_update",
      "cert_issue_bulk",
      "cert_revoke_bulk",
      "bulk_edit",
      "bulk_delete",
    ].includes(bType)
      ? bType
      : "csv_import",
    fileName: r.file_name ? String(r.file_name) : undefined,
    rowCount: Number(r.row_count || 0),
    entryIds: safeJsonParse<string[]>(r.entry_ids_json, []),
    payloadSnapshot: safeJsonParse<Record<string, unknown>>(r.payload_snapshot_json, {}),
    status: ["Committed", "Edited", "Reverted"].includes(bStatus) ? bStatus : "Committed",
    notes: r.notes ? String(r.notes) : undefined,
    createdBy: String(r.created_by || "system"),
    createdByName: r.created_by_name ? String(r.created_by_name) : undefined,
    updatedBy: r.updated_by ? String(r.updated_by) : undefined,
    createdAt: String(r.created_at || formatDateTimeNow()),
    updatedAt: String(r.updated_at || formatDateTimeNow()),
  };
}

function bulkBatchToDbRow(b: ParticipantReportBulkBatch) {
  return {
    id: b.id,
    program_id: b.programId,
    batch_code: b.batchCode,
    batch_type: b.batchType,
    file_name: b.fileName ?? null,
    row_count: b.rowCount,
    entry_ids_json: JSON.stringify(b.entryIds || []),
    payload_snapshot_json: JSON.stringify(b.payloadSnapshot || {}),
    status: b.status,
    notes: b.notes ?? null,
    created_by: b.createdBy,
    created_by_name: b.createdByName ?? null,
    updated_by: b.updatedBy ?? null,
    created_at: b.createdAt,
    updated_at: b.updatedAt,
  };
}

async function detectBulkTableStorage(): Promise<boolean> {
  try {
    await supabaseSelectAll<Record<string, unknown>>("participant_report_bulk_batches", {
      select: "id",
    });
    return true;
  } catch (err) {
    if (isMissingSchemaError(err)) return false;
    throw err;
  }
}

async function readMetaBulkBatches(): Promise<ParticipantReportBulkBatch[]> {
  try {
    const row = await supabaseSelectSingle<{ meta_value: string }>("system_meta", {
      select: "meta_value",
      filters: [["meta_key", `eq.${META_PR_BULK_KEY}`]],
    });
    if (!row?.meta_value) return [];
    const parsed = safeJsonParse<ParticipantReportBulkBatch[]>(row.meta_value, []);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeMetaBulkBatches(batches: ParticipantReportBulkBatch[]): Promise<void> {
  await supabaseUpsert(
    "system_meta",
    [
      {
        meta_key: META_PR_BULK_KEY,
        meta_value: JSON.stringify(batches.slice(0, 200)),
        updated_at: new Date().toISOString(),
      },
    ],
    "meta_key"
  );
}

export async function listBulkBatchesForProgram(programId: string): Promise<{
  batches: ParticipantReportBulkBatch[];
  bulkStorageMode: "tables" | "meta_fallback";
}> {
  const useBulkTable = await detectBulkTableStorage();
  if (useBulkTable) {
    const rows = await supabaseSelectAll<Record<string, unknown>>(
      "participant_report_bulk_batches",
      {
        filters: [["program_id", `eq.${programId}`]],
        order: "created_at.desc",
      }
    );
    return {
      batches: rows.map(mapBulkBatchRow),
      bulkStorageMode: "tables",
    };
  }
  const all = await readMetaBulkBatches();
  return {
    batches: all
      .filter((b) => b.programId === programId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    bulkStorageMode: "meta_fallback",
  };
}

export async function allocateNextBulkBatchCode(programId: string): Promise<string> {
  const seq = await allocateAtomicSerial(
    `lms_pr_bulk_batch_seq_${programId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24)}`,
    1
  );
  return `BULK-PR-${String(seq).padStart(3, "0")}`;
}

export async function upsertBulkBatchInStore(
  batch: ParticipantReportBulkBatch
): Promise<ParticipantReportBulkBatch> {
  const useBulkTable = await detectBulkTableStorage();
  if (useBulkTable) {
    await supabaseUpsert(
      "participant_report_bulk_batches",
      [bulkBatchToDbRow(batch)],
      "id"
    );
    return batch;
  }
  const all = await readMetaBulkBatches();
  const idx = all.findIndex((item) => item.id === batch.id);
  if (idx >= 0) all[idx] = batch;
  else all.unshift(batch);
  await writeMetaBulkBatches(all);
  return batch;
}

export async function deleteBulkBatchInStore(
  programId: string,
  batchId: string
): Promise<boolean> {
  const useBulkTable = await detectBulkTableStorage();
  if (useBulkTable) {
    await supabaseDelete("participant_report_bulk_batches", [
      ["id", `eq.${batchId}`],
      ["program_id", `eq.${programId}`],
    ]);
    return true;
  }
  const all = await readMetaBulkBatches();
  const prevLen = all.length;
  const next = all.filter((b) => !(b.id === batchId && b.programId === programId));
  if (next.length === prevLen) return false;
  await writeMetaBulkBatches(next);
  return true;
}

async function detectTableStorage(): Promise<boolean> {
  try {
    await supabaseSelectAll<Record<string, unknown>>("participant_report_programs", {
      select: "id",
    });
    return true;
  } catch (err) {
    if (isMissingSchemaError(err)) return false;
    throw err;
  }
}

async function readFullRawStore(): Promise<{
  useTables: boolean;
  programs: ParticipantReportProgram[];
  sessions: ParticipantReportSession[];
  entries: ParticipantReportEntry[];
}> {
  const useTables = await detectTableStorage();
  if (useTables) {
    const [pRows, sRows, eRows] = await Promise.all([
      supabaseSelectAll<Record<string, unknown>>("participant_report_programs", {
        order: "updated_at.desc,created_at.desc",
      }),
      supabaseSelectAll<Record<string, unknown>>("participant_report_sessions", {
        order: "session_order.asc",
      }),
      supabaseSelectAll<Record<string, unknown>>("participant_report_entries", {
        order: "sort_order.asc",
      }),
    ]);
    return {
      useTables: true,
      programs: pRows.map(mapProgramRow),
      sessions: sRows.map(mapSessionRow),
      entries: eRows.map(mapEntryRow),
    };
  }
  const meta = await readMetaStore();
  return { useTables: false, ...meta };
}

async function writeSeedIfNeverSeeded(): Promise<{
  useTables: boolean;
  programs: ParticipantReportProgram[];
  sessions: ParticipantReportSession[];
  entries: ParticipantReportEntry[];
}> {
  const store = await readFullRawStore();
  if (store.programs.length > 0) return store;

  const alreadySeeded = await hasSeededFlag();
  if (alreadySeeded) return store;

  const seed = buildLeadershipSupervisorSeed();
  if (store.useTables) {
    await supabaseUpsert("participant_report_programs", [programToDbRow(seed.program)], "id");
    await supabaseUpsert(
      "participant_report_sessions",
      seed.sessions.map(sessionToDbRow),
      "id"
    );
    await supabaseUpsert(
      "participant_report_entries",
      seed.entries.map((e) => entryToDbRow(e, true)),
      "id"
    ).catch(async (err) => {
      if (!isMissingSchemaError(err)) throw err;
      await supabaseUpsert(
        "participant_report_entries",
        seed.entries.map((e) => entryToDbRow(e, false)),
        "id"
      );
    });
  } else {
    await writeMetaStore({
      programs: [seed.program],
      sessions: seed.sessions,
      entries: seed.entries,
    });
  }
  await markSeededFlag();
  return {
    useTables: store.useTables,
    programs: [seed.program],
    sessions: seed.sessions,
    entries: seed.entries,
  };
}

export async function ensureSampleProgramLoaded(
  actor: UserAccount
): Promise<ParticipantReportProgram> {
  const store = await readFullRawStore();
  const seed = buildLeadershipSupervisorSeed();
  const existing = store.programs.find((p) => p.id === seed.program.id);
  const now = formatDateTimeNow();

  const programToSave: ParticipantReportProgram = existing
    ? { ...existing, updatedAt: now, updatedBy: actor.id }
    : { ...seed.program, createdBy: actor.id, createdByName: actor.fullName, updatedAt: now };

  if (store.useTables) {
    await supabaseUpsert("participant_report_programs", [programToDbRow(programToSave)], "id");
    await supabaseUpsert("participant_report_sessions", seed.sessions.map(sessionToDbRow), "id");
    if (!existing) {
      await supabaseUpsert(
        "participant_report_entries",
        seed.entries.map((e) => entryToDbRow(e, true)),
        "id"
      ).catch(async (err) => {
        if (!isMissingSchemaError(err)) throw err;
        await supabaseUpsert(
          "participant_report_entries",
          seed.entries.map((e) => entryToDbRow(e, false)),
          "id"
        );
      });
    }
  } else {
    const nextPrograms = store.programs.filter((p) => p.id !== programToSave.id);
    nextPrograms.unshift(programToSave);
    const nextSessions = store.sessions.filter((s) => s.programId !== programToSave.id);
    nextSessions.push(...seed.sessions);
    const nextEntries = existing
      ? store.entries
      : [...store.entries.filter((e) => e.programId !== programToSave.id), ...seed.entries];
    await writeMetaStore({
      programs: nextPrograms,
      sessions: nextSessions,
      entries: nextEntries,
    });
  }
  await markSeededFlag();
  return programToSave;
}

export function doesEntryBelongToTrainee(
  entry: ParticipantReportEntry,
  actor: Pick<UserAccount, "id" | "fullName">
): boolean {
  if (entry.userId && actor.id && entry.userId === actor.id) return true;
  if (!entry.userId && actor.fullName) {
    return (
      entry.fullName.trim().toLowerCase() === actor.fullName.trim().toLowerCase()
    );
  }
  return false;
}

export async function listParticipantReportProgramsForActor(
  actor: UserAccount
): Promise<{
  programs: ProgramSummaryDTO[];
  storageMode: "tables" | "meta_fallback";
}> {
  const store = await writeSeedIfNeverSeeded();
  const isTrainee = actor.role === "trainee";

  const sessionsByProg = new Map<string, ParticipantReportSession[]>();
  for (const s of store.sessions) {
    const arr = sessionsByProg.get(s.programId) || [];
    arr.push(s);
    sessionsByProg.set(s.programId, arr);
  }
  const entriesByProg = new Map<string, ParticipantReportEntry[]>();
  for (const e of store.entries) {
    const arr = entriesByProg.get(e.programId) || [];
    arr.push(e);
    entriesByProg.set(e.programId, arr);
  }

  const summaries: ProgramSummaryDTO[] = [];
  for (const prog of store.programs) {
    const pSessions = (sessionsByProg.get(prog.id) || []).sort(
      (a, b) => a.sessionOrder - b.sessionOrder
    );
    const allEntries = entriesByProg.get(prog.id) || [];
    const scopedEntries = isTrainee
      ? allEntries.filter((e) => doesEntryBelongToTrainee(e, actor))
      : allEntries;

    if (isTrainee && scopedEntries.length === 0) {
      continue;
    }

    const { kpi } = computeProgramMetricsAndKpi(scopedEntries, pSessions, prog.scoringConfig);
    summaries.push({
      ...prog,
      sessionCount: pSessions.length,
      participantCount: kpi.totalParticipants,
      highestScore: kpi.highestScore,
      lowestScore: kpi.lowestScore,
      averageScore: kpi.averageScore,
      passedCount: kpi.passedCount,
      failedCount: kpi.failedCount,
      issuedCertCount: kpi.issuedCertCount,
    });
  }

  summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return {
    programs: summaries,
    storageMode: store.useTables ? "tables" : "meta_fallback",
  };
}

export async function getParticipantReportDetailForActor(params: {
  actor: UserAccount;
  programId: string;
}): Promise<ParticipantReportProgramDetail | null> {
  const store = await writeSeedIfNeverSeeded();
  const program = store.programs.find((p) => p.id === params.programId);
  if (!program) return null;

  const sessions = store.sessions
    .filter((s) => s.programId === program.id)
    .sort((a, b) => a.sessionOrder - b.sessionOrder);
  const allEntries = store.entries
    .filter((e) => e.programId === program.id)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.fullName.localeCompare(b.fullName));

  const isTrainee = params.actor.role === "trainee";
  const scopedEntries = isTrainee
    ? allEntries.filter((e) => doesEntryBelongToTrainee(e, params.actor))
    : allEntries;

  if (isTrainee && scopedEntries.length === 0) {
    return null;
  }

  const { metricsByEntryId, kpi } = computeProgramMetricsAndKpi(
    scopedEntries,
    sessions,
    program.scoringConfig
  );

  return {
    program,
    sessions,
    entries: scopedEntries,
    metricsByEntryId,
    kpi,
  };
}

/* ============================================================================
 * MUTATIONS (Enforced Editor Role at API layer)
 * ========================================================================== */
export async function readRawParticipantReportStore(): Promise<{
  useTables: boolean;
  programs: ParticipantReportProgram[];
  sessions: ParticipantReportSession[];
  entries: ParticipantReportEntry[];
}> {
  return readFullRawStore();
}

export async function upsertProgramInStore(
  program: ParticipantReportProgram,
  initialSessions?: ParticipantReportSession[]
): Promise<ParticipantReportProgram> {
  const useTables = await detectTableStorage();
  if (useTables) {
    try {
      await supabaseUpsert(
        "participant_report_programs",
        [programToDbRow(program, true)],
        "id"
      );
    } catch (err) {
      if (!isMissingSchemaError(err)) throw err;
      await supabaseUpsert(
        "participant_report_programs",
        [programToDbRow(program, false)],
        "id"
      );
    }
    if (initialSessions && initialSessions.length > 0) {
      await supabaseUpsert(
        "participant_report_sessions",
        initialSessions.map(sessionToDbRow),
        "id"
      );
    }
    return program;
  }
  const meta = await readMetaStore();
  const idx = meta.programs.findIndex((p) => p.id === program.id);
  if (idx >= 0) meta.programs[idx] = program;
  else meta.programs.unshift(program);
  if (initialSessions && initialSessions.length > 0) {
    const existingIds = new Set(meta.sessions.map((s) => s.id));
    for (const s of initialSessions) {
      if (!existingIds.has(s.id)) meta.sessions.push(s);
    }
  }
  await writeMetaStore(meta);
  return program;
}

export async function upsertProgramBundleInStore(params: {
  program: ParticipantReportProgram;
  sessions: ParticipantReportSession[];
  entries: ParticipantReportEntry[];
  removeSessionIds?: string[];
}): Promise<void> {
  const { program, sessions, entries, removeSessionIds = [] } = params;
  const useTables = await detectTableStorage();
  if (useTables) {
    try {
      await supabaseUpsert(
        "participant_report_programs",
        [programToDbRow(program, true)],
        "id"
      );
    } catch (err) {
      if (!isMissingSchemaError(err)) throw err;
      await supabaseUpsert(
        "participant_report_programs",
        [programToDbRow(program, false)],
        "id"
      );
    }
    if (sessions.length > 0) {
      await supabaseUpsert(
        "participant_report_sessions",
        sessions.map(sessionToDbRow),
        "id"
      );
    }
    if (entries.length > 0) {
      try {
        await supabaseUpsert(
          "participant_report_entries",
          entries.map((e) => entryToDbRow(e, true)),
          "id"
        );
      } catch (err) {
        if (!isMissingSchemaError(err)) throw err;
        await supabaseUpsert(
          "participant_report_entries",
          entries.map((e) => entryToDbRow(e, false)),
          "id"
        );
      }
    }
    for (const sid of removeSessionIds) {
      await supabaseDelete("participant_report_sessions", [
        ["id", `eq.${sid}`],
        ["program_id", `eq.${program.id}`],
      ]).catch(() => undefined);
    }
    return;
  }

  const meta = await readMetaStore();
  const pIdx = meta.programs.findIndex((p) => p.id === program.id);
  if (pIdx >= 0) meta.programs[pIdx] = program;
  else meta.programs.unshift(program);

  const rmSet = new Set(removeSessionIds);
  const sMap = new Map(
    meta.sessions
      .filter((s) => !(s.programId === program.id && rmSet.has(s.id)))
      .map((s) => [s.id, s])
  );
  for (const s of sessions) sMap.set(s.id, s);
  meta.sessions = Array.from(sMap.values());

  const eMap = new Map(meta.entries.map((e) => [e.id, e]));
  for (const e of entries) eMap.set(e.id, e);
  meta.entries = Array.from(eMap.values());

  await writeMetaStore(meta);
}

export async function deleteProgramInStore(programId: string): Promise<boolean> {
  const useTables = await detectTableStorage();
  if (useTables) {
    await supabaseDelete("participant_report_entries", [["program_id", `eq.${programId}`]]).catch(() => undefined);
    await supabaseDelete("participant_report_sessions", [["program_id", `eq.${programId}`]]).catch(() => undefined);
    await supabaseDelete("participant_report_programs", [["id", `eq.${programId}`]]);
    return true;
  }
  const meta = await readMetaStore();
  const prevLen = meta.programs.length;
  meta.programs = meta.programs.filter((p) => p.id !== programId);
  meta.sessions = meta.sessions.filter((s) => s.programId !== programId);
  meta.entries = meta.entries.filter((e) => e.programId !== programId);
  if (meta.programs.length === prevLen) return false;
  await writeMetaStore(meta);
  return true;
}

export async function upsertSessionInStore(
  session: ParticipantReportSession
): Promise<ParticipantReportSession> {
  const useTables = await detectTableStorage();
  if (useTables) {
    await supabaseUpsert("participant_report_sessions", [sessionToDbRow(session)], "id");
    await supabaseUpdate(
      "participant_report_programs",
      [["id", `eq.${session.programId}`]],
      { updated_at: formatDateTimeNow() }
    ).catch(() => undefined);
    return session;
  }
  const meta = await readMetaStore();
  const idx = meta.sessions.findIndex((s) => s.id === session.id);
  if (idx >= 0) meta.sessions[idx] = session;
  else meta.sessions.push(session);
  const p = meta.programs.find((item) => item.id === session.programId);
  if (p) p.updatedAt = formatDateTimeNow();
  await writeMetaStore(meta);
  return session;
}

export async function deleteSessionInStore(
  programId: string,
  sessionId: string
): Promise<boolean> {
  const useTables = await detectTableStorage();
  if (useTables) {
    await supabaseDelete("participant_report_sessions", [
      ["id", `eq.${sessionId}`],
      ["program_id", `eq.${programId}`],
    ]);
    await supabaseUpdate(
      "participant_report_programs",
      [["id", `eq.${programId}`]],
      { updated_at: formatDateTimeNow() }
    ).catch(() => undefined);
    return true;
  }
  const meta = await readMetaStore();
  const prevLen = meta.sessions.length;
  meta.sessions = meta.sessions.filter(
    (s) => !(s.id === sessionId && s.programId === programId)
  );
  if (meta.sessions.length === prevLen) return false;
  const p = meta.programs.find((item) => item.id === programId);
  if (p) p.updatedAt = formatDateTimeNow();
  await writeMetaStore(meta);
  return true;
}

export async function upsertEntriesInStore(
  programId: string,
  entries: ParticipantReportEntry[]
): Promise<ParticipantReportEntry[]> {
  if (entries.length === 0) return [];
  const useTables = await detectTableStorage();
  const now = formatDateTimeNow();
  if (useTables) {
    try {
      await supabaseUpsert(
        "participant_report_entries",
        entries.map((e) => entryToDbRow(e, true)),
        "id"
      );
    } catch (err) {
      if (!isMissingSchemaError(err)) throw err;
      await supabaseUpsert(
        "participant_report_entries",
        entries.map((e) => entryToDbRow(e, false)),
        "id"
      );
    }
    await supabaseUpdate(
      "participant_report_programs",
      [["id", `eq.${programId}`]],
      { updated_at: now }
    ).catch(() => undefined);
    return entries;
  }
  const meta = await readMetaStore();
  const map = new Map(meta.entries.map((e) => [e.id, e]));
  for (const e of entries) map.set(e.id, e);
  meta.entries = Array.from(map.values());
  const p = meta.programs.find((item) => item.id === programId);
  if (p) p.updatedAt = now;
  await writeMetaStore(meta);
  return entries;
}

export async function deleteEntryInStore(
  programId: string,
  entryId: string
): Promise<boolean> {
  const useTables = await detectTableStorage();
  if (useTables) {
    await supabaseDelete("participant_report_entries", [
      ["id", `eq.${entryId}`],
      ["program_id", `eq.${programId}`],
    ]);
    await supabaseUpdate(
      "participant_report_programs",
      [["id", `eq.${programId}`]],
      { updated_at: formatDateTimeNow() }
    ).catch(() => undefined);
    return true;
  }
  const meta = await readMetaStore();
  const prevLen = meta.entries.length;
  meta.entries = meta.entries.filter(
    (e) => !(e.id === entryId && e.programId === programId)
  );
  if (meta.entries.length === prevLen) return false;
  const p = meta.programs.find((item) => item.id === programId);
  if (p) p.updatedAt = formatDateTimeNow();
  await writeMetaStore(meta);
  return true;
}

export async function deleteEntriesBulkInStore(
  programId: string,
  entryIds: string[]
): Promise<number> {
  if (entryIds.length === 0) return 0;
  const idSet = new Set(entryIds);
  const useTables = await detectTableStorage();
  if (useTables) {
    for (const entryId of idSet) {
      await supabaseDelete("participant_report_entries", [
        ["id", `eq.${entryId}`],
        ["program_id", `eq.${programId}`],
      ]);
    }
    await supabaseUpdate(
      "participant_report_programs",
      [["id", `eq.${programId}`]],
      { updated_at: formatDateTimeNow() }
    ).catch(() => undefined);
    return idSet.size;
  }
  const meta = await readMetaStore();
  const prevLen = meta.entries.length;
  meta.entries = meta.entries.filter(
    (e) => !(e.programId === programId && idSet.has(e.id))
  );
  const removed = prevLen - meta.entries.length;
  if (removed > 0) {
    const p = meta.programs.find((item) => item.id === programId);
    if (p) p.updatedAt = formatDateTimeNow();
    await writeMetaStore(meta);
  }
  return removed;
}

export async function allocateNextParticipantCertIdentity(params: {
  seriesCode: string;
  issuedAt: string;
  existingNumbers: Set<string>;
}): Promise<{ certificateNumber: string; verificationCode: string }> {
  const cleanSeries =
    String(params.seriesCode || "SER-PST")
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9-]+/g, "-") || "SER-PST";
  let maxSeq = 0;
  for (const num of params.existingNumbers) {
    const m = num.match(new RegExp(`^(\\d+)\\/${cleanSeries.replace(/-/g, "\\-")}\\/`, "i"));
    if (m) {
      const seq = Number(m[1]);
      if (Number.isInteger(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  const metaKey = `${META_PR_SERIAL_PREFIX}${cleanSeries.toLowerCase()}`;
  let seq = await allocateAtomicSerial(metaKey, maxSeq + 1);
  let candidate = formatParticipantCertSerial(seq, cleanSeries, params.issuedAt);
  while (params.existingNumbers.has(candidate.toUpperCase())) {
    seq += 1;
    candidate = formatParticipantCertSerial(seq, cleanSeries, params.issuedAt);
  }
  params.existingNumbers.add(candidate.toUpperCase());
  const verificationCode = `PR-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
  return { certificateNumber: candidate, verificationCode };
}

export async function findAllExistingCertNumbers(): Promise<Set<string>> {
  const store = await readFullRawStore();
  const set = new Set<string>();
  for (const e of store.entries) {
    if (e.certificateNumber) set.add(e.certificateNumber.toUpperCase());
  }
  return set;
}

/**
 * Lookup helper used by public `/api/certificates/verify` endpoint so
 * participant report certificates can be verified by serial or QR code.
 */
export async function findParticipantReportCertByCodePublic(codeOrSerial: string): Promise<{
  program: ParticipantReportProgram;
  entry: ParticipantReportEntry;
  finalScore: number;
  category: string;
  status: string;
} | null> {
  const clean = String(codeOrSerial || "").trim().toUpperCase();
  if (!clean) return null;
  const store = await readFullRawStore();
  const entry = store.entries.find(
    (e) =>
      (e.certificateNumber && e.certificateNumber.toUpperCase() === clean) ||
      (e.verificationCode && e.verificationCode.toUpperCase() === clean)
  );
  if (!entry || entry.certificateStatus === "not_issued") return null;
  const program = store.programs.find((p) => p.id === entry.programId);
  if (!program) return null;
  const sessions = store.sessions
    .filter((s) => s.programId === program.id)
    .sort((a, b) => a.sessionOrder - b.sessionOrder);
  const { metricsByEntryId } = computeProgramMetricsAndKpi(
    [entry],
    sessions,
    program.scoringConfig
  );
  const m = metricsByEntryId[entry.id];
  return {
    program,
    entry,
    finalScore: m?.finalScore ?? 0,
    category: m?.category ?? "Sufficient",
    status: m?.status ?? "Done",
  };
}
