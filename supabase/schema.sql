-- =====================================================================
-- FastRep — Pelaporan Fasilitas Rusak
-- Skema database Supabase (PostgreSQL 15+)
--
-- Jalankan berurutan di Supabase SQL Editor:
--   1. supabase/schema.sql   (file ini: tabel, view, fungsi, RLS)
--   2. supabase/storage.sql  (bucket Supabase Storage untuk foto & video)
--   3. supabase/seed.sql     (data master lokasi, akun, data contoh 2025–2026)
--
-- Semua akses data lewat backend (api/ di Vercel) memakai SUPABASE_SERVICE_ROLE_KEY.
-- RLS diaktifkan tanpa policy sehingga anon/authenticated key TIDAK bisa membaca
-- atau menulis tabel secara langsung.
-- =====================================================================

-- ---------- Nomor tiket: FR-0001, FR-0002, ... (tidak dipakai ulang) ----------
create sequence if not exists report_code_seq start 1;

create or replace function fr_next_report_code() returns text
language sql volatile as $$
  select 'FR-' || case when n < 10000 then lpad(n::text, 4, '0') else n::text end
  from (select nextval('report_code_seq') as n) s
$$;

-- Tanggal "hari ini" mengikuti zona waktu kampus (WIB)
create or replace function fr_today() returns date
language sql stable as $$ select (now() at time zone 'Asia/Jakarta')::date $$;

-- =====================================================================
-- Pengguna
-- =====================================================================
create table if not exists app_users (
  id            bigint generated always as identity primary key,
  username      text not null check (username ~ '^[A-Za-z0-9_.]{3,20}$'),
  full_name     text not null check (char_length(btrim(full_name)) between 3 and 100),
  password_hash text not null,
  role          text not null default 'user' check (role in ('user', 'admin')),
  is_active     boolean not null default true,
  created_at    timestamptz not null default now()
);
create unique index if not exists ux_app_users_username on app_users (lower(username));
-- Foto profil (opsional): URL publik + path objek di Storage (folder avatar/<user_id>/)
alter table app_users add column if not exists avatar_url  text check (avatar_url is null or char_length(avatar_url) <= 500);
alter table app_users add column if not exists avatar_path text check (avatar_path is null or char_length(avatar_path) <= 300);

-- =====================================================================
-- Master data: kategori & lokasi bertingkat
--   Gedung/Area -> Lantai -> Ruangan/Titik -> Barang/Fasilitas
-- =====================================================================
create table if not exists categories (
  id    smallint generated always as identity primary key,
  code  text not null unique check (code ~ '^[a-z_]{2,20}$'),
  name  text not null unique,
  sort  smallint not null default 0
);

create table if not exists buildings (
  id        bigint generated always as identity primary key,
  code      text not null unique check (char_length(code) between 1 and 12),
  name      text not null check (char_length(btrim(name)) between 2 and 80),
  sort      smallint not null default 0,
  is_active boolean not null default true
);

create table if not exists floors (
  id          bigint generated always as identity primary key,
  building_id bigint not null references buildings(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 40),
  level       smallint not null default 0,
  is_active   boolean not null default true,
  unique (building_id, name)
);

create table if not exists rooms (
  id        bigint generated always as identity primary key,
  floor_id  bigint not null references floors(id) on delete cascade,
  code      text,
  name      text not null check (char_length(btrim(name)) between 1 and 80),
  is_active boolean not null default true,
  unique (floor_id, name)
);

create table if not exists assets (
  id          bigint generated always as identity primary key,
  room_id     bigint not null references rooms(id) on delete cascade,
  category_id smallint not null references categories(id),
  name        text not null check (char_length(btrim(name)) between 2 and 80),
  tag         text,                       -- nomor inventaris (opsional)
  is_active   boolean not null default true,
  unique (room_id, name)
);

-- Untuk database yang dibuat sebelum lantai & ruangan bisa dinonaktifkan
alter table floors add column if not exists is_active boolean not null default true;
alter table rooms add column if not exists is_active boolean not null default true;

create index if not exists idx_floors_building on floors(building_id);
create index if not exists idx_rooms_floor on rooms(floor_id);
create index if not exists idx_assets_room on assets(room_id);

