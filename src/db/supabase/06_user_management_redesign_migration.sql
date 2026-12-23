-- =============================================================================
-- Migration 06: User Management Redesign, Minimal Account Creation & Profile Onboarding
-- Engine: PostgreSQL / Supabase
-- Aman dijalankan berulang (idempotent) dan mempertahankan seluruh data existing.
-- =============================================================================

BEGIN;

-- 1. Tambahkan kolom profile_status ('Incomplete' | 'Complete') secara eksplisit
--    untuk membedakan Status Kelengkapan Profil dari Status Akun (Aktif/Nonaktif/Suspended)
--    maupun Status Approval Pelatihan.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS profile_status VARCHAR(24) NOT NULL DEFAULT 'Incomplete';

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS last_login_at VARCHAR(40);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'users_profile_status_chk'
      AND conrelid = 'users'::regclass
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT users_profile_status_chk
      CHECK (profile_status IN ('Incomplete', 'Complete'));
  END IF;
END $$;

-- Backfill aman untuk akun existing yang sudah lengkap sebelum migrasi
UPDATE users
SET profile_status = 'Complete'
WHERE profile_status <> 'Complete'
  AND (
    profile_completed_at IS NOT NULL
    OR (
      account_status = 'Active'
      AND company_id IS NOT NULL
      AND placement_id IS NOT NULL
      AND job_position_id IS NOT NULL
      AND job_level_id IS NOT NULL
      AND gender IS NOT NULL
    )
  );

UPDATE users
SET profile_status = 'Incomplete'
WHERE account_status = 'Pending Profile Completion';

-- 2. Buat kolom profil kepegawaian & gender pada tabel users bersifat nullable,
--    agar pembuatan user baru oleh Admin tidak perlu mengisi data fiktif atau dummy FK.
ALTER TABLE users ALTER COLUMN company_id DROP NOT NULL;
ALTER TABLE users ALTER COLUMN placement_id DROP NOT NULL;
ALTER TABLE users ALTER COLUMN job_position_id DROP NOT NULL;
ALTER TABLE users ALTER COLUMN job_level_id DROP NOT NULL;
ALTER TABLE users ALTER COLUMN gender DROP NOT NULL;
ALTER TABLE users ALTER COLUMN gender DROP DEFAULT;

-- 3. Pastikan tabel enrollments mendukung FK kepegawaian nullable
--    apabila Admin mengaktifkan penugasan modul awal opsional sebelum user melengkapi profil.
ALTER TABLE enrollments ALTER COLUMN company_id DROP NOT NULL;
ALTER TABLE enrollments ALTER COLUMN placement_id DROP NOT NULL;
ALTER TABLE enrollments ALTER COLUMN job_position_id DROP NOT NULL;
ALTER TABLE enrollments ALTER COLUMN job_level_id DROP NOT NULL;
ALTER TABLE enrollments ALTER COLUMN gender DROP NOT NULL;
ALTER TABLE enrollments ALTER COLUMN gender DROP DEFAULT;

-- 4. Perbaiki relasi FK virtual_rooms (created_by & host_user_id) agar penghapusan akun
--    yang diizinkan tidak memicu constraint error ON DELETE RESTRICT di database.
DO $$
DECLARE
  c_rec RECORD;
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'virtual_rooms') THEN
    FOR c_rec IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'virtual_rooms'::regclass
        AND contype = 'f'
        AND confrelid = 'users'::regclass
    LOOP
      EXECUTE format('ALTER TABLE virtual_rooms DROP CONSTRAINT IF EXISTS %I', c_rec.conname);
    END LOOP;

    ALTER TABLE virtual_rooms ALTER COLUMN created_by DROP NOT NULL;
    ALTER TABLE virtual_rooms ALTER COLUMN host_user_id DROP NOT NULL;

    ALTER TABLE virtual_rooms
      ADD CONSTRAINT fk_virtual_rooms_created_by_user
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL;

    ALTER TABLE virtual_rooms
      ADD CONSTRAINT fk_virtual_rooms_host_user
      FOREIGN KEY (host_user_id) REFERENCES users(id) ON DELETE SET NULL;
  END IF;
END $$;

-- 5. Index performa pencarian & filter daftar pengguna serta last login
CREATE INDEX IF NOT EXISTS idx_users_profile_status
  ON users (profile_status, is_active);

CREATE INDEX IF NOT EXISTS idx_users_last_login_at
  ON users (last_login_at DESC);

-- Reload schema cache PostgREST / Supabase
NOTIFY pgrst, 'reload schema';

COMMIT;
