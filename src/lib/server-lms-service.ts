import { LMSStoreSnapshot, UserAccount } from "./lms-types";
import { formatDateTimeNow } from "./lms-engine";
import {
  appendSingleAuditEntryInDb,
  commitSnapshotCache,
  createCertSeqAllocatorFromSnapshot,
  getDbUserWithHashByEmail,
  getDbUserWithHashById,
  getPasswordHashMapFromDb,
  isTokenRevokedInDb,
  readFullSnapshotFromDb,
  revokeTokenInDb,
  withDbTransaction,
  writeSnapshotIntoDb,
} from "./server-db";
import {
  hashPasswordScrypt,
  serverCache,
  signSessionToken,
  verifyPasswordScryptAsync,
  verifySessionToken,
} from "./server-security";
import {
  buildScopedSnapshotForSession,
  ServerActionOutcome,
  stripUserSecrets,
} from "./server-reconcile";
import { handleCurriculumAndMasterAction } from "./server-actions-curriculum";
import { handleOperationsAction } from "./server-actions-operations";
import {
  markLiveQuizParticipantFinished,
  purgeDeletedSubmissionsFromLiveQuizMeta,
} from "./server-live-quiz-service";
import type { AssessmentSubmissionRecord } from "./lms-types";

export const SESSION_COOKIE_NAME = "lms_session";

const PASSWORD_HASH_ACTIONS = new Set([
  "ADD_USER",
  "IMPORT_USERS_BATCH",
  "UPDATE_USER",
  "UPDATE_OWN_PROFILE",
  "CHANGE_PASSWORD",
]);
const EMPTY_PASSWORD_HASH_MAP = new Map<string, string>();
let constantTimeCompareHashCache: string | null = null;

function getConstantTimeCompareHash(): string {
  if (!constantTimeCompareHashCache) {
    constantTimeCompareHashCache = hashPasswordScrypt("constant-time-verify-megavision-lms");
  }
  return constantTimeCompareHashCache;
}

function extractSessionToken(request: Request): string {
  const cookieToken = getCookieFromHeader(
    request.headers.get("cookie"),
    SESSION_COOKIE_NAME
  );
  const bearerHeader = request.headers.get("authorization");
  const bearerToken = bearerHeader?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() || "";
  return cookieToken || bearerToken;
}

function getCookieFromHeader(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      const rawVal = part.slice(idx + 1).trim();
      try {
        return decodeURIComponent(rawVal);
      } catch {
        return rawVal;
      }
    }
  }
  return null;
}

export async function resolveAuthenticatedUserFromRequest(
  request: Request
): Promise<UserAccount | null> {
  const token = extractSessionToken(request);
  if (!token) return null;
  const claims = verifySessionToken(token);
  if (!claims) return null;

  const [revoked, dbUser] = await Promise.all([
    isTokenRevokedInDb(token),
    getDbUserWithHashById(claims.sub),
  ]);
  if (revoked || !dbUser || !dbUser.isActive) return null;
  const { passwordHash: _ignored, ...safeUser } = dbUser;
  void _ignored;
  return safeUser;
}

export async function revokeSessionTokenFromRequest(request: Request): Promise<void> {
  const token = extractSessionToken(request);
  if (!token) return;
  const claims = verifySessionToken(token);
  if (!claims) return;
  await revokeTokenInDb(token, claims.exp);
}

