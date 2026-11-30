import { LMSStoreSnapshot, UserAccount } from "./lms-types";
import { buildInitialSeedSnapshot } from "./lms-seed";
import { hasPermission } from "./lms-rbac";
import { formatDateTimeNow } from "./lms-engine";
import {
  getDbUserWithHashByEmail,
  getDbUserWithHashById,
  getPasswordHashMapFromDb,
  getServerDb,
  nextMonotonicCertSeq,
  readFullSnapshotFromDb,
  withDbTransaction,
  writeSnapshotIntoDb,
} from "./server-db";
import {
  serverCache,
  signSessionToken,
  verifyPasswordScrypt,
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

function getCookieFromHeader(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function resolveAuthenticatedUserFromRequest(
  request: Request
): UserAccount | null {
  const token = getCookieFromHeader(request.headers.get("cookie"), SESSION_COOKIE_NAME);
  if (!token) return null;
  const claims = verifySessionToken(token);
  if (!claims) return null;

  const dbUser = getDbUserWithHashById(claims.sub);
  if (!dbUser || !dbUser.isActive) return null;
  const { passwordHash: _ignored, ...safeUser } = dbUser;
  void _ignored;
  return safeUser;
}

export function authenticateUserCredentialsOnServer(params: {
  email: string;
  password: string;
  requestedRole?: string;
}): {
  ok: boolean;
  status: number;
  error?: string;
  user?: UserAccount;
  token?: string;
} {
  const dbUser = getDbUserWithHashByEmail(params.email);
  if (!dbUser) {
    return { ok: false, status: 401, error: "Email atau kata sandi salah." };
  }
  if (params.requestedRole && dbUser.role !== params.requestedRole) {
    return {
      ok: false,
      status: 401,
      error: "Kombinasi email, kata sandi, dan role akun tidak cocok.",
    };
  }
  if (!dbUser.isActive) {
    return {
      ok: false,
      status: 403,
      error: "Akun Anda dinonaktifkan. Hubungi Administrator Training Center.",
    };
  }
  if (!params.password || !verifyPasswordScrypt(params.password, dbUser.passwordHash)) {
    return { ok: false, status: 401, error: "Email atau kata sandi salah." };
  }

  const { passwordHash: _ignored, ...safeUser } = dbUser;
  void _ignored;
  const token = signSessionToken({
    sub: safeUser.id,
    role: safeUser.role,
    email: safeUser.email,
  });

  // Record audit login atomically
  try {
    withDbTransaction((db) => {
      const snap = readFullSnapshotFromDb(db);
      const hashes = getPasswordHashMapFromDb(db);
      const nextAudit = appendAuditInSnapshot(
        snap,
        safeUser,
        "LOGIN_SUCCESS",
        "auth_sessions",
        {},
        { userId: safeUser.id, role: safeUser.role, timestamp: formatDateTimeNow() },
        safeUser.id
      );
      writeSnapshotIntoDb(db, { ...snap, auditLogs: nextAudit }, hashes);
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

      const passwordHashes = getPasswordHashMapFromDb(db);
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
      const finalHashes = outcome.passwordHashes || passwordHashes;
      writeSnapshotIntoDb(db, finalSnap, finalHashes);
      serverCache.invalidatePrefix("cert:");
      serverCache.invalidatePrefix("analytics:");

      const refreshedActor =
        finalSnap.users.find((u) => u.id === currentActor.id) || currentActor;

      return {
        ok: true,
        status: 200,
        warnings: outcome.warnings,
        data: outcome.data,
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
