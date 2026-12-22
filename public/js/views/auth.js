// Halaman Masuk / Daftar
// Sampul kiri: gambar tampak depan Gedung A dan Gedung B (Lab PLT) FST yang "hidup":
// jendela ruangan menyala oranye saat ada laporan, lalu berubah menjadi hijau saat beres.
import { api } from '../api.js';
import { $, html, mount, setBusy, showFieldError, toast } from '../ui.js';
import { pageTitle } from '../env.js';

const ITEMS = {
  A: ['Proyektor', 'AC', 'Lampu ruangan', 'Kursi kuliah', 'Stop kontak', 'Papan tulis'],
  B: ['Komputer lab', 'Proyektor', 'AC', 'Meja praktikum', 'Lampu ruangan', 'Stop kontak'],
};

// ---------- Gambar gedung (SVG) ----------
// Koordinat dalam viewBox 640 x 360. Garis tanah di y = 318.
const GROUND = 318;
const FLOOR_H = 36;

function buildingSvg({ x, w, floors, cols, label, sub, openGround, lifts, id }) {
  const top = GROUND - floors * FLOOR_H;
  const parts = [];
  // Badan gedung & garis lantai
  parts.push(`<rect class="cv-line" pathLength="1" x="${x}" y="${top}" width="${w}" height="${floors * FLOOR_H}" />`);
  for (let f = 1; f < floors; f++) {
    const y = GROUND - f * FLOOR_H;
    parts.push(`<line class="cv-line cv-thin" pathLength="1" x1="${x}" y1="${y}" x2="${x + w}" y2="${y}" />`);
  }
  // Ruang mesin lift di atap
  const liftW = 22;
  for (let i = 0; i < lifts; i++) {
    const lx = x + w / 2 - (lifts * liftW + (lifts - 1) * 8) / 2 + i * (liftW + 8);
    parts.push(`<rect class="cv-line" pathLength="1" x="${lx}" y="${top - 16}" width="${liftW}" height="16" />`);
  }
  // Jendela = ruangan
  const pad = 10;
  const gap = 6;
  const cw = (w - pad * 2 - gap * (cols - 1)) / cols;
  for (let f = 0; f < floors; f++) {
    const level = f + 1;
    const y = GROUND - (f + 1) * FLOOR_H + 9;
    if (openGround && level === 1) {
      // Lantai 1 Gedung A: taman & area terbuka (pilotis + pepohonan)
      for (let c = 0; c <= 6; c++) {
        const px = x + 6 + c * ((w - 12) / 6);
        parts.push(`<line class="cv-line cv-thin" pathLength="1" x1="${px}" y1="${GROUND - FLOOR_H}" x2="${px}" y2="${GROUND}" />`);
      }
      for (let t = 0; t < 5; t++) {
        const tx = x + 30 + t * ((w - 60) / 4);
        parts.push(`<circle class="cv-tree" cx="${tx}" cy="${GROUND - 14}" r="9" style="--d:${1.1 + t * 0.06}s" />`);
      }
      continue;
    }
    for (let c = 0; c < cols; c++) {
      const wx = x + pad + c * (cw + gap);
      const room = id === 'A' ? `${level}${String(c * 2 + 1).padStart(3, '0')}` : `${level}${String(c + 1).padStart(2, '0')}`;
      parts.push(`<rect class="cv-win" data-room="${room}" data-b="${id}" x="${wx.toFixed(1)}" y="${y}" width="${cw.toFixed(1)}" height="${FLOOR_H - 18}" rx="1.5" style="--d:${(0.9 + f * 0.09 + c * 0.012).toFixed(3)}s" />`);
    }
  }
  parts.push(`<text class="cv-label" x="${x}" y="${GROUND + 22}">${label}</text>`);
  parts.push(`<text class="cv-sub" x="${x}" y="${GROUND + 38}">${sub}</text>`);
  return parts.join('');
}

function coverSvg() {
  return `<svg class="cover-art" viewBox="0 0 640 360" role="img" aria-label="Gambar tampak depan Gedung A dan Gedung B Lab PLT Fakultas Sains dan Teknologi">
    <line class="cv-line cv-ground" pathLength="1" x1="0" y1="${GROUND}" x2="640" y2="${GROUND}" />
    ${buildingSvg({ id: 'A', x: 24, w: 352, floors: 7, cols: 12, label: 'Gedung A', sub: '7 lantai, 2 lift', openGround: true, lifts: 2 })}
    ${buildingSvg({ id: 'B', x: 420, w: 196, floors: 6, cols: 8, label: 'Gedung B (Lab PLT)', sub: '6 lantai, 1 lift', openGround: false, lifts: 1 })}
    <g class="cv-pin" aria-hidden="true"><circle r="11" /><path d="M0 -5v6M0 4.5v.5" /></g>
  </svg>`;
}

