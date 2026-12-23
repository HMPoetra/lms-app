import crypto from "node:crypto";
import {
  decryptSensitiveField,
  encryptSensitiveField,
  maskNik,
} from "./server-crypto";
import { hashSessionTokenForRevocation, MAX_SESSION_TTL_SECONDS } from "./server-security";
import { isMissingSchemaError } from "./server-enhancement-store";
import {
  supabaseDelete,
  supabaseInsert,
  supabaseSelectAll,
  supabaseSelectSingle,
  supabaseUpdate,
  supabaseUpsert,
} from "./supabase-admin";
import type {
  AccountOnboardingStatus,
  LearningAssignmentRecord,
  MaterialProgressLogItem,
  ProfileCompletionStatus,
} from "./lms-types";
import { formatDateTimeNow } from "./lms-engine";

const META_SESSION_PREFIX = "lms_sess_v2_";
const META_SESSION_INVALIDATED_PREFIX = "lms_sess_inv_v1_";
const META_EMAIL_VERIF_PREFIX = "lms_email_verif_v1_";
const META_USER_SEC_PREFIX = "lms_user_sec_v1_";
const META_LEARNING_ASSIGNMENTS_KEY = "lms_learning_assignments_v1";

export interface StoredUserSessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  issuedAt: number;
  issuedAtMs?: number;
  expiresAt: number;
  ipHash: string;
  userAgentHash: string;
  rememberIdentifier: boolean;
  revokedAt?: number;
  revokeReason?: string;
}

export interface UserSecurityMetaOverlay {
  userId: string;
  username?: string;
  accountStatus?: AccountOnboardingStatus;
  profileStatus?: ProfileCompletionStatus;
  nikEncrypted?: string;
  nikHmac?: string;
  nikMasked?: string;
  emailEncrypted?: string;
  phoneEncrypted?: string;
  piiKeyVersion?: string;
  emailVerifiedAt?: string;
  profileCompletedAt?: string;
  googleSub?: string;
  googleEmail?: string;
  googleConnectedAt?: string;
  hasLocalPassword?: boolean;
  pdpConsentAt?: string;
  pdpConsentVersion?: string;
  dataRetentionUntil?: string;
  anonymizedAt?: string;
  failedLoginAttempts?: number;
  lockedUntil?: string;
  lastLoginAt?: string;
}

const gSec = globalThis as typeof globalThis & {
  __mvSessionCache?: Map<string, StoredUserSessionRecord>;
  __mvSessionInvalidatedCache?: Map<
    string,
    { invalidatedBeforeMs: number; exceptSessionId?: string | null; reason?: string }
  >;
  __mvEmailVerifCache?: Map<
    string,
    { userId: string; email: string; codeHash: string; expiresAt: number; usedAt?: number }
  >;
};

function getMemSessionMap() {
  if (!gSec.__mvSessionCache) gSec.__mvSessionCache = new Map();
  return gSec.__mvSessionCache;
}

function getMemInvalidatedMap() {
  if (!gSec.__mvSessionInvalidatedCache) gSec.__mvSessionInvalidatedCache = new Map();
  return gSec.__mvSessionInvalidatedCache;
}

function getMemEmailVerifMap() {
  if (!gSec.__mvEmailVerifCache) gSec.__mvEmailVerifCache = new Map();
  return gSec.__mvEmailVerifCache;
}

