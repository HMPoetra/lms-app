import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  exchangeGoogleAuthCode,
  getGoogleOAuthConfig,
} from "@/lib/integrations/google-oauth";
import { ROLE_DEFAULT_ROUTES } from "@/lib/lms-rbac";
import { formatDateTimeNow } from "@/lib/lms-engine";
import { appendSingleAuditEntryInDb, invalidateUserByIdCache } from "@/lib/server-db";
import {
  authenticateGoogleUserOnServer,
  resolveAuthenticatedUserFromRequest,
  SESSION_COOKIE_NAME,
} from "@/lib/server-lms-service";
import { linkGoogleIdentityToUserInDb } from "@/lib/server-user-security-db";
import {
  CSRF_COOKIE_NAME,
  generateCsrfToken,
  getClientIpFromHeaders,
  getSigningSecret,
  isHttpsRequest,
  MAX_SESSION_TTL_SECONDS,
  readCookieValueFromHeaders,
} from "@/lib/server-security";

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
  const origin = resolveSafeOrigin(request);
  const url = new URL(request.url);
  const oauthErr = url.searchParams.get("error");
  const code = url.searchParams.get("code") || "";
  const returnedState = url.searchParams.get("state") || "";

  const clearTx = (res: NextResponse) => {
    res.cookies.set(OAUTH_TX_COOKIE, "", {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 0,
      secure: isHttpsRequest(request),
    });
    return res;
  };

  if (oauthErr) {
    return clearTx(
      NextResponse.redirect(
        new URL(
          `/login?google_error=${encodeURIComponent(
            `Otorisasi Google dibatalkan (${oauthErr}).`
          )}`,
          origin
        )
      )
    );
  }

  const rawTx = readCookieValueFromHeaders(request.headers, OAUTH_TX_COOKIE) || "";
  const dot = rawTx.indexOf(".");
  if (dot <= 0) {
    return clearTx(
      NextResponse.redirect(
        new URL(
          `/login?google_error=${encodeURIComponent(
            "Sesi OAuth Google kedaluwarsa. Silakan ulangi."
          )}`,
          origin
        )
      )
    );
  }

  const txPayload = rawTx.slice(0, dot);
  const txSig = rawTx.slice(dot + 1);
  const expectedSig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(`oauth:${txPayload}`)
    .digest("base64url");

  const a = Buffer.from(txSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return clearTx(
      NextResponse.redirect(
        new URL(
          `/login?google_error=${encodeURIComponent(
            "Signature transaksi Google OAuth tidak valid."
          )}`,
          origin
        )
      )
    );
  }

  let tx: {
    state: string;
    verifier: string;
    mode: "login" | "connect";
    actorId?: string;
    next?: string;
    exp: number;
  };
  try {
    tx = JSON.parse(Buffer.from(txPayload, "base64url").toString("utf8"));
  } catch {
    return clearTx(NextResponse.redirect(new URL("/login", origin)));
  }

  const errorTargetBase =
    tx.mode === "connect"
      ? tx.next &&
        (tx.next.startsWith("/profile/complete") || tx.next.startsWith("/complete-profile"))
        ? "/profile/complete"
        : "/profile"
      : "/login";

  if (!tx.exp || tx.exp < Math.floor(Date.now() / 1000)) {
    return clearTx(
      NextResponse.redirect(
        new URL(
          `${errorTargetBase}?google_error=${encodeURIComponent(
            "Permintaan OAuth Google melewati batas waktu."
          )}`,
          origin
        )
      )
    );
  }

  if (!returnedState || returnedState !== tx.state || !code) {
    return clearTx(
      NextResponse.redirect(
        new URL(
          `${errorTargetBase}?google_error=${encodeURIComponent(
            "Validasi state CSRF Google OAuth gagal."
          )}`,
          origin
        )
      )
    );
  }

  const config = getGoogleOAuthConfig(origin);
  const exchanged = await exchangeGoogleAuthCode({
    code,
    codeVerifier: tx.verifier,
    config,
  });

  if (!exchanged.ok) {
    return clearTx(
      NextResponse.redirect(
        new URL(
          `${errorTargetBase}?google_error=${encodeURIComponent(exchanged.error)}`,
          origin
        )
      )
    );
  }

  if (tx.mode === "connect") {
    const actor = await resolveAuthenticatedUserFromRequest(request);
    if (!actor || (tx.actorId && actor.id !== tx.actorId)) {
      return clearTx(
        NextResponse.redirect(new URL("/login?reason=session_expired", origin))
      );
    }

    const linked = await linkGoogleIdentityToUserInDb({
      userId: actor.id,
      googleSub: exchanged.identity.sub,
      googleEmail: exchanged.identity.email,
    });

    if (!linked.ok) {
      return clearTx(
        NextResponse.redirect(
          new URL(
            `${errorTargetBase}?google_error=${encodeURIComponent(linked.error)}`,
            origin
          )
        )
      );
    }

    invalidateUserByIdCache(actor.id);
    const nowStr = formatDateTimeNow();
    await appendSingleAuditEntryInDb({
      id: 0,
      userId: actor.id,
      userName: actor.fullName,
      userRole: actor.role,
      actionType: "GOOGLE_ACCOUNT_CONNECTED",
      targetTable: "users",
      entityId: actor.id,
      oldValues: "{}",
      newValues: JSON.stringify({
        googleEmail: exchanged.identity.email,
        connectedAt: nowStr,
      }),
      createdAt: nowStr,
    }).catch(() => undefined);

    const dest = tx.next || errorTargetBase;
    const sep = dest.includes("?") ? "&" : "?";
    return clearTx(
      NextResponse.redirect(
        new URL(
          `${dest}${sep}google_connected=1&google_email=${encodeURIComponent(
            exchanged.identity.email
          )}`,
          origin
        )
      )
    );
  }

  // mode === "login"
  const authRes = await authenticateGoogleUserOnServer({
    googleSub: exchanged.identity.sub,
    googleEmail: exchanged.identity.email,
    ip: getClientIpFromHeaders(request.headers),
    headers: request.headers,
  });

  if (!authRes.ok || !authRes.user || !authRes.token) {
    return clearTx(
      NextResponse.redirect(
        new URL(
          `/login?google_error=${encodeURIComponent(
            authRes.error || "Login Google gagal."
          )}`,
          origin
        )
      )
    );
  }

  const target =
    authRes.user.accountStatus === "Pending Profile Completion" ||
    authRes.user.profileStatus === "Incomplete"
      ? "/profile/complete"
      : tx.next || ROLE_DEFAULT_ROUTES[authRes.user.role] || "/dashboard";

  const isHttps = isHttpsRequest(request);
  const res = NextResponse.redirect(new URL(target, origin));
  res.cookies.set(OAUTH_TX_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
    secure: isHttps,
  });
  res.cookies.set(SESSION_COOKIE_NAME, authRes.token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: MAX_SESSION_TTL_SECONDS,
    secure: isHttps,
  });
  res.cookies.set(CSRF_COOKIE_NAME, generateCsrfToken(), {
    httpOnly: false,
    sameSite: "lax",
    path: "/",
    maxAge: MAX_SESSION_TTL_SECONDS,
    secure: isHttps,
  });
  return res;
}
