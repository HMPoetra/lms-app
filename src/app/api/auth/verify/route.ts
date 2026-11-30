import { NextResponse } from "next/server";
import {
  authenticateUserCredentialsOnServer,
  SESSION_COOKIE_NAME,
} from "@/lib/server-lms-service";
import { getClientIpFromHeaders, rateLimiter } from "@/lib/server-security";
import { validateLoginInput } from "@/lib/lms-validation";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const clientIp = getClientIpFromHeaders(request.headers);

  let body: { role?: unknown; email?: unknown; password?: unknown; rememberMe?: unknown };
  try {
    body = (await request.json()) as {
      role?: unknown;
      email?: unknown;
      password?: unknown;
      rememberMe?: unknown;
    };
  } catch {
    return NextResponse.json(
      { ok: false, error: "Body request harus berformat JSON yang valid." },
      { status: 400 }
    );
  }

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

  const perEmailRl = rateLimiter.check(
    `auth-email:${clientIp}:${validated.data.email}`,
    12,
    60_000
  );
  const perIpRl = rateLimiter.check(`auth-ip:${clientIp}`, 120, 60_000);
  const activeRl = !perEmailRl.allowed ? perEmailRl : perIpRl;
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

  const authRes = authenticateUserCredentialsOnServer({
    email: validated.data.email,
    password: validated.data.password,
    requestedRole: validated.data.role,
  });

  if (!authRes.ok || !authRes.user || !authRes.token) {
    return NextResponse.json(
      { ok: false, error: authRes.error || "Email atau kata sandi salah." },
      { status: authRes.status }
    );
  }

  const rememberMe = Boolean(body.rememberMe);
  const ttlSeconds = rememberMe ? 7 * 24 * 3600 : 8 * 3600;
  const isHttps =
    request.headers.get("x-forwarded-proto") === "https" ||
    request.url.startsWith("https://");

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
