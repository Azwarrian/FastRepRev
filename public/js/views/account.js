// Akun: profil singkat, ganti password & keluar
import { api, session } from '../api.js';
import { $, html, icon, initials, fmtDate, mount, setBusy, showFieldError, toast } from '../ui.js';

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
    </section>

    <section class="panel" style="max-width:560px;margin-top:16px">
      <div class="panel-head"><h2>Ganti password</h2></div>
      <form class="panel-body" novalidate id="pw-form">
        <div class="field"><label for="current_password">Password saat ini</label>
          <input class="input" id="current_password" name="current_password" type="password" autocomplete="current-password" required>
          <span class="error-text" data-error-for="current_password"></span></div>
        <div class="field"><label for="new_password">Password baru</label>
          <input class="input" id="new_password" name="new_password" type="password" autocomplete="new-password" minlength="8" maxlength="72" required>
          <span class="hint">Minimal 8 karakter.</span>
          <span class="error-text" data-error-for="new_password"></span></div>
        <div class="field"><label for="confirm_password">Ulangi password baru</label>
          <input class="input" id="confirm_password" name="confirm_password" type="password" autocomplete="new-password" required>
          <span class="error-text" data-error-for="confirm_password"></span></div>
        <div class="error-text" data-error-for="_form" role="alert"></div>
        <button class="btn btn-pri" type="submit">Simpan password baru</button>
      </form>
    </section>`);
  page.querySelector('[data-action=logout]').addEventListener('click', () => ctx.logout());

  const form = $('#pw-form', page);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    const formErr = $('[data-error-for=_form]', form);
    formErr.textContent = '';
    if ((data.new_password || '').length < 8) {
      showFieldError(form, { message: 'Password baru minimal 8 karakter', details: { field: 'new_password' } });
      return;
    }
    if (data.new_password !== data.confirm_password) {
      showFieldError(form, { message: 'Password baru tidak sama', details: { field: 'confirm_password' } });
      return;
    }
    const btn = $('button[type=submit]', form);
    setBusy(btn, true, 'Menyimpan…');
    try {
      const res = await api('/auth/password', {
        method: 'POST',
        body: { current_password: data.current_password, new_password: data.new_password },
      });
      session.save(res.token, res.user);
      form.reset();
      showFieldError(form, null);
      toast('Password berhasil diganti.');
    } catch (err) {
      if (!showFieldError(form, err)) formErr.textContent = err.message;
    } finally {
      setBusy(btn, false);
    }
  });
}
