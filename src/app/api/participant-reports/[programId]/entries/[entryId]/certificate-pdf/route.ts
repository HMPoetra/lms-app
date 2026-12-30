import { NextResponse } from "next/server";
import { hasPermission } from "@/lib/lms-rbac";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import { getParticipantReportDetailForActor } from "@/lib/server-participant-reports-store";
import { generateParticipantCertificatePdfBytes } from "@/lib/participant-reports-pdf";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ programId: string; entryId: string }> }
) {
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }
  if (!hasPermission(actor.role, "view_participant_reports")) {
    return NextResponse.json({ ok: false, error: "Forbidden." }, { status: 403 });
  }

  const { programId, entryId } = await context.params;
  const detail = await getParticipantReportDetailForActor({
    actor,
    programId: decodeURIComponent(programId),
  });
  if (!detail) {
    return NextResponse.json(
      { ok: false, error: "Program atau sertifikat tidak ditemukan / di luar akses Anda." },
      { status: 404 }
    );
  }

  const entry = detail.entries.find((e) => e.id === decodeURIComponent(entryId));
  if (!entry) {
    return NextResponse.json(
      { ok: false, error: "Data sertifikat peserta tidak ditemukan atau akses ditolak." },
      { status: 403 }
    );
  }

  const metrics = detail.metricsByEntryId[entry.id];
  const reqUrl = new URL(request.url);
  const origin = `${reqUrl.protocol}//${reqUrl.host}`;
  const verifyUrl = `${origin}/?serial=${encodeURIComponent(
    entry.certificateNumber || entry.verificationCode || entry.id
  )}#cek-sertifikat`;

  try {
    const pdfBytes = await generateParticipantCertificatePdfBytes({
      program: detail.program,
      entry,
      metrics,
      verifyUrl,
    });
    const safeName = (entry.certificateNumber || entry.fullName).replace(
      /[^A-Za-z0-9._-]+/g,
      "-"
    );
    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="Sertifikat-Peserta-${safeName}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("[PARTICIPANT_CERT_PDF_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal membuat PDF sertifikat peserta." },
      { status: 500 }
    );
  }
}