// ---------- Animasi siklus laporan ----------
function startCover(scope) {
  const svg = $('.cover-art', scope);
  const caption = $('.cover-caption', scope);
  if (!svg) return () => {};
  const wins = [...svg.querySelectorAll('.cv-win')];
  const pin = $('.cv-pin', svg);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Beberapa ruangan menyala (sedang dipakai) sebagai suasana
  wins.forEach((w) => { if (Math.random() < 0.22) w.classList.add('on'); });

  if (reduce) {
    // Tanpa gerak: tampilkan satu contoh untuk tiap status
    const pickStatic = (i) => wins[Math.floor(wins.length * i)];
    pickStatic(0.18).classList.add('rusak');
    pickStatic(0.47).classList.add('ditangani');
    pickStatic(0.71).classList.add('beres');
    return () => {};
  }

  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };
  let stopped = false;
  let latest = 0;

  const cycle = () => {
    if (stopped) return;
    if (!document.body.contains(svg)) { stop(); return; }
    if (document.hidden) { later(cycle, 1500); return; }
    const free = wins.filter((w) => !w.matches('.rusak, .ditangani, .beres'));
    const win = free[Math.floor(Math.random() * free.length)];
    const room = win.dataset.room;
    const list = ITEMS[win.dataset.b];
    const item = list[Math.floor(Math.random() * list.length)];
    const where = `${win.dataset.b === 'A' ? 'Gedung A' : 'Gedung B'}, Ruang ${room}`;
    const ticket = ++latest;
    // Keterangan hanya mengikuti laporan terbaru supaya tidak melompat antar-ruangan
    const say = (state, text) => { if (ticket !== latest) return; caption.dataset.state = state; caption.textContent = text; };

    const box = win.getBBox();
    pin.setAttribute('transform', `translate(${box.x + box.width / 2} ${box.y - 14})`);
    pin.classList.remove('drop'); void pin.getBBox(); pin.classList.add('drop');

    win.classList.remove('on');
    win.classList.add('rusak');
    say('rusak', `${item} rusak dilaporkan di ${where}`);
    later(() => {
      pin.classList.remove('drop');
      win.classList.replace('rusak', 'ditangani');
      say('ditangani', `Sarpras menangani ${item.toLowerCase()} di ${where}`);
    }, 2300);
    later(() => {
      win.classList.replace('ditangani', 'beres');
      say('beres', `Pelapor mengonfirmasi ${item.toLowerCase()} di ${where} sudah beres`);
    }, 4600);
    later(() => win.classList.remove('beres'), 7600);
    later(cycle, 5600);
  };

  function stop() { stopped = true; timers.forEach(clearTimeout); timers.clear(); }
  later(cycle, 2200); // tunggu gambar selesai tergambar
  return stop;
}

async function loadSummary(scope) {
  const el = $('.cover-stats', scope);
  try {
    const s = await api('/public/summary');
    if (!s || !s.reports) return;
    const fmt = (n) => new Intl.NumberFormat('id-ID').format(n);
    el.innerHTML = [
      `<div><b>${fmt(s.reports)}</b><span>laporan masuk tahun ${s.year}</span></div>`,
      `<div><b>${fmt(s.resolved)}</b><span>dikonfirmasi beres oleh pelapor</span></div>`,
      s.avg_resolve_days != null ? `<div><b>${String(s.avg_resolve_days).replace('.', ',')} hari</b><span>rata-rata sampai beres</span></div>` : '',
    ].join('');
    el.hidden = false;
    const cap = $('.cover-caption', scope);
    if (cap && cap.dataset.state === 'idle' && s.rooms) cap.textContent = `Gedung A dan Gedung B (Lab PLT), ${fmt(s.rooms)} ruangan terdata`;
  } catch { /* ringkasan bersifat tambahan; abaikan bila gagal */ }
}

