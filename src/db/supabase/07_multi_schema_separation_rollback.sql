-- ============================================================================
-- Rollback 07: Kembalikan Seluruh Tabel dari 10 Schema Domain ke Schema `public`
-- Engine      : Supabase Managed PostgreSQL 15+ / 17.1
-- Safety      : Non-destruktif; mempertahankan seluruh data dan relasi existing.
-- ============================================================================

BEGIN;

SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '120s';

-- 1. Lepas view & trigger lintas schema di domain sebelum memindahkan tabel
DROP VIEW IF EXISTS library.v_pustaka_kerja_departemen;
DROP TRIGGER IF EXISTS trg_sync_library_department ON library.library_items;
DROP TRIGGER IF EXISTS trg_sync_job_position_department ON master.job_positions;

-- 2. Hapus constraint tambahan yang dibuat oleh Migrasi 07 secara aman
ALTER TABLE curriculum.modules DROP CONSTRAINT IF EXISTS fk_modules_submitted_by_user;
ALTER TABLE curriculum.tiered_programs DROP CONSTRAINT IF EXISTS fk_tiered_programs_submitted_by_user;
ALTER TABLE curriculum.tiered_programs DROP CONSTRAINT IF EXISTS fk_tiered_programs_verified_by_user;
ALTER TABLE curriculum.module_training_histories DROP CONSTRAINT IF EXISTS fk_mth_schedule_id;
ALTER TABLE assessment.assessment_distributions DROP CONSTRAINT IF EXISTS fk_assess_dist_module_id;
ALTER TABLE assessment.assessment_distributions DROP CONSTRAINT IF EXISTS fk_assess_dist_quiz_package_id;
ALTER TABLE training_ops.learning_assignments DROP CONSTRAINT IF EXISTS fk_learning_assign_trainer_user;
ALTER TABLE ai_assistant.kb_documents DROP CONSTRAINT IF EXISTS fk_kb_docs_module_id;
ALTER TABLE ai_assistant.kb_documents DROP CONSTRAINT IF EXISTS fk_kb_docs_job_level_id;
ALTER TABLE ai_assistant.kb_chunks DROP CONSTRAINT IF EXISTS fk_kb_chunks_module_id;
ALTER TABLE ai_assistant.kb_chunks DROP CONSTRAINT IF EXISTS fk_kb_chunks_job_level_id;
ALTER TABLE certification.trainer_certifications DROP CONSTRAINT IF EXISTS fk_trainer_cert_program_id;
ALTER TABLE certification.trainer_certifications DROP CONSTRAINT IF EXISTS fk_trainer_cert_module_id;

-- 3. Pindahkan seluruh tabel kembali ke `public`
DO $$
DECLARE
  v_map TEXT[][] := ARRAY[
    ['system_meta', 'master'],
    ['companies', 'master'],
    ['placements', 'master'],
    ['departments', 'master'],
    ['job_positions', 'master'],
    ['job_levels', 'master'],
    ['department_job_levels', 'master'],
    ['training_names', 'master'],
    ['users', 'identity'],
    ['user_profile_images', 'identity'],
    ['user_sessions', 'identity'],
    ['revoked_tokens', 'identity'],
    ['email_verification_tokens', 'identity'],
    ['notifications', 'identity'],
    ['modules', 'curriculum'],
    ['module_weight_configs', 'curriculum'],
    ['module_materials', 'curriculum'],
    ['module_uploaded_files', 'curriculum'],
    ['module_uploaded_file_chunks', 'curriculum'],
    ['tiered_programs', 'curriculum'],
    ['personal_notes', 'curriculum'],
    ['module_training_histories', 'curriculum'],
    ['quiz_packages', 'assessment'],
    ['mc_questions', 'assessment'],
    ['essay_prompts', 'assessment'],
    ['case_tasks', 'assessment'],
    ['crossword_clues', 'assessment'],
    ['sop_games', 'assessment'],
    ['assessment_distributions', 'assessment'],
    ['assessment_submissions', 'assessment'],
    ['quiz_attempt_sessions', 'assessment'],
    ['schedules', 'training_ops'],
    ['enrollments', 'training_ops'],
    ['learning_assignments', 'training_ops'],
    ['material_progress_logs', 'training_ops'],
    ['virtual_rooms', 'meeting'],
    ['virtual_room_participants', 'meeting'],
    ['virtual_room_messages', 'meeting'],
    ['virtual_room_events', 'meeting'],
    ['library_items', 'library'],
    ['kb_documents', 'ai_assistant'],
    ['kb_chunks', 'ai_assistant'],
    ['chat_sessions', 'ai_assistant'],
    ['chat_messages', 'ai_assistant'],
    ['user_personal_tasks', 'ai_assistant'],
    ['trainer_certifications', 'certification'],
    ['trainer_certificate_images', 'certification'],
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
      WHERE schemaname = v_schema AND tablename = v_tbl
    ) AND NOT EXISTS (
      SELECT 1 FROM pg_tables
      WHERE schemaname = 'public' AND tablename = v_tbl
    ) THEN
      EXECUTE format('ALTER TABLE %I.%I SET SCHEMA public', v_schema, v_tbl);
    END IF;
  END LOOP;
