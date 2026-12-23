import crypto from "crypto";
import type {
  LMSStoreSnapshot,
  ModuleItem,
  TieredSchoolProgram,
  TrainerCertificationActivitySummary,
  TrainerCertificationRecord,
  UserAccount,
} from "./lms-types";
import { hasPermission } from "./lms-rbac";
import {
  resolveModuleApprovalStatus,
  resolveProgramApprovalStatus,
} from "./lms-approval";
import { formatDateTimeNow } from "./lms-engine";
import { sanitizePlainText, validateSafeUrl } from "./lms-validation";
import {
  CERT_DEFAULT_ORGANIZATION,
  CERT_DEFAULT_ORGANIZER,
  CERT_DEFAULT_ROLE_STATEMENT,
  CERT_DEFAULT_SIGNER_NAME,
  CERT_DEFAULT_SIGNER_TITLE,
  CERT_DEFAULT_SUBTITLE,
  CERT_SERIAL_BASE_SEQ,
  CERT_SERIAL_SERIES_SUFFIX,
  normalizeTrainerCertSignerName,
} from "./certificate-format";
import {
  commitSnapshotCache,
  readFullSnapshotFromDb,
  writeSnapshotIntoDb,
} from "./server-db";
import {
  allocateAtomicSerial,
  createNotificationsInStore,
  findTrainerCertificationByCodeInStore,
  getTrainerCertificateImageFromStore,
  listTrainerCertificationsFromStore,
  saveTrainerCertificateImageInStore,
  upsertTrainerCertificationInStore,
} from "./server-enhancement-store";
import { listModuleTrainingHistories } from "./server-module-history-service";
import { listVisibleRoomsForUser } from "./server-meetings-service";
import { appendAuditInSnapshot } from "./server-reconcile";

export interface TrainerRequirementCheck {
  key: string;
  label: string;
  current: number | string;
  required: string;
  met: boolean;
}

export interface TrainerCertificationEligibilityDTO {
  trainerId: string;
  trainerName: string;
  positionTitle: string;
  role: UserAccount["role"];
  isActive: boolean;
  eligible: boolean;
  summary: TrainerCertificationActivitySummary;
  requirements: TrainerRequirementCheck[];
  suggestedModules: Array<{ id: number; code: string; title: string; hours: number }>;
  suggestedPrograms: Array<{ id: number; code: string; title: string }>;
  latestTrainingDate: string;
  existingValidCount: number;
}

export interface TrainerCertificationCatalogDTO {
  speakers: Array<{
    id: string;
    fullName: string;
    positionTitle: string;
    role: UserAccount["role"];
  }>;
  programs: Array<{
    key: string;
    sourceType: "future_leader" | "module" | "master_program";
    programId?: number;
    moduleId?: number;
    code: string;
    title: string;
    materialTitle?: string;
    defaultUrl?: string;
    durationHours?: number;
  }>;
}

function buildTrainerCertCatalog(snap: LMSStoreSnapshot): TrainerCertificationCatalogDTO {
  const speakers = snap.users
    .filter((u) => u.isActive !== false && u.role !== "trainee")
    .map((u) => ({
      id: u.id,
      fullName: u.fullName,
      positionTitle: resolveTrainerPositionTitle(u, snap),
      role: u.role,
    }))
    .sort((a, b) => a.fullName.localeCompare(b.fullName));

  const programs: TrainerCertificationCatalogDTO["programs"] = [];
  for (const p of snap.tieredPrograms || []) {
    programs.push({
      key: `fl:${p.id}`,
      sourceType: "future_leader",
      programId: p.id,
      code: p.programCode,
      title: p.title,
      materialTitle: p.sessions?.[0]?.title || p.title,
      defaultUrl: `/modules/future-leader/${p.id}`,
      durationHours: Math.max(
        1,
        (p.sessions || []).reduce(
          (sum, s) => sum + Math.max(1, Number(s.estimatedHours || 2)),
          0
        )
      ),
    });
  }
  for (const m of snap.modules) {
    const trn = snap.trainingNames.find((t) => t.id === m.trainingNameId);
    programs.push({
      key: `mod:${m.id}`,
      sourceType: "module",
      moduleId: m.id,
      code: m.moduleCode,
      title: trn ? `${trn.trainingTitle}` : m.moduleTitle,
      materialTitle: m.moduleTitle,
      defaultUrl: `/modules/${m.id}`,
      durationHours: Math.max(1, Number(m.standardHours || 2)),
    });
  }
  for (const tr of snap.trainingNames) {
    if (tr.isActive === false) continue;
    programs.push({
      key: `trn:${tr.id}`,
      sourceType: "master_program",
      code: tr.trainingCode,
      title: tr.trainingTitle,
      defaultUrl: "/modules",
    });
  }
  return { speakers, programs };
}

