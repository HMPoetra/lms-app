-- ============================================================================
-- MEGAVISION Training Center LMS — COMPLETE PENDING SUPABASE UPDATE SCRIPT
-- Target Engine : Supabase Managed PostgreSQL 15+ / 17.1 (PostgREST)
-- Idempotency   : 100% Idempotent (aman dijalankan ulang tanpa merusak data lama)
-- Coverage      :
--   BAGIAN 1 : Sisa migrasi Phase 2/3 (`02_schema_enhancement_migration.sql`)
--              yang terdeteksi belum ada di live Supabase (`user_personal_tasks`,
--              8 kolom template `trainer_certifications`, lepas FK speaker kustom).
--   BAGIAN 2 : Seluruh migrasi Phase 4 (`03_security_onboarding_progression_migration.sql`)
--              yang belum ada di live Supabase (21 kolom keamanan/onboarding `users`,
--              `user_sessions`, `email_verification_tokens`, `modules.require_sequential_materials`,
--              6 kolom prasyarat `module_materials`, `material_progress_logs`,
--              `learning_assignments`, dan kolom audit `ip_hash`/`request_path`).
--   BAGIAN 3 : Migrasi Phase 5 Penyimpanan File Modul Penuh di Database PostgreSQL
--              (`04_database_file_storage_migration.sql`), menggantikan folder lokal
--              `data/uploads/` (`module_uploaded_files`, `module_uploaded_file_chunks`,
--              serta FK `module_materials.uploaded_file_id`).
--   BAGIAN 4 : Index performa hasil audit database (verified terhadap kolom live).
--   BAGIAN 5 : Hak akses `postgres` & `service_role` Supabase + PostgREST reload.
-- ============================================================================

BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- ============================================================================
-- BAGIAN 1 — PENYELESAIAN GAP PHASE 2/3 (`02_schema_enhancement_migration.sql`)
-- ============================================================================

-- 1.1 Tabel Agenda & Tugas Pribadi Asisten Vira (`user_personal_tasks`)
CREATE TABLE IF NOT EXISTS user_personal_tasks (
  id VARCHAR(64) PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title VARCHAR(240) NOT NULL,
  notes TEXT,
  due_date VARCHAR(40),
  due_time VARCHAR(20),
  priority VARCHAR(16) NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
  status VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done')),
  completed_at VARCHAR(40),
  created_at VARCHAR(40) NOT NULL,
  updated_at VARCHAR(40) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_user_personal_tasks_user
  ON user_personal_tasks (user_id, status, due_date, created_at DESC);

-- 1.2 Kolom Kustomisasi Template Sertifikat Pemateri (`trainer_certifications`)
ALTER TABLE trainer_certifications
  ADD COLUMN IF NOT EXISTS is_custom_speaker SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS program_url TEXT,
  ADD COLUMN IF NOT EXISTS certificate_subtitle VARCHAR(120),
  ADD COLUMN IF NOT EXISTS organization_name VARCHAR(200),
  ADD COLUMN IF NOT EXISTS organizer_text VARCHAR(240),
  ADD COLUMN IF NOT EXISTS role_statement VARCHAR(200),
  ADD COLUMN IF NOT EXISTS signer_name VARCHAR(160),
  ADD COLUMN IF NOT EXISTS signer_title VARCHAR(160);

-- 1.3 Lepas Foreign Key ketat `trainer_id -> users(id)` agar narasumber eksternal didukung
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.table_constraints
    WHERE table_schema = 'public'
      AND table_name = 'trainer_certifications'
      AND constraint_name = 'trainer_certifications_trainer_id_fkey'
  ) THEN
    ALTER TABLE trainer_certifications DROP CONSTRAINT trainer_certifications_trainer_id_fkey;
  END IF;
END $$;

-- ============================================================================
-- BAGIAN 2 — SECURITY, ONBOARDING & SEQUENTIAL PROGRESSION (`03_...sql`)
-- ============================================================================

-- 2.1 Ekstensi Kolom Keamanan, Enkripsi PII, Google OAuth & UU PDP pada `users`
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS username VARCHAR(80),
  ADD COLUMN IF NOT EXISTS account_status VARCHAR(32) NOT NULL DEFAULT 'Active',
  ADD COLUMN IF NOT EXISTS nik_encrypted TEXT,
  ADD COLUMN IF NOT EXISTS nik_hmac VARCHAR(128),
  ADD COLUMN IF NOT EXISTS nik_masked VARCHAR(32),
  ADD COLUMN IF NOT EXISTS email_encrypted TEXT,
  ADD COLUMN IF NOT EXISTS phone_encrypted TEXT,
  ADD COLUMN IF NOT EXISTS pii_key_version VARCHAR(16),
  ADD COLUMN IF NOT EXISTS email_verified_at VARCHAR(40),
  ADD COLUMN IF NOT EXISTS profile_completed_at VARCHAR(40),
  ADD COLUMN IF NOT EXISTS google_sub VARCHAR(128),
  ADD COLUMN IF NOT EXISTS google_email VARCHAR(160),
  ADD COLUMN IF NOT EXISTS google_connected_at VARCHAR(40),
  ADD COLUMN IF NOT EXISTS has_local_password SMALLINT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS pdp_consent_at VARCHAR(40),
  ADD COLUMN IF NOT EXISTS pdp_consent_version VARCHAR(24),
  ADD COLUMN IF NOT EXISTS data_retention_until VARCHAR(32),
  ADD COLUMN IF NOT EXISTS anonymized_at VARCHAR(40),
  ADD COLUMN IF NOT EXISTS last_login_at VARCHAR(40),
  ADD COLUMN IF NOT EXISTS failed_login_attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS locked_until VARCHAR(40);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'users_account_status_chk'
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT users_account_status_chk
      CHECK (account_status IN ('Pending Profile Completion', 'Active', 'Suspended'));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower
  ON users (LOWER(username))
  WHERE username IS NOT NULL AND username <> '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_nik_hmac
  ON users (nik_hmac)
  WHERE nik_hmac IS NOT NULL AND nik_hmac <> '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_sub
  ON users (google_sub)
  WHERE google_sub IS NOT NULL AND google_sub <> '';

