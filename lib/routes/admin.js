// Fitur admin: penanganan (beli baru / servis), tandai selesai + bukti, statistik,
// info renovasi, dan master lokasi.
import { HttpError, badRequest, notFound } from '../http.js';
import { db, must } from '../supabase.js';
import { requireAdmin, requireUser } from '../auth.js';
import { verifyUploads } from '../media.js';
import { addDays, bool, int, isoDate, money, oneOf, text, todayJakarta } from '../validate.js';
import { AUTO_CLOSE_DAYS, loadReport } from './reports.js';

export const SERVICE_DURATIONS = {
  '1-2_hari': { label: '1–2 hari', days: 2 },
  '3-7_hari': { label: '3–7 hari', days: 7 },
  '1-2_minggu': { label: '1–2 minggu', days: 14 },
  '2-4_minggu': { label: '2–4 minggu', days: 28 },
  custom: { label: 'Tentukan jumlah hari', days: null },
};

export async function saveHandling({ req, params, body }) {
  const admin = await requireAdmin(req);
  const report = await loadReport(params.code);
  if (report.status === 'ditolak') throw new HttpError(409, 'Laporan ini ditolak. Batalkan penolakan dulu untuk menanganinya.');
  if (report.status === 'digabung') throw new HttpError(409, `Laporan ini sudah digabung ke ${report.merged_into_code}. Tangani laporan utamanya.`);
  const method = oneOf(body.method, 'method', ['BELI_BARU', 'SERVIS'], { label: 'Jenis penanganan' });
  const startedOn = isoDate(body.started_on || todayJakarta(), 'started_on', { label: 'Tanggal mulai' });

  let duration = null; let days = null; let eta = isoDate(body.estimated_done_on, 'estimated_done_on', { optional: true, label: 'Estimasi selesai' });
  if (method === 'SERVIS') {
    duration = oneOf(body.service_duration, 'service_duration', Object.keys(SERVICE_DURATIONS), { label: 'Durasi servis' });
    days = duration === 'custom'
      ? int(body.service_days, 'service_days', { min: 1, max: 365, label: 'Jumlah hari servis' })
      : SERVICE_DURATIONS[duration].days;
    if (!eta) eta = addDays(startedOn, days);
  }
  if (eta && eta < startedOn) throw badRequest('Estimasi selesai tidak boleh sebelum tanggal mulai', { field: 'estimated_done_on' });

  const handlingId = must(await db().rpc('fr_save_handling', {
    p_report_id: report.id, p_admin_id: admin.id, p_method: method, p_service_duration: duration,
    p_service_days: days, p_started_on: startedOn, p_estimated_done_on: eta,
    p_estimated_cost: money(body.estimated_cost, 'estimated_cost', { label: 'Estimasi biaya' }),
    p_vendor: text(body.vendor, 'vendor', { max: 120, optional: true, label: 'Vendor' }),
    p_note: text(body.note, 'note', { max: 500, optional: true, label: 'Catatan' }),
  }), 'Gagal menyimpan penanganan');

  // Petugas yang mengerjakan (opsional): harus petugas aktif
  if (Object.prototype.hasOwnProperty.call(body, 'officer_id')) {
    const officerId = int(body.officer_id, 'officer_id', { min: 1, optional: true, label: 'Petugas' });
    if (officerId) {
      const off = must(await db().from('officers').select('id, is_active').eq('id', officerId).maybeSingle());
      if (!off || !off.is_active) throw badRequest('Petugas tidak ditemukan atau sudah nonaktif', { field: 'officer_id' });
    }
    must(await db().from('handlings').update({ officer_id: officerId || null }).eq('id', handlingId), 'Gagal menyimpan petugas');
  }
  return { ok: true, handling_id: handlingId };
}

export async function completeReport({ req, params, body }) {
  const admin = await requireAdmin(req);
  const report = await loadReport(params.code);
  if (report.status !== 'diproses') throw badRequest('Hanya laporan berstatus Diproses yang bisa ditandai selesai');
  const media = await verifyUploads(admin, 'perbaikan', body.media);
  if (!media.length) throw badRequest('Unggah minimal satu foto/video bukti perbaikan', { field: 'media' });
  must(await db().rpc('fr_complete_report', {
    p_report_id: report.id, p_admin_id: admin.id,
    p_note: text(body.note, 'note', { max: 500, optional: true, label: 'Catatan penyelesaian' }) || '',
    p_media: media,
  }), 'Gagal menandai selesai');
  return { ok: true };
}

