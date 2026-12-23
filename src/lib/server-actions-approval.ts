import {
  ApprovalEntityType,
  ApprovalHistoryEntry,
  ApprovalStatus,
  LMSStoreSnapshot,
  ModuleItem,
  ModuleQuizPackage,
  PersistentNotification,
  TieredSchoolProgram,
  UserAccount,
} from "./lms-types";
import {
  canRoleDecideApproval,
  normalizeApprovalStatus,
  requiresApprovalReason,
  resolveModuleApprovalStatus,
  resolveProgramApprovalStatus,
  resolveQuizPackageApprovalStatus,
} from "./lms-approval";
import { hasPermission } from "./lms-rbac";
import { formatDateTimeNow } from "./lms-engine";
import { sanitizePlainText } from "./lms-validation";
import {
  appendAuditInSnapshot,
  reconcileModuleEnrollmentsInSnapshot,
  ServerActionOutcome,
} from "./server-reconcile";
import { createNotificationsInStore } from "./server-enhancement-store";

const ENTITY_LABEL_MAP: Record<ApprovalEntityType, string> = {
  module: "Modul Pelatihan",
  program: "Program Megavision Future Leader",
  quiz: "Assessment / Quiz",
  library: "Pustaka Kerja",
  material: "Materi Pelatihan",
};

export function getApprovalEntityActionUrl(
  entityType: ApprovalEntityType,
  entityId: string | number
): string {
  switch (entityType) {
    case "module":
      return `/modules/${encodeURIComponent(String(entityId))}`;
    case "program":
      return `/modules/future-leader/${encodeURIComponent(String(entityId))}`;
    case "quiz":
      return "/assessments";
    case "library":
      return `/library/${encodeURIComponent(String(entityId))}/manage`;
    default:
      return "/approval";
  }
}

export function appendApprovalHistoryInSnapshot(params: {
  snap: LMSStoreSnapshot;
  entityType: ApprovalEntityType;
  entityId: string | number;
  entityTitle: string;
  fromStatus: ApprovalStatus;
  toStatus: ApprovalStatus;
  actor: UserAccount;
  reason?: string;
  metadata?: Record<string, unknown>;
}): LMSStoreSnapshot {
  const existing = params.snap.approvalHistories || [];
  const nextId = existing.reduce((mx, item) => Math.max(mx, Number(item.id || 0)), 0) + 1;
  const entry: ApprovalHistoryEntry = {
    id: nextId,
    entityType: params.entityType,
    entityId: String(params.entityId),
    entityTitle: sanitizePlainText(params.entityTitle, 200) || `${params.entityType} #${params.entityId}`,
    fromStatus: normalizeApprovalStatus(params.fromStatus, "Draft"),
    toStatus: normalizeApprovalStatus(params.toStatus, "Draft"),
    actorId: params.actor.id,
    actorName: params.actor.fullName,
    actorRole: params.actor.role,
    reason: params.reason ? sanitizePlainText(params.reason, 500) : undefined,
    metadata: params.metadata,
    createdAt: formatDateTimeNow(),
  };
  const bounded = [...existing, entry].slice(-2000);
  return {
    ...params.snap,
    approvalHistories: bounded,
  };
}

function canSubmitOrManageModule(actor: UserAccount, mod: ModuleItem): boolean {
  if (actor.role === "kepala_admin") return true;
  if (actor.role === "admin") return hasPermission(actor.role, "submit_for_approval") || hasPermission(actor.role, "manage_module");
  if (actor.role === "trainer") {
    return mod.ownerTrainerId === actor.id || mod.createdBy === actor.id;
  }
  return false;
}

function canSubmitOrManageProgram(actor: UserAccount, prog: TieredSchoolProgram): boolean {
  if (actor.role === "kepala_admin") return true;
  if (actor.role === "admin") return hasPermission(actor.role, "submit_for_approval") || hasPermission(actor.role, "manage_module");
  if (actor.role === "trainer") {
    return prog.ownerTrainerId === actor.id || prog.createdBy === actor.id;
  }
  return false;
}

