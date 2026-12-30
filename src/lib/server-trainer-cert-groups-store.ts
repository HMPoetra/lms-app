import crypto from "node:crypto";
import type {
  TrainerCertificateGroupRecord,
  TrainerCertificationRecord,
  UserAccount,
} from "./lms-types";
import { formatDateTimeNow } from "./lms-engine";
import {
  CERT_DEFAULT_ORGANIZATION,
  CERT_DEFAULT_ORGANIZER,
  CERT_DEFAULT_ROLE_STATEMENT,
  CERT_DEFAULT_SIGNER_NAME,
  CERT_DEFAULT_SIGNER_TITLE,
  CERT_DEFAULT_SUBTITLE,
  normalizeTrainerCertCategory,
  normalizeTrainerCertSignerName,
} from "./certificate-format";
import {
  supabaseDelete,
  supabaseSelectAll,
  supabaseSelectSingle,
  supabaseUpdate,
  supabaseUpsert,
} from "./supabase-admin";
import { isMissingSchemaError } from "./server-enhancement-store";

const META_TRAINER_CERT_GROUPS_KEY = "lms_trainer_cert_groups_v1";

/**
 * Matches SQL `tcgrp- || SUBSTRING(md5(LOWER(cat)), 1, 12)` in
 * `16_certificate_groups_and_unified_hub.sql` so runtime fallback and DB
 * migration stay 100% deterministic with zero duplicate groups.
 */
export function deterministicGroupIdFromCategory(rawCategory?: string | null): string {
  const cat = normalizeTrainerCertCategory(rawCategory);
  const hash = crypto
    .createHash("md5")
    .update(cat.toLowerCase())
    .digest("hex")
    .slice(0, 12);
  return `tcgrp-${hash}`;
}

export interface TrainerCertGroupSummaryDTO extends TrainerCertificateGroupRecord {
  totalCount: number;
  validCount: number;
  revokedCount: number;
}

function mapGroupRow(r: Record<string, unknown>): TrainerCertificateGroupRecord {
  return {
    id: String(r.id),
    title: String(r.title || ""),
    category: normalizeTrainerCertCategory(r.category ? String(r.category) : "Umum"),
    description: r.description ? String(r.description) : undefined,
    defaultProgramTitle: r.default_program_title
      ? String(r.default_program_title)
      : undefined,
    defaultSubtitle: r.default_subtitle
      ? String(r.default_subtitle)
      : CERT_DEFAULT_SUBTITLE,
    defaultOrganizationName: r.default_organization_name
      ? String(r.default_organization_name)
      : CERT_DEFAULT_ORGANIZATION,
    defaultOrganizerText: r.default_organizer_text
      ? String(r.default_organizer_text)
      : CERT_DEFAULT_ORGANIZER,
    defaultRoleStatement: r.default_role_statement
      ? String(r.default_role_statement)
      : CERT_DEFAULT_ROLE_STATEMENT,
    defaultSignerName: normalizeTrainerCertSignerName(
      r.default_signer_name ? String(r.default_signer_name) : CERT_DEFAULT_SIGNER_NAME
    ),
    defaultSignerTitle: r.default_signer_title
      ? String(r.default_signer_title)
      : CERT_DEFAULT_SIGNER_TITLE,
    defaultShowQr: Number(r.default_show_qr ?? 1) !== 0,
    createdBy: String(r.created_by || "system"),
    createdByName: r.created_by_name ? String(r.created_by_name) : undefined,
    updatedBy: r.updated_by ? String(r.updated_by) : undefined,
    createdAt: String(r.created_at || formatDateTimeNow()),
    updatedAt: String(r.updated_at || formatDateTimeNow()),
  };
}

