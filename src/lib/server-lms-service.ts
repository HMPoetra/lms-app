import crypto from "node:crypto";
import { LMSStoreSnapshot, UserAccount } from "./lms-types";
import { evaluateMaterialLockState, formatDateTimeNow } from "./lms-engine";
import { resolveModuleApprovalStatus } from "./lms-approval";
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
  checkNikDuplicateByHmac,
  createUserSessionInDb,
  recordUserLastLoginInDb,
  revokeAllUserSessionsInDb,
  revokeUserSessionInDb,
  saveUserEncryptedPiiAndOnboarding,
  touchUserSessionActivityInDb,
  updateUserPasswordHashDirectInDb,
  upsertUserSecurityOverlay,
  validateUserSessionInDb,
} from "./server-user-security-db";
import {
  computeAllBlindHmacCandidates,
  computeBlindHmac,
  hashOneWayIdentifier,
} from "./server-crypto";
import { sendAccountOnboardingInviteEmail } from "./integrations/email-service";
import {
  sanitizePlainText,
  validateEmail,
  validateIndonesianWhatsApp,
  validateNikInput,
  validateOnboardingMasterProfileInput,
  validateSafeUrl,
  validateUsernameInput,
} from "./lms-validation";
import { createNotificationsInStore } from "./server-enhancement-store";
import {
  hashPasswordArgon2id,
  hashPasswordScrypt,
  hashUserAgentFingerprint,
  MAX_SESSION_TTL_SECONDS,
  needsPasswordRehash,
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
  dispatchApprovalNotificationsForDelta,
  handleApprovalAction,
  reconcileApprovalTransitionHistories,
} from "./server-actions-approval";
import { handleAssessmentAction } from "./server-actions-assessment";
import {
  markLiveQuizParticipantFinished,
  purgeDeletedSubmissionsFromLiveQuizMeta,
} from "./server-live-quiz-service";
import { syncAffectedSourcesToParticipantReports } from "./server-participant-report-sync";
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

const ONBOARDING_ALLOWED_ACTIONS = new Set([
  "COMPLETE_OWN_PROFILE",
  "UPDATE_OWN_PROFILE",
  "VERIFY_OWN_EMAIL_CODE",
]);

export async function resolveAuthenticatedSessionFromRequest(request: Request): Promise<{
  user: UserAccount;
  sessionId?: string;
  token: string;
  uaHash?: string;
  issuedAtUnix: number;
  issuedAtMs: number;
  expiresAtUnix: number;
} | null> {
  const token = extractSessionToken(request);
  if (!token) return null;
  const claims = verifySessionToken(token);
  if (!claims) return null;

  const uaHash = hashUserAgentFingerprint(request.headers);
  if (claims.uaHash && uaHash && claims.uaHash !== uaHash) {
    return null;
  }

  const [revoked, sessionValidity, dbUser] = await Promise.all([
    isTokenRevokedInDb(token),
    validateUserSessionInDb({
      sessionId: claims.jti,
      userId: claims.sub,
      token,
      userAgentHash: uaHash,
      issuedAtSec: claims.iat,
      issuedAtMs: claims.iatMs,
    }),
    getDbUserWithHashById(claims.sub),
  ]);
  if (
    revoked ||
    !sessionValidity.ok ||
    !dbUser ||
    !dbUser.isActive ||
    dbUser.accountStatus === "Suspended"
  ) {
    return null;
  }
  const { passwordHash: _ignored, ...safeUser } = dbUser;
  void _ignored;
  return {
    user: safeUser,
    sessionId: claims.jti,
    token,
    uaHash: claims.uaHash || uaHash || undefined,
    issuedAtUnix: claims.iat,
    issuedAtMs: claims.iatMs ?? claims.iat * 1000,
    expiresAtUnix: claims.exp,
  };
}

/**
 * Slides an active, valid session forward to a fresh 24-hour inactivity window
 * while keeping the original `jti` and `iatMs` so password-change / admin revocations
 * continue to invalidate the session immediately.
 */
