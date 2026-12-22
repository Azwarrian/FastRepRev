// Autentikasi: token bertanda tangan HMAC-SHA256 (format JWT HS256) + cek pengguna aktif di Supabase.
import crypto from 'node:crypto';
import { HttpError, forbidden } from './http.js';
import { db, must } from './supabase.js';

const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 hari

function secret() {
  const s = process.env.APP_JWT_SECRET;
  if (!s || s.length < 32) {
    throw new HttpError(500, 'Server belum dikonfigurasi: APP_JWT_SECRET minimal 32 karakter');
  }
  return s;
}

const b64url = (buf) => Buffer.from(buf).toString('base64url');

// Sidik jari hash password: token lama otomatis tidak berlaku saat password diganti.
const fingerprint = (passwordHash) => crypto.createHash('sha256').update(passwordHash).digest('base64url').slice(0, 16);

export function signToken(user) {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const payload = b64url(JSON.stringify({ sub: String(user.id), role: user.role, pf: fingerprint(user.password_hash), iat: now, exp: now + TOKEN_TTL_SECONDS }));
  const sig = crypto.createHmac('sha256', secret()).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${sig}`;
}

function verifyToken(token) {
  const parts = String(token).split('.');
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  const expected = crypto.createHmac('sha256', secret()).update(`${header}.${payload}`).digest();
  const given = Buffer.from(sig, 'base64url');
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.exp || data.exp < Math.floor(Date.now() / 1000)) return null;
    return data;
  } catch {
    return null;
  }
}

export const USER_COLUMNS = 'id, username, full_name, role, is_active, created_at, password_hash, avatar_url, avatar_path, blocked_reason';

export function publicUser(u) {
  return { id: u.id, username: u.username, full_name: u.full_name, role: u.role, created_at: u.created_at, avatar_url: u.avatar_url || null };
}

// Mengembalikan pengguna aktif dari header Authorization, atau null
export async function authenticate(req) {
  const header = req.headers.authorization || req.headers.Authorization || '';
  const m = /^Bearer\s+(.+)$/i.exec(header);
  if (!m) return null;
  const claims = verifyToken(m[1].trim());
  if (!claims) return null;
  const user = must(await db().from('app_users').select(USER_COLUMNS).eq('id', claims.sub).maybeSingle());
  if (!user || !user.is_active || fingerprint(user.password_hash) !== claims.pf) return null;
  return user;
}

export async function requireUser(req) {
  const user = await authenticate(req);
  if (!user) throw new HttpError(401, 'Sesi berakhir. Silakan masuk kembali.');
  return user;
}

export async function requireAdmin(req) {
  const user = await requireUser(req);
  if (user.role !== 'admin') throw forbidden('Menu ini khusus admin');
  return user;
}
