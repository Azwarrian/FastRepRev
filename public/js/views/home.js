// Beranda: ringkasan (sapaan + angka status), banner renovasi, toolbar filter, feed kartu laporan.
// Klik kartu membuka drawer detail (Ctrl/⌘+klik tetap membuka halaman penuh).
// Data terakhir disimpan di memori: kembali ke Beranda langsung tampil, lalu diperbarui diam-diam.
import { api } from '../api.js';
import {
  bindEdit, bindPrefetch, bindVotes, downloadRenovationLetter, renovationBanners, renovationDialog, reportCard,
} from '../components.js';
import { openReportDrawer } from '../drawer.js';
import {
  $, $$, avatar, debounce, emptyState, errorState, fmtNum, html, icon, loadingCards, mount, toHTML,
} from '../ui.js';

const DEFAULTS = { q: '', status: '', building_id: '', category_id: '', sort: 'terbaru' };
const state = { ...DEFAULTS };
const PAGE_SIZE = 15;

const STATUS_OPTS = [
  { value: '', label: 'Semua status', facet: 'total' },
  { value: 'aktif', label: 'Belum selesai', facet: 'aktif' },
  { value: 'konfirmasi', label: 'Menunggu konfirmasi', facet: 'konfirmasi' },
  { value: 'selesai', label: 'Selesai', facet: 'selesai' },
  { value: 'ditolak', label: 'Ditolak', facet: 'ditolak' },
];
const SORTS = [
  { value: 'terbaru', label: 'Terbaru' },
  { value: 'dukungan', label: 'Paling “segera”' },
  { value: 'urgensi', label: 'Urgensi tertinggi' },
  { value: 'diskusi', label: 'Komentar terbanyak' },
  { value: 'terlama', label: 'Terlama' },
];
const FILTER_KEYS = ['q', 'status', 'building_id', 'category_id'];
const cache = { home: null, feed: null, scrollY: 0 }; // bertahan selama tab terbuka

function hero(user, home) {
  const st = home?.stats;
  const first = String(user.full_name || '').split(/\s+/)[0] || user.username;
  const n = (v) => (st ? fmtNum(v) : '–');
  const pressed = (v) => String(state.status === v);
  return html`<section class="hero" aria-label="Ringkasan FastRep">
    <div class="hero-top">
      <div class="hero-hi">
        ${avatar(user.full_name, user.avatar_url, { size: 48, cls: 'hero-av' })}
        <div><p class="hero-k">FastRep · Sarpras Fakultas Sains dan Teknologi UIN</p><h1>Halo, ${first}</h1></div>
      </div>
      <div class="hero-cta">
        <a class="btn btn-light" href="#/lapor">${icon('plus', 'i-sm')} Lapor fasilitas</a>
        <a class="btn btn-onpri" href="#/laporan-saya">${icon('list', 'i-sm')} Laporan saya${st?.mine_to_confirm ? html`<span class="hero-badge num" title="Menunggu konfirmasi Anda">${st.mine_to_confirm}</span>` : ''}</a>
      </div>
    </div>
    <p class="hero-lead">Laporkan fasilitas kampus yang rusak, dukung prioritas perbaikan, dan pantau prosesnya sampai pelapor sendiri mengonfirmasi hasilnya.</p>
    <div class="hero-stats">
      <button type="button" class="hstat" data-stat="aktif" aria-pressed="${pressed('aktif')}">
        <span class="k">Sedang ditangani</span><b class="num">${n(st?.aktif)}</b><span class="s">menunggu, diproses, dilaporkan ulang</span></button>
      <button type="button" class="hstat" data-stat="konfirmasi" aria-pressed="${pressed('konfirmasi')}">
        <span class="k">Menunggu konfirmasi</span><b class="num">${n(st?.konfirmasi)}</b><span class="s">sudah diperbaiki, dicek pelapor</span></button>
      <button type="button" class="hstat" data-stat="selesai" aria-pressed="${pressed('selesai')}">
        <span class="k">Selesai diperbaiki</span><b class="num">${n(st?.selesai)}</b><span class="s">dari <span class="num">${n(st?.total)}</span> laporan</span></button>
      <div class="hstat is-static">
        <span class="k">Rata-rata penyelesaian</span><b class="num">${st?.avg_resolve_days != null ? String(st.avg_resolve_days).replace('.', ',') : '–'}<small> hari</small></b><span class="s">laporan selesai 6 bulan terakhir</span></div>
    </div>
    <ul class="hero-trust">
      <li>${icon('shield', 'i-sm')}Ditangani langsung admin sarpras</li>
      <li>${icon('image', 'i-sm')}Bukti foto sebelum & sesudah perbaikan</li>
      <li>${icon('check', 'i-sm')}Ditutup setelah pelapor mengonfirmasi</li>
    </ul>
  </section>`;
}

