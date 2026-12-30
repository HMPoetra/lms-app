import crypto from "node:crypto";

/**
 * Authenticated AES-256-GCM field-level encryption + Keyed HMAC-SHA256 blind indexing
 * with versioned key rotation (`LMS_ENCRYPTION_KEYS` / `LMS_DATA_ENCRYPTION_KEY`)
 * and UU No. 27 Tahun 2022 (UU PDP) data minimization / masking helpers.
 */

const CIPHER_PREFIX = "enc:";
const ENVELOPE_AAD_BASE = "megavision-lms-pii-v1";

interface KeyringState {
  activeVersion: string;
  keys: Map<string, Buffer>;
  hmacKeys: Buffer[];
  configuredFromEnv: boolean;
}

function parseRawKeyMaterial(raw: string): Buffer | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, "hex");
  }
  try {
    const b64 = Buffer.from(trimmed, "base64");
    if (b64.length === 32) return b64;
  } catch {
    // fallback to SHA-256 KDF derivation below
  }
  if (trimmed.length >= 16) {
    return crypto.createHash("sha256").update(`mv-key:${trimmed}`).digest();
  }
  return null;
}

function loadEncryptionKeyring(): KeyringState {
  const keys = new Map<string, Buffer>();
  let configuredFromEnv = false;

  const multiRaw = (process.env.LMS_ENCRYPTION_KEYS || "").trim();
  if (multiRaw) {
    for (const part of multiRaw.split(",")) {
      const idx = part.indexOf(":");
      if (idx <= 0) continue;
      const ver = part.slice(0, idx).trim();
      const keyBuf = parseRawKeyMaterial(part.slice(idx + 1));
      if (ver && keyBuf) {
        keys.set(ver, keyBuf);
        configuredFromEnv = true;
      }
    }
  }

  const singleRaw = (process.env.LMS_DATA_ENCRYPTION_KEY || "").trim();
  const singleVer = (process.env.LMS_ENCRYPTION_KEY_VERSION || "v1").trim() || "v1";
  if (singleRaw) {
    const keyBuf = parseRawKeyMaterial(singleRaw);
    if (keyBuf && !keys.has(singleVer)) {
      keys.set(singleVer, keyBuf);
      configuredFromEnv = true;
    }
  }

  // Fallback derived key only from environment secrets when LMS_DATA_ENCRYPTION_KEY is not yet configured.
  // Never persists the encryption key inside Postgres.
  if (keys.size === 0) {
    const envSecret = (
      process.env.LMS_AUTH_SECRET ||
      process.env.SUPABASE_SECRET_KEY ||
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      ""
    ).trim();
    const material =
      envSecret.length >= 16
        ? envSecret
        : "megavision-lms-dev-ephemeral-encryption-seed-only";
    const derived = crypto
      .createHash("sha256")
      .update(`megavision-aes256gcm-fallback:${material}`)
      .digest();
    keys.set(singleVer, derived);
  }

  const activeVersion = keys.has(singleVer)
    ? singleVer
    : Array.from(keys.keys())[keys.size - 1];

  const hmacKeys: Buffer[] = [];
  const rawHmacList = (process.env.LMS_HMAC_SECRET || "").trim();
  if (rawHmacList) {
    for (const item of rawHmacList.split(",")) {
      const kb = parseRawKeyMaterial(item);
      if (kb) hmacKeys.push(kb);
    }
  }
  if (hmacKeys.length === 0) {
    const primary = keys.get(activeVersion)!;
    hmacKeys.push(
      crypto
        .createHmac("sha256", primary)
        .update("megavision-nik-blind-index-subkey-v1")
        .digest()
    );
  }

  return { activeVersion, keys, hmacKeys, configuredFromEnv };
}