function canSubmitOrManageQuiz(
  actor: UserAccount,
  pkg: ModuleQuizPackage,
  snap: LMSStoreSnapshot
): boolean {
  if (actor.role === "kepala_admin") return true;
  if (!hasPermission(actor.role, "manage_quiz") && !hasPermission(actor.role, "submit_for_approval")) {
    return false;
  }
  if (actor.role === "admin") return true;
  if (pkg.createdBy === actor.id) return true;
  const linked = (pkg.linkedModuleIds || []).filter((id) => Number.isInteger(id) && id > 0);
  if (linked.length === 0 && pkg.moduleId > 0) {
    const mod = snap.modules.find((m) => m.id === pkg.moduleId);
    return Boolean(mod && (mod.ownerTrainerId === actor.id || mod.createdBy === actor.id));
  }
  return (
    linked.length > 0 &&
    linked.every((mid) => {
      const mod = snap.modules.find((m) => m.id === mid);
      return Boolean(mod && (mod.ownerTrainerId === actor.id || mod.createdBy === actor.id));
    })
  );
}

/**
 * Triggers automatic re-approval back to "Pending Approval" when non-Head-Admin makes significant edits
 * to an already Approved module.
 */
export function maybeResetModuleApprovalOnEdit(params: {
  snap: LMSStoreSnapshot;
  moduleId: number;
  actor: UserAccount;
  reason: string;
}): LMSStoreSnapshot {
  const { snap, moduleId, actor, reason } = params;
  if (actor.role === "kepala_admin") return snap;
  const mod = snap.modules.find((m) => m.id === moduleId);
  if (!mod) return snap;
  const currentStatus = resolveModuleApprovalStatus(mod);
  if (currentStatus !== "Approved") return snap;

  const now = formatDateTimeNow();
  let nextSnap: LMSStoreSnapshot = {
    ...snap,
    modules: snap.modules.map((m) =>
      m.id === moduleId
        ? {
            ...m,
            verificationStatus: "Pending Approval",
            submittedBy: actor.id,
            submittedForReviewAt: now,
            approvalNotes: sanitizePlainText(reason, 400),
          }
        : m
    ),
  };
  nextSnap = appendApprovalHistoryInSnapshot({
    snap: nextSnap,
    entityType: "module",
    entityId: mod.id,
    entityTitle: mod.moduleTitle,
    fromStatus: "Approved",
    toStatus: "Pending Approval",
    actor,
    reason,
    metadata: { autoResetOnEdit: true },
  });
  return nextSnap;
}

/**
 * Triggers automatic re-approval back to "Pending Approval" when non-Head-Admin makes significant edits
 * to an already Approved Megavision Future Leader program.
 */
export function maybeResetProgramApprovalOnEdit(params: {
  snap: LMSStoreSnapshot;
  programId: number;
  actor: UserAccount;
  reason: string;
}): LMSStoreSnapshot {
  const { snap, programId, actor, reason } = params;
  if (actor.role === "kepala_admin") return snap;
  const prog = (snap.tieredPrograms || []).find((p) => p.id === programId);
  if (!prog) return snap;
  const currentStatus = resolveProgramApprovalStatus(prog);
  if (currentStatus !== "Approved") return snap;

  const now = formatDateTimeNow();
  let nextSnap: LMSStoreSnapshot = {
    ...snap,
    tieredPrograms: (snap.tieredPrograms || []).map((p) =>
      p.id === programId
        ? {
            ...p,
            approvalStatus: "Pending Approval",
            status: "Draft",
            submittedBy: actor.id,
            submittedForReviewAt: now,
            approvalNotes: sanitizePlainText(reason, 400),
            updatedAt: now.slice(0, 10),
          }
        : p
    ),
  };
  nextSnap = appendApprovalHistoryInSnapshot({
    snap: nextSnap,
    entityType: "program",
    entityId: prog.id,
    entityTitle: prog.title,
    fromStatus: "Approved",
    toStatus: "Pending Approval",
    actor,
    reason,
    metadata: { autoResetOnEdit: true },
  });
  return nextSnap;
}

