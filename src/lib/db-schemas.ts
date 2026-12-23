/**
 * Registry pemetaan tabel & RPC LMS ke schema PostgreSQL/Supabase berdasarkan domain fungsional.
 * Menjaga isolasi data antar-fungsi sambil mempertahankan relasi cross-schema Foreign Key.
 */

export type LmsDbSchemaName =
  | "master"
  | "identity"
  | "curriculum"
  | "assessment"
  | "training_ops"
  | "meeting"
  | "library"
  | "ai_assistant"
  | "certification"
  | "audit"
  | "public";

export type LmsSupabaseSchemaMode = "auto" | "multi_schema" | "public";

export interface DomainSchemaDefinition {
  schema: Exclude<LmsDbSchemaName, "public">;
  label: string;
  purpose: string;
  tables: readonly string[];
  views?: readonly string[];
  rpcs?: readonly string[];
}

export const LMS_DOMAIN_SCHEMAS: readonly DomainSchemaDefinition[] = [
  {
    schema: "master",
    label: "Master Data & Konfigurasi",
    purpose: "Data referensi perusahaan, cabang/system operasi, departemen, jabatan, job level, program & system_meta.",
    tables: [
      "system_meta",
      "companies",
      "placements",
      "departments",
      "job_positions",
      "job_levels",
      "department_job_levels",
      "training_names",
    ],
  },
  {
    schema: "identity",
    label: "Identitas, Auth & Profil",
    purpose: "Akun user, foto profil permanen, sesi login 24 jam, revoked JWT, token verifikasi email & notifikasi user.",
    tables: [
      "users",
      "user_profile_images",
      "user_sessions",
      "revoked_tokens",
      "email_verification_tokens",
      "notifications",
    ],
  },
  {
    schema: "curriculum",
    label: "Kurikulum & Materi",
    purpose: "Modul pembelajaran, bobot evaluasi, silabus, penyimpanan file materi BYTEA di DB, Future Leader, catatan & histori sesi modul.",
    tables: [
      "modules",
      "module_weight_configs",
      "module_materials",
      "module_uploaded_files",
      "module_uploaded_file_chunks",
      "tiered_programs",
      "personal_notes",
      "module_training_histories",
    ],
  },
  {
    schema: "assessment",
    label: "Quiz, Bank Soal & Evaluasi",
    purpose: "Paket assessment, bank soal MC/Essay/Case/TTS/Games, snapshot distribusi audiens, sesi attempt & submisi nilai.",
    tables: [
      "quiz_packages",
      "mc_questions",
      "essay_prompts",
      "case_tasks",
      "crossword_clues",
      "sop_games",
      "assessment_distributions",
      "assessment_submissions",
      "quiz_attempt_sessions",
    ],
  },
  {
    schema: "training_ops",
    label: "Operasional Pelatihan",
    purpose: "Penjadwalan batch, pendaftaran enrollment peserta, penugasan awal & log progres penyelesaian materi.",
    tables: [
      "schedules",
      "enrollments",
      "learning_assignments",
      "material_progress_logs",
    ],
  },
  {
    schema: "meeting",
    label: "Kelas Online & WebRTC Local",
    purpose: "Ruang kelas virtual, peserta meeting, absensi ruang, pesan obrolan & sinyal WebRTC.",
    tables: [
      "virtual_rooms",
      "virtual_room_participants",
      "virtual_room_messages",
      "virtual_room_events",
    ],
  },
  {
    schema: "library",
    label: "Pustaka Kerja & SOP",
    purpose: "Katalog dokumen SOP, tutorial kerja & relasi view lintas departemen/level.",
    tables: ["library_items"],
    views: ["v_pustaka_kerja_departemen"],
  },
  {
    schema: "ai_assistant",
    label: "Vira AI Assistant",
    purpose: "Dokumen & vektor chunk Knowledge Base RAG lokal, riwayat chat Vira & agenda tugas pribadi user.",
    tables: [
      "kb_documents",
      "kb_chunks",
      "chat_sessions",
      "chat_messages",
      "user_personal_tasks",
    ],
  },
  {
    schema: "certification",
    label: "Sertifikasi Pemateri",
    purpose: "Penerbitan sertifikat digital pemateri, verifikasi QR, gambar PNG permanen & alokasi nomor seri atomik.",
    tables: ["trainer_certifications", "trainer_certificate_images"],
    rpcs: ["fn_allocate_next_serial"],
  },
  {
    schema: "audit",
    label: "Audit & Tata Kelola Approval",
    purpose: "Riwayat persetujuan Head Admin dan jejak audit sistem (append-only immutable trails).",
    tables: ["approval_histories", "audit_logs"],
  },
];

export const TABLE_SCHEMA_MAP: Readonly<Record<string, LmsDbSchemaName>> = (() => {
  const map: Record<string, LmsDbSchemaName> = {};
  for (const def of LMS_DOMAIN_SCHEMAS) {
    for (const tbl of def.tables) {
      map[tbl] = def.schema;
    }
    for (const view of def.views || []) {
      map[view] = def.schema;
    }
  }
  return map;
})();

export const RPC_SCHEMA_MAP: Readonly<Record<string, LmsDbSchemaName>> = (() => {
  const map: Record<string, LmsDbSchemaName> = {};
  for (const def of LMS_DOMAIN_SCHEMAS) {
    for (const fn of def.rpcs || []) {
      map[fn] = def.schema;
    }
  }
  return map;
})();

export function normalizeUnqualifiedDbName(name: string): {
  explicitSchema?: LmsDbSchemaName;
  objectName: string;
} {
  const trimmed = String(name || "").trim();
  const dotIdx = trimmed.indexOf(".");
  if (dotIdx > 0 && dotIdx < trimmed.length - 1) {
    return {
      explicitSchema: trimmed.slice(0, dotIdx) as LmsDbSchemaName,
      objectName: trimmed.slice(dotIdx + 1),
    };
  }
  return { objectName: trimmed };
}

export function getTableSchema(tableName: string): LmsDbSchemaName {
  const { explicitSchema, objectName } = normalizeUnqualifiedDbName(tableName);
  if (explicitSchema) return explicitSchema;
  return TABLE_SCHEMA_MAP[objectName] || "public";
}

export function getRpcSchema(fnName: string): LmsDbSchemaName {
  const { explicitSchema, objectName } = normalizeUnqualifiedDbName(fnName);
  if (explicitSchema) return explicitSchema;
  return RPC_SCHEMA_MAP[objectName] || "public";
}

export function getSupabaseSchemaMode(): LmsSupabaseSchemaMode {
  const raw = String(process.env.SUPABASE_SCHEMA_MODE || "auto")
    .trim()
    .toLowerCase();
  if (raw === "public" || raw === "legacy") return "public";
  if (raw === "multi_schema" || raw === "strict") return "multi_schema";
  return "auto";
}

export const EXPOSED_SCHEMAS_CSV = [
  "public",
  ...LMS_DOMAIN_SCHEMAS.map((s) => s.schema),
].join(", ");
