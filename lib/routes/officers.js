// Admin · Petugas: petugas sarpras per gedung & lantai beserta nomor HP (untuk dihubungi lewat WhatsApp/telepon).
// Nomor HP hanya dikirim ke admin; pengguna biasa hanya melihat nama petugas di bagian Penanganan.
import { badRequest, notFound } from '../http.js';
import { db, must } from '../supabase.js';
import { requireAdmin } from '../auth.js';
import { bool, int, text } from '../validate.js';

// "0857 77 29 3710", "+62 857-7729-3710", "6285777293710" -> "085777293710"
export function normalizePhone(v) {
  let d = String(v ?? '').replace(/[^\d+]/g, '');
  if (d.startsWith('+62')) d = `0${d.slice(3)}`;
  else if (d.startsWith('62')) d = `0${d.slice(2)}`;
  d = d.replace(/\D/g, '');
  if (!/^0\d{8,14}$/.test(d)) throw badRequest('Nomor HP tidak valid. Contoh: 0857 7729 3710', { field: 'phone' });
  return d;
}

const COLUMNS = 'id, full_name, phone, building_id, note, is_active, created_at, updated_at, buildings(name, code), officer_floors(floor_id, floors(id, name, level))';

export function presentOfficer(o) {
  return {
    id: o.id, full_name: o.full_name, phone: o.phone, note: o.note, is_active: o.is_active,
    building_id: o.building_id, building_name: o.buildings?.name || null,
    floors: (o.officer_floors || []).map((x) => x.floors).filter(Boolean).sort((a, b) => a.level - b.level),
  };
}

export async function listOfficers({ req }) {
  await requireAdmin(req);
  const [rows, open] = await Promise.all([
    db().from('officers').select(COLUMNS).order('full_name'),
    db().from('handlings').select('officer_id').is('completed_at', null).not('officer_id', 'is', null),
  ]).then((rs) => rs.map((r) => must(r, 'Gagal memuat petugas')));
  const busy = open.reduce((m, h) => m.set(h.officer_id, (m.get(h.officer_id) || 0) + 1), new Map());
  return { items: rows.map((o) => ({ ...presentOfficer(o), open_handlings: busy.get(o.id) || 0 })) };
}

async function officerInput(body, partial) {
  const has = (k) => !partial || Object.prototype.hasOwnProperty.call(body, k);
  const out = {};
  if (has('full_name')) out.full_name = text(body.full_name, 'full_name', { min: 3, max: 100, label: 'Nama petugas' });
  if (has('phone')) out.phone = normalizePhone(body.phone);
  if (has('building_id')) out.building_id = int(body.building_id, 'building_id', { min: 1, label: 'Gedung' });
  if (has('note')) out.note = text(body.note, 'note', { max: 200, optional: true, label: 'Catatan' }) || null;
  // Petugas baru aktif kecuali dinyatakan lain
  if (body.is_active !== undefined && has('is_active')) out.is_active = bool(body.is_active);
  let floors = null;
  if (has('floor_ids')) {
    const ids = [...new Set((Array.isArray(body.floor_ids) ? body.floor_ids : []).map((x) => int(x, 'floor_ids', { min: 1, label: 'Lantai' })))];
    if (!ids.length) throw badRequest('Pilih minimal satu lantai yang dipegang', { field: 'floor_ids' });
    floors = ids;
  }
  return { out, floors };
}

// Lantai yang dipilih harus berada di gedung petugas
async function checkFloors(buildingId, floorIds) {
  const rows = must(await db().from('floors').select('id, building_id').in('id', floorIds));
  if (rows.length !== floorIds.length || rows.some((f) => f.building_id !== buildingId)) {
    throw badRequest('Lantai yang dipilih harus berada di gedung yang sama', { field: 'floor_ids' });
  }
}

async function setFloors(officerId, floorIds) {
  must(await db().from('officer_floors').delete().eq('officer_id', officerId), 'Gagal menyimpan lantai petugas');
  must(await db().from('officer_floors').insert(floorIds.map((f) => ({ officer_id: officerId, floor_id: f }))), 'Gagal menyimpan lantai petugas');
}

export async function createOfficer({ req, body }) {
  await requireAdmin(req);
  const { out, floors } = await officerInput(body, false);
  await checkFloors(out.building_id, floors);
  const row = must(await db().from('officers').insert(out).select('id').single(), 'Gagal menambah petugas');
  await setFloors(row.id, floors);
  return { status: 201, body: { ok: true, id: row.id } };
}

export async function updateOfficer({ req, params, body }) {
  await requireAdmin(req);
  const id = int(params.id, 'id', { min: 1 });
  const cur = must(await db().from('officers').select('id, building_id').eq('id', id).maybeSingle());
  if (!cur) throw notFound('Petugas tidak ditemukan');
  const { out, floors } = await officerInput(body, true);
  const buildingId = out.building_id ?? cur.building_id;
  if (floors) await checkFloors(buildingId, floors);
  else if (out.building_id && out.building_id !== cur.building_id) throw badRequest('Pilih lantai di gedung yang baru', { field: 'floor_ids' });
  if (Object.keys(out).length) must(await db().from('officers').update({ ...out, updated_at: new Date().toISOString() }).eq('id', id), 'Gagal menyimpan petugas');
  if (floors) await setFloors(id, floors);
  return { ok: true };
}

// Hapus permanen; penanganan lama tetap ada (kolom petugasnya menjadi kosong)
export async function deleteOfficer({ req, params }) {
  await requireAdmin(req);
  const id = int(params.id, 'id', { min: 1 });
  must(await db().from('officers').delete().eq('id', id), 'Gagal menghapus petugas');
  return { ok: true };
}

// Untuk detail laporan (admin): petugas lantai laporan + semua petugas aktif di gedung itu (pilihan penanganan)
export async function officersForLocation(buildingId, floorId) {
  const rows = must(await db().from('officers').select(COLUMNS).eq('building_id', buildingId).eq('is_active', true).order('full_name'),
    'Gagal memuat petugas');
  const all = rows.map(presentOfficer);
  return {
    floor: all.filter((o) => o.floors.some((f) => f.id === floorId)),
    building: all,
  };
}
