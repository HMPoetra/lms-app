import { monthNumberToRoman, resolveTrainerCertPeriod } from "./certificate-format";

export type ParticipantReportProgramStatus = "Draft" | "Active" | "Completed" | "Archived";
export type ParticipantReportCertStatus = "not_issued" | "valid" | "revoked";
export type ParticipantReportBulkBatchType =
  | "csv_import"
  | "score_update"
  | "cert_issue_bulk"
  | "cert_revoke_bulk"
  | "bulk_edit"
  | "bulk_delete";
export type ParticipantReportBulkBatchStatus = "Committed" | "Edited" | "Reverted";
export type ParticipantReportCategory =
  | "Excellence"
  | "Good"
  | "Sufficient"
  | "Below Average"
  | "Poor";
export type ParticipantReportPassStatus = "Done" | "Unfinished";
export type AvgDenominatorMode = "all_sessions" | "filled_sessions";

export type ScoreComponentKey = "attendance" | "participation" | "knowledge";

export interface ComponentScoringRule {
  label: string;
  weight: number; // Percentage, e.g., 20, 35, 45 (total ideally 100)
  target: number; // Target reality score (0-100), e.g., 100, 80, 100
}

export interface ProgramScoringConfig {
  attendance: ComponentScoringRule;
  participation: ComponentScoringRule;
  knowledge: ComponentScoringRule;
  passingGrade: number; // e.g., 80 (Matches PDF KPI: 16 passed / 9 failed)
  avgDenominator: AvgDenominatorMode; // "all_sessions" matches Excel formula
  excellenceThreshold: number; // e.g., 90
  goodThreshold: number; // e.g., 85
  belowAverageThreshold: number; // e.g., 50 (below this => Poor)
  organizationName: string;
  organizerText: string;
  certificateSubtitle: string;
  roleStatement: string;
  signerName: string;
  signerTitle: string;
  certSeriesCode: string; // e.g., "SER-PST" -> 001/SER-PST/XII/2026
}

export interface ParticipantReportSession {
  id: string;
  programId: string;
  sessionOrder: number;
  phaseName?: string;
  sessionLabel: string;
  sessionDate?: string; // YYYY-MM-DD
  timeRange?: string; // e.g., "13.30 - 15.00"
  durationMinutes: number;
  topicTitle: string;
  speakerName?: string;
  taskTitle?: string;
  taskDurationMinutes?: number;
  learningMethod?: string;
  mediaTools?: string;
  evaluationType?: string;
  detailActivity?: string;
  createdAt: string;
}

export interface SessionScoreInput {
  attendance?: number | null;
  participation?: number | null;
  knowledge?: number | null;
}

