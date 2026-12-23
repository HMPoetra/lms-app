/**
 * Cloudflare Turnstile verification helper (100% Free Unlimited Tier).
 * Gracefully degrades to not-required when TURNSTILE_SECRET_KEY / SITE_KEY
 * are not configured in the deployment environment.
 */

export function isTurnstileConfigured(): boolean {
  return Boolean(
    (process.env.TURNSTILE_SECRET_KEY || "").trim() &&
      (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "").trim()
  );
}

export async function verifyTurnstileToken(params: {
  token: string | null | undefined;
  remoteIp?: string;
}): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  const secret = (process.env.TURNSTILE_SECRET_KEY || "").trim();
  const siteKey = (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "").trim();
  if (!secret || !siteKey) {
    return { ok: true, skipped: true };
  }

  const cleanToken = typeof params.token === "string" ? params.token.trim() : "";
  if (!cleanToken) {
    return {
      ok: false,
      error: "Mohon selesaikan verifikasi keamanan Cloudflare Turnstile terlebih dahulu.",
    };
  }

  try {
    const form = new URLSearchParams();
    form.set("secret", secret);
    form.set("response", cleanToken);
    if (params.remoteIp && params.remoteIp !== "direct-client") {
      form.set("remoteip", params.remoteIp);
    }

    const res = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
        signal: AbortSignal.timeout(8_000),
      }
    );
    const json = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      "error-codes"?: string[];
    };
    if (!json.success) {
      return {
        ok: false,
        error: "Verifikasi bot Cloudflare Turnstile gagal atau kedaluwarsa. Muat ulang widget dan coba lagi.",
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: "Layanan verifikasi Cloudflare Turnstile sedang tidak terjangkau.",
    };
  }
}
