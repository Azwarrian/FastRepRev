// Kerangka aplikasi: sesi, router berbasis hash, navigasi (sidebar desktop + tab bawah mobile).
import { api, session, setUnauthorizedHandler } from './api.js';
import { $, $$, avatar, errorState, html, icon, mount, toast } from './ui.js';
import { markEnvironment, pageTitle } from './env.js';
import * as authView from './views/auth.js';
import * as homeView from './views/home.js';
import * as reportFormView from './views/report-form.js';
import * as myReportsView from './views/my-reports.js';
import * as detailView from './views/detail.js';
import * as accountView from './views/account.js';
import * as adminQueueView from './views/admin-queue.js';
import * as adminStatsView from './views/admin-stats.js';
import * as adminRenoView from './views/admin-renovations.js';
import * as adminLocView from './views/admin-locations.js';
import * as adminAutoView from './views/admin-automation.js';
import * as adminUsersView from './views/admin-users.js';
import * as adminOfficersView from './views/admin-officers.js';

const root = document.getElementById('root');

const ROUTES = [
  { re: /^\/(beranda)?$/, view: homeView, nav: 'beranda', title: 'Beranda' },
  { re: /^\/lapor$/, view: reportFormView, nav: 'lapor', title: 'Lapor Fasilitas' },
  { re: /^\/laporan-saya$/, view: myReportsView, nav: 'saya', title: 'Laporan Saya' },
  { re: /^\/laporan\/(FR-\d+)$/i, view: detailView, nav: null, title: 'Detail Laporan', params: ['code'] },
  { re: /^\/akun$/, view: accountView, nav: 'akun', title: 'Profil saya' },
  { re: /^\/admin$/, view: adminQueueView, nav: 'antrian', title: 'Antrian Penanganan', admin: true },
  { re: /^\/admin\/statistik$/, view: adminStatsView, nav: 'statistik', title: 'Statistik', admin: true },
  { re: /^\/admin\/renovasi$/, view: adminRenoView, nav: 'renovasi', title: 'Info Renovasi', admin: true },
  { re: /^\/admin\/lokasi$/, view: adminLocView, nav: 'lokasi', title: 'Master Lokasi', admin: true },
  { re: /^\/admin\/otomasi$/, view: adminAutoView, nav: 'otomasi', title: 'Otomasi', admin: true },
  { re: /^\/admin\/pengguna$/, view: adminUsersView, nav: 'pengguna', title: 'Pengguna', admin: true },
  { re: /^\/admin\/petugas$/, view: adminOfficersView, nav: 'petugas', title: 'Petugas', admin: true },
];

let metaCache = null;
const ctx = {
  get user() { return session.user; },
  get isAdmin() { return session.user?.role === 'admin'; },
  go(path) { if (location.hash !== `#${path}`) location.hash = path; else route(); },
  async meta(force = false) {
    if (!metaCache || force) metaCache = await api('/meta');
    return metaCache;
  },
  refreshBadges: () => refreshBadges(),
  logout: () => logout(),
  // Perbarui data pengguna (mis. foto profil baru) + semua foto profil di kerangka tanpa render ulang
  setUser(user, token = session.token) {
    session.save(token, user);
    paintMe();
  },
};

function paintMe() {
  const u = session.user;
  if (!u) return;
  $$('[data-me-avatar]').forEach((el) => {
    mount(el, avatar(u.full_name, u.avatar_url, { size: Number(el.dataset.meAvatar) || 32 }));
  });
}

setUnauthorizedHandler(() => {
  if (!session.token) return;
  session.clear();
  toast('Sesi berakhir, silakan masuk kembali.', { error: true });
  renderAuth();
});

// ---------- Navigasi ----------
function navLinks() {
  const items = [
    { key: 'beranda', href: '#/beranda', icon: 'home', label: 'Beranda' },
    { key: 'lapor', href: '#/lapor', icon: 'plus', label: 'Lapor Fasilitas', short: 'Lapor' },
    { key: 'saya', href: '#/laporan-saya', icon: 'list', label: 'Laporan Saya', short: 'Laporan Saya', badge: 'saya' },
  ];
  const admin = [
    { key: 'antrian', href: '#/admin', icon: 'inbox', label: 'Antrian', badge: 'antrian' },
    { key: 'statistik', href: '#/admin/statistik', icon: 'chart', label: 'Statistik' },
    { key: 'renovasi', href: '#/admin/renovasi', icon: 'megaphone', label: 'Info Renovasi' },
    { key: 'lokasi', href: '#/admin/lokasi', icon: 'building', label: 'Master Lokasi' },
    { key: 'petugas', href: '#/admin/petugas', icon: 'hardhat', label: 'Petugas' },
    { key: 'pengguna', href: '#/admin/pengguna', icon: 'users', label: 'Pengguna' },
    { key: 'otomasi', href: '#/admin/otomasi', icon: 'zap', label: 'Otomasi' },
  ];
  return { items, admin };
}

