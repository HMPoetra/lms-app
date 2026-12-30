import type {
  LMSStoreSnapshot,
  ModuleItem,
  ModuleMaterial,
  TieredSchoolProgram,
  UserAccount,
} from "./lms-types";
import { formatDateTimeNow } from "./lms-engine";
import {
  resolveInvitedUsersFromRule,
  resolveUserDepartment,
} from "./lms-audience";
import {
  DEFAULT_SCORING_CONFIG,
  normalizeScoringConfig,
  type ParticipantReportEntry,
  type ParticipantReportProgram,
  type ParticipantReportProgramStatus,
  type ParticipantReportSession,
} from "./participant-reports-types";
import {
  readRawParticipantReportStore,
  upsertProgramBundleInStore,
} from "./server-participant-reports-store";
import { supabaseSelectSingle, supabaseUpsert } from "./supabase-admin";

const META_SOURCES_BACKFILLED_KEY = "lms_pr_sources_backfilled_v1";

type RawPrStore = Awaited<ReturnType<typeof readRawParticipantReportStore>>;

export function buildModuleReportProgramId(moduleId: number): string {
  return `pr-prog-mod-${moduleId}`;
}

export function buildFutureLeaderReportProgramId(tieredProgramId: number): string {
  return `pr-prog-fl-${tieredProgramId}`;
}

function mapApprovalToReportStatus(
  raw?: string | null
): ParticipantReportProgramStatus {
  const clean = String(raw || "").trim();
  if (clean === "Approved" || clean === "Done" || clean === "Active") {
    return "Active";
  }
  if (clean === "Archived") return "Archived";
  return "Draft";
}

function formatTimeRange(start?: string, end?: string): string | undefined {
  const s = String(start || "").trim();
  const e = String(end || "").trim();
  if (s && e) return `${s} - ${e}`;
  return s || e || undefined;
}

function hasRecordedScoreForSession(
  entries: readonly ParticipantReportEntry[],
  sessionId: string
): boolean {
  for (const e of entries) {
    const sc = e.scores?.[sessionId];
    if (!sc) continue;
    if (
      (sc.attendance !== undefined && sc.attendance !== null) ||
      (sc.participation !== undefined && sc.participation !== null) ||
      (sc.knowledge !== undefined && sc.knowledge !== null)
    ) {
      return true;
    }
  }
  return false;
}

function resolveParticipantMeta(
  user: UserAccount,
  snap: LMSStoreSnapshot
): { jobLevel: string; soName: string; dept: string } {
  const pos = snap.jobPositions.find((p) => p.id === user.jobPositionId);
  const lvl = snap.jobLevels.find((l) => l.id === user.jobLevelId);
  const plc = snap.placements.find((p) => p.id === user.placementId);
  const dept = resolveUserDepartment(user, snap.jobPositions);
  return {
    jobLevel: pos?.positionName || lvl?.levelName || "",
    soName: plc?.placementName || dept || "",
    dept,
  };
}

function resolveSpeakerName(
  snap: LMSStoreSnapshot,
  trainerId?: string | null
): string | undefined {
  if (!trainerId) return undefined;
  return snap.users.find((u) => u.id === trainerId)?.fullName || undefined;
}

