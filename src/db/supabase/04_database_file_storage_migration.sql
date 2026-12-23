-- ============================================================================
-- MEGAVISION Training Center LMS — Database File Storage Migration (Phase 5)
-- 100% Idempotent PostgreSQL 15+ Migration for Supabase
-- Purpose:
--   Menggantikan penyimpanan file disk lokal (`data/uploads/`) menjadi
--   penyimpanan penuh di PostgreSQL (`module_uploaded_files` & chunks)
--   agar seluruh file materi (PDF, DOCX/DOC, PPTX, Audio/VN, Gambar, dll.)
--   persisten, aman, terenkripsi at-rest oleh database, dan kompatibel
--   dengan deployment serverless (Vercel / Netlify) tanpa local disk.
-- ============================================================================

-- 1. Metadata & Binary Storage File Upload Modul / Materi / Tugas / Pustaka
CREATE TABLE IF NOT EXISTS module_uploaded_files (
  id VARCHAR(80) PRIMARY KEY,
  stored_name VARCHAR(255) NOT NULL UNIQUE,
  original_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  file_ext VARCHAR(24) NOT NULL DEFAULT '',
  file_kind VARCHAR(24) NOT NULL CHECK (
    file_kind IN ('pdf', 'word', 'pptx', 'text', 'audio', 'image', 'other')
  ),
  file_size_bytes BIGINT NOT NULL DEFAULT 0,
  sha256_hash VARCHAR(64) NOT NULL DEFAULT '',
  file_data BYTEA,
  is_chunked SMALLINT NOT NULL DEFAULT 0,
  chunk_count INTEGER NOT NULL DEFAULT 0,
  module_id BIGINT REFERENCES modules(id) ON DELETE SET NULL,
  material_id BIGINT REFERENCES module_materials(id) ON DELETE SET NULL,
  purpose VARCHAR(48) NOT NULL DEFAULT 'module_material',
  uploaded_by VARCHAR(64) REFERENCES users(id) ON DELETE SET NULL,
  created_at VARCHAR(40) NOT NULL,
  updated_at VARCHAR(40) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mod_uploaded_files_name
  ON module_uploaded_files (stored_name);
CREATE INDEX IF NOT EXISTS idx_mod_uploaded_files_mod
  ON module_uploaded_files (module_id, material_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mod_uploaded_files_uploader
  ON module_uploaded_files (uploaded_by, created_at DESC);

-- 2. Chunk Binary Storage untuk File Berukuran > 1.5 MB (hingga batas 20 MB)
-- Menghindari limit ukuran single JSON request pada PostgREST / serverless API.
CREATE TABLE IF NOT EXISTS module_uploaded_file_chunks (
  id VARCHAR(100) PRIMARY KEY,
  file_id VARCHAR(80) NOT NULL REFERENCES module_uploaded_files(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL CHECK (chunk_index >= 0),
  chunk_size_bytes INTEGER NOT NULL DEFAULT 0,
  chunk_data BYTEA NOT NULL,
  UNIQUE (file_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_mod_uploaded_file_chunks_fid
  ON module_uploaded_file_chunks (file_id, chunk_index ASC);

-- 3. Relasi Langsung Materi Silabus ke File Tersimpan di Database
ALTER TABLE module_materials
  ADD COLUMN IF NOT EXISTS uploaded_file_id VARCHAR(80);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_module_materials_uploaded_file'
  ) THEN
    ALTER TABLE module_materials
      ADD CONSTRAINT fk_module_materials_uploaded_file
      FOREIGN KEY (uploaded_file_id) REFERENCES module_uploaded_files(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_module_materials_uploaded_file
  ON module_materials (uploaded_file_id);

-- 4. Permissions Supabase API service_role & postgres
GRANT USAGE ON SCHEMA public TO postgres, service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO postgres, service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO postgres, service_role;
GRANT ALL PRIVILEGES ON ALL ROUTINES IN SCHEMA public TO postgres, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO postgres, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON ROUTINES TO postgres, service_role;
