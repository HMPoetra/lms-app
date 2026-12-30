import { NextResponse } from "next/server";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import { listTrainerCertificatesForActor } from "@/lib/server-trainer-cert-service";
import { generateTrainerCertificationPdfBytes } from "@/lib/trainer-cert-pdf";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }
  if (actor.role === "trainee") {
    return NextResponse.json({ ok: false, error: "Forbidden." }, { status: 403 });
  }

  const { id } = await context.params;
  const { certificates } = await listTrainerCertificatesForActor({ actor, mode: "bulk" });
  const cert = certificates.find((c) => c.id === id);
  if (!cert) {
    return NextResponse.json(
      { ok: false, error: "Sertifikat pemateri tidak ditemukan." },
      { status: 404 }
    );
  }
  if (actor.role === "trainer" && cert.trainerId !== actor.id) {
    return NextResponse.json({ ok: false, error: "Forbidden." }, { status: 403 });
  }

  const reqUrl = new URL(request.url);
  const origin = `${reqUrl.protocol}//${reqUrl.host}`;
  const verifyUrl = `${origin}/certifications/verify?code=${encodeURIComponent(cert.verificationCode)}`;

  try {
    const pdfBytes = await generateTrainerCertificationPdfBytes({ cert, verifyUrl });
    const safeFileName = cert.certificateNumber.replace(/[^A-Za-z0-9._-]+/g, "-");
    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="Sertifikat-Pemateri-${safeFileName}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("[TRAINER_CERT_PDF_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal menghasilkan file PDF sertifikat pemateri." },
      { status: 500 }
    );
  }
}
