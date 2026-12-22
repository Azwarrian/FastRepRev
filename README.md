# FastRep — Pelaporan Fasilitas Rusak

Project RPL 8D. Aplikasi untuk melaporkan fasilitas kampus yang rusak, memantau penanganannya oleh admin sarpras, dan mengonfirmasi hasil perbaikan.

**Stack (v2):** HTML + CSS + JavaScript murni (frontend) · Node.js serverless (backend, `api/`) · Supabase PostgreSQL + Supabase Storage · deploy di Vercel.

> Versi 1 (Django + SQLite) sudah dihapus. Data lamanya (akun `admin`, akun `Azury`, laporan `FR-0001` beserta fotonya) ikut dipindahkan. Caranya ada di bagian [Migrasi data lama](#migrasi-data-lama).

---

## Struktur folder

```
public/                 Frontend statis (disajikan Vercel apa adanya)
  index.html            Kerangka SPA (router berbasis hash)
  css/app.css           Sistem desain: 1 warna utama, 1 aksen, IBM Plex
  js/app.js             Sesi, router, navigasi (sidebar di desktop, tab bawah di mobile)
  js/api.js             Klien REST + unggah langsung ke Supabase Storage
  js/ui.js              Template aman (escape otomatis), format, badge, ikon, toast, dialog
  js/components.js      Baris laporan, grup voting, banner renovasi
  js/media-picker.js    Pemilih foto/video: validasi, pratinjau, progres unggah
  js/views/*.js         Halaman: auth, home, report-form, my-reports, detail, account,
                        admin-queue, admin-stats, admin-renovations, admin-locations, admin-automation, admin-users, admin-officers
api/index.js            Satu fungsi serverless yang menangani seluruh /api/*
lib/                    Kode backend (tidak menjadi endpoint publik)
  supabase.js           Klien service-role + pemetaan error Postgres
  auth.js, password.js  Token HMAC (JWT HS256), scrypt, dan hash lama Django/SHA-256
  media.js              Signed upload URL, verifikasi file (pemilik, MIME, ukuran)
  validate.js, http.js  Validasi input & utilitas HTTP
  routes/*.js           auth, meta, reports, interactions, admin
supabase/
  schema.sql            Tabel, view, fungsi transaksi, fungsi statistik, RLS
  storage.sql           Bucket `fastrep-media` + batas tipe & ukuran
  seed.sql              Master lokasi, akun, data lama, data contoh 2025–2026
  reset.sql             Hapus semua objek FastRep (untuk instal ulang dari nol)
  legacy/FR-0001.jpg    Foto laporan lama, diunggah oleh skrip impor
scripts/
  dev-server.mjs        Server lokal (public/ + /api) — `npm run dev`
  generate-seed.mjs     Pembuat seed.sql
  import-legacy-media.mjs  Unggah foto FR-0001 ke Storage
  check-syntax.mjs      `npm run check`
vercel.json             Rewrite /api/* -> api/index.js, outputDirectory public
.env.example            Contoh environment variables
```

---

## Skema database (ringkas)

| Tabel | Isi |
|---|---|
| `app_users` | Akun (`user` / `admin`). Password memakai scrypt; hash lama Django tetap bisa dipakai login lalu otomatis diperbarui. |
| `categories` | Kategori barang (Listrik, AC, Furnitur, Elektronik, Sanitasi, Bangunan, Lift & mekanikal, Lainnya). |
| `buildings` → `floors` → `rooms` → `assets` | Lokasi bertingkat: Gedung/Area → Lantai → Ruangan/Titik → Barang/Fasilitas. |
| `reports` | Laporan: nomor tiket `FR-0001`, pelapor, `is_anonymous`, lokasi, barang (dari master atau diketik manual), urgensi, status, `reopen_count`. Trigger menjaga gedung/lantai tetap konsisten dengan ruangan. |
| `report_media` | URL foto/video di Supabase Storage. `purpose`: `laporan` (bukti awal), `perbaikan` (bukti selesai dari admin), `laporan_ulang`. |
| `handlings` | Penanganan admin: `BELI_BARU` / `SERVIS`, durasi servis (`1-2_hari`, `3-7_hari`, `1-2_minggu`, `2-4_minggu`, `custom` + jumlah hari), tanggal mulai, estimasi selesai, **estimasi biaya & vendor (opsional)**. Hanya boleh ada satu penanganan aktif per laporan. |
| `followups` | Tindakan pelapor: `konfirmasi` atau `laporkan_ulang` (dengan catatan + bukti). |
| `status_history` | Riwayat status beserta pelakunya. |
| `comments` | Komentar antar-pengguna. |
| `votes` | Primary key `(report_id, user_id)`: satu suara per pengguna per laporan, dengan opsi `segera`, `cukup`, atau `baru`. |
| `renovations` | Info/pengumuman renovasi untuk banner Beranda (tingkat `info`/`penting`, periode, aktif/nonaktif). |
| `v_reports` (view) | Ringkasan laporan beserta lokasi, jumlah vote per opsi, jumlah komentar, thumbnail, dan penanganan terakhir. |

**Alur status:** `menunggu` → `diproses` (admin menyimpan penanganan) → `perlu_konfirmasi` (admin menandai selesai dan wajib mengunggah bukti) → `selesai` (pelapor mengonfirmasi). Dari `perlu_konfirmasi` atau `selesai`, laporan bisa masuk ke `dibuka_ulang` (laporan kembali), lalu admin membuat penanganan baru.

Perubahan yang menyentuh beberapa tabel sekaligus dijalankan atomik lewat fungsi Postgres: `fr_create_report`, `fr_save_handling`, `fr_complete_report`, `fr_followup`. Statistik dihitung oleh `fr_stats(tahun)`.

**Keamanan:** RLS aktif di semua tabel tanpa policy, jadi kunci anon/authenticated tidak bisa membaca atau menulis apa pun. Semua akses lewat backend dengan `SUPABASE_SERVICE_ROLE_KEY`. Fungsi dan view juga dicabut dari `anon`/`authenticated`.

---

## Endpoint API

Semua endpoint (kecuali `health`, `auth/login`, dan `auth/register`) butuh header `Authorization: Bearer <token>`.

| Method | Endpoint | Keterangan | Akses |
|---|---|---|---|
| GET | `/api/health` | Cek status | Publik |
| POST | `/api/auth/register` | `{username, full_name, password}` → `{token, user}` | Publik |
| POST | `/api/auth/login` | `{username, password}` → `{token, user}` | Publik |
| GET | `/api/auth/me` | Profil sesi | Login |
| POST | `/api/auth/password` | `{current_password, new_password}` → `{token, user}` (token lama tidak berlaku lagi) | Login |
| PUT | `/api/auth/avatar` | `{path}` hasil unggahan `purpose: "avatar"` (1 gambar, maks. 2 MB) → `{user}`; foto lama dihapus | Login |
| DELETE | `/api/auth/avatar` | Hapus foto profil → `{user}` | Login |
| GET | `/api/home` | Ringkasan Beranda: `stats {total, aktif, konfirmasi, selesai, mine_to_confirm, avg_resolve_days}` + `renovations` aktif | Login |
| GET | `/api/me/badges` | Lencana menu `{saya, antrian}` (hanya hitungan) | Login |
| GET | `/api/meta` | Kategori, pohon lokasi, opsi voting, durasi servis, aturan media | Login |
| GET | `/api/renovations` | Banner renovasi yang aktif (untuk Beranda) | Login |
| POST | `/api/uploads` | `{purpose, files:[{name,type,size}]}` → signed upload URL per file | Login (`perbaikan`: admin) |
| GET | `/api/reports?scope=feed\|mine\|queue&status=&q=&building_id=&category_id=&urgency=&sort=&page=` | Daftar laporan (tiap item memuat `media_count`, `video_count`, `thumb_url`). Halaman 1 Beranda juga mengembalikan `facets: {total, aktif, konfirmasi, selesai}`, yaitu jumlah per status untuk filter lain yang sama. `sort`: `terbaru`, `terlama`, `dukungan`, `diskusi`, `urgensi` | Login (`queue`: admin) |
| POST | `/api/reports` | Buat laporan (`room_id`, `asset_id` atau `item_name`+`category_id`, `damaged_on`, `urgency`, `description`, `is_anonymous`, `media:[{path}]`) | Login |
| GET | `/api/reports/:code` | Detail lengkap + izin tindakan (`can`), `item_history` (riwayat kerusakan barang yang sama), `auto_close` (tenggat konfirmasi) | Login |
| GET | `/api/reports-similar?room_id=&asset_id=\|item_name=` | Laporan aktif untuk barang yang sama (`mine`, `others`), dipakai peringatan laporan ganda di formulir | Login |
| POST | `/api/reports/:code/support` | Dukung laporan orang lain: suara "segera" + ikuti | Login |
| PUT/DELETE | `/api/reports/:code/follow` | Ikuti / berhenti mengikuti (tab *Diikuti* di Laporan Saya, `scope=following`) | Login |
| PATCH | `/api/reports/:code` | Koreksi data: lokasi/barang, kategori, deskripsi, urgensi, tanggal rusak, anonim (khusus pelapor). Pelapor saat `menunggu`, admin kapan saja; tercatat di riwayat status | Pelapor/Admin |
| DELETE | `/api/reports/:code` | Hapus (pelapor saat `menunggu`, atau admin) | Pelapor/Admin |
| POST | `/api/reports/:code/comments` | `{body}` | Login |
| DELETE | `/api/comments/:id` | Hapus komentar | Penulis/Admin |
| PUT | `/api/reports/:code/vote` | `{option: 'segera'\|'cukup'\|'baru'\|null}` (`null` = batal) | Login, bukan pelapor |
| POST | `/api/reports/:code/followup` | `{action:'konfirmasi'\|'laporkan_ulang', note, media}` | Pelapor (konfirmasi); pelapor/pengguna (laporan ulang) |
| PUT | `/api/reports/:code/handling` | `{method, service_duration, service_days, started_on, estimated_done_on, estimated_cost, vendor, note}` | Admin |
| POST | `/api/reports/:code/complete` | `{note, media:[{path}]}`, minimal 1 bukti | Admin |
| POST | `/api/reports/:code/reject` | `{reason}` tolak laporan (min. 5 karakter); alasan tampil ke pelapor, voting & penanganan ditutup | Admin |
| POST | `/api/reports/:code/unreject` | Batalkan penolakan → status `menunggu` | Admin |
| POST | `/api/reports/:code/merge` | `{into, note?}` gabungkan laporan ganda ke laporan utama (ruangan sama) → status `digabung` | Admin |
| POST | `/api/reports/:code/unmerge` | Pisahkan lagi, status kembali seperti sebelum digabung | Admin |
| GET/POST | `/api/admin/officers` | Daftar / tambah petugas (`full_name`, `phone`, `building_id`, `floor_ids[]`, `note`, `is_active`) | Admin |
| PATCH/DELETE | `/api/admin/officers/:id` | Ubah / hapus petugas | Admin |
| GET | `/api/admin/users?filter=&q=` | Daftar pengguna + rekap laporan (total, aktif, ditolak) | Admin |
| POST | `/api/admin/users/:id/block` | `{reason, reject_open?}` blokir akun (tidak bisa masuk, sesi berakhir) | Admin |
| POST | `/api/admin/users/:id/unblock` | Buka blokir / aktifkan akun nonaktif | Admin |
| GET | `/api/admin/stats/export?year=` | Unduh statistik tahunan (.xlsx, 6 sheet) | Admin |
| GET | `/api/renovations/:id/letter` | Unduh surat pemberitahuan & himbauan renovasi (PDF, mengikuti judul renovasi) | Login |
| GET | `/api/admin/automation` | Aturan otomasi, laporan menunggu konfirmasi + tenggat, riwayat jalan, laporan yang ditutup otomatis | Admin |
| POST | `/api/admin/automation/run` | Jalankan penutupan otomatis sekarang → `{closed, codes}` | Admin |
| GET | `/api/admin/stats?year=2026` | Statistik per tahun | Admin |
| GET/POST | `/api/admin/renovations` | Daftar / buat info renovasi | Admin |
| PATCH/DELETE | `/api/admin/renovations/:id` | Ubah (termasuk aktif/nonaktif) / hapus | Admin |
| POST | `/api/admin/locations` | Tambah gedung/lantai/ruangan/barang | Admin |

**Aturan voting:** satu suara per pengguna per laporan. Memilih opsi lain berarti mengganti suara, dan memilih opsi yang sama lagi berarti membatalkan. Pelapor tidak bisa memilih di laporannya sendiri, dan voting ditutup setelah laporan `selesai`.

**Unggah file:** browser meminta signed URL, lalu mengunggah langsung ke Supabase Storage. Cara ini melewati batas body 4,5 MB di Vercel sehingga video sampai 50 MB tetap bisa diunggah. Validasi berlapis:
1. di browser: tipe, ukuran, jumlah file, plus foto besar dikompres;
2. saat API membuat slot unggahan;
3. di bucket: `allowed_mime_types` dan `file_size_limit`;
4. saat disimpan: API memeriksa objek benar-benar ada, path-nya milik pengguna tersebut, dan MIME/ukuran sesuai.

Batasnya: foto JPG/PNG/WebP maks. 8 MB, video MP4/WebM/MOV maks. 50 MB, maks. 4 file dan 2 video per unggahan.

---

## Menyiapkan Supabase

1. Buat project di [supabase.com](https://supabase.com).
2. Buka **SQL Editor**, lalu jalankan isi file berikut **berurutan**:
   1. `supabase/schema.sql`
   2. `supabase/storage.sql` (membuat bucket publik `fastrep-media` beserta batas tipe dan ukurannya)
   3. `supabase/seed.sql` (master lokasi, akun, data lama, data contoh 2025–2026)
3. Ambil kredensial di **Project Settings → API**: `Project URL` dan `service_role` key (rahasia).
4. (Opsional) Unggah foto laporan lama FR-0001 ke Storage: `npm run import:legacy-media`.

Untuk mengulang dari nol: jalankan `supabase/reset.sql`, lalu ulangi langkah 2.

### Environment variables

| Nama | Wajib | Keterangan |
|---|---|---|
| `SUPABASE_URL` | Ya | `https://<ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | Ya | Kunci service role. **Hanya di server**, jangan pernah masuk `public/`. |
| `APP_JWT_SECRET` | Ya | String acak minimal 32 karakter untuk menandatangani token login. Buat dengan `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
| `SUPABASE_BUCKET` | Tidak | Default `fastrep-media` |
| `APP_ENV` | Disarankan | `production` atau `staging`. Ditampilkan di `/api/health` untuk memastikan situs terhubung ke database yang benar. |

---

## Struktur tampilan (frontend)

| Berkas | Isi |
|---|---|
| `public/js/ui.js` | Templating aman (`html```, semua nilai di-escape), format tanggal/angka, badge status, pill urgensi, `stamp()` (waktu relatif + tanggal lengkap), skeleton, toast, dialog, lightbox |
| `public/js/components.js` | `reportCard()` (kartu laporan: kepala pelapor berfoto, kotak berjudul Lokasi/Kategori/Tanggal rusak/Penanganan, kotak Deskripsi), `voteGroup()`, `bindPrefetch()`, `renovationBanners()` + `renovationDialog()` |
| `public/js/drawer.js` | Drawer detail laporan (`<dialog>` modal di sisi kanan) |
| `public/js/views/detail.js` | `renderReport()`: dipakai halaman `#/laporan/FR-xxxx` dan drawer (`compact`); tombol Edit, riwayat kerusakan barang, tenggat konfirmasi otomatis |
| `public/js/edit-report.js` | Dialog Edit laporan (ikon pensil) dari kartu dan detail |
| `public/js/views/admin-officers.js` | Admin · Petugas: tanggung jawab per lantai, kontak WhatsApp/telepon |
| `public/js/views/admin-users.js` | Admin · Pengguna: rekam jejak pelapor, blokir / buka blokir |
| `lib/routes/exports.js` | Ekspor statistik ke Excel (exceljs) dan surat himbauan renovasi ke PDF (pdf-lib) |
| `public/js/views/admin-automation.js` | Admin · Otomasi: laporan *Perlu konfirmasi* otomatis Selesai setelah 7 hari tanpa respons pelapor |
| `public/js/views/home.js` | Beranda: ringkasan (angka status = pintasan filter), toolbar filter, feed, muat lebih banyak. Data terakhir & posisi gulir disimpan di memori, jadi kembali ke Beranda tampil seketika lalu diperbarui diam-diam |
| `public/js/views/account.js` | Profil saya: foto profil (dipotong persegi & diperkecil ke 320 px di browser sebelum diunggah), info akun, ganti password |
| `public/js/api.js` | Klien API + `prefetch()`: detail laporan diambil saat kursor/jari menyentuh kartu, sehingga drawer terbuka tanpa menunggu |
| `public/css/app.css` | Satu berkas, dikelompokkan per komponen: toolbar (`.filterbar`), kartu (`.rcard`), voting (`.vote`), banner (`.reno`), drawer (`dialog.drawer`) |

Aturan yang dipakai di semua komponen: jarak `12px`/`16px` (`--gap`, `--gap-lg`), border `1px`, fokus keyboard `outline 2px` hijau (`:focus-visible`), angka memakai `tabular-nums` (kelas `.num`), dan hanya urgensi tinggi yang memakai pill oranye solid.

---

## Lingkungan: production dan staging

Ada dua situs dan dua database yang sepenuhnya terpisah. Keduanya di-hosting di **Vercel** (proyek `fastreprev`, paket Hobby); situs Netlify lama tidak diperbarui lagi karena kuota deploy paket gratisnya habis. Staging dipakai untuk uji penerimaan (UAT) sebelum perubahan dirilis ke production.

| | Production (go live) | Staging (UAT) |
|---|---|---|
| Situs | https://fastreprev.vercel.app (juga fastrep-live.vercel.app) | https://fastrep-staging.vercel.app |
| Deploy Vercel | Production (branch `netlify-deploy`) | Preview branch `staging` (domain `fastrep-staging.vercel.app` ditautkan ke branch ini) |
| Branch GitHub | `netlify-deploy` | `staging` |
| Project Supabase | `ltckmrfyonkgxrzferwj` (Azwarrian's Project) | `wrwdwywgfvylequjhtmc` (FastRep Staging) |
| `APP_ENV` | `production` | `staging` |
| Data | Laporan asli pengguna | Data contoh dari `seed.sql` + data uji, boleh dihapus |

Environment variables di Vercel: untuk production pilih target **Production**; untuk staging pilih **Preview** dengan Git branch `staging`. `APP_JWT_SECRET` dan `SUPABASE_SERVICE_ROLE_KEY` bertipe *Sensitive*.

Situs staging menampilkan pita kuning "Situs uji coba (staging)", judul tab berawalan `[STAGING]`, dan memasang `noindex` (lihat `public/js/env.js`; dikenali dari nama host yang mengandung `staging`). Setiap situs memakai `APP_JWT_SECRET` sendiri, jadi token login dari staging tidak berlaku di production dan sebaliknya.

### Alur rilis

1. Kerjakan perubahan di branch fitur, lalu gabungkan ke `staging` dan push. Vercel otomatis men-deploy situs staging.
2. Jika ada perubahan database, jalankan SQL-nya di project **staging** dulu (`schema.sql` aman dijalankan ulang).
3. Penguji (UAT) mencoba di situs staging. Perbaiki di `staging` sampai lolos.
4. Setelah lolos, gabungkan `staging` ke `netlify-deploy` dan push. Jalankan SQL yang sama di project **production**.
5. Cek `https://fastreprev.vercel.app/api/health`: `ok` harus `true`, `app_env` = `production`, dan `database` = `ltckmrfyonkgxrzferwj`.

```bash
git checkout staging && git merge fitur-x && git push            # rilis ke staging
git checkout netlify-deploy && git merge staging && git push     # rilis ke production setelah UAT lolos
```

Untuk mengulang database staging dari nol: jalankan `supabase/reset.sql`, lalu `schema.sql`, `storage.sql`, `seed.sql` di project staging, kemudian buat ulang akun UAT. **Jangan pernah menjalankan `reset.sql` atau `seed.sql` di project production.**

---

## Menjalankan di lokal

Butuh Node.js 20 atau lebih baru.

```bash
npm install
cp .env.example .env      # isi SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, APP_JWT_SECRET
npm run dev               # http://localhost:3000
npm run check             # cek sintaks semua file JS
```

`npm run dev` menyajikan `public/` dan meneruskan `/api/*` ke `api/index.js`, sama seperti di Vercel. Bisa juga memakai `vercel dev`.

## Deploy ke Vercel

1. Import repository ini di Vercel (Framework Preset: **Other**; tanpa build command).
2. Isi environment variables di atas pada **Project Settings → Environment Variables**.
3. Deploy. `vercel.json` sudah mengatur `outputDirectory: public` dan rewrite `/api/*` ke satu fungsi `api/index.js`, sehingga aman untuk batas jumlah fungsi di paket Hobby.

---

## Akun contoh (dari seed.sql, hanya untuk lokal)

| Username | Password | Peran |
|---|---|---|
| `admin` | `admin123` | Admin (akun lama) |
| `sarpras` | `fastrep123` | Admin |
| `budi`, `sari`, `rina`, `dimas`, `fajar` | `fastrep123` | Pengguna |
| `Azury` | password lama tetap berlaku | Pengguna (akun lama) |

Password di atas tercantum di repo publik, jadi **hanya boleh dipakai di database lokal**. Di staging dan production, akun-akun ini sudah dinonaktifkan atau passwordnya diganti. Staging memakai akun UAT tersendiri yang passwordnya dibagikan langsung ke penguji, tidak disimpan di repo.

## Migrasi data lama

Database lama (`fastrep/db.sqlite3`) berisi 2 akun dan 1 laporan. Semuanya sudah dimasukkan ke `seed.sql`:

- Akun `admin` dan `Azury` memakai **hash PBKDF2 Django aslinya**, jadi password lama tetap bisa dipakai. Saat login pertama, hash otomatis diperbarui ke scrypt.
- Laporan `FR-0001` ("TV", lokasi teks `5003`, urgensi tinggi) ditempatkan di gedung nonaktif **"Lokasi Lama (belum dipetakan)" → 5003**, karena lokasi lama hanya berupa teks bebas. Nomor tiketnya tetap.
- Fotonya ada di `supabase/legacy/FR-0001.jpg`. Jalankan `npm run import:legacy-media` untuk mengunggahnya ke Storage dan menautkannya (aman dijalankan berulang).

---

## Daftar uji manual (17 poin revisi)

Masuk sebagai `budi` (pengguna) dan `sarpras`/`admin` (admin) di dua browser berbeda.

| # | Revisi | Cara menguji |
|---|---|---|
| 1 | Desain khusus pelaporan fasilitas | Halaman masuk, Beranda, dan Admin memakai gaya konsol operasional: sidebar, daftar padat, tabel. Tidak ada template generik. |
| 2 | Konsistensi visual & tipografi | Hanya hijau-teal (utama) dan oranye (status/peringatan); panel netral ber-border tanpa bayangan berat; hierarki IBM Plex Sans/Mono. |
| 3 | Komponen padat | Baris laporan memuat kode, urgensi, barang, lokasi berjenjang, tanggal, kategori, pelapor, durasi servis, voting, komentar, dan badge status. Tabel antrian dan statistik rapat dan mudah dipindai. |
| 4 | Menu terpisah | Navigasi berisi **Beranda**, **Lapor Fasilitas**, **Laporan Saya**, dan grup **Admin** (Antrian, Statistik, Info Renovasi, Master Lokasi). Di mobile tersedia sebagai tab bawah. |
| 5 | Lokasi bertingkat | Lapor Fasilitas: pilih Gedung → Lantai → Ruangan → Barang; pratinjau jalur tampil. Pilih "Barang lain" untuk mengetik manual dan memilih kategori. |
| 6 | Anonim vs nama | Kirim laporan sebagai **Anonim**. Login sebagai pengguna lain: Beranda dan detail menampilkan "Anonim", komentar pelapor tampil sebagai "Pelapor (anonim)". Admin tetap melihat nama asli dalam kurung. |
| 7 | Upload gambar & video | Unggah foto dan video: pratinjau tampil. File .exe, video > 50 MB, atau lebih dari 4 file ditolak di klien maupun server. File tersimpan di bucket, URL-nya di `report_media`. |
| 8 | Beranda publik & komentar | Login sebagai pengguna lain, buka laporan dari Beranda, kirim komentar, lalu hapus komentar sendiri. |
| 9 | Voting 3 opsi | Di Beranda, klik "Mohon segera diperbaiki" (jumlah bertambah dan tombol aktif), klik opsi lain (suara pindah), klik lagi (batal). Laporan sendiri dan laporan `selesai` tidak bisa divoting. |
| 10 | Info renovasi di Beranda | Admin → Info Renovasi (juga ditautkan dari Statistik): buat "Renovasi Lift Gedung A" dengan tingkat Penting, lalu buka Beranda dan banner tampil. Matikan saklar "Tampil" dan banner hilang. |
| 11 | Beli baru vs servis | Admin membuka detail laporan `menunggu`, memilih **Diservis** atau **Beli baru**, lalu menyimpan. Status menjadi Diproses dan panel Penanganan menampilkan jenisnya. |
| 12 | Durasi servis | Pilih durasi preset (1–2 hari … 2–4 minggu) atau "Hari…" (jumlah hari). Estimasi selesai terisi otomatis. Durasi tampil di baris Beranda dan detail lengkap dengan progres "hari ke-x". |
| 13 | Bukti perbaikan | Admin → "Tandai selesai": tanpa file langsung ditolak. Setelah unggah foto/video, status menjadi Perlu konfirmasi dan galeri "Bukti perbaikan" tampil. |
| 14 | Konfirmasi / laporkan kembali | Pelapor mendapat lencana di Laporan Saya dan callout di detail. **Konfirmasi selesai** mengubah status ke Selesai. **Laporkan kembali** (wajib catatan, bukti opsional) mengubah status ke Dilaporkan ulang dan laporan kembali masuk antrian admin. |
| 15 | Statistik per tahun (2026) | Admin → Statistik: default tahun **2026**. Tersedia KPI (dengan perbandingan ke 2025), grafik per bulan (tooltip dan tampilan tabel), per gedung, dan rekap seluruh barang rusak. Ganti tahun ke 2025 untuk membandingkan. |
| 16 | Barang paling sering rusak | Panel "Paling sering rusak" menampilkan peringkat 10 besar. Di data contoh, Proyektor Epson EB-X51 di A101 berada di posisi teratas. |
| 17 | Servis vs beli baru + biaya/vendor | Tabel per kategori (proporsi servis/beli dan estimasi biaya) plus kolom biaya dan vendor per barang. Barang yang ≥3× diservis ditandai "pertimbangkan ganti baru". Rekap bisa diunduh lewat **Ekspor CSV**. Biaya dan vendor diisi di form penanganan dan hanya terlihat oleh admin. |

Status tampilan yang juga perlu dicek: daftar kosong (filter tanpa hasil), loading (skeleton), dan error (matikan server lalu klik "Coba lagi").

---

## Catatan & batasan

- Login memakai username dan password milik aplikasi sendiri (tabel `app_users`), bukan Supabase Auth, supaya akun lama berbasis username tetap berjalan. Belum ada pembatasan percobaan login (rate limit). Untuk produksi, tambahkan proteksi di level Vercel/WAF.
- File yang sudah terunggah tetapi laporannya batal dikirim akan tertinggal di folder `laporan/<user>/…` di bucket. Hapus berkala bila perlu.
- Tanggal "hari ini" mengikuti WIB (Asia/Jakarta).

## Otomasi konfirmasi & riwayat kerusakan barang

- **Konfirmasi otomatis.** Fungsi database `fr_auto_close_reports(7)` mengubah laporan *Perlu konfirmasi* menjadi *Selesai* bila pelapor tidak mengonfirmasi / melaporkan ulang dalam 7 hari sejak admin menandai perbaikan selesai. Laporan tetap tersimpan; riwayat status mencatat "Otomatis selesai…" oleh *Sistem*. Dijadwalkan dengan `pg_cron` (job `fastrep-auto-selesai`, tiap jam menit ke-07) di project Supabase staging & production; di Postgres tanpa `pg_cron` jalankan manual dari menu **Otomasi**. Batas hari diatur oleh konstanta `AUTO_CLOSE_DAYS` di `lib/routes/reports.js` dan argumen job cron.
- **Riwayat kerusakan per barang.** Kolom `v_reports.item_report_count` menghitung laporan (selain yang ditolak) untuk barang yang sama: aset master yang sama, atau nama barang yang sama (tanpa membedakan huruf besar/kecil) di ruangan yang sama. Kartu menampilkan chip *Rusak berulang N×* bila N ≥ 2; detail menampilkan daftar laporannya.
- **Edit laporan.** Ikon pensil di kartu dan detail. Foto/video bukti tidak bisa diganti lewat edit.

## Laporan ganda, blokir pengguna, dan ekspor dokumen

- **Laporan ganda.** Saat memilih barang di formulir Lapor, aplikasi menampilkan laporan aktif untuk barang yang sama. Pelapor bisa **Dukung laporan ini** (suara "Mohon segera diperbaiki" + masuk tab *Diikuti*). Satu orang hanya boleh punya satu laporan aktif per barang. Admin bisa **Gabungkan** laporan ganda ke laporan utama di ruangan yang sama: statusnya menjadi *Digabung*, laporan itu tidak tampil di Beranda, foto & komentarnya tampil di laporan utama, suaranya dipindahkan, dan pelapornya tetap melihat status perbaikan laporan utama di Laporan Saya. Bisa dipisahkan lagi. Statistik menghitung laporan ganda sekali. Data: tabel `report_merges` dan `report_follows`, fungsi `fr_merge_report` / `fr_unmerge_report`.
- **Blokir pengguna.** Menu admin **Pengguna** (dan panel Pelapor di detail laporan) menampilkan rekam jejak pelapor dan kolom **Terakhir masuk** (`app_users.last_seen_at`, dicatat saat login dan paling sering tiap 15 menit selama sesi berjalan). Status: *Bisa masuk* (`is_active`), *Diblokir* (nonaktif + alasan blokir), *Nonaktif* (dimatikan tanpa blokir, bisa **Aktifkan** lagi). Akun yang diblokir (`app_users.is_active = false` + `blocked_reason`) tidak bisa masuk dan sesinya langsung berakhir; alasan blokir ditampilkan saat ia mencoba masuk dengan password yang benar. Opsional sekaligus menolak laporannya yang masih menunggu.
- **Ekspor Excel.** Tombol **Ekspor Excel** di Statistik mengunduh `Statistik-FastRep-<tahun>.xlsx` berisi Ringkasan, Per Bulan, Per Kategori, Per Gedung, Per Barang, dan Daftar Laporan.
- **Surat himbauan renovasi (PDF).** Tombol **Surat PDF** di banner renovasi Beranda, dialog detail renovasi, dan daftar Info Renovasi admin. Judul surat, perihal, lokasi, periode, keterangan, dan butir himbauan mengikuti data renovasinya (mis. judul "Renovasi Lift" menghasilkan butir khusus lift). Nomor surat otomatis berformat `REN-<id>/Sarpras-FST/<bulan romawi>/<tahun>`; kolom tanda tangan dibiarkan kosong untuk ditandatangani.

## Petugas per lantai

Menu admin **Petugas** mencatat petugas sarpras per gedung dan lantai yang dipegangnya (satu petugas bisa memegang beberapa lantai). Di detail laporan, admin melihat petugas lantai laporan itu dengan tombol **WhatsApp** (pesan sudah berisi kode, barang, lokasi, urgensi, dan tautan) dan **Telepon**. Saat mencatat penanganan, admin memilih **Petugas yang mengerjakan** (otomatis terisi petugas lantainya); nama petugas tampil di bagian Penanganan untuk semua pengguna, sedangkan nomor HP hanya untuk admin. Data: tabel `officers`, `officer_floors`, kolom `handlings.officer_id`. Data petugas sungguhan hanya diisi di database production.