export async function authenticateUserCredentialsOnServer(params: {
  email: string;
  password: string;
  requestedRole?: string;
  ttlSeconds?: number;
}): Promise<{
  ok: boolean;
  status: number;
  error?: string;
  user?: UserAccount;
  token?: string;
}> {
  const dbUser = await getDbUserWithHashByEmail(params.email);
  const hashToVerify = dbUser?.passwordHash || getConstantTimeCompareHash();
  const passwordValid =
    Boolean(params.password) &&
    (await verifyPasswordScryptAsync(params.password, hashToVerify));

  if (
    !dbUser ||
    !passwordValid ||
    (params.requestedRole && dbUser.role !== params.requestedRole)
  ) {
    return {
      ok: false,
      status: 401,
      error: params.requestedRole
        ? "Email, kata sandi, atau role akun tidak cocok."
        : "Email atau kata sandi salah.",
    };
  }
  if (!dbUser.isActive) {
    return {
      ok: false,
      status: 403,
      error: "Akun Anda dinonaktifkan. Hubungi Administrator Training Center.",
    };
  }

  const { passwordHash: _ignored, ...safeUser } = dbUser;
  void _ignored;
  const token = signSessionToken(
    {
      sub: safeUser.id,
      role: safeUser.role,
      email: safeUser.email,
    },
    params.ttlSeconds && params.ttlSeconds > 0 ? params.ttlSeconds : 8 * 3600
  );

  // Fire-and-forget bounded audit write so slow audit table I/O never delays login response on serverless cold starts
  const nowStr = formatDateTimeNow();
  await Promise.race([
    appendSingleAuditEntryInDb({
      id: 0,
      userId: safeUser.id,
      userName: safeUser.fullName,
      userRole: safeUser.role,
      actionType: "LOGIN_SUCCESS",
      targetTable: "auth_sessions",
      entityId: safeUser.id,
      oldValues: "{}",
      newValues: JSON.stringify({
        userId: safeUser.id,
        role: safeUser.role,
        timestamp: nowStr,
      }),
      createdAt: nowStr,
    }).catch(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, 1200)),
  ]);

  return { ok: true, status: 200, user: safeUser, token };
}

export async function getFullServerSnapshot(): Promise<LMSStoreSnapshot> {
  return readFullSnapshotFromDb();
}

export async function getScopedStateForUser(sessionUser: UserAccount): Promise<{
  user: UserAccount;
  snapshot: LMSStoreSnapshot;
}> {
  const fullSnap = await readFullSnapshotFromDb();
  const freshActor =
    fullSnap.users.find((u) => u.id === sessionUser.id) || sessionUser;
  const scoped = buildScopedSnapshotForSession(fullSnap, freshActor);
  return {
    user: stripUserSecrets(freshActor),
    snapshot: scoped,
  };
}

export interface DispatchActionResult {
  ok: boolean;
  status: number;
  error?: string;
  warnings?: string[];
  data?: unknown;
  user?: UserAccount;
  snapshot?: LMSStoreSnapshot;
}

