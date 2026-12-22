// Laporan: daftar (Beranda / Laporan Saya / Antrian admin), buat, detail, hapus.
import { HttpError, badRequest, conflict, forbidden, notFound } from '../http.js';
import { db, dbError, must } from '../supabase.js';
import { requireUser } from '../auth.js';
import { removeObjects, verifyUploads } from '../media.js';
import { officersForLocation } from './officers.js';
import { bool, int, isoDate, oneOf, text } from '../validate.js';

export const STATUSES = ['menunggu', 'diproses', 'perlu_konfirmasi', 'selesai', 'dibuka_ulang', 'ditolak', 'digabung'];
const STATUS_GROUPS = {
  aktif: ['menunggu', 'diproses', 'dibuka_ulang'],
  konfirmasi: ['perlu_konfirmasi'],
  selesai: ['selesai'],
  ditolak: ['ditolak'],
  digabung: ['digabung'],
};
// Laporan yang masih "hidup" untuk barang yang sama: dipakai peringatan laporan ganda & pencegahan dobel
const OPEN_STATUSES = ['menunggu', 'diproses', 'dibuka_ulang', 'perlu_konfirmasi'];
export const VOTE_OPTIONS = ['segera', 'cukup', 'baru'];
// Laporan "perlu konfirmasi" otomatis selesai bila pelapor diam selama sekian hari (fr_auto_close_reports, pg_cron tiap jam)
export const AUTO_CLOSE_DAYS = 7;

const LIST_COLUMNS = [
  'id', 'code', 'reporter_id', 'is_anonymous', 'item_name', 'urgency', 'damaged_on', 'status', 'reopen_count',
  'created_at', 'updated_at', 'resolved_at', 'description',
  'building_id', 'building_code', 'building_name', 'floor_name', 'room_name', 'room_code', 'category_id', 'category_code', 'category_name',
  'reporter_full_name', 'reporter_username', 'vote_segera', 'vote_cukup', 'vote_baru', 'vote_total', 'comment_count', 'media_count',
  'thumb_url', 'thumb_kind', 'handling_method', 'service_duration', 'service_days', 'handling_started_on', 'estimated_done_on',
  'handling_completed_at', 'asset_id', 'room_id', 'floor_id', 'video_count', 'reporter_avatar_url', 'item_report_count',
  'merged_into_code', 'merged_into_status', 'merged_count', 'merged_reporters',
].join(', ');

// Sembunyikan identitas pelapor sesuai pilihan anonim (admin tetap melihat untuk tindak lanjut)
export function presentReport(row, viewer) {
  const isMine = row.reporter_id === viewer.id;
  const isAdmin = viewer.role === 'admin';
  const out = {
    ...row,
    is_mine: isMine,
    // Koreksi data: pelapor selama laporan masih menunggu, admin kapan saja
    can_edit: isAdmin || (isMine && row.status === 'menunggu'),
    reporter_display: row.is_anonymous ? 'Anonim' : row.reporter_full_name,
    location: { building: row.building_name, building_code: row.building_code, floor: row.floor_name, room: row.room_name, room_code: row.room_code },
    votes: { segera: row.vote_segera, cukup: row.vote_cukup, baru: row.vote_baru, total: row.vote_total, mine: null },
    handling: row.handling_method ? {
      method: row.handling_method, service_duration: row.service_duration, service_days: row.service_days,
      started_on: row.handling_started_on, estimated_done_on: row.estimated_done_on, completed_at: row.handling_completed_at,
    } : null,
  };
  for (const k of ['vote_segera', 'vote_cukup', 'vote_baru', 'vote_total', 'handling_method', 'service_duration', 'service_days',
    'handling_started_on', 'estimated_done_on', 'handling_completed_at']) delete out[k];
  if (!isAdmin) {
    delete out.reporter_id;
    if (row.is_anonymous) {
      delete out.reporter_full_name;
      delete out.reporter_username;
    }
  }
  // Foto pelapor anonim tidak dikirim ke siapa pun (kartu & daftar selalu menampilkan "Anonim")
  if (row.is_anonymous && !isMine) delete out.reporter_avatar_url;
  return out;
}

async function attachMyVotes(rows, viewer) {
  if (!rows.length) return rows;
  const votes = must(await db().from('votes').select('report_id, option').eq('user_id', viewer.id).in('report_id', rows.map((r) => r.id)));
  const mine = new Map(votes.map((v) => [v.report_id, v.option]));
  rows.forEach((r) => { r.votes.mine = mine.get(r.id) || null; });
  return rows;
}

