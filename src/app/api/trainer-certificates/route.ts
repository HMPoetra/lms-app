import { NextResponse } from "next/server";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import {
  deleteTrainerCertificate,
  generateEligibleTrainerCertificatesBatch,
  getTrainerCertificateImage,
  issueTrainerCertificate,
  issueTrainerCertificatesBulk,
  listTrainerCertificatesForActor,
  revokeTrainerCertificate,
  saveTrainerCertificateImage,
  toggleTrainerCertificateQr,
  updateTrainerCertificate,
} from "@/lib/server-trainer-cert-service";
import {
  isSameOriginRequest,
  rateLimiter,
  readJsonBodyBounded,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }
  if (actor.role === "trainee") {
    return NextResponse.json(
      { ok: false, error: "Akses Sertifikat Pemateri hanya untuk Trainer & Admin." },
      { status: 403 }
    );
  }
  const { searchParams } = new URL(request.url);
  const imageOf = searchParams.get("imageOf") || "";
  if (imageOf) {
    try {
      const img = await getTrainerCertificateImage({ actor, certId: imageOf });
      if (!img) {
        return NextResponse.json(
          { ok: false, error: "Gambar sertifikat belum tersimpan di database." },
          { status: 404 }
        );
      }
      const bytes = Buffer.from(img.imageBase64, "base64");
      const ext = img.mimeType.includes("jpeg") ? "jpg" : img.mimeType.includes("webp") ? "webp" : "png";
      return new NextResponse(bytes, {
        status: 200,
        headers: {
          "Content-Type": img.mimeType,
          "Content-Disposition": `inline; filename="sertifikat-pemateri-${img.certificateId}.${ext}"`,
          "Cache-Control": "no-store",
        },
      });
    } catch (err) {
      console.error("[TRAINER_CERT_IMG_GET_ERROR]", err);
      return NextResponse.json(
        { ok: false, error: "Gagal mengambil gambar sertifikat." },
        { status: 500 }
      );
    }
  }

  const search = searchParams.get("search") || "";
  const category = searchParams.get("category") || "";
  const groupId = searchParams.get("groupId") || "";
  const modeParam = searchParams.get("mode") === "bulk" ? "bulk" : "full";
  try {
    const data = await listTrainerCertificatesForActor({
      actor,
      search,
      category,
      groupId,
      mode: modeParam,
    });
    return NextResponse.json(
      { ok: true, ...data },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[TRAINER_CERT_GET_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal memuat data sertifikat pemateri." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request) || !verifyCsrfDoubleSubmit(request)) {
    return NextResponse.json({ ok: false, error: "Origin tidak diizinkan." }, { status: 403 });
  }
  const actor = await resolveAuthenticatedUserFromRequest(request);
  if (!actor) {
    return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }
  const parsed = await readJsonBodyBounded(request, 2 * 1024 * 1024);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.data as Record<string, unknown>;
  const operation = String(body.operation || "issue").trim();

  const rlKey =
    operation === "save_image"
      ? `tcert-save-img:${actor.id}`
      : `tcert-post:${actor.id}`;
  const rlMax = operation === "save_image" ? 240 : 60;
  const rl = rateLimiter.check(rlKey, rlMax, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ ok: false, error: "Terlalu banyak permintaan." }, { status: 429 });
  }

  if (operation === "save_image") {
    const res = await saveTrainerCertificateImage({
      actor,
      certId: String(body.certId || ""),
      imageDataUrl: String(body.imageDataUrl || ""),
      width: body.width ? Number(body.width) : 1600,
      height: body.height ? Number(body.height) : 900,
    });
    if (!res.ok) {
      return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
    }
    return NextResponse.json(res, { headers: { "Cache-Control": "no-store" } });
  }

  if (operation === "auto_generate") {
    const res = await generateEligibleTrainerCertificatesBatch(actor);
    if (!res.ok) {
      return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
    }
    return NextResponse.json(res, { headers: { "Cache-Control": "no-store" } });
  }

  if (operation === "revoke") {
    const res = await revokeTrainerCertificate({
      actor,
      certId: String(body.certId || ""),
      reason: String(body.reason || ""),
    });
    if (!res.ok) {
      return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
    }
    return NextResponse.json(res, { headers: { "Cache-Control": "no-store" } });
  }

  if (operation === "toggle_qr") {
    const res = await toggleTrainerCertificateQr({
      actor,
      certId: String(body.certId || ""),
      showQrCode: typeof body.showQrCode === "boolean" ? body.showQrCode : undefined,
    });
    if (!res.ok) {
      return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
    }
    return NextResponse.json(res, { headers: { "Cache-Control": "no-store" } });
  }

  if (operation === "delete") {
    const res = await deleteTrainerCertificate({
      actor,
      certId: String(body.certId || ""),
    });
    if (!res.ok) {
      return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
    }
    return NextResponse.json(res, { headers: { "Cache-Control": "no-store" } });
  }

  if (operation === "issue_bulk") {
    const rawItems = Array.isArray(body.items) ? body.items : [];
    const items = rawItems.map((item) => {
      const r = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      return {
        trainerName: typeof r.trainerName === "string" ? r.trainerName : "",
        category: typeof r.category === "string" ? r.category : undefined,
        programTitle: typeof r.programTitle === "string" ? r.programTitle : "",
        materialTitle: typeof r.materialTitle === "string" ? r.materialTitle : "",
        trainingDate: typeof r.trainingDate === "string" ? r.trainingDate : "",
        issuedAt: typeof r.issuedAt === "string" ? r.issuedAt : undefined,
        showQrCode: typeof r.showQrCode === "boolean" ? r.showQrCode : undefined,
      };
    });
    const rawShared =
      body.sharedDefaults && typeof body.sharedDefaults === "object"
        ? (body.sharedDefaults as Record<string, unknown>)
        : {};
    const res = await issueTrainerCertificatesBulk({
      actor,
      items,
      sharedDefaults: {
        groupId: typeof rawShared.groupId === "string" ? rawShared.groupId : undefined,
        category: typeof rawShared.category === "string" ? rawShared.category : undefined,
        showQrCode:
          typeof rawShared.showQrCode === "boolean" ? rawShared.showQrCode : undefined,
        certificateSubtitle:
          typeof rawShared.certificateSubtitle === "string"
            ? rawShared.certificateSubtitle
            : undefined,
        organizationName:
          typeof rawShared.organizationName === "string"
            ? rawShared.organizationName
            : undefined,
        organizerText:
          typeof rawShared.organizerText === "string" ? rawShared.organizerText : undefined,
        roleStatement:
          typeof rawShared.roleStatement === "string" ? rawShared.roleStatement : undefined,
        signerName:
          typeof rawShared.signerName === "string" ? rawShared.signerName : undefined,
        signerTitle:
          typeof rawShared.signerTitle === "string" ? rawShared.signerTitle : undefined,
      },
    });
    if (!res.ok) {
      return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
    }
    return NextResponse.json(res, { status: 201, headers: { "Cache-Control": "no-store" } });
  }

  if (operation === "issue") {
    const res = await issueTrainerCertificate({
      actor,
      groupId: typeof body.groupId === "string" ? body.groupId : undefined,
      speakerMode: body.speakerMode === "custom" ? "custom" : "lms",
      trainerId: typeof body.trainerId === "string" ? body.trainerId : undefined,
      trainerName: typeof body.trainerName === "string" ? body.trainerName : undefined,
      positionTitle: typeof body.positionTitle === "string" ? body.positionTitle : undefined,
      moduleId: body.moduleId ? Number(body.moduleId) : undefined,
      programId: body.programId ? Number(body.programId) : undefined,
      category: typeof body.category === "string" ? body.category : undefined,
      programTitle: typeof body.programTitle === "string" ? body.programTitle : undefined,
      programUrl: typeof body.programUrl === "string" ? body.programUrl : undefined,
      materialTitle: typeof body.materialTitle === "string" ? body.materialTitle : undefined,
      trainingDate: typeof body.trainingDate === "string" ? body.trainingDate : undefined,
      issuedAt: typeof body.issuedAt === "string" ? body.issuedAt : undefined,
      durationHours: body.durationHours ? Number(body.durationHours) : undefined,
      certificateNumber:
        typeof body.certificateNumber === "string" ? body.certificateNumber : undefined,
      certificateSubtitle:
        typeof body.certificateSubtitle === "string" ? body.certificateSubtitle : undefined,
      organizationName:
        typeof body.organizationName === "string" ? body.organizationName : undefined,
      organizerText: typeof body.organizerText === "string" ? body.organizerText : undefined,
      roleStatement: typeof body.roleStatement === "string" ? body.roleStatement : undefined,
      signerName: typeof body.signerName === "string" ? body.signerName : undefined,
      signerTitle: typeof body.signerTitle === "string" ? body.signerTitle : undefined,
      showQrCode: typeof body.showQrCode === "boolean" ? body.showQrCode : undefined,
    });
    if (!res.ok) {
      return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
    }
    return NextResponse.json(res, { status: 201, headers: { "Cache-Control": "no-store" } });
  }

  if (operation === "update") {
    const res = await updateTrainerCertificate({
      actor,
      certId: String(body.certId || ""),
      groupId:
        body.groupId === null
          ? null
          : typeof body.groupId === "string"
            ? body.groupId
            : undefined,
      trainerName: typeof body.trainerName === "string" ? body.trainerName : undefined,
      positionTitle: typeof body.positionTitle === "string" ? body.positionTitle : undefined,
      moduleId: body.moduleId === null ? null : body.moduleId ? Number(body.moduleId) : undefined,
      programId: body.programId === null ? null : body.programId ? Number(body.programId) : undefined,
      category: typeof body.category === "string" ? body.category : undefined,
      programTitle: typeof body.programTitle === "string" ? body.programTitle : undefined,
      programUrl: typeof body.programUrl === "string" ? body.programUrl : undefined,
      materialTitle: typeof body.materialTitle === "string" ? body.materialTitle : undefined,
      trainingDate: typeof body.trainingDate === "string" ? body.trainingDate : undefined,
      issuedAt: typeof body.issuedAt === "string" ? body.issuedAt : undefined,
      durationHours: body.durationHours ? Number(body.durationHours) : undefined,
      certificateNumber:
        typeof body.certificateNumber === "string" ? body.certificateNumber : undefined,
      certificateSubtitle:
        typeof body.certificateSubtitle === "string" ? body.certificateSubtitle : undefined,
      organizationName:
        typeof body.organizationName === "string" ? body.organizationName : undefined,
      organizerText: typeof body.organizerText === "string" ? body.organizerText : undefined,
      roleStatement: typeof body.roleStatement === "string" ? body.roleStatement : undefined,
      signerName: typeof body.signerName === "string" ? body.signerName : undefined,
      signerTitle: typeof body.signerTitle === "string" ? body.signerTitle : undefined,
      showQrCode: typeof body.showQrCode === "boolean" ? body.showQrCode : undefined,
    });
    if (!res.ok) {
      return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
    }
    return NextResponse.json(res, { headers: { "Cache-Control": "no-store" } });
  }

  return NextResponse.json({ ok: false, error: "Operasi tidak dikenali." }, { status: 400 });
}
