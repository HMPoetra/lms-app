import { scrubSensitiveText } from "../server-crypto";

/**
 * Lightweight PII-scrubbed error telemetry helper compatible with Sentry Free Tier DSN
 * without adding bloated Sentry client/server packages.
 */

interface ParsedSentryDsn {
  storeUrl: string;
  publicKey: string;
}

function parseSentryDsn(dsn: string): ParsedSentryDsn | null {
  try {
    const parsed = new URL(dsn.trim());
    const projectId = parsed.pathname.replace(/^\/+|\/+$/g, "");
    const publicKey = parsed.username;
    if (!publicKey || !projectId) return null;
    const base = `${parsed.protocol}//${parsed.host}`;
    return {
      storeUrl: `${base}/api/${projectId}/store/`,
      publicKey,
    };
  } catch {
    return null;
  }
}

export function isSentryConfigured(): boolean {
  return Boolean(parseSentryDsn(process.env.SENTRY_DSN || ""));
}

export async function captureServerErrorToSentry(
  err: unknown,
  context?: { route?: string; action?: string; role?: string }
): Promise<void> {
  const rawDsn = (process.env.SENTRY_DSN || "").trim();
  const dsn = parseSentryDsn(rawDsn);
  if (!dsn) return;

  const message = scrubSensitiveText(
    err instanceof Error ? err.message : String(err || "Unknown server error")
  );
  const stack = scrubSensitiveText(err instanceof Error && err.stack ? err.stack : "");

  try {
    await fetch(dsn.storeUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Sentry-Auth": `Sentry sentry_version=7, sentry_client=megavision-lms/1.0, sentry_key=${dsn.publicKey}`,
      },
      body: JSON.stringify({
        platform: "node",
        level: "error",
        timestamp: Math.floor(Date.now() / 1000),
        environment: process.env.NODE_ENV || "production",
        message: message.slice(0, 500),
        tags: {
          route: context?.route || "unknown",
          action: context?.action || "none",
          role: context?.role || "anonymous",
        },
        extra: {
          stackPreview: stack.slice(0, 2000),
        },
      }),
      signal: AbortSignal.timeout(4_000),
    });
  } catch {
    // Non-blocking telemetry
  }
}