// ---------------------------------------------------------------------
// Laporan ganda: gabungkan ke laporan utama (status "digabung") / pisahkan lagi
// ---------------------------------------------------------------------
export async function mergeReport({ req, params, body }) {
  const admin = await requireAdmin(req);
  const report = await loadReport(params.code);
  const into = await loadReport(text(body.into, 'into', { min: 4, max: 20, label: 'Laporan utama' }));
  must(await db().rpc('fr_merge_report', {
    p_report_id: report.id, p_into_id: into.id, p_admin_id: admin.id,
    p_note: text(body.note, 'note', { max: 300, optional: true, label: 'Catatan' }) || '',
  }), 'Gagal menggabungkan laporan');
  return { ok: true, code: report.code, into: into.code };
}

export async function unmergeReport({ req, params }) {
  const admin = await requireAdmin(req);
  const report = await loadReport(params.code);
  must(await db().rpc('fr_unmerge_report', { p_report_id: report.id, p_admin_id: admin.id }), 'Gagal memisahkan laporan');
  return { ok: true };
}

// ---------------------------------------------------------------------
// Otomasi: laporan "perlu konfirmasi" otomatis Selesai setelah AUTO_CLOSE_DAYS hari tanpa respons pelapor
// ---------------------------------------------------------------------
export async function automationOverview({ req }) {
  await requireAdmin(req);
  const [info, state, waiting, runs, closed] = await Promise.all([
    db().rpc('fr_automation_info'),
    db().from('automation_state').select('last_run_at, last_trigger').eq('id', 1).maybeSingle(),
    db().from('v_reports').select('id, code, item_name, building_name, room_name, is_anonymous, reporter_full_name, updated_at')
      .eq('status', 'perlu_konfirmasi').limit(200),
    db().from('automation_runs').select('id, ran_at, trigger, closed_count, codes, app_users(full_name)').order('ran_at', { ascending: false }).limit(10),
    db().from('status_history').select('id, created_at, reports!inner(code, item_name)')
      .is('actor_id', null).eq('to_status', 'selesai').ilike('note', 'Otomatis selesai%')
      .order('created_at', { ascending: false }).limit(20),
  ]).then((rs) => rs.map((r) => must(r, 'Gagal memuat data otomasi')));

  // Tenggat per laporan = riwayat terakhir ke "perlu_konfirmasi" + N hari
  let since = new Map();
  if (waiting.length) {
    const hist = must(await db().from('status_history').select('report_id, created_at')
      .eq('to_status', 'perlu_konfirmasi').in('report_id', waiting.map((w) => w.id)), 'Gagal memuat data otomasi');
    since = hist.reduce((m, h) => (!m.has(h.report_id) || h.created_at > m.get(h.report_id) ? m.set(h.report_id, h.created_at) : m), new Map());
  }
  const now = Date.now();
  const due = waiting.map((w) => {
    const from = since.get(w.id) || w.updated_at;
    const at = new Date(new Date(from).getTime() + AUTO_CLOSE_DAYS * 86400000);
    return {
      code: w.code, item_name: w.item_name, location: `${w.building_name} · ${w.room_name}`,
      reporter: w.is_anonymous ? `Anonim (${w.reporter_full_name})` : w.reporter_full_name,
      waiting_since: from, auto_close_at: at.toISOString(), overdue: at.getTime() <= now,
    };
  }).sort((a, b) => a.auto_close_at.localeCompare(b.auto_close_at));

  return {
    rule: { days: AUTO_CLOSE_DAYS, from_status: 'perlu_konfirmasi', to_status: 'selesai' },
    schedule: info || { scheduled: false },
    last_run: state || null,
    due,
    runs: runs.map((r) => ({ id: r.id, ran_at: r.ran_at, trigger: r.trigger, closed_count: r.closed_count, codes: r.codes, by: r.app_users?.full_name || null })),
    closed: closed.map((c) => ({ id: c.id, at: c.created_at, code: c.reports.code, item_name: c.reports.item_name })),
  };
}

export async function runAutomation({ req }) {
  const admin = await requireAdmin(req);
  const result = must(await db().rpc('fr_auto_close_reports', { p_days: AUTO_CLOSE_DAYS, p_trigger: 'manual', p_actor: admin.id }),
    'Gagal menjalankan otomasi');
  return { ok: true, closed: result?.closed ?? 0, codes: result?.codes ?? [] };
}

export async function stats({ req, query }) {
  await requireAdmin(req);
  const year = int(query.year || 2026, 'year', { min: 2000, max: 2100, label: 'Tahun' });
  return must(await db().rpc('fr_stats', { p_year: year }), 'Gagal memuat statistik');
}