/**
 * Triggers automatic re-approval back to "Pending Approval" when non-Head-Admin significantly modifies
 * an already Approved quiz/TTS/activity package.
 */
export function maybeResetQuizApprovalOnEdit(params: {
  snap: LMSStoreSnapshot;
  quizPackageId: string;
  actor: UserAccount;
  reason: string;
}): LMSStoreSnapshot {
  const { snap, quizPackageId, actor, reason } = params;
  if (actor.role === "kepala_admin") return snap;
  const pkg = snap.quizPackages.find((q) => q.id === quizPackageId);
  if (!pkg) return snap;
  const currentStatus = resolveQuizPackageApprovalStatus(pkg);
  if (currentStatus !== "Approved") return snap;

  const now = formatDateTimeNow();
  let nextSnap: LMSStoreSnapshot = {
    ...snap,
    quizPackages: snap.quizPackages.map((q) =>
      q.id === quizPackageId
        ? {
            ...q,
            approvalStatus: "Pending Approval",
            submittedBy: actor.id,
            submittedForReviewAt: now,
            approvalNotes: sanitizePlainText(reason, 400),
          }
        : q
    ),
  };
  nextSnap = appendApprovalHistoryInSnapshot({
    snap: nextSnap,
    entityType: "quiz",
    entityId: pkg.id,
    entityTitle: pkg.title,
    fromStatus: "Approved",
    toStatus: "Pending Approval",
    actor,
    reason,
    metadata: { autoResetOnEdit: true },
  });
  return nextSnap;
}

function fail(error: string): ServerActionOutcome {
  return { ok: false, error };
}

