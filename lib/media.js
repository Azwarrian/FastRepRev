// Unggah bukti foto & video ke Supabase Storage.
// Alur: (1) browser minta slot -> backend validasi tipe/ukuran & membuat signed upload URL,
//       (2) browser mengunggah file langsung ke Supabase Storage (melewati batas body 4.5 MB Vercel),
//       (3) saat laporan/tindakan disimpan, backend memverifikasi objek benar-benar ada,
//           pemiliknya benar, ukuran & MIME sesuai, lalu menyimpan URL publiknya di tabel report_media.
import crypto from 'node:crypto';
import { HttpError, badRequest, forbidden } from './http.js';
import { BUCKET, db } from './supabase.js';

export const MEDIA_RULES = {
  image: { types: ['image/jpeg', 'image/png', 'image/webp'], maxBytes: 8 * 1024 * 1024, label: 'Foto' },
  video: { types: ['video/mp4', 'video/webm', 'video/quicktime'], maxBytes: 50 * 1024 * 1024, label: 'Video' },
  maxFiles: 4,
  maxVideos: 2,
};

const EXT = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
  'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov',
};

export const PURPOSES = ['laporan', 'perbaikan', 'laporan_ulang', 'avatar'];
// Foto profil: satu gambar kecil (browser sudah memotong persegi & memperkecil sebelum unggah)
const AVATAR_MAX_BYTES = 2 * 1024 * 1024;

export function kindOf(mime) {
  if (MEDIA_RULES.image.types.includes(mime)) return 'image';
  if (MEDIA_RULES.video.types.includes(mime)) return 'video';
  return null;
}

const mb = (n) => `${Math.round(n / 1024 / 1024)} MB`;

function checkAvatarMeta(metas) {
  if (metas.length !== 1) throw badRequest('Unggah satu foto profil', { field: 'avatar' });
  const [m] = metas;
  if (m.kind !== 'image') throw badRequest('Foto profil harus berupa gambar JPG, PNG, atau WebP', { field: 'avatar' });
  if (m.size > AVATAR_MAX_BYTES) throw badRequest('Foto profil maksimal 2 MB', { field: 'avatar' });
}

function checkFileMeta(file, index) {
  const type = String(file?.type || '').toLowerCase();
  const size = Number(file?.size);
  const kind = kindOf(type);
  const name = String(file?.name || `file ${index + 1}`).slice(0, 80);
  if (!kind) throw badRequest(`${name}: tipe file tidak didukung. Gunakan JPG, PNG, WebP, MP4, WebM, atau MOV.`, { field: 'media' });
  if (!Number.isFinite(size) || size <= 0) throw badRequest(`${name}: ukuran file tidak valid`, { field: 'media' });
  const rule = MEDIA_RULES[kind];
  if (size > rule.maxBytes) throw badRequest(`${name}: ${rule.label} maksimal ${mb(rule.maxBytes)}`, { field: 'media' });
  return { type, size, kind };
}

function checkCounts(kinds) {
  if (kinds.length > MEDIA_RULES.maxFiles) throw badRequest(`Maksimal ${MEDIA_RULES.maxFiles} file per unggahan`, { field: 'media' });
  if (kinds.filter((k) => k === 'video').length > MEDIA_RULES.maxVideos) {
    throw badRequest(`Maksimal ${MEDIA_RULES.maxVideos} video per unggahan`, { field: 'media' });
  }
}

function assertPurposeAllowed(user, purpose) {
  if (!PURPOSES.includes(purpose)) throw badRequest('Jenis unggahan tidak valid', { field: 'purpose' });
  if (purpose === 'perbaikan' && user.role !== 'admin') throw forbidden('Hanya admin yang dapat mengunggah bukti perbaikan');
}

const folderFor = (purpose, userId) => `${purpose}/${userId}/${new Date().toISOString().slice(0, 7)}`;

export async function createUploadSlots(user, purpose, files) {
  assertPurposeAllowed(user, purpose);
  if (!Array.isArray(files) || files.length === 0) throw badRequest('Pilih minimal satu file', { field: 'media' });
  const metas = files.map(checkFileMeta);
  if (purpose === 'avatar') checkAvatarMeta(metas);
  else checkCounts(metas.map((m) => m.kind));

  const storage = db().storage.from(BUCKET);
  const folder = folderFor(purpose, user.id);
  return Promise.all(metas.map(async (m) => {
    const path = `${folder}/${crypto.randomUUID()}.${EXT[m.type]}`;
    const { data, error } = await storage.createSignedUploadUrl(path);
    if (error) {
      console.error('[storage] createSignedUploadUrl', error.message);
      throw new HttpError(502, 'Gagal menyiapkan unggahan. Pastikan bucket Supabase Storage sudah dibuat.');
    }
    return { path, signed_url: data.signedUrl, token: data.token, kind: m.kind, type: m.type, size: m.size };
  }));
}

// Verifikasi daftar path hasil unggahan; kembalikan baris siap simpan untuk fr_insert_media
export async function verifyUploads(user, purpose, items) {
  if (items === undefined || items === null) return [];
  if (!Array.isArray(items)) throw badRequest('Daftar media tidak valid', { field: 'media' });
  if (items.length === 0) return [];
  assertPurposeAllowed(user, purpose);

  const prefix = `${purpose}/${user.id}/`;
  const paths = [...new Set(items.map((it) => String(it?.path || '')))];
  if (paths.length !== items.length) throw badRequest('File yang sama dikirim dua kali', { field: 'media' });
  if (paths.length > MEDIA_RULES.maxFiles) throw badRequest(`Maksimal ${MEDIA_RULES.maxFiles} file per unggahan`, { field: 'media' });

  const storage = db().storage.from(BUCKET);
  const rows = await Promise.all(paths.map(async (path) => {
    if (!path.startsWith(prefix) || path.includes('..') || !/^[\w\-/.]+$/.test(path)) {
      throw forbidden('File unggahan tidak valid untuk akun ini');
    }
    const slash = path.lastIndexOf('/');
    const folder = path.slice(0, slash);
    const name = path.slice(slash + 1);
    const { data, error } = await storage.list(folder, { search: name, limit: 5 });
    const obj = !error && Array.isArray(data) ? data.find((o) => o.name === name) : null;
    if (!obj) throw badRequest('File belum selesai diunggah. Coba unggah ulang.', { field: 'media' });
    const mime = String(obj.metadata?.mimetype || '').toLowerCase();
    const size = Number(obj.metadata?.size || 0);
    const kind = kindOf(mime);
    const max = purpose === 'avatar' ? AVATAR_MAX_BYTES : MEDIA_RULES[kind]?.maxBytes;
    if (!kind || (purpose === 'avatar' && kind !== 'image') || size <= 0 || size > max) {
      await storage.remove([path]);
      throw badRequest('File tidak memenuhi syarat tipe/ukuran dan telah dihapus', { field: 'media' });
    }
    return { path, url: storage.getPublicUrl(path).data.publicUrl, kind, mime, size };
  }));
  if (purpose === 'avatar') { if (rows.length !== 1) throw badRequest('Unggah satu foto profil', { field: 'avatar' }); }
  else checkCounts(rows.map((r) => r.kind));
  return rows;
}

export async function removeObjects(paths) {
  if (!paths.length) return;
  const { error } = await db().storage.from(BUCKET).remove(paths);
  if (error) console.error('[storage] remove', error.message);
}
