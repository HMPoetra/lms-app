import crypto from "node:crypto";

/**
 * Google Identity / OAuth 2.0 + OpenID Connect helper using PKCE S256
 * (no external Google SDK dependency required).
 */

export interface GoogleOAuthConfig {
  configured: boolean;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export function getGoogleOAuthConfig(requestOrigin?: string): GoogleOAuthConfig {
  const clientId = (process.env.GOOGLE_CLIENT_ID || "").trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || "").trim();
  const explicitRedirect = (process.env.GOOGLE_REDIRECT_URI || "").trim();
  const baseOrigin = (
    requestOrigin ||
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.URL ||
    "http://localhost:3000"
  )
    .trim()
    .replace(/\/+$/, "");

  const redirectUri =
    explicitRedirect || `${baseOrigin}/api/auth/google/callback`;

  return {
    configured: Boolean(clientId && clientSecret),
    clientId,
    clientSecret,
    redirectUri,
  };
}

export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto
    .createHash("sha256")
    .update(verifier)
    .digest("base64url");
  return { verifier, challenge };
}

export function buildGoogleAuthorizeUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
  nonce: string;
  codeChallenge: string;
  loginHint?: string;
}): string {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", params.state);
  url.searchParams.set("nonce", params.nonce);
  url.searchParams.set("code_challenge", params.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("access_type", "online");
  url.searchParams.set("prompt", "select_account");
  if (params.loginHint) {
    url.searchParams.set("login_hint", params.loginHint);
  }
  return url.toString();
}

export interface VerifiedGoogleIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  picture?: string;
}

export async function exchangeGoogleAuthCode(params: {
  code: string;
  codeVerifier: string;
  config: GoogleOAuthConfig;
}): Promise<
  | { ok: true; identity: VerifiedGoogleIdentity }
  | { ok: false; error: string }
> {
  if (!params.config.configured) {
    return {
      ok: false,
      error: "Google OAuth 2.0 belum dikonfigurasi (GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET).",
    };
  }

  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code: params.code,
        client_id: params.config.clientId,
        client_secret: params.config.clientSecret,
        redirect_uri: params.config.redirectUri,
        grant_type: "authorization_code",
        code_verifier: params.codeVerifier,
      }).toString(),
      signal: AbortSignal.timeout(12_000),
    });

    const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
      access_token?: string;
      id_token?: string;
      error?: string;
      error_description?: string;
    };
    if (!tokenRes.ok || !tokenJson.access_token) {
      return {
        ok: false,
        error:
          tokenJson.error_description ||
          tokenJson.error ||
          "Gagal menukar authorization code dengan Google.",
      };
    }

    const userRes = await fetch(
      "https://openidconnect.googleapis.com/v1/userinfo",
      {
        headers: {
          Authorization: `Bearer ${tokenJson.access_token}`,
        },
        signal: AbortSignal.timeout(10_000),
      }
    );
    const profile = (await userRes.json().catch(() => ({}))) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    };

    if (!userRes.ok || !profile.sub || !profile.email) {
      return {
        ok: false,
        error: "Gagal membaca profil OpenID Connect dari akun Google Anda.",
      };
    }

    if (profile.email_verified !== true) {
      return {
        ok: false,
        error:
          "Email akun Google belum terverifikasi. Harap verifikasi email Google Anda terlebih dahulu.",
      };
    }

    return {
      ok: true,
      identity: {
        sub: String(profile.sub),
        email: String(profile.email).trim().toLowerCase(),
        emailVerified: true,
        name: profile.name ? String(profile.name) : undefined,
        picture: profile.picture ? String(profile.picture) : undefined,
      },
    };
  } catch (err) {
    console.warn("[GOOGLE_OAUTH_EXCHANGE_WARN]", err);
    return {
      ok: false,
      error: "Koneksi ke layanan Google Identity timeout atau terputus.",
    };
  }
}
