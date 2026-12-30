-- ============================================================================
-- 13_drop_email_verification_and_google_oauth.sql
-- ============================================================================
-- Tujuan:
--   Menghapus struktur database untuk fitur:
--   1. Email Akun & Verifikasi Kepemilikan (email_verification_tokens & email_verified_at)
--   2. Hubungkan Akun Google / Google OAuth 2.0 (google_sub, google_email, google_connected_at)
--
-- Aman dijalankan di:
--   - Multi-schema Supabase (schema `identity` & `master`)
--   - Single-schema Supabase (schema `public`)
--
-- PERINGATAN:
--   Script ini bersifat DESTRUKTIF terhadap tabel/kolom yang dihapus.
--   Lakukan BACKUP database Supabase terlebih dahulu sebelum menjalankan!
--   Aplikasi sudah diperbarui sehingga tidak lagi membaca/menulis kolom & tabel ini.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Multi-schema layout (`identity.*` dan `master.*`)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  -- Hapus index & tabel token verifikasi email di schema identity
  IF to_regclass('identity.email_verification_tokens') IS NOT NULL THEN
    DROP INDEX IF EXISTS identity.idx_email_verif_user;
    DROP TABLE identity.email_verification_tokens;
  END IF;

  -- Hapus index & kolom verifikasi email + Google OAuth di identity.users
  IF to_regclass('identity.users') IS NOT NULL THEN
    DROP INDEX IF EXISTS identity.idx_users_google_sub;
    ALTER TABLE identity.users
      DROP COLUMN IF EXISTS email_verified_at,
      DROP COLUMN IF EXISTS google_sub,
      DROP COLUMN IF EXISTS google_email,
      DROP COLUMN IF EXISTS google_connected_at;
  END IF;

  -- Bersihkan fallback metadata token verifikasi email di master.system_meta (jika ada)
  IF to_regclass('master.system_meta') IS NOT NULL THEN
    DELETE FROM master.system_meta
    WHERE meta_key LIKE 'lms_email_verif_v1_%';
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. Single-schema legacy layout (`public.*`)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.email_verification_tokens') IS NOT NULL THEN
    DROP INDEX IF EXISTS public.idx_email_verif_user;
    DROP TABLE public.email_verification_tokens;
  END IF;

  IF to_regclass('public.users') IS NOT NULL THEN
    DROP INDEX IF EXISTS public.idx_users_google_sub;
    ALTER TABLE public.users
      DROP COLUMN IF EXISTS email_verified_at,
      DROP COLUMN IF EXISTS google_sub,
      DROP COLUMN IF EXISTS google_email,
      DROP COLUMN IF EXISTS google_connected_at;
  END IF;

  IF to_regclass('public.system_meta') IS NOT NULL THEN
    DELETE FROM public.system_meta
    WHERE meta_key LIKE 'lms_email_verif_v1_%';
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 3. Opsional: Bersihkan field lama di overlay JSON `lms_user_sec_v1_%`
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('master.system_meta') IS NOT NULL THEN
    UPDATE master.system_meta
    SET meta_value = (
      meta_value::jsonb
        - 'emailVerifiedAt'
        - 'googleSub'
        - 'googleEmail'
        - 'googleConnectedAt'
    )::text
    WHERE meta_key LIKE 'lms_user_sec_v1_%'
      AND meta_value ~ '^\s*\{';
  END IF;

  IF to_regclass('public.system_meta') IS NOT NULL THEN
    UPDATE public.system_meta
    SET meta_value = (
      meta_value::jsonb
        - 'emailVerifiedAt'
        - 'googleSub'
        - 'googleEmail'
        - 'googleConnectedAt'
    )::text
    WHERE meta_key LIKE 'lms_user_sec_v1_%'
      AND meta_value ~ '^\s*\{';
  END IF;
END $$;

COMMIT;

-- ============================================================================
-- VALIDASI SETELAH EKSEKUSI (Jalankan untuk memastikan kolom & tabel sudah terhapus)
-- ============================================================================
-- SELECT table_schema, table_name
-- FROM information_schema.tables
-- WHERE table_name = 'email_verification_tokens';
--
-- SELECT table_schema, table_name, column_name
-- FROM information_schema.columns
-- WHERE table_name = 'users'
--   AND column_name IN ('email_verified_at', 'google_sub', 'google_email', 'google_connected_at');

-- ============================================================================
-- ROLLBACK SQL (Hanya dijalankan jika fitur ingin dikembalikan)
-- Sesuaikan schema (`identity` atau `public`) dengan struktur Supabase Anda.
-- ============================================================================
-- BEGIN;
-- ALTER TABLE identity.users
--   ADD COLUMN IF NOT EXISTS email_verified_at VARCHAR(40),
--   ADD COLUMN IF NOT EXISTS google_sub VARCHAR(128),
--   ADD COLUMN IF NOT EXISTS google_email VARCHAR(160),
--   ADD COLUMN IF NOT EXISTS google_connected_at VARCHAR(40);
--
-- CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_sub
--   ON identity.users (google_sub)
--   WHERE google_sub IS NOT NULL AND google_sub <> '';
--
-- CREATE TABLE IF NOT EXISTS identity.email_verification_tokens (
--   id VARCHAR(64) PRIMARY KEY,
--   user_id VARCHAR(64) NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
--   email VARCHAR(160) NOT NULL,
--   code_hash VARCHAR(64) NOT NULL,
--   purpose VARCHAR(32) NOT NULL DEFAULT 'profile_verification',
--   expires_at BIGINT NOT NULL,
--   used_at BIGINT,
--   created_at VARCHAR(40) NOT NULL
-- );
--
-- CREATE INDEX IF NOT EXISTS idx_email_verif_user
--   ON identity.email_verification_tokens (user_id, purpose, expires_at DESC);
-- COMMIT;
