// Admin · Pengguna: daftar akun pelapor + blokir / buka blokir (untuk laporan iseng/spam).
// Akun yang diblokir tidak bisa masuk dan sesinya langsung berakhir (is_active = false);
// alasan blokir ditampilkan saat ia mencoba masuk.
import { badRequest, conflict, forbidden, notFound } from '../http.js';
import { db, dbError, must } from '../supabase.js';
import { requireAdmin } from '../auth.js';
import { bool, int, oneOf, text } from '../validate.js';

const OPEN = ['menunggu', 'diproses', 'dibuka_ulang'];
const COLUMNS = 'id, username, full_name, role, is_active, created_at, avatar_url, blocked_at, blocked_reason, blocked_by, last_seen_at';

// Rekap laporan per pengguna (untuk menilai apakah seseorang sering melapor asal-asalan)
async function reportStats(userIds) {
  if (!userIds.length) return new Map();
  const rows = must(await db().from('reports').select('reporter_id, status').in('reporter_id', userIds).limit(5000), 'Gagal memuat rekap laporan');
  const map = new Map(userIds.map((id) => [id, { total: 0, ditolak: 0, aktif: 0, selesai: 0 }]));
  for (const r of rows) {
    const m = map.get(r.reporter_id);
    m.total += 1;
    if (r.status === 'ditolak') m.ditolak += 1;
    if (OPEN.includes(r.status)) m.aktif += 1;
    if (r.status === 'selesai') m.selesai += 1;
  }
  return map;
}

function present(u, stats, names) {
  return {
    id: u.id, username: u.username, full_name: u.full_name, role: u.role, avatar_url: u.avatar_url || null,
    created_at: u.created_at, is_active: u.is_active, last_seen_at: u.last_seen_at || null,
    blocked: !u.is_active && Boolean(u.blocked_at),
    blocked_at: u.blocked_at, blocked_reason: u.blocked_reason, blocked_by: u.blocked_by ? names.get(u.blocked_by) || 'Admin' : null,
    reports: stats.get(u.id) || { total: 0, ditolak: 0, aktif: 0, selesai: 0 },
  };
}

async function adminNames(rows) {
  const ids = [...new Set(rows.map((u) => u.blocked_by).filter(Boolean))];
  if (!ids.length) return new Map();
  const admins = must(await db().from('app_users').select('id, full_name').in('id', ids));
  return new Map(admins.map((a) => [a.id, a.full_name]));
}

export async function listUsers({ req, query }) {
  await requireAdmin(req);
  const filter = oneOf(query.filter || 'semua', 'filter', ['semua', 'diblokir', 'nonaktif', 'sering_ditolak', 'admin']);
  const search = String(query.q || '').replace(/[,()*%\\:"'.]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
  let q = db().from('app_users').select(COLUMNS).order('created_at', { ascending: false }).limit(300);
  if (filter === 'diblokir') q = q.not('blocked_at', 'is', null).eq('is_active', false);
  if (filter === 'nonaktif') q = q.is('blocked_at', null).eq('is_active', false);
  if (filter === 'admin') q = q.eq('role', 'admin');
  if (search) q = q.or(`username.ilike.*${search}*,full_name.ilike.*${search}*`);
  const rows = must(await q, 'Gagal memuat pengguna');
  const [stats, names] = await Promise.all([reportStats(rows.map((u) => u.id)), adminNames(rows)]);
  let items = rows.map((u) => present(u, stats, names));
  if (filter === 'sering_ditolak') items = items.filter((u) => u.reports.ditolak >= 2).sort((a, b) => b.reports.ditolak - a.reports.ditolak);
  const { count, error } = await db().from('app_users').select('id', { count: 'exact', head: true })
    .not('blocked_at', 'is', null).eq('is_active', false);
  if (error) throw dbError(error, 'Gagal memuat pengguna');
  return { items, blocked_count: count ?? 0 };
}

async function loadUser(id) {
  const user = must(await db().from('app_users').select(COLUMNS).eq('id', int(id, 'id', { min: 1 })).maybeSingle());
  if (!user) throw notFound('Pengguna tidak ditemukan');
  return user;
}

export async function getUser({ req, params }) {
  await requireAdmin(req);
  const user = await loadUser(params.id);
  const [stats, names] = await Promise.all([reportStats([user.id]), adminNames([user])]);
  const recent = must(await db().from('v_reports').select('code, item_name, status, created_at, building_name, room_name')
    .eq('reporter_id', user.id).order('created_at', { ascending: false }).limit(10));
  return { user: present(user, stats, names), recent };
}

// Blokir: alasan wajib. Opsional sekaligus menolak laporan aktifnya (mis. laporan iseng yang belum ditangani).
export async function blockUser({ req, params, body }) {
  const admin = await requireAdmin(req);
  const user = await loadUser(params.id);
  if (user.id === admin.id) throw forbidden('Anda tidak bisa memblokir akun sendiri');
  if (user.role === 'admin') throw forbidden('Akun admin tidak bisa diblokir dari sini');
  if (!user.is_active && user.blocked_at) throw conflict('Akun ini sudah diblokir');
  const reason = text(body.reason, 'reason', { min: 5, max: 300, label: 'Alasan blokir' });
  const rejectOpen = bool(body.reject_open);

  must(await db().from('app_users').update({
    is_active: false, blocked_at: new Date().toISOString(), blocked_reason: reason, blocked_by: admin.id,
  }).eq('id', user.id), 'Gagal memblokir pengguna');

  let rejected = [];
  if (rejectOpen) {
    const open = must(await db().from('reports').select('id, code').eq('reporter_id', user.id).in('status', ['menunggu', 'dibuka_ulang']));
    for (const r of open) {
      const { error } = await db().rpc('fr_reject_report', {
        p_report_id: r.id, p_admin_id: admin.id, p_reason: `Akun pelapor diblokir: ${reason}`.slice(0, 500),
      });
      if (!error) rejected.push(r.code);
    }
  }
  return { ok: true, rejected };
}

// Buka blokir / aktifkan kembali akun nonaktif: akun bisa masuk lagi dengan password lamanya
export async function unblockUser({ req, params }) {
  await requireAdmin(req);
  const user = await loadUser(params.id);
  if (user.is_active) throw badRequest('Akun ini sudah bisa masuk');
  must(await db().from('app_users').update({ is_active: true, blocked_at: null, blocked_reason: null, blocked_by: null }).eq('id', user.id),
    'Gagal membuka blokir');
  return { ok: true };
}
