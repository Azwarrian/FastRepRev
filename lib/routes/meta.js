// Data referensi untuk form: kategori, pohon lokasi bertingkat, opsi voting & durasi servis.
import { db, must } from '../supabase.js';
import { requireUser } from '../auth.js';
import { MEDIA_RULES } from '../media.js';
import { SERVICE_DURATIONS } from './admin.js';

export async function meta({ req }) {
  const user = await requireUser(req);
  const includeInactive = user.role === 'admin';
  const [categories, buildings, floors, rooms, assets] = await Promise.all([
    db().from('categories').select('id, code, name').order('sort'),
    db().from('buildings').select('id, code, name, is_active').order('sort').order('id'),
    db().from('floors').select('id, building_id, name, level, is_active').order('level').order('id'),
    db().from('rooms').select('id, floor_id, code, name, is_active').order('name'),
    db().from('assets').select('id, room_id, category_id, name, tag, is_active').order('name'),
  ]).then((rs) => rs.map((r) => must(r, 'Gagal memuat data referensi')));
  // Pengguna biasa hanya melihat lokasi aktif; admin melihat semuanya untuk Master Lokasi.
  const visible = (x) => x.is_active || includeInactive;

  const byParent = (list, key) => list.reduce((m, x) => (m.get(x[key]) ? m.get(x[key]).push(x) : m.set(x[key], [x]), m), new Map());
  const floorMap = byParent(floors, 'building_id');
  const roomMap = byParent(rooms, 'floor_id');
  const assetMap = byParent(assets, 'room_id');

  const tree = buildings.filter(visible).map((b) => ({
    ...b,
    floors: (floorMap.get(b.id) || []).filter(visible).map((f) => ({
      id: f.id, name: f.name, level: f.level, is_active: f.is_active,
      rooms: (roomMap.get(f.id) || []).filter(visible).map((r) => ({
        id: r.id, code: r.code, name: r.name, is_active: r.is_active,
        assets: (assetMap.get(r.id) || []).filter(visible).map((a) => ({ id: a.id, name: a.name, category_id: a.category_id, tag: a.tag, is_active: a.is_active })),
      })),
    })),
  }));

  return {
    categories,
    buildings: tree,
    vote_options: [
      { value: 'segera', label: 'Mohon segera diperbaiki' },
      { value: 'cukup', label: 'Masih cukup berfungsi' },
      { value: 'baru', label: 'Butuh beli yang baru' },
    ],
    service_durations: Object.entries(SERVICE_DURATIONS).map(([value, d]) => ({ value, label: d.label, days: d.days })),
    media_rules: MEDIA_RULES,
  };
}

// Ringkasan publik untuk halaman masuk (tanpa login): hanya angka agregat, tanpa data pribadi.
export async function publicSummary() {
  const year = new Date(Date.now() + 7 * 3600000).getUTCFullYear(); // WIB
  const from = `${year}-01-01`;
  const [total, done, rooms, resolved] = await Promise.all([
    db().from('reports').select('id', { count: 'exact', head: true }).gte('damaged_on', from).neq('status', 'digabung'),
    db().from('reports').select('id', { count: 'exact', head: true }).gte('damaged_on', from).eq('status', 'selesai'),
    db().from('rooms').select('id', { count: 'exact', head: true }),
    db().from('reports').select('created_at, resolved_at').gte('damaged_on', from).not('resolved_at', 'is', null).limit(1000),
  ]);
  for (const r of [total, done, rooms, resolved]) must(r, 'Gagal memuat ringkasan');
  const days = resolved.data.map((r) => (new Date(r.resolved_at) - new Date(r.created_at)) / 86400000).filter((d) => d >= 0);
  return {
    year,
    reports: total.count ?? 0,
    resolved: done.count ?? 0,
    rooms: rooms.count ?? 0,
    avg_resolve_days: days.length ? Math.round((days.reduce((a, b) => a + b, 0) / days.length) * 10) / 10 : null,
  };
}
