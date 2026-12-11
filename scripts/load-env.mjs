// Pemuat .env sederhana untuk skrip lokal (Vercel memakai Environment Variables di dashboard).
// Mendukung file UTF-8 (dengan/tanpa BOM) dan UTF-16 (hasil Notepad/PowerShell di Windows).
import fs from 'node:fs';
import path from 'node:path';

const REQUIRED = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'APP_JWT_SECRET'];

function readText(file) {
  const buf = fs.readFileSync(file);
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString('utf16le');
  if (buf[0] === 0xfe && buf[1] === 0xff) return buf.subarray(2).swap16().toString('utf16le');
  return buf.toString('utf8').replace(/^﻿/, '');
}

export function loadEnv({ quiet = false } = {}) {
  const dir = process.cwd();
  const candidates = ['.env', '.env.local', '.env.txt'].map((f) => path.join(dir, f));
  const file = candidates.find((f) => fs.existsSync(f));
  if (file) {
    for (const line of readText(file).split(/\r?\n/)) {
      const m = /^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*?)\s*$/i.exec(line);
      if (!m || line.trim().startsWith('#')) continue;
      let value = m[2];
      if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
      if (process.env[m[1]] === undefined || process.env[m[1]] === '') process.env[m[1]] = value;
    }
  }
  if (quiet) return;
  const missing = REQUIRED.filter((k) => !process.env[k]);
  if (!file) {
    console.warn(`\n[FastRep] File .env TIDAK ditemukan di ${dir}`);
    console.warn('          Salin .env.example menjadi .env di folder ini, isi nilainya, lalu jalankan ulang.\n');
  } else {
    console.log(`[FastRep] Memuat konfigurasi dari ${file}`);
    if (file.endsWith('.txt')) console.warn('          (Catatan: ganti nama file menjadi .env tanpa akhiran .txt)');
  }
  if (missing.length) console.warn(`[FastRep] Variabel belum diisi: ${missing.join(', ')}\n`);
  else if (/xxxxxxxx|eyJhbGciOi\.\.\.|ganti-dengan/.test(`${process.env.SUPABASE_URL} ${process.env.SUPABASE_SERVICE_ROLE_KEY} ${process.env.APP_JWT_SECRET}`)) {
    console.warn('[FastRep] .env masih berisi nilai contoh — ganti dengan URL & key dari Supabase.\n');
  }
}
