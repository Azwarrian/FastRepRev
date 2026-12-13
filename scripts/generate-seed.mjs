// Membuat supabase/seed.sql: master lokasi, akun, data lama (FR-0001), dan data contoh 2025–2026.
// Jalankan: node scripts/generate-seed.mjs   (deterministik kecuali salt hash password)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword } from '../lib/password.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const out = [];
const q = (v) => (v === null || v === undefined ? 'null' : typeof v === 'number' || typeof v === 'boolean' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const row = (vals) => `(${vals.map(q).join(', ')})`;
function insert(table, cols, rows, override = true) {
  if (!rows.length) return;
  out.push(`insert into ${table} (${cols.join(', ')})${override ? ' overriding system value' : ''} values\n  ${rows.map(row).join(',\n  ')};\n`);
}

// PRNG deterministik
let s = 20261211;
const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const between = (a, b) => a + Math.floor(rnd() * (b - a + 1));

// ---------- Kategori ----------
const categories = [
  [1, 'listrik', 'Listrik', 1], [2, 'ac', 'AC & pendingin', 2], [3, 'furnitur', 'Furnitur', 3],
  [4, 'elektronik', 'Komputer & elektronik', 4], [5, 'sanitasi', 'Air & sanitasi', 5],
  [6, 'bangunan', 'Bangunan', 6], [7, 'lainnya', 'Lainnya', 8], [8, 'mekanikal', 'Lift & mekanikal', 7],
];
const CAT = Object.fromEntries(categories.map((c) => [c[1], c[0]]));

// ---------- Lokasi bertingkat: Kampus UIN — Fakultas Sains & Teknologi ----------
// Gedung A: 7 lantai. Lantai 1 berupa taman/area terbuka (tanpa ruang kelas);
//   lantai 2–7 masing-masing 24 ruang bernomor N001–N024 (mis. 2001–2024).
// Gedung B (Lab PLT): 6 lantai, masing-masing 8 ruang bernomor N01–N08 (101–108, 201–208, ...).
// Setiap lantai di kedua gedung punya toilet laki-laki & perempuan.
const ITEMS = {
  kelas: [['Proyektor', 'elektronik'], ['AC Split', 'ac'], ['Kursi Kuliah', 'furnitur'], ['Papan Tulis', 'furnitur'], ['Lampu Ruangan', 'listrik'], ['Stop Kontak', 'listrik']],
  lab: [['Komputer Lab', 'elektronik'], ['Proyektor', 'elektronik'], ['AC Split', 'ac'], ['Meja Praktikum', 'furnitur'], ['Lampu Ruangan', 'listrik'], ['Stop Kontak', 'listrik']],
  theater: [['Proyektor Theater', 'elektronik'], ['Sound System', 'elektronik'], ['Mikrofon', 'elektronik'], ['AC Central', 'ac'], ['Kursi Theater', 'furnitur'], ['Lampu Panggung', 'listrik']],
  toilet: [['Kloset', 'sanitasi'], ['Wastafel', 'sanitasi'], ['Kran Air', 'sanitasi'], ['Pintu Bilik', 'bangunan'], ['Lampu Toilet', 'listrik'], ['Exhaust Fan', 'listrik']],
  musholla: [['Karpet Sajadah', 'lainnya'], ['Kran Wudhu', 'sanitasi'], ['AC Split', 'ac'], ['Lampu Musholla', 'listrik'], ['Rak Mukena & Al-Qur\'an', 'furnitur']],
  kantor: [['Komputer', 'elektronik'], ['Printer', 'elektronik'], ['AC Split', 'ac'], ['Meja Kerja', 'furnitur'], ['Kursi Kerja', 'furnitur'], ['Lampu Ruangan', 'listrik']],
  gym: [['Treadmill', 'mekanikal'], ['Sepeda Statis', 'mekanikal'], ['Rak Dumbbell', 'furnitur'], ['Bench Press', 'furnitur'], ['Cermin Dinding', 'bangunan'], ['AC Split', 'ac'], ['Lampu Ruangan', 'listrik']],
  taman: [['Lampu Taman', 'listrik'], ['Bangku Taman', 'furnitur'], ['Kran Siram Taman', 'sanitasi'], ['Paving & Jalan Setapak', 'bangunan']],
};
const toilets = (fl) => [[`WC-L${fl}`, 'Toilet Laki-laki', ITEMS.toilet], [`WC-P${fl}`, 'Toilet Perempuan', ITEMS.toilet]];
const numbered = (fl, count, pad, kind) => Array.from({ length: count }, (_, i) => {
  const no = `${fl}${String(i + 1).padStart(pad, '0')}`;
  return [no, `Ruang ${no}`, ITEMS[kind]];
});

const gedungAFloors = [];
for (let fl = 1; fl <= 7; fl++) {
  const rms = [];
  if (fl === 1) {
    rms.push(['TAMAN', 'Taman & Area Terbuka', ITEMS.taman]);
    rms.push(['LIFT-A', 'Area Lift', [['Lift A1', 'mekanikal'], ['Lift A2', 'mekanikal']]]);
    rms.push(['MSH-1', 'Musholla', ITEMS.musholla]);
  } else {
    rms.push(...numbered(fl, 24, 3, 'kelas'));
  }
  if (fl === 2) {
    rms.push(['MSH-2', 'Musholla', ITEMS.musholla]);
    rms.push(['TU', 'Tata Usaha', ITEMS.kantor]);
    rms.push(['ADM', 'Ruang Administrasi', ITEMS.kantor]);
    rms.push(['DEKAN', 'Ruang Kepala Dekanat', ITEMS.kantor]);
  }
  if (fl === 5) rms.push(['MSH-5P', 'Musholla Perempuan', ITEMS.musholla]);
  if ([2, 4, 6].includes(fl)) {
    rms.push([`TH-${fl}A`, `Theater ${fl}A`, ITEMS.theater]);
    rms.push([`TH-${fl}B`, `Theater ${fl}B`, ITEMS.theater]);
  }
  if (fl === 7) rms.push(['GYM', 'Gym', ITEMS.gym]);
  rms.push(...toilets(fl));
  gedungAFloors.push([`Lantai ${fl}`, fl, rms]);
}

const gedungBFloors = [];
for (let fl = 1; fl <= 6; fl++) {
  const rms = numbered(fl, 8, 2, 'lab');
  if (fl === 1) rms.push(['LIFT-B', 'Area Lift', [['Lift B1', 'mekanikal']]]);
  rms.push(...toilets(fl));
  gedungBFloors.push([`Lantai ${fl}`, fl, rms]);
}

const locationTree = [
  ['A', 'Gedung A', gedungAFloors],
  ['B', 'Gedung B (Lab PLT)', gedungBFloors],
];

const buildings = [], floors = [], rooms = [], assets = [];
let fid = 0, rid = 0, aid = 0;
locationTree.forEach(([code, name, fls], bi) => {
  const bid = bi + 1;
  buildings.push([bid, code, name, bi + 1, true]);
  fls.forEach(([fname, level, rms]) => {
    fid += 1;
    floors.push([fid, bid, fname, level]);
    rms.forEach(([rcode, rname, items]) => {
      rid += 1;
      rooms.push([rid, fid, rcode, rname]);
      items.forEach(([iname, cat]) => {
        aid += 1;
        assets.push([aid, rid, CAT[cat], iname, `INV-${code}-${String(aid).padStart(4, '0')}`, true]);
      });
    });
  });
});
const roomAt = (bcode, level, rcode) => {
  const b = buildings.find((x) => x[1] === bcode);
  const f = floors.find((x) => x[1] === b[0] && x[3] === level);
  return rooms.find((r) => r[1] === f[0] && r[2] === rcode);
};

// ---------- Pengguna ----------
const demoHash = hashPassword('fastrep123');
const users = [
  // Akun dari database lama (SQLite Django) — hash lama tetap bisa dipakai login
  [1, 'admin', 'Administrator', 'pbkdf2_sha256$1000000$GiS0YaNmMwe5vnchDVAMah$oegtibfj9lGSeypC1hRXO144he7K3C3BmOm7MRHp+5g=', 'admin', true, '2026-12-04 23:36:51+07'],
  [2, 'Azury', 'Azwar Riansyah', 'pbkdf2_sha256$1000000$twoKp4Ma7L3zuBMzgVcrj8$9UxfediFVRehwB84r3HSUsE6OW736XZI2MWlVQ0Mhso=', 'user', true, '2026-12-05 00:08:30+07'],
  // Akun contoh (password: fastrep123)
  [3, 'sarpras', 'Staf Sarpras', demoHash, 'admin', true, '2025-01-06 08:00:00+07'],
  [4, 'budi', 'Budi Santoso', demoHash, 'user', true, '2025-01-10 09:00:00+07'],
  [5, 'sari', 'Sari Wulandari', demoHash, 'user', true, '2025-02-03 10:00:00+07'],
  [6, 'rina', 'Rina Oktaviani', demoHash, 'user', true, '2025-02-14 13:00:00+07'],
  [7, 'dimas', 'Dimas Prasetyo', demoHash, 'user', true, '2025-03-01 08:30:00+07'],
  [8, 'fajar', 'Fajar Nugraha', demoHash, 'user', true, '2025-03-12 11:00:00+07'],
];
const reporterIds = [2, 4, 5, 6, 7, 8];
const voterIds = [2, 4, 5, 6, 7, 8];

// ---------- Laporan ----------
const assetsById = Object.fromEntries(assets.map((a) => [a[0], a]));
const assetByName = (bcode, level, roomCode, name) => {
  const room = roomAt(bcode, level, roomCode);
  return assets.find((a) => a[1] === room[0] && a[3] === name);
};
const DESC = {
  elektronik: ['Tidak mau menyala sama sekali.', 'Gambar berkedip lalu mati sendiri.', 'Warna layar kekuningan, lampu indikator merah.', 'Kabel HDMI tidak terbaca.'],
  ac: ['Tidak dingin, hanya keluar angin.', 'Menetes air ke lantai.', 'Bunyi kasar saat menyala.', 'Remote tidak merespons, unit mati.'],
  furnitur: ['Kaki patah, tidak bisa dipakai.', 'Sandaran lepas.', 'Engsel rusak.', 'Permukaan retak dan tajam.'],
  listrik: ['Lampu mati total.', 'Berkedip terus-menerus.', 'Stop kontak longgar dan berbau gosong.', 'MCB sering turun.'],
  sanitasi: ['Air tidak mengalir.', 'Bocor di sambungan pipa.', 'Tersumbat.', 'Kran patah.'],
  bangunan: ['Plafon rembes saat hujan.', 'Retak memanjang di dinding.', 'Pintu macet tidak bisa ditutup.'],
  mekanikal: ['Berhenti di antara lantai.', 'Pintu tidak menutup sempurna.', 'Bunyi gesekan keras.'],
  lainnya: ['Sobek dan perlu diganti.'],
};
const VENDORS = {
  elektronik: ['PT Sinar Elektronik', 'CV Teknik Mandiri', null], ac: ['Bengkel AC Sejuk Jaya', 'CV Dingin Prima', null],
  furnitur: ['Toko Furnitur Abadi', null], listrik: ['CV Teknik Mandiri', 'UD Listrik Terang', null],
  sanitasi: ['CV Tirta Plumbing', null], bangunan: ['CV Bangun Karya', null], mekanikal: ['PT Lift Indo Servis'], lainnya: [null],
};
const DURATIONS = [['1-2_hari', 2], ['3-7_hari', 7], ['1-2_minggu', 14], ['2-4_minggu', 28]];
const fmt = (d) => d.toISOString().slice(0, 10);
const addDays = (d, n) => new Date(d.getTime() + n * 86400000);
const TODAY = new Date('2026-12-11T00:00:00+07:00');

const reports = [], handlings = [], followups = [], history = [], comments = [], votes = [], media = [];
let repId = 0, hId = 0, fuId = 0, histId = 0, cmId = 0;

// Laporan lama FR-0001 (dari database SQLite versi Django) — foto diunggah via scripts/import-legacy-media.mjs
repId = 1;
// Lokasi lama "5003" = Gedung A, Lantai 5, Ruang 5003
const legacyRoom = roomAt('A', 5, '5003');
reports.push([1, 'FR-0001', 2, false, 1, legacyRoom[1], legacyRoom[0], null, 'TV', 4,
  'Layarnya Bluescreen', 'tinggi', '2026-12-05', 'menunggu', 0, null, '2026-12-05 00:09:13+07', '2026-12-05 00:09:13+07']);
history.push([++histId, 1, null, 'menunggu', 'Laporan dibuat (diimpor dari sistem lama)', 2, '2026-12-05 00:09:13+07']);

// Barang "sering rusak" sengaja dibuat berulang supaya statistik bermakna
const hotspots = [
  [assetByName('A', 2, '2001', 'Proyektor'), 5, 2026],
  [assetByName('A', 4, 'TH-4A', 'AC Central'), 3, 2026],
  [assetByName('A', 1, 'LIFT-A', 'Lift A1'), 3, 2026],
  [assetByName('B', 1, '101', 'Komputer Lab'), 3, 2026],
  [assetByName('A', 3, 'WC-P3', 'Kloset'), 2, 2026],
  [assetByName('A', 2, '2001', 'Proyektor'), 2, 2025],
  [assetByName('A', 7, 'GYM', 'Treadmill'), 2, 2025],
];
const plan = [];
hotspots.forEach(([asset, n, year]) => { for (let i = 0; i < n; i++) plan.push([asset, year]); });
const pool = assets;
for (let i = 0; i < 38; i++) plan.push([pick(pool), 2026]);
for (let i = 0; i < 18; i++) plan.push([pick(pool), 2025]);

// Tanggal tersebar sepanjang tahun, diurutkan supaya nomor tiket kronologis
// Laporan terbaru (3 minggu terakhir) supaya antrian admin & beranda terisi
for (let i = 0; i < 10; i++) plan.push([pick(pool), 'recent']);
const dated = plan.map(([asset, year]) => {
  if (year === 'recent') return { asset, d: addDays(TODAY, -between(0, 20)) };
  let d = new Date(Date.UTC(year, between(0, 11), between(1, 28), between(1, 10)));
  if (d > TODAY) d = addDays(TODAY, -between(1, 30));
  return { asset, d };
}).sort((a, b) => a.d - b.d);

dated.forEach(({ asset, d }, idx) => {
  repId += 1;
  const id = repId;
  const code = `FR-${String(id).padStart(4, '0')}`;
  const room = rooms.find((r) => r[0] === asset[1]);
  const floor = floors.find((f) => f[0] === room[1]);
  const catCode = categories.find((c) => c[0] === asset[2])[1];
  const reporter = pick(reporterIds.filter((u) => u !== 2 || d > new Date('2026-12-05')));
  const age = (TODAY - d) / 86400000;
  const urgency = pick(['rendah', 'sedang', 'sedang', 'tinggi']);
  const anon = rnd() < 0.3;
  const created = new Date(d.getTime() + between(0, 6) * 3600000);

  // Tentukan alur status berdasarkan umur laporan
  let status = 'menunggu';
  if (age > 40) status = rnd() < 0.85 ? 'selesai' : 'perlu_konfirmasi';
  else if (age > 14) status = pick(['diproses', 'perlu_konfirmasi', 'selesai', 'selesai']);
  else if (age > 4) status = pick(['menunggu', 'diproses', 'diproses']);
  // Proyektor A101 2026: selalu diservis lalu selesai (kecuali yang terakhir)
  const reopen = (status === 'selesai' && rnd() < 0.12) || (age > 14 && age < 40 && status === 'diproses' && rnd() < 0.5) ? 1 : 0;
  if (reopen && age < 60) status = 'dibuka_ulang';

  const hist = (from, to, note, actor, at) => history.push([++histId, id, from, to, note, actor, at.toISOString()]);
  hist(null, 'menunggu', 'Laporan dibuat', reporter, created);

  let resolvedAt = null;
  const admin = pick([1, 3]);
  const doHandling = (startAt, completed, from) => {
    hId += 1;
    const isReplaceable = ['furnitur', 'listrik', 'sanitasi', 'lainnya'].includes(catCode);
    const forceServis = asset[3] === 'Proyektor' || asset[3].startsWith('Lift');
    const method = forceServis ? 'SERVIS' : (isReplaceable ? (rnd() < 0.55 ? 'BELI_BARU' : 'SERVIS') : (rnd() < 0.25 ? 'BELI_BARU' : 'SERVIS'));
    const [dur, days] = method === 'SERVIS' ? pick(DURATIONS) : [null, null];
    const started = fmt(startAt);
    const eta = method === 'SERVIS' ? fmt(addDays(startAt, days)) : fmt(addDays(startAt, between(3, 10)));
    const cost = rnd() < 0.8 ? (method === 'SERVIS' ? between(3, 30) * 50000 : between(4, 60) * 100000) : null;
    const vendor = pick(VENDORS[catCode]);
    const doneAt = completed ? addDays(startAt, (days || 5) - between(0, 1)) : null;
    handlings.push([hId, id, method, dur, days, started, eta, cost, vendor,
      method === 'SERVIS' ? 'Unit dibawa ke teknisi.' : 'Pengadaan unit pengganti.', admin,
      startAt.toISOString(), (doneAt || startAt).toISOString(), doneAt ? doneAt.toISOString() : null,
      doneAt ? 'Sudah dicek dan berfungsi normal.' : null]);
    hist(from, 'diproses', method === 'SERVIS' ? 'Penanganan: diservis' : 'Penanganan: beli baru', admin, startAt);
    return doneAt;
  };

  if (status !== 'menunggu') {
    const start = addDays(created, between(1, 3));
    const completed = ['perlu_konfirmasi', 'selesai', 'dibuka_ulang'].includes(status);
    const done = doHandling(start, completed, 'menunggu');
    if (completed) {
      hist('diproses', 'perlu_konfirmasi', 'Perbaikan selesai, menunggu konfirmasi pelapor', admin, done);
      if (status === 'selesai' || status === 'dibuka_ulang') {
        const confAt = addDays(done, between(0, 2));
        if (reopen) {
          fuId += 1;
          followups.push([fuId, id, reporter, 'laporkan_ulang', 'Masih bermasalah setelah diperbaiki.', confAt.toISOString()]);
          hist('perlu_konfirmasi', 'dibuka_ulang', 'Dilaporkan kembali: masih rusak', reporter, confAt);
          if (status === 'selesai') {
            const s2 = addDays(confAt, 1);
            const d2 = doHandling(s2, true, 'dibuka_ulang');
            hist('diproses', 'perlu_konfirmasi', 'Perbaikan ulang selesai', admin, d2);
            const c2 = addDays(d2, 1);
            fuId += 1;
            followups.push([fuId, id, reporter, 'konfirmasi', 'Sekarang sudah normal.', c2.toISOString()]);
            hist('perlu_konfirmasi', 'selesai', 'Perbaikan dikonfirmasi', reporter, c2);
            resolvedAt = c2.toISOString();
          }
        } else {
          fuId += 1;
          followups.push([fuId, id, reporter, 'konfirmasi', '', confAt.toISOString()]);
          hist('perlu_konfirmasi', 'selesai', 'Perbaikan dikonfirmasi', reporter, confAt);
          resolvedAt = confAt.toISOString();
        }
      }
    }
  }

  reports.push([id, code, reporter, anon, floor[1], floor[0], room[0], asset[0], asset[3], asset[2],
    pick(DESC[catCode]), urgency, fmt(d), status, reopen, resolvedAt, created.toISOString(), created.toISOString()]);

  // Voting & komentar dari pengguna lain
  voterIds.filter((u) => u !== reporter).forEach((u) => {
    if (rnd() < 0.55) {
      const opt = urgency === 'tinggi' ? pick(['segera', 'segera', 'baru']) : pick(['segera', 'cukup', 'baru', 'cukup']);
      votes.push([id, u, opt, created.toISOString(), created.toISOString()]);
    }
  });
  if (rnd() < 0.5) {
    const lines = ['Saya juga mengalami hal yang sama kemarin.', 'Tolong dipercepat, dipakai untuk kuliah pagi.',
      'Sudah dilaporkan ke petugas lantai juga.', 'Kemarin sempat normal, sekarang rusak lagi.', 'Terima kasih sudah ditindaklanjuti.'];
    const n = between(1, 3);
    for (let k = 0; k < n; k++) {
      cmId += 1;
      comments.push([cmId, id, pick(voterIds.concat([1, 3])), pick(lines), addDays(created, k * 0.5 + 0.2).toISOString()]);
    }
  }
});

// ---------- Info renovasi ----------
const renovations = [
  [1, 'Perawatan Lift A2 Gedung A', 'Lift A2 Gedung A tidak beroperasi selama penggantian mesin. Gunakan Lift A1 atau tangga darurat.',
    1, 'Area Lift, Lantai 1', 'penting', '2026-12-08', '2026-12-22', true, 3],
  [2, 'Pengecatan ulang Theater 4A', 'Theater 4A ditutup sementara. Kegiatan dialihkan ke Theater 4B.',
    1, 'Theater 4A, Lantai 4', 'info', '2026-12-15', '2026-12-19', true, 1],
  [3, 'Penataan Taman Lantai 1 Gedung A', 'Sebagian area taman ditutup untuk penanaman ulang.', 1, 'Taman & Area Terbuka, Lantai 1', 'info', '2026-08-01', '2026-08-10', false, 3],
];

// ---------- Tulis SQL ----------
out.push(`-- =====================================================================
-- FastRep — data awal & contoh (dibuat oleh scripts/generate-seed.mjs)
-- Jalankan setelah schema.sql dan storage.sql. Aman dijalankan ulang di database
-- kosong; untuk mengulang dari nol jalankan supabase/reset.sql terlebih dahulu.
--
-- Akun:
--   admin    / admin123    (admin, dari database lama)
--   Azury    / (password lama tetap berlaku)
--   sarpras  / fastrep123  (admin contoh)
--   budi, sari, rina, dimas, fajar / fastrep123  (pengguna contoh)
-- =====================================================================
begin;
`);
insert('categories', ['id', 'code', 'name', 'sort'], categories);
insert('buildings', ['id', 'code', 'name', 'sort', 'is_active'], buildings);
insert('floors', ['id', 'building_id', 'name', 'level'], floors);
insert('rooms', ['id', 'floor_id', 'code', 'name'], rooms);
insert('assets', ['id', 'room_id', 'category_id', 'name', 'tag', 'is_active'], assets);
insert('app_users', ['id', 'username', 'full_name', 'password_hash', 'role', 'is_active', 'created_at'], users);
insert('reports', ['id', 'code', 'reporter_id', 'is_anonymous', 'building_id', 'floor_id', 'room_id', 'asset_id', 'item_name', 'category_id',
  'description', 'urgency', 'damaged_on', 'status', 'reopen_count', 'resolved_at', 'created_at', 'updated_at'], reports);
insert('handlings', ['id', 'report_id', 'method', 'service_duration', 'service_days', 'started_on', 'estimated_done_on', 'estimated_cost', 'vendor',
  'note', 'created_by', 'created_at', 'updated_at', 'completed_at', 'completion_note'], handlings);
insert('followups', ['id', 'report_id', 'user_id', 'action', 'note', 'created_at'], followups);
insert('status_history', ['id', 'report_id', 'from_status', 'to_status', 'note', 'actor_id', 'created_at'], history);
insert('comments', ['id', 'report_id', 'user_id', 'body', 'created_at'], comments);
insert('votes', ['report_id', 'user_id', 'option', 'created_at', 'updated_at'], votes, false);
insert('renovations', ['id', 'title', 'body', 'building_id', 'location_note', 'level', 'starts_on', 'ends_on', 'is_active', 'created_by'], renovations);

out.push(`-- Sinkronkan identity & nomor tiket setelah insert dengan id eksplisit
select setval(pg_get_serial_sequence('categories', 'id'), (select max(id) from categories));
select setval(pg_get_serial_sequence('buildings', 'id'), (select max(id) from buildings));
select setval(pg_get_serial_sequence('floors', 'id'), (select max(id) from floors));
select setval(pg_get_serial_sequence('rooms', 'id'), (select max(id) from rooms));
select setval(pg_get_serial_sequence('assets', 'id'), (select max(id) from assets));
select setval(pg_get_serial_sequence('app_users', 'id'), (select max(id) from app_users));
select setval(pg_get_serial_sequence('reports', 'id'), (select max(id) from reports));
select setval(pg_get_serial_sequence('handlings', 'id'), (select max(id) from handlings));
select setval(pg_get_serial_sequence('followups', 'id'), (select max(id) from followups));
select setval(pg_get_serial_sequence('status_history', 'id'), (select max(id) from status_history));
select setval(pg_get_serial_sequence('comments', 'id'), (select max(id) from comments));
select setval(pg_get_serial_sequence('renovations', 'id'), (select max(id) from renovations));
select setval('report_code_seq', (select max(id) from reports));

commit;
`);

fs.writeFileSync(path.join(root, 'supabase', 'seed.sql'), out.join('\n'));
console.log(`seed.sql: ${reports.length} laporan, ${handlings.length} penanganan, ${votes.length} vote, ${comments.length} komentar`);
