-- ============================================================================
-- Migration 07: Pemisahan Tabel ke Multi-Schema Berdasarkan Domain Fungsional
-- Engine      : Supabase Managed PostgreSQL 15+ / 17.1 (PostgREST)
-- Idempotency : 100% Idempotent (aman dijalankan berulang tanpa kehilangan data)
-- Arsitektur  : 1 Database Supabase dengan 10 Schema Domain + Cross-Schema FKs
--
-- Daftar Schema Domain:
--   1. master         -> Referensi Organisasi, Program & Konfigurasi System Meta
--   2. identity       -> User, Profil Foto, Sesi 24 Jam, Revoked Token, Verifikasi Email & Notifikasi
--   3. curriculum     -> Modul, Silabus, File Upload DB, Program Berjenjang, Catatan & History
--   4. assessment     -> Quiz, Bank Soal (MC/Essay/Case/TTS/Games), Distribusi, Attempt & Submisi
--   5. training_ops   -> Jadwal Batch, Enrollment Peserta, Penugasan Awal & Log Progres Materi
--   6. meeting        -> Kelas Online & Kelas Online Local WebRTC (Rooms, Participants, Chat, Events)
--   7. library        -> Pustaka Kerja, Trigger Sinkronisasi Departemen & View Rekap
--   8. ai_assistant   -> Asisten AI Vira (KB Documents, KB Chunks RAG, Chat & Personal Tasks)
--   9. certification  -> Sertifikat Pemateri Digital, Gambar Sertifikat & RPC Nomor Seri
--  10. audit          -> Jejak Audit & Riwayat Approval Head Admin (Immutable Trails)
-- ============================================================================

BEGIN;

SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '120s';

-- ============================================================================
-- 1. Buat Seluruh Schema Domain
-- ============================================================================
CREATE SCHEMA IF NOT EXISTS master;
CREATE SCHEMA IF NOT EXISTS identity;
CREATE SCHEMA IF NOT EXISTS curriculum;
CREATE SCHEMA IF NOT EXISTS assessment;
CREATE SCHEMA IF NOT EXISTS training_ops;
CREATE SCHEMA IF NOT EXISTS meeting;
CREATE SCHEMA IF NOT EXISTS library;
CREATE SCHEMA IF NOT EXISTS ai_assistant;
CREATE SCHEMA IF NOT EXISTS certification;
CREATE SCHEMA IF NOT EXISTS audit;

-- ============================================================================
-- 2. Lepas View & Trigger Lama di `public` Sebelum Memindahkan Tabel
-- ============================================================================
DROP VIEW IF EXISTS public.v_pustaka_kerja_departemen;
DROP TRIGGER IF EXISTS trg_sync_library_department ON public.library_items;
DROP TRIGGER IF EXISTS trg_sync_job_position_department ON public.job_positions;