// ---------- Info renovasi ----------
const RENO_COLUMNS = 'id, title, body, building_id, location_note, level, starts_on, ends_on, is_active, created_at, updated_at, buildings(name, code)';

function renovationInput(body, partial = false) {
  const out = {};
  const has = (k) => !partial || Object.prototype.hasOwnProperty.call(body, k);
  if (has('title')) out.title = text(body.title, 'title', { min: 3, max: 120, label: 'Judul' });
  if (has('body')) out.body = text(body.body, 'body', { max: 500, optional: true, label: 'Keterangan' }) || '';
  if (has('building_id')) out.building_id = int(body.building_id, 'building_id', { min: 1, optional: true, label: 'Gedung' });
  if (has('location_note')) out.location_note = text(body.location_note, 'location_note', { max: 120, optional: true, label: 'Lokasi' });
  if (has('level')) out.level = oneOf(body.level || 'info', 'level', ['info', 'penting'], { label: 'Tingkat' });
  if (has('starts_on')) out.starts_on = isoDate(body.starts_on || todayJakarta(), 'starts_on', { label: 'Tanggal mulai' });
  if (has('ends_on')) out.ends_on = isoDate(body.ends_on, 'ends_on', { optional: true, label: 'Tanggal selesai' });
  if (has('is_active')) out.is_active = bool(body.is_active);
  if (out.starts_on && out.ends_on && out.ends_on < out.starts_on) {
    throw badRequest('Tanggal selesai tidak boleh sebelum tanggal mulai', { field: 'ends_on' });
  }
  return out;
}

// Banner untuk Beranda: aktif, belum lewat, dan mulai dalam 14 hari ke depan
export async function activeRenovations({ req }) {
  await requireUser(req);
  const today = todayJakarta();
  const rows = must(await db().from('renovations').select(RENO_COLUMNS)
    .eq('is_active', true).lte('starts_on', addDays(today, 14))
    .or(`ends_on.is.null,ends_on.gte.${today}`)
    .order('level', { ascending: false }).order('starts_on'));
  return { items: rows, today };
}

export async function listRenovations({ req }) {
  await requireAdmin(req);
  return { items: must(await db().from('renovations').select(RENO_COLUMNS).order('is_active', { ascending: false }).order('starts_on', { ascending: false })) };
}

export async function createRenovation({ req, body }) {
  const admin = await requireAdmin(req);
  const row = must(await db().from('renovations').insert({ ...renovationInput(body), created_by: admin.id }).select(RENO_COLUMNS).single(), 'Gagal menyimpan info renovasi');
  return { status: 201, body: { item: row } };
}

export async function updateRenovation({ req, params, body }) {
  await requireAdmin(req);
  const id = int(params.id, 'id', { min: 1 });
  const patch = renovationInput(body, true);
  if (!Object.keys(patch).length) throw badRequest('Tidak ada perubahan');
  const current = must(await db().from('renovations').select('starts_on, ends_on').eq('id', id).maybeSingle());
  if (!current) throw notFound('Info renovasi tidak ditemukan');
  const starts = patch.starts_on ?? current.starts_on;
  const ends = Object.prototype.hasOwnProperty.call(patch, 'ends_on') ? patch.ends_on : current.ends_on;
  if (ends && ends < starts) throw badRequest('Tanggal selesai tidak boleh sebelum tanggal mulai', { field: 'ends_on' });
  patch.updated_at = new Date().toISOString();
  const row = must(await db().from('renovations').update(patch).eq('id', id).select(RENO_COLUMNS).single(), 'Gagal memperbarui info renovasi');
  return { item: row };
}

export async function deleteRenovation({ req, params }) {
  await requireAdmin(req);
  const id = int(params.id, 'id', { min: 1 });
  must(await db().from('renovations').delete().eq('id', id), 'Gagal menghapus info renovasi');
  return { ok: true };
}

