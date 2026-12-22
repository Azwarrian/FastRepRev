// Admin · Reset password: permintaan lupa password dari pengguna. Admin membuat kode sekali pakai
// (berlaku 60 menit) lalu memberikannya ke pengguna, mis. lewat WhatsApp. Kode hanya tampil sekali.
import { api } from '../api.js';
import {
  $, avatar, confirmDialog, emptyState, errorState, fmtDateTime, html, icon, mount, setBusy, showFieldError, stamp, toast,
} from '../ui.js';

const STATE_LABEL = {
  menunggu: ['Menunggu kode', 'st-perlu_konfirmasi'],
  dikirim: ['Kode aktif', 'st-diproses'],
  dipakai: ['Selesai dipakai', 'st-selesai'],
  ditolak: ['Ditolak', 'st-ditolak'],
  kedaluwarsa: ['Kedaluwarsa', 'st-menunggu'],
};
const hhmm = (iso) => fmtDateTime(iso).split(', ')[1];

function codeDialog({ code, expires_at: exp, ttl_minutes: ttl }, who) {
  const link = `${location.origin}/#/lupa-password`;
  const message = `Kode reset password FastRep untuk @${who.username}: ${code}\nBerlaku sampai ${hhmm(exp)} WIB (${ttl} menit).\nBuka ${link} → "2 · Punya kode", masukkan username, kode, dan password baru.`;
  const d = document.createElement('dialog');
  d.className = 'modal modal-wide';
  d.setAttribute('aria-labelledby', 'code-title');
  mount(d, html`<div class="mbody">
      <h3 id="code-title">Kode reset untuk ${who.full_name} (@${who.username})</h3>
      <p>Berikan kode ini hanya kepada pemilik akun. Kode tidak bisa dilihat lagi setelah jendela ini ditutup.</p>
      <div class="code-box"><span class="mono num" aria-label="Kode reset">${code}</span><small>berlaku sampai <b class="num">${hhmm(exp)}</b> WIB · ${ttl} menit</small></div>
      <div class="field" style="margin-top:12px"><span class="label">Pesan siap kirim</span>
        <textarea class="textarea" readonly rows="4" style="min-height:96px">${message}</textarea></div>
    </div>
    <div class="mfoot">
      <button class="btn" value="copy-code">${icon('copy', 'i-sm')} Salin kode</button>
      <button class="btn" value="copy-msg">${icon('copy', 'i-sm')} Salin pesan</button>
      <button class="btn btn-pri" value="close">Selesai</button>
    </div>`);
  const copy = async (text, label) => {
    try { await navigator.clipboard.writeText(text); toast(`${label} disalin`); } catch { toast('Tidak bisa menyalin otomatis. Salin manual dari kotak di atas.', { error: true }); }
  };
  d.addEventListener('click', (e) => {
    const v = e.target.closest('button')?.value;
    if (v === 'copy-code') copy(code, 'Kode');
    else if (v === 'copy-msg') copy(message, 'Pesan');
    else if (v === 'close') d.close();
  });
  d.addEventListener('close', () => d.remove());
  document.body.appendChild(d);
  d.showModal();
}

