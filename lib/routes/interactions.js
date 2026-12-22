// Interaksi pengguna: komentar, voting 3 opsi, konfirmasi selesai / laporkan kembali, unggah media.
import { conflict, forbidden, notFound } from '../http.js';
import { db, must } from '../supabase.js';
import { requireUser } from '../auth.js';
import { createUploadSlots, verifyUploads } from '../media.js';
import { int, oneOf, text } from '../validate.js';
import { loadReport, VOTE_OPTIONS } from './reports.js';

export async function addComment({ req, params, body }) {
  const user = await requireUser(req);
  const report = await loadReport(params.code);
  if (report.status === 'digabung') throw conflict(`Laporan ini sudah digabung ke ${report.merged_into_code}. Tulis komentar di laporan utama.`);
  const content = text(body.body, 'body', { min: 1, max: 500, label: 'Komentar' });
  const row = must(await db().from('comments').insert({ report_id: report.id, user_id: user.id, body: content })
    .select('id, body, created_at').single(), 'Gagal mengirim komentar');
  return { status: 201, body: { comment: row } };
}

export async function deleteComment({ req, params }) {
  const user = await requireUser(req);
  const id = int(params.id, 'id', { min: 1 });
  const row = must(await db().from('comments').select('id, user_id').eq('id', id).maybeSingle());
  if (!row) throw notFound('Komentar tidak ditemukan');
  if (row.user_id !== user.id && user.role !== 'admin') throw forbidden('Anda hanya bisa menghapus komentar sendiri');
  must(await db().from('comments').delete().eq('id', id), 'Gagal menghapus komentar');
  return { ok: true };
}

// Aturan voting: satu suara per pengguna per laporan; pilih opsi yang sama lagi = batal
// (dikirim sebagai option: null). Pelapor tidak bisa memvoting laporannya sendiri, dan
// voting ditutup setelah laporan selesai dikonfirmasi.
export async function setVote({ req, params, body }) {
  const user = await requireUser(req);
  const report = await loadReport(params.code);
  if (report.reporter_id === user.id) throw forbidden('Anda tidak bisa memberi suara pada laporan sendiri');
  if (report.status === 'selesai') throw conflict('Voting ditutup karena laporan sudah selesai');
  if (report.status === 'ditolak') throw conflict('Voting ditutup karena laporan ditolak admin');
  if (report.status === 'digabung') throw conflict(`Laporan ini sudah digabung ke ${report.merged_into_code}. Beri suara di laporan utama.`);

  const option = body.option === null || body.option === '' ? null : oneOf(body.option, 'option', VOTE_OPTIONS, { label: 'Pilihan suara' });
  if (option === null) {
    must(await db().from('votes').delete().eq('report_id', report.id).eq('user_id', user.id), 'Gagal membatalkan suara');
  } else {
    must(await db().from('votes').upsert(
      { report_id: report.id, user_id: user.id, option, updated_at: new Date().toISOString() },
      { onConflict: 'report_id,user_id' },
    ), 'Gagal menyimpan suara');
  }
  const all = must(await db().from('votes').select('option').eq('report_id', report.id));
  const count = (o) => all.filter((v) => v.option === o).length;
  return { votes: { segera: count('segera'), cukup: count('cukup'), baru: count('baru'), total: all.length, mine: option } };
}

// Konfirmasi Selesai (pelapor) atau Laporkan Kembali Jika Masih Rusak
export async function followup({ req, params, body }) {
  const user = await requireUser(req);
  const report = await loadReport(params.code);
  const action = oneOf(body.action, 'action', ['konfirmasi', 'laporkan_ulang'], { label: 'Tindakan' });
  const isMine = report.reporter_id === user.id;

  if (action === 'konfirmasi') {
    if (!isMine) throw forbidden('Hanya pelapor yang dapat mengonfirmasi perbaikan');
    if (report.status !== 'perlu_konfirmasi') throw conflict('Laporan ini tidak sedang menunggu konfirmasi');
  } else {
    const allowed = (isMine && report.status === 'perlu_konfirmasi') || report.status === 'selesai';
    if (!allowed) throw conflict('Laporan ulang hanya bisa setelah perbaikan ditandai selesai');
  }
  const note = action === 'laporkan_ulang'
    ? text(body.note, 'note', { min: 5, max: 500, label: 'Keterangan kerusakan' })
    : (text(body.note, 'note', { max: 500, optional: true, label: 'Catatan' }) || '');
  const media = action === 'laporkan_ulang' ? await verifyUploads(user, 'laporan_ulang', body.media) : [];

  must(await db().rpc('fr_followup', {
    p_report_id: report.id, p_user_id: user.id, p_action: action, p_note: note, p_media: media,
  }), 'Gagal menyimpan tindak lanjut');
  return { ok: true, status: action === 'konfirmasi' ? 'selesai' : 'dibuka_ulang' };
}

export async function signUploads({ req, body }) {
  const user = await requireUser(req);
  const slots = await createUploadSlots(user, body.purpose, body.files);
  return { status: 201, body: { uploads: slots } };
}