export function encryptSensitiveField(
  plaintext: string | null | undefined,
  context = "default"
): { ciphertext: string; keyVersion: string } | null {
  const clean = typeof plaintext === "string" ? plaintext.trim() : "";
  if (!clean) return null;

  const { activeVersion, keys } = loadEncryptionKeyring();
  const key = keys.get(activeVersion);
  if (!key) {
    throw new Error("Kunci enkripsi aktif tidak ditemukan.");
  }

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(`${ENVELOPE_AAD_BASE}:${activeVersion}:${context}`, "utf8"));
  const encrypted = Buffer.concat([cipher.update(clean, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  const ciphertext = `${CIPHER_PREFIX}${activeVersion}:${iv.toString("base64url")}:${tag.toString("base64url")}:${encrypted.toString("base64url")}`;
  return { ciphertext, keyVersion: activeVersion };
}

export function decryptSensitiveField(
  ciphertext: string | null | undefined,
  context = "default"
): string | null {
  const clean = typeof ciphertext === "string" ? ciphertext.trim() : "";
  if (!clean || !clean.startsWith(CIPHER_PREFIX)) return null;

  const body = clean.slice(CIPHER_PREFIX.length);
  const parts = body.split(":");
  if (parts.length !== 4) return null;
  const [ver, ivB64, tagB64, dataB64] = parts;

  const { keys } = loadEncryptionKeyring();
  const key = keys.get(ver);
  if (!key) return null;

  try {
    const iv = Buffer.from(ivB64, "base64url");
    const tag = Buffer.from(tagB64, "base64url");
    const encrypted = Buffer.from(dataB64, "base64url");
    if (iv.length !== 12 || tag.length !== 16) return null;

    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(Buffer.from(`${ENVELOPE_AAD_BASE}:${ver}:${context}`, "utf8"));
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return plain.toString("utf8");
  } catch {
    return null;
  }
}

export function computeBlindHmac(
  value: string,
  purpose = "nik"
): string {
  const normalized = value.trim().toLowerCase();
  const { hmacKeys } = loadEncryptionKeyring();
  return crypto
    .createHmac("sha256", hmacKeys[0])
    .update(`${purpose}:${normalized}`)
    .digest("hex");
}

export function computeAllBlindHmacCandidates(
  value: string,
  purpose = "nik"
): string[] {
  const normalized = value.trim().toLowerCase();
  const { hmacKeys } = loadEncryptionKeyring();
  return Array.from(
    new Set(
      hmacKeys.map((k) =>
        crypto
          .createHmac("sha256", k)
          .update(`${purpose}:${normalized}`)
          .digest("hex")
      )
    )
  );
}

export function maskNik(rawNik: string | null | undefined): string {
  const digits = String(rawNik || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 5) {
    return `${digits.slice(0, 1)}***${digits.slice(-1)}`;
  }
  if (digits.length === 16) {
    return `${digits.slice(0, 4)}********${digits.slice(-4)}`;
  }
  return "****";
}

export function maskPhoneNumber(rawPhone: string | null | undefined): string {
  const clean = String(rawPhone || "").trim();
  if (!clean) return "";
  if (clean.length <= 6) return "***";
  return `${clean.slice(0, 4)}****${clean.slice(-3)}`;
}

export function maskEmailAddress(rawEmail: string | null | undefined): string {
  const clean = String(rawEmail || "").trim();
  const at = clean.indexOf("@");
  if (at <= 1) return clean;
  const local = clean.slice(0, at);
  const domain = clean.slice(at + 1);
  return `${local.slice(0, 2)}***@${domain}`;
}

export function hashOneWayIdentifier(value: string): string {
  if (!value) return "";
  return crypto.createHash("sha256").update(value).digest("hex").slice(0, 32);
}

/**
 * Redacts raw 16-digit NIK numbers, bearer tokens, and provider secret keys
 * before strings are stored in logs or sent to external monitoring endpoints.
 */
export function scrubSensitiveText(input: string): string {
  if (!input) return "";
  return input
    .replace(/\b\d{16}\b/g, (m) => maskNik(m))
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]")
    .replace(/\b(?:gsk_|re_|xkeysib-|sb_secret_|AIza)[A-Za-z0-9_-]{8,}\b/g, "[REDACTED_KEY]")
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{0,}/g, "[REDACTED_JWT]");
}

export function getEncryptionStatusMeta(): {
  algorithm: "AES-256-GCM";
  blindIndexAlgorithm: "HMAC-SHA256";
  activeKeyVersion: string;
  availableKeyVersions: string[];
  dedicatedEnvKeyConfigured: boolean;
} {
  const { activeVersion, keys, configuredFromEnv } = loadEncryptionKeyring();
  return {
    algorithm: "AES-256-GCM",
    blindIndexAlgorithm: "HMAC-SHA256",
    activeKeyVersion: activeVersion,
    availableKeyVersions: Array.from(keys.keys()),
    dedicatedEnvKeyConfigured: configuredFromEnv,
  };
}
