// Laporan Saya: laporan milik pengguna, dikelompokkan per status, dengan aksi lanjutan.
import { api } from '../api.js';
import { bindEdit, bindPrefetch, bindVotes, reportCard } from '../components.js';
import { openReportDrawer } from '../drawer.js';
import {
  $, STATUS, confirmDialog, emptyState, errorState, html, icon, loadingCards, mount, toast,
} from '../ui.js';

let tab = '';
const FOLLOW = 'diikuti'; // tab laporan orang lain yang didukung / diikuti

export async function render(page, ctx, _params, alive) {
  mount(page, html`
    <div class="page-head">
      <div><h1>Laporan Saya</h1><p>Semua laporan yang Anda kirim, termasuk yang tampil anonim di Beranda.</p></div>
      <a class="btn btn-pri" href="#/lapor">${icon('plus', 'i-sm')} Laporan baru</a>
    </div>
    <div class="status-tabs" role="tablist" id="tabs"></div>
    <p class="tab-caption" id="caption" aria-live="polite"></p>
    <div id="callout"></div>
    <div id="list" class="feed">${loadingCards(3)}</div>`);

  let items = [];
  let counts = {};

  async function load() {
    mount($('#list', page), loadingCards(3));
    try {
      const following = tab === FOLLOW;
      const res = await api('/reports', { query: { scope: following ? 'following' : 'mine', status: following ? '' : tab, page_size: 50 } });
      if (!alive()) return;
      items = res.items;
      counts = res.counts;
      draw();
    } catch (err) {
      mount($('#list', page), html`<div class="panel">${errorState(err)}</div>`);
      $('[data-action=retry]', page)?.addEventListener('click', load);
    }
  }

  function draw() {
    // Tab Digabung/Ditolak hanya muncul bila ada isinya supaya deretan tab tetap ringkas
    const tabs = [['', 'Semua', counts.total], ...Object.keys(STATUS)
      .filter((s) => !['digabung', 'ditolak'].includes(s) || counts[s] || tab === s)
      .map((s) => [s, STATUS[s], counts[s]]), [FOLLOW, 'Diikuti', counts.diikuti]];
    mount($('#tabs', page), html`${tabs.map(([v, label, n]) => html`<button role="tab" data-tab="${v}" aria-selected="${String(tab === v)}">${label}
      <span class="n ${v === 'perlu_konfirmasi' && n ? 'alert' : ''}">${n ?? 0}</span></button>`)}`);

    // Keterangan kategori yang sedang dipilih, mis. "Semua · 5 laporan"
    const current = tabs.find(([v]) => v === tab) || tabs[0];
    mount($('#caption', page), html`<strong>${current[1]}</strong><span>${current[2] ?? 0} laporan</span>`);

    const pending = counts.perlu_konfirmasi || 0;
    mount($('#callout', page), pending && tab !== 'perlu_konfirmasi' ? html`<div class="callout" style="margin-bottom:14px">
      <h3>${icon('alert', 'i-sm')} ${pending} laporan menunggu konfirmasi Anda</h3>
      <p>Admin sudah mengunggah bukti perbaikan. Periksa hasilnya, lalu konfirmasi selesai atau laporkan kembali bila masih rusak.</p>
      <div class="actions"><button class="btn btn-acc btn-sm" data-tab="perlu_konfirmasi"><span>Tampilkan <span class="num">${pending}</span> laporan</span></button></div></div>` : '');

    const list = $('#list', page);
    if (!items.length) {
      mount(list, html`<div class="panel">${tab === FOLLOW
        ? emptyState('Belum ada laporan yang Anda ikuti', 'Tekan “Dukung laporan ini” saat melapor barang yang sudah dilaporkan orang lain, atau “Ikuti” di detail laporan.')
        : tab
        ? emptyState(`Tidak ada laporan berstatus “${STATUS[tab]}”`, 'Pilih tab lain untuk melihat laporan Anda.')
        : emptyState('Anda belum pernah melapor', 'Laporan yang Anda kirim akan muncul di sini beserta statusnya.', html`<a class="btn btn-pri btn-sm" href="#/lapor">Lapor fasilitas</a>`)}</div>`);
      return;
    }
    mount(list, html`<div class="rcards">${items.map((r) => reportCard(r, { extra: actions(r) }))}</div>`);
  }

  const actions = (r) => {
    if (r.status === 'perlu_konfirmasi') {
      return html`<button type="button" class="btn btn-acc btn-sm" data-open="${r.code}" data-focus="followup">${icon('check', 'i-sm')} Periksa & konfirmasi</button>`;
    }
    if (r.status === 'menunggu') {
      return html`<button class="btn btn-ghost btn-sm btn-danger" data-delete="${r.code}">${icon('trash', 'i-sm')} Batalkan</button>`;
    }
    return '';
  };

  // Setelah ada perubahan di drawer: muat ulang daftar (status & hitungan tab bisa berubah)
  const openDetail = (code, focus) => openReportDrawer(ctx, code, { focus, onChange: () => load(), onDeleted: () => load() });

  page.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-tab]');
    if (t) { tab = t.dataset.tab; load(); return; }
    const open = e.target.closest('[data-open]');
    if (open) {
      if (open.tagName === 'A' && (e.ctrlKey || e.metaKey || e.shiftKey)) return;
      e.preventDefault();
      openDetail(open.dataset.open, open.dataset.focus || null);
      return;
    }
    const d = e.target.closest('[data-delete]');
    if (d) {
      const ok = await confirmDialog({ title: `Batalkan laporan ${d.dataset.delete}?`, text: 'Laporan beserta foto/video buktinya dihapus permanen. Tindakan ini tidak dapat dibatalkan.', ok: 'Hapus laporan', danger: true });
      if (!ok) return;
      try {
        await api(`/reports/${d.dataset.delete}`, { method: 'DELETE' });
        toast(`Laporan ${d.dataset.delete} dihapus`);
        load();
      } catch (err) { toast(err.message, { error: true }); }
    }
  });
  bindVotes($('#list', page), (code) => items.find((r) => r.code === code));
  bindEdit($('#list', page), ctx, (code) => items.find((r) => r.code === code), () => load());
  bindPrefetch($('#list', page));
  await load();
}
