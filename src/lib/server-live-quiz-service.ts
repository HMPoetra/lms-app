import crypto from "node:crypto";
import type { NextResponse } from "next/server";
import type {
  AssessmentSubmissionAnswerItem,
  AssessmentSubmissionRecord,
  ModuleQuizPackage,
  UserAccount,
} from "./lms-types";
import {
  DEFAULT_MODULE_WEIGHT_CONFIG,
  deriveQuizShareCode,
  evaluateCrosswordSubmission,
  evaluateMcSubmission,
  evaluateSopStepsSubmission,
  formatMcOptionWithLetter,
} from "./lms-engine";
import {
  commitSnapshotCache,
  createCertSeqAllocatorFromSnapshot,
  readFullSnapshotFromDb,
  withDbTransaction,
  writeSnapshotIntoDb,
} from "./server-db";
import { getSigningSecret } from "./server-security";
import { supabaseSelectAll, supabaseSelectSingle, supabaseUpsert } from "./supabase-admin";
import { handleOperationsAction } from "./server-actions-operations";
import type {
  LiveQuizCheatEvent,
  LiveQuizCheatEventType,
  LiveQuizLeaderboardEntry,
  LiveQuizParticipantEntry,
  LiveQuizQuestionReviewItem,
  LiveQuizSessionState,
} from "./live-quiz-types";

export const QUIZ_GUEST_COOKIE = "lms_quiz_guest";
const QUIZ_GUEST_TTL_SECONDS = 24 * 60 * 60;

export interface QuizGuestTokenPayload {
  guestKey: string;
  displayName?: string;
  exp: number;
}

export function getLiveQuizMetaKey(quizPackageId: string): string {
  const hash = crypto
    .createHash("sha1")
    .update(String(quizPackageId))
    .digest("hex")
    .slice(0, 24);
  return `qlive_${hash}`;
}

export function getAttemptCounterMetaKey(quizPackageId: string): string {
  const hash = crypto
    .createHash("sha1")
    .update(String(quizPackageId))
    .digest("hex")
    .slice(0, 24);
  return `qatt_${hash}`;
}

export function createNewQuizGuestKey(): string {
  return `qg_${crypto.randomBytes(8).toString("hex")}`;
}

export function signQuizGuestToken(
  guestKey: string,
  displayName?: string
): string {
  const payload: QuizGuestTokenPayload = {
    guestKey,
    displayName: displayName ? displayName.trim().slice(0, 100) : undefined,
    exp: Math.floor(Date.now() / 1000) + QUIZ_GUEST_TTL_SECONDS,
  };
  const encodedBody = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(encodedBody)
    .digest("base64url");
  return `${encodedBody}.${sig}`;
}

export function verifyQuizGuestToken(token: string): QuizGuestTokenPayload | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encodedBody, providedSig] = parts;
  if (!encodedBody || !providedSig) return null;
  try {
    const expectedSig = crypto
      .createHmac("sha256", getSigningSecret())
      .update(encodedBody)
      .digest("base64url");
    const a = Buffer.from(providedSig, "utf8");
    const b = Buffer.from(expectedSig, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

    const decoded = JSON.parse(
      Buffer.from(encodedBody, "base64url").toString("utf8")
    ) as Partial<QuizGuestTokenPayload>;
    if (
      typeof decoded.guestKey !== "string" ||
      !decoded.guestKey.startsWith("qg_") ||
      typeof decoded.exp !== "number" ||
      decoded.exp <= Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return {
      guestKey: decoded.guestKey,
      displayName: typeof decoded.displayName === "string" ? decoded.displayName : undefined,
      exp: decoded.exp,
    };
  } catch {
    return null;
  }
}

export function readQuizGuestCookieFromRequest(
  request: Request
): QuizGuestTokenPayload | null {
  const raw = request.headers.get("cookie") || "";
  if (!raw) return null;
  const prefix = `${QUIZ_GUEST_COOKIE}=`;
  for (const part of raw.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return verifyQuizGuestToken(decodeURIComponent(trimmed.slice(prefix.length)));
    }
  }
  return null;
}

export function attachQuizGuestCookie(
  response: NextResponse,
  guestKey: string,
  displayName?: string
): void {
  const token = signQuizGuestToken(guestKey, displayName);
  response.cookies.set(QUIZ_GUEST_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: QUIZ_GUEST_TTL_SECONDS,
  });
}

async function readSystemMetaJson<T>(metaKey: string): Promise<T | null> {
  const row = await supabaseSelectSingle<{ meta_value: string }>("system_meta", {
    select: "meta_value",
    filters: [["meta_key", `eq.${metaKey}`]],
  });
  if (!row?.meta_value) return null;
  try {
    return JSON.parse(row.meta_value) as T;
  } catch {
    return null;
  }
}

async function writeSystemMetaJson(metaKey: string, value: unknown): Promise<void> {
  await supabaseUpsert(
    "system_meta",
    [
      {
        meta_key: metaKey,
        meta_value: JSON.stringify(value),
        updated_at: new Date().toISOString(),
      },
    ],
    "meta_key"
  );
}

interface AttemptCounterStore {
  byKey: Record<
    string,
    {
      count: number;
      lastScore?: number;
      lastPassed?: boolean | null;
      lastReviewStatus?: "graded" | "pending_review";
      lastSubmittedAt?: string;
    }
  >;
}

