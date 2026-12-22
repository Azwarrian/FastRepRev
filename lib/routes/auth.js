import { conflict, HttpError } from '../http.js';
import { db, must } from '../supabase.js';
import { hashPassword, needsRehash, verifyPassword } from '../password.js';
import { USER_COLUMNS, publicUser, requireUser, signToken, touchLastSeen } from '../auth.js';
import { removeObjects, verifyUploads } from '../media.js';
import { text } from '../validate.js';

// Hash tiruan untuk menyamakan waktu respons saat username tidak ada
const DUMMY_HASH = hashPassword('fastrep-dummy-password');

export async function register({ body }) {
  const username = text(body.username, 'username', { min: 3, max: 20, label: 'Username' });
  if (!/^[A-Za-z0-9_.]{3,20}$/.test(username)) {
    throw new HttpError(400, 'Username hanya boleh huruf, angka, titik, dan garis bawah (3–20 karakter)', { field: 'username' });
  }
  const fullName = text(body.full_name, 'full_name', { min: 3, max: 100, label: 'Nama lengkap' });
  const password = typeof body.password === 'string' ? body.password : '';
  if (password.length < 8 || password.length > 72) {
    throw new HttpError(400, 'Password harus 8–72 karakter', { field: 'password' });
  }

  const existing = must(await db().from('app_users').select('id').ilike('username', username.replace(/_/g, '\\_')).maybeSingle());
  if (existing) throw conflict('Username sudah dipakai');

  const { data, error } = await db().from('app_users')
    .insert({ username, full_name: fullName, password_hash: hashPassword(password), role: 'user' })
    .select(USER_COLUMNS).single();
  if (error?.code === '23505') throw conflict('Username sudah dipakai');
  const user = must({ data, error });
  return { status: 201, body: { token: signToken(user), user: publicUser(user) } };
}

export async function login({ body }) {
  const username = text(body.username, 'username', { min: 1, max: 40, label: 'Username' });
  const password = typeof body.password === 'string' ? body.password : '';
  if (!/^[A-Za-z0-9_.]{3,20}$/.test(username)) throw new HttpError(401, 'Username atau password salah');
  const user = must(await db().from('app_users').select(USER_COLUMNS)
    .ilike('username', username.replace(/_/g, '\\_')).maybeSingle());

  const ok = verifyPassword(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !ok) throw new HttpError(401, 'Username atau password salah');
  if (!user.is_active) {
    throw new HttpError(403, user.blocked_reason
      ? `Akun Anda diblokir admin sarpras. Alasan: ${user.blocked_reason}. Hubungi Sarpras FST bila merasa ini keliru.`
      : 'Akun dinonaktifkan. Hubungi admin.');
  }

  // Perbarui hash format lama (Django PBKDF2 / SHA-256) ke scrypt setelah login berhasil
  if (needsRehash(user.password_hash)) {
    const newHash = hashPassword(password);
    const { error } = await db().from('app_users').update({ password_hash: newHash }).eq('id', user.id);
    if (!error) user.password_hash = newHash;
  }
  await touchLastSeen(user, true);
  return { token: signToken(user), user: publicUser(user) };
}

export async function me({ req }) {
  const user = await requireUser(req);
  return { user: publicUser(user) };
}

// Ganti password sendiri. Mengembalikan token baru karena token lama otomatis
// tidak berlaku (token menyimpan sidik jari hash password).
export async function changePassword({ req, body }) {
  const user = await requireUser(req);
  const current = typeof body.current_password === 'string' ? body.current_password : '';
  const next = typeof body.new_password === 'string' ? body.new_password : '';
  // 400, bukan 401: password lama yang salah tidak boleh membuat pengguna ter-logout
  if (!verifyPassword(current, user.password_hash)) {
    throw new HttpError(400, 'Password saat ini salah', { field: 'current_password' });
  }
  if (next.length < 8 || next.length > 72) {
    throw new HttpError(400, 'Password baru harus 8–72 karakter', { field: 'new_password' });
  }
  if (next === current) {
    throw new HttpError(400, 'Password baru harus berbeda dari password saat ini', { field: 'new_password' });
  }
  const updated = must(await db().from('app_users')
    .update({ password_hash: hashPassword(next) }).eq('id', user.id)
    .select(USER_COLUMNS).single());
  return { token: signToken(updated), user: publicUser(updated) };
}

// Foto profil sendiri: browser mengunggah ke slot "avatar" (POST /uploads), lalu memanggil ini
// dengan path-nya. Foto lama dihapus dari Storage setelah yang baru tersimpan.
export async function setAvatar({ req, body }) {
  const user = await requireUser(req);
  const [file] = await verifyUploads(user, 'avatar', [{ path: body.path }]);
  const updated = must(await db().from('app_users')
    .update({ avatar_url: file.url, avatar_path: file.path }).eq('id', user.id)
    .select(USER_COLUMNS).single(), 'Gagal menyimpan foto profil');
  if (user.avatar_path && user.avatar_path !== file.path) await removeObjects([user.avatar_path]);
  return { user: publicUser(updated) };
}

export async function deleteAvatar({ req }) {
  const user = await requireUser(req);
  const updated = must(await db().from('app_users')
    .update({ avatar_url: null, avatar_path: null }).eq('id', user.id)
    .select(USER_COLUMNS).single(), 'Gagal menghapus foto profil');
  if (user.avatar_path) await removeObjects([user.avatar_path]);
  return { user: publicUser(updated) };
}