-- ============================================================================
-- 3. Pindahkan Seluruh Tabel dari `public` ke Schema Domain Masing-Masing
--    PostgreSQL otomatis memindahkan data, sequence IDENTITY, index, dan FK
--    yang sudah terpasang pada tabel tersebut tanpa kehilangan data.
-- ============================================================================
DO $$
DECLARE
  v_map TEXT[][] := ARRAY[
    -- 1. master
    ['system_meta', 'master'],
    ['companies', 'master'],
    ['placements', 'master'],
    ['departments', 'master'],
    ['job_positions', 'master'],
    ['job_levels', 'master'],
    ['department_job_levels', 'master'],
    ['training_names', 'master'],
    -- 2. identity
    ['users', 'identity'],
    ['user_profile_images', 'identity'],
    ['user_sessions', 'identity'],
    ['revoked_tokens', 'identity'],
    ['email_verification_tokens', 'identity'],
    ['notifications', 'identity'],
    -- 3. curriculum
    ['modules', 'curriculum'],
    ['module_weight_configs', 'curriculum'],
    ['module_materials', 'curriculum'],
    ['module_uploaded_files', 'curriculum'],
    ['module_uploaded_file_chunks', 'curriculum'],
    ['tiered_programs', 'curriculum'],
    ['personal_notes', 'curriculum'],
    ['module_training_histories', 'curriculum'],
    -- 4. assessment
    ['quiz_packages', 'assessment'],
    ['mc_questions', 'assessment'],
    ['essay_prompts', 'assessment'],
    ['case_tasks', 'assessment'],
    ['crossword_clues', 'assessment'],
    ['sop_games', 'assessment'],
    ['assessment_distributions', 'assessment'],
    ['assessment_submissions', 'assessment'],
    ['quiz_attempt_sessions', 'assessment'],
    -- 5. training_ops
    ['schedules', 'training_ops'],
    ['enrollments', 'training_ops'],
    ['learning_assignments', 'training_ops'],
    ['material_progress_logs', 'training_ops'],
    -- 6. meeting
    ['virtual_rooms', 'meeting'],
    ['virtual_room_participants', 'meeting'],
    ['virtual_room_messages', 'meeting'],
    ['virtual_room_events', 'meeting'],
    -- 7. library
    ['library_items', 'library'],
    -- 8. ai_assistant
    ['kb_documents', 'ai_assistant'],
    ['kb_chunks', 'ai_assistant'],
    ['chat_sessions', 'ai_assistant'],
    ['chat_messages', 'ai_assistant'],
    ['user_personal_tasks', 'ai_assistant'],
    -- 9. certification
    ['trainer_certifications', 'certification'],
    ['trainer_certificate_images', 'certification'],
    -- 10. audit
    ['approval_histories', 'audit'],
    ['audit_logs', 'audit']
  ];
  i INT;
  v_tbl TEXT;
  v_schema TEXT;
BEGIN
  FOR i IN 1 .. array_length(v_map, 1) LOOP
    v_tbl := v_map[i][1];
    v_schema := v_map[i][2];

    IF EXISTS (
      SELECT 1 FROM pg_tables
      WHERE schemaname = 'public' AND tablename = v_tbl
    ) AND NOT EXISTS (
      SELECT 1 FROM pg_tables
      WHERE schemaname = v_schema AND tablename = v_tbl
    ) THEN
      EXECUTE format('ALTER TABLE public.%I SET SCHEMA %I', v_tbl, v_schema);
    END IF;
  END LOOP;
END $$;

-- ============================================================================
-- 4. Fungsi Trigger, View & RPC dengan Referensi Cross-Schema Eksplisit
-- ============================================================================

-- 4.1 Sinkronisasi Departemen Job Position -> master.departments
CREATE OR REPLACE FUNCTION master.fn_sync_job_position_department()
RETURNS TRIGGER AS $$
DECLARE
  v_dept_id BIGINT;
  v_clean_dept TEXT;
BEGIN
  v_clean_dept := TRIM(COALESCE(NEW.department, ''));
  IF v_clean_dept <> '' THEN
    SELECT id INTO v_dept_id
    FROM master.departments
    WHERE LOWER(TRIM(department_name)) = LOWER(v_clean_dept)
    LIMIT 1;

    IF v_dept_id IS NULL THEN
      INSERT INTO master.departments (department_name, is_active)
      VALUES (v_clean_dept, 1)
      ON CONFLICT (department_name) DO NOTHING;

      SELECT id INTO v_dept_id
      FROM master.departments
      WHERE LOWER(TRIM(department_name)) = LOWER(v_clean_dept)
      LIMIT 1;
    END IF;
    NEW.department_id := v_dept_id;
  ELSE
    NEW.department_id := NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = master, pg_catalog;

DROP TRIGGER IF EXISTS trg_sync_job_position_department ON master.job_positions;
CREATE TRIGGER trg_sync_job_position_department
BEFORE INSERT OR UPDATE OF department ON master.job_positions
FOR EACH ROW EXECUTE FUNCTION master.fn_sync_job_position_department();

DROP FUNCTION IF EXISTS public.fn_sync_job_position_department();

-- 4.2 Sinkronisasi Departemen Pustaka Kerja -> master.departments
CREATE OR REPLACE FUNCTION library.fn_sync_library_department()
RETURNS TRIGGER AS $$
DECLARE
  v_dept_id BIGINT;
  v_clean_div TEXT;
