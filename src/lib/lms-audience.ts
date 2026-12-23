import {
  MasterJobPosition,
  ModuleMaterial,
  ParticipantInvitationRule,
  TieredSchoolProgram,
  TrainingSchedule,
  UserAccount,
  UserTrainingEnrollment,
} from "./lms-types";

export const DEFAULT_INVITATION_RULE: ParticipantInvitationRule = {
  mode: "all",
  matchLogic: "any",
  departments: [],
  jobLevelIds: [],
  jobPositionIds: [],
  companyIds: [],
  programIds: [],
  scheduleIds: [],
  userIds: [],
};

function normalizeNumericIdArray(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(raw.map(Number).filter((id) => Number.isInteger(id) && id > 0))
  );
}

export function normalizeInvitationRule(raw: unknown): ParticipantInvitationRule {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_INVITATION_RULE };
  }
  const obj = raw as Partial<ParticipantInvitationRule>;
  const departments = Array.isArray(obj.departments)
    ? Array.from(
        new Set(
          obj.departments
            .map((d) => String(d || "").trim())
            .filter(Boolean)
        )
      )
    : [];
  const jobLevelIds = normalizeNumericIdArray(obj.jobLevelIds);
  const jobPositionIds = normalizeNumericIdArray(obj.jobPositionIds);
  const companyIds = normalizeNumericIdArray(obj.companyIds);
  const programIds = normalizeNumericIdArray(obj.programIds);
  const scheduleIds = normalizeNumericIdArray(obj.scheduleIds);
  const userIds = Array.isArray(obj.userIds)
    ? Array.from(
        new Set(
          obj.userIds
            .map((id) => String(id || "").trim())
            .filter(Boolean)
        )
      )
    : [];

  const mode: "all" | "targeted" = obj.mode === "targeted" ? "targeted" : "all";
  const matchLogic: "any" | "all" = obj.matchLogic === "all" ? "all" : "any";
  return {
    mode,
    matchLogic,
    departments,
    jobLevelIds,
    ...(jobPositionIds.length > 0 ? { jobPositionIds } : {}),
    ...(companyIds.length > 0 ? { companyIds } : {}),
    ...(programIds.length > 0 ? { programIds } : {}),
    ...(scheduleIds.length > 0 ? { scheduleIds } : {}),
    userIds,
    updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : undefined,
    updatedBy: typeof obj.updatedBy === "string" ? obj.updatedBy : undefined,
  };
}

export function resolveUserDepartment(
  user: Pick<UserAccount, "division" | "jobPositionId"> | null | undefined,
  jobPositions: readonly MasterJobPosition[]
): string {
  if (!user) return "";
  const explicit = user.division?.trim();
  if (explicit) return explicit;
  const pos = jobPositions.find((jp) => jp.id === user.jobPositionId);
  return pos?.department?.trim() || "";
}

export function collectAvailableDepartments(
  users: readonly UserAccount[],
  jobPositions: readonly MasterJobPosition[]
): string[] {
  const seen = new Map<string, string>();
  const addDept = (raw?: string) => {
    const clean = (raw || "").trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (!seen.has(key)) seen.set(key, clean);
  };
  for (const jp of jobPositions) {
    if (jp.isActive !== false) addDept(jp.department);
  }
  for (const u of users) {
    if (u.division) addDept(u.division);
  }
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
}

export type InvitationMatchReason =
  | "Semua Peserta"
  | "Department"
  | "Job Level"
  | "Jabatan"
  | "Perusahaan"
  | "Program Pelatihan"
  | "Kelas / Batch"
  | "Perorangan";

export interface AudienceMatchContext {
  enrollments?: readonly UserTrainingEnrollment[];
  tieredPrograms?: readonly TieredSchoolProgram[];
  schedules?: readonly TrainingSchedule[];
}

