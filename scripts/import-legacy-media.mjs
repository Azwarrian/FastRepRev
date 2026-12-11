// Mengunggah foto laporan lama FR-0001 (dari versi Django: media/reports/...) ke Supabase Storage
// dan menautkannya di tabel report_media. Aman dijalankan berulang (idempoten).
// Jalankan setelah seed.sql:  npm run import:legacy-media
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from './load-env.mjs';

loadEnv({ quiet: true });
const { db, BUCKET } = await import('../lib/supabase.js');
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const LEGACY = [{ code: 'FR-0001', file: 'supabase/legacy/FR-0001.jpg', mime: 'image/jpeg' }];

for (const item of LEGACY) {
  const { data: report, error } = await db().from('reports').select('id, reporter_id').eq('code', item.code).maybeSingle();
  if (error || !report) { console.error(`Lewati ${item.code}: laporan tidak ditemukan (sudah menjalankan seed.sql?)`); continue; }
  const storagePath = `laporan/${report.reporter_id}/legacy/${item.code}.jpg`;
  const { data: exists } = await db().from('report_media').select('id').eq('storage_path', storagePath).maybeSingle();
  if (exists) { console.log(`${item.code}: foto sudah terhubung`); continue; }

  const bytes = fs.readFileSync(path.join(root, item.file));
  const up = await db().storage.from(BUCKET).upload(storagePath, bytes, { contentType: item.mime, upsert: true });
  if (up.error) { console.error(`${item.code}: gagal unggah —`, up.error.message); process.exitCode = 1; continue; }
  const url = db().storage.from(BUCKET).getPublicUrl(storagePath).data.publicUrl;
  const ins = await db().from('report_media').insert({
    report_id: report.id, purpose: 'laporan', kind: 'image', storage_path: storagePath, public_url: url,
    mime_type: item.mime, size_bytes: bytes.length, uploaded_by: report.reporter_id,
  });
  if (ins.error) { console.error(`${item.code}: gagal menyimpan URL —`, ins.error.message); process.exitCode = 1; continue; }
  console.log(`${item.code}: foto diunggah -> ${url}`);
}