END $$;

-- 4. Kembalikan Trigger, View & RPC ke schema `public`
CREATE OR REPLACE FUNCTION public.fn_sync_job_position_department()
RETURNS TRIGGER AS $$
DECLARE
  v_dept_id BIGINT;
  v_clean_dept TEXT;
BEGIN
  v_clean_dept := TRIM(COALESCE(NEW.department, ''));
  IF v_clean_dept <> '' THEN
    SELECT id INTO v_dept_id FROM public.departments WHERE LOWER(TRIM(department_name)) = LOWER(v_clean_dept) LIMIT 1;
    IF v_dept_id IS NULL THEN
      INSERT INTO public.departments (department_name, is_active)
      VALUES (v_clean_dept, 1)
      ON CONFLICT (department_name) DO NOTHING;
      SELECT id INTO v_dept_id FROM public.departments WHERE LOWER(TRIM(department_name)) = LOWER(v_clean_dept) LIMIT 1;
    END IF;
    NEW.department_id := v_dept_id;
  ELSE
    NEW.department_id := NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_sync_job_position_department
BEFORE INSERT OR UPDATE OF department ON public.job_positions
FOR EACH ROW EXECUTE FUNCTION public.fn_sync_job_position_department();

DROP FUNCTION IF EXISTS master.fn_sync_job_position_department();

CREATE OR REPLACE FUNCTION public.fn_sync_library_department()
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
    SELECT id INTO v_dept_id FROM public.departments WHERE LOWER(TRIM(department_name)) = LOWER(v_clean_div) LIMIT 1;
    IF v_dept_id IS NULL THEN
      INSERT INTO public.departments (department_name, is_active)
      VALUES (v_clean_div, 1)
      ON CONFLICT (department_name) DO NOTHING;
      SELECT id INTO v_dept_id FROM public.departments WHERE LOWER(TRIM(department_name)) = LOWER(v_clean_div) LIMIT 1;
    END IF;
    NEW.department_id := v_dept_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_sync_library_department
BEFORE INSERT OR UPDATE OF division ON public.library_items
FOR EACH ROW EXECUTE FUNCTION public.fn_sync_library_department();

DROP FUNCTION IF EXISTS library.fn_sync_library_department();

CREATE OR REPLACE VIEW public.v_pustaka_kerja_departemen AS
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
FROM public.library_items li
LEFT JOIN public.departments d ON d.id = li.department_id
LEFT JOIN public.job_levels jl_direct ON jl_direct.id = li.target_job_level_id
LEFT JOIN public.department_job_levels djl ON djl.department_id = d.id
LEFT JOIN public.job_levels jl ON jl.id = djl.job_level_id
GROUP BY li.id, d.id, d.department_name, jl_direct.id, jl_direct.level_name;

CREATE OR REPLACE FUNCTION public.fn_allocate_next_serial(p_meta_key VARCHAR, p_min_start BIGINT DEFAULT 1)
RETURNS BIGINT AS $$
DECLARE
  v_curr BIGINT;
  v_next BIGINT;
BEGIN
  INSERT INTO public.system_meta (meta_key, meta_value, updated_at)
  VALUES (p_meta_key, '0', to_char(NOW() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI:SS'))
  ON CONFLICT (meta_key) DO NOTHING;

  SELECT COALESCE(NULLIF(regexp_replace(meta_value, '[^0-9]', '', 'g'), '')::BIGINT, 0)
  INTO v_curr
  FROM public.system_meta
  WHERE meta_key = p_meta_key
  FOR UPDATE;

  v_next := GREATEST(v_curr + 1, p_min_start);

  UPDATE public.system_meta
  SET meta_value = v_next::TEXT,
      updated_at = to_char(NOW() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD"T"HH24:MI:SS')
  WHERE meta_key = p_meta_key;

  RETURN v_next;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP FUNCTION IF EXISTS certification.fn_allocate_next_serial(VARCHAR, BIGINT);

-- 5. Hapus schema kosong jika sudah bersih (tanpa CASCADE agar aman)
DROP SCHEMA IF EXISTS master;
DROP SCHEMA IF EXISTS identity;
DROP SCHEMA IF EXISTS curriculum;
DROP SCHEMA IF EXISTS assessment;
DROP SCHEMA IF EXISTS training_ops;
DROP SCHEMA IF EXISTS meeting;
DROP SCHEMA IF EXISTS library;
DROP SCHEMA IF EXISTS ai_assistant;
DROP SCHEMA IF EXISTS certification;
DROP SCHEMA IF EXISTS audit;

GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO postgres, service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO postgres, service_role;
GRANT ALL PRIVILEGES ON ALL ROUTINES IN SCHEMA public TO postgres, service_role;

DO $$
BEGIN
  ALTER ROLE authenticator SET pgrst.db_schemas = 'public, graphql_public';
EXCEPTION
  WHEN insufficient_privilege THEN NULL;
END $$;

NOTIFY pgrst, 'reload config';
NOTIFY pgrst, 'reload schema';

COMMIT;