export function matchUserAgainstInvitationRule(
  user: UserAccount,
  rule: ParticipantInvitationRule | undefined | null,
  jobPositions: readonly MasterJobPosition[],
  context?: AudienceMatchContext
): { matched: boolean; reasons: InvitationMatchReason[] } {
  if (!rule || rule.mode !== "targeted") {
    return {
      matched: user.role === "trainee" && user.isActive,
      reasons: user.role === "trainee" && user.isActive ? ["Semua Peserta"] : [],
    };
  }

  const reasons: InvitationMatchReason[] = [];
  const configuredDimensions: boolean[] = [];
  const deptSet = new Set((rule.departments || []).map((d) => d.trim().toLowerCase()));
  const levelSet = new Set((rule.jobLevelIds || []).map(Number));
  const posSet = new Set((rule.jobPositionIds || []).map(Number));
  const companySet = new Set((rule.companyIds || []).map(Number));
  const programSet = new Set((rule.programIds || []).map(Number));
  const scheduleSet = new Set((rule.scheduleIds || []).map(Number));
  const userSet = new Set(rule.userIds || []);

  const userDiv = user.division?.trim().toLowerCase() || "";
  const posDept =
    jobPositions.find((jp) => jp.id === user.jobPositionId)?.department?.trim().toLowerCase() || "";

  if (deptSet.size > 0) {
    const ok = Boolean((userDiv && deptSet.has(userDiv)) || (posDept && deptSet.has(posDept)));
    configuredDimensions.push(ok);
    if (ok) reasons.push("Department");
  }
  if (levelSet.size > 0) {
    const ok = levelSet.has(Number(user.jobLevelId));
    configuredDimensions.push(ok);
    if (ok) reasons.push("Job Level");
  }
  if (posSet.size > 0) {
    const ok = posSet.has(Number(user.jobPositionId));
    configuredDimensions.push(ok);
    if (ok) reasons.push("Jabatan");
  }
  if (companySet.size > 0) {
    const ok = companySet.has(Number(user.companyId));
    configuredDimensions.push(ok);
    if (ok) reasons.push("Perusahaan");
  }
  if (programSet.size > 0) {
    const enrollments = (context?.enrollments || []).filter(
      (e) => e.traineeId === user.id && e.status !== "Cancelled"
    );
    const enrolledModuleIds = new Set(enrollments.map((e) => e.moduleId));
    const enrolledTrainingIds = new Set(enrollments.map((e) => e.trainingNameId));
    const linkedPrograms = (context?.tieredPrograms || []).filter((tp) => programSet.has(tp.id));
    const ok =
      linkedPrograms.some(
        (tp) =>
          (tp.linkedModuleId && enrolledModuleIds.has(tp.linkedModuleId)) ||
          (tp.sessions || []).some((s) => (s.moduleIds || []).some((m) => enrolledModuleIds.has(m))) ||
          (tp.invitedAudience ? tp.invitedAudience.userIds.includes(user.id) : false)
      ) ||
      Array.from(programSet).some((pid) => enrolledTrainingIds.has(pid));
    configuredDimensions.push(ok);
    if (ok) reasons.push("Program Pelatihan");
  }
  if (scheduleSet.size > 0) {
    const enrollments = (context?.enrollments || []).filter(
      (e) => e.traineeId === user.id && e.status !== "Cancelled"
    );
    const enrIds = new Set(enrollments.map((e) => e.id));
    const ok =
      enrollments.some((e) => e.scheduleId && scheduleSet.has(e.scheduleId)) ||
      (context?.schedules || []).some(
        (s) =>
          scheduleSet.has(s.id) &&
          (s.participantEnrollmentIds || []).some((eid) => enrIds.has(eid))
      );
    configuredDimensions.push(ok);
    if (ok) reasons.push("Kelas / Batch");
  }

  const individualMatch = userSet.has(user.id);
  if (individualMatch) {
    reasons.push("Perorangan");
  }

  if (configuredDimensions.length === 0 && userSet.size === 0) {
    return { matched: false, reasons: [] };
  }
  if (!user.isActive) {
    return { matched: false, reasons: [] };
  }
  if (individualMatch) {
    return { matched: true, reasons };
  }
  if (user.role !== "trainee") {
    return { matched: false, reasons: [] };
  }

  const logic = rule.matchLogic === "all" ? "all" : "any";
  const criteriaMatched =
    configuredDimensions.length > 0 &&
    (logic === "all"
      ? configuredDimensions.every(Boolean)
      : configuredDimensions.some(Boolean));

  return criteriaMatched ? { matched: true, reasons } : { matched: false, reasons: [] };
}