function resolveTrainerPositionTitle(
  user: UserAccount,
  snap: LMSStoreSnapshot
): string {
  const pos = snap.jobPositions.find((jp) => jp.id === user.jobPositionId);
  if (pos?.positionName) return pos.positionName;
  if (user.role === "kepala_admin") return "Kepala Admin / Master Trainer";
  if (user.role === "admin") return "Admin Instruktur";
  return "Instruktur / Pemateri";
}

function isModuleManagedByTrainer(mod: ModuleItem, trainer: UserAccount): boolean {
  return mod.ownerTrainerId === trainer.id || mod.createdBy === trainer.id;
}

function isProgramManagedByTrainer(prog: TieredSchoolProgram, trainer: UserAccount): boolean {
  return prog.ownerTrainerId === trainer.id || prog.createdBy === trainer.id;
}

export async function evaluateAllTrainersEligibility(params: {
  actor: UserAccount;
  snap?: LMSStoreSnapshot;
}): Promise<TrainerCertificationEligibilityDTO[]> {
  const snap = params.snap || (await readFullSnapshotFromDb({ forceFresh: true }));
  const today = formatDateTimeNow().slice(0, 10);

  // Use privileged system view for histories/rooms when computing metrics
  const [historiesRes, roomsRes, existingCerts] = await Promise.all([
    listModuleTrainingHistories(params.actor).catch(() => null),
    listVisibleRoomsForUser(params.actor).catch(() => []),
    listTrainerCertificationsFromStore().catch(() => []),
  ]);

  const histories = historiesRes?.ok ? historiesRes.histories : [];
  const rooms = Array.isArray(roomsRes) ? roomsRes : [];

  const candidateUsers = snap.users.filter((u) => {
    if (params.actor.role === "trainer") return u.id === params.actor.id;
    return (
      u.role === "trainer" ||
      snap.modules.some((m) => isModuleManagedByTrainer(m, u)) ||
      snap.schedules.some((s) => s.trainerId === u.id)
    );
  });

  return candidateUsers.map((trainer) => {
    const approvedMods = snap.modules.filter(
      (m) => isModuleManagedByTrainer(m, trainer) && resolveModuleApprovalStatus(m) === "Approved"
    );
    const approvedProgs = (snap.tieredPrograms || []).filter(
      (p) => isProgramManagedByTrainer(p, trainer) && resolveProgramApprovalStatus(p) === "Approved"
    );
    const completedScheds = snap.schedules.filter((s) => {
      if (s.trainerId !== trainer.id || s.scheduleStatus === "Cancelled") return false;
      return (
        s.scheduleStatus === "Completed" ||
        (Array.isArray(s.attendanceHistory) && s.attendanceHistory.length > 0) ||
        (s.startDate && s.startDate <= today)
      );
    });
    const completedMeetings = rooms.filter(
      (r) =>
        (r.hostUserId === trainer.id || r.createdBy === trainer.id) &&
        (r.roomStatus === "ended" || r.roomStatus === "active")
    );
    const trainerHistories = histories.filter(
      (h) =>
        h.createdBy === trainer.id ||
        h.instructorName.trim().toLowerCase() === trainer.fullName.trim().toLowerCase()
    );

    const scheduleHours = completedScheds.reduce((sum, s) => sum + Number(s.totalHours || 0), 0);
    const moduleBaselineHours =
      scheduleHours > 0
        ? 0
        : approvedMods.reduce((sum, m) => sum + Math.max(1, Number(m.standardHours || 0)), 0);
    const activityFallbackHours =
      scheduleHours === 0 && (completedMeetings.length > 0 || trainerHistories.length > 0)
        ? Math.max(2, completedMeetings.length * 2 + trainerHistories.length * 2)
        : 0;
    const totalHoursDelivered = Math.round(
      Math.max(scheduleHours, moduleBaselineHours, activityFallbackHours)
    );

    const summary: TrainerCertificationActivitySummary = {
      approvedModules: approvedMods.length + approvedProgs.length,
      completedSchedules: completedScheds.length,
      completedMeetings: completedMeetings.length,
      recordedHistories: trainerHistories.length,
      totalHoursDelivered,
    };

    const reqActive = trainer.isActive;
    const reqApprovedContent = approvedMods.length + approvedProgs.length >= 1;
    const reqDelivery =
      completedScheds.length + completedMeetings.length + trainerHistories.length >= 1;
    const reqHours = totalHoursDelivered >= 1;

    const requirements: TrainerRequirementCheck[] = [
      {
        key: "active_account",
        label: "Status Akun Instruktur Aktif",
        current: reqActive ? "Aktif" : "Nonaktif",
        required: "Aktif",
        met: reqActive,
      },
      {
        key: "approved_content",
        label: "Modul / Program Diampu Disetujui Head Admin",
        current: approvedMods.length + approvedProgs.length,
        required: "Min. 1 Approved",
        met: reqApprovedContent,
      },
      {
        key: "delivery_evidence",
        label: "Pelaksanaan Sesi / Kelas / History Pelatihan",
        current: completedScheds.length + completedMeetings.length + trainerHistories.length,
        required: "Min. 1 Sesi Terlaksana",
        met: reqDelivery,
      },
      {
        key: "duration_hours",
        label: "Akumulasi Durasi Penyampaian Materi",
        current: `${totalHoursDelivered} Jam`,
        required: "Min. 1 Jam",
        met: reqHours,
      },
    ];

    const dates = [
      ...completedScheds.map((s) => s.endDate || s.startDate),
      ...trainerHistories.map((h) => h.trainingDate),
      ...approvedMods.map((m) => m.verifiedAt || m.createdAt),
    ].filter((d): d is string => Boolean(d));
    dates.sort();
    const latestTrainingDate = dates[dates.length - 1] || today;

    const existingValidCount = existingCerts.filter(
      (c) => c.trainerId === trainer.id && c.status === "valid"
    ).length;

    return {
      trainerId: trainer.id,
      trainerName: trainer.fullName,
      positionTitle: resolveTrainerPositionTitle(trainer, snap),
      role: trainer.role,
      isActive: trainer.isActive,
      eligible: reqActive && reqApprovedContent && reqDelivery && reqHours,
      summary,
      requirements,
      suggestedModules: approvedMods.map((m) => ({
        id: m.id,
        code: m.moduleCode,
        title: m.moduleTitle,
        hours: Math.max(1, Number(m.standardHours || 2)),
      })),
      suggestedPrograms: approvedProgs.map((p) => ({
        id: p.id,
        code: p.programCode,
        title: p.title,
      })),
      latestTrainingDate: latestTrainingDate.slice(0, 10),
      existingValidCount,
    };
  });
}

