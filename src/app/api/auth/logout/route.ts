import { NextResponse } from "next/server";
import {
  revokeSessionTokenFromRequest,
  SESSION_COOKIE_NAME,
} from "@/lib/server-lms-service";
import {
  CSRF_COOKIE_NAME,
  isHttpsRequest,
  isSameOriginRequest,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request) || !verifyCsrfDoubleSubmit(request)) {
    return NextResponse.json(
      { ok: false, error: "Origin permintaan logout tidak diizinkan." },
      { status: 403 }
    );
  }
  try {
    await revokeSessionTokenFromRequest(request);
  } catch {
    // Do not block cookie clearing if DB unavailable
  }
  const isHttps = isHttpsRequest(request);

  const response = NextResponse.json(
    { ok: true },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
    secure: isHttps,
  });
  response.cookies.set(CSRF_COOKIE_NAME, "", {
    httpOnly: false,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
    secure: isHttps,
  });
  return response;
}