export function handleApprovalAction(params: {
  action: string;
  payload: Record<string, unknown>;
  snap: LMSStoreSnapshot;
  actor: UserAccount;
  allocateCertSeq: () => number;
}): ServerActionOutcome | null {
  const { action, payload: p, snap, actor, allocateCertSeq } = params;
  if (
    action !== "SUBMIT_FOR_APPROVAL" &&
    action !== "START_APPROVAL_REVIEW" &&
    action !== "DECIDE_APPROVAL" &&
    action !== "RESTORE_TO_DRAFT"
  ) {
    return null;
  }

  const entityType = String(p.entityType || "").trim() as ApprovalEntityType;
  if (entityType !== "module" && entityType !== "program" && entityType !== "quiz") {
    return fail("Tipe entitas persetujuan tidak valid pada transaksi LMS.");
  }
  const entityIdRaw = String(p.entityId ?? "").trim();
  if (!entityIdRaw) {
    return fail("ID entitas persetujuan wajib diisi.");
  }
  const reason = sanitizePlainText(p.reason ?? p.rejectionReason, 500);
  const notes = sanitizePlainText(p.notes ?? p.approvalNotes, 500);
  const now = formatDateTimeNow();

  // Resolve target entity and current status
  let currentStatus: ApprovalStatus = "Draft";
  let entityTitle = "";
  let canSubmit = false;

  if (entityType === "module") {
    const mod = snap.modules.find((m) => m.id === Number(entityIdRaw));
    if (!mod) return fail("Modul pelatihan tidak ditemukan.");
    currentStatus = resolveModuleApprovalStatus(mod);
    entityTitle = mod.moduleTitle;
    canSubmit = canSubmitOrManageModule(actor, mod);
  } else if (entityType === "program") {
    const prog = (snap.tieredPrograms || []).find((pr) => pr.id === Number(entityIdRaw));
    if (!prog) return fail("Program Megavision Future Leader tidak ditemukan.");
    currentStatus = resolveProgramApprovalStatus(prog);
    entityTitle = prog.title;
    canSubmit = canSubmitOrManageProgram(actor, prog);
  } else {
    const pkg = snap.quizPackages.find((q) => q.id === entityIdRaw);
    if (!pkg) return fail("Paket assessment/quiz tidak ditemukan.");
    currentStatus = resolveQuizPackageApprovalStatus(pkg);
    entityTitle = pkg.title;
    canSubmit = canSubmitOrManageQuiz(actor, pkg, snap);
  }

  let toStatus: ApprovalStatus;

  if (action === "SUBMIT_FOR_APPROVAL") {
    if (!canSubmit) {
      return fail("Anda tidak memiliki kewenangan mengajukan item ini untuk persetujuan.");
    }
    if (currentStatus === "Archived") {
      return fail("Item yang diarsipkan harus dipulihkan ke Draft terlebih dahulu sebelum diajukan.");
    }
    if (currentStatus === "Approved") {
      return fail("Item ini sudah berstatus Approved.");
    }
    if (currentStatus === "Pending Approval" || currentStatus === "Under Review") {
      return fail("Item ini sudah berada dalam antrean pemeriksaan Head Admin.");
    }
    toStatus = "Pending Approval";
  } else if (action === "RESTORE_TO_DRAFT") {
    if (!canSubmit && !canRoleDecideApproval(actor.role)) {
      return fail("Anda tidak berwenang memulihkan item ini ke Draft.");
    }
    if (currentStatus === "Draft") {
      return { ok: true, data: { status: "Draft" }, nextSnap: snap };
    }
    if (currentStatus === "Approved" && actor.role !== "kepala_admin") {
      return fail("Hanya Head Admin yang dapat menurunkan status item yang sudah Approved ke Draft.");
    }
    toStatus = "Draft";
  } else if (action === "START_APPROVAL_REVIEW") {
    if (!canRoleDecideApproval(actor.role) || !hasPermission(actor.role, "review_approval")) {
      return fail("Hanya Kepala Admin (Head Admin) yang dapat memulai review persetujuan.");
    }
    if (currentStatus === "Approved" || currentStatus === "Archived") {
      return fail(`Item dengan status ${currentStatus} tidak dapat dipindahkan ke Under Review.`);
    }
    toStatus = "Under Review";
  } else {
    // DECIDE_APPROVAL
    if (!canRoleDecideApproval(actor.role) || !hasPermission(actor.role, "review_approval")) {
      return fail("Hanya Kepala Admin (Head Admin) yang berwenang memutuskan approval.");
    }
    const rawRequested = String(p.toStatus ?? p.decision ?? "").trim();
    if (!rawRequested) {
      return fail("Status keputusan approval (toStatus) wajib diisi.");
    }
    const requested = normalizeApprovalStatus(rawRequested, "Pending Verification");
    if (
      requested !== "Approved" &&
      requested !== "Rejected" &&
      requested !== "Revision Required" &&
      requested !== "Archived" &&
      requested !== "Under Review" &&
      requested !== "Draft"
    ) {
      return fail("Keputusan approval tidak valid.");
    }
    if (requiresApprovalReason(requested) && !reason) {
      return fail("Alasan penolakan atau catatan revisi wajib diisi.");
    }
    toStatus = requested;
  }

  let nextSnap: LMSStoreSnapshot = snap;

  if (entityType === "module") {
    const modId = Number(entityIdRaw);
    nextSnap = {
      ...nextSnap,
      modules: nextSnap.modules.map((m) => {
        if (m.id !== modId) return m;
        return {
          ...m,
          verificationStatus: toStatus,
          submittedBy:
            toStatus === "Pending Approval" ? actor.id : m.submittedBy || m.createdBy,
          submittedForReviewAt:
            toStatus === "Pending Approval" ? now : m.submittedForReviewAt,
          verifiedBy:
            toStatus === "Approved" || toStatus === "Rejected" || toStatus === "Revision Required"
              ? actor.id
              : m.verifiedBy,
          verifiedAt:
            toStatus === "Approved" || toStatus === "Rejected" || toStatus === "Revision Required"
              ? now.slice(0, 10)
              : m.verifiedAt,
          rejectionReason:
            toStatus === "Rejected" || toStatus === "Revision Required" ? reason : undefined,
          approvalNotes: notes || (toStatus === "Pending Approval" ? reason || m.approvalNotes : m.approvalNotes),
        };
      }),
    };
    if (toStatus === "Approved") {
      nextSnap = reconcileModuleEnrollmentsInSnapshot({
        snap: nextSnap,
        moduleId: modId,
        actor,
        allocateCertSeq,
        grandfatherCompleted: true,
      });
    }
  } else if (entityType === "program") {
    const progId = Number(entityIdRaw);
    nextSnap = {
      ...nextSnap,
      tieredPrograms: (nextSnap.tieredPrograms || []).map((pr) => {
        if (pr.id !== progId) return pr;
        return {
          ...pr,
          approvalStatus: toStatus,
          status:
            toStatus === "Approved"
              ? "Active"
              : toStatus === "Archived"
                ? "Archived"
                : "Draft",
          submittedBy:
            toStatus === "Pending Approval" ? actor.id : pr.submittedBy || pr.createdBy,
          submittedForReviewAt:
            toStatus === "Pending Approval" ? now : pr.submittedForReviewAt,
          verifiedBy:
            toStatus === "Approved" || toStatus === "Rejected" || toStatus === "Revision Required"
              ? actor.id
              : pr.verifiedBy,
          verifiedAt:
            toStatus === "Approved" || toStatus === "Rejected" || toStatus === "Revision Required"
              ? now.slice(0, 10)
              : pr.verifiedAt,
          rejectionReason:
            toStatus === "Rejected" || toStatus === "Revision Required" ? reason : undefined,
          approvalNotes: notes || pr.approvalNotes,
          updatedAt: now.slice(0, 10),
        };
      }),
    };
  } else {
    nextSnap = {
      ...nextSnap,
      quizPackages: nextSnap.quizPackages.map((q) => {
        if (q.id !== entityIdRaw) return q;
        return {
          ...q,
          approvalStatus: toStatus,
          submittedBy:
            toStatus === "Pending Approval" ? actor.id : q.submittedBy || q.createdBy,
          submittedForReviewAt:
            toStatus === "Pending Approval" ? now : q.submittedForReviewAt,
          verifiedBy:
            toStatus === "Approved" || toStatus === "Rejected" || toStatus === "Revision Required"
              ? actor.id
              : q.verifiedBy,
          verifiedAt:
            toStatus === "Approved" || toStatus === "Rejected" || toStatus === "Revision Required"
              ? now.slice(0, 10)
              : q.verifiedAt,
          rejectionReason:
            toStatus === "Rejected" || toStatus === "Revision Required" ? reason : undefined,
          approvalNotes: notes || q.approvalNotes,
        };
      }),
    };
  }

  nextSnap = appendApprovalHistoryInSnapshot({
    snap: nextSnap,
    entityType,
    entityId: entityIdRaw,
    entityTitle,
    fromStatus: currentStatus,
    toStatus,
    actor,
    reason: reason || notes || undefined,
    metadata: notes ? { notes } : undefined,
  });

  const targetTable =
    entityType === "module"
      ? "modules"
      : entityType === "program"
        ? "tiered_school_programs"
        : "quiz_packages";

  nextSnap = {
    ...nextSnap,
    auditLogs: appendAuditInSnapshot(
      nextSnap,
      actor,
      action,
      targetTable,
      { approvalStatus: currentStatus },
      { approvalStatus: toStatus, reason: reason || undefined },
      entityIdRaw,
      reason || notes || `${ENTITY_LABEL_MAP[entityType]}: ${currentStatus} -> ${toStatus}`
    ),
  };

  return {
    ok: true,
    data: {
      entityType,
      entityId: entityIdRaw,
      fromStatus: currentStatus,
      toStatus,
      reason: reason || undefined,
    },
    nextSnap,
  };
}

