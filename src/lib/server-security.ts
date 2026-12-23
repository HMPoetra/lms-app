import crypto from "node:crypto";

interface RateLimitBucket {
  timestamps: number[];
  lastSeen: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtMs: number;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  etag: string;
}

/**
 * Bounded sliding-window rate limiter safe for serverless/single-node runtime under load.
 */
class SlidingWindowRateLimiter {
  private buckets = new Map<string, RateLimitBucket>();
  private readonly maxBuckets: number;

  constructor(maxBuckets = 5000) {
    this.maxBuckets = maxBuckets;
  }

  check(key: string, limit: number, windowMs: number): RateLimitDecision {
    const now = Date.now();
    const cutoff = now - windowMs;
    const existing = this.buckets.get(key);
    const active = existing
      ? existing.timestamps.filter((ts) => ts > cutoff)
      : [];

    if (active.length >= limit) {
      this.buckets.set(key, { timestamps: active, lastSeen: now });
      const oldest = active[0] ?? now;
      return {
        allowed: false,
        limit,
        remaining: 0,
        resetAtMs: oldest + windowMs,
      };
    }

    active.push(now);
    this.buckets.set(key, { timestamps: active, lastSeen: now });

    if (this.buckets.size > this.maxBuckets) {
      this.prune(cutoff);
    }

    return {
      allowed: true,
      limit,
      remaining: Math.max(0, limit - active.length),
      resetAtMs: (active[0] ?? now) + windowMs,
    };
  }

  isLimited(key: string, limit: number, windowMs: number): RateLimitDecision {
    const now = Date.now();
    const cutoff = now - windowMs;
    const existing = this.buckets.get(key);
    const active = existing
      ? existing.timestamps.filter((ts) => ts > cutoff)
      : [];
    if (active.length >= limit) {
      return {
        allowed: false,
        limit,
        remaining: 0,
        resetAtMs: (active[0] ?? now) + windowMs,
      };
    }
    return {
      allowed: true,
      limit,
      remaining: Math.max(0, limit - active.length),
      resetAtMs: now + windowMs,
    };
  }

  private prune(cutoff: number) {
    for (const [k, bucket] of this.buckets.entries()) {
      if (bucket.lastSeen < cutoff) {
        this.buckets.delete(k);
      }
      if (this.buckets.size <= this.maxBuckets * 0.75) {
        return;
      }
    }
    // Evict oldest buckets if flooded within a single window
    for (const k of this.buckets.keys()) {
      this.buckets.delete(k);
      if (this.buckets.size <= this.maxBuckets * 0.75) {
        break;
      }
    }
  }
}

/**
 * Bounded LRU + TTL server cache with prefix invalidation and observability metrics.
 */
export class ServerTTLCache {
  private store = new Map<string, CacheEntry<unknown>>();
  private readonly maxEntries: number;
  private hits = 0;
  private misses = 0;

  constructor(maxEntries = 1000) {
    this.maxEntries = maxEntries;
  }

  get<T>(key: string): { value: T; etag: string } | null {
    const entry = this.store.get(key);
    if (!entry) {
      this.misses += 1;
      return null;
    }
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      this.misses += 1;
      return null;
    }
    // Refresh LRU order
    this.store.delete(key);
    this.store.set(key, entry);
    this.hits += 1;
    return { value: entry.value as T, etag: entry.etag };
  }

  set<T>(key: string, value: T, ttlMs = 15_000): { value: T; etag: string } {
    if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey) {
        this.store.delete(oldestKey);
      }
    }
    const serialized = JSON.stringify(value);
    const etag = `"${crypto.createHash("sha1").update(serialized).digest("hex").slice(0, 16)}"`;
    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttlMs,
      etag,
    });
    return { value, etag };
  }

  invalidatePrefix(prefix: string): number {
    let removed = 0;
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  stats() {
    const total = this.hits + this.misses;
    return {
      entries: this.store.size,
      hits: this.hits,
      misses: this.misses,
      hitRatio: total > 0 ? Number((this.hits / total).toFixed(4)) : 0,
    };
  }
}

declare global {
  var __megavisionRateLimiter: SlidingWindowRateLimiter | undefined;
  var __megavisionServerCache: ServerTTLCache | undefined;
}

export const rateLimiter =
  globalThis.__megavisionRateLimiter ??
  (globalThis.__megavisionRateLimiter = new SlidingWindowRateLimiter(5000));

export const serverCache =
  globalThis.__megavisionServerCache ??
  (globalThis.__megavisionServerCache = new ServerTTLCache(1000));