export interface ParticipantReportEntry {
  id: string;
  programId: string;
  userId?: string;
  sortOrder: number;
  fullName: string;
  jobLevel: string;
  soName: string; // System Operasi / Placement
  scores: Record<string, SessionScoreInput>; // keyed by session.id
  trainerNotes?: string;
  certificateNumber?: string;
  verificationCode?: string;
  certificateIssuedAt?: string;
  certificateStatus: ParticipantReportCertStatus;
  certificateRevokedReason?: string;
  certificateShowQr: boolean;
  bulkBatchId?: string;
  updatedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ParticipantReportBulkBatch {
  id: string;
  programId: string;
  batchCode: string;
  batchType: ParticipantReportBulkBatchType;
  fileName?: string;
  rowCount: number;
  entryIds: string[];
  payloadSnapshot?: Record<string, unknown>;
  status: ParticipantReportBulkBatchStatus;
  notes?: string;
  createdBy: string;
  createdByName?: string;
  updatedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ParticipantReportProgram {
  id: string;
  sourceType?: "module" | "future_leader" | "manual";
  sourceId?: string;
  programCode?: string;
  title: string;
  subtitle?: string;
  category: string;
  targetDepartment: string;
  totalDurationLabel?: string;
  learningObjectives: string[];
  scoringConfig: ProgramScoringConfig;
  status: ParticipantReportProgramStatus;
  createdBy: string;
  createdByName?: string;
  updatedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProgramSummaryDTO extends ParticipantReportProgram {
  sessionCount: number;
  participantCount: number;
  highestScore: number;
  lowestScore: number;
  averageScore: number;
  passedCount: number;
  failedCount: number;
  issuedCertCount: number;
}

export interface SessionComputedCell {
  sessionId: string;
  reality: number | null;
  score: number; // weighted contribution rounded to 1 decimal for display (exact float stored separately)
  rawScore: number;
}

export interface ComponentComputedResult {
  key: ScoreComponentKey;
  label: string;
  weight: number;
  target: number;
  cells: SessionComputedCell[];
  averageScore: number; // rounded to 1 decimal
  averageReality: number; // 0-100 rounded to 1 decimal
  rawAverageScore: number;
  filledCount: number;
}

export interface ParticipantComputedMetrics {
  entryId: string;
  attendance: ComponentComputedResult;
  participation: ComponentComputedResult;
  knowledge: ComponentComputedResult;
  finalScore: number; // rounded to 1 decimal
  rawFinalScore: number;
  category: ParticipantReportCategory;
  status: ParticipantReportPassStatus;
  passed: boolean;
  rank: number;
}

export interface ProgramKpiSummary {
  totalParticipants: number;
  highestScore: number;
  lowestScore: number;
  averageScore: number;
  passedCount: number;
  failedCount: number;
  issuedCertCount: number;
}

export interface ParticipantReportProgramDetail {
  program: ParticipantReportProgram;
  sessions: ParticipantReportSession[];
  entries: ParticipantReportEntry[];
  metricsByEntryId: Record<string, ParticipantComputedMetrics>;
  kpi: ProgramKpiSummary;
}

export const DEFAULT_SCORING_CONFIG: ProgramScoringConfig = {
  attendance: { label: "A. Attendance", weight: 20, target: 100 },
  participation: { label: "B. Participation", weight: 35, target: 80 },
  knowledge: { label: "C. Knowledge Test", weight: 45, target: 100 },
  passingGrade: 80,
  avgDenominator: "all_sessions",
  excellenceThreshold: 90,
  goodThreshold: 85,
  belowAverageThreshold: 50,
  organizationName: "PT. Cemerlang Multimedia",
  organizerText: "Training Center Department – PT Cemerlang Multimedia",
  certificateSubtitle: "Certificate of Achievement",
  roleStatement: "HAS SUCCESSFULLY COMPLETED THE PROGRAM",
  signerName: "DEMAZ HADI",
  signerTitle: "Training Center Manager",
  certSeriesCode: "SER-PST",
};

export function normalizeScoringConfig(
  raw?: Partial<ProgramScoringConfig> | null
): ProgramScoringConfig {
  const clampNum = (v: unknown, fallback: number, min: number, max: number) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  };
  return {
    attendance: {
      label: raw?.attendance?.label?.trim() || DEFAULT_SCORING_CONFIG.attendance.label,
      weight: clampNum(raw?.attendance?.weight, 20, 0, 100),
      target: clampNum(raw?.attendance?.target, 100, 1, 100),
    },
    participation: {
      label: raw?.participation?.label?.trim() || DEFAULT_SCORING_CONFIG.participation.label,
      weight: clampNum(raw?.participation?.weight, 35, 0, 100),
      target: clampNum(raw?.participation?.target, 80, 1, 100),
    },
    knowledge: {
      label: raw?.knowledge?.label?.trim() || DEFAULT_SCORING_CONFIG.knowledge.label,
      weight: clampNum(raw?.knowledge?.weight, 45, 0, 100),
      target: clampNum(raw?.knowledge?.target, 100, 1, 100),
    },
    passingGrade: clampNum(raw?.passingGrade, 80, 0, 100),
    avgDenominator:
      raw?.avgDenominator === "filled_sessions" ? "filled_sessions" : "all_sessions",
    excellenceThreshold: clampNum(raw?.excellenceThreshold, 90, 1, 100),
    goodThreshold: clampNum(raw?.goodThreshold, 85, 1, 100),
    belowAverageThreshold: clampNum(raw?.belowAverageThreshold, 50, 0, 99),
    organizationName:
      raw?.organizationName?.trim() || DEFAULT_SCORING_CONFIG.organizationName,
    organizerText:
      raw?.organizerText?.trim() || DEFAULT_SCORING_CONFIG.organizerText,
    certificateSubtitle:
      raw?.certificateSubtitle?.trim() || DEFAULT_SCORING_CONFIG.certificateSubtitle,
    roleStatement:
      raw?.roleStatement?.trim() || DEFAULT_SCORING_CONFIG.roleStatement,
    signerName: (raw?.signerName?.trim() || DEFAULT_SCORING_CONFIG.signerName).toUpperCase(),
    signerTitle:
      raw?.signerTitle?.trim() || DEFAULT_SCORING_CONFIG.signerTitle,
    certSeriesCode:
      (raw?.certSeriesCode?.trim() || DEFAULT_SCORING_CONFIG.certSeriesCode)
        .toUpperCase()
        .replace(/[^A-Z0-9-]+/g, "-")
        .slice(0, 24) || "SER-PST",
  };
}

export function round1(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 10) / 10;
}

export function formatParticipantCertSerial(
  seq: number,
  seriesCode = "SER-PST",
  rawDate?: string | Date | null
): string {
  const cleanSeq = Number.isFinite(seq) && seq > 0 ? Math.trunc(seq) : 1;
  const cleanSeries =
    String(seriesCode || "SER-PST")
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9-]+/g, "-") || "SER-PST";
  const { month, year } = resolveTrainerCertPeriod(rawDate);
  const roman = monthNumberToRoman(month);
  return `${String(cleanSeq).padStart(3, "0")}/${cleanSeries}/${roman}/${year}`;
}

export function sanitizeRealityScore(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const n = Number(String(raw).replace(",", "."));
  if (!Number.isFinite(n)) return null;
  return Math.min(100, Math.max(0, round1(n)));
}

export function resolveReportCategory(
  finalScore: number,
  cfg: ProgramScoringConfig
): ParticipantReportCategory {
  if (finalScore >= cfg.excellenceThreshold) return "Excellence";
  if (finalScore >= cfg.goodThreshold) return "Good";
  if (finalScore >= cfg.passingGrade) return "Sufficient";
  if (finalScore >= cfg.belowAverageThreshold) return "Below Average";
  return "Poor";
}

export function getCategoryBadgeClass(cat: ParticipantReportCategory): string {
  switch (cat) {
    case "Excellence":
      return "bg-emerald-50 text-emerald-800 border-emerald-200";
    case "Good":
      return "bg-teal-50 text-teal-800 border-teal-200";
    case "Sufficient":
      return "bg-sky-50 text-sky-800 border-sky-200";
    case "Below Average":
      return "bg-amber-50 text-amber-800 border-amber-200";
    default:
      return "bg-rose-50 text-rose-800 border-rose-200";
  }
}

