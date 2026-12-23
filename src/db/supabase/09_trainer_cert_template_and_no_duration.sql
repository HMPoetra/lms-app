-- ============================================================================
-- 09_trainer_cert_template_and_no_duration.sql
-- MEGAVISION Training Center LMS — Pembaruan Schema Sertifikat Pemateri
--   1. Menghilangkan kewajiban durasi pelatihan & jabatan (opsional / default 0 / '')
--   2. Memastikan kolom kustomisasi template 16:9 lengkap di Supabase
--   3. Menormalkan penandatangan sertifikat menjadi 'DEMAZ HADI' (bukan Hapsoro)
--   4. Menyelaraskan sequence seri 063/SER-TCD/11/2026 agar mulai dari 064
-- Aman dijalankan ulang (idempoten) untuk arsitektur multi-schema (`certification`,
-- `master`) maupun schema `public` standar.
-- ============================================================================

BEGIN;

-- 1. Update schema multi-schema `certification.trainer_certifications` (jika tersedia)
DO $$
DECLARE
  v_max_seq BIGINT := 63;
  v_meta_tbl REGCLASS;
BEGIN
  IF to_regclass('certification.trainer_certifications') IS NOT NULL THEN
    ALTER TABLE certification.trainer_certifications
      ADD COLUMN IF NOT EXISTS is_custom_speaker SMALLINT NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS program_url TEXT,
      ADD COLUMN IF NOT EXISTS certificate_subtitle VARCHAR(120),
      ADD COLUMN IF NOT EXISTS organization_name VARCHAR(200),
      ADD COLUMN IF NOT EXISTS organizer_text VARCHAR(240),
      ADD COLUMN IF NOT EXISTS role_statement VARCHAR(200),
      ADD COLUMN IF NOT EXISTS signer_name VARCHAR(160),
      ADD COLUMN IF NOT EXISTS signer_title VARCHAR(160),
      ADD COLUMN IF NOT EXISTS certificate_image_mime VARCHAR(64),
      ADD COLUMN IF NOT EXISTS certificate_image_url TEXT,
      ADD COLUMN IF NOT EXISTS certificate_image_data BYTEA,
      ADD COLUMN IF NOT EXISTS certificate_image_updated_at VARCHAR(40);

    ALTER TABLE certification.trainer_certifications
      ALTER COLUMN duration_hours DROP NOT NULL,
      ALTER COLUMN duration_hours SET DEFAULT 0,
      ALTER COLUMN position_title DROP NOT NULL,
      ALTER COLUMN position_title SET DEFAULT '',
      ALTER COLUMN certificate_subtitle SET DEFAULT 'Certificate of Completion',
      ALTER COLUMN organization_name SET DEFAULT 'PT. Cemerlang Multimedia',
      ALTER COLUMN organizer_text SET DEFAULT 'Training Center Department – PT Cemerlang Multimedia',
      ALTER COLUMN role_statement SET DEFAULT 'AS THE KEYNOTE SPEAKER IN',
      ALTER COLUMN signer_name SET DEFAULT 'DEMAZ HADI',
      ALTER COLUMN signer_title SET DEFAULT 'Training Center Manager';

    -- Normalkan penandatangan lama (NULL / kosong / Hapsoro) -> DEMAZ HADI
    UPDATE certification.trainer_certifications
    SET signer_name = 'DEMAZ HADI'
    WHERE signer_name IS NULL
       OR BTRIM(signer_name) = ''
       OR signer_name ~* '\mhapsoro\M';

    UPDATE certification.trainer_certifications
    SET signer_title = 'Training Center Manager'
    WHERE signer_title IS NULL
       OR BTRIM(signer_title) = '';

    UPDATE certification.trainer_certifications
    SET duration_hours = 0
    WHERE duration_hours IS NULL;

    -- Sinkronkan counter seri SER-TCD agar nomor berikutnya >= 064/SER-TCD/11/2026
    SELECT GREATEST(
      63,
      COALESCE(
        MAX(NULLIF((regexp_match(certificate_number, '^([0-9]+)/SER-TCD/'))[1], '')::BIGINT),
        63
      )
    )
    INTO v_max_seq
    FROM certification.trainer_certifications;

    v_meta_tbl := COALESCE(to_regclass('master.system_meta'), to_regclass('public.system_meta'));
    IF v_meta_tbl = to_regclass('master.system_meta') THEN
      INSERT INTO master.system_meta (meta_key, meta_value, updated_at)
      VALUES (
        'lms_trainer_cert_serial_ser_tcd_v1',
        v_max_seq::TEXT,
        to_char(NOW() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI:SS')
      )
      ON CONFLICT (meta_key) DO UPDATE
      SET meta_value = GREATEST(
            COALESCE(NULLIF(regexp_replace(master.system_meta.meta_value, '[^0-9]', '', 'g'), '')::BIGINT, 63),
            v_max_seq
          )::TEXT,
          updated_at = EXCLUDED.updated_at;
    END IF;
  END IF;
END $$;

-- 2. Update schema fallback `public.trainer_certifications` (jika masih digunakan)
DO $$
DECLARE
  v_max_seq BIGINT := 63;
BEGIN
  IF to_regclass('public.trainer_certifications') IS NOT NULL THEN
    ALTER TABLE public.trainer_certifications
      ADD COLUMN IF NOT EXISTS is_custom_speaker SMALLINT NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS program_url TEXT,
      ADD COLUMN IF NOT EXISTS certificate_subtitle VARCHAR(120),
      ADD COLUMN IF NOT EXISTS organization_name VARCHAR(200),
      ADD COLUMN IF NOT EXISTS organizer_text VARCHAR(240),
      ADD COLUMN IF NOT EXISTS role_statement VARCHAR(200),
      ADD COLUMN IF NOT EXISTS signer_name VARCHAR(160),
      ADD COLUMN IF NOT EXISTS signer_title VARCHAR(160),
      ADD COLUMN IF NOT EXISTS certificate_image_mime VARCHAR(64),
      ADD COLUMN IF NOT EXISTS certificate_image_url TEXT,
      ADD COLUMN IF NOT EXISTS certificate_image_data BYTEA,
      ADD COLUMN IF NOT EXISTS certificate_image_updated_at VARCHAR(40);

    ALTER TABLE public.trainer_certifications
      ALTER COLUMN duration_hours DROP NOT NULL,
      ALTER COLUMN duration_hours SET DEFAULT 0,
      ALTER COLUMN position_title DROP NOT NULL,
      ALTER COLUMN position_title SET DEFAULT '',
      ALTER COLUMN certificate_subtitle SET DEFAULT 'Certificate of Completion',
      ALTER COLUMN organization_name SET DEFAULT 'PT. Cemerlang Multimedia',
      ALTER COLUMN organizer_text SET DEFAULT 'Training Center Department – PT Cemerlang Multimedia',
      ALTER COLUMN role_statement SET DEFAULT 'AS THE KEYNOTE SPEAKER IN',
      ALTER COLUMN signer_name SET DEFAULT 'DEMAZ HADI',
      ALTER COLUMN signer_title SET DEFAULT 'Training Center Manager';

    UPDATE public.trainer_certifications
    SET signer_name = 'DEMAZ HADI'
    WHERE signer_name IS NULL
       OR BTRIM(signer_name) = ''
       OR signer_name ~* '\mhapsoro\M';

    UPDATE public.trainer_certifications
    SET signer_title = 'Training Center Manager'
    WHERE signer_title IS NULL
       OR BTRIM(signer_title) = '';

    UPDATE public.trainer_certifications
    SET duration_hours = 0
    WHERE duration_hours IS NULL;

    SELECT GREATEST(
      63,
      COALESCE(
        MAX(NULLIF((regexp_match(certificate_number, '^([0-9]+)/SER-TCD/'))[1], '')::BIGINT),
        63
      )
    )
    INTO v_max_seq
    FROM public.trainer_certifications;

    IF to_regclass('public.system_meta') IS NOT NULL THEN
      INSERT INTO public.system_meta (meta_key, meta_value, updated_at)
      VALUES (
        'lms_trainer_cert_serial_ser_tcd_v1',
        v_max_seq::TEXT,
        to_char(NOW() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI:SS')
      )
      ON CONFLICT (meta_key) DO UPDATE
      SET meta_value = GREATEST(
            COALESCE(NULLIF(regexp_replace(public.system_meta.meta_value, '[^0-9]', '', 'g'), '')::BIGINT, 63),
            v_max_seq
          )::TEXT,
          updated_at = EXCLUDED.updated_at;
    END IF;
  END IF;
END $$;

COMMIT;
