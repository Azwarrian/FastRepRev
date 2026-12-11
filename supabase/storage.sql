-- =====================================================================
-- FastRep — bucket Supabase Storage untuk bukti foto & video
-- Jalankan SETELAH schema.sql di Supabase SQL Editor.
--
-- Bucket publik-baca supaya foto/video bisa tampil di Beranda melalui URL
-- yang disimpan di tabel report_media. Unggahan HANYA bisa lewat signed upload
-- URL yang dibuat backend (service role), jadi pengguna tidak bisa menulis
-- langsung ke bucket.
--
-- Batas di level bucket (validasi sisi server terakhir):
--   - ukuran maksimal per file 50 MB (batas video; gambar dibatasi 8 MB oleh API)
--   - tipe file: JPEG, PNG, WebP, MP4, WebM, MOV
-- Catatan: paket gratis Supabase membatasi unggahan maksimal 50 MB per file.
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'fastrep-media', 'fastrep-media', true, 52428800,
  array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Tidak ada policy INSERT/UPDATE/DELETE untuk anon/authenticated pada storage.objects:
-- semua penulisan dilakukan via signed upload URL dari backend.
