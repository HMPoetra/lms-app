import { NextResponse } from "next/server";
import {
  executeLmsServerAction,
  getScopedStateForUser,
  resolveAuthenticatedUserFromRequest,
} from "@/lib/server-lms-service";
import {
  getApprovalEntityActionUrl,
  notifyLibraryApprovalChange,
  appendApprovalHistoryInSnapshot,
} from "@/lib/server-actions-approval";
import {
  normalizeApprovalStatus,
  requiresApprovalReason,
  resolveModuleApprovalStatus,
  resolveProgramApprovalStatus,
  resolveQuizPackageApprovalStatus,
} from "@/lib/lms-approval";
import { hasPermission } from "@/lib/lms-rbac";
import { ApprovalEntityType, ApprovalStatus } from "@/lib/lms-types";
import {
  commitSnapshotCache,
  readFullSnapshotFromDb,
  writeSnapshotIntoDb,
} from "@/lib/server-db";
import {
  listAllLibraryItemsForGovernance,
  reviewLibraryItemApproval,
} from "@/lib/server-library-service";
import { sanitizePlainText } from "@/lib/lms-validation";
import {
  isSameOriginRequest,
  readJsonBodyBounded,
  verifyCsrfDoubleSubmit,
} from "@/lib/server-security";
import { rebuildLocalKbIndex } from "@/lib/kb-extractor";

export const dynamic = "force-dynamic";

export interface UnifiedApprovalQueueItem {
  key: string;
  entityType: ApprovalEntityType;
  entityId: string;
  title: string;
  subtitle: string;
  categoryLabel: string;
  approvalStatus: ApprovalStatus;
  ownerId: string;
  ownerName: string;
  submittedBy?: string;
  submittedByName?: string;
  submittedAt?: string;
  verifiedBy?: string;
  verifiedByName?: string;
  verifiedAt?: string;
  rejectionReason?: string;
  approvalNotes?: string;
  actionUrl: string;
  metadata: Record<string, string | number | boolean | undefined>;
}

