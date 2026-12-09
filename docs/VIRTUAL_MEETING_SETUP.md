# Virtual Meeting Room — Setup, Architecture & Testing Guide

Modul **Virtual Meeting Room** terintegrasi langsung dengan **MEGAVISION Training Center LMS** (Next.js 15 App Router + Supabase PostgreSQL + RBAC 4 Peran + LiveKit WebRTC SFU).

---

## 1. Arsitektur Sistem

- **Real-time Audio, Video & Screen Sharing**: WebRTC melalui **LiveKit SFU** (`livekit-client` + `livekit-server-sdk`).
  - Adaptive Streaming (`adaptiveStream: true`), Dynacast (`dynacast: true`), Simulcast Video & Screen Share, Echo Cancellation, Noise Suppression, Automatic Gain Control.
- **Reactions, Raise Hand & Host Signals**: LiveKit Data Packets (`RELIABLE`, topic `mv_meeting_signal`) + sinkronisasi & persistensi Supabase PostgreSQL.
- **Live Chat**: Disimpan ke tabel `virtual_room_messages` (Supabase) dengan sanitasi XSS & rate limiting, dipaginasi via cursor, dan disiarkan real-time ke seluruh peserta sehingga pesan tetap utuh saat refresh/reconnect.
- **Keamanan & Akses Link Publik**:
  - LiveKit Access Token (JWT) dibuat **eksklusif di backend** (`POST /api/meetings/[code]/token`) setelah validasi sesi (`lms_session` atau token tamu `lms_meeting_guest` untuk room `public`), visibilitas Public/Private, lock room, kapasitas maksimum, password room (diverifikasi dengan `scrypt`, tidak pernah disimpan plaintext), dan Waiting Room.
  - `LIVEKIT_API_KEY` dan `LIVEKIT_API_SECRET` hanya dibaca di server dan tidak pernah diekspos ke client atau disimpan di database.
  - Seluruh aksi Host/Moderator (`mute`, `mute-all`, `remove`, `lock`, `admit/reject`, `toggle_screen_share`, `transfer_host`, `end`) divalidasi ulang di backend dan diteruskan langsung ke LiveKit `RoomServiceClient`.

---

## 2. Konfigurasi Environment Variables

Tambahkan 3 variabel berikut ke `.env.local` (lihat juga `.env.example`):

