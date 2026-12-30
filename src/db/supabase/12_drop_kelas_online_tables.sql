-- ============================================================================
-- 12_drop_kelas_online_tables.sql (OPSIONAL — Hapus Tabel Kelas Online / Local)
-- ============================================================================
-- PERINGATAN:
-- Script ini bersifat DESTRUKTIF dan menghapus seluruh data ruang, peserta,
-- riwayat pesan, dan event log Kelas Online / Kelas Online Local.
-- Lakukan BACKUP database Supabase terlebih dahulu sebelum menjalankan!
-- Setelah menjalankan, hapus juga `meeting` dari daftar Exposed Schemas di
-- Supabase Dashboard -> Settings -> API.
-- ============================================================================

BEGIN;

-- 1. Hapus tabel di schema `meeting` (multi-schema layout)
DROP TABLE IF EXISTS meeting.virtual_room_events;
DROP TABLE IF EXISTS meeting.virtual_room_messages;
DROP TABLE IF EXISTS meeting.virtual_room_participants;
DROP TABLE IF EXISTS meeting.virtual_rooms;
DROP SCHEMA IF EXISTS meeting;

-- 2. Hapus tabel legacy di schema `public` (jika masih ada)
DROP TABLE IF EXISTS public.virtual_room_events;
DROP TABLE IF EXISTS public.virtual_room_messages;
DROP TABLE IF EXISTS public.virtual_room_participants;
DROP TABLE IF EXISTS public.virtual_rooms;

COMMIT;

-- OPSIONAL (tidak dijalankan otomatis): hapus kolom lama yang kini tidak dipakai aplikasi
-- ALTER TABLE curriculum.module_materials DROP COLUMN IF EXISTS zoom_meeting_title;
-- ALTER TABLE curriculum.module_training_histories DROP COLUMN IF EXISTS meeting_items_json;
