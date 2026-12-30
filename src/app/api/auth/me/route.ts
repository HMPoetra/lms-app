import { NextResponse } from "next/server";
import {
  refreshAuthenticatedSessionIfNeeded,
  resolveAuthenticatedSessionFromRequest,
  SESSION_COOKIE_NAME,
} from "@/lib/server-lms-service";
import {
  CSRF_COOKIE_NAME,
  generateCsrfToken,
  getClientIpFromHeaders,
  isHttpsRequest,
  rateLimiter,
  readCookieValueFromHeaders,
} from "@/lib/server-security";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const ip = getClientIpFromHeaders(request.headers);
  const rl = rateLimiter.check(`auth-me:${ip}`, 120, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Terlalu banyak permintaan sesi. Coba lagi sebentar." },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(
            Math.max(1, Math.ceil((rl.resetAtMs - Date.now()) / 1000))
          ),
        },
      }
    );
  }
  try {
    const resolved = await resolveAuthenticatedSessionFromRequest(request);
    if (!resolved) {
      return NextResponse.json(
        {
          ok: false,
          sessionExpired: true,
          error: "Sesi login Anda tidak ditemukan atau berakhir karena tidak ada aktivitas selama 24 jam.",
        },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    const refreshed = await refreshAuthenticatedSessionIfNeeded({
      resolved,
      minIdleSecondsBeforeRotate: 300,
    });
    const nowSec = Math.floor(Date.now() / 1000);
    const expiresAtUnix = refreshed?.expiresAtUnix ?? resolved.expiresAtUnix;
    const remainingSeconds = Math.max(0, expiresAtUnix - nowSec);
    const existingCsrf = readCookieValueFromHeaders(
      request.headers,
      CSRF_COOKIE_NAME
    );

    const response = NextResponse.json(
      {
        ok: true,
        user: resolved.user,
        expiresAtUnix,
        remainingSeconds,
        requiresProfileCompletion:
          resolved.user.accountStatus === "Pending Profile Completion",
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );

    const isHttps = isHttpsRequest(request);
    if (refreshed) {
      response.cookies.set(SESSION_COOKIE_NAME, refreshed.token, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: remainingSeconds,
        secure: isHttps,
      });
    }

    if ((!existingCsrf || refreshed) && remainingSeconds > 0) {
      response.cookies.set(CSRF_COOKIE_NAME, existingCsrf || generateCsrfToken(), {
        httpOnly: false,
        sameSite: "lax",
        path: "/",
        maxAge: remainingSeconds,
        secure: isHttps,
      });
    }

    return response;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Gagal memverifikasi sesi autentikasi di database server." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