export async function render(page, ctx, _params, alive) {
  mount(page, html`
    <div class="page-head">
      <div><h1>Reset password</h1><p>Permintaan lupa password dari pengguna. Buat kode sekali pakai lalu berikan langsung ke pemilik akun.</p></div>
    </div>
    <section class="panel" style="margin-bottom:16px">
      <div class="panel-head"><h2>Buat kode untuk pengguna</h2><span class="sub">bila pengguna menghubungi sarpras langsung</span></div>
      <form class="panel-body reset-direct" novalidate id="direct-form">
        <div class="field"><label for="d-username">Username</label>
          <input class="input" id="d-username" name="username" autocomplete="off" placeholder="mis. budi" required>
          <span class="error-text" data-error-for="username"></span></div>
        <button class="btn btn-pri" type="submit">${icon('key', 'i-sm')} Buat kode reset</button>
      </form>
    </section>
    <section class="panel">
      <div class="panel-head"><h2>Permintaan</h2><span class="sub">aktif + 14 hari terakhir</span></div>
      <div id="list"></div>
    </section>`);

  let items = [];
  async function load() {
    try {
      ({ items } = await api('/admin/password-resets'));
      if (!alive()) return;
      draw();
    } catch (err) {
      mount($('#list', page), errorState(err));
    }
  }

  function draw() {
    const box = $('#list', page);
    if (!items.length) {
      mount(box, emptyState('Belum ada permintaan', 'Permintaan dari tombol "Lupa password?" di halaman masuk akan muncul di sini.'));
      return;
    }
    mount(box, html`<div class="table-wrap"><table class="table">
      <thead><tr><th>Pengguna</th><th>Kontak</th><th>Diminta</th><th>Status</th><th></th></tr></thead>
      <tbody>${items.map((x) => {
        const [label, cls] = STATE_LABEL[x.status] || [x.status, ''];
        const open = ['menunggu', 'dikirim', 'kedaluwarsa'].includes(x.status);
        return html`<tr>
          <td><div class="user-cell">${avatar(x.user?.full_name, x.user?.avatar_url, { size: 28 })}<div class="item"><b>${x.user?.full_name || '—'}</b><small>@${x.user?.username || '—'} · ${x.user?.role === 'admin' ? 'Admin' : 'Pelapor'}</small></div></div></td>
          <td>${x.contact || html`<span class="muted">—</span>`}</td>
          <td class="nowrap">${stamp(x.requested_at)}</td>
          <td><span class="badge ${cls}">${label}</span>
            ${x.status === 'dikirim' ? html`<div class="muted" style="font-size:12px;margin-top:4px">berlaku s/d <span class="num">${hhmm(x.expires_at)}</span>${x.attempts ? ` · ${x.attempts}× salah` : ''}</div>` : ''}</td>
          <td class="row-actions">${open ? html`
            <button class="btn btn-sm ${x.status === 'menunggu' ? 'btn-pri' : ''}" data-issue="${x.id}">${icon('key', 'i-sm')} ${x.status === 'menunggu' ? 'Buat kode' : 'Buat kode baru'}</button>
            ${x.status !== 'kedaluwarsa' ? html`<button class="btn btn-sm btn-ghost btn-danger" data-reject="${x.id}">Tolak</button>` : ''}` : ''}</td>
        </tr>`;
      })}</tbody></table></div>`);
  }

  $('#list', page).addEventListener('click', async (e) => {
    const iss = e.target.closest('[data-issue]');
    if (iss) {
      const x = items.find((i) => String(i.id) === iss.dataset.issue);
      setBusy(iss, true, 'Membuat…');
      try {
        const res = await api(`/admin/password-resets/${x.id}/code`, { method: 'POST' });
        codeDialog(res, x.user);
        ctx.refreshBadges();
        load();
      } catch (err) { toast(err.message, { error: true }); setBusy(iss, false); }
      return;
    }
    const rej = e.target.closest('[data-reject]');
    if (rej) {
      const ok = await confirmDialog({ title: 'Tolak permintaan reset?', text: 'Gunakan bila permintaan mencurigakan atau bukan dari pemilik akun. Kode aktif (bila ada) dibatalkan.', ok: 'Tolak permintaan', danger: true });
      if (!ok) return;
      try { await api(`/admin/password-resets/${rej.dataset.reject}/reject`, { method: 'POST' }); toast('Permintaan ditolak'); ctx.refreshBadges(); load(); } catch (err) { toast(err.message, { error: true }); }
    }
  });

  const form = $('#direct-form', page);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = form.username.value.trim();
    if (!username) { showFieldError(form, { message: 'Masukkan username', details: { field: 'username' } }); return; }
    const btn = $('button[type=submit]', form);
    setBusy(btn, true, 'Membuat…');
    try {
      const res = await api('/admin/password-resets', { method: 'POST', body: { username } });
      showFieldError(form, null);
      form.reset();
      codeDialog(res, res.user);
      load();
    } catch (err) { showFieldError(form, err) || toast(err.message, { error: true }); } finally { setBusy(btn, false); }
  });

  await load();
}
