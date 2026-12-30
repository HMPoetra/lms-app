-- ============================================================================
-- 16_certificate_groups_and_unified_hub.sql
-- ============================================================================
-- Tujuan:
--   1. Membuat tabel `certification.trainer_certificate_groups` untuk menyimpan
--      "Judul Sertifikat" (kelompok/folder sertifikat pemateri).
--   2. Menambahkan kolom `group_id` pada `certification.trainer_certifications`.
--   3. Memindahkan (mengelompokkan) SELURUH data sertifikat pemateri yang sudah
--      ada berdasarkan kolom `category` dan menyamakan `title` = `category`.
--
-- Aman dijalankan berulang kali (100% idempotent) pada:
--   - Multi-schema Supabase (`certification.*`)
--   - Single-schema Supabase (`public.*`)
-- ============================================================================

BEGIN;

CREATE SCHEMA IF NOT EXISTS certification;

-- ----------------------------------------------------------------------------
-- 1. Multi-schema layout (`certification.*`)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS certification.trainer_certificate_groups (
  id VARCHAR(80) PRIMARY KEY,
  title VARCHAR(200) NOT NULL,
  category VARCHAR(120) NOT NULL DEFAULT 'Umum',
  description TEXT,
  default_program_title VARCHAR(200),
  default_subtitle VARCHAR(120) DEFAULT 'Certificate of Completion',
  default_organization_name VARCHAR(200) DEFAULT 'PT. Cemerlang Multimedia',
  default_organizer_text VARCHAR(240) DEFAULT 'Training Center Department – PT Cemerlang Multimedia',
  default_role_statement VARCHAR(200) DEFAULT 'AS THE KEYNOTE SPEAKER IN',
  default_signer_name VARCHAR(160) DEFAULT 'DEMAZ HADI',
  default_signer_title VARCHAR(160) DEFAULT 'Training Center Manager',
  default_show_qr SMALLINT NOT NULL DEFAULT 1,
  created_by VARCHAR(64) NOT NULL DEFAULT 'system-migration',
  created_by_name VARCHAR(160) DEFAULT 'Training Center Department',
  updated_by VARCHAR(64),
  created_at VARCHAR(40) NOT NULL,
  updated_at VARCHAR(40) NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_trainer_cert_groups_title_lower
  ON certification.trainer_certificate_groups (LOWER(BTRIM(title)));

CREATE INDEX IF NOT EXISTS idx_trainer_cert_groups_category
  ON certification.trainer_certificate_groups (category, updated_at DESC);

DO $$
DECLARE
  v_now TEXT := to_char(NOW() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI:SS');
BEGIN
  IF to_regclass('certification.trainer_certifications') IS NOT NULL THEN
    -- Pastikan kolom category & group_id tersedia
    ALTER TABLE certification.trainer_certifications
      ADD COLUMN IF NOT EXISTS category VARCHAR(120) NOT NULL DEFAULT 'Umum',
      ADD COLUMN IF NOT EXISTS group_id VARCHAR(80)
        REFERENCES certification.trainer_certificate_groups(id) ON DELETE SET NULL;

    CREATE INDEX IF NOT EXISTS idx_trainer_certs_group_id
      ON certification.trainer_certifications (group_id);

    -- Buat Judul Sertifikat otomatis dari setiap kategori yang ada (title = category)
    INSERT INTO certification.trainer_certificate_groups (
      id,
      title,
      category,
      description,
      default_subtitle,
      default_organization_name,
      default_organizer_text,
      default_role_statement,
      default_signer_name,
      default_signer_title,
      default_show_qr,
      created_by,
      created_by_name,
      created_at,
      updated_at
    )
    SELECT
      'tcgrp-' || SUBSTRING(md5(LOWER(cat_name)), 1, 12) AS id,
      cat_name AS title,
      cat_name AS category,
      'Kelompok sertifikat pemateri otomatis dari kategori "' || cat_name || '".' AS description,
      'Certificate of Completion',
      'PT. Cemerlang Multimedia',
      'Training Center Department – PT Cemerlang Multimedia',
      'AS THE KEYNOTE SPEAKER IN',
      'DEMAZ HADI',
      'Training Center Manager',
      1,
      'system-migration',
      'Migrasi Kategori Otomatis',
      v_now,
      v_now
    FROM (
      SELECT DISTINCT COALESCE(NULLIF(BTRIM(category), ''), 'Umum') AS cat_name
      FROM certification.trainer_certifications
    ) cats
    ON CONFLICT (id) DO NOTHING;

    -- Tautkan seluruh sertifikat pemateri lama ke Judul Sertifikat sesuai kategorinya
    UPDATE certification.trainer_certifications tc
    SET group_id = grp.id
    FROM certification.trainer_certificate_groups grp
    WHERE (tc.group_id IS NULL OR BTRIM(tc.group_id) = '')
      AND LOWER(BTRIM(grp.category)) = LOWER(COALESCE(NULLIF(BTRIM(tc.category), ''), 'Umum'));
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. Single-schema fallback (`public.*` — jika instalasi lama memakai public)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_now TEXT := to_char(NOW() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI:SS');
BEGIN
  IF to_regclass('public.trainer_certifications') IS NOT NULL THEN
    CREATE TABLE IF NOT EXISTS public.trainer_certificate_groups (
      id VARCHAR(80) PRIMARY KEY,
      title VARCHAR(200) NOT NULL,
      category VARCHAR(120) NOT NULL DEFAULT 'Umum',
      description TEXT,
      default_program_title VARCHAR(200),
      default_subtitle VARCHAR(120) DEFAULT 'Certificate of Completion',
      default_organization_name VARCHAR(200) DEFAULT 'PT. Cemerlang Multimedia',
      default_organizer_text VARCHAR(240) DEFAULT 'Training Center Department – PT Cemerlang Multimedia',
      default_role_statement VARCHAR(200) DEFAULT 'AS THE KEYNOTE SPEAKER IN',
      default_signer_name VARCHAR(160) DEFAULT 'DEMAZ HADI',
      default_signer_title VARCHAR(160) DEFAULT 'Training Center Manager',
      default_show_qr SMALLINT NOT NULL DEFAULT 1,
      created_by VARCHAR(64) NOT NULL DEFAULT 'system-migration',
      created_by_name VARCHAR(160) DEFAULT 'Training Center Department',
      updated_by VARCHAR(64),
      created_at VARCHAR(40) NOT NULL,
      updated_at VARCHAR(40) NOT NULL
    );

    ALTER TABLE public.trainer_certifications
      ADD COLUMN IF NOT EXISTS category VARCHAR(120) NOT NULL DEFAULT 'Umum',
      ADD COLUMN IF NOT EXISTS group_id VARCHAR(80)
        REFERENCES public.trainer_certificate_groups(id) ON DELETE SET NULL;

    INSERT INTO public.trainer_certificate_groups (
      id, title, category, description, created_by, created_by_name, created_at, updated_at
    )
    SELECT
      'tcgrp-' || SUBSTRING(md5(LOWER(cat_name)), 1, 12),
      cat_name,
      cat_name,
      'Kelompok sertifikat pemateri otomatis dari kategori "' || cat_name || '".',
      'system-migration',
      'Migrasi Kategori Otomatis',
      v_now,
      v_now
    FROM (
      SELECT DISTINCT COALESCE(NULLIF(BTRIM(category), ''), 'Umum') AS cat_name
      FROM public.trainer_certifications
    ) cats
    ON CONFLICT (id) DO NOTHING;

    UPDATE public.trainer_certifications tc
    SET group_id = grp.id
    FROM public.trainer_certificate_groups grp
    WHERE (tc.group_id IS NULL OR BTRIM(tc.group_id) = '')
      AND LOWER(BTRIM(grp.category)) = LOWER(COALESCE(NULLIF(BTRIM(tc.category), ''), 'Umum'));
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 3. Hak akses Supabase service_role & postgres
-- ----------------------------------------------------------------------------
GRANT USAGE ON SCHEMA certification TO postgres, service_role;
GRANT ALL PRIVILEGES ON TABLE certification.trainer_certificate_groups TO postgres, service_role;
DO $$
BEGIN
  IF to_regclass('public.trainer_certificate_groups') IS NOT NULL THEN
    GRANT ALL PRIVILEGES ON TABLE public.trainer_certificate_groups TO postgres, service_role;
  END IF;
END $$;

COMMIT;

-- ============================================================================
-- VALIDASI SETELAH EKSEKUSI
-- ============================================================================
-- SELECT id, title, category
-- FROM certification.trainer_certificate_groups
-- ORDER BY title;
--
-- SELECT g.title AS judul_sertifikat, COUNT(c.id) AS jumlah_sertifikat
-- FROM certification.trainer_certificate_groups g
-- LEFT JOIN certification.trainer_certifications c ON c.group_id = g.id
-- GROUP BY g.title
-- ORDER BY g.title;

-- ============================================================================
-- ROLLBACK SQL (Hanya jika ingin membatalkan tabel grup)
-- ============================================================================
-- BEGIN;
-- DROP INDEX IF EXISTS certification.idx_trainer_certs_group_id;
-- ALTER TABLE certification.trainer_certifications DROP COLUMN IF EXISTS group_id;
-- DROP TABLE IF EXISTS certification.trainer_certificate_groups;
-- COMMIT;