BEGIN
  v_clean_div := TRIM(COALESCE(NEW.division, ''));
  IF v_clean_div = '' OR LOWER(v_clean_div) = 'semua divisi' THEN
    NEW.division := 'Semua Divisi';
    NEW.department_id := NULL;
  ELSE
    SELECT id INTO v_dept_id
    FROM master.departments
    WHERE LOWER(TRIM(department_name)) = LOWER(v_clean_div)
    LIMIT 1;

    IF v_dept_id IS NULL THEN
      INSERT INTO master.departments (department_name, is_active)
      VALUES (v_clean_div, 1)
      ON CONFLICT (department_name) DO NOTHING;

      SELECT id INTO v_dept_id
      FROM master.departments
      WHERE LOWER(TRIM(department_name)) = LOWER(v_clean_div)
      LIMIT 1;
    END IF;
    NEW.department_id := v_dept_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = library, master, pg_catalog;

DROP TRIGGER IF EXISTS trg_sync_library_department ON library.library_items;
CREATE TRIGGER trg_sync_library_department
BEFORE INSERT OR UPDATE OF division ON library.library_items
FOR EACH ROW EXECUTE FUNCTION library.fn_sync_library_department();

DROP FUNCTION IF EXISTS public.fn_sync_library_department();

-- 4.3 View Relasi Pustaka Kerja x Master Departemen x Job Level
CREATE OR REPLACE VIEW library.v_pustaka_kerja_departemen AS
SELECT
  li.id,
  li.title,
  li.category,
  li.division,
  d.id AS department_id,
  d.department_name,
  li.restricted_to_division,
  jl_direct.id AS target_job_level_id,
  jl_direct.level_name AS target_job_level_name,
  COALESCE(
    string_agg(DISTINCT jl.level_name, ', ' ORDER BY jl.level_name),
    'Semua Level'
  ) AS connected_job_levels,
  li.view_count,
  li.created_by_name,
  li.updated_at
FROM library.library_items li
LEFT JOIN master.departments d ON d.id = li.department_id
LEFT JOIN master.job_levels jl_direct ON jl_direct.id = li.target_job_level_id
LEFT JOIN master.department_job_levels djl ON djl.department_id = d.id
LEFT JOIN master.job_levels jl ON jl.id = djl.job_level_id
GROUP BY li.id, d.id, d.department_name, jl_direct.id, jl_direct.level_name;

-- 4.4 Atomic Serial Allocator RPC di Schema `certification` -> `master.system_meta`
CREATE OR REPLACE FUNCTION certification.fn_allocate_next_serial(
  p_meta_key VARCHAR,
  p_min_start BIGINT DEFAULT 1
)
RETURNS BIGINT AS $$
DECLARE
  v_curr BIGINT;
  v_next BIGINT;
BEGIN
  INSERT INTO master.system_meta (meta_key, meta_value, updated_at)
  VALUES (p_meta_key, '0', to_char(NOW() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI:SS'))
  ON CONFLICT (meta_key) DO NOTHING;

  SELECT COALESCE(NULLIF(regexp_replace(meta_value, '[^0-9]', '', 'g'), '')::BIGINT, 0)
  INTO v_curr
  FROM master.system_meta
  WHERE meta_key = p_meta_key
  FOR UPDATE;

  v_next := GREATEST(v_curr + 1, p_min_start);

  UPDATE master.system_meta
  SET meta_value = v_next::TEXT,
      updated_at = to_char(NOW() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI:SS')
  WHERE meta_key = p_meta_key;

  RETURN v_next;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = certification, master, pg_catalog;

DROP FUNCTION IF EXISTS public.fn_allocate_next_serial(VARCHAR, BIGINT);

-- ============================================================================
-- 5. Perkuat Relasi Cross-Schema Foreign Key (Non-Destructive Cleanup + FKs)
-- ============================================================================

-- 5.1 Bersihkan hanya nilai kolom FK nullable yang orphan sebelum constraint dipasang
UPDATE curriculum.modules m
SET submitted_by = NULL
WHERE submitted_by IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM identity.users u WHERE u.id = m.submitted_by);

UPDATE curriculum.tiered_programs tp
SET submitted_by = NULL
WHERE submitted_by IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM identity.users u WHERE u.id = tp.submitted_by);

UPDATE curriculum.tiered_programs tp
SET verified_by = NULL
WHERE verified_by IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM identity.users u WHERE u.id = tp.verified_by);