export async function render(page, ctx, _params, alive) {
  const metaP = ctx.meta();
  const homeP = api('/home').catch(() => null);
  mount(page, html`
    <div id="hero">${hero(ctx.user, cache.home)}</div>
    <div id="renos">${renovationBanners(cache.home?.renovations)}</div>
    <div class="section-head"><h2>Laporan terbaru</h2><p>Dari seluruh pengguna. Dukung prioritas perbaikan atau tambahkan info lewat komentar.</p></div>
    <section class="filterbar" role="search" aria-label="Cari dan filter laporan">
      <div class="filterbar-row">
        <label class="search"><span class="sr-only">Cari laporan</span>${icon('search', 'i-sm')}
          <input class="input" type="search" name="q" placeholder="Cari barang, FR-…, ruangan" value="${state.q}" autocomplete="off" enterkeyhint="search"></label>
        <select class="select" name="status" aria-label="Status">${STATUS_OPTS.map((o) => html`<option value="${o.value}">${o.label}</option>`)}</select>
        <select class="select" name="building_id" aria-label="Gedung"><option value="">Semua gedung</option></select>
        <select class="select" name="category_id" aria-label="Kategori"><option value="">Semua kategori</option></select>
        <select class="select" name="sort" aria-label="Urutkan">${SORTS.map((o) => html`<option value="${o.value}">${o.label}</option>`)}</select>
      </div>
      <div class="filterbar-foot">
        <p class="result-count" id="count" aria-live="polite">Memuat laporan…</p>
        <ul class="active-filters" id="active" aria-label="Filter aktif"></ul>
        <button type="button" class="btn btn-ghost btn-xs" data-action="reset" hidden>${icon('x', 'i-sm')} Reset filter</button>
      </div>
    </section>
    <div id="feed" class="feed">${loadingCards()}</div>`);

  const bar = $('.filterbar', page);
  const feed = $('#feed', page);
  let renoItems = cache.home?.renovations || [];
  const paintHome = (home) => {
    if (!home || !alive()) return;
    cache.home = home;
    renoItems = home.renovations || [];
    mount($('#hero', page), hero(ctx.user, home));
    mount($('#renos', page), renovationBanners(renoItems));
  };
  homeP.then(paintHome);

  const meta = await metaP;
  if (!alive()) return;

  const buildings = meta.buildings.filter((b) => b.is_active);
  $('[name=building_id]', bar).insertAdjacentHTML('beforeend', toHTML(html`${buildings.map((b) => html`<option value="${b.id}">${b.name}</option>`)}`));
  $('[name=category_id]', bar).insertAdjacentHTML('beforeend', toHTML(html`${meta.categories.map((c) => html`<option value="${c.id}">${c.name}</option>`)}`));

  let items = [];
  let pageNo = 1;
  let total = 0;
  let facets = null;
  let reqSeq = 0;

  const hasFilter = () => FILTER_KEYS.some((k) => state[k] !== DEFAULTS[k]);
  const isDirty = () => hasFilter() || state.sort !== DEFAULTS.sort;
  const labelOf = (k) => {
    if (k === 'q') return `“${state.q}”`;
    if (k === 'status') return STATUS_OPTS.find((o) => o.value === state.status)?.label;
    if (k === 'building_id') return buildings.find((b) => String(b.id) === state.building_id)?.name || 'Gedung';
    if (k === 'category_id') return meta.categories.find((c) => String(c.id) === state.category_id)?.name || 'Kategori';
    return '';
  };

  // Sinkronkan kontrol toolbar dengan state (nilai, penanda filter aktif, chip, tombol reset)
  function syncBar() {
    for (const k of Object.keys(DEFAULTS)) {
      const el = $(`[name=${k}]`, bar);
      if (el.value !== state[k]) el.value = state[k];
      el.classList.toggle('is-set', state[k] !== DEFAULTS[k]);
    }
    if (facets) {
      $$('[name=status] option', bar).forEach((opt, i) => {
        const o = STATUS_OPTS[i];
        opt.textContent = `${o.label} · ${facets[o.facet] ?? 0}`;
      });
    }
    mount($('#active', bar), html`${FILTER_KEYS.filter((k) => state[k] !== DEFAULTS[k]).map((k) => html`<li>
      <button type="button" class="chip chip-filter" data-clear="${k}" aria-label="Hapus filter ${labelOf(k)}">${labelOf(k)}${icon('x', 'i-sm')}</button></li>`)}`);
    $('[data-action=reset]', bar).hidden = !isDirty();
  }

  function drawCount() {
    const el = $('#count', bar);
    if (!total) { el.textContent = hasFilter() ? 'Tidak ada yang cocok' : 'Belum ada laporan'; return; }
    mount(el, html`<b class="num">${total}</b> laporan${hasFilter() ? ' cocok' : ''}${items.length < total ? html`<span class="muted"> · menampilkan <span class="num">${items.length}</span></span>` : ''}`);
  }

  async function load(reset = true, { silent = false } = {}) {
    const seq = ++reqSeq;
    // silent: segarkan data yang sudah tampil tanpa skeleton. Ukuran = kelipatan PAGE_SIZE (maks. 45)
    // supaya "Muat lebih banyak" berikutnya tetap melanjutkan dari posisi yang benar.
    const size = silent ? Math.min(3, Math.max(1, Math.ceil(items.length / PAGE_SIZE))) * PAGE_SIZE : PAGE_SIZE;
    if (reset && !silent) { pageNo = 1; items = []; mount(feed, loadingCards()); feed.setAttribute('aria-busy', 'true'); }
    syncBar();
    try {
      const res = await api('/reports', { query: { scope: 'feed', page: silent ? 1 : pageNo, page_size: size, ...state } });
      if (!alive() || seq !== reqSeq) return; // abaikan respons lama (mis. saat mengetik cepat)
      if (silent) { items = []; pageNo = size / PAGE_SIZE; }
      items = items.concat(res.items);
      total = res.total;
      if (res.facets) facets = res.facets;
      draw();
    } catch (err) {
      if (seq !== reqSeq) return;
      mount(feed, html`<div class="panel">${errorState(err)}</div>`);
    } finally {
      if (seq === reqSeq) feed.removeAttribute('aria-busy');
    }
  }

  function draw() {
    cache.feed = { key: JSON.stringify(state), items, total, facets, pageNo };
    syncBar();
    drawCount();
    syncHeroStats();
    if (!items.length) {
      mount(feed, html`<div class="panel">${hasFilter()
        ? emptyState('Tidak ada laporan yang cocok', `Tidak ditemukan laporan untuk filter: ${FILTER_KEYS.filter((k) => state[k] !== DEFAULTS[k]).map(labelOf).join(', ')}.`,
          html`<button type="button" class="btn btn-sm" data-action="reset">${icon('x', 'i-sm')} Reset filter</button>`)
        : emptyState('Belum ada laporan', 'Jadilah yang pertama melaporkan fasilitas rusak.', html`<a class="btn btn-pri btn-sm" href="#/lapor">${icon('plus', 'i-sm')} Lapor fasilitas</a>`)}</div>`);
      return;
    }
    mount(feed, html`<div class="rcards">${items.map((r) => reportCard(r))}</div>
      ${items.length < total
        ? html`<div class="feed-more"><button type="button" class="btn" data-action="more"><span>Muat <span class="num">${Math.min(PAGE_SIZE, total - items.length)}</span> laporan lagi</span></button></div>`
        : html`<p class="feed-end">Semua <span class="num">${total}</span> laporan sudah ditampilkan.</p>`}`);
  }

  // Muat ulang satu kartu setelah ada perubahan di drawer (vote, komentar, status…)
  async function refreshOne(code) {
    try {
      const { report } = await api(`/reports/${code}`);
      const i = items.findIndex((x) => x.code === code);
      if (i < 0 || !alive()) return;
      items[i] = report;
      const card = feed.querySelector(`.rcard[data-code="${code}"]`);
      if (card) card.outerHTML = toHTML(reportCard(report));
    } catch { load(); }
  }

  function openDetail(code, focus) {
    openReportDrawer(ctx, code, { focus, onChange: refreshOne, onDeleted: () => load() });
  }

  function reset() {
    Object.assign(state, DEFAULTS);
    load();
  }

  // Angka di ringkasan berfungsi sebagai pintasan filter status
  function syncHeroStats() {
    $$('#hero [data-stat]', page).forEach((b) => b.setAttribute('aria-pressed', String(state.status === b.dataset.stat)));
  }
  $('#hero', page).addEventListener('click', (e) => {
    const b = e.target.closest('[data-stat]');
    if (!b) return;
    state.status = state.status === b.dataset.stat ? '' : b.dataset.stat;
    load();
    bar.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  bindVotes(feed, (code) => items.find((r) => r.code === code));
  bindEdit(feed, ctx, (code) => items.find((r) => r.code === code), refreshOne);
  bindPrefetch(feed);

  feed.addEventListener('click', (e) => {
    if (e.target.closest('[data-action=more]')) {
      e.target.closest('button').disabled = true;
      pageNo += 1;
      load(false);
      return;
    }
    if (e.target.closest('[data-action=reset]')) { reset(); return; }
    const open = e.target.closest('[data-open]');
    if (open) {
      // Biarkan Ctrl/⌘/Shift/klik tengah membuka halaman penuh di tab baru
      if (open.tagName === 'A' && (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1)) return;
      e.preventDefault();
      openDetail(open.dataset.open, open.dataset.focus || null);
    }
  });

  bar.addEventListener('click', (e) => {
    const clear = e.target.closest('[data-clear]');
    if (clear) { state[clear.dataset.clear] = DEFAULTS[clear.dataset.clear]; load(); return; }
    if (e.target.closest('[data-action=reset]')) reset();
  });
  const onFilter = (e) => {
    const v = e.target.value.trim();
    if (state[e.target.name] === v) return;
    state[e.target.name] = v;
    load();
  };
  $('[name=q]', bar).addEventListener('input', debounce(onFilter, 350));
  $('[name=q]', bar).addEventListener('keydown', (e) => { if (e.key === 'Enter') onFilter(e); });
  ['status', 'building_id', 'category_id', 'sort'].forEach((k) => $(`[name=${k}]`, bar).addEventListener('change', onFilter));

  $('#renos', page).addEventListener('click', (e) => {
    const letter = e.target.closest('[data-reno-letter]');
    if (letter) {
      const x = renoItems.find((r) => String(r.id) === letter.dataset.renoLetter);
      downloadRenovationLetter(letter.dataset.renoLetter, letter, x?.title);
      return;
    }
    const b = e.target.closest('[data-reno]');
    if (!b) return;
    const x = renoItems.find((r) => String(r.id) === b.dataset.reno);
    if (!x) return;
    renovationDialog(x, {
      onFilterBuilding: (id) => {
        Object.assign(state, { ...DEFAULTS, building_id: String(id) });
        load();
        bar.scrollIntoView({ behavior: 'smooth', block: 'start' });
      },
    });
  });

  // Simpan posisi gulir supaya kembali ke Beranda tidak mulai dari atas lagi
  let raf = 0;
  const onScroll = () => {
    if (!alive()) { window.removeEventListener('scroll', onScroll); return; }
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; cache.scrollY = window.scrollY; });
  };
  window.addEventListener('scroll', onScroll, { passive: true });

  const cached = cache.feed;
  if (cached && cached.key === JSON.stringify(state)) {
    ({ items, total, facets, pageNo } = cached);
    draw();
    requestAnimationFrame(() => window.scrollTo(0, cache.scrollY));
    load(true, { silent: true });
  } else {
    cache.scrollY = 0;
    await load();
  }
}