export async function GET(request: Request) {
  let actor;
  try {
    actor = await resolveAuthenticatedUserFromRequest(request);
  } catch {
    return NextResponse.json({ ok: false, error: "Gagal memverifikasi sesi login." }, { status: 500 });
  }
  if (!actor) {
    return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }
  if (actor.role === "trainee") {
    return NextResponse.json({ ok: false, error: "Akses ditolak untuk peran Trainee." }, { status: 403 });
  }

  try {
    const [{ snapshot }, libraryItems] = await Promise.all([
      getScopedStateForUser(actor),
      listAllLibraryItemsForGovernance(actor),
    ]);

    const userMap = new Map(snapshot.users.map((u) => [u.id, u]));
    const trainingNameMap = new Map(snapshot.trainingNames.map((t) => [t.id, t.trainingTitle]));
    const items: UnifiedApprovalQueueItem[] = [];

    for (const mod of snapshot.modules) {
      const ownerId = mod.ownerTrainerId || mod.createdBy || "";
      if (actor.role === "trainer" && ownerId !== actor.id && mod.createdBy !== actor.id) {
        continue;
      }
      const status = resolveModuleApprovalStatus(mod);
      const materialsCount = snapshot.materials.filter((m) => m.moduleId === mod.id).length;
      items.push({
        key: `module:${mod.id}`,
        entityType: "module",
        entityId: String(mod.id),
        title: mod.moduleTitle,
        subtitle: `${mod.moduleCode} • ${trainingNameMap.get(mod.trainingNameId) || "Pelatihan"}`,
        categoryLabel: mod.category || "Modul Pelatihan",
        approvalStatus: status,
        ownerId,
        ownerName: userMap.get(ownerId)?.fullName || "-",
        submittedBy: mod.submittedBy,
        submittedByName: mod.submittedBy ? userMap.get(mod.submittedBy)?.fullName : undefined,
        submittedAt: mod.submittedForReviewAt,
        verifiedBy: mod.verifiedBy,
        verifiedByName: mod.verifiedBy ? userMap.get(mod.verifiedBy)?.fullName || mod.verifiedBy : undefined,
        verifiedAt: mod.verifiedAt,
        rejectionReason: mod.rejectionReason,
        approvalNotes: mod.approvalNotes,
        actionUrl: getApprovalEntityActionUrl("module", mod.id),
        metadata: {
          materialsCount,
          standardHours: mod.standardHours,
          passingGrade: mod.passingGrade,
          audienceMode: mod.invitedAudience?.mode || "all",
        },
      });
    }

    for (const prog of snapshot.tieredPrograms || []) {
      const ownerId = prog.ownerTrainerId || prog.createdBy || "";
      if (actor.role === "trainer" && ownerId !== actor.id && prog.createdBy !== actor.id) {
        continue;
      }
      const status = resolveProgramApprovalStatus(prog);
      items.push({
        key: `program:${prog.id}`,
        entityType: "program",
        entityId: String(prog.id),
        title: prog.title,
        subtitle: `${prog.programCode} • ${prog.targetLevel || "Future Leader"}`,
        categoryLabel: prog.category || "Megavision Future Leader",
        approvalStatus: status,
        ownerId,
        ownerName: userMap.get(ownerId)?.fullName || "-",
        submittedBy: prog.submittedBy,
        submittedByName: prog.submittedBy ? userMap.get(prog.submittedBy)?.fullName : undefined,
        submittedAt: prog.submittedForReviewAt,
        verifiedBy: prog.verifiedBy,
        verifiedByName: prog.verifiedBy ? userMap.get(prog.verifiedBy)?.fullName || prog.verifiedBy : undefined,
        verifiedAt: prog.verifiedAt,
        rejectionReason: prog.rejectionReason,
        approvalNotes: prog.approvalNotes,
        actionUrl: getApprovalEntityActionUrl("program", prog.id),
        metadata: {
          sessionsCount: prog.sessions?.length || 0,
          programStatus: prog.status,
          audienceMode: prog.invitedAudience?.mode || "all",
        },
      });
    }

    for (const pkg of snapshot.quizPackages) {
      const ownerId = pkg.createdBy || "";
      if (actor.role === "trainer" && ownerId && ownerId !== actor.id) {
        const modOwner = (pkg.linkedModuleIds || []).some((mid) => {
          const mod = snapshot.modules.find((m) => m.id === mid);
          return mod && (mod.ownerTrainerId === actor.id || mod.createdBy === actor.id);
        });
        if (!modOwner) continue;
      }
      const status = resolveQuizPackageApprovalStatus(pkg);
      items.push({
        key: `quiz:${pkg.id}`,
        entityType: "quiz",
        entityId: pkg.id,
        title: pkg.title,
        subtitle: `${pkg.category}${pkg.activityType ? ` • ${pkg.activityType}` : ""}${pkg.difficulty ? ` • ${pkg.difficulty}` : ""}`,
        categoryLabel: "Assessment / Evaluasi",
        approvalStatus: status,
        ownerId,
        ownerName: (ownerId && userMap.get(ownerId)?.fullName) || "Instruktur / Admin",
        submittedBy: pkg.submittedBy,
        submittedByName: pkg.submittedBy ? userMap.get(pkg.submittedBy)?.fullName : undefined,
        submittedAt: pkg.submittedForReviewAt,
        verifiedBy: pkg.verifiedBy,
        verifiedByName: pkg.verifiedBy ? userMap.get(pkg.verifiedBy)?.fullName || pkg.verifiedBy : undefined,
        verifiedAt: pkg.verifiedAt,
        rejectionReason: pkg.rejectionReason,
        approvalNotes: pkg.approvalNotes,
        actionUrl: getApprovalEntityActionUrl("quiz", pkg.id),
        metadata: {
          passingGrade: pkg.passingGrade,
          estimatedMinutes: pkg.estimatedMinutes,
          linkedModules: (pkg.linkedModuleIds || []).length,
        },
      });
    }

    for (const lib of libraryItems) {
      if (actor.role === "trainer" && lib.createdBy && lib.createdBy !== actor.id) {
        continue;
      }
      const status = normalizeApprovalStatus(lib.approvalStatus, "Approved");
      items.push({
        key: `library:${lib.id}`,
        entityType: "library",
        entityId: String(lib.id),
        title: lib.title,
        subtitle: `${lib.category} • ${lib.division || "Semua Departemen"}`,
        categoryLabel: "Pustaka Kerja & SOP",
        approvalStatus: status,
        ownerId: lib.createdBy || "",
        ownerName: (lib.createdBy && userMap.get(lib.createdBy)?.fullName) || lib.createdByName || "Admin",
        submittedBy: lib.submittedBy || lib.createdBy,
        submittedByName: lib.submittedBy ? userMap.get(lib.submittedBy)?.fullName : lib.createdByName,
        verifiedBy: lib.verifiedBy,
        verifiedByName: lib.verifiedBy ? userMap.get(lib.verifiedBy)?.fullName || lib.verifiedBy : undefined,
        verifiedAt: lib.verifiedAt,
        rejectionReason: lib.rejectionReason,
        actionUrl: getApprovalEntityActionUrl("library", lib.id),
        metadata: {
          category: lib.category,
          targetJobLevelId: lib.targetJobLevelId ?? undefined,
        },
      });
    }

    const summary = {
      total: items.length,
      draft: items.filter((i) => i.approvalStatus === "Draft").length,
      pendingApproval: items.filter((i) => i.approvalStatus === "Pending Approval").length,
      underReview: items.filter((i) => i.approvalStatus === "Under Review").length,
      revisionRequired: items.filter((i) => i.approvalStatus === "Revision Required").length,
      approved: items.filter((i) => i.approvalStatus === "Approved").length,
      rejected: items.filter((i) => i.approvalStatus === "Rejected").length,
      archived: items.filter((i) => i.approvalStatus === "Archived").length,
      pendingActionCount: items.filter(
        (i) => i.approvalStatus === "Pending Approval" || i.approvalStatus === "Under Review"
      ).length,
    };

    const histories = [...(snapshot.approvalHistories || [])].sort(
      (a, b) => b.id - a.id
    );

    return NextResponse.json(
      { ok: true, items, histories, summary },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[APPROVAL_GET_ERROR]", err);
    return NextResponse.json(
      { ok: false, error: "Gagal memuat antrean persetujuan Head Admin." },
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
  if (actor.role === "trainee") {
    return NextResponse.json({ ok: false, error: "Trainee tidak memiliki akses ke workflow approval." }, { status: 403 });
  }

  const parsed = await readJsonBodyBounded(request, 256 * 1024);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.data as Record<string, unknown>;
  const operation = String(body.operation || "").trim();
  const entityType = String(body.entityType || "").trim() as ApprovalEntityType;
  const entityId = String(body.entityId ?? "").trim();
  const reason = sanitizePlainText(body.reason, 500);
  const notes = sanitizePlainText(body.notes, 500);

  if (!entityId || !["module", "program", "quiz", "library"].includes(entityType)) {
    return NextResponse.json({ ok: false, error: "Parameter entitas approval tidak valid." }, { status: 400 });
  }

  if (entityType === "library") {
    const libId = Number(entityId);
    if (!Number.isInteger(libId) || libId <= 0) {
      return NextResponse.json({ ok: false, error: "ID Pustaka Kerja tidak valid." }, { status: 400 });
    }
    let toStatus: ApprovalStatus = "Pending Approval";
    if (operation === "submit") {
      if (!hasPermission(actor.role, "submit_for_approval") && !hasPermission(actor.role, "manage_library")) {
        return NextResponse.json({ ok: false, error: "Izin pengajuan ditolak." }, { status: 403 });
      }
      toStatus = "Pending Approval";
    } else if (operation === "restore_draft") {
      toStatus = "Draft";
    } else if (operation === "start_review") {
      if (!hasPermission(actor.role, "review_approval")) {
        return NextResponse.json({ ok: false, error: "Hanya Head Admin yang dapat memulai peninjauan." }, { status: 403 });
      }
      toStatus = "Under Review";
    } else if (operation === "decide") {
      if (!hasPermission(actor.role, "review_approval")) {
        return NextResponse.json({ ok: false, error: "Hanya Head Admin yang berwenang memutus approval." }, { status: 403 });
      }
      toStatus = normalizeApprovalStatus(String(body.toStatus || ""), "Approved");
      if (requiresApprovalReason(toStatus) && !reason) {
        return NextResponse.json({ ok: false, error: "Alasan penolakan atau catatan revisi wajib diisi." }, { status: 400 });
      }
    } else {
      return NextResponse.json({ ok: false, error: "Operasi approval tidak valid." }, { status: 400 });
    }

    const res = await reviewLibraryItemApproval({
      actor,
      id: libId,
      toStatus,
      reason: reason || notes || undefined,
    });
    if (!res.ok) {
      return NextResponse.json({ ok: false, error: res.error || "Gagal memperbarui status pustaka." }, { status: res.status || 400 });
    }

    try {
      const snap = await readFullSnapshotFromDb({ forceFresh: true });
      const nextSnap = appendApprovalHistoryInSnapshot({
        snap,
        entityType: "library",
        entityId: String(libId),
        entityTitle: res.item.title,
        fromStatus: res.previousStatus,
        toStatus,
        actor,
        reason: reason || notes || undefined,
      });
      await writeSnapshotIntoDb(nextSnap, undefined, snap);
      commitSnapshotCache(nextSnap);
      await notifyLibraryApprovalChange({
        snap: nextSnap,
        actor,
        itemId: libId,
        itemTitle: res.item.title,
        toStatus,
        submittedBy: res.item.submittedBy || res.item.createdBy,
        reason: reason || notes || undefined,
      });
    } catch {
      // Non-fatal history/notification sync
    }

    if (toStatus === "Approved" || toStatus === "Archived") {
      void rebuildLocalKbIndex().catch(() => undefined);
    }

    return NextResponse.json({ ok: true, data: { item: res.item, previousStatus: res.previousStatus } }, { headers: { "Cache-Control": "no-store" } });
  }

  let actionName = "";
  const payload: Record<string, unknown> = {
    entityType,
    entityId,
    reason,
    notes,
  };

  if (operation === "submit") {
    actionName = "SUBMIT_FOR_APPROVAL";
  } else if (operation === "start_review") {
    actionName = "START_APPROVAL_REVIEW";
  } else if (operation === "restore_draft") {
    actionName = "RESTORE_TO_DRAFT";
  } else if (operation === "decide") {
    actionName = "DECIDE_APPROVAL";
    payload.toStatus = body.toStatus;
  } else {
    return NextResponse.json({ ok: false, error: "Operasi approval tidak dikenali." }, { status: 400 });
  }

  const outcome = await executeLmsServerAction({ actor, action: actionName, payload });
  if (outcome.ok && operation === "decide") {
    void rebuildLocalKbIndex().catch(() => undefined);
  }
  return NextResponse.json(
    {
      ok: outcome.ok,
      error: outcome.error,
      data: outcome.data,
      snapshot: outcome.snapshot,
    },
    { status: outcome.status, headers: { "Cache-Control": "no-store" } }
  );
}