```env
LIVEKIT_URL=wss://your-project.livekit.cloud
LIVEKIT_API_KEY=APIxxxxxxxxxxxx
LIVEKIT_API_SECRET=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

### Opsi A — LiveKit Cloud (Tercepat untuk Production & Multi-Perangkat)
1. Buat project gratis di [https://cloud.livekit.io](https://cloud.livekit.io).
2. Buka **Settings → Keys**, buat API Key baru.
3. Salin `WebSocket URL`, `API Key`, dan `API Secret` ke `.env.local`.
4. Restart server Next.js (`npm run dev` atau `npm run start`).

### Opsi B — Self-Hosted LiveKit Lokal (Docker)
1. Jalankan:
   ```bash
   docker compose -f docker-compose.livekit.yml up -d
   ```
2. Isi `.env.local` dengan:
   ```env
   LIVEKIT_URL=ws://localhost:7880
   LIVEKIT_API_KEY=devkey
   LIVEKIT_API_SECRET=secret
   ```
   *(Khusus pengujian lokal saja — jangan gunakan kredensial `--dev` di production.)*
3. Catatan HTTPS di jaringan LAN/Smartphone: browser mensyaratkan **HTTPS** (atau `localhost`) agar `getUserMedia` (kamera/mikrofon) dan `getDisplayMedia` (screen share) dapat bekerja pada perangkat non-localhost.

---

## 3. Skema Database & Migrasi

Tabel Supabase disediakan di `src/db/supabase/01_schema_supabase.sql` dan terkoneksi melalui konfigurasi `.env.local`:

- `virtual_rooms`
- `virtual_room_participants`
- `virtual_room_messages`
- `virtual_room_events`

---

## 4. Ringkasan Endpoint Backend

| Method | Endpoint | Fungsi |
| :--- | :--- | :--- |
| `GET` | `/api/meetings` | Daftar ruangan yang dapat diakses user + status kesiapan LiveKit |
| `POST` | `/api/meetings` | Membuat ruang virtual baru (Kepala Admin / Admin / Trainer) |
| `GET` | `/api/meetings/[code]` | Detail ruang, status, peserta aktif & waiting room |
| `PATCH` | `/api/meetings/[code]` | Update pengaturan ruang (Lock/Unlock, Waiting Room, Screen Share policy) |
| `POST` | `/api/meetings/[code]/token` | Validasi akses + Waiting Room gate + terbitkan JWT LiveKit |
| `POST` | `/api/meetings/[code]/leave` | Tandai peserta keluar & catat system message |
| `POST` | `/api/meetings/[code]/end` | Akhiri meeting untuk semua peserta + hapus room LiveKit |
| `GET` | `/api/meetings/[code]/participants` | Daftar peserta aktif & antrean Waiting Room |
| `POST` | `/api/meetings/[code]/participants/[userId]` | Aksi peserta & moderasi (`admit`, `reject`, `mute`, `remove`, `toggle_screen_share`, `promote_moderator`, `demote_moderator`, `transfer_host`, `raise_hand`, `lower_hand`) |
| `POST` | `/api/meetings/[code]/mute-all` | Membisukan semua peserta aktif via LiveKit server API |
| `GET` / `POST` | `/api/meetings/[code]/messages` | Riwayat chat terpaginasi & kirim pesan (sanitasi XSS + rate limit) |
| `POST` | `/api/meetings/[code]/events` | Catat event screen sharing & reaksi dengan rate limit |

---

## 5. Daftar Uji Validasi (15 Skenario Multi-Browser)

Jalankan aplikasi (`npm run dev` atau `npm run build && npm run start`) dengan `LIVEKIT_*` terkonfigurasi, lalu buka **2 browser berbeda** (misal Chrome Normal & Chrome Incognito / Edge / Smartphone) login dengan 2 akun berbeda (misal User A = Trainer/Admin, User B = Trainee):

1. **Create Room**: User A membuka `/meetings/create`, buat room baru, salin Meeting Link.
2. **Join via Link**: User B membuka Meeting Link → masuk Pre-Join Lobby `/meetings/[code]`, uji kamera/mikrofon/speaker, klik **Gabung Meeting**.
3. **Real-time Voice**: User A & B mengaktifkan mikrofon, verifikasi suara terdengar dua arah & active speaker ring menyala.
4. **Real-time Video**: User A & B mengaktifkan kamera, verifikasi tampilan grid otomatis menyesuaikan dan label nama tampil.
5. **Toggle Camera Independently**: User A mematikan kamera → avatar placeholder tampil sementara audio tetap aktif.
6. **Toggle Mic Independently**: User B mematikan mikrofon → ikon muted merah tampil sementara video tetap aktif.
7. **Start Screen Share**: User A mengklik **Share Screen** (layar penuh / jendela / tab + audio opsional).
8. **View Screen Share**: User B melihat layar User A sebagai konten utama + filmstrip kamera + indikator presenter; uji pula tombol **Stop sharing** dari kontrol native browser.
9. **Emoji Reaction & Raise Hand**: User B mengirim reaksi (👍/❤️/🎉) dan mengklik **Angkat Tangan** → animasi tampil di atas video User B, status antrean muncul di panel Participants User A.
10. **Live Chat Persistence**: User A & B saling mengirim pesan → tampil instan, refresh halaman User B, pastikan riwayat pesan tetap ada dari database.
11. **Participant List**: Verifikasi kedua peserta melihat status Mic/Cam/ScreenShare/Role/Connection Quality dan dapat mencari serta Pin peserta.
12. **Remove Participant**: Host (User A) mengeluarkan User B dari panel Participants → User B otomatis terputus dan mendapat notifikasi.
13. **Leave Without Ending**: Peserta meninggalkan ruangan → peserta lain tetap terhubung, muncul pesan sistem di chat, lampu kamera/mikrofon perangkat mati.
14. **End Meeting For Everyone**: Host (User A) memilih **Akhiri Meeting untuk Semua** → seluruh peserta terputus dan status ruangan berubah menjadi `Ended`.
15. **Auto-Reconnect**: Putuskan internet/Wi-Fi sementara (atau gunakan DevTools Network Offline → Online) pada salah satu browser → banner `Menghubungkan ulang...` tampil lalu sesi pulih otomatis tanpa mengulang proses join.