export async function createUserSessionInDb(params: {
  sessionId: string;
  userId: string;
  token: string;
  issuedAtSec: number;
  expiresAtSec: number;
  ipHash: string;
  userAgentHash: string;
  rememberIdentifier: boolean;
  issuedAtMs?: number;
}): Promise<void> {
  const tokenHash = hashSessionTokenForRevocation(params.token);
  const clampedExp = Math.min(
    params.expiresAtSec,
    params.issuedAtSec + MAX_SESSION_TTL_SECONDS
  );
  const record: StoredUserSessionRecord = {
    id: params.sessionId,
    userId: params.userId,
    tokenHash,
    issuedAt: params.issuedAtSec,
    issuedAtMs: params.issuedAtMs ?? Date.now(),
    expiresAt: clampedExp,
    ipHash: params.ipHash,
    userAgentHash: params.userAgentHash,
    rememberIdentifier: params.rememberIdentifier,
  };
  getMemSessionMap().set(params.sessionId, record);

  const nowStr = formatDateTimeNow();
  try {
    await supabaseUpsert(
      "user_sessions",
      [
        {
          id: record.id,
          user_id: record.userId,
          token_hash: record.tokenHash,
          issued_at: record.issuedAt,
          expires_at: record.expiresAt,
          ip_hash: record.ipHash,
          user_agent_hash: record.userAgentHash,
          remember_identifier: record.rememberIdentifier ? 1 : 0,
          revoked_at: null,
          revoke_reason: null,
          created_at: nowStr,
        },
      ],
      "id"
    );
    // Clean up expired sessions best-effort
    const cutoff = Math.floor(Date.now() / 1000) - 3600;
    await supabaseDelete("user_sessions", [["expires_at", `lt.${cutoff}`]]).catch(
      () => undefined
    );
  } catch (err) {
    if (!isMissingSchemaError(err)) {
      console.warn("[USER_SESSION_CREATE_WARN]", err);
      return;
    }
    await supabaseUpsert(
      "system_meta",
      [
        {
          meta_key: `${META_SESSION_PREFIX}${record.id}`,
          meta_value: JSON.stringify(record),
          updated_at: nowStr,
        },
      ],
      "meta_key"
    ).catch(() => undefined);
  }
}

async function readUserSessionInvalidationWatermark(
  userId: string
): Promise<{ invalidatedBeforeMs: number; exceptSessionId?: string | null; reason?: string } | null> {
  const memInv = getMemInvalidatedMap().get(userId);
  try {
    const metaRow = await supabaseSelectSingle<{ meta_value: string }>(
      "system_meta",
      {
        select: "meta_value",
        filters: [["meta_key", `eq.${META_SESSION_INVALIDATED_PREFIX}${userId}`]],
      }
    );
    if (metaRow?.meta_value) {
      const parsed = JSON.parse(metaRow.meta_value) as {
        invalidatedBeforeMs?: number;
        exceptSessionId?: string | null;
        reason?: string;
      };
      if (typeof parsed.invalidatedBeforeMs === "number") {
        const merged =
          memInv && memInv.invalidatedBeforeMs > parsed.invalidatedBeforeMs
            ? memInv
            : {
                invalidatedBeforeMs: parsed.invalidatedBeforeMs,
                exceptSessionId: parsed.exceptSessionId ?? null,
                reason: parsed.reason,
              };
        getMemInvalidatedMap().set(userId, merged);
        return merged;
      }
    }
  } catch {
    // Ignore transient read error; fallback cleanly to in-memory watermark if present
  }
  return memInv || null;
}

