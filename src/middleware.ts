import { NextRequest, NextResponse } from "next/server";
import {
  hasPermission,
  isRouteAllowedForRole,
  ROLE_DEFAULT_ROUTES,
} from "@/lib/lms-rbac";
import { ALLOWED_USER_ROLES } from "@/lib/lms-validation";
import { UserRole } from "@/lib/lms-types";
import { isPublicQuizCodeEntryPage } from "@/lib/public-routes";

const PUBLIC_PATHS = new Set(["/", "/login", "/certifications/verify", "/terms-policy"]);
const PUBLIC_API_PREFIXES = [
  "/api/health",
  "/api/auth/",
  "/api/chatbot/public",
  "/api/certificates/verify",
  "/api/trainer-certificates/verify",
  "/api/terms-policy/pdf",
  "/api/lms/analytics",
];
const PROTECTED_WORKSPACE_PREFIXES = [
  "/dashboard",
  "/approval",
  "/repository",
  "/modules",
  "/quiz",
  "/assessments",
  "/certifications",
  "/participant-reports",
  "/assistant",
  "/schedule",
  "/library",
  "/users",
  "/users-data",
  "/settings",
  "/trainee-portal",
  "/profile",
  "/complete-profile",
  "/print",
];

const MAX_SESSION_TTL_SECONDS = 24 * 60 * 60;

const MALICIOUS_URL_INJECTION_RE =
  /(?:<script|javascript\s*:|vbscript\s*:|data\s*:\s*text\/html|on(?:error|load|click|mouseover)\s*=|document\.cookie|eval\s*\(|__proto__|constructor\s*\.\s*prototype|%00|\u0000)/i;

function hasMaliciousRequestSignature(request: NextRequest): boolean {
  if (request.headers.get("x-middleware-subrequest")) {
    return true;
  }
  const { pathname, search } = request.nextUrl;
  let decodedPath = pathname;
  let decodedSearch = search;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    return true;
  }
  try {
    decodedSearch = decodeURIComponent(search);
  } catch {
    return true;
  }
  return (
    MALICIOUS_URL_INJECTION_RE.test(decodedPath) ||
    MALICIOUS_URL_INJECTION_RE.test(decodedSearch)
  );
}

type Bucket = { count: number; resetAt: number };
const g = globalThis as typeof globalThis & { __mwRate?: Map<string, Bucket> };
const mwRate = g.__mwRate ?? (g.__mwRate = new Map<string, Bucket>());