function collectEntityOwnerIds(
  snap: LMSStoreSnapshot,
  entityType: ApprovalEntityType,
  entityId: string
): string[] {
  const ids = new Set<string>();
  if (entityType === "module") {
    const mod = snap.modules.find((m) => m.id === Number(entityId));
    if (mod) {
      if (mod.submittedBy) ids.add(mod.submittedBy);
      if (mod.createdBy) ids.add(mod.createdBy);
      if (mod.ownerTrainerId) ids.add(mod.ownerTrainerId);
    }
  } else if (entityType === "program") {
    const prog = (snap.tieredPrograms || []).find((p) => p.id === Number(entityId));
    if (prog) {
      if (prog.submittedBy) ids.add(prog.submittedBy);
      if (prog.createdBy) ids.add(prog.createdBy);
      if (prog.ownerTrainerId) ids.add(prog.ownerTrainerId);
    }
  } else if (entityType === "quiz") {
    const pkg = snap.quizPackages.find((q) => q.id === entityId);
    if (pkg) {
      if (pkg.submittedBy) ids.add(pkg.submittedBy);
      if (pkg.createdBy) ids.add(pkg.createdBy);
    }
  }
  return Array.from(ids).filter(Boolean);
}

/**
 * Ensures any approval status change produced outside handleApprovalAction
 * (e.g., ADD_MODULE submitted directly to Pending Approval or UPDATE_MODULE resetting Approved)
 * gets a corresponding ApprovalHistoryEntry before persisting snapshot.
 */