UPDATE curriculum.module_training_histories h
SET schedule_id = NULL
WHERE schedule_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM training_ops.schedules s WHERE s.id = h.schedule_id);

UPDATE assessment.assessment_distributions ad
SET module_id = NULL
WHERE module_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM curriculum.modules m WHERE m.id = ad.module_id);

UPDATE training_ops.learning_assignments la
SET assigned_trainer_id = NULL
WHERE assigned_trainer_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM identity.users u WHERE u.id = la.assigned_trainer_id);

UPDATE ai_assistant.kb_documents kd
SET module_id = NULL
WHERE module_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM curriculum.modules m WHERE m.id = kd.module_id);

UPDATE ai_assistant.kb_documents kd
SET job_level_id = NULL
WHERE job_level_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM master.job_levels jl WHERE jl.id = kd.job_level_id);

UPDATE ai_assistant.kb_chunks kc
SET module_id = NULL
WHERE module_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM curriculum.modules m WHERE m.id = kc.module_id);

UPDATE ai_assistant.kb_chunks kc
SET job_level_id = NULL
WHERE job_level_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM master.job_levels jl WHERE jl.id = kc.job_level_id);

UPDATE certification.trainer_certifications tc
SET program_id = NULL
WHERE program_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM curriculum.tiered_programs tp WHERE tp.id = tc.program_id);

UPDATE certification.trainer_certifications tc
SET module_id = NULL
WHERE module_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM curriculum.modules m WHERE m.id = tc.module_id);

