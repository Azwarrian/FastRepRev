// Akun: profil singkat & keluar (terutama untuk tampilan mobile)
import { html, icon, initials, fmtDate, mount } from '../ui.js';

export async function render(page, ctx) {
  const u = ctx.user;
  mount(page, html`
    <div class="page-head"><div><h1>Akun</h1><p>Informasi akun FastRep Anda.</p></div></div>
    <section class="panel" style="max-width:560px">
      <div class="panel-body" style="display:flex;gap:14px;align-items:center">
        <span class="avatar" style="width:48px;height:48px;font-size:16px">${initials(u.full_name)}</span>
        <div><b style="font-size:16px">${u.full_name}</b><div class="muted">@${u.username} · ${u.role === 'admin' ? 'Admin sarpras' : 'Pengguna'}</div></div>
      </div>
      <dl class="facts" style="grid-template-columns:repeat(2,1fr)">
        <div><dt>Peran</dt><dd>${u.role === 'admin' ? 'Admin' : 'Pelapor'}</dd></div>
        <div><dt>Bergabung</dt><dd>${fmtDate(u.created_at)}</dd></div>
      </dl>
      <div class="panel-body" style="border-top:1px solid var(--line-soft);display:flex;gap:8px;flex-wrap:wrap">
        <a class="btn" href="#/laporan-saya">${icon('list', 'i-sm')} Laporan saya</a>
        ${u.role === 'admin' ? html`<a class="btn" href="#/admin">${icon('inbox', 'i-sm')} Antrian admin</a>` : ''}
        <button class="btn btn-danger" data-action="logout" style="margin-left:auto">${icon('logout', 'i-sm')} Keluar</button>
      </div>
    </section>`);
  page.querySelector('[data-action=logout]').addEventListener('click', () => ctx.logout());
}
