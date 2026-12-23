import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  buildGoogleAuthorizeUrl,
  createPkcePair,
  getGoogleOAuthConfig,
} from "@/lib/integrations/google-oauth";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import { getSigningSecret, isHttpsRequest } from "@/lib/server-security";

export const dynamic = "force-dynamic";

const OAUTH_TX_COOKIE = "lms_google_oauth_tx";

function resolveSafeOrigin(request: Request): string {
  const host = (
    request.headers.get("x-forwarded-host") ||
    request.headers.get("host") ||
    ""
  )
    .split(",")[0]
    .trim();
  if (host) {
    const proto = (
      request.headers.get("x-forwarded-proto") ||
      (isHttpsRequest(request) ? "https" : "http")
    )
      .split(",")[0]
      .trim();
    return `${proto}://${host}`;
  }
  try {
    return new URL(request.url).origin;
  } catch {
    return "http://localhost:3000";
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const mode = url.searchParams.get("mode") === "connect" ? "connect" : "login";
  const nextRaw = (url.searchParams.get("next") || "").trim();
  const origin = resolveSafeOrigin(request);
  const config = getGoogleOAuthConfig(origin);

  const fallbackErrorRedirect =
    mode === "connect" ? "/profile?google_error=" : "/login?google_error=";

  if (!config.configured) {
    return NextResponse.redirect(
      new URL(
        `${fallbackErrorRedirect}${encodeURIComponent(
          "Google OAuth 2.0 belum dikonfigurasi pada server (GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET)."
        )}`,
        origin
      )
    );
  }

  let actorId: string | undefined;
  let actorEmail: string | undefined;
  if (mode === "connect") {
    const actor = await resolveAuthenticatedUserFromRequest(request);
    if (!actor) {
      return NextResponse.redirect(new URL("/login?reason=session_expired", origin));
    }
    actorId = actor.id;
    actorEmail = actor.email;
  }

  const safeNext =
    nextRaw.startsWith("/") && !nextRaw.startsWith("//") && !nextRaw.startsWith("/\\")
      ? nextRaw
      : mode === "connect"
        ? "/profile"
        : "";

  const state = crypto.randomBytes(24).toString("base64url");
  const nonce = crypto.randomBytes(16).toString("base64url");
  const pkce = createPkcePair();

  const txPayload = Buffer.from(
    JSON.stringify({
      state,
      nonce,
      verifier: pkce.verifier,
      mode,
      actorId,
      next: safeNext,
      exp: Math.floor(Date.now() / 1000) + 600,
    }),
    "utf8"
  ).toString("base64url");
  const txSig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(`oauth:${txPayload}`)
    .digest("base64url");

  const authUrl = buildGoogleAuthorizeUrl({
    clientId: config.clientId,
    redirectUri: config.redirectUri,
    state,
    nonce,
    codeChallenge: pkce.challenge,
    loginHint: actorEmail,
  });

  const res = NextResponse.redirect(authUrl);
  res.cookies.set(OAUTH_TX_COOKIE, `${txPayload}.${txSig}`, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 600,
    secure: isHttpsRequest(request),
  });
  return res;
}
