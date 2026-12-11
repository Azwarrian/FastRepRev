// Halaman Masuk / Daftar
import { api } from '../api.js';
import { $, html, mount, setBusy, showFieldError, toast } from '../ui.js';

export function render(root, { onLogin }) {
  let mode = location.hash === '#/daftar' ? 'register' : 'login';
  const draw = () => {
    document.title = `${mode === 'login' ? 'Masuk' : 'Daftar'} — FastRep`;
    mount(root, html`
      <div class="auth">
        <section class="auth-side">
          <a class="brand" href="#/masuk"><img src="/assets/logo.jpg" alt=""><span><b>FastRep</b><small>Layanan pelaporan fasilitas rusak</small></span></a>
          <h1>Lihat yang rusak, laporkan dalam satu menit, <em>pantau sampai benar-benar beres.</em></h1>
          <ol class="flow">
            <li><span class="n">01</span><div><b>Pilih lokasi berjenjang</b><span>Gedung → lantai → ruangan → barang, lengkap dengan foto atau video bukti.</span></div></li>
            <li><span class="n">02</span><div><b>Didukung pengguna lain</b><span>Laporan tampil di Beranda; pengguna lain bisa berkomentar dan memberi suara prioritas.</span></div></li>
            <li><span class="n">03</span><div><b>Ditangani sarpras</b><span>Diservis dengan estimasi durasi, atau diganti baru — progresnya terlihat di laporan.</span></div></li>
            <li><span class="n">04</span><div><b>Anda yang menutup tiket</b><span>Konfirmasi selesai setelah melihat bukti perbaikan, atau laporkan kembali bila masih rusak.</span></div></li>
          </ol>
        </section>
        <section class="auth-main">
          <div class="seg" role="tablist" aria-label="Pilih mode">
            <button type="button" role="tab" aria-pressed="${String(mode === 'login')}" data-mode="login">Masuk</button>
            <button type="button" role="tab" aria-pressed="${String(mode === 'register')}" data-mode="register">Daftar akun</button>
          </div>
          ${mode === 'login' ? html`
            <h2 style="margin-top:22px">Masuk ke FastRep</h2>
            <form novalidate>
              <div class="field"><label for="username">Username</label>
                <input class="input" id="username" name="username" autocomplete="username" required autofocus>
                <span class="error-text" data-error-for="username"></span></div>
              <div class="field"><label for="password">Password</label>
                <input class="input" id="password" name="password" type="password" autocomplete="current-password" required>
                <span class="error-text" data-error-for="password"></span></div>
              <div class="error-text" data-error-for="_form" role="alert"></div>
              <button class="btn btn-pri btn-lg btn-block" type="submit">Masuk</button>
            </form>
            <div class="demo">Akun contoh (dari <span class="mono">seed.sql</span>): admin <code>admin</code> / <code>admin123</code>,
              pengguna <code>budi</code> / <code>fastrep123</code>.</div>` : html`
            <h2 style="margin-top:22px">Buat akun pelapor</h2>
            <form novalidate>
              <div class="field"><label for="full_name">Nama lengkap</label>
                <input class="input" id="full_name" name="full_name" autocomplete="name" minlength="3" maxlength="100" required autofocus>
                <span class="error-text" data-error-for="full_name"></span></div>
              <div class="field"><label for="username">Username</label>
                <input class="input" id="username" name="username" autocomplete="username" pattern="[A-Za-z0-9_.]{3,20}" maxlength="20" required>
                <span class="hint">3–20 karakter: huruf, angka, titik, garis bawah.</span>
                <span class="error-text" data-error-for="username"></span></div>
              <div class="field"><label for="password">Password</label>
                <input class="input" id="password" name="password" type="password" autocomplete="new-password" minlength="8" maxlength="72" required>
                <span class="hint">Minimal 8 karakter.</span>
                <span class="error-text" data-error-for="password"></span></div>
              <div class="error-text" data-error-for="_form" role="alert"></div>
              <button class="btn btn-pri btn-lg btn-block" type="submit">Daftar & masuk</button>
            </form>`}
        </section>
      </div>`);

    root.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
      mode = b.dataset.mode;
      history.replaceState(null, '', mode === 'login' ? '#/masuk' : '#/daftar');
      draw();
    }));

    const form = $('form', root);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(form));
      const formErr = $('[data-error-for=_form]', form);
      formErr.textContent = '';
      if (mode === 'register' && !/^[A-Za-z0-9_.]{3,20}$/.test(data.username || '')) {
        showFieldError(form, { message: 'Username 3–20 karakter: huruf, angka, titik, garis bawah', details: { field: 'username' } });
        return;
      }
      const btn = $('button[type=submit]', form);
      setBusy(btn, true, mode === 'login' ? 'Memeriksa…' : 'Membuat akun…');
      try {
        const res = await api(mode === 'login' ? '/auth/login' : '/auth/register', { method: 'POST', body: data });
        if (mode === 'register') toast('Akun berhasil dibuat. Selamat datang!');
        onLogin(res.token, res.user);
      } catch (err) {
        setBusy(btn, false);
        if (!showFieldError(form, err)) formErr.textContent = err.message;
      }
    });
  };
  draw();
}