function buildParticipantAttemptIdentifiers(params: {
  guestKey?: string | null;
  participantName?: string | null;
  participantUnit?: string | null;
}): string[] {
  const keys: string[] = [];
  if (params.guestKey) {
    keys.push(`gk:${params.guestKey}`);
  }
  const normName = String(params.participantName || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  if (normName.length >= 2) {
    const normUnit = String(params.participantUnit || "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");
    keys.push(`nm:${normName}|${normUnit}`);
  }
  return keys;
}

export async function getPublicQuizAttemptStatus(params: {
  quizPackageId: string;
  attemptLimit: number;
  guestKey?: string | null;
  participantName?: string | null;
  participantUnit?: string | null;
}): Promise<{
  attemptLimit: number;
  usedAttempts: number;
  limitReached: boolean;
  lastScore?: number;
  lastPassed?: boolean | null;
  lastReviewStatus?: "graded" | "pending_review";
}> {
  const limit = Math.max(0, Math.floor(Number(params.attemptLimit || 0)));
  if (limit <= 0) {
    return { attemptLimit: 0, usedAttempts: 0, limitReached: false };
  }
  const store = await readSystemMetaJson<AttemptCounterStore>(
    getAttemptCounterMetaKey(params.quizPackageId)
  );
  if (!store?.byKey) {
    return { attemptLimit: limit, usedAttempts: 0, limitReached: false };
  }
  const ids = buildParticipantAttemptIdentifiers(params);
  let maxCount = 0;
  let lastInfo: AttemptCounterStore["byKey"][string] | undefined;
  for (const id of ids) {
    const rec = store.byKey[id];
    if (rec && rec.count >= maxCount) {
      maxCount = rec.count;
      lastInfo = rec;
    }
  }
  return {
    attemptLimit: limit,
    usedAttempts: maxCount,
    limitReached: maxCount >= limit,
    lastScore: lastInfo?.lastScore,
    lastPassed: lastInfo?.lastPassed,
    lastReviewStatus: lastInfo?.lastReviewStatus,
  };
}

export async function recordPublicQuizAttemptUsage(params: {
  quizPackageId: string;
  guestKey: string;
  participantName: string;
  participantUnit: string;
  score: number;
  passed: boolean | null;
  reviewStatus: "graded" | "pending_review";
}): Promise<number> {
  const metaKey = getAttemptCounterMetaKey(params.quizPackageId);
  const existing = (await readSystemMetaJson<AttemptCounterStore>(metaKey)) || {
    byKey: {},
  };
  const ids = buildParticipantAttemptIdentifiers(params);
  const now = new Date().toISOString();
  let newMax = 0;
  for (const id of ids) {
    const prev = existing.byKey[id]?.count || 0;
    const nextCount = prev + 1;
    if (nextCount > newMax) newMax = nextCount;
    existing.byKey[id] = {
      count: nextCount,
      lastScore: params.score,
      lastPassed: params.passed,
      lastReviewStatus: params.reviewStatus,
      lastSubmittedAt: now,
    };
  }
  await writeSystemMetaJson(metaKey, existing);
  return newMax;
}

export async function readLiveQuizSession(
  quizPackageId: string
): Promise<LiveQuizSessionState | null> {
  return readSystemMetaJson<LiveQuizSessionState>(getLiveQuizMetaKey(quizPackageId));
}

function buildFreshLiveQuizSession(
  pkg: ModuleQuizPackage,
  actor: Pick<UserAccount, "id" | "fullName">,
  options?: {
    status?: LiveQuizSessionState["status"];
    resetMinSubmissionId?: number;
  }
): LiveQuizSessionState {
  const now = new Date().toISOString();
  const status = options?.status || "waiting_lobby";
  return {
    sessionId: `ql_${crypto.randomUUID()}`,
    quizPackageId: pkg.id,
    shareCode: deriveQuizShareCode(pkg.id, pkg.shareCode),
    title: pkg.title,
    category: pkg.category,
    moduleId: pkg.moduleId,
    passingGrade: pkg.passingGrade,
    attemptLimit: pkg.attemptLimit || 0,
    status,
    createdBy: actor.id,
    createdByName: actor.fullName,
    createdAt: now,
    startedAt: status === "active" ? now : null,
    endedAt: null,
    manualEnded: false,
    resetMinSubmissionId: options?.resetMinSubmissionId ?? 0,
    kickedParticipantKeys: [],
    kickedSubmissionIds: [],
    participants: [],
    cheatEvents: [],
  };
}

function normalizeParticipantLookupKey(name: string, unit: string): string {
  const n = String(name || "").trim().toLowerCase().replace(/\s+/g, " ");
  const u = String(unit || "").trim().toLowerCase().replace(/\s+/g, " ");
  return `${n}|${u}`;
}

export async function trainerControlLiveQuiz(params: {
  quizPackageId: string;
  actor: UserAccount;
  action:
    | "open_lobby"
    | "start"
    | "end"
    | "reset_lobby"
    | "kick_participant"
    | "delete_participant";
  participantKey?: string;
  submissionId?: number;
}): Promise<
  | { ok: true; session: LiveQuizSessionState }
  | { ok: false; status: number; error: string }
> {
  return withDbTransaction(async () => {
    const snap = await readFullSnapshotFromDb({ forceFresh: true });
    const pkg = snap.quizPackages.find((p) => p.id === params.quizPackageId);
    if (!pkg) {
      return { ok: false, status: 404, error: "Paket quiz tidak ditemukan." };
    }

    const metaKey = getLiveQuizMetaKey(pkg.id);
    const current = await readSystemMetaJson<LiveQuizSessionState>(metaKey);
    const now = new Date().toISOString();

    if (
      params.action === "kick_participant" ||
      params.action === "delete_participant"
    ) {
      if (!current) {
        return { ok: false, status: 404, error: "Belum ada sesi live quiz berjalan." };
      }
      const participantKey = String(params.participantKey || "").trim();
      if (!participantKey) {
        return { ok: false, status: 400, error: "Peserta tidak valid." };
      }

      const targetParticipant = current.participants.find(
        (p) => p.participantKey === participantKey
      );

      const keySubMatch = participantKey.match(/^sub_(\d+)$/);
      let submissionId =
        params.submissionId && params.submissionId > 0
          ? Math.floor(params.submissionId)
          : targetParticipant?.submissionId && targetParticipant.submissionId > 0
            ? targetParticipant.submissionId
            : keySubMatch
              ? Number(keySubMatch[1])
              : 0;

      const submissionBelongsToQuiz = (s: (typeof snap.assessmentSubmissions)[number]) =>
        s.quizPackageId === pkg.id ||
        (!s.quizPackageId &&
          pkg.moduleId > 0 &&
          s.moduleId === pkg.moduleId &&
          s.category === pkg.category);

      if (submissionId > 0) {
        const sub = snap.assessmentSubmissions.find((s) => s.id === submissionId);
        if (!sub || !submissionBelongsToQuiz(sub)) {
          return { ok: false, status: 400, error: "Data peserta tidak valid." };
        }
      } else if (targetParticipant) {
        const normKey = normalizeParticipantLookupKey(
          targetParticipant.participantName,
          targetParticipant.participantUnit
        );
        const matched = snap.assessmentSubmissions
          .filter(
            (s) =>
              submissionBelongsToQuiz(s) &&
              s.id > (current.resetMinSubmissionId ?? 0) &&
              ((s.enrollmentId &&
                participantKey === `enr_${s.enrollmentId}`) ||
                normalizeParticipantLookupKey(
                  s.participantName,
                  s.participantUnit || "Peserta"
                ) === normKey)
          )
          .sort((a, b) => b.id - a.id)[0];
        if (matched) submissionId = matched.id;
      }

      const kickedKeys = Array.from(
        new Set([...(current.kickedParticipantKeys || []), participantKey])
      );
      const kickedSubIds = new Set<number>(current.kickedSubmissionIds || []);
      if (submissionId > 0) kickedSubIds.add(submissionId);

      if (params.action === "delete_participant" && submissionId > 0) {
        const certAlloc = createCertSeqAllocatorFromSnapshot(snap);
        const outcome = handleOperationsAction({
          action: "DELETE_SUBMISSION",
          payload: { submissionId },
          snap,
          actor: params.actor,
          allocateCertSeq: certAlloc.next,
        });
        if (!outcome) {
          return {
            ok: false,
            status: 400,
            error: "Gagal menghapus data peserta.",
          };
        }
        if (!outcome.ok) {
          return {
            ok: false,
            status: 400,
            error: outcome.error || "Gagal menghapus data peserta.",
          };
        }
        const nextSnap = outcome.nextSnap || snap;
        await writeSnapshotIntoDb(nextSnap, undefined, snap);
        if (certAlloc.hasAllocated()) {
          await certAlloc.persist();
        }
        commitSnapshotCache(nextSnap);
      }

      const updated: LiveQuizSessionState = {
        ...current,
        kickedParticipantKeys: kickedKeys,
        kickedSubmissionIds: Array.from(kickedSubIds),
        participants: current.participants.filter(
          (p) => p.participantKey !== participantKey
        ),
        cheatEvents: current.cheatEvents.filter(
          (e) => e.participantKey !== participantKey
        ),
      };
      await writeSystemMetaJson(metaKey, updated);
      return { ok: true, session: updated };
    }

    if (params.action === "reset_lobby") {
      const maxSubmissionId = snap.assessmentSubmissions.reduce(
        (maxId, s) => Math.max(maxId, Number(s.id) || 0),
        0
      );
      const fresh = buildFreshLiveQuizSession(pkg, params.actor, {
        status: "waiting_lobby",
        resetMinSubmissionId: maxSubmissionId,
      });
      await writeSystemMetaJson(metaKey, fresh);
      return { ok: true, session: fresh };
    }

    if (params.action === "open_lobby") {
      if (current) {
        // Keep existing participants & history intact while syncing latest package metadata
        const synced: LiveQuizSessionState = {
          ...current,
          title: pkg.title,
          shareCode: deriveQuizShareCode(pkg.id, pkg.shareCode),
          passingGrade: pkg.passingGrade,
          attemptLimit: pkg.attemptLimit || 0,
        };
        await writeSystemMetaJson(metaKey, synced);
        return { ok: true, session: synced };
      }
      const fresh = buildFreshLiveQuizSession(pkg, params.actor, {
        status: "waiting_lobby",
        resetMinSubmissionId: 0,
      });
      await writeSystemMetaJson(metaKey, fresh);
      return { ok: true, session: fresh };
    }

    if (params.action === "start") {
      const base =
        current ||
        buildFreshLiveQuizSession(pkg, params.actor, {
          status: "active",
          resetMinSubmissionId: 0,
        });
      const started: LiveQuizSessionState = {
        ...base,
        title: pkg.title,
        shareCode: deriveQuizShareCode(pkg.id, pkg.shareCode),
        passingGrade: pkg.passingGrade,
        attemptLimit: pkg.attemptLimit || 0,
        status: "active",
        manualEnded: false,
        startedAt: base.startedAt || now,
        endedAt: null,
        participants: base.participants.map((p) =>
          p.status === "waiting"
            ? { ...p, status: "in_progress", lastHeartbeatAt: now }
            : p
        ),
      };
      await writeSystemMetaJson(metaKey, started);
      return { ok: true, session: started };
    }

    // action === "end"
    if (!current) {
      return { ok: false, status: 404, error: "Belum ada sesi live quiz berjalan." };
    }
    const ended: LiveQuizSessionState = {
      ...current,
      status: "completed",
      manualEnded: true,
      endedAt: current.endedAt || now,
    };
    await writeSystemMetaJson(metaKey, ended);
    return { ok: true, session: ended };
  });
}

export async function joinPublicLiveQuizParticipant(params: {
  quizPackageId: string;
  participantKey: string;
  participantName: string;
  participantUnit: string;
  totalItems: number;
}): Promise<{
  ok: true;
  session: LiveQuizSessionState;
  participant: LiveQuizParticipantEntry;
} | {
  ok: false;
  status: number;
  error: string;
}> {
  return withDbTransaction(async () => {
    const snap = await readFullSnapshotFromDb();
    const pkg = snap.quizPackages.find((p) => p.id === params.quizPackageId);
    if (!pkg) {
      return { ok: false, status: 404, error: "Paket quiz tidak ditemukan." };
    }

    const metaKey = getLiveQuizMetaKey(pkg.id);
    let session = await readSystemMetaJson<LiveQuizSessionState>(metaKey);
    if (!session) {
      session = buildFreshLiveQuizSession(
        pkg,
        { id: String(pkg.createdBy || "system"), fullName: "Trainer LMS" },
        { status: "active", resetMinSubmissionId: 0 }
      );
    } else if (session.status === "completed") {
      if (session.manualEnded) {
        return {
          ok: false,
          status: 409,
          error: "Sesi live quiz ini sudah diakhiri oleh Trainer.",
        };
      }
      // Re-activate auto-completed session when a subsequent participant joins
      session.status = "active";
      session.endedAt = null;
    }

    if ((session.kickedParticipantKeys || []).includes(params.participantKey)) {
      return {
        ok: false,
        status: 403,
        error:
          "Anda telah dikeluarkan oleh Trainer dari sesi live quiz ini. Hubungi Trainer untuk informasi lebih lanjut.",
      };
    }

    const now = new Date().toISOString();
    const existingIdx = session.participants.findIndex(
      (p) => p.participantKey === params.participantKey
    );

    if (existingIdx >= 0) {
      const existing = session.participants[existingIdx];
      if (
        existing.status === "finished" &&
        (pkg.attemptLimit || 0) > 0
      ) {
        return {
          ok: false,
          status: 403,
          error: `Batas percobaan (${pkg.attemptLimit}x) pada sesi ini telah selesai.`,
        };
      }
      const updated: LiveQuizParticipantEntry = {
        ...existing,
        participantName: params.participantName,
        participantUnit: params.participantUnit,
        lastHeartbeatAt: now,
        status:
          session.status === "active"
            ? existing.status === "finished"
              ? "finished"
              : "in_progress"
            : "waiting",
        progressTotal: Math.max(existing.progressTotal, params.totalItems),
      };
      session.participants[existingIdx] = updated;
      await writeSystemMetaJson(metaKey, session);
      return { ok: true, session, participant: updated };
    }

    const created: LiveQuizParticipantEntry = {
      participantKey: params.participantKey,
      participantName: params.participantName,
      participantUnit: params.participantUnit,
      joinedAt: now,
      lastHeartbeatAt: now,
      status: session.status === "active" ? "in_progress" : "waiting",
      progressCurrent: 0,
      progressTotal: params.totalItems,
      liveScore: session.status === "active" ? 0 : null,
      finalScore: null,
      passed: null,
      correctCount: 0,
      totalCount: params.totalItems,
      durationSeconds: null,
      finishedAt: null,
      submissionId: null,
      violationCount: 0,
    };

    session.participants.push(created);
    await writeSystemMetaJson(metaKey, session);
    return { ok: true, session, participant: created };
  });
}

export async function recordLiveQuizHeartbeat(params: {
  quizPackageId: string;
  participantKey: string;
  participantName: string;
  participantUnit: string;
  durationSeconds?: number;
  mcAnswers?: Record<string, number>;
  ttsInputs?: Record<string, string>;
  orderedSteps?: string[];
  hasEssayOrTaskContent?: boolean;
}): Promise<{
  status: string;
  liveScore: number | null;
  progressCurrent: number;
  progressTotal: number;
  kicked?: boolean;
} | null> {
  return withDbTransaction(async () => {
    const snap = await readFullSnapshotFromDb();
    const pkg = snap.quizPackages.find((p) => p.id === params.quizPackageId);
    if (!pkg) return null;

    const metaKey = getLiveQuizMetaKey(pkg.id);
    let session = await readSystemMetaJson<LiveQuizSessionState>(metaKey);
    if (!session) {
      session = buildFreshLiveQuizSession(
        pkg,
        { id: String(pkg.createdBy || "system"), fullName: "Trainer LMS" },
        { status: "active", resetMinSubmissionId: 0 }
      );
    } else if (session.manualEnded) {
      return {
        status: session.status,
        liveScore: null,
        progressCurrent: 0,
        progressTotal: 0,
      };
    } else if (session.status === "completed") {
      const existing = session.participants.find(
        (p) => p.participantKey === params.participantKey
      );
      if (existing?.status === "finished") {
        return {
          status: session.status,
          liveScore: existing.finalScore ?? existing.liveScore,
          progressCurrent: existing.progressCurrent,
          progressTotal: existing.progressTotal,
        };
      }
      session.status = "active";
      session.endedAt = null;
    }

    if ((session.kickedParticipantKeys || []).includes(params.participantKey)) {
      return {
        status: session.status,
        liveScore: null,
        progressCurrent: 0,
        progressTotal: 0,
        kicked: true,
      };
    }

    const wCfg = snap.moduleWeightModes[pkg.moduleId] || DEFAULT_MODULE_WEIGHT_CONFIG;
    let liveScore: number | null = null;
    let progressCurrent = 0;
    let progressTotal = 0;
    let answers: AssessmentSubmissionAnswerItem[] | undefined;

    if (pkg.category === "Pilihan Ganda") {
      const byPkg = snap.mcQuestions.filter((q) => q.quizPackageId === pkg.id);
      const questions =
        byPkg.length > 0
          ? byPkg
          : pkg.moduleId > 0
            ? snap.mcQuestions.filter((q) => !q.quizPackageId && q.moduleId === pkg.moduleId)
            : [];
      progressTotal = questions.length;
      const selected: Record<number, number> = {};
      for (const q of questions) {
        const val = params.mcAnswers?.[String(q.id)];
        if (typeof val === "number" && Number.isInteger(val) && val >= 0) {
          selected[q.id] = val;
          progressCurrent += 1;
        }
      }
      const ev = evaluateMcSubmission({
        questions,
        selectedAnswers: selected,
        isManualWeight: wCfg.quizMode === "manual",
      });
      liveScore = ev.score;
      answers = ev.answers;
    } else if (pkg.category === "Teka Teki Silang") {
      const byPkg = snap.crosswordClues.filter((c) => c.quizPackageId === pkg.id);
      const clues =
        byPkg.length > 0
          ? byPkg
          : pkg.moduleId > 0
            ? snap.crosswordClues.filter((c) => !c.quizPackageId && c.moduleId === pkg.moduleId)
            : [];
      progressTotal = clues.length;
      const grid: Record<string, string> = {};
      for (const [k, v] of Object.entries(params.ttsInputs || {})) {
        if (/^\d{1,2}-\d{1,2}$/.test(k) && typeof v === "string") {
          grid[k] = v.trim().toUpperCase().slice(0, 1);
        }
      }
      progressCurrent = Object.values(grid).filter(Boolean).length;
      const ev = evaluateCrosswordSubmission({
        clues,
        gridAnswers: grid,
        isManualWeight: wCfg.ttsMode === "manual",
      });
      liveScore = ev.score;
      answers = ev.answers;
    } else if (pkg.category === "Games") {
      const game =
        snap.sopGames.find((g) => g.quizPackageId === pkg.id) ||
        (pkg.moduleId > 0
          ? snap.sopGames.find((g) => !g.quizPackageId && g.moduleId === pkg.moduleId)
          : undefined);
      if (game?.orderedSteps?.length) {
        progressTotal = game.orderedSteps.length;
        progressCurrent = Array.isArray(params.orderedSteps)
          ? params.orderedSteps.length
          : 0;
        const ev = evaluateSopStepsSubmission({
          game,
          submittedSteps: params.orderedSteps || [],
          isManualWeight: wCfg.gamesMode === "manual",
        });
        liveScore = ev.score;
        answers = ev.answers;
      }
    } else {
      progressTotal = 1;
      progressCurrent = params.hasEssayOrTaskContent ? 1 : 0;
      liveScore = null;
    }

    const now = new Date().toISOString();
    const idx = session.participants.findIndex(
      (p) => p.participantKey === params.participantKey
    );

    const nextParticipantStatus: LiveQuizParticipantEntry["status"] =
      session.status === "waiting_lobby" && progressCurrent === 0
        ? "waiting"
        : "in_progress";

    if (idx >= 0) {
      const cur = session.participants[idx];
      if (cur.status !== "finished") {
        session.participants[idx] = {
          ...cur,
          participantName: params.participantName || cur.participantName,
          participantUnit: params.participantUnit || cur.participantUnit,
          status: nextParticipantStatus,
          lastHeartbeatAt: now,
          progressCurrent,
          progressTotal: Math.max(progressTotal, cur.progressTotal),
          liveScore,
          durationSeconds: params.durationSeconds ?? cur.durationSeconds,
          answers,
        };
      }
    } else {
      session.participants.push({
        participantKey: params.participantKey,
        participantName: params.participantName,
        participantUnit: params.participantUnit,
        joinedAt: now,
        lastHeartbeatAt: now,
        status: nextParticipantStatus,
        progressCurrent,
        progressTotal,
        liveScore,
        finalScore: null,
        passed: null,
        correctCount: 0,
        totalCount: progressTotal,
        durationSeconds: params.durationSeconds ?? null,
        finishedAt: null,
        submissionId: null,
        violationCount: 0,
        answers,
      });
    }

    await writeSystemMetaJson(metaKey, session);
    return {
      status: session.status,
      liveScore,
      progressCurrent,
      progressTotal,
    };
  });
}

export async function recordLiveQuizCheatEvent(params: {
  quizPackageId: string;
  participantKey: string;
  participantName: string;
  participantUnit: string;
  eventType: LiveQuizCheatEventType;
  detail: string;
}): Promise<{ recorded: boolean; violationCount: number }> {
  return withDbTransaction(async () => {
    const metaKey = getLiveQuizMetaKey(params.quizPackageId);
    let session = await readSystemMetaJson<LiveQuizSessionState>(metaKey);
    if (!session) {
      const snap = await readFullSnapshotFromDb();
      const pkg = snap.quizPackages.find((p) => p.id === params.quizPackageId);
      if (!pkg) return { recorded: false, violationCount: 0 };
      session = buildFreshLiveQuizSession(
        pkg,
        { id: String(pkg.createdBy || "system"), fullName: "Trainer LMS" },
        { status: "active", resetMinSubmissionId: 0 }
      );
    }
    if (session.manualEnded) {
      return { recorded: false, violationCount: 0 };
    }
    if ((session.kickedParticipantKeys || []).includes(params.participantKey)) {
      return { recorded: false, violationCount: 0 };
    }

    const pIdx = session.participants.findIndex(
      (p) => p.participantKey === params.participantKey
    );
    if (pIdx >= 0 && session.participants[pIdx].status === "finished") {
      return {
        recorded: false,
        violationCount: session.participants[pIdx].violationCount,
      };
    }

    const now = new Date().toISOString();
    const evt: LiveQuizCheatEvent = {
      id: `cht_${crypto.randomUUID().slice(0, 12)}`,
      participantKey: params.participantKey,
      participantName: params.participantName || "Peserta",
      participantUnit: params.participantUnit || "Peserta Publik",
      eventType: params.eventType,
      detail: params.detail.slice(0, 200),
      timestamp: now,
    };

    session.cheatEvents = [...session.cheatEvents.slice(-249), evt];

    let violationCount = 1;
    if (pIdx >= 0) {
      violationCount = (session.participants[pIdx].violationCount || 0) + 1;
      session.participants[pIdx] = {
        ...session.participants[pIdx],
        violationCount,
        lastHeartbeatAt: now,
      };
    } else {
      session.participants.push({
        participantKey: params.participantKey,
        participantName: params.participantName || "Peserta",
        participantUnit: params.participantUnit || "Peserta Publik",
        joinedAt: now,
        lastHeartbeatAt: now,
        status: "in_progress",
        progressCurrent: 0,
        progressTotal: 0,
        liveScore: 0,
        finalScore: null,
        passed: null,
        correctCount: 0,
        totalCount: 0,
        durationSeconds: null,
        finishedAt: null,
        submissionId: null,
        violationCount: 1,
      });
    }

    await writeSystemMetaJson(metaKey, session);
    return { recorded: true, violationCount };
  });
}

export async function markLiveQuizParticipantFinished(params: {
  quizPackageId: string;
  participantKey: string;
  participantName: string;
  participantUnit: string;
  finalScore: number;
  passed: boolean | null;
  correctCount: number;
  totalCount: number;
  durationSeconds?: number;
  submissionId: number;
  answers?: AssessmentSubmissionAnswerItem[];
}): Promise<LiveQuizSessionState | null> {
  const metaKey = getLiveQuizMetaKey(params.quizPackageId);
  let session = await readSystemMetaJson<LiveQuizSessionState>(metaKey);
  if (!session) {
    const snap = await readFullSnapshotFromDb();
    const pkg = snap.quizPackages.find((p) => p.id === params.quizPackageId);
    if (!pkg) return null;
    session = buildFreshLiveQuizSession(
      pkg,
      { id: String(pkg.createdBy || "system"), fullName: "Trainer LMS" },
      { status: "active", resetMinSubmissionId: 0 }
    );
  }

  const now = new Date().toISOString();
  const normKey = normalizeParticipantLookupKey(
    params.participantName,
    params.participantUnit
  );
  let idx = session.participants.findIndex(
    (p) => p.participantKey === params.participantKey
  );
  if (idx < 0 && params.participantName.trim().length >= 2) {
    idx = session.participants.findIndex(
      (p) =>
        p.status !== "finished" &&
        normalizeParticipantLookupKey(p.participantName, p.participantUnit) === normKey
    );
  }

  if (idx >= 0) {
    const prev = session.participants[idx];
    session.participants[idx] = {
      ...prev,
      participantName: params.participantName || prev.participantName,
      participantUnit: params.participantUnit || prev.participantUnit,
      status: "finished",
      progressCurrent: params.totalCount || prev.progressTotal,
      progressTotal: Math.max(params.totalCount, prev.progressTotal),
      liveScore: params.finalScore,
      finalScore: params.finalScore,
      passed: params.passed,
      correctCount: params.correctCount,
      totalCount: params.totalCount,
      durationSeconds: params.durationSeconds ?? prev.durationSeconds,
      finishedAt: now,
      lastHeartbeatAt: now,
      submissionId: params.submissionId,
      answers: params.answers,
    };
  } else {
    session.participants.push({
      participantKey: params.participantKey,
      participantName: params.participantName,
      participantUnit: params.participantUnit,
      joinedAt: now,
      lastHeartbeatAt: now,
      status: "finished",
      progressCurrent: params.totalCount,
      progressTotal: params.totalCount,
      liveScore: params.finalScore,
      finalScore: params.finalScore,
      passed: params.passed,
      correctCount: params.correctCount,
      totalCount: params.totalCount,
      durationSeconds: params.durationSeconds ?? null,
      finishedAt: now,
      submissionId: params.submissionId,
      violationCount: 0,
      answers: params.answers,
    });
  }

  // Auto-transition to Ranking 1-3 & Question Review when ALL joined participants finish!
  if (
    session.status === "active" &&
    session.participants.length > 0 &&
    session.participants.every((p) => p.status === "finished")
  ) {
    session.status = "completed";
    session.manualEnded = false;
    session.endedAt = now;
  }

  await writeSystemMetaJson(metaKey, session);
  return session;
}

export async function getLiveQuizControlRoomData(quizPackageId: string): Promise<{
  ok: true;
  pkg: ModuleQuizPackage;
  shareCode: string;
  session: LiveQuizSessionState | null;
  leaderboard: LiveQuizLeaderboardEntry[];
  top3: LiveQuizLeaderboardEntry[];
  questionReviews: LiveQuizQuestionReviewItem[];
} | {
  ok: false;
  status: number;
  error: string;
}> {
  const snap = await readFullSnapshotFromDb();
  const pkg = snap.quizPackages.find((p) => p.id === quizPackageId);
  if (!pkg) {
    return { ok: false, status: 404, error: "Paket quiz tidak ditemukan." };
  }

  const shareCode = deriveQuizShareCode(pkg.id, pkg.shareCode);
  const session = await readLiveQuizSession(pkg.id);

  // Build itemized question review templates first so totalCount is known accurately
  const itemTemplates: Array<{
    itemNumber: number;
    prompt: string;
    correctAnswer: string;
  }> = [];

  if (pkg.category === "Pilihan Ganda") {
    const byPkg = snap.mcQuestions.filter((q) => q.quizPackageId === pkg.id);
    const list =
      byPkg.length > 0
        ? byPkg
        : pkg.moduleId > 0
          ? snap.mcQuestions.filter((q) => !q.quizPackageId && q.moduleId === pkg.moduleId)
          : [];
    list.forEach((q, idx) => {
      itemTemplates.push({
        itemNumber: idx + 1,
        prompt: q.question,
        correctAnswer: q.options[q.correctIndex]
          ? formatMcOptionWithLetter(q.options[q.correctIndex], q.correctIndex)
          : "-",
      });
    });
  } else if (pkg.category === "Teka Teki Silang") {
    const byPkg = snap.crosswordClues.filter((c) => c.quizPackageId === pkg.id);
    const list =
      byPkg.length > 0
        ? byPkg
        : pkg.moduleId > 0
          ? snap.crosswordClues.filter((c) => !c.quizPackageId && c.moduleId === pkg.moduleId)
          : [];
    list.forEach((c) => {
      itemTemplates.push({
        itemNumber: c.number,
        prompt: `${c.number} ${c.direction === "ACROSS" ? "Mendatar" : "Menurun"}: ${c.clue}`,
        correctAnswer: c.word,
      });
    });
  } else if (pkg.category === "Games") {
    const game =
      snap.sopGames.find((g) => g.quizPackageId === pkg.id) ||
      (pkg.moduleId > 0
        ? snap.sopGames.find((g) => !g.quizPackageId && g.moduleId === pkg.moduleId)
        : undefined);
    (game?.orderedSteps || []).forEach((step, idx) => {
      itemTemplates.push({
        itemNumber: idx + 1,
        prompt: `Posisi Langkah #${idx + 1}`,
        correctAnswer: step,
      });
    });
  }

  // Merge live session participants WITH database assessmentSubmissions for 100% Live Score <-> Live Report sync
  const resetMinSubId = session?.resetMinSubmissionId ?? 0;
  const kickedKeys = new Set(session?.kickedParticipantKeys || []);
  const kickedSubIds = new Set(session?.kickedSubmissionIds || []);
  const pkgSubmissions = snap.assessmentSubmissions
    .filter(
      (s) =>
        !s.isExam &&
        s.id > resetMinSubId &&
        !kickedSubIds.has(s.id) &&
        !(s.enrollmentId && kickedKeys.has(`enr_${s.enrollmentId}`)) &&
        (s.quizPackageId === pkg.id ||
          (!s.quizPackageId &&
            pkg.moduleId > 0 &&
            s.moduleId === pkg.moduleId &&
            s.category === pkg.category))
    )
    .sort((a, b) => a.id - b.id);

  const mergedParticipants: LiveQuizParticipantEntry[] = (
    session?.participants || []
  )
    .filter((p) => !kickedKeys.has(p.participantKey))
    .map((p) => ({ ...p }));

  for (const sub of pkgSubmissions) {
    const subAnswers = sub.answers || [];
    const totalCount =
      subAnswers.length > 0
        ? subAnswers.length
        : itemTemplates.length > 0
          ? itemTemplates.length
          : 1;
    const correctCount = subAnswers.filter((a) => a.isCorrect).length;
    const passed =
      sub.reviewStatus === "pending_review"
        ? null
        : sub.score >= pkg.passingGrade;
    const unitLabel = sub.participantUnit || "Peserta";

    const bySubIdx = mergedParticipants.findIndex(
      (p) => p.submissionId === sub.id
    );
    if (bySubIdx >= 0) {
      const cur = mergedParticipants[bySubIdx];
      mergedParticipants[bySubIdx] = {
        ...cur,
        status: "finished",
        finalScore: sub.score,
        liveScore: sub.score,
        passed,
        correctCount: cur.correctCount || correctCount,
        totalCount: Math.max(cur.totalCount, totalCount),
        progressCurrent: Math.max(cur.progressCurrent, totalCount),
        progressTotal: Math.max(cur.progressTotal, totalCount),
        durationSeconds: sub.durationSeconds ?? cur.durationSeconds,
        answers: cur.answers && cur.answers.length > 0 ? cur.answers : subAnswers,
      };
      continue;
    }

    const normSubKey = normalizeParticipantLookupKey(
      sub.participantName,
      unitLabel
    );
    const matchIdx = mergedParticipants.findIndex(
      (p) =>
        (sub.enrollmentId && p.participantKey === `enr_${sub.enrollmentId}`) ||
        normalizeParticipantLookupKey(p.participantName, p.participantUnit) ===
          normSubKey
    );

    if (
      matchIdx >= 0 &&
      (mergedParticipants[matchIdx].submissionId === null ||
        (mergedParticipants[matchIdx].submissionId ?? 0) < sub.id)
    ) {
      const prev = mergedParticipants[matchIdx];
      mergedParticipants[matchIdx] = {
        ...prev,
        participantName: sub.participantName || prev.participantName,
        participantUnit: unitLabel || prev.participantUnit,
        status: "finished",
        progressCurrent: Math.max(prev.progressTotal, totalCount),
        progressTotal: Math.max(prev.progressTotal, totalCount),
        liveScore: sub.score,
        finalScore: sub.score,
        passed,
        correctCount,
        totalCount,
        durationSeconds: sub.durationSeconds ?? prev.durationSeconds,
        finishedAt: prev.finishedAt || sub.submittedAt,
        lastHeartbeatAt: prev.lastHeartbeatAt || sub.submittedAt,
        submissionId: sub.id,
        answers: subAnswers,
      };
    } else if (matchIdx < 0) {
      mergedParticipants.push({
        participantKey: sub.enrollmentId
          ? `enr_${sub.enrollmentId}`
          : `sub_${sub.id}`,
        participantName: sub.participantName || "Peserta",
        participantUnit: unitLabel,
        joinedAt: sub.submittedAt,
        lastHeartbeatAt: sub.submittedAt,
        status: "finished",
        progressCurrent: totalCount,
        progressTotal: totalCount,
        liveScore: sub.score,
        finalScore: sub.score,
        passed,
        correctCount,
        totalCount,
        durationSeconds: sub.durationSeconds ?? null,
        finishedAt: sub.submittedAt,
        submissionId: sub.id,
        violationCount: 0,
        answers: subAnswers,
      });
    }
  }

  const sortedParticipants = mergedParticipants.sort((a, b) => {
    const scoreA = a.finalScore ?? a.liveScore ?? -1;
    const scoreB = b.finalScore ?? b.liveScore ?? -1;
    if (scoreB !== scoreA) return scoreB - scoreA;
    const durA = a.durationSeconds ?? Number.MAX_SAFE_INTEGER;
    const durB = b.durationSeconds ?? Number.MAX_SAFE_INTEGER;
    if (durA !== durB) return durA - durB;
    if (b.progressCurrent !== a.progressCurrent) {
      return b.progressCurrent - a.progressCurrent;
    }
    return String(a.joinedAt || "").localeCompare(String(b.joinedAt || ""));
  });

  const leaderboard: LiveQuizLeaderboardEntry[] = sortedParticipants.map((p, idx) => ({
    ...p,
    rank: idx + 1,
    effectiveScore: p.finalScore ?? p.liveScore ?? 0,
  }));

  const top3 = leaderboard.filter((p) => p.status === "finished").slice(0, 3);

  const evaluatedParticipants = leaderboard.filter(
    (p) => p.status === "finished" || (p.answers && p.answers.length > 0)
  );

  const questionReviews: LiveQuizQuestionReviewItem[] = itemTemplates.map((tpl) => {
    let totalAttempted = 0;
    let correctCount = 0;
    const wrongParticipants: LiveQuizQuestionReviewItem["wrongParticipants"] = [];

    for (const p of evaluatedParticipants) {
      const ans = p.answers?.find((a) => a.itemNumber === tpl.itemNumber);
      if (!ans) continue;
      totalAttempted += 1;
      if (ans.isCorrect) {
        correctCount += 1;
      } else {
        wrongParticipants.push({
          participantKey: p.participantKey,
          participantName: p.participantName,
          participantUnit: p.participantUnit,
          chosenAnswer: ans.userAnswer || "(Tidak dijawab)",
        });
      }
    }

    const wrongCount = wrongParticipants.length;
    const accuracyPct =
      totalAttempted > 0 ? Math.round((correctCount / totalAttempted) * 100) : 0;

    return {
      itemNumber: tpl.itemNumber,
      prompt: tpl.prompt,
      correctAnswer: tpl.correctAnswer,
      totalAttempted,
      correctCount,
      wrongCount,
      accuracyPct,
      wrongParticipants,
    };
  });

  return {
    ok: true,
    pkg,
    shareCode,
    session,
    leaderboard,
    top3,
    questionReviews,
  };
}

/**
 * Purges deleted assessment submissions from live quiz room (`qlive_`) and public attempt limit counters (`qatt_`)
 * so deleted participants disappear from Live Score and can re-take the quiz if needed.
 */
export async function purgeDeletedSubmissionsFromLiveQuizMeta(
  deletedSubmissions: AssessmentSubmissionRecord[]
): Promise<void> {
  if (!Array.isArray(deletedSubmissions) || deletedSubmissions.length === 0) {
    return;
  }

  const byPkgId = new Map<string, AssessmentSubmissionRecord[]>();
  for (const sub of deletedSubmissions) {
    if (!sub?.quizPackageId) continue;
    const list = byPkgId.get(sub.quizPackageId) || [];
    list.push(sub);
    byPkgId.set(sub.quizPackageId, list);
  }

  for (const [quizPackageId, subs] of byPkgId.entries()) {
    const deletedSubIds = new Set(subs.map((s) => s.id));
    const deletedNormKeys = new Set(
      subs.map((s) =>
        normalizeParticipantLookupKey(
          s.participantName,
          s.participantUnit || "Peserta"
        )
      )
    );
    const removedGuestKeys = new Set<string>();

    // 1. Clean qlive_ session participants & cheat events for deleted entries
    const liveKey = getLiveQuizMetaKey(quizPackageId);
    const session = await readSystemMetaJson<LiveQuizSessionState>(liveKey);
    if (session && Array.isArray(session.participants)) {
      const nextParticipants: LiveQuizParticipantEntry[] = [];
      for (const p of session.participants) {
        const matchSub = p.submissionId !== null && deletedSubIds.has(p.submissionId);
        const matchEnr = subs.some(
          (s) => s.enrollmentId && p.participantKey === `enr_${s.enrollmentId}`
        );
        const matchName =
          p.status === "finished" &&
          deletedNormKeys.has(
            normalizeParticipantLookupKey(p.participantName, p.participantUnit)
          );
        if (matchSub || matchEnr || matchName) {
          removedGuestKeys.add(p.participantKey);
        } else {
          nextParticipants.push(p);
        }
      }

      if (nextParticipants.length !== session.participants.length) {
        session.participants = nextParticipants;
        if (removedGuestKeys.size > 0 && Array.isArray(session.cheatEvents)) {
          session.cheatEvents = session.cheatEvents.filter(
            (evt) => !removedGuestKeys.has(evt.participantKey)
          );
        }
        if (nextParticipants.length === 0 && session.status === "completed") {
          session.status = "waiting_lobby";
          session.endedAt = null;
          session.manualEnded = false;
        }
        await writeSystemMetaJson(liveKey, session);
      }
    }

    // 2. Clean/decrement qatt_ attempt counter so deleted participant isn't locked out
    const attKey = getAttemptCounterMetaKey(quizPackageId);
    const attStore = await readSystemMetaJson<AttemptCounterStore>(attKey);
    if (attStore?.byKey) {
      let changed = false;
      for (const sub of subs) {
        const candidateKeys = buildParticipantAttemptIdentifiers({
          participantName: sub.participantName,
          participantUnit: sub.participantUnit,
        });
        // Also match any nm:<name>|* entry if participantUnit varied slightly
        const normNameOnly = String(sub.participantName || "")
          .trim()
          .toLowerCase()
          .replace(/\s+/g, " ");
        if (normNameOnly.length >= 2) {
          for (const existingKey of Object.keys(attStore.byKey)) {
            if (existingKey.startsWith(`nm:${normNameOnly}|`)) {
              candidateKeys.push(existingKey);
            }
          }
        }
        for (const gk of removedGuestKeys) {
          candidateKeys.push(`gk:${gk}`);
        }
        for (const key of new Set(candidateKeys)) {
          const cur = attStore.byKey[key];
          if (!cur) continue;
          changed = true;
          if (cur.count <= 1) {
            delete attStore.byKey[key];
          } else {
            attStore.byKey[key] = { ...cur, count: cur.count - 1 };
          }
        }
      }
      if (changed) {
        await writeSystemMetaJson(attKey, attStore);
      }
    }
  }
}

export async function isActorInActiveLiveQuizSession(
  actorName: string,
  userEnrollmentIds: Set<number>
): Promise<boolean> {
  try {
    const rows = await supabaseSelectAll<{ meta_key: string; meta_value: string }>("system_meta", {
      select: "meta_key,meta_value",
      filters: [["meta_key", "like.qlive_%"]],
    });
    const normName = String(actorName || "").trim().toLowerCase().replace(/\s+/g, " ");
    const nowMs = Date.now();
    for (const row of rows) {
      if (!row.meta_value) continue;
      let session: LiveQuizSessionState | null = null;
      try {
        session = JSON.parse(row.meta_value) as LiveQuizSessionState;
      } catch {
        continue;
      }
      if (!session || session.status !== "active" || session.manualEnded) continue;
      for (const p of session.participants || []) {
        if (p.status !== "in_progress" && p.status !== "waiting") continue;
        const hbMs = Date.parse(p.lastHeartbeatAt || p.joinedAt || "");
        if (Number.isFinite(hbMs) && nowMs - hbMs > 45 * 60_000) continue;
        const enrMatch = p.participantKey.match(/^enr_(\d+)$/);
        if (enrMatch && userEnrollmentIds.has(Number(enrMatch[1]))) {
          return true;
        }
        if (
          normName.length >= 2 &&
          String(p.participantName || "").trim().toLowerCase().replace(/\s+/g, " ") === normName
        ) {
          return true;
        }
      }
    }
    return false;
  } catch {
    return false;
  }
}
