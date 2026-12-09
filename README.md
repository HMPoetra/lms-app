# MEGAVISION Training Center 2026 — Learning Management System (LMS)

Aplikasi web **Learning Management System (LMS) & Pelatihan Operasional Telekomunikasi** terpadu untuk mengelola modul pelatihan, jadwal, peserta, evaluasi interaktif, sertifikasi, dan ruang pertemuan virtual dalam satu platform.

---

## Ringkasan Fitur

- **Dashboard & Analitik**: ringkasan KPI, filter global, grafik interaktif, serta antrean verifikasi dan persetujuan.
- **Manajemen Pelatihan**: modul, sub-materi, silabus, prasyarat materi, jadwal, dan batch pelatihan dengan kalkulasi durasi otomatis.
- **Evaluasi Interaktif**: lima jenis arena evaluasi (pilihan ganda, esai, tugas, teka-teki silang, dan games) dengan pembobotan dinamis serta kalkulasi nilai otomatis.
- **Kontrol Live Quiz**: Trainer dapat memantau peserta secara real-time, mengeluarkan peserta yang sedang mengerjakan, dan menghapus data pengerjaan peserta bila diperlukan.
- **Portal Peserta**: pembelajaran mandiri, transkrip nilai, raport, dan e-sertifikat kelulusan.
- **Ruang Pertemuan Virtual**: audio, video, berbagi layar, chat, reaksi, dan moderasi peserta berbasis WebRTC.
- **Manajemen Data & Audit**: pengelolaan akun, master data, serta jejak audit aktivitas sistem.

---

## Peran Pengguna

1. **Kepala Admin** — akses penuh, verifikasi, dan persetujuan.
2. **Admin Operasional** — pengelolaan data peserta, jadwal, laporan, dan master data.
3. **Trainer / Instruktur** — pengelolaan modul, evaluasi, penilaian, dan pengawasan sesi live.
4. **Trainee / Peserta** — pembelajaran, pengerjaan evaluasi, dan akses hasil belajar.

Hak akses setiap peran dibatasi dan diverifikasi di sisi server pada setiap permintaan.

---

## Teknologi

- Next.js 15 (App Router) + React 19 + TypeScript
- Tailwind CSS
- Database PostgreSQL
- WebRTC untuk pertemuan virtual
- Arsitektur server-authoritative: seluruh perubahan data penting divalidasi dan diproses di server

---

## Menjalankan Aplikasi

### Prasyarat

- Node.js versi LTS
- Database PostgreSQL yang sudah dikonfigurasi
- Kredensial layanan pendukung (jika menggunakan fitur pertemuan virtual)

### Langkah

```bash
npm install
npm run dev
```

Buka `http://localhost:3000` di browser.

> **Penting:** konfigurasi lingkungan (koneksi database, kunci layanan, dan kredensial lainnya) **tidak disertakan** di repositori ini. Hubungi pemilik/pengelola repositori untuk memperoleh konfigurasi yang sesuai. Jangan pernah mengunggah berkas environment atau kredensial ke Git.

### Build Produksi

```bash
npm run build
npm run start
```

---

## Keamanan & Privasi

- Kredensial dan konfigurasi sensitif hanya disimpan di lingkungan server dan tidak dimasukkan ke repositori.
- Setiap aksi pengguna diverifikasi ulang di server berdasarkan sesi dan hak akses.
- Input pengguna disanitasi dan permintaan dibatasi untuk mencegah penyalahgunaan.
- Data peserta, nilai, dan hasil evaluasi hanya dapat diakses oleh pihak yang berwenang.
- Untuk pelaporan celah keamanan, hubungi pengelola repositori secara privat — jangan membuat isu publik yang memuat detail teknis.

---

## Lisensi & Kepemilikan

Proyek ini merupakan properti internal MEGAVISION Training Center. Penggunaan, penyalinan, atau distribusi di luar izin tertulis tidak diperkenankan.
