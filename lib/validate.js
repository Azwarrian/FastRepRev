// Validasi input sederhana; setiap pelanggaran -> HTTP 400 dengan nama field.
import { badRequest } from './http.js';

const fail = (field, msg) => { throw badRequest(msg, { field }); };

export function text(value, field, { min = 0, max = 500, optional = false, label = field } = {}) {
  if (value === undefined || value === null) value = '';
  if (typeof value !== 'string') fail(field, `${label} harus berupa teks`);
  const v = value.trim();
  if (!v && optional) return null;
  if (v.length < min) fail(field, min <= 1 ? `${label} wajib diisi` : `${label} minimal ${min} karakter`);
  if (v.length > max) fail(field, `${label} maksimal ${max} karakter`);
  return v;
}

export function int(value, field, { min = -Infinity, max = Infinity, optional = false, label = field } = {}) {
  if (value === undefined || value === null || value === '') {
    if (optional) return null;
    fail(field, `${label} wajib diisi`);
  }
  const n = Number(value);
  if (!Number.isInteger(n)) fail(field, `${label} harus berupa angka bulat`);
  if (n < min || n > max) fail(field, `${label} harus di antara ${min} dan ${max}`);
  return n;
}

export function money(value, field, { label = field } = {}) {
  if (value === undefined || value === null || value === '') return null;
  // Format rupiah: titik/koma dianggap pemisah ribuan ("250.000" -> 250000)
  const digits = String(value).replace(/[,.]\d{1,2}$/, (m) => (/[,.]\d{3}$/.test(m) ? m : '')).replace(/[^\d]/g, '');
  const n = digits ? Number(digits) : NaN;
  if (!Number.isFinite(n) || n < 0 || n > 1e12) fail(field, `${label} tidak valid`);
  return Math.round(n * 100) / 100;
}

export function oneOf(value, field, options, { optional = false, label = field } = {}) {
  if ((value === undefined || value === null || value === '') && optional) return null;
  if (!options.includes(value)) fail(field, `${label} tidak valid`);
  return value;
}

export function bool(value) {
  return value === true || value === 'true' || value === 1 || value === '1';
}

export function isoDate(value, field, { optional = false, notFuture = false, label = field } = {}) {
  if (value === undefined || value === null || value === '') {
    if (optional) return null;
    fail(field, `${label} wajib diisi`);
  }
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) {
    fail(field, `${label} harus berformat YYYY-MM-DD`);
  }
  if (notFuture && value > todayJakarta()) fail(field, `${label} tidak boleh di masa depan`);
  return value;
}

export function todayJakarta() {
  return new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

export function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
