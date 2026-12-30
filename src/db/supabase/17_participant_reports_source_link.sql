-- ============================================================================
-- 17_participant_reports_source_link.sql
-- ============================================================================
-- Tujuan:
--   Menambahkan kolom penautan sumber (`source_type` dan `source_id`) pada
--   `participant_report_programs` agar setiap Modul dan Program Megavision
--   Future Leader tersinkronisasi secara otomatis dan idempotent ke halaman
--   Sertifikat & Rapor Peserta (beserta daftar peserta & Topik / Sub-Materi).
--
-- Nilai `source_type`:
--   - 'module'        : otomatis dibuat/disinkronkan dari Modul (`modules`)
--   - 'future_leader' : otomatis dibuat/disinkronkan dari Megavision Future Leader (`tiered_school_programs`)
--   - 'manual'        : dibuat manual melalui menu Sertifikat & Rapor Peserta
--
-- Aman dijalankan berulang kali (100% idempotent) pada `certification.*`
-- maupun fallback single-schema `public.*`.
-- ============================================================================

BEGIN;

DO $$
BEGIN
  IF to_regclass('certification.participant_report_programs') IS NOT NULL THEN
    ALTER TABLE certification.participant_report_programs
      ADD COLUMN IF NOT EXISTS source_type VARCHAR(32),
      ADD COLUMN IF NOT EXISTS source_id VARCHAR(80);

    CREATE INDEX IF NOT EXISTS idx_pr_programs_source
      ON certification.participant_report_programs (source_type, source_id);

    -- Tandai baris lama yang sudah menggunakan ID deterministik
    UPDATE certification.participant_report_programs
    SET source_type = 'module',
        source_id = SUBSTRING(id FROM '^pr-prog-mod-(.+)$')
    WHERE (source_type IS NULL OR BTRIM(source_type) = '')
      AND id ~ '^pr-prog-mod-.+$';

    UPDATE certification.participant_report_programs
    SET source_type = 'future_leader',
        source_id = SUBSTRING(id FROM '^pr-prog-fl-(.+)$')
    WHERE (source_type IS NULL OR BTRIM(source_type) = '')
      AND id ~ '^pr-prog-fl-.+$';

    UPDATE certification.participant_report_programs
    SET source_type = 'manual'
    WHERE source_type IS NULL OR BTRIM(source_type) = '';
  END IF;
END $$;

-- Fallback single-schema (`public.*`)
DO $$
BEGIN
  IF to_regclass('public.participant_report_programs') IS NOT NULL THEN
    ALTER TABLE public.participant_report_programs
      ADD COLUMN IF NOT EXISTS source_type VARCHAR(32),
      ADD COLUMN IF NOT EXISTS source_id VARCHAR(80);

    CREATE INDEX IF NOT EXISTS idx_pr_programs_source_pub
      ON public.participant_report_programs (source_type, source_id);

    UPDATE public.participant_report_programs
    SET source_type = 'module',
        source_id = SUBSTRING(id FROM '^pr-prog-mod-(.+)$')
    WHERE (source_type IS NULL OR BTRIM(source_type) = '')
      AND id ~ '^pr-prog-mod-.+$';

    UPDATE public.participant_report_programs
    SET source_type = 'future_leader',
        source_id = SUBSTRING(id FROM '^pr-prog-fl-(.+)$')
    WHERE (source_type IS NULL OR BTRIM(source_type) = '')
      AND id ~ '^pr-prog-fl-.+$';

    UPDATE public.participant_report_programs
    SET source_type = 'manual'
    WHERE source_type IS NULL OR BTRIM(source_type) = '';
  END IF;
END $$;

COMMIT;

-- ============================================================================
-- VALIDASI SETELAH EKSEKUSI
-- ============================================================================
-- SELECT id, program_code, title, source_type, source_id
-- FROM certification.participant_report_programs
-- ORDER BY updated_at DESC;

-- ============================================================================
-- ROLLBACK SQL (opsional)
-- ============================================================================
-- BEGIN;
-- DROP INDEX IF EXISTS certification.idx_pr_programs_source;
-- ALTER TABLE certification.participant_report_programs
--   DROP COLUMN IF EXISTS source_type,
--   DROP COLUMN IF EXISTS source_id;
-- COMMIT;