export function getPassStatusBadgeClass(status: ParticipantReportPassStatus): string {
  return status === "Done"
    ? "bg-emerald-600 text-white border-emerald-600"
    : "bg-rose-50 text-rose-700 border-rose-200";
}

export function computeComponentResult(
  key: ScoreComponentKey,
  rule: ComponentScoringRule,
  sessions: ReadonlyArray<ParticipantReportSession>,
  scores: Record<string, SessionScoreInput>,
  avgDenominator: AvgDenominatorMode
): ComponentComputedResult {
  const weightFactor = rule.weight / 100;
  let sumScore = 0;
  let sumReality = 0;
  let filledCount = 0;

  const cells: SessionComputedCell[] = sessions.map((sess) => {
    const rawVal = scores?.[sess.id]?.[key];
    const reality =
      rawVal !== null && rawVal !== undefined && Number.isFinite(Number(rawVal))
        ? Math.min(100, Math.max(0, Number(rawVal)))
        : null;
    if (reality !== null) filledCount += 1;
    const effectiveReality = reality ?? 0;
    const rawScore = effectiveReality * weightFactor;
    sumScore += rawScore;
    sumReality += effectiveReality;
    return {
      sessionId: sess.id,
      reality,
      score: round1(rawScore),
      rawScore,
    };
  });

  const denom =
    sessions.length === 0
      ? 1
      : avgDenominator === "filled_sessions"
        ? Math.max(1, filledCount)
        : sessions.length;

  const rawAverageScore =
    sessions.length === 0 || (avgDenominator === "filled_sessions" && filledCount === 0)
      ? 0
      : sumScore / denom;
  const averageReality =
    sessions.length === 0 || (avgDenominator === "filled_sessions" && filledCount === 0)
      ? 0
      : round1(sumReality / denom);

  return {
    key,
    label: rule.label,
    weight: rule.weight,
    target: rule.target,
    cells,
    averageScore: round1(rawAverageScore),
    averageReality,
    rawAverageScore,
    filledCount,
  };
}

export function computeEntryMetrics(
  entry: ParticipantReportEntry,
  sessions: ReadonlyArray<ParticipantReportSession>,
  rawCfg: ProgramScoringConfig
): Omit<ParticipantComputedMetrics, "rank"> {
  const cfg = normalizeScoringConfig(rawCfg);
  const sortedSessions = [...sessions].sort((a, b) => a.sessionOrder - b.sessionOrder);
  const attendance = computeComponentResult(
    "attendance",
    cfg.attendance,
    sortedSessions,
    entry.scores || {},
    cfg.avgDenominator
  );
  const participation = computeComponentResult(
    "participation",
    cfg.participation,
    sortedSessions,
    entry.scores || {},
    cfg.avgDenominator
  );
  const knowledge = computeComponentResult(
    "knowledge",
    cfg.knowledge,
    sortedSessions,
    entry.scores || {},
    cfg.avgDenominator
  );

  const rawFinalScore =
    attendance.rawAverageScore +
    participation.rawAverageScore +
    knowledge.rawAverageScore;
  const finalScore = round1(rawFinalScore);
  const passed = finalScore >= cfg.passingGrade;
  const category = resolveReportCategory(finalScore, cfg);

  return {
    entryId: entry.id,
    attendance,
    participation,
    knowledge,
    finalScore,
    rawFinalScore,
    category,
    status: passed ? "Done" : "Unfinished",
    passed,
  };
}

export function computeProgramMetricsAndKpi(
  entries: ReadonlyArray<ParticipantReportEntry>,
  sessions: ReadonlyArray<ParticipantReportSession>,
  rawCfg: ProgramScoringConfig
): {
  metricsByEntryId: Record<string, ParticipantComputedMetrics>;
  kpi: ProgramKpiSummary;
} {
  const baseList = entries.map((e) => computeEntryMetrics(e, sessions, rawCfg));

  // Assign rank (1 = highest score, ties share rank)
  const sortedByScore = [...baseList].sort((a, b) => b.rawFinalScore - a.rawFinalScore);
  const rankMap = new Map<string, number>();
  let currentRank = 1;
  for (let i = 0; i < sortedByScore.length; i += 1) {
    if (i > 0 && Math.abs(sortedByScore[i].finalScore - sortedByScore[i - 1].finalScore) > 0.001) {
      currentRank = i + 1;
    }
    rankMap.set(sortedByScore[i].entryId, currentRank);
  }

  const metricsByEntryId: Record<string, ParticipantComputedMetrics> = {};
  for (const item of baseList) {
    metricsByEntryId[item.entryId] = {
      ...item,
      rank: rankMap.get(item.entryId) || 1,
    };
  }

  const totalParticipants = entries.length;
  if (totalParticipants === 0) {
    return {
      metricsByEntryId,
      kpi: {
        totalParticipants: 0,
        highestScore: 0,
        lowestScore: 0,
        averageScore: 0,
        passedCount: 0,
        failedCount: 0,
        issuedCertCount: 0,
      },
    };
  }

  let highestScore = -Infinity;
  let lowestScore = Infinity;
  let sumFinal = 0;
  let passedCount = 0;
  let failedCount = 0;
  let issuedCertCount = 0;

  for (const entry of entries) {
    const m = metricsByEntryId[entry.id];
    if (m.finalScore > highestScore) highestScore = m.finalScore;
    if (m.finalScore < lowestScore) lowestScore = m.finalScore;
    sumFinal += m.finalScore;
    if (m.passed) passedCount += 1;
    else failedCount += 1;
    if (entry.certificateStatus === "valid") issuedCertCount += 1;
  }

  return {
    metricsByEntryId,
    kpi: {
      totalParticipants,
      highestScore: round1(highestScore),
      lowestScore: round1(lowestScore),
      averageScore: round1(sumFinal / totalParticipants),
      passedCount,
      failedCount,
      issuedCertCount,
    },
  };
}

