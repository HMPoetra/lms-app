-- =============================================================================
-- Migration 10: Trainer Certificate QR ON/OFF Toggle & Bulk Issuance Support
-- Target Database: PostgreSQL / Supabase (multi-schema + public fallback compat)
-- Safe & Idempotent: Dapat dijalankan ulang tanpa menghilangkan data sertifikat
-- =============================================================================

-- 1. Tambahkan kolom show_qr_code (1 = QR ON / ditampilkan, 0 = QR OFF / disembunyikan)
--    pada schema utama certification.trainer_certifications
DO $$
BEGIN
  IF to_regclass('certification.trainer_certifications') IS NOT NULL THEN
    ALTER TABLE certification.trainer_certifications
      ADD COLUMN IF NOT EXISTS show_qr_code SMALLINT NOT NULL DEFAULT 1;
  END IF;
END $$;

-- 2. Sinkronkan juga pada schema public apabila instalasi memakai single-schema
DO $$
BEGIN
  IF to_regclass('public.trainer_certifications') IS NOT NULL THEN
    ALTER TABLE public.trainer_certifications
      ADD COLUMN IF NOT EXISTS show_qr_code SMALLINT NOT NULL DEFAULT 1;
  END IF;
END $$;

-- 3. Pastikan fungsi alokasi nomor seri atomik (mulai 064/SER-TCD/11/2026, dst.)
--    tersedia untuk penerbitan tunggal maupun mode bulk berurutan (#1 = next, #2 = next+1, dst.)
CREATE OR REPLACE FUNCTION certification.fn_allocate_next_serial(
  p_meta_key VARCHAR,
  p_min_start BIGINT DEFAULT 1
)
RETURNS BIGINT AS $$
DECLARE
  v_curr BIGINT;
  v_next BIGINT;
BEGIN
  IF to_regclass('master.system_meta') IS NULL THEN
    RETURN p_min_start;
  END IF;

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
$$ LANGUAGE plpgsql;

-- Catatan Verifikasi (opsional):
-- SELECT column_name, data_type, column_default
-- FROM information_schema.columns
-- WHERE table_name = 'trainer_certifications' AND column_name = 'show_qr_code';