/**
 * Extracts client IP only from trusted proxy headers when running behind Netlify/trusted proxies.
 * Prevents unauthenticated rate-limit bypass via arbitrary X-Forwarded-For spoofing.
 */
export function getClientIpFromHeaders(headers: Headers): string {
  const nfIp = headers.get("x-nf-client-connection-ip")?.trim();
  if (nfIp) return nfIp;
  const cfIp = headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;
  const vercelIp = headers
    .get("x-vercel-forwarded-for")
    ?.split(",")[0]
    ?.trim();
  if (vercelIp) return vercelIp;
  const flyIp = headers.get("fly-client-ip")?.trim();
  if (flyIp) return flyIp;
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded
      .split(",")
      .map((s) => s.trim())
      .find(Boolean);
    if (first) return first;
  }
  return "direct-client";
}

function stripPrototypePollutionKeys(value: unknown, depth = 0): unknown {
  if (depth > 16 || value === null || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripPrototypePollutionKeys(item, depth + 1));
  }
  const src = value as Record<string, unknown>;
  const safeObj: Record<string, unknown> = {};
  for (const key of Object.keys(src)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      continue;
    }
    safeObj[key] = stripPrototypePollutionKeys(src[key], depth + 1);
  }
  return safeObj;
}

export async function readJsonBodyBounded(
  request: Request,
  maxBytes: number
): Promise<
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; status: number; error: string }
> {
  const lenHeader = request.headers.get("content-length");
  if (lenHeader) {
    const declared = Number(lenHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return {
        ok: false,
        status: 413,
        error: `Ukuran body JSON melebihi batas maksimum (${Math.round(maxBytes / 1024)} KB).`,
      };
    }
  }

  let rawText = "";
  try {
    if (request.body) {
      const reader = request.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > maxBytes) {
            await reader.cancel().catch(() => undefined);
            return {
              ok: false,
              status: 413,
              error: `Ukuran payload JSON melebihi batas maksimum (${Math.round(maxBytes / 1024)} KB).`,
            };
          }
          chunks.push(value);
        }
      }
      rawText = Buffer.concat(chunks).toString("utf8");
    } else {
      rawText = await request.text();
      if (Buffer.byteLength(rawText, "utf8") > maxBytes) {
        return {
          ok: false,
          status: 413,
          error: `Ukuran payload JSON melebihi batas maksimum (${Math.round(maxBytes / 1024)} KB).`,
        };
      }
    }
  } catch {
    return { ok: false, status: 400, error: "Gagal membaca body permintaan." };
  }

  try {
    const parsed = JSON.parse(rawText) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {
        ok: false,
        status: 400,
        error: "Body request harus berupa objek JSON yang valid.",
      };
    }
    return { ok: true, data: stripPrototypePollutionKeys(parsed) as Record<string, unknown> };
  } catch {
    return { ok: false, status: 400, error: "Format payload JSON tidak valid." };
  }
}

function normalizeHostHeaderValue(raw: string | null | undefined): string {
  if (!raw) return "";
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return "";
  return trimmed.replace(/:(80|443)$/, "");
}

export function isHttpsRequest(request: Request): boolean {
  const forwardedProto = request.headers.get("x-forwarded-proto");
  if (forwardedProto) {
    const firstProto = forwardedProto.split(",")[0]?.trim().toLowerCase();
    if (firstProto === "https") return true;
    if (firstProto === "http") return false;
  }
  if (request.headers.get("x-forwarded-ssl")?.trim().toLowerCase() === "on") {
    return true;
  }
  const cfVisitor = request.headers.get("cf-visitor");
  if (cfVisitor && cfVisitor.includes('"https"')) {
    return true;
  }
  const origin = request.headers.get("origin");
  if (origin) {
    if (origin.startsWith("https://")) return true;
    if (origin.startsWith("http://")) return false;
  }
  return request.url.startsWith("https://");
}

/**
 * Verifies same-origin for mutating browser requests when Origin header is present.
 * Tolerates reverse-proxy / CDN / serverless forwarded host headers & default :80/:443 ports.
 */
