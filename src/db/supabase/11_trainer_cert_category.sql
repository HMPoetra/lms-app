-- ============================================================================
-- Migration 11: Tambah Fitur Kategori pada Sertifikat Pemateri
-- Kompatibel dengan Supabase Multi-Schema (`certification`) & fallback `public`
-- Aman dijalankan berulang (idempotent)
-- ============================================================================

BEGIN;

-- 1. Schema utama: certification.trainer_certifications
DO $$
BEGIN
  IF to_regclass('certification.trainer_certifications') IS NOT NULL THEN
    ALTER TABLE certification.trainer_certifications
      ADD COLUMN IF NOT EXISTS category VARCHAR(120) NOT NULL DEFAULT 'Umum';

    -- Isi ulang nilai category jika sebelumnya sudah tersimpan di activity_snapshot_json
    UPDATE certification.trainer_certifications
    SET category = COALESCE(
      NULLIF(BTRIM(activity_snapshot_json::jsonb -> 'templateMeta' ->> 'category'), ''),
      'Umum'
    )
    WHERE category IS NULL OR BTRIM(category) = '';

    CREATE INDEX IF NOT EXISTS idx_trainer_certs_category
      ON certification.trainer_certifications (category, issued_at DESC);
  END IF;
END $$;

-- 2. Fallback schema public (jika masih digunakan)
DO $$
BEGIN
  IF to_regclass('public.trainer_certifications') IS NOT NULL THEN
    ALTER TABLE public.trainer_certifications
      ADD COLUMN IF NOT EXISTS category VARCHAR(120) NOT NULL DEFAULT 'Umum';

    UPDATE public.trainer_certifications
    SET category = COALESCE(
      NULLIF(BTRIM(activity_snapshot_json::jsonb -> 'templateMeta' ->> 'category'), ''),
      'Umum'
    )
    WHERE category IS NULL OR BTRIM(category) = '';

    CREATE INDEX IF NOT EXISTS idx_public_trainer_certs_category
      ON public.trainer_certifications (category, issued_at DESC);
  END IF;
END $$;

COMMIT;

-- Verifikasi kolom & ringkasan kategori
SELECT category, COUNT(*) AS total
FROM certification.trainer_certifications
GROUP BY category
ORDER BY total DESC, category ASC;