export function reconcileApprovalTransitionHistories(params: {
  prevSnap: LMSStoreSnapshot;
  nextSnap: LMSStoreSnapshot;
  actor: UserAccount;
}): LMSStoreSnapshot {
  const { prevSnap, actor } = params;
  let working = params.nextSnap;
  const prevLen = (prevSnap.approvalHistories || []).length;
  const alreadyLoggedKeys = new Set(
    (working.approvalHistories || [])
      .slice(prevLen)
      .map((h) => `${h.entityType}:${h.entityId}:${h.toStatus}`)
  );

  const prevModMap = new Map(prevSnap.modules.map((m) => [m.id, resolveModuleApprovalStatus(m)]));
  for (const mod of working.modules) {
    const prevStatus = prevModMap.get(mod.id) ?? "Draft";
    const nextStatus = resolveModuleApprovalStatus(mod);
    if (
      (prevModMap.has(mod.id) ? prevStatus !== nextStatus : nextStatus !== "Draft") &&
      !alreadyLoggedKeys.has(`module:${mod.id}:${nextStatus}`)
    ) {
      working = appendApprovalHistoryInSnapshot({
        snap: working,
        entityType: "module",
        entityId: mod.id,
        entityTitle: mod.moduleTitle,
        fromStatus: prevModMap.has(mod.id) ? prevStatus : "Draft",
        toStatus: nextStatus,
        actor,
        reason: mod.rejectionReason || mod.approvalNotes || undefined,
      });
      alreadyLoggedKeys.add(`module:${mod.id}:${nextStatus}`);
    }
  }

  const prevProgMap = new Map(
    (prevSnap.tieredPrograms || []).map((p) => [p.id, resolveProgramApprovalStatus(p)])
  );
  for (const prog of working.tieredPrograms || []) {
    const prevStatus = prevProgMap.get(prog.id) ?? "Draft";
    const nextStatus = resolveProgramApprovalStatus(prog);
    if (
      (prevProgMap.has(prog.id) ? prevStatus !== nextStatus : nextStatus !== "Draft") &&
      !alreadyLoggedKeys.has(`program:${prog.id}:${nextStatus}`)
    ) {
      working = appendApprovalHistoryInSnapshot({
        snap: working,
        entityType: "program",
        entityId: prog.id,
        entityTitle: prog.title,
        fromStatus: prevProgMap.has(prog.id) ? prevStatus : "Draft",
        toStatus: nextStatus,
        actor,
        reason: prog.rejectionReason || prog.approvalNotes || undefined,
      });
      alreadyLoggedKeys.add(`program:${prog.id}:${nextStatus}`);
    }
  }

  const prevQuizMap = new Map(
    prevSnap.quizPackages.map((q) => [q.id, resolveQuizPackageApprovalStatus(q)])
  );
  for (const pkg of working.quizPackages) {
    const prevStatus = prevQuizMap.get(pkg.id) ?? "Draft";
    const nextStatus = resolveQuizPackageApprovalStatus(pkg);
    if (
      (prevQuizMap.has(pkg.id) ? prevStatus !== nextStatus : nextStatus !== "Draft") &&
      !alreadyLoggedKeys.has(`quiz:${pkg.id}:${nextStatus}`)
    ) {
      working = appendApprovalHistoryInSnapshot({
        snap: working,
        entityType: "quiz",
        entityId: pkg.id,
        entityTitle: pkg.title,
        fromStatus: prevQuizMap.has(pkg.id) ? prevStatus : "Draft",
        toStatus: nextStatus,
        actor,
        reason: pkg.rejectionReason || pkg.approvalNotes || undefined,
      });
      alreadyLoggedKeys.add(`quiz:${pkg.id}:${nextStatus}`);
    }
  }

  return working;
}