export async function refreshAuthenticatedSessionIfNeeded(params: {
  resolved: NonNullable<Awaited<ReturnType<typeof resolveAuthenticatedSessionFromRequest>>>;
  minIdleSecondsBeforeRotate?: number;
}): Promise<{ token: string; expiresAtUnix: number; remainingSeconds: number } | null> {
  const { resolved, minIdleSecondsBeforeRotate = 300 } = params;
  const nowSec = Math.floor(Date.now() / 1000);
  const idleSeconds = nowSec - resolved.issuedAtUnix;
  if (idleSeconds < minIdleSecondsBeforeRotate) {
    return null;
  }

  const nextExpiresAtUnix = nowSec + MAX_SESSION_TTL_SECONDS;
  const nextToken = signSessionToken(
    {
      sub: resolved.user.id,
      role: resolved.user.role,
      email: resolved.user.email,
      jti: resolved.sessionId,
      uaHash: resolved.uaHash,
      acctStatus: resolved.user.accountStatus || "Active",
      iatMs: resolved.issuedAtMs,
    },
    MAX_SESSION_TTL_SECONDS
  );

  await touchUserSessionActivityInDb({
    sessionId: resolved.sessionId,
    userId: resolved.user.id,
    previousToken: resolved.token,
    nextToken,
    issuedAtSec: nowSec,
    expiresAtSec: nextExpiresAtUnix,
  });

  return {
    token: nextToken,
    expiresAtUnix: nextExpiresAtUnix,
    remainingSeconds: MAX_SESSION_TTL_SECONDS,
  };
}

export async function resolveAuthenticatedUserFromRequest(
  request: Request
): Promise<UserAccount | null> {
  const resolved = await resolveAuthenticatedSessionFromRequest(request);
  return resolved ? resolved.user : null;
}

export async function revokeSessionTokenFromRequest(request: Request): Promise<void> {
  const token = extractSessionToken(request);
  if (!token) return;
  const claims = verifySessionToken(token);
  if (!claims) return;
  await Promise.all([
    revokeTokenInDb(token, claims.exp),
    revokeUserSessionInDb({ sessionId: claims.jti, reason: "manual_logout" }),
  ]);
  const nowStr = formatDateTimeNow();
  await appendSingleAuditEntryInDb({
    id: 0,
    userId: claims.sub,
    userName: claims.email,
    userRole: claims.role as UserAccount["role"],
    actionType: "LOGOUT",
    targetTable: "auth_sessions",
    entityId: claims.sub,
    oldValues: "{}",
    newValues: JSON.stringify({
      userId: claims.sub,
      sessionId: claims.jti || "legacy",
      timestamp: nowStr,
    }),
    createdAt: nowStr,
  }).catch(() => undefined);
}

export async function issueAuthenticatedSessionForUser(params: {
  safeUser: UserAccount;
  ip?: string;
  headers?: Headers;
  rememberIdentifier?: boolean;
  loginMethod?: "password" | "google";
}): Promise<{ token: string; expiresAtUnix: number; expiresInSeconds: number }> {
  const { safeUser, ip = "", headers, rememberIdentifier = false, loginMethod = "password" } = params;
  const sessionId = crypto.randomUUID();
  const uaHash = headers ? hashUserAgentFingerprint(headers) : "";
  const nowMs = Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const expiresInSeconds = MAX_SESSION_TTL_SECONDS;
  const expiresAtUnix = nowSec + expiresInSeconds;

  const token = signSessionToken(
    {
      sub: safeUser.id,
      role: safeUser.role,
      email: safeUser.email,
      jti: sessionId,
      uaHash: uaHash || undefined,
      acctStatus: safeUser.accountStatus || "Active",
      iatMs: nowMs,
    },
    expiresInSeconds
  );

  await createUserSessionInDb({
    sessionId,
    userId: safeUser.id,
    token,
    issuedAtSec: nowSec,
    expiresAtSec: expiresAtUnix,
    ipHash: hashOneWayIdentifier(ip),
    userAgentHash: uaHash,
    rememberIdentifier,
    issuedAtMs: nowMs,
  });

  const nowStr = formatDateTimeNow();
  await recordUserLastLoginInDb(safeUser.id, nowStr).catch(() => undefined);

  await Promise.race([
    appendSingleAuditEntryInDb({
      id: 0,
      userId: safeUser.id,
      userName: safeUser.fullName,
      userRole: safeUser.role,
      actionType: loginMethod === "google" ? "LOGIN_GOOGLE_SUCCESS" : "LOGIN_SUCCESS",
      targetTable: "auth_sessions",
      entityId: safeUser.id,
      oldValues: "{}",
      newValues: JSON.stringify({
        userId: safeUser.id,
        role: safeUser.role,
        sessionId,
        loginMethod,
        expiresAtUnix,
        timestamp: nowStr,
      }),
      createdAt: nowStr,
    }).catch(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, 1200)),
  ]);

  return { token, expiresAtUnix, expiresInSeconds };
}

