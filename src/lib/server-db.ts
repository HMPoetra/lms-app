import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  AssessmentSubmissionRecord,
  AuditLogItem,
  CaseStudyTask,
  CrosswordClueItem,
  EssayPrompt,
  GradingWeightsMap,
  LMSStoreSnapshot,
  MasterCompany,
  MasterJobLevel,
  MasterJobPosition,
  MasterPlacement,
  MasterTrainingName,
  ModuleArenaWeightConfig,
  ModuleItem,
  ModuleMaterial,
  ModuleQuizPackage,
  MultipleChoiceQuestion,
  QuizAttemptSession,
  QuizCategory,
  SopGameChallenge,
  TieredSchoolProgram,
  TrainingReport,
  TrainingSchedule,
  UserAccount,
  UserTrainingEnrollment,
} from "./lms-types";
import { buildInitialSeedSnapshot } from "./lms-seed";
import {
  DEFAULT_MODULE_WEIGHT_CONFIG,
  DEFAULT_ZERO_WEIGHTS,
  formatDateTimeNow,
} from "./lms-engine";
import {
  hashPasswordScrypt,
  hashSessionTokenForRevocation,
  serverCache,
} from "./server-security";

export type DbUserRow = UserAccount & { passwordHash: string };

const DEFAULT_DEMO_PASSWORD = "Password123!";

interface SnapshotCacheEntry {
  dbPath: string;
  dataVersion: number;
  snapshot: LMSStoreSnapshot;
}

const g = globalThis as typeof globalThis & {
  __megavisionSqliteDb?: DatabaseSync;
  __megavisionSqlitePath?: string;
  __megavisionSnapshotCache?: SnapshotCacheEntry | null;
  __megavisionRevokedTokens?: {
    dbPath: string;
    dataVersion: number;
    entries: Map<string, number>;
    lastPruneMs: number;
  } | null;
};

function getSqliteDataVersion(db: DatabaseSync): number {
  const row = db.prepare("PRAGMA data_version").get() as
    | { data_version?: number }
    | undefined;
  return Number(row?.data_version || 0);
}

export function invalidateSnapshotCache(): void {
  g.__megavisionSnapshotCache = null;
}

export function commitSnapshotCache(db: DatabaseSync, snapshot: LMSStoreSnapshot): void {
  const dbPath = g.__megavisionSqlitePath || resolveSqlitePath();
  const hasRawPasswords = snapshot.users.some((u) => u.password !== undefined);
  const cachedSnapshot = hasRawPasswords
    ? {
        ...snapshot,
        users: snapshot.users.map((u) =>
          u.password !== undefined ? { ...u, password: undefined } : u
        ),
      }
    : snapshot;
  g.__megavisionSnapshotCache = {
    dbPath,
    dataVersion: getSqliteDataVersion(db),
    snapshot: cachedSnapshot,
  };
}

function resolveSqlitePath(): string {
  const configured = (process.env.LMS_SQLITE_PATH || "").trim();
  if (configured) {
    return path.isAbsolute(configured)
      ? configured
      : path.join(process.cwd(), configured);
  }
  const isServerless = Boolean(
    process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME
  );
  if (isServerless) {
    return path.join(os.tmpdir(), "lms.sqlite");
  }
  return path.join(process.cwd(), "data/lms.sqlite");
}

