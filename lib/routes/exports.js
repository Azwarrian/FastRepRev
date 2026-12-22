// Ekspor dokumen: statistik tahunan ke Excel (.xlsx) dan surat himbauan renovasi ke PDF.
// Handler mengembalikan { file: { name, type, data } }; router mengirimnya sebagai unduhan.
import ExcelJS from 'exceljs';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { forbidden, notFound } from '../http.js';
import { db, must } from '../supabase.js';
import { requireAdmin, requireUser } from '../auth.js';
import { int, todayJakarta } from '../validate.js';

const STATUS_LABEL = {
  menunggu: 'Menunggu', diproses: 'Diproses', perlu_konfirmasi: 'Perlu konfirmasi', selesai: 'Selesai',
  dibuka_ulang: 'Dilaporkan ulang', ditolak: 'Ditolak', digabung: 'Digabung',
};
const URGENCY_LABEL = { rendah: 'Rendah', sedang: 'Sedang', tinggi: 'Tinggi' };
const METHOD_LABEL = { SERVIS: 'Servis', BELI_BARU: 'Beli baru' };
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

const dateOnly = (v) => (v ? new Date(`${String(v).slice(0, 10)}T00:00:00Z`) : null);
const idDate = (v) => {
  if (!v) return '';
  const [y, m, d] = String(v).slice(0, 10).split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};

// =====================================================================
// Statistik → Excel
// =====================================================================
const BRAND = 'FF14532D';
const HEAD_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F1EC' } };
const BORDER = { style: 'thin', color: { argb: 'FFD5DDD8' } };

function sheetTitle(ws, title, sub, width) {
  ws.mergeCells(1, 1, 1, width);
  ws.getCell(1, 1).value = title;
  ws.getCell(1, 1).font = { bold: true, size: 14, color: { argb: BRAND } };
  ws.mergeCells(2, 1, 2, width);
  ws.getCell(2, 1).value = sub;
  ws.getCell(2, 1).font = { size: 10, color: { argb: 'FF5B6660' } };
  ws.addRow([]);
}

// Tabel dengan baris judul tebal, garis tipis, kolom angka rata kanan, dan filter otomatis
function table(ws, columns, rows, { totals = null } = {}) {
  const headerRow = ws.addRow(columns.map((c) => c.header));
  headerRow.eachCell((cell) => {
    cell.font = { bold: true };
    cell.fill = HEAD_FILL;
    cell.border = { top: BORDER, bottom: BORDER, left: BORDER, right: BORDER };
    cell.alignment = { vertical: 'middle', wrapText: true };
  });
  const first = headerRow.number;
  rows.forEach((r) => {
    const row = ws.addRow(columns.map((c) => r[c.key] ?? null));
    row.eachCell({ includeEmpty: true }, (cell, i) => {
      const col = columns[i - 1];
      cell.border = { top: BORDER, bottom: BORDER, left: BORDER, right: BORDER };
      if (col?.fmt) cell.numFmt = col.fmt;
      cell.alignment = { vertical: 'top', wrapText: Boolean(col?.wrap) };
    });
  });
  if (totals) {
    const row = ws.addRow(columns.map((c, i) => (i === 0 ? 'Total' : totals[c.key] ?? null)));
    row.eachCell({ includeEmpty: true }, (cell, i) => {
      cell.font = { bold: true };
      cell.border = { top: { style: 'medium', color: { argb: BRAND } } };
      if (columns[i - 1]?.fmt) cell.numFmt = columns[i - 1].fmt;
    });
  }
  columns.forEach((c, i) => { ws.getColumn(i + 1).width = c.width || 14; });
  if (rows.length) ws.autoFilter = { from: { row: first, column: 1 }, to: { row: first + rows.length, column: columns.length } };
  ws.views = [{ state: 'frozen', ySplit: first }];
}

const RP = '"Rp"#,##0';

