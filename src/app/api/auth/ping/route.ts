import { NextResponse } from "next/server";
import {
  refreshAuthenticatedSessionIfNeeded,
  resolveAuthenticatedSessionFromRequest,
  SESSION_COOKIE_NAME,
} from "@/lib/server-lms-service";
import {
  CSRF_COOKIE_NAME,
  isHttpsRequest,
  isSameOriginRequest,
  rateLimiter,
  readCookieValueFromHeaders,
} from "@/lib/server-security";

export const dynamic = "force-dynamic";

/**
 * Lightweight authenticated activity heartbeat.
 * Slides the 24-hour inactivity expiry window forward only while the user is actively interacting.
 * If 24 hours have passed without activity, the session is already expired and returns 401.
 */
export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ ok: false, error: "Origin ditolak." }, { status: 403 });
  }
  const resolved = await resolveAuthenticatedSessionFromRequest(request);
  if (!resolved) {
    return NextResponse.json(
      { ok: false, sessionExpired: true, error: "Sesi Anda telah berakhir." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const rl = rateLimiter.check(`auth-ping:${resolved.user.id}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ ok: true, throttled: true, expiresAtUnix: resolved.expiresAtUnix });
  }

  const refreshed = await refreshAuthenticatedSessionIfNeeded({
    resolved,
    minIdleSecondsBeforeRotate: 60,
  });

  const nowSec = Math.floor(Date.now() / 1000);
  const expiresAtUnix = refreshed?.expiresAtUnix ?? resolved.expiresAtUnix;
  const remainingSeconds = Math.max(0, expiresAtUnix - nowSec);

  const response = NextResponse.json(
    {
      ok: true,
      refreshed: Boolean(refreshed),
      expiresAtUnix,
      remainingSeconds,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );

  if (refreshed) {
    const isHttps = isHttpsRequest(request);
    response.cookies.set(SESSION_COOKIE_NAME, refreshed.token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: remainingSeconds,
      secure: isHttps,
    });
    const existingCsrf = readCookieValueFromHeaders(request.headers, CSRF_COOKIE_NAME);
    if (existingCsrf) {
      response.cookies.set(CSRF_COOKIE_NAME, existingCsrf, {
        httpOnly: false,
        sameSite: "lax",
        path: "/",
        maxAge: remainingSeconds,
        secure: isHttps,
      });
    }
  }

  return response;
}