export async function validateUserSessionInDb(params: {
  sessionId?: string;
  userId: string;
  token: string;
  userAgentHash?: string;
  issuedAtSec?: number;
  issuedAtMs?: number;
}): Promise<{ ok: boolean; reason?: string }> {
  const { sessionId, userId, token, userAgentHash, issuedAtSec, issuedAtMs } = params;
  const nowSec = Math.floor(Date.now() / 1000);
  const tokenHash = hashSessionTokenForRevocation(token);
  const tokenIssuedMs =
    typeof issuedAtMs === "number" && issuedAtMs > 0
      ? issuedAtMs
      : typeof issuedAtSec === "number" && issuedAtSec > 0
        ? issuedAtSec * 1000
        : 0;

  const invWatermark = await readUserSessionInvalidationWatermark(userId);
  if (
    invWatermark &&
    sessionId !== invWatermark.exceptSessionId &&
    tokenIssuedMs > 0 &&
    tokenIssuedMs <= invWatermark.invalidatedBeforeMs
  ) {
    return { ok: false, reason: invWatermark.reason || "session_revoked" };
  }

  if (!sessionId) {
    return { ok: true };
  }

  const mem = getMemSessionMap().get(sessionId);
  if (mem) {
    if (mem.revokedAt) return { ok: false, reason: "session_revoked" };
    if (mem.userId !== userId || mem.tokenHash !== tokenHash) {
      return { ok: false, reason: "session_mismatch" };
    }
    if (mem.expiresAt <= nowSec || mem.expiresAt - mem.issuedAt > MAX_SESSION_TTL_SECONDS) {
      return { ok: false, reason: "session_expired" };
    }
    if (
      mem.userAgentHash &&
      userAgentHash &&
      mem.userAgentHash !== userAgentHash
    ) {
      return { ok: false, reason: "session_ua_mismatch" };
    }
    return { ok: true };
  }

  try {
    const row = await supabaseSelectSingle<Record<string, unknown>>(
      "user_sessions",
      {
        filters: [["id", `eq.${sessionId}`]],
      }
    );
    if (!row) {
      // Check fallback system_meta before failing
      const metaRow = await supabaseSelectSingle<{ meta_value: string }>(
        "system_meta",
        {
          select: "meta_value",
          filters: [["meta_key", `eq.${META_SESSION_PREFIX}${sessionId}`]],
        }
      ).catch(() => null);
      if (!metaRow?.meta_value) {
        return { ok: true };
      }
      const parsed = JSON.parse(metaRow.meta_value) as StoredUserSessionRecord;
      getMemSessionMap().set(sessionId, parsed);
      return validateUserSessionInDb(params);
    }

    const mapped: StoredUserSessionRecord = {
      id: String(row.id),
      userId: String(row.user_id),
      tokenHash: String(row.token_hash),
      issuedAt: Number(row.issued_at),
      expiresAt: Number(row.expires_at),
      ipHash: String(row.ip_hash || ""),
      userAgentHash: String(row.user_agent_hash || ""),
      rememberIdentifier: Number(row.remember_identifier) === 1,
      revokedAt:
        row.revoked_at !== null && row.revoked_at !== undefined
          ? Number(row.revoked_at)
          : undefined,
      revokeReason: row.revoke_reason ? String(row.revoke_reason) : undefined,
    };
    getMemSessionMap().set(sessionId, mapped);
    if (mapped.revokedAt) return { ok: false, reason: "session_revoked" };
    if (mapped.userId !== userId || mapped.tokenHash !== tokenHash) {
      return { ok: false, reason: "session_mismatch" };
    }
    if (
      mapped.expiresAt <= nowSec ||
      mapped.expiresAt - mapped.issuedAt > MAX_SESSION_TTL_SECONDS
    ) {
      return { ok: false, reason: "session_expired" };
    }
    if (
      mapped.userAgentHash &&
      userAgentHash &&
      mapped.userAgentHash !== userAgentHash
    ) {
      return { ok: false, reason: "session_ua_mismatch" };
    }
    return { ok: true };
  } catch (err) {
    if (!isMissingSchemaError(err)) {
      return { ok: true };
    }
    const metaRow = await supabaseSelectSingle<{ meta_value: string }>(
      "system_meta",
      {
        select: "meta_value",
        filters: [["meta_key", `eq.${META_SESSION_PREFIX}${sessionId}`]],
      }
    ).catch(() => null);
    if (!metaRow?.meta_value) return { ok: true };
    const parsed = JSON.parse(metaRow.meta_value) as StoredUserSessionRecord;
    getMemSessionMap().set(sessionId, parsed);
    if (parsed.revokedAt) return { ok: false, reason: "session_revoked" };
    if (parsed.expiresAt <= nowSec || parsed.expiresAt - parsed.issuedAt > MAX_SESSION_TTL_SECONDS) {
      return { ok: false, reason: "session_expired" };
    }
    if (
      parsed.userAgentHash &&
      userAgentHash &&
      parsed.userAgentHash !== userAgentHash
    ) {
      return { ok: false, reason: "session_ua_mismatch" };
    }
    return { ok: true };
  }
}

export async function revokeUserSessionInDb(params: {
  sessionId?: string;
  reason?: string;
}): Promise<void> {
  if (!params.sessionId) return;
  const nowSec = Math.floor(Date.now() / 1000);
  const existing = getMemSessionMap().get(params.sessionId);
  if (existing) {
    getMemSessionMap().set(params.sessionId, {
      ...existing,
      revokedAt: nowSec,
      revokeReason: params.reason || "manual_logout",
    });
  }

  try {
    await supabaseUpdate(
      "user_sessions",
      [["id", `eq.${params.sessionId}`]],
      {
        revoked_at: nowSec,
        revoke_reason: params.reason || "manual_logout",
      }
    );
  } catch (err) {
    if (!isMissingSchemaError(err)) return;
    if (existing) {
      await supabaseUpsert(
        "system_meta",
        [
          {
            meta_key: `${META_SESSION_PREFIX}${params.sessionId}`,
            meta_value: JSON.stringify({
              ...existing,
              revokedAt: nowSec,
              revokeReason: params.reason || "manual_logout",
            }),
            updated_at: formatDateTimeNow(),
          },
        ],
        "meta_key"
      ).catch(() => undefined);
    }
  }
}

