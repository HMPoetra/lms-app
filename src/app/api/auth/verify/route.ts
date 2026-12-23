import { NextResponse } from "next/server";
import {
  authenticateUserCredentialsOnServer,
  SESSION_COOKIE_NAME,
} from "@/lib/server-lms-service";
import {
  CSRF_COOKIE_NAME,
  generateCsrfToken,
  getClientIpFromHeaders,
  isHttpsRequest,
  isSameOriginRequest,
  MAX_SESSION_TTL_SECONDS,
  rateLimiter,
  readJsonBodyBounded,
} from "@/lib/server-security";
import { validateLoginInput } from "@/lib/lms-validation";
import { verifyTurnstileToken } from "@/lib/integrations/turnstile";
import { captureServerErrorToSentry } from "@/lib/integrations/telemetry";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json(
      { ok: false, error: "Origin permintaan login tidak diizinkan." },
      { status: 403 }
    );
  }

  const clientIp = getClientIpFromHeaders(request.headers);

  const parsed = await readJsonBodyBounded(request, 64 * 1024);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: parsed.status }
    );
  }
  const body = parsed.data as {
    role?: unknown;
    email?: unknown;
    identifier?: unknown;
    password?: unknown;
    rememberMe?: unknown;
    turnstileToken?: unknown;
  };

  const turnstileCheck = await verifyTurnstileToken({
    token: typeof body.turnstileToken === "string" ? body.turnstileToken : "",
    remoteIp: clientIp,
  });
  if (!turnstileCheck.ok) {
    return NextResponse.json(
      { ok: false, error: turnstileCheck.error || "Verifikasi keamanan Turnstile gagal." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const validated = validateLoginInput({
    role: body.role,
    email: body.email,
    identifier: body.identifier,
    password: body.password,
  });

  if (!validated.ok || !validated.data) {
    return NextResponse.json(
      {
        ok: false,
        error: validated.error || "Data kredensial tidak valid.",
        fieldErrors: validated.fieldErrors,
      },
      { status: 400 }
    );
  }

  const normalizedId = validated.data.email.toLowerCase();
  const failEmailRl = rateLimiter.isLimited(
    `auth-fail-email:${normalizedId}`,
    8,
    60_000
  );
  const failIpRl = rateLimiter.isLimited(`auth-ip-fail:${clientIp}`, 25, 60_000);
  const burstIpRl = rateLimiter.check(`auth-ip:${clientIp}`, 1200, 60_000);
  const activeRl = !failEmailRl.allowed
    ? failEmailRl
    : !failIpRl.allowed
      ? failIpRl
      : burstIpRl;
  if (!activeRl.allowed) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((activeRl.resetAtMs - Date.now()) / 1000)
    );
    return NextResponse.json(
      {
        ok: false,
        error: `Terlalu banyak percobaan login. Silakan coba lagi dalam ${retryAfterSec} detik.`,
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(retryAfterSec),
          "X-RateLimit-Remaining": "0",
        },
      }
    );
  }

  // Strictly enforce 24-hour maximum session duration from authentication.
  // When rememberMe is enabled (default), persist the HttpOnly cookie across browser
  // close/reopen for up to 24 hours and allow remembering the non-secret login ID.
  // When explicitly disabled, issue a browser-session cookie (still max 24h on server).
  const rememberMe = body.rememberMe === undefined ? true : Boolean(body.rememberMe);
  const ttlSeconds = MAX_SESSION_TTL_SECONDS;

  let authRes: Awaited<ReturnType<typeof authenticateUserCredentialsOnServer>>;
  try {
    authRes = await authenticateUserCredentialsOnServer({
      email: validated.data.email,
      password: validated.data.password,
      requestedRole: validated.data.role,
      ttlSeconds,
      ip: clientIp,
      headers: request.headers,
      rememberIdentifier: rememberMe,
    });
  } catch (err) {
    console.error("[AUTH_VERIFY_DB_ERROR]", err);
    await captureServerErrorToSentry(err, { route: "/api/auth/verify" });
    return NextResponse.json(
      {
        ok: false,
        error:
          "Database autentikasi Supabase belum siap atau gagal diakses. Pastikan Environment Variables NEXT_PUBLIC_SUPABASE_URL & SUPABASE_SECRET_KEY sudah terpasang di pengaturan hosting.",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (!authRes.ok || !authRes.user || !authRes.token) {
    if (authRes.status === 401 || authRes.status === 403) {
      rateLimiter.check(`auth-fail-email:${normalizedId}`, 8, 60_000);
      rateLimiter.check(`auth-ip-fail:${clientIp}`, 25, 60_000);
    }
    return NextResponse.json(
      {
        ok: false,
        error: authRes.error || "Email/username atau kata sandi salah.",
      },
      { status: authRes.status }
    );
  }

  const isHttps = isHttpsRequest(request);
  const csrfToken = generateCsrfToken();

  const response = NextResponse.json(
    {
      ok: true,
      user: authRes.user,
      expiresAtUnix: authRes.expiresAtUnix,
      expiresInSeconds: ttlSeconds,
      rememberMe,
      requiresProfileCompletion:
        authRes.user.accountStatus === "Pending Profile Completion",
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );

  response.cookies.set(SESSION_COOKIE_NAME, authRes.token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    ...(rememberMe ? { maxAge: ttlSeconds } : {}),
    secure: isHttps,
  });

  response.cookies.set(CSRF_COOKIE_NAME, csrfToken, {
    httpOnly: false,
    sameSite: "lax",
    path: "/",
    ...(rememberMe ? { maxAge: ttlSeconds } : {}),
    secure: isHttps,
  });

  return response;
}