function initializeSchema(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS system_meta (
      meta_key TEXT PRIMARY KEY,
      meta_value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS companies (
      id INTEGER PRIMARY KEY,
      company_code TEXT NOT NULL UNIQUE,
      company_name TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS placements (
      id INTEGER PRIMARY KEY,
      placement_name TEXT NOT NULL,
      region TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS job_positions (
      id INTEGER PRIMARY KEY,
      position_name TEXT NOT NULL,
      department TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS job_levels (
      id INTEGER PRIMARY KEY,
      level_name TEXT NOT NULL,
      level_rank INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS training_names (
      id INTEGER PRIMARY KEY,
      training_code TEXT NOT NULL UNIQUE,
      training_title TEXT NOT NULL,
      default_method TEXT NOT NULL DEFAULT 'Offline',
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone_number TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL,
      gender TEXT NOT NULL DEFAULT 'Male',
      company_id INTEGER NOT NULL REFERENCES companies(id),
      placement_id INTEGER NOT NULL REFERENCES placements(id),
      job_position_id INTEGER NOT NULL REFERENCES job_positions(id),
      job_level_id INTEGER NOT NULL REFERENCES job_levels(id),
      is_active INTEGER NOT NULL DEFAULT 1,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS modules (
      id INTEGER PRIMARY KEY,
      module_code TEXT NOT NULL UNIQUE,
      training_name_id INTEGER NOT NULL REFERENCES training_names(id),
      module_title TEXT NOT NULL,
      syllabus_summary TEXT NOT NULL DEFAULT '',
      learning_objectives TEXT,
      category TEXT,
      level TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      owner_trainer_id TEXT,
      prerequisite_module_ids_json TEXT NOT NULL DEFAULT '[]',
      total_materials INTEGER NOT NULL DEFAULT 0,
      standard_hours INTEGER NOT NULL DEFAULT 8,
      passing_grade INTEGER NOT NULL DEFAULT 75,
      created_by TEXT NOT NULL,
      verification_status TEXT NOT NULL DEFAULT 'Pending Verification',
      verified_by TEXT,
      verified_at TEXT,
      rejection_reason TEXT,
      created_at TEXT NOT NULL,
      lock_task_until_materials_completed INTEGER NOT NULL DEFAULT 0,
      transcript_category_labels_json TEXT
    );

    CREATE TABLE IF NOT EXISTS module_weight_configs (
      module_id INTEGER PRIMARY KEY REFERENCES modules(id) ON DELETE CASCADE,
      enabled_categories_json TEXT NOT NULL DEFAULT '[]',
      weights_json TEXT NOT NULL,
      weight_modes_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS module_materials (
      id INTEGER PRIMARY KEY,
      module_id INTEGER NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
      material_title TEXT NOT NULL,
      content_type TEXT NOT NULL,
      content_url TEXT NOT NULL DEFAULT '',
      description TEXT,
      content_body TEXT,
      sequence_order INTEGER NOT NULL,
      estimated_minutes INTEGER NOT NULL DEFAULT 30,
      is_mandatory INTEGER NOT NULL DEFAULT 1,
      quiz_id TEXT,
      is_exam INTEGER NOT NULL DEFAULT 0,
      requires_all_prior_completed INTEGER NOT NULL DEFAULT 0,
      quiz_lock_type TEXT NOT NULL DEFAULT 'none',
      quiz_is_manually_unlocked INTEGER NOT NULL DEFAULT 0,
      required_material_title TEXT,
      zoom_meeting_title TEXT,
      exam_gating_mode TEXT,
      required_checkpoint_order INTEGER,
      required_checkpoint_title TEXT,
      passing_grade INTEGER
    );

    CREATE TABLE IF NOT EXISTS quiz_packages (
      id TEXT PRIMARY KEY,
      module_id INTEGER NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
      linked_module_ids_json TEXT NOT NULL DEFAULT '[]',
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT,
      instructions TEXT,
      estimated_minutes INTEGER NOT NULL DEFAULT 25,
      passing_grade INTEGER NOT NULL DEFAULT 75,
      attempt_limit INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS mc_questions (
      id INTEGER PRIMARY KEY,
      module_id INTEGER NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
      quiz_package_id TEXT REFERENCES quiz_packages(id) ON DELETE CASCADE,
      question TEXT NOT NULL,
      options_json TEXT NOT NULL,
      correct_index INTEGER NOT NULL,
      weight REAL
    );

    CREATE TABLE IF NOT EXISTS essay_prompts (
      id INTEGER PRIMARY KEY,
      module_id INTEGER NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
      quiz_package_id TEXT REFERENCES quiz_packages(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      prompt TEXT NOT NULL,
      rubric_keywords_json TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS case_tasks (
      id INTEGER PRIMARY KEY,
      module_id INTEGER NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
      quiz_package_id TEXT REFERENCES quiz_packages(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      scenario TEXT NOT NULL,
      deliverables_json TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS crossword_clues (
      id INTEGER PRIMARY KEY,
      module_id INTEGER NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
      quiz_package_id TEXT REFERENCES quiz_packages(id) ON DELETE CASCADE,
      clue_number INTEGER NOT NULL,
      direction TEXT NOT NULL,
      word TEXT NOT NULL,
      clue TEXT NOT NULL,
      row_idx INTEGER NOT NULL,
      col_idx INTEGER NOT NULL,
      weight REAL
    );

    CREATE TABLE IF NOT EXISTS sop_games (
      id INTEGER PRIMARY KEY,
      module_id INTEGER NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
      quiz_package_id TEXT REFERENCES quiz_packages(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      ordered_steps_json TEXT NOT NULL,
      step_weights_json TEXT
    );

    CREATE TABLE IF NOT EXISTS tiered_programs (
      id INTEGER PRIMARY KEY,
      program_code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      target_level TEXT,
      category TEXT,
      owner_trainer_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Draft',
      allow_periodic_session_add INTEGER NOT NULL DEFAULT 1,
      sessions_json TEXT NOT NULL DEFAULT '[]',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS schedules (
      id INTEGER PRIMARY KEY,
      batch_code TEXT NOT NULL UNIQUE,
      training_name_id INTEGER NOT NULL REFERENCES training_names(id),
      module_id INTEGER NOT NULL REFERENCES modules(id),
      trainer_id TEXT NOT NULL,
      placement_id INTEGER NOT NULL REFERENCES placements(id),
      method TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      duration_value REAL NOT NULL,
      duration_unit TEXT NOT NULL,
      total_hours REAL NOT NULL,
      room_or_link TEXT NOT NULL,
      max_quota INTEGER NOT NULL DEFAULT 25,
      schedule_status TEXT NOT NULL DEFAULT 'Pending',
      participant_enrollment_ids_json TEXT NOT NULL DEFAULT '[]',
      attendance_map_json TEXT NOT NULL DEFAULT '{}',
      attendance_by_date_json TEXT NOT NULL DEFAULT '{}',
      attendance_history_json TEXT NOT NULL DEFAULT '[]',
      override_unapproved_reason TEXT,
      override_approved_by TEXT
    );

    CREATE TABLE IF NOT EXISTS enrollments (
      id INTEGER PRIMARY KEY,
      trainee_id TEXT NOT NULL REFERENCES users(id),
      schedule_id INTEGER,
      full_name TEXT NOT NULL,
      phone_number TEXT NOT NULL DEFAULT '',
      job_position_id INTEGER NOT NULL,
      job_level_id INTEGER NOT NULL,
      placement_id INTEGER NOT NULL,
      gender TEXT NOT NULL DEFAULT 'Male',
      company_id INTEGER NOT NULL,
      training_name_id INTEGER NOT NULL,
      method TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending',
      trainer_id TEXT NOT NULL,
      duration_value REAL NOT NULL DEFAULT 8,
      duration_unit TEXT NOT NULL DEFAULT 'Hour',
      hours REAL NOT NULL DEFAULT 8,
      module_id INTEGER NOT NULL REFERENCES modules(id),
      final_grade REAL NOT NULL DEFAULT 0,
      quiz_scores_json TEXT NOT NULL DEFAULT '{}',
      custom_category_titles_json TEXT,
      manual_transcript_entries_json TEXT NOT NULL DEFAULT '[]',
      essay_answer_text TEXT,
      task_submission_url TEXT,
      trainer_feedback TEXT,
      completed_material_ids_json TEXT NOT NULL DEFAULT '[]',
      material_notes_json TEXT NOT NULL DEFAULT '{}',
      proctoring_violations_json TEXT NOT NULL DEFAULT '[]',
      final_exam_score REAL,
      final_exam_passed INTEGER NOT NULL DEFAULT 0,
      final_exam_title TEXT,
      is_passed INTEGER NOT NULL DEFAULT 0,
      certificate_number TEXT UNIQUE,
      certificate_status TEXT,
      certificate_issued_at TEXT,
      certificate_revoked_at TEXT,
      certificate_revoked_reason TEXT,
      certificate_history_json TEXT NOT NULL DEFAULT '[]',
      enrolled_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS assessment_submissions (
      id INTEGER PRIMARY KEY,
      module_id INTEGER NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
      quiz_package_id TEXT,
      category TEXT NOT NULL,
      enrollment_id INTEGER REFERENCES enrollments(id) ON DELETE CASCADE,
      participant_name TEXT NOT NULL,
      participant_unit TEXT NOT NULL DEFAULT '',
      score REAL NOT NULL DEFAULT 0,
      raw_score REAL,
      weighting_mode TEXT NOT NULL DEFAULT 'auto',
      detail_summary TEXT NOT NULL DEFAULT '',
      duration_seconds INTEGER,
      submitted_at TEXT NOT NULL,
      answers_json TEXT,
      entry_source TEXT NOT NULL DEFAULT 'form',
      review_status TEXT NOT NULL DEFAULT 'auto',
      suggested_score REAL,
      graded_by TEXT,
      graded_by_name TEXT,
      graded_at TEXT,
      is_exam INTEGER NOT NULL DEFAULT 0,
      exam_material_id INTEGER,
      is_remedial INTEGER NOT NULL DEFAULT 0,
      remedial_number INTEGER,
      attempt_number INTEGER,
      score_before REAL,
      score_after REAL,
      previous_submission_id INTEGER,
      trainer_note TEXT
    );

    CREATE TABLE IF NOT EXISTS quiz_attempt_sessions (
      id TEXT PRIMARY KEY,
      enrollment_id INTEGER NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
      trainee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      module_id INTEGER NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
      quiz_package_id TEXT,
      exam_material_id INTEGER,
      is_exam INTEGER NOT NULL DEFAULT 0,
      started_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      submitted_at TEXT,
      status TEXT NOT NULL DEFAULT 'active'
    );

    CREATE TABLE IF NOT EXISTS personal_notes (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      material_id INTEGER NOT NULL,
      note_text TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, material_id)
    );

    CREATE TABLE IF NOT EXISTS training_reports (
      id INTEGER PRIMARY KEY,
      report_title TEXT NOT NULL,
      report_date TEXT NOT NULL,
      method TEXT NOT NULL,
      placement_id INTEGER NOT NULL,
      job_position_id INTEGER NOT NULL,
      total_participants INTEGER NOT NULL DEFAULT 0,
      total_hours REAL NOT NULL DEFAULT 0,
      total_materials INTEGER NOT NULL DEFAULT 0,
      remarks TEXT NOT NULL DEFAULT '',
      is_weekly_tc_report INTEGER NOT NULL DEFAULT 0,
      documentation_urls_json TEXT NOT NULL DEFAULT '[]',
      verification_status TEXT NOT NULL DEFAULT 'Pending Verification',
      created_by TEXT NOT NULL,
      verified_by TEXT,
      verified_at TEXT,
      revision_note TEXT,
      created_at TEXT NOT NULL,
      module_id INTEGER,
      module_code TEXT,
      module_title TEXT,
      schedule_id INTEGER,
      batch_code TEXT,
      attendance_rate REAL,
      pass_rate REAL,
      accessed_participants_json TEXT
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      user_role TEXT NOT NULL,
      action_type TEXT NOT NULL,
      target_table TEXT NOT NULL,
      entity_id TEXT,
      old_values TEXT NOT NULL DEFAULT '{}',
      new_values TEXT NOT NULL DEFAULT '{}',
      reason TEXT,
      created_at TEXT NOT NULL
    );
  `);

  // Backward-compatible schema migration for existing SQLite databases & indexes
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_users_email_lower ON users (LOWER(email));
    CREATE TABLE IF NOT EXISTS revoked_tokens (
      token_hash TEXT PRIMARY KEY,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_revoked_tokens_exp ON revoked_tokens (expires_at);
  `);
  const matCols = db.prepare("PRAGMA table_info(module_materials)").all() as Array<{
    name?: string;
  }>;
  if (!matCols.some((c) => c.name === "passing_grade")) {
    db.exec("ALTER TABLE module_materials ADD COLUMN passing_grade INTEGER;");
  }
}

function clearOperationalTables(db: DatabaseSync): void {
  db.exec(`
    DELETE FROM quiz_attempt_sessions;
    DELETE FROM personal_notes;
    DELETE FROM assessment_submissions;
    DELETE FROM enrollments;
    DELETE FROM schedules;
    DELETE FROM tiered_programs;
    DELETE FROM sop_games;
    DELETE FROM crossword_clues;
    DELETE FROM case_tasks;
    DELETE FROM essay_prompts;
    DELETE FROM mc_questions;
    DELETE FROM quiz_packages;
    DELETE FROM module_materials;
    DELETE FROM module_weight_configs;
    DELETE FROM modules;
    DELETE FROM training_reports;
    DELETE FROM audit_logs;
    DELETE FROM users;
    DELETE FROM training_names;
    DELETE FROM job_levels;
    DELETE FROM job_positions;
    DELETE FROM placements;
    DELETE FROM companies;
  `);
}

interface DiffResult<T, K> {
  upserts: T[];
  deletedIds: K[];
}

function diffById<T extends { id: K }, K extends string | number>(
  prevList: readonly T[] | undefined,
  nextList: readonly T[]
): DiffResult<T, K> {
  if (!prevList) {
    return { upserts: [...nextList], deletedIds: [] };
  }
  if (prevList === nextList) {
    return { upserts: [], deletedIds: [] };
  }
  const prevMap = new Map<K, T>();
  for (const item of prevList) {
    prevMap.set(item.id, item);
  }
  const nextIds = new Set<K>();
  const upserts: T[] = [];
  for (const item of nextList) {
    nextIds.add(item.id);
    if (prevMap.get(item.id) !== item) {
      upserts.push(item);
    }
  }
  const deletedIds: K[] = [];
  for (const prevItem of prevList) {
    if (!nextIds.has(prevItem.id)) {
      deletedIds.push(prevItem.id);
    }
  }
  return { upserts, deletedIds };
}

function runDeletes(
  db: DatabaseSync,
  table: string,
  column: string,
  ids: readonly (string | number)[]
): void {
  if (ids.length === 0) return;
  const stmt = db.prepare(`DELETE FROM ${table} WHERE ${column} = ?`);
  for (const id of ids) {
    stmt.run(id);
  }
}

export function writeSnapshotIntoDb(
  db: DatabaseSync,
  snapshot: LMSStoreSnapshot,
  preservedPasswordHashes?: Map<string, string>,
  prevSnapshot?: LMSStoreSnapshot
): void {
  const isFullReset = !prevSnapshot;
  if (isFullReset) {
    clearOperationalTables(db);
  }

  const compDiff = diffById(prevSnapshot?.companies, snapshot.companies);
  const placeDiff = diffById(prevSnapshot?.placements, snapshot.placements);
  const posDiff = diffById(prevSnapshot?.jobPositions, snapshot.jobPositions);
  const lvlDiff = diffById(prevSnapshot?.jobLevels, snapshot.jobLevels);
  const trnDiff = diffById(prevSnapshot?.trainingNames, snapshot.trainingNames);

  const rawUserDiff = diffById(prevSnapshot?.users, snapshot.users);
  // Ensure explicit password updates from preservedPasswordHashes still upsert changed hash users
  if (prevSnapshot && preservedPasswordHashes && preservedPasswordHashes.size > 0) {
    const queued = new Set(rawUserDiff.upserts.map((u) => u.id));
    for (const u of snapshot.users) {
      if (!queued.has(u.id) && (u.password || preservedPasswordHashes.has(u.id))) {
        rawUserDiff.upserts.push(u);
      }
    }
  }

  const modDiff = diffById(prevSnapshot?.modules, snapshot.modules);
  const matDiff = diffById(prevSnapshot?.materials, snapshot.materials);
  const pkgDiff = diffById(prevSnapshot?.quizPackages, snapshot.quizPackages);
  const mcDiff = diffById(prevSnapshot?.mcQuestions, snapshot.mcQuestions);
  const essayDiff = diffById(prevSnapshot?.essayPrompts, snapshot.essayPrompts);
  const taskDiff = diffById(prevSnapshot?.caseTasks, snapshot.caseTasks);
  const clueDiff = diffById(prevSnapshot?.crosswordClues, snapshot.crosswordClues);
  const gameDiff = diffById(prevSnapshot?.sopGames, snapshot.sopGames);
  const tieredDiff = diffById(prevSnapshot?.tieredPrograms, snapshot.tieredPrograms || []);
  const schedDiff = diffById(prevSnapshot?.schedules, snapshot.schedules);
  const enrDiff = diffById(prevSnapshot?.enrollments, snapshot.enrollments);
  const subDiff = diffById(prevSnapshot?.assessmentSubmissions, snapshot.assessmentSubmissions);
  const attemptDiff = diffById(prevSnapshot?.quizAttemptSessions, snapshot.quizAttemptSessions || []);
  const repDiff = diffById(prevSnapshot?.reports, snapshot.reports);

  // 1. Delete removed child rows in strict child-before-parent FK order (only during incremental mode)
  if (!isFullReset) {
    runDeletes(db, "quiz_attempt_sessions", "id", attemptDiff.deletedIds);
    runDeletes(db, "personal_notes", "user_id", rawUserDiff.deletedIds);
    runDeletes(db, "assessment_submissions", "id", subDiff.deletedIds);
    runDeletes(db, "enrollments", "id", enrDiff.deletedIds);
    runDeletes(db, "schedules", "id", schedDiff.deletedIds);
    runDeletes(db, "tiered_programs", "id", tieredDiff.deletedIds);
    runDeletes(db, "sop_games", "id", gameDiff.deletedIds);
    runDeletes(db, "crossword_clues", "id", clueDiff.deletedIds);
    runDeletes(db, "case_tasks", "id", taskDiff.deletedIds);
    runDeletes(db, "essay_prompts", "id", essayDiff.deletedIds);
    runDeletes(db, "mc_questions", "id", mcDiff.deletedIds);
    runDeletes(db, "quiz_packages", "id", pkgDiff.deletedIds);
    runDeletes(db, "module_materials", "id", matDiff.deletedIds);
    runDeletes(db, "module_weight_configs", "module_id", modDiff.deletedIds);
    runDeletes(db, "modules", "id", modDiff.deletedIds);
    runDeletes(db, "training_reports", "id", repDiff.deletedIds);
  }

  // 2. Upsert changed/new rows in strict parent-before-child FK order using ON CONFLICT DO UPDATE
  // (never INSERT OR REPLACE on parent tables, preventing SQLite ON DELETE CASCADE child wipes)
  if (compDiff.upserts.length > 0) {
    const stmt = db.prepare(`
      INSERT INTO companies (id, company_code, company_name, is_active) VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        company_code = excluded.company_code,
        company_name = excluded.company_name,
        is_active = excluded.is_active
    `);
    for (const c of compDiff.upserts) {
      stmt.run(c.id, c.companyCode, c.companyName, c.isActive ? 1 : 0);
    }
  }

  if (placeDiff.upserts.length > 0) {
    const stmt = db.prepare(`
      INSERT INTO placements (id, placement_name, region, is_active) VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        placement_name = excluded.placement_name,
        region = excluded.region,
        is_active = excluded.is_active
    `);
    for (const p of placeDiff.upserts) {
      stmt.run(p.id, p.placementName, p.region, p.isActive ? 1 : 0);
    }
  }

  if (posDiff.upserts.length > 0) {
    const stmt = db.prepare(`
      INSERT INTO job_positions (id, position_name, department, is_active) VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        position_name = excluded.position_name,
        department = excluded.department,
        is_active = excluded.is_active
    `);
    for (const p of posDiff.upserts) {
      stmt.run(p.id, p.positionName, p.department, p.isActive ? 1 : 0);
    }
  }

  if (lvlDiff.upserts.length > 0) {
    const stmt = db.prepare(`
      INSERT INTO job_levels (id, level_name, level_rank, is_active) VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        level_name = excluded.level_name,
        level_rank = excluded.level_rank,
        is_active = excluded.is_active
    `);
    for (const l of lvlDiff.upserts) {
      stmt.run(l.id, l.levelName, l.levelRank, l.isActive ? 1 : 0);
    }
  }

  if (trnDiff.upserts.length > 0) {
    const stmt = db.prepare(`
      INSERT INTO training_names (id, training_code, training_title, default_method, is_active) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        training_code = excluded.training_code,
        training_title = excluded.training_title,
        default_method = excluded.default_method,
        is_active = excluded.is_active
    `);
    for (const t of trnDiff.upserts) {
      stmt.run(t.id, t.trainingCode, t.trainingTitle, t.defaultMethod, t.isActive ? 1 : 0);
    }
  }

  if (rawUserDiff.upserts.length > 0) {
    const upsertUserKeepHash = db.prepare(`
      INSERT INTO users (id, full_name, email, phone_number, role, gender, company_id, placement_id, job_position_id, job_level_id, is_active, password_hash, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        full_name = excluded.full_name,
        email = excluded.email,
        phone_number = excluded.phone_number,
        role = excluded.role,
        gender = excluded.gender,
        company_id = excluded.company_id,
        placement_id = excluded.placement_id,
        job_position_id = excluded.job_position_id,
        job_level_id = excluded.job_level_id,
        is_active = excluded.is_active
    `);
    const upsertUserNewHash = db.prepare(`
      INSERT INTO users (id, full_name, email, phone_number, role, gender, company_id, placement_id, job_position_id, job_level_id, is_active, password_hash, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        full_name = excluded.full_name,
        email = excluded.email,
        phone_number = excluded.phone_number,
        role = excluded.role,
        gender = excluded.gender,
        company_id = excluded.company_id,
        placement_id = excluded.placement_id,
        job_position_id = excluded.job_position_id,
        job_level_id = excluded.job_level_id,
        is_active = excluded.is_active,
        password_hash = excluded.password_hash
    `);
    for (const u of rawUserDiff.upserts) {
      const rawPw = u.password?.trim();
      const explicitFromMap = preservedPasswordHashes?.get(u.id);
      if (rawPw || explicitFromMap) {
        const pwHash =
          rawPw && rawPw.includes(":")
            ? rawPw
            : rawPw
              ? hashPasswordScrypt(rawPw)
              : explicitFromMap!;
        upsertUserNewHash.run(
          u.id,
          u.fullName,
          u.email.toLowerCase(),
          u.phoneNumber || "",
          u.role,
          u.gender || "Male",
          u.companyId,
          u.placementId,
          u.jobPositionId,
          u.jobLevelId,
          u.isActive ? 1 : 0,
          pwHash,
          u.createdAt
        );
      } else {
        // Fallback hash only used if inserting a brand-new user without preset password; existing row keeps password_hash
        const existingRow = prevSnapshot?.users.some((x) => x.id === u.id)
          ? undefined
          : (db.prepare("SELECT password_hash FROM users WHERE id = ?").get(u.id) as
              | { password_hash?: string }
              | undefined);
        const fallbackHash =
          existingRow?.password_hash || hashPasswordScrypt(DEFAULT_DEMO_PASSWORD);
        upsertUserKeepHash.run(
          u.id,
          u.fullName,
          u.email.toLowerCase(),
          u.phoneNumber || "",
          u.role,
          u.gender || "Male",
          u.companyId,
          u.placementId,
          u.jobPositionId,
          u.jobLevelId,
          u.isActive ? 1 : 0,
          fallbackHash,
          u.createdAt
        );
      }
    }
  }

  if (modDiff.upserts.length > 0) {
    const stmt = db.prepare(`
      INSERT INTO modules (id, module_code, training_name_id, module_title, syllabus_summary, learning_objectives, category, level, version, owner_trainer_id, prerequisite_module_ids_json, total_materials, standard_hours, passing_grade, created_by, verification_status, verified_by, verified_at, rejection_reason, created_at, lock_task_until_materials_completed, transcript_category_labels_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        module_code = excluded.module_code,
        training_name_id = excluded.training_name_id,
        module_title = excluded.module_title,
        syllabus_summary = excluded.syllabus_summary,
        learning_objectives = excluded.learning_objectives,
        category = excluded.category,
        level = excluded.level,
        version = excluded.version,
        owner_trainer_id = excluded.owner_trainer_id,
        prerequisite_module_ids_json = excluded.prerequisite_module_ids_json,
        total_materials = excluded.total_materials,
        standard_hours = excluded.standard_hours,
        passing_grade = excluded.passing_grade,
        created_by = excluded.created_by,
        verification_status = excluded.verification_status,
        verified_by = excluded.verified_by,
        verified_at = excluded.verified_at,
        rejection_reason = excluded.rejection_reason,
        created_at = excluded.created_at,
        lock_task_until_materials_completed = excluded.lock_task_until_materials_completed,
        transcript_category_labels_json = excluded.transcript_category_labels_json
    `);
    for (const m of modDiff.upserts) {
      stmt.run(
        m.id,
        m.moduleCode,
        m.trainingNameId,
        m.moduleTitle,
        m.syllabusSummary || "",
        m.learningObjectives ?? null,
        m.category ?? null,
        m.level ?? null,
        m.version ?? 1,
        m.ownerTrainerId ?? null,
        JSON.stringify(m.prerequisiteModuleIds || []),
        m.totalMaterials ?? 0,
        m.standardHours,
        m.passingGrade,
        m.createdBy,
        m.verificationStatus,
        m.verifiedBy ?? null,
        m.verifiedAt ?? null,
        m.rejectionReason ?? null,
        m.createdAt,
        m.lockTaskUntilMaterialsCompleted ? 1 : 0,
        m.transcriptCategoryLabels ? JSON.stringify(m.transcriptCategoryLabels) : null
      );
    }
  }

  const weightMapsChanged =
    isFullReset ||
    modDiff.upserts.length > 0 ||
    prevSnapshot?.moduleEnabledCategories !== snapshot.moduleEnabledCategories ||
    prevSnapshot?.moduleWeights !== snapshot.moduleWeights ||
    prevSnapshot?.moduleWeightModes !== snapshot.moduleWeightModes;
  if (weightMapsChanged && snapshot.modules.length > 0) {
    const stmt = db.prepare(`
      INSERT INTO module_weight_configs (module_id, enabled_categories_json, weights_json, weight_modes_json)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(module_id) DO UPDATE SET
        enabled_categories_json = excluded.enabled_categories_json,
        weights_json = excluded.weights_json,
        weight_modes_json = excluded.weight_modes_json
    `);
    for (const m of snapshot.modules) {
      const modChanged =
        isFullReset ||
        modDiff.upserts.some((x) => x.id === m.id) ||
        prevSnapshot?.moduleEnabledCategories[m.id] !== snapshot.moduleEnabledCategories[m.id] ||
        prevSnapshot?.moduleWeights[m.id] !== snapshot.moduleWeights[m.id] ||
        prevSnapshot?.moduleWeightModes[m.id] !== snapshot.moduleWeightModes[m.id];
      if (!modChanged) continue;
      stmt.run(
        m.id,
        JSON.stringify(snapshot.moduleEnabledCategories[m.id] || []),
        JSON.stringify(snapshot.moduleWeights[m.id] || DEFAULT_ZERO_WEIGHTS),
        JSON.stringify(snapshot.moduleWeightModes[m.id] || DEFAULT_MODULE_WEIGHT_CONFIG)
      );
    }
  }

  if (matDiff.upserts.length > 0) {
    const stmt = db.prepare(`
      INSERT INTO module_materials (id, module_id, material_title, content_type, content_url, description, content_body, sequence_order, estimated_minutes, is_mandatory, quiz_id, is_exam, requires_all_prior_completed, quiz_lock_type, quiz_is_manually_unlocked, required_material_title, zoom_meeting_title, exam_gating_mode, required_checkpoint_order, required_checkpoint_title, passing_grade)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        module_id = excluded.module_id,
        material_title = excluded.material_title,
        content_type = excluded.content_type,
        content_url = excluded.content_url,
        description = excluded.description,
        content_body = excluded.content_body,
        sequence_order = excluded.sequence_order,
        estimated_minutes = excluded.estimated_minutes,
        is_mandatory = excluded.is_mandatory,
        quiz_id = excluded.quiz_id,
        is_exam = excluded.is_exam,
        requires_all_prior_completed = excluded.requires_all_prior_completed,
        quiz_lock_type = excluded.quiz_lock_type,
        quiz_is_manually_unlocked = excluded.quiz_is_manually_unlocked,
        required_material_title = excluded.required_material_title,
        zoom_meeting_title = excluded.zoom_meeting_title,
        exam_gating_mode = excluded.exam_gating_mode,
        required_checkpoint_order = excluded.required_checkpoint_order,
        required_checkpoint_title = excluded.required_checkpoint_title,
        passing_grade = excluded.passing_grade
    `);
    for (const mat of matDiff.upserts) {
      stmt.run(
        mat.id,
        mat.moduleId,
        mat.materialTitle,
        mat.contentType,
        mat.contentUrl || "",
        mat.description ?? null,
        mat.contentBody ?? null,
        mat.sequenceOrder,
        mat.estimatedMinutes,
        mat.isMandatory === false ? 0 : 1,
        mat.quizId !== undefined ? String(mat.quizId) : null,
        mat.isExam ? 1 : 0,
        mat.requiresAllPriorCompleted ? 1 : 0,
        mat.quizLockType || "none",
        mat.quizIsManuallyUnlocked ? 1 : 0,
        mat.requiredMaterialTitle ?? null,
        mat.zoomMeetingTitle ?? null,
        mat.examGatingMode ?? null,
        mat.requiredCheckpointOrder ?? null,
        mat.requiredCheckpointTitle ?? null,
        mat.passingGrade ?? null
      );
    }
  }

  if (pkgDiff.upserts.length > 0) {
    const stmt = db.prepare(`
      INSERT INTO quiz_packages (id, module_id, linked_module_ids_json, category, title, description, instructions, estimated_minutes, passing_grade, attempt_limit, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        module_id = excluded.module_id,
        linked_module_ids_json = excluded.linked_module_ids_json,
        category = excluded.category,
        title = excluded.title,
        description = excluded.description,
        instructions = excluded.instructions,
        estimated_minutes = excluded.estimated_minutes,
        passing_grade = excluded.passing_grade,
        attempt_limit = excluded.attempt_limit,
        created_by = excluded.created_by,
        created_at = excluded.created_at
    `);
    for (const pkg of pkgDiff.upserts) {
      stmt.run(
        pkg.id,
        pkg.moduleId,
        JSON.stringify(pkg.linkedModuleIds || [pkg.moduleId]),
        pkg.category,
        pkg.title,
        pkg.description ?? null,
        pkg.instructions ?? null,
        pkg.estimatedMinutes,
        pkg.passingGrade,
        pkg.attemptLimit ?? 0,
        pkg.createdBy,
        pkg.createdAt
      );
    }
  }

  if (mcDiff.upserts.length > 0) {
    const stmt = db.prepare(`
      INSERT INTO mc_questions (id, module_id, quiz_package_id, question, options_json, correct_index, weight)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        module_id = excluded.module_id,
        quiz_package_id = excluded.quiz_package_id,
        question = excluded.question,
        options_json = excluded.options_json,
        correct_index = excluded.correct_index,
        weight = excluded.weight
    `);
    for (const q of mcDiff.upserts) {
      stmt.run(
        q.id,
        q.moduleId,
        q.quizPackageId ?? null,
        q.question,
        JSON.stringify(q.options),
        q.correctIndex,
        q.weight ?? null
      );
    }
  }

  if (essayDiff.upserts.length > 0) {
    const stmt = db.prepare(`
      INSERT INTO essay_prompts (id, module_id, quiz_package_id, title, prompt, rubric_keywords_json)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        module_id = excluded.module_id,
        quiz_package_id = excluded.quiz_package_id,
        title = excluded.title,
        prompt = excluded.prompt,
        rubric_keywords_json = excluded.rubric_keywords_json
    `);
    for (const e of essayDiff.upserts) {
      stmt.run(
        e.id,
        e.moduleId,
        e.quizPackageId ?? null,
        e.title,
        e.prompt,
        JSON.stringify(e.rubricKeywords || [])
      );
    }
  }

  if (taskDiff.upserts.length > 0) {
    const stmt = db.prepare(`
      INSERT INTO case_tasks (id, module_id, quiz_package_id, title, scenario, deliverables_json)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        module_id = excluded.module_id,
        quiz_package_id = excluded.quiz_package_id,
        title = excluded.title,
        scenario = excluded.scenario,
        deliverables_json = excluded.deliverables_json
    `);
    for (const t of taskDiff.upserts) {
      stmt.run(
        t.id,
        t.moduleId,
        t.quizPackageId ?? null,
        t.title,
        t.scenario,
        JSON.stringify(t.deliverables || [])
      );
    }
  }

  if (clueDiff.upserts.length > 0) {
    const stmt = db.prepare(`
      INSERT INTO crossword_clues (id, module_id, quiz_package_id, clue_number, direction, word, clue, row_idx, col_idx, weight)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        module_id = excluded.module_id,
        quiz_package_id = excluded.quiz_package_id,
        clue_number = excluded.clue_number,
        direction = excluded.direction,
        word = excluded.word,
        clue = excluded.clue,
        row_idx = excluded.row_idx,
        col_idx = excluded.col_idx,
        weight = excluded.weight
    `);
    for (const c of clueDiff.upserts) {
      stmt.run(
        c.id,
        c.moduleId,
        c.quizPackageId ?? null,
        c.number,
        c.direction,
        c.word,
        c.clue,
        c.row,
        c.col,
        c.weight ?? null
      );
    }
  }

  if (gameDiff.upserts.length > 0) {
    const stmt = db.prepare(`
      INSERT INTO sop_games (id, module_id, quiz_package_id, title, description, ordered_steps_json, step_weights_json)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        module_id = excluded.module_id,
        quiz_package_id = excluded.quiz_package_id,
        title = excluded.title,
        description = excluded.description,
        ordered_steps_json = excluded.ordered_steps_json,
        step_weights_json = excluded.step_weights_json
    `);
    for (const gItem of gameDiff.upserts) {
      stmt.run(
        gItem.id,
        gItem.moduleId,
        gItem.quizPackageId ?? null,
        gItem.title,
        gItem.description,
        JSON.stringify(gItem.orderedSteps || []),
        gItem.stepWeights ? JSON.stringify(gItem.stepWeights) : null
      );
    }
  }

  if (tieredDiff.upserts.length > 0) {
    const stmt = db.prepare(`
      INSERT INTO tiered_programs (id, program_code, title, description, target_level, category, owner_trainer_id, status, allow_periodic_session_add, sessions_json, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        program_code = excluded.program_code,
        title = excluded.title,
        description = excluded.description,
        target_level = excluded.target_level,
        category = excluded.category,
        owner_trainer_id = excluded.owner_trainer_id,
        status = excluded.status,
        allow_periodic_session_add = excluded.allow_periodic_session_add,
        sessions_json = excluded.sessions_json,
        created_by = excluded.created_by,
        created_at = excluded.created_at,
        updated_at = excluded.updated_at
    `);
    for (const tp of tieredDiff.upserts) {
      stmt.run(
        tp.id,
        tp.programCode,
        tp.title,
        tp.description,
        tp.targetLevel ?? null,
        tp.category ?? null,
        tp.ownerTrainerId,
        tp.status,
        tp.allowPeriodicSessionAdd ? 1 : 0,
        JSON.stringify(tp.sessions || []),
        tp.createdBy,
        tp.createdAt,
        tp.updatedAt
      );
    }
  }

  if (schedDiff.upserts.length > 0) {
    const stmt = db.prepare(`
      INSERT INTO schedules (id, batch_code, training_name_id, module_id, trainer_id, placement_id, method, start_date, end_date, start_time, end_time, duration_value, duration_unit, total_hours, room_or_link, max_quota, schedule_status, participant_enrollment_ids_json, attendance_map_json, attendance_by_date_json, attendance_history_json, override_unapproved_reason, override_approved_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        batch_code = excluded.batch_code,
        training_name_id = excluded.training_name_id,
        module_id = excluded.module_id,
        trainer_id = excluded.trainer_id,
        placement_id = excluded.placement_id,
        method = excluded.method,
        start_date = excluded.start_date,
        end_date = excluded.end_date,
        start_time = excluded.start_time,
        end_time = excluded.end_time,
        duration_value = excluded.duration_value,
        duration_unit = excluded.duration_unit,
        total_hours = excluded.total_hours,
        room_or_link = excluded.room_or_link,
        max_quota = excluded.max_quota,
        schedule_status = excluded.schedule_status,
        participant_enrollment_ids_json = excluded.participant_enrollment_ids_json,
        attendance_map_json = excluded.attendance_map_json,
        attendance_by_date_json = excluded.attendance_by_date_json,
        attendance_history_json = excluded.attendance_history_json,
        override_unapproved_reason = excluded.override_unapproved_reason,
        override_approved_by = excluded.override_approved_by
    `);
    for (const s of schedDiff.upserts) {
      stmt.run(
        s.id,
        s.batchCode,
        s.trainingNameId,
        s.moduleId,
        s.trainerId,
        s.placementId,
        s.method,
        s.startDate,
        s.endDate,
        s.startTime,
        s.endTime,
        s.durationValue,
        s.durationUnit,
        s.totalHours,
        s.roomOrLink,
        s.maxQuota,
        s.scheduleStatus,
        JSON.stringify(s.participantEnrollmentIds || []),
        JSON.stringify(s.attendanceMap || {}),
        JSON.stringify(s.attendanceByDate || {}),
        JSON.stringify(s.attendanceHistory || []),
        s.overrideUnapprovedReason ?? null,
        s.overrideApprovedBy ?? null
      );
    }
  }

  if (enrDiff.upserts.length > 0) {
    const stmt = db.prepare(`
      INSERT INTO enrollments (id, trainee_id, schedule_id, full_name, phone_number, job_position_id, job_level_id, placement_id, gender, company_id, training_name_id, method, status, trainer_id, duration_value, duration_unit, hours, module_id, final_grade, quiz_scores_json, custom_category_titles_json, manual_transcript_entries_json, essay_answer_text, task_submission_url, trainer_feedback, completed_material_ids_json, material_notes_json, proctoring_violations_json, final_exam_score, final_exam_passed, final_exam_title, is_passed, certificate_number, certificate_status, certificate_issued_at, certificate_revoked_at, certificate_revoked_reason, certificate_history_json, enrolled_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        trainee_id = excluded.trainee_id,
        schedule_id = excluded.schedule_id,
        full_name = excluded.full_name,
        phone_number = excluded.phone_number,
        job_position_id = excluded.job_position_id,
        job_level_id = excluded.job_level_id,
        placement_id = excluded.placement_id,
        gender = excluded.gender,
        company_id = excluded.company_id,
        training_name_id = excluded.training_name_id,
        method = excluded.method,
        status = excluded.status,
        trainer_id = excluded.trainer_id,
        duration_value = excluded.duration_value,
        duration_unit = excluded.duration_unit,
        hours = excluded.hours,
        module_id = excluded.module_id,
        final_grade = excluded.final_grade,
        quiz_scores_json = excluded.quiz_scores_json,
        custom_category_titles_json = excluded.custom_category_titles_json,
        manual_transcript_entries_json = excluded.manual_transcript_entries_json,
        essay_answer_text = excluded.essay_answer_text,
        task_submission_url = excluded.task_submission_url,
        trainer_feedback = excluded.trainer_feedback,
        completed_material_ids_json = excluded.completed_material_ids_json,
        material_notes_json = excluded.material_notes_json,
        proctoring_violations_json = excluded.proctoring_violations_json,
        final_exam_score = excluded.final_exam_score,
        final_exam_passed = excluded.final_exam_passed,
        final_exam_title = excluded.final_exam_title,
        is_passed = excluded.is_passed,
        certificate_number = excluded.certificate_number,
        certificate_status = excluded.certificate_status,
        certificate_issued_at = excluded.certificate_issued_at,
        certificate_revoked_at = excluded.certificate_revoked_at,
        certificate_revoked_reason = excluded.certificate_revoked_reason,
        certificate_history_json = excluded.certificate_history_json,
        enrolled_at = excluded.enrolled_at
    `);
    for (const e of enrDiff.upserts) {
      stmt.run(
        e.id,
        e.traineeId,
        e.scheduleId ?? null,
        e.fullName,
        e.phoneNumber || "",
        e.jobPositionId,
        e.jobLevelId,
        e.placementId,
        e.gender,
        e.companyId,
        e.trainingNameId,
        e.method,
        e.status,
        e.trainerId,
        e.durationValue,
        e.durationUnit,
        e.hours,
        e.moduleId,
        e.finalGrade,
        JSON.stringify(e.quizScores || {}),
        e.customCategoryTitles ? JSON.stringify(e.customCategoryTitles) : null,
        JSON.stringify(e.manualTranscriptEntries || []),
        e.essayAnswerText ?? null,
        e.taskSubmissionUrl ?? null,
        e.trainerFeedback ?? null,
        JSON.stringify(e.completedMaterialIds || []),
        JSON.stringify(e.materialNotes || {}),
        JSON.stringify(e.proctoringViolations || []),
        e.finalExamScore ?? null,
        e.finalExamPassed ? 1 : 0,
        e.finalExamTitle ?? null,
        e.isPassed ? 1 : 0,
        e.certificateNumber ?? null,
        e.certificateStatus ?? null,
        e.certificateIssuedAt ?? null,
        e.certificateRevokedAt ?? null,
        e.certificateRevokedReason ?? null,
        JSON.stringify(e.certificateHistory || []),
        e.enrolledAt
      );
    }
  }

  if (subDiff.upserts.length > 0) {
    const stmt = db.prepare(`
      INSERT INTO assessment_submissions (id, module_id, quiz_package_id, category, enrollment_id, participant_name, participant_unit, score, raw_score, weighting_mode, detail_summary, duration_seconds, submitted_at, answers_json, entry_source, review_status, suggested_score, graded_by, graded_by_name, graded_at, is_exam, exam_material_id, is_remedial, remedial_number, attempt_number, score_before, score_after, previous_submission_id, trainer_note)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        module_id = excluded.module_id,
        quiz_package_id = excluded.quiz_package_id,
        category = excluded.category,
        enrollment_id = excluded.enrollment_id,
        participant_name = excluded.participant_name,
        participant_unit = excluded.participant_unit,
        score = excluded.score,
        raw_score = excluded.raw_score,
        weighting_mode = excluded.weighting_mode,
        detail_summary = excluded.detail_summary,
        duration_seconds = excluded.duration_seconds,
        submitted_at = excluded.submitted_at,
        answers_json = excluded.answers_json,
        entry_source = excluded.entry_source,
        review_status = excluded.review_status,
        suggested_score = excluded.suggested_score,
        graded_by = excluded.graded_by,
        graded_by_name = excluded.graded_by_name,
        graded_at = excluded.graded_at,
        is_exam = excluded.is_exam,
        exam_material_id = excluded.exam_material_id,
        is_remedial = excluded.is_remedial,
        remedial_number = excluded.remedial_number,
        attempt_number = excluded.attempt_number,
        score_before = excluded.score_before,
        score_after = excluded.score_after,
        previous_submission_id = excluded.previous_submission_id,
        trainer_note = excluded.trainer_note
    `);
    for (const s of subDiff.upserts) {
      stmt.run(
        s.id,
        s.moduleId,
        s.quizPackageId ?? null,
        s.category,
        s.enrollmentId ?? null,
        s.participantName,
        s.participantUnit || "",
        s.score,
        s.rawScore ?? null,
        s.weightingMode,
        s.detailSummary || "",
        s.durationSeconds ?? null,
        s.submittedAt,
        s.answers ? JSON.stringify(s.answers) : null,
        s.entrySource || "form",
        s.reviewStatus || "auto",
        s.suggestedScore ?? null,
        s.gradedBy ?? null,
        s.gradedByName ?? null,
        s.gradedAt ?? null,
        s.isExam ? 1 : 0,
        s.examMaterialId ?? null,
        s.isRemedial ? 1 : 0,
        s.remedialNumber ?? null,
        s.attemptNumber ?? null,
        s.scoreBefore ?? null,
        s.scoreAfter ?? null,
        s.previousSubmissionId ?? null,
        s.trainerNote ?? null
      );
    }
  }

  if (attemptDiff.upserts.length > 0) {
    const stmt = db.prepare(`
      INSERT INTO quiz_attempt_sessions (id, enrollment_id, trainee_id, module_id, quiz_package_id, exam_material_id, is_exam, started_at, expires_at, submitted_at, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        enrollment_id = excluded.enrollment_id,
        trainee_id = excluded.trainee_id,
        module_id = excluded.module_id,
        quiz_package_id = excluded.quiz_package_id,
        exam_material_id = excluded.exam_material_id,
        is_exam = excluded.is_exam,
        started_at = excluded.started_at,
        expires_at = excluded.expires_at,
        submitted_at = excluded.submitted_at,
        status = excluded.status
    `);
    for (const a of attemptDiff.upserts) {
      stmt.run(
        a.id,
        a.enrollmentId,
        a.traineeId,
        a.moduleId,
        a.quizPackageId ?? null,
        a.examMaterialId ?? null,
        a.isExam ? 1 : 0,
        a.startedAt,
        a.expiresAt,
        a.submittedAt ?? null,
        a.status
      );
    }
  }

  if (
    isFullReset ||
    prevSnapshot?.personalNotesByUserMaterial !== snapshot.personalNotesByUserMaterial
  ) {
    const prevNotes = prevSnapshot?.personalNotesByUserMaterial || {};
    const nextNotes = snapshot.personalNotesByUserMaterial || {};
    const allUids = new Set([...Object.keys(prevNotes), ...Object.keys(nextNotes)]);
    const delUserNotes = db.prepare("DELETE FROM personal_notes WHERE user_id = ?");
    const insNote = db.prepare(
      "INSERT INTO personal_notes (user_id, material_id, note_text, updated_at) VALUES (?, ?, ?, ?)"
    );
    const nowStr = formatDateTimeNow();
    for (const uid of allUids) {
      if (!isFullReset && prevNotes[uid] === nextNotes[uid]) continue;
      if (!isFullReset) {
        delUserNotes.run(uid);
      }
      for (const [midStr, noteText] of Object.entries(nextNotes[uid] || {})) {
        if (!noteText) continue;
        insNote.run(uid, Number(midStr), noteText, nowStr);
      }
    }
  }

  if (repDiff.upserts.length > 0) {
    const stmt = db.prepare(`
      INSERT INTO training_reports (id, report_title, report_date, method, placement_id, job_position_id, total_participants, total_hours, total_materials, remarks, is_weekly_tc_report, documentation_urls_json, verification_status, created_by, verified_by, verified_at, revision_note, created_at, module_id, module_code, module_title, schedule_id, batch_code, attendance_rate, pass_rate, accessed_participants_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        report_title = excluded.report_title,
        report_date = excluded.report_date,
        method = excluded.method,
        placement_id = excluded.placement_id,
        job_position_id = excluded.job_position_id,
        total_participants = excluded.total_participants,
        total_hours = excluded.total_hours,
        total_materials = excluded.total_materials,
        remarks = excluded.remarks,
        is_weekly_tc_report = excluded.is_weekly_tc_report,
        documentation_urls_json = excluded.documentation_urls_json,
        verification_status = excluded.verification_status,
        created_by = excluded.created_by,
        verified_by = excluded.verified_by,
        verified_at = excluded.verified_at,
        revision_note = excluded.revision_note,
        created_at = excluded.created_at,
        module_id = excluded.module_id,
        module_code = excluded.module_code,
        module_title = excluded.module_title,
        schedule_id = excluded.schedule_id,
        batch_code = excluded.batch_code,
        attendance_rate = excluded.attendance_rate,
        pass_rate = excluded.pass_rate,
        accessed_participants_json = excluded.accessed_participants_json
    `);
    for (const r of repDiff.upserts) {
      stmt.run(
        r.id,
        r.reportTitle,
        r.reportDate,
        r.method,
        r.placementId,
        r.jobPositionId,
        r.totalParticipants,
        r.totalHours,
        r.totalMaterials,
        r.remarks || "",
        r.isWeeklyTcReport ? 1 : 0,
        JSON.stringify(r.documentationUrls || []),
        r.verificationStatus,
        r.createdBy,
        r.verifiedBy ?? null,
        r.verifiedAt ?? null,
        r.revisionNote ?? null,
        r.createdAt,
        r.moduleId ?? null,
        r.moduleCode ?? null,
        r.moduleTitle ?? null,
        r.scheduleId ?? null,
        r.batchCode ?? null,
        r.attendanceRate ?? null,
        r.passRate ?? null,
        r.accessedParticipants ? JSON.stringify(r.accessedParticipants) : null
      );
    }
  }

  // 3. Delete removed parent rows AFTER all child upserts/reassignments complete cleanly
  if (!isFullReset) {
    runDeletes(db, "users", "id", rawUserDiff.deletedIds);
    runDeletes(db, "training_names", "id", trnDiff.deletedIds);
    runDeletes(db, "job_levels", "id", lvlDiff.deletedIds);
    runDeletes(db, "job_positions", "id", posDiff.deletedIds);
    runDeletes(db, "placements", "id", placeDiff.deletedIds);
    runDeletes(db, "companies", "id", compDiff.deletedIds);
  }

  // Append-only audit log inserts: NEVER truncate historical SQLite rows beyond UI limit!
  if (isFullReset || prevSnapshot?.auditLogs !== snapshot.auditLogs) {
    const prevAuditIds = new Set((prevSnapshot?.auditLogs || []).map((a) => a.id));
    const newAudits = isFullReset
      ? snapshot.auditLogs
      : snapshot.auditLogs.filter((l) => !prevAuditIds.has(l.id));
    if (newAudits.length > 0) {
      const insAudit = db.prepare(`
        INSERT OR IGNORE INTO audit_logs (id, user_id, user_name, user_role, action_type, target_table, entity_id, old_values, new_values, reason, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const l of newAudits) {
        insAudit.run(
          l.id,
          l.userId,
          l.userName,
          l.userRole,
          l.actionType,
          l.targetTable,
          l.entityId ?? null,
          l.oldValues || "{}",
          l.newValues || "{}",
          l.reason ?? null,
          l.createdAt
        );
      }
    }
  }
}

export function getServerDb(): DatabaseSync {
  const dbPath = resolveSqlitePath();
  if (g.__megavisionSqliteDb && g.__megavisionSqlitePath === dbPath) {
    return g.__megavisionSqliteDb;
  }
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  initializeSchema(db);

  const meta = db
    .prepare("SELECT meta_value FROM system_meta WHERE meta_key = 'seeded_v1'")
    .get() as { meta_value?: string } | undefined;

  if (!meta) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const again = db
        .prepare("SELECT meta_value FROM system_meta WHERE meta_key = 'seeded_v1'")
        .get();
      if (!again) {
        const seedSnap = buildInitialSeedSnapshot();
        writeSnapshotIntoDb(db, seedSnap);
        const now = formatDateTimeNow();
        const maxCertSeq = seedSnap.enrollments.reduce((mx, e) => {
          const m = e.certificateNumber?.match(/(\d+)$/);
          return Math.max(mx, m ? Number(m[1]) : 0, e.id);
        }, 10);
        db.prepare(
          "INSERT OR REPLACE INTO system_meta (meta_key, meta_value, updated_at) VALUES (?, ?, ?)"
        ).run("seeded_v1", "1", now);
        db.prepare(
          "INSERT OR REPLACE INTO system_meta (meta_key, meta_value, updated_at) VALUES (?, ?, ?)"
        ).run("cert_serial_seq", String(maxCertSeq), now);
      }
      db.exec("COMMIT");
    } catch (err) {
      try {
        db.exec("ROLLBACK");
      } catch {
        // ignore rollback failure if already aborted
      }
      throw err;
    }
  }

  invalidateSnapshotCache();
  g.__megavisionRevokedTokens = null;
  g.__megavisionSqliteDb = db;
  g.__megavisionSqlitePath = dbPath;
  return db;
}

export function withDbTransaction<T>(fn: (db: DatabaseSync) => T): T {
  const db = getServerDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    const out = fn(db);
    db.exec("COMMIT");
    serverCache.invalidatePrefix("analytics:");
    serverCache.invalidatePrefix("cert:");
    return out;
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // ignore rollback failure if already aborted
    }
    invalidateSnapshotCache();
    throw err;
  }
}

export function nextMonotonicCertSeq(db: DatabaseSync): number {
  const row = db
    .prepare("SELECT meta_value FROM system_meta WHERE meta_key = 'cert_serial_seq'")
    .get() as { meta_value?: string } | undefined;
  const maxEnr = db
    .prepare("SELECT COALESCE(MAX(id), 0) AS max_id FROM enrollments")
    .get() as { max_id: number };
  const current = Math.max(Number(row?.meta_value || 0), Number(maxEnr?.max_id || 0));
  const next = current + 1;
  db.prepare(
    "INSERT OR REPLACE INTO system_meta (meta_key, meta_value, updated_at) VALUES (?, ?, ?)"
  ).run("cert_serial_seq", String(next), formatDateTimeNow());
  return next;
}

export function getDbUserWithHashByEmail(email: string): DbUserRow | null {
  const db = getServerDb();
  const r = db
    .prepare("SELECT * FROM users WHERE LOWER(email) = LOWER(?)")
    .get(email.trim()) as Record<string, unknown> | undefined;
  if (!r) return null;
  return {
    id: String(r.id),
    fullName: String(r.full_name),
    email: String(r.email),
    phoneNumber: String(r.phone_number || ""),
    role: r.role as UserAccount["role"],
    gender: (r.gender as UserAccount["gender"]) || "Male",
    companyId: Number(r.company_id),
    placementId: Number(r.placement_id),
    jobPositionId: Number(r.job_position_id),
    jobLevelId: Number(r.job_level_id),
    isActive: Number(r.is_active) === 1,
    passwordHash: String(r.password_hash || ""),
    createdAt: String(r.created_at),
  };
}

export function getDbUserWithHashById(userId: string): DbUserRow | null {
  const db = getServerDb();
  const r = db
    .prepare("SELECT * FROM users WHERE id = ?")
    .get(userId) as Record<string, unknown> | undefined;
  if (!r) return null;
  return {
    id: String(r.id),
    fullName: String(r.full_name),
    email: String(r.email),
    phoneNumber: String(r.phone_number || ""),
    role: r.role as UserAccount["role"],
    gender: (r.gender as UserAccount["gender"]) || "Male",
    companyId: Number(r.company_id),
    placementId: Number(r.placement_id),
    jobPositionId: Number(r.job_position_id),
    jobLevelId: Number(r.job_level_id),
    isActive: Number(r.is_active) === 1,
    passwordHash: String(r.password_hash || ""),
    createdAt: String(r.created_at),
  };
}

export function getPasswordHashMapFromDb(db: DatabaseSync): Map<string, string> {
  const rows = db.prepare("SELECT id, password_hash FROM users").all() as Array<{
    id: string;
    password_hash: string;
  }>;
  return new Map(rows.map((r) => [r.id, r.password_hash]));
}

export function readFullSnapshotFromDb(dbParam?: DatabaseSync): LMSStoreSnapshot {
  const db = dbParam || getServerDb();
  const dbPath = g.__megavisionSqlitePath || resolveSqlitePath();
  const dataVersion = getSqliteDataVersion(db);
  if (
    g.__megavisionSnapshotCache &&
    g.__megavisionSnapshotCache.dbPath === dbPath &&
    g.__megavisionSnapshotCache.dataVersion === dataVersion
  ) {
    return g.__megavisionSnapshotCache.snapshot;
  }
  const parseJson = <T,>(raw: unknown, fallback: T): T => {
    if (typeof raw !== "string" || !raw) return fallback;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  };

  const companies: MasterCompany[] = (
    db.prepare("SELECT * FROM companies ORDER BY id ASC").all() as Array<Record<string, unknown>>
  ).map((r) => ({
    id: Number(r.id),
    companyCode: String(r.company_code),
    companyName: String(r.company_name),
    isActive: Number(r.is_active) === 1,
  }));

  const placements: MasterPlacement[] = (
    db.prepare("SELECT * FROM placements ORDER BY id ASC").all() as Array<Record<string, unknown>>
  ).map((r) => ({
    id: Number(r.id),
    placementName: String(r.placement_name),
    region: String(r.region),
    isActive: Number(r.is_active) === 1,
  }));

  const jobPositions: MasterJobPosition[] = (
    db.prepare("SELECT * FROM job_positions ORDER BY id ASC").all() as Array<Record<string, unknown>>
  ).map((r) => ({
    id: Number(r.id),
    positionName: String(r.position_name),
    department: String(r.department),
    isActive: Number(r.is_active) === 1,
  }));

  const jobLevels: MasterJobLevel[] = (
    db.prepare("SELECT * FROM job_levels ORDER BY id ASC").all() as Array<Record<string, unknown>>
  ).map((r) => ({
    id: Number(r.id),
    levelName: String(r.level_name),
    levelRank: Number(r.level_rank),
    isActive: Number(r.is_active) === 1,
  }));

  const trainingNames: MasterTrainingName[] = (
    db.prepare("SELECT * FROM training_names ORDER BY id ASC").all() as Array<Record<string, unknown>>
  ).map((r) => ({
    id: Number(r.id),
    trainingCode: String(r.training_code),
    trainingTitle: String(r.training_title),
    defaultMethod: r.default_method as MasterTrainingName["defaultMethod"],
    isActive: Number(r.is_active) === 1,
  }));

  const users: UserAccount[] = (
    db.prepare("SELECT id, full_name, email, phone_number, role, gender, company_id, placement_id, job_position_id, job_level_id, is_active, created_at FROM users ORDER BY id ASC").all() as Array<Record<string, unknown>>
  ).map((r) => ({
    id: String(r.id),
    fullName: String(r.full_name),
    email: String(r.email),
    phoneNumber: String(r.phone_number || ""),
    role: r.role as UserAccount["role"],
    gender: r.gender as UserAccount["gender"],
    companyId: Number(r.company_id),
    placementId: Number(r.placement_id),
    jobPositionId: Number(r.job_position_id),
    jobLevelId: Number(r.job_level_id),
    isActive: Number(r.is_active) === 1,
    createdAt: String(r.created_at),
  }));

  const modules: ModuleItem[] = (
    db.prepare("SELECT * FROM modules ORDER BY id ASC").all() as Array<Record<string, unknown>>
  ).map((r) => ({
    id: Number(r.id),
    moduleCode: String(r.module_code),
    trainingNameId: Number(r.training_name_id),
    moduleTitle: String(r.module_title),
    syllabusSummary: String(r.syllabus_summary || ""),
    learningObjectives: r.learning_objectives ? String(r.learning_objectives) : undefined,
    category: r.category ? String(r.category) : undefined,
    level: r.level ? String(r.level) : undefined,
    version: r.version !== null ? Number(r.version) : 1,
    ownerTrainerId: r.owner_trainer_id ? String(r.owner_trainer_id) : undefined,
    prerequisiteModuleIds: parseJson<number[]>(r.prerequisite_module_ids_json, []),
    totalMaterials: Number(r.total_materials || 0),
    standardHours: Number(r.standard_hours || 8),
    passingGrade: Number(r.passing_grade || 75),
    createdBy: String(r.created_by),
    verificationStatus: r.verification_status as ModuleItem["verificationStatus"],
    verifiedBy: r.verified_by ? String(r.verified_by) : undefined,
    verifiedAt: r.verified_at ? String(r.verified_at) : undefined,
    rejectionReason: r.rejection_reason ? String(r.rejection_reason) : undefined,
    createdAt: String(r.created_at),
    lockTaskUntilMaterialsCompleted: Number(r.lock_task_until_materials_completed) === 1,
    transcriptCategoryLabels: r.transcript_category_labels_json
      ? parseJson(r.transcript_category_labels_json, undefined)
      : undefined,
  }));

  const moduleEnabledCategories: Record<number, QuizCategory[]> = {};
  const moduleWeights: Record<number, GradingWeightsMap> = {};
  const moduleWeightModes: Record<number, ModuleArenaWeightConfig> = {};
  const weightRows = db.prepare("SELECT * FROM module_weight_configs").all() as Array<
    Record<string, unknown>
  >;
  for (const w of weightRows) {
    const mid = Number(w.module_id);
    moduleEnabledCategories[mid] = parseJson<QuizCategory[]>(w.enabled_categories_json, []);
    moduleWeights[mid] = parseJson<GradingWeightsMap>(w.weights_json, {
      ...DEFAULT_ZERO_WEIGHTS,
    });
    moduleWeightModes[mid] = parseJson<ModuleArenaWeightConfig>(w.weight_modes_json, {
      ...DEFAULT_MODULE_WEIGHT_CONFIG,
    });
  }

  const materials: ModuleMaterial[] = (
    db.prepare("SELECT * FROM module_materials ORDER BY module_id ASC, sequence_order ASC").all() as Array<Record<string, unknown>>
  ).map((r) => ({
    id: Number(r.id),
    moduleId: Number(r.module_id),
    materialTitle: String(r.material_title),
    contentType: r.content_type as ModuleMaterial["contentType"],
    contentUrl: String(r.content_url || ""),
    description: r.description ? String(r.description) : undefined,
    contentBody: r.content_body ? String(r.content_body) : undefined,
    sequenceOrder: Number(r.sequence_order),
    estimatedMinutes: Number(r.estimated_minutes),
    isMandatory: Number(r.is_mandatory) === 1,
    quizId: r.quiz_id ? String(r.quiz_id) : undefined,
    isExam: Number(r.is_exam) === 1,
    requiresAllPriorCompleted: Number(r.requires_all_prior_completed) === 1,
    quizLockType: (r.quiz_lock_type as ModuleMaterial["quizLockType"]) || "none",
    quizIsManuallyUnlocked: Number(r.quiz_is_manually_unlocked) === 1,
    requiredMaterialTitle: r.required_material_title ? String(r.required_material_title) : undefined,
    zoomMeetingTitle: r.zoom_meeting_title ? String(r.zoom_meeting_title) : undefined,
    examGatingMode: r.exam_gating_mode ? (String(r.exam_gating_mode) as ModuleMaterial["examGatingMode"]) : undefined,
    requiredCheckpointOrder:
      r.required_checkpoint_order !== null ? Number(r.required_checkpoint_order) : undefined,
    requiredCheckpointTitle: r.required_checkpoint_title ? String(r.required_checkpoint_title) : undefined,
    passingGrade: r.passing_grade !== null ? Number(r.passing_grade) : undefined,
  }));

  const quizPackages: ModuleQuizPackage[] = (
    db.prepare("SELECT * FROM quiz_packages").all() as Array<Record<string, unknown>>
  ).map((r) => ({
    id: String(r.id),
    moduleId: Number(r.module_id),
    linkedModuleIds: parseJson<number[]>(r.linked_module_ids_json, [Number(r.module_id)]),
    category: r.category as QuizCategory,
    title: String(r.title),
    description: r.description ? String(r.description) : undefined,
    instructions: r.instructions ? String(r.instructions) : undefined,
    estimatedMinutes: Number(r.estimated_minutes),
    passingGrade: Number(r.passing_grade),
    attemptLimit: Number(r.attempt_limit || 0),
    createdBy: String(r.created_by),
    createdAt: String(r.created_at),
  }));

  const mcQuestions: MultipleChoiceQuestion[] = (
    db.prepare("SELECT * FROM mc_questions ORDER BY id ASC").all() as Array<Record<string, unknown>>
  ).map((r) => ({
    id: Number(r.id),
    moduleId: Number(r.module_id),
    quizPackageId: r.quiz_package_id ? String(r.quiz_package_id) : undefined,
    question: String(r.question),
    options: parseJson<[string, string, string, string, string]>(r.options_json, ["", "", "", "", ""]),
    correctIndex: Number(r.correct_index),
    weight: r.weight !== null ? Number(r.weight) : undefined,
  }));

  const essayPrompts: EssayPrompt[] = (
    db.prepare("SELECT * FROM essay_prompts ORDER BY id ASC").all() as Array<Record<string, unknown>>
  ).map((r) => ({
    id: Number(r.id),
    moduleId: Number(r.module_id),
    quizPackageId: r.quiz_package_id ? String(r.quiz_package_id) : undefined,
    title: String(r.title),
    prompt: String(r.prompt),
    rubricKeywords: parseJson<string[]>(r.rubric_keywords_json, []),
  }));

  const caseTasks: CaseStudyTask[] = (
    db.prepare("SELECT * FROM case_tasks ORDER BY id ASC").all() as Array<Record<string, unknown>>
  ).map((r) => ({
    id: Number(r.id),
    moduleId: Number(r.module_id),
    quizPackageId: r.quiz_package_id ? String(r.quiz_package_id) : undefined,
    title: String(r.title),
    scenario: String(r.scenario),
    deliverables: parseJson<string[]>(r.deliverables_json, []),
  }));

  const crosswordClues: CrosswordClueItem[] = (
    db.prepare("SELECT * FROM crossword_clues ORDER BY id ASC").all() as Array<Record<string, unknown>>
  ).map((r) => ({
    id: Number(r.id),
    moduleId: Number(r.module_id),
    quizPackageId: r.quiz_package_id ? String(r.quiz_package_id) : undefined,
    number: Number(r.clue_number),
    direction: r.direction as "ACROSS" | "DOWN",
    word: String(r.word),
    wordLength: String(r.word).replace(/\s+/g, "").length,
    clue: String(r.clue),
    row: Number(r.row_idx),
    col: Number(r.col_idx),
    weight: r.weight !== null ? Number(r.weight) : undefined,
  }));

  const sopGames: SopGameChallenge[] = (
    db.prepare("SELECT * FROM sop_games ORDER BY id ASC").all() as Array<Record<string, unknown>>
  ).map((r) => ({
    id: Number(r.id),
    moduleId: Number(r.module_id),
    quizPackageId: r.quiz_package_id ? String(r.quiz_package_id) : undefined,
    title: String(r.title),
    description: String(r.description),
    orderedSteps: parseJson<string[]>(r.ordered_steps_json, []),
    stepWeights: r.step_weights_json ? parseJson<number[]>(r.step_weights_json, []) : undefined,
  }));

  const tieredPrograms: TieredSchoolProgram[] = (
    db.prepare("SELECT * FROM tiered_programs ORDER BY id ASC").all() as Array<Record<string, unknown>>
  ).map((r) => ({
    id: Number(r.id),
    programCode: String(r.program_code),
    title: String(r.title),
    description: String(r.description),
    targetLevel: r.target_level ? String(r.target_level) : undefined,
    category: r.category ? String(r.category) : undefined,
    ownerTrainerId: String(r.owner_trainer_id),
    status: r.status as TieredSchoolProgram["status"],
    allowPeriodicSessionAdd: Number(r.allow_periodic_session_add) === 1,
    sessions: parseJson(r.sessions_json, []),
    createdBy: String(r.created_by),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));

  const schedules: TrainingSchedule[] = (
    db.prepare("SELECT * FROM schedules ORDER BY id ASC").all() as Array<Record<string, unknown>>
  ).map((r) => ({
    id: Number(r.id),
    batchCode: String(r.batch_code),
    trainingNameId: Number(r.training_name_id),
    moduleId: Number(r.module_id),
    trainerId: String(r.trainer_id),
    placementId: Number(r.placement_id),
    method: r.method as TrainingSchedule["method"],
    startDate: String(r.start_date),
    endDate: String(r.end_date),
    startTime: String(r.start_time),
    endTime: String(r.end_time),
    durationValue: Number(r.duration_value),
    durationUnit: r.duration_unit as TrainingSchedule["durationUnit"],
    totalHours: Number(r.total_hours),
    roomOrLink: String(r.room_or_link),
    maxQuota: Number(r.max_quota),
    scheduleStatus: r.schedule_status as TrainingSchedule["scheduleStatus"],
    participantEnrollmentIds: parseJson(r.participant_enrollment_ids_json, []),
    attendanceMap: parseJson(r.attendance_map_json, {}),
    attendanceByDate: parseJson(r.attendance_by_date_json, {}),
    attendanceHistory: parseJson(r.attendance_history_json, []),
    overrideUnapprovedReason: r.override_unapproved_reason
      ? String(r.override_unapproved_reason)
      : undefined,
    overrideApprovedBy: r.override_approved_by ? String(r.override_approved_by) : undefined,
  }));

  const enrollments: UserTrainingEnrollment[] = (
    db.prepare("SELECT * FROM enrollments ORDER BY id ASC").all() as Array<Record<string, unknown>>
  ).map((r) => ({
    id: Number(r.id),
    traineeId: String(r.trainee_id),
    scheduleId: r.schedule_id !== null ? Number(r.schedule_id) : undefined,
    fullName: String(r.full_name),
    phoneNumber: String(r.phone_number || ""),
    jobPositionId: Number(r.job_position_id),
    jobLevelId: Number(r.job_level_id),
    placementId: Number(r.placement_id),
    gender: r.gender as UserTrainingEnrollment["gender"],
    companyId: Number(r.company_id),
    trainingNameId: Number(r.training_name_id),
    method: r.method as UserTrainingEnrollment["method"],
    status: r.status as UserTrainingEnrollment["status"],
    trainerId: String(r.trainer_id),
    durationValue: Number(r.duration_value),
    durationUnit: r.duration_unit as UserTrainingEnrollment["durationUnit"],
    hours: Number(r.hours),
    moduleId: Number(r.module_id),
    finalGrade: Number(r.final_grade),
    quizScores: parseJson(r.quiz_scores_json, { ...DEFAULT_ZERO_WEIGHTS }),
    customCategoryTitles: r.custom_category_titles_json
      ? parseJson(r.custom_category_titles_json, undefined)
      : undefined,
    manualTranscriptEntries: parseJson(r.manual_transcript_entries_json, []),
    essayAnswerText: r.essay_answer_text ? String(r.essay_answer_text) : undefined,
    taskSubmissionUrl: r.task_submission_url ? String(r.task_submission_url) : undefined,
    trainerFeedback: r.trainer_feedback ? String(r.trainer_feedback) : undefined,
    completedMaterialIds: parseJson(r.completed_material_ids_json, []),
    materialNotes: parseJson(r.material_notes_json, {}),
    proctoringViolations: parseJson(r.proctoring_violations_json, []),
    finalExamScore: r.final_exam_score !== null ? Number(r.final_exam_score) : undefined,
    finalExamPassed: Number(r.final_exam_passed) === 1,
    finalExamTitle: r.final_exam_title ? String(r.final_exam_title) : undefined,
    isPassed: Number(r.is_passed) === 1,
    certificateNumber: r.certificate_number ? String(r.certificate_number) : undefined,
    certificateStatus: r.certificate_status
      ? (String(r.certificate_status) as UserTrainingEnrollment["certificateStatus"])
      : undefined,
    certificateIssuedAt: r.certificate_issued_at ? String(r.certificate_issued_at) : undefined,
    certificateRevokedAt: r.certificate_revoked_at ? String(r.certificate_revoked_at) : undefined,
    certificateRevokedReason: r.certificate_revoked_reason
      ? String(r.certificate_revoked_reason)
      : undefined,
    certificateHistory: parseJson(r.certificate_history_json, []),
    enrolledAt: String(r.enrolled_at),
  }));

  const assessmentSubmissions: AssessmentSubmissionRecord[] = (
    db.prepare("SELECT * FROM assessment_submissions ORDER BY id DESC").all() as Array<
      Record<string, unknown>
    >
  ).map((r) => ({
    id: Number(r.id),
    moduleId: Number(r.module_id),
    quizPackageId: r.quiz_package_id ? String(r.quiz_package_id) : undefined,
    category: r.category as QuizCategory,
    enrollmentId: r.enrollment_id !== null ? Number(r.enrollment_id) : undefined,
    participantName: String(r.participant_name),
    participantUnit: String(r.participant_unit || ""),
    score: Number(r.score),
    rawScore: r.raw_score !== null ? Number(r.raw_score) : undefined,
    weightingMode: r.weighting_mode as AssessmentSubmissionRecord["weightingMode"],
    detailSummary: String(r.detail_summary || ""),
    durationSeconds: r.duration_seconds !== null ? Number(r.duration_seconds) : undefined,
    submittedAt: String(r.submitted_at),
    answers: r.answers_json ? parseJson(r.answers_json, undefined) : undefined,
    entrySource: (r.entry_source as AssessmentSubmissionRecord["entrySource"]) || "form",
    reviewStatus: (r.review_status as AssessmentSubmissionRecord["reviewStatus"]) || "auto",
    suggestedScore: r.suggested_score !== null ? Number(r.suggested_score) : undefined,
    gradedBy: r.graded_by ? String(r.graded_by) : undefined,
    gradedByName: r.graded_by_name ? String(r.graded_by_name) : undefined,
    gradedAt: r.graded_at ? String(r.graded_at) : undefined,
    isExam: Number(r.is_exam) === 1,
    examMaterialId: r.exam_material_id !== null ? Number(r.exam_material_id) : undefined,
    isRemedial: Number(r.is_remedial) === 1,
    remedialNumber: r.remedial_number !== null ? Number(r.remedial_number) : undefined,
    attemptNumber: r.attempt_number !== null ? Number(r.attempt_number) : undefined,
    scoreBefore: r.score_before !== null ? Number(r.score_before) : undefined,
    scoreAfter: r.score_after !== null ? Number(r.score_after) : undefined,
    previousSubmissionId:
      r.previous_submission_id !== null ? Number(r.previous_submission_id) : undefined,
    trainerNote: r.trainer_note ? String(r.trainer_note) : undefined,
  }));

  const quizAttemptSessions: QuizAttemptSession[] = (
    db.prepare("SELECT * FROM quiz_attempt_sessions").all() as Array<Record<string, unknown>>
  ).map((r) => ({
    id: String(r.id),
    enrollmentId: Number(r.enrollment_id),
    traineeId: String(r.trainee_id),
    moduleId: Number(r.module_id),
    quizPackageId: r.quiz_package_id ? String(r.quiz_package_id) : undefined,
    examMaterialId: r.exam_material_id !== null ? Number(r.exam_material_id) : undefined,
    isExam: Number(r.is_exam) === 1,
    startedAt: String(r.started_at),
    expiresAt: String(r.expires_at),
    submittedAt: r.submitted_at ? String(r.submitted_at) : undefined,
    status: r.status as QuizAttemptSession["status"],
  }));

  const personalNotesByUserMaterial: Record<string, Record<number, string>> = {};
  const noteRows = db.prepare("SELECT user_id, material_id, note_text FROM personal_notes").all() as Array<{
    user_id: string;
    material_id: number;
    note_text: string;
  }>;
  for (const nr of noteRows) {
    if (!personalNotesByUserMaterial[nr.user_id]) {
      personalNotesByUserMaterial[nr.user_id] = {};
    }
    personalNotesByUserMaterial[nr.user_id][Number(nr.material_id)] = nr.note_text;
  }

  const reports: TrainingReport[] = (
    db.prepare("SELECT * FROM training_reports ORDER BY id DESC").all() as Array<
      Record<string, unknown>
    >
  ).map((r) => ({
    id: Number(r.id),
    reportTitle: String(r.report_title),
    reportDate: String(r.report_date),
    method: r.method as TrainingReport["method"],
    placementId: Number(r.placement_id),
    jobPositionId: Number(r.job_position_id),
    totalParticipants: Number(r.total_participants),
    totalHours: Number(r.total_hours),
    totalMaterials: Number(r.total_materials),
    remarks: String(r.remarks || ""),
    isWeeklyTcReport: Number(r.is_weekly_tc_report) === 1,
    documentationUrls: parseJson(r.documentation_urls_json, []),
    verificationStatus: r.verification_status as TrainingReport["verificationStatus"],
    createdBy: String(r.created_by),
    verifiedBy: r.verified_by ? String(r.verified_by) : undefined,
    verifiedAt: r.verified_at ? String(r.verified_at) : undefined,
    revisionNote: r.revision_note ? String(r.revision_note) : undefined,
    createdAt: String(r.created_at),
    moduleId: r.module_id !== null ? Number(r.module_id) : undefined,
    moduleCode: r.module_code ? String(r.module_code) : undefined,
    moduleTitle: r.module_title ? String(r.module_title) : undefined,
    scheduleId: r.schedule_id !== null ? Number(r.schedule_id) : undefined,
    batchCode: r.batch_code ? String(r.batch_code) : undefined,
    attendanceRate: r.attendance_rate !== null ? Number(r.attendance_rate) : undefined,
    passRate: r.pass_rate !== null ? Number(r.pass_rate) : undefined,
    accessedParticipants: r.accessed_participants_json
      ? parseJson(r.accessed_participants_json, undefined)
      : undefined,
  }));

  const auditLogs: AuditLogItem[] = (
    db.prepare("SELECT * FROM audit_logs ORDER BY id DESC LIMIT 1000").all() as Array<
      Record<string, unknown>
    >
  ).map((r) => ({
    id: Number(r.id),
    userId: String(r.user_id),
    userName: String(r.user_name),
    userRole: r.user_role as AuditLogItem["userRole"],
    actionType: String(r.action_type),
    targetTable: String(r.target_table),
    entityId: r.entity_id ? String(r.entity_id) : undefined,
    oldValues: String(r.old_values || "{}"),
    newValues: String(r.new_values || "{}"),
    reason: r.reason ? String(r.reason) : undefined,
    createdAt: String(r.created_at),
  }));

  const snapshot: LMSStoreSnapshot = {
    schemaVersion: 2,
    users,
    companies,
    placements,
    jobPositions,
    jobLevels,
    trainingNames,
    modules,
    materials,
    moduleEnabledCategories,
    moduleWeights,
    moduleWeightModes,
    schedules,
    quizPackages,
    mcQuestions,
    essayPrompts,
    caseTasks,
    crosswordClues,
    sopGames,
    assessmentSubmissions,
    quizAttemptSessions,
    enrollments,
    reports,
    auditLogs,
    tieredPrograms,
    personalNotesByUserMaterial,
  };
  commitSnapshotCache(db, snapshot);
  return snapshot;
}

function loadRevokedTokensCache(db: DatabaseSync, dbPath: string): void {
  const nowSec = Math.floor(Date.now() / 1000);
  const rows = db
    .prepare("SELECT token_hash, expires_at FROM revoked_tokens WHERE expires_at >= ?")
    .all(nowSec) as Array<{ token_hash: string; expires_at: number }>;
  const entries = new Map<string, number>();
  for (const r of rows) {
    entries.set(String(r.token_hash), Number(r.expires_at));
  }
  g.__megavisionRevokedTokens = {
    dbPath,
    dataVersion: getSqliteDataVersion(db),
    entries,
    lastPruneMs: Date.now(),
  };
}

export function revokeTokenInDb(token: string, expUnixSec: number): void {
  const tokenHash = hashSessionTokenForRevocation(token);
  const db = getServerDb();
  const dbPath = g.__megavisionSqlitePath || resolveSqlitePath();
  const nowSec = Math.floor(Date.now() / 1000);
  const expiresAt = Math.max(expUnixSec, nowSec + 60);
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(
      "INSERT OR REPLACE INTO revoked_tokens (token_hash, expires_at) VALUES (?, ?)"
    ).run(tokenHash, expiresAt);
    db.prepare("DELETE FROM revoked_tokens WHERE expires_at < ?").run(nowSec);
    db.exec("COMMIT");
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // ignore rollback failure if already aborted
    }
    throw err;
  }

  if (!g.__megavisionRevokedTokens || g.__megavisionRevokedTokens.dbPath !== dbPath) {
    loadRevokedTokensCache(db, dbPath);
  }
  g.__megavisionRevokedTokens!.entries.set(tokenHash, expiresAt);
  g.__megavisionRevokedTokens!.dataVersion = getSqliteDataVersion(db);
}

export function isTokenRevokedInDb(token: string): boolean {
  const db = getServerDb();
  const dbPath = g.__megavisionSqlitePath || resolveSqlitePath();
  const dv = getSqliteDataVersion(db);
  const cache = g.__megavisionRevokedTokens;
  if (!cache || cache.dbPath !== dbPath || cache.dataVersion !== dv) {
    loadRevokedTokensCache(db, dbPath);
  }
  const active = g.__megavisionRevokedTokens!;
  const nowMs = Date.now();
  if (nowMs - active.lastPruneMs > 60_000) {
    const nowSec = Math.floor(nowMs / 1000);
    for (const [k, exp] of active.entries.entries()) {
      if (exp < nowSec) active.entries.delete(k);
    }
    active.lastPruneMs = nowMs;
  }
  const tokenHash = hashSessionTokenForRevocation(token);
  const exp = active.entries.get(tokenHash);
  if (exp === undefined) return false;
  if (exp < Math.floor(nowMs / 1000)) {
    active.entries.delete(tokenHash);
    return false;
  }
  return true;
}

export function appendSingleAuditEntryInDb(entry: AuditLogItem): void {
  const db = getServerDb();
  let insertedEntry: AuditLogItem;
  db.exec("BEGIN IMMEDIATE");
  try {
    const maxRow = db
      .prepare("SELECT COALESCE(MAX(id), 0) AS max_id FROM audit_logs")
      .get() as { max_id: number } | undefined;
    const nextId = Math.max(Number(maxRow?.max_id || 0) + 1, Number(entry.id || 0));
    insertedEntry = { ...entry, id: nextId };
    db.prepare(`
      INSERT INTO audit_logs (id, user_id, user_name, user_role, action_type, target_table, entity_id, old_values, new_values, reason, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      insertedEntry.id,
      insertedEntry.userId,
      insertedEntry.userName,
      insertedEntry.userRole,
      insertedEntry.actionType,
      insertedEntry.targetTable,
      insertedEntry.entityId ?? null,
      insertedEntry.oldValues,
      insertedEntry.newValues,
      insertedEntry.reason ?? null,
      insertedEntry.createdAt
    );
    db.exec("COMMIT");
    serverCache.invalidatePrefix("analytics:");
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // ignore rollback failure if already aborted
    }
    throw err;
  }

  const dbPath = g.__megavisionSqlitePath || resolveSqlitePath();
  const cache = g.__megavisionSnapshotCache;
  if (cache && cache.dbPath === dbPath) {
    cache.snapshot = {
      ...cache.snapshot,
      auditLogs: [insertedEntry, ...cache.snapshot.auditLogs].slice(0, 1000),
    };
  }
}