export async function revokeAllUserSessionsInDb(
  userId: string,
  reason = "security_reset",
  options?: { exceptSessionId?: string; invalidatedBeforeMs?: number }
): Promise<void> {
  const nowMs = options?.invalidatedBeforeMs ?? Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const exceptSessionId = options?.exceptSessionId || null;

  for (const [sid, rec] of getMemSessionMap().entries()) {
    if (rec.userId === userId && !rec.revokedAt && sid !== exceptSessionId) {
      getMemSessionMap().set(sid, { ...rec, revokedAt: nowSec, revokeReason: reason });
    }
  }

  getMemInvalidatedMap().set(userId, {
    invalidatedBeforeMs: nowMs,
    exceptSessionId,
    reason,
  });

  const dbFilters: Array<[string, string]> = [
    ["user_id", `eq.${userId}`],
    ["revoked_at", "is.null"],
  ];
  if (exceptSessionId) {
    dbFilters.push(["id", `neq.${exceptSessionId}`]);
  }

  await Promise.all([
    supabaseUpdate(
      "user_sessions",
      dbFilters,
      { revoked_at: nowSec, revoke_reason: reason }
    ).catch(() => undefined),
    supabaseUpsert(
      "system_meta",
      [
        {
          meta_key: `${META_SESSION_INVALIDATED_PREFIX}${userId}`,
          meta_value: JSON.stringify({
            invalidatedBeforeMs: nowMs,
            exceptSessionId,
            reason,
          }),
          updated_at: formatDateTimeNow(),
        },
      ],
      "meta_key"
    ).catch(() => undefined),
  ]);
}

export async function readAllUserSecurityOverlaysFromMeta(): Promise<
  Map<string, UserSecurityMetaOverlay>
> {
  const rows = await supabaseSelectAll<{ meta_key: string; meta_value: string }>(
    "system_meta",
    {
      select: "meta_key,meta_value",
      filters: [["meta_key", `like.${META_USER_SEC_PREFIX}%`]],
    }
  ).catch(() => []);

  const map = new Map<string, UserSecurityMetaOverlay>();
  for (const r of rows) {
    const uid = String(r.meta_key || "").replace(META_USER_SEC_PREFIX, "");
    if (!uid || !r.meta_value) continue;
    try {
      const parsed = JSON.parse(r.meta_value) as UserSecurityMetaOverlay;
      map.set(uid, { ...parsed, userId: uid });
    } catch {
      // ignore malformed
    }
  }
  return map;
}

export async function readUserSecurityOverlay(
  userId: string
): Promise<UserSecurityMetaOverlay | null> {
  const row = await supabaseSelectSingle<{ meta_value: string }>("system_meta", {
    select: "meta_value",
    filters: [["meta_key", `eq.${META_USER_SEC_PREFIX}${userId}`]],
  }).catch(() => null);
  if (!row?.meta_value) return null;
  try {
    return JSON.parse(row.meta_value) as UserSecurityMetaOverlay;
  } catch {
    return null;
  }
}

export async function upsertUserSecurityOverlay(
  userId: string,
  patch: Partial<UserSecurityMetaOverlay>
): Promise<UserSecurityMetaOverlay> {
  const current = (await readUserSecurityOverlay(userId)) || { userId };
  const merged: UserSecurityMetaOverlay = {
    ...current,
    ...patch,
    userId,
  };
  await supabaseUpsert(
    "system_meta",
    [
      {
        meta_key: `${META_USER_SEC_PREFIX}${userId}`,
        meta_value: JSON.stringify(merged),
        updated_at: formatDateTimeNow(),
      },
    ],
    "meta_key"
  );
  return merged;
}

export async function checkNikDuplicateByHmac(
  hmacCandidates: string[],
  excludeUserId?: string
): Promise<boolean> {
  const clean = Array.from(new Set(hmacCandidates.filter(Boolean)));
  if (clean.length === 0) return false;

  try {
    const rows = await supabaseSelectAll<{ id: string; nik_hmac: string }>(
      "users",
      {
        select: "id,nik_hmac",
        filters: [["nik_hmac", "not.is.null"]],
      }
    );
    if (
      rows.some(
        (r) =>
          String(r.id) !== String(excludeUserId || "") &&
          clean.includes(String(r.nik_hmac || ""))
      )
    ) {
      return true;
    }
  } catch (err) {
    if (!isMissingSchemaError(err)) throw err;
  }

  const overlays = await readAllUserSecurityOverlaysFromMeta();
  for (const [uid, ov] of overlays.entries()) {
    if (uid !== excludeUserId && ov.nikHmac && clean.includes(ov.nikHmac)) {
      return true;
    }
  }
  return false;
}