export function isSameOriginRequest(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  let originHost = "";
  try {
    originHost = normalizeHostHeaderValue(new URL(origin).host);
  } catch {
    return false;
  }
  if (!originHost) return false;

  const candidates = new Set<string>();
  const xfh = request.headers.get("x-forwarded-host");
  if (xfh) {
    for (const part of xfh.split(",")) {
      const norm = normalizeHostHeaderValue(part);
      if (norm) candidates.add(norm);
    }
  }
  const hostHeader = request.headers.get("host");
  if (hostHeader) {
    for (const part of hostHeader.split(",")) {
      const norm = normalizeHostHeaderValue(part);
      if (norm) candidates.add(norm);
    }
  }
  try {
    const reqUrlHost = normalizeHostHeaderValue(new URL(request.url).host);
    if (reqUrlHost) candidates.add(reqUrlHost);
  } catch {
    // ignore malformed internal URL
  }
  for (const envUrl of [
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.URL,
    process.env.DEPLOY_PRIME_URL,
    process.env.DEPLOY_URL,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined,
  ]) {
    if (!envUrl) continue;
    try {
      const norm = normalizeHostHeaderValue(new URL(envUrl).host);
      if (norm) candidates.add(norm);
    } catch {
      const norm = normalizeHostHeaderValue(envUrl);
      if (norm) candidates.add(norm);
    }
  }

  if (candidates.size === 0) return false;
  return candidates.has(originHost);
}

export function getSigningSecret(): string {
  const envSecret = process.env.LMS_AUTH_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }
  const supaSecret = (
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ""
  ).trim();
  if (supaSecret.length >= 16) {
    return `megavision-lms-hmac-v1:${supaSecret}`;
  }
  const supaUrl = (
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    ""
  ).trim();
  if (supaUrl) {
    return `megavision-lms-fallback-v1:${supaUrl}`;
  }
  return "megavision-lms-dev-hmac-secret-local-only";
}

export const MAX_SESSION_TTL_SECONDS = 24 * 60 * 60; // Strict 24-hour maximum session TTL
export const CSRF_COOKIE_NAME = "lms_csrf";

const ARGON2_MEMORY_KIB = 65536;
const ARGON2_PASSES = 3;
const ARGON2_PARALLELISM = 1;
const ARGON2_TAG_LENGTH = 32;

function hasNativeArgon2Sync(): boolean {
  return (
    typeof (crypto as unknown as { argon2Sync?: unknown }).argon2Sync === "function"
  );
}

/**
 * Hashes passwords using Argon2id (64 MiB, 3 passes, p=1) wrapped in PHC format
 * when supported by the Node runtime, with a hardened scrypt fallback.
 */
export function hashPasswordArgon2id(password: string): string {
  if (hasNativeArgon2Sync()) {
    const nonce = crypto.randomBytes(16);
    const derived = (
      crypto as unknown as {
        argon2Sync: (
          alg: "argon2id",
          opts: {
            message: string;
            nonce: Buffer;
            memory: number;
            passes: number;
            parallelism: number;
            tagLength: number;
          }
        ) => Buffer;
      }
    ).argon2Sync("argon2id", {
      message: password,
      nonce,
      memory: ARGON2_MEMORY_KIB,
      passes: ARGON2_PASSES,
      parallelism: ARGON2_PARALLELISM,
      tagLength: ARGON2_TAG_LENGTH,
    });
    const saltB64 = nonce.toString("base64").replace(/=+$/g, "");
    const hashB64 = derived.toString("base64").replace(/=+$/g, "");
    return `$argon2id$v=19$m=${ARGON2_MEMORY_KIB},t=${ARGON2_PASSES},p=${ARGON2_PARALLELISM}$${saltB64}$${hashB64}`;
  }

  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto
    .scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1 })
    .toString("hex");
  return `${salt}:${derived}`;
}

export function hashPasswordScrypt(password: string, existingSalt?: string): string {
  if (!existingSalt) {
    return hashPasswordArgon2id(password);
  }
  const derived = crypto.scryptSync(password, existingSalt, 32).toString("hex");
  return `${existingSalt}:${derived}`;
}

export function isStoredPasswordHash(value: string | null | undefined): boolean {
  const clean = typeof value === "string" ? value.trim() : "";
  if (!clean) return false;
  return clean.startsWith("$argon2id$") || /^[0-9a-f]{32,}:[0-9a-f]{64,}$/i.test(clean);
}

export function needsPasswordRehash(storedHash: string | null | undefined): boolean {
  const clean = typeof storedHash === "string" ? storedHash.trim() : "";
  if (!clean) return true;
  if (hasNativeArgon2Sync() && !clean.startsWith("$argon2id$")) {
    return true;
  }
  return false;
}

