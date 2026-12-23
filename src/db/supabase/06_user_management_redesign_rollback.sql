-- =============================================================================
-- Rollback Script 06: User Management Redesign
-- Engine: PostgreSQL / Supabase
-- PERINGATAN: Jangan jalankan bagian NOT NULL apabila masih terdapat akun dengan
-- company_id / placement_id / job_position_id / job_level_id / gender bernilai NULL.
-- =============================================================================

BEGIN;

DROP INDEX IF EXISTS idx_users_profile_status;
DROP INDEX IF EXISTS idx_users_last_login_at;

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_profile_status_chk;
ALTER TABLE users DROP COLUMN IF EXISTS profile_status;

-- Kembalikan FK virtual_rooms ke perilaku awal secara aman hanya jika tidak ada NULL
DO $$
DECLARE
  c_rec RECORD;
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'virtual_rooms') THEN
    IF NOT EXISTS (
      SELECT 1 FROM virtual_rooms WHERE created_by IS NULL OR host_user_id IS NULL
    ) THEN
      FOR c_rec IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'virtual_rooms'::regclass
          AND contype = 'f'
          AND confrelid = 'users'::regclass
      LOOP
        EXECUTE format('ALTER TABLE virtual_rooms DROP CONSTRAINT IF EXISTS %I', c_rec.conname);
      END LOOP;

      ALTER TABLE virtual_rooms ALTER COLUMN created_by SET NOT NULL;
      ALTER TABLE virtual_rooms ALTER COLUMN host_user_id SET NOT NULL;

      ALTER TABLE virtual_rooms
        ADD CONSTRAINT virtual_rooms_created_by_fkey
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE RESTRICT;

      ALTER TABLE virtual_rooms
        ADD CONSTRAINT virtual_rooms_host_user_id_fkey
        FOREIGN KEY (host_user_id) REFERENCES users(id) ON DELETE RESTRICT;
    END IF;
  END IF;
END $$;

-- Validasi pengembalian NOT NULL tanpa menghapus data: hentikan jika masih ada profil belum lengkap
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM users
    WHERE company_id IS NULL
       OR placement_id IS NULL
       OR job_position_id IS NULL
       OR job_level_id IS NULL
       OR gender IS NULL
  ) THEN
    RAISE EXCEPTION 'Rollback NOT NULL dibatalkan: masih terdapat user dengan profil belum lengkap (NULL). Lengkapi data terlebih dahulu atau pertahankan kolom nullable.';
  END IF;

  ALTER TABLE users ALTER COLUMN gender SET DEFAULT 'Male';
  ALTER TABLE users ALTER COLUMN gender SET NOT NULL;
  ALTER TABLE users ALTER COLUMN company_id SET NOT NULL;
  ALTER TABLE users ALTER COLUMN placement_id SET NOT NULL;
  ALTER TABLE users ALTER COLUMN job_position_id SET NOT NULL;
  ALTER TABLE users ALTER COLUMN job_level_id SET NOT NULL;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