export async function listTrainerCertificatesForActor(params: {
  actor: UserAccount;
  search?: string;
}): Promise<{
  certificates: TrainerCertificationRecord[];
  eligibility: TrainerCertificationEligibilityDTO[];
  catalog: TrainerCertificationCatalogDTO;
}> {
  const [snap, storeCerts] = await Promise.all([
    readFullSnapshotFromDb({ forceFresh: false }),
    listTrainerCertificationsFromStore(),
  ]);

  const byId = new Map<string, TrainerCertificationRecord>();
  for (const c of snap.trainerCertifications || []) byId.set(c.id, c);
  for (const c of storeCerts) byId.set(c.id, c);

  let allCerts = Array.from(byId.values()).sort((a, b) =>
    b.issuedAt.localeCompare(a.issuedAt)
  );
  if (params.actor.role === "trainer") {
    allCerts = allCerts.filter((c) => c.trainerId === params.actor.id);
  }

  const q = String(params.search || "").trim().toLowerCase();
  if (q) {
    allCerts = allCerts.filter((c) => {
      const hay = `${c.trainerName} ${c.certificateNumber} ${c.verificationCode} ${c.programTitle} ${c.materialTitle} ${c.positionTitle} ${c.organizationName || ""}`.toLowerCase();
      return hay.includes(q);
    });
  }

  const eligibility = await evaluateAllTrainersEligibility({
    actor: params.actor,
    snap,
  });

  return {
    certificates: allCerts,
    eligibility,
    catalog: buildTrainerCertCatalog(snap),
  };
}

function normalizeCustomCertDate(raw: unknown, fallback: string): string {
  const clean = sanitizePlainText(String(raw ?? ""), 32);
  if (!clean) return fallback;
  return clean;
}

export async function issueTrainerCertificate(params: {
  actor: UserAccount;
  speakerMode?: "lms" | "custom";
  trainerId?: string;
  trainerName?: string;
  positionTitle?: string;
  moduleId?: number;
  programId?: number;
  programTitle?: string;
  programUrl?: string;
  materialTitle?: string;
  trainingDate?: string;
  issuedAt?: string;
  durationHours?: number;
  certificateNumber?: string;
  certificateSubtitle?: string;
  organizationName?: string;
  organizerText?: string;
  roleStatement?: string;
  signerName?: string;
  signerTitle?: string;
}): Promise<
  | { ok: true; certificate: TrainerCertificationRecord }
  | { ok: false; status: number; error: string }
