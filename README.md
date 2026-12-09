# MEGAVISION Training Center 2026 — Learning Management System (LMS)

Aplikasi web **Learning Management System (LMS) & Pelatihan Operasional Telekomunikasi** terpadu dengan arsitektur **Supabase PostgreSQL (`.env.local`) + Server-Authoritative Actions**, **Role-Based Access Control (RBAC 4 Aktor)**, **Dynamic Quiz Weighting Engine**, **5 Arena Evaluasi Interaktif** (`Pilihan Ganda`, `Esay`, `Tugas`, `Teka Teki Silang`, `Games`), **Akses Kuis/Games/TTS via Kode Unik & QR Barcode tanpa login**, dan **Virtual Meeting Room (LiveKit WebRTC SFU)** dengan akses tamu via link.

---

## Cara Menjalankan Aplikasi

```bash
npm install
npm run dev
```

Buka browser di `http://localhost:3000`, login melalui `/login` menggunakan akun pengguna yang terdaftar di Supabase (`users`), akses Virtual Meeting lewat link `/meetings/[code]`, atau kerjakan Quiz/Games/TTS tanpa login melalui `/quiz/play` (Kode Unik / Link Share / Scan QR).

Seluruh perubahan data operasional (modul, materi, bahan ajar pustaka, jadwal, peserta, bank soal, skor evaluasi, histori pelatihan, virtual meeting, dan master data) tersimpan langsung di database Supabase yang dikonfigurasi pada `.env.local`.

---

## Aktor & Hak Akses (RBAC 4 Role)

1. **`kepala_admin` (Kepala Admin)**: Akses penuh ke semua menu, verifikasi/approval modul & Weekly Report TC, serta Preview Trainee di Portal Trainee.
2. **`admin` (Admin Operasional)**: Pengelolaan Data Peserta (`/users-data`), Jadwal Pelatihan (`/schedule`), Laporan & Weekly TC (`/reports`), serta Master Select Box, Akun, & Log Audit (`/settings`).
3. **`trainer` (Trainer / Instruktur)**: CRUD Modul & Sub-Materi (`/modules`, `/modules/[id]`), Pengaturan Bobot & Builder 5 Kategori Quiz (`/quiz`), Jadwal (`/schedule`), Laporan TC (`/reports`), serta Penilaian & Audit Proctoring (`/users-data`).
4. **`trainee` (Trainee / Peserta)**: Portal Pembelajaran (`/trainee-portal`) untuk belajar materi, mengerjakan 5 jenis quiz/evaluasi secara langsung (termasuk anti-cheat deteksi pindah tab pada Pilihan Ganda), melihat transkrip nilai real-time, serta mencetak Raport dan E-Sertifikat kelulusan.

---

## Struktur Halaman & Alur Kerja Utama

1. **Dashboard & Analitik Global (`/dashboard`)**:
   - 4 KPI Cards, Global Filter Bar (Tahun, Company, Placement, Metode), dan 4 Grafik Interaktif Recharts.
   - Antrean Verifikasi & Approval Instan Kepala Admin (Modul Baru & Weekly Report TC).
2. **Training Schedule & Kalender 2026 (`/schedule`)**:
   - Kalender Visual 2026 & Tabel Batch dengan **Kalkulator Konversi Durasi Otomatis** (`1 Hour = 1 Jam`, `1 Day = 8 Jam`, `1 Month = 160 Jam`).
3. **Modul, Materi & Silabus (`/modules` & `/modules/[id]`)**:
   - CRUD Modul & Sub-Materi Dinamis (`PDF`, `Video`, `Slide`, `Praktik`, `Quiz`, `Exam`) beserta aturan prasyarat/penguncian materi (*Prerequisite Gating*) yang ditegakkan langsung di Portal Trainee.
   - Modul baru non-`kepala_admin` berstatus `Draft` / `Pending Verification`; hanya modul `Approved` yang muncul di Select Box Data Peserta.
4. **Quiz, Gamifikasi & Bobot Dinamis (`/quiz`, `/quiz/create`, `/quiz/[id]`)**:
   - **Dynamic Weighting Engine**: Pembobotan 5 kategori evaluasi (`Pilihan Ganda`, `Esay`, `Tugas`, `Teka Teki Silang`, `Games`) dengan validasi total `100%` dan kalkulasi ulang otomatis ke nilai akhir seluruh peserta.
   - Paket Quiz dapat dikaitkan ke satu atau beberapa modul, dikelola soalnya, maupun disimulasikan dari arena quiz.
5. **Data Peserta / Matriks 15 Kolom (`/users-data`)**:
   - Matriks peserta terpadu, input/simulasi transkrip nilai 5 komponen, cetak Raport & E-Sertifikat resmi berdasarkan ID enrollment, serta modal **Audit Proctoring**.
6. **Report & Weekly Report TC (`/reports`)**:
   - Rekapitulasi laporan otomatis dari Data Peserta maupun input manual Weekly Report TC, Export CSV, dan verifikasi Kepala Admin.
7. **Portal Pembelajaran Trainee & Halaman Cetak (`/trainee-portal`, `/print/raport`, `/print/certificate`)**:
   - Tab Ringkasan, Materi & Silabus (penandaan selesai + catatan pribadi), Evaluasi & Quiz (runner interaktif 5 kategori + proctoring fokus tab), serta Transkrip & E-Sertifikat (terbuka jika `Status = Completed` dan `Lulus KKM`).
8. **Konfigurasi Master Data & Audit (`/settings`)**:
   - CRUD Master Data Select Box (`Job Position`, `Job Level`, `Placement`, `Company`, `Training Name`), manajemen akun pengguna, dan Log Audit Sistem.