export async function saveUserEncryptedPiiAndOnboarding(params: {
  userId: string;
  username?: string;
  rawNik?: string;
  nikHmac?: string;
  email: string;
  phoneNumber: string;
  accountStatus: AccountOnboardingStatus;
  profileStatus?: ProfileCompletionStatus;
  emailVerifiedAt?: string;
  profileCompletedAt?: string;
  pdpConsentAt?: string;
  pdpConsentVersion?: string;
  dataRetentionUntil?: string;
}): Promise<{ nikMasked?: string; keyVersion?: string }> {
  const encNik = params.rawNik
    ? encryptSensitiveField(params.rawNik, `nik:${params.userId}`)
    : null;
  const encEmail = params.email
    ? encryptSensitiveField(params.email, `email:${params.userId}`)
    : null;
  const encPhone = params.phoneNumber
    ? encryptSensitiveField(params.phoneNumber, `phone:${params.userId}`)
    : null;
  const maskedNik = params.rawNik ? maskNik(params.rawNik) : undefined;
  const keyVersion = encNik?.keyVersion || encEmail?.keyVersion || encPhone?.keyVersion;

  const overlayPatch: Partial<UserSecurityMetaOverlay> = {
    ...(params.username ? { username: params.username } : {}),
    accountStatus: params.accountStatus,
    ...(params.profileStatus ? { profileStatus: params.profileStatus } : {}),
    ...(encNik ? { nikEncrypted: encNik.ciphertext } : {}),
    ...(params.nikHmac ? { nikHmac: params.nikHmac } : {}),
    ...(maskedNik ? { nikMasked: maskedNik } : {}),
    ...(encEmail ? { emailEncrypted: encEmail.ciphertext } : {}),
    ...(encPhone ? { phoneEncrypted: encPhone.ciphertext } : {}),
    ...(keyVersion ? { piiKeyVersion: keyVersion } : {}),
    ...(params.emailVerifiedAt ? { emailVerifiedAt: params.emailVerifiedAt } : {}),
    ...(params.profileCompletedAt ? { profileCompletedAt: params.profileCompletedAt } : {}),
    ...(params.pdpConsentAt ? { pdpConsentAt: params.pdpConsentAt } : {}),
    ...(params.pdpConsentVersion ? { pdpConsentVersion: params.pdpConsentVersion } : {}),
    ...(params.dataRetentionUntil ? { dataRetentionUntil: params.dataRetentionUntil } : {}),
  };

  await upsertUserSecurityOverlay(params.userId, overlayPatch);

  const dbPayload: Record<string, unknown> = {
    account_status: params.accountStatus,
  };
  if (params.profileStatus) dbPayload.profile_status = params.profileStatus;
  if (params.username) dbPayload.username = params.username;
  if (encNik) dbPayload.nik_encrypted = encNik.ciphertext;
  if (params.nikHmac) dbPayload.nik_hmac = params.nikHmac;
  if (maskedNik) dbPayload.nik_masked = maskedNik;
  if (encEmail) dbPayload.email_encrypted = encEmail.ciphertext;
  if (encPhone) dbPayload.phone_encrypted = encPhone.ciphertext;
  if (keyVersion) dbPayload.pii_key_version = keyVersion;
  if (params.emailVerifiedAt) dbPayload.email_verified_at = params.emailVerifiedAt;
  if (params.profileCompletedAt) dbPayload.profile_completed_at = params.profileCompletedAt;
  if (params.pdpConsentAt) dbPayload.pdp_consent_at = params.pdpConsentAt;
  if (params.pdpConsentVersion) dbPayload.pdp_consent_version = params.pdpConsentVersion;
  if (params.dataRetentionUntil) dbPayload.data_retention_until = params.dataRetentionUntil;

  await supabaseUpdate("users", [["id", `eq.${params.userId}`]], dbPayload).catch(
    async (err) => {
      if (!isMissingSchemaError(err)) throw err;
    }
  );

  return { nikMasked: maskedNik, keyVersion };
}