> {
  if (!hasPermission(params.actor.role, "issue_trainer_certificate")) {
    return {
      ok: false,
      status: 403,
      error: "Anda tidak memiliki izin menerbitkan sertifikat pemateri.",
    };
  }

  const [snap, storeCerts] = await Promise.all([
    readFullSnapshotFromDb({ forceFresh: true }),
    listTrainerCertificationsFromStore(),
  ]);
  const existingAll = [
    ...(snap.trainerCertifications || []),
    ...storeCerts,
  ];
  const eligibilityList = await evaluateAllTrainersEligibility({
    actor: params.actor,
    snap,
  });

  const isCustomSpeaker =
    params.speakerMode === "custom" ||
    (!params.trainerId && Boolean(sanitizePlainText(params.trainerName, 160)));

  const matchedElig = params.trainerId
    ? eligibilityList.find((e) => e.trainerId === params.trainerId)
    : undefined;
  const matchedUser = params.trainerId
    ? snap.users.find((u) => u.id === params.trainerId)
    : undefined;

  if (!isCustomSpeaker) {
    if (!matchedElig) {
      return { ok: false, status: 404, error: "Data Trainer/Pemateri tidak ditemukan." };
    }
    if (!matchedElig.eligible) {
      const unmet = matchedElig.requirements.filter((r) => !r.met).map((r) => r.label);
      return {
        ok: false,
        status: 400,
        error: `Persyaratan penerbitan sertifikat pemateri belum terpenuhi (${unmet.join(", ")}).`,
      };
    }
  }

  const customName = sanitizePlainText(params.trainerName, 160);
  const resolvedTrainerName = customName || matchedElig?.trainerName || matchedUser?.fullName || "";
  if (!resolvedTrainerName) {
    return { ok: false, status: 400, error: "Nama pemateri / pembicara wajib diisi." };
  }

  const resolvedPositionTitle =
    sanitizePlainText(params.positionTitle, 160) ||
    matchedElig?.positionTitle ||
    (matchedUser ? resolveTrainerPositionTitle(matchedUser, snap) : "Keynote Speaker / Pemateri");

  const targetMod = params.moduleId
    ? snap.modules.find((m) => m.id === Number(params.moduleId))
    : matchedElig
      ? snap.modules.find((m) => m.id === matchedElig.suggestedModules[0]?.id)
      : undefined;
  const targetProg = params.programId
    ? (snap.tieredPrograms || []).find((p) => p.id === Number(params.programId))
    : matchedElig
      ? (snap.tieredPrograms || []).find((p) => p.id === matchedElig.suggestedPrograms[0]?.id)
      : undefined;

  const trainingName = targetMod
    ? snap.trainingNames.find((t) => t.id === targetMod.trainingNameId)?.trainingTitle
    : undefined;

  const programTitle =
    sanitizePlainText(params.programTitle, 200) ||
    targetProg?.title ||
    trainingName ||
    "THE LEVEL SCHOOL: SM, ASM, SPV.";
  const materialTitle =
    sanitizePlainText(params.materialTitle, 200) ||
    targetMod?.moduleTitle ||
    matchedElig?.suggestedModules[0]?.title ||
    programTitle;

  let cleanProgramUrl: string | undefined;
  if (typeof params.programUrl === "string" && params.programUrl.trim()) {
    const check = validateSafeUrl(params.programUrl);
    if (!check.ok) {
      return { ok: false, status: 400, error: check.error || "Tautan program tidak valid." };
    }
    cleanProgramUrl = check.data;
  }

  const nowFull = formatDateTimeNow();
  const todayIso = nowFull.slice(0, 10) || "2026-12-18";
  const trainingDate = normalizeCustomCertDate(
    params.trainingDate,
    matchedElig?.latestTrainingDate || todayIso
  );
  const issuedAt = normalizeCustomCertDate(params.issuedAt, todayIso);
  const durationHours = Math.max(
    1,
    Math.round(Number(params.durationHours || matchedElig?.summary.totalHoursDelivered || 2))
  );

  let certificateNumber = sanitizePlainText(params.certificateNumber, 64);
  if (certificateNumber) {
    const duplicate = existingAll.some(
      (c) => c.certificateNumber.toUpperCase() === certificateNumber.toUpperCase()
    );
    if (duplicate) {
      return {
        ok: false,
        status: 409,
        error: `Nomor sertifikat "${certificateNumber}" sudah terdaftar.`,
      };
    }
  } else {
    let maxSerTcdSeq = CERT_SERIAL_BASE_SEQ;
    const existingNumberSet = new Set<string>();
    for (const existingCert of existingAll) {
      const normNo = String(existingCert.certificateNumber || "")
        .trim()
        .toUpperCase();
      if (normNo) existingNumberSet.add(normNo);
      const m = normNo.match(/^(\d+)\/SER-TCD\//i);
      if (m) {
        const parsedSeq = Number(m[1]);
        if (Number.isInteger(parsedSeq) && parsedSeq > maxSerTcdSeq) {
          maxSerTcdSeq = parsedSeq;
        }
      }
    }
    let nextSeq = Math.max(
      await allocateAtomicSerial("lms_trainer_cert_serial_ser_tcd_v1", maxSerTcdSeq + 1),
      maxSerTcdSeq + 1
    );
    let candidateNo = `${String(nextSeq).padStart(3, "0")}/${CERT_SERIAL_SERIES_SUFFIX}`;
    while (existingNumberSet.has(candidateNo.toUpperCase())) {
      nextSeq += 1;
      candidateNo = `${String(nextSeq).padStart(3, "0")}/${CERT_SERIAL_SERIES_SUFFIX}`;
    }
    certificateNumber = candidateNo;
  }
  const verificationCode = `TC-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;

  const persistentTrainerId = matchedUser?.id || params.actor.id;

  const record: TrainerCertificationRecord = {
    id: `tcert-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
    certificateNumber,
    verificationCode,
    trainerId: persistentTrainerId,
    trainerName: resolvedTrainerName,
    positionTitle: resolvedPositionTitle,
    isCustomSpeaker: isCustomSpeaker || undefined,
    programId: targetProg?.id,
    moduleId: targetMod?.id,
    programTitle,
    programUrl: cleanProgramUrl,
    materialTitle,
    trainingDate,
    durationHours,
    issuerId: params.actor.id,
    issuerName: params.actor.fullName,
    issuedAt,
    certificateSubtitle:
      sanitizePlainText(params.certificateSubtitle, 120) || CERT_DEFAULT_SUBTITLE,
    organizationName:
      sanitizePlainText(params.organizationName, 200) || CERT_DEFAULT_ORGANIZATION,
    organizerText:
      sanitizePlainText(params.organizerText, 240) || CERT_DEFAULT_ORGANIZER,
    roleStatement:
      sanitizePlainText(params.roleStatement, 200) || CERT_DEFAULT_ROLE_STATEMENT,
    signerName: normalizeTrainerCertSignerName(
      sanitizePlainText(params.signerName, 160)
    ),
    signerTitle:
      sanitizePlainText(params.signerTitle, 160) || CERT_DEFAULT_SIGNER_TITLE,
    status: "valid",
    activitySummary: matchedElig?.summary || {
      approvedModules: targetMod || targetProg ? 1 : 0,
      completedSchedules: 1,
      completedMeetings: 0,
      recordedHistories: 0,
      totalHoursDelivered: durationHours,
    },
    createdAt: nowFull,
  };

  await upsertTrainerCertificationInStore(record);

  const nextSnap: LMSStoreSnapshot = {
    ...snap,
    trainerCertifications: [
      ...(snap.trainerCertifications || []).filter((x) => x.id !== record.id),
      record,
    ],
    auditLogs: appendAuditInSnapshot(
      snap,
      params.actor,
      "ISSUE_TRAINER_CERTIFICATE",
      "trainer_certifications",
      {},
      record as unknown as Record<string, unknown>,
      record.id,
      `Menerbitkan sertifikat pemateri ${certificateNumber} untuk ${record.trainerName}`
    ),
  };
  await writeSnapshotIntoDb(nextSnap, undefined, snap);
  commitSnapshotCache(nextSnap);

  if (!isCustomSpeaker && persistentTrainerId !== params.actor.id) {
    await createNotificationsInStore([
      {
        userId: persistentTrainerId,
        title: "Sertifikat Pemateri Diterbitkan",
        message: `Sertifikat pemateri nomor ${certificateNumber} untuk "${record.materialTitle}" telah terbit.`,
        category: "trainer_certification",
        type: "success",
        entityType: "trainer_certification",
        entityId: record.id,
        actionUrl: "/certifications",
      },
    ]).catch(() => undefined);
  }

  return { ok: true, certificate: record };
}

