-- ============================================================================
-- MEGAVISION Training Center LMS — Complete Normalized Relational Schema
-- Primary key types & column contracts aligned 1:1 with src/lib/lms-types.ts
-- Supports SQLite 3 (built-in node:sqlite WAL mode), PostgreSQL 15+, MySQL 8+
-- ============================================================================

CREATE TABLE IF NOT EXISTS system_meta (
  meta_key VARCHAR(64) PRIMARY KEY,
  meta_value TEXT NOT NULL,
  updated_at VARCHAR(32) NOT NULL
);

CREATE TABLE IF NOT EXISTS companies (
  id INTEGER PRIMARY KEY,
  company_code VARCHAR(32) NOT NULL UNIQUE,
  company_name VARCHAR(160) NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS placements (
  id INTEGER PRIMARY KEY,
  placement_name VARCHAR(160) NOT NULL,
  region VARCHAR(120) NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS job_positions (
  id INTEGER PRIMARY KEY,
  position_name VARCHAR(160) NOT NULL,
  department VARCHAR(120) NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS job_levels (
  id INTEGER PRIMARY KEY,
  level_name VARCHAR(120) NOT NULL,
  level_rank INTEGER NOT NULL DEFAULT 1,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS training_names (
  id INTEGER PRIMARY KEY,
  training_code VARCHAR(32) NOT NULL UNIQUE,
  training_title VARCHAR(200) NOT NULL,
  default_method VARCHAR(24) NOT NULL DEFAULT 'Offline',
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(64) PRIMARY KEY,
  full_name VARCHAR(160) NOT NULL,
  email VARCHAR(160) NOT NULL UNIQUE,
  phone_number VARCHAR(32) NOT NULL DEFAULT '',
  role VARCHAR(32) NOT NULL,
  gender VARCHAR(24) NOT NULL DEFAULT 'Male',
  company_id INTEGER NOT NULL REFERENCES companies(id),
  placement_id INTEGER NOT NULL REFERENCES placements(id),
  job_position_id INTEGER NOT NULL REFERENCES job_positions(id),
  job_level_id INTEGER NOT NULL REFERENCES job_levels(id),
  is_active INTEGER NOT NULL DEFAULT 1,
  password_hash TEXT NOT NULL,
  created_at VARCHAR(32) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_users_role_active ON users (role, is_active);
CREATE INDEX IF NOT EXISTS idx_users_company_placement ON users (company_id, placement_id);
CREATE INDEX IF NOT EXISTS idx_users_email_lower ON users (LOWER(email));

CREATE TABLE IF NOT EXISTS revoked_tokens (
  token_hash VARCHAR(64) PRIMARY KEY,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_revoked_tokens_exp ON revoked_tokens (expires_at);

CREATE TABLE IF NOT EXISTS modules (
  id INTEGER PRIMARY KEY,
  module_code VARCHAR(32) NOT NULL UNIQUE,
  training_name_id INTEGER NOT NULL REFERENCES training_names(id),
  module_title VARCHAR(200) NOT NULL,
  syllabus_summary TEXT NOT NULL DEFAULT '',
  learning_objectives TEXT,
  category VARCHAR(80),
  level VARCHAR(64),
  version INTEGER NOT NULL DEFAULT 1,
  owner_trainer_id VARCHAR(64) REFERENCES users(id),
  prerequisite_module_ids_json TEXT NOT NULL DEFAULT '[]',
  total_materials INTEGER NOT NULL DEFAULT 0,
  standard_hours INTEGER NOT NULL DEFAULT 8,
  passing_grade INTEGER NOT NULL DEFAULT 75,
  created_by VARCHAR(64) NOT NULL REFERENCES users(id),
  verification_status VARCHAR(32) NOT NULL DEFAULT 'Pending Verification',
  verified_by VARCHAR(64) REFERENCES users(id),
  verified_at VARCHAR(32),
  rejection_reason TEXT,
  created_at VARCHAR(32) NOT NULL,
  lock_task_until_materials_completed INTEGER NOT NULL DEFAULT 0,
  transcript_category_labels_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_modules_status_trainer ON modules (verification_status, owner_trainer_id);

CREATE TABLE IF NOT EXISTS module_weight_configs (
  module_id INTEGER PRIMARY KEY REFERENCES modules(id) ON DELETE CASCADE,
  enabled_categories_json TEXT NOT NULL DEFAULT '[]',
  weights_json TEXT NOT NULL,
  weight_modes_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS module_materials (
  id INTEGER PRIMARY KEY,
  module_id INTEGER NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
  material_title VARCHAR(200) NOT NULL,
  content_type VARCHAR(32) NOT NULL,
  content_url TEXT NOT NULL DEFAULT '',
  description TEXT,
  content_body TEXT,
  sequence_order INTEGER NOT NULL,
  estimated_minutes INTEGER NOT NULL DEFAULT 30,
  is_mandatory INTEGER NOT NULL DEFAULT 1,
  quiz_id VARCHAR(64),
  is_exam INTEGER NOT NULL DEFAULT 0,
  requires_all_prior_completed INTEGER NOT NULL DEFAULT 0,
  quiz_lock_type VARCHAR(32) NOT NULL DEFAULT 'none',
  quiz_is_manually_unlocked INTEGER NOT NULL DEFAULT 0,
  required_material_title VARCHAR(200),
  zoom_meeting_title VARCHAR(200),
  exam_gating_mode VARCHAR(24),
  required_checkpoint_order INTEGER,
  required_checkpoint_title VARCHAR(200),
  passing_grade INTEGER
);

CREATE INDEX IF NOT EXISTS idx_materials_module_seq ON module_materials (module_id, sequence_order);

CREATE TABLE IF NOT EXISTS quiz_packages (
  id VARCHAR(64) PRIMARY KEY,
  module_id INTEGER NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
  linked_module_ids_json TEXT NOT NULL DEFAULT '[]',
  category VARCHAR(32) NOT NULL,
  title VARCHAR(200) NOT NULL,
  description TEXT,
  instructions TEXT,
  estimated_minutes INTEGER NOT NULL DEFAULT 25,
  passing_grade INTEGER NOT NULL DEFAULT 75,
  attempt_limit INTEGER NOT NULL DEFAULT 0,
  created_by VARCHAR(64) NOT NULL,
  created_at VARCHAR(32) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_quiz_packages_module_cat ON quiz_packages (module_id, category);

CREATE TABLE IF NOT EXISTS mc_questions (
  id INTEGER PRIMARY KEY,
  module_id INTEGER NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
  quiz_package_id VARCHAR(64) REFERENCES quiz_packages(id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  options_json TEXT NOT NULL,
  correct_index INTEGER NOT NULL,
  weight REAL
);

CREATE TABLE IF NOT EXISTS essay_prompts (
  id INTEGER PRIMARY KEY,
  module_id INTEGER NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
  quiz_package_id VARCHAR(64) REFERENCES quiz_packages(id) ON DELETE CASCADE,
  title VARCHAR(200) NOT NULL,
  prompt TEXT NOT NULL,
  rubric_keywords_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS case_tasks (
  id INTEGER PRIMARY KEY,
  module_id INTEGER NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
  quiz_package_id VARCHAR(64) REFERENCES quiz_packages(id) ON DELETE CASCADE,
  title VARCHAR(200) NOT NULL,
  scenario TEXT NOT NULL,
  deliverables_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS crossword_clues (
  id INTEGER PRIMARY KEY,
  module_id INTEGER NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
  quiz_package_id VARCHAR(64) REFERENCES quiz_packages(id) ON DELETE CASCADE,
  clue_number INTEGER NOT NULL,
  direction VARCHAR(16) NOT NULL,
  word VARCHAR(64) NOT NULL,
  clue TEXT NOT NULL,
  row_idx INTEGER NOT NULL,
  col_idx INTEGER NOT NULL,
  weight REAL
);

CREATE TABLE IF NOT EXISTS sop_games (
  id INTEGER PRIMARY KEY,
  module_id INTEGER NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
  quiz_package_id VARCHAR(64) REFERENCES quiz_packages(id) ON DELETE CASCADE,
  title VARCHAR(200) NOT NULL,
  description TEXT NOT NULL,
  ordered_steps_json TEXT NOT NULL,
  step_weights_json TEXT
);

CREATE TABLE IF NOT EXISTS tiered_programs (
  id INTEGER PRIMARY KEY,
  program_code VARCHAR(32) NOT NULL UNIQUE,
  title VARCHAR(200) NOT NULL,
  description TEXT NOT NULL,
  target_level VARCHAR(64),
  category VARCHAR(64),
  owner_trainer_id VARCHAR(64) NOT NULL REFERENCES users(id),
  status VARCHAR(24) NOT NULL DEFAULT 'Draft',
  allow_periodic_session_add INTEGER NOT NULL DEFAULT 1,
  sessions_json TEXT NOT NULL DEFAULT '[]',
  created_by VARCHAR(64) NOT NULL,
  created_at VARCHAR(32) NOT NULL,
  updated_at VARCHAR(32) NOT NULL
);

CREATE TABLE IF NOT EXISTS schedules (
  id INTEGER PRIMARY KEY,
  batch_code VARCHAR(64) NOT NULL UNIQUE,
  training_name_id INTEGER NOT NULL REFERENCES training_names(id),
  module_id INTEGER NOT NULL REFERENCES modules(id),
  trainer_id VARCHAR(64) NOT NULL REFERENCES users(id),
  placement_id INTEGER NOT NULL REFERENCES placements(id),
  method VARCHAR(24) NOT NULL,
  start_date VARCHAR(16) NOT NULL,
  end_date VARCHAR(16) NOT NULL,
  start_time VARCHAR(10) NOT NULL,
  end_time VARCHAR(10) NOT NULL,
  duration_value REAL NOT NULL,
  duration_unit VARCHAR(16) NOT NULL,
  total_hours REAL NOT NULL,
  room_or_link TEXT NOT NULL,
  max_quota INTEGER NOT NULL DEFAULT 25,
  schedule_status VARCHAR(24) NOT NULL DEFAULT 'Pending',
  participant_enrollment_ids_json TEXT NOT NULL DEFAULT '[]',
  attendance_map_json TEXT NOT NULL DEFAULT '{}',
  attendance_by_date_json TEXT NOT NULL DEFAULT '{}',
  attendance_history_json TEXT NOT NULL DEFAULT '[]',
  override_unapproved_reason TEXT,
  override_approved_by VARCHAR(64)
);

CREATE INDEX IF NOT EXISTS idx_schedules_module_status ON schedules (module_id, schedule_status);
CREATE INDEX IF NOT EXISTS idx_schedules_dates ON schedules (start_date, end_date, trainer_id);

CREATE TABLE IF NOT EXISTS enrollments (
  id INTEGER PRIMARY KEY,
  trainee_id VARCHAR(64) NOT NULL REFERENCES users(id),
  schedule_id INTEGER REFERENCES schedules(id) ON DELETE SET NULL,
  full_name VARCHAR(160) NOT NULL,
  phone_number VARCHAR(32) NOT NULL DEFAULT '',
  job_position_id INTEGER NOT NULL REFERENCES job_positions(id),
  job_level_id INTEGER NOT NULL REFERENCES job_levels(id),
  placement_id INTEGER NOT NULL REFERENCES placements(id),
  gender VARCHAR(24) NOT NULL DEFAULT 'Male',
  company_id INTEGER NOT NULL REFERENCES companies(id),
  training_name_id INTEGER NOT NULL REFERENCES training_names(id),
  method VARCHAR(24) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'Pending',
  trainer_id VARCHAR(64) NOT NULL REFERENCES users(id),
  duration_value REAL NOT NULL DEFAULT 8,
  duration_unit VARCHAR(16) NOT NULL DEFAULT 'Hour',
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
  final_exam_title VARCHAR(200),
  is_passed INTEGER NOT NULL DEFAULT 0,
  certificate_number VARCHAR(64) UNIQUE,
  certificate_status VARCHAR(24),
  certificate_issued_at VARCHAR(32),
  certificate_revoked_at VARCHAR(32),
  certificate_revoked_reason TEXT,
  certificate_history_json TEXT NOT NULL DEFAULT '[]',
  enrolled_at VARCHAR(32) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_enrollments_trainee_module ON enrollments (trainee_id, module_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_schedule ON enrollments (schedule_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_cert ON enrollments (certificate_number);

CREATE TABLE IF NOT EXISTS assessment_submissions (
  id INTEGER PRIMARY KEY,
  module_id INTEGER NOT NULL REFERENCES modules(id),
  quiz_package_id VARCHAR(64),
  category VARCHAR(32) NOT NULL,
  enrollment_id INTEGER REFERENCES enrollments(id) ON DELETE CASCADE,
  participant_name VARCHAR(160) NOT NULL,
  participant_unit VARCHAR(160) NOT NULL DEFAULT '',
  score REAL NOT NULL DEFAULT 0,
  raw_score REAL,
  weighting_mode VARCHAR(16) NOT NULL DEFAULT 'auto',
  detail_summary TEXT NOT NULL DEFAULT '',
  duration_seconds INTEGER,
  submitted_at VARCHAR(32) NOT NULL,
  answers_json TEXT,
  entry_source VARCHAR(24) NOT NULL DEFAULT 'form',
  review_status VARCHAR(24) NOT NULL DEFAULT 'auto',
  suggested_score REAL,
  graded_by VARCHAR(64),
  graded_by_name VARCHAR(160),
  graded_at VARCHAR(32),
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

CREATE INDEX IF NOT EXISTS idx_submissions_enr_mod_pkg ON assessment_submissions (enrollment_id, module_id, quiz_package_id);

CREATE TABLE IF NOT EXISTS quiz_attempt_sessions (
  id VARCHAR(64) PRIMARY KEY,
  enrollment_id INTEGER NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
  trainee_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  module_id INTEGER NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
  quiz_package_id VARCHAR(64),
  exam_material_id INTEGER,
  is_exam INTEGER NOT NULL DEFAULT 0,
  started_at VARCHAR(32) NOT NULL,
  expires_at VARCHAR(32) NOT NULL,
  submitted_at VARCHAR(32),
  status VARCHAR(24) NOT NULL DEFAULT 'active'
);

CREATE TABLE IF NOT EXISTS personal_notes (
  user_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  material_id INTEGER NOT NULL,
  note_text TEXT NOT NULL DEFAULT '',
  updated_at VARCHAR(32) NOT NULL,
  PRIMARY KEY (user_id, material_id)
);

CREATE TABLE IF NOT EXISTS training_reports (
  id INTEGER PRIMARY KEY,
  report_title VARCHAR(200) NOT NULL,
  report_date VARCHAR(16) NOT NULL,
  method VARCHAR(24) NOT NULL,
  placement_id INTEGER NOT NULL REFERENCES placements(id),
  job_position_id INTEGER NOT NULL REFERENCES job_positions(id),
  total_participants INTEGER NOT NULL DEFAULT 0,
  total_hours REAL NOT NULL DEFAULT 0,
  total_materials INTEGER NOT NULL DEFAULT 0,
  remarks TEXT NOT NULL DEFAULT '',
  is_weekly_tc_report INTEGER NOT NULL DEFAULT 0,
  documentation_urls_json TEXT NOT NULL DEFAULT '[]',
  verification_status VARCHAR(32) NOT NULL DEFAULT 'Pending Verification',
  created_by VARCHAR(64) NOT NULL REFERENCES users(id),
  verified_by VARCHAR(64),
  verified_at VARCHAR(32),
  revision_note TEXT,
  created_at VARCHAR(32) NOT NULL,
  module_id INTEGER,
  module_code VARCHAR(32),
  module_title VARCHAR(200),
  schedule_id INTEGER,
  batch_code VARCHAR(64),
  attendance_rate REAL,
  pass_rate REAL,
  accessed_participants_json TEXT
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL,
  user_name VARCHAR(160) NOT NULL,
  user_role VARCHAR(32) NOT NULL,
  action_type VARCHAR(64) NOT NULL,
  target_table VARCHAR(64) NOT NULL,
  entity_id VARCHAR(64),
  old_values TEXT NOT NULL DEFAULT '{}',
  new_values TEXT NOT NULL DEFAULT '{}',
  reason TEXT,
  created_at VARCHAR(32) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs (created_at, target_table);