export async function dispatchApprovalNotificationsForDelta(params: {
  prevSnap: LMSStoreSnapshot;
  nextSnap: LMSStoreSnapshot;
  actor: UserAccount;
}): Promise<void> {
  const prevLen = (params.prevSnap.approvalHistories || []).length;
  const nextList = params.nextSnap.approvalHistories || [];
  if (nextList.length <= prevLen) return;

  const addedEntries = nextList.slice(prevLen);
  const notifs: Array<Omit<PersistentNotification, "id" | "createdAt" | "isRead">> = [];
  const headAdmins = params.nextSnap.users.filter(
    (u) => u.isActive && u.role === "kepala_admin"
  );

  for (const entry of addedEntries) {
    const label = ENTITY_LABEL_MAP[entry.entityType] || "Item Pelatihan";
    const actionUrl = getApprovalEntityActionUrl(entry.entityType, entry.entityId);

    if (entry.toStatus === "Pending Approval") {
      for (const ha of headAdmins) {
        if (ha.id === params.actor.id && headAdmins.length > 1) continue;
        notifs.push({
          userId: ha.id,
          title: `Approval Diperlukan: ${label}`,
          message: `${entry.actorName} mengajukan "${entry.entityTitle}" (${entry.fromStatus} -> Pending Approval).`,
          category: "approval_request",
          type: "warning",
          entityType: entry.entityType,
          entityId: entry.entityId,
          actionUrl: "/approval",
        });
      }
      continue;
    }

    const owners = collectEntityOwnerIds(params.nextSnap, entry.entityType, entry.entityId);
    const recipients = owners.filter((uid) => uid !== params.actor.id);

    if (entry.toStatus === "Under Review") {
      for (const uid of recipients) {
        notifs.push({
          userId: uid,
          title: `${label} Sedang Ditinjau`,
          message: `${entry.actorName} mulai meninjau "${entry.entityTitle}".`,
          category: "approval_update",
          type: "info",
          entityType: entry.entityType,
          entityId: entry.entityId,
          actionUrl,
        });
      }
    } else if (entry.toStatus === "Approved") {
      for (const uid of recipients) {
        notifs.push({
          userId: uid,
          title: `${label} Disetujui`,
          message: `"${entry.entityTitle}" telah disetujui oleh ${entry.actorName} dan aktif bagi Trainee.`,
          category: "approval_decision",
          type: "success",
          entityType: entry.entityType,
          entityId: entry.entityId,
          actionUrl,
        });
      }
      if (entry.entityType === "module") {
        const modId = Number(entry.entityId);
        const enrolledUsers = Array.from(
          new Set(
            params.nextSnap.enrollments
              .filter((e) => e.moduleId === modId && e.status !== "Cancelled")
              .map((e) => e.traineeId)
          )
        )
          .filter((uid) => uid && uid !== params.actor.id && !owners.includes(uid))
          .slice(0, 50);
        for (const tid of enrolledUsers) {
          notifs.push({
            userId: tid,
            title: "Materi Pelatihan Baru Tersedia",
            message: `Modul "${entry.entityTitle}" telah disetujui Head Admin dan dapat dipelajari.`,
            category: "learning_access",
            type: "info",
            entityType: "module",
            entityId: String(modId),
            actionUrl: `/trainee-portal`,
          });
        }
      }
    } else if (entry.toStatus === "Revision Required") {
      for (const uid of recipients) {
        notifs.push({
          userId: uid,
          title: `Revisi Diperlukan: ${label}`,
          message: `"${entry.entityTitle}" dikembalikan oleh ${entry.actorName}. Catatan: ${entry.reason || "Silakan periksa kembali."}`,
          category: "approval_decision",
          type: "warning",
          entityType: entry.entityType,
          entityId: entry.entityId,
          actionUrl,
        });
      }
    } else if (entry.toStatus === "Rejected") {
      for (const uid of recipients) {
        notifs.push({
          userId: uid,
          title: `${label} Ditolak`,
          message: `"${entry.entityTitle}" ditolak oleh ${entry.actorName}. Alasan: ${entry.reason || "-"}`,
          category: "approval_decision",
          type: "error",
          entityType: entry.entityType,
          entityId: entry.entityId,
          actionUrl,
        });
      }
    }
  }

  if (notifs.length > 0) {
    try {
      await createNotificationsInStore(notifs);
    } catch {
      // Non-fatal notification delivery
    }
  }
}