export function resolveInvitedUsersFromRule(params: {
  rule: ParticipantInvitationRule | undefined | null;
  users: readonly UserAccount[];
  jobPositions: readonly MasterJobPosition[];
  context?: AudienceMatchContext;
}): Array<{ user: UserAccount; reasons: InvitationMatchReason[] }> {
  const { rule, users, jobPositions, context } = params;
  const out: Array<{ user: UserAccount; reasons: InvitationMatchReason[] }> = [];
  for (const user of users) {
    const res = matchUserAgainstInvitationRule(user, rule, jobPositions, context);
    if (res.matched) {
      out.push({ user, reasons: res.reasons });
    }
  }
  return out.sort((a, b) => a.user.fullName.localeCompare(b.user.fullName));
}

export function computeEndTimeFromStart(startTime: string, durationMinutes: number): string {
  const m = String(startTime || "").trim().match(/^(\d{2}):(\d{2})$/);
  const baseH = m ? Number(m[1]) : 9;
  const baseM = m ? Number(m[2]) : 0;
  const startTotal = Math.min(23 * 60 + 58, Math.max(0, baseH * 60 + baseM));
  const rawDur = Number(durationMinutes);
  const add = rawDur > 0 ? Math.max(5, Math.min(12 * 60, Math.round(rawDur))) : 60;
  const endTotal = Math.min(23 * 60 + 59, startTotal + add);
  const hh = String(Math.floor(endTotal / 60)).padStart(2, "0");
  const mm = String(endTotal % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

/**
 * Formats optional minute durations; returns null when duration is disabled (<= 0).
 */
export function formatOptionalMinutes(
  minutes: number | null | undefined,
  style: "short" | "lower" | "long" | "compact" = "long"
): string | null {
  const n = Number(minutes);
  if (!Number.isFinite(n) || n <= 0) return null;
  const rounded = Math.round(n);
  if (style === "compact") return `${rounded}m`;
  if (style === "short") return `${rounded} mnt`;
  if (style === "lower") return `${rounded} menit`;
  return `${rounded} Menit`;
}

export interface ScheduleSyllabusComponentInfo {
  title: string;
  contentType: string;
  source: "module" | "future-leader" | "schedule-fallback";
  sessionTitle?: string;
}

/**
 * Resolves all syllabus component titles (from Module Catalog and Megavision Future Leader)
 * linked to a training schedule batch so schedule views can show component titles directly.
 */
export function getScheduleSyllabusComponents(
  schedule: Pick<
    TrainingSchedule,
    "id" | "moduleId" | "startDate" | "startTime" | "roomOrLink" | "batchCode" | "overrideUnapprovedReason"
  >,
  materials: readonly ModuleMaterial[],
  tieredPrograms: readonly TieredSchoolProgram[] = []
): ScheduleSyllabusComponentInfo[] {
  const seen = new Map<string, ScheduleSyllabusComponentInfo>();
  const addUnique = (entry: ScheduleSyllabusComponentInfo) => {
    const cleanTitle = String(entry.title || "").trim();
    if (!cleanTitle) return;
    const key = `${cleanTitle.toLowerCase()}::${String(entry.contentType || "").trim().toLowerCase()}`;
    const existing = seen.get(key);
    if (existing) {
      if (!existing.sessionTitle && entry.sessionTitle) {
        seen.set(key, { ...existing, sessionTitle: entry.sessionTitle });
      }
      return;
    }
    seen.set(key, { ...entry, title: cleanTitle });
  };

  for (const mat of materials) {
    if (mat.scheduleId === schedule.id) {
      addUnique({
        title: mat.materialTitle,
        contentType: mat.contentType,
        source: "module",
      });
    }
  }

  for (const tp of tieredPrograms) {
    for (const ses of tp.sessions || []) {
      for (const comp of ses.syllabusComponents || []) {
        if (comp.scheduleId === schedule.id) {
          addUnique({
            title: comp.title,
            contentType: comp.contentType,
            source: "future-leader",
            sessionTitle: `${tp.programCode} Sesi #${ses.sessionNumber}`,
          });
        }
      }
    }
  }

  // Fallback for legacy auto-scheduled syllabus records lacking persisted scheduleId
  const looksAutoSyllabus =
    schedule.overrideUnapprovedReason === "AUTO_SYLLABUS" ||
    String(schedule.batchCode || "").startsWith("SLB-") ||
    String(schedule.batchCode || "").startsWith("MFL-");

  if (seen.size === 0 && looksAutoSyllabus) {
    for (const mat of materials) {
      if (
        mat.moduleId === schedule.moduleId &&
        mat.scheduleDate === schedule.startDate &&
        (!mat.scheduleStartTime || mat.scheduleStartTime === schedule.startTime)
      ) {
        addUnique({
          title: mat.materialTitle,
          contentType: mat.contentType,
          source: "module",
        });
      }
    }
    for (const tp of tieredPrograms) {
      for (const ses of tp.sessions || []) {
        for (const comp of ses.syllabusComponents || []) {
          const modMatches =
            comp.moduleId === schedule.moduleId ||
            (!comp.moduleId &&
              (tp.linkedModuleId === schedule.moduleId || ses.moduleIds?.includes(schedule.moduleId)));
          if (
            modMatches &&
            comp.scheduleDate === schedule.startDate &&
            (!comp.scheduleStartTime || comp.scheduleStartTime === schedule.startTime)
          ) {
            addUnique({
              title: comp.title,
              contentType: comp.contentType,
              source: "future-leader",
              sessionTitle: `${tp.programCode} Sesi #${ses.sessionNumber}`,
            });
          }
        }
      }
    }
    if (seen.size === 0 && schedule.roomOrLink && !/^https?:\/\//i.test(schedule.roomOrLink.trim())) {
      const stripped = schedule.roomOrLink.trim().replace(/^\[[^\]]+\]\s*/, "");
      const m = stripped.match(/^(.+?)\s*\(([^()]{1,32})\)$/);
      if (m) {
        addUnique({
          title: m[1],
          contentType: m[2],
          source: "schedule-fallback",
        });
      } else if (stripped) {
        addUnique({
          title: stripped,
          contentType: "Silabus",
          source: "schedule-fallback",
        });
      }
    }
  }

  return Array.from(seen.values());
}

export function formatInvitationSummary(
  rule: ParticipantInvitationRule | undefined | null,
  jobLevels: readonly { id: number; levelName: string }[]
): string {
  if (!rule || rule.mode !== "targeted") {
    return "Semua Peserta Aktif";
  }
  const parts: string[] = [];
  if (rule.departments.length > 0) {
    parts.push(`${rule.departments.length} Department (${rule.departments.slice(0, 2).join(", ")}${rule.departments.length > 2 ? "..." : ""})`);
  }
  if (rule.jobLevelIds.length > 0) {
    const names = rule.jobLevelIds
      .map((id) => jobLevels.find((l) => l.id === id)?.levelName)
      .filter((x): x is string => Boolean(x));
    parts.push(`${rule.jobLevelIds.length} Job Level${names.length > 0 ? ` (${names.slice(0, 2).join(", ")}${names.length > 2 ? "..." : ""})` : ""}`);
  }
  if (rule.userIds.length > 0) {
    parts.push(`${rule.userIds.length} Perorangan`);
  }
  return parts.length > 0 ? parts.join(" + ") : "Undangan Khusus (Belum Ada Filter Dipilih)";
}