export function formatShortSessionDateId(isoDate?: string): string {
  if (!isoDate) return "";
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return isoDate;
  const months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  const day = Number(m[3]);
  const mon = months[Math.max(0, Math.min(11, Number(m[2]) - 1))];
  const yy = m[1].slice(2);
  return `${day} ${mon} ${yy}`;
}

export function buildProgramCsvExport(
  detail: ParticipantReportProgramDetail
): string {
  const { program, sessions, entries, metricsByEntryId } = detail;
  const cfg = program.scoringConfig;
  const sortedSessions = [...sessions].sort((a, b) => a.sessionOrder - b.sessionOrder);
  const esc = (v: unknown) => {
    const s = String(v ?? "");
    if (/[",\n\r;]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };

  const headers: string[] = ["No", "Full Name", "Job Level", "SO"];
  for (const s of sortedSessions) {
    const dt = s.sessionDate ? ` (${formatShortSessionDateId(s.sessionDate)})` : "";
    headers.push(`${cfg.attendance.label} ${s.sessionLabel}${dt} Reality`);
    headers.push(`${cfg.attendance.label} ${s.sessionLabel}${dt} Score`);
  }
  headers.push(`${cfg.attendance.label} Average`);

  for (const s of sortedSessions) {
    const dt = s.sessionDate ? ` (${formatShortSessionDateId(s.sessionDate)})` : "";
    headers.push(`${cfg.participation.label} ${s.sessionLabel}${dt} Reality`);
    headers.push(`${cfg.participation.label} ${s.sessionLabel}${dt} Score`);
  }
  headers.push(`${cfg.participation.label} Average`);

  for (const s of sortedSessions) {
    const dt = s.sessionDate ? ` (${formatShortSessionDateId(s.sessionDate)})` : "";
    headers.push(`${cfg.knowledge.label} ${s.sessionLabel}${dt} Reality`);
    headers.push(`${cfg.knowledge.label} ${s.sessionLabel}${dt} Score`);
  }
  headers.push(`${cfg.knowledge.label} Average`);
  headers.push("FINAL SCORE (A+B+C)", "Category", "Status", "No Sertifikat", "Status Sertifikat");

  const rows: string[] = [headers.map(esc).join(",")];
  entries.forEach((e, idx) => {
    const m = metricsByEntryId[e.id] || computeEntryMetrics(e, sortedSessions, cfg);
    const cols: unknown[] = [idx + 1, e.fullName, e.jobLevel, e.soName];
    for (const c of m.attendance.cells) {
      cols.push(c.reality ?? 0, c.score.toFixed(1));
    }
    cols.push(m.attendance.averageScore.toFixed(1));
    for (const c of m.participation.cells) {
      cols.push(c.reality ?? 0, c.score.toFixed(1));
    }
    cols.push(m.participation.averageScore.toFixed(1));
    for (const c of m.knowledge.cells) {
      cols.push(c.reality ?? 0, c.score.toFixed(1));
    }
    cols.push(m.knowledge.averageScore.toFixed(1));
    cols.push(
      m.finalScore.toFixed(1),
      m.category,
      m.status,
      e.certificateNumber || "",
      e.certificateStatus
    );
    rows.push(cols.map(esc).join(","));
  });

  return "\uFEFF" + rows.join("\r\n");
}

export function parseCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  result.push(cur.trim());
  return result;
}

export function buildBulkImportTemplateCsv(
  sessions: ReadonlyArray<ParticipantReportSession>
): string {
  const sorted = [...sessions].sort((a, b) => a.sessionOrder - b.sessionOrder);
  const headers: string[] = ["Nama Lengkap", "Job Level", "SO"];
  for (const s of sorted) headers.push(`A_S${s.sessionOrder}`);
  for (const s of sorted) headers.push(`B_S${s.sessionOrder}`);
  for (const s of sorted) headers.push(`C_S${s.sessionOrder}`);

  const sampleRow: string[] = ["Contoh Peserta", "Teknisi SC", "Bandung"];
  for (let i = 0; i < sorted.length; i += 1) sampleRow.push("100");
  for (let i = 0; i < sorted.length; i += 1) sampleRow.push("85");
  for (let i = 0; i < sorted.length; i += 1) sampleRow.push("90");

  return "\uFEFF" + [headers.join(","), sampleRow.join(",")].join("\r\n");
}

export interface ParsedBulkParticipantRow {
  fullName: string;
  jobLevel: string;
  soName: string;
  scores?: Record<string, SessionScoreInput>;
}

export function parseParticipantsCsv(
  csvText: string,
  sessions: ReadonlyArray<ParticipantReportSession> = []
): ParsedBulkParticipantRow[] {
  const lines = csvText
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];
  const delimiter =
    (lines[0].match(/;/g)?.length || 0) > (lines[0].match(/,/g)?.length || 0)
      ? ";"
      : ",";

  const firstColsRaw = parseCsvLine(lines[0], delimiter);
  const firstCols = firstColsRaw.map((c) => c.toLowerCase().trim());
  const looksLikeHeader = firstCols.some((c) =>
    /^(no|nama|full\s*name|name|job|level|so|penempatan|placement|a_s\d|b_s\d|c_s\d)/.test(c)
  );
  const dataLines = looksLikeHeader ? lines.slice(1) : lines;

  let nameIdx = 0;
  let jobIdx = 1;
  let soIdx = 2;
  const sessionByOrder = new Map<number, ParticipantReportSession>();
  for (const s of sessions) sessionByOrder.set(s.sessionOrder, s);

  const scoreColMap: Array<{ colIdx: number; sessionId: string; comp: ScoreComponentKey }> = [];

  if (looksLikeHeader) {
    const foundName = firstCols.findIndex((c) => /nama|full\s*name|name/.test(c));
    const foundJob = firstCols.findIndex((c) => /job|jabatan|level|posisi/.test(c));
    const foundSo = firstCols.findIndex((c) => /^(so|system|placement|penempatan|cabang)/.test(c));
    if (foundName >= 0) nameIdx = foundName;
    if (foundJob >= 0) jobIdx = foundJob;
    if (foundSo >= 0) soIdx = foundSo;

    firstColsRaw.forEach((rawCol, cIdx) => {
      const m = rawCol.trim().match(/^([ABC])[\s_-]*(?:S|SESI|SESSION)[\s_-]*(\d+)(?:[\s_-]*REAL(?:ITY)?)?$/i);
      if (!m) return;
      const comp: ScoreComponentKey =
        m[1].toUpperCase() === "A"
          ? "attendance"
          : m[1].toUpperCase() === "B"
            ? "participation"
            : "knowledge";
      const orderNum = Number(m[2]);
      const sess = sessionByOrder.get(orderNum);
      if (sess) {
        scoreColMap.push({ colIdx: cIdx, sessionId: sess.id, comp });
      }
    });
  }

  const out: ParsedBulkParticipantRow[] = [];
  for (const line of dataLines) {
    const cols = parseCsvLine(line, delimiter);
    const fullName = (cols[nameIdx] || "").trim();
    if (!fullName) continue;
    const row: ParsedBulkParticipantRow = {
      fullName,
      jobLevel: (cols[jobIdx] || "").trim(),
      soName: (cols[soIdx] || "").trim(),
    };
    if (scoreColMap.length > 0) {
      const scores: Record<string, SessionScoreInput> = {};
      for (const mapping of scoreColMap) {
        const val = sanitizeRealityScore(cols[mapping.colIdx]);
        if (val !== null) {
          scores[mapping.sessionId] = {
            ...(scores[mapping.sessionId] || {}),
            [mapping.comp]: val,
          };
        }
      }
      if (Object.keys(scores).length > 0) {
        row.scores = scores;
      }
    }
    out.push(row);
  }
  return out;
}

/**
 * Builds the exact Leadership Training Program seed derived directly from the
 * user's uploaded Lesson Plan (`BLD-OPS-LP-003`) & Score Monitoring PDFs
 * (7 sessions, 25 participants). Only invoked once if storage has never been seeded.
 */
export function buildLeadershipSupervisorSeed(): {
  program: ParticipantReportProgram;
  sessions: ParticipantReportSession[];
  entries: ParticipantReportEntry[];
} {
  const programId = "pr-prog-bld-ops-lp-003";
  const nowIso = "2026-12-22T15:30:00+07:00";

  const program: ParticipantReportProgram = {
    id: programId,
    programCode: "BLD-OPS-LP-003",
    title: "Leadership Training Score Monitoring — Kandidat Supervisor Eng SO",
    subtitle: "Program Pelatihan Calon Supervisor Engineering SO",
    category: "Blended/Mixed Category (BLD)",
    targetDepartment: "Operations & Logistics (OPS)",
    totalDurationLabel: "19 Jam Pelatihan (840 Menit)",
    learningObjectives: [
      "Peserta dapat memahami dan menganalisa Standard Operasional dan Prosedur yang berlaku di System Operator.",
      "Membangun Kemampuan Kepemimpinan dan Pengelolaan Tim (People Management).",
      "Mengembangkan Keterampilan Analitis dan Pemecahan Masalah (Problem Solving).",
    ],
    scoringConfig: { ...DEFAULT_SCORING_CONFIG },
    status: "Active",
    createdBy: "system-seed",
    createdByName: "Training Center Department",
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const sessionDefs: Array<Omit<ParticipantReportSession, "id" | "programId" | "createdAt">> = [
    {
      sessionOrder: 1,
      phaseName: "FASE 1: FONDASI TEKNIS DAN OPERASIONAL",
      sessionLabel: "Session 1",
      sessionDate: "2026-11-10",
      timeRange: "13.30 - 15.00",
      durationMinutes: 90,
      topicTitle: "Standar Operasional & Prosedur (SOP) System Operator SO",
      speakerName: "Bpk. Ari Rahman",
      taskTitle: "Tugas 1: Studi Kasus & Analisis Kesesuaian Prosedur (oleh Bpk. Mohamad Ikmal Hafidhin)",
      taskDurationMinutes: 30,
      learningMethod: "Ceramah (Presentasi), Tanya Jawab, Diskusi Interaktif, Studi Kasus",
      mediaTools: "Laptop, Slide Powerpoint, SOP, Task Guideline, Lembar Kerja",
      evaluationType: "Pengerjaan 10 soal Post-test & Lembar Kerja Tugas Pekanan",
      detailActivity: "Memahami Standard Operating Procedures (SOP) dan Work Instructions (WI) departemen engineering serta merumuskan checklist WI lapangan.",
    },
    {
      sessionOrder: 2,
      phaseName: "FASE 1: FONDASI TEKNIS DAN OPERASIONAL",
      sessionLabel: "Session 2",
      sessionDate: "2026-11-17",
      timeRange: "13.30 - 15.00",
      durationMinutes: 90,
      topicTitle: "Kesehatan, Keselamatan Kerja, dan Lingkungan (K3L)",
      speakerName: "Bpk. Dian Mudiana",
      taskTitle: "Tugas 2: Penyusunan Job Safety Analysis (JSA) & Form Permit to Work (oleh Bpk. Demaz Fauzi Hadi)",
      taskDurationMinutes: 30,
      learningMethod: "Ceramah, Tanya Jawab, Diskusi Interaktif, Praktik / Workshop JSA",
      mediaTools: "Laptop, Slide Powerpoint, SOP, Task Guideline, Lembar Kerja",
      evaluationType: "Post-test, Survey & Form Penilaian Tugas",
      detailActivity: "Memahami K3, identifikasi bahaya (HAZOP/JSA), izin kerja berbahaya (Permit to Work), dan penggunaan APD wajib.",
    },
    {
      sessionOrder: 3,
      phaseName: "FASE 1: FONDASI TEKNIS DAN OPERASIONAL",
      sessionLabel: "Session 3",
      sessionDate: "2026-11-24",
      timeRange: "13.30 - 15.00",
      durationMinutes: 90,
      topicTitle: "Pengelolaan Aset & Material Instalasi, Troubleshooting, dll.",
      speakerName: "Bpk. Saepul Anwar",
      taskTitle: "Tugas 3: Klasifikasi Suku Cadang Kritis & Form Inventarisasi Gudang Teknik (oleh Moderator)",
      taskDurationMinutes: 30,
      learningMethod: "Ceramah, Tanya Jawab, Studi Kasus & Latihan Simulasi Inventarisasi",
      mediaTools: "Laptop, Slide Powerpoint, SOP, Task Guideline, Lembar Kerja",
      evaluationType: "Post-test, Survey & Form Penilaian Tugas",
      detailActivity: "Memahami manajemen inventaris gudang teknik, klasifikasi Critical Spare Parts vs Non-Kritis, dan alur stock control.",
    },
    {
      sessionOrder: 4,
      phaseName: "FASE 2: KEPEMIMPINAN DAN MANAGEMENT TIM",
      sessionLabel: "Session 4",
      sessionDate: "2026-12-01",
      timeRange: "13.30 - 15.00",
      durationMinutes: 90,
      topicTitle: "Pengantar Kepemimpinan (Supervisory Leadership)",
      speakerName: "Bpk. Danan Setiawan",
      taskTitle: "Tugas 4: Simulasi Studi Kasus Transisi Peran & Komunikasi Asertif (oleh Moderator)",
      taskDurationMinutes: 30,
      learningMethod: "Ceramah, Tanya Jawab, Diskusi Interaktif, Simulasi & Studi Kasus",
      mediaTools: "Laptop, Slide Powerpoint, SOP, Task Guideline, Lembar Kerja",
      evaluationType: "Post-test, Survey & Form Penilaian Tugas",
      detailActivity: "Memahami transisi peran dari rekan kerja menjadi atasan/supervisor serta komunikasi efektif dan asertif dengan tim.",
    },
    {
      sessionOrder: 5,
      phaseName: "FASE 2: KEPEMIMPINAN DAN MANAGEMENT TIM",
      sessionLabel: "Session 5",
      sessionDate: "2026-12-08",
      timeRange: "13.30 - 15.00",
      durationMinutes: 90,
      topicTitle: "Delegasi, Penugasan Tugas & Resolusi Konflik",
      speakerName: "Bpk. Demaz Fauzi Hadi",
      taskTitle: "Tugas 5: Matriks Delegasi & Pemetaan Kompetensi Tim / Skill-Matrix (oleh Moderator)",
      taskDurationMinutes: 30,
      learningMethod: "Ceramah, Tanya Jawab, Studi Kasus & Diskusi Kelompok",
      mediaTools: "Laptop, Slide Powerpoint, SOP, Task Guideline, Lembar Kerja",
      evaluationType: "Post-test, Survey & Form Penilaian Tugas",
      detailActivity: "Menyusun Task Allocation Matrix sesuai kompetensi teknisi dan strategi resolusi konflik pembagian kerja.",
    },
    {
      sessionOrder: 6,
      phaseName: "FASE 2: KEPEMIMPINAN DAN MANAGEMENT TIM",
      sessionLabel: "Session 6",
      sessionDate: "2026-12-15",
      timeRange: "13.30 - 15.00",
      durationMinutes: 90,
      topicTitle: "Manajemen Kinerja (Performance Management)",
      speakerName: "Bpk. Demaz Fauzi Hadi",
      taskTitle: "Tugas 6: Penyusunan KPI Lapangan & Simulasi Feedback Konstruktif (oleh Moderator)",
      taskDurationMinutes: 30,
      learningMethod: "Ceramah, Tanya Jawab, Roleplay / Simulasi Evaluasi Kinerja",
      mediaTools: "Laptop, Slide Powerpoint, SOP, Task Guideline, Lembar Kerja",
      evaluationType: "Post-test, Survey & Form Penilaian Tugas",
      detailActivity: "Merancang 3 metrik KPI harian/bulanan tim teknisi dan praktik feedback konstruktif dengan metode SBI (Situation-Behavior-Impact).",
    },
    {
      sessionOrder: 7,
      phaseName: "FASE TAMBAHAN: KEMAMPUAN PENGOLAHAN DATA DAN EMAIL",
      sessionLabel: "Session 7",
      sessionDate: "2026-12-22",
      timeRange: "13.30 - 15.00",
      durationMinutes: 90,
      topicTitle: "Pemahaman Microsoft Excel, Word, PowerPoint dan Prosedur Kirim Email",
      speakerName: "Bpk. Ikmal Hafidhin",
      taskTitle: "Tugas 7: Pengolahan Data dan Pembuatan Email Profesional (oleh Moderator)",
      taskDurationMinutes: 30,
      learningMethod: "Ceramah, Tanya Jawab, Simulasi & Studi Kasus",
      mediaTools: "Laptop, Slide Powerpoint, Task Guideline, Lembar Kerja",
      evaluationType: "Post-test, Survey & Form Penilaian Tugas",
      detailActivity: "Menguasai pengolahan data Microsoft Office dan standar korespondensi email operasional secara profesional.",
    },
  ];

  const sessions: ParticipantReportSession[] = sessionDefs.map((s) => ({
    ...s,
    id: `pr-sess-lp003-${s.sessionOrder}`,
    programId,
    createdAt: nowIso,
  }));

  const rawParticipants: Array<{
    name: string;
    job: string;
    so: string;
    a: number[];
    b: number[];
    c: number[];
  }> = [
    { name: "Farhan Maulana Putra", job: "Maintenance Network", so: "Bandung", a: [0, 100, 100, 100, 100, 100, 100], b: [0, 80, 90, 80, 90, 90, 90], c: [0, 80, 80, 90, 100, 100, 100] },
    { name: "Akbar Wijaya", job: "Maintenance Network", so: "Bandung", a: [0, 100, 100, 100, 100, 100, 100], b: [0, 80, 90, 90, 90, 90, 90], c: [0, 100, 80, 80, 80, 100, 100] },
    { name: "Febrian Prayoga", job: "Maintenance HE", so: "Bandung", a: [0, 100, 100, 100, 100, 97, 97], b: [0, 85, 80, 80, 80, 80, 80], c: [0, 100, 80, 80, 80, 80, 80] },
    { name: "Agil Andhika Firdaus", job: "Teknisi SC", so: "Bandung", a: [0, 100, 100, 100, 100, 100, 100], b: [0, 80, 95, 80, 80, 95, 80], c: [0, 100, 80, 80, 100, 90, 80] },
    { name: "Naufal Nur Fallah", job: "Teknisi SC", so: "Bandung", a: [0, 100, 100, 100, 100, 100, 100], b: [0, 80, 90, 90, 90, 90, 90], c: [0, 100, 80, 100, 100, 90, 100] },
    { name: "Indra Sandra Irawan", job: "Teknisi SC", so: "Bandung", a: [0, 100, 100, 0, 100, 0, 0], b: [0, 80, 80, 90, 85, 0, 0], c: [0, 100, 70, 0, 100, 0, 0] },
    { name: "Ibnu Ramadhan Maulana", job: "Teknisi SC", so: "Bandung", a: [0, 100, 100, 100, 100, 100, 100], b: [0, 80, 90, 90, 90, 90, 90], c: [0, 100, 90, 80, 100, 80, 100] },
    { name: "Rifky Nurfauzi Rahman", job: "Teknisi NC", so: "Bandung", a: [0, 100, 100, 100, 100, 100, 100], b: [0, 85, 95, 90, 90, 95, 90], c: [0, 80, 80, 100, 70, 60, 60] },
    { name: "Hendrik Kurniawan", job: "Teknisi NC", so: "Bandung", a: [0, 0, 0, 0, 100, 0, 0], b: [0, 0, 0, 90, 85, 0, 0], c: [0, 0, 0, 0, 90, 0, 0] },
    { name: "Teguh Pamujiwidodo", job: "Teknisi NC", so: "Bandung", a: [0, 100, 100, 100, 100, 100, 100], b: [0, 85, 90, 95, 90, 95, 90], c: [0, 90, 80, 80, 90, 80, 90] },
    { name: "Fahrizal", job: "SC", so: "Bogor", a: [100, 100, 100, 97, 100, 100, 100], b: [80, 80, 80, 90, 80, 80, 80], c: [100, 100, 80, 80, 100, 80, 90] },
    { name: "Saiful Mahrif", job: "SC", so: "Bogor", a: [100, 100, 100, 100, 100, 0, 0], b: [80, 80, 90, 95, 90, 10, 0], c: [80, 100, 40, 0, 0, 0, 0] },
    { name: "Deris Siantara", job: "SC", so: "Bogor", a: [100, 97, 100, 100, 0, 100, 100], b: [80, 80, 90, 90, 90, 95, 90], c: [100, 90, 80, 80, 0, 100, 80] },
    { name: "Dwi Sacti", job: "SC", so: "Bogor", a: [100, 100, 100, 100, 100, 100, 100], b: [80, 80, 90, 90, 90, 90, 90], c: [90, 100, 90, 90, 80, 80, 80] },
    { name: "Dwi Rizki Ramadhan", job: "SC", so: "Bogor", a: [100, 100, 100, 100, 0, 0, 100], b: [80, 85, 90, 0, 0, 0, 80], c: [90, 90, 90, 80, 80, 80, 100] },
    { name: "Guna Setiawan", job: "SC", so: "Bogor", a: [100, 100, 0, 100, 0, 100, 100], b: [80, 85, 0, 90, 0, 90, 90], c: [100, 90, 80, 80, 80, 100, 90] },
    { name: "Erwan Ermana, S.Kom", job: "SC", so: "Bogor", a: [100, 100, 97, 0, 100, 100, 0], b: [80, 80, 85, 95, 95, 80, 0], c: [90, 100, 80, 0, 90, 60, 0] },
    { name: "Ismatullah", job: "Construction", so: "Bogor", a: [100, 100, 100, 100, 0, 100, 100], b: [80, 85, 90, 0, 90, 95, 90], c: [90, 90, 80, 80, 80, 90, 100] },
    { name: "Iqbal Nurhaditia", job: "Teknisi NC", so: "Bogor", a: [100, 100, 100, 100, 100, 100, 100], b: [80, 85, 95, 90, 90, 80, 80], c: [90, 100, 80, 80, 100, 90, 80] },
    { name: "Bima Ayudya Rizky", job: "Teknisi NC", so: "Bogor", a: [100, 100, 100, 100, 100, 100, 100], b: [80, 85, 95, 90, 90, 80, 80], c: [80, 90, 100, 80, 80, 80, 80] },
    { name: "Erwin Ardiansyah", job: "Teknisi NC", so: "Bogor", a: [100, 100, 100, 100, 100, 97, 100], b: [80, 80, 90, 90, 90, 80, 80], c: [90, 90, 90, 80, 80, 80, 100] },
    { name: "Alfian Sulton", job: "Maintenance HE", so: "Bogor", a: [0, 0, 0, 0, 0, 0, 0], b: [0, 0, 0, 0, 0, 0, 0], c: [0, 0, 0, 0, 0, 0, 0] },
    { name: "Yudi Prabowo", job: "Maintenance Network", so: "Bogor", a: [100, 100, 100, 100, 0, 100, 100], b: [80, 80, 90, 90, 0, 90, 80], c: [100, 100, 90, 80, 80, 80, 80] },
    { name: "Muhammad Muntako", job: "NOC", so: "HQ", a: [100, 100, 100, 100, 100, 100, 100], b: [80, 85, 95, 90, 90, 80, 80], c: [100, 90, 80, 90, 90, 100, 90] },
    { name: "Asep Kurniawan", job: "NOC", so: "HQ", a: [100, 100, 100, 100, 100, 100, 100], b: [80, 80, 90, 90, 90, 80, 90], c: [100, 100, 100, 80, 90, 80, 90] },
  ];

  const entries: ParticipantReportEntry[] = rawParticipants.map((p, idx) => {
    const scores: Record<string, SessionScoreInput> = {};
    sessions.forEach((sess, sIdx) => {
      scores[sess.id] = {
        attendance: p.a[sIdx] ?? 0,
        participation: p.b[sIdx] ?? 0,
        knowledge: p.c[sIdx] ?? 0,
      };
    });
    return {
      id: `pr-entry-lp003-${String(idx + 1).padStart(2, "0")}`,
      programId,
      sortOrder: idx + 1,
      fullName: p.name,
      jobLevel: p.job,
      soName: p.so,
      scores,
      certificateStatus: "not_issued",
      certificateShowQr: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  });

  return { program, sessions, entries };
}

export const DEFAULT_PROGRAM_CATEGORIES: readonly string[] = [
  "Blended/Mixed Category (BLD)",
  "Technical & Field (TEK)",
  "Leadership & Management (LDR)",
  "Soft Skill & Service (SSK)",
  "Onboarding / New Employee (ONB)",
];

export function extractProgramCodeAbbrev(raw: string | undefined | null, fallback: string): string {
  const clean = String(raw || "").trim();
  if (!clean) return fallback;
  const parenMatch = clean.match(/\(([A-Za-z0-9]{2,6})\)/);
  if (parenMatch) {
    return parenMatch[1].toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4) || fallback;
  }
  const words = clean
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !["DAN", "AND", "OF", "THE", "FOR", "DI", "KE"].includes(w));
  if (words.length === 0) return fallback;
  if (words.length === 1) {
    return words[0].slice(0, 3).padEnd(2, "X");
  }
  const initials = words.map((w) => w[0]).join("").slice(0, 3);
  return initials.length >= 2 ? initials : words[0].slice(0, 3);
}

export function computeNextProgramCode(
  existingPrograms: Array<{ programCode?: string | null }>,
  category?: string | null,
  targetDepartment?: string | null
): string {
  let maxSeq = 0;
  for (const p of existingPrograms || []) {
    const code = String(p?.programCode || "").trim();
    if (!code) continue;
    const match = code.match(/(\d+)\s*$/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isInteger(n) && n > maxSeq) maxSeq = n;
    }
  }
  const nextSeq = maxSeq + 1;
  const catCode = extractProgramCodeAbbrev(category, "BLD");
  const deptCode = extractProgramCodeAbbrev(targetDepartment, "OPS");
  return `${catCode}-${deptCode}-LP-${String(nextSeq).padStart(3, "0")}`;
}