function buildSyncedEntries(params: {
  reportProgramId: string;
  entryIdPrefix: string;
  users: UserAccount[];
  existingEntries: ParticipantReportEntry[];
  snap: LMSStoreSnapshot;
  actorId: string;
  now: string;
}): ParticipantReportEntry[] {
  const {
    reportProgramId,
    entryIdPrefix,
    users,
    existingEntries,
    snap,
    actorId,
    now,
  } = params;

  const existingByUserId = new Map<string, ParticipantReportEntry>();
  const existingByNameLower = new Map<string, ParticipantReportEntry>();
  let maxSort = 0;

  for (const e of existingEntries) {
    if (e.sortOrder > maxSort) maxSort = e.sortOrder;
    if (e.userId) existingByUserId.set(e.userId, e);
    if (e.fullName) existingByNameLower.set(e.fullName.trim().toLowerCase(), e);
  }

  const out: ParticipantReportEntry[] = [];
  const seenIds = new Set<string>();

  for (const user of users) {
    const existing =
      existingByUserId.get(user.id) ||
      existingByNameLower.get(user.fullName.trim().toLowerCase());
    const meta = resolveParticipantMeta(user, snap);
    const id = existing?.id || `${entryIdPrefix}-u-${user.id}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    if (existing) {
      // Preserve all scores, certificates, notes, and bulk batch references!
      out.push({
        ...existing,
        userId: existing.userId || user.id,
        fullName: user.fullName || existing.fullName,
        jobLevel: meta.jobLevel || existing.jobLevel,
        soName: meta.soName || existing.soName,
        updatedBy: actorId,
        updatedAt: now,
      });
    } else {
      maxSort += 1;
      out.push({
        id,
        programId: reportProgramId,
        userId: user.id,
        sortOrder: maxSort,
        fullName: user.fullName,
        jobLevel: meta.jobLevel,
        soName: meta.soName,
        scores: {},
        certificateStatus: "not_issued",
        certificateShowQr: true,
        updatedBy: actorId,
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  return out;
}

function collectModuleParticipants(
  mod: ModuleItem,
  snap: LMSStoreSnapshot
): UserAccount[] {
  const userMap = new Map<string, UserAccount>();
  const byId = new Map(snap.users.map((u) => [u.id, u]));

  // 1. Enrolled trainees on this module
  for (const enr of snap.enrollments) {
    if (enr.moduleId !== mod.id || enr.status === "Cancelled") continue;
    const u = enr.traineeId ? byId.get(enr.traineeId) : undefined;
    if (u && u.isActive !== false) {
      userMap.set(u.id, u);
    }
  }

  // 2. Explicitly configured invitation rule (targeted, OR explicitly saved mode="all")
  if (mod.invitedAudience) {
    const matched = resolveInvitedUsersFromRule({
      rule: mod.invitedAudience,
      users: snap.users,
      jobPositions: snap.jobPositions,
      context: {
        enrollments: snap.enrollments,
        tieredPrograms: snap.tieredPrograms,
        schedules: snap.schedules,
      },
    });
    for (const m of matched) {
      userMap.set(m.user.id, m.user);
    }
  }

  return Array.from(userMap.values()).sort((a, b) =>
    a.fullName.localeCompare(b.fullName, "id")
  );
}

function collectFutureLeaderParticipants(
  tp: TieredSchoolProgram,
  snap: LMSStoreSnapshot
): UserAccount[] {
  const userMap = new Map<string, UserAccount>();
  const byId = new Map(snap.users.map((u) => [u.id, u]));

  const context = {
    enrollments: snap.enrollments,
    tieredPrograms: snap.tieredPrograms,
    schedules: snap.schedules,
  };

  // 1. Program-level audience rule
  if (tp.invitedAudience) {
    for (const m of resolveInvitedUsersFromRule({
      rule: tp.invitedAudience,
      users: snap.users,
      jobPositions: snap.jobPositions,
      context,
    })) {
      userMap.set(m.user.id, m.user);
    }
  }

  // 2. Session-level targeted audience rules & linked module enrollments
  const linkedModIds = new Set<number>();
  if (tp.linkedModuleId) linkedModIds.add(tp.linkedModuleId);
  for (const s of tp.sessions || []) {
    for (const mid of s.moduleIds || []) linkedModIds.add(mid);
    if (s.invitedAudience && s.invitedAudience.mode === "targeted") {
      for (const m of resolveInvitedUsersFromRule({
        rule: s.invitedAudience,
        users: snap.users,
        jobPositions: snap.jobPositions,
        context,
      })) {
        userMap.set(m.user.id, m.user);
      }
    }
  }

  for (const enr of snap.enrollments) {
    if (!linkedModIds.has(enr.moduleId) || enr.status === "Cancelled") continue;
    const u = enr.traineeId ? byId.get(enr.traineeId) : undefined;
    if (u && u.isActive !== false) {
      userMap.set(u.id, u);
    }
  }

  return Array.from(userMap.values()).sort((a, b) =>
    a.fullName.localeCompare(b.fullName, "id")
  );
}

function buildModuleSessions(params: {
  mod: ModuleItem;
  reportProgramId: string;
  snap: LMSStoreSnapshot;
  existingSessions: ParticipantReportSession[];
  now: string;
}): ParticipantReportSession[] {
  const { mod, reportProgramId, snap, existingSessions, now } = params;
  const existingMap = new Map(existingSessions.map((s) => [s.id, s]));
  const ownerName = resolveSpeakerName(snap, mod.ownerTrainerId || mod.createdBy);

  const mats: ModuleMaterial[] = snap.materials
    .filter((mat) => mat.moduleId === mod.id)
    .sort((a, b) => a.sequenceOrder - b.sequenceOrder || a.id - b.id);

  return mats.map((mat, idx) => {
    const sid = `pr-sess-mod-${mod.id}-mat-${mat.id}`;
    const prev = existingMap.get(sid);
    const isEval =
      mat.contentType === "Quiz" ||
      mat.contentType === "Exam" ||
      mat.contentType === "Praktik";
    return {
      id: sid,
      programId: reportProgramId,
      sessionOrder: idx + 1,
      phaseName: prev?.phaseName || "MODUL & MATERI",
      sessionLabel: `Sesi ${idx + 1}`,
      sessionDate: mat.scheduleDate || prev?.sessionDate || undefined,
      timeRange:
        formatTimeRange(mat.scheduleStartTime, mat.scheduleEndTime) ||
        prev?.timeRange ||
        undefined,
      durationMinutes: Number(mat.estimatedMinutes ?? prev?.durationMinutes ?? 0),
      topicTitle: mat.materialTitle,
      speakerName: prev?.speakerName || ownerName,
      taskTitle: isEval ? mat.materialTitle : prev?.taskTitle || undefined,
      learningMethod: mat.contentType,
      mediaTools: mat.contentType,
      evaluationType: isEval ? mat.contentType : prev?.evaluationType || undefined,
      detailActivity: mat.description || prev?.detailActivity || undefined,
      createdAt: prev?.createdAt || now,
    };
  });
}

function buildFutureLeaderSessions(params: {
  tp: TieredSchoolProgram;
  reportProgramId: string;
  snap: LMSStoreSnapshot;
  existingSessions: ParticipantReportSession[];
  now: string;
}): ParticipantReportSession[] {
  const { tp, reportProgramId, snap, existingSessions, now } = params;
  const existingMap = new Map(existingSessions.map((s) => [s.id, s]));
  const ownerName = resolveSpeakerName(snap, tp.ownerTrainerId || tp.createdBy);
  const out: ParticipantReportSession[] = [];
  let order = 0;

  const sortedSessions = [...(tp.sessions || [])].sort(
    (a, b) => a.sessionNumber - b.sessionNumber
  );

  for (const s of sortedSessions) {
    const phaseName = `Sesi ${s.sessionNumber}: ${s.title}`;
    const comps = [...(s.syllabusComponents || [])].sort(
      (a, b) => a.sequenceOrder - b.sequenceOrder
    );

    if (comps.length > 0) {
      for (const comp of comps) {
        order += 1;
        const sid = `pr-sess-fl-${tp.id}-c-${comp.id}`;
        const prev = existingMap.get(sid);
        const isEval =
          comp.kind === "quiz" ||
          comp.kind === "exam" ||
          comp.contentType === "Quiz" ||
          comp.contentType === "Exam" ||
          comp.contentType === "Praktik";
        out.push({
          id: sid,
          programId: reportProgramId,
          sessionOrder: order,
          phaseName,
          sessionLabel: `Sesi ${order}`,
          sessionDate: comp.scheduleDate || prev?.sessionDate || undefined,
          timeRange:
            formatTimeRange(comp.scheduleStartTime, comp.scheduleEndTime) ||
            prev?.timeRange ||
            undefined,
          durationMinutes: Number(
            comp.estimatedMinutes ?? prev?.durationMinutes ?? 0
          ),
          topicTitle: comp.title,
          speakerName: prev?.speakerName || ownerName,
          taskTitle: isEval ? comp.title : prev?.taskTitle || undefined,
          learningMethod: comp.contentType,
          mediaTools: comp.contentType,
          evaluationType: isEval
            ? comp.contentType
            : prev?.evaluationType || undefined,
          detailActivity: comp.description || prev?.detailActivity || undefined,
          createdAt: prev?.createdAt || now,
        });
      }
      continue;
    }

    // Fallback: pull materials from linked modules if no syllabusComponents exist
    const linkedMats = (s.moduleIds || [])
      .flatMap((mid) =>
        snap.materials
          .filter((mat) => mat.moduleId === mid)
          .sort((a, b) => a.sequenceOrder - b.sequenceOrder)
      );

    if (linkedMats.length > 0) {
      for (const mat of linkedMats) {
        order += 1;
        const sid = `pr-sess-fl-${tp.id}-s-${s.id}-m-${mat.id}`;
        const prev = existingMap.get(sid);
        out.push({
          id: sid,
          programId: reportProgramId,
          sessionOrder: order,
          phaseName,
          sessionLabel: `Sesi ${order}`,
          sessionDate: mat.scheduleDate || prev?.sessionDate || undefined,
          timeRange:
            formatTimeRange(mat.scheduleStartTime, mat.scheduleEndTime) ||
            prev?.timeRange ||
            undefined,
          durationMinutes: Number(mat.estimatedMinutes ?? 0),
          topicTitle: mat.materialTitle,
          speakerName: prev?.speakerName || ownerName,
          learningMethod: mat.contentType,
          mediaTools: mat.contentType,
          detailActivity: mat.description || prev?.detailActivity || undefined,
          createdAt: prev?.createdAt || now,
        });
      }
      continue;
    }

    // Fallback: single session row from the Future Leader session itself
    order += 1;
    const sid = `pr-sess-fl-${tp.id}-s-${s.id}`;
    const prev = existingMap.get(sid);
    out.push({
      id: sid,
      programId: reportProgramId,
      sessionOrder: order,
      phaseName,
      sessionLabel: `Sesi ${s.sessionNumber}`,
      sessionDate: prev?.sessionDate || undefined,
      timeRange: prev?.timeRange || undefined,
      durationMinutes: Number(s.estimatedHours || 0) * 60,
      topicTitle: s.title,
      speakerName: prev?.speakerName || ownerName,
      detailActivity: s.description || prev?.detailActivity || undefined,
      createdAt: prev?.createdAt || now,
    });
  }

  return out;
}

export async function syncModuleToParticipantReport(params: {
  snap: LMSStoreSnapshot;
  moduleId: number;
  actor: Pick<UserAccount, "id" | "fullName">;
  rawStore?: RawPrStore;
}): Promise<ParticipantReportProgram | null> {
  const { snap, moduleId, actor } = params;
  const mod = snap.modules.find((m) => m.id === moduleId);
  if (!mod) return null;

  const store = params.rawStore || (await readRawParticipantReportStore());
  const reportProgramId = buildModuleReportProgramId(mod.id);
  const existingProg = store.programs.find((p) => p.id === reportProgramId);
  const existingSessions = store.sessions.filter(
    (s) => s.programId === reportProgramId
  );
  const existingEntries = store.entries.filter(
    (e) => e.programId === reportProgramId
  );

  const now = formatDateTimeNow();
  const participants = collectModuleParticipants(mod, snap);
  const trn = snap.trainingNames.find((t) => t.id === mod.trainingNameId);

  const targetDept =
    mod.invitedAudience?.departments && mod.invitedAudience.departments.length > 0
      ? mod.invitedAudience.departments.join(", ")
      : Array.from(
          new Set(
            participants
              .map((u) => resolveUserDepartment(u, snap.jobPositions))
              .filter(Boolean)
          )
        )
          .slice(0, 3)
          .join(", ") ||
        existingProg?.targetDepartment ||
        "Semua Departemen / Lintas Unit";

  const objectives = mod.learningObjectives
    ? mod.learningObjectives
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
    : existingProg?.learningObjectives?.length
      ? existingProg.learningObjectives
      : mod.syllabusSummary
        ? [mod.syllabusSummary]
        : [];

  const scoringConfig = existingProg
    ? normalizeScoringConfig(existingProg.scoringConfig)
    : normalizeScoringConfig({
        ...DEFAULT_SCORING_CONFIG,
        passingGrade:
          mod.passingGrade && mod.passingGrade > 0
            ? mod.passingGrade
            : DEFAULT_SCORING_CONFIG.passingGrade,
      });

  const program: ParticipantReportProgram = {
    id: reportProgramId,
    sourceType: "module",
    sourceId: String(mod.id),
    programCode: mod.moduleCode,
    title: mod.moduleTitle,
    subtitle: trn?.trainingTitle || mod.moduleTitle,
    category:
      mod.category || existingProg?.category || "Blended/Mixed Category (BLD)",
    targetDepartment: targetDept,
    totalDurationLabel: existingProg?.totalDurationLabel,
    learningObjectives: objectives,
    scoringConfig,
    status: mapApprovalToReportStatus(mod.verificationStatus),
    createdBy: existingProg?.createdBy || actor.id,
    createdByName: existingProg?.createdByName || actor.fullName,
    updatedBy: actor.id,
    createdAt: existingProg?.createdAt || now,
    updatedAt: now,
  };

  const syncedSessions = buildModuleSessions({
    mod,
    reportProgramId,
    snap,
    existingSessions,
    now,
  });
  const keepIds = new Set(syncedSessions.map((s) => s.id));
  const removeSessionIds = existingSessions
    .filter(
      (s) =>
        s.id.startsWith(`pr-sess-mod-${mod.id}-`) &&
        !keepIds.has(s.id) &&
        !hasRecordedScoreForSession(existingEntries, s.id)
    )
    .map((s) => s.id);

  const syncedEntries = buildSyncedEntries({
    reportProgramId,
    entryIdPrefix: `pr-entry-mod-${mod.id}`,
    users: participants,
    existingEntries,
    snap,
    actorId: actor.id,
    now,
  });

  await upsertProgramBundleInStore({
    program,
    sessions: syncedSessions,
    entries: syncedEntries,
    removeSessionIds,
  });

  return program;
}

export async function syncTieredProgramToParticipantReport(params: {
  snap: LMSStoreSnapshot;
  programId: number;
  actor: Pick<UserAccount, "id" | "fullName">;
  rawStore?: RawPrStore;
}): Promise<ParticipantReportProgram | null> {
  const { snap, programId, actor } = params;
  const tp = (snap.tieredPrograms || []).find((p) => p.id === programId);
  if (!tp) return null;

  const store = params.rawStore || (await readRawParticipantReportStore());
  const reportProgramId = buildFutureLeaderReportProgramId(tp.id);
  const existingProg = store.programs.find((p) => p.id === reportProgramId);
  const existingSessions = store.sessions.filter(
    (s) => s.programId === reportProgramId
  );
  const existingEntries = store.entries.filter(
    (e) => e.programId === reportProgramId
  );

  const now = formatDateTimeNow();
  const participants = collectFutureLeaderParticipants(tp, snap);

  const targetDept =
    tp.invitedAudience?.departments && tp.invitedAudience.departments.length > 0
      ? tp.invitedAudience.departments.join(", ")
      : Array.from(
          new Set(
            participants
              .map((u) => resolveUserDepartment(u, snap.jobPositions))
              .filter(Boolean)
          )
        )
          .slice(0, 3)
          .join(", ") ||
        existingProg?.targetDepartment ||
        "Semua Departemen / Lintas Unit";

  const objectives = tp.description
    ? tp.description
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
    : existingProg?.learningObjectives || [];

  const program: ParticipantReportProgram = {
    id: reportProgramId,
    sourceType: "future_leader",
    sourceId: String(tp.id),
    programCode: tp.programCode,
    title: tp.title,
    subtitle: tp.title,
    category:
      tp.category || existingProg?.category || "Leadership & Management (LDR)",
    targetDepartment: targetDept,
    totalDurationLabel: existingProg?.totalDurationLabel,
    learningObjectives: objectives,
    scoringConfig: existingProg
      ? normalizeScoringConfig(existingProg.scoringConfig)
      : DEFAULT_SCORING_CONFIG,
    status: mapApprovalToReportStatus(tp.approvalStatus || tp.status),
    createdBy: existingProg?.createdBy || actor.id,
    createdByName: existingProg?.createdByName || actor.fullName,
    updatedBy: actor.id,
    createdAt: existingProg?.createdAt || now,
    updatedAt: now,
  };

  const syncedSessions = buildFutureLeaderSessions({
    tp,
    reportProgramId,
    snap,
    existingSessions,
    now,
  });
  const keepIds = new Set(syncedSessions.map((s) => s.id));
  const removeSessionIds = existingSessions
    .filter(
      (s) =>
        s.id.startsWith(`pr-sess-fl-${tp.id}-`) &&
        !keepIds.has(s.id) &&
        !hasRecordedScoreForSession(existingEntries, s.id)
    )
    .map((s) => s.id);

  const syncedEntries = buildSyncedEntries({
    reportProgramId,
    entryIdPrefix: `pr-entry-fl-${tp.id}`,
    users: participants,
    existingEntries,
    snap,
    actorId: actor.id,
    now,
  });

  await upsertProgramBundleInStore({
    program,
    sessions: syncedSessions,
    entries: syncedEntries,
    removeSessionIds,
  });

  return program;
}

/**
 * Automatically detects Modules or Megavision Future Leader programs touched
 * by a server mutation (`prevSnap` -> `nextSnap`) and syncs their Rapor &
 * Sertifikat Peserta records cleanly (preserving existing scores & certs).
 */
export async function syncAffectedSourcesToParticipantReports(params: {
  prevSnap: LMSStoreSnapshot;
  nextSnap: LMSStoreSnapshot;
  actor: Pick<UserAccount, "id" | "fullName">;
}): Promise<void> {
  const { prevSnap, nextSnap, actor } = params;
  const affectedModuleIds = new Set<number>();
  const affectedTieredIds = new Set<number>();

  const prevMods = new Map(prevSnap.modules.map((m) => [m.id, JSON.stringify(m)]));
  for (const m of nextSnap.modules) {
    if (prevMods.get(m.id) !== JSON.stringify(m)) {
      affectedModuleIds.add(m.id);
    }
  }

  const prevMats = new Map(prevSnap.materials.map((m) => [m.id, JSON.stringify(m)]));
  const nextMatIds = new Set(nextSnap.materials.map((m) => m.id));
  for (const mat of nextSnap.materials) {
    if (prevMats.get(mat.id) !== JSON.stringify(mat)) {
      affectedModuleIds.add(mat.moduleId);
    }
  }
  for (const prevMat of prevSnap.materials) {
    if (!nextMatIds.has(prevMat.id)) {
      affectedModuleIds.add(prevMat.moduleId);
    }
  }

  const prevEnrs = new Map(prevSnap.enrollments.map((e) => [e.id, `${e.moduleId}:${e.traineeId}:${e.status}`]));
  for (const e of nextSnap.enrollments) {
    if (prevEnrs.get(e.id) !== `${e.moduleId}:${e.traineeId}:${e.status}`) {
      affectedModuleIds.add(e.moduleId);
    }
  }

  const prevTiered = new Map(
    (prevSnap.tieredPrograms || []).map((t) => [t.id, JSON.stringify(t)])
  );
  for (const tp of nextSnap.tieredPrograms || []) {
    if (prevTiered.get(tp.id) !== JSON.stringify(tp)) {
      affectedTieredIds.add(tp.id);
    } else {
      // Also re-sync Future Leader if any linked module's materials/enrollments changed
      const linked = new Set<number>();
      if (tp.linkedModuleId) linked.add(tp.linkedModuleId);
      for (const s of tp.sessions || []) {
        for (const mid of s.moduleIds || []) linked.add(mid);
      }
      for (const mid of linked) {
        if (affectedModuleIds.has(mid)) {
          affectedTieredIds.add(tp.id);
          break;
        }
      }
    }
  }

  if (affectedModuleIds.size === 0 && affectedTieredIds.size === 0) return;

  const rawStore = await readRawParticipantReportStore();
  for (const modId of affectedModuleIds) {
    await syncModuleToParticipantReport({
      snap: nextSnap,
      moduleId: modId,
      actor,
      rawStore,
    });
  }
  for (const tpId of affectedTieredIds) {
    await syncTieredProgramToParticipantReport({
      snap: nextSnap,
      programId: tpId,
      actor,
      rawStore,
    });
  }
}

/**
 * One-time automatic backfill so existing Modules & Megavision Future Leader
 * programs created before this feature immediately have Rapor & Sertifikat
 * Peserta populated without re-saving each one manually.
 */
export async function ensureAllModulesAndFutureLeadersSyncedOnce(params: {
  snap: LMSStoreSnapshot;
  actor: Pick<UserAccount, "id" | "fullName">;
}): Promise<void> {
  try {
    const row = await supabaseSelectSingle<{ meta_value: string }>("system_meta", {
      select: "meta_value",
      filters: [["meta_key", `eq.${META_SOURCES_BACKFILLED_KEY}`]],
    });
    if (row?.meta_value === "1") return;
  } catch {
    // continue and attempt sync cleanly
  }

  const rawStore = await readRawParticipantReportStore();
  for (const mod of params.snap.modules) {
    await syncModuleToParticipantReport({
      snap: params.snap,
      moduleId: mod.id,
      actor: params.actor,
      rawStore,
    });
  }
  for (const tp of params.snap.tieredPrograms || []) {
    await syncTieredProgramToParticipantReport({
      snap: params.snap,
      programId: tp.id,
      actor: params.actor,
      rawStore,
    });
  }

  await supabaseUpsert(
    "system_meta",
    [
      {
        meta_key: META_SOURCES_BACKFILLED_KEY,
        meta_value: "1",
        updated_at: new Date().toISOString(),
      },
    ],
    "meta_key"
  ).catch(() => undefined);
}
