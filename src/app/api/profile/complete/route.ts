import { NextResponse } from "next/server";
import {
  completeUserOnboardingOnServer,
  resolveAuthenticatedSessionFromRequest,
  SESSION_COOKIE_NAME,
} from "@/lib/server-lms-service";
import { createUserSessionInDb, revokeAllUserSessionsInDb } from "@/lib/server-user-security-db";
import { hashOneWayIdentifier } from "@/lib/server-crypto";
import {
  CSRF_COOKIE_NAME,
  getClientIpFromHeaders,
  hashUserAgentFingerprint,
  isHttpsRequest,
  isSameOriginRequest,
  MAX_SESSION_TTL_SECONDS,
  rateLimiter,
  readJsonBodyBounded,
  signSessionToken,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";
import crypto from "node:crypto";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request) || !verifyCsrfDoubleSubmit(request)) {
    return NextResponse.json(
      { ok: false, error: "Validasi origin atau token CSRF gagal." },
      { status: 403 }
    );
  }

  const session = await resolveAuthenticatedSessionFromRequest(request);
  if (!session) {
    return NextResponse.json(
      { ok: false, error: "Sesi autentikasi diperlukan." },
      { status: 401 }
    );
  }

  const rl = rateLimiter.check(`complete-profile:${session.user.id}`, 20, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Terlalu banyak permintaan. Coba lagi sebentar." },
      { status: 429 }
    );
  }

  const parsed = await readJsonBodyBounded(request, 64 * 1024);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status }
    );
  }

  const res = await completeUserOnboardingOnServer({
    actor: session.user,
    payload: parsed.data,
    request,
  });
  if (!res.ok || !res.user) {
    return NextResponse.json(
      { ok: false, error: res.error || "Gagal menyelesaikan profil." },
      { status: res.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  // Re-issue cookie with updated acctStatus="Active" while STRICTLY preserving remaining 24-hour TTL (never extending >24h!)
  const nowMs = Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const remainingTtl = Math.min(
    MAX_SESSION_TTL_SECONDS,
    Math.max(15, session.expiresAtUnix - nowSec)
  );
  const uaHash = hashUserAgentFingerprint(request.headers);
  const newJti = crypto.randomUUID();
  const nextToken = signSessionToken(
    {
      sub: res.user.id,
      role: res.user.role,
      email: res.user.email,
      jti: newJti,
      uaHash: uaHash || undefined,
      acctStatus: "Active",
      iatMs: nowMs,
    },
    remainingTtl
  );

  await createUserSessionInDb({
    sessionId: newJti,
    userId: res.user.id,
    token: nextToken,
    issuedAtSec: nowSec,
    expiresAtSec: nowSec + remainingTtl,
    ipHash: hashOneWayIdentifier(getClientIpFromHeaders(request.headers)),
    userAgentHash: uaHash,
    rememberIdentifier: true,
    issuedAtMs: nowMs,
  });

  const payloadObj = parsed.data as { newPassword?: unknown };
  if (typeof payloadObj.newPassword === "string" && payloadObj.newPassword.trim().length > 0) {
    await revokeAllUserSessionsInDb(res.user.id, "onboarding_password_set", {
      exceptSessionId: newJti,
      invalidatedBeforeMs: nowMs,
    }).catch(() => undefined);
  }

  const isHttps = isHttpsRequest(request);
  const response = NextResponse.json(
    {
      ok: true,
      user: res.user,
      snapshot: res.snapshot,
      expiresAtUnix: nowSec + remainingTtl,
      remainingSeconds: remainingTtl,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );

  response.cookies.set(SESSION_COOKIE_NAME, nextToken, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: remainingTtl,
    secure: isHttps,
  });
  const csrf = request.headers.get("x-lms-csrf-token");
  if (csrf) {
    response.cookies.set(CSRF_COOKIE_NAME, csrf, {
      httpOnly: false,
      sameSite: "lax",
      path: "/",
      maxAge: remainingTtl,
      secure: isHttps,
    });
  }

  return response;
}