export async function exportStats({ req, query }) {
  await requireAdmin(req);
  const year = int(query.year || 2026, 'year', { min: 2000, max: 2100, label: 'Tahun' });
  const [stats, reports] = await Promise.all([
    db().rpc('fr_stats', { p_year: year }),
    db().from('v_reports')
      .select('code, damaged_on, created_at, resolved_at, building_name, floor_name, room_name, item_name, category_name, urgency, status, handling_method, reopen_count, vote_segera, comment_count, is_anonymous, reporter_full_name, merged_into_code, merged_count')
      .gte('damaged_on', `${year}-01-01`).lte('damaged_on', `${year}-12-31`).order('damaged_on').order('code').limit(5000),
  ]).then((rs) => rs.map((r) => must(r, 'Gagal menyiapkan data ekspor')));

  const wb = new ExcelJS.Workbook();
  wb.creator = 'FastRep · Sarpras FST';
  wb.created = new Date();
  const generated = `Dibuat ${idDate(todayJakarta())} dari aplikasi FastRep · berdasarkan tanggal kerusakan`;
  const s = stats.summary;
  const h = stats.handling;

  // 1. Ringkasan
  const ws1 = wb.addWorksheet('Ringkasan');
  sheetTitle(ws1, `Statistik Kerusakan Fasilitas ${year}`, generated, 3);
  table(ws1, [
    { header: 'Keterangan', key: 'k', width: 42 },
    { header: 'Jumlah', key: 'v', width: 16, fmt: '#,##0' },
    { header: 'Catatan', key: 'n', width: 48, wrap: true },
  ], [
    { k: 'Total laporan', v: s.total, n: 'Laporan ganda yang sudah digabung tidak dihitung terpisah' },
    { k: 'Menunggu', v: s.menunggu },
    { k: 'Diproses', v: s.diproses },
    { k: 'Perlu konfirmasi pelapor', v: s.perlu_konfirmasi },
    { k: 'Selesai', v: s.selesai },
    { k: 'Dilaporkan ulang (masih rusak)', v: s.dibuka_ulang },
    { k: 'Ditolak', v: s.ditolak ?? 0 },
    { k: 'Laporan ganda yang digabung', v: s.digabung ?? 0, n: 'Sudah diwakili laporan utamanya' },
    { k: 'Laporan yang pernah dibuka ulang', v: s.reopened_reports },
    { k: `Total laporan ${year - 1}`, v: s.previous_year_total },
  ]);
  ws1.addRow([]);
  const r1 = ws1.addRow(['Rata-rata lama penyelesaian (hari)', s.avg_resolve_days ?? '-']);
  r1.getCell(1).font = { bold: true };
  ws1.addRow([]);
  table(ws1, [
    { header: 'Penanganan', key: 'k', width: 42 },
    { header: 'Jumlah', key: 'v', width: 16, fmt: '#,##0' },
    { header: 'Estimasi biaya', key: 'c', width: 22, fmt: RP },
  ], [
    { k: 'Diservis', v: h.servis, c: Number(h.servis_cost) || 0 },
    { k: 'Beli baru', v: h.beli_baru, c: Number(h.beli_cost) || 0 },
  ], { totals: { v: h.servis + h.beli_baru, c: (Number(h.servis_cost) || 0) + (Number(h.beli_cost) || 0) } });
  ws1.views = [];

  // 2. Per bulan
  const ws2 = wb.addWorksheet('Per Bulan');
  sheetTitle(ws2, `Kerusakan per Bulan ${year}`, generated, 2);
  table(ws2, [{ header: 'Bulan', key: 'm', width: 18 }, { header: 'Jumlah laporan', key: 'n', width: 18, fmt: '#,##0' }],
    stats.monthly.map((x) => ({ m: MONTHS[x.month - 1], n: x.count })),
    { totals: { n: stats.monthly.reduce((a, x) => a + x.count, 0) } });

  // 3. Per kategori
  const ws3 = wb.addWorksheet('Per Kategori');
  sheetTitle(ws3, `Kerusakan per Kategori ${year}`, generated, 5);
  table(ws3, [
    { header: 'Kategori', key: 'category', width: 28 },
    { header: 'Jumlah laporan', key: 'count', width: 16, fmt: '#,##0' },
    { header: 'Diservis', key: 'servis', width: 12, fmt: '#,##0' },
    { header: 'Beli baru', key: 'beli_baru', width: 12, fmt: '#,##0' },
    { header: 'Estimasi biaya', key: 'cost', width: 20, fmt: RP },
  ], stats.by_category.map((x) => ({ ...x, cost: Number(x.cost) || 0 })));

  // 4. Per gedung
  const ws4 = wb.addWorksheet('Per Gedung');
  sheetTitle(ws4, `Kerusakan per Gedung ${year}`, generated, 2);
  table(ws4, [{ header: 'Gedung / area', key: 'building', width: 36 }, { header: 'Jumlah laporan', key: 'count', width: 18, fmt: '#,##0' }],
    stats.by_building);

  // 5. Per barang (barang paling sering rusak)
  const ws5 = wb.addWorksheet('Per Barang');
  sheetTitle(ws5, `Barang Paling Sering Rusak ${year}`, generated, 12);
  table(ws5, [
    { header: 'Barang / fasilitas', key: 'item_name', width: 28, wrap: true },
    { header: 'Kategori', key: 'category', width: 20 },
    { header: 'Lokasi', key: 'location', width: 34, wrap: true },
    { header: 'Jumlah laporan', key: 'report_count', width: 12, fmt: '#,##0' },
    { header: 'Dilaporkan ulang', key: 'reopen_count', width: 12, fmt: '#,##0' },
    { header: 'Masih terbuka', key: 'open_count', width: 11, fmt: '#,##0' },
    { header: 'Terakhir rusak', key: 'last', width: 14, fmt: 'dd/mm/yyyy' },
    { header: 'Diservis', key: 'servis_count', width: 10, fmt: '#,##0' },
    { header: 'Beli baru', key: 'beli_count', width: 10, fmt: '#,##0' },
    { header: 'Biaya servis', key: 'servis_cost', width: 16, fmt: RP },
    { header: 'Biaya beli', key: 'beli_cost', width: 16, fmt: RP },
    { header: 'Saran', key: 'saran', width: 22, wrap: true },
  ], stats.items.map((x) => ({
    ...x, location: String(x.location || '').replace(/ › /g, ' / '), last: dateOnly(x.last_damaged_on),
    servis_cost: Number(x.servis_cost) || 0, beli_cost: Number(x.beli_cost) || 0,
    saran: x.suggest_replace ? 'Pertimbangkan ganti unit' : '',
  })));

  // 6. Daftar laporan lengkap
  const ws6 = wb.addWorksheet('Daftar Laporan');
  sheetTitle(ws6, `Daftar Laporan ${year}`, `${generated} · ${reports.length} laporan`, 15);
  table(ws6, [
    { header: 'Kode', key: 'code', width: 11 },
    { header: 'Tanggal rusak', key: 'damaged', width: 13, fmt: 'dd/mm/yyyy' },
    { header: 'Gedung', key: 'building_name', width: 20 },
    { header: 'Lantai', key: 'floor_name', width: 11 },
    { header: 'Ruangan', key: 'room_name', width: 20 },
    { header: 'Barang', key: 'item_name', width: 24, wrap: true },
    { header: 'Kategori', key: 'category_name', width: 18 },
    { header: 'Urgensi', key: 'urgency', width: 9 },
    { header: 'Status', key: 'status', width: 20 },
    { header: 'Penanganan', key: 'method', width: 11 },
    { header: 'Selesai', key: 'resolved', width: 12, fmt: 'dd/mm/yyyy' },
    { header: 'Lama (hari)', key: 'days', width: 10, fmt: '0.0' },
    { header: 'Dukungan "segera"', key: 'vote_segera', width: 11, fmt: '#,##0' },
    { header: 'Laporan digabung', key: 'merged_count', width: 11, fmt: '#,##0' },
    { header: 'Pelapor', key: 'reporter', width: 24 },
  ], reports.map((r) => ({
    ...r,
    damaged: dateOnly(r.damaged_on),
    resolved: r.resolved_at ? new Date(r.resolved_at) : null,
    days: r.resolved_at ? Math.round(((new Date(r.resolved_at) - new Date(r.created_at)) / 86400000) * 10) / 10 : null,
    urgency: URGENCY_LABEL[r.urgency] || r.urgency,
    status: r.status === 'digabung' ? `Digabung ke ${r.merged_into_code}` : STATUS_LABEL[r.status] || r.status,
    method: METHOD_LABEL[r.handling_method] || '',
    reporter: r.is_anonymous ? `${r.reporter_full_name} (anonim)` : r.reporter_full_name,
  })));

  const data = Buffer.from(await wb.xlsx.writeBuffer());
  return { file: { name: `Statistik-FastRep-${year}.xlsx`, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', data } };
}

// =====================================================================
// Surat himbauan renovasi → PDF (judul, lokasi, tanggal, dan butir himbauan mengikuti data renovasi)
// =====================================================================

// Butir himbauan khusus berdasarkan kata di judul/keterangan renovasi; selalu ditambah butir umum.
const TOPIC_RULES = [
  [/\blift|elevator|eskalator/i, 'Menggunakan tangga sebagai jalur alternatif selama lift tidak dapat digunakan, dan mendahulukan penyandang disabilitas, lansia, serta ibu hamil pada lift lain yang masih beroperasi.'],
  [/toilet|\bwc\b|kamar mandi|sanitasi/i, 'Menggunakan toilet di lantai atau gedung lain yang tidak sedang diperbaiki.'],
  [/listrik|panel|genset|instalasi listrik|pemadaman/i, 'Menyimpan pekerjaan dan mematikan perangkat elektronik sebelum jadwal pemadaman listrik, serta tidak menyentuh panel atau kabel di area pekerjaan.'],
  [/\bair\b|pipa|plumbing|saluran|pompa|tandon/i, 'Menyiapkan kebutuhan air seperlunya karena aliran air dapat terhenti sementara.'],
  [/\bac\b|pendingin|air conditioner|hvac/i, 'Menyesuaikan kegiatan di ruangan terdampak karena pendingin ruangan tidak berfungsi sementara.'],
  [/jaringan|internet|wi-?fi|server|\blan\b/i, 'Menyesuaikan kegiatan daring karena layanan jaringan dan internet dapat terganggu sementara.'],
  [/\bcat\b|pengecatan/i, 'Menghindari area pengecatan, tidak menyentuh dinding yang baru dicat, dan menjaga ventilasi ruangan.'],
  [/atap|plafon|genteng|kanopi|talang/i, 'Tidak berada di bawah area pekerjaan atap atau plafon dan waspada terhadap material yang jatuh.'],
  [/parkir|\bjalan\b|paving|trotoar/i, 'Menggunakan jalur dan area parkir alternatif sesuai rambu yang dipasang petugas.'],
  [/lab|laboratorium|praktikum/i, 'Mengoordinasikan jadwal praktikum dengan pengelola laboratorium agar kegiatan tidak terganggu.'],
  [/\bkelas\b|ruang kuliah/i, 'Memperhatikan informasi pemindahan ruang kuliah dari bagian akademik.'],
  [/tangga|railing|pegangan/i, 'Berhati-hati saat melintas dan menggunakan jalur tangga lain yang telah ditentukan.'],
  [/keramik|granit|lantai licin|penggantian lantai/i, 'Berhati-hati terhadap lantai licin atau tidak rata di sekitar area pekerjaan.'],
];
const GENERAL_RULES = [
  'Tidak memasuki area yang diberi tanda atau garis pembatas pekerjaan.',
  'Menjaga keselamatan diri serta mengikuti arahan petugas dan pelaksana pekerjaan di lokasi.',
  'Melaporkan kerusakan atau kendala lain yang ditemukan melalui aplikasi FastRep.',
];

// Font standar PDF hanya mendukung WinAnsi; ganti karakter lain supaya teks tidak gagal ditulis
function clean(t) {
  return String(t ?? '')
    .replace(/[›»→]/g, '-').replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
    .replace(/\s+/g, ' ')
    .replace(/[^\x20-\x7E\u00A0-\u00FF\u2013\u2014\u2022\u2026]/g, '')
    .trim();
}

function wrap(text, font, size, maxWidth) {
  const words = clean(text).split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    const tryLine = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(tryLine, size) <= maxWidth) line = tryLine;
    else { if (line) lines.push(line); line = w; }
  }
  if (line) lines.push(line);
  return lines;
}