export async function readDecryptedUserNikForAuthorizedInspector(
  userId: string
): Promise<{ nik: string | null; nikMasked: string | null; keyVersion?: string }> {
  try {
    const r = await supabaseSelectSingle<Record<string, unknown>>("users", {
      select: "id,nik_encrypted,nik_masked,pii_key_version",
      filters: [["id", `eq.${userId}`]],
    });
    if (r?.nik_encrypted) {
      const plain = decryptSensitiveField(String(r.nik_encrypted), `nik:${userId}`);
      return {
        nik: plain,
        nikMasked: r.nik_masked ? String(r.nik_masked) : plain ? maskNik(plain) : null,
        keyVersion: r.pii_key_version ? String(r.pii_key_version) : undefined,
      };
    }
  } catch (err) {
    if (!isMissingSchemaError(err)) throw err;
  }

  const ov = await readUserSecurityOverlay(userId);
  if (ov?.nikEncrypted) {
    const plain = decryptSensitiveField(ov.nikEncrypted, `nik:${userId}`);
    return {
      nik: plain,
      nikMasked: ov.nikMasked || (plain ? maskNik(plain) : null),
      keyVersion: ov.piiKeyVersion,
    };
  }
  return { nik: null, nikMasked: ov?.nikMasked || null };
}

export async function findUserIdByGoogleSub(
  googleSub: string
): Promise<string | null> {
  const cleanSub = googleSub.trim();
  if (!cleanSub) return null;
  try {
    const row = await supabaseSelectSingle<{ id: string }>("users", {
      select: "id",
      filters: [["google_sub", `eq.${cleanSub}`]],
    });
    if (row?.id) return String(row.id);
  } catch (err) {
    if (!isMissingSchemaError(err)) throw err;
  }

  const overlays = await readAllUserSecurityOverlaysFromMeta();
  for (const [uid, ov] of overlays.entries()) {
    if (ov.googleSub === cleanSub) return uid;
  }
  return null;
}

