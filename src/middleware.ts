import { NextRequest, NextResponse } from "next/server";
import {
  hasPermission,
  isRouteAllowedForRole,
  ROLE_DEFAULT_ROUTES,
} from "@/lib/lms-rbac";
import { ALLOWED_USER_ROLES } from "@/lib/lms-validation";
import { UserRole } from "@/lib/lms-types";
import {
  isPublicGuestMeetingApi,
  isPublicGuestMeetingPage,
  isPublicGuestQuizPage,
} from "@/lib/public-routes";

const PUBLIC_PATHS = new Set(["/", "/login"]);
const PUBLIC_API_PREFIXES = [
  "/api/health",
  "/api/auth/",
  "/api/certificates/verify",
  "/api/lms/analytics",
  "/api/quiz/public",
];
const PROTECTED_WORKSPACE_PREFIXES = [
  "/dashboard",
  "/repository",
  "/modules",
  "/quiz",
  "/schedule",
  "/meetings",
  "/library",
  "/users-data",
  "/settings",
  "/trainee-portal",
  "/profile",
  "/print",
];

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
  const envSecret = process.env.LMS_AUTH_SECRET;
  if (envSecret && envSecret.trim().length >= 16) {
    return envSecret.trim();
  }
  if (process.env.NODE_ENV === "production") {
    return null;
  }
  return "megavision-lms-dev-hmac-secret-local-only";
}

async function verifySessionEdge(
  token: string
): Promise<{ sub: string; role: UserRole; email: string; exp: number } | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encodedBody, providedSig] = parts;
  if (!encodedBody || !providedSig) return null;

  const secret = getEdgeSigningSecret();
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
    const sigBytes = base64UrlToUint8Array(providedSig);
    const bodyBytes = new TextEncoder().encode(encodedBody);
    const valid = await crypto.subtle.verify(
      "HMAC",
      cryptoKey,
      sigBytes.buffer as ArrayBuffer,
      bodyBytes
    );
    if (!valid) return null;

    const jsonStr = new TextDecoder().decode(base64UrlToUint8Array(encodedBody));
    const parsed = JSON.parse(jsonStr) as {
      sub?: string;
      role?: string;
      email?: string;
      exp?: number;
    };
    if (
      !parsed.sub ||
      !parsed.role ||
      !ALLOWED_USER_ROLES.includes(parsed.role as UserRole) ||
      !parsed.exp ||
      parsed.exp < Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return {
      sub: parsed.sub,
      role: parsed.role as UserRole,
      email: parsed.email || "",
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
  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith("/_next/") ||
    pathname === "/favicon.ico" ||
    pathname === "/logo.png" ||
    PUBLIC_PATHS.has(pathname) ||
    isPublicGuestQuizPage(pathname) ||
    isPublicGuestMeetingPage(pathname) ||
    PUBLIC_API_PREFIXES.some((prefix) => pathname.startsWith(prefix)) ||
    isPublicGuestMeetingApi(pathname, request.method)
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
    pathname.startsWith("/api/meetings") ||
    pathname.startsWith("/api/quiz/live")
  ) {
    if (!session) {
      return NextResponse.json(
        { ok: false, error: "Sesi autentikasi wajib untuk mengakses API LMS." },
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

  // /print/* is allowed for authenticated sessions; route components & API verify enrollment ownership
  if (pathname.startsWith("/print/")) {
    return NextResponse.next();
  }

  if (!isRouteAllowedForRole(session.role, pathname)) {
    const defaultTarget = ROLE_DEFAULT_ROUTES[session.role] || "/login";
    return NextResponse.redirect(new URL(defaultTarget, originBase));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico).*)"],
};