export async function renovationLetter({ req, params }) {
  const viewer = await requireUser(req);
  const id = int(params.id, 'id', { min: 1 });
  const reno = must(await db().from('renovations')
    .select('id, title, body, level, starts_on, ends_on, location_note, is_active, created_at, buildings(name)').eq('id', id).maybeSingle());
  if (!reno) throw notFound('Info renovasi tidak ditemukan');
  if (!reno.is_active && viewer.role !== 'admin') throw forbidden('Info renovasi ini sudah tidak ditampilkan');

  const title = clean(reno.title);
  const location = [reno.buildings?.name, reno.location_note].filter(Boolean).map(clean).join(', ');
  const period = reno.ends_on
    ? (reno.ends_on === reno.starts_on ? idDate(reno.starts_on) : `${idDate(reno.starts_on)} s.d. ${idDate(reno.ends_on)}`)
    : `${idDate(reno.starts_on)} sampai pekerjaan selesai`;
  const topic = `${reno.title} ${reno.body || ''}`;
  const points = [...new Set(TOPIC_RULES.filter(([re]) => re.test(topic)).map(([, t]) => t))].slice(0, 3).concat(GENERAL_RULES);
  const issued = todayJakarta();
  const [iy, im] = issued.split('-').map(Number);
  const number = `REN-${String(reno.id).padStart(3, '0')}/Sarpras-FST/${ROMAN[im - 1]}/${iy}`;

  const pdf = await PDFDocument.create();
  pdf.setTitle(`Surat Himbauan ${title}`);
  pdf.setAuthor('Bagian Sarana dan Prasarana FST');
  pdf.setSubject(`Pemberitahuan dan himbauan ${title}`);
  pdf.setCreator('FastRep');
  const serif = await pdf.embedFont(StandardFonts.TimesRoman);
  const bold = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const italic = await pdf.embedFont(StandardFonts.TimesRomanItalic);

  const W = 595.28; const H = 841.89; // A4
  const M = 64; const CW = W - M * 2;
  const ink = rgb(0.1, 0.1, 0.1); const green = rgb(0.08, 0.33, 0.18); const grey = rgb(0.4, 0.42, 0.41);
  let page = pdf.addPage([W, H]);
  let y = H - 56;
  const newPageIfNeeded = (need) => { if (y - need < 70) { page = pdf.addPage([W, H]); y = H - 64; } };
  const center = (t, f, size, color = ink) => { const s = clean(t); page.drawText(s, { x: (W - f.widthOfTextAtSize(s, size)) / 2, y, size, font: f, color }); };
  const para = (t, { font = serif, size = 11, indent = 0, gap = 5, lh = 15, first = 0 } = {}) => {
    const lines = wrap(t, font, size, CW - indent - first);
    lines.forEach((l, i) => {
      newPageIfNeeded(lh);
      page.drawText(l, { x: M + indent + (i === 0 ? first : 0), y, size, font, color: ink });
      y -= lh;
    });
    y -= gap;
  };

  // Kop surat
  center('KEMENTERIAN AGAMA REPUBLIK INDONESIA', bold, 11);
  y -= 15; center('UNIVERSITAS ISLAM NEGERI SYARIF HIDAYATULLAH JAKARTA', bold, 12.5);
  y -= 17; center('FAKULTAS SAINS DAN TEKNOLOGI', bold, 14, green);
  y -= 15; center('Bagian Sarana dan Prasarana', serif, 11);
  y -= 12;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 2, color: ink });
  page.drawLine({ start: { x: M, y: y - 3 }, end: { x: W - M, y: y - 3 }, thickness: 0.6, color: ink });
  y -= 28;

  // Judul surat mengikuti judul renovasi
  center('SURAT PEMBERITAHUAN DAN HIMBAUAN', bold, 13);
  y -= 16; center(`Nomor: ${number}`, serif, 11);
  y -= 15; center('tentang', italic, 11);
  y -= 17;
  for (const line of wrap(title.toUpperCase(), bold, 13, CW - 40)) { center(line, bold, 13, green); y -= 17; }
  if (reno.level === 'penting') { center('(PENTING)', bold, 10.5, rgb(0.7, 0.2, 0.1)); y -= 15; }
  y -= 8;

  para('Kepada Yth.', { gap: 0 });
  para(`Seluruh Sivitas Akademika dan Pengguna ${reno.buildings?.name ? clean(reno.buildings.name) : 'Gedung'}`, { font: bold, gap: 0 });
  para('Fakultas Sains dan Teknologi', { gap: 0 });
  para('di Tempat', { gap: 10 });
  para("Assalamu'alaikum Warahmatullahi Wabarakatuh,", { font: italic, gap: 8 });
  para(`Dengan hormat, sehubungan dengan pelaksanaan pekerjaan ${title}${location ? ` di ${location}` : ''}, bersama ini kami sampaikan bahwa pekerjaan tersebut akan dilaksanakan dengan rincian sebagai berikut:`, { first: 28 });

  const detail = [['Pekerjaan', title], ['Lokasi', location || 'Lingkungan Fakultas Sains dan Teknologi'], ['Waktu', period]];
  if (reno.body) detail.push(['Keterangan', clean(reno.body)]);
  for (const [k, v] of detail) {
    const lines = wrap(v, serif, 11, CW - 140);
    newPageIfNeeded(15 * lines.length);
    page.drawText(k, { x: M + 28, y, size: 11, font: serif, color: ink });
    page.drawText(':', { x: M + 110, y, size: 11, font: serif, color: ink });
    lines.forEach((l, i) => { page.drawText(l, { x: M + 120, y: y - i * 15, size: 11, font: k === 'Pekerjaan' ? bold : serif, color: ink }); });
    y -= 15 * lines.length + 1;
  }
  y -= 6;
  para('Selama pekerjaan berlangsung, kami menghimbau seluruh sivitas akademika untuk:', { first: 28 });
  points.forEach((p, i) => {
    const lines = wrap(p, serif, 11, CW - 48);
    newPageIfNeeded(15 * lines.length);
    page.drawText(`${i + 1}.`, { x: M + 28, y, size: 11, font: serif, color: ink });
    lines.forEach((l, j) => { page.drawText(l, { x: M + 46, y: y - j * 15, size: 11, font: serif, color: ink }); });
    y -= 15 * lines.length + 2;
  });
  y -= 6;
  para('Demikian pemberitahuan ini kami sampaikan. Mohon maaf atas ketidaknyamanan yang ditimbulkan. Atas perhatian dan kerja samanya, kami ucapkan terima kasih.', { first: 28 });
  para("Wassalamu'alaikum Warahmatullahi Wabarakatuh.", { font: italic, gap: 10 });

  // Tanda tangan
  newPageIfNeeded(112);
  const sx = W - M - 200;
  const sign = (t, f = serif, dy = 15) => { page.drawText(clean(t), { x: sx, y, size: 11, font: f, color: ink }); y -= dy; };
  sign(`Tangerang Selatan, ${idDate(issued)}`);
  sign('Bagian Sarana dan Prasarana', serif);
  sign('Fakultas Sains dan Teknologi', serif, 56);
  sign('(.........................................)', serif, 15);
  sign('NIP. ...................................', serif, 15);

  // Kaki halaman
  pdf.getPages().forEach((pg, i, all) => {
    const foot = clean(`Dokumen dibuat melalui aplikasi FastRep · ${title} · halaman ${i + 1} dari ${all.length}`);
    pg.drawText(foot, { x: M, y: 36, size: 8.5, font: serif, color: grey });
  });

  const data = Buffer.from(await pdf.save());
  const slug = title.normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'Renovasi';
  return { file: { name: `Surat-Himbauan-${slug}.pdf`, type: 'application/pdf', data } };
}
