import { LMSStoreSnapshot, UserAccount } from "./lms-types";
import { buildInitialSeedSnapshot } from "./lms-seed";
import { hasPermission } from "./lms-rbac";
import { formatDateTimeNow } from "./lms-engine";
import {
  appendSingleAuditEntryInDb,
  commitSnapshotCache,
  getDbUserWithHashByEmail,
  getDbUserWithHashById,
  getPasswordHashMapFromDb,
  getServerDb,
  isTokenRevokedInDb,
  nextMonotonicCertSeq,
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
  appendAuditInSnapshot,
  buildScopedSnapshotForSession,
  ServerActionOutcome,
  stripUserSecrets,
} from "./server-reconcile";
import { handleCurriculumAndMasterAction } from "./server-actions-curriculum";
import { handleOperationsAction } from "./server-actions-operations";

export const SESSION_COOKIE_NAME = "lms_session";

const PASSWORD_HASH_ACTIONS = new Set([
  "ADD_USER",
  "IMPORT_USERS_BATCH",
  "UPDATE_USER",
  "UPDATE_OWN_PROFILE",
  "CHANGE_PASSWORD",
]);
const EMPTY_PASSWORD_HASH_MAP = new Map<string, string>();
let dummyScryptHashCache: string | null = null;

function getDummyScryptHash(): string {
  if (!dummyScryptHashCache) {
    dummyScryptHashCache = hashPasswordScrypt("constant-time-dummy-megavision-lms");
  }
  return dummyScryptHashCache;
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

export function resolveAuthenticatedUserFromRequest(
  request: Request
): UserAccount | null {
  const cookieToken = getCookieFromHeader(
    request.headers.get("cookie"),
    SESSION_COOKIE_NAME
  );
  const bearerHeader = request.headers.get("authorization");
  const bearerToken = bearerHeader?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() || "";
  const token = cookieToken || bearerToken;
  if (!token) return null;
  const claims = verifySessionToken(token);
  if (!claims) return null;
  if (isTokenRevokedInDb(token)) return null;

  const dbUser = getDbUserWithHashById(claims.sub);
  if (!dbUser || !dbUser.isActive) return null;
  const { passwordHash: _ignored, ...safeUser } = dbUser;
  void _ignored;
  return safeUser;
}

export function revokeSessionTokenFromRequest(request: Request): void {
  const token = extractSessionToken(request);
  if (!token) return;
  const claims = verifySessionToken(token);
  if (!claims) return;
  revokeTokenInDb(token, claims.exp);
}

export async function authenticateUserCredentialsOnServer(params: {
  email: string;
  password: string;
  requestedRole?: string;
}): Promise<{
  ok: boolean;
  status: number;
  error?: string;
  user?: UserAccount;
  token?: string;
}> {
  const dbUser = getDbUserWithHashByEmail(params.email);
  const hashToVerify = dbUser?.passwordHash || getDummyScryptHash();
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
      error: "Email, kata sandi, atau role akun tidak cocok.",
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
  const token = signSessionToken({
    sub: safeUser.id,
    role: safeUser.role,
    email: safeUser.email,
  });

  // Record audit login atomically via single-row append (no 24-table snapshot rewrite)
  try {
    const nowStr = formatDateTimeNow();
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
    });
  } catch {
    // Do not block auth if login audit logging encountered contention
  }

  return { ok: true, status: 200, user: safeUser, token };
}

export function getFullServerSnapshot(): LMSStoreSnapshot {
  const db = getServerDb();
  return readFullSnapshotFromDb(db);
}

export function getScopedStateForUser(sessionUser: UserAccount): {
  user: UserAccount;
  snapshot: LMSStoreSnapshot;
} {
  const db = getServerDb();
  const fullSnap = readFullSnapshotFromDb(db);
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

export function executeLmsServerAction(params: {
  actor: UserAccount;
  action: string;
  payload?: Record<string, unknown>;
}): DispatchActionResult {
  const { actor, action, payload = {} } = params;

  try {
    return withDbTransaction((db) => {
      const snap = readFullSnapshotFromDb(db);
      const currentActor = snap.users.find((u) => u.id === actor.id);
      if (!currentActor || !currentActor.isActive) {
        return {
          ok: false,
          status: 401,
          error: "Sesi pengguna tidak aktif atau telah dihapus.",
        };
      }

      const passwordHashes = PASSWORD_HASH_ACTIONS.has(action)
        ? getPasswordHashMapFromDb(db)
        : EMPTY_PASSWORD_HASH_MAP;
      const allocateCertSeq = () => nextMonotonicCertSeq(db);

      if (action === "RESET_DEMO_DATA") {
        if (!hasPermission(currentActor.role, "reset_demo_data")) {
          return {
            ok: false,
            status: 403,
            error: "Hanya Kepala Admin yang berwenang mereset database demo.",
          };
        }
        const seedSnap = buildInitialSeedSnapshot();
        const resetAudit = appendAuditInSnapshot(
          seedSnap,
          currentActor,
          "RESET_SYSTEM_SEED",
          "system_store",
          {},
          { resetAt: formatDateTimeNow(), totalUsers: seedSnap.users.length }
        );
        const nextSnap: LMSStoreSnapshot = { ...seedSnap, auditLogs: resetAudit };
        writeSnapshotIntoDb(db, nextSnap);
        commitSnapshotCache(db, nextSnap);
        db.prepare(
          "INSERT OR REPLACE INTO system_meta (meta_key, meta_value, updated_at) VALUES (?, ?, ?)"
        ).run("cert_serial_seq", "10", formatDateTimeNow());
        serverCache.invalidatePrefix("cert:");
        serverCache.invalidatePrefix("analytics:");

        const freshActor =
          nextSnap.users.find((u) => u.id === currentActor.id) || currentActor;
        return {
          ok: true,
          status: 200,
          data: { reset: true },
          user: stripUserSecrets(freshActor),
          snapshot: buildScopedSnapshotForSession(nextSnap, freshActor),
        };
      }

      let outcome: ServerActionOutcome | null =
        handleCurriculumAndMasterAction({
          action,
          payload,
          snap,
          actor: currentActor,
          passwordHashes,
          allocateCertSeq,
        });

      if (!outcome) {
        outcome = handleOperationsAction({
          action,
          payload,
          snap,
          actor: currentActor,
          allocateCertSeq,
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
      writeSnapshotIntoDb(db, finalSnap, outcome.passwordHashes, snap);
      commitSnapshotCache(db, finalSnap);
      serverCache.invalidatePrefix("cert:");
      serverCache.invalidatePrefix("analytics:");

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
      error: "Terjadi kesalahan internal saat memproses transaksi ke database.",
    };
  }
}

/**
 * Verifies whether an authenticated user is authorized to read or preview
 * a specific uploaded filename (prevents trainee IDOR across drafts or peers).
 */
export function canActorAccessUploadedFile(
  actor: UserAccount,
  safeFilename: string,
  uploadedBy?: string | number
): boolean {
  if (actor.role !== "trainee") return true;
  if (uploadedBy !== undefined && String(uploadedBy) === String(actor.id)) {
    return true;
  }

  const state = getScopedStateForUser(actor).snapshot;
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