export async function linkGoogleIdentityToUserInDb(params: {
  userId: string;
  googleSub: string;
  googleEmail: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const existingOwner = await findUserIdByGoogleSub(params.googleSub);
  if (existingOwner && existingOwner !== params.userId) {
    return {
      ok: false,
      error:
        "Akun Google ini sudah terhubung ke akun LMS lain. Satu identitas Google hanya boleh terhubung ke satu akun LMS.",
    };
  }

  const nowStr = formatDateTimeNow();
  await upsertUserSecurityOverlay(params.userId, {
    googleSub: params.googleSub,
    googleEmail: params.googleEmail.toLowerCase(),
    googleConnectedAt: nowStr,
  });

  await supabaseUpdate(
    "users",
    [["id", `eq.${params.userId}`]],
    {
      google_sub: params.googleSub,
      google_email: params.googleEmail.toLowerCase(),
      google_connected_at: nowStr,
    }
  ).catch((err) => {
    if (!isMissingSchemaError(err)) throw err;
  });

  return { ok: true };
}

export async function unlinkGoogleIdentityFromUserInDb(
  userId: string
): Promise<void> {
  await upsertUserSecurityOverlay(userId, {
    googleSub: undefined,
    googleEmail: undefined,
    googleConnectedAt: undefined,
  });

  await supabaseUpdate(
    "users",
    [["id", `eq.${userId}`]],
    {
      google_sub: null,
      google_email: null,
      google_connected_at: null,
    }
  ).catch((err) => {
    if (!isMissingSchemaError(err)) throw err;
  });
}

export async function updateUserPasswordHashDirectInDb(
  userId: string,
  newHash: string
): Promise<void> {
  await upsertUserSecurityOverlay(userId, { hasLocalPassword: true });
  await supabaseUpdate(
    "users",
    [["id", `eq.${userId}`]],
    {
      password_hash: newHash,
      has_local_password: 1,
    }
  ).catch(async (err) => {
    if (!isMissingSchemaError(err)) throw err;
    await supabaseUpdate("users", [["id", `eq.${userId}`]], {
      password_hash: newHash,
    });
  });
}

export async function saveEmailVerificationCodeInDb(params: {
  userId: string;
  email: string;
  rawCode: string;
  purpose?: string;
  ttlSeconds?: number;
}): Promise<void> {
  const id = `ev-${params.userId}-${params.purpose || "profile_verification"}`;
  const codeHash = crypto
    .createHash("sha256")
    .update(`${params.email.toLowerCase()}:${params.rawCode}`)
    .digest("hex");
  const expiresAt = Math.floor(Date.now() / 1000) + (params.ttlSeconds || 600);
  const nowStr = formatDateTimeNow();

  getMemEmailVerifMap().set(id, {
    userId: params.userId,
    email: params.email.toLowerCase(),
    codeHash,
    expiresAt,
  });

  try {
    await supabaseUpsert(
      "email_verification_tokens",
      [
        {
          id,
          user_id: params.userId,
          email: params.email.toLowerCase(),
          code_hash: codeHash,
          purpose: params.purpose || "profile_verification",
          expires_at: expiresAt,
          used_at: null,
          created_at: nowStr,
        },
      ],
      "id"
    );
  } catch (err) {
    if (!isMissingSchemaError(err)) return;
    await supabaseUpsert(
      "system_meta",
      [
        {
          meta_key: `${META_EMAIL_VERIF_PREFIX}${id}`,
          meta_value: JSON.stringify({
            userId: params.userId,
            email: params.email.toLowerCase(),
            codeHash,
            expiresAt,
          }),
          updated_at: nowStr,
        },
      ],
      "meta_key"
    ).catch(() => undefined);
  }
}

export async function consumeEmailVerificationCodeInDb(params: {
  userId: string;
  email: string;
  rawCode: string;
  purpose?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const id = `ev-${params.userId}-${params.purpose || "profile_verification"}`;
  const expectedHash = crypto
    .createHash("sha256")
    .update(`${params.email.toLowerCase()}:${params.rawCode.trim()}`)
    .digest("hex");
  const nowSec = Math.floor(Date.now() / 1000);

  let record = getMemEmailVerifMap().get(id) || null;
  if (!record) {
    try {
      const row = await supabaseSelectSingle<Record<string, unknown>>(
        "email_verification_tokens",
        { filters: [["id", `eq.${id}`]] }
      );
      if (row) {
        record = {
          userId: String(row.user_id),
          email: String(row.email).toLowerCase(),
          codeHash: String(row.code_hash),
          expiresAt: Number(row.expires_at),
          usedAt: row.used_at ? Number(row.used_at) : undefined,
        };
      }
    } catch (err) {
      if (isMissingSchemaError(err)) {
        const meta = await supabaseSelectSingle<{ meta_value: string }>(
          "system_meta",
          {
            select: "meta_value",
            filters: [["meta_key", `eq.${META_EMAIL_VERIF_PREFIX}${id}`]],
          }
        ).catch(() => null);
        if (meta?.meta_value) {
          record = JSON.parse(meta.meta_value);
        }
      }
    }
  }

  if (!record) {
    return {
      ok: false,
      error: "Belum ada kode verifikasi email aktif. Tekan Kirim Kode terlebih dahulu.",
    };
  }
  if (record.usedAt) {
    return { ok: false, error: "Kode verifikasi sudah digunakan. Minta kode baru." };
  }
  if (record.expiresAt < nowSec) {
    return { ok: false, error: "Kode verifikasi email telah kedaluwarsa. Minta kode baru." };
  }
  if (record.email !== params.email.toLowerCase()) {
    return { ok: false, error: "Email tidak cocok dengan permintaan kode verifikasi." };
  }
  const a = Buffer.from(record.codeHash, "hex");
  const b = Buffer.from(expectedHash, "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, error: "Kode verifikasi email salah." };
  }

  getMemEmailVerifMap().set(id, { ...record, usedAt: nowSec });
  await supabaseUpdate(
    "email_verification_tokens",
    [["id", `eq.${id}`]],
    { used_at: nowSec }
  ).catch(() => undefined);

  return { ok: true };
}

export async function listLearningAssignmentsFromStore(): Promise<
  LearningAssignmentRecord[]
> {
  try {
    const rows = await supabaseSelectAll<Record<string, unknown>>(
      "learning_assignments",
      { order: "user_id.asc,sequence_order.asc" }
    );
    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      moduleId: Number(r.module_id),
      enrollmentId:
        r.enrollment_id !== null && r.enrollment_id !== undefined
          ? Number(r.enrollment_id)
          : undefined,
      sequenceOrder: Number(r.sequence_order || 1),
      startDate: r.start_date ? String(r.start_date) : undefined,
      dueDate: r.due_date ? String(r.due_date) : undefined,
      assignedTrainerId: r.assigned_trainer_id
        ? String(r.assigned_trainer_id)
        : undefined,
      priority:
        (r.priority as LearningAssignmentRecord["priority"]) || "Normal",
      notes: r.notes ? String(r.notes) : undefined,
      assignmentMode:
        (r.assignment_mode as LearningAssignmentRecord["assignmentMode"]) ||
        "initial_onboarding",
      assignedBy: String(r.assigned_by || ""),
      assignedAt: String(r.assigned_at || ""),
    }));
  } catch (err) {
    if (!isMissingSchemaError(err)) throw err;
    const row = await supabaseSelectSingle<{ meta_value: string }>(
      "system_meta",
      {
        select: "meta_value",
        filters: [["meta_key", `eq.${META_LEARNING_ASSIGNMENTS_KEY}`]],
      }
    ).catch(() => null);
    if (!row?.meta_value) return [];
    try {
      const parsed = JSON.parse(row.meta_value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
}

export async function upsertLearningAssignmentsInStore(
  records: LearningAssignmentRecord[]
): Promise<void> {
  if (records.length === 0) return;
  try {
    await supabaseUpsert(
      "learning_assignments",
      records.map((rec) => ({
        id: rec.id,
        user_id: rec.userId,
        module_id: rec.moduleId,
        enrollment_id: rec.enrollmentId ?? null,
        sequence_order: rec.sequenceOrder,
        start_date: rec.startDate ?? null,
        due_date: rec.dueDate ?? null,
        assigned_trainer_id: rec.assignedTrainerId ?? null,
        priority: rec.priority || "Normal",
        notes: rec.notes ?? null,
        assignment_mode: rec.assignmentMode || "initial_onboarding",
        assigned_by: rec.assignedBy,
        assigned_at: rec.assignedAt,
      })),
      "id"
    );
  } catch (err) {
    if (!isMissingSchemaError(err)) throw err;
    const existing = await listLearningAssignmentsFromStore();
    const map = new Map(existing.map((x) => [`${x.userId}::${x.moduleId}`, x]));
    for (const r of records) {
      map.set(`${r.userId}::${r.moduleId}`, r);
    }
    await supabaseUpsert(
      "system_meta",
      [
        {
          meta_key: META_LEARNING_ASSIGNMENTS_KEY,
          meta_value: JSON.stringify(Array.from(map.values())),
          updated_at: formatDateTimeNow(),
        },
      ],
      "meta_key"
    );
  }
}

export async function recordUserLastLoginInDb(
  userId: string,
  nowStr = formatDateTimeNow()
): Promise<void> {
  const cleanId = userId.trim();
  if (!cleanId) return;
  await Promise.all([
    upsertUserSecurityOverlay(cleanId, { lastLoginAt: nowStr }).catch(() => undefined),
    supabaseUpdate("users", [["id", `eq.${cleanId}`]], { last_login_at: nowStr }).catch(
      async (err) => {
        if (!isMissingSchemaError(err)) {
          console.warn("[USER_LAST_LOGIN_WARN]", err);
        }
      }
    ),
  ]);
}

export async function listMaterialProgressLogsFromStore(): Promise<
  MaterialProgressLogItem[]
> {
  try {
    const rows = await supabaseSelectAll<Record<string, unknown>>(
      "material_progress_logs",
      { order: "id.desc" }
    );
    return rows.slice(0, 2000).map((r) => ({
      id: Number(r.id),
      enrollmentId: Number(r.enrollment_id),
      userId: String(r.user_id),
      moduleId: Number(r.module_id),
      materialId: Number(r.material_id),
      eventType: r.event_type as MaterialProgressLogItem["eventType"],
      watchedSeconds: Number(r.watched_seconds || 0),
      progressPercent: Number(r.progress_percent || 0),
      detail: r.detail ? String(r.detail) : undefined,
      createdAt: String(r.created_at),
    }));
  } catch (err) {
    if (!isMissingSchemaError(err)) throw err;
    return [];
  }
}

export async function appendMaterialProgressLogInStore(
  item: Omit<MaterialProgressLogItem, "id">
): Promise<void> {
  try {
    await supabaseInsert(
      "material_progress_logs",
      [
        {
          enrollment_id: item.enrollmentId,
          user_id: item.userId,
          module_id: item.moduleId,
          material_id: item.materialId,
          event_type: item.eventType,
          watched_seconds: Math.max(0, Math.round(item.watchedSeconds || 0)),
          progress_percent: Math.min(100, Math.max(0, Math.round(item.progressPercent || 0))),
          detail: item.detail ?? null,
          created_at: item.createdAt,
        },
      ],
      { returnRepresentation: false }
    );
  } catch (err) {
    if (!isMissingSchemaError(err)) {
      console.warn("[MAT_PROGRESS_LOG_WARN]", err);
    }
  }
}