-- =====================================================================
-- Laporan
-- Status:
--   menunggu          laporan baru, belum ditangani
--   diproses          admin sudah menentukan penanganan (beli baru / servis)
--   perlu_konfirmasi  admin menandai selesai + mengunggah bukti, menunggu pelapor
--   selesai           pelapor mengonfirmasi perbaikan
--   dibuka_ulang      dilaporkan kembali karena masih rusak (aktif lagi)
--   ditolak           ditolak admin dengan alasan (laporan ganda, bukan kerusakan, dll.)
-- =====================================================================
create table if not exists reports (
  id            bigint generated always as identity primary key,
  code          text not null unique default fr_next_report_code(),
  reporter_id   bigint not null references app_users(id),
  is_anonymous  boolean not null default false,
  building_id   bigint not null references buildings(id),
  floor_id      bigint not null references floors(id),
  room_id       bigint not null references rooms(id),
  asset_id      bigint references assets(id) on delete set null,
  item_name     text not null check (char_length(btrim(item_name)) between 2 and 80),
  category_id   smallint not null references categories(id),
  description   text not null default '' check (char_length(description) <= 600),
  urgency       text not null default 'sedang' check (urgency in ('rendah', 'sedang', 'tinggi')),
  damaged_on    date not null default fr_today(),
  status        text not null default 'menunggu'
                check (status in ('menunggu', 'diproses', 'perlu_konfirmasi', 'selesai', 'dibuka_ulang', 'ditolak')),
  reopen_count  integer not null default 0 check (reopen_count >= 0),
  resolved_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists idx_reports_reporter on reports(reporter_id, created_at desc);
create index if not exists idx_reports_status on reports(status);
create index if not exists idx_reports_created on reports(created_at desc);
create index if not exists idx_reports_damaged on reports(damaged_on);
create index if not exists idx_reports_room on reports(room_id);
create index if not exists idx_reports_asset on reports(asset_id);

-- Lokasi selalu konsisten: lantai & gedung diturunkan dari ruangan,
-- barang (jika dipilih dari master) wajib berada di ruangan yang sama.
create or replace function fr_reports_sync_location() returns trigger
language plpgsql as $$
declare
  v_floor bigint; v_building bigint; v_asset_room bigint;
begin
  select r.floor_id, f.building_id into v_floor, v_building
  from rooms r join floors f on f.id = r.floor_id where r.id = new.room_id;
  if v_floor is null then
    raise exception 'Ruangan tidak ditemukan' using errcode = '23503';
  end if;
  new.floor_id := v_floor;
  new.building_id := v_building;
  if new.asset_id is not null then
    select room_id into v_asset_room from assets where id = new.asset_id;
    if v_asset_room is distinct from new.room_id then
      raise exception 'Barang tidak berada di ruangan yang dipilih' using errcode = '23514';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists trg_reports_sync_location on reports;
create trigger trg_reports_sync_location
  before insert or update of room_id, asset_id, status, description on reports
  for each row execute function fr_reports_sync_location();

-- =====================================================================
-- Penanganan admin (bisa lebih dari satu per laporan bila dibuka ulang)
-- =====================================================================
create table if not exists handlings (
  id                 bigint generated always as identity primary key,
  report_id          bigint not null references reports(id) on delete cascade,
  method             text not null check (method in ('BELI_BARU', 'SERVIS')),
  service_duration   text check (service_duration in ('1-2_hari', '3-7_hari', '1-2_minggu', '2-4_minggu', 'custom')),
  service_days       integer check (service_days between 1 and 365),
  started_on         date not null default fr_today(),
  estimated_done_on  date,
  estimated_cost     numeric(14, 2) check (estimated_cost >= 0),
  vendor             text check (char_length(vendor) <= 120),
  note               text check (char_length(note) <= 500),
  created_by         bigint references app_users(id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  completed_at       timestamptz,
  completion_note    text check (char_length(completion_note) <= 500),
  constraint handling_service_fields check (
    (method = 'SERVIS' and service_duration is not null and service_days is not null)
    or (method = 'BELI_BARU' and service_duration is null and service_days is null)
  ),
  constraint handling_eta_after_start check (estimated_done_on is null or estimated_done_on >= started_on)
);
create index if not exists idx_handlings_report on handlings(report_id, id desc);
-- Maksimal satu penanganan aktif (belum selesai) per laporan
create unique index if not exists ux_handlings_active on handlings(report_id) where completed_at is null;

-- =====================================================================
-- Tindak lanjut pelapor/pengguna setelah perbaikan
-- =====================================================================
create table if not exists followups (
  id          bigint generated always as identity primary key,
  report_id   bigint not null references reports(id) on delete cascade,
  user_id     bigint not null references app_users(id),
  action      text not null check (action in ('konfirmasi', 'laporkan_ulang')),
  note        text not null default '' check (char_length(note) <= 500),
  created_at  timestamptz not null default now()
);
create index if not exists idx_followups_report on followups(report_id, created_at);

-- =====================================================================
-- Media bukti (gambar & video) — file di Supabase Storage, URL disimpan di sini
-- purpose: laporan (bukti awal), perbaikan (bukti selesai oleh admin),
--          laporan_ulang (bukti saat dilaporkan kembali)
-- =====================================================================
create table if not exists report_media (
  id            bigint generated always as identity primary key,
  report_id     bigint not null references reports(id) on delete cascade,
  purpose       text not null check (purpose in ('laporan', 'perbaikan', 'laporan_ulang')),
  kind          text not null check (kind in ('image', 'video')),
  storage_path  text not null unique,
  public_url    text not null,
  mime_type     text not null,
  size_bytes    bigint not null check (size_bytes >= 0),
  uploaded_by   bigint references app_users(id),
  handling_id   bigint references handlings(id) on delete set null,
  followup_id   bigint references followups(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists idx_media_report on report_media(report_id, purpose);

-- =====================================================================
-- Riwayat status
-- =====================================================================
create table if not exists status_history (
  id           bigint generated always as identity primary key,
  report_id    bigint not null references reports(id) on delete cascade,
  from_status  text,
  to_status    text not null,
  note         text check (char_length(note) <= 500),
  actor_id     bigint references app_users(id),
  created_at   timestamptz not null default now()
);
create index if not exists idx_history_report on status_history(report_id, created_at);

-- =====================================================================
-- Komentar & voting
-- =====================================================================
create table if not exists comments (
  id          bigint generated always as identity primary key,
  report_id   bigint not null references reports(id) on delete cascade,
  user_id     bigint not null references app_users(id) on delete cascade,
  body        text not null check (char_length(btrim(body)) between 1 and 500),
  created_at  timestamptz not null default now()
);
create index if not exists idx_comments_report on comments(report_id, created_at);

-- Satu suara per pengguna per laporan; bisa diganti atau dibatalkan
create table if not exists votes (
  report_id   bigint not null references reports(id) on delete cascade,
  user_id     bigint not null references app_users(id) on delete cascade,
  option      text not null check (option in ('segera', 'cukup', 'baru')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (report_id, user_id)
);
create index if not exists idx_votes_user on votes(user_id);

-- =====================================================================
-- Info / pengumuman renovasi (tampil sebagai banner di Beranda)
-- =====================================================================
create table if not exists renovations (
  id             bigint generated always as identity primary key,
  title          text not null check (char_length(btrim(title)) between 3 and 120),
  body           text not null default '' check (char_length(body) <= 500),
  building_id    bigint references buildings(id) on delete set null,
  location_note  text check (char_length(location_note) <= 120),
  level          text not null default 'info' check (level in ('info', 'penting')),
  starts_on      date not null default fr_today(),
  ends_on        date,
  is_active      boolean not null default true,
  created_by     bigint references app_users(id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint renovation_dates check (ends_on is null or ends_on >= starts_on)
);

-- Laporan ganda digabung ke satu laporan utama. Data laporan ganda (foto, komentar) tetap di tempatnya
-- dan ditampilkan di laporan utama; prev_status dipakai saat penggabungan dibatalkan.
create table if not exists report_merges (
  report_id    bigint primary key references reports(id) on delete cascade,
  into_id      bigint not null references reports(id) on delete cascade,
  prev_status  text not null,
  merged_by    bigint references app_users(id) on delete set null,
  merged_at    timestamptz not null default now(),
  note         text check (note is null or char_length(note) <= 300),
  constraint report_merges_not_self check (report_id <> into_id)
);
create index if not exists idx_report_merges_into on report_merges(into_id);

-- "Dukung" laporan orang lain: laporan tampil di tab Diikuti pada Laporan Saya
create table if not exists report_follows (
  report_id   bigint not null references reports(id) on delete cascade,
  user_id     bigint not null references app_users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (report_id, user_id)
);
create index if not exists idx_report_follows_user on report_follows(user_id, created_at desc);

-- =====================================================================
-- View ringkasan laporan (dipakai Beranda, Laporan Saya, Antrian Admin)
-- security_invoker = true -> tetap tunduk pada RLS tabel dasar
-- =====================================================================
create or replace view v_reports with (security_invoker = true) as
select
  r.*,
  b.code  as building_code,
  b.name  as building_name,
  f.name  as floor_name,
  rm.name as room_name,
  rm.code as room_code,
  c.code  as category_code,
  c.name  as category_name,
  u.full_name as reporter_full_name,
  u.username  as reporter_username,
  coalesce(v.segera, 0) as vote_segera,
  coalesce(v.cukup, 0)  as vote_cukup,
  coalesce(v.baru, 0)   as vote_baru,
  coalesce(v.total, 0)  as vote_total,
  coalesce(cm.n, 0)     as comment_count,
  coalesce(md.n, 0)     as media_count,
  md.thumb_url,
  md.thumb_kind,
  h.id                  as handling_id,
  h.method              as handling_method,
  h.service_duration,
  h.service_days,
  h.started_on          as handling_started_on,
  h.estimated_done_on,
  h.completed_at        as handling_completed_at,
  coalesce(md.videos, 0) as video_count,  -- kolom baru selalu di akhir (syarat create or replace view)
  u.avatar_url           as reporter_avatar_url,
  coalesce(ih.n, 0)      as item_report_count,  -- berapa kali barang yang sama dilaporkan rusak
  mg.into_code           as merged_into_code,   -- laporan ini digabung ke laporan utama ini
  mg.into_status         as merged_into_status,
  coalesce(mc.n, 0)      as merged_count,       -- jumlah laporan lain yang digabung ke laporan ini
  coalesce(mc.people, 0) as merged_reporters    -- jumlah pelapor lain (orang) dari laporan yang digabung
from reports r
join buildings b   on b.id = r.building_id
join floors f      on f.id = r.floor_id
join rooms rm      on rm.id = r.room_id
join categories c  on c.id = r.category_id
join app_users u   on u.id = r.reporter_id
left join lateral (
  select count(*) filter (where option = 'segera') as segera,
         count(*) filter (where option = 'cukup')  as cukup,
         count(*) filter (where option = 'baru')   as baru,
         count(*) as total
  from votes where report_id = r.id
) v on true
left join lateral (select count(*) as n from comments where report_id = r.id) cm on true
left join lateral (
  select count(*) as n,
         count(*) filter (where kind = 'video') as videos,
         (array_agg(public_url order by (kind = 'image') desc, id))[1] as thumb_url,
         (array_agg(kind order by (kind = 'image') desc, id))[1]       as thumb_kind
  from report_media where report_id = r.id and purpose = 'laporan'
) md on true
left join lateral (
  select * from handlings where report_id = r.id order by id desc limit 1
) h on true
left join lateral (
  -- barang yang sama: aset master yang sama, atau (tanpa aset) nama barang sama di ruangan yang sama
  select count(*) as n from reports x
  where x.status not in ('ditolak', 'digabung')
    and ((r.asset_id is not null and x.asset_id = r.asset_id)
      or (r.asset_id is null and x.asset_id is null and x.room_id = r.room_id
          and lower(btrim(x.item_name)) = lower(btrim(r.item_name))))
) ih on true
left join lateral (
  select t.code as into_code, t.status as into_status
  from report_merges m join reports t on t.id = m.into_id where m.report_id = r.id
) mg on true
left join lateral (
  select count(*) as n, count(distinct c.reporter_id) filter (where c.reporter_id <> r.reporter_id) as people
  from report_merges m join reports c on c.id = m.report_id where m.into_id = r.id
) mc on true;

-- =====================================================================
-- Fungsi transaksi (dipanggil backend via supabase.rpc, atomik)
-- =====================================================================

-- Sisipkan daftar media dari JSON: [{path,url,kind,mime,size}]
create or replace function fr_insert_media(
  p_report_id bigint, p_purpose text, p_user_id bigint, p_media jsonb,
  p_handling_id bigint default null, p_followup_id bigint default null
) returns integer
language plpgsql as $$
declare n integer;
begin
  insert into report_media (report_id, purpose, kind, storage_path, public_url, mime_type, size_bytes,
                            uploaded_by, handling_id, followup_id)
  select p_report_id, p_purpose, m->>'kind', m->>'path', m->>'url', m->>'mime', (m->>'size')::bigint,
         p_user_id, p_handling_id, p_followup_id
  from jsonb_array_elements(coalesce(p_media, '[]'::jsonb)) m;
  get diagnostics n = row_count;
  return n;
end $$;

-- Buat laporan baru + media bukti awal + riwayat
create or replace function fr_create_report(
  p_reporter_id bigint, p_is_anonymous boolean, p_room_id bigint, p_asset_id bigint,
  p_item_name text, p_category_id smallint, p_description text, p_urgency text,
  p_damaged_on date, p_media jsonb
) returns text
language plpgsql as $$
declare v_id bigint; v_code text;
begin
  -- Lokasi/barang yang sudah dinonaktifkan admin tidak bisa dipilih untuk laporan baru
  if exists (select 1 from rooms where id = p_room_id) and not exists (
    select 1 from rooms r join floors f on f.id = r.floor_id join buildings b on b.id = f.building_id
    where r.id = p_room_id and r.is_active and f.is_active and b.is_active
  ) then
    raise exception 'Lokasi ini sudah dinonaktifkan admin. Pilih lokasi lain.' using errcode = '22023';
  end if;
  if p_asset_id is not null and not exists (select 1 from assets where id = p_asset_id and is_active) then
    raise exception 'Barang ini sudah dinonaktifkan admin. Pilih barang lain atau ketik nama barang.' using errcode = '22023';
  end if;

  insert into reports (reporter_id, is_anonymous, building_id, floor_id, room_id, asset_id,
                       item_name, category_id, description, urgency, damaged_on)
  values (p_reporter_id, p_is_anonymous, 0, 0, p_room_id, p_asset_id,
          btrim(p_item_name), p_category_id, coalesce(p_description, ''), p_urgency, p_damaged_on)
  returning id, code into v_id, v_code;

  perform fr_insert_media(v_id, 'laporan', p_reporter_id, p_media);

  insert into status_history (report_id, from_status, to_status, note, actor_id)
  values (v_id, null, 'menunggu', 'Laporan dibuat', p_reporter_id);
  return v_code;
end $$;

-- Simpan / perbarui penanganan aktif (Beli Baru vs Servis) -> status diproses
create or replace function fr_save_handling(
  p_report_id bigint, p_admin_id bigint, p_method text, p_service_duration text,
  p_service_days integer, p_started_on date, p_estimated_done_on date,
  p_estimated_cost numeric, p_vendor text, p_note text
) returns bigint
language plpgsql as $$
declare v_status text; v_hid bigint; v_label text;
begin
  select status into v_status from reports where id = p_report_id for update;
  if v_status is null then raise exception 'Laporan tidak ditemukan' using errcode = 'P0002'; end if;
  if v_status in ('perlu_konfirmasi', 'selesai') then
    raise exception 'Laporan sudah ditandai selesai; tunggu konfirmasi atau laporan ulang' using errcode = '22023';
  end if;

  select id into v_hid from handlings where report_id = p_report_id and completed_at is null;
  if v_hid is null then
    insert into handlings (report_id, method, service_duration, service_days, started_on,
                           estimated_done_on, estimated_cost, vendor, note, created_by)
    values (p_report_id, p_method, p_service_duration, p_service_days, coalesce(p_started_on, fr_today()),
            p_estimated_done_on, p_estimated_cost, nullif(btrim(p_vendor), ''), nullif(btrim(p_note), ''), p_admin_id)
    returning id into v_hid;
  else
    update handlings set method = p_method, service_duration = p_service_duration,
           service_days = p_service_days, started_on = coalesce(p_started_on, started_on),
           estimated_done_on = p_estimated_done_on, estimated_cost = p_estimated_cost,
           vendor = nullif(btrim(p_vendor), ''), note = nullif(btrim(p_note), ''), updated_at = now()
     where id = v_hid;
  end if;

  v_label := case when p_method = 'SERVIS' then 'Penanganan: diservis' else 'Penanganan: beli baru' end;
  if v_status <> 'diproses' then
    update reports set status = 'diproses' where id = p_report_id;
    insert into status_history (report_id, from_status, to_status, note, actor_id)
    values (p_report_id, v_status, 'diproses', v_label, p_admin_id);
  else
    insert into status_history (report_id, from_status, to_status, note, actor_id)
    values (p_report_id, v_status, 'diproses', v_label || ' (diperbarui)', p_admin_id);
  end if;
  return v_hid;
end $$;

-- Admin menandai selesai + bukti perbaikan -> perlu_konfirmasi
create or replace function fr_complete_report(
  p_report_id bigint, p_admin_id bigint, p_note text, p_media jsonb
) returns void
language plpgsql as $$
declare v_status text; v_hid bigint;
begin
  select status into v_status from reports where id = p_report_id for update;
  if v_status is null then raise exception 'Laporan tidak ditemukan' using errcode = 'P0002'; end if;
  select id into v_hid from handlings where report_id = p_report_id and completed_at is null;
  if v_hid is null then
    raise exception 'Tentukan penanganan (beli baru / servis) sebelum menandai selesai' using errcode = '22023';
  end if;
  if jsonb_array_length(coalesce(p_media, '[]'::jsonb)) = 0 then
    raise exception 'Unggah minimal satu foto/video bukti perbaikan' using errcode = '22023';
  end if;

  update handlings set completed_at = now(), completion_note = nullif(btrim(p_note), ''), updated_at = now()
   where id = v_hid;
  perform fr_insert_media(p_report_id, 'perbaikan', p_admin_id, p_media, v_hid, null);
  update reports set status = 'perlu_konfirmasi' where id = p_report_id;
  insert into status_history (report_id, from_status, to_status, note, actor_id)
  values (p_report_id, v_status, 'perlu_konfirmasi', coalesce(nullif(btrim(p_note), ''), 'Perbaikan selesai, menunggu konfirmasi pelapor'), p_admin_id);
end $$;

-- Pelapor/pengguna: konfirmasi selesai atau laporkan kembali
create or replace function fr_followup(
  p_report_id bigint, p_user_id bigint, p_action text, p_note text, p_media jsonb
) returns bigint
language plpgsql as $$
declare v_status text; v_fid bigint; v_to text;
begin
  select status into v_status from reports where id = p_report_id for update;
  if v_status is null then raise exception 'Laporan tidak ditemukan' using errcode = 'P0002'; end if;

  if p_action = 'konfirmasi' and v_status <> 'perlu_konfirmasi' then
    raise exception 'Laporan ini tidak sedang menunggu konfirmasi' using errcode = '22023';
  end if;
  if p_action = 'laporkan_ulang' and v_status not in ('perlu_konfirmasi', 'selesai') then
    raise exception 'Laporan ulang hanya bisa setelah perbaikan ditandai selesai' using errcode = '22023';
  end if;

  insert into followups (report_id, user_id, action, note)
  values (p_report_id, p_user_id, p_action, coalesce(btrim(p_note), ''))
  returning id into v_fid;

  if p_action = 'laporkan_ulang' then
    perform fr_insert_media(p_report_id, 'laporan_ulang', p_user_id, p_media, null, v_fid);
    v_to := 'dibuka_ulang';
    update reports set status = v_to, reopen_count = reopen_count + 1, resolved_at = null where id = p_report_id;
  else
    v_to := 'selesai';
    update reports set status = v_to, resolved_at = now() where id = p_report_id;
  end if;

  insert into status_history (report_id, from_status, to_status, note, actor_id)
  values (p_report_id, v_status, v_to,
          coalesce(nullif(btrim(p_note), ''),
                   case when v_to = 'selesai' then 'Perbaikan dikonfirmasi' else 'Dilaporkan kembali: masih rusak' end),
          p_user_id);
  return v_fid;
end $$;

-- =====================================================================
-- Statistik admin per tahun (berdasarkan tanggal kerusakan)
-- =====================================================================
create or replace function fr_stats(p_year integer) returns jsonb
language sql stable as $$
with yr as (
  select r.*, c.name as category_name, b.name as building_name, f.name as floor_name, rm.name as room_name,
         coalesce('a' || r.asset_id::text, 'n' || r.room_id::text || ':' || lower(btrim(r.item_name))) as item_key
  from reports r
  join categories c on c.id = r.category_id
  join buildings b on b.id = r.building_id
  join floors f on f.id = r.floor_id
  join rooms rm on rm.id = r.room_id
  where extract(year from r.damaged_on) = p_year
    and r.status <> 'digabung'  -- laporan ganda dihitung sekali (lewat laporan utamanya)
),
hd as (
  select h.*, yr.item_key, yr.category_name
  from handlings h join yr on yr.id = h.report_id
),
items as (
  select yr.item_key,
         (array_agg(yr.item_name order by yr.damaged_on desc))[1]      as item_name,
         (array_agg(yr.category_name order by yr.damaged_on desc))[1]  as category_name,
         (array_agg(yr.building_name || ' › ' || yr.floor_name || ' › ' || yr.room_name order by yr.damaged_on desc))[1] as location,
         count(*)                                   as report_count,
         sum(yr.reopen_count)                       as reopen_count,
         max(yr.damaged_on)                         as last_damaged_on,
         count(*) filter (where yr.status in ('menunggu', 'diproses', 'dibuka_ulang')) as open_count
  from yr group by yr.item_key
),
item_h as (
  select item_key,
         count(*) filter (where method = 'SERVIS')    as servis_count,
         count(*) filter (where method = 'BELI_BARU') as beli_count,
         coalesce(sum(estimated_cost) filter (where method = 'SERVIS'), 0)    as servis_cost,
         coalesce(sum(estimated_cost) filter (where method = 'BELI_BARU'), 0) as beli_cost,
         string_agg(distinct vendor, ', ') filter (where vendor is not null) as vendors
  from hd group by item_key
)
select jsonb_build_object(
  'year', p_year,
  'years', (select coalesce(jsonb_agg(y order by y desc), '[]'::jsonb) from (
              select distinct extract(year from damaged_on)::int as y from reports
              union select p_year) ys),
  'summary', (select jsonb_build_object(
      'total', count(*),
      'menunggu', count(*) filter (where status = 'menunggu'),
      'diproses', count(*) filter (where status = 'diproses'),
      'perlu_konfirmasi', count(*) filter (where status = 'perlu_konfirmasi'),
      'selesai', count(*) filter (where status = 'selesai'),
      'dibuka_ulang', count(*) filter (where status = 'dibuka_ulang'),
      'ditolak', count(*) filter (where status = 'ditolak'),
      'digabung', (select count(*) from reports where extract(year from damaged_on) = p_year and status = 'digabung'),
      'reopened_reports', count(*) filter (where reopen_count > 0),
      'avg_resolve_days', round(avg(extract(epoch from (resolved_at - created_at)) / 86400.0)
                                filter (where resolved_at is not null)::numeric, 1),
      'previous_year_total', (select count(*) from reports where extract(year from damaged_on) = p_year - 1 and status <> 'digabung')
    ) from yr),
  'handling', (select jsonb_build_object(
      'servis', count(*) filter (where method = 'SERVIS'),
      'beli_baru', count(*) filter (where method = 'BELI_BARU'),
      'servis_cost', coalesce(sum(estimated_cost) filter (where method = 'SERVIS'), 0),
      'beli_cost', coalesce(sum(estimated_cost) filter (where method = 'BELI_BARU'), 0)
    ) from hd),
  'monthly', (select jsonb_agg(jsonb_build_object('month', m, 'count',
                 (select count(*) from yr where extract(month from damaged_on) = m)) order by m)
              from generate_series(1, 12) m),
  'by_category', (select coalesce(jsonb_agg(x order by (x->>'count')::int desc), '[]'::jsonb) from (
      select jsonb_build_object(
        'category', c.name,
        'count', count(yr.id),
        'servis', (select count(*) from hd where hd.category_name = c.name and hd.method = 'SERVIS'),
        'beli_baru', (select count(*) from hd where hd.category_name = c.name and hd.method = 'BELI_BARU'),
        'cost', (select coalesce(sum(estimated_cost), 0) from hd where hd.category_name = c.name)
      ) as x
      from categories c left join yr on yr.category_id = c.id
      group by c.id, c.name having count(yr.id) > 0) s),
  'by_building', (select coalesce(jsonb_agg(jsonb_build_object('building', building_name, 'count', n) order by n desc), '[]'::jsonb)
                  from (select building_name, count(*) as n from yr group by building_name) s),
  'items', (select coalesce(jsonb_agg(jsonb_build_object(
        'item_name', i.item_name, 'category', i.category_name, 'location', i.location,
        'report_count', i.report_count, 'reopen_count', i.reopen_count, 'open_count', i.open_count,
        'last_damaged_on', i.last_damaged_on,
        'servis_count', coalesce(h.servis_count, 0), 'beli_count', coalesce(h.beli_count, 0),
        'servis_cost', coalesce(h.servis_cost, 0), 'beli_cost', coalesce(h.beli_cost, 0),
        'vendors', h.vendors,
        'suggest_replace', coalesce(h.servis_count, 0) >= 3
      ) order by i.report_count desc, coalesce(h.servis_count, 0) desc, i.item_name), '[]'::jsonb)
      from items i left join item_h h on h.item_key = i.item_key)
)
$$;

-- =====================================================================
-- Keamanan: RLS aktif tanpa policy (hanya service_role yang bisa akses)
-- =====================================================================
alter table app_users      enable row level security;
alter table categories     enable row level security;
alter table buildings      enable row level security;
alter table floors         enable row level security;
alter table rooms          enable row level security;
alter table assets         enable row level security;
alter table reports        enable row level security;
alter table handlings      enable row level security;
alter table followups      enable row level security;
alter table report_media   enable row level security;
alter table status_history enable row level security;
alter table comments       enable row level security;
alter table votes          enable row level security;
alter table renovations    enable row level security;

do $$
declare r text;
begin
  -- Peran anon/authenticated hanya ada di Supabase; lewati bila tidak ada.
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on v_reports from %I', r);
      execute format('revoke execute on function fr_insert_media(bigint, text, bigint, jsonb, bigint, bigint) from %I', r);
      execute format('revoke execute on function fr_create_report(bigint, boolean, bigint, bigint, text, smallint, text, text, date, jsonb) from %I', r);
      execute format('revoke execute on function fr_save_handling(bigint, bigint, text, text, integer, date, date, numeric, text, text) from %I', r);
      execute format('revoke execute on function fr_complete_report(bigint, bigint, text, jsonb) from %I', r);
      execute format('revoke execute on function fr_followup(bigint, bigint, text, text, jsonb) from %I', r);
      execute format('revoke execute on function fr_stats(integer) from %I', r);
    end if;
  end loop;
end $$;

revoke execute on function fr_insert_media(bigint, text, bigint, jsonb, bigint, bigint) from public;
revoke execute on function fr_create_report(bigint, boolean, bigint, bigint, text, smallint, text, text, date, jsonb) from public;
revoke execute on function fr_save_handling(bigint, bigint, text, text, integer, date, date, numeric, text, text) from public;
revoke execute on function fr_complete_report(bigint, bigint, text, jsonb) from public;
revoke execute on function fr_followup(bigint, bigint, text, text, jsonb) from public;
revoke execute on function fr_stats(integer) from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant usage on schema public to service_role;
    grant all on all tables in schema public to service_role;
    grant all on all sequences in schema public to service_role;
    grant execute on all functions in schema public to service_role;
  end if;
end $$;

-- search_path tetap untuk semua fungsi (saran Supabase Security Advisor:
-- function_search_path_mutable). Aman dijalankan ulang.
alter function fr_next_report_code() set search_path = public, pg_temp;
alter function fr_today() set search_path = public, pg_temp;
alter function fr_reports_sync_location() set search_path = public, pg_temp;
alter function fr_insert_media(bigint, text, bigint, jsonb, bigint, bigint) set search_path = public, pg_temp;
alter function fr_create_report(bigint, boolean, bigint, bigint, text, smallint, text, text, date, jsonb) set search_path = public, pg_temp;
alter function fr_save_handling(bigint, bigint, text, text, integer, date, date, numeric, text, text) set search_path = public, pg_temp;
alter function fr_complete_report(bigint, bigint, text, jsonb) set search_path = public, pg_temp;
alter function fr_followup(bigint, bigint, text, text, jsonb) set search_path = public, pg_temp;
alter function fr_stats(integer) set search_path = public, pg_temp;

-- =====================================================================
-- Status "ditolak" (admin menolak laporan dengan alasan) + reset password lewat admin
-- Aman dijalankan ulang.
-- =====================================================================
alter table reports drop constraint if exists reports_status_check;
alter table reports add constraint reports_status_check
  check (status in ('menunggu', 'diproses', 'perlu_konfirmasi', 'selesai', 'dibuka_ulang', 'ditolak'));

-- Tolak laporan: alasan wajib, tercatat di riwayat status (dibaca sebagai alasan penolakan)
create or replace function fr_reject_report(p_report_id bigint, p_admin_id bigint, p_reason text)
returns void language plpgsql set search_path = public, pg_temp as $$
declare v_status text;
begin
  select status into v_status from reports where id = p_report_id for update;
  if v_status is null then raise exception 'Laporan tidak ditemukan' using errcode = 'P0002'; end if;
  if v_status not in ('menunggu', 'diproses', 'dibuka_ulang') then
    raise exception 'Hanya laporan yang belum selesai yang bisa ditolak' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then
    raise exception 'Tulis alasan penolakan (min. 5 karakter)' using errcode = '22023';
  end if;
  update reports set status = 'ditolak', updated_at = now() where id = p_report_id;
  insert into status_history (report_id, from_status, to_status, note, actor_id)
  values (p_report_id, v_status, 'ditolak', left(btrim(p_reason), 500), p_admin_id);
end $$;

-- Batalkan penolakan: laporan kembali ke antrian sebagai "menunggu"
create or replace function fr_unreject_report(p_report_id bigint, p_admin_id bigint)
returns void language plpgsql set search_path = public, pg_temp as $$
declare v_status text;
begin
  select status into v_status from reports where id = p_report_id for update;
  if v_status is null then raise exception 'Laporan tidak ditemukan' using errcode = 'P0002'; end if;
  if v_status <> 'ditolak' then raise exception 'Laporan ini tidak berstatus ditolak' using errcode = '22023'; end if;
  update reports set status = 'menunggu', updated_at = now() where id = p_report_id;
  insert into status_history (report_id, from_status, to_status, note, actor_id)
  values (p_report_id, 'ditolak', 'menunggu', 'Penolakan dibatalkan admin', p_admin_id);
end $$;

-- password_resets: dari fitur lupa password yang sudah dihapus dari aplikasi (tidak dipakai lagi;
-- dibiarkan supaya schema tetap cocok dengan database yang sudah berjalan). Kode hanya disimpan sebagai HMAC.
create table if not exists password_resets (
  id            bigint generated always as identity primary key,
  user_id       bigint not null references app_users(id) on delete cascade,
  contact       text check (contact is null or char_length(contact) <= 120),
  status        text not null default 'menunggu'
                check (status in ('menunggu', 'dikirim', 'dipakai', 'ditolak', 'kedaluwarsa')),
  code_hash     text,
  attempts      integer not null default 0,
  requested_at  timestamptz not null default now(),
  issued_at     timestamptz,
  issued_by     bigint references app_users(id) on delete set null,
  expires_at    timestamptz,
  used_at       timestamptz
);
create index if not exists idx_password_resets_user on password_resets(user_id, requested_at desc);
create index if not exists idx_password_resets_status on password_resets(status);
alter table password_resets enable row level security;

do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on password_resets from %I', r);
      execute format('revoke execute on function fr_reject_report(bigint, bigint, text) from %I', r);
      execute format('revoke execute on function fr_unreject_report(bigint, bigint) from %I', r);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on password_resets to service_role;
    grant execute on function fr_reject_report(bigint, bigint, text) to service_role;
    grant execute on function fr_unreject_report(bigint, bigint) to service_role;
  end if;
end $$;
revoke execute on function fr_reject_report(bigint, bigint, text) from public;
revoke execute on function fr_unreject_report(bigint, bigint) from public;

-- =====================================================================
-- Otomasi: laporan "perlu_konfirmasi" yang tidak dikonfirmasi pelapor dalam N hari
-- otomatis menjadi "selesai" (laporan tetap ada, tercatat di riwayat oleh Sistem).
-- =====================================================================
create table if not exists automation_runs (
  id            bigint generated always as identity primary key,
  ran_at        timestamptz not null default now(),
  trigger       text not null check (trigger in ('jadwal', 'manual')),
  actor_id      bigint references app_users(id) on delete set null,
  closed_count  integer not null default 0,
  codes         text[] not null default '{}'
);
create table if not exists automation_state (
  id            integer primary key default 1 check (id = 1),
  last_run_at   timestamptz,
  last_trigger  text
);
alter table automation_runs  enable row level security;
alter table automation_state enable row level security;

create or replace function fr_auto_close_reports(p_days integer default 7, p_trigger text default 'jadwal', p_actor bigint default null)
returns jsonb language plpgsql set search_path = public, pg_temp as $$
declare v_rec record; v_codes text[] := '{}';
begin
  for v_rec in
    select r.id, r.code from reports r
    where r.status = 'perlu_konfirmasi'
      and coalesce((select max(h.created_at) from status_history h
                    where h.report_id = r.id and h.to_status = 'perlu_konfirmasi'), r.updated_at)
          < now() - make_interval(days => p_days)
    order by r.id
    for update of r skip locked
  loop
    update reports set status = 'selesai', resolved_at = now() where id = v_rec.id;
    insert into status_history (report_id, from_status, to_status, note, actor_id)
    values (v_rec.id, 'perlu_konfirmasi', 'selesai',
            format('Otomatis selesai: pelapor tidak mengonfirmasi dalam %s hari', p_days), null);
    v_codes := v_codes || v_rec.code;
  end loop;
  insert into automation_state (id, last_run_at, last_trigger) values (1, now(), p_trigger)
  on conflict (id) do update set last_run_at = excluded.last_run_at, last_trigger = excluded.last_trigger;
  -- Jalankan terjadwal tanpa hasil tidak dicatat supaya riwayat tidak penuh baris kosong
  if array_length(v_codes, 1) > 0 or p_trigger = 'manual' then
    insert into automation_runs (trigger, actor_id, closed_count, codes)
    values (p_trigger, p_actor, coalesce(array_length(v_codes, 1), 0), v_codes);
  end if;
  return jsonb_build_object('closed', coalesce(array_length(v_codes, 1), 0), 'codes', to_jsonb(v_codes));
end $$;

-- Info jadwal pg_cron untuk halaman Otomasi (cron.job tidak terekspos lewat API)
create or replace function fr_automation_info() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v jsonb;
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$select jsonb_build_object('scheduled', true, 'schedule', schedule, 'active', active)
               from cron.job where jobname = 'fastrep-auto-selesai'$q$ into v;
  end if;
  return coalesce(v, jsonb_build_object('scheduled', false));
end $$;

do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on automation_runs, automation_state from %I', r);
      execute format('revoke execute on function fr_auto_close_reports(integer, text, bigint) from %I', r);
      execute format('revoke execute on function fr_automation_info() from %I', r);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on automation_runs, automation_state to service_role;
    grant execute on function fr_auto_close_reports(integer, text, bigint) to service_role;
    grant execute on function fr_automation_info() to service_role;
  end if;
end $$;
revoke execute on function fr_auto_close_reports(integer, text, bigint) from public;
revoke execute on function fr_automation_info() from public;

-- Jadwal tiap jam (menit ke-7). Di Postgres tanpa pg_cron (mis. lokal) bagian ini dilewati;
-- otomasi tetap bisa dijalankan manual dari menu Otomasi.
do $$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise notice 'pg_cron tidak tersedia: %', sqlerrm;
  end;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('fastrep-auto-selesai', '7 * * * *', 'select public.fr_auto_close_reports(7, ''jadwal'', null)');
  end if;
end $$;

-- =====================================================================
-- Laporan ganda (status "digabung"), ikuti laporan, dan blokir pengguna. Aman dijalankan ulang.
-- =====================================================================
alter table reports drop constraint if exists reports_status_check;
alter table reports add constraint reports_status_check
  check (status in ('menunggu', 'diproses', 'perlu_konfirmasi', 'selesai', 'dibuka_ulang', 'ditolak', 'digabung'));

-- (tabel report_merges & report_follows didefinisikan sebelum view v_reports)

-- Blokir pengguna (laporan iseng/spam): is_active = false + alasan, tercatat siapa & kapan
alter table app_users add column if not exists blocked_at     timestamptz;
alter table app_users add column if not exists blocked_reason text check (blocked_reason is null or char_length(blocked_reason) <= 300);
alter table app_users add column if not exists blocked_by     bigint references app_users(id) on delete set null;
-- Terakhir memakai aplikasi (diperbarui saat login dan paling sering tiap 15 menit selama sesi berjalan)
alter table app_users add column if not exists last_seen_at   timestamptz;

alter table report_merges  enable row level security;
alter table report_follows enable row level security;


-- Gabungkan laporan ganda ke laporan utama (ruangan yang sama). Suara dukungan ikut dipindahkan,
-- laporan yang sudah digabung ke laporan ganda ini ikut pindah ke laporan utama (tidak berantai).
create or replace function fr_merge_report(p_report_id bigint, p_into_id bigint, p_admin_id bigint, p_note text)
returns void language plpgsql set search_path = public, pg_temp as $$
declare v_src reports%rowtype; v_dst reports%rowtype; v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if p_report_id = p_into_id then raise exception 'Laporan tidak bisa digabung ke dirinya sendiri' using errcode = '22023'; end if;
  perform 1 from reports where id in (p_report_id, p_into_id) order by id for update;
  select * into v_src from reports where id = p_report_id;
  select * into v_dst from reports where id = p_into_id;
  if v_src.id is null or v_dst.id is null then raise exception 'Laporan tidak ditemukan' using errcode = 'P0002'; end if;
  if v_src.status not in ('menunggu', 'diproses', 'dibuka_ulang') then
    raise exception 'Hanya laporan yang masih aktif (menunggu, diproses, dilaporkan ulang) yang bisa digabungkan' using errcode = '22023';
  end if;
  if v_dst.status not in ('menunggu', 'diproses', 'dibuka_ulang', 'perlu_konfirmasi') then
    raise exception 'Laporan utama harus masih aktif' using errcode = '22023';
  end if;
  if v_src.room_id <> v_dst.room_id then
    raise exception 'Hanya laporan di ruangan yang sama yang bisa digabungkan' using errcode = '22023';
  end if;

  update report_merges set into_id = p_into_id where into_id = p_report_id;
  insert into votes (report_id, user_id, option)
    select p_into_id, v.user_id, v.option from votes v
     where v.report_id = p_report_id and v.user_id <> v_dst.reporter_id
  on conflict (report_id, user_id) do nothing;
  insert into report_follows (report_id, user_id)
    select p_into_id, f.user_id from report_follows f
     where f.report_id = p_report_id and f.user_id <> v_dst.reporter_id
  on conflict do nothing;

  insert into report_merges (report_id, into_id, prev_status, merged_by, note)
  values (p_report_id, p_into_id, v_src.status, p_admin_id, v_note);
  update reports set status = 'digabung', updated_at = now() where id = p_report_id;
  insert into status_history (report_id, from_status, to_status, note, actor_id)
  values (p_report_id, v_src.status, 'digabung',
          format('Digabung ke %s karena melaporkan kerusakan yang sama', v_dst.code) || coalesce('. ' || v_note, ''), p_admin_id);
  insert into status_history (report_id, from_status, to_status, note, actor_id)
  values (p_into_id, v_dst.status, v_dst.status, format('Laporan %s digabung ke laporan ini', v_src.code), p_admin_id);
end $$;

-- Batalkan penggabungan: status kembali seperti sebelum digabung
create or replace function fr_unmerge_report(p_report_id bigint, p_admin_id bigint)
returns void language plpgsql set search_path = public, pg_temp as $$
declare v_m report_merges%rowtype; v_status text; v_src_code text; v_dst reports%rowtype;
begin
  select status, code into v_status, v_src_code from reports where id = p_report_id for update;
  if v_status is null then raise exception 'Laporan tidak ditemukan' using errcode = 'P0002'; end if;
  select * into v_m from report_merges where report_id = p_report_id;
  if v_status <> 'digabung' or v_m.report_id is null then
    raise exception 'Laporan ini tidak sedang digabung' using errcode = '22023';
  end if;
  select * into v_dst from reports where id = v_m.into_id;
  delete from report_merges where report_id = p_report_id;
  update reports set status = v_m.prev_status, updated_at = now() where id = p_report_id;
  insert into status_history (report_id, from_status, to_status, note, actor_id)
  values (p_report_id, 'digabung', v_m.prev_status, format('Penggabungan dibatalkan: dipisahkan dari %s', v_dst.code), p_admin_id);
  insert into status_history (report_id, from_status, to_status, note, actor_id)
  values (v_m.into_id, v_dst.status, v_dst.status, format('Laporan %s dipisahkan dari laporan ini', v_src_code), p_admin_id);
end $$;

do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on report_merges, report_follows from %I', r);
      execute format('revoke execute on function fr_merge_report(bigint, bigint, bigint, text) from %I', r);
      execute format('revoke execute on function fr_unmerge_report(bigint, bigint) from %I', r);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on report_merges, report_follows to service_role;
    grant execute on function fr_merge_report(bigint, bigint, bigint, text) to service_role;
    grant execute on function fr_unmerge_report(bigint, bigint) to service_role;
  end if;
end $$;
revoke execute on function fr_merge_report(bigint, bigint, bigint, text) from public;
revoke execute on function fr_unmerge_report(bigint, bigint) from public;

-- =====================================================================
-- Petugas sarpras per gedung & lantai (kontak WhatsApp/telepon) + petugas yang mengerjakan penanganan.
-- Aman dijalankan ulang.
-- =====================================================================
create table if not exists officers (
  id           bigint generated always as identity primary key,
  full_name    text not null check (char_length(btrim(full_name)) between 3 and 100),
  phone        text not null check (phone ~ '^0[0-9]{8,14}$'),   -- disimpan angka saja, mis. 085777293710
  building_id  bigint references buildings(id) on delete set null,
  note         text check (note is null or char_length(note) <= 200),
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
-- Satu petugas bisa memegang beberapa lantai (mis. lantai 1 dan 2)
create table if not exists officer_floors (
  officer_id  bigint not null references officers(id) on delete cascade,
  floor_id    bigint not null references floors(id) on delete cascade,
  primary key (officer_id, floor_id)
);
create index if not exists idx_officer_floors_floor on officer_floors(floor_id);
-- Petugas yang mengerjakan penanganan (opsional)
alter table handlings add column if not exists officer_id bigint references officers(id) on delete set null;

alter table officers       enable row level security;
alter table officer_floors enable row level security;
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on officers, officer_floors from %I', r);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on officers, officer_floors to service_role;
  end if;
end $$;