export async function authenticateUserCredentialsOnServer(params: {
  email: string;
  password: string;
  requestedRole?: string;
  ttlSeconds?: number;
  ip?: string;
  headers?: Headers;
  rememberIdentifier?: boolean;
}): Promise<{
  ok: boolean;
  status: number;
  error?: string;
  user?: UserAccount;
  token?: string;
  expiresAtUnix?: number;
  expiresInSeconds?: number;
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
        ? "Email/username, kata sandi, atau role akun tidak cocok."
        : "Email/username atau kata sandi salah.",
    };
  }
  if (!dbUser.isActive || dbUser.accountStatus === "Suspended") {
    return {
      ok: false,
      status: 403,
      error: "Akun Anda dinonaktifkan. Hubungi Administrator Training Center.",
    };
  }

  // Transparently upgrade legacy scrypt hashes to Argon2id upon valid login
  if (needsPasswordRehash(dbUser.passwordHash)) {
    const upgradedHash = hashPasswordArgon2id(params.password);
    await updateUserPasswordHashDirectInDb(dbUser.id, upgradedHash).catch(
      () => undefined
    );
  }

  const { passwordHash: _ignored, ...safeUser } = dbUser;
  void _ignored;

  const session = await issueAuthenticatedSessionForUser({
    safeUser,
    ip: params.ip,
    headers: params.headers,
    rememberIdentifier: params.rememberIdentifier,
    loginMethod: "password",
  });

  return {
    ok: true,
    status: 200,
    user: safeUser,
    token: session.token,
    expiresAtUnix: session.expiresAtUnix,
    expiresInSeconds: session.expiresInSeconds,
  };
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
  sessionInvalidated?: boolean;
}

