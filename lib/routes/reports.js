// Laporan: daftar (Beranda / Laporan Saya / Antrian admin), buat, detail, hapus.
import { badRequest, forbidden, notFound } from '../http.js';
import { db, dbError, must } from '../supabase.js';
import { requireUser } from '../auth.js';
import { removeObjects, verifyUploads } from '../media.js';
import { bool, int, isoDate, oneOf, text } from '../validate.js';

export const STATUSES = ['menunggu', 'diproses', 'perlu_konfirmasi', 'selesai', 'dibuka_ulang', 'ditolak'];
const STATUS_GROUPS = {
  aktif: ['menunggu', 'diproses', 'dibuka_ulang'],
  konfirmasi: ['perlu_konfirmasi'],
  selesai: ['selesai'],
  ditolak: ['ditolak'],
};
export const VOTE_OPTIONS = ['segera', 'cukup', 'baru'];

const LIST_COLUMNS = [
  'id', 'code', 'reporter_id', 'is_anonymous', 'item_name', 'urgency', 'damaged_on', 'status', 'reopen_count',
  'created_at', 'updated_at', 'resolved_at', 'description',
  'building_id', 'building_code', 'building_name', 'floor_name', 'room_name', 'room_code', 'category_id', 'category_code', 'category_name',
  'reporter_full_name', 'reporter_username', 'vote_segera', 'vote_cukup', 'vote_baru', 'vote_total', 'comment_count', 'media_count',
  'thumb_url', 'thumb_kind', 'handling_method', 'service_duration', 'service_days', 'handling_started_on', 'estimated_done_on',
  'handling_completed_at', 'asset_id', 'room_id', 'video_count', 'reporter_avatar_url',
].join(', ');

// Sembunyikan identitas pelapor sesuai pilihan anonim (admin tetap melihat untuk tindak lanjut)
export function presentReport(row, viewer) {
  const isMine = row.reporter_id === viewer.id;
  const isAdmin = viewer.role === 'admin';
  const out = {
    ...row,
    is_mine: isMine,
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
function applyFilters(q, query, { scope, viewer }) {
  if (scope === 'mine') q = q.eq('reporter_id', viewer.id);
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

export async function listReports({ req, query }) {
  const viewer = await requireUser(req);
  const scope = oneOf(query.scope || 'feed', 'scope', ['feed', 'mine', 'queue']);
  if (scope === 'queue' && viewer.role !== 'admin') throw forbidden('Antrian khusus admin');

  const page = int(query.page || 1, 'page', { min: 1, max: 1000 });
  const pageSize = int(query.page_size || 20, 'page_size', { min: 5, max: 50 });
  const status = query.status || (scope === 'queue' ? 'aktif' : '');
  let q = applyStatus(applyFilters(db().from('v_reports').select(LIST_COLUMNS, { count: 'exact' }), query, { scope, viewer }), status);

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
  if (scope === 'mine') {
    const all = must(await db().from('reports').select('status').eq('reporter_id', viewer.id));
    counts = Object.fromEntries(STATUSES.map((s) => [s, all.filter((r) => r.status === s).length]));
    counts.total = all.length;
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

export async function getReport({ req, params }) {
  const viewer = await requireUser(req);
  const row = await loadReport(params.code);
  const isAdmin = viewer.role === 'admin';
  const isMine = row.reporter_id === viewer.id;

  const [media, handlings, followups, history, comments, myVote] = await Promise.all([
    db().from('report_media').select('id, purpose, kind, public_url, mime_type, size_bytes, created_at, handling_id, followup_id')
      .eq('report_id', row.id).order('id'),
    db().from('handlings').select('*').eq('report_id', row.id).order('id'),
    db().from('followups').select('id, user_id, action, note, created_at, app_users(full_name)').eq('report_id', row.id).order('created_at'),
    db().from('status_history').select('id, from_status, to_status, note, actor_id, created_at, app_users(full_name, role)').eq('report_id', row.id).order('created_at').order('id'),
    db().from('comments').select('id, user_id, body, created_at, app_users(full_name, username, role, avatar_url)').eq('report_id', row.id).order('created_at'),
    db().from('votes').select('option').eq('report_id', row.id).eq('user_id', viewer.id).maybeSingle(),
  ]).then((rs) => rs.map((r) => must(r, 'Gagal memuat detail laporan')));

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

  return {
    report,
    media: {
      laporan: media.filter((m) => m.purpose === 'laporan'),
      perbaikan: media.filter((m) => m.purpose === 'perbaikan'),
      laporan_ulang: media.filter((m) => m.purpose === 'laporan_ulang'),
    },
    // Estimasi biaya & vendor hanya untuk admin (rekap evaluasi internal)
    handlings: handlings.map((h) => (isAdmin ? h : {
      id: h.id, method: h.method, service_duration: h.service_duration, service_days: h.service_days,
      started_on: h.started_on, estimated_done_on: h.estimated_done_on, note: h.note,
      created_at: h.created_at, completed_at: h.completed_at, completion_note: h.completion_note,
    })),
    followups: followups.map((f) => ({
      id: f.id, action: f.action, note: f.note, created_at: f.created_at,
      by: personLabel(f.user_id, f.app_users?.full_name, 'user'),
    })),
    history: history.map((h) => ({
      id: h.id, from_status: h.from_status, to_status: h.to_status, note: h.note, created_at: h.created_at,
      by: h.actor_id ? personLabel(h.actor_id, h.app_users?.full_name, h.app_users?.role) : 'Sistem',
    })),
    comments: comments.map((c) => ({
      id: c.id, body: c.body, created_at: c.created_at,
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
      vote: !isMine && !['selesai', 'ditolak'].includes(status),
      comment: true,
      confirm: isMine && status === 'perlu_konfirmasi',
      reopen: (isMine && status === 'perlu_konfirmasi') || status === 'selesai',
      delete: isAdmin || (isMine && status === 'menunggu'),
      handle: isAdmin && ['menunggu', 'diproses', 'dibuka_ulang'].includes(status),
      complete: isAdmin && status === 'diproses',
      reject: isAdmin && ['menunggu', 'diproses', 'dibuka_ulang'].includes(status),
      unreject: isAdmin && status === 'ditolak',
    },
  };
}

export async function deleteReport({ req, params }) {
  const viewer = await requireUser(req);
  const row = await loadReport(params.code);
  const isMine = row.reporter_id === viewer.id;
  if (!(viewer.role === 'admin' || (isMine && row.status === 'menunggu'))) {
    throw forbidden('Laporan hanya bisa dihapus pelapor selama masih menunggu, atau oleh admin');
  }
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
    count((q) => q),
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
  const jobs = [head().eq('reporter_id', viewer.id).eq('status', 'perlu_konfirmasi')];
  if (viewer.role === 'admin') {
    jobs.push(head().in('status', ['menunggu', 'dibuka_ulang']));
    jobs.push(db().from('password_resets').select('id', { count: 'exact', head: true }).eq('status', 'menunggu'));
  }
  const [mine, queue, resets] = await Promise.all(jobs);
  for (const r of [mine, queue, resets]) if (r) must(r, 'Gagal memuat lencana');
  return { saya: mine.count ?? 0, antrian: queue ? queue.count ?? 0 : null, reset: resets ? resets.count ?? 0 : null };
}