export async function updateTrainerCertificate(params: {
  actor: UserAccount;
  certId: string;
  trainerName?: string;
  positionTitle?: string;
  moduleId?: number | null;
  programId?: number | null;
  programTitle?: string;
  programUrl?: string;
  materialTitle?: string;
  trainingDate?: string;
  issuedAt?: string;
  durationHours?: number;
  certificateNumber?: string;
  certificateSubtitle?: string;
  organizationName?: string;
  organizerText?: string;
  roleStatement?: string;
  signerName?: string;
  signerTitle?: string;
}): Promise<
  | { ok: true; certificate: TrainerCertificationRecord }
  | { ok: false; status: number; error: string }
> {
  if (!hasPermission(params.actor.role, "issue_trainer_certificate")) {
    return {
      ok: false,
      status: 403,
      error: "Anda tidak memiliki kewenangan mengubah data sertifikat pemateri.",
    };
  }

  const [snap, storeCerts] = await Promise.all([
    readFullSnapshotFromDb({ forceFresh: true }),
    listTrainerCertificationsFromStore(),
  ]);
  const mergedMap = new Map<string, TrainerCertificationRecord>();
  for (const c of snap.trainerCertifications || []) mergedMap.set(c.id, c);
  for (const c of storeCerts) mergedMap.set(c.id, c);

  const existing = mergedMap.get(params.certId);
  if (!existing) {
    return { ok: false, status: 404, error: "Sertifikat pemateri tidak ditemukan." };
  }
  if (existing.status === "revoked") {
    return {
      ok: false,
      status: 400,
      error: "Sertifikat yang telah dibatalkan (revoked) tidak dapat diedit.",
    };
  }

  let nextProgramUrl = existing.programUrl;
  if (params.programUrl !== undefined) {
    if (!params.programUrl.trim()) {
      nextProgramUrl = undefined;
    } else {
      const check = validateSafeUrl(params.programUrl);
      if (!check.ok) {
        return { ok: false, status: 400, error: check.error || "Tautan program tidak valid." };
      }
      nextProgramUrl = check.data;
    }
  }

  const requestedCertNo = params.certificateNumber
    ? sanitizePlainText(params.certificateNumber, 64)
    : existing.certificateNumber;
  if (
    requestedCertNo &&
    requestedCertNo.toUpperCase() !== existing.certificateNumber.toUpperCase()
  ) {
    const duplicate = Array.from(mergedMap.values()).some(
      (c) => c.id !== existing.id && c.certificateNumber.toUpperCase() === requestedCertNo.toUpperCase()
    );
    if (duplicate) {
      return {
        ok: false,
        status: 409,
        error: `Nomor sertifikat "${requestedCertNo}" sudah digunakan sertifikat lain.`,
      };
    }
  }

  const nextTrainerName = params.trainerName
    ? sanitizePlainText(params.trainerName, 160)
    : existing.trainerName;
  const nextProgramTitle = params.programTitle
    ? sanitizePlainText(params.programTitle, 200)
    : existing.programTitle;
  const nextMaterialTitle = params.materialTitle
    ? sanitizePlainText(params.materialTitle, 200)
    : existing.materialTitle;

  if (!nextTrainerName || !nextProgramTitle || !nextMaterialTitle) {
    return {
      ok: false,
      status: 400,
      error: "Nama pemateri, program, dan materi wajib diisi.",
    };
  }

  const updated: TrainerCertificationRecord = {
    ...existing,
    certificateNumber: requestedCertNo || existing.certificateNumber,
    trainerName: nextTrainerName,
    positionTitle:
      params.positionTitle !== undefined
        ? sanitizePlainText(params.positionTitle, 160) || existing.positionTitle
        : existing.positionTitle,
    programId: params.programId === null ? undefined : params.programId ?? existing.programId,
    moduleId: params.moduleId === null ? undefined : params.moduleId ?? existing.moduleId,
    programTitle: nextProgramTitle,
    programUrl: nextProgramUrl,
    materialTitle: nextMaterialTitle,
    trainingDate:
      params.trainingDate !== undefined
        ? normalizeCustomCertDate(params.trainingDate, existing.trainingDate)
        : existing.trainingDate,
    issuedAt:
      params.issuedAt !== undefined
        ? normalizeCustomCertDate(params.issuedAt, existing.issuedAt)
        : existing.issuedAt,
    durationHours:
      params.durationHours !== undefined
        ? Math.max(1, Math.round(Number(params.durationHours)))
        : existing.durationHours,
    certificateSubtitle:
      params.certificateSubtitle !== undefined
        ? sanitizePlainText(params.certificateSubtitle, 120) || CERT_DEFAULT_SUBTITLE
        : existing.certificateSubtitle,
    organizationName:
      params.organizationName !== undefined
        ? sanitizePlainText(params.organizationName, 200) || CERT_DEFAULT_ORGANIZATION
        : existing.organizationName,
    organizerText:
      params.organizerText !== undefined
        ? sanitizePlainText(params.organizerText, 240) || CERT_DEFAULT_ORGANIZER
        : existing.organizerText,
    roleStatement:
      params.roleStatement !== undefined
        ? sanitizePlainText(params.roleStatement, 200) || CERT_DEFAULT_ROLE_STATEMENT
        : existing.roleStatement,
    signerName: normalizeTrainerCertSignerName(
      params.signerName !== undefined
        ? sanitizePlainText(params.signerName, 160)
        : existing.signerName
    ),
    signerTitle:
      params.signerTitle !== undefined
        ? sanitizePlainText(params.signerTitle, 160) || CERT_DEFAULT_SIGNER_TITLE
        : existing.signerTitle,
  };

  await upsertTrainerCertificationInStore(updated);

  const nextSnap: LMSStoreSnapshot = {
    ...snap,
    trainerCertifications: [
      ...(snap.trainerCertifications || []).filter((x) => x.id !== updated.id),
      updated,
    ],
    auditLogs: appendAuditInSnapshot(
      snap,
      params.actor,
      "UPDATE_TRAINER_CERTIFICATE",
      "trainer_certifications",
      {
        certificateNumber: existing.certificateNumber,
        trainerName: existing.trainerName,
        programTitle: existing.programTitle,
        trainingDate: existing.trainingDate,
        issuedAt: existing.issuedAt,
      },
      {
        certificateNumber: updated.certificateNumber,
        trainerName: updated.trainerName,
        programTitle: updated.programTitle,
        trainingDate: updated.trainingDate,
        issuedAt: updated.issuedAt,
      },
      updated.id,
      `Memperbarui detail sertifikat ${updated.certificateNumber}`
    ),
  };
  await writeSnapshotIntoDb(nextSnap, undefined, snap);
  commitSnapshotCache(nextSnap);

  return { ok: true, certificate: updated };
}

