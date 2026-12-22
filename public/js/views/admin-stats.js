// Admin · Statistik: rekap barang rusak per tahun (default 2026), barang paling sering rusak,
// perbandingan servis vs beli baru per kategori/barang, estimasi biaya & vendor, ekspor Excel/CSV.
import { api, download } from '../api.js';
import {
  $, MONTHS_LONG, emptyState, errorState, esc, fmtMoney, fmtNum, html, icon, mount, raw, toast,
} from '../ui.js';

let year = 2026;
let itemFilter = 'semua';

export async function render(page, ctx, _p, alive) {
  mount(page, html`
    <div class="page-head">
      <div><h1>Statistik Kerusakan</h1><p>Rekap berdasarkan tanggal kerusakan. Gunakan untuk evaluasi anggaran servis dan penggantian.</p></div>
      <div style="display:flex;gap:8px;align-items:center">
        <label class="label" for="year">Tahun</label>
        <select class="select" id="year" style="width:110px"><option>${year}</option></select>
        <button class="btn btn-pri" data-action="xlsx">${icon('sheet', 'i-sm')} Ekspor Excel</button>
        <button class="btn btn-ghost" data-action="csv">${icon('download', 'i-sm')} CSV</button>
      </div>
    </div>
    <div id="reno-link"></div>
    <div id="stats"><div class="panel"><div class="state"><span class="btn btn-ghost"><span class="spin"></span></span>Menghitung statistik…</div></div></div>`);

  let data = null;
  const box = $('#stats', page);

  api('/admin/renovations').then(({ items }) => {
    if (!alive()) return;
    const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
    const shown = items.filter((x) => x.is_active && (!x.ends_on || x.ends_on >= today));
    mount($('#reno-link', page), html`<div class="panel link-panel" style="margin-bottom:16px">
      <span class="ic">${icon('megaphone')}</span>
      <p><b>${shown.length} info renovasi</b> sedang tampil di Beranda${shown.length ? `: ${shown.map((x) => x.title).join(', ')}` : '.'}</p>
      <a class="btn btn-sm" href="#/admin/renovasi">Atur info renovasi</a></div>`);
  }).catch(() => {});

  async function load() {
    try {
      data = await api('/admin/stats', { query: { year } });
      if (!alive()) return;
      const sel = $('#year', page);
      sel.innerHTML = data.years.map((y) => `<option value="${y}" ${y === year ? 'selected' : ''}>${y}</option>`).join('');
      draw();
    } catch (err) {
      mount(box, html`<div class="panel">${errorState(err)}</div>`);
      $('[data-action=retry]', box)?.addEventListener('click', load);
    }
  }

  function draw() {
    const s = data.summary;
    const h = data.handling;
    if (!s.total) {
      mount(box, html`<div class="panel">${emptyState(`Tidak ada kerusakan tercatat di ${year}`, 'Pilih tahun lain untuk melihat rekap.')}</div>`);
      return;
    }
    const active = s.menunggu + s.diproses + s.dibuka_ulang;
    const delta = s.previous_year_total ? Math.round(((s.total - s.previous_year_total) / s.previous_year_total) * 100) : null;
    const top = data.items.slice(0, 10);
    const maxTop = Math.max(1, ...top.map((i) => i.report_count));
    const suggest = data.items.filter((i) => i.suggest_replace);
    const items = itemFilter === 'saran' ? suggest : itemFilter === 'aktif' ? data.items.filter((i) => i.open_count) : data.items;

    mount(box, html`
      <dl class="kpis">
        <div class="kpi"><dt>Total laporan ${year}</dt><dd>${fmtNum(s.total)}</dd>
          <span class="delta">${delta === null ? 'tidak ada data tahun lalu' : `${delta >= 0 ? '+' : ''}${delta}% vs ${year - 1} (${s.previous_year_total})`}</span></div>
        <div class="kpi"><dt>Selesai</dt><dd>${fmtNum(s.selesai)}</dd><span class="delta">${Math.round((s.selesai / s.total) * 100)}% dari total</span></div>
        <div class="kpi ${active ? 'alert' : ''}"><dt>Belum selesai</dt><dd>${fmtNum(active)}</dd><span class="delta">${s.dibuka_ulang} dilaporkan ulang</span></div>
        <div class="kpi ${s.perlu_konfirmasi ? 'alert' : ''}"><dt>Tunggu konfirmasi</dt><dd>${fmtNum(s.perlu_konfirmasi)}</dd><span class="delta">dari pelapor</span></div>
        <div class="kpi"><dt>Rata-rata selesai</dt><dd>${s.avg_resolve_days ?? '—'}<span style="font-size:13px"> hari</span></dd><span class="delta">lapor → konfirmasi</span></div>
        <div class="kpi"><dt>Servis / beli baru</dt><dd>${h.servis}<span style="font-size:15px;color:var(--ink-3)"> / </span>${h.beli_baru}</dd><span class="delta">${fmtMoney(Number(h.servis_cost) + Number(h.beli_cost), { compact: true })} estimasi</span></div>
      </dl>

      <div class="stats-grid">
        <section class="panel">
          <div class="panel-head"><h2>Kerusakan per bulan · ${year}</h2><span class="sub">jumlah laporan</span></div>
          <div class="panel-body chart" id="monthly">${monthlyChart(data.monthly)}</div>
          <div class="panel-body" style="border-top:1px solid var(--line-soft)">
            <div class="label" style="margin-bottom:8px">Per gedung/area</div>
            <ol class="rank">${data.by_building.map((b) => html`<li style="grid-template-columns:minmax(0,1fr) auto">
              <span class="nm"><b>${b.building}</b></span><span class="cnt">${b.count}</span>
              <span class="bar" style="grid-column:1/-1"><i style="width:${(b.count / Math.max(...data.by_building.map((x) => x.count))) * 100}%"></i></span></li>`)}</ol>
          </div>
        </section>
        <section class="panel">
          <div class="panel-head"><h2>Paling sering rusak</h2><span class="sub">peringkat jumlah kejadian</span></div>
          <div class="panel-body"><ol class="rank">${top.map((i, n) => html`<li>
            <span class="pos">${String(n + 1).padStart(2, '0')}</span>
            <span class="nm"><b>${i.item_name}</b><small>${i.location}</small></span>
            <span class="cnt">${i.report_count}×<small>${i.servis_count} servis · ${i.beli_count} baru</small></span>
            <span class="bar"><i style="width:${(i.report_count / maxTop) * 100}%"></i></span></li>`)}</ol></div>
        </section>
      </div>

      <section class="panel" style="margin-bottom:16px">
        <div class="panel-head"><h2>Servis vs beli baru per kategori</h2>
          <span class="legend"><span><i style="background:var(--chart-1)"></i>Servis</span><span><i style="background:var(--chart-2)"></i>Beli baru</span></span></div>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Kategori</th><th class="num">Laporan</th><th class="num">Servis</th><th class="num">Beli baru</th><th>Proporsi penanganan</th><th class="num">Estimasi biaya</th></tr></thead>
          <tbody>${data.by_category.map((c) => {
            const t = c.servis + c.beli_baru;
            return html`<tr><td><b>${c.category}</b></td><td class="num">${c.count}</td><td class="num">${c.servis}</td><td class="num">${c.beli_baru}</td>
              <td>${t ? html`<div class="split" title="${c.servis} servis, ${c.beli_baru} beli baru">${c.servis ? html`<i class="s" style="width:${(c.servis / t) * 100}%"></i>` : ''}${c.beli_baru ? html`<i class="b" style="width:${(c.beli_baru / t) * 100}%"></i>` : ''}</div>` : html`<span class="muted">belum ditangani</span>`}</td>
              <td class="num">${fmtMoney(c.cost)}</td></tr>`;
          })}</tbody></table></div>
      </section>

      ${suggest.length ? html`<div class="callout" style="margin-bottom:16px">
        <h3>${icon('alert', 'i-sm')} ${suggest.length} barang sudah ≥3× diservis di ${year}</h3>
        <p>${suggest.slice(0, 3).map((i, n) => html`${n ? '; ' : ''}<b>${i.item_name}</b> (${i.location.split(' › ').pop()}) ${i.servis_count}× servis, total ${fmtMoney(i.servis_cost, { compact: true })}`)}${suggest.length > 3 ? ' …' : ''}.
          Pertimbangkan penggantian unit bila biaya servis mendekati harga baru.</p>
        <div class="actions"><button class="btn btn-sm btn-acc" data-filter="saran">Tampilkan di rekap</button></div></div>` : ''}

      <section class="panel">
        <div class="panel-head"><h2>Rekap barang/fasilitas rusak · ${year}</h2>
          <div class="seg" role="group" aria-label="Filter rekap">
            ${[['semua', `Semua (${data.items.length})`], ['aktif', 'Masih terbuka'], ['saran', `Saran ganti (${suggest.length})`]].map(([v, l]) => html`<button type="button" data-filter="${v}" aria-pressed="${String(itemFilter === v)}">${l}</button>`)}
          </div></div>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Barang / fasilitas</th><th>Kategori</th><th class="num">Rusak</th><th class="num">Servis</th><th class="num">Beli baru</th>
            <th class="num">Biaya servis</th><th class="num">Biaya beli</th><th>Vendor</th><th>Evaluasi</th></tr></thead>
          <tbody>${items.length ? items.map((i) => html`<tr>
            <td class="item"><b>${i.item_name}</b><small>${i.location}</small></td>
            <td>${i.category}</td>
            <td class="num">${i.report_count}${i.reopen_count ? html`<small class="muted" style="display:block">${i.reopen_count} ulang</small>` : ''}</td>
            <td class="num">${i.servis_count}</td><td class="num">${i.beli_count}</td>
            <td class="num">${i.servis_cost ? fmtMoney(i.servis_cost) : '—'}</td><td class="num">${i.beli_cost ? fmtMoney(i.beli_cost) : '—'}</td>
            <td style="max-width:200px">${i.vendors || html`<span class="muted">—</span>`}</td>
            <td>${i.suggest_replace ? html`<span class="flag">${icon('alert', 'i-sm')}${i.servis_count}× diservis — pertimbangkan ganti baru</span>`
              : i.open_count ? html`<span class="chip">${i.open_count} masih terbuka</span>` : html`<span class="muted">—</span>`}</td>
          </tr>`) : html`<tr><td colspan="9"><span class="muted">Tidak ada barang dengan filter ini.</span></td></tr>`}</tbody></table></div>
      </section>`);
    bindChart($('#monthly', box));
  }

  page.addEventListener('change', (e) => { if (e.target.id === 'year') { year = Number(e.target.value); load(); } });
  page.addEventListener('click', async (e) => {
    const f = e.target.closest('[data-filter]');
    if (f && data) { itemFilter = f.dataset.filter; draw(); return; }
    if (e.target.closest('[data-action=csv]') && data) exportCsv(data);
    const xb = e.target.closest('[data-action=xlsx]');
    if (xb) {
      xb.disabled = true;
      try {
        const name = await download(`/admin/stats/export?year=${year}`, `Statistik-FastRep-${year}.xlsx`);
        toast(`Statistik ${year} diunduh (${name})`);
      } catch (err) { toast(err.message, { error: true }); }
      xb.disabled = false;
    }
  });
  await load();
}

