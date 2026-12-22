// Admin · Pengguna: cari akun, rekam jejak laporan, terakhir masuk, blokir / buka blokir, aktifkan akun nonaktif.
import { api } from '../api.js';
import {
  $, avatar, confirmDialog, debounce, emptyState, errorState, fmtDateTime, html, icon, mount, relTime, setBusy, showFieldError, toast,
} from '../ui.js';

const FILTERS = [['semua', 'Semua'], ['sering_ditolak', 'Sering ditolak'], ['diblokir', 'Diblokir'], ['nonaktif', 'Nonaktif'], ['admin', 'Admin']];
const BLOCK_REASONS = ['Laporan iseng / palsu berulang', 'Konten tidak pantas di laporan atau komentar', 'Menyalahgunakan fitur laporan'];

export async function render(page, ctx, _p, alive) {
  let filter = 'semua';
  let q = '';
  let items = [];

  mount(page, html`
    <div class="page-head">
      <div><h1>Pengguna</h1><p>Pantau rekam jejak pelapor dan kapan terakhir mereka memakai aplikasi. Akun yang asal melapor bisa diblokir: ia tidak bisa masuk sampai blokirnya dibuka.</p></div>
    </div>
    <div class="users-bar">
      <label class="search-field">${icon('search', 'i-sm')}<span class="sr-only">Cari pengguna</span>
        <input class="input" type="search" name="q" placeholder="Cari nama atau username" autocomplete="off"></label>
      <div class="seg" role="group" aria-label="Saring pengguna" id="filters"></div>
    </div>
    <div id="users"><div class="panel"><div class="state"><span class="btn btn-ghost"><span class="spin"></span></span>Memuat pengguna…</div></div></div>`);
  const box = $('#users', page);

  function drawFilters(blocked) {
    mount($('#filters', page), html`${FILTERS.map(([v, l]) => html`<button type="button" data-filter="${v}" aria-pressed="${String(filter === v)}">${l}${v === 'diblokir' && blocked ? html` <span class="num">${blocked}</span>` : ''}</button>`)}`);
  }

  async function load() {
    try {
      const res = await api('/admin/users', { query: { filter, q } });
      if (!alive()) return;
      items = res.items;
      drawFilters(res.blocked_count);
      draw();
    } catch (err) {
      mount(box, html`<div class="panel">${errorState(err)}</div>`);
      $('[data-action=retry]', box)?.addEventListener('click', load);
    }
  }

  function draw() {
    if (!items.length) {
      mount(box, html`<div class="panel">${emptyState(filter === 'diblokir' ? 'Tidak ada akun yang diblokir' : filter === 'nonaktif' ? 'Tidak ada akun nonaktif' : 'Pengguna tidak ditemukan',
        filter === 'diblokir' ? 'Akun yang diblokir dari sini atau dari detail laporan akan muncul di daftar ini.'
          : filter === 'nonaktif' ? 'Tidak ada akun yang dimatikan tanpa blokir.' : 'Coba kata kunci lain.')}</div>`);
      return;
    }
    mount(box, html`<div class="panel"><div class="table-wrap"><table class="table users-table">
      <thead><tr><th>Pengguna</th><th>Laporan</th><th>Terakhir masuk</th><th>Status</th><th><span class="sr-only">Aksi</span></th></tr></thead>
      <tbody>${items.map((u) => html`<tr class="${u.blocked ? 'is-blocked' : ''}">
        <td><div class="user-cell">${avatar(u.full_name, u.avatar_url, { size: 32 })}
          <div><b>${u.full_name}</b><small>@${u.username}${u.role === 'admin' ? ' · admin' : ''} · bergabung ${relTime(u.created_at)}</small></div></div></td>
        <td class="rep-col"><span><span class="num">${u.reports.total}</span> total</span>
          <span><span class="num">${u.reports.aktif}</span> aktif</span>
          <span class="${u.reports.ditolak >= 2 ? 'warn' : ''}"><span class="num">${u.reports.ditolak}</span> ditolak</span></td>
        <td class="seen-col">${u.last_seen_at
          ? html`<span title="${fmtDateTime(u.last_seen_at)}">${relTime(u.last_seen_at)}</span>`
          : html`<span class="muted" title="Dicatat sejak 22 Des 2026">Belum tercatat</span>`}</td>
        <td>${u.blocked
          ? html`<span class="badge st-ditolak">Diblokir</span><small class="block-why" title="${fmtDateTime(u.blocked_at)}">${u.blocked_reason}<br>oleh ${u.blocked_by} · ${relTime(u.blocked_at)}</small>`
          : u.is_active ? html`<span class="badge st-selesai" title="Akun boleh masuk dan melapor">Bisa masuk</span>`
            : html`<span class="badge st-menunggu" title="Dimatikan tanpa blokir; tidak bisa masuk">Nonaktif</span>`}</td>
        <td class="row-actions">${u.role === 'admin' || u.id === ctx.user.id ? ''
          : u.blocked ? html`<button class="btn btn-sm" data-unblock="${u.id}">${icon('refresh', 'i-sm')} Buka blokir</button>`
            : !u.is_active ? html`<button class="btn btn-sm" data-activate="${u.id}">${icon('check', 'i-sm')} Aktifkan</button>`
              : html`<button class="btn btn-sm btn-ghost btn-danger" data-block="${u.id}">${icon('ban', 'i-sm')} Blokir</button>`}</td>
      </tr>`)}</tbody></table></div></div>`);
  }

  function blockDialog(u) {
    const d = document.createElement('dialog');
    d.className = 'modal';
    d.setAttribute('aria-labelledby', 'blk-title');
    mount(d, html`<form novalidate>
      <div class="mbody form-stack">
        <h3 id="blk-title">Blokir ${u.full_name}?</h3>
        <p class="muted">@${u.username} · <span class="num">${u.reports.total}</span> laporan, <span class="num">${u.reports.ditolak}</span> ditolak.
          Akun tidak bisa masuk dan sesinya langsung berakhir. Alasan ditampilkan saat ia mencoba masuk.</p>
        <div class="reason-picks" role="group" aria-label="Alasan cepat">
          ${BLOCK_REASONS.map((x) => html`<button type="button" class="chip chip-pick" data-pick="${x}">${x}</button>`)}</div>
        <div class="field"><label for="blk-reason">Alasan blokir</label>
          <textarea class="textarea" id="blk-reason" name="reason" maxlength="300" style="min-height:72px"></textarea>
          <span class="error-text" data-error-for="reason"></span></div>
        ${u.reports.aktif ? html`<label class="check"><input type="checkbox" name="reject_open" checked> Tolak juga laporannya yang masih menunggu</label>` : ''}
        <div class="error-text" data-error-for="_form"></div>
      </div>
      <div class="mfoot"><button type="button" class="btn" data-close>Batal</button>
        <button type="submit" class="btn btn-acc">${icon('ban', 'i-sm')} Blokir akun</button></div>
    </form>`);
    document.body.appendChild(d);
    const form = $('form', d);
    d.addEventListener('click', (e) => {
      const p = e.target.closest('[data-pick]');
      if (p) { form.reason.value = p.dataset.pick; form.reason.focus(); }
      if (e.target.closest('[data-close]') || e.target === d) d.close();
    });
    d.addEventListener('close', () => d.remove());
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const reason = form.reason.value.trim();
      if (reason.length < 5) { showFieldError(form, { message: 'Tulis alasan blokir (min. 5 karakter)', details: { field: 'reason' } }); return; }
      const btn = $('button[type=submit]', form);
      setBusy(btn, true, 'Memblokir…');
      try {
        const res = await api(`/admin/users/${u.id}/block`, { method: 'POST', body: { reason, reject_open: Boolean(form.reject_open?.checked) } });
        toast(`${u.full_name} diblokir${res.rejected.length ? `, ${res.rejected.length} laporan ditolak` : ''}`);
        d.close();
        ctx.refreshBadges();
        load();
      } catch (err) { setBusy(btn, false); if (!showFieldError(form, err)) $('[data-error-for=_form]', form).textContent = err.message; }
    });
    d.showModal();
    form.reason.focus();
  }

  page.addEventListener('click', async (e) => {
    const f = e.target.closest('[data-filter]');
    if (f) { filter = f.dataset.filter; load(); return; }
    const b = e.target.closest('[data-block]');
    if (b) { const u = items.find((x) => String(x.id) === b.dataset.block); if (u) blockDialog(u); return; }
    const act = e.target.closest('[data-activate]');
    if (act) {
      const u = items.find((x) => String(x.id) === act.dataset.activate);
      const ok = await confirmDialog({
        title: `Aktifkan ${u.full_name}?`,
        text: `@${u.username} bisa masuk lagi dengan password lamanya. Pastikan password akun ini tidak diketahui orang lain (akun contoh/demo memakai password yang tercantum di repo).`,
        ok: 'Aktifkan',
      });
      if (!ok) return;
      try {
        await api(`/admin/users/${u.id}/unblock`, { method: 'POST' });
        toast(`${u.full_name} bisa masuk lagi`);
        load();
      } catch (err) { toast(err.message, { error: true }); }
      return;
    }
    const ub = e.target.closest('[data-unblock]');
    if (ub) {
      const u = items.find((x) => String(x.id) === ub.dataset.unblock);
      const ok = await confirmDialog({ title: `Buka blokir ${u.full_name}?`, text: 'Akun bisa masuk dan melapor lagi. Laporan yang sudah ditolak tidak berubah.', ok: 'Buka blokir' });
      if (!ok) return;
      try {
        await api(`/admin/users/${u.id}/unblock`, { method: 'POST' });
        toast(`Blokir ${u.full_name} dibuka`);
        load();
      } catch (err) { toast(err.message, { error: true }); }
    }
  });
  $('[name=q]', page).addEventListener('input', debounce((e) => { q = e.target.value.trim(); load(); }, 350));

  await load();
}