export async function generateEligibleTrainerCertificatesBatch(
  actor: UserAccount
): Promise<
  | { ok: true; issuedCount: number; skippedCount: number; certificates: TrainerCertificationRecord[] }
  | { ok: false; status: number; error: string }
> {
  if (!hasPermission(actor.role, "issue_trainer_certificate")) {
    return {
      ok: false,
      status: 403,
      error: "Anda tidak memiliki izin menjalankan penerbitan sertifikat otomatis.",
    };
  }

  const { eligibility, certificates } = await listTrainerCertificatesForActor({ actor });
  const issued: TrainerCertificationRecord[] = [];
  let skipped = 0;

  for (const elig of eligibility) {
    if (!elig.eligible) {
      skipped += 1;
      continue;
    }
    const alreadyHasValid = certificates.some(
      (c) => c.trainerId === elig.trainerId && c.status === "valid"
    );
    if (alreadyHasValid) {
      skipped += 1;
      continue;
    }
    const res = await issueTrainerCertificate({
      actor,
      trainerId: elig.trainerId,
      moduleId: elig.suggestedModules[0]?.id,
      programId: elig.suggestedPrograms[0]?.id,
    });
    if (res.ok) issued.push(res.certificate);
    else skipped += 1;
  }

  return {
    ok: true,
    issuedCount: issued.length,
    skippedCount: skipped,
    certificates: issued,
  };
}