CREATE INDEX IF NOT EXISTS idx_users_account_status
  ON users (account_status, is_active);

-- 2.2 Tabel Sesi Login Keras Maksimal 24 Jam (`user_sessions`)
CREATE TABLE IF NOT EXISTS user_sessions (
  id VARCHAR(64) PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash VARCHAR(64) NOT NULL,
  issued_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL,
  ip_hash VARCHAR(64) NOT NULL DEFAULT '',
  user_agent_hash VARCHAR(64) NOT NULL DEFAULT '',
  remember_identifier SMALLINT NOT NULL DEFAULT 0,
  revoked_at BIGINT,
  revoke_reason VARCHAR(64),
  created_at VARCHAR(40) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_user
  ON user_sessions (user_id, expires_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_sessions_token
  ON user_sessions (token_hash);
CREATE INDEX IF NOT EXISTS idx_user_sessions_exp
  ON user_sessions (expires_at);

-- 2.3 Token Verifikasi Email & Aktivasi Profil (`email_verification_tokens`)
CREATE TABLE IF NOT EXISTS email_verification_tokens (
  id VARCHAR(64) PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email VARCHAR(160) NOT NULL,
  code_hash VARCHAR(64) NOT NULL,
  purpose VARCHAR(32) NOT NULL DEFAULT 'profile_verification',
  expires_at BIGINT NOT NULL,
  used_at BIGINT,
  created_at VARCHAR(40) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_email_verif_user
  ON email_verification_tokens (user_id, purpose, expires_at DESC);

-- 2.4 Pengaturan Pembelajaran Berurutan & Prasyarat pada `modules` & `module_materials`
ALTER TABLE modules
  ADD COLUMN IF NOT EXISTS require_sequential_materials SMALLINT NOT NULL DEFAULT 1;

ALTER TABLE module_materials
  ADD COLUMN IF NOT EXISTS prerequisite_mode VARCHAR(32) NOT NULL DEFAULT 'sequential',
  ADD COLUMN IF NOT EXISTS prerequisite_material_ids_json TEXT NOT NULL DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS require_quiz_pass SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS require_task_approval SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS require_attendance SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS require_evaluation SMALLINT NOT NULL DEFAULT 0;

-- 2.5 Log Progres Pembelajaran & Percobaan Bypass (`material_progress_logs`)
CREATE TABLE IF NOT EXISTS material_progress_logs (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  enrollment_id BIGINT NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
  user_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  module_id BIGINT NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
  material_id BIGINT NOT NULL REFERENCES module_materials(id) ON DELETE CASCADE,
  event_type VARCHAR(32) NOT NULL CHECK (
    event_type IN ('viewed', 'media_heartbeat', 'completed', 'uncompleted', 'blocked_attempt', 'unlocked')
  ),
  watched_seconds INTEGER NOT NULL DEFAULT 0,
  progress_percent INTEGER NOT NULL DEFAULT 0,
  detail TEXT,
  created_at VARCHAR(40) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mat_prog_logs_enr
  ON material_progress_logs (enrollment_id, material_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_mat_prog_logs_user
  ON material_progress_logs (user_id, created_at DESC);

-- 2.6 Penugasan Pembelajaran Awal Admin (`learning_assignments`)
CREATE TABLE IF NOT EXISTS learning_assignments (
  id VARCHAR(64) PRIMARY KEY,
  user_id VARCHAR(64) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  module_id BIGINT NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
  enrollment_id BIGINT REFERENCES enrollments(id) ON DELETE SET NULL,
  sequence_order INTEGER NOT NULL DEFAULT 1,
  start_date VARCHAR(16),
  due_date VARCHAR(16),
  assigned_trainer_id VARCHAR(64),
  priority VARCHAR(16) NOT NULL DEFAULT 'Normal' CHECK (priority IN ('Low', 'Normal', 'High', 'Urgent')),
  notes TEXT,
  assignment_mode VARCHAR(32) NOT NULL DEFAULT 'initial_onboarding' CHECK (
    assignment_mode IN ('initial_onboarding', 'manual_assignment')
  ),
  assigned_by VARCHAR(64) NOT NULL,
  assigned_at VARCHAR(40) NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_learning_assignments_user_mod
  ON learning_assignments (user_id, module_id);
CREATE INDEX IF NOT EXISTS idx_learning_assignments_seq
  ON learning_assignments (user_id, sequence_order ASC);

-- 2.7 Kolom Keamanan Non-Sensitif Audit Log (`audit_logs`)
ALTER TABLE audit_logs
  ADD COLUMN IF NOT EXISTS ip_hash VARCHAR(64),
  ADD COLUMN IF NOT EXISTS request_path VARCHAR(160);

-- ============================================================================
-- BAGIAN 3 — PENYIMPANAN FILE MODUL PENUH DI DATABASE (`04_...sql`)
-- Menggantikan penyimpanan folder lokal `data/uploads/` ke PostgreSQL BYTEA
-- ============================================================================

-- 3.1 Tabel Metadata & Biner File Upload Modul / Materi / Tugas / Pustaka
CREATE TABLE IF NOT EXISTS module_uploaded_files (
  id VARCHAR(80) PRIMARY KEY,
  stored_name VARCHAR(255) NOT NULL UNIQUE,
  original_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  file_ext VARCHAR(24) NOT NULL DEFAULT '',
  file_kind VARCHAR(24) NOT NULL CHECK (
    file_kind IN ('pdf', 'word', 'pptx', 'text', 'audio', 'image', 'other')
  ),
  file_size_bytes BIGINT NOT NULL DEFAULT 0,
  sha256_hash VARCHAR(64) NOT NULL DEFAULT '',
  file_data BYTEA,
  is_chunked SMALLINT NOT NULL DEFAULT 0,
  chunk_count INTEGER NOT NULL DEFAULT 0,
  module_id BIGINT REFERENCES modules(id) ON DELETE SET NULL,
  material_id BIGINT REFERENCES module_materials(id) ON DELETE SET NULL,
  purpose VARCHAR(48) NOT NULL DEFAULT 'module_material',
  uploaded_by VARCHAR(64) REFERENCES users(id) ON DELETE SET NULL,
  created_at VARCHAR(40) NOT NULL,
  updated_at VARCHAR(40) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mod_uploaded_files_name
  ON module_uploaded_files (stored_name);
CREATE INDEX IF NOT EXISTS idx_mod_uploaded_files_mod
  ON module_uploaded_files (module_id, material_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mod_uploaded_files_uploader
  ON module_uploaded_files (uploaded_by, created_at DESC);

-- 3.2 Tabel Chunk Biner untuk File > 1.5 MB (hingga 20 MB per file, 1 MB/chunk)
CREATE TABLE IF NOT EXISTS module_uploaded_file_chunks (
  id VARCHAR(100) PRIMARY KEY,
  file_id VARCHAR(80) NOT NULL REFERENCES module_uploaded_files(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL CHECK (chunk_index >= 0),
  chunk_size_bytes INTEGER NOT NULL DEFAULT 0,
  chunk_data BYTEA NOT NULL,
  UNIQUE (file_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_mod_uploaded_file_chunks_fid
  ON module_uploaded_file_chunks (file_id, chunk_index ASC);

-- 3.3 Relasi Langsung `module_materials.uploaded_file_id -> module_uploaded_files(id)`
ALTER TABLE module_materials
  ADD COLUMN IF NOT EXISTS uploaded_file_id VARCHAR(80);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_module_materials_uploaded_file'
  ) THEN
    ALTER TABLE module_materials
      ADD CONSTRAINT fk_module_materials_uploaded_file
      FOREIGN KEY (uploaded_file_id) REFERENCES module_uploaded_files(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_module_materials_uploaded_file
  ON module_materials (uploaded_file_id);

-- ============================================================================
-- BAGIAN 4 — PERFORMANCE INDEXES (VERIFIED AGAINST LIVE COLUMNS)
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_enrollments_trainee_status
  ON enrollments (trainee_id, status);
CREATE INDEX IF NOT EXISTS idx_enrollments_module_schedule
  ON enrollments (module_id, schedule_id);
CREATE INDEX IF NOT EXISTS idx_mod_materials_mod_seq
  ON module_materials (module_id, sequence_order ASC);
CREATE INDEX IF NOT EXISTS idx_assess_sub_pkg_enr
  ON assessment_submissions (quiz_package_id, enrollment_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_vroom_part_room_user
  ON virtual_room_participants (room_id, user_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_action
  ON audit_logs (created_at DESC, action_type);

-- ============================================================================
-- BAGIAN 5 — HAK AKSES SUPABASE (`postgres`, `service_role`) & RELOAD SCHEMA CACHE
-- ============================================================================
GRANT USAGE ON SCHEMA public TO postgres, service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO postgres, service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO postgres, service_role;
GRANT ALL PRIVILEGES ON ALL ROUTINES IN SCHEMA public TO postgres, service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO postgres, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON ROUTINES TO postgres, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
