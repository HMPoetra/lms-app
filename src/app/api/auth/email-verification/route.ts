import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { sendEmailVerificationCodeEmail } from "@/lib/integrations/email-service";
import { formatDateTimeNow } from "@/lib/lms-engine";
import { validateEmail } from "@/lib/lms-validation";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import {
  consumeEmailVerificationCodeInDb,
  saveEmailVerificationCodeInDb,
  saveUserEncryptedPiiAndOnboarding,
} from "@/lib/server-user-security-db";
import {
  commitSnapshotCache,
  invalidateUserByIdCache,
  readFullSnapshotFromDb,
} from "@/lib/server-db";
import {
  isSameOriginRequest,
  rateLimiter,
  readJsonBodyBounded,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!isSameOriginRequest(request) || !verifyCsrfDoubleSubmit(request)) {
    return NextResponse.json(
      { ok: false, error: "Validasi origin atau token CSRF gagal." },
      { status: 403 }
    );
  }
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json(
      { ok: false, error: "Sesi autentikasi diperlukan." },
      { status: 401 }
    );
  }

  const rl = rateLimiter.check(`email-verif-send:${actor.id}`, 5, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Terlalu sering meminta kode verifikasi email. Tunggu 1 menit." },
      { status: 429 }
    );
  }

  const parsed = await readJsonBodyBounded(request, 8 * 1024);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });
  }

  const requestedEmail = parsed.data.email || actor.email;
  const emailCheck = validateEmail(requestedEmail);
  if (!emailCheck.ok || !emailCheck.data) {
    return NextResponse.json(
      { ok: false, error: emailCheck.error || "Format email tidak valid." },
      { status: 400 }
    );
  }

  const targetEmail = emailCheck.data;
  const snap = await readFullSnapshotFromDb({ forceFresh: false });
  if (
    snap.users.some(
      (u) => u.id !== actor.id && u.email.toLowerCase() === targetEmail
    )
  ) {
    return NextResponse.json(
      { ok: false, error: `Email "${targetEmail}" sudah digunakan oleh akun lain.` },
      { status: 409 }
    );
  }

  const rawCode = String(crypto.randomInt(100000, 999999));
  await saveEmailVerificationCodeInDb({
    userId: actor.id,
    email: targetEmail,
    rawCode,
    purpose: "profile_verification",
    ttlSeconds: 600,
  });

  const emailRes = await sendEmailVerificationCodeEmail({
    to: targetEmail,
    fullName: actor.fullName,
    code: rawCode,
  });

  return NextResponse.json(
    {
      ok: true,
      email: targetEmail,
      provider: emailRes.provider,
      deliveredViaEmail: emailRes.sent,
      devVerificationCode: !emailRes.sent && emailRes.provider === "none" ? rawCode : undefined,
      message: emailRes.sent
        ? `Kode verifikasi 6 digit telah dikirim ke ${targetEmail}.`
        : `Layanan email eksternal (${emailRes.provider}) belum aktif di server; kode verifikasi sementara ditampilkan untuk verifikasi langsung.`,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

export async function PATCH(request: Request) {
  if (!isSameOriginRequest(request) || !verifyCsrfDoubleSubmit(request)) {
    return NextResponse.json(
      { ok: false, error: "Validasi origin atau token CSRF gagal." },
      { status: 403 }
    );
  }
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json(
      { ok: false, error: "Sesi autentikasi diperlukan." },
      { status: 401 }
    );
  }

  const parsed = await readJsonBodyBounded(request, 8 * 1024);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });
  }
  const emailCheck = validateEmail(parsed.data.email || actor.email);
  const code = String(parsed.data.code || "").trim();
  if (!emailCheck.ok || !emailCheck.data) {
    return NextResponse.json(
      { ok: false, error: emailCheck.error || "Email tidak valid." },
      { status: 400 }
    );
  }
  if (!/^\d{6}$/.test(code)) {
    return NextResponse.json(
      { ok: false, error: "Kode verifikasi harus 6 digit angka." },
      { status: 400 }
    );
  }

  const consumed = await consumeEmailVerificationCodeInDb({
    userId: actor.id,
    email: emailCheck.data,
    rawCode: code,
    purpose: "profile_verification",
  });
  if (!consumed.ok) {
    return NextResponse.json(
      { ok: false, error: consumed.error || "Verifikasi kode gagal." },
      { status: 400 }
    );
  }

  const verifiedAt = formatDateTimeNow();
  await saveUserEncryptedPiiAndOnboarding({
    userId: actor.id,
    email: emailCheck.data,
    phoneNumber: actor.phoneNumber,
    accountStatus: actor.accountStatus || "Active",
    emailVerifiedAt: verifiedAt,
  });
  invalidateUserByIdCache(actor.id);
  const snap = await readFullSnapshotFromDb({ forceFresh: true }).catch(() => null);
  if (snap) {
    commitSnapshotCache({
      ...snap,
      users: snap.users.map((u) =>
        u.id === actor.id
          ? { ...u, email: emailCheck.data!, emailVerifiedAt: verifiedAt }
          : u
      ),
    });
  }

  return NextResponse.json(
    { ok: true, emailVerifiedAt: verifiedAt },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
