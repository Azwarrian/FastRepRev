// Hash & verifikasi password tanpa dependensi eksternal (node:crypto).
//  - Format baru  : scrypt$N$r$p$<salt base64>$<hash base64>
//  - Format lama  : pbkdf2_sha256$<iter>$<salt>$<hash base64>  (akun dari versi Django)
//  - Format lama  : sha256 hex dari 'fastrep|' + password       (schema.sql versi awal)
import crypto from 'node:crypto';

const N = 16384, R = 8, P = 1, KEYLEN = 32;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, KEYLEN, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

function safeEqual(a, b) {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

export function verifyPassword(password, stored) {
  if (!stored || typeof password !== 'string') return false;
  const parts = stored.split('$');
  try {
    if (parts[0] === 'scrypt' && parts.length === 6) {
      const [, n, r, p, salt, hash] = parts;
      const expected = Buffer.from(hash, 'base64');
      const actual = crypto.scryptSync(password, Buffer.from(salt, 'base64'), expected.length, {
        N: Number(n), r: Number(r), p: Number(p), maxmem: 64 * 1024 * 1024,
      });
      return crypto.timingSafeEqual(actual, expected);
    }
    if (parts[0] === 'pbkdf2_sha256' && parts.length === 4) {
      const [, iter, salt, hash] = parts;
      const actual = crypto.pbkdf2Sync(password, salt, Number(iter), 32, 'sha256').toString('base64');
      return safeEqual(actual, hash);
    }
    if (/^[0-9a-f]{64}$/i.test(stored)) {
      const actual = crypto.createHash('sha256').update(`fastrep|${password}`).digest('hex');
      return safeEqual(actual, stored.toLowerCase());
    }
  } catch {
    return false;
  }
  return false;
}

// true bila hash masih format lama dan sebaiknya diperbarui setelah login berhasil
export function needsRehash(stored) {
  return !String(stored || '').startsWith('scrypt$');
}
