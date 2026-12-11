// Beranda: banner info renovasi + feed publik semua laporan dengan voting & jumlah komentar.
import { api } from '../api.js';
import { bindVotes, renovationBanners, reportRow } from '../components.js';
import {
  $, debounce, emptyState, errorState, html, icon, loadingRows, mount, toHTML,
} from '../ui.js';

const state = { q: '', status: '', building_id: '', category_id: '', sort: 'terbaru' };

export async function render(page, ctx, _params, alive) {
  const metaP = ctx.meta();
  const renoP = api('/renovations').catch(() => ({ items: [] }));
  mount(page, html`
    <div class="page-head">
      <div><h1>Beranda</h1><p>Laporan fasilitas rusak dari seluruh pengguna. Beri suara prioritas atau tambahkan informasi lewat komentar.</p></div>
      <a class="btn btn-pri" href="#/lapor">${icon('plus', 'i-sm')} Lapor fasilitas</a>
    </div>
    <div id="renos"></div>
    <div class="toolbar" role="search">
      <label class="search"><span class="sr-only">Cari laporan</span>${icon('search', 'i-sm')}
        <input class="input" name="q" placeholder="Cari barang, kode FR-…, ruangan" value="${state.q}"></label>
      <select class="select" name="status" aria-label="Status">
        <option value="">Semua status</option><option value="aktif">Belum selesai</option>
        <option value="konfirmasi">Menunggu konfirmasi</option><option value="selesai">Selesai</option>
      </select>
      <select class="select" name="building_id" aria-label="Gedung"><option value="">Semua gedung</option></select>
      <select class="select" name="category_id" aria-label="Kategori"><option value="">Semua kategori</option></select>
      <select class="select" name="sort" aria-label="Urutkan">
        <option value="terbaru">Terbaru</option><option value="dukungan">Paling didukung "segera"</option><option value="diskusi">Paling banyak komentar</option>
      </select>
    </div>
    <div id="feed">${loadingRows()}</div>`);

  const [meta, renos] = await Promise.all([metaP, renoP]);
  if (!alive()) return;
  mount($('#renos', page), renovationBanners(renos.items));
  const bSel = $('[name=building_id]', page);
  const cSel = $('[name=category_id]', page);
  bSel.insertAdjacentHTML('beforeend', toHTML(html`${meta.buildings.filter((b) => b.is_active).map((b) => html`<option value="${b.id}">${b.name}</option>`)}`));
  cSel.insertAdjacentHTML('beforeend', toHTML(html`${meta.categories.map((c) => html`<option value="${c.id}">${c.name}</option>`)}`));
  ['status', 'building_id', 'category_id', 'sort'].forEach((k) => { $(`[name=${k}]`, page).value = state[k]; });

  const feed = $('#feed', page);
  let items = [];
  let pageNo = 1;
  let total = 0;

  async function load(reset = true) {
    if (reset) { pageNo = 1; items = []; mount(feed, loadingRows()); }
    try {
      const res = await api('/reports', { query: { scope: 'feed', page: pageNo, page_size: 15, ...state } });
      if (!alive()) return;
      items = items.concat(res.items);
      total = res.total;
      draw();
    } catch (err) {
      mount(feed, html`<div class="rlist">${errorState(err)}</div>`);
      $('[data-action=retry]', feed)?.addEventListener('click', () => load());
    }
  }

  function draw() {
    if (!items.length) {
      const filtered = state.q || state.status || state.building_id || state.category_id;
      mount(feed, html`<div class="rlist">${filtered
        ? emptyState('Tidak ada laporan yang cocok', 'Ubah kata kunci atau filter untuk melihat laporan lain.')
        : emptyState('Belum ada laporan', 'Jadilah yang pertama melaporkan fasilitas rusak.', html`<a class="btn btn-pri btn-sm" href="#/lapor">Lapor fasilitas</a>`)}</div>`);
      return;
    }
    mount(feed, html`
      <div class="toolbar" style="margin:-4px 0 8px"><span class="total">Menampilkan ${items.length} dari ${total} laporan</span></div>
      <div class="rlist">${items.map((r) => reportRow(r))}
        ${items.length < total ? html`<div class="load-more"><button class="btn" data-action="more">Muat lebih banyak</button></div>` : ''}
      </div>`);
  }

  bindVotes(feed, (code) => items.find((r) => r.code === code));
  feed.addEventListener('click', (e) => {
    if (e.target.closest('[data-action=more]')) {
      const btn = e.target.closest('button');
      btn.disabled = true;
      pageNo += 1;
      load(false);
    }
  });

  const onFilter = (e) => {
    state[e.target.name] = e.target.value.trim();
    load();
  };
  $('[name=q]', page).addEventListener('input', debounce(onFilter, 350));
  ['status', 'building_id', 'category_id', 'sort'].forEach((k) => $(`[name=${k}]`, page).addEventListener('change', onFilter));

  await load();
}
