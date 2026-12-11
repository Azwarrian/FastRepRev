// Klien Supabase sisi server (service role). JANGAN pernah dikirim ke browser.
import { createClient } from '@supabase/supabase-js';
import { HttpError } from './http.js';

let client;

export const BUCKET = process.env.SUPABASE_BUCKET || 'fastrep-media';

export function db() {
  if (!client) {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) {
      throw new HttpError(500, 'Server belum dikonfigurasi: SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY wajib diisi');
    }
    client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { 'x-application-name': 'fastrep-api' } },
    });
  }
  return client;
}

// Ubah error PostgREST/Postgres menjadi HttpError yang ramah pengguna.
export function dbError(error, fallback = 'Terjadi kesalahan pada database') {
  if (!error) return null;
  const code = error.code || '';
  const msg = error.message || fallback;
  if (code === 'P0002') return new HttpError(404, msg);
  if (code === '22023') return new HttpError(409, msg);
  if (code === '23505') return new HttpError(409, 'Data yang sama sudah ada');
  if (code === '23503') return new HttpError(400, /Ruangan|Barang/.test(msg) ? msg : 'Data rujukan tidak ditemukan');
  if (code === '23514') return new HttpError(400, /Barang/.test(msg) ? msg : 'Data tidak memenuhi aturan validasi');
  if (code === '22P02' || code === '22007' || code === '22008') return new HttpError(400, 'Format data tidak valid');
  console.error('[supabase]', code, msg, error.details || '', error.hint || '');
  return new HttpError(500, fallback);
}

// Ambil data atau lempar HttpError
export function must({ data, error }, fallback) {
  if (error) throw dbError(error, fallback);
  return data;
}
