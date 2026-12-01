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
  if (process.env.NETLIFY) {
    const nfIp = headers.get("x-nf-client-connection-ip")?.trim();
    if (nfIp) return nfIp;
    const cfIp = headers.get("cf-connecting-ip")?.trim();
    if (cfIp) return cfIp;
  }
  if (process.env.TRUST_PROXY === "true") {
    const forwarded = headers.get("x-forwarded-for");
    if (forwarded) {
      const parts = forwarded
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const rightmost = parts[parts.length - 1];
      if (rightmost) return rightmost;
    }
    const realIp = headers.get("x-real-ip")?.trim();
    if (realIp) return realIp;
  }
  return "direct-client";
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
    return { ok: true, data: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, status: 400, error: "Format payload JSON tidak valid." };
  }
}

/**
 * Verifies same-origin for mutating browser requests when Origin header is present.
 * Requests without an Origin header (e.g., server-to-server, CLI/k6 checks) pass through
 * to standard token & session verification.
 */
export function isSameOriginRequest(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const host =
    request.headers.get("x-forwarded-host")?.split(",")[0].trim() ||
    request.headers.get("host")?.split(",")[0].trim();
  if (!host) return false;
  try {
    return new URL(origin).host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

export function getSigningSecret(): string {
  const envSecret = process.env.LMS_AUTH_SECRET;
  if (envSecret && envSecret.trim().length >= 16) {
    return envSecret.trim();
  }
  if (process.env.NODE_ENV === "production") {
    // Allow isolated benchmark/build processes if explicitly set, otherwise derive unpredictable runtime secret
    const g = globalThis as typeof globalThis & { __megavisionEphemeralSecret?: string };
    if (!g.__megavisionEphemeralSecret) {
      g.__megavisionEphemeralSecret = crypto.randomBytes(32).toString("hex");
      console.warn(
        "[SECURITY] LMS_AUTH_SECRET is not configured in production; generated ephemeral process key."
      );
    }
    return g.__megavisionEphemeralSecret;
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