-- 5.2 Tambahkan Foreign Key Lintas Schema Secara Idempoten
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_modules_submitted_by_user') THEN
    ALTER TABLE curriculum.modules
      ADD CONSTRAINT fk_modules_submitted_by_user
      FOREIGN KEY (submitted_by) REFERENCES identity.users(id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_tiered_programs_submitted_by_user') THEN
    ALTER TABLE curriculum.tiered_programs
      ADD CONSTRAINT fk_tiered_programs_submitted_by_user
      FOREIGN KEY (submitted_by) REFERENCES identity.users(id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_tiered_programs_verified_by_user') THEN
    ALTER TABLE curriculum.tiered_programs
      ADD CONSTRAINT fk_tiered_programs_verified_by_user
      FOREIGN KEY (verified_by) REFERENCES identity.users(id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_mth_schedule_id') THEN
    ALTER TABLE curriculum.module_training_histories
      ADD CONSTRAINT fk_mth_schedule_id
      FOREIGN KEY (schedule_id) REFERENCES training_ops.schedules(id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_assess_dist_module_id') THEN
    ALTER TABLE assessment.assessment_distributions
      ADD CONSTRAINT fk_assess_dist_module_id
      FOREIGN KEY (module_id) REFERENCES curriculum.modules(id) ON DELETE SET NULL;
  END IF;

  -- FK assessment_distributions.quiz_package_id: validasi langsung bila bersih,
  -- atau gunakan NOT VALID agar tidak menghapus riwayat distribusi lama bila ada data yatim.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_assess_dist_quiz_package_id') THEN
    IF NOT EXISTS (
      SELECT 1 FROM assessment.assessment_distributions d
      WHERE NOT EXISTS (SELECT 1 FROM assessment.quiz_packages qp WHERE qp.id = d.quiz_package_id)
    ) THEN
      ALTER TABLE assessment.assessment_distributions
        ADD CONSTRAINT fk_assess_dist_quiz_package_id
        FOREIGN KEY (quiz_package_id) REFERENCES assessment.quiz_packages(id) ON DELETE CASCADE;
    ELSE
      ALTER TABLE assessment.assessment_distributions
        ADD CONSTRAINT fk_assess_dist_quiz_package_id
        FOREIGN KEY (quiz_package_id) REFERENCES assessment.quiz_packages(id) ON DELETE CASCADE NOT VALID;
    END IF;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_learning_assign_trainer_user') THEN
    ALTER TABLE training_ops.learning_assignments
      ADD CONSTRAINT fk_learning_assign_trainer_user
      FOREIGN KEY (assigned_trainer_id) REFERENCES identity.users(id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_kb_docs_module_id') THEN
    ALTER TABLE ai_assistant.kb_documents
      ADD CONSTRAINT fk_kb_docs_module_id
      FOREIGN KEY (module_id) REFERENCES curriculum.modules(id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_kb_docs_job_level_id') THEN
    ALTER TABLE ai_assistant.kb_documents
      ADD CONSTRAINT fk_kb_docs_job_level_id
      FOREIGN KEY (job_level_id) REFERENCES master.job_levels(id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_kb_chunks_module_id') THEN
    ALTER TABLE ai_assistant.kb_chunks
      ADD CONSTRAINT fk_kb_chunks_module_id
      FOREIGN KEY (module_id) REFERENCES curriculum.modules(id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_kb_chunks_job_level_id') THEN
    ALTER TABLE ai_assistant.kb_chunks
      ADD CONSTRAINT fk_kb_chunks_job_level_id
      FOREIGN KEY (job_level_id) REFERENCES master.job_levels(id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_trainer_cert_program_id') THEN
    ALTER TABLE certification.trainer_certifications
      ADD CONSTRAINT fk_trainer_cert_program_id
      FOREIGN KEY (program_id) REFERENCES curriculum.tiered_programs(id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_trainer_cert_module_id') THEN
    ALTER TABLE certification.trainer_certifications
      ADD CONSTRAINT fk_trainer_cert_module_id
      FOREIGN KEY (module_id) REFERENCES curriculum.modules(id) ON DELETE SET NULL;
  END IF;
END $$;

-- ============================================================================
-- 6. Hak Akses Supabase (`postgres`, `service_role`) pada Seluruh 10 Schema
--    Akses tetap dibatasi hanya untuk backend server via service_role.
-- ============================================================================
DO $$
DECLARE
  v_schemas TEXT[] := ARRAY[
    'master',
    'identity',
    'curriculum',
    'assessment',
    'training_ops',
    'meeting',
    'library',
    'ai_assistant',
    'certification',
    'audit'
  ];
  s TEXT;
BEGIN
  FOREACH s IN ARRAY v_schemas LOOP
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO postgres, service_role', s);
    EXECUTE format('GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA %I TO postgres, service_role', s);
    EXECUTE format('GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA %I TO postgres, service_role', s);
    EXECUTE format('GRANT ALL PRIVILEGES ON ALL ROUTINES IN SCHEMA %I TO postgres, service_role', s);
    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I GRANT ALL ON TABLES TO postgres, service_role', s);
    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I GRANT ALL ON SEQUENCES TO postgres, service_role', s);
    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I GRANT ALL ON ROUTINES TO postgres, service_role', s);
  END LOOP;
END $$;

-- ============================================================================
-- 7. Daftarkan Schema ke Konfigurasi PostgREST (`pgrst.db_schemas`)
--    Catatan Managed Supabase Cloud:
--    Jika blok ini menampilkan NOTICE privilege, pastikan juga daftar schema:
--    public, master, identity, curriculum, assessment, training_ops, meeting, library, ai_assistant, certification, audit
--    ditambahkan di Supabase Dashboard -> Project Settings -> API -> Exposed schemas.
-- ============================================================================
DO $$
BEGIN
  ALTER ROLE authenticator SET pgrst.db_schemas =
    'public, master, identity, curriculum, assessment, training_ops, meeting, library, ai_assistant, certification, audit';
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Lewati ALTER ROLE authenticator (lakukan penambahan Exposed schemas via Supabase Dashboard -> Project Settings -> API -> Exposed schemas).';
END $$;

NOTIFY pgrst, 'reload config';
NOTIFY pgrst, 'reload schema';

COMMIT;