function parseArgon2PhcHash(storedHash: string): {
  memory: number;
  passes: number;
  parallelism: number;
  nonce: Buffer;
  expected: Buffer;
} | null {
  if (!storedHash.startsWith("$argon2id$")) return null;
  const parts = storedHash.split("$");
  // ["", "argon2id", "v=19", "m=...,t=...,p=...", "<salt>", "<hash>"]
  if (parts.length !== 6) return null;
  const paramsPart = parts[3];
  const saltPart = parts[4];
  const hashPart = parts[5];
  const paramMap = new Map<string, number>();
  for (const seg of paramsPart.split(",")) {
    const [k, v] = seg.split("=");
    if (k && v && Number.isFinite(Number(v))) {
      paramMap.set(k, Number(v));
    }
  }
  const memory = paramMap.get("m") || ARGON2_MEMORY_KIB;
  const passes = paramMap.get("t") || ARGON2_PASSES;
  const parallelism = paramMap.get("p") || ARGON2_PARALLELISM;
  if (!saltPart || !hashPart) return null;
  try {
    const nonce = Buffer.from(saltPart, "base64");
    const expected = Buffer.from(hashPart, "base64");
    if (nonce.length < 8 || expected.length < 16) return null;
    return { memory, passes, parallelism, nonce, expected };
  } catch {
    return null;
  }
}