export async function notifyLibraryApprovalChange(params: {
  snap: LMSStoreSnapshot;
  actor: UserAccount;
  itemId: number;
  itemTitle: string;
  toStatus: ApprovalStatus;
  submittedBy?: string;
  reason?: string;
}): Promise<void> {
  const notifs: Array<Omit<PersistentNotification, "id" | "createdAt" | "isRead">> = [];
  if (params.toStatus === "Pending Approval") {
    for (const ha of params.snap.users.filter((u) => u.isActive && u.role === "kepala_admin")) {
      if (ha.id === params.actor.id) continue;
      notifs.push({
        userId: ha.id,
        title: "Approval Diperlukan: Pustaka Kerja",
        message: `${params.actor.fullName} mengajukan dokumen pustaka "${params.itemTitle}".`,
        category: "approval_request",
        type: "warning",
        entityType: "library",
        entityId: String(params.itemId),
        actionUrl: "/approval",
      });
    }
  } else if (params.submittedBy && params.submittedBy !== params.actor.id) {
    notifs.push({
      userId: params.submittedBy,
      title:
        params.toStatus === "Approved"
          ? "Pustaka Kerja Disetujui"
          : params.toStatus === "Revision Required"
            ? "Pustaka Kerja Perlu Revisi"
            : params.toStatus === "Rejected"
              ? "Pustaka Kerja Ditolak"
              : "Pembaruan Status Pustaka Kerja",
      message:
        params.reason
          ? `"${params.itemTitle}" (${params.toStatus}): ${params.reason}`
          : `Status "${params.itemTitle}" diperbarui menjadi ${params.toStatus}.`,
      category: "approval_decision",
      type:
        params.toStatus === "Approved"
          ? "success"
          : params.toStatus === "Rejected"
            ? "error"
            : "warning",
      entityType: "library",
      entityId: String(params.itemId),
      actionUrl: `/library/${params.itemId}/manage`,
    });
  }
  if (notifs.length > 0) {
    try {
      await createNotificationsInStore(notifs);
    } catch {
      // Non-fatal
    }
  }
}