// ---------- Master lokasi ----------
export async function addLocation({ req, body }) {
  await requireAdmin(req);
  const type = oneOf(body.type, 'type', ['building', 'floor', 'room', 'asset'], { label: 'Jenis data' });
  const name = text(body.name, 'name', { min: type === 'floor' || type === 'room' ? 1 : 2, max: 80, label: 'Nama' });
  let table; let row;
  if (type === 'building') {
    table = 'buildings';
    row = { name, code: text(body.code, 'code', { min: 1, max: 12, label: 'Kode gedung' }).toUpperCase() };
  } else if (type === 'floor') {
    table = 'floors';
    row = { name, building_id: int(body.parent_id, 'parent_id', { min: 1, label: 'Gedung' }), level: int(body.level ?? 0, 'level', { min: -5, max: 100, label: 'Nomor lantai' }) };
  } else if (type === 'room') {
    table = 'rooms';
    row = { name, floor_id: int(body.parent_id, 'parent_id', { min: 1, label: 'Lantai' }), code: text(body.code, 'code', { max: 20, optional: true, label: 'Kode ruangan' }) };
  } else {
    table = 'assets';
    row = {
      name, room_id: int(body.parent_id, 'parent_id', { min: 1, label: 'Ruangan' }),
      category_id: int(body.category_id, 'category_id', { min: 1, label: 'Kategori' }),
      tag: text(body.tag, 'tag', { max: 40, optional: true, label: 'Nomor inventaris' }),
    };
  }
  const created = must(await db().from(table).insert(row).select('id').single(), 'Gagal menambah data lokasi');
  return { status: 201, body: { id: created.id, type } };
}

// ---------- Master lokasi: hapus & nonaktifkan ----------
const LOC = {
  building: { table: 'buildings', label: 'Gedung', reportKey: 'building_id', child: { table: 'floors', key: 'building_id', label: 'lantai' } },
  floor: { table: 'floors', label: 'Lantai', reportKey: 'floor_id', child: { table: 'rooms', key: 'floor_id', label: 'ruangan' } },
  room: { table: 'rooms', label: 'Ruangan', reportKey: 'room_id', child: { table: 'assets', key: 'room_id', label: 'barang' } },
  asset: { table: 'assets', label: 'Barang', reportKey: 'asset_id', child: null },
};

async function loadLocation(params) {
  const type = oneOf(params.type, 'type', Object.keys(LOC), { label: 'Jenis data' });
  const id = int(params.id, 'id', { min: 1, label: 'ID' });
  const conf = LOC[type];
  const row = must(await db().from(conf.table).select('id, name').eq('id', id).maybeSingle(), 'Gagal memuat data lokasi');
  if (!row) throw notFound(`${conf.label} tidak ditemukan`);
  return { type, id, conf, row };
}

const countRows = async (table, key, id) => {
  const r = await db().from(table).select('id', { count: 'exact', head: true }).eq(key, id);
  must(r, 'Gagal memeriksa pemakaian data');
  return r.count ?? 0;
};

export async function deleteLocation({ req, params }) {
  await requireAdmin(req);
  const { type, id, conf, row } = await loadLocation(params);
  const used = await countRows('reports', conf.reportKey, id);
  // Barang boleh dihapus walau pernah dilaporkan: laporan tetap menyimpan nama barangnya.
  // Gedung/lantai/ruangan yang dipakai laporan tidak boleh hilang, cukup dinonaktifkan.
  if (used > 0 && type !== 'asset') {
    throw new HttpError(409, `${conf.label} “${row.name}” dipakai ${used} laporan, jadi tidak bisa dihapus. Nonaktifkan saja agar tidak muncul lagi saat melapor.`, { reason: 'in_use', reports: used });
  }
  must(await db().from(conf.table).delete().eq('id', id), `Gagal menghapus ${conf.label.toLowerCase()}`);
  return { ok: true, type, id, name: row.name, reports_kept: type === 'asset' ? used : 0 };
}

export async function setLocationActive({ req, params, body }) {
  await requireAdmin(req);
  const { type, id, conf, row } = await loadLocation(params);
  const active = bool(body.is_active);
  must(await db().from(conf.table).update({ is_active: active }).eq('id', id), `Gagal mengubah status ${conf.label.toLowerCase()}`);
  return { ok: true, type, id, name: row.name, is_active: active };
}

// Tolak laporan (laporan ganda, bukan kerusakan, di luar wewenang, dll.). Alasan wajib dan
// ditampilkan ke pelapor; tercatat di riwayat status.
export async function rejectReport({ req, params, body }) {
  const admin = await requireAdmin(req);
  const report = await loadReport(params.code);
  const reason = text(body.reason, 'reason', { min: 5, max: 500, label: 'Alasan penolakan' });
  must(await db().rpc('fr_reject_report', { p_report_id: report.id, p_admin_id: admin.id, p_reason: reason }), 'Gagal menolak laporan');
  return { ok: true, status: 'ditolak' };
}

export async function unrejectReport({ req, params }) {
  const admin = await requireAdmin(req);
  const report = await loadReport(params.code);
  must(await db().rpc('fr_unreject_report', { p_report_id: report.id, p_admin_id: admin.id }), 'Gagal membatalkan penolakan');
  return { ok: true, status: 'menunggu' };
}