function monthlyChart(monthly) {
  const W = 640; const H = 230; const L = 30; const B = 26; const T = 14;
  const max = Math.max(4, ...monthly.map((m) => m.count));
  const step = Math.ceil(max / 4);
  const top = step * 4;
  const bw = (W - L) / 12;
  const y = (v) => T + (H - T - B) * (1 - v / top);
  const peak = Math.max(...monthly.map((m) => m.count));
  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Grafik batang jumlah kerusakan per bulan">`;
  for (let v = 0; v <= top; v += step) {
    svg += `<line class="gridline" x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  }
  monthly.forEach((m, i) => {
    const x = L + i * bw + bw * 0.2;
    const w = bw * 0.6;
    const h = Math.max(0, y(0) - y(m.count));
    const r = Math.min(4, h / 2, w / 2);
    // Batang dengan ujung data membulat, berakar di garis dasar
    if (m.count) {
      svg += `<path class="bar" d="M${x},${y(0)} V${y(m.count) + r} Q${x},${y(m.count)} ${x + r},${y(m.count)} H${x + w - r} Q${x + w},${y(m.count)} ${x + w},${y(m.count) + r} V${y(0)} Z"/>`;
    }
    if (m.count && m.count === peak) svg += `<text class="val" x="${x + w / 2}" y="${y(m.count) - 5}" text-anchor="middle">${m.count}</text>`;
    svg += `<text class="axis" x="${x + w / 2}" y="${H - 8}" text-anchor="middle">${MONTHS_LONG[i].slice(0, 3)}</text>`;
    svg += `<rect class="hit" x="${L + i * bw}" y="${T}" width="${bw}" height="${H - T - B}" data-tip="${esc(MONTHS_LONG[i])}" data-val="${m.count}"/>`;
  });
  svg += `<line x1="${L}" x2="${W}" y1="${y(0)}" y2="${y(0)}" stroke="var(--ink-3)"/></svg>`;
  return html`${raw(svg)}<div class="tip" hidden></div>
    <details style="margin-top:8px"><summary class="hint" style="cursor:pointer">Lihat sebagai tabel</summary>
      <table class="table" style="margin-top:6px"><tbody>${monthly.map((m, i) => html`<tr><td>${MONTHS_LONG[i]}</td><td class="num">${m.count}</td></tr>`)}</tbody></table></details>`;
}

function bindChart(el) {
  const tip = $('.tip', el);
  const svg = $('svg', el);
  svg.addEventListener('mousemove', (e) => {
    const hit = e.target.closest('.hit');
    if (!hit) { tip.hidden = true; return; }
    const box = el.getBoundingClientRect();
    const r = hit.getBoundingClientRect();
    tip.hidden = false;
    tip.innerHTML = `${esc(hit.dataset.tip)}: <b>${hit.dataset.val}</b> laporan`;
    tip.style.left = `${r.left - box.left + r.width / 2}px`;
    tip.style.top = `${e.clientY - box.top}px`;
  });
  svg.addEventListener('mouseleave', () => { tip.hidden = true; });
}

function exportCsv(data) {
  const head = ['Barang', 'Lokasi', 'Kategori', 'Jumlah rusak', 'Dilaporkan ulang', 'Servis', 'Beli baru', 'Biaya servis', 'Biaya beli baru', 'Vendor', 'Saran ganti baru'];
  const rows = data.items.map((i) => [i.item_name, i.location, i.category, i.report_count, i.reopen_count, i.servis_count, i.beli_count,
    Number(i.servis_cost), Number(i.beli_cost), i.vendors || '', i.suggest_replace ? 'Ya' : '']);
  const csv = [head, ...rows].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n');
  const blob = new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `fastrep-rekap-kerusakan-${data.year}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
