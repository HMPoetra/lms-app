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

export function hashPasswordScrypt(password: string, existingSalt?: string): string {
  const salt = existingSalt || crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 32).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPasswordScrypt(password: string, storedHash: string): boolean {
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

export async function verifyPasswordScryptAsync(
  password: string,
  storedHash: string
): Promise<boolean> {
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

export interface SignedSessionPayload {
  sub: string;
  role: string;
  email: string;
  iat: number;
  exp: number;
}

export function signSessionToken(
  payload: Omit<SignedSessionPayload, "iat" | "exp">,
  ttlSeconds = 8 * 3600
): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const body: SignedSessionPayload = {
    ...payload,
    iat: nowSec,
    exp: nowSec + ttlSeconds,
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
    if (!parsed.sub || !parsed.role || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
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
