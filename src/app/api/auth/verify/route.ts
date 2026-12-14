import { NextResponse } from "next/server";
import {
  authenticateUserCredentialsOnServer,
  SESSION_COOKIE_NAME,
} from "@/lib/server-lms-service";
import {
  getClientIpFromHeaders,
  isHttpsRequest,
  isSameOriginRequest,
  rateLimiter,
  readJsonBodyBounded,
} from "@/lib/server-security";
import { validateLoginInput } from "@/lib/lms-validation";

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
    password?: unknown;
    rememberMe?: unknown;
  };

  const validated = validateLoginInput({
    role: body.role,
    email: body.email,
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

  const normalizedEmail = validated.data.email.toLowerCase();
  const failEmailRl = rateLimiter.isLimited(
    `auth-fail-email:${normalizedEmail}`,
    12,
    60_000
  );
  const failIpRl = rateLimiter.isLimited(`auth-ip-fail:${clientIp}`, 30, 60_000);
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

  const rememberMe = Boolean(body.rememberMe);
  const ttlSeconds = rememberMe ? 7 * 24 * 3600 : 8 * 3600;

  let authRes: Awaited<ReturnType<typeof authenticateUserCredentialsOnServer>>;
  try {
    authRes = await authenticateUserCredentialsOnServer({
      email: validated.data.email,
      password: validated.data.password,
      requestedRole: validated.data.role,
      ttlSeconds,
    });
  } catch (err) {
    console.error("[AUTH_VERIFY_DB_ERROR]", err);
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
      rateLimiter.check(`auth-fail-email:${normalizedEmail}`, 12, 60_000);
      rateLimiter.check(`auth-ip-fail:${clientIp}`, 30, 60_000);
    }
    return NextResponse.json(
      {
        ok: false,
        error: authRes.error || "Email atau kata sandi salah.",
      },
      { status: authRes.status }
    );
  }

  const isHttps = isHttpsRequest(request);

  const response = NextResponse.json(
    {
      ok: true,
      user: authRes.user,
      token: authRes.token,
      expiresInSeconds: ttlSeconds,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );

  response.cookies.set(SESSION_COOKIE_NAME, authRes.token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: ttlSeconds,
    secure: isHttps,
  });

  return response;
}
