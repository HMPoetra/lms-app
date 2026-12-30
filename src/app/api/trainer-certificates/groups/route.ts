import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { formatDateTimeNow } from "@/lib/lms-engine";
import { hasPermission } from "@/lib/lms-rbac";
import { sanitizePlainText } from "@/lib/lms-validation";
import {
  CERT_DEFAULT_ORGANIZATION,
  CERT_DEFAULT_ORGANIZER,
  CERT_DEFAULT_ROLE_STATEMENT,
  CERT_DEFAULT_SIGNER_NAME,
  CERT_DEFAULT_SIGNER_TITLE,
  CERT_DEFAULT_SUBTITLE,
  normalizeTrainerCertCategory,
  normalizeTrainerCertSignerName,
} from "@/lib/certificate-format";
import { resolveAuthenticatedUserFromRequest } from "@/lib/server-lms-service";
import {
  listTrainerCertificatesForActor,
  updateTrainerCertificate,
} from "@/lib/server-trainer-cert-service";
import {
  deleteTrainerCertGroupInStore,
  listRawTrainerCertGroups,
  syncTrainerCertGroupsWithCertificates,
  upsertTrainerCertGroupInStore,
} from "@/lib/server-trainer-cert-groups-store";
import {
  isSameOriginRequest,
  rateLimiter,
  readJsonBodyBounded,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";
import type { TrainerCertificateGroupRecord } from "@/lib/lms-types";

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
  const groupId = (searchParams.get("groupId") || "").trim();

  try {
    const certData = await listTrainerCertificatesForActor({
      actor,
      mode: groupId ? "bulk" : "full",
    });
    const { groups, certificatesWithGroup, storageMode } =
      await syncTrainerCertGroupsWithCertificates({
        certificates: certData.certificates,
        actor,
      });

    if (groupId) {
      const group = groups.find((g) => g.id === groupId) || null;
      if (!group) {
        return NextResponse.json(
          { ok: false, error: "Judul Sertifikat tidak ditemukan." },
          { status: 404 }
        );
      }
      const groupCerts = certificatesWithGroup.filter((c) => c.groupId === groupId);
      return NextResponse.json(
        {
          ok: true,
          storageMode,
          group,
          groups,
          certificates: groupCerts,
          categories: certData.categories,
          nextAutoSerial: certData.nextAutoSerial,
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        storageMode,
        groups,
        categories: certData.categories,
        eligibility: certData.eligibility,
        nextAutoSerial: certData.nextAutoSerial,
        totalCertificates: certificatesWithGroup.length,
        validCertificates: certificatesWithGroup.filter((c) => c.status === "valid").length,
        revokedCertificates: certificatesWithGroup.filter((c) => c.status === "revoked").length,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[TRAINER_CERT_GROUPS_GET_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal memuat daftar Judul Sertifikat Pemateri." },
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
  if (!hasPermission(actor.role, "issue_trainer_certificate")) {
    return NextResponse.json(
      { ok: false, error: "Anda tidak memiliki izin mengelola Judul Sertifikat Pemateri." },
      { status: 403 }
    );
  }
  const rl = rateLimiter.check(`tcert-grp-post:${actor.id}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ ok: false, error: "Terlalu banyak permintaan." }, { status: 429 });
  }

  const parsed = await readJsonBodyBounded(request, 256 * 1024);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.data as Record<string, unknown>;
  const operation = String(body.operation || "").trim();
  const now = formatDateTimeNow();

  try {
    if (operation === "create_group" || operation === "update_group") {
      const title = sanitizePlainText(body.title, 200);
      if (!title) {
        return NextResponse.json(
          { ok: false, error: "Judul Sertifikat wajib diisi." },
          { status: 400 }
        );
      }
      const { groups } = await listRawTrainerCertGroups();
      const groupIdRaw = sanitizePlainText(body.groupId, 80);
      const existing =
        operation === "update_group" ? groups.find((g) => g.id === groupIdRaw) : undefined;
      if (operation === "update_group" && !existing) {
        return NextResponse.json(
          { ok: false, error: "Judul Sertifikat tidak ditemukan." },
          { status: 404 }
        );
      }
      const dup = groups.find(
        (g) =>
          g.id !== existing?.id &&
          g.title.trim().toLowerCase() === title.toLowerCase()
      );
      if (dup) {
        return NextResponse.json(
          { ok: false, error: `Judul Sertifikat "${title}" sudah ada.` },
          { status: 409 }
        );
      }

      const category = normalizeTrainerCertCategory(sanitizePlainText(body.category, 120));
      const record: TrainerCertificateGroupRecord = {
        id: existing?.id || `tcgrp-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
        title,
        category,
        description: sanitizePlainText(body.description, 600) || undefined,
        defaultProgramTitle: sanitizePlainText(body.defaultProgramTitle, 200) || undefined,
        defaultSubtitle:
          sanitizePlainText(body.defaultSubtitle, 120) ||
          existing?.defaultSubtitle ||
          CERT_DEFAULT_SUBTITLE,
        defaultOrganizationName:
          sanitizePlainText(body.defaultOrganizationName, 200) ||
          existing?.defaultOrganizationName ||
          CERT_DEFAULT_ORGANIZATION,
        defaultOrganizerText:
          sanitizePlainText(body.defaultOrganizerText, 240) ||
          existing?.defaultOrganizerText ||
          CERT_DEFAULT_ORGANIZER,
        defaultRoleStatement:
          sanitizePlainText(body.defaultRoleStatement, 200) ||
          existing?.defaultRoleStatement ||
          CERT_DEFAULT_ROLE_STATEMENT,
        defaultSignerName: normalizeTrainerCertSignerName(
          sanitizePlainText(body.defaultSignerName, 160) || existing?.defaultSignerName
        ),
        defaultSignerTitle:
          sanitizePlainText(body.defaultSignerTitle, 160) ||
          existing?.defaultSignerTitle ||
          CERT_DEFAULT_SIGNER_TITLE,
        defaultShowQr:
          body.defaultShowQr !== undefined
            ? Boolean(body.defaultShowQr)
            : existing?.defaultShowQr ?? true,
        createdBy: existing?.createdBy || actor.id,
        createdByName: existing?.createdByName || actor.fullName,
        updatedBy: actor.id,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      await upsertTrainerCertGroupInStore(record);
      return NextResponse.json(
        { ok: true, group: record },
        { status: operation === "create_group" ? 201 : 200 }
      );
    }

    if (operation === "delete_group") {
      if (!hasPermission(actor.role, "delete_trainer_certificate") && actor.role !== "admin") {
        return NextResponse.json(
          { ok: false, error: "Hanya Admin / Kepala Admin yang dapat menghapus Judul Sertifikat." },
          { status: 403 }
        );
      }
      const groupId = sanitizePlainText(body.groupId, 80);
      if (!groupId) {
        return NextResponse.json({ ok: false, error: "ID Judul wajib diisi." }, { status: 400 });
      }
      await deleteTrainerCertGroupInStore(groupId);
      return NextResponse.json({ ok: true });
    }

    if (operation === "move_cert_to_group") {
      const certId = sanitizePlainText(body.certId, 80);
      const targetGroupId = sanitizePlainText(body.groupId, 80);
      if (!certId || !targetGroupId) {
        return NextResponse.json(
          { ok: false, error: "Sertifikat dan Judul tujuan wajib dipilih." },
          { status: 400 }
        );
      }
      const { groups } = await listRawTrainerCertGroups();
      const targetGroup = groups.find((g) => g.id === targetGroupId);
      if (!targetGroup) {
        return NextResponse.json(
          { ok: false, error: "Judul Sertifikat tujuan tidak ditemukan." },
          { status: 404 }
        );
      }
      const res = await updateTrainerCertificate({
        actor,
        certId,
        groupId: targetGroup.id,
        category: targetGroup.category,
      });
      if (!res.ok) {
        return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
      }
      return NextResponse.json({ ok: true, certificate: res.certificate });
    }

    return NextResponse.json({ ok: false, error: "Operasi tidak dikenal." }, { status: 400 });
  } catch (err) {
    console.error("[TRAINER_CERT_GROUPS_POST_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal memproses perubahan Judul Sertifikat." },
      { status: 500 }
    );
  }
}