export async function executeLmsServerAction(params: {
  actor: UserAccount;
  action: string;
  payload?: Record<string, unknown>;
}): Promise<DispatchActionResult> {
  const { actor, action, payload = {} } = params;

  try {
    return await withDbTransaction(async () => {
      const snap = await readFullSnapshotFromDb({ forceFresh: true });
      const currentActor = snap.users.find((u) => u.id === actor.id);
      if (!currentActor || !currentActor.isActive) {
        return {
          ok: false,
          status: 401,
          error: "Sesi pengguna tidak aktif atau telah dihapus.",
        };
      }

      const passwordHashes = PASSWORD_HASH_ACTIONS.has(action)
        ? await getPasswordHashMapFromDb()
        : EMPTY_PASSWORD_HASH_MAP;
      const certAlloc = createCertSeqAllocatorFromSnapshot(snap);

      let outcome: ServerActionOutcome | null =
        handleCurriculumAndMasterAction({
          action,
          payload,
          snap,
          actor: currentActor,
          passwordHashes,
          allocateCertSeq: certAlloc.next,
        });

      if (!outcome) {
        outcome = handleOperationsAction({
          action,
          payload,
          snap,
          actor: currentActor,
          allocateCertSeq: certAlloc.next,
        });
      }

      if (!outcome) {
        return {
          ok: false,
          status: 400,
          error: `Aksi "${action}" tidak dikenali oleh server.`,
        };
      }

      if (!outcome.ok) {
        return {
          ok: false,
          status: 400,
          error: outcome.error || "Permintaan ditolak oleh aturan bisnis server.",
        };
      }

      const finalSnap = outcome.nextSnap || snap;
      await writeSnapshotIntoDb(finalSnap, outcome.passwordHashes, snap);
      if (certAlloc.hasAllocated()) {
        await certAlloc.persist();
      }
      commitSnapshotCache(finalSnap);
      serverCache.invalidatePrefix("cert:");
      serverCache.invalidatePrefix("analytics:");

      if (
        action === "SUBMIT_QUIZ_ATTEMPT" &&
        outcome.data &&
        typeof outcome.data === "object" &&
        "submission" in (outcome.data as Record<string, unknown>)
      ) {
        const subObj = (
          outcome.data as {
            submission?: AssessmentSubmissionRecord;
            passed?: boolean;
          }
        ).submission;
        if (subObj?.quizPackageId) {
          try {
            const ansArr = Array.isArray(subObj.answers) ? subObj.answers : [];
            await markLiveQuizParticipantFinished({
              quizPackageId: subObj.quizPackageId,
              participantKey: subObj.enrollmentId
                ? `enr_${subObj.enrollmentId}`
                : `usr_${currentActor.id}`,
              participantName: subObj.participantName,
              participantUnit: subObj.participantUnit,
              finalScore: subObj.score,
              passed:
                subObj.reviewStatus === "pending_review"
                  ? null
                  : Boolean(
                      (outcome.data as { passed?: boolean }).passed
                    ),
              correctCount: ansArr.filter((a) => a.isCorrect).length,
              totalCount: ansArr.length || 1,
              durationSeconds: subObj.durationSeconds,
              submissionId: subObj.id,
              answers: ansArr,
            });
          } catch {
            // Non-fatal live sync
          }
        }
      }

      if (
        (action === "DELETE_SUBMISSION" || action === "DELETE_SUBMISSIONS_BULK") &&
        outcome.data &&
        typeof outcome.data === "object" &&
        "deletedSubmissions" in (outcome.data as Record<string, unknown>)
      ) {
        const deletedSubs = (
          outcome.data as { deletedSubmissions?: AssessmentSubmissionRecord[] }
        ).deletedSubmissions;
        if (Array.isArray(deletedSubs) && deletedSubs.length > 0) {
          try {
            await purgeDeletedSubmissionsFromLiveQuizMeta(deletedSubs);
          } catch {
            // Non-fatal live/attempt counter cleanup
          }
        }
        outcome.data = {
          deletedCount:
            (outcome.data as { deletedCount?: number }).deletedCount ??
            deletedSubs?.length ??
            0,
        };
      }

      const refreshedActor =
        finalSnap.users.find((u) => u.id === currentActor.id) || currentActor;

      let safeData = outcome.data;
      if (
        refreshedActor.role === "trainee" &&
        safeData &&
        typeof safeData === "object" &&
        "submission" in (safeData as Record<string, unknown>)
      ) {
        const dataObj = safeData as Record<string, unknown>;
        const sub = dataObj.submission as Record<string, unknown> | undefined;
        if (sub && typeof sub === "object") {
          const cleanAnswers = Array.isArray(sub.answers)
            ? sub.answers.map((a) =>
                a && typeof a === "object"
                  ? { ...(a as Record<string, unknown>), correctAnswer: undefined }
                  : a
              )
            : sub.answers;
          safeData = {
            ...dataObj,
            submission: {
              ...sub,
              suggestedScore: undefined,
              answers: cleanAnswers,
            },
          };
        }
      }

      return {
        ok: true,
        status: 200,
        warnings: outcome.warnings,
        data: safeData,
        user: stripUserSecrets(refreshedActor),
        snapshot: buildScopedSnapshotForSession(finalSnap, refreshedActor),
      };
    });
  } catch (err) {
    console.error("[LMS_ACTION_ERROR]", action, err);
    return {
      ok: false,
      status: 500,
      error: "Terjadi kesalahan internal saat memproses transaksi ke Supabase.",
    };
  }
}

export async function canActorAccessUploadedFile(
  actor: UserAccount,
  safeFilename: string,
  uploadedBy?: string | number
): Promise<boolean> {
  if (actor.role !== "trainee") return true;
  if (uploadedBy !== undefined && String(uploadedBy) === String(actor.id)) {
    return true;
  }

  const state = (await getScopedStateForUser(actor)).snapshot;
  const targets = [
    `/api/materials/file/${safeFilename}`,
    `/api/materials/file/${encodeURIComponent(safeFilename)}`,
  ];
  const matchesTarget = (value: unknown): boolean =>
    typeof value === "string" && targets.some((t) => value.includes(t));

  if (state.materials.some((mat) => matchesTarget(mat.contentUrl))) {
    return true;
  }
  if (
    state.assessmentSubmissions.some((sub) =>
      (sub.answers || []).some((ans) => matchesTarget(ans.userAnswer))
    )
  ) {
    return true;
  }
  if (targets.some((t) => JSON.stringify(state.tieredPrograms || []).includes(t))) {
    return true;
  }
  return false;
}