export async function revokeTrainerCertificate(params: {
  actor: UserAccount;
  certId: string;
  reason: string;
}): Promise<
  | { ok: true; certificate: TrainerCertificationRecord }
  | { ok: false; status: number; error: string }
> {
  if (!hasPermission(params.actor.role, "revoke_trainer_certificate")) {
    return {
      ok: false,
      status: 403,
      error: "Hanya Kepala Admin yang berwenang membatalkan (revoke) sertifikat pemateri.",
    };
  }
  const cleanReason = sanitizePlainText(params.reason, 400);
  if (cleanReason.length < 5) {
    return {
      ok: false,
      status: 400,
      error: "Alasan pembatalan sertifikat minimal 5 karakter wajib diisi.",
    };
  }

  const [snap, storeCerts] = await Promise.all([
    readFullSnapshotFromDb({ forceFresh: true }),
    listTrainerCertificationsFromStore(),
  ]);
  const target =
    storeCerts.find((c) => c.id === params.certId) ||
    (snap.trainerCertifications || []).find((c) => c.id === params.certId);
  if (!target) {
    return { ok: false, status: 404, error: "Sertifikat pemateri tidak ditemukan." };
  }
  if (target.status === "revoked") {
    return { ok: false, status: 400, error: "Sertifikat tersebut sudah berstatus revoked." };
  }

  const nowFull = formatDateTimeNow();
  const updated: TrainerCertificationRecord = {
    ...target,
    status: "revoked",
    revokedAt: nowFull,
    revokedBy: params.actor.id,
    revokedByName: params.actor.fullName,
    revokedReason: cleanReason,
  };

  await upsertTrainerCertificationInStore(updated);

  const nextSnap: LMSStoreSnapshot = {
    ...snap,
    trainerCertifications: [
      ...(snap.trainerCertifications || []).filter((x) => x.id !== updated.id),
      updated,
    ],
    auditLogs: appendAuditInSnapshot(
      snap,
      params.actor,
      "REVOKE_TRAINER_CERTIFICATE",
      "trainer_certifications",
      { status: target.status },
      { status: "revoked", reason: cleanReason },
      updated.id,
      cleanReason
    ),
  };
  await writeSnapshotIntoDb(nextSnap, undefined, snap);
  commitSnapshotCache(nextSnap);

  await createNotificationsInStore([
    {
      userId: updated.trainerId,
      title: "Sertifikat Pemateri Dibatalkan",
      message: `Sertifikat ${updated.certificateNumber} dibatalkan oleh ${params.actor.fullName}. Alasan: ${cleanReason}`,
      category: "trainer_certification",
      type: "error",
      entityType: "trainer_certification",
      entityId: updated.id,
      actionUrl: "/certifications",
    },
  ]).catch(() => undefined);

  return { ok: true, certificate: updated };
}

