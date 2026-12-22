// Lupa password tanpa email: pengguna mengajukan permintaan → admin membuat kode sekali pakai
// (berlaku 60 menit) dan memberikannya lewat WhatsApp/langsung → pengguna memasukkan kode + password baru.
// Kode tidak pernah disimpan apa adanya, hanya HMAC-nya. Maksimal 5 kali salah per kode.
import crypto from 'node:crypto';
import { HttpError, badRequest, notFound } from '../http.js';
import { db, must } from '../supabase.js';
import { publicUser, requireAdmin, signToken, USER_COLUMNS } from '../auth.js';
import { hashPassword } from '../password.js';
import { int, text } from '../validate.js';

const CODE_TTL_MINUTES = 60;
const MAX_ATTEMPTS = 5;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // tanpa 0/O, 1/I yang mudah tertukar
const GENERIC_OK = 'Jika username terdaftar, permintaan Anda sudah diteruskan ke admin sarpras. Admin akan memberikan kode reset.';

function secret() {
  const s = process.env.APP_JWT_SECRET;
  if (!s || s.length < 32) throw new HttpError(500, 'Server belum dikonfigurasi: APP_JWT_SECRET minimal 32 karakter');
  return s;
}
const normalize = (code) => String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const codeHash = (resetId, code) => crypto.createHmac('sha256', secret()).update(`reset:${resetId}:${normalize(code)}`).digest('base64url');