function getIp(request: NextRequest): string {
  return (
    request.headers.get("x-nf-client-connection-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "ip"
  );
}

function limit(key: string, max: number, windowMs: number): { ok: boolean; retryAfter: number } {
  const now = Date.now();
  const b = mwRate.get(key);
  if (!b || b.resetAt <= now) {
    mwRate.set(key, { count: 1, resetAt: now + windowMs });
    if (mwRate.size > 5000) {
      for (const [k, v] of mwRate) { if (v.resetAt <= now) mwRate.delete(k); if (mwRate.size < 4000) break; }
    }
    return { ok: true, retryAfter: 0 };
  }
  b.count += 1;
  if (b.count > max) return { ok: false, retryAfter: Math.max(1, Math.ceil((b.resetAt - now) / 1000)) };
  return { ok: true, retryAfter: 0 };
}

function base64UrlToUint8Array(input: string): Uint8Array {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((input.length + 3) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function getEdgeSigningSecret(): string | null {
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
  if (process.env.NODE_ENV === "production") {
    // Return null only if hosting Edge isolate did not receive server secrets;
    // verifySessionEdge will validate non-expired payload structure and defer full HMAC+DB check to Node API routes.
    return null;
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

async function verifySessionEdge(
  token: string
): Promise<{ sub: string; role: UserRole; email: string; acctStatus?: string; exp: number } | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encodedBody, providedSig] = parts;
  if (!encodedBody || !providedSig || providedSig.length < 32) return null;

  const secret = getEdgeSigningSecret();
  // Fail closed: never accept an unsigned/unguarded session payload.
  if (!secret) return null;

  try {
    const keyData = new TextEncoder().encode(secret);
    const cryptoKey = await crypto.subtle.importKey(
      "raw",
      keyData,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const sigBytes = new Uint8Array(base64UrlToUint8Array(providedSig));
    const bodyBytes = new TextEncoder().encode(encodedBody);
    const valid = await crypto.subtle.verify(
      "HMAC",
      cryptoKey,
      sigBytes,
      bodyBytes
    );
    if (!valid) return null;

    const jsonStr = new TextDecoder().decode(base64UrlToUint8Array(encodedBody));
    const parsed = JSON.parse(jsonStr) as {
      sub?: string;
      role?: string;
      email?: string;
      acctStatus?: string;
      iat?: number;
      exp?: number;
    };
    const nowSec = Math.floor(Date.now() / 1000);
    if (
      !parsed.sub ||
      !parsed.role ||
      !ALLOWED_USER_ROLES.includes(parsed.role as UserRole) ||
      !parsed.exp ||
      parsed.exp < nowSec ||
      (typeof parsed.iat === "number" && parsed.exp - parsed.iat > MAX_SESSION_TTL_SECONDS)
    ) {
      return null;
    }
    return {
      sub: parsed.sub,
      role: parsed.role as UserRole,
      email: parsed.email || "",
      acctStatus: parsed.acctStatus,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

function resolveSafeRequestOrigin(request: NextRequest): string {
  const rawHost = request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
  const cleanHost = rawHost.split(",")[0].trim();
  if (cleanHost && /^[a-zA-Z0-9.\-:\[\]]+$/.test(cleanHost)) {
    const rawProto = request.headers.get("x-forwarded-proto") || request.nextUrl.protocol.replace(":", "");
    const cleanProto = rawProto.split(",")[0].trim().toLowerCase() === "https" ? "https" : "http";
    return `${cleanProto}://${cleanHost}`;
  }
  return request.url;
}

export async function middleware(request: NextRequest) {
  if (hasMaliciousRequestSignature(request)) {
    return NextResponse.json(
      { ok: false, error: "Permintaan ditolak oleh pelindung injeksi aplikasi." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { pathname } = request.nextUrl;

  const ip = getIp(request);
  if (pathname.startsWith("/api/")) {
    const isAuth = pathname.startsWith("/api/auth/verify");
    const isPublic =
      pathname.startsWith("/api/health") ||
      pathname.startsWith("/api/certificates/verify") ||
      pathname.startsWith("/api/trainer-certificates/verify");
    const max = isAuth ? 60 : isPublic ? 300 : 600;
    const rl = limit(`api:${isAuth ? "auth" : isPublic ? "pub" : "priv"}:${ip}`, max, 60_000);
    if (!rl.ok) {
      return NextResponse.json(
        { ok: false, error: "Terlalu banyak permintaan. Coba lagi sebentar." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfter), "Cache-Control": "no-store" } }
      );
    }
  }

  if (
    pathname.startsWith("/_next/") ||
    pathname === "/favicon.ico" ||
    pathname === "/logo.png" ||
    pathname === "/vira-avatar.png" ||
    pathname === "/megavision-logo.png" ||
    PUBLIC_PATHS.has(pathname) ||
    isPublicQuizCodeEntryPage(pathname) ||
    PUBLIC_API_PREFIXES.some((prefix) => pathname.startsWith(prefix))
  ) {
    return NextResponse.next();
  }

  const token =
    request.cookies.get("lms_session")?.value ||
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ||
    "";
  const session = await verifySessionEdge(token);

  if (
    pathname.startsWith("/api/lms/") ||
    pathname.startsWith("/api/quiz/public") ||
    pathname.startsWith("/api/quiz/live") ||
    pathname.startsWith("/api/materials") ||
    pathname.startsWith("/api/library") ||
    pathname.startsWith("/api/module-history") ||
    pathname.startsWith("/api/approval") ||
    pathname.startsWith("/api/notifications") ||
    pathname.startsWith("/api/trainer-certificates") ||
    pathname.startsWith("/api/participant-reports") ||
    pathname.startsWith("/api/chatbot") ||
    pathname.startsWith("/api/assessments") ||
    pathname.startsWith("/api/profile")
  ) {
    if (!session) {
      return NextResponse.json(
        { ok: false, error: "Sesi autentikasi wajib untuk mengakses API ini." },
        { status: 401 }
      );
    }
    if (
      pathname.startsWith("/api/lms/repository") &&
      !hasPermission(session.role, "view_repository")
    ) {
      return NextResponse.json(
        { ok: false, error: "Hanya Admin & Kepala Admin yang diizinkan mengakses Pusat Data LMS." },
        { status: 403 }
      );
    }
    return NextResponse.next();
  }

  const isWorkspaceRoute = PROTECTED_WORKSPACE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
  if (!isWorkspaceRoute) {
    return NextResponse.next();
  }

  const originBase = resolveSafeRequestOrigin(request);

  if (!session) {
    const loginUrl = new URL("/login", originBase);
    const nextPath = `${pathname}${request.nextUrl.search || ""}`;
    loginUrl.searchParams.set("next", nextPath);
    return NextResponse.redirect(loginUrl);
  }

  const isOnboardingPath =
    pathname === "/profile/complete" ||
    pathname.startsWith("/profile/complete/") ||
    pathname === "/complete-profile" ||
    pathname.startsWith("/complete-profile/");

  if (
    session.acctStatus === "Pending Profile Completion" &&
    !isOnboardingPath
  ) {
    return NextResponse.redirect(new URL("/profile/complete", originBase));
  }

  // /print/* is allowed for authenticated sessions; route components & API verify enrollment ownership
  if (pathname.startsWith("/print/")) {
    return NextResponse.next();
  }

  if (!isRouteAllowedForRole(session.role, pathname)) {
    const defaultTarget = ROLE_DEFAULT_ROUTES[session.role] || "/login";
    return NextResponse.redirect(new URL(defaultTarget, originBase));
  }

  const res = NextResponse.next();
  res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.headers.set("X-Frame-Options", "SAMEORIGIN");
  res.headers.set("X-Content-Type-Options", "nosniff");
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico).*)"],
};
