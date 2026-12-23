/**
 * Transactional Email Adapter prioritizing Free Tiers:
 * - Resend Free Tier: 3,000 emails/month, 100 emails/UTC day
 * - Brevo Free Tier: 300 emails/day
 * Falls back cleanly to in-app non-production preview when API keys are absent.
 * Privacy rule: NEVER transmit raw NIK, passwords, or sensitive PII in email bodies.
 */

export type EmailProviderId = "resend" | "brevo" | "none";

export interface EmailSendResult {
  sent: boolean;
  provider: EmailProviderId;
  messageId?: string;
  fallbackPreview?: string;
  error?: string;
}

export function getEmailProviderConfig(): {
  provider: EmailProviderId;
  fromAddress: string;
  fromName: string;
  resendKey: string;
  brevoKey: string;
} {
  const mode = (process.env.EMAIL_PROVIDER || "auto").trim().toLowerCase();
  const resendKey = (process.env.RESEND_API_KEY || "").trim();
  const brevoKey = (process.env.BREVO_API_KEY || "").trim();
  const fromAddress = (
    process.env.EMAIL_FROM_ADDRESS || "noreply@megavision.net.id"
  ).trim();
  const fromName = (
    process.env.EMAIL_FROM_NAME || "MEGAVISION Training Center LMS"
  ).trim();

  let provider: EmailProviderId = "none";
  if (mode === "resend" && resendKey) provider = "resend";
  else if (mode === "brevo" && brevoKey) provider = "brevo";
  else if (resendKey) provider = "resend";
  else if (brevoKey) provider = "brevo";

  return { provider, fromAddress, fromName, resendKey, brevoKey };
}

function escapeHtmlBasic(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function sendTransactionalEmail(params: {
  to: string;
  toName?: string;
  subject: string;
  html: string;
  text: string;
}): Promise<EmailSendResult> {
  const cfg = getEmailProviderConfig();

  if (cfg.provider === "resend") {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfg.resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: `${cfg.fromName} <${cfg.fromAddress}>`,
          to: [params.to],
          subject: params.subject,
          html: params.html,
          text: params.text,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await res.json().catch(() => ({}))) as {
        id?: string;
        message?: string;
      };
      if (!res.ok) {
        return {
          sent: false,
          provider: "resend",
          error: json.message || `Resend HTTP ${res.status}`,
        };
      }
      return { sent: true, provider: "resend", messageId: json.id };
    } catch (err) {
      return {
        sent: false,
        provider: "resend",
        error: err instanceof Error ? err.message : "Resend timeout",
      };
    }
  }

  if (cfg.provider === "brevo") {
    try {
      const res = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "api-key": cfg.brevoKey,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          sender: { name: cfg.fromName, email: cfg.fromAddress },
          to: [{ email: params.to, name: params.toName || params.to }],
          subject: params.subject,
          htmlContent: params.html,
          textContent: params.text,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await res.json().catch(() => ({}))) as {
        messageId?: string;
        message?: string;
      };
      if (!res.ok) {
        return {
          sent: false,
          provider: "brevo",
          error: json.message || `Brevo HTTP ${res.status}`,
        };
      }
      return { sent: true, provider: "brevo", messageId: json.messageId };
    } catch (err) {
      return {
        sent: false,
        provider: "brevo",
        error: err instanceof Error ? err.message : "Brevo timeout",
      };
    }
  }

  return {
    sent: false,
    provider: "none",
    fallbackPreview: params.text,
  };
}

export async function sendAccountOnboardingInviteEmail(params: {
  to: string;
  fullName: string;
  username?: string;
  roleLabel: string;
  loginUrl: string;
  hasInitialModules: boolean;
}): Promise<EmailSendResult> {
  const safeName = escapeHtmlBasic(params.fullName);
  const safeRole = escapeHtmlBasic(params.roleLabel);
  const safeUrl = escapeHtmlBasic(params.loginUrl);
  const safeLoginId = escapeHtmlBasic(params.username ? `${params.to} / @${params.username}` : params.to);

  const subject = "Aktivasi Akun — MEGAVISION Training Center LMS";
  const text = [
    `Halo ${params.fullName},`,
    "",
    `Akun ${params.roleLabel} Anda di MEGAVISION Training Center LMS telah dibuat oleh Administrator.`,
    `Identitas Login: ${params.username ? `${params.to} (atau username: ${params.username})` : params.to}`,
    `Portal Login: ${params.loginUrl}`,
    "",
    "Langkah selanjutnya:",
    "1. Masuk ke portal LMS menggunakan kredensial awal dari Admin.",
    "2. Lengkapi data wajib (NIK, Verifikasi Email, No. WhatsApp, Foto Profil) untuk aktivasi akun.",
    params.hasInitialModules
      ? "3. Modul pelatihan awal sudah ditugaskan untuk Anda dan siap diakses setelah profil aktif."
      : "3. Setelah aktif, modul pembelajaran dapat diakses sesuai penugasan Admin/Trainer.",
  ].join("\n");

  const html = `<div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#0f172a;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;">
    <h2 style="margin:0 0 12px;font-size:18px;color:#0f172a;">Aktivasi Akun MEGAVISION LMS</h2>
    <p style="font-size:14px;line-height:1.6;">Halo <strong>${safeName}</strong>,</p>
    <p style="font-size:14px;line-height:1.6;">Akun <strong>${safeRole}</strong> Anda telah dibuat. Identitas login Anda: <code>${safeLoginId}</code>.</p>
    <p style="font-size:14px;line-height:1.6;">Silakan login dan lengkapi profil wajib (NIK, verifikasi email, WhatsApp, dan foto profil) agar akses LMS aktif sepenuhnya.</p>
    <p style="margin:20px 0;"><a href="${safeUrl}" style="display:inline-block;padding:10px 18px;background:#2563eb;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;font-size:14px;">Buka Portal Login LMS</a></p>
    <p style="font-size:12px;color:#64748b;">Demi keamanan dan kepatuhan UU PDP, kata sandi awal tidak dikirim ulang melalui email ini.</p>
  </div>`;

  return sendTransactionalEmail({
    to: params.to,
    toName: params.fullName,
    subject,
    html,
    text,
  });
}

export async function sendEmailVerificationCodeEmail(params: {
  to: string;
  fullName: string;
  code: string;
}): Promise<EmailSendResult> {
  const safeName = escapeHtmlBasic(params.fullName);
  const safeCode = escapeHtmlBasic(params.code);
  const subject = `Kode Verifikasi Email (${params.code}) — MEGAVISION LMS`;
  const text = `Halo ${params.fullName},\n\nKode verifikasi email MEGAVISION LMS Anda adalah: ${params.code}\nBerlaku selama 10 menit. Jangan bagikan kode ini kepada siapa pun.`;
  const html = `<div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#0f172a;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;">
    <h2 style="margin:0 0 12px;font-size:18px;">Verifikasi Kepemilikan Email</h2>
    <p style="font-size:14px;line-height:1.6;">Halo <strong>${safeName}</strong>, gunakan kode berikut untuk menyelesaikan aktivasi profil LMS Anda:</p>
    <div style="margin:18px 0;padding:14px 20px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;text-align:center;font-size:28px;font-weight:700;letter-spacing:6px;color:#1e293b;">${safeCode}</div>
    <p style="font-size:12px;color:#64748b;">Kode berlaku 10 menit. Abaikan email ini jika Anda tidak meminta verifikasi.</p>
  </div>`;

  return sendTransactionalEmail({
    to: params.to,
    toName: params.fullName,
    subject,
    html,
    text,
  });
}
