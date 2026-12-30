import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { formatDateTimeNow } from "@/lib/lms-engine";
import { hasPermission } from "@/lib/lms-rbac";
import { sanitizePlainText } from "@/lib/lms-validation";
import { readFullSnapshotFromDb } from "@/lib/server-db";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import { ensureAllModulesAndFutureLeadersSyncedOnce } from "@/lib/server-participant-report-sync";
import {
  isSameOriginRequest,
  rateLimiter,
  readJsonBodyBounded,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";
import {
  allocateNextBulkBatchCode,
  allocateNextParticipantCertIdentity,
  deleteBulkBatchInStore,
  deleteEntriesBulkInStore,
  deleteEntryInStore,
  deleteProgramInStore,
  deleteSessionInStore,
  ensureSampleProgramLoaded,
  findAllExistingCertNumbers,
  getParticipantReportDetailForActor,
  listBulkBatchesForProgram,
  listParticipantReportProgramsForActor,
  upsertBulkBatchInStore,
  upsertEntriesInStore,
  upsertProgramInStore,
  upsertSessionInStore,
} from "@/lib/server-participant-reports-store";
import {
  DEFAULT_SCORING_CONFIG,
  computeNextProgramCode,
  normalizeScoringConfig,
  sanitizeRealityScore,
  type ParticipantReportBulkBatch,
  type ParticipantReportCertStatus,
  type ParticipantReportEntry,
  type ParticipantReportProgram,
  type ParticipantReportProgramStatus,
  type ParticipantReportSession,
  type ProgramScoringConfig,
  type SessionScoreInput,
} from "@/lib/participant-reports-types";

export const dynamic = "force-dynamic";

const ALLOWED_PROG_STATUS = new Set<ParticipantReportProgramStatus>([
  "Draft",
  "Active",
  "Completed",
  "Archived",
]);

function canEdit(role: string): boolean {
  return hasPermission(role as Parameters<typeof hasPermission>[0], "edit_participant_reports");
}

function canView(role: string): boolean {
  return hasPermission(role as Parameters<typeof hasPermission>[0], "view_participant_reports");
}

export async function GET(request: Request) {
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }
  if (!canView(actor.role)) {
    return NextResponse.json({ ok: false, error: "Forbidden." }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const requestedProgramId = (searchParams.get("programId") || "").trim();

  try {
    const snapForSync = await readFullSnapshotFromDb({ forceFresh: false }).catch(
      () => null
    );
    if (snapForSync && actor.role !== "trainee") {
      await ensureAllModulesAndFutureLeadersSyncedOnce({
        snap: snapForSync,
        actor,
      }).catch((err) => console.error("[PR_BACKFILL_ERROR]", err));
    }
    const { programs, storageMode } = await listParticipantReportProgramsForActor(actor);
    const activeProgramId =
      requestedProgramId && programs.some((p) => p.id === requestedProgramId)
        ? requestedProgramId
        : programs[0]?.id || "";

    const detail = activeProgramId
      ? await getParticipantReportDetailForActor({
          actor,
          programId: activeProgramId,
        })
      : null;

    if (requestedProgramId && !detail) {
      return NextResponse.json(
        { ok: false, error: "Program tidak ditemukan atau di luar cakupan akses Anda." },
        { status: 404 }
      );
    }

    const editorMode = canEdit(actor.role);
    const bulkInfo =
      activeProgramId && !["trainee"].includes(actor.role)
        ? await listBulkBatchesForProgram(activeProgramId).catch(() => ({
            batches: [] as ParticipantReportBulkBatch[],
            bulkStorageMode: "meta_fallback" as const,
          }))
        : { batches: [] as ParticipantReportBulkBatch[], bulkStorageMode: "meta_fallback" as const };

    let lmsUsers: Array<{
      id: string;
      fullName: string;
      role: string;
      division?: string;
      placementName?: string;
      jobLevelName?: string;
    }> = [];

    if (editorMode) {
      const snap = await readFullSnapshotFromDb({ forceFresh: false }).catch(() => null);
      if (snap) {
        const placementMap = new Map(snap.placements.map((p) => [p.id, p.placementName]));
        const levelMap = new Map(snap.jobLevels.map((l) => [l.id, l.levelName]));
        const posMap = new Map(snap.jobPositions.map((p) => [p.id, p.positionName]));
        lmsUsers = snap.users
          .filter((u) => u.isActive && u.role === "trainee")
          .map((u) => ({
            id: u.id,
            fullName: u.fullName,
            role: u.role,
            division: u.division || (u.jobPositionId ? posMap.get(u.jobPositionId) : undefined),
            placementName: u.placementId ? placementMap.get(u.placementId) : undefined,
            jobLevelName:
              (u.jobPositionId ? posMap.get(u.jobPositionId) : undefined) ||
              (u.jobLevelId ? levelMap.get(u.jobLevelId) : undefined),
          }))
          .sort((a, b) => a.fullName.localeCompare(b.fullName));
      }
    }

    return NextResponse.json(
      {
        ok: true,
        canEdit: editorMode,
        roleMode: editorMode ? "editor" : "viewer",
        storageMode,
        bulkStorageMode: bulkInfo.bulkStorageMode,
        bulkBatches: bulkInfo.batches,
        programs,
        detail,
        lmsUsers,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[PARTICIPANT_REPORTS_GET_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal memuat data sertifikat dan rapor peserta." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request) || !verifyCsrfDoubleSubmit(request)) {
    return NextResponse.json(
      { ok: false, error: "Validasi origin atau token CSRF gagal." },
      { status: 403 }
    );
  }
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }
  // STRICT: Only Admin & Trainer may mutate Participant Reports & Certificates
  if (!canEdit(actor.role)) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Akses ditolak: hanya Admin dan Trainer yang dapat mengedit program, nilai, rapor, dan sertifikat peserta. Role Head Admin & Trainee bersifat Viewer.",
      },
      { status: 403 }
    );
  }

  const rl = rateLimiter.check(`pr-post:${actor.id}`, 120, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Terlalu banyak permintaan. Tunggu sebentar." },
      { status: 429 }
    );
  }

  const parsed = await readJsonBodyBounded(request, 2 * 1024 * 1024);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.data as Record<string, unknown>;
  const operation = String(body.operation || "").trim();
  const now = formatDateTimeNow();
  const todayIso = now.slice(0, 10);

  try {
    if (operation === "load_sample_program") {
      const prog = await ensureSampleProgramLoaded(actor);
      const detail = await getParticipantReportDetailForActor({ actor, programId: prog.id });
      return NextResponse.json({ ok: true, program: prog, detail });
    }

    if (operation === "create_program") {
      const title = sanitizePlainText(body.title, 240);
      if (!title) {
        return NextResponse.json({ ok: false, error: "Judul program wajib diisi." }, { status: 400 });
      }
      const progId = `pr-prog-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;
      const rawStatus = sanitizePlainText(body.status, 32) as ParticipantReportProgramStatus;
      const status: ParticipantReportProgramStatus = ALLOWED_PROG_STATUS.has(rawStatus)
        ? rawStatus
        : "Active";
      const scoringConfig = normalizeScoringConfig(
        (body.scoringConfig as Partial<ProgramScoringConfig>) || DEFAULT_SCORING_CONFIG
      );
      const rawObjs = Array.isArray(body.learningObjectives)
        ? body.learningObjectives
        : [];
      const learningObjectives = rawObjs
        .map((x) => sanitizePlainText(x, 300))
        .filter(Boolean);

      const categoryVal =
        sanitizePlainText(body.category, 120) || "Blended/Mixed Category (BLD)";
      const targetDepartmentVal =
        sanitizePlainText(body.targetDepartment, 120) || "Operations & Logistics (OPS)";
      let programCodeVal = sanitizePlainText(body.programCode, 64);
      if (!programCodeVal) {
        const existingList = await listParticipantReportProgramsForActor(actor).catch(() => ({
          programs: [],
          storageMode: "meta_fallback" as const,
        }));
        programCodeVal = computeNextProgramCode(
          existingList.programs,
          categoryVal,
          targetDepartmentVal
        );
      }

      const program: ParticipantReportProgram = {
        id: progId,
        programCode: programCodeVal,
        title,
        subtitle: sanitizePlainText(body.subtitle, 240) || undefined,
        category: categoryVal,
        targetDepartment: targetDepartmentVal,
        totalDurationLabel: sanitizePlainText(body.totalDurationLabel, 80) || undefined,
        learningObjectives,
        scoringConfig,
        status,
        createdBy: actor.id,
        createdByName: actor.fullName,
        updatedBy: actor.id,
        createdAt: now,
        updatedAt: now,
      };

      const initialSessionCount = Math.min(
        30,
        Math.max(0, Math.floor(Number(body.initialSessionCount || 0)))
      );
      const initialSessions: ParticipantReportSession[] = Array.from(
        { length: initialSessionCount },
        (_, idx) => ({
          id: `pr-sess-${Date.now()}-${idx + 1}-${crypto.randomBytes(2).toString("hex")}`,
          programId: progId,
          sessionOrder: idx + 1,
          phaseName: "FASE 1",
          sessionLabel: `Session ${idx + 1}`,
          sessionDate: undefined,
          timeRange: "13.30 - 15.00",
          durationMinutes: 90,
          topicTitle: `Materi Sesi ${idx + 1}`,
          createdAt: now,
        })
      );

      await upsertProgramInStore(program, initialSessions);
      const detail = await getParticipantReportDetailForActor({ actor, programId: progId });
      return NextResponse.json({ ok: true, program, detail }, { status: 201 });
    }

    if (operation === "update_program") {
      const programId = sanitizePlainText(body.programId, 80);
      const existingDetail = await getParticipantReportDetailForActor({ actor, programId });
      if (!existingDetail) {
        return NextResponse.json({ ok: false, error: "Program tidak ditemukan." }, { status: 404 });
      }
      const prev = existingDetail.program;
      const title =
        body.title !== undefined ? sanitizePlainText(body.title, 240) : prev.title;
      if (!title) {
        return NextResponse.json({ ok: false, error: "Judul program wajib diisi." }, { status: 400 });
      }
      const rawStatus =
        body.status !== undefined
          ? (sanitizePlainText(body.status, 32) as ParticipantReportProgramStatus)
          : prev.status;
      const nextObjectives = Array.isArray(body.learningObjectives)
        ? body.learningObjectives.map((x) => sanitizePlainText(x, 300)).filter(Boolean)
        : prev.learningObjectives;
      const updated: ParticipantReportProgram = {
        ...prev,
        programCode:
          body.programCode !== undefined
            ? sanitizePlainText(body.programCode, 64) || undefined
            : prev.programCode,
        title,
        subtitle:
          body.subtitle !== undefined
            ? sanitizePlainText(body.subtitle, 240) || undefined
            : prev.subtitle,
        category:
          body.category !== undefined
            ? sanitizePlainText(body.category, 120) || prev.category
            : prev.category,
        targetDepartment:
          body.targetDepartment !== undefined
            ? sanitizePlainText(body.targetDepartment, 120) || prev.targetDepartment
            : prev.targetDepartment,
        totalDurationLabel:
          body.totalDurationLabel !== undefined
            ? sanitizePlainText(body.totalDurationLabel, 80) || undefined
            : prev.totalDurationLabel,
        learningObjectives: nextObjectives,
        scoringConfig: body.scoringConfig
          ? normalizeScoringConfig({
              ...prev.scoringConfig,
              ...(body.scoringConfig as Partial<ProgramScoringConfig>),
            })
          : prev.scoringConfig,
        status: ALLOWED_PROG_STATUS.has(rawStatus) ? rawStatus : prev.status,
        updatedBy: actor.id,
        updatedAt: now,
      };
      await upsertProgramInStore(updated);
      const detail = await getParticipantReportDetailForActor({ actor, programId });
      return NextResponse.json({ ok: true, program: updated, detail });
    }

    if (operation === "delete_program") {
      const programId = sanitizePlainText(body.programId, 80);
      if (!programId) {
        return NextResponse.json({ ok: false, error: "ID program wajib diisi." }, { status: 400 });
      }
      const deleted = await deleteProgramInStore(programId);
      if (!deleted) {
        return NextResponse.json({ ok: false, error: "Program tidak ditemukan." }, { status: 404 });
      }
      return NextResponse.json({ ok: true });
    }

    if (operation === "upsert_session") {
      const programId = sanitizePlainText(body.programId, 80);
      const existingDetail = await getParticipantReportDetailForActor({ actor, programId });
      if (!existingDetail) {
        return NextResponse.json({ ok: false, error: "Program tidak ditemukan." }, { status: 404 });
      }
      const sessionIdRaw = sanitizePlainText(body.sessionId, 80);
      const existingSession = sessionIdRaw
        ? existingDetail.sessions.find((s) => s.id === sessionIdRaw)
        : undefined;
      const topicTitle = sanitizePlainText(body.topicTitle, 240);
      if (!topicTitle) {
        return NextResponse.json(
          { ok: false, error: "Judul topik / materi sesi wajib diisi." },
          { status: 400 }
        );
      }
      const orderNum = Number(body.sessionOrder);
      const sessionOrder =
        Number.isFinite(orderNum) && orderNum > 0
          ? Math.floor(orderNum)
          : existingSession?.sessionOrder || existingDetail.sessions.length + 1;

      const session: ParticipantReportSession = {
        id:
          existingSession?.id ||
          `pr-sess-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
        programId,
        sessionOrder,
        phaseName: sanitizePlainText(body.phaseName, 160) || undefined,
        sessionLabel:
          sanitizePlainText(body.sessionLabel, 80) || `Session ${sessionOrder}`,
        sessionDate: sanitizePlainText(body.sessionDate, 40) || undefined,
        timeRange: sanitizePlainText(body.timeRange, 64) || undefined,
        durationMinutes: Math.max(
          0,
          Math.min(1440, Math.round(Number(body.durationMinutes ?? 90) || 0))
        ),
        topicTitle,
        speakerName: sanitizePlainText(body.speakerName, 160) || undefined,
        taskTitle: sanitizePlainText(body.taskTitle, 240) || undefined,
        taskDurationMinutes:
          body.taskDurationMinutes !== undefined && body.taskDurationMinutes !== ""
            ? Math.max(0, Math.round(Number(body.taskDurationMinutes) || 0))
            : undefined,
        learningMethod: sanitizePlainText(body.learningMethod, 240) || undefined,
        mediaTools: sanitizePlainText(body.mediaTools, 240) || undefined,
        evaluationType: sanitizePlainText(body.evaluationType, 160) || undefined,
        detailActivity: sanitizePlainText(body.detailActivity, 1000) || undefined,
        createdAt: existingSession?.createdAt || now,
      };
      await upsertSessionInStore(session);
      const detail = await getParticipantReportDetailForActor({ actor, programId });
      return NextResponse.json({ ok: true, session, detail });
    }

    if (operation === "delete_session") {
      const programId = sanitizePlainText(body.programId, 80);
      const sessionId = sanitizePlainText(body.sessionId, 80);
      if (!programId || !sessionId) {
        return NextResponse.json({ ok: false, error: "ID sesi tidak valid." }, { status: 400 });
      }
      await deleteSessionInStore(programId, sessionId);
      const detail = await getParticipantReportDetailForActor({ actor, programId });
      return NextResponse.json({ ok: true, detail });
    }

    if (operation === "add_entry" || operation === "update_entry") {
      const programId = sanitizePlainText(body.programId, 80);
      const existingDetail = await getParticipantReportDetailForActor({ actor, programId });
      if (!existingDetail) {
        return NextResponse.json({ ok: false, error: "Program tidak ditemukan." }, { status: 404 });
      }
      const entryIdRaw = sanitizePlainText(body.entryId, 80);
      const existingEntry = entryIdRaw
        ? existingDetail.entries.find((e) => e.id === entryIdRaw)
        : undefined;
      if (operation === "update_entry" && !existingEntry) {
        return NextResponse.json({ ok: false, error: "Peserta tidak ditemukan." }, { status: 404 });
      }
      const fullName = sanitizePlainText(body.fullName, 160);
      if (!fullName) {
        return NextResponse.json({ ok: false, error: "Nama lengkap peserta wajib diisi." }, { status: 400 });
      }
      const maxOrder = existingDetail.entries.reduce(
        (mx, item) => Math.max(mx, item.sortOrder),
        0
      );
      const rawCertStatus = body.certificateStatus
        ? (sanitizePlainText(body.certificateStatus, 24) as ParticipantReportCertStatus)
        : undefined;
      const entry: ParticipantReportEntry = {
        id:
          existingEntry?.id ||
          `pr-entry-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
        programId,
        userId:
          body.userId !== undefined
            ? sanitizePlainText(body.userId, 64) || undefined
            : existingEntry?.userId,
        sortOrder:
          Number.isFinite(Number(body.sortOrder)) && Number(body.sortOrder) > 0
            ? Math.floor(Number(body.sortOrder))
            : existingEntry?.sortOrder || maxOrder + 1,
        fullName,
        jobLevel:
          body.jobLevel !== undefined
            ? sanitizePlainText(body.jobLevel, 120)
            : existingEntry?.jobLevel || "",
        soName:
          body.soName !== undefined
            ? sanitizePlainText(body.soName, 120)
            : existingEntry?.soName || "",
        scores: existingEntry?.scores || {},
        trainerNotes:
          body.trainerNotes !== undefined
            ? sanitizePlainText(body.trainerNotes, 1000) || undefined
            : existingEntry?.trainerNotes,
        certificateNumber:
          body.certificateNumber !== undefined
            ? sanitizePlainText(body.certificateNumber, 80) || undefined
            : existingEntry?.certificateNumber,
        verificationCode: existingEntry?.verificationCode,
        certificateIssuedAt:
          body.certificateIssuedAt !== undefined
            ? sanitizePlainText(body.certificateIssuedAt, 40) || undefined
            : existingEntry?.certificateIssuedAt,
        certificateStatus:
          rawCertStatus && ["not_issued", "valid", "revoked"].includes(rawCertStatus)
            ? rawCertStatus
            : existingEntry?.certificateStatus || "not_issued",
        certificateRevokedReason:
          rawCertStatus === "valid"
            ? undefined
            : existingEntry?.certificateRevokedReason,
        certificateShowQr:
          body.certificateShowQr !== undefined
            ? Boolean(body.certificateShowQr)
            : existingEntry?.certificateShowQr ?? true,
        bulkBatchId: existingEntry?.bulkBatchId,
        updatedBy: actor.id,
        createdAt: existingEntry?.createdAt || now,
        updatedAt: now,
      };
      await upsertEntriesInStore(programId, [entry]);
      const detail = await getParticipantReportDetailForActor({ actor, programId });
      return NextResponse.json({ ok: true, entry, detail });
    }

    if (operation === "delete_entry") {
      const programId = sanitizePlainText(body.programId, 80);
      const entryId = sanitizePlainText(body.entryId, 80);
      if (!programId || !entryId) {
        return NextResponse.json({ ok: false, error: "ID peserta tidak valid." }, { status: 400 });
      }
      await deleteEntryInStore(programId, entryId);
      const detail = await getParticipantReportDetailForActor({ actor, programId });
      return NextResponse.json({ ok: true, detail });
    }

    if (operation === "bulk_import_entries") {
      const programId = sanitizePlainText(body.programId, 80);
      const existingDetail = await getParticipantReportDetailForActor({ actor, programId });
      if (!existingDetail) {
        return NextResponse.json({ ok: false, error: "Program tidak ditemukan." }, { status: 404 });
      }
      const rawItems = Array.isArray(body.items) ? body.items : [];
      if (rawItems.length === 0) {
        return NextResponse.json({ ok: false, error: "Daftar peserta impor kosong." }, { status: 400 });
      }
      const batchId = `pr-bulk-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;
      const batchCode = await allocateNextBulkBatchCode(programId);
      const validSessionIds = new Set(existingDetail.sessions.map((s) => s.id));
      let cursor = existingDetail.entries.reduce((mx, e) => Math.max(mx, e.sortOrder), 0);
      const toInsert: ParticipantReportEntry[] = [];
      for (const raw of rawItems.slice(0, 500)) {
        const item = raw as Record<string, unknown>;
        const fullName = sanitizePlainText(item.fullName, 160);
        if (!fullName) continue;
        cursor += 1;
        const scores: Record<string, SessionScoreInput> = {};
        if (item.scores && typeof item.scores === "object") {
          for (const [sid, cell] of Object.entries(item.scores as Record<string, SessionScoreInput>)) {
            if (!validSessionIds.has(sid) || !cell || typeof cell !== "object") continue;
            scores[sid] = {
              attendance: cell.attendance !== undefined ? sanitizeRealityScore(cell.attendance) : null,
              participation: cell.participation !== undefined ? sanitizeRealityScore(cell.participation) : null,
              knowledge: cell.knowledge !== undefined ? sanitizeRealityScore(cell.knowledge) : null,
            };
          }
        }
        toInsert.push({
          id: `pr-entry-${Date.now()}-${cursor}-${crypto.randomBytes(2).toString("hex")}`,
          programId,
          userId: sanitizePlainText(item.userId, 64) || undefined,
          sortOrder: cursor,
          fullName,
          jobLevel: sanitizePlainText(item.jobLevel, 120),
          soName: sanitizePlainText(item.soName, 120),
          scores,
          certificateStatus: "not_issued",
          certificateShowQr: true,
          bulkBatchId: batchId,
          updatedBy: actor.id,
          createdAt: now,
          updatedAt: now,
        });
      }
      if (toInsert.length === 0) {
        return NextResponse.json({ ok: false, error: "Tidak ada baris peserta valid." }, { status: 400 });
      }
      await upsertEntriesInStore(programId, toInsert);

      const batch: ParticipantReportBulkBatch = {
        id: batchId,
        programId,
        batchCode,
        batchType: "csv_import",
        fileName: sanitizePlainText(body.fileName, 240) || "import.csv",
        rowCount: toInsert.length,
        entryIds: toInsert.map((e) => e.id),
        payloadSnapshot: {
          importedRows: toInsert.map((e) => ({
            entryId: e.id,
            fullName: e.fullName,
            jobLevel: e.jobLevel,
            soName: e.soName,
            scores: e.scores,
          })),
        },
        status: "Committed",
        notes: sanitizePlainText(body.notes, 500) || `Impor CSV ${toInsert.length} peserta`,
        createdBy: actor.id,
        createdByName: actor.fullName,
        updatedBy: actor.id,
        createdAt: now,
        updatedAt: now,
      };
      await upsertBulkBatchInStore(batch);

      const detail = await getParticipantReportDetailForActor({ actor, programId });
      return NextResponse.json({
        ok: true,
        importedCount: toInsert.length,
        batch,
        detail,
      });
    }

    if (operation === "bulk_update_entries") {
      const programId = sanitizePlainText(body.programId, 80);
      const existingDetail = await getParticipantReportDetailForActor({ actor, programId });
      if (!existingDetail) {
        return NextResponse.json({ ok: false, error: "Program tidak ditemukan." }, { status: 404 });
      }
      const entryIds = Array.isArray(body.entryIds)
        ? Array.from(new Set(body.entryIds.map((x) => sanitizePlainText(x, 80)).filter(Boolean)))
        : [];
      if (entryIds.length === 0) {
        return NextResponse.json({ ok: false, error: "Pilih minimal 1 peserta untuk diubah." }, { status: 400 });
      }
      const patch = (body.patch || {}) as Record<string, unknown>;
      const idSet = new Set(entryIds);
      const updatedList: ParticipantReportEntry[] = [];
      const batchId = `pr-bulk-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;
      const batchCode = await allocateNextBulkBatchCode(programId);

      for (const entry of existingDetail.entries) {
        if (!idSet.has(entry.id)) continue;
        const nextJob =
          patch.applyJobLevel && typeof patch.jobLevel === "string"
            ? sanitizePlainText(patch.jobLevel, 120)
            : entry.jobLevel;
        const nextSo =
          patch.applySoName && typeof patch.soName === "string"
            ? sanitizePlainText(patch.soName, 120)
            : entry.soName;
        const nextNotes =
          patch.applyTrainerNotes && typeof patch.trainerNotes === "string"
            ? sanitizePlainText(patch.trainerNotes, 1000) || undefined
            : entry.trainerNotes;
        const nextQr =
          patch.applyShowQr && patch.certificateShowQr !== undefined
            ? Boolean(patch.certificateShowQr)
            : entry.certificateShowQr;
        const nextIssuedAt =
          patch.applyIssuedAt && typeof patch.certificateIssuedAt === "string"
            ? sanitizePlainText(patch.certificateIssuedAt, 40) || undefined
            : entry.certificateIssuedAt;

        updatedList.push({
          ...entry,
          jobLevel: nextJob,
          soName: nextSo,
          trainerNotes: nextNotes,
          certificateShowQr: nextQr,
          certificateIssuedAt: nextIssuedAt,
          bulkBatchId: batchId,
          updatedBy: actor.id,
          updatedAt: now,
        });
      }

      if (updatedList.length > 0) {
        await upsertEntriesInStore(programId, updatedList);
        await upsertBulkBatchInStore({
          id: batchId,
          programId,
          batchCode,
          batchType: "bulk_edit",
          rowCount: updatedList.length,
          entryIds: updatedList.map((e) => e.id),
          payloadSnapshot: { patch },
          status: "Edited",
          notes:
            sanitizePlainText(body.notes, 500) ||
            `Edit massal ${updatedList.length} peserta`,
          createdBy: actor.id,
          createdByName: actor.fullName,
          updatedBy: actor.id,
          createdAt: now,
          updatedAt: now,
        });
      }
      const detail = await getParticipantReportDetailForActor({ actor, programId });
      return NextResponse.json({
        ok: true,
        updatedCount: updatedList.length,
        detail,
      });
    }

    if (operation === "bulk_delete_entries") {
      const programId = sanitizePlainText(body.programId, 80);
      const existingDetail = await getParticipantReportDetailForActor({ actor, programId });
      if (!existingDetail) {
        return NextResponse.json({ ok: false, error: "Program tidak ditemukan." }, { status: 404 });
      }
      const entryIds = Array.isArray(body.entryIds)
        ? Array.from(new Set(body.entryIds.map((x) => sanitizePlainText(x, 80)).filter(Boolean)))
        : [];
      if (entryIds.length === 0) {
        return NextResponse.json({ ok: false, error: "Pilih minimal 1 peserta untuk dihapus." }, { status: 400 });
      }
      const deletedEntries = existingDetail.entries.filter((e) => entryIds.includes(e.id));
      const removedCount = await deleteEntriesBulkInStore(programId, entryIds);
      if (removedCount > 0) {
        const batchCode = await allocateNextBulkBatchCode(programId);
        await upsertBulkBatchInStore({
          id: `pr-bulk-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
          programId,
          batchCode,
          batchType: "bulk_delete",
          rowCount: removedCount,
          entryIds,
          payloadSnapshot: {
            deletedNames: deletedEntries.map((e) => e.fullName),
          },
          status: "Committed",
          notes: `Hapus massal ${removedCount} peserta`,
          createdBy: actor.id,
          createdByName: actor.fullName,
          updatedBy: actor.id,
          createdAt: now,
          updatedAt: now,
        });
      }
      const detail = await getParticipantReportDetailForActor({ actor, programId });
      return NextResponse.json({ ok: true, removedCount, detail });
    }

    if (operation === "bulk_revoke_certificates") {
      const programId = sanitizePlainText(body.programId, 80);
      const reason = sanitizePlainText(body.reason, 400);
      if (!reason) {
        return NextResponse.json({ ok: false, error: "Alasan pencabutan wajib diisi." }, { status: 400 });
      }
      const entryIds = Array.isArray(body.entryIds)
        ? Array.from(new Set(body.entryIds.map((x) => sanitizePlainText(x, 80)).filter(Boolean)))
        : [];
      const existingDetail = await getParticipantReportDetailForActor({ actor, programId });
      if (!existingDetail) {
        return NextResponse.json({ ok: false, error: "Program tidak ditemukan." }, { status: 404 });
      }
      const idSet = new Set(entryIds);
      const updatedList: ParticipantReportEntry[] = [];
      for (const entry of existingDetail.entries) {
        if (!idSet.has(entry.id) || entry.certificateStatus !== "valid") continue;
        updatedList.push({
          ...entry,
          certificateStatus: "revoked",
          certificateRevokedReason: reason,
          updatedBy: actor.id,
          updatedAt: now,
        });
      }
      if (updatedList.length > 0) {
        await upsertEntriesInStore(programId, updatedList);
        const batchCode = await allocateNextBulkBatchCode(programId);
        await upsertBulkBatchInStore({
          id: `pr-bulk-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
          programId,
          batchCode,
          batchType: "cert_revoke_bulk",
          rowCount: updatedList.length,
          entryIds: updatedList.map((e) => e.id),
          payloadSnapshot: { reason },
          status: "Committed",
          notes: `Cabut massal ${updatedList.length} sertifikat: ${reason}`,
          createdBy: actor.id,
          createdByName: actor.fullName,
          updatedBy: actor.id,
          createdAt: now,
          updatedAt: now,
        });
      }
      const detail = await getParticipantReportDetailForActor({ actor, programId });
      return NextResponse.json({ ok: true, revokedCount: updatedList.length, detail });
    }

    if (operation === "update_bulk_batch") {
      const programId = sanitizePlainText(body.programId, 80);
      const batchId = sanitizePlainText(body.batchId, 80);
      const existingDetail = await getParticipantReportDetailForActor({ actor, programId });
      if (!existingDetail) {
        return NextResponse.json({ ok: false, error: "Program tidak ditemukan." }, { status: 404 });
      }
      const { batches } = await listBulkBatchesForProgram(programId);
      const existingBatch = batches.find((b) => b.id === batchId);
      if (!existingBatch) {
        return NextResponse.json({ ok: false, error: "Batch bulk tidak ditemukan." }, { status: 404 });
      }

      const rawRows = Array.isArray(body.rows) ? body.rows : [];
      const entryMap = new Map(existingDetail.entries.map((e) => [e.id, e]));
      const changedEntries: ParticipantReportEntry[] = [];
      for (const rawRow of rawRows) {
        const rr = rawRow as {
          id?: string;
          fullName?: string;
          jobLevel?: string;
          soName?: string;
          trainerNotes?: string;
          certificateNumber?: string;
          certificateIssuedAt?: string;
          certificateShowQr?: boolean;
        };
        const eid = sanitizePlainText(rr.id, 80);
        const cur = entryMap.get(eid);
        if (!cur) continue;
        const nextEntry: ParticipantReportEntry = {
          ...cur,
          fullName: rr.fullName !== undefined ? sanitizePlainText(rr.fullName, 160) || cur.fullName : cur.fullName,
          jobLevel: rr.jobLevel !== undefined ? sanitizePlainText(rr.jobLevel, 120) : cur.jobLevel,
          soName: rr.soName !== undefined ? sanitizePlainText(rr.soName, 120) : cur.soName,
          trainerNotes:
            rr.trainerNotes !== undefined ? sanitizePlainText(rr.trainerNotes, 1000) || undefined : cur.trainerNotes,
          certificateNumber:
            rr.certificateNumber !== undefined
              ? sanitizePlainText(rr.certificateNumber, 80) || undefined
              : cur.certificateNumber,
          certificateIssuedAt:
            rr.certificateIssuedAt !== undefined
              ? sanitizePlainText(rr.certificateIssuedAt, 40) || undefined
              : cur.certificateIssuedAt,
          certificateShowQr:
            rr.certificateShowQr !== undefined ? Boolean(rr.certificateShowQr) : cur.certificateShowQr,
          updatedBy: actor.id,
          updatedAt: now,
        };
        changedEntries.push(nextEntry);
      }

      if (changedEntries.length > 0) {
        await upsertEntriesInStore(programId, changedEntries);
      }

      const updatedBatch: ParticipantReportBulkBatch = {
        ...existingBatch,
        notes:
          body.notes !== undefined
            ? sanitizePlainText(body.notes, 500) || undefined
            : existingBatch.notes,
        status: "Edited",
        payloadSnapshot: {
          ...(existingBatch.payloadSnapshot || {}),
          lastEditedRows: changedEntries.map((e) => ({
            entryId: e.id,
            fullName: e.fullName,
            jobLevel: e.jobLevel,
            soName: e.soName,
            certificateNumber: e.certificateNumber,
            certificateIssuedAt: e.certificateIssuedAt,
          })),
        },
        updatedBy: actor.id,
        updatedAt: now,
      };
      await upsertBulkBatchInStore(updatedBatch);
      const detail = await getParticipantReportDetailForActor({ actor, programId });
      return NextResponse.json({ ok: true, batch: updatedBatch, detail });
    }

    if (operation === "delete_bulk_batch") {
      const programId = sanitizePlainText(body.programId, 80);
      const batchId = sanitizePlainText(body.batchId, 80);
      if (!programId || !batchId) {
        return NextResponse.json({ ok: false, error: "ID batch tidak valid." }, { status: 400 });
      }
      await deleteBulkBatchInStore(programId, batchId);
      return NextResponse.json({ ok: true });
    }

    if (operation === "bulk_save_scores") {
      const programId = sanitizePlainText(body.programId, 80);
      const existingDetail = await getParticipantReportDetailForActor({ actor, programId });
      if (!existingDetail) {
        return NextResponse.json({ ok: false, error: "Program tidak ditemukan." }, { status: 404 });
      }
      const updates = Array.isArray(body.updates) ? body.updates : [];
      if (updates.length === 0) {
        return NextResponse.json({ ok: false, error: "Tidak ada perubahan nilai." }, { status: 400 });
      }
      const entryMap = new Map(existingDetail.entries.map((e) => [e.id, e]));
      const validSessionIds = new Set(existingDetail.sessions.map((s) => s.id));
      const changedEntries = new Map<string, ParticipantReportEntry>();

      for (const rawUpd of updates) {
        const u = rawUpd as {
          entryId?: string;
          scores?: Record<string, SessionScoreInput>;
          trainerNotes?: string;
        };
        const eid = sanitizePlainText(u.entryId, 80);
        const target = entryMap.get(eid);
        if (!target) continue;
        const nextScores: Record<string, SessionScoreInput> = { ...(target.scores || {}) };
        if (u.scores && typeof u.scores === "object") {
          for (const [sid, cell] of Object.entries(u.scores)) {
            if (!validSessionIds.has(sid) || !cell || typeof cell !== "object") continue;
            const prevCell = nextScores[sid] || {};
            nextScores[sid] = {
              attendance:
                cell.attendance !== undefined
                  ? sanitizeRealityScore(cell.attendance)
                  : prevCell.attendance,
              participation:
                cell.participation !== undefined
                  ? sanitizeRealityScore(cell.participation)
                  : prevCell.participation,
              knowledge:
                cell.knowledge !== undefined
                  ? sanitizeRealityScore(cell.knowledge)
                  : prevCell.knowledge,
            };
          }
        }
        const updatedEntry: ParticipantReportEntry = {
          ...target,
          scores: nextScores,
          trainerNotes:
            u.trainerNotes !== undefined
              ? sanitizePlainText(u.trainerNotes, 1000) || undefined
              : target.trainerNotes,
          updatedBy: actor.id,
          updatedAt: now,
        };
        entryMap.set(eid, updatedEntry);
        changedEntries.set(eid, updatedEntry);
      }

      if (changedEntries.size > 0) {
        const savedEntries = Array.from(changedEntries.values());
        await upsertEntriesInStore(programId, savedEntries);
        const batchCode = await allocateNextBulkBatchCode(programId);
        await upsertBulkBatchInStore({
          id: `pr-bulk-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
          programId,
          batchCode,
          batchType: "score_update",
          rowCount: savedEntries.length,
          entryIds: savedEntries.map((e) => e.id),
          payloadSnapshot: {
            updatedNames: savedEntries.map((e) => e.fullName),
          },
          status: "Committed",
          notes: `Update massal nilai ${savedEntries.length} peserta`,
          createdBy: actor.id,
          createdByName: actor.fullName,
          updatedBy: actor.id,
          createdAt: now,
          updatedAt: now,
        });
      }
      const detail = await getParticipantReportDetailForActor({ actor, programId });
      return NextResponse.json({
        ok: true,
        updatedCount: changedEntries.size,
        detail,
      });
    }

    if (operation === "issue_certificate") {
      const programId = sanitizePlainText(body.programId, 80);
      const entryId = sanitizePlainText(body.entryId, 80);
      const existingDetail = await getParticipantReportDetailForActor({ actor, programId });
      if (!existingDetail) {
        return NextResponse.json({ ok: false, error: "Program tidak ditemukan." }, { status: 404 });
      }
      const target = existingDetail.entries.find((e) => e.id === entryId);
      if (!target) {
        return NextResponse.json({ ok: false, error: "Peserta tidak ditemukan." }, { status: 404 });
      }
      const issuedAt = sanitizePlainText(body.issuedAt, 32) || todayIso;
      const customNumber = sanitizePlainText(body.certificateNumber, 64);
      const existingNumbers = await findAllExistingCertNumbers();
      if (customNumber && customNumber.toUpperCase() !== (target.certificateNumber || "").toUpperCase()) {
        if (existingNumbers.has(customNumber.toUpperCase())) {
          return NextResponse.json(
            { ok: false, error: `Nomor sertifikat "${customNumber}" sudah digunakan.` },
            { status: 409 }
          );
        }
      }

      let certificateNumber = customNumber || target.certificateNumber;
      let verificationCode = target.verificationCode;
      if (!certificateNumber || !verificationCode) {
        const allocated = await allocateNextParticipantCertIdentity({
          seriesCode: existingDetail.program.scoringConfig.certSeriesCode || "SER-PST",
          issuedAt,
          existingNumbers,
        });
        certificateNumber = customNumber || allocated.certificateNumber;
        verificationCode = verificationCode || allocated.verificationCode;
      }

      const updated: ParticipantReportEntry = {
        ...target,
        certificateNumber,
        verificationCode,
        certificateIssuedAt: issuedAt,
        certificateStatus: "valid",
        certificateRevokedReason: undefined,
        certificateShowQr: body.showQrCode !== undefined ? Boolean(body.showQrCode) : true,
        updatedBy: actor.id,
        updatedAt: now,
      };
      await upsertEntriesInStore(programId, [updated]);
      const detail = await getParticipantReportDetailForActor({ actor, programId });
      return NextResponse.json({ ok: true, entry: updated, detail });
    }

    if (operation === "issue_certificates_bulk") {
      const programId = sanitizePlainText(body.programId, 80);
      const onlyPassed = body.onlyPassed !== false;
      const issuedAt = sanitizePlainText(body.issuedAt, 32) || todayIso;
      const requestedIds = Array.isArray(body.entryIds)
        ? new Set(body.entryIds.map((x) => sanitizePlainText(x, 80)).filter(Boolean))
        : null;
      const existingDetail = await getParticipantReportDetailForActor({ actor, programId });
      if (!existingDetail) {
        return NextResponse.json({ ok: false, error: "Program tidak ditemukan." }, { status: 404 });
      }
      const existingNumbers = await findAllExistingCertNumbers();
      const updatedList: ParticipantReportEntry[] = [];
      for (const entry of existingDetail.entries) {
        if (requestedIds && !requestedIds.has(entry.id)) continue;
        const m = existingDetail.metricsByEntryId[entry.id];
        if (!requestedIds && onlyPassed && !m?.passed) continue;
        if (entry.certificateStatus === "valid" && entry.certificateNumber) continue;
        let certNum = entry.certificateNumber;
        let verifCode = entry.verificationCode;
        if (!certNum || !verifCode) {
          const allocated = await allocateNextParticipantCertIdentity({
            seriesCode: existingDetail.program.scoringConfig.certSeriesCode || "SER-PST",
            issuedAt,
            existingNumbers,
          });
          certNum = certNum || allocated.certificateNumber;
          verifCode = verifCode || allocated.verificationCode;
        }
        updatedList.push({
          ...entry,
          certificateNumber: certNum,
          verificationCode: verifCode,
          certificateIssuedAt: issuedAt,
          certificateStatus: "valid",
          certificateRevokedReason: undefined,
          updatedBy: actor.id,
          updatedAt: now,
        });
      }
      if (updatedList.length > 0) {
        await upsertEntriesInStore(programId, updatedList);
        const batchCode = await allocateNextBulkBatchCode(programId);
        await upsertBulkBatchInStore({
          id: `pr-bulk-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
          programId,
          batchCode,
          batchType: "cert_issue_bulk",
          rowCount: updatedList.length,
          entryIds: updatedList.map((e) => e.id),
          payloadSnapshot: {
            issuedAt,
            certificateNumbers: updatedList.map((e) => e.certificateNumber),
          },
          status: "Committed",
          notes: `Terbit massal ${updatedList.length} sertifikat peserta`,
          createdBy: actor.id,
          createdByName: actor.fullName,
          updatedBy: actor.id,
          createdAt: now,
          updatedAt: now,
        });
      }
      const detail = await getParticipantReportDetailForActor({ actor, programId });
      return NextResponse.json({
        ok: true,
        issuedCount: updatedList.length,
        detail,
      });
    }

    if (operation === "revoke_certificate") {
      const programId = sanitizePlainText(body.programId, 80);
      const entryId = sanitizePlainText(body.entryId, 80);
      const reason = sanitizePlainText(body.reason, 400);
      if (!reason) {
        return NextResponse.json({ ok: false, error: "Alasan pencabutan wajib diisi." }, { status: 400 });
      }
      const existingDetail = await getParticipantReportDetailForActor({ actor, programId });
      const target = existingDetail?.entries.find((e) => e.id === entryId);
      if (!target) {
        return NextResponse.json({ ok: false, error: "Peserta tidak ditemukan." }, { status: 404 });
      }
      await upsertEntriesInStore(programId, [
        {
          ...target,
          certificateStatus: "revoked",
          certificateRevokedReason: reason,
          updatedBy: actor.id,
          updatedAt: now,
        },
      ]);
      const detail = await getParticipantReportDetailForActor({ actor, programId });
      return NextResponse.json({ ok: true, detail });
    }

    if (operation === "restore_certificate") {
      const programId = sanitizePlainText(body.programId, 80);
      const entryId = sanitizePlainText(body.entryId, 80);
      const existingDetail = await getParticipantReportDetailForActor({ actor, programId });
      const target = existingDetail?.entries.find((e) => e.id === entryId);
      if (!target) {
        return NextResponse.json({ ok: false, error: "Peserta tidak ditemukan." }, { status: 404 });
      }
      await upsertEntriesInStore(programId, [
        {
          ...target,
          certificateStatus: target.certificateNumber ? "valid" : "not_issued",
          certificateRevokedReason: undefined,
          updatedBy: actor.id,
          updatedAt: now,
        },
      ]);
      const detail = await getParticipantReportDetailForActor({ actor, programId });
      return NextResponse.json({ ok: true, detail });
    }

    if (operation === "toggle_certificate_qr") {
      const programId = sanitizePlainText(body.programId, 80);
      const entryId = sanitizePlainText(body.entryId, 80);
      const existingDetail = await getParticipantReportDetailForActor({ actor, programId });
      const target = existingDetail?.entries.find((e) => e.id === entryId);
      if (!target) {
        return NextResponse.json({ ok: false, error: "Peserta tidak ditemukan." }, { status: 404 });
      }
      await upsertEntriesInStore(programId, [
        {
          ...target,
          certificateShowQr:
            body.showQrCode !== undefined ? Boolean(body.showQrCode) : !target.certificateShowQr,
          updatedBy: actor.id,
          updatedAt: now,
        },
      ]);
      const detail = await getParticipantReportDetailForActor({ actor, programId });
      return NextResponse.json({ ok: true, detail });
    }

    return NextResponse.json({ ok: false, error: "Operasi tidak dikenal." }, { status: 400 });
  } catch (err) {
    console.error("[PARTICIPANT_REPORTS_POST_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal memproses perubahan rapor dan sertifikat peserta." },
      { status: 500 }
    );
  }
}
