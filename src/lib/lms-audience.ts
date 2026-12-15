import {
  MasterJobPosition,
  ParticipantInvitationRule,
  UserAccount,
} from "./lms-types";

export const DEFAULT_INVITATION_RULE: ParticipantInvitationRule = {
  mode: "all",
  departments: [],
  jobLevelIds: [],
  userIds: [],
};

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
  const jobLevelIds = Array.isArray(obj.jobLevelIds)
    ? Array.from(
        new Set(
          obj.jobLevelIds
            .map(Number)
            .filter((id) => Number.isInteger(id) && id > 0)
        )
      )
    : [];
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
  return {
    mode,
    departments,
    jobLevelIds,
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
  | "Perorangan";

export function matchUserAgainstInvitationRule(
  user: UserAccount,
  rule: ParticipantInvitationRule | undefined | null,
  jobPositions: readonly MasterJobPosition[]
): { matched: boolean; reasons: InvitationMatchReason[] } {
  if (!rule || rule.mode !== "targeted") {
    return {
      matched: user.role === "trainee" && user.isActive,
      reasons: user.role === "trainee" && user.isActive ? ["Semua Peserta"] : [],
    };
  }

  const reasons: InvitationMatchReason[] = [];
  const deptSet = new Set(rule.departments.map((d) => d.trim().toLowerCase()));
  const levelSet = new Set(rule.jobLevelIds.map(Number));
  const userSet = new Set(rule.userIds);

  const userDiv = user.division?.trim().toLowerCase() || "";
  const posDept =
    jobPositions.find((jp) => jp.id === user.jobPositionId)?.department?.trim().toLowerCase() || "";

  if ((userDiv && deptSet.has(userDiv)) || (posDept && deptSet.has(posDept))) {
    reasons.push("Department");
  }
  if (levelSet.has(Number(user.jobLevelId))) {
    reasons.push("Job Level");
  }
  if (userSet.has(user.id)) {
    reasons.push("Perorangan");
  }

  // When filtering by Department or Job Level, only target active trainees unless explicitly picked by Perorangan
  const onlyByIndividual = reasons.length === 1 && reasons[0] === "Perorangan";
  if (reasons.length === 0) {
    return { matched: false, reasons: [] };
  }
  if (!onlyByIndividual && (!user.isActive || user.role !== "trainee")) {
    // Allow explicit individual invite for any active user; org-wide filters apply to active trainees
    if (userSet.has(user.id) && user.isActive) {
      return { matched: true, reasons: ["Perorangan"] };
    }
    return { matched: false, reasons: [] };
  }
  if (!user.isActive) {
    return { matched: false, reasons: [] };
  }

  return { matched: true, reasons };
}

export function resolveInvitedUsersFromRule(params: {
  rule: ParticipantInvitationRule | undefined | null;
  users: readonly UserAccount[];
  jobPositions: readonly MasterJobPosition[];
}): Array<{ user: UserAccount; reasons: InvitationMatchReason[] }> {
  const { rule, users, jobPositions } = params;
  const out: Array<{ user: UserAccount; reasons: InvitationMatchReason[] }> = [];
  for (const user of users) {
    const res = matchUserAgainstInvitationRule(user, rule, jobPositions);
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
  const add = Math.max(5, Math.min(12 * 60, Math.round(Number(durationMinutes) || 60)));
  const endTotal = Math.min(23 * 60 + 59, startTotal + add);
  const hh = String(Math.floor(endTotal / 60)).padStart(2, "0");
  const mm = String(endTotal % 60).padStart(2, "0");
  return `${hh}:${mm}`;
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
