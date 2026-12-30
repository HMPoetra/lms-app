-- ============================================================================
-- 15_participant_reports_bulk_batches.sql (SELF-CONTAINED / ALL-IN-ONE)
-- ============================================================================
-- Aman dijalankan langsung di Supabase SQL Editor tanpa perlu khawatir apakah
-- `14_participant_reports_and_certificates.sql` sudah dijalankan atau belum.
-- Seluruh perintah menggunakan IF NOT EXISTS (100% idempotent).
-- ============================================================================

BEGIN;

CREATE SCHEMA IF NOT EXISTS certification;

-- ----------------------------------------------------------------------------
-- 1. Tabel Program Monitoring & Rapor Peserta
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS certification.participant_report_programs (
  id VARCHAR(80) PRIMARY KEY,
  program_code VARCHAR(64),
  title VARCHAR(240) NOT NULL,
  subtitle VARCHAR(240),
  category VARCHAR(120) NOT NULL DEFAULT 'Blended/Mixed Category (BLD)',
  target_department VARCHAR(120) NOT NULL DEFAULT 'Operations & Logistics (OPS)',
  total_duration_label VARCHAR(80),
  learning_objectives_json TEXT NOT NULL DEFAULT '[]',
  scoring_config_json TEXT NOT NULL DEFAULT '{}',
  status VARCHAR(32) NOT NULL DEFAULT 'Active'
    CONSTRAINT pr_programs_status_chk CHECK (status IN ('Draft', 'Active', 'Completed', 'Archived')),
  created_by VARCHAR(64) NOT NULL,
  created_by_name VARCHAR(160),
  updated_by VARCHAR(64),
  created_at VARCHAR(40) NOT NULL,
  updated_at VARCHAR(40) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pr_programs_status
  ON certification.participant_report_programs (status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_pr_programs_code
  ON certification.participant_report_programs (program_code);

-- ----------------------------------------------------------------------------
-- 2. Tabel Sesi & Lesson Plan per Program
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS certification.participant_report_sessions (
  id VARCHAR(80) PRIMARY KEY,
  program_id VARCHAR(80) NOT NULL
    REFERENCES certification.participant_report_programs(id) ON DELETE CASCADE,
  session_order INT NOT NULL DEFAULT 1,
  phase_name VARCHAR(160),
  session_label VARCHAR(80) NOT NULL,
  session_date VARCHAR(40),
  time_range VARCHAR(64),
  duration_minutes INT NOT NULL DEFAULT 90,
  topic_title VARCHAR(240) NOT NULL,
  speaker_name VARCHAR(160),
  task_title VARCHAR(240),
  task_duration_minutes INT,
  learning_method VARCHAR(240),
  media_tools VARCHAR(240),
  evaluation_type VARCHAR(160),
  detail_activity TEXT,
  created_at VARCHAR(40) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pr_sessions_program_order
  ON certification.participant_report_sessions (program_id, session_order ASC);

-- ----------------------------------------------------------------------------
-- 3. Tabel Peserta, Nilai per Sesi (A/B/C), Rapor & Sertifikat Peserta
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS certification.participant_report_entries (
  id VARCHAR(80) PRIMARY KEY,
  program_id VARCHAR(80) NOT NULL
    REFERENCES certification.participant_report_programs(id) ON DELETE CASCADE,
  user_id VARCHAR(64),
  sort_order INT NOT NULL DEFAULT 1,
  full_name VARCHAR(160) NOT NULL,
  job_level VARCHAR(120) NOT NULL DEFAULT '',
  so_name VARCHAR(120) NOT NULL DEFAULT '',
  scores_json TEXT NOT NULL DEFAULT '{}',
  trainer_notes TEXT,
  certificate_number VARCHAR(80),
  verification_code VARCHAR(64),
  certificate_issued_at VARCHAR(40),
  certificate_status VARCHAR(24) NOT NULL DEFAULT 'not_issued'
    CONSTRAINT pr_entries_cert_status_chk CHECK (certificate_status IN ('not_issued', 'valid', 'revoked')),
  certificate_revoked_reason TEXT,
  certificate_show_qr SMALLINT NOT NULL DEFAULT 1,
  bulk_batch_id VARCHAR(80),
  updated_by VARCHAR(64),
  created_at VARCHAR(40) NOT NULL,
  updated_at VARCHAR(40) NOT NULL
);

-- Pastikan kolom bulk_batch_id ada jika tabel sudah dibuat sebelumnya lewat file 14
ALTER TABLE certification.participant_report_entries
  ADD COLUMN IF NOT EXISTS bulk_batch_id VARCHAR(80);

CREATE INDEX IF NOT EXISTS idx_pr_entries_program_order
  ON certification.participant_report_entries (program_id, sort_order ASC);

CREATE INDEX IF NOT EXISTS idx_pr_entries_user_id
  ON certification.participant_report_entries (user_id)
  WHERE user_id IS NOT NULL AND user_id <> '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_pr_entries_cert_number
  ON certification.participant_report_entries (UPPER(certificate_number))
  WHERE certificate_number IS NOT NULL AND certificate_number <> '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_pr_entries_verif_code
  ON certification.participant_report_entries (UPPER(verification_code))
  WHERE verification_code IS NOT NULL AND verification_code <> '';

CREATE INDEX IF NOT EXISTS idx_pr_entries_bulk_batch_id
  ON certification.participant_report_entries (bulk_batch_id)
  WHERE bulk_batch_id IS NOT NULL AND bulk_batch_id <> '';

-- ----------------------------------------------------------------------------
-- 4. Tabel Penyimpanan Data & Riwayat Batch Bulk
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS certification.participant_report_bulk_batches (
  id VARCHAR(80) PRIMARY KEY,
  program_id VARCHAR(80) NOT NULL
    REFERENCES certification.participant_report_programs(id) ON DELETE CASCADE,
  batch_code VARCHAR(64) NOT NULL,
  batch_type VARCHAR(40) NOT NULL
    CONSTRAINT pr_bulk_batch_type_chk CHECK (
      batch_type IN (
        'csv_import',
        'score_update',
        'cert_issue_bulk',
        'cert_revoke_bulk',
        'bulk_edit',
        'bulk_delete'
      )
    ),
  file_name VARCHAR(240),
  row_count INT NOT NULL DEFAULT 0,
  entry_ids_json TEXT NOT NULL DEFAULT '[]',
  payload_snapshot_json TEXT NOT NULL DEFAULT '{}',
  status VARCHAR(32) NOT NULL DEFAULT 'Committed'
    CONSTRAINT pr_bulk_batch_status_chk CHECK (status IN ('Committed', 'Edited', 'Reverted')),
  notes TEXT,
  created_by VARCHAR(64) NOT NULL,
  created_by_name VARCHAR(160),
  updated_by VARCHAR(64),
  created_at VARCHAR(40) NOT NULL,
  updated_at VARCHAR(40) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pr_bulk_batches_program_created
  ON certification.participant_report_bulk_batches (program_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_pr_bulk_batches_type
  ON certification.participant_report_bulk_batches (batch_type, status);

-- ----------------------------------------------------------------------------
-- 5. Hak akses Supabase service_role & postgres
-- ----------------------------------------------------------------------------
GRANT USAGE ON SCHEMA certification TO postgres, service_role;
GRANT ALL PRIVILEGES ON TABLE certification.participant_report_programs TO postgres, service_role;
GRANT ALL PRIVILEGES ON TABLE certification.participant_report_sessions TO postgres, service_role;
GRANT ALL PRIVILEGES ON TABLE certification.participant_report_entries TO postgres, service_role;
GRANT ALL PRIVILEGES ON TABLE certification.participant_report_bulk_batches TO postgres, service_role;

COMMIT;

-- ============================================================================
-- VALIDASI SETELAH EKSEKUSI
-- ============================================================================
-- SELECT table_schema, table_name
-- FROM information_schema.tables
-- WHERE table_schema = 'certification'
--   AND table_name LIKE 'participant_report_%'
-- ORDER BY table_name;
