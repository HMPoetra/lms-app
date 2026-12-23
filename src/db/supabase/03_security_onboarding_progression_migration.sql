-- ============================================================================
-- MEGAVISION Training Center LMS — Security, Onboarding & Progression Migration
-- 100% Idempotent PostgreSQL 15+ Migration for Supabase
-- Covers:
--   A. Sequential Learning Progression & Activity/Media Proof Tracking
--   C. Hard 24-Hour Sessions & Session Hijacking Protection
--   D. User Onboarding (`Pending Profile Completion`), Verified Email & Google OAuth 2.0
--   E. AES-256-GCM Sensitive PII Encryption, Keyed HMAC NIK Blind Index & UU PDP Controls
--   G. Admin Initial Learning Assignment & Sequenced Program Assignment
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Extend Users Table: Username, Onboarding Status, Encrypted PII, Google OAuth & UU PDP
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- 2. User Sessions Table (Hard 24-Hour Session Control & Hijack Defense)
-- ----------------------------------------------------------------------------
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

CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions (user_id, expires_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_sessions_token ON user_sessions (token_hash);
CREATE INDEX IF NOT EXISTS idx_user_sessions_exp ON user_sessions (expires_at);

-- ----------------------------------------------------------------------------
-- 3. Email Verification & Account Activation Tokens
-- ----------------------------------------------------------------------------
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

CREATE INDEX IF NOT EXISTS idx_email_verif_user ON email_verification_tokens (user_id, purpose, expires_at DESC);

-- ----------------------------------------------------------------------------
-- 4. Sequential Learning Progression & Prerequisite Controls
-- ----------------------------------------------------------------------------
ALTER TABLE modules
  ADD COLUMN IF NOT EXISTS require_sequential_materials SMALLINT NOT NULL DEFAULT 1;

ALTER TABLE module_materials
  ADD COLUMN IF NOT EXISTS prerequisite_mode VARCHAR(32) NOT NULL DEFAULT 'sequential',
  ADD COLUMN IF NOT EXISTS prerequisite_material_ids_json TEXT NOT NULL DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS require_quiz_pass SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS require_task_approval SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS require_attendance SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS require_evaluation SMALLINT NOT NULL DEFAULT 0;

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

CREATE INDEX IF NOT EXISTS idx_mat_prog_logs_enr ON material_progress_logs (enrollment_id, material_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_mat_prog_logs_user ON material_progress_logs (user_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 5. Initial Learning Assignments (Admin Onboarding Config & Ordered Path)
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- 6. Extended Non-Sensitive Audit Columns
-- ----------------------------------------------------------------------------
ALTER TABLE audit_logs
  ADD COLUMN IF NOT EXISTS ip_hash VARCHAR(64),
  ADD COLUMN IF NOT EXISTS request_path VARCHAR(160);

-- ----------------------------------------------------------------------------
-- 7. Permissions for Supabase service_role & postgres
-- ----------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO postgres, service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO postgres, service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO postgres, service_role;
GRANT ALL PRIVILEGES ON ALL ROUTINES IN SCHEMA public TO postgres, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO postgres, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON ROUTINES TO postgres, service_role;
