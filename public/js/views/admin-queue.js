// Admin · Antrian penanganan: tabel padat laporan yang perlu ditindaklanjuti.
import { api } from '../api.js';
import {
  $, debounce, daysBetween, emptyState, errorState, fmtDate, handlingSummary, html, icon, mount, statusBadge, todayISO, urgencyTag,
} from '../ui.js';

const state = { status: 'aktif', building_id: '', urgency: '', q: '', sort: 'urgensi' };

export async function render(page, ctx, _p, alive) {
  const meta = await ctx.meta();
  if (!alive()) return;
  mount(page, html`
    <div class="page-head">
      <div><h1>Antrian Penanganan</h1><p>Tentukan penanganan (beli baru / servis), lalu unggah bukti perbaikan dari halaman detail.</p></div>
      <a class="btn" href="#/admin/statistik">${icon('chart', 'i-sm')} Statistik</a>
    </div>
    <div class="status-tabs" role="tablist">
      ${[['aktif', 'Perlu ditangani'], ['menunggu', 'Belum ditangani'], ['diproses', 'Diproses'], ['dibuka_ulang', 'Dilaporkan ulang'], ['konfirmasi', 'Menunggu konfirmasi'], ['selesai', 'Selesai'], ['ditolak', 'Ditolak'], ['digabung', 'Digabung'], ['', 'Semua']]
        .map(([v, l]) => html`<button role="tab" data-tab="${v}" aria-selected="${String(state.status === v)}">${l}</button>`)}
    </div>
    <div class="toolbar">
      <label class="search">${icon('search', 'i-sm')}<span class="sr-only">Cari</span><input class="input" name="q" placeholder="Cari barang, kode, ruangan" value="${state.q}"></label>
      <select class="select" name="building_id" aria-label="Gedung"><option value="">Semua gedung</option>
        ${meta.buildings.map((b) => html`<option value="${b.id}">${b.name}</option>`)}</select>
      <select class="select" name="urgency" aria-label="Urgensi"><option value="">Semua urgensi</option><option value="tinggi">Tinggi</option><option value="sedang">Sedang</option><option value="rendah">Rendah</option></select>
      <select class="select" name="sort" aria-label="Urutkan"><option value="urgensi">Urgensi, terlama dulu</option><option value="terbaru">Terbaru</option><option value="dukungan">Vote “segera” terbanyak</option></select>
    </div>
    <div class="panel" id="table"></div>`);
  ['building_id', 'urgency', 'sort'].forEach((k) => { $(`[name=${k}]`, page).value = state[k]; });

  const box = $('#table', page);
  async function load() {
    mount(box, html`<div class="state"><span class="btn btn-ghost"><span class="spin"></span></span>Memuat antrian…</div>`);
    try {
      const res = await api('/reports', { query: { scope: 'queue', page_size: 50, ...state } });
      if (!alive()) return;
      if (!res.items.length) {
        mount(box, emptyState('Antrian kosong', state.status === 'aktif' ? 'Tidak ada laporan yang perlu ditangani saat ini.' : 'Tidak ada laporan dengan filter ini.'));
        return;
      }
      const today = todayISO();
      mount(box, html`<div class="panel-head"><h3>${res.total} laporan</h3><span class="sub">${res.total > res.items.length ? `menampilkan ${res.items.length} teratas` : ''}</span></div>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Kode</th><th>Barang & lokasi</th><th>Urgensi</th><th>Status</th><th>Penanganan</th><th class="num" title="Vote Mohon segera diperbaiki">Segera</th><th class="num">Umur</th></tr></thead>
          <tbody>${res.items.map((r) => {
            const hs = handlingSummary(r.handling, r.status);
            const age = daysBetween(r.created_at, today);
            return html`<tr class="clickable" data-href="#/laporan/${r.code}">
              <td class="mono nowrap"><a href="#/laporan/${r.code}">${r.code}</a></td>
              <td class="item"><b>${r.item_name}</b><small>${[r.location.building_code === 'LAMA' ? r.location.building : `Gedung ${r.location.building_code}`, r.location.floor, r.location.room].join(' › ')}</small>
                <small>${r.category_name} · ${r.reporter_display}${r.is_anonymous ? ` (${r.reporter_full_name})` : ''} · ${fmtDate(r.damaged_on)}</small></td>
              <td>${urgencyTag(r.urgency)}</td>
              <td>${statusBadge(r.status)}${r.reopen_count ? html`<div class="muted" style="font-size:12px;margin-top:4px">dibuka ulang ${r.reopen_count}×</div>` : ''}</td>
              <td style="min-width:150px">${hs ? html`<span class="${hs.late ? 'flag' : ''}">${hs.text}</span>` : html`<span class="muted">Belum ditentukan</span>`}</td>
              <td class="num">${r.votes.segera}</td>
              <td class="num ${age > 7 && ['menunggu', 'dibuka_ulang'].includes(r.status) ? 'late' : ''}" title="Hari sejak dilaporkan">${age} hari</td>
            </tr>`;
          })}</tbody></table></div>`);
    } catch (err) {
      mount(box, errorState(err));
      $('[data-action=retry]', box)?.addEventListener('click', load);
    }
  }

  page.addEventListener('click', (e) => {
    const t = e.target.closest('[data-tab]');
    if (t) {
      state.status = t.dataset.tab;
      page.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b === t)));
      load();
      return;
    }
    const row = e.target.closest('tr[data-href]');
    if (row && !e.target.closest('a')) location.hash = row.dataset.href;
  });
  ['building_id', 'urgency', 'sort'].forEach((k) => $(`[name=${k}]`, page).addEventListener('change', (e) => { state[k] = e.target.value; load(); }));
  $('[name=q]', page).addEventListener('input', debounce((e) => { state.q = e.target.value.trim(); load(); }, 350));
  await load();
}