function newCode() {
  const bytes = crypto.randomBytes(8);
  const raw = [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join('');
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

async function findUser(username) {
  const u = String(username || '').trim();
  if (!/^[A-Za-z0-9_.]{3,20}$/.test(u)) return null;
  return must(await db().from('app_users').select(USER_COLUMNS).ilike('username', u.replace(/_/g, '\\_')).maybeSingle());
}

// Kode yang sudah lewat batas waktu ditandai kedaluwarsa
async function expireOld() {
  must(await db().from('password_resets').update({ status: 'kedaluwarsa' })
    .eq('status', 'dikirim').lt('expires_at', new Date().toISOString()));
}

// ---------- Publik (tanpa login) ----------
export async function requestReset({ body }) {
  const contact = text(body.contact, 'contact', { max: 120, optional: true, label: 'Kontak' }) || null;
  const user = await findUser(body.username);
  // Jawaban selalu sama agar tidak bisa dipakai menebak username yang terdaftar
  if (!user || !user.is_active) return { ok: true, message: GENERIC_OK };
  const pending = must(await db().from('password_resets').select('id').eq('user_id', user.id)
    .eq('status', 'menunggu').order('requested_at', { ascending: false }).limit(1));
  if (pending.length) {
    // Kontak lama dipertahankan bila permintaan ulang tidak mengisinya
    must(await db().from('password_resets').update({ ...(contact ? { contact } : {}), requested_at: new Date().toISOString() }).eq('id', pending[0].id));
  } else {
    must(await db().from('password_resets').insert({ user_id: user.id, contact }), 'Gagal mengirim permintaan');
  }
  return { ok: true, message: GENERIC_OK };
}

export async function resetPassword({ body }) {
  const code = normalize(body.code);
  const next = typeof body.new_password === 'string' ? body.new_password : '';
  if (code.length !== 8) throw badRequest('Kode reset terdiri dari 8 karakter, mis. ABCD-2345', { field: 'code' });
  if (next.length < 8 || next.length > 72) throw badRequest('Password baru harus 8–72 karakter', { field: 'new_password' });
  const invalid = () => badRequest('Kode tidak valid atau sudah kedaluwarsa. Minta kode baru ke admin.', { field: 'code' });

  const user = await findUser(body.username);
  if (!user || !user.is_active) throw invalid();
  await expireOld();
  const [row] = must(await db().from('password_resets').select('id, code_hash, attempts, expires_at')
    .eq('user_id', user.id).eq('status', 'dikirim').order('issued_at', { ascending: false }).limit(1));
  if (!row) throw invalid();

  const given = Buffer.from(codeHash(row.id, code));
  const stored = Buffer.from(row.code_hash || '');
  if (given.length !== stored.length || !crypto.timingSafeEqual(given, stored)) {
    const attempts = row.attempts + 1;
    must(await db().from('password_resets').update({ attempts, ...(attempts >= MAX_ATTEMPTS ? { status: 'kedaluwarsa' } : {}) }).eq('id', row.id));
    throw attempts >= MAX_ATTEMPTS
      ? badRequest('Terlalu banyak percobaan. Kode ini tidak berlaku lagi; minta kode baru ke admin.', { field: 'code' })
      : badRequest(`Kode salah. Sisa ${MAX_ATTEMPTS - attempts} kali percobaan.`, { field: 'code' });
  }

  // Password baru → token lama otomatis tidak berlaku (sidik jari hash berubah)
  const updated = must(await db().from('app_users').update({ password_hash: hashPassword(next) })
    .eq('id', user.id).select(USER_COLUMNS).single(), 'Gagal menyimpan password baru');
  const now = new Date().toISOString();
  must(await db().from('password_resets').update({ status: 'dipakai', used_at: now }).eq('id', row.id));
  must(await db().from('password_resets').update({ status: 'kedaluwarsa' }).eq('user_id', user.id).in('status', ['menunggu', 'dikirim']));
  return { token: signToken(updated), user: publicUser(updated) };
}

// ---------- Admin ----------
const RESET_COLUMNS = 'id, contact, status, attempts, requested_at, issued_at, expires_at, used_at, app_users!password_resets_user_id_fkey(id, username, full_name, role, avatar_url)';

export async function listResets({ req }) {
  await requireAdmin(req);
  await expireOld();
  const since = new Date(Date.now() - 14 * 86400000).toISOString();
  const rows = must(await db().from('password_resets').select(RESET_COLUMNS)
    .or(`status.in.(menunggu,dikirim),requested_at.gte.${since}`)
    .order('requested_at', { ascending: false }).limit(100));
  return {
    items: rows.map(({ app_users: u, ...r }) => ({ ...r, user: u })),
    ttl_minutes: CODE_TTL_MINUTES,
  };
}

async function issue(resetId, admin) {
  const code = newCode();
  const expiresAt = new Date(Date.now() + CODE_TTL_MINUTES * 60000).toISOString();
  must(await db().from('password_resets').update({
    status: 'dikirim', code_hash: codeHash(resetId, code), attempts: 0,
    issued_at: new Date().toISOString(), issued_by: admin.id, expires_at: expiresAt,
  }).eq('id', resetId), 'Gagal membuat kode reset');
  return { code, expires_at: expiresAt, ttl_minutes: CODE_TTL_MINUTES };
}

// Buat (atau buat ulang) kode untuk permintaan yang ada
export async function issueReset({ req, params }) {
  const admin = await requireAdmin(req);
  const id = int(params.id, 'id', { min: 1 });
  const row = must(await db().from('password_resets').select('id, user_id, status').eq('id', id).maybeSingle());
  if (!row) throw notFound('Permintaan reset tidak ditemukan');
  if (!['menunggu', 'dikirim', 'kedaluwarsa'].includes(row.status)) throw badRequest('Permintaan ini sudah selesai');
  // Satu kode aktif per pengguna: kode lain milik pengguna ini dibatalkan
  must(await db().from('password_resets').update({ status: 'kedaluwarsa' }).eq('user_id', row.user_id).eq('status', 'dikirim').neq('id', id));
  return issue(id, admin);
}

// Admin membuat kode langsung untuk username (mis. pengguna menghubungi sarpras secara langsung)
export async function createReset({ req, body }) {
  const admin = await requireAdmin(req);
  const user = await findUser(body.username);
  if (!user) throw badRequest('Username tidak ditemukan', { field: 'username' });
  if (!user.is_active) throw badRequest('Akun ini nonaktif', { field: 'username' });
  must(await db().from('password_resets').update({ status: 'kedaluwarsa' }).eq('user_id', user.id).in('status', ['menunggu', 'dikirim']));
  const row = must(await db().from('password_resets').insert({ user_id: user.id, contact: text(body.contact, 'contact', { max: 120, optional: true }) || null })
    .select('id').single(), 'Gagal membuat permintaan reset');
  return { ...(await issue(row.id, admin)), user: { username: user.username, full_name: user.full_name } };
}

export async function rejectReset({ req, params }) {
  await requireAdmin(req);
  const id = int(params.id, 'id', { min: 1 });
  must(await db().from('password_resets').update({ status: 'ditolak', code_hash: null }).eq('id', id).in('status', ['menunggu', 'dikirim']));
  return { ok: true };
}