// Hapus karakter yang punya arti khusus di filter PostgREST .or()
const cleanSearch = (q) => String(q || '').replace(/[,()*%\\:"'.]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);

// Filter selain status dipakai bersama oleh daftar dan hitungan per status (facets)
function applyFilters(q, query, { scope, viewer, followIds }) {
  if (scope === 'mine') q = q.eq('reporter_id', viewer.id);
  // Beranda: laporan ganda yang sudah digabung tidak tampil (diwakili laporan utamanya)
  if (scope === 'feed') q = q.neq('status', 'digabung');
  if (scope === 'following') q = q.in('id', followIds.length ? followIds : [0]);
  if (query.building_id) q = q.eq('building_id', int(query.building_id, 'building_id', { min: 1 }));
  if (query.category_id) q = q.eq('category_id', int(query.category_id, 'category_id', { min: 1 }));
  if (query.urgency) q = q.eq('urgency', oneOf(query.urgency, 'urgency', ['rendah', 'sedang', 'tinggi']));
  const search = cleanSearch(query.q);
  if (search) {
    const like = `*${search}*`;
    q = q.or(`item_name.ilike.${like},code.ilike.${like},room_name.ilike.${like},building_name.ilike.${like}`);
  }
  return q;
}

function applyStatus(q, status) {
  if (!status) return q;
  if (STATUS_GROUPS[status]) return q.in('status', STATUS_GROUPS[status]);
  return q.eq('status', oneOf(status, 'status', STATUSES));
}

// Jumlah laporan per kelompok status untuk filter lain yang sama (counter di toolbar Beranda)
async function statusFacets(query, opts) {
  const head = (status) => applyStatus(applyFilters(
    db().from('v_reports').select('id', { count: 'exact', head: true }), query, opts,
  ), status);
  const keys = ['', ...Object.keys(STATUS_GROUPS)];
  const res = await Promise.all(keys.map((k) => head(k)));
  const out = {};
  res.forEach(({ count, error }, i) => {
    if (error) throw dbError(error, 'Gagal menghitung laporan');
    out[keys[i] || 'total'] = count ?? 0;
  });
  return out;
}

async function followedIds(viewer) {
  const rows = must(await db().from('report_follows').select('report_id').eq('user_id', viewer.id)
    .order('created_at', { ascending: false }).limit(300), 'Gagal memuat laporan yang diikuti');
  return rows.map((r) => r.report_id);
}

// Laporan aktif untuk barang yang sama: aset master yang sama, atau nama barang sama di ruangan yang sama
async function openReportsForItem({ roomId, assetId, itemName, excludeId = null }) {
  let q = db().from('v_reports')
    .select('id, code, reporter_id, is_anonymous, reporter_full_name, item_name, status, urgency, created_at, vote_segera, vote_total, comment_count, media_count, thumb_url, thumb_kind, merged_reporters')
    .in('status', OPEN_STATUSES).order('created_at', { ascending: false }).limit(20);
  q = assetId ? q.eq('asset_id', assetId) : q.is('asset_id', null).eq('room_id', roomId);
  const rows = must(await q, 'Gagal memeriksa laporan serupa');
  const name = String(itemName || '').trim().toLowerCase();
  return rows.filter((r) => r.id !== excludeId && (assetId || String(r.item_name || '').trim().toLowerCase() === name));
}

// Dipanggil formulir Lapor saat barang dipilih: "Barang ini sudah dilaporkan"
export async function similarReports({ req, query }) {
  const viewer = await requireUser(req);
  const roomId = int(query.room_id, 'room_id', { min: 1, label: 'Ruangan' });
  const assetId = int(query.asset_id, 'asset_id', { min: 1, optional: true, label: 'Barang' });
  const itemName = assetId ? null : text(query.item_name, 'item_name', { min: 2, max: 80, optional: true, label: 'Nama barang' });
  if (!assetId && !itemName) return { mine: [], others: [] };
  const rows = await openReportsForItem({ roomId, assetId, itemName });
  if (!rows.length) return { mine: [], others: [] };
  const [votes, follows] = await Promise.all([
    db().from('votes').select('report_id, option').eq('user_id', viewer.id).in('report_id', rows.map((r) => r.id)),
    db().from('report_follows').select('report_id').eq('user_id', viewer.id).in('report_id', rows.map((r) => r.id)),
  ]).then((rs) => rs.map((r) => must(r, 'Gagal memeriksa laporan serupa')));
  const myVote = new Map(votes.map((v) => [v.report_id, v.option]));
  const followed = new Set(follows.map((f) => f.report_id));
  const present = (r) => ({
    code: r.code, item_name: r.item_name, status: r.status, urgency: r.urgency, created_at: r.created_at,
    reporter_display: r.reporter_id === viewer.id ? 'Anda' : (r.is_anonymous ? 'Anonim' : r.reporter_full_name),
    vote_segera: r.vote_segera, comment_count: r.comment_count, media_count: r.media_count,
    thumb_url: r.thumb_kind === 'image' ? r.thumb_url : null, also_reported: r.merged_reporters,
    my_vote: myVote.get(r.id) || null, following: followed.has(r.id),
  });
  return {
    mine: rows.filter((r) => r.reporter_id === viewer.id).map(present),
    others: rows.filter((r) => r.reporter_id !== viewer.id).map(present),
  };
}

// Dukung laporan orang lain: suara "Mohon segera diperbaiki" + ikuti (muncul di tab Diikuti)
export async function supportReport({ req, params }) {
  const viewer = await requireUser(req);
  const row = await loadReport(params.code);
  if (row.reporter_id === viewer.id) throw forbidden('Ini laporan Anda sendiri');
  if (!OPEN_STATUSES.includes(row.status)) throw conflict('Laporan ini sudah tidak aktif sehingga tidak bisa didukung');
  must(await db().from('votes').upsert(
    { report_id: row.id, user_id: viewer.id, option: 'segera', updated_at: new Date().toISOString() },
    { onConflict: 'report_id,user_id' },
  ), 'Gagal menyimpan dukungan');
  must(await db().from('report_follows').upsert({ report_id: row.id, user_id: viewer.id }, { onConflict: 'report_id,user_id', ignoreDuplicates: true }),
    'Gagal menyimpan dukungan');
  return { ok: true, code: row.code };
}

export async function followReport({ req, params }) {
  const viewer = await requireUser(req);
  const row = await loadReport(params.code);
  if (row.reporter_id === viewer.id) throw forbidden('Laporan Anda sendiri sudah ada di Laporan Saya');
  must(await db().from('report_follows').upsert({ report_id: row.id, user_id: viewer.id }, { onConflict: 'report_id,user_id', ignoreDuplicates: true }),
    'Gagal mengikuti laporan');
  return { ok: true, following: true };
}

export async function unfollowReport({ req, params }) {
  const viewer = await requireUser(req);
  const row = await loadReport(params.code);
  must(await db().from('report_follows').delete().eq('report_id', row.id).eq('user_id', viewer.id), 'Gagal berhenti mengikuti');
  return { ok: true, following: false };
}

export async function listReports({ req, query }) {
  const viewer = await requireUser(req);
  const scope = oneOf(query.scope || 'feed', 'scope', ['feed', 'mine', 'queue', 'following']);
  if (scope === 'queue' && viewer.role !== 'admin') throw forbidden('Antrian khusus admin');
  const followIds = scope === 'following' ? await followedIds(viewer) : [];

  const page = int(query.page || 1, 'page', { min: 1, max: 1000 });
  const pageSize = int(query.page_size || 20, 'page_size', { min: 5, max: 50 });
  const status = query.status || (scope === 'queue' ? 'aktif' : '');
  let q = applyStatus(applyFilters(db().from('v_reports').select(LIST_COLUMNS, { count: 'exact' }), query, { scope, viewer, followIds }), status);

  const sort = oneOf(query.sort || (scope === 'queue' ? 'urgensi' : 'terbaru'), 'sort', ['terbaru', 'terlama', 'dukungan', 'diskusi', 'urgensi']);
  if (sort === 'dukungan') q = q.order('vote_segera', { ascending: false }).order('vote_total', { ascending: false });
  if (sort === 'diskusi') q = q.order('comment_count', { ascending: false });
  if (sort === 'urgensi') q = q.order('urgency', { ascending: false }); // tinggi > sedang > rendah (alfabetis terbalik)
  // Antrian admin: yang terlama dulu dalam urgensi yang sama; Beranda: terbaru dulu
  const oldestFirst = sort === 'terlama' || (sort === 'urgensi' && scope === 'queue');
  q = q.order('created_at', { ascending: oldestFirst }).order('id', { ascending: false });

  const from = (page - 1) * pageSize;
  // Facets hanya dihitung di halaman pertama Beranda (dipakai toolbar), tidak di "muat lebih banyak"
  const [{ data, error, count }, facets] = await Promise.all([
    q.range(from, from + pageSize - 1),
    scope === 'feed' && page === 1 ? statusFacets(query, { scope, viewer }) : null,
  ]);
  if (error) throw dbError(error, 'Gagal memuat laporan');
  const items = await attachMyVotes(data.map((r) => presentReport(r, viewer)), viewer);

  let counts = null;
  if (scope === 'mine' || scope === 'following') {
    const [all, follows] = await Promise.all([
      db().from('reports').select('status').eq('reporter_id', viewer.id),
      db().from('report_follows').select('report_id', { count: 'exact', head: true }).eq('user_id', viewer.id),
    ]);
    const mine = must(all, 'Gagal memuat laporan');
    must(follows, 'Gagal memuat laporan');
    counts = Object.fromEntries(STATUSES.map((s) => [s, mine.filter((r) => r.status === s).length]));
    counts.total = mine.length;
    counts.diikuti = follows.count ?? 0;
  }
  return { items, page, page_size: pageSize, total: count ?? items.length, counts, facets };
}

export async function createReport({ req, body }) {
  const user = await requireUser(req);
  const roomId = int(body.room_id, 'room_id', { min: 1, label: 'Ruangan/titik fasilitas' });
  const assetId = int(body.asset_id, 'asset_id', { min: 1, optional: true, label: 'Barang' });
  const urgency = oneOf(body.urgency || 'sedang', 'urgency', ['rendah', 'sedang', 'tinggi'], { label: 'Tingkat urgensi' });
  const description = text(body.description, 'description', { max: 600, optional: true, label: 'Deskripsi' }) || '';
  const damagedOn = isoDate(body.damaged_on, 'damaged_on', { notFuture: true, label: 'Tanggal kerusakan' });
  const isAnonymous = bool(body.is_anonymous);

  // Lokasi: ruangan wajib ada & aktif; barang dari master atau diketik manual
  const room = must(await db().from('rooms').select('id, floors!inner(building_id, buildings!inner(is_active))').eq('id', roomId).maybeSingle());
  if (!room || room.floors?.buildings?.is_active === false) throw badRequest('Ruangan tidak ditemukan', { field: 'room_id' });

  let itemName; let categoryId;
  if (assetId) {
    const asset = must(await db().from('assets').select('id, name, room_id, category_id, is_active').eq('id', assetId).maybeSingle());
    if (!asset || !asset.is_active || asset.room_id !== roomId) throw badRequest('Barang tidak berada di ruangan yang dipilih', { field: 'asset_id' });
    itemName = asset.name;
    categoryId = asset.category_id;
  } else {
    itemName = text(body.item_name, 'item_name', { min: 2, max: 80, label: 'Nama barang/fasilitas' });
    categoryId = int(body.category_id, 'category_id', { min: 1, label: 'Kategori' });
    const cat = must(await db().from('categories').select('id').eq('id', categoryId).maybeSingle());
    if (!cat) throw badRequest('Kategori tidak ditemukan', { field: 'category_id' });
  }

  // Satu orang, satu laporan aktif per barang: tambahkan info lewat komentar di laporan yang sudah ada
  const mineOpen = (await openReportsForItem({ roomId, assetId, itemName })).find((r) => r.reporter_id === user.id);
  if (mineOpen) {
    throw new HttpError(409, `Anda sudah melaporkan ${itemName} di ruangan ini (${mineOpen.code}) dan laporannya masih aktif. Tambahkan info terbaru lewat komentar di laporan itu.`,
      { field: 'asset_id', code: mineOpen.code });
  }

  const media = await verifyUploads(user, 'laporan', body.media);
  if (!media.length && !description) {
    throw badRequest('Lampirkan foto/video bukti atau tulis deskripsi kerusakan', { field: 'media' });
  }

  const code = must(await db().rpc('fr_create_report', {
    p_reporter_id: user.id, p_is_anonymous: isAnonymous, p_room_id: roomId, p_asset_id: assetId,
    p_item_name: itemName, p_category_id: categoryId, p_description: description, p_urgency: urgency,
    p_damaged_on: damagedOn, p_media: media,
  }), 'Gagal menyimpan laporan');
  return { status: 201, body: { code } };
}

async function loadReport(code) {
  const c = String(code || '').toUpperCase();
  if (!/^FR-\d{4,}$/.test(c)) throw notFound('Laporan tidak ditemukan');
  const row = must(await db().from('v_reports').select('*').eq('code', c).maybeSingle());
  if (!row) throw notFound('Laporan tidak ditemukan');
  return row;
}
export { loadReport };

// Laporan lain untuk barang yang sama (aset master yang sama, atau nama barang sama di ruangan yang sama).
// Laporan yang ditolak/digabung tidak dihitung, sama dengan kolom v_reports.item_report_count.
async function itemHistory(row) {
  let q = db().from('v_reports')
    .select('id, code, status, item_name, created_at, damaged_on, resolved_at, handling_method, urgency, reopen_count')
    .not('status', 'in', '(ditolak,digabung)').order('created_at', { ascending: false }).limit(100);
  q = row.asset_id ? q.eq('asset_id', row.asset_id) : q.is('asset_id', null).eq('room_id', row.room_id);
  const rows = must(await q, 'Gagal memuat riwayat barang');
  const name = String(row.item_name || '').trim().toLowerCase();
  return rows
    .filter((x) => row.asset_id || String(x.item_name || '').trim().toLowerCase() === name)
    .slice(0, 30)
    .map(({ item_name: _n, ...x }) => ({ ...x, current: x.id === row.id }));
}

// Calon laporan utama untuk penggabungan: laporan aktif di ruangan yang sama, barang yang sama di urutan teratas
async function mergeCandidatesFor(row) {
  const rows = must(await db().from('v_reports')
    .select('id, code, item_name, asset_id, status, created_at, reporter_full_name, is_anonymous, vote_segera, merged_count')
    .eq('room_id', row.room_id).in('status', OPEN_STATUSES).neq('id', row.id)
    .order('created_at', { ascending: true }).limit(30), 'Gagal memuat calon laporan utama');
  const name = String(row.item_name || '').trim().toLowerCase();
  const same = (r) => (row.asset_id ? r.asset_id === row.asset_id : String(r.item_name || '').trim().toLowerCase() === name);
  return rows.map((r) => ({
    code: r.code, item_name: r.item_name, status: r.status, created_at: r.created_at, same_item: same(r),
    reporter: r.is_anonymous ? `Anonim (${r.reporter_full_name})` : r.reporter_full_name,
    vote_segera: r.vote_segera, merged_count: r.merged_count,
  })).sort((a, b) => Number(b.same_item) - Number(a.same_item));
}

export async function getReport({ req, params }) {
  const viewer = await requireUser(req);
  const row = await loadReport(params.code);
  const isAdmin = viewer.role === 'admin';
  const isMine = row.reporter_id === viewer.id;

  // Laporan ganda yang digabung ke laporan ini: foto & komentarnya ikut ditampilkan (berlabel kode asalnya)
  const children = must(await db().from('report_merges')
    .select('report_id, merged_at, reports!report_merges_report_id_fkey(code, reporter_id, is_anonymous, created_at, app_users!reports_reporter_id_fkey(full_name))')
    .eq('into_id', row.id).order('merged_at'), 'Gagal memuat laporan yang digabung');
  const sourceIds = [row.id, ...children.map((c) => c.report_id)];
  const codeOf = new Map(children.map((c) => [c.report_id, c.reports.code]));

  const [media, handlings, followups, history, comments, myVote, follow, mergeInfo] = await Promise.all([
    db().from('report_media').select('id, report_id, purpose, kind, public_url, mime_type, size_bytes, created_at, handling_id, followup_id')
      .in('report_id', sourceIds).order('id'),
    db().from('handlings').select('*, officers(full_name)').eq('report_id', row.id).order('id'),
    db().from('followups').select('id, user_id, action, note, created_at, app_users(full_name)').eq('report_id', row.id).order('created_at'),
    db().from('status_history').select('id, from_status, to_status, note, actor_id, created_at, app_users(full_name, role)').eq('report_id', row.id).order('created_at').order('id'),
    db().from('comments').select('id, report_id, user_id, body, created_at, app_users(full_name, username, role, avatar_url)').in('report_id', sourceIds).order('created_at'),
    db().from('votes').select('option').eq('report_id', row.id).eq('user_id', viewer.id).maybeSingle(),
    db().from('report_follows').select('report_id').eq('report_id', row.id).eq('user_id', viewer.id).maybeSingle(),
    row.status === 'digabung'
      ? db().from('report_merges').select('merged_at, note, into:reports!report_merges_into_id_fkey(code, status, item_name)').eq('report_id', row.id).maybeSingle()
      : { data: null, error: null },
  ]).then((rs) => rs.map((r) => must(r, 'Gagal memuat detail laporan')));
  const items = await itemHistory(row);
  const isOpen = ['menunggu', 'diproses', 'dibuka_ulang'].includes(row.status);
  const mergeCandidates = isAdmin && isOpen ? await mergeCandidatesFor(row) : [];
  // Admin: petugas lantai ini (kontak WhatsApp/telepon) + petugas gedung untuk pilihan penanganan
  const officers = isAdmin ? await officersForLocation(row.building_id, row.floor_id) : null;
  // Admin: rekam jejak pelapor untuk menilai laporan iseng (jumlah laporan & yang ditolak, status blokir)
  let reporterInfo = null;
  if (isAdmin) {
    const [u, rs] = await Promise.all([
      db().from('app_users').select('id, username, full_name, role, is_active, blocked_at, blocked_reason').eq('id', row.reporter_id).maybeSingle(),
      db().from('reports').select('status').eq('reporter_id', row.reporter_id).limit(2000),
    ]).then((x) => x.map((r) => must(r, 'Gagal memuat data pelapor')));
    if (u) {
      reporterInfo = {
        id: u.id, username: u.username, full_name: u.full_name, role: u.role,
        blocked: !u.is_active && Boolean(u.blocked_at), blocked_reason: u.blocked_reason,
        total: rs.length, ditolak: rs.filter((r) => r.status === 'ditolak').length,
      };
    }
  }

  // Label orang: pelapor anonim tetap tersamar untuk pengguna lain
  const personLabel = (userId, name, role) => {
    if (userId === row.reporter_id) {
      if (userId === viewer.id) return 'Anda (pelapor)';
      return row.is_anonymous && !isAdmin ? 'Pelapor (anonim)' : `${name} · pelapor`;
    }
    if (userId === viewer.id) return 'Anda';
    return role === 'admin' ? `${name} · admin` : name;
  };

  const report = presentReport(row, viewer);
  report.votes.mine = myVote?.option || null;
  const status = row.status;
  // Alasan penolakan = catatan riwayat terakhir yang berpindah ke status "ditolak"
  const lastReject = status === 'ditolak' ? [...history].reverse().find((h) => h.to_status === 'ditolak') : null;
  // Batas konfirmasi: sejak admin menandai selesai (riwayat terakhir ke perlu_konfirmasi) + AUTO_CLOSE_DAYS
  let autoCloseAt = null;
  if (status === 'perlu_konfirmasi') {
    const since = [...history].reverse().find((h) => h.to_status === 'perlu_konfirmasi')?.created_at || row.updated_at;
    autoCloseAt = new Date(new Date(since).getTime() + AUTO_CLOSE_DAYS * 86400000).toISOString();
  }

  // Media & komentar dari laporan yang digabung diberi label kode asal
  const tagSource = (x) => (x.report_id === row.id ? { ...x, from_code: null } : { ...x, from_code: codeOf.get(x.report_id) || null });
  const ownMedia = media.filter((m) => m.report_id === row.id);
  const childLabel = (c) => {
    const rep = c.reports;
    if (rep.reporter_id === viewer.id) return 'Anda';
    return rep.is_anonymous && !isAdmin ? 'Anonim' : rep.app_users?.full_name || 'Pelapor';
  };

  return {
    report,
    merged_into: mergeInfo ? {
      code: mergeInfo.into?.code, status: mergeInfo.into?.status, item_name: mergeInfo.into?.item_name,
      at: mergeInfo.merged_at, note: mergeInfo.note,
    } : null,
    merged_reports: children.map((c) => ({ code: c.reports.code, reporter: childLabel(c), created_at: c.reports.created_at, merged_at: c.merged_at })),
    merge_candidates: mergeCandidates,
    reporter_info: reporterInfo,
    is_following: Boolean(follow),
    media: {
      laporan: ownMedia.filter((m) => m.purpose === 'laporan'),
      pendukung: media.filter((m) => m.report_id !== row.id && m.purpose === 'laporan').map(tagSource),
      perbaikan: ownMedia.filter((m) => m.purpose === 'perbaikan'),
      laporan_ulang: ownMedia.filter((m) => m.purpose === 'laporan_ulang'),
    },
    // Estimasi biaya & vendor hanya untuk admin (rekap evaluasi internal)
    handlings: handlings.map(({ officers: off, ...h }) => (isAdmin ? { ...h, officer_name: off?.full_name || null } : {
      id: h.id, method: h.method, service_duration: h.service_duration, service_days: h.service_days,
      started_on: h.started_on, estimated_done_on: h.estimated_done_on, note: h.note,
      created_at: h.created_at, completed_at: h.completed_at, completion_note: h.completion_note,
      officer_name: off?.full_name || null,
    })),
    officers,
    followups: followups.map((f) => ({
      id: f.id, action: f.action, note: f.note, created_at: f.created_at,
      by: personLabel(f.user_id, f.app_users?.full_name, 'user'),
    })),
    item_history: items,
    auto_close: autoCloseAt ? { at: autoCloseAt, days: AUTO_CLOSE_DAYS } : null,
    history: history.map((h) => ({
      id: h.id, from_status: h.from_status, to_status: h.to_status, note: h.note, created_at: h.created_at,
      kind: h.from_status !== h.to_status ? (h.to_status === 'digabung' || h.from_status === 'digabung' ? 'gabung' : 'status')
        : (/^Laporan FR-\d+ (digabung ke|dipisahkan dari) laporan ini/.test(h.note || '') ? 'gabung' : 'koreksi'),
      by: h.actor_id ? personLabel(h.actor_id, h.app_users?.full_name, h.app_users?.role) : 'Sistem',
    })),
    comments: comments.map((c) => ({
      id: c.id, body: c.body, created_at: c.created_at, from_code: c.report_id === row.id ? null : codeOf.get(c.report_id) || null,
      by: personLabel(c.user_id, c.app_users?.full_name, c.app_users?.role),
      // pelapor anonim yang berkomentar tetap tersamar (tanpa foto) bagi pengguna lain
      avatar_url: c.user_id === row.reporter_id && row.is_anonymous && !isAdmin && c.user_id !== viewer.id ? null : (c.app_users?.avatar_url || null),
      is_reporter: c.user_id === row.reporter_id,
      is_admin: c.app_users?.role === 'admin',
      can_delete: c.user_id === viewer.id || isAdmin,
    })),
    rejection: lastReject ? {
      reason: lastReject.note, at: lastReject.created_at,
      by: lastReject.actor_id ? personLabel(lastReject.actor_id, lastReject.app_users?.full_name, lastReject.app_users?.role) : 'Admin',
    } : null,
    can: {
      vote: !isMine && !['selesai', 'ditolak', 'digabung'].includes(status),
      comment: status !== 'digabung',
      follow: !isMine && status !== 'digabung',
      merge: isAdmin && isOpen,
      unmerge: isAdmin && status === 'digabung',
      confirm: isMine && status === 'perlu_konfirmasi',
      reopen: (isMine && status === 'perlu_konfirmasi') || status === 'selesai',
      delete: isAdmin || (isMine && status === 'menunggu'),
      edit: isAdmin || (isMine && status === 'menunggu'),
      edit_anonymity: isMine,
      handle: isAdmin && isOpen,
      complete: isAdmin && status === 'diproses',
      reject: isAdmin && isOpen,
      block_reporter: isAdmin && !isMine && reporterInfo?.role !== 'admin' && !reporterInfo?.blocked,
      unreject: isAdmin && status === 'ditolak',
    },
  };
}

const EDIT_LABELS = {
  room_id: 'lokasi', asset_id: 'barang', item_name: 'nama barang', category_id: 'kategori',
  description: 'deskripsi', urgency: 'urgensi', damaged_on: 'tanggal kerusakan', is_anonymous: 'tampilan identitas',
};

// Koreksi data laporan. Pelapor: hanya laporannya sendiri & selama status Menunggu.
// Admin: semua laporan, semua status. Hanya field yang dikirim yang diubah; tercatat di riwayat.
export async function updateReport({ req, params, body }) {
  const viewer = await requireUser(req);
  const row = await loadReport(params.code);
  const isAdmin = viewer.role === 'admin';
  const isMine = row.reporter_id === viewer.id;
  if (!isAdmin && !(isMine && row.status === 'menunggu')) {
    throw forbidden(isMine ? 'Laporan sudah ditangani admin sehingga tidak bisa diubah lagi. Tulis koreksi di komentar.'
      : 'Anda hanya bisa mengubah laporan milik sendiri');
  }
  const has = (k) => Object.prototype.hasOwnProperty.call(body, k);
  const next = {};

  // Lokasi & barang dikirim bersama: ruangan wajib, lalu barang master atau nama manual + kategori
  if (has('room_id') || has('asset_id') || has('item_name') || has('category_id')) {
    const roomId = int(has('room_id') ? body.room_id : row.room_id, 'room_id', { min: 1, label: 'Ruangan/titik fasilitas' });
    const assetId = int(body.asset_id, 'asset_id', { min: 1, optional: true, label: 'Barang' });
    if (roomId !== row.room_id) {
      const room = must(await db().from('rooms').select('id, is_active, floors!inner(is_active, buildings!inner(is_active))').eq('id', roomId).maybeSingle());
      if (!room || room.is_active === false || room.floors?.is_active === false || room.floors?.buildings?.is_active === false) {
        throw badRequest('Ruangan tidak ditemukan atau sudah dinonaktifkan', { field: 'room_id' });
      }
    }
    if (assetId) {
      const asset = must(await db().from('assets').select('id, name, room_id, category_id, is_active').eq('id', assetId).maybeSingle());
      // Barang nonaktif tetap boleh bila memang barang laporan ini (koreksi field lain)
      if (!asset || asset.room_id !== roomId || (!asset.is_active && assetId !== row.asset_id)) {
        throw badRequest('Barang tidak berada di ruangan yang dipilih', { field: 'asset_id' });
      }
      Object.assign(next, { room_id: roomId, asset_id: assetId, item_name: asset.name, category_id: asset.category_id });
    } else {
      const itemName = text(body.item_name, 'item_name', { min: 2, max: 80, label: 'Nama barang/fasilitas' });
      const categoryId = int(body.category_id, 'category_id', { min: 1, label: 'Kategori' });
      const cat = must(await db().from('categories').select('id').eq('id', categoryId).maybeSingle());
      if (!cat) throw badRequest('Kategori tidak ditemukan', { field: 'category_id' });
      Object.assign(next, { room_id: roomId, asset_id: null, item_name: itemName, category_id: categoryId });
    }
  }
  if (has('description')) next.description = text(body.description, 'description', { max: 600, optional: true, label: 'Deskripsi' }) || '';
  if (has('urgency')) next.urgency = oneOf(body.urgency, 'urgency', ['rendah', 'sedang', 'tinggi'], { label: 'Tingkat urgensi' });
  if (has('damaged_on')) next.damaged_on = isoDate(body.damaged_on, 'damaged_on', { notFuture: true, label: 'Tanggal kerusakan' });
  if (has('is_anonymous')) {
    // Pilihan anonim milik pelapor; admin tidak bisa membuka/menutup identitas orang lain
    if (!isMine) throw forbidden('Hanya pelapor yang bisa mengubah tampilan identitasnya');
    next.is_anonymous = bool(body.is_anonymous);
  }

  const changed = Object.keys(next).filter((k) => (next[k] ?? null) !== (row[k] ?? null));
  if (!changed.length) return { ok: true, changed: [] };
  const finalDesc = changed.includes('description') ? next.description : row.description;
  if (!finalDesc && !row.media_count) {
    throw badRequest('Deskripsi wajib diisi karena laporan ini tidak punya foto/video', { field: 'description' });
  }

  const patch = Object.fromEntries(changed.map((k) => [k, next[k]]));
  patch.updated_at = new Date().toISOString();
  // Status dikunci: bila admin keburu memproses laporan, koreksi pelapor ditolak
  let q = db().from('reports').update(patch).eq('id', row.id);
  if (!isAdmin) q = q.eq('status', 'menunggu');
  const updated = must(await q.select('id'), 'Gagal menyimpan perubahan');
  if (!updated.length) throw new HttpError(409, 'Laporan baru saja diproses admin sehingga tidak bisa diubah lagi');

  const fields = [...new Set(changed.map((k) => EDIT_LABELS[k]))];
  const reason = text(body.reason, 'reason', { max: 200, optional: true, label: 'Alasan koreksi' });
  const note = `Data laporan dikoreksi${isAdmin && !isMine ? ' oleh admin' : ''}: ${fields.join(', ')}${reason ? `. ${reason}` : ''}`.slice(0, 500);
  must(await db().from('status_history').insert({
    report_id: row.id, from_status: row.status, to_status: row.status, note, actor_id: viewer.id,
  }), 'Gagal mencatat riwayat koreksi');
  return { ok: true, changed: fields };
}

export async function deleteReport({ req, params }) {
  const viewer = await requireUser(req);
  const row = await loadReport(params.code);
  const isMine = row.reporter_id === viewer.id;
  if (!(viewer.role === 'admin' || (isMine && row.status === 'menunggu'))) {
    throw forbidden('Laporan hanya bisa dihapus pelapor selama masih menunggu, atau oleh admin');
  }
  // Laporan ganda yang digabung ke laporan ini dikembalikan ke status semula sebelum laporan dihapus
  const kids = must(await db().from('report_merges').select('report_id').eq('into_id', row.id));
  for (const k of kids) must(await db().rpc('fr_unmerge_report', { p_report_id: k.report_id, p_admin_id: viewer.id }), 'Gagal memisahkan laporan yang digabung');
  const paths = must(await db().from('report_media').select('storage_path').eq('report_id', row.id)).map((m) => m.storage_path);
  must(await db().from('reports').delete().eq('id', row.id), 'Gagal menghapus laporan');
  await removeObjects(paths);
  return { ok: true };
}

// Ringkasan Beranda dalam satu permintaan: angka status semua laporan + info renovasi aktif
export async function homeSummary({ req }) {
  const viewer = await requireUser(req);
  const count = (fn) => fn(db().from('reports').select('id', { count: 'exact', head: true }));
  const since = new Date(Date.now() - 180 * 86400000).toISOString();
  const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
  const in14 = new Date(Date.now() + (7 * 3600000) + 14 * 86400000).toISOString().slice(0, 10);
  const [total, aktif, konfirmasi, selesai, mine, resolved, renos] = await Promise.all([
    count((q) => q.neq('status', 'digabung')),
    count((q) => q.in('status', STATUS_GROUPS.aktif)),
    count((q) => q.in('status', STATUS_GROUPS.konfirmasi)),
    count((q) => q.in('status', STATUS_GROUPS.selesai)),
    count((q) => q.eq('reporter_id', viewer.id).in('status', ['perlu_konfirmasi'])),
    db().from('reports').select('created_at, resolved_at').not('resolved_at', 'is', null).gte('resolved_at', since).limit(1000),
    db().from('renovations').select('id, title, body, building_id, location_note, level, starts_on, ends_on, buildings(name, code)')
      .eq('is_active', true).lte('starts_on', in14).or(`ends_on.is.null,ends_on.gte.${today}`)
      .order('level', { ascending: false }).order('starts_on'),
  ]);
  for (const r of [total, aktif, konfirmasi, selesai, mine, resolved, renos]) must(r, 'Gagal memuat ringkasan');
  const days = resolved.data.map((r) => (new Date(r.resolved_at) - new Date(r.created_at)) / 86400000).filter((d) => d >= 0);
  return {
    stats: {
      total: total.count ?? 0,
      aktif: aktif.count ?? 0,
      konfirmasi: konfirmasi.count ?? 0,
      selesai: selesai.count ?? 0,
      mine_to_confirm: mine.count ?? 0,
      avg_resolve_days: days.length ? Math.round((days.reduce((a, b) => a + b, 0) / days.length) * 10) / 10 : null,
    },
    renovations: renos.data,
  };
}

// Lencana navigasi dalam satu permintaan ringan (hanya hitungan, tanpa baris data)
export async function badges({ req }) {
  const viewer = await requireUser(req);
  const head = () => db().from('reports').select('id', { count: 'exact', head: true });
  const [mine, queue] = await Promise.all([
    head().eq('reporter_id', viewer.id).eq('status', 'perlu_konfirmasi'),
    viewer.role === 'admin' ? head().in('status', ['menunggu', 'dibuka_ulang']) : null,
  ]);
  for (const r of [mine, queue]) if (r) must(r, 'Gagal memuat lencana');
  return { saya: mine.count ?? 0, antrian: queue ? queue.count ?? 0 : null };
}
