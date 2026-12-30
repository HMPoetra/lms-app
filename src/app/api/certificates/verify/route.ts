import { NextResponse } from "next/server";
import { getFullServerSnapshot } from "@/lib/server-lms-service";
import { findParticipantReportCertByCodePublic } from "@/lib/server-participant-reports-store";
import { getGradeLetterAndPredicate } from "@/lib/lms-engine";
import { validateCertificateSerialQuery } from "@/lib/lms-validation";
import {
  getClientIpFromHeaders,
  rateLimiter,
  serverCache,
} from "@/lib/server-security";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const clientIp = getClientIpFromHeaders(request.headers);
  const { searchParams } = new URL(request.url);
  const rawSerial = searchParams.get("serial") || "";
  const validated = validateCertificateSerialQuery(rawSerial);
  if (!validated.ok || !validated.data) {
    return NextResponse.json(
      {
        valid: false,
        status: "invalid_format",
        error: validated.error || "Format nomor seri sertifikat tidak valid.",
      },
      { status: 400 }
    );
  }

  const serial = validated.data;
  const cacheKey = `cert:${serial}`;
  const cached = serverCache.get<Record<string, unknown>>(cacheKey);
  if (cached) {
    const cachedRl = rateLimiter.check(`cert-verify-cached:${clientIp}`, 3000, 60_000);
    if (!cachedRl.allowed) {
      return NextResponse.json(
        { valid: false, status: "rate_limited", error: "Terlalu banyak permintaan verifikasi." },
        { status: 429 }
      );
    }
    return NextResponse.json(cached.value, {
      status: cached.value.status === "not_found" ? 404 : 200,
      headers: {
        ETag: cached.etag,
        "Cache-Control": "public, max-age=5, stale-while-revalidate=15",
      },
    });
  }

  // Strictly rate-limit uncached serial lookups per IP and globally to deter enumeration
  const missIpRl = rateLimiter.check(`cert-verify:${clientIp}`, 120, 60_000);
  const missGlobalRl = rateLimiter.check("cert-verify-global-miss", 200, 60_000);
  const blockedMiss = !missIpRl.allowed ? missIpRl : !missGlobalRl.allowed ? missGlobalRl : null;
  if (blockedMiss) {
    return NextResponse.json(
      { valid: false, status: "rate_limited", error: "Terlalu banyak permintaan verifikasi." },
      {
        status: 429,
        headers: {
          "Retry-After": String(Math.max(1, Math.ceil((blockedMiss.resetAtMs - Date.now()) / 1000))),
        },
      }
    );
  }

  try {
    const snapshot = await getFullServerSnapshot();
    const matched = snapshot.enrollments.find(
      (e) =>
        e.certificateNumber &&
        e.certificateNumber.toUpperCase() === serial
    );

    if (!matched) {
      const prCert = await findParticipantReportCertByCodePublic(serial).catch(() => null);
      if (prCert) {
        const isRevoked = prCert.entry.certificateStatus === "revoked";
        const isValid = prCert.entry.certificateStatus === "valid";
        const gradeMeta = getGradeLetterAndPredicate(prCert.finalScore);
        const payload = {
          valid: isValid,
          revoked: isRevoked,
          status: isRevoked ? "revoked" : isValid ? "valid" : "inactive",
          serial: prCert.entry.certificateNumber || serial,
          message: isRevoked
            ? `Sertifikat "${prCert.entry.certificateNumber}" telah DICABUT (${prCert.entry.certificateRevokedReason || "Kebijakan Training Center"}).`
            : `Sertifikat resmi terverifikasi atas nama ${prCert.entry.fullName}.`,
          certificate: {
            serialNumber: prCert.entry.certificateNumber || serial,
            certificateNumber: prCert.entry.certificateNumber || serial,
            holderName: prCert.entry.fullName,
            fullName: prCert.entry.fullName,
            moduleCode: prCert.program.programCode || "-",
            moduleTitle: prCert.program.subtitle || prCert.program.title,
            companyName: prCert.program.scoringConfig.organizationName || "MEGAVISION",
            placementName: prCert.entry.soName || "-",
            hours: 0,
            finalGrade: prCert.finalScore,
            letter: gradeMeta.letter,
            predicate: prCert.category,
            isPassed: prCert.status === "Done",
            certificateStatus: prCert.entry.certificateStatus,
            certificateIssuedAt: prCert.entry.certificateIssuedAt,
            certificateRevokedReason: prCert.entry.certificateRevokedReason,
          },
          verificationSource: "supabase",
        };
        const { etag } = serverCache.set(cacheKey, payload, 5000);
        return NextResponse.json(payload, { status: 200, headers: { ETag: etag } });
      }

      const payload = {
        valid: false,
        revoked: false,
        status: "not_found",
        serial,
        message: `Nomor seri sertifikat "${serial}" tidak ditemukan dalam registri resmi MEGAVISION LMS.`,
        verificationSource: "supabase",
      };
      const { etag } = serverCache.set(cacheKey, payload, 5000);
      return NextResponse.json(payload, { status: 404, headers: { ETag: etag } });
    }

    const mod = snapshot.modules.find((m) => m.id === matched.moduleId);
    const company = snapshot.companies.find((c) => c.id === matched.companyId);
    const placement = snapshot.placements.find((p) => p.id === matched.placementId);
    const isRevoked = matched.certificateStatus === "revoked";
    const isValid =
      !isRevoked &&
      matched.status === "Completed" &&
      matched.isPassed &&
      matched.certificateStatus === "valid";
    const gradeMeta = getGradeLetterAndPredicate(matched.finalGrade);

    const payload = {
      valid: isValid,
      revoked: isRevoked,
      status: isRevoked ? "revoked" : isValid ? "valid" : "inactive",
      serial: matched.certificateNumber,
      message: isRevoked
        ? `Sertifikat "${matched.certificateNumber}" telah DICABUT (${matched.certificateRevokedReason || "Kebijakan Training Center"}).`
        : isValid
          ? `Sertifikat resmi terverifikasi atas nama ${matched.fullName}.`
          : `Sertifikat belum aktif atau status enrollment ${matched.status}.`,
      certificate: {
        serialNumber: matched.certificateNumber,
        certificateNumber: matched.certificateNumber,
        holderName: matched.fullName,
        fullName: matched.fullName,
        moduleCode: mod?.moduleCode || "-",
        moduleTitle: mod?.moduleTitle || "-",
        companyName: company?.companyName || "MEGAVISION",
        placementName: placement?.placementName || "-",
        hours: matched.hours,
        finalGrade: matched.finalGrade,
        letter: gradeMeta.letter,
        predicate: gradeMeta.predicate,
        isPassed: matched.isPassed,
        certificateStatus: matched.certificateStatus || (isValid ? "valid" : "revoked"),
        certificateIssuedAt: matched.certificateIssuedAt,
        certificateRevokedAt: matched.certificateRevokedAt,
        certificateRevokedReason: matched.certificateRevokedReason,
      },
      verificationSource: "supabase",
    };

    const { etag } = serverCache.set(cacheKey, payload, 5000);
    return NextResponse.json(payload, {
      status: 200,
      headers: {
        ETag: etag,
        "Cache-Control": "public, max-age=5, stale-while-revalidate=15",
      },
    });
  } catch {
    return NextResponse.json(
      {
        valid: false,
        revoked: false,
        status: "server_error",
        error: "Gagal memverifikasi sertifikat pada database server.",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
