import { NextResponse } from "next/server";
import { getEmailProviderConfig } from "@/lib/integrations/email-service";
import { isTurnstileConfigured } from "@/lib/integrations/turnstile";
import { getMinioConfig } from "@/lib/integrations/minio-storage";
import { isSentryConfigured } from "@/lib/integrations/telemetry";
import { getEncryptionStatusMeta } from "@/lib/server-crypto";
import { MAX_SESSION_TTL_SECONDS } from "@/lib/server-security";

export const dynamic = "force-dynamic";

export async function GET() {
  const email = getEmailProviderConfig();
  const minio = getMinioConfig();
  const enc = getEncryptionStatusMeta();

  return NextResponse.json(
    {
      ok: true,
      sessionMaxTtlSeconds: MAX_SESSION_TTL_SECONDS,
      turnstileEnabled: isTurnstileConfigured(),
      turnstileSiteKey: isTurnstileConfigured()
        ? (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "").trim()
        : "",
      emailServiceEnabled: email.provider !== "none",
      emailProvider: email.provider,
      minioEnabled: minio.configured,
      sentryEnabled: isSentryConfigured(),
      umamiEnabled: Boolean(
        (process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID || "").trim() &&
          (process.env.NEXT_PUBLIC_UMAMI_SRC || "").trim()
      ),
      encryptionAlgorithm: enc.algorithm,
      encryptionKeyVersion: enc.activeKeyVersion,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
