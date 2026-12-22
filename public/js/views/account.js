// Profil saya: foto profil (unggah / ganti / hapus), info akun, ganti password, keluar.
import { api, uploadFiles } from '../api.js';
import {
  $, avatar, confirmDialog, fmtDate, html, icon, mount, setBusy, showFieldError, toast,
} from '../ui.js';

const AVATAR_SIZE = 320; // piksel; cukup tajam untuk tampilan 2× di ukuran terbesar (112px)

// Potong persegi di tengah + perkecil di browser supaya unggahan kecil (±20–40 KB) dan cepat tampil
async function toSquareImage(file) {
  let bmp;
  try { bmp = await createImageBitmap(file); } catch {
    throw new Error('Format foto tidak didukung. Gunakan JPG, PNG, atau WebP.');
  }
  const side = Math.min(bmp.width, bmp.height);
  const canvas = document.createElement('canvas');
  canvas.width = AVATAR_SIZE;
  canvas.height = AVATAR_SIZE;
  const g = canvas.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
  bmp.close?.();
  const toBlob = (type, q) => new Promise((resolve) => canvas.toBlob(resolve, type, q));
  let blob = await toBlob('image/webp', 0.86);
  if (!blob || blob.type !== 'image/webp') blob = await toBlob('image/jpeg', 0.88); // Safari lama: tanpa WebP
  const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
  return new File([blob], `avatar.${ext}`, { type: blob.type });
}

export async function render(page, ctx) {
  const draw = () => {
    const u = ctx.user;
    mount(page, html`
      <div class="page-head"><div><h1>Profil saya</h1><p>Foto dan nama Anda tampil di laporan dan komentar yang tidak anonim.</p></div></div>
      <div class="profile-grid">
        <section class="panel profile-card">
          <div class="panel-head"><h2>Foto profil</h2></div>
          <div class="profile-main">
            <div class="profile-photo" id="photo">${avatar(u.full_name, u.avatar_url, { size: 112 })}</div>
            <div class="profile-id">
              <b>${u.full_name}</b>
              <span class="muted">@${u.username}</span>
              <span class="role-pill ${u.role === 'admin' ? 'is-admin' : ''}">${icon(u.role === 'admin' ? 'shield' : 'user', 'i-sm')}${u.role === 'admin' ? 'Admin sarpras' : 'Pelapor'}</span>
              <div class="profile-actions">
                <label class="btn btn-pri btn-sm" id="pick-btn">${icon('camera', 'i-sm')}<span>${u.avatar_url ? 'Ganti foto' : 'Unggah foto'}</span>
                  <input type="file" id="avatar-file" accept="image/jpeg,image/png,image/webp" class="sr-only"></label>
                ${u.avatar_url ? html`<button type="button" class="btn btn-sm btn-ghost btn-danger" data-action="remove-avatar">${icon('trash', 'i-sm')} Hapus</button>` : ''}
              </div>
              <p class="hint">JPG, PNG, atau WebP. Foto otomatis dipotong persegi dan diperkecil.</p>
              <p class="error-text" id="avatar-error" role="alert"></p>
            </div>
          </div>
          <dl class="tiles">
            <div class="tile"><dt>Nama lengkap</dt><dd>${u.full_name}</dd></div>
            <div class="tile"><dt>Username</dt><dd>@${u.username}</dd></div>
            <div class="tile"><dt>Peran</dt><dd>${u.role === 'admin' ? 'Admin sarpras' : 'Pelapor'}</dd></div>
            <div class="tile"><dt>Bergabung</dt><dd class="num">${fmtDate(u.created_at)}</dd></div>
          </dl>
          <div class="panel-body profile-links">
            <a class="btn btn-sm" href="#/laporan-saya">${icon('list', 'i-sm')} Laporan saya</a>
            ${u.role === 'admin' ? html`<a class="btn btn-sm" href="#/admin">${icon('inbox', 'i-sm')} Antrian admin</a>` : ''}
            <button class="btn btn-sm btn-ghost btn-danger" data-action="logout">${icon('logout', 'i-sm')} Keluar</button>
          </div>
        </section>

        <section class="panel">
          <div class="panel-head"><h2>Ganti password</h2></div>
          <form class="panel-body form-stack" novalidate id="pw-form">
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
        </section>
      </div>`);
    bind();
  };

  function bind() {
    page.querySelector('[data-action=logout]').addEventListener('click', () => ctx.logout());

    // ---------- Foto profil ----------
    const input = $('#avatar-file', page);
    const errEl = $('#avatar-error', page);
    const pick = $('#pick-btn', page);
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      input.value = '';
      if (!file) return;
      errEl.textContent = '';
      if (!/^image\//.test(file.type)) { errEl.textContent = 'Pilih file gambar (JPG, PNG, atau WebP).'; return; }
      let preview;
      try {
        const small = await toSquareImage(file);
        preview = URL.createObjectURL(small);
        mount($('#photo', page), html`${avatar('', preview, { size: 112 })}<span class="photo-busy"><span class="spin"></span></span>`);
        pick.classList.add('is-busy');
        const [up] = await uploadFiles('avatar', [small]);
        const { user } = await api('/auth/avatar', { method: 'PUT', body: { path: up.path } });
        ctx.setUser(user);
        toast('Foto profil diperbarui');
        draw();
      } catch (err) {
        errEl.textContent = err.message || 'Gagal mengunggah foto. Coba lagi.';
        mount($('#photo', page), avatar(ctx.user.full_name, ctx.user.avatar_url, { size: 112 }));
        pick.classList.remove('is-busy');
      } finally {
        if (preview) URL.revokeObjectURL(preview);
      }
    });
    page.querySelector('[data-action=remove-avatar]')?.addEventListener('click', async (e) => {
      const ok = await confirmDialog({ title: 'Hapus foto profil?', text: 'Foto diganti inisial nama Anda di semua laporan dan komentar.', ok: 'Hapus foto', danger: true });
      if (!ok) return;
      setBusy(e.currentTarget, true, 'Menghapus…');
      try {
        const { user } = await api('/auth/avatar', { method: 'DELETE' });
        ctx.setUser(user);
        toast('Foto profil dihapus');
        draw();
      } catch (err) { errEl.textContent = err.message; setBusy(e.currentTarget, false); }
    });

    // ---------- Ganti password ----------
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
        ctx.setUser(res.user, res.token);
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

  draw();
}