export async function executeLmsServerAction(params: {
  actor: UserAccount;
  action: string;
  payload?: Record<string, unknown>;
}): Promise<DispatchActionResult> {
  const { actor, action, payload = {} } = params;
  if (action === "COMPLETE_OWN_PROFILE") {
    return completeUserOnboardingOnServer({ actor, payload });
  }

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
      if (
        (currentActor.accountStatus === "Pending Profile Completion" ||
          currentActor.profileStatus === "Incomplete") &&
        !ONBOARDING_ALLOWED_ACTIONS.has(action)
      ) {
        return {
          ok: false,
          status: 403,
          error:
            "Profil Anda belum lengkap. Harap lengkapi profil wajib di halaman Profile Completion terlebih dahulu.",
        };
      }

      const passwordHashes = PASSWORD_HASH_ACTIONS.has(action)
        ? await getPasswordHashMapFromDb()
        : EMPTY_PASSWORD_HASH_MAP;
      const certAlloc = createCertSeqAllocatorFromSnapshot(snap);

      let outcome: ServerActionOutcome | null =
        handleApprovalAction({
          action,
          payload,
          snap,
          actor: currentActor,
          allocateCertSeq: certAlloc.next,
        });

      if (!outcome) {
        outcome = handleAssessmentAction({
          action,
          payload,
          snap,
          actor: currentActor,
          allocateCertSeq: certAlloc.next,
        });
      }

      if (!outcome) {
        outcome = handleCurriculumAndMasterAction({
          action,
          payload,
          snap,
          actor: currentActor,
          passwordHashes,
          allocateCertSeq: certAlloc.next,
        });
      }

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

      const finalSnap = reconcileApprovalTransitionHistories({
        prevSnap: snap,
        nextSnap: outcome.nextSnap || snap,
        actor: currentActor,
      });
      await writeSnapshotIntoDb(finalSnap, outcome.passwordHashes, snap);
      if (certAlloc.hasAllocated()) {
        await certAlloc.persist();
      }
      commitSnapshotCache(finalSnap);
      serverCache.invalidatePrefix("cert:");
      serverCache.invalidatePrefix("analytics:");
      await dispatchApprovalNotificationsForDelta({
        prevSnap: snap,
        nextSnap: finalSnap,
        actor: currentActor,
      });
      try {
        await syncAffectedSourcesToParticipantReports({
          prevSnap: snap,
          nextSnap: finalSnap,
          actor: currentActor,
        });
      } catch (syncErr) {
        console.error("[PARTICIPANT_REPORT_SYNC_ERROR]", syncErr);
      }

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

      if (
        (action === "TOGGLE_USER_STATUS" ||
          action === "BULK_UPDATE_USER_STATUS" ||
          action === "DELETE_USER" ||
          action === "BULK_DELETE_USERS" ||
          action === "UPDATE_USER" ||
          action === "ANONYMIZE_USER_PDP") &&
        (outcome.data || outcome.ok)
      ) {
        if (action === "ANONYMIZE_USER_PDP") {
          const anonUid = String(payload.userId || "").trim();
          if (anonUid) {
            await Promise.all([
              revokeAllUserSessionsInDb(anonUid, "pdp_anonymized"),
              upsertUserSecurityOverlay(anonUid, {
                username: undefined,
                nikEncrypted: undefined,
                nikHmac: undefined,
                nikMasked: undefined,
                emailEncrypted: undefined,
                phoneEncrypted: undefined,
                accountStatus: "Suspended",
                anonymizedAt: formatDateTimeNow(),
              }),
            ]).catch(() => undefined);
          }
        } else if (action === "DELETE_USER" || action === "TOGGLE_USER_STATUS") {
          const targetUid = String(payload.userId || "").trim();
          const targetAfter = finalSnap.users.find((u) => u.id === targetUid);
          if (targetUid && (!targetAfter || !targetAfter.isActive || targetAfter.accountStatus === "Suspended")) {
            await revokeAllUserSessionsInDb(targetUid, "account_deactivated").catch(
              () => undefined
            );
          }
        } else if (action === "BULK_DELETE_USERS" || action === "BULK_UPDATE_USER_STATUS") {
          const rawIds = Array.isArray(payload.userIds) ? payload.userIds : [];
          const targetIds = Array.from(
            new Set(rawIds.map((x) => String(x || "").trim()).filter(Boolean))
          );
          for (const uid of targetIds) {
            const after = finalSnap.users.find((u) => u.id === uid);
            if (!after || !after.isActive || after.accountStatus === "Suspended") {
              await revokeAllUserSessionsInDb(
                uid,
                action === "BULK_DELETE_USERS" ? "account_deleted" : "account_deactivated"
              ).catch(() => undefined);
            }
          }
        } else if (action === "UPDATE_USER") {
          const targetUid = String(payload.userId || "").trim();
          if (targetUid) {
            const after = finalSnap.users.find((u) => u.id === targetUid);
            const pwChanged = Boolean(outcome.passwordHashes?.has(targetUid));
            if (!after || !after.isActive || after.accountStatus === "Suspended") {
              await revokeAllUserSessionsInDb(targetUid, "account_deactivated").catch(
                () => undefined
              );
            } else if (pwChanged) {
              await revokeAllUserSessionsInDb(targetUid, "admin_password_reset").catch(
                () => undefined
              );
            }
            if (after) {
              await upsertUserSecurityOverlay(targetUid, {
                username: after.username,
                accountStatus: after.accountStatus,
                profileStatus: after.profileStatus,
              }).catch(() => undefined);
            }
          }
        }
      }

      let actorSessionInvalidated = false;
      if (
        (action === "UPDATE_OWN_PROFILE" || action === "CHANGE_PASSWORD") &&
        outcome.passwordHashes?.has(currentActor.id)
      ) {
        await revokeAllUserSessionsInDb(currentActor.id, "password_changed").catch(
          () => undefined
        );
        actorSessionInvalidated = true;
      }

      let inviteDeliveryInfo: Record<string, unknown> | undefined;
      if (
        action === "ADD_USER" &&
        outcome.data &&
        typeof outcome.data === "object" &&
        "user" in (outcome.data as Record<string, unknown>)
      ) {
        const createdUser = (outcome.data as { user: UserAccount; initialAssignments?: unknown[] }).user;
        const initCount = Array.isArray((outcome.data as { initialAssignments?: unknown[] }).initialAssignments)
          ? ((outcome.data as { initialAssignments?: unknown[] }).initialAssignments?.length || 0)
          : 0;
        await saveUserEncryptedPiiAndOnboarding({
          userId: createdUser.id,
          username: createdUser.username,
          email: createdUser.email,
          phoneNumber: createdUser.phoneNumber || "",
          accountStatus: createdUser.accountStatus || "Pending Profile Completion",
          profileStatus: createdUser.profileStatus || "Incomplete",
        }).catch(() => undefined);

        const appUrl = (
          process.env.NEXT_PUBLIC_APP_URL ||
          process.env.URL ||
          "http://localhost:3000"
        )
          .trim()
          .replace(/\/+$/, "");
        const emailSend = await sendAccountOnboardingInviteEmail({
          to: createdUser.email,
          fullName: createdUser.fullName,
          username: createdUser.username,
          roleLabel: createdUser.role.replace("_", " "),
          loginUrl: `${appUrl}/login`,
          hasInitialModules: initCount > 0,
        }).catch(() => ({ sent: false, provider: "none" as const }));
        inviteDeliveryInfo = {
          sent: emailSend.sent,
          provider: emailSend.provider,
        };
      } else if (
        action === "IMPORT_USERS_BATCH" &&
        outcome.data &&
        typeof outcome.data === "object" &&
        "users" in (outcome.data as Record<string, unknown>)
      ) {
        const importedUsers = (outcome.data as { users: UserAccount[] }).users || [];
        await Promise.all(
          importedUsers.map((iu) =>
            saveUserEncryptedPiiAndOnboarding({
              userId: iu.id,
              username: iu.username,
              email: iu.email,
              phoneNumber: iu.phoneNumber || "",
              accountStatus: iu.accountStatus || "Pending Profile Completion",
              profileStatus: iu.profileStatus || "Incomplete",
            }).catch(() => undefined)
          )
        );
      }

      const refreshedActor =
        finalSnap.users.find((u) => u.id === currentActor.id) || currentActor;

      let safeData = outcome.data;
      if (inviteDeliveryInfo && safeData && typeof safeData === "object") {
        safeData = {
          ...(safeData as Record<string, unknown>),
          emailInvite: inviteDeliveryInfo,
        };
      }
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
        ...(actorSessionInvalidated ? { sessionInvalidated: true } : {}),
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

export async function completeUserOnboardingOnServer(params: {
  actor: UserAccount;
  payload: Record<string, unknown>;
  request?: Request;
}): Promise<DispatchActionResult> {
  const { actor, payload: p } = params;

  const fullName = sanitizePlainText(p.fullName ?? actor.fullName, 160);
  if (fullName.length < 2) {
    return { ok: false, status: 400, error: "Nama lengkap minimal 2 karakter." };
  }

  let nextUsername = actor.username;
  if (p.username !== undefined && String(p.username).trim() !== "") {
    const uCheck = validateUsernameInput(p.username);
    if (!uCheck.ok || !uCheck.data) {
      return { ok: false, status: 400, error: uCheck.error || "Username tidak valid." };
    }
    nextUsername = uCheck.data;
  }

  const nikCheck = validateNikInput(p.nik);
  if (!nikCheck.ok || !nikCheck.data) {
    return { ok: false, status: 400, error: nikCheck.error || "NIK tidak valid." };
  }
  const nikDigits = nikCheck.data;
  const nikHmac = computeBlindHmac(nikDigits, "nik");
  const nikHmacCandidates = computeAllBlindHmacCandidates(nikDigits, "nik");
  const isDuplicateNik = await checkNikDuplicateByHmac(nikHmacCandidates, actor.id);
  if (isDuplicateNik) {
    return {
      ok: false,
      status: 409,
      error: "NIK ini sudah terdaftar pada akun LMS lain. Pastikan NIK benar dan unik.",
    };
  }

  const emailCheck = validateEmail(p.email ?? actor.email);
  if (!emailCheck.ok || !emailCheck.data) {
    return { ok: false, status: 400, error: emailCheck.error || "Email tidak valid." };
  }
  const cleanEmail = emailCheck.data;

  const waCheck = validateIndonesianWhatsApp(p.phoneNumber ?? actor.phoneNumber, {
    required: true,
  });
  if (!waCheck.ok || !waCheck.data) {
    return {
      ok: false,
      status: 400,
      error: waCheck.error || "Nomor WhatsApp aktif wajib valid.",
    };
  }

  const rawPhotoUrl = String(p.profilePhotoUrl ?? actor.profilePhotoUrl ?? "").trim();
  if (!rawPhotoUrl) {
    return {
      ok: false,
      status: 400,
      error: "Foto profil (JPG, JPEG, PNG, atau WebP) wajib diunggah untuk aktivasi akun.",
    };
  }
  const photoCheck = validateSafeUrl(rawPhotoUrl);
  if (!photoCheck.ok || !photoCheck.data) {
    return {
      ok: false,
      status: 400,
      error: photoCheck.error || "URL foto profil tidak valid.",
    };
  }

  if (p.pdpConsentAccepted !== true) {
    return {
      ok: false,
      status: 400,
      error:
        "Anda wajib membaca dan menyetujui Syarat & Ketentuan serta Kebijakan Privasi sebelum mengaktifkan akun.",
    };
  }

  const cleanPw = typeof p.newPassword === "string" ? p.newPassword.trim() : "";
  if (!cleanPw) {
    return {
      ok: false,
      status: 400,
      error: "Ubah kata sandi awal wajib diisi sebelum membuka modul.",
    };
  }
  if (cleanPw.length < 6) {
    return {
      ok: false,
      status: 400,
      error: "Kata sandi baru minimal 6 karakter.",
    };
  }
  if (cleanPw.length > 128) {
    return {
      ok: false,
      status: 400,
      error: "Kata sandi baru maksimal 128 karakter.",
    };
  }
  const currentDbUser = await getDbUserWithHashById(actor.id);
  if (currentDbUser?.passwordHash) {
    const isSamePassword = await verifyPasswordScryptAsync(
      cleanPw,
      currentDbUser.passwordHash
    ).catch(() => false);
    if (isSamePassword) {
      return {
        ok: false,
        status: 400,
        error: "Kata sandi baru wajib berbeda dari kata sandi awal Anda.",
      };
    }
  }
  const newPasswordHash = hashPasswordArgon2id(cleanPw);

  const nowFull = formatDateTimeNow();
  const retentionDate = new Date();
  retentionDate.setFullYear(retentionDate.getFullYear() + 5);
  const dataRetentionUntil = retentionDate.toISOString().slice(0, 10);

  return await withDbTransaction(async () => {
    const snap = await readFullSnapshotFromDb({ forceFresh: true });
    const existing = snap.users.find((u) => u.id === actor.id);
    if (!existing || !existing.isActive) {
      return { ok: false, status: 401, error: "Akun tidak ditemukan atau nonaktif." };
    }

    const masterValidation = validateOnboardingMasterProfileInput({
      gender: p.gender ?? existing.gender,
      companyId: p.companyId ?? existing.companyId,
      placementId: p.placementId ?? existing.placementId,
      jobPositionId: p.jobPositionId ?? existing.jobPositionId,
      jobLevelId: p.jobLevelId ?? existing.jobLevelId,
      companies: snap.companies,
      placements: snap.placements,
      jobPositions: snap.jobPositions,
      jobLevels: snap.jobLevels,
    });
    if (!masterValidation.ok || !masterValidation.data) {
      return {
        ok: false,
        status: 400,
        error: masterValidation.error || "Lengkapi Gender, Job Position, Job Level, Placement, dan Company.",
      };
    }
    const orgData = masterValidation.data;
    const selectedPosition = snap.jobPositions.find((jp) => jp.id === orgData.jobPositionId);
    const resolvedDivision =
      p.division !== undefined
        ? sanitizePlainText(p.division, 120) || selectedPosition?.department || existing.division
        : selectedPosition?.department || existing.division;
    if (
      snap.users.some(
        (u) => u.id !== actor.id && u.email.toLowerCase() === cleanEmail
      )
    ) {
      return {
        ok: false,
        status: 409,
        error: `Email "${cleanEmail}" sudah terdaftar pada akun lain.`,
      };
    }
    if (
      nextUsername &&
      snap.users.some(
        (u) =>
          u.id !== actor.id &&
          (u.username || "").toLowerCase() === nextUsername!.toLowerCase()
      )
    ) {
      return {
        ok: false,
        status: 409,
        error: `Username "${nextUsername}" sudah digunakan.`,
      };
    }

    const piiMeta = await saveUserEncryptedPiiAndOnboarding({
      userId: actor.id,
      username: nextUsername,
      rawNik: nikDigits,
      nikHmac,
      email: cleanEmail,
      phoneNumber: waCheck.data!,
      accountStatus: "Active",
      profileStatus: "Complete",
      profileCompletedAt: nowFull,
      pdpConsentAt: nowFull,
      pdpConsentVersion: "TERMS-PRIVACY-2026-v1",
      dataRetentionUntil,
    });

    const passwordHashes = newPasswordHash
      ? new Map<string, string>([[actor.id, newPasswordHash]])
      : undefined;

    const updatedUser: UserAccount = {
      ...existing,
      username: nextUsername,
      fullName,
      email: cleanEmail,
      phoneNumber: waCheck.data!,
      gender: orgData.gender,
      companyId: orgData.companyId,
      placementId: orgData.placementId,
      jobPositionId: orgData.jobPositionId,
      jobLevelId: orgData.jobLevelId,
      division: resolvedDivision,
      profilePhotoUrl: photoCheck.data!,
      accountStatus: "Active",
      profileStatus: "Complete",
      nikMasked: piiMeta.nikMasked,
      nikVerified: true,
      profileCompletedAt: nowFull,
      pdpConsentAt: nowFull,
      pdpConsentVersion: "TERMS-PRIVACY-2026-v1",
      dataRetentionUntil,
    };

    const auditEntry = {
      id: snap.auditLogs.reduce((mx, item) => Math.max(mx, item.id), 0) + 1,
      userId: actor.id,
      userName: fullName,
      userRole: existing.role,
      actionType: "COMPLETE_OWN_PROFILE",
      targetTable: "users",
      entityId: actor.id,
      oldValues: JSON.stringify({
        accountStatus: existing.accountStatus || "Pending Profile Completion",
        profileStatus: existing.profileStatus || "Incomplete",
      }),
      newValues: JSON.stringify({
        accountStatus: "Active",
        profileStatus: "Complete",
        nikMasked: piiMeta.nikMasked,
        companyId: orgData.companyId,
        placementId: orgData.placementId,
        jobPositionId: orgData.jobPositionId,
        jobLevelId: orgData.jobLevelId,
        pdpConsentAt: nowFull,
        passwordChanged: Boolean(newPasswordHash),
      }),
      createdAt: nowFull,
    };

    const nextSnap: LMSStoreSnapshot = {
      ...snap,
      users: snap.users.map((u) => (u.id === actor.id ? updatedUser : u)),
      enrollments: snap.enrollments.map((enr) =>
        enr.traineeId === actor.id
          ? {
              ...enr,
              fullName,
              phoneNumber: waCheck.data!,
              gender: orgData.gender,
              companyId: enr.companyId && enr.companyId > 0 ? enr.companyId : orgData.companyId,
              placementId:
                enr.placementId && enr.placementId > 0 ? enr.placementId : orgData.placementId,
              jobPositionId:
                enr.jobPositionId && enr.jobPositionId > 0
                  ? enr.jobPositionId
                  : orgData.jobPositionId,
              jobLevelId:
                enr.jobLevelId && enr.jobLevelId > 0 ? enr.jobLevelId : orgData.jobLevelId,
            }
          : enr
      ),
      auditLogs: [auditEntry, ...snap.auditLogs].slice(0, 1000),
    };

    await writeSnapshotIntoDb(nextSnap, passwordHashes, snap);
    commitSnapshotCache(nextSnap);
    invalidateUserCacheSafely(actor.id);

    await createNotificationsInStore([
      {
        userId: actor.id,
        title: "Akun LMS Resmi Aktif",
        message:
          "Profil Anda telah lengkap, terenkripsi, dan terverifikasi. Seluruh fitur sesuai peran Anda kini terbuka.",
        category: "Akun & Keamanan",
        type: "success",
        entityType: "module",
        actionUrl:
          existing.role === "trainee" ? "/trainee-portal" : "/dashboard",
      },
    ]).catch(() => undefined);

    return {
      ok: true,
      status: 200,
      user: stripUserSecrets(updatedUser),
      snapshot: buildScopedSnapshotForSession(nextSnap, updatedUser),
      data: { user: stripUserSecrets(updatedUser) },
    };
  });
}

function invalidateUserCacheSafely(userId: string): void {
  import("./server-db")
    .then((m) => m.invalidateUserByIdCache(userId))
    .catch(() => undefined);
}

import { canUserAccessLibraryUploadedFile } from "./server-library-service";

export async function canActorAccessUploadedFile(
  actor: UserAccount,
  safeFilename: string,
  uploadedBy?: string | number
): Promise<boolean> {
  if (actor.accountStatus === "Pending Profile Completion") {
    return false;
  }
  if (actor.role !== "trainee") return true;
  if (uploadedBy !== undefined && String(uploadedBy) === String(actor.id)) {
    return true;
  }

  const fullSnap = await readFullSnapshotFromDb({ forceFresh: false });
  const scoped = buildScopedSnapshotForSession(fullSnap, actor);
  const targets = [
    `/api/materials/file/${safeFilename}`,
    `/api/materials/file/${encodeURIComponent(safeFilename)}`,
  ];
  const matchesTarget = (value: unknown): boolean =>
    typeof value === "string" && targets.some((t) => value.includes(t));

  // Verify any referencing material is on an Approved module AND unlocked sequentially
  const matchingMats = fullSnap.materials.filter((mat) => matchesTarget(mat.contentUrl));
  if (matchingMats.length > 0) {
    const actorEnrollments = fullSnap.enrollments.filter(
      (e) => e.traineeId === actor.id && e.status !== "Cancelled"
    );
    const hasUnlockedMatch = matchingMats.some((mat) => {
      const mod = fullSnap.modules.find((m) => m.id === mat.moduleId);
      if (!mod || resolveModuleApprovalStatus(mod) !== "Approved") return false;
      const enr = actorEnrollments.find((e) => e.moduleId === mat.moduleId);
      if (!enr) return false;
      const modMats = fullSnap.materials.filter((m) => m.moduleId === mat.moduleId);
      const lock = evaluateMaterialLockState({
        material: mat,
        module: mod,
        moduleMaterials: modMats,
        completedMaterialIds: enr.completedMaterialIds || [],
        enrollmentId: enr.id,
        enrollment: enr,
        submissions: fullSnap.assessmentSubmissions.filter(
          (s) => s.enrollmentId === enr.id
        ),
        quizPackages: fullSnap.quizPackages,
        learningAssignments: fullSnap.learningAssignments || [],
        allEnrollments: actorEnrollments,
        schedules: fullSnap.schedules,
      });
      return !lock.locked;
    });
    if (hasUnlockedMatch) return true;
  }

  if (
    scoped.assessmentSubmissions.some((sub) =>
      (sub.answers || []).some((ans) => matchesTarget(ans.userAnswer))
    )
  ) {
    return true;
  }
  if (targets.some((t) => JSON.stringify(scoped.tieredPrograms || []).includes(t))) {
    return true;
  }
  if (await canUserAccessLibraryUploadedFile(actor, safeFilename)) {
    return true;
  }
  return false;
}
