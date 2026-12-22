// Drawer detail laporan: <dialog> modal di sisi kanan. Esc / klik latar / tombol Tutup menutupnya
// (fokus dikunci di dalam selama terbuka, dikembalikan ke pemicu saat ditutup).
import { $, errorState, html, icon, mount } from './ui.js';
import { renderReport } from './views/detail.js';

export function openReportDrawer(ctx, code, { focus = null, onChange, onDeleted } = {}) {
  const c = code.toUpperCase();
  const trigger = document.activeElement;
  const d = document.createElement('dialog');
  d.className = 'drawer';
  d.setAttribute('aria-labelledby', 'drawer-title');
  mount(d, html`
    <header class="drawer-head">
      <div class="drawer-title">
        <span class="rcode num">${c}</span>
        <h2 id="drawer-title">Detail laporan</h2>
      </div>
      <a class="btn btn-ghost btn-sm" href="#/laporan/${c}" data-action="fullpage">${icon('external', 'i-sm')}<span class="hide-sm">Halaman penuh</span></a>
      <button type="button" class="btn btn-sm btn-icon" data-action="close" aria-label="Tutup detail" autofocus>${icon('x', 'i-sm')}</button>
    </header>
    <div class="drawer-body"></div>`);
  document.body.appendChild(d);

  let changed = false;
  let deleted = false;
  const close = () => { if (d.open) d.close(); };

  d.addEventListener('click', (e) => {
    if (e.target === d) { close(); return; } // klik pada latar (backdrop)
    if (e.target.closest('[data-action=close]')) { close(); return; }
    // Tautan ke halaman lain di dalam drawer (mis. laporan lain di riwayat barang): tutup drawer dulu
    const link = e.target.closest('a[href^="#/"]');
    if (link && !link.matches('[data-action=fullpage]') && !e.ctrlKey && !e.metaKey && !e.shiftKey) { close(); return; }
    const full = e.target.closest('[data-action=fullpage]');
    if (full && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      e.preventDefault();
      close();
      location.hash = `#/laporan/${c}`;
    }
  });
  d.addEventListener('close', () => {
    d.remove();
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    if (deleted) onDeleted?.(c);
    else if (changed) onChange?.(c);
  });
  d.showModal();

  const body = $('.drawer-body', d);
  renderReport(body, ctx, c, {
    compact: true,
    focus,
    alive: () => d.isConnected,
    onLoaded: (data) => {
      $('#drawer-title', d).textContent = data.report.item_name;
    },
    onChange: () => { changed = true; },
    onDeleted: () => { deleted = true; close(); },
  }).catch((err) => {
    if (!d.isConnected) return;
    mount(body, html`<div class="panel">${errorState(err, false)}</div>`);
  });
  return d;
}