function groupToDbRow(g: TrainerCertificateGroupRecord) {
  return {
    id: g.id,
    title: g.title,
    category: normalizeTrainerCertCategory(g.category),
    description: g.description ?? null,
    default_program_title: g.defaultProgramTitle ?? null,
    default_subtitle: g.defaultSubtitle ?? CERT_DEFAULT_SUBTITLE,
    default_organization_name: g.defaultOrganizationName ?? CERT_DEFAULT_ORGANIZATION,
    default_organizer_text: g.defaultOrganizerText ?? CERT_DEFAULT_ORGANIZER,
    default_role_statement: g.defaultRoleStatement ?? CERT_DEFAULT_ROLE_STATEMENT,
    default_signer_name: normalizeTrainerCertSignerName(g.defaultSignerName),
    default_signer_title: g.defaultSignerTitle ?? CERT_DEFAULT_SIGNER_TITLE,
    default_show_qr: g.defaultShowQr === false ? 0 : 1,
    created_by: g.createdBy,
    created_by_name: g.createdByName ?? null,
    updated_by: g.updatedBy ?? null,
    created_at: g.createdAt,
    updated_at: g.updatedAt,
  };
}

async function detectGroupsTable(): Promise<boolean> {
  try {
    await supabaseSelectAll<Record<string, unknown>>("trainer_certificate_groups", {
      select: "id",
    });
    return true;
  } catch (err) {
    if (isMissingSchemaError(err)) return false;
    throw err;
  }
}