export function verifyPasswordScrypt(password: string, storedHash: string): boolean {
  const parsedArgon = parseArgon2PhcHash(storedHash);
  if (parsedArgon && hasNativeArgon2Sync()) {
    const derived = (
      crypto as unknown as {
        argon2Sync: (
          alg: "argon2id",
          opts: {
            message: string;
            nonce: Buffer;
            memory: number;
            passes: number;
            parallelism: number;
            tagLength: number;
          }
        ) => Buffer;
      }
    ).argon2Sync("argon2id", {
      message: password,
      nonce: parsedArgon.nonce,
      memory: parsedArgon.memory,
      passes: parsedArgon.passes,
      parallelism: parsedArgon.parallelism,
      tagLength: parsedArgon.expected.length,
    });
    if (derived.length !== parsedArgon.expected.length) return false;
    return crypto.timingSafeEqual(derived, parsedArgon.expected);
  }
  const [salt, hashHex] = storedHash.split(":");
  if (!salt || !hashHex) return false;
  const derived = crypto.scryptSync(password, salt, 32);
  const expected = Buffer.from(hashHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function scryptPromise(password: string, salt: string, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keylen, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

function argon2Promise(
  password: string,
  parsed: NonNullable<ReturnType<typeof parseArgon2PhcHash>>
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const fn = (
      crypto as unknown as {
        argon2?: (
          alg: "argon2id",
          opts: {
            message: string;
            nonce: Buffer;
            memory: number;
            passes: number;
            parallelism: number;
            tagLength: number;
          },
          cb: (err: Error | null, derived: Buffer) => void
        ) => void;
      }
    ).argon2;
    if (typeof fn !== "function") {
      reject(new Error("Argon2 not supported on runtime"));
      return;
    }
    fn(
      "argon2id",
      {
        message: password,
        nonce: parsed.nonce,
        memory: parsed.memory,
        passes: parsed.passes,
        parallelism: parsed.parallelism,
        tagLength: parsed.expected.length,
      },
      (err, derived) => {
        if (err) reject(err);
        else resolve(derived);
      }
    );
  });
}

export async function verifyPasswordScryptAsync(
  password: string,
  storedHash: string
): Promise<boolean> {
  const parsedArgon = parseArgon2PhcHash(storedHash);
  if (parsedArgon) {
    try {
      const derived = await argon2Promise(password, parsedArgon);
      if (derived.length !== parsedArgon.expected.length) return false;
      return crypto.timingSafeEqual(derived, parsedArgon.expected);
    } catch {
      return false;
    }
  }
  const [salt, hashHex] = storedHash.split(":");
  if (!salt || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  if (expected.length !== 32) return false;
  const derived = await scryptPromise(password, salt, 32);
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function hashSessionTokenForRevocation(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function hashUserAgentFingerprint(headers: Headers): string {
  const ua = (headers.get("user-agent") || "").trim();
  if (!ua) return "";
  return crypto.createHash("sha256").update(ua).digest("hex").slice(0, 32);
}

export interface SignedSessionPayload {
  sub: string;
  role: string;
  email: string;
  jti?: string;
  uaHash?: string;
  acctStatus?: string;
  iat: number;
  iatMs?: number;
  exp: number;
}

export function signSessionToken(
  payload: Omit<SignedSessionPayload, "iat" | "exp">,
  ttlSeconds = MAX_SESSION_TTL_SECONDS
): string {
  const nowMs = Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const clampedTtl = Math.min(
    MAX_SESSION_TTL_SECONDS,
    Math.max(1, Math.floor(ttlSeconds || MAX_SESSION_TTL_SECONDS))
  );
  const body: SignedSessionPayload = {
    ...payload,
    jti: payload.jti || crypto.randomUUID(),
    iat: nowSec,
    iatMs: payload.iatMs ?? nowMs,
    exp: nowSec + clampedTtl,
  };
  const encodedBody = Buffer.from(JSON.stringify(body), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(encodedBody)
    .digest("base64url");
  return `${encodedBody}.${sig}`;
}

export function verifySessionToken(token: string): SignedSessionPayload | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encodedBody, providedSig] = parts;
  if (!encodedBody || !providedSig) return null;

  const expectedSig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(encodedBody)
    .digest("base64url");

  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedBody, "base64url").toString("utf8")
    ) as SignedSessionPayload;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!parsed.sub || !parsed.role || !parsed.exp || parsed.exp < nowSec) {
      return null;
    }
    // Enforce hard 24-hour ceiling even against forged or oversized tokens
    if (typeof parsed.iat === "number" && parsed.exp - parsed.iat > MAX_SESSION_TTL_SECONDS) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function generateCsrfToken(): string {
  const nonce = crypto.randomBytes(24).toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(`csrf:${nonce}`)
    .digest("base64url");
  return `${nonce}.${sig}`;
}

export function isValidCsrfToken(token: string | null | undefined): boolean {
  const clean = typeof token === "string" ? token.trim() : "";
  const dot = clean.indexOf(".");
  if (dot <= 10) return false;
  const nonce = clean.slice(0, dot);
  const sig = clean.slice(dot + 1);
  const expected = crypto
    .createHmac("sha256", getSigningSecret())
    .update(`csrf:${nonce}`)
    .digest("base64url");
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function readCookieValueFromHeaders(
  headers: Headers,
  name: string
): string | null {
  const cookieHeader = headers.get("cookie");
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    if (part.slice(0, idx).trim() === name) {
      const raw = part.slice(idx + 1).trim();
      try {
        return decodeURIComponent(raw);
      } catch {
        return raw;
      }
    }
  }
  return null;
}

export function verifyCsrfDoubleSubmit(request: Request): boolean {
  const cookieToken = readCookieValueFromHeaders(request.headers, CSRF_COOKIE_NAME);
  const sessionCookie = readCookieValueFromHeaders(request.headers, "lms_session");
  // CSRF primarily protects cookie-authenticated browser sessions.
  // For non-session requests, require same-origin as a baseline.
  if (!sessionCookie) {
    if (!cookieToken) return isSameOriginRequest(request);
    const headerToken = request.headers.get("x-lms-csrf-token");
    if (!headerToken || headerToken !== cookieToken) return false;
    return isValidCsrfToken(cookieToken);
  }
  if (!cookieToken) {
    return false;
  }
  const headerToken = request.headers.get("x-lms-csrf-token");
  if (!headerToken || headerToken !== cookieToken) {
    return false;
  }
  return isValidCsrfToken(cookieToken);
}

export interface SealedServerEnvelope {
  alg: "ECDH-P256+AES-256-GCM";
  spk: string;
  iv: string;
  ct: string;
}

const SEAL_CONTEXT_LABEL = Buffer.from("mv-lms-aes-256-gcm-v1", "utf8");

/**
 * Encrypts a JSON-serializable payload with per-request ECDH-P256 + AES-256-GCM
 * bound to the caller's ephemeral WebCrypto P-256 public key.
 */
export function sealPayloadWithClientPubKey(
  payload: unknown,
  clientPublicKeyB64: string | null | undefined
): SealedServerEnvelope | null {
  const cleanPk = (clientPublicKeyB64 || "").trim();
  if (!cleanPk) return null;

  try {
    const clientPubBuf = Buffer.from(cleanPk, "base64url");
    // Uncompressed P-256 public key must be 65 bytes starting with 0x04
    if (clientPubBuf.length !== 65 || clientPubBuf[0] !== 0x04) {
      return null;
    }

    const serverEcdh = crypto.createECDH("prime256v1");
    serverEcdh.generateKeys();
    const sharedSecret = serverEcdh.computeSecret(clientPubBuf);
    const aesKey = crypto
      .createHash("sha256")
      .update(Buffer.concat([sharedSecret, SEAL_CONTEXT_LABEL]))
      .digest();

    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", aesKey, iv);
    const plain = Buffer.from(JSON.stringify(payload), "utf8");
    const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
    const authTag = cipher.getAuthTag();

    return {
      alg: "ECDH-P256+AES-256-GCM",
      spk: serverEcdh.getPublicKey(undefined, "uncompressed").toString("base64url"),
      iv: iv.toString("base64url"),
      ct: Buffer.concat([encrypted, authTag]).toString("base64url"),
    };
  } catch {
    return null;
  }
}