export async function verifyTrainerCertificateByCode(codeOrNumber: string): Promise<{
  found: boolean;
  valid: boolean;
  status: "valid" | "revoked" | "not_found";
  certificate?: {
    id: string;
    certificateNumber: string;
    verificationCode: string;
    trainerName: string;
    positionTitle: string;
    programTitle: string;
    programUrl?: string;
    materialTitle: string;
    trainingDate: string;
    durationHours: number;
    issuerName: string;
    signerName?: string;
    signerTitle?: string;
    organizationName?: string;
    organizerText?: string;
    issuedAt: string;
    status: "valid" | "revoked";
    revokedAt?: string;
    revokedReason?: string;
  };
}> {
  const clean = sanitizePlainText(codeOrNumber, 80);
  if (!clean) {
    return { found: false, valid: false, status: "not_found" };
  }

  let match = await findTrainerCertificationByCodeInStore(clean);
  if (!match) {
    const snap = await readFullSnapshotFromDb({ forceFresh: false });
    const norm = clean.toUpperCase();
    match =
      (snap.trainerCertifications || []).find(
        (c) =>
          c.verificationCode.toUpperCase() === norm ||
          c.certificateNumber.toUpperCase() === norm
      ) || null;
  }
  if (!match) {
    return { found: false, valid: false, status: "not_found" };
  }

  return {
    found: true,
    valid: match.status === "valid",
    status: match.status,
    certificate: {
      id: match.id,
      certificateNumber: match.certificateNumber,
      verificationCode: match.verificationCode,
      trainerName: match.trainerName,
      positionTitle: match.positionTitle,
      programTitle: match.programTitle,
      programUrl: match.programUrl,
      materialTitle: match.materialTitle,
      trainingDate: match.trainingDate,
      durationHours: match.durationHours,
      issuerName: match.issuerName,
      signerName: normalizeTrainerCertSignerName(match.signerName),
      signerTitle: match.signerTitle,
      organizationName: match.organizationName,
      organizerText: match.organizerText,
      issuedAt: match.issuedAt,
      status: match.status,
      revokedAt: match.revokedAt,
      revokedReason: match.revokedReason,
    },
  };
}

export async function saveTrainerCertificateImage(params: {
  actor: UserAccount;
  certId: string;
  imageDataUrl: string;
  width?: number;
  height?: number;
}): Promise<
  | { ok: true; certificate: TrainerCertificationRecord; imageUrl: string; fileSizeBytes: number }
  | { ok: false; status: number; error: string }
> {
  if (!hasPermission(params.actor.role, "issue_trainer_certificate") && params.actor.role !== "trainer") {
    return {
      ok: false,
      status: 403,
      error: "Anda tidak memiliki izin menyimpan gambar sertifikat pemateri.",
    };
  }
  const certId = sanitizePlainText(params.certId, 80);
  const rawDataUrl = String(params.imageDataUrl || "").trim();
  const mimeMatch = rawDataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/i);
  if (!mimeMatch) {
    return {
      ok: false,
      status: 400,
      error: "Format gambar harus berupa base64 image/png, image/jpeg, atau image/webp.",
    };
  }
  const mimeType = mimeMatch[1].toLowerCase();
  const base64Body = mimeMatch[2];
  if (base64Body.length > 2_500_000) {
    return { ok: false, status: 413, error: "Ukuran file gambar sertifikat melebihi batas 2MB." };
  }

  const [snap, storeCerts] = await Promise.all([
    readFullSnapshotFromDb({ forceFresh: true }),
    listTrainerCertificationsFromStore(),
  ]);
  const target =
    storeCerts.find((c) => c.id === certId) ||
    (snap.trainerCertifications || []).find((c) => c.id === certId);
  if (!target) {
    return { ok: false, status: 404, error: "Sertifikat pemateri tidak ditemukan." };
  }
  if (
    params.actor.role === "trainer" &&
    target.trainerId !== params.actor.id &&
    target.issuerId !== params.actor.id
  ) {
    return { ok: false, status: 403, error: "Trainer hanya dapat menyimpan gambar sertifikat miliknya." };
  }

  const savedImg = await saveTrainerCertificateImageInStore({
    certificateId: target.id,
    mimeType,
    width: Math.max(320, Math.min(3840, Number(params.width || 1600))),
    height: Math.max(180, Math.min(2160, Number(params.height || 900))),
    imageDataUrlOrBase64: base64Body,
  });

  const updated: TrainerCertificationRecord = {
    ...target,
    certificateImageMime: savedImg.mimeType,
    certificateImageUrl: savedImg.imageUrl,
    certificateImageUpdatedAt: savedImg.updatedAt,
  };
  await upsertTrainerCertificationInStore(updated);

  const nextSnap: LMSStoreSnapshot = {
    ...snap,
    trainerCertifications: [
      ...(snap.trainerCertifications || []).filter((x) => x.id !== updated.id),
      updated,
    ],
  };
  await writeSnapshotIntoDb(nextSnap, undefined, snap);
  commitSnapshotCache(nextSnap);

  return {
    ok: true,
    certificate: updated,
    imageUrl: savedImg.imageUrl || `/api/trainer-certificates?imageOf=${encodeURIComponent(updated.id)}`,
    fileSizeBytes: savedImg.fileSizeBytes,
  };
}

export async function getTrainerCertificateImage(params: {
  actor: UserAccount;
  certId: string;
}) {
  const img = await getTrainerCertificateImageFromStore(params.certId);
  if (!img) return null;
  if (params.actor.role === "trainee") return null;
  return img;
}