async function readMetaGroups(): Promise<TrainerCertificateGroupRecord[]> {
  try {
    const row = await supabaseSelectSingle<{ meta_value: string }>("system_meta", {
      select: "meta_value",
      filters: [["meta_key", `eq.${META_TRAINER_CERT_GROUPS_KEY}`]],
    });
    if (!row?.meta_value) return [];
    const parsed = JSON.parse(row.meta_value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeMetaGroups(groups: TrainerCertificateGroupRecord[]): Promise<void> {
  await supabaseUpsert(
    "system_meta",
    [
      {
        meta_key: META_TRAINER_CERT_GROUPS_KEY,
        meta_value: JSON.stringify(groups),
        updated_at: new Date().toISOString(),
      },
    ],
    "meta_key"
  );
}

export async function listRawTrainerCertGroups(): Promise<{
  groups: TrainerCertificateGroupRecord[];
  storageMode: "tables" | "meta_fallback";
}> {
  const useTable = await detectGroupsTable();
  if (useTable) {
    const rows = await supabaseSelectAll<Record<string, unknown>>(
      "trainer_certificate_groups",
      { order: "updated_at.desc,title.asc" }
    );
    return { groups: rows.map(mapGroupRow), storageMode: "tables" };
  }
  const meta = await readMetaGroups();
  return { groups: meta, storageMode: "meta_fallback" };
}

export async function upsertTrainerCertGroupInStore(
  group: TrainerCertificateGroupRecord
): Promise<TrainerCertificateGroupRecord> {
  const useTable = await detectGroupsTable();
  if (useTable) {
    await supabaseUpsert("trainer_certificate_groups", [groupToDbRow(group)], "id");
    return group;
  }
  const all = await readMetaGroups();
  const idx = all.findIndex((g) => g.id === group.id);
  if (idx >= 0) all[idx] = group;
  else all.unshift(group);
  await writeMetaGroups(all);
  return group;
}

export async function deleteTrainerCertGroupInStore(groupId: string): Promise<boolean> {
  const useTable = await detectGroupsTable();
  if (useTable) {
    await supabaseUpdate(
      "trainer_certifications",
      [["group_id", `eq.${groupId}`]],
      { group_id: null }
    ).catch(() => undefined);
    await supabaseDelete("trainer_certificate_groups", [["id", `eq.${groupId}`]]);
    return true;
  }
  const all = await readMetaGroups();
  const prevLen = all.length;
  const next = all.filter((g) => g.id !== groupId);
  if (next.length === prevLen) return false;
  await writeMetaGroups(next);
  return true;
}

export async function assignCertGroupIdInDb(certId: string, groupId: string | null): Promise<void> {
  await supabaseUpdate(
    "trainer_certifications",
    [["id", `eq.${certId}`]],
    { group_id: groupId }
  ).catch((err) => {
    if (!isMissingSchemaError(err)) return;
  });
}

/**
 * Ensures every existing trainer certificate belongs to a `Judul Sertifikat` group,
 * auto-creating groups named identically to each distinct category (`title = category`)
 * whenever a certificate has no `groupId` yet.
 */
export async function syncTrainerCertGroupsWithCertificates(params: {
  certificates: TrainerCertificationRecord[];
  actor?: Pick<UserAccount, "id" | "fullName">;
}): Promise<{
  groups: TrainerCertGroupSummaryDTO[];
  certificatesWithGroup: TrainerCertificationRecord[];
  storageMode: "tables" | "meta_fallback";
}> {
  const { groups: rawGroups, storageMode } = await listRawTrainerCertGroups();
  const byId = new Map<string, TrainerCertificateGroupRecord>();
  const byTitleLower = new Map<string, TrainerCertificateGroupRecord>();
  for (const g of rawGroups) {
    byId.set(g.id, g);
    byTitleLower.set(g.title.trim().toLowerCase(), g);
  }

  const now = formatDateTimeNow();
  const createdGroups: TrainerCertificateGroupRecord[] = [];
  const certGroupUpdates: Array<{ certId: string; groupId: string }> = [];

  const certificatesWithGroup: TrainerCertificationRecord[] = params.certificates.map((cert) => {
    if (cert.groupId && byId.has(cert.groupId)) {
      return cert;
    }
    const cat = normalizeTrainerCertCategory(cert.category);
    const detId = deterministicGroupIdFromCategory(cat);
    let targetGroup = byId.get(detId) || byTitleLower.get(cat.toLowerCase());
    if (!targetGroup) {
      targetGroup = {
        id: detId,
        title: cat,
        category: cat,
        description: `Kelompok sertifikat pemateri dari kategori "${cat}".`,
        defaultSubtitle: CERT_DEFAULT_SUBTITLE,
        defaultOrganizationName: CERT_DEFAULT_ORGANIZATION,
        defaultOrganizerText: CERT_DEFAULT_ORGANIZER,
        defaultRoleStatement: CERT_DEFAULT_ROLE_STATEMENT,
        defaultSignerName: CERT_DEFAULT_SIGNER_NAME,
        defaultSignerTitle: CERT_DEFAULT_SIGNER_TITLE,
        defaultShowQr: true,
        createdBy: params.actor?.id || "system-migration",
        createdByName: params.actor?.fullName || "Migrasi Kategori Otomatis",
        createdAt: now,
        updatedAt: now,
      };
      byId.set(targetGroup.id, targetGroup);
      byTitleLower.set(targetGroup.title.trim().toLowerCase(), targetGroup);
      createdGroups.push(targetGroup);
    }
    certGroupUpdates.push({ certId: cert.id, groupId: targetGroup.id });
    return { ...cert, groupId: targetGroup.id };
  });

  if (createdGroups.length > 0) {
    for (const grp of createdGroups) {
      await upsertTrainerCertGroupInStore(grp).catch(() => undefined);
    }
  }
  if (certGroupUpdates.length > 0 && storageMode === "tables") {
    for (const upd of certGroupUpdates.slice(0, 50)) {
      await assignCertGroupIdInDb(upd.certId, upd.groupId);
    }
  }

  const countMap = new Map<string, { total: number; valid: number; revoked: number }>();
  for (const cert of certificatesWithGroup) {
    if (!cert.groupId) continue;
    const prev = countMap.get(cert.groupId) || { total: 0, valid: 0, revoked: 0 };
    prev.total += 1;
    if (cert.status === "valid") prev.valid += 1;
    else prev.revoked += 1;
    countMap.set(cert.groupId, prev);
  }

  const summaries: TrainerCertGroupSummaryDTO[] = Array.from(byId.values())
    .map((g) => {
      const c = countMap.get(g.id) || { total: 0, valid: 0, revoked: 0 };
      return {
        ...g,
        totalCount: c.total,
        validCount: c.valid,
        revokedCount: c.revoked,
      };
    })
    .sort((a, b) => b.totalCount - a.totalCount || a.title.localeCompare(b.title));

  return { groups: summaries, certificatesWithGroup, storageMode };
}