export function render(root, { onLogin }) {
  let mode = location.hash === '#/daftar' ? 'register' : location.hash.startsWith('#/lupa-password') ? 'forgot' : 'login';
  let forgotStep = 'request'; // request | reset
  let forgotUser = '';

  mount(root, html`
    <div class="auth">
      <section class="auth-side">
        <a class="brand" href="#/masuk"><img src="/assets/logo.png" alt=""><span><b>FastRep</b><small>Sarpras Fakultas Sains dan Teknologi UIN</small></span></a>
        <div class="cover-copy">
          <h1>Fasilitas kampus rusak? Laporkan dari ruangannya, pantau sampai benar-benar beres.</h1>
          <p>Setiap laporan tercatat dengan foto, ditangani petugas sarpras, dan baru ditutup setelah pelapor sendiri mengonfirmasi perbaikannya.</p>
        </div>
        <figure class="cover">
          <div class="cover-draw"></div>
          <figcaption>
            <p class="cover-caption" data-state="idle" aria-hidden="true">Gedung A dan Gedung B (Lab PLT)</p>
            <ul class="cover-legend">
              <li><i class="lg-rusak"></i>Dilaporkan</li>
              <li><i class="lg-ditangani"></i>Ditangani sarpras</li>
              <li><i class="lg-beres"></i>Beres</li>
            </ul>
          </figcaption>
        </figure>
        <div class="cover-stats" hidden></div>
      </section>
      <section class="auth-main"></section>
    </div>`);

  $('.cover-draw', root).innerHTML = coverSvg();
  const stopCover = startCover(root);
  loadSummary(root);

  const main = $('.auth-main', root);
  const draw = () => {
    document.title = pageTitle(mode === 'login' ? 'Masuk' : mode === 'register' ? 'Daftar' : 'Lupa password');
    if (mode === 'forgot') { drawForgot(); return; }
    mount(main, html`
      <div class="auth-card">
        <div class="seg" role="tablist" aria-label="Pilih mode">
          <button type="button" role="tab" aria-pressed="${String(mode === 'login')}" data-mode="login">Masuk</button>
          <button type="button" role="tab" aria-pressed="${String(mode === 'register')}" data-mode="register">Daftar akun</button>
        </div>
        ${mode === 'login' ? html`
          <h2>Masuk ke FastRep</h2>
          <p class="auth-lead">Gunakan akun pelapor atau akun petugas sarpras.</p>
          <form novalidate>
            <div class="field"><label for="username">Username</label>
              <input class="input" id="username" name="username" autocomplete="username" required autofocus>
              <span class="error-text" data-error-for="username"></span></div>
            <div class="field"><div class="label-row"><label for="password">Password</label><a href="#/lupa-password" data-mode="forgot" class="small-link">Lupa password?</a></div>
              <input class="input" id="password" name="password" type="password" autocomplete="current-password" required>
              <span class="error-text" data-error-for="password"></span></div>
            <div class="error-text" data-error-for="_form" role="alert"></div>
            <button class="btn btn-pri btn-lg btn-block" type="submit">Masuk</button>
          </form>
          <p class="auth-switch">Belum punya akun? <a href="#/daftar" data-mode="register">Daftar sebagai pelapor</a></p>` : html`
          <h2>Buat akun pelapor</h2>
          <p class="auth-lead">Untuk mahasiswa, dosen, dan staf. Saat melapor, nama Anda bisa disembunyikan.</p>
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
          </form>
          <p class="auth-switch">Sudah punya akun? <a href="#/masuk" data-mode="login">Masuk</a></p>`}
        <ul class="auth-trust">
          <li>Password disimpan terenkripsi, tidak bisa dibaca petugas.</li>
          <li>Laporan anonim tetap bisa dipantau dari menu Laporan Saya.</li>
        </ul>
      </div>`);

    main.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', (e) => {
      e.preventDefault();
      mode = b.dataset.mode;
      forgotStep = 'request';
      history.replaceState(null, '', mode === 'login' ? '#/masuk' : mode === 'register' ? '#/daftar' : '#/lupa-password');
      draw();
    }));

    const form = $('form', main);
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
        stopCover();
        onLogin(res.token, res.user);
      } catch (err) {
        setBusy(btn, false);
        if (!showFieldError(form, err)) formErr.textContent = err.message;
      }
    });
  };
  // ---------- Lupa password: minta kode ke admin → masukkan kode + password baru ----------
  function drawForgot() {
    const isReq = forgotStep === 'request';
    mount(main, html`
      <div class="auth-card">
        <a href="#/masuk" data-back class="small-link back-link">← Kembali ke halaman masuk</a>
        <h2>Lupa password</h2>
        <p class="auth-lead">Minta kode reset ke admin sarpras, lalu masukkan kode itu untuk membuat password baru.</p>
        <div class="seg seg-block" role="tablist" aria-label="Langkah reset" style="margin-top:16px">
          <button type="button" role="tab" aria-pressed="${String(isReq)}" data-step="request">1 · Minta kode</button>
          <button type="button" role="tab" aria-pressed="${String(!isReq)}" data-step="reset">2 · Punya kode</button>
        </div>
        ${isReq ? html`
          <form novalidate data-form="forgot">
            <div class="field"><label for="f-username">Username</label>
              <input class="input" id="f-username" name="username" autocomplete="username" value="${forgotUser}" required autofocus>
              <span class="error-text" data-error-for="username"></span></div>
            <div class="field"><label for="f-contact">No. WhatsApp atau email <span class="opt">(opsional)</span></label>
              <input class="input" id="f-contact" name="contact" maxlength="120" autocomplete="tel" placeholder="mis. 0812xxxx atau nama@uinjkt.ac.id">
              <span class="hint">Supaya admin bisa mengirim kode ke Anda. Bisa juga datang langsung ke ruang sarpras.</span></div>
            <div class="error-text" data-error-for="_form" role="alert"></div>
            <button class="btn btn-pri btn-lg btn-block" type="submit">Kirim permintaan ke admin</button>
          </form>
          <p class="auth-switch">Sudah menerima kode? <a href="#/lupa-password" data-step="reset">Masukkan kode</a></p>` : html`
          <form novalidate data-form="reset">
            <div class="field"><label for="r-username">Username</label>
              <input class="input" id="r-username" name="username" autocomplete="username" value="${forgotUser}" required ${forgotUser ? '' : html`autofocus`}></div>
            <div class="field"><label for="r-code">Kode reset</label>
              <input class="input mono code-input" id="r-code" name="code" autocomplete="one-time-code" inputmode="text" maxlength="9" placeholder="ABCD-2345" required ${forgotUser ? html`autofocus` : ''}>
              <span class="hint">8 karakter dari admin, berlaku 60 menit.</span>
              <span class="error-text" data-error-for="code"></span></div>
            <div class="field"><label for="r-new">Password baru</label>
              <input class="input" id="r-new" name="new_password" type="password" autocomplete="new-password" minlength="8" maxlength="72" required>
              <span class="hint">Minimal 8 karakter.</span>
              <span class="error-text" data-error-for="new_password"></span></div>
            <div class="field"><label for="r-confirm">Ulangi password baru</label>
              <input class="input" id="r-confirm" name="confirm_password" type="password" autocomplete="new-password" required>
              <span class="error-text" data-error-for="confirm_password"></span></div>
            <div class="error-text" data-error-for="_form" role="alert"></div>
            <button class="btn btn-pri btn-lg btn-block" type="submit">Simpan password & masuk</button>
          </form>`}
      </div>`);

    $('[data-back]', main).addEventListener('click', (e) => {
      e.preventDefault(); mode = 'login'; history.replaceState(null, '', '#/masuk'); draw();
    });
    main.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', (e) => {
      e.preventDefault();
      forgotUser = ($('[name=username]', main)?.value || forgotUser).trim();
      forgotStep = b.dataset.step;
      drawForgot();
    }));

    const form = $('form', main);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(form));
      const formErr = $('[data-error-for=_form]', form);
      formErr.textContent = '';
      showFieldError(form, null);
      if (!/^[A-Za-z0-9_.]{3,20}$/.test((data.username || '').trim())) {
        showFieldError(form, { message: 'Masukkan username Anda', details: { field: 'username' } });
        if (!$('[data-error-for=username]', form)) formErr.textContent = 'Masukkan username Anda';
        return;
      }
      const btn = $('button[type=submit]', form);
      if (isReq) {
        setBusy(btn, true, 'Mengirim…');
        try {
          const res = await api('/auth/forgot', { method: 'POST', body: { username: data.username.trim(), contact: data.contact } });
          forgotUser = data.username.trim();
          forgotStep = 'reset';
          drawForgot();
          toast(res.message, { timeout: 7000 });
        } catch (err) { setBusy(btn, false); if (!showFieldError(form, err)) formErr.textContent = err.message; }
        return;
      }
      if ((data.new_password || '').length < 8) { showFieldError(form, { message: 'Password baru minimal 8 karakter', details: { field: 'new_password' } }); return; }
      if (data.new_password !== data.confirm_password) { showFieldError(form, { message: 'Password baru tidak sama', details: { field: 'confirm_password' } }); return; }
      setBusy(btn, true, 'Menyimpan…');
      try {
        const res = await api('/auth/reset', { method: 'POST', body: { username: data.username.trim(), code: data.code, new_password: data.new_password } });
        toast('Password berhasil diganti. Selamat datang kembali!');
        stopCover();
        onLogin(res.token, res.user);
      } catch (err) { setBusy(btn, false); if (!showFieldError(form, err)) formErr.textContent = err.message; }
    });
  }

  draw();
}