function renderShell() {
  const u = session.user;
  const { items, admin } = navLinks();
  const link = (it) => html`<a href="${it.href}" data-nav="${it.key}">${icon(it.icon)}<span>${it.label}</span>${it.badge ? html`<span class="count" data-badge="${it.badge}" hidden></span>` : ''}</a>`;
  mount(root, html`
    <div class="app">
      <aside class="sidebar" aria-label="Navigasi utama">
        <a class="brand" href="#/beranda"><img src="/assets/logo.png" alt="" width="34" height="34"><span><b>FastRep</b><small>Pelaporan fasilitas rusak</small></span></a>
        <nav class="nav">
          <div class="nav-group">Pelapor</div>
          ${items.map(link)}
          ${u.role === 'admin' ? html`<div class="nav-group">Admin Sarpras</div>${admin.map(link)}` : ''}
          <div class="nav-group">Akun</div>
          <a href="#/akun" data-nav="akun" class="nav-me"><span data-me-avatar="20"></span><span>Profil saya</span></a>
        </nav>
        <div class="sidebar-foot">
          <a class="avatar-link" href="#/akun" title="Profil saya" data-me-avatar="36"></a>
          <a class="who" href="#/akun"><b>${u.full_name}</b><small>@${u.username} · ${u.role === 'admin' ? 'Admin' : 'Pengguna'}</small></a>
          <button class="btn btn-ghost btn-sm btn-icon" data-action="logout" title="Keluar" aria-label="Keluar">${icon('logout', 'i-sm')}</button>
        </div>
      </aside>
      <div class="main">
        <header class="topbar">
          <a class="brand" href="#/beranda"><img src="/assets/logo.png" alt="" width="28" height="28"><span><b>FastRep</b></span></a>
          <span class="spacer"></span>
          ${u.role === 'admin' ? html`<a class="btn btn-sm" href="#/admin/statistik">${icon('chart', 'i-sm')} Statistik</a>` : ''}
          <a class="avatar-link" href="#/akun" aria-label="Profil saya" data-me-avatar="32"></a>
        </header>
        <main class="page" id="page" tabindex="-1"></main>
      </div>
      <nav class="tabbar" aria-label="Navigasi">
        <a href="#/beranda" data-nav="beranda">${icon('home')}<span>Beranda</span></a>
        <a href="#/lapor" data-nav="lapor">${icon('plus')}<span>Lapor</span></a>
        <a href="#/laporan-saya" data-nav="saya">${icon('list')}<span>Laporan Saya</span><span class="dot" data-badge-dot="saya" hidden></span></a>
        ${u.role === 'admin'
          ? html`<a href="#/admin" data-nav="antrian">${icon('inbox')}<span>Admin</span><span class="dot" data-badge-dot="antrian" hidden></span></a>`
          : ''}
        <a href="#/akun" data-nav="akun"><span data-me-avatar="22" class="tab-av"></span><span>Profil</span></a>
      </nav>
    </div>`);
  $('[data-action=logout]', root).addEventListener('click', logout);
  paintMe();
  refreshBadges();
}

async function refreshBadges() {
  try {
    const b = await api('/me/badges'); // satu permintaan ringan (hanya hitungan)
    setBadge('saya', b.saya || 0);
    if (b.antrian !== null) setBadge('antrian', b.antrian || 0);
  } catch { /* lencana opsional */ }
}
function setBadge(key, n) {
  $$(`[data-badge="${key}"]`).forEach((el) => { el.textContent = n; el.hidden = !n; });
  $$(`[data-badge-dot="${key}"]`).forEach((el) => { el.hidden = !n; });
}

function logout() {
  session.clear();
  metaCache = null;
  location.hash = '#/masuk';
  renderAuth();
}

function renderAuth() {
  authView.render(root, {
    onLogin(token, user) {
      session.save(token, user);
      metaCache = null;
      renderShell();
      if (/^#\/(masuk|daftar)?$/.test(location.hash) || !location.hash) location.hash = '#/beranda';
      else route();
    },
  });
}

// ---------- Router ----------
let renderSeq = 0;
async function route() {
  if (!session.token) { renderAuth(); return; }
  if (!$('#page')) renderShell();
  const path = (location.hash.replace(/^#/, '') || '/beranda').split('?')[0];
  if (path === '/masuk' || path === '/daftar') { location.replace('#/beranda'); return; }
  const r = ROUTES.find((x) => x.re.test(path));
  // Elemen halaman baru setiap navigasi supaya event listener view sebelumnya tidak terbawa
  const old = $('#page');
  const page = old.cloneNode(false);
  old.replaceWith(page);
  const seq = ++renderSeq;

  $$('[data-nav]').forEach((a) => {
    if (r && a.dataset.nav === r.nav) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });

  if (!r) {
    mount(page, html`<div class="panel">${errorState({ message: 'Halaman tidak ditemukan.' }, false)}<div class="load-more"><a class="btn" href="#/beranda">Ke Beranda</a></div></div>`);
    return;
  }
  if (r.admin && !ctx.isAdmin) {
    mount(page, html`<div class="panel"><div class="state error">${icon('alert')}<b>Khusus admin</b><span>Menu ini hanya untuk admin sarana & prasarana.</span></div></div>`);
    return;
  }
  document.title = pageTitle(r.title);
  const m = r.re.exec(path);
  const params = Object.fromEntries((r.params || []).map((k, i) => [k, m[i + 1]]));
  page.scrollTop = 0;
  window.scrollTo(0, 0);
  try {
    await r.view.render(page, ctx, params, () => seq === renderSeq);
  } catch (err) {
    if (seq !== renderSeq) return;
    console.error(err);
    mount(page, html`<div class="panel">${errorState(err)}</div>`);
    $('[data-action=retry]', page)?.addEventListener('click', route);
  }
}

window.addEventListener('hashchange', route);

// Validasi sesi saat aplikasi dibuka
(async function start() {
  markEnvironment();
  if (session.token) {
    try {
      const { user } = await api('/auth/me');
      session.save(session.token, user);
    } catch (err) {
      if (err.status === 401) session.clear();
    }
  }
  route();
}());
